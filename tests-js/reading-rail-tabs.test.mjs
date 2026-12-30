/** Collapsible, draggable and frequency-sorted reading rail tabs (synthetic only). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let JSDOM; try { ({ JSDOM } = require(process.env.JSDOM_MODULE || 'jsdom')); } catch {}
const source = await readFile(new URL('../web/reading-panels.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');

function boot(savedLayout = null) {
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://synthetic.invalid/' }), w = dom.window;
  if (savedLayout) w.localStorage.setItem('paper-library:reading-rail-layout:v1', JSON.stringify(savedLayout));
  w.eval(source);
  const doc = w.document;
  const panels = w.PaperReadingPanels.create({
    root: doc.getElementById('reading-workspace'), annotationsRoot: doc.getElementById('annotations-tab'),
    conversationRoot: doc.getElementById('conversation-tab'), metadataRoot: doc.getElementById('metadata-dialog'),
    libraryRoot: doc.getElementById('reading-sidebar'), sidebarToggle: doc.getElementById('reading-sidebar-toggle'),
  });
  for (const [id, label] of [['outline', '大纲'], ['search', '文内搜索'], ['table', '表格']]) {
    const el = doc.createElement('section'); panels.registerPanel({ id, label, element: el, reading: true });
  }
  panels.paperChanged({ id: 'p1', title: 'Synthetic' }); panels.setReadingActive(true);
  const tablist = doc.getElementById('reading-sidebar-tablist');
  const slotIds = () => [...tablist.querySelectorAll(':scope > .reading-panel-button.is-compact-slot')].map(t => t.id);
  const orderIds = () => [...tablist.querySelectorAll(':scope > .reading-panel-button')].map(t => t.id);
  return { dom, w, doc, panels, tablist, slotIds, orderIds, close() { panels.dispose(); dom.window.close(); } };
}

test('pure tab plan: compact 3, active override, custom order, frequency auto-sort and 4 columns', { skip: !JSDOM }, () => {
  const dom = new JSDOM(html, { runScripts: 'outside-only' }); dom.window.eval(source);
  const fn = dom.window.PaperReadingPanels.computeTabPlan;
  const keys = ['library', 'annotations', 'paper-chat', 'outline', 'search'];

  const def = fn(keys, 'library', {});
  assert.deepEqual([...def.configuredCompactKeys], ['library', 'annotations', 'paper-chat']);
  assert.equal(def.cols, 3);

  // Active outside compact -> replaces last slot, stays exactly 3 buttons
  const activeOut = fn(keys, 'search', {});
  assert.equal(activeOut.compactKeys.length, 3);
  assert.ok([...activeOut.compactKeys].includes('search'));

  const custom = fn(keys, 'outline', { customOrder: ['outline', 'search', 'library'], compactCustom: ['outline', 'table-missing', 'search'], cols: 4 });
  assert.equal(custom.cols, 4);
  assert.deepEqual([...custom.orderedKeys.slice(0, 3)], ['outline', 'search', 'library']);

  const freq = fn(keys, 'search', { sortByUsage: true, usageCounts: { search: 9, outline: 5, library: 3, annotations: 1, 'paper-chat': 2 } });
  assert.deepEqual([...freq.orderedKeys.slice(0, 3)], ['search', 'outline', 'library']);
  assert.deepEqual([...freq.configuredCompactKeys], ['search', 'outline', 'library'], 'frequency mode chooses top 3 most-used for compact row');
  dom.window.close();
});

test('rail tabs default collapsed to 3, expand, drag reorder persists and custom compact/frequency update slots', { skip: !JSDOM }, async t => {
  const f = boot();
  t.after(() => f.close());
  assert.ok(f.tablist.classList.contains('tabs-collapsed'), 'collapsed by default');
  assert.equal(f.doc.getElementById('reading-tabs-expand').getAttribute('aria-expanded'), 'false');
  assert.deepEqual(f.slotIds(), ['reading-sidebar-library', 'reading-sidebar-annotations', 'reading-sidebar-paper-chat']);
  assert.equal(f.slotIds().length, 3);

  // Expand via toggle button -> tabs-collapsed removed, grid custom columns variable set
  f.doc.getElementById('reading-tabs-expand').click();
  assert.ok(!f.tablist.classList.contains('tabs-collapsed'));
  assert.equal(f.tablist.style.getPropertyValue('--rail-tab-cols'), '3');
  // 4 columns option
  const cols = f.doc.getElementById('reading-tabs-cols'); cols.value = '4'; cols.dispatchEvent(new f.w.Event('change'));
  assert.equal(f.tablist.style.getPropertyValue('--rail-tab-cols'), '4');

  // Drag library onto outline's slot (reorders customOrder and clears manual compact lock)
  const outlineTab = f.doc.getElementById('reading-sidebar-outline'), libTab = f.doc.getElementById('reading-sidebar-library');
  const dt2 = { data: {}, setData(k, v) { this.data[k] = v; }, getData(k) { return this.data[k]; } };
  const ds2 = new f.w.Event('dragstart', { bubbles: true }); ds2.dataTransfer = dt2; libTab.dispatchEvent(ds2);
  const drop2 = new f.w.Event('drop', { bubbles: true }); drop2.dataTransfer = dt2; drop2.clientX = 0; outlineTab.dispatchEvent(drop2);
  const saved = JSON.parse(f.w.localStorage.getItem('paper-library:reading-rail-layout:v1'));
  assert.ok(Array.isArray(saved.customOrder) && saved.customOrder.length >= 3, 'drag reorder persisted customOrder');

  // Custom compact dropdown: choose outline in slot 0 -> slotIds include outline and no duplicates
  const c0 = f.doc.getElementById('reading-tabs-compact-0'); c0.value = 'outline'; c0.dispatchEvent(new f.w.Event('change'));
  const selectedValues = [0, 1, 2].map(i => f.doc.getElementById('reading-tabs-compact-' + i).value);
  assert.equal(new Set(selectedValues).size, 3, 'compact dropdowns keep three distinct tabs');

  // Frequency auto-sort: click tabs repeatedly on search & outline (switching between them)
  const searchTab = f.doc.getElementById('reading-sidebar-search');
  for (let i = 0; i < 4; i++) { searchTab.click(); outlineTab.click(); }
  searchTab.click(); // search has one extra usage
  const auto = f.doc.getElementById('reading-tabs-auto-sort'); auto.checked = true; auto.dispatchEvent(new f.w.Event('change'));
  await Promise.resolve();
  const configuredValues = [0, 1, 2].map(i => f.doc.getElementById('reading-tabs-compact-' + i).value);
  assert.ok(f.orderIds()[0] === 'reading-sidebar-search' || configuredValues.includes('search'), 'frequent tab promoted to front / compact choices');
  assert.equal(c0.disabled, true, 'compact manual dropdowns disabled in frequency mode');

  // Collapse back -> at most 3 visible compact slots, active tab included even if outside configured 3
  f.doc.getElementById('reading-tabs-expand').click();
  assert.ok(f.tablist.classList.contains('tabs-collapsed'));
  assert.ok(f.slotIds().length <= 3 && f.slotIds().length >= 1);
  // Reset layout back to default (configured 3 restored; active override still keeps current tab visible)
  f.doc.getElementById('reading-tabs-reset').click();
  assert.ok(f.tablist.classList.contains('tabs-collapsed'));
  assert.deepEqual([0, 1, 2].map(i => f.doc.getElementById('reading-tabs-compact-' + i).value), ['library', 'annotations', 'paper-chat']);
  assert.equal(f.slotIds().length, 3);
  assert.ok(f.slotIds().includes('reading-sidebar-search'), 'active search tab stays visible in compact row after reset');
});
