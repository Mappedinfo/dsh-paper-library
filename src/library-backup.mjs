/** Offline whole-library backup and cross-path restore.
 *
 * A backup is a self-describing directory: manifest.json plus library/ and
 * state/. The SQLite catalog is written with SQLite's online backup API, so it
 * is a consistent standalone database even when a WAL exists. Other files are
 * copied and hashed sequentially; stop DSH and analysis/import jobs for a
 * point-in-time copy. Restore verifies every checksum and never overwrites a
 * non-empty target. It rebinds plugin-owned identities that depend on the
 * canonical library path: state envelopes/revisions, annotation snapshots,
 * request keys and snapshot IDs referenced inside state values.
 */
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { chmod, copyFile, lstat, mkdir, readdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { localStateLocation, rewriteLocalState } from './local-state.mjs';
import { annotationSnapshotLibraryHash, rekeyAnnotationSnapshots } from './harness/annotation-snapshots.mjs';

const SCHEMA = 'paper-library-backup', VERSION = 1;
const HASH = /^[a-f0-9]{64}$/;
const MAX_MANIFEST_BYTES = 64 * 1024 * 1024, MAX_FILES = 200000;
const WINDOWS_INVALID = /[\x00-\x1f<>:"\\|?*]/;
const WINDOWS_RESERVED = /^(?:CON|PRN|AUX|NUL|CLOCK\$|COM[1-9]|LPT[1-9])(?:\.|$)/i;

const sha256 = value => createHash('sha256').update(value).digest('hex');
const pathExists = path => lstat(path).then(() => true, error => { if (error.code === 'ENOENT') return false; throw error; });
const inside = (parent, child) => {
  const rel = relative(resolve(parent), resolve(child));
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
};
const sorted = (a, b) => a.localeCompare(b);

/** Reasons a relative path cannot be stored as-is by default Windows filesystem rules. */
export function windowsPathIssues(relativePath) {
  const reasons = new Set();
  for (const segment of String(relativePath).split('/')) {
    if (WINDOWS_INVALID.test(segment)) reasons.add('invalid-character');
    if (/[ .]$/.test(segment)) reasons.add('trailing-character');
    if (WINDOWS_RESERVED.test(segment.split('.')[0].replace(/ +$/, ''))) reasons.add('reserved-name');
    if (segment.length > 255) reasons.add('component-too-long');
  }
  return [...reasons];
}

async function packageVersion() {
  return JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version;
}

async function hashFile(path) {
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of createReadStream(path)) { hash.update(chunk); bytes += chunk.length; }
  return { bytes, sha256: hash.digest('hex') };
}

function transientLibraryEntry(relativePath) {
  const segments = relativePath.split('/'), name = segments.at(-1);
  if (segments.length === 1 && name === 'catalog.sqlite3') return true;
  if (segments.length === 1 && ['catalog.sqlite3-wal', 'catalog.sqlite3-shm', 'catalog.sqlite3-journal'].includes(name)) return true;
  return name.endsWith('.lock') || name.endsWith('.tmp') || name.startsWith('.pending-') || /\.tmp-\d+$/.test(name);
}

function portableRelative(relativePath) {
  if (relativePath.includes('\\') || relativePath.includes('\0')) throw new Error(`文件名无法安全写入备份清单：${relativePath}`);
  return relativePath;
}

async function collectLibraryFiles(source) {
  const files = [], symlinks = [], examples = [];
  async function visit(directory, prefix) {
    const entries = (await readdir(directory, { withFileTypes: true })).sort((a, b) => sorted(a.name, b.name));
    for (const entry of entries) {
      const rel = portableRelative(prefix ? `${prefix}/${entry.name}` : entry.name);
      if (transientLibraryEntry(rel)) continue;
      const absolute = join(directory, entry.name), info = await lstat(absolute);
      if (info.isSymbolicLink()) {
        symlinks.push(rel);
        if (examples.length < 5) examples.push(rel);
        continue;
      }
      if (info.isDirectory()) { await visit(absolute, rel); continue; }
      if (!info.isFile()) throw new Error(`资料库包含不支持的文件类型：${rel}`);
      files.push(rel);
    }
  }
  await visit(source, '');
  const nonportable = files.map(path => {
    const reasons = windowsPathIssues(path);
    return reasons.length ? { path, reasons } : null;
  }).filter(Boolean);
  return { files, symlinks, examples, nonportable };
}

async function collectStateFiles(source) {
  const files = [];
  for (const entry of await readdir(source, { withFileTypes: true })) {
    if (entry.name.endsWith('.lock') || entry.name.endsWith('.tmp')) continue;
    if (!entry.name.endsWith('.json')) throw new Error(`状态目录包含无法识别的文件：${entry.name}`);
    const info = await lstat(join(source, entry.name));
    if (info.isSymbolicLink() || !info.isFile()) throw new Error(`状态目录包含链接或特殊文件：${entry.name}`);
    files.push(portableRelative(entry.name));
  }
  return files.sort(sorted);
}

function parseManifestPath(value, { state = false } = {}) {
  if (typeof value !== 'string' || !value || value.length > 4096) throw new Error('备份清单包含无效的文件路径。');
  if (value.includes('\\') || value.includes('\0')) throw new Error('备份清单包含不安全的文件路径。');
  const segments = value.split('/');
  if (segments.length < 2 || !['library', 'state'].includes(segments[0]) || segments.some(segment => !segment || segment === '.' || segment === '..')) throw new Error('备份清单包含越界或无效的文件路径。');
  if (state && (segments[0] !== 'state' || segments.length !== 2 || !segments[1].endsWith('.json'))) throw new Error('备份清单包含无效的状态记录路径。');
  return segments;
}

function validateManifest(manifest) {
  if (!manifest || typeof manifest !== 'object' || manifest.schema !== SCHEMA || manifest.schema_version !== VERSION) throw new Error('不是受支持的 Paper Library 整库备份。');
  if (!manifest.plugin || typeof manifest.plugin.version !== 'string' || typeof manifest.created_at !== 'string' || !Number.isFinite(Date.parse(manifest.created_at))) throw new Error('备份清单缺少插件版本或时间。');
  const source = manifest.source;
  if (!source || typeof source.library !== 'string' || !HASH.test(source.state_library_id || '') || !HASH.test(source.snapshot_library_hash || '')) throw new Error('备份清单缺少有效的源文献库身份。');
  if (!Array.isArray(manifest.files) || manifest.files.length > MAX_FILES) throw new Error('备份清单的文件列表无效或超过上限。');
  const seen = new Set(), expected = new Map();
  for (const entry of manifest.files) {
    if (!entry || typeof entry !== 'object') throw new Error('备份清单的文件条目无效。');
    const segments = parseManifestPath(entry.path, { state: entry.path.startsWith('state/') });
    if (seen.has(entry.path)) throw new Error('备份清单包含重复的文件路径。');
    seen.add(entry.path);
    if (!Number.isSafeInteger(entry.bytes) || entry.bytes < 0 || !HASH.test(entry.sha256 || '')) throw new Error('备份清单的文件校验信息无效。');
    expected.set(entry.path, { ...entry, segments });
  }
  if (!manifest.counts || manifest.counts.files !== manifest.files.length) throw new Error('备份清单的文件计数不一致。');
  if (manifest.counts.bytes !== manifest.files.reduce((total, entry) => total + entry.bytes, 0)) throw new Error('备份清单的字节计数不一致。');
  if (manifest.portability !== undefined) {
    const portability = manifest.portability;
    if (!portability || typeof portability !== 'object' || portability.target_platform !== 'windows'
        || !Number.isSafeInteger(portability.nonportable_count) || portability.nonportable_count < 0
        || !Array.isArray(portability.nonportable) || portability.nonportable.length > 200
        || typeof portability.truncated !== 'boolean'
        || portability.nonportable_count < portability.nonportable.length
        || portability.truncated !== (portability.nonportable_count > portability.nonportable.length)
        || portability.nonportable.some(item => !item || typeof item !== 'object' || typeof item.path !== 'string'
          || !Array.isArray(item.reasons) || !item.reasons.length || item.reasons.some(reason => typeof reason !== 'string'))) {
      throw new Error('备份清单的 Windows 路径可移植性记录无效。');
    }
  }
  return expected;
}

async function listBundleFiles(root) {
  const files = [];
  async function visit(directory, prefix) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name, absolute = join(directory, entry.name), info = await lstat(absolute);
      if (info.isSymbolicLink()) throw new Error(`备份目录包含符号链接：${rel}`);
      if (info.isDirectory()) { await visit(absolute, rel); continue; }
      if (!info.isFile()) throw new Error(`备份目录包含特殊文件：${rel}`);
      files.push(rel);
    }
  }
  await visit(root, '');
  return files;
}

async function verifyBackup(bundle, manifest, expected) {
  const actual = await listBundleFiles(bundle);
  const allowed = new Set(['manifest.json', ...expected.keys()]);
  for (const path of actual) if (!allowed.has(path)) throw new Error(`备份目录包含清单之外的文件：${path}`);
  if (!actual.includes('manifest.json')) throw new Error('备份目录缺少 manifest.json。');
  for (const [path, entry] of expected) {
    if (!actual.includes(path)) throw new Error(`备份文件缺失：${path}`);
    const full = join(bundle, ...entry.segments), info = await lstat(full);
    if (!info.isFile() || info.size !== entry.bytes) throw new Error(`备份文件大小或类型不符：${path}`);
    const { bytes, sha256: digest } = await hashFile(full);
    if (bytes !== entry.bytes || digest !== entry.sha256) throw new Error(`备份文件校验失败：${path}`);
  }
}

async function clearDirectory(directory) {
  for (const name of await readdir(directory)) await rm(join(directory, name), { recursive: true, force: true });
}

/** Create a verified, portable whole-library backup in a new directory. */
export async function backupLibrary({ library, home, output, python, signal } = {}) {
  if (typeof library !== 'string' || !library.trim()) throw new Error('需要本地资料库路径。');
  if (typeof output !== 'string' || !output.trim()) throw new Error('需要备份输出目录。');
  const source = resolve(library), target = resolve(output);
  const sourceReal = await realpath(source);
  if (!(await lstat(sourceReal)).isDirectory()) throw new Error('资料库路径必须是目录。');
  const stateLocation = await localStateLocation({ library: source, home });
  const snapshotHash = await annotationSnapshotLibraryHash(sourceReal);
  if (inside(sourceReal, target)) throw new Error('备份输出目录不能位于资料库内。');
  if (inside(stateLocation.state, target)) throw new Error('备份输出目录不能位于状态目录内。');
  if (await pathExists(target)) throw new Error('备份输出目录已存在；请选择一个新目录，以免覆盖已有备份。');
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });
  const staging = `${target}.partial-${randomUUID()}`;
  await mkdir(staging, { mode: 0o700 });
  try {
    const libraryStaging = join(staging, 'library'), stateStaging = join(staging, 'state');
    await mkdir(libraryStaging, { mode: 0o700 });
    await mkdir(stateStaging, { mode: 0o700 });
    const files = [];
    const { files: libraryFiles, symlinks, examples, nonportable } = await collectLibraryFiles(sourceReal);
    for (const rel of libraryFiles) {
      const destination = join(libraryStaging, ...rel.split('/'));
      await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
      await copyFile(join(sourceReal, ...rel.split('/')), destination);
      await chmod(destination, 0o600);
      files.push({ path: `library/${rel}`, ...await hashFile(destination) });
    }
    const database = join(libraryStaging, 'catalog.sqlite3');
    const snapshot = await (await import('./bridge.mjs')).snapshotLibraryDatabase(database, { library: sourceReal, python, signal });
    if (snapshot.integrity !== 'ok') throw new Error('SQLite 快照完整性检查失败。');
    await chmod(database, 0o600);
    files.push({ path: 'library/catalog.sqlite3', ...await hashFile(database) });
    const stateFiles = await collectStateFiles(stateLocation.state);
    for (const name of stateFiles) {
      await copyFile(join(stateLocation.state, name), join(stateStaging, name));
      await chmod(join(stateStaging, name), 0o600);
      files.push({ path: `state/${name}`, ...await hashFile(join(stateStaging, name)) });
    }
    files.sort((a, b) => sorted(a.path, b.path));
    const warnings = [
      ...(symlinks.length ? [`已跳过 ${symlinks.length} 个符号链接（例如 ${examples.join('、')}）。外部同步源目录不属于整库备份，恢复后请重新扫描外部源。`] : []),
      ...(nonportable.length ? [`清单中有 ${nonportable.length} 个 Windows 不可移植的相对路径（例如 ${nonportable.slice(0, 5).map(item => item.path).join('、')}）。整库备份不会自动改名；跨系统 LaTeX 项目请先在源平台运行 latex_portability / latex_portable_copy。`] : []),
      'SQLite 使用在线备份 API 取得一致快照；其余文件按顺序复制。为保证整库同一时点一致，备份和恢复前请停止 DSH 及其分析、导入与后台任务。',
      '备份只包含当前资料库目录及其关联的 Paper Library state。DSH 原生会话、DSH 设置和外部源目录不在备份内；换路径后论文 DSH 会话 ID 会重新计算，旧会话文件仍留在原 DSH 存储中。',
    ];
    const manifest = {
      schema: SCHEMA, schema_version: VERSION, created_at: new Date().toISOString(),
      plugin: { name: '@mappedinfo/dsh-paper-library', version: await packageVersion() },
      source: {
        library: stateLocation.library, state_library_id: stateLocation.libraryId,
        snapshot_library_hash: snapshotHash, state_home: stateLocation.home, state_directory: stateLocation.state,
      },
      counts: {
        files: files.length, bytes: files.reduce((total, entry) => total + entry.bytes, 0),
        library_files: files.filter(entry => entry.path.startsWith('library/')).length,
        pdfs: files.filter(entry => entry.path.startsWith('library/pdfs/')).length,
        state_records: stateFiles.length,
        snapshots: files.filter(entry => /^library\/\.paper-library\/snapshots\/[a-f0-9]{64}\.json$/.test(entry.path)).length,
        requests: files.filter(entry => /^library\/\.paper-library\/requests\/[a-f0-9]{64}\.json$/.test(entry.path)).length,
      },
      portability: {
        target_platform: 'windows', nonportable_count: nonportable.length,
        nonportable: nonportable.slice(0, 200), truncated: nonportable.length > 200,
      },
      files, warnings,
    };
    const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
    if (Buffer.byteLength(manifestText, 'utf8') > MAX_MANIFEST_BYTES) throw new Error('备份清单超过 64 MiB 上限，请拆分资料库或减少文件数量。');
    await writeFile(join(staging, 'manifest.json'), manifestText, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    await chmod(staging, 0o700);
    await rename(staging, target);
    return { backup: target, source_library: manifest.source.library, created_at: manifest.created_at, plugin: manifest.plugin, counts: manifest.counts, portability: manifest.portability, warnings };
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    throw error;
  }
}

/** Restore a backup into an empty/absent library path and rebind identities. */
export async function restoreLibrary({ backup, library, home, signal } = {}) {
  if (typeof backup !== 'string' || !backup.trim()) throw new Error('需要整库备份目录。');
  if (typeof library !== 'string' || !library.trim()) throw new Error('需要目标资料库路径。');
  const bundle = resolve(backup), target = resolve(library);
  const manifestPath = join(bundle, 'manifest.json');
  const manifestText = await readFile(manifestPath, 'utf8');
  if (Buffer.byteLength(manifestText, 'utf8') > MAX_MANIFEST_BYTES) throw new Error('备份清单超过 64 MiB 上限。');
  let manifest;
  try { manifest = JSON.parse(manifestText); } catch { throw new Error('备份 manifest.json 不是有效 JSON。'); }
  const expected = validateManifest(manifest);
  if (process.platform === 'win32' && manifest.portability?.nonportable_count > 0) {
    const examples = (manifest.portability.nonportable || []).slice(0, 5).map(item => item.path).join('、');
    throw new Error(`备份清单包含 ${manifest.portability.nonportable_count} 个 Windows 不可移植路径（例如 ${examples}）；请先在源平台运行 latex_portability / latex_portable_copy，再重新生成备份。`);
  }
  if (inside(bundle, target) || inside(target, bundle)) throw new Error('目标资料库路径不能位于备份目录内，也不能包含备份目录。');
  await verifyBackup(bundle, manifest, expected);

  const targetInfo = await lstat(target).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
  if (targetInfo && (targetInfo.isSymbolicLink() || !targetInfo.isDirectory() || (await readdir(target)).length)) throw new Error('目标资料库已存在且非空；请指定新的路径，或先移走现有资料库。');
  const targetCreated = !targetInfo;
  const probe = await localStateLocation({ library: target, home, create: false });
  const stateOwnerExisted = await pathExists(probe.owner), stateDirExisted = await pathExists(probe.state);
  if (stateDirExisted && (await readdir(probe.state)).length) throw new Error('目标文献库的状态目录已有记录；请先移走已有状态，避免覆盖。');
  if (targetCreated) await mkdir(target, { recursive: true, mode: 0o700 });
  let stateLocation = probe;
  try {
    stateLocation = await localStateLocation({ library: target, home });
    for (const [path, entry] of expected) {
      if (entry.segments[0] !== 'library') continue;
      const destination = join(target, ...entry.segments.slice(1));
      await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
      await copyFile(join(bundle, ...entry.segments), destination);
      await chmod(destination, 0o600);
    }
    const previousHash = manifest.source.snapshot_library_hash, currentHash = await annotationSnapshotLibraryHash(target);
    const rekey = await rekeyAnnotationSnapshots({ library: target, fromLibraryHash: previousHash, toLibraryHash: currentHash });
    for (const [path, entry] of expected) {
      if (entry.segments[0] !== 'state') continue;
      await copyFile(join(bundle, ...entry.segments), join(stateLocation.state, ...entry.segments.slice(1)));
      await chmod(join(stateLocation.state, ...entry.segments.slice(1)), 0o600);
    }
    const replacements = new Map([...rekey.snapshotMap].filter(([from, to]) => from !== to));
    const state = await rewriteLocalState({
      state: stateLocation.state, fromLibraryId: manifest.source.state_library_id,
      toLibraryId: stateLocation.libraryId, valueReplacements: replacements,
    });
    return {
      library: await realpath(target), source_library: manifest.source.library,
      previous_state_library_id: manifest.source.state_library_id, state_library_id: stateLocation.libraryId,
      files: manifest.counts.files, bytes: manifest.counts.bytes,
      state: { records: state.records, rewritten: state.rewritten, snapshot_references: state.rewritten_values },
      snapshots: { count: rekey.snapshots, rekeyed: rekey.snapshot_renames },
      requests: { count: rekey.requests, rekeyed: rekey.request_renames },
      snapshot_ids_rebound: replacements.size,
      warnings: [
        ...manifest.warnings,
        '恢复已完成。请把 DSH 或部署配置中的资料库路径指向新路径后再启动；若目标路径与原路径不同，旧 DSH 原生论文会话不会自动关联到新会话 ID。',
      ],
    };
  } catch (error) {
    if (targetCreated) await rm(target, { recursive: true, force: true });
    else if (await pathExists(target)) await clearDirectory(target);
    if (!stateOwnerExisted) await rm(stateLocation.owner, { recursive: true, force: true });
    else if (stateDirExisted) await clearDirectory(stateLocation.state).catch(() => {});
    else await rm(stateLocation.state, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
}
