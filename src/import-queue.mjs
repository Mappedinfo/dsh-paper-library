/** Durable save-first inbox for extension PDF imports and arXiv follow-ups.
 *
 * The upload response is sent only after the original PDF bytes and their job
 * record have been fsynced under the selected library. Parsing is a separate,
 * on-demand worker run: no library-wide scan, indexing or model is started.
 * Failed jobs keep their source PDF for an explicit retry; a missing claim from
 * a crashed process is recovered on the next start. Only receipt metadata is
 * pruned, never an unconsumed source file. URL jobs carry only an arXiv
 * identifier and are fetched through the same public path as library_import.
 */
import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { chmod, lstat, mkdir, mkdtemp, open, readFile, readdir, rm } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { renameAtomic, syncDirectory } from './fs-portability.mjs';

export const IMPORT_QUEUE_LIMITS = Object.freeze({
  jobs: 50, source_bytes: 1024 * 1024 * 1024, receipts: 20, pdf_bytes: 250 * 1024 * 1024,
  claim_stale_ms: 2 * 60 * 1000,
});
const SCHEMA = 1;
const ID = /^iq-[a-f0-9]{24}$/;
const ARXIV_ID = /^(?:\d{2}(?:0[1-9]|1[0-2])\.\d{4,5}|[a-z]+(?:-[a-z]+)*(?:\.[A-Z]{2})?\/\d{2}(?:0[1-9]|1[0-2])\d{3})(?:v[1-9]\d*)?$/;
const STATUSES = new Set(['queued', 'processing', 'succeeded', 'failed']);
const activeOwners = new Set();

function fail(message, code = 'IMPORT_QUEUE_INVALID', status = 400) {
  throw Object.assign(new Error(message), { code, status });
}
const now = () => new Date().toISOString();
const publicTitle = filename => basename(filename, '.pdf').replaceAll('_', ' ').trim() || 'PDF';

function validJob(job, id) {
  if (!job || typeof job !== 'object' || Array.isArray(job)) return false;
  if (job.schema !== SCHEMA || job.id !== id || !ID.test(job.id) || !['pdf', 'url'].includes(job.kind)) return false;
  if (!STATUSES.has(job.status)) return false;
  if (typeof job.title !== 'string') return false;
  if (!Number.isSafeInteger(job.attempts) || job.attempts < 0 || job.attempts > 1000) return false;
  if (typeof job.created_at !== 'string' || !Number.isFinite(Date.parse(job.created_at))) return false;
  if (typeof job.updated_at !== 'string' || !Number.isFinite(Date.parse(job.updated_at))) return false;
  if (job.kind === 'pdf') {
    if (typeof job.filename !== 'string' || basename(job.filename) !== job.filename || !/\.pdf$/i.test(job.filename)) return false;
    if (typeof job.source !== 'string' || job.source !== job.filename) return false;
    if (!Number.isSafeInteger(job.bytes) || job.bytes < 1 || job.bytes > IMPORT_QUEUE_LIMITS.pdf_bytes) return false;
  } else {
    if (typeof job.arxiv !== 'string' || !ARXIV_ID.test(job.arxiv)) return false;
    if (typeof job.url !== 'string' || job.url !== `https://arxiv.org/abs/${job.arxiv}`) return false;
    if (job.bytes !== 0) return false;
    if (job.target_item_id !== undefined && (typeof job.target_item_id !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(job.target_item_id))) return false;
  }
  return true;
}

async function writeJsonAtomic(directory, name, value) {
  const path = join(directory, name);
  const temporary = join(directory, `.${name}.${randomUUID()}.tmp`);
  let handle;
  try {
    handle = await open(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), 0o600);
    await handle.writeFile(JSON.stringify(value), 'utf8');
    await handle.sync();
    await handle.close();
    handle = null;
    await renameAtomic(temporary, path);
    await syncDirectory(directory);
  } finally {
    await handle?.close();
    await rm(temporary, { force: true }).catch(() => {});
  }
}

async function readJob(directory, id) {
  const path = join(directory, 'job.json');
  let handle;
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.size > 64 * 1024) fail('后台解析任务记录损坏，原文件已保留。', 'IMPORT_QUEUE_CORRUPT', 500);
    handle = await open(path, 'r');
    const text = await handle.readFile('utf8');
    const job = JSON.parse(text);
    if (!validJob(job, id)) fail('后台解析任务记录损坏，原文件已保留。', 'IMPORT_QUEUE_CORRUPT', 500);
    return job;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    if (error.code === 'IMPORT_QUEUE_CORRUPT') throw error;
    fail('后台解析任务记录损坏，原文件已保留。', 'IMPORT_QUEUE_CORRUPT', 500);
  } finally {
    await handle?.close();
  }
}

function summarize(result) {
  const items = (Array.isArray(result?.items) ? result.items : []).slice(0, 3).map(item => ({
    id: typeof item?.id === 'string' ? item.id : null,
    title: typeof item?.title === 'string' ? item.title.slice(0, 1000) : null,
    pdf: item?.pdf === true,
    pdf_filename: typeof item?.pdf_filename === 'string' ? item.pdf_filename.slice(0, 500) : null,
  }));
  return {
    imported: Number.isSafeInteger(result?.imported) ? result.imported : 0,
    duplicates: Number.isSafeInteger(result?.duplicates) ? result.duplicates : 0,
    items,
    warnings: [...new Set((Array.isArray(result?.warnings) ? result.warnings : []).map(value => String(value).slice(0, 500)))].slice(0, 8),
  };
}

function publicJob(job) {
  const first = job.outcome?.items?.[0];
  return {
    id: job.id, kind: job.kind, status: job.status, title: job.title, filename: job.filename,
    bytes: job.bytes, created_at: job.created_at, updated_at: job.updated_at, attempts: job.attempts,
    ...(job.kind === 'url' ? { url: job.url, arxiv: job.arxiv, ...(job.target_item_id ? { target_item_id: job.target_item_id } : {}) } : {}),
    ...(job.error?.message ? { error: job.error.message } : {}),
    ...(job.outcome ? {
      imported: job.outcome.imported, duplicates: job.outcome.duplicates,
      warnings: job.outcome.warnings, item_id: first?.id || null, pdf: first?.pdf ?? null,
    } : {}),
  };
}

export function createImportQueue({ library, process: processJob, autoStart = false } = {}) {
  if (typeof library !== 'string' || !isAbsolute(library)) fail('后台解析队列需要绝对资料库路径。');
  if (typeof processJob !== 'function') fail('后台解析队列缺少 PDF 处理函数。');
  const root = join(resolve(library), '.paper-library', 'import-queue');
  let worker = null, timer = null, stopped = false, wakeRequested = false, lastError = null, activeJobId = null;

  async function ensureRoot() {
    await mkdir(root, { recursive: true, mode: 0o700 });
    const info = await lstat(root);
    if (!info.isDirectory() || info.isSymbolicLink()) fail('后台解析队列目录无效，请检查资料库。', 'IMPORT_QUEUE_UNSAFE', 500);
    await chmod(root, 0o700).catch(() => {});
  }

  async function scan() {
    let entries;
    try { entries = await readdir(root, { withFileTypes: true }); }
    catch (error) { if (error.code === 'ENOENT') return { entries: [], corrupt: 0 }; throw error; }
    const jobs = [];
    let corrupt = 0;
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.isSymbolicLink() || !ID.test(entry.name)) continue;
      const directory = join(root, entry.name);
      try {
        const job = await readJob(directory, entry.name);
        if (job) jobs.push({ directory, job });
      } catch { corrupt += 1; }
    }
    return { entries: jobs, corrupt };
  }

  async function capacity() {
    const { entries } = await scan();
    const pending = entries.filter(({ job }) => job.status !== 'succeeded');
    return { jobs: pending.length, bytes: pending.reduce((sum, { job }) => sum + job.bytes, 0) };
  }

  async function readClaim(directory) {
    const path = join(directory, 'claim');
    try {
      const info = await lstat(path);
      if (!info.isFile() || info.isSymbolicLink() || info.size > 4096) return { corrupt: true };
      const claim = JSON.parse(await readFile(path, 'utf8'));
      if (!claim || typeof claim !== 'object' || typeof claim.owner !== 'string') return { corrupt: true };
      return claim;
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      return { corrupt: true };
    }
  }

  async function claimLive(claim, directory) {
    if (!claim) return false;
    if (claim.owner && activeOwners.has(claim.owner)) return true;
    if (!Number.isSafeInteger(claim.pid) || claim.pid < 1) {
      if (!claim.corrupt) return false;
      const info = await lstat(join(directory, 'claim')).catch(() => null);
      return Boolean(info && Date.now() - info.mtimeMs < IMPORT_QUEUE_LIMITS.claim_stale_ms);
    }
    if (claim.pid === process.pid) return false;
    try { process.kill(claim.pid, 0); return true; }
    catch (error) { return error.code === 'EPERM'; }
  }

  async function retireClaim(directory) {
    const claimPath = join(directory, 'claim');
    const retired = join(directory, `.claim-stale-${randomUUID()}`);
    try {
      await renameAtomic(claimPath, retired);
    } catch (error) {
      if (error.code === 'ENOENT') return true;
      if (error.code === 'EACCES' || error.code === 'EBUSY' || error.code === 'EPERM') return false;
      throw error;
    }
    await rm(retired, { force: true }).catch(() => {});
    return true;
  }

  async function claimJob(directory) {
    const owner = randomUUID();
    activeOwners.add(owner);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      let handle;
      try {
        handle = await open(join(directory, 'claim'), constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), 0o600);
        await handle.writeFile(JSON.stringify({ pid: process.pid, owner, at: now() }), 'utf8');
        await handle.sync();
        return owner;
      } catch (error) {
        if (error.code !== 'EEXIST') { activeOwners.delete(owner); throw error; }
        const existing = await readClaim(directory);
        if (await claimLive(existing, directory)) { activeOwners.delete(owner); return null; }
        if (!await retireClaim(directory)) { activeOwners.delete(owner); return null; }
      } finally {
        await handle?.close();
      }
    }
    activeOwners.delete(owner);
    return null;
  }

  async function releaseClaim(directory, owner) {
    try {
      const claim = await readClaim(directory);
      if (claim?.owner === owner) await rm(join(directory, 'claim'), { force: true });
    } finally { activeOwners.delete(owner); }
  }

  async function writeJob(directory, job) {
    if (!validJob(job, job.id)) fail('后台解析任务记录无效，原文件已保留。', 'IMPORT_QUEUE_CORRUPT', 500);
    await writeJsonAtomic(directory, 'job.json', job);
  }

  async function takeNext() {
    const { entries } = await scan();
    const ordered = entries
      .filter(({ job }) => job.status === 'queued' || job.status === 'processing')
      .sort((left, right) => Date.parse(left.job.created_at) - Date.parse(right.job.created_at));
    for (const { directory: scannedDirectory } of ordered) {
      let current = await readJob(scannedDirectory, basename(scannedDirectory)).catch(() => null);
      if (!current) continue;
      if (current.status === 'processing') {
        const claim = await readClaim(scannedDirectory);
        if (await claimLive(claim, scannedDirectory)) continue;
        if (!await retireClaim(scannedDirectory)) continue;
        current = await readJob(scannedDirectory, basename(scannedDirectory)).catch(() => null);
        if (!current || current.status !== 'processing') continue;
        const recovered = {
          ...current, status: 'queued', updated_at: now(),
          error: { code: 'IMPORT_QUEUE_INTERRUPTED', message: '上次解析被中断，已重新排队。' },
        };
        await writeJob(scannedDirectory, recovered);
        current = recovered;
      }
      if (current.status !== 'queued') continue;
      const owner = await claimJob(scannedDirectory);
      if (!owner) continue;
      let claimed;
      try {
        claimed = await readJob(scannedDirectory, basename(scannedDirectory));
        if (!claimed || claimed.status !== 'queued') { await releaseClaim(scannedDirectory, owner); continue; }
        const processing = { ...claimed, status: 'processing', updated_at: now(), attempts: claimed.attempts + 1 };
        delete processing.error;
        await writeJob(scannedDirectory, processing);
        activeJobId = processing.id;
        return { directory: scannedDirectory, job: processing, owner };
      } catch (error) {
        await releaseClaim(scannedDirectory, owner);
        throw error;
      }
    }
    return null;
  }

  async function execute({ directory, job, owner }) {
    try {
      let source = null;
      if (job.kind === 'pdf') {
        source = join(directory, job.source);
        const info = await lstat(source).catch(() => null);
        if (!info || !info.isFile() || info.isSymbolicLink()) fail('已保存的原始 PDF 不存在或已被移动。', 'IMPORT_QUEUE_SOURCE_MISSING', 409);
      }
      const result = await processJob({ ...job, ...(source ? { path: source, source_path: source } : {}) });
      const outcome = summarize(result);
      const completed = {
        ...job, status: 'succeeded', updated_at: now(), outcome,
        ...(outcome.items[0]?.title ? { title: outcome.items[0].title } : {}),
      };
      delete completed.error;
      await writeJob(directory, completed);
      // The library now owns the portable PDF. Only after its receipt is durable
      // is the inbox copy removed; a crash before this point retries idempotently.
      if (source) await rm(source, { force: true }).catch(() => {});
      await pruneReceipts().catch(() => {});
    } catch (error) {
      const failed = {
        ...job, status: 'failed', updated_at: now(),
        error: { message: String(error?.message || error).slice(0, 1000), ...(error?.code ? { code: String(error.code).slice(0, 80) } : {}) },
      };
      try { await writeJob(directory, failed); } catch { /* Keep the source and stale receipt for recovery. */ }
    } finally {
      activeJobId = null;
      await releaseClaim(directory, owner).catch(() => {});
    }
  }

  async function pruneReceipts() {
    const { entries } = await scan();
    const completed = entries.filter(({ job }) => job.status === 'succeeded')
      .sort((left, right) => Date.parse(right.job.created_at) - Date.parse(left.job.created_at));
    for (const { directory } of completed.slice(IMPORT_QUEUE_LIMITS.receipts)) {
      await rm(directory, { recursive: true, force: true }).catch(() => {});
    }
  }

  async function cleanupIncoming() {
    let entries;
    try { entries = await readdir(root, { withFileTypes: true }); }
    catch (error) { if (error.code === 'ENOENT') return; throw error; }
    for (const entry of entries) {
      if (!entry.isDirectory() || !entry.name.startsWith('.incoming-')) continue;
      const directory = join(root, entry.name);
      const info = await lstat(directory).catch(() => null);
      if (info && Date.now() - info.mtimeMs > 24 * 60 * 60 * 1000) await rm(directory, { recursive: true, force: true }).catch(() => {});
    }
  }

  function finished() {
    worker = null;
    if (wakeRequested && !stopped) { wakeRequested = false; kick(); }
  }
  function kick(delayMs = 0) {
    if (stopped) return;
    if (worker) { wakeRequested = true; return; }
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      worker = run().catch(error => {
        lastError = { code: error.code || 'IMPORT_QUEUE_WORKER', message: String(error.message || error).slice(0, 600) };
      }).finally(finished);
    }, delayMs);
    timer.unref?.();
  }

  async function run() {
    while (!stopped) {
      const selected = await takeNext();
      if (!selected) break;
      await execute(selected);
    }
  }

  async function acceptPdf({ filename, body, maxBytes = IMPORT_QUEUE_LIMITS.pdf_bytes } = {}) {
    if (typeof filename !== 'string') fail('PDF 文件名无效。');
    const name = basename(filename);
    if (name !== filename || !/\.pdf$/i.test(name) || /[\x00-\x1f]/.test(name) || Buffer.byteLength(name) > 240) throw Object.assign(new Error('需要有效的 PDF 文件名。'), { status: 400 });
    if (!body || typeof body.getReader !== 'function') throw Object.assign(new Error('缺少 PDF 文件。'), { status: 400 });
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > IMPORT_QUEUE_LIMITS.pdf_bytes) fail('PDF 大小上限无效。');
    await ensureRoot();
    let incoming = await mkdtemp(join(root, '.incoming-'));
    await chmod(incoming, 0o700).catch(() => {});
    try {
      const digest = createHash('sha256');
      let size = 0;
      const limit = new Transform({
        transform(chunk, _encoding, callback) {
          size += chunk.length;
          if (size > maxBytes) { callback(Object.assign(new Error('PDF 超过 250 MiB 上限。'), { code: 'IMPORT_QUEUE_TOO_LARGE', status: 413 })); return; }
          digest.update(chunk);
          callback(null, chunk);
        },
      });
      await pipeline(
        Readable.fromWeb(body), limit,
        createWriteStream(join(incoming, name), { flags: 'wx', mode: 0o600, flush: true }),
        { signal: AbortSignal.timeout(180000) },
      );
      if (!size) throw Object.assign(new Error('PDF 文件为空。'), { status: 400 });
      const handle = await open(join(incoming, name), 'r');
      try {
        const head = Buffer.alloc(5);
        const { bytesRead } = await handle.read(head, 0, head.length, 0);
        if (bytesRead < 5 || head.toString('latin1') !== '%PDF-') throw Object.assign(new Error('当前内容不是 PDF 文件。'), { status: 400 });
      } finally { await handle.close(); }
      const used = await capacity();
      if (used.jobs + 1 > IMPORT_QUEUE_LIMITS.jobs || used.bytes + size > IMPORT_QUEUE_LIMITS.source_bytes) {
        throw Object.assign(new Error('后台解析队列已满，请等待已有任务解析或重试后再试；文件尚未保存。'), { code: 'IMPORT_QUEUE_FULL', status: 429 });
      }
      const id = `iq-${randomUUID().replaceAll('-', '').slice(0, 24)}`;
      const stamp = now();
      const job = {
        schema: SCHEMA, id, kind: 'pdf', status: 'queued', title: publicTitle(name),
        filename: name, source: name, bytes: size, sha256: digest.digest('hex'),
        created_at: stamp, updated_at: stamp, attempts: 0,
      };
      await writeJsonAtomic(incoming, 'job.json', job);
      const finalDirectory = join(root, id);
      const collision = await lstat(finalDirectory).then(() => true, error => { if (error.code === 'ENOENT') return false; throw error; });
      if (collision) fail('后台解析任务身份冲突，请重试。', 'IMPORT_QUEUE_ID_CONFLICT', 409);
      await renameAtomic(incoming, finalDirectory);
      incoming = '';
      await syncDirectory(root);
      kick();
      return { queued: true, job: publicJob(job) };
    } catch (error) {
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') throw Object.assign(new Error('保存 PDF 超时，文件尚未完整保存；请重试。'), { code: 'IMPORT_QUEUE_TIMEOUT', status: 408 });
      throw error;
    } finally {
      if (incoming) await rm(incoming, { recursive: true, force: true }).catch(() => {});
    }
  }

  async function enqueueArxiv({ arxiv, title = 'arXiv paper', itemId } = {}) {
    if (typeof arxiv !== 'string' || !ARXIV_ID.test(arxiv.trim())) fail('arXiv 标识无效。');
    const requested = arxiv.trim();
    const base = requested.replace(/v\d+$/, '');
    const targetItemId = typeof itemId === 'string' && /^[A-Za-z0-9_-]{1,160}$/.test(itemId) ? itemId : undefined;
    await ensureRoot();
    const { entries } = await scan();
    const matches = entries.filter(({ job }) => job.kind === 'url' && job.arxiv.replace(/v\d+$/, '') === base);
    const active = matches.find(({ job }) => job.status === 'queued' || job.status === 'processing');
    if (active) return { queued: true, job: publicJob(active.job) };
    const succeeded = matches.find(({ job }) => job.status === 'succeeded'
      && (!itemId || job.outcome?.items?.some(item => item.id === itemId)));
    if (succeeded) return { queued: false, already: true, job: publicJob(succeeded.job) };
    const failed = matches.find(({ job }) => job.status === 'failed');
    if (failed) {
      const updated = {
        ...failed.job, status: 'queued', updated_at: now(),
        ...(targetItemId ? { target_item_id: targetItemId } : {}),
      };
      delete updated.error;
      await writeJob(failed.directory, updated);
      kick();
      return { queued: true, job: publicJob(updated) };
    }
    const used = await capacity();
    if (used.jobs + 1 > IMPORT_QUEUE_LIMITS.jobs) {
      throw Object.assign(new Error('后台解析队列已满，请等待已有任务解析或重试后再试。'), { code: 'IMPORT_QUEUE_FULL', status: 429 });
    }
    let id, directory;
    for (;;) {
      id = `iq-${randomUUID().replaceAll('-', '').slice(0, 24)}`;
      directory = join(root, id);
      try { await mkdir(directory, { mode: 0o700 }); break; }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
    }
    const stamp = now();
    const cleanTitle = typeof title === 'string' ? title.trim().slice(0, 500) || 'arXiv paper' : 'arXiv paper';
    const job = {
      schema: SCHEMA, id, kind: 'url', status: 'queued', title: cleanTitle,
      arxiv: requested, url: `https://arxiv.org/abs/${requested}`, bytes: 0,
      ...(targetItemId ? { target_item_id: targetItemId } : {}),
      created_at: stamp, updated_at: stamp, attempts: 0,
    };
    try {
      await writeJsonAtomic(directory, 'job.json', job);
      await syncDirectory(root);
    } catch (error) {
      await rm(directory, { recursive: true, force: true }).catch(() => {});
      throw error;
    }
    kick();
    return { queued: true, job: publicJob(job) };
  }

  async function list({ limit = 20 } = {}) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) fail('后台解析列表数量需要在 1–50 之间。');
    const { entries, corrupt } = await scan();
    const rank = { processing: 0, queued: 1, failed: 2, succeeded: 3 };
    const sorted = [...entries].sort((left, right) =>
      rank[left.job.status] - rank[right.job.status]
      || Date.parse(right.job.created_at) - Date.parse(left.job.created_at));
    return {
      jobs: sorted.slice(0, limit).map(({ job }) => publicJob(job)),
      pending: entries.filter(({ job }) => job.status === 'queued' || job.status === 'processing').length,
      failed: entries.filter(({ job }) => job.status === 'failed').length,
      succeeded: entries.filter(({ job }) => job.status === 'succeeded').length,
      limits: { jobs: IMPORT_QUEUE_LIMITS.jobs, source_bytes: IMPORT_QUEUE_LIMITS.source_bytes, receipts: IMPORT_QUEUE_LIMITS.receipts },
      ...(corrupt ? { warnings: [`有 ${corrupt} 条后台解析记录无法读取，原文件已保留。`] } : {}),
      ...(lastError ? { error: lastError } : {}),
    };
  }

  async function retry({ id } = {}) {
    if (!ID.test(id || '')) fail('后台解析任务身份无效。');
    const directory = join(root, id);
    let job;
    try { job = await readJob(directory, id); }
    catch (error) { throw error; }
    if (!job) fail('后台解析任务不存在。', 'IMPORT_QUEUE_MISSING', 404);
    if (job.status === 'queued' || job.status === 'processing') return { job: publicJob(job) };
    if (job.status === 'succeeded') return { job: publicJob(job) };
    if (job.kind === 'pdf') {
      const source = join(directory, job.source);
      const info = await lstat(source).catch(() => null);
      if (!info || !info.isFile() || info.isSymbolicLink()) fail('已保存的原始 PDF 不存在，无法重试。', 'IMPORT_QUEUE_SOURCE_MISSING', 409);
    }
    const updated = { ...job, status: 'queued', updated_at: now() };
    delete updated.error;
    await writeJob(directory, updated);
    kick();
    return { job: publicJob(updated) };
  }

  async function discard({ id } = {}) {
    if (!ID.test(id || '')) fail('后台解析任务身份无效。');
    const directory = join(root, id);
    const job = await readJob(directory, id);
    if (!job) fail('后台解析任务不存在。', 'IMPORT_QUEUE_MISSING', 404);
    if (job.status === 'queued' || job.status === 'processing') fail('正在排队的解析任务不能移除，请等待完成。', 'IMPORT_QUEUE_ACTIVE', 409);
    await rm(directory, { recursive: true, force: true });
    return { removed: id };
  }

  async function start() {
    await ensureRoot();
    await cleanupIncoming();
    kick();
    return list({ limit: 1 });
  }

  async function dispose() {
    stopped = true;
    if (timer) { clearTimeout(timer); timer = null; }
    await worker;
  }

  async function idle() {
    if (timer) { clearTimeout(timer); timer = null; }
    if (!worker && !stopped) worker = run().catch(error => {
      lastError = { code: error.code || 'IMPORT_QUEUE_WORKER', message: String(error.message || error).slice(0, 600) };
    }).finally(finished);
    await worker;
  }

  if (autoStart) kick();
  return {
    acceptPdf, enqueueArxiv, list, retry, discard, start, dispose, idle,
    get activeJobId() { return activeJobId; },
  };
}
