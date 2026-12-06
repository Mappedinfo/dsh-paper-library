/** 通过公开 URL 核对部署的文档、静态资源与双语入口。 */
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = dirname(dirname(fileURLToPath(import.meta.url)));
const site = (process.env.SITE_URL || 'https://mappedinfo.github.io/dsh-paper-library/').replace(/\/?$/, '/');
const base = new URL('docs/', site);
async function get(path) {
  const response = await fetch(new URL(path, base), { cache: 'no-store', signal: AbortSignal.timeout(30000) });
  assert.equal(response.status, 200, path);
  return response.text();
}
const index = JSON.parse(await get('_assets/search.json'));
assert.ok(index.count > 0 && index.count === index.entries.length, 'live search index');
const assets = await Promise.all(['page.css', 'page.js', 'theme.js', 'favicon.svg'].map(name => get('_assets/' + name)));
assert.ok(assets.every(data => data.length > 0));
for (const prefix of ['', 'en/']) {
  const lang = prefix ? 'en' : 'zh-CN';
  const home = await get(prefix);
  assert.ok(home.includes(`<html lang="${lang}"`) && home.includes('class="hero"'), `${prefix} overview`);
  assert.ok(home.includes('id="theme"') && home.includes('id="search-dialog"'), `${prefix} controls`);
  const queue = [...index.entries];
  async function checkNext() {
    while (queue.length) {
      const entry = queue.shift();
      assert.ok(home.includes(`href="./${entry.href}"`), `${prefix} catalog missing ${entry.href}`);
      const page = await get(prefix + entry.href);
      assert.ok(page.includes(`<html lang="${lang}"`) && page.includes('<article lang='), prefix + entry.href);
      for (const heading of entry.headings) assert.ok(page.includes(`id="${heading.id}"`), heading.id);
    }
  }
  await Promise.all(Array.from({ length: 6 }, checkNext));
}
const receipt = { verified_at: new Date().toISOString(), site: base.href, scope: 'HTTP readback of both catalogs, all indexed documents and section IDs, and shared assets.',
  documents: index.count, locales: ['zh', 'en'], html_pages: (index.count + 1) * 2 };
await writeFile(process.env.DOCS_LIVE_RECEIPT || join(project, 'docs/validation/docs-site-live.json'), JSON.stringify(receipt, null, 2) + '\n');
console.log(JSON.stringify(receipt));
