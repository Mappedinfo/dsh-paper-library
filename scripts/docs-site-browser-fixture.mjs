/** 可选的 Chromium 文档站交互检查，使用本地构建。 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDocsSite } from './build-docs-site.mjs';

const project = dirname(dirname(fileURLToPath(import.meta.url)));
const site = resolve(process.env.SITE_DIR || join(project, '_site'));
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png' };
await buildDocsSite({ outDir: site });
const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = resolve(site, '.' + path + (path.endsWith('/') ? 'index.html' : ''));
    if (!file.startsWith(site + sep)) return res.writeHead(403).end();
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' }).end(data);
  } catch { if (!res.headersSent) res.writeHead(404); res.end(); }
});
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch();
const checks = [];
try {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const page = await browser.newPage({ viewport: { width: 1512, height: 982 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', response => { if (response.status() >= 400) errors.push(response.url()); });
  page.on('request', request => { if (!request.url().startsWith(origin + '/')) errors.push(request.url()); });

  await page.goto(origin + '/docs/');
  await page.locator('#navigation a[href="#shelf-reading"]').click();
  assert.equal(await page.locator('#shelf-reading').evaluate(el => el.open), true);
  checks.push('topic-navigation-expands-the-catalog');
  await page.locator('#theme').selectOption('dark');
  await page.locator('.locale').click();
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  assert.equal(await page.locator('#theme').inputValue(), 'dark');
  await page.locator('#theme').selectOption('system');
  await page.emulateMedia({ colorScheme: 'dark' });
  const dark = await page.locator('html').evaluate(el => getComputedStyle(el).backgroundColor);
  await page.emulateMedia({ colorScheme: 'light' });
  assert.notEqual(await page.locator('html').evaluate(el => getComputedStyle(el).backgroundColor), dark);
  checks.push('language-switch-persistence-and-system-theme');
  await page.locator('.hero .button').click();
  assert.ok(page.url().includes('/en/readme-en.html#start-with-one-pdf'));
  await page.locator('.locale').click();
  assert.equal(new URL(page.url()).pathname, '/docs/readme.html');
  checks.push('quickstart-and-translated-article-switch');

  await page.goto(origin + '/docs/en/community/index.html');
  await page.keyboard.press('/');
  await page.locator('#q').fill('annotation');
  const deepLink = page.locator('#results .more a').first();
  await deepLink.waitFor();
  assert.ok(await page.locator('#results mark').count() > 0);
  await deepLink.click();
  assert.ok(await page.evaluate(() => document.getElementById(decodeURIComponent(location.hash.slice(1))) !== null));
  checks.push('nested-page-search-and-section-deep-links');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(origin + '/docs/en/');
  await page.locator('#menu').click();
  assert.equal(await page.locator('#menu').getAttribute('aria-expanded'), 'true');
  await page.locator('#navigation a[href="#shelf-api"]').click();
  assert.equal(await page.locator('#menu').getAttribute('aria-expanded'), 'false');
  assert.ok(await page.locator('html').evaluate(el => el.scrollWidth <= innerWidth));
  checks.push('compact-navigation-and-document-width');
  assert.deepEqual(errors, []);
  checks.push('no-page-errors-failed-requests-or-third-party-assets');
  await writeFile(join(project, 'docs/validation/docs-site-browser.json'), JSON.stringify({
    verified_at: new Date().toISOString(), scope: 'Local Chromium checks for the bilingual documentation site.', checks,
  }, null, 2) + '\n');
  console.log(checks.join('\n'));
} finally {
  await browser.close();
  server.close();
}
