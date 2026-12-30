/** Desktop integration using synthetic PDFs, local metadata and a model double. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { core, dispatch } from '../src/bridge.mjs';
import { createFetchHandler } from '../src/http.mjs';
import { createLocalStateStore } from '../src/local-state.mjs';
import { createLanguageLearning } from '../src/harness/language-learning.mjs';

const project = dirname(dirname(fileURLToPath(import.meta.url)));
await mkdir(join(project, '.local'), { recursive: true });
const run = await mkdtemp(join(project, '.local/reader-layout-'));
const library = join(run, 'library'), python = join(project, (process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python')), pdf = join(run, 'synthetic.pdf');
const generated = spawnSync(python, ['-c', `
import pymupdf,sys
doc=pymupdf.open()
for i in range(5):
    page=doc.new_page(width=595,height=842)
    page.insert_textbox((60,60,535,750), ('Synthetic page %s contains source text for reading and annotation. ' % (i+1))*12, fontsize=12)
doc.save(sys.argv[1]);doc.close()
`, pdf], { encoding: 'utf8' });
assert.equal(generated.status, 0, generated.stderr);
await core({ action: 'import', items: Array.from({ length: 44 }, (_, i) => ({ id: `SyntheticGraph${i}`, title: `Synthetic graph paper ${i}`, issued: { 'date-parts': [[2020 + i % 4]] }, ...(i % 3 === 0 ? { 'is-referenced-by-count': i * 2 } : {}) })) }, { library, python });
const paper = (await core({ action: 'import', items: [{ id: 'SyntheticSpread', title: 'Synthetic spread reader', author: [{ family: '王', given: '小明' }], attachments: [{ path: pdf }] }] }, { library, python })).items[0];
const store = createLocalStateStore({ library, home: join(run, 'home') });
let aiCalls = 0;
const languageLearning = createLanguageLearning({ store, dispatch, library, python,
  getDefaultModel: () => ({ provider: 'synthetic', model: 'default-model' }),
  models: async () => ({ models: [{ provider: 'synthetic', id: 'default-model', name: 'Synthetic default' }] }),
  ai: async () => { aiCalls++; return JSON.stringify({ result: 'Synthetic response', explanation: '', vocabulary: [] }); },
});
const handle = createFetchHandler({ library, python, localState: store, languageLearning });
const actions = [], errors = [], checks = [];
let heldFirst = false, browser;
const server = createServer(async (req, res) => {
  try {
    const request = new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: req.headers,
      ...(!['GET', 'HEAD'].includes(req.method) ? { body: Readable.toWeb(req), duplex: 'half' } : {}) });
    if (req.method === 'POST' && req.url === '/api') {
      const input = await request.clone().json(); actions.push(input);
      if (input.action === 'page' && input.include_layout && !heldFirst) { heldFirst = true; await new Promise(resolve => setTimeout(resolve, 650)); }
    }
    const response = await handle(request);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body).pipe(res); else res.end();
  } catch { if (!res.headersSent) res.writeHead(500); res.end('Synthetic fixture request failed'); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const record = name => { checks.push(name); console.log(`PASS ${name}`); };
try {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1512, height: 982 } });
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== origin) errors.push('external request'); });
  await page.goto(origin); await page.waitForLoadState('networkidle');

  assert.equal(await page.locator('.topbar-actions #library-graph-open').count(), 0);
  await page.locator('#field-radar-open').click();
  await page.locator('#field-radar #library-graph-open').click();
  await page.locator('#library-graph-content .kg-status').filter({ hasText: '/ 45' }).waitFor();
  await page.locator('#library-graph-content .kg-statistics').filter({ hasText: '45 篇有效文献' }).waitFor();
  assert.match(await page.locator('#library-graph-content .kg-statistics').innerText(), /年份缺失 1 篇/);
  assert.match(await page.locator('#library-graph-content .kg-statistics').innerText(), /已采集引用量/);
  const graphCanvas=page.locator('#library-graph-content .kg-canvas');
  const zoomBefore=Number(await graphCanvas.getAttribute('data-zoom'));
  await page.getByRole('button',{name:'放大图谱',exact:true}).click();
  assert.ok(Number(await graphCanvas.getAttribute('data-zoom'))>zoomBefore);
  await graphCanvas.locator('.kg-node').first().focus();await page.keyboard.press('Enter');
  assert.equal(await graphCanvas.locator('.kg-node[aria-pressed="true"]').count(),1);
  await page.locator('#library-graph-fullscreen').click();
  await page.waitForFunction(()=>graphFullscreenTask===null);
  const graphBounds=await page.locator('#library-graph-workspace').boundingBox();
  await page.screenshot({ path: join(run, 'global-graph-1512.png') });
  assert.ok(graphBounds.width>=1500&&graphBounds.height>=970);
  await page.locator('#library-graph-fullscreen').click();
  await page.waitForFunction(()=>graphFullscreenTask===null&&!graphWindowExpanded);
  record('global graph supports fullscreen, zoom, selection and whole-library metadata charts');
  await page.getByRole('button', { name: '下一批文献', exact: true }).click();
  await page.locator('#library-graph-content .kg-status').filter({ hasText: '41–45 / 45' }).waitFor();
  assert.equal(await page.locator('#library-graph-content [data-kg="add-node"]').isVisible(), false);
  await page.locator('#field-radar-close').click();
  record('global graph opens without a paper, pages the catalog, and stays read-only');

  await page.locator(`#paper-list .paper-card[data-id="${paper.id}"]`).click();
  await page.locator('#continuous-reader[aria-busy="true"] .pdr-spinner').waitFor();
  await page.locator('#continuous-reader .pdr-page-image').first().waitFor();
  assert.match(await page.locator(`#paper-list .paper-card[data-id="${paper.id}"]`).innerText(),/王小明/);
  await page.evaluate(id=>readingShell.queueChanged([{paperId:id,page:1,status:'saved',annotation_id:'00000000-0000-4000-8000-000000000000'}]),paper.id);
  const chrome=await page.evaluate(()=>{const box=id=>document.getElementById(id).getBoundingClientRect();return {kind:box('catalog-kind').height,project:box('project-select').height,statusRight:box('ink-queue-summary').right,ribbonRight:document.querySelector('.reader-ribbon').getBoundingClientRect().right};});
  assert.ok(chrome.kind>=27&&chrome.kind<=30&&Math.abs(chrome.kind-chrome.project)<1);
  assert.ok(Math.abs(chrome.statusRight-chrome.ribbonRight)<20);
  record('compact controls share heights, handwriting status stays right, and supplied Chinese names remain complete');
  assert.equal(actions.filter(input => input.action === 'page_layout').length, 0);
  assert.equal(actions.filter(input => input.action === 'page' && input.include_layout).length, 1);
  record('first screen shows a spinner and uses one combined page request');

  await page.locator('#reader-layout-spread').click();
  await page.locator('#continuous-reader[data-layout="spread"] .pdr-spread').first().waitFor();
  await page.locator('.pdr-sheet[data-pdf-page="2"] .pdr-word').first().waitFor();
  const pair = await page.evaluate(() => [...document.querySelectorAll('.pdr-spread:first-child .pdr-page-slot')].map(node => { const b = node.getBoundingClientRect(); return { top: b.top, left: b.left }; }));
  assert.equal(pair.length, 2); assert.ok(Math.abs(pair[0].top - pair[1].top) < 2); assert.ok(pair[1].left > pair[0].left);
  await page.evaluate(() => { const b = document.getElementById('reader-mode-auto'); if (b?.getAttribute('aria-checked') === 'true') b.click(); });
  const words = page.locator('.pdr-sheet[data-pdf-page="2"] .pdr-word');
  const first = await words.nth(0).boundingBox(), third = await words.nth(2).boundingBox();
  await page.mouse.move(first.x + 2, first.y + first.height / 2); await page.mouse.down();
  await page.mouse.move(third.x + third.width - 2, third.y + third.height / 2, { steps: 12 }); await page.mouse.up();
  await page.waitForFunction(() => state.selection?.page === 2 && state.selection.rects.length > 0);
  await page.locator('#clear-selection').click();
  await page.locator('#page-number').fill('5'); await page.locator('#page-number').press('Enter');
  await page.locator('.pdr-sheet[data-pdf-page="5"] .pdr-page-image').waitFor();
  assert.equal(await page.locator('.pdr-spread').last().locator('.pdr-page-slot').count(), 1);
  assert.ok(await page.locator('.pdr-sheet[data-loaded="true"]').count() <= 12);
  await page.screenshot({ path: join(run, 'spread-1512.png') });
  record('two-page layout preserves right-page selection, odd last page and bounded page budget');

  await page.locator('#reader-layout-single').click();
  await page.locator('#continuous-reader[data-layout="single"]').waitFor();
  assert.ok(await page.locator('.pdr-sheet[data-loaded="true"]').count() <= 8);
  await page.locator('#settings-open').click(); await page.locator('.settings-storage').evaluate(node => { node.open = true; });
  await page.locator('#settings-language').click();
  await page.locator('#language-settings-model option').first().waitFor({ state: 'attached' });
  assert.match(await page.locator('#language-settings-model').innerText(), /Synthetic default|default-model/);
  assert.equal(await page.locator('#language-panel').isVisible(), true, 'language panel opens from global settings');
  await page.evaluate(() => document.getElementById('language-close')?.click());
  await page.waitForTimeout(200);
  record('single-page budget restores and global settings open the language settings window');

  await page.goto(`${origin}/slides.html`); await page.locator('.slides-create').waitFor();
  const back = page.getByRole('button', { name: '返回文献库', exact: true }); assert.equal(await back.locator('svg').count(), 1);
  await page.screenshot({ path: join(run, 'slides-chooser-1512.png') });
  await page.locator('.slides-create input').fill('Synthetic slides integration');
  await page.getByRole('button', { name: '新建', exact: true }).click(); await page.locator('.app-shell .toolbar').waitFor();
  assert.equal(await page.getByRole('button', { name: '返回文献库', exact: true }).locator('svg').count(), 1);
  record('Slides chooser and editor share an arrow return button and create a local project');

  const latexDir = join(run, 'synthetic-latex-project');
  await mkdir(latexDir, { recursive: true });
  await writeFile(join(latexDir, 'main.tex'), '\\documentclass{article}\n\\begin{document}\n\\section{Synthetic}\nHello.\n\\end{document}\n');
  await dispatch({ action: 'latex_project_create', root: latexDir }, { library, python });
  await page.goto(origin + '/?view=latex');
  await page.locator('#latex-compile-options > summary').waitFor({ state: 'visible' });
  const projectValue = await page.evaluate(() => document.getElementById('latex-project')?.value || '');
  if (!projectValue) {
    await page.evaluate(() => {
      const sel = document.getElementById('latex-project');
      const opt = Array.from(sel.options).find(o => o.value);
      if (opt) { sel.value = opt.value; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    });
  }
  await page.locator('#latex-compile-options > summary').click();
  await page.waitForFunction(() => {
    const menu = document.body.querySelector(':scope > .latex-compile-options-menu');
    if (!menu) return false;
    const r = menu.getBoundingClientRect();
    return r.width > 100 && r.height > 60 && r.top >= 0 && r.bottom <= window.innerHeight;
  });
  await page.locator('#latex-opt-draft-mode').click();
  assert.equal(await page.evaluate(() => document.getElementById('latex-compile-options').open), true);
  await page.locator('#latex-opt-draft-mode').click();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.getElementById('latex-compile-options').open && Boolean(document.querySelector('#latex-compile-options > .latex-compile-options-menu')));
  record('LaTeX compile options dropdown escapes toolbar overflow clipping and closes cleanly on Esc');
  assert.deepEqual(errors, []); assert.equal(aiCalls, 0);
  record('no browser errors, external requests or model calls');
} finally {
  await browser?.close(); await handle.disposeInkQueue(); await new Promise(resolve => server.close(resolve));
}
await writeFile(join(run, 'report.json'), JSON.stringify({ checks, errors, aiCalls, scope: 'Synthetic desktop behavior checks; not provider quality or private-library validation' }, null, 2));
console.log(JSON.stringify({ run, checks: checks.length, errors }));
