import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createImportQueue } from '../src/import-queue.mjs';

const pdf = Buffer.from('%PDF-1.4\nSynthetic queue fixture.\n');
const stream = bytes => new ReadableStream({
  start(controller) { controller.enqueue(bytes); controller.close(); },
});
const withTimeout = (promise, milliseconds = 10000) => Promise.race([
  promise,
  new Promise((_, reject) => setTimeout(() => reject(new Error('Timed out waiting for the synthetic queue worker.')), milliseconds).unref?.()),
]);

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'paper-import-queue-'));
  const library = join(root, 'library');
  await mkdir(library, { recursive: true });
  t.after(() => rm(root, { recursive: true, force: true }));
  const queue = createImportQueue({ library, process: async job => {
    await readFile(job.path);
    return { imported: 1, duplicates: 0, items: [{ id: 'paper-one', title: 'Queued paper', pdf: true, pdf_filename: 'Queued-paper.pdf' }], warnings: ['Synthetic warning'] };
  } });
  t.after(() => queue.dispose());
  return { root, library, queue, source: job => join(library, '.paper-library', 'import-queue', job.id, 'queued-paper.pdf') };
}

test('acceptPdf returns after durable save while a gated parse is still running', async t => {
  const root = await mkdtemp(join(tmpdir(), 'paper-import-queue-live-'));
  const library = join(root, 'library');
  await mkdir(library, { recursive: true });
  t.after(() => rm(root, { recursive: true, force: true }));
  let release, started;
  const gate = new Promise(resolve => { release = resolve; });
  const startedPromise = new Promise(resolve => { started = resolve; });
  const received = [];
  const saving = createImportQueue({
    library,
    process: async job => {
      received.push(job);
      started();
      await gate;
      return { imported: 1, duplicates: 0, items: [{ id: 'paper-one', title: 'Queued paper', pdf: true, pdf_filename: 'Queued-paper.pdf' }], warnings: ['Synthetic warning'] };
    },
  });
  t.after(() => saving.dispose());
  const accepted = await saving.acceptPdf({ filename: 'queued-paper.pdf', body: stream(pdf) });
  assert.equal(accepted.queued, true);
  assert.equal(accepted.job.status, 'queued');
  await withTimeout(startedPromise);
  assert.equal(received.length, 1);
  assert.deepEqual(await readFile(received[0].path), pdf);
  const during = await saving.list();
  assert.ok(['queued', 'processing'].includes(during.jobs[0].status));
  release();
  await saving.idle();
  const finished = (await saving.list()).jobs.find(job => job.id === accepted.job.id);
  assert.equal(finished.status, 'succeeded');
  assert.equal(finished.title, 'Queued paper');
  assert.equal(finished.item_id, 'paper-one');
  assert.deepEqual(finished.warnings, ['Synthetic warning']);
  await assert.rejects(readFile(received[0].path), { code: 'ENOENT' });
});

test('failed jobs keep their source PDF and explicit retry finishes them', async t => {
  let attempts = 0;
  const root = await mkdtemp(join(tmpdir(), 'paper-import-queue-retry-'));
  const library = join(root, 'library');
  await mkdir(library, { recursive: true });
  t.after(() => rm(root, { recursive: true, force: true }));
  const queue = createImportQueue({ library, process: async () => {
    attempts += 1;
    if (attempts === 1) throw new Error('Synthetic offline lookup');
    return { imported: 1, duplicates: 0, items: [{ id: 'paper-two', title: 'Retried paper', pdf: true }], warnings: [] };
  } });
  t.after(() => queue.dispose());
  const accepted = await queue.acceptPdf({ filename: 'queued-paper.pdf', body: stream(pdf) });
  await queue.idle();
  const source = join(library, '.paper-library', 'import-queue', accepted.job.id, 'queued-paper.pdf');
  let job = (await queue.list()).jobs.find(item => item.id === accepted.job.id);
  assert.equal(job.status, 'failed');
  assert.match(job.error, /offline lookup/);
  assert.deepEqual(await readFile(source), pdf);
  const retried = await queue.retry({ id: accepted.job.id });
  assert.equal(retried.job.status, 'queued');
  await queue.idle();
  job = (await queue.list()).jobs.find(item => item.id === accepted.job.id);
  assert.equal(job.status, 'succeeded');
  assert.equal(job.title, 'Retried paper');
  await assert.rejects(readFile(source), { code: 'ENOENT' });
  assert.equal(attempts, 2);
});

test('an interrupted processing claim is recovered and completed on the next start', async t => {
  const root = await mkdtemp(join(tmpdir(), 'paper-import-queue-recovery-'));
  const library = join(root, 'library');
  const id = `iq-${'a'.repeat(24)}`;
  const directory = join(library, '.paper-library', 'import-queue', id);
  await mkdir(directory, { recursive: true });
  t.after(() => rm(root, { recursive: true, force: true }));
  const timestamp = new Date().toISOString();
  const record = {
    schema: 1, id, kind: 'pdf', status: 'processing', title: 'Interrupted paper',
    filename: 'queued-paper.pdf', source: 'queued-paper.pdf', bytes: pdf.length,
    sha256: createHash('sha256').update(pdf).digest('hex'),
    created_at: timestamp, updated_at: timestamp, attempts: 1,
  };
  await writeFile(join(directory, 'queued-paper.pdf'), pdf);
  await writeFile(join(directory, 'job.json'), JSON.stringify(record));
  await writeFile(join(directory, 'claim'), JSON.stringify({ pid: 999999, owner: 'dead-synthetic-owner', at: timestamp }));
  let processed = 0;
  const queue = createImportQueue({ library, process: async job => {
    processed += 1;
    assert.equal(job.id, id);
    return { imported: 1, duplicates: 0, items: [{ id: 'paper-three', title: 'Recovered paper', pdf: true }], warnings: [] };
  } });
  t.after(() => queue.dispose());
  await queue.start();
  await queue.idle();
  const job = (await queue.list()).jobs.find(item => item.id === id);
  assert.equal(processed, 1);
  assert.equal(job.status, 'succeeded');
  assert.equal(job.title, 'Recovered paper');
});

test('non-PDF bytes are rejected before a durable job is created', async t => {
  const { queue } = await fixture(t);
  await assert.rejects(queue.acceptPdf({ filename: 'queued-paper.pdf', body: stream(Buffer.from('not a pdf')) }), /不是 PDF/);
  assert.deepEqual((await queue.list()).jobs, []);
});
