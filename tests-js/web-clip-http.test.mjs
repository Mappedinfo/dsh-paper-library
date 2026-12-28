import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFetchHandler } from '../src/http.mjs';

const project = dirname(dirname(fileURLToPath(import.meta.url)));
const python = resolve(project, process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python');
const origin = 'http://127.0.0.1:43121';
const extensionOrigin = `chrome-extension://${'a'.repeat(32)}`;
const token = 'synthetic-extension-token-0123456789';

test('local extension bridge allows configured Chrome origins, preflight and token only', async t => {
  const root = await mkdtemp(join(tmpdir(), 'paper-library-extension-cors-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const handler = createFetchHandler({
    library: join(root, 'library'), python, localStateHome: join(root, 'state'),
    loopbackOnly: true, allowExtensionOrigins: true, extensionToken: token,
  });
  const preflight = await handler(new Request(`${origin}/api`, {
    method: 'OPTIONS', headers: {
      Origin: extensionOrigin, 'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type,x-paper-library-token',
    },
  }));
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), extensionOrigin);
  assert.match(preflight.headers.get('access-control-allow-headers'), /x-paper-library-token/);

  const denied = await handler(new Request(`${origin}/api`, {
    method: 'POST', headers: { Origin: extensionOrigin, 'Content-Type': 'application/json', 'X-Paper-Library-Token': 'wrong' },
    body: JSON.stringify({ action: 'status' }),
  }));
  assert.equal(denied.status, 401);
  assert.equal(denied.headers.get('access-control-allow-origin'), extensionOrigin);
  assert.equal((await denied.json()).ok, false);

  const evil = await handler(new Request(`${origin}/api`, {
    method: 'POST', headers: { Origin: 'https://example.invalid', 'Content-Type': 'application/json', 'X-Paper-Library-Token': token },
    body: JSON.stringify({ action: 'status' }),
  }));
  assert.equal(evil.status, 403);
});

test('extension clip request reaches the worker and saves content plus metadata', { skip: !existsSync(python) && 'Requires project .venv' }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'paper-library-extension-clip-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const library = join(root, 'library');
  const handler = createFetchHandler({
    library, python, localStateHome: join(root, 'state'),
    loopbackOnly: true, allowExtensionOrigins: true, extensionToken: token,
  });
  const clip = {
    url: 'https://journal.example/articles/42',
    canonical_url: 'https://journal.example/articles/42',
    title: 'Synthetic extension clip',
    authors: [{ literal: 'Ada Reader' }],
    published: '2026-03-04',
    excerpt: 'A synthetic abstract.',
    language: 'en',
    mode: 'page',
    text: 'The synthetic method compares twelve trips.',
    markdown: '# Synthetic extension clip\n\nThe synthetic method compares twelve trips.',
    selection: 'The synthetic method compares twelve trips.',
    html: '<article><h1>Synthetic extension clip</h1><p>The synthetic method compares twelve trips.</p></article>',
    blocks: [{ type: 'heading', level: 1, text: 'Synthetic extension clip' }, { type: 'paragraph', text: 'The synthetic method compares twelve trips.' }],
    captured_at: new Date().toISOString(),
    metadata: { type: 'article', title: 'Synthetic extension clip' },
  };
  const response = await handler(new Request(`${origin}/api`, {
    method: 'POST',
    headers: { Origin: extensionOrigin, 'Content-Type': 'application/json', 'X-Paper-Library-Token': token },
    body: JSON.stringify({ action: 'web_clip_import', clip }),
  }));
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(response.headers.get('access-control-allow-origin'), extensionOrigin);
  const body = await response.json();
  assert.equal(body.ok, true, JSON.stringify(body));
  const result = body.result;
  assert.equal(result.item.title, 'Synthetic extension clip');
  assert.equal(result.item.web_clips.length, 1);
  assert.ok(result.clip_id.startsWith('wc-'));
  assert.ok(result.source_id?.startsWith('ks-'));
  const stored = JSON.parse(await readFile(join(library, 'clips', result.clip_id, 'clip.json'), 'utf8'));
  assert.equal(stored.schema, 'paper-library.web-clip.v1');
  assert.equal(stored.text, clip.text);
  assert.equal(stored.metadata.DOI, undefined);
});

test('deferred PDF upload returns a saved job, then parses and attaches the PDF in the background', { skip: !existsSync(python) && 'Requires project .venv' }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'paper-library-extension-queued-pdf-'));
  const library = join(root, 'library');
  const handler = createFetchHandler({
    library, python, localStateHome: join(root, 'state'),
    loopbackOnly: true, allowExtensionOrigins: true, extensionToken: token,
  });
  t.after(async () => { await handler.disposeImportQueue?.(); await rm(root, { recursive: true, force: true }); });
  await handler.startImportQueue();
  const pdf = await readFile(join(project, 'docs', 'demo', 'guide.pdf'));
  const headers = { Origin: extensionOrigin, 'X-Paper-Library-Token': token };
  const upload = await handler(new Request(`${origin}/upload?filename=queued-guide.pdf&deferred=1`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/pdf' }, body: pdf,
  }));
  assert.equal(upload.status, 200, await upload.clone().text());
  assert.equal(upload.headers.get('access-control-allow-origin'), extensionOrigin);
  const saved = await upload.json();
  assert.equal(saved.ok, true, JSON.stringify(saved));
  assert.equal(saved.result.queued, true);
  assert.equal(saved.result.job.status, 'queued');
  assert.match(saved.result.job.id, /^iq-[a-f0-9]{24}$/);
  const inbox = join(library, '.paper-library', 'import-queue', saved.result.job.id, 'queued-guide.pdf');
  assert.deepEqual(await readFile(inbox), pdf);

  const api = payload => handler(new Request(`${origin}/api`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  }));
  let job;
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    const listing = await api({ action: 'import_queue_list', limit: 5 });
    assert.equal(listing.status, 200);
    const body = await listing.json();
    assert.equal(body.ok, true, JSON.stringify(body));
    job = body.result.jobs.find(item => item.id === saved.result.job.id);
    if (job?.status === 'succeeded' || job?.status === 'failed') break;
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  assert.equal(job?.status, 'succeeded', job?.error || JSON.stringify(job));
  assert.equal(job.pdf, true);
  assert.match(job.title, /Paper Library/);
  assert.equal(existsSync(inbox), false);
  const listed = await (await api({ action: 'list', limit: 5 })).json();
  assert.ok(listed.result.items.some(item => item.id === job.item_id && item.pdf === true));
});
