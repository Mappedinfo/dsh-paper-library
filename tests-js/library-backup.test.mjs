import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm, readFile, writeFile, mkdir, readdir, stat, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dispatch } from '../src/bridge.mjs';
import { createLocalStateStore } from '../src/local-state.mjs';
import { createAnnotationSnapshotStore } from '../src/harness/annotation-snapshots.mjs';
import { backupLibrary, restoreLibrary, windowsPathIssues } from '../src/library-backup.mjs';

const run = promisify(execFile);
const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const version = 'a'.repeat(64);
const sessionId = 'synthetic-session';
function snapshot(paperId) {
  return {
    paperId, sessionId, text: '**第 1 页 · 批注 note-1**\n\n> Source quote\n> Reader question', question: 'Explain this',
    annotation_refs: [{ id: 'note-1', version }],
    annotations: [{ id: 'note-1', version, page: 1, text: 'Source quote', comment: 'Reader question' }],
    coverage: { requested: 1, included: 1, total: 3, total_exact: true, all: false },
  };
}
async function fixture(t, { paper = false } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'paper-library-backup-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const library = join(root, 'library'), home = join(root, 'home'), target = join(root, 'restored'), backup = join(root, 'backup');
  await mkdir(join(library, 'pdfs'), { recursive: true });
  let paperId = 'synthetic-paper';
  if (paper) {
    const imported = await dispatch({ action: 'import', items: [{ id: 'synthetic-paper', title: 'Synthetic paper', type: 'article-journal' }] }, { library });
    paperId = imported.items[0].id;
  }
  return { root, library, home, target, backup, paperId };
}

test('whole-library backup restores papers, state, snapshot references and requests at a new path', async t => {
  const f = await fixture(t, { paper: true });
  await writeFile(join(f.library, 'pdfs', 'synthetic.pdf'), '%PDF-1.4 synthetic');
  const binding = { paperId: f.paperId, sessionId };
  const list = createLocalStateStore({ library: f.library, home: f.home });
  const snapshots = createAnnotationSnapshotStore({ library: f.library });
  const saved = await snapshots.save(snapshot(f.paperId));
  await snapshots.bindRequest('request-1', saved.id, binding);
  await mkdir(join(f.library, '.paper-library'), { recursive: true });
  await writeFile(join(f.library, '.paper-library', 'transient.tmp'), 'not part of the backup');
  const oldRecord = await list.put('companion:synthetic-paper', {
    records: [{ snapshot_id: saved.id, source_snapshot_ids: [saved.id], nested: { id: saved.id }, question: 'keep this' }],
  }, 0);

  const backedUp = await backupLibrary({ library: f.library, home: f.home, output: f.backup });
  assert.equal(backedUp.counts.state_records, 1);
  assert.equal(backedUp.counts.snapshots, 1);
  assert.equal(backedUp.counts.requests, 1);
  assert.ok(backedUp.counts.pdfs >= 1);
  const manifest = JSON.parse(await readFile(join(f.backup, 'manifest.json'), 'utf8'));
  assert.equal(manifest.schema, 'paper-library-backup');
  assert.equal(manifest.schema_version, 1);
  assert.equal(manifest.source.library, await realpath(f.library));
  assert.match(manifest.plugin.version, /^\d+\.\d+\.\d+/);
  assert.ok(manifest.files.some(file => file.path === 'library/pdfs/synthetic.pdf'));
  assert.ok(manifest.files.some(file => file.path === 'library/catalog.sqlite3'));
  assert.ok(!manifest.files.some(file => file.path.endsWith('.lock') || file.path.endsWith('.tmp')));
  assert.ok(!manifest.files.some(file => file.path.endsWith('catalog.sqlite3-wal') || file.path.endsWith('catalog.sqlite3-shm')));
  assert.ok(manifest.files.every(file => /^[a-f0-9]{64}$/.test(file.sha256)));

  const restored = await restoreLibrary({ backup: f.backup, library: f.target, home: f.home });
  assert.notEqual(restored.state_library_id, restored.previous_state_library_id);
  assert.equal(restored.state.records, 1);
  assert.equal(restored.state.snapshot_references, 1);
  assert.equal(restored.snapshots.rekeyed, 1);
  assert.equal(restored.requests.rekeyed, 1);
  assert.equal(restored.snapshot_ids_rebound, 1);

  const newList = createLocalStateStore({ library: f.target, home: f.home });
  const record = await newList.get('companion:synthetic-paper');
  const newId = record.value.records[0].snapshot_id;
  assert.notEqual(newId, saved.id);
  assert.deepEqual(record.value.records[0].source_snapshot_ids, [newId]);
  assert.equal(record.value.records[0].nested.id, newId);
  assert.equal(record.value.records[0].question, 'keep this');
  assert.notEqual(record.revision, oldRecord.revision);
  const newSnapshots = createAnnotationSnapshotStore({ library: f.target });
  assert.deepEqual(await newSnapshots.load(newId, binding), snapshot(f.paperId));
  assert.equal(await newSnapshots.findRequest('request-1', binding), newId);
  assert.equal(await readFile(join(f.target, 'pdfs', 'synthetic.pdf'), 'utf8'), '%PDF-1.4 synthetic');
  assert.deepEqual((await dispatch({ action: 'list' }, { library: f.target })).items.map(item => item.id), [f.paperId]);

  assert.equal((await list.get('companion:synthetic-paper')).value.records[0].snapshot_id, saved.id, 'the source library is not rewritten');
  assert.equal(await snapshots.load(saved.id, binding).then(value => value.paperId), f.paperId);
});

test('restore verifies checksums and refuses existing, non-empty or conflicting targets', async t => {
  const f = await fixture(t);
  await writeFile(join(f.library, 'pdfs', 'synthetic.pdf'), '%PDF-1.4 synthetic');
  await assert.rejects(backupLibrary({ library: f.library, home: f.home, output: join(f.library, 'inside-backup') }), /不能位于资料库内/);
  const result = await backupLibrary({ library: f.library, home: f.home, output: f.backup });
  await assert.rejects(backupLibrary({ library: f.library, home: f.home, output: f.backup }), /已存在/);

  await mkdir(f.target, { recursive: true });
  await writeFile(join(f.target, 'keep.txt'), 'keep');
  await assert.rejects(restoreLibrary({ backup: f.backup, library: f.target, home: f.home }), /非空/);
  assert.equal(await readFile(join(f.target, 'keep.txt'), 'utf8'), 'keep');

  const existingState = join(f.root, 'existing-state');
  await mkdir(existingState, { recursive: true });
  const state = createLocalStateStore({ library: existingState, home: f.home });
  const sentinel = await state.put('reader:sentinel', { keep: true }, 0);
  await assert.rejects(restoreLibrary({ backup: f.backup, library: existingState, home: f.home }), /状态目录已有记录/);
  assert.deepEqual(await createLocalStateStore({ library: existingState, home: f.home }).get('reader:sentinel'), sentinel);

  const manifestText = await readFile(join(f.backup, 'manifest.json'), 'utf8');
  const manifest = JSON.parse(manifestText);
  const pdf = manifest.files.find(file => file.path === 'library/pdfs/synthetic.pdf');
  assert.ok(pdf);
  const pdfPath = join(f.backup, ...pdf.path.split('/')), original = await readFile(pdfPath);
  await writeFile(pdfPath, 'tampered');
  await assert.rejects(restoreLibrary({ backup: f.backup, library: f.target, home: f.home }), /校验失败|大小或类型不符/);
  await writeFile(pdfPath, original);

  await writeFile(join(f.backup, 'unlisted.txt'), 'extra');
  await assert.rejects(restoreLibrary({ backup: f.backup, library: f.target, home: f.home }), /清单之外/);
  await rm(join(f.backup, 'unlisted.txt'));

  await writeFile(join(f.backup, 'manifest.json'), JSON.stringify({ ...manifest, counts: { ...manifest.counts, files: manifest.counts.files + 1 } }));
  await assert.rejects(restoreLibrary({ backup: f.backup, library: f.target, home: f.home }), /文件计数不一致/);
  await writeFile(join(f.backup, 'manifest.json'), manifestText);

  const fresh = join(f.root, 'fresh-target');
  assert.equal((await restoreLibrary({ backup: f.backup, library: fresh, home: f.home })).files, result.counts.files);
  assert.equal((await readdir(fresh)).length > 0, true);
  assert.equal((await stat(join(fresh, 'pdfs', 'synthetic.pdf'))).isFile(), true);
});

test('CLI backup and restore commands round-trip a synthetic library', async t => {
  const f = await fixture(t);
  const cli = ['src/cli.mjs'];
  const options = { cwd: projectRoot, env: process.env };
  const backupRun = await run(process.execPath, [...cli, 'backup', '--library', f.library, '--state-home', f.home, '--output', f.backup], options);
  const backupJson = JSON.parse(backupRun.stdout);
  assert.equal(backupJson.ok, true);
  assert.equal(backupJson.result.backup, f.backup);
  assert.equal((await stat(join(f.backup, 'manifest.json'))).isFile(), true);
  const restoreRun = await run(process.execPath, [...cli, 'restore', '--backup', f.backup, '--to', f.target, '--state-home', f.home], options);
  const restoreJson = JSON.parse(restoreRun.stdout);
  assert.equal(restoreJson.ok, true);
  assert.equal(restoreJson.result.library, await realpath(f.target));
  const help = await run(process.execPath, [...cli, 'restore', '--help'], options);
  assert.match(help.stdout, /整库恢复/);
  assert.match(help.stdout, /--to/);
});

test('backup portability checks identify Windows-incompatible relative paths', () => {
  assert.deepEqual(windowsPathIssues('library/latex-versions/v/sources/Forecasting?.pdf'), ['invalid-character']);
  assert.deepEqual(windowsPathIssues('library/notes/a:b*.json'), ['invalid-character']);
  assert.deepEqual(windowsPathIssues('library/CON.txt'), ['reserved-name']);
  assert.deepEqual(windowsPathIssues('library/COM1'), ['reserved-name']);
  assert.deepEqual(windowsPathIssues('library/CLOCK$'), ['reserved-name']);
  assert.deepEqual(windowsPathIssues('library/Report.'), ['trailing-character']);
  assert.deepEqual(windowsPathIssues('library/' + 'x'.repeat(256) + '.txt'), ['component-too-long']);
  assert.deepEqual(windowsPathIssues('library/notes/ordinary.pdf'), []);
});

test('backup manifest marks POSIX-only LaTeX snapshot names without renaming them', { skip: process.platform === 'win32' }, async t => {
  const f = await fixture(t);
  const sources = join(f.library, 'latex-versions', 'lv-' + 'a'.repeat(32), 'sources');
  await mkdir(sources, { recursive: true });
  await writeFile(join(sources, 'Forecasting?.pdf'), 'synthetic snapshot file');
  const result = await backupLibrary({ library: f.library, home: f.home, output: f.backup });
  assert.equal(result.portability.nonportable_count, 1);
  assert.deepEqual(result.portability.nonportable[0], {
    path: 'latex-versions/lv-' + 'a'.repeat(32) + '/sources/Forecasting?.pdf',
    reasons: ['invalid-character'],
  });
  assert.ok(result.warnings.some(warning => /Windows 不可移植/.test(warning)));
  const manifest = JSON.parse(await readFile(join(f.backup, 'manifest.json'), 'utf8'));
  assert.equal(manifest.portability.nonportable_count, 1);
  assert.equal(manifest.portability.truncated, false);
});

test('Windows restore rejects a manifest that declares nonportable paths before copying', { skip: process.platform !== 'win32' }, async t => {
  const f = await fixture(t);
  await backupLibrary({ library: f.library, home: f.home, output: f.backup });
  const manifestPath = join(f.backup, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.portability = {
    target_platform: 'windows', nonportable_count: 1, truncated: false,
    nonportable: [{ path: 'latex-versions/lv-' + 'a'.repeat(32) + '/sources/Forecasting?.pdf', reasons: ['invalid-character'] }],
  };
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  await assert.rejects(restoreLibrary({ backup: f.backup, library: f.target, home: f.home }), /Windows 不可移植路径/);
  await assert.rejects(stat(f.target), error => error.code === 'ENOENT');
});
