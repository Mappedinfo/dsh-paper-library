/** 离线检查文档构建，不启动浏览器。 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const project = dirname(dirname(fileURLToPath(import.meta.url)));
const docs = join(project, '_site/docs');
const origin = 'https://mappedinfo.github.io';
const base = new URL('/dsh-paper-library/docs/', origin);
const index = JSON.parse(await readFile(join(docs, '_assets/search.json'), 'utf8'));
const checks = [];
function pass(label) { checks.push(label); console.log(`PASS ${label}`); }

const markdown = ['README.md', 'README.en.md', ...(await readdir(join(project, 'docs'), { recursive: true }))
  .filter(path => path.endsWith('.md')).map(path => 'docs/' + path.replaceAll('\\','/'))];
assert.equal(index.count, markdown.length);
assert.equal(new Set(index.entries.map(entry => entry.href)).size, markdown.length);
pass('every-markdown-document-has-a-unique-search-entry');

const sourcePaths = new Set();
for (const locale of ['zh', 'en']) {
  const prefix = locale === 'en' ? 'en/' : '';
  const expectedLang = locale === 'en' ? 'en' : 'zh-CN';
  const route = path => prefix + path;
  const sections = new Map();
  const fragments = [];
  for (const entry of [null, ...index.entries]) {
    const path = route(entry?.href || 'index.html');
    const page = new URL(path, base);
    const html = await readFile(join(docs, path), 'utf8');
    const dom = new JSDOM(html, { url: page.href });
    const doc = dom.window.document;
    assert.equal(doc.documentElement.lang, expectedLang, path);
    assert.equal(doc.querySelectorAll('h1').length, 1, path);
    assert.deepEqual([...doc.querySelectorAll('#theme option')].map(option => option.value), ['system','light','dark']);
    assert.ok(doc.querySelector('dialog #q') && doc.querySelector('#search-open[aria-label]'));
    assert.equal(doc.querySelector('.locale').hreflang, locale === 'en' ? 'zh' : 'en');
    sections.set(page.pathname, new Set([...doc.querySelectorAll('[id]')].map(node => node.id)));
    if (!entry) {
      const links = [...doc.querySelectorAll('.topic li a')];
      assert.deepEqual(new Set(links.map(a => a.href)), new Set(index.entries.map(item => new URL(route(item.href), base).href)));
      assert.equal(doc.querySelectorAll('details.topic').length, new Set(index.entries.map(item => item.topic)).size);
      for (const link of links) {
        const item = index.entries.find(item => new URL(route(item.href), base).href === link.href);
        assert.ok(link.textContent.startsWith(item.nav[locale]), item.href);
      }
    } else {
      const article = doc.querySelector('main article');
      assert.equal(article.lang, entry.lang === 'mixed' ? 'mul' : entry.lang);
      assert.equal(doc.querySelector('.sidebar a[aria-current="page"]').href, page.href);
      const source = decodeURI(new URL(doc.querySelector('a.source').href).pathname.split(`/blob/${process.env.SITE_SOURCE_REF || 'main'}/`)[1] || '');
      assert.ok(markdown.includes(source), `Unknown source of ${path}: ${source}`);
      sourcePaths.add(source);
      const normalize = text => text.replace(/\s+/g, ' ').trim();
      const probe = normalize(entry.body).slice(0, 34);
      assert.ok(probe.length > 10 && normalize(article.textContent).includes(probe), `Indexed text missing from ${path}`);
      for (const heading of entry.headings) assert.ok(doc.getElementById(heading.id), heading.id);
    }

    for (const node of doc.querySelectorAll('a[href],link[href],img[src],script[src],source[src]')) {
      const attr = node.getAttribute('href') ?? node.getAttribute('src');
      const target = new URL(attr, page);
      if (node.tagName !== 'A') assert.equal(target.origin, origin, `External asset in ${path}: ${attr}`);
      if (target.origin !== origin || !target.pathname.startsWith(base.pathname)) continue;
      let local = decodeURI(target.pathname.slice(base.pathname.length));
      if (!local || local.endsWith('/')) local += 'index.html';
      assert.ok(existsSync(resolve(docs, local)), `${path} links to missing ${local}`);
      // 核对生成的导航、小节目录和指南入口。
      if (target.hash && !node.closest('article') && !node.classList.contains('locale')) {
        fragments.push({ url: target, from: path });
      }
    }
    assert.ok(!/(^|[\s"'(])\/(?:Users|home)\/[A-Za-z0-9._-]+\//i.test(html), `Local filesystem path in ${path}`);
    dom.window.close();
  }
  for (const { url, from } of fragments) {
    assert.ok(sections.get(url.pathname)?.has(decodeURIComponent(url.hash.slice(1))), `Broken section link in ${from}: ${url}`);
  }
  pass(`${locale}-catalog-articles-index-sections-controls-and-assets`);
}
assert.deepEqual(sourcePaths, new Set(markdown));
pass('article-source-links-cover-all-original-markdown-files');

const workflow = await readFile(join(project, '.github/workflows/pages.yml'), 'utf8');
assert.ok(workflow.includes("'docs-site/**'") && workflow.includes('node scripts/build-site.mjs') && workflow.includes('actions/deploy-pages'));
pass('pages-build-and-deployment-cover-documentation-changes');

await writeFile(join(project, 'docs/validation/docs-site-static.json'), JSON.stringify({
  verified_at: new Date().toISOString(), scope: 'Offline generated HTML, relative links and static search data.',
  documents: index.count, locales: ['zh', 'en'], html_pages: (index.count + 1) * 2, checks,
}, null, 2) + '\n');
