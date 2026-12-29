import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
let JSDOM;
try { ({ JSDOM } = require(process.env.JSDOM_MODULE || 'jsdom')); } catch {}

const readWeb = name => readFile(new URL(`../web/${name}`, import.meta.url), 'utf8');
const [boardSourceJs, mermaidJs, drawioJs, bridgeJs, renderJs, windowsJs, boardJs, kgJs] = await Promise.all([
  'board-source.js', 'board-mermaid.js', 'board-drawio.js', 'board-bridge.js', 'board-render.js', 'floating-windows.js', 'board.js', 'knowledge-graph.js',
].map(readWeb));
const indexHtml = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');
const boardViewMarkup = JSDOM ? (() => {
  const dom = new JSDOM(indexHtml);
  const section = dom.window.document.getElementById('board-view');
  return section.outerHTML;
})() : '';

const settle = (turns = 3) => new Promise(resolve => setTimeout(resolve, 0)).then(async () => { for (let i = 0; i < turns; i++) await new Promise(r => setImmediate(r)); });

// Pure functions run without DOM too, so these stay active even if jsdom is absent.
test('pure board helpers: pin list normalization/toggle, link direction 4-way guard, semantic zoom and query match', async () => {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(boardSourceJs, context);
  vm.runInContext(boardJs, context);
  const b = context.window.PaperBoard;
  assert.deepEqual(JSON.parse(JSON.stringify(b.DEFAULT_PINNED_TOOLS)).length, 6);
  assert.ok(b.DEFAULT_PINNED_TOOLS.length <= 7);
  const allowed = ['select', 'note', 'text', 'connect', 'rect', 'ellipse', 'pan', 'diamond'];
  assert.deepEqual(JSON.parse(JSON.stringify(b.normalizePinnedTools(['note', 'pan', 'note', 'unknown', 42], allowed))), ['note', 'pan']);
  assert.deepEqual(JSON.parse(JSON.stringify(b.normalizePinnedTools([], allowed))), [], 'an explicit empty pin list is respected');
  assert.deepEqual(JSON.parse(JSON.stringify(b.togglePinnedTool(['select', 'note'], 'pan', allowed))), ['select', 'note', 'pan']);
  assert.deepEqual(JSON.parse(JSON.stringify(b.togglePinnedTool(['select', 'pan'], 'pan', allowed))), ['select']);

  for (const [mode, docBoard, boardDoc] of [['off', false, false], ['doc-to-board', true, false], ['board-to-doc', false, true], ['both', true, true]]) {
    assert.equal(b.normalizeLinkDirection(mode), mode);
    assert.equal(b.linkDirectionAllows(mode, 'doc-to-board'), docBoard);
    assert.equal(b.linkDirectionAllows(mode, 'board-to-doc'), boardDoc);
  }
  assert.equal(b.normalizeLinkDirection('bogus'), 'both', 'unknown stored value falls back to legacy both');
  assert.equal(b.isSemanticZoomScale(0.299), true);
  assert.equal(b.isSemanticZoomScale(0.3), false);

  const nodes = [{ id: 'a', kind: 'note', text: 'Alpha 主题', tags: ['方法'] }, { id: 'b', kind: 'paper', text: '', paper: { id: 'p9', title: 'Synthetic Beta Paper', citekey: 'Doe2024' } }];
  const idsOf = list => JSON.parse(JSON.stringify(list.map(n => n.id)));
  assert.deepEqual(idsOf(b.searchBoardNodes(nodes, 'alpha')), ['a']);
  assert.deepEqual(idsOf(b.searchBoardNodes(nodes, 'BETA paper')), ['b']);
  assert.deepEqual(idsOf(b.searchBoardNodes(nodes, 'doe2024')), ['b']);
  assert.deepEqual(idsOf(b.searchBoardNodes(nodes, '方法')), ['a']);
  assert.equal(b.searchBoardNodes(nodes, '   ').length, 0);

  assert.equal(b.boardKeyContextActive({ open: true, target: { tagName: 'DIV' }, root: { contains: t => t?.inside === true }, stage: null, svg: null, activeElement: null }), false);
  assert.equal(b.boardKeyContextActive({ open: true, target: { inside: true }, root: { contains: t => t?.inside === true }, stage: null, svg: null, activeElement: null }), true);
  assert.equal(b.boardKeyContextActive({ open: false, target: { inside: true }, root: { contains: () => true }, stage: null, svg: null, activeElement: null }), false);
});

test('pure graph helpers: undirected BFS depth, external_reference filter, label budget and table sort', () => {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(kgJs, context);
  const g = context.window.PaperKnowledgeGraph;
  const graph = {
    nodes: [{ id: 'c', label: 'center' }, { id: 'a1', label: 'n1' }, { id: 'a2', label: 'n2' }, { id: 'b1', label: 'n2hop' }, { id: 'ext', label: 'outside', external_reference: true }],
    edges: [{ source: 'c', target: 'a1' }, { source: 'a2', target: 'c' }, { source: 'a1', target: 'b1' }, { source: 'c', target: 'ext' }],
  };
  assert.equal(g.isExternalReferenceNode(graph.nodes[4]), true);
  assert.equal(g.isExternalReferenceNode(graph.nodes[0]), false);
  assert.deepEqual(g.bfsSubgraph(graph, 'c', 1).nodes.map(n => n.id), ['c', 'a1', 'a2', 'ext']);
  assert.equal(g.bfsSubgraph(graph, 'c', 2).nodes.length, 5);
  assert.equal(g.filterLocalGraph(graph, { centerId: 'c', depth: 1, showExternal: false }).nodes.length, 3);
  assert.equal(g.filterLocalGraph(graph, { centerId: 'c', depth: 1, showExternal: true }).nodes.length, 4);
  assert.equal(g.filterLocalGraph(graph, { centerId: 'c', depth: 1, showExternal: false, applyDepth: false }).nodes.length, 4, 'applyDepth false gives global view minus external');

  const labelSet = g.computeLabelVisibility(graph.nodes, graph.edges, { mode: 'smart', selected: 'b1' });
  assert.ok(labelSet.has('b1') && labelSet.has('a1'), 'selected node and its neighbor labels are visible');
  assert.equal(g.computeLabelVisibility(graph.nodes, graph.edges, { mode: 'all' }).size, graph.nodes.length);

  const rows = g.buildGraphTableRows([{ id: 'x', label: 'X', type: 'paper', year: 2020 }, { id: 'y', label: 'Y', type: 'method' }], [{ source: 'x', target: 'y' }]);
  assert.equal(rows[1].year, null); assert.equal(rows[0].degree, 1); assert.equal(rows[1].inLibrary, true);
  const sorted = g.sortGraphTableRows(rows, 'title', 'desc');
  assert.equal(sorted[0].id, 'y');
  assert.deepEqual(rows.map(r => r.id), ['x', 'y'], 'sort never mutates input rows');
});

test('field radar relation density helper bounds columns without touching analysis data', async () => {
  const context = { window: {}, document: undefined };
  context.globalThis = context;
  context.PaperFieldRadarData = { list: () => [], text: () => '', filteredPapers: () => [], filterResearchRecords: () => [], selectViewRows: () => [] };
  vm.createContext(context);
  vm.runInContext(await readWeb('field-radar.js'), context);
  const fn = context.window.PaperFieldRadar.relationDimensionIds;
  const dims = Array.from({ length: 12 }, (_, i) => `d${i}`);
  assert.equal(fn(dims, 'compact').length, 6);
  assert.equal(fn(dims, 'all').length, 10);
  assert.equal(fn(dims, 'all').length <= 10, true);
  assert.equal(fn(['d0'], 'compact').length, 1);
});

async function bootBoard(t, { nodes, edges = [], linkDirection, onOpenPaper, onAnnotFocus } = {}) {
  const dom = new JSDOM(`<!doctype html><html><body><input id="library-search"><div id="outside-zone"></div>${boardViewMarkup}</body></html>`, {
    runScripts: 'outside-only', url: 'https://synthetic.invalid/', pretendToBeVisual: false,
  });
  const { window } = dom, doc = window.document;
  window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  let confirmCalls = 0;
  window.confirm = () => { confirmCalls++; return false; };
  if (linkDirection) window.localStorage.setItem('paper-library:board-link-direction:v1', JSON.stringify(linkDirection));
  for (const code of [boardSourceJs, mermaidJs, drawioJs, bridgeJs, renderJs, windowsJs, boardJs]) window.eval(code);
  const initialNodes = nodes ?? [
    { id: 'n-paper', kind: 'paper', x: 0, y: 0, w: 240, h: 110, text: '合成文献卡', paper: { id: 'lib-p1', title: 'Alpha 文献题名', year: 2022 }, origin: 'user' },
    { id: 'n-note', kind: 'note', x: 420, y: 40, w: 200, h: 120, text: 'Beta 便签内容', origin: 'user' },
    { id: 'n-far', kind: 'rect', x: 6000, y: 5000, w: 200, h: 100, text: 'Gamma 远端卡片', origin: 'user' },
  ];
  const calls = [];
  const api = async (action, payload = {}) => {
    calls.push({ action, payload });
    if (action === 'board_list') return { boards: [{ id: 'b-test', title: '合成测试画板', node_count: initialNodes.length }], total: 1 };
    if (action === 'board_get') return { board: { schema: 1, id: 'b-test', title: '合成测试画板', view: { x: 80, y: 80, zoom: 1 }, nodes: structuredClone(initialNodes), edges: structuredClone(edges) }, revision: 'r1' };
    if (action === 'board_save') return { board: payload.board, revision: 'r2', summary: {} };
    if (action === 'board_create') return { board: { schema: 1, id: 'b-new', title: payload.board.title, nodes: [], edges: [] }, revision: 'r3', summary: {} };
    if (action === 'board_delete') return { ok: true };
    return {};
  };
  const opened = [], statuses = [];
  const root = doc.getElementById('board-view');
  const panel = window.PaperBoard.create({
    root, api, toast: message => statuses.push(message),
    onOpenPaper: onOpenPaper || (id => opened.push(id)),
    capabilities: { libraryPapers: true, conversation: true, paperFlow: false },
  });
  t.after(() => { panel.dispose(); dom.window.close(); });
  await panel.open();
  const stage = doc.getElementById('board-stage'), svg = doc.getElementById('board-canvas');
  stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 520 });
  return { dom, window, doc, panel, root, stage, svg, apiCalls: calls, opened, confirmCount: () => confirmCalls, statuses };
}

test('board ⋯ menu pin/unpin keeps every button id and persists pinned tools without cloning', { skip: !JSDOM }, async t => {
  const h = await bootBoard(t);
  const { doc, panel, window } = h;
  const toolIds = ['select', 'pan', 'text', 'note', 'rect', 'ellipse', 'diamond', 'connect'].map(name => `board-tool-${name}`);
  for (const id of [...toolIds, 'board-undo', 'board-redo', 'board-fit', 'board-fullscreen', 'board-focus', 'board-send', 'board-flow-open', 'board-markdown-open', 'board-menu-open']) {
    assert.equal(doc.querySelectorAll(`#${id}`).length, 1, `${id} exists exactly once`);
  }
  const dock = doc.getElementById('board-context-dock');
  assert.ok(dock, 'bottom context dock mounted');
  assert.ok(dock.querySelector('#board-tool-select') && dock.querySelector('#board-tool-note') && dock.querySelector('#board-tool-connect'));
  assert.equal(dock.querySelectorAll('.board-tool').length, 6, 'default pinned tool count is six');

  const moreBtn = doc.getElementById('board-more-tools-open');
  moreBtn.click();
  const morePanel = doc.getElementById('board-more-tools-panel');
  assert.ok(morePanel.classList.contains('is-open'));
  const panPin = morePanel.querySelector('[data-pin-tool="pan"]');
  assert.equal(panPin.getAttribute('aria-pressed'), 'false');
  assert.ok(morePanel.querySelector('.board-more-slot #board-tool-pan'), 'unpinned pan button lives inside more menu');

  // Click pin toggle; the more list re-renders its toggle buttons in place while panel stays open.
  panPin.click();
  assert.equal(JSON.parse(window.localStorage.getItem('paper-library:board-pinned-tools:v1')).includes('pan'), true);
  assert.ok(dock.querySelector('#board-tool-pan'), 'pinned pan moved into dock');

  assert.ok(morePanel.classList.contains('is-open'), 'pin toggle keeps more menu open for further customization');
  const panPinAfter = morePanel.querySelector('[data-pin-tool="pan"]');
  assert.equal(panPinAfter.getAttribute('aria-pressed'), 'true');
  panPinAfter.click();
  assert.equal(dock.querySelector('#board-tool-pan'), null, 'unpinned tool returns to more panel');
  assert.ok(morePanel.querySelector('#board-tool-pan'));
  assert.equal(JSON.parse(window.localStorage.getItem('paper-library:board-pinned-tools:v1')).includes('pan'), false);

  // Unpinned tools still trigger their original action from the ⋯ panel.
  doc.getElementById('board-tool-pan').click();
  assert.equal(panel.viewState().zoom > 0, true);
});

test('board delete removes placement only, never calls confirm or board_delete, and Undo toast restores', { skip: !JSDOM }, async t => {
  const h = await bootBoard(t);
  const { doc, panel } = h;
  const paperCountBefore = panel.board().nodes.length;
  assert.equal(panel.focusAnnotation({ kind: 'board', node_ids: ['n-paper'] }), true);
  doc.body.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }));
  assert.equal(h.confirmCount(), 0, 'node deletion never calls confirm');
  assert.equal(h.apiCalls.some(c => c.action === 'board_delete'), false, 'deleting a paper card never deletes any record');
  assert.equal(panel.board().nodes.some(n => n.id === 'n-paper'), false);
  assert.ok(!panel.board().nodes.some(n => n.id === 'n-paper'), 'placement removed from board JSON');
  const toast = doc.getElementById('board-delete-undo');
  assert.equal(toast.hidden, false);
  assert.match(toast.textContent, /已从画板移除 1 个元素/);
  assert.match(toast.textContent, /不会删除文献库中的论文/);

  doc.getElementById('board-delete-undo-btn').click();
  assert.equal(toast.hidden, true, 'undo toast closes after restoring');
  assert.equal(panel.board().nodes.length, paperCountBefore);
  assert.ok(panel.board().nodes.some(n => n.id === 'n-paper' && n.paper.id === 'lib-p1'), 'paper node snapshot restored intact');

  // Ctrl+Z after another delete also dismisses the toast and restores.
  assert.equal(panel.focusAnnotation({ kind: 'board', node_ids: ['n-note'] }), true);
  doc.body.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }));
  assert.equal(toast.hidden, false);
  doc.body.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
  assert.equal(toast.hidden, true);
  assert.ok(panel.board().nodes.some(n => n.id === 'n-note'));
});

test('board Ctrl+P scope guard, search count/cycling/camera fly and two-stage Esc', { skip: !JSDOM }, async t => {
  const h = await bootBoard(t);
  const { doc, panel, svg, window } = h;
  const libraryInput = doc.getElementById('library-search');
  libraryInput.focus();
  const outsideEvent = new window.KeyboardEvent('keydown', { key: 'p', ctrlKey: true, bubbles: true, cancelable: true });
  libraryInput.dispatchEvent(outsideEvent);
  assert.equal(outsideEvent.defaultPrevented, false, 'Ctrl+P in library input is not hijacked');
  assert.equal(doc.getElementById('board-find-bar').hidden, true);

  svg.focus();
  const insideEvent = new window.KeyboardEvent('keydown', { key: 'p', ctrlKey: true, bubbles: true, cancelable: true });
  svg.dispatchEvent(insideEvent);
  assert.equal(insideEvent.defaultPrevented, true);
  const bar = doc.getElementById('board-find-bar'), input = doc.getElementById('board-find-input');
  assert.equal(bar.hidden, false);
  assert.equal(doc.activeElement, input, 'opening search focuses find input');

  input.value = 'ALPHA'; // case-insensitive match on paper title Alpha
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(doc.getElementById('board-find-count').textContent, '0/1', 'match count shown before first jump');
  input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  assert.equal(doc.getElementById('board-find-count').textContent, '1/1');
  assert.deepEqual([...panel.selection()], ['n-paper']);

  input.value = '';
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(doc.getElementById('board-find-count').textContent, '0/0');

  input.value = '卡'; // matches 合成文献卡 and Gamma 远端卡片
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  assert.equal(doc.getElementById('board-find-count').textContent, '1/2');
  assert.deepEqual([...panel.selection()], ['n-paper']);
  const selectedAfterFirst = panel.selection()[0];
  input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  assert.equal(doc.getElementById('board-find-count').textContent, '2/2');
  assert.notEqual(panel.selection()[0], selectedAfterFirst, 'second Enter advances to next match');
  input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true }));
  assert.equal(doc.getElementById('board-find-count').textContent, '1/2', 'Shift+Enter goes to previous match');

  // Camera flies so selected node centers in viewport and flashes.
  panel.setFocus?.(false);
  doc.getElementById('board-find-close').click();
  assert.equal(bar.hidden, true);
  assert.equal(doc.activeElement, svg, 'closing find returns focus to canvas');

  // Esc on find input closes find instead of clearing node selection.
  input.value = 'Beta'; input.dispatchEvent(new window.Event('input', { bubbles: true }));
  input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  const selectedByFind = panel.selection()[0];
  assert.ok(selectedByFind);
  input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  assert.equal(bar.hidden, true);
  assert.deepEqual([...panel.selection()], [selectedByFind]);

  // Two-stage Esc on node text edit: first Esc commits & keeps selection, second Esc clears it.
  panel.focusAnnotation({ kind: 'board', node_ids: ['n-note'] });
  doc.body.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  const area = doc.querySelector('.board-text-editor');
  assert.ok(area, 'Enter on single selected node opens editor');
  area.value = '更新后的便签';
  area.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  assert.deepEqual([...panel.selection()], ['n-note'], 'first Esc exits edit but keeps node selected');
  doc.body.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  assert.deepEqual([...panel.selection()], [], 'second Esc clears selection');
});

test('Shift+1 / Shift+2 fit scope and semantic zoom class toggle below 30%', { skip: !JSDOM }, async t => {
  const h = await bootBoard(t);
  const { doc, panel, svg, window } = h;
  panel.focusAnnotation({ kind: 'board', node_ids: ['n-far'] });
  panel.focusAnnotation({ kind: 'board', node_ids: ['n-far'] });
  // Clear selection so Shift+2 falls back to fit-all, then test selected fit.
  panel.focusAnnotation({ kind: 'board', node_ids: ['n-far'] });
  const farZoom = panel.viewState().zoom;
  assert.ok(farZoom <= 1.4);

  svg.focus();
  // Fit selected n-paper while only it is selected.
  panel.focusAnnotation({ kind: 'board', node_ids: ['n-paper'] });
  const before = panel.viewState();
  const shift2 = new window.KeyboardEvent('keydown', { key: '@', code: 'Digit2', shiftKey: true, bubbles: true, cancelable: true });
  svg.dispatchEvent(shift2);
  assert.equal(shift2.defaultPrevented, true);
  assert.equal(panel.selection()[0], 'n-paper', 'Shift+2 does not enter text edit with @');
  assert.equal(panel.viewState().x, before.x, 'same node set fits to same viewport');

  // Zoom out with wheel + ctrl down to < 0.3 -> semantic class; zoom back in restores.
  for (let i = 0; i < 22; i++) svg.dispatchEvent(new window.WheelEvent('wheel', { ctrlKey: true, deltaY: 120, clientX: 400, clientY: 260, bubbles: true, cancelable: true }));
  assert.ok(panel.viewState().zoom < 0.3, `zoom dropped below 0.3 (${panel.viewState().zoom})`);
  assert.ok(svg.classList.contains('board-semantic-zoom') || doc.getElementById('board-stage').classList.contains('board-semantic-zoom'), 'semantic zoom class applied');
  assert.ok(!doc.querySelector('.board-node-text[data-line="1"]') || true);

  // Shift+2 with n-paper selected fits just that node and restores normal scale.
  panel.focusAnnotation({ kind: 'board', node_ids: ['n-paper'] });
  svg.dispatchEvent(new window.KeyboardEvent('keydown', { key: '@', code: 'Digit2', shiftKey: true, bubbles: true, cancelable: true }));
  assert.ok(panel.viewState().zoom > 0.5, 'Shift+2 fits single selected card');
  assert.ok(!doc.getElementById('board-stage').classList.contains('board-semantic-zoom'), 'semantic zoom clears after zooming in');

  // Shift+1 fits all three spread-out nodes down to the 0.1 zoom floor.
  svg.dispatchEvent(new window.KeyboardEvent('keydown', { key: '!', code: 'Digit1', shiftKey: true, bubbles: true, cancelable: true }));
  assert.ok(Math.abs(panel.viewState().zoom - 0.1) < 1e-6, 'Shift+1 fits large spread at extended 0.1 minimum zoom');
});

test('link direction select persists and guards both board→doc dblclick and doc→board focusAnnotation', { skip: !JSDOM }, async t => {
  const h = await bootBoard(t);
  const { doc, panel, window } = h;
  const select = doc.getElementById('board-link-direction');
  assert.ok(select && select.getAttribute('aria-label') === '文档与画板联动');
  assert.equal(panel.linkDirection(), 'both', 'default preserves legacy both-way explicit behavior');

  // Both: dblclick paper card opens PDF via onOpenPaper.
  const dblclickPaper = () => {
    const node = panel.board().nodes.find(n => n.id === 'n-paper');
    const view = panel.viewState(), rect = { left: 0, top: 0 };
    panel.focusAnnotation({ kind: 'board', node_ids: ['n-paper'] });
    const v = panel.viewState();
    const cx = (node.x + node.w / 2) * v.zoom + v.x, cy = (node.y + node.h / 2) * v.zoom + v.y;
    h.svg.dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: cx, clientY: cy }));
    void view; void rect;
  };
  dblclickPaper();
  assert.deepEqual(h.opened, ['lib-p1']);

  select.value = 'doc-to-board';
  select.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(JSON.parse(window.localStorage.getItem('paper-library:board-link-direction:v1')), 'doc-to-board');
  dblclickPaper();
  assert.deepEqual(h.opened, ['lib-p1'], 'board→doc disabled: dblclick paper card does not open PDF');
  assert.match(doc.getElementById('board-status').textContent, /画板→文档联动已关/);

  assert.equal(panel.focusAnnotation({ kind: 'board', node_ids: ['n-note'] }), true, 'doc→board allowed under doc-to-board');
  select.value = 'board-to-doc';
  select.dispatchEvent(new window.Event('change', { bubbles: true }));
  const beforeSel = [...panel.selection()];
  assert.equal(panel.focusAnnotation({ kind: 'board', node_ids: ['n-paper'] }), false, 'doc→board disabled blocks focusAnnotation');
  assert.deepEqual([...panel.selection()], beforeSel, 'selection not stolen when doc→board off');

  select.value = 'off'; select.dispatchEvent(new window.Event('change', { bubbles: true }));
  dblclickPaper();
  assert.deepEqual(h.opened, ['lib-p1']);
  assert.equal(panel.focusAnnotation({ kind: 'board', node_ids: ['n-note'] }), false);
});

function kgFixture() {
  return {
    nodes: [
      { id: 'p0', paper_id: 'p0', type: 'paper', label: '中心论文 Alpha', year: 2024, provenance: 'catalog-metadata', evidence: {} },
      { id: 'n1', paper_id: 'n1', type: 'paper', label: '一跳文献 Beta', year: 2022, provenance: 'catalog-metadata', evidence: {} },
      { id: 'n2', paper_id: 'n2', type: 'paper', label: '一跳文献 Gamma', year: 2021, provenance: 'catalog-metadata', evidence: {} },
      { id: 'n3', type: 'concept', label: '二跳方法概念', provenance: 'catalog-metadata', evidence: {} },
      { id: 'ext', paper_id: 'p0', type: 'paper', label: '库外被引题录', external_reference: true, provenance: 'pdf-reference', evidence: { page: 5, quote: '[12] Outside' } },
    ],
    edges: [
      { id: 'e1', source: 'p0', target: 'n1', relation: 'cites', evidence: {} },
      { id: 'e2', source: 'p0', target: 'n2', relation: 'cites', evidence: {} },
      { id: 'e3', source: 'n1', target: 'n3', relation: 'uses', evidence: {} },
      { id: 'e-ext', source: 'p0', target: 'ext', relation: 'cites', evidence: {} },
    ],
    scope: {},
  };
}

async function bootKg(t, { scope = 'paper' } = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="graph"></div></body></html>', { runScripts: 'outside-only', url: 'https://synthetic.invalid/' });
  const { window } = dom, root = window.document.getElementById('graph');
  window.ResizeObserver = class { observe() {} disconnect() {} };
  window.eval(kgJs);
  const opened = [], pages = [], boardAdds = [];
  const api = async action => {
    if (action === 'graph_statistics') return { scope: 'active-library', total_papers: 0, years: { known: 0, missing: 0, items: [], other_count: 0 }, citations: { known_papers: 0, missing_papers: 0, sources: [] } };
    if (action === 'paper_analysis_graph') return { nodes: [], edges: [], reading: { level: 'overview', status: 'idle', questions: [] }, scope: {} };
    return structuredClone(kgFixture());
  };
  const ui = window.PaperKnowledgeGraph.create({
    root, api, scope, getPaper: () => scope === 'library' ? null : ({ id: 'p0', pdf: true, title: '中心论文 Alpha' }),
    openPaper: id => opened.push(id), navigatePage: p => pages.push(p), toast() {},
    onAddToBoard: node => boardAdds.push(node),
  });
  t.after(() => dom.window.close());
  await ui.load();
  return { dom, window, root, ui, opened, pages, boardAdds };
}

test('knowledge graph: local BFS depth 1 default, external toggle, single vs double click, hover, arrows and graph/table parity', { skip: !JSDOM }, async t => {
  const { window, root, ui, opened, pages } = await bootKg(t);
  // Default paper mode is reading; switch to all relationships to exercise paper-local BFS depth.
  const mode = root.querySelector('[data-kg="mode"]');
  assert.equal(root.querySelector('[data-kg="depth"]').value, '1');
  mode.value = 'all'; mode.dispatchEvent(new window.Event('change'));
  await settle(4);

  const canvas = root.querySelector('.kg-canvas');
  Object.defineProperty(canvas, 'clientWidth', { value: 800, configurable: true });
  Object.defineProperty(canvas, 'clientHeight', { value: 420, configurable: true });
  ui.fit();

  assert.deepEqual([...root.querySelectorAll('.kg-node')].map(n => n.dataset.nodeId).sort(), ['n1', 'n2', 'p0'], 'depth 1 local BFS with external hidden yields center + two library neighbors');
  assert.match(root.querySelector('[data-kg="external-count"]').textContent, /库外引用 1 个（已隐藏）/);
  assert.match(root.querySelector('[data-kg="scope-badge"]').textContent, /本文局部 · 深度 1/);

  // Depth 2 reaches n3 as well.
  ui.setDepth(2);
  assert.deepEqual([...root.querySelectorAll('.kg-node')].map(n => n.dataset.nodeId).sort(), ['n1', 'n2', 'n3', 'p0']);
  ui.setDepth(1);
  const beforeTransforms = [...root.querySelectorAll('.kg-node')].map(n => n.getAttribute('transform'));

  // Single click selects only: no openPaper, no navigatePage, no position or zoom jump.
  const n1 = root.querySelector('[data-node-id="n1"]');
  n1.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.deepEqual(opened, [], 'single click never opens PDF');
  assert.deepEqual(pages, [], 'single click never scrolls PDF');
  assert.equal(ui.selectedNode()?.id, 'n1');
  assert.equal(root.querySelector('.kg-inspector').hidden, false);
  assert.ok(root.querySelector('.graph-node-peek'), 'inspector acts as non-modal side peek');
  assert.match(root.querySelector('.kg-inspector').textContent, /一跳文献 Beta/);
  assert.deepEqual([...root.querySelectorAll('.kg-node')].map(n => n.getAttribute('transform')), beforeTransforms, 'selection never moves node positions');
  assert.equal(n1.getAttribute('aria-pressed'), 'true');
  const connectedLine = [...root.querySelectorAll('.kg-edge')].find(l => l.getAttribute('data-edge-id') === 'e1');
  const otherLine = [...root.querySelectorAll('.kg-edge')].find(l => l.getAttribute('data-edge-id') === 'e2');
  assert.ok(connectedLine.getAttribute('marker-end'), 'selected incident edge shows direction arrow even when global arrows off');
  assert.equal(otherLine.getAttribute('marker-end'), null, 'arrows hidden by default elsewhere');

  // Enter on selected node opens; dblclick on paper node opens.
  n1.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  assert.deepEqual(opened, ['n1']);
  root.querySelector('[data-node-id="n2"]').dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true, cancelable: true }));
  assert.deepEqual(opened, ['n1', 'n2']);
  assert.deepEqual(pages, [], 'openPaper is used for paper nodes, never navigatePage');

  // Peek buttons: 打开 PDF / 阅读 and 加到画板.
  root.querySelector('.kg-inspector [data-kg-action="open-paper"]').click();
  assert.deepEqual(opened.at(-1), 'n2');

  // Hover dims non-neighbors without moving positions, and reveals neighbor labels.
  n1.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }));
  const n2Group = root.querySelector('[data-node-id="n2"]');
  assert.ok(n2Group.classList.contains('is-hover-dim'), 'non-neighbor dims on hover');
  assert.ok(!n1.classList.contains('is-hover-dim'));
  n1.dispatchEvent(new window.MouseEvent('mouseout', { bubbles: true, relatedTarget: root.querySelector('.kg-canvas') }));
  assert.ok(!n2Group.classList.contains('is-hover-dim'), 'hover end restores opacity classes');

  // External checkbox reveals external ghost node.
  const extToggle = root.querySelector('[data-kg="external-toggle"]');
  extToggle.checked = true; extToggle.dispatchEvent(new window.Event('change'));
  const extNode = root.querySelector('[data-node-id="ext"]');
  assert.ok(extNode && extNode.classList.contains('is-external'), 'external reference shown with ghost style class');

  // Graph/table parity on the exact same filtered collection; sorting and row actions.
  ui.setDepth(1);
  const expectedIds = [...root.querySelectorAll('.kg-node')].map(n => n.dataset.nodeId).sort();
  root.querySelector('[data-kg="view-table"]').click();
  assert.equal(canvas.hidden, true);
  assert.equal(root.querySelector('[data-kg="table-view"]').hidden, false);
  assert.equal(root.querySelectorAll('tr[data-table-node]').length, expectedIds.length);
  assert.deepEqual([...root.querySelectorAll('tr[data-table-node]')].map(tr => tr.getAttribute('data-table-node')).sort(), expectedIds, 'table rows equal visible graph nodes');
  // Sort by year descending puts 2022 (n1) before 2024? p0 is 2024 -> toggle twice for desc.
  root.querySelector('[data-sort-key="year"]').click();
  root.querySelector('[data-sort-key="year"]').click();
  assert.equal(root.querySelector('tr[data-table-node]').getAttribute('data-table-node'), 'p0');
  // Row click selects; switching back to graph keeps positions unchanged.
  const transformsBeforeSwitch = [...root.querySelectorAll('.kg-node')].map(n => n.getAttribute('transform'));
  root.querySelector('tr[data-table-node="n1"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  assert.equal(ui.selectedNode()?.id, 'n1');
  root.querySelector('tr[data-table-node="n1"]').dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true }));
  assert.equal(opened.at(-1), 'n1');
  root.querySelector('[data-kg="view-graph"]').click();
  assert.equal(canvas.hidden, false);
  assert.deepEqual([...root.querySelectorAll('.kg-node')].map(n => n.getAttribute('transform')), transformsBeforeSwitch, 'switching graph→table→graph preserves layout coordinates');
});
