import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const project = dirname(dirname(fileURLToPath(import.meta.url)));
const extension = join(project, 'chrome-extension');
const extractorSource = await readFile(join(extension, 'content', 'extract-core.js'), 'utf8');

function extract(html, options = {}) {
  const dom = new JSDOM(html, { url: options.url || 'https://journal.example/articles/42', runScripts: 'outside-only' });
  dom.window.eval(extractorSource);
  return JSON.parse(JSON.stringify(dom.window.PaperLibraryClipperExtract.extractDocument(dom.window.document, options)));
}

test('Chrome extension manifest and local assets are complete', async () => {
  const manifest = JSON.parse(await readFile(join(extension, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.action.default_popup, 'popup.html');
  assert.equal(manifest.background.service_worker, 'background.js');
  assert.ok(manifest.permissions.includes('scripting'));
  assert.ok(manifest.permissions.includes('storage'));
  assert.ok(manifest.permissions.includes('alarms'));
  assert.ok(manifest.host_permissions.includes('<all_urls>'));
  assert.ok(manifest.content_scripts.some(script => script.js.includes('content/extract-core.js')));
  for (const path of [
    'background.js', 'popup.html', 'popup.css', 'popup.js',
    'content/extract-core.js', 'content/extract.js',
    'icons/icon16.png', 'icons/icon32.png', 'icons/icon48.png', 'icons/icon128.png',
  ]) {
    assert.ok((await stat(join(extension, path))).size > 0, `${path} must exist`);
  }
  const popup = await readFile(join(extension, 'popup.html'), 'utf8');
  assert.equal(/<script(?![^>]*\bsrc=)/i.test(popup), false, 'popup must not use inline scripts under MV3 CSP');
  assert.equal(/<style\b/i.test(popup), false, 'popup styles stay in popup.css');
});

test('extractor reads metadata and the main article without navigation or scripts', () => {
  const clip = extract(`<!doctype html><html lang="en"><head>
    <title>Fallback page title</title>
    <meta name="citation_title" content="Synthetic citation title">
    <meta name="citation_author" content="Ada Reader">
    <meta name="citation_author" content="Lin Writer">
    <meta name="citation_doi" content="https://doi.org/10.1234/Synthetic.Clip">
    <meta name="citation_publication_date" content="2026-03-04">
    <meta property="og:site_name" content="Synthetic Journal">
    <meta name="description" content="A synthetic abstract.">
    <link rel="canonical" href="/articles/42">
    <script type="application/ld+json">{"@type":"NewsArticle","headline":"JSON title","author":{"@type":"Person","givenName":"Ada","familyName":"Reader"}}</script>
  </head><body>
    <nav>Navigation should not be clipped</nav>
    <article>
      <h1>Synthetic article heading</h1>
      <p onclick="evil()">The synthetic method compares twelve trips across two districts.</p>
      <p>Second paragraph records that evidence supports only the observed sample.</p>
      <aside>Sidebar noise should not be clipped</aside>
    </article>
    <footer>Footer noise</footer>
    <script>window.evil = true</script>
  </body></html>`);
  assert.equal(clip.title, 'Synthetic citation title');
  assert.deepEqual(clip.authors, [{ literal: 'Ada Reader' }, { literal: 'Lin Writer' }]);
  assert.equal(clip.doi, '10.1234/synthetic.clip');
  assert.equal(clip.published, '2026-03-04');
  assert.equal(clip.site_name, 'Synthetic Journal');
  assert.equal(clip.excerpt, 'A synthetic abstract.');
  assert.equal(clip.language, 'en');
  assert.equal(clip.canonical_url, 'https://journal.example/articles/42');
  assert.equal(clip.mode, 'page');
  assert.match(clip.text, /compares twelve trips/);
  assert.match(clip.text, /Second paragraph/);
  assert.doesNotMatch(clip.text, /Navigation should not|Sidebar noise|Footer noise|window\.evil/);
  assert.match(clip.markdown, /^# Synthetic article heading/m);
  assert.match(clip.html, /Synthetic article heading/);
  assert.doesNotMatch(clip.html, /onclick=|window\.evil|<nav|Footer noise/i);
  assert.ok(clip.blocks.some(block => block.type === 'heading' && block.level === 1));
  assert.equal(clip.metadata.type, 'article');
  assert.equal(clip.metadata.DOI, '10.1234/synthetic.clip');
  assert.ok(clip.selection.length === 0);
});

test('extractor falls back to JSON-LD and keeps selection-only clips bounded to the selection', () => {
  const html = `<!doctype html><html lang="fr"><head>
    <title>Ignored title</title>
    <script type="application/ld+json">{"@graph":[{"@type":"WebSite","name":"Site"},{"@type":"ScholarlyArticle","name":"JSON-LD article title","author":[{"@type":"Person","givenName":"Ada","familyName":"Reader"}],"datePublished":"2025-11-09T08:00:00Z","description":"<p>JSON-LD abstract</p>","identifier":{"@type":"PropertyValue","value":"10.5555/jsonld.article"}}]}</script>
  </head><body><main><p>Main page body that should not appear in selection mode.</p></main></body></html>`;
  const metadata = extract(html);
  assert.equal(metadata.title, 'JSON-LD article title');
  assert.deepEqual(metadata.authors, [{ given: 'Ada', family: 'Reader' }]);
  assert.equal(metadata.doi, '10.5555/jsonld.article');
  assert.equal(metadata.published, '2025-11-09');
  assert.equal(metadata.excerpt, 'JSON-LD abstract');
  assert.equal(metadata.language, 'fr');

  const selected = extract(html, { selectionOnly: true, selectionText: 'Selected synthetic sentence.' });
  assert.equal(selected.mode, 'selection');
  assert.equal(selected.text, 'Selected synthetic sentence.');
  assert.equal(selected.markdown, 'Selected synthetic sentence.');
  assert.equal(selected.html, '');
  assert.doesNotMatch(selected.text, /Main page body/);
});

test('extractor records arXiv identity and its declared PDF link for automatic follow-up', () => {
  const html = `<!doctype html><html lang="en"><head>
    <title>arXiv page</title>
    <meta name="citation_title" content="Long Short-Term Memory-Networks for Machine Reading">
    <meta name="citation_author" content="Cheng, Jianpeng">
    <meta name="citation_arxiv_id" content="1601.06733">
    <meta name="citation_pdf_url" content="https://arxiv.org/pdf/1601.06733">
    <link rel="canonical" href="https://arxiv.org/abs/1601.06733">
  </head><body><main><p>Synthetic arXiv abstract page.</p></main></body></html>`;
  const clip = extract(html, { url: 'https://arxiv.org/abs/1601.06733' });
  assert.equal(clip.arxiv_id, '1601.06733');
  assert.equal(clip.pdf_url, 'https://arxiv.org/pdf/1601.06733');
  assert.equal(clip.metadata.archive, 'arXiv');
  assert.equal(clip.metadata.archive_location, '1601.06733');
});

test('popup initializes from extension settings and sends a clip request', async () => {
  const popupHtml = await readFile(join(extension, 'popup.html'), 'utf8');
  const popupSource = await readFile(join(extension, 'popup.js'), 'utf8');
  const dom = new JSDOM(popupHtml, { url: 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/popup.html', runScripts: 'outside-only' });
  const calls = [];
  dom.window.chrome = {
    runtime: {
      getManifest: () => ({ version: '0.6.0' }),
      sendMessage: async message => {
        calls.push(message);
        if (message.type === 'paper-library:settings-get') return { ok: true, settings: { mode: 'dsh', dshOrigin: 'http://127.0.0.1:3080', localEndpoint: 'http://127.0.0.1:43121', localToken: '' } };
        if (message.type === 'paper-library:clip') return { ok: true, kind: 'page', title: 'Synthetic result', result: { clip: { text_characters: 42, files: { html: 'snapshot' } }, source_id: 'ks-synthetic' } };
        return { ok: true };
      },
    },
    tabs: { query: async () => [{ id: 7, title: 'Synthetic tab', url: 'https://example.org/article' }] },
  };
  dom.window.eval(popupSource);
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(dom.window.document.getElementById('page-title').textContent, 'Synthetic tab');
  assert.equal(dom.window.document.getElementById('mode-badge').textContent, 'DSH');
  assert.equal(dom.window.document.getElementById('clip-page').textContent, '剪藏整页');
  assert.equal(dom.window.document.getElementById('clip-page').disabled, false);
  dom.window.document.getElementById('clip-page').click();
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.ok(calls.some(message => message.type === 'paper-library:clip' && message.tabId === 7 && message.mode === 'page'));
  assert.equal(dom.window.document.getElementById('result').hidden, false);
  assert.match(dom.window.document.getElementById('result-detail').textContent, /42/);
});

test('popup reports a saved PDF job immediately and exposes retry for failed parsing', async t => {
  const popupHtml = await readFile(join(extension, 'popup.html'), 'utf8');
  const popupSource = await readFile(join(extension, 'popup.js'), 'utf8');
  const dom = new JSDOM(popupHtml, { url: 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/popup.html', runScripts: 'outside-only' });
  t.after(() => dom.window.close());
  const calls = [];
  const job = { id: `iq-${'a'.repeat(24)}`, kind: 'pdf', status: 'queued', title: 'Queued PDF', filename: '1706.03762.pdf', bytes: 2048, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), attempts: 0 };
  let listing = { ok: true, jobs: [{ ...job, status: 'processing' }], pending: 1, failed: 0, succeeded: 0 };
  dom.window.chrome = {
    runtime: {
      getManifest: () => ({ version: '0.6.0' }),
      sendMessage: async message => {
        calls.push(message);
        if (message.type === 'paper-library:settings-get') return { ok: true, settings: { mode: 'dsh', dshOrigin: 'http://127.0.0.1:3080', localEndpoint: 'http://127.0.0.1:43121', localToken: '' } };
        if (message.type === 'paper-library:clip') return { ok: true, kind: 'pdf', title: 'Queued PDF', result: { queued: true, job } };
        if (message.type === 'paper-library:jobs-list') return listing;
        if (message.type === 'paper-library:jobs-retry') return { ok: true, job };
        return { ok: true };
      },
    },
    tabs: { query: async () => [{ id: 9, title: 'Queued PDF', url: 'https://arxiv.org/pdf/1706.03762' }] },
  };
  dom.window.eval(popupSource);
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(dom.window.document.getElementById('clip-page').textContent, '导入 PDF 到文献库');
  dom.window.document.getElementById('clip-page').click();
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.ok(calls.some(message => message.type === 'paper-library:clip' && message.mode === 'pdf'));
  assert.equal(dom.window.document.getElementById('result-kicker').textContent, 'PDF 已保存，后台解析中');
  assert.match(dom.window.document.getElementById('result-detail').textContent, /后台继续/);
  assert.equal(dom.window.document.getElementById('status').textContent, 'PDF 已保存，后台解析中');
  assert.equal(dom.window.document.getElementById('jobs-panel').hidden, false);
  assert.match(dom.window.document.getElementById('jobs-list').textContent, /Queued PDF.*解析中/s);

  listing = { ok: true, jobs: [{ ...job, status: 'failed', error: 'Synthetic parse failure' }], pending: 0, failed: 1, succeeded: 0 };
  dom.window.document.getElementById('jobs-refresh').click();
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.match(dom.window.document.getElementById('jobs-list').textContent, /Synthetic parse failure/);
  const retry = dom.window.document.querySelector('button[data-retry]');
  assert.ok(retry);
  retry.click();
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.ok(calls.some(message => message.type === 'paper-library:jobs-retry' && message.id === job.id));
});

test('popup reports the automatic arXiv PDF follow-up started by a webpage clip', async t => {
  const popupHtml = await readFile(join(extension, 'popup.html'), 'utf8');
  const popupSource = await readFile(join(extension, 'popup.js'), 'utf8');
  const dom = new JSDOM(popupHtml, { url: 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/popup.html', runScripts: 'outside-only' });
  t.after(() => dom.window.close());
  const job = { id: `iq-${'b'.repeat(24)}`, kind: 'url', status: 'queued', title: 'Long Short-Term Memory-Networks for Machine Reading', arxiv: '1601.06733', bytes: 0, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), attempts: 0 };
  dom.window.chrome = {
    runtime: {
      getManifest: () => ({ version: '0.7.0' }),
      sendMessage: async message => {
        if (message.type === 'paper-library:settings-get') return { ok: true, settings: { mode: 'dsh', dshOrigin: 'http://127.0.0.1:3080', localEndpoint: 'http://127.0.0.1:43121', localToken: '' } };
        if (message.type === 'paper-library:clip') return { ok: true, kind: 'page', title: job.title, result: { clip: { text_characters: 42, files: { html: 'snapshot' } }, source_id: 'ks-synthetic', pdf_followup: { queued: true, job } } };
        if (message.type === 'paper-library:jobs-list') return { ok: true, jobs: [job], pending: 1, failed: 0, succeeded: 0 };
        return { ok: true };
      },
    },
    tabs: { query: async () => [{ id: 11, title: job.title, url: 'https://arxiv.org/abs/1601.06733' }] },
  };
  dom.window.eval(popupSource);
  await new Promise(resolve => setTimeout(resolve, 30));
  dom.window.document.getElementById('clip-page').click();
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(dom.window.document.getElementById('status').textContent, '网页已剪藏，arXiv PDF 后台导入中');
  assert.match(dom.window.document.getElementById('result-detail').textContent, /自动开始导入对应 arXiv PDF/);
  assert.equal(dom.window.document.getElementById('jobs-panel').hidden, false);
  assert.match(dom.window.document.getElementById('jobs-list').textContent, /arXiv PDF 后台导入队列/);
});
