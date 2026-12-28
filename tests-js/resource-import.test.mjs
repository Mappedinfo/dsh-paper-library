import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dispatch, core, projectRoot } from '../src/bridge.mjs';
import { createFetchHandler } from '../src/http.mjs';

const resolver = async () => [{ address: '93.184.215.14', family: 4 }];
const response = (body, headers = {}, statusCode = 200) => ({ statusCode, headers, body: Readable.from([Buffer.from(body)]), close() { this.body.destroy(); } });
const html = { 'content-type': 'text/html' };
async function temporary(t) {
  const root = await mkdtemp(join(tmpdir(), 'paper-resource-import-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return { root, library: join(root, 'library'), python: join(projectRoot, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python') };
}
const newsHtml = '<html><head><title>City news</title><meta property="og:title" content="Mayor announces transit plan"></head><body><nav>Home About</nav><article><h1>Mayor announces transit plan</h1><p>First paragraph with <a href="https://news.example/a">a link</a>.</p><p>Second paragraph.</p></article><footer>Copyright</footer></body></html>';
const reportHtml = '<html><head><title>Annual Report 2026</title></head><body><main><h1>Annual Report 2026</h1><p>Report body paragraph.</p></main></body></html>';

test('headless URL import keeps a webpage body and HTML snapshot, deduplicates by URL, and filters by type', async t => {
  const f = await temporary(t), fetchOptions = { resolver, transport: async () => response(newsHtml, html) };
  const imported = await dispatch({ action: 'import', url: 'https://news.example/story' }, { library: f.library, fetchOptions });
  const item = imported.items[0];
  assert.equal(imported.imported, 1);
  assert.equal(item.type, 'webpage');
  assert.equal(item.pdf, false);
  assert.equal(item.URL, 'https://news.example/story');
  assert.equal(item.web_clips.length, 1);
  assert.deepEqual(imported.warnings, [], 'a webpage does not warn about its expected lack of a PDF');
  assert.ok(item.web_clips[0].files.html && item.web_clips[0].files.markdown);
  const clipFiles = await readdir(join(f.library, 'clips'));
  const markdown = await readFile(join(f.library, 'clips', clipFiles[0], 'content.md'), 'utf8');
  assert.match(markdown, /^# Mayor announces transit plan/m);
  assert.match(markdown, /First paragraph with \[a link\]\(https:\/\/news\.example\/a\)\./);
  assert.match(markdown, /Second paragraph\./);
  assert.doesNotMatch(markdown, /Home About|Copyright/);
  const snapshot = await readFile(join(f.library, 'clips', clipFiles[0], 'snapshot.html'), 'utf8');
  assert.match(snapshot, /<h1>Mayor announces transit plan<\/h1>/);
  assert.match(snapshot, /Second paragraph/);

  const again = await dispatch({ action: 'import', url: 'https://news.example/story' }, { library: f.library, fetchOptions });
  assert.equal(again.duplicates, 1);
  assert.equal(again.items[0].id, item.id);
  assert.equal((await core({ action: 'resource_list', type: 'webpage' }, { library: f.library })).total, 1);
  assert.equal((await core({ action: 'resource_list', type: 'report' }, { library: f.library })).total, 0);
  const handler = createFetchHandler({ library: f.library, localStateHome: join(f.root, 'state') });
  const filtered = await handler(new Request('http://localhost/api', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'catalog_resource_list', kind: 'all', type: 'webpage' }) }));
  const payload = await filtered.json();
  assert.equal(payload.ok, true);
  assert.equal(payload.result.total, 1);
  assert.equal(payload.result.items[0].id, item.id);
  const none = await handler(new Request('http://localhost/api', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'catalog_resource_list', kind: 'all', type: 'report' }) }));
  assert.equal((await none.json()).result.total, 0);
});

test('explicit report import accepts a PDF or an HTML page with a snapshot', async t => {
  const f = await temporary(t);
  const pdf = await dispatch({ action: 'import', path: join(projectRoot, 'docs/demo/guide.pdf'), type: 'report' }, {
    library: join(f.root, 'pdf-report'), python: f.python,
    fetchOptions: { resolver: async () => { throw new Error('Synthetic offline metadata lookup'); } },
  });
  assert.equal(pdf.items[0].type, 'report');
  assert.equal(pdf.items[0].pdf, true);
  assert.notEqual(pdf.items[0].parse?.status, 'verified-metadata', 'an explicit UI type does not verify the PDF bibliography');
  const page = await dispatch({ action: 'import', url: 'https://reports.example/annual-2026', type: 'report', genre: 'Annual report' }, {
    library: f.library, fetchOptions: { resolver, transport: async () => response(reportHtml, html) },
  });
  assert.equal(page.items[0].type, 'report');
  assert.equal(page.items[0].genre, 'Annual report');
  assert.equal(page.items[0].pdf, false);
  assert.equal(page.items[0].web_clips.length, 1);
  assert.deepEqual(page.warnings, [], 'a report page with a snapshot does not warn about its expected lack of a PDF');
  assert.equal((await core({ action: 'resource_list', type: 'report' }, { library: f.library })).total, 1);
});

test('DataCite dataset DOI and repository URL route to the dataset catalog and can link to a paper', async t => {
  const f = await temporary(t);
  const record = { data: { attributes: {
    doi: '10.1234/heat28', titles: [{ title: 'HEAT28 synthetic dataset' }], types: { resourceTypeGeneral: 'Dataset' },
    publicationYear: 2026, publisher: 'Synthetic Repository', version: '1.0', creators: [{ name: 'Synthetic Lab', nameType: 'Organizational' }],
    descriptions: [{ description: 'Synthetic dataset abstract', descriptionType: 'Abstract' }],
  } } };
  const fetchOptions = { resolver, transport: async ({ url }) => {
    if (url.hostname === 'api.crossref.org') return response('{}', {}, 404);
    if (url.hostname === 'api.datacite.org') return response(JSON.stringify(record));
    return response('', {}, 404);
  } };
  const imported = await dispatch({ action: 'import', doi: '10.1234/heat28' }, { library: f.library, fetchOptions });
  const dataset = imported.items[0];
  assert.equal(dataset.resource_kind, 'dataset');
  assert.equal(dataset.type, 'dataset');
  assert.equal(dataset.version, '1.0');
  assert.equal(dataset.DOI, '10.1234/heat28');
  assert.ok(imported.warnings.some(warning => /version retained/.test(warning)));
  const exported = await core({ action: 'resource_export', kind: 'dataset' }, { library: f.library });
  assert.equal(exported.items[0].resource_kind, 'dataset');
  assert.equal(exported.items[0].type, 'dataset');
  assert.equal(exported.items[0].version, '1.0');
  const listed = await core({ action: 'resource_list', kind: 'dataset', type: 'dataset' }, { library: f.library });
  assert.equal(listed.total, 1);
  assert.equal(listed.items[0].id, dataset.id);
  const paper = await core({ action: 'create', metadata: { title: 'Synthetic dataset user', type: 'article-journal' } }, { library: f.library });
  const linked = await dispatch({ action: 'dataset_link_put', paper_id: paper.id, dataset_id: dataset.id, relation: 'mentions', evidence: [{ quote: 'The dataset is mentioned' }], expected_revision: 0 }, { library: f.library });
  assert.equal(linked.dataset_id, dataset.id);
  assert.equal((await core({ action: 'dataset_link_list', dataset_id: dataset.id }, { library: f.library })).total, 1);

  const datasetPage = '<html><head><title>Repository dataset</title><script type="application/ld+json">{"@type":"Dataset","name":"Repository dataset","version":"2.0","creator":{"name":"Synthetic Lab"},"publisher":{"name":"Repository"},"datePublished":"2026-01-02"}</script></head><body><p>Dataset landing</p></body></html>';
  const repo = await dispatch({ action: 'import', url: 'https://repository.example/dataset/heat28' }, { library: join(f.root, 'repo'), fetchOptions: { resolver, transport: async () => response(datasetPage, html) } });
  assert.equal(repo.items[0].resource_kind, 'dataset');
  assert.equal(repo.items[0].version, '2.0');
});

test('OpenReview URLs create a metadata-only working paper and later status changes update the same record', async t => {
  const f = await temporary(t);
  const forumId = 'SyntheticForum2027';
  let accepted = false;
  const fetchOptions = { resolver, transport: async ({ url }) => {
    if (url.hostname !== 'api2.openreview.net') return response('', {}, 404);
    const venue = accepted ? 'ICLR 2027 Poster' : 'Submitted to ICLR 2027';
    const venueid = accepted ? 'ICLR.cc/2027/Conference' : 'ICLR.cc/2027/Conference/Submission';
    return response(JSON.stringify({ notes: [{ id: forumId, forum: forumId, pdate: Date.parse('2026-12-01'), content: {
      title: { value: 'Synthetic under-review paper' }, authors: { value: ['Anonymous Authors'] },
      venue: { value: venue }, venueid: { value: venueid },
    } }] }));
  } };
  const first = await dispatch({ action: 'import', url: `https://openreview.net/forum?id=${forumId}` }, { library: f.library, fetchOptions });
  const item = first.items[0];
  assert.equal(item.type, 'article');
  assert.equal(item.genre, 'Preprint');
  assert.equal(item.review_status, 'under-review');
  assert.equal(item.pdf, false);
  assert.equal(item.author, undefined, 'anonymous authors are not invented');
  assert.equal(item.archive, 'OpenReview');
  assert.equal(item.archive_location, forumId);
  assert.equal(item.source_id, `openreview:${forumId}`);
  assert.equal(item.venue, 'Submitted to ICLR 2027');
  assert.equal(item.publication_versions.length, 1);
  assert.equal((await core({ action: 'resource_list', type: 'working-paper' }, { library: f.library })).items[0].id, item.id);
  assert.equal((await core({ action: 'resource_list', type: 'preprint' }, { library: f.library })).items[0].id, item.id);

  accepted = true;
  const updated = await dispatch({ action: 'import', url: `https://openreview.net/forum?id=${forumId}` }, { library: f.library, fetchOptions });
  assert.equal(updated.duplicates, 1);
  assert.equal(updated.items[0].id, item.id);
  assert.equal(updated.items[0].review_status, 'accepted');
  assert.equal(updated.items[0].venue, 'ICLR 2027 Poster');
  assert.equal((await core({ action: 'resource_list', kind: 'paper' }, { library: f.library })).total, 1);
});

test('an OpenReview challenge still registers a truthful metadata-only source record', async t => {
  const f = await temporary(t), id = 'SyntheticChallengeForum';
  let available = false;
  const fetchOptions = { resolver, transport: async () => available
    ? response(JSON.stringify({ notes: [{ id, forum: id, pdate: Date.parse('2026-12-01'), content: {
      title: { value: 'Synthetic recovered working paper' }, authors: { value: ['Ada Reader', 'Anonymous Authors'] },
      venue: { value: 'ICLR 2027 Poster' }, venueid: { value: 'ICLR.cc/2027/Conference' },
    } }] }), { 'content-type': 'application/json' })
    : response(JSON.stringify({ name: 'ChallengeRequiredError', message: 'Challenge verification required' }), { 'content-type': 'application/json' }, 403) };
  const imported = await dispatch({ action: 'import', url: `https://openreview.net/forum?id=${id}` }, { library: f.library, fetchOptions });
  const item = imported.items[0];
  assert.equal(item.type, 'article');
  assert.equal(item.genre, 'Preprint');
  assert.equal(item.review_status, 'unknown');
  assert.equal(item.title, `OpenReview submission ${id}`);
  assert.equal(item.author, undefined);
  assert.equal(item.venue, undefined);
  assert.equal(item.pdf, false);
  assert.equal(item.archive_location, id);
  assert.ok(imported.warnings.some(warning => /暂不可用/.test(warning)));
  assert.equal((await core({ action: 'resource_list', type: 'working-paper' }, { library: f.library })).total, 1);
  const updated = await dispatch({ action: 'import', url: `https://openreview.net/forum?id=${id}`, review_status: 'under-review', venue: 'ICLR 2027 Conference Submission' }, { library: f.library, fetchOptions });
  assert.equal(updated.duplicates, 1);
  assert.equal(updated.items[0].id, item.id);
  assert.equal(updated.items[0].review_status, 'under-review');
  assert.equal(updated.items[0].venue, 'ICLR 2027 Conference Submission');
  assert.equal((await core({ action: 'resource_list', kind: 'paper' }, { library: f.library })).total, 1);

  available = true;
  const recovered = await dispatch({ action: 'import', url: `https://openreview.net/forum?id=${id}` }, { library: f.library, fetchOptions });
  assert.equal(recovered.duplicates, 1);
  assert.equal(recovered.items[0].id, item.id);
  assert.equal(recovered.items[0].title, 'Synthetic recovered working paper');
  assert.deepEqual(recovered.items[0].author, [{ literal: 'Ada Reader' }]);
  assert.equal(recovered.items[0].review_status, 'accepted');
  assert.equal(recovered.items[0].venue, 'ICLR 2027 Poster');
  assert.equal((await core({ action: 'resource_list', kind: 'paper' }, { library: f.library })).total, 1);
});

test('typed webpages and reports export as their CSL types and join paper and project associations', async t => {
  const f = await temporary(t);
  const imported = await dispatch({ action: 'import', items: [
    { type: 'webpage', title: 'Synthetic news page', URL: 'https://news.example/story', issued: { 'date-parts': [[2026, 12, 1]] }, author: [{ literal: 'Example Newsroom' }], publisher: 'Example News' },
    { type: 'report', title: 'Synthetic annual report', author: [{ literal: 'Example Institute' }], issued: { 'date-parts': [[2026]] }, publisher: 'Example Institute', genre: 'Technical report' },
    { type: 'article-journal', title: 'Synthetic related article', author: [{ literal: 'Example Researcher' }], issued: { 'date-parts': [[2026]] } },
  ] }, { library: f.library });
  assert.deepEqual(imported.items.map(item => item.type), ['webpage', 'report', 'article-journal']);
  const [web, report, article] = imported.items;
  const csl = await dispatch({ action: 'cite', ids: [web.id, report.id], format: 'csl-json' }, { library: f.library });
  assert.deepEqual(JSON.parse(csl.text).map(item => item.type), ['webpage', 'report']);
  const biblatex = await dispatch({ action: 'cite', ids: [web.id, report.id], format: 'biblatex' }, { library: f.library });
  assert.match(biblatex.text, /@online\{/);
  assert.match(biblatex.text, /@report\{/);
  const linked = await dispatch({ action: 'link', source: web.id, target: article.id, relation: 'related', note: 'Synthetic news-to-paper association' }, { library: f.library });
  assert.equal(linked.relation, 'related');
  const project = await dispatch({ action: 'project_create', title: 'Synthetic report project' }, { library: f.library });
  const projectLinked = await dispatch({ action: 'project_link', id: project.project.id, paper_id: report.id }, { library: f.library });
  assert.equal(projectLinked.linked, true);
  assert.equal((await core({ action: 'resource_list', kind: 'all', type: 'webpage' }, { library: f.library })).total, 1);
  assert.equal((await core({ action: 'resource_list', kind: 'all', type: 'report' }, { library: f.library })).total, 1);
});

test('web_clip_import accepts a headless URL or caller-provided HTML without the Chrome extension', async t => {
  const f = await temporary(t);
  const urlOnly = await dispatch({ action: 'web_clip_import', url: 'https://news.example/clip' }, { library: join(f.root, 'url'), fetchOptions: { resolver, transport: async () => response(newsHtml, html) } });
  assert.equal(urlOnly.item.type, 'webpage');
  assert.equal(urlOnly.clip.files.html.includes('snapshot.html'), true);
  const htmlOnly = await dispatch({ action: 'web_clip_import', url: 'https://blog.example/post', html: newsHtml, source: { kind: 'agent' } }, { library: join(f.root, 'html') });
  assert.equal(htmlOnly.item.type, 'webpage');
  assert.equal((await core({ action: 'resource_list', type: 'webpage' }, { library: join(f.root, 'html') })).total, 1);
});
