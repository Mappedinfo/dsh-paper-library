import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let JSDOM;
try { ({ JSDOM } = require(process.env.JSDOM_MODULE || 'jsdom')); } catch {}

const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');
const workbenchSource = await readFile(new URL('../web/workbench.js', import.meta.url), 'utf8');
const shellSource = await readFile(new URL('../web/reading-shell.js', import.meta.url), 'utf8');
const iconsSource = await readFile(new URL('../web/icons.js', import.meta.url), 'utf8');

function boot({ embedded = false, icons = true } = {}) {
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://synthetic.invalid/' });
  const w = dom.window, doc = w.document;
  if (embedded) doc.body.classList.add('dsh-embedded');
  for (const id of ['metadata-enrich', 'catalog-archive']) {
    if (!doc.getElementById(id)) { const b = doc.createElement('button'); b.id = id; doc.body.append(b); }
  }
  for (const id of ['paper-datasets', 'knowledge-open', 'ribbon-encyclopedia']) {
    if (!doc.getElementById(id)) { const b = doc.createElement('button'); b.id = id; doc.body.append(b); }
  }
  if (icons) w.eval(iconsSource);
  const findButton = doc.createElement('button'); findButton.id = 'reader-find'; doc.getElementById('toolbar-reader').append(findButton);
  const copyApa = doc.createElement('button'); copyApa.id = 'toolbar-copy-apa'; copyApa.hidden = true; doc.getElementById('paper-tools').append(copyApa);
  w.eval(workbenchSource);
  const state = { active: null, items: [], sort: 'modified', order: 'desc', archived: false, offset: 0, limit: 40, tab: 'reader' };
  const tables = [];
  const wb = w.PaperWorkbench.create({
    state, api: async () => ({}), loadList: async () => {}, openPaper: async id => tables.push(['open', id]),
    selectPaper: item => { state.active = item; }, changed() {}, toast() {}, tableChanged: value => tables.push(['table', value]),
  });
  w.eval(shellSource);
  const shell = w.PaperReadingShell.create({
    state, workbench: () => wb, panels: () => ({ visible: () => false }), reader: () => null, navigate() {}, toast() {},
  });
  shell.arrangeControls();
  return { dom, w, doc, wb, shell, tables, close() { shell.dispose(); wb.render(); dom.window.close(); } };
}

test('searchShortcutHint distinguishes Apple platforms from Windows/Linux', () => {
  const f = boot({ icons: false });
  try {
    assert.equal(f.wb.searchShortcutHint('Win32'), 'Ctrl K');
    assert.equal(f.wb.searchShortcutHint('Linux x86_64'), 'Ctrl K');
    assert.equal(f.wb.searchShortcutHint('MacIntel'), '⌘ K');
    assert.equal(f.wb.searchShortcutHint('iPhone'), '⌘ K');
    assert.equal(f.wb.searchShortcutHint(''), 'Ctrl K');
    assert.equal(f.wb.searchShortcutHint(), 'Ctrl K');
  } finally { f.close(); }
});

test('reader toolbar splits into labeled sub-groups with unambiguous fit-width labels and idempotent regrouping', { skip: !JSDOM }, () => {
  const f = boot({ icons: false });
  try {
    const readerTools = f.doc.getElementById('toolbar-reader');
    const labels = () => [...readerTools.querySelectorAll(':scope > .reader-control-group')].map(g => g.getAttribute('aria-label'));
    assert.deepEqual(labels(), ['PDF 缩放与页面显示', '标注锁定与 AI 镜头', '返回与批注定位']);
    assert.equal(f.doc.getElementById('reader-zoom-fit').textContent, '适宽');
    assert.equal(f.doc.getElementById('reader-zoom-percent').placeholder, '100%');
    const buttonTexts = [...f.doc.getElementById('paper-tools').querySelectorAll('button')].map(b => b.textContent.trim());
    assert.ok(!buttonTexts.includes('全宽'), 'no duplicate 全宽 button beside the 全宽 placeholder');
    f.shell.arrangeControls();
    assert.deepEqual(labels(), ['PDF 缩放与页面显示', '标注锁定与 AI 镜头', '返回与批注定位']);
    assert.equal(readerTools.querySelectorAll(':scope > .reader-control-group').length, 3, 'regrouping leaves no empty group shells');
  } finally { f.close(); }
});

test('library home defaults to compact list and expand toggle switches list/table without opening a PDF', { skip: !JSDOM }, () => {
  const f = boot();
  try {
    const doc = f.doc, workspace = doc.querySelector('.workspace');
    f.wb.setTable(true);
    assert.equal(f.wb.isTable(), true);
    assert.equal(f.wb.catalogLayout(), 'list');
    assert.equal(doc.getElementById('catalog-table').hidden, true);
    assert.equal(doc.getElementById('paper-list').hidden, false);
    assert.equal(workspace.classList.contains('catalog-expanded'), true);
    assert.equal(workspace.classList.contains('catalog-table-view'), false);
    const expand = doc.getElementById('catalog-expand');
    assert.equal(expand.textContent, '展开表格');
    assert.equal(expand.dataset.paperIcon, 'maximize-2');
    assert.equal(doc.querySelector('.library-rail-filters > summary').hidden, false);

    expand.click();
    assert.equal(f.wb.catalogLayout(), 'table');
    assert.equal(f.wb.isTable(), true);
    assert.equal(doc.getElementById('catalog-table').hidden, false);
    assert.equal(doc.getElementById('paper-list').hidden, true);
    assert.equal(workspace.classList.contains('catalog-table-view'), true);
    assert.equal(expand.textContent, '收起表格');
    assert.equal(expand.dataset.paperIcon, 'minimize-2');
    assert.equal(expand.getAttribute('aria-expanded'), 'true');
    assert.equal(doc.querySelector('.library-rail-filters > summary').hidden, false);
    assert.deepEqual(f.tables.filter(entry => entry[0] === 'open'), []);

    expand.click();
    assert.equal(f.wb.catalogLayout(), 'list');
    assert.equal(doc.getElementById('catalog-table').hidden, true);
    assert.equal(doc.getElementById('paper-list').hidden, false);
    assert.deepEqual(f.tables.filter(entry => entry[0] === 'open'), []);

    f.wb.setTable(false);
    assert.equal(workspace.classList.contains('catalog-expanded'), false);
    assert.equal(workspace.classList.contains('catalog-table-view'), false);
    assert.equal(doc.getElementById('paper-list').hidden, false);
    expand.click();
    assert.equal(f.wb.isTable(), true);
    assert.equal(f.wb.catalogLayout(), 'table');
    assert.deepEqual(f.tables.filter(entry => entry[0] === 'open'), []);
  } finally { f.close(); }
});

test('topbar context and ribbon/toolbar overflow menus follow the layout contract and close mutually', { skip: !JSDOM }, () => {
  const f = boot();
  try {
    const doc = f.doc;
    const topbar = doc.querySelector('.topbar'), context = topbar.querySelector(':scope > .topbar-context'), brandGroup = topbar.querySelector(':scope > .brand-group');
    assert.ok(context, 'topbar-context is a direct child of topbar');
    assert.equal(brandGroup.children.length, 1);
    assert.equal(brandGroup.children[0].matches('a.brand'), true);
    assert.equal(context.querySelector('#toolbar-paper')?.id, 'toolbar-paper');
    assert.equal(doc.getElementById('toolbar-paper').getAttribute('aria-controls'), 'recent-papers-panel');

    const ribbon = doc.querySelector('nav.reader-ribbon');
    const viewGroup = ribbon.querySelector('.reader-control-group:not(.reader-panel-toggles)');
    assert.ok(viewGroup.classList.contains('reader-control-group'));
    for (const el of [doc.getElementById('workspace-library'), ribbon.querySelector('[data-tab="reader"]'), ribbon.querySelector('[data-tab="graph"]')]) {
      assert.equal(el.classList.contains('view-tab'), true);
      assert.equal(el.parentElement, viewGroup);
    }
    assert.deepEqual([...viewGroup.children].map(n => n.id || n.dataset.tab), ['workspace-library', 'reader', 'graph']);

    const panelToggles = ribbon.querySelector('.reader-control-group.reader-panel-toggles');
    assert.ok(panelToggles);
    assert.deepEqual([...panelToggles.children].map(n => n.dataset.tab), ['annotations', 'conversation']);
    for (const tab of panelToggles.children) {
      assert.equal(tab.classList.contains('tab'), true);
      assert.equal(tab.classList.contains('panel-toggle'), true);
    }
    assert.equal(viewGroup.nextElementSibling, panelToggles);
    assert.equal(ribbon.querySelector('[data-tab="graph"]').parentElement, viewGroup, 'graph is not duplicated in overflow');

    const overflow = ribbon.querySelector('details.ribbon-overflow-menu');
    assert.ok(overflow);
    assert.equal(overflow.querySelector('summary').textContent, '更多工具');
    assert.equal(overflow.querySelector('summary').classList.contains('button'), true);
    assert.equal(overflow.querySelector('summary').classList.contains('subtle'), true);
    const overflowPanel = overflow.querySelector('.ribbon-overflow-panel');
    assert.ok(overflowPanel);
    assert.equal(overflow.nextElementSibling.classList.contains('reader-ribbon-status'), true);
    assert.ok(overflowPanel.querySelector('#paper-datasets'));
    assert.ok(overflowPanel.querySelector('#ribbon-encyclopedia'));

    assert.equal(doc.getElementById('reader-appearance').closest('nav').className, 'reader-ribbon');
    assert.ok(ribbon.querySelector('#reader-fullscreen'));
    assert.equal(doc.getElementById('reader-annotation-order').closest('#reader-appearance')?.id, 'reader-appearance');

    const paperTools = doc.getElementById('paper-tools');
    const more = paperTools.querySelector('details.paper-tools-more');
    assert.ok(more);
    assert.equal(more.querySelector('summary').textContent, '更多操作');
    const morePanel = more.querySelector('.paper-tools-more-panel');
    assert.ok(morePanel.querySelectorAll('.reader-control-group').length >= 1);
    assert.equal(doc.getElementById('reading-sidebar-toggle').closest('#paper-tools'), paperTools);
    assert.equal(doc.getElementById('reader-ink-draft').closest('#paper-tools'), paperTools);
    assert.equal(doc.getElementById('reader-find').closest('#toolbar-reader')?.id, 'toolbar-reader');
    assert.equal(doc.getElementById('toolbar-annotation').parentElement, topbar);
    assert.equal(doc.getElementById('toolbar-copy-apa').hidden, true);

    const rMenu = ribbon.querySelector('details.ribbon-overflow-menu');
    const tMenu = paperTools.querySelector('details.paper-tools-more');
    rMenu.open = true; rMenu.dispatchEvent(new f.w.Event('toggle'));
    tMenu.open = true; tMenu.dispatchEvent(new f.w.Event('toggle'));
    assert.equal(rMenu.open, false, 'opening paper-tools menu closes ribbon menu');
    doc.body.click();
    assert.equal(tMenu.open, false, 'outside click closes open overflow menu');

    assert.equal(f.doc.body.style.getPropertyValue('--workbench-height'), '', 'JSDOM zero height is not written');
  } finally { f.close(); }
});

test('embedded workspace moves workspace entries into a details menu and recent papers lands in topbar-context', { skip: !JSDOM }, () => {
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://synthetic.invalid/' });
  const w = dom.window, doc = w.document;
  try {
    doc.body.classList.add('dsh-embedded');
    for (const id of ['metadata-enrich', 'catalog-archive']) {
      if (!doc.getElementById(id)) { const b = doc.createElement('button'); b.id = id; doc.body.append(b); }
    }
    w.eval(workbenchSource);
    const wb = w.PaperWorkbench.create({
      state: { active: null, items: [], sort: 'modified', order: 'desc', tab: 'reader' },
      api: async () => ({}), loadList: async () => {}, openPaper() {}, selectPaper() {}, changed() {}, toast() {},
    });
    w.eval(shellSource);
    const shell = w.PaperReadingShell.create({ state: { active: null, tab: 'reader' }, workbench: () => wb, panels: () => ({ visible: () => false }), reader: () => null, navigate() {}, toast() {} });
    shell.arrangeControls();
    const trigger = doc.getElementById('toolbar-paper');
    const recent = doc.createElement('section'); recent.id = 'recent-papers-panel';
    trigger.after(recent);
    const context = doc.querySelector('.topbar > .topbar-context');
    assert.equal(trigger.parentElement, context);
    assert.equal(recent.parentElement, context, 'trigger.after(panel) places recent panel inside topbar-context');

    const menu = doc.querySelector('.topbar-actions details.workspace-entry-menu');
    assert.ok(menu);
    assert.equal(menu.querySelector('summary').textContent, '工作台');
    const panel = menu.querySelector('.workspace-entry-panel');
    for (const id of ['slides-open', 'board-open', 'latex-open']) {
      assert.equal(panel.querySelector('#' + id)?.id, id);
      assert.equal(doc.getElementById(id), panel.querySelector('#' + id), 'original nodes moved, not cloned');
    }
    shell.dispose();
  } finally { dom.window.close(); }
});
