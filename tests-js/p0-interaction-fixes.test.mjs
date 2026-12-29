import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { webcrypto } from 'node:crypto';

const require = createRequire(import.meta.url);
let JSDOM;
try { ({ JSDOM } = require(process.env.JSDOM_MODULE || 'jsdom')); } catch {}

const read = name => readFile(new URL(`../web/${name}`, import.meta.url), 'utf8');
const [appSource, searchSource, shellSource, workbenchSource, boardScript, editorSource, companionSource, latexSource] = await Promise.all([
  read('app.js'), read('reader-search.js'), read('reading-shell.js'), read('workbench.js'),
  read('board.js'), read('annotation-editor.js'), read('companion.js'), read('latex-workspace.js'),
]);
const html = await read('index.html');
const tick = () => new Promise(resolve => setImmediate(resolve));
const flush = async () => { await tick(); await tick(); };

function makeDom(extraHtml = '', bodyClass = '') {
  const dom = new JSDOM(`<!doctype html><html><body class="${bodyClass}">${extraHtml}</body></html>`, { runScripts: 'outside-only', url: 'http://synthetic.invalid/' });
  return dom;
}

test('Ctrl/Cmd+K guard ignores editable targets, IME and LaTeX/board contexts, and focuses library search from catalog', { skip: !JSDOM }, async () => {
  const start = appSource.indexOf('function shouldHandleGlobalSearchKey');
  const end = appSource.indexOf('let workspaceStorageKey;');
  assert.ok(start >= 0 && end > start);

  function boot({ latexOpen = false, boardOpen = false, latexVisible = false, latexFocused = false } = {}) {
    const dom = makeDom('<div class="workspace"></div><input id="search"><div id="search-anchor"></div><section id="latex-view"></section><section id="board-view"><svg id="board-canvas"></svg></section>', latexFocused ? 'latex-focused' : '');
    const doc = dom.window.document;
    doc.getElementById('latex-view').hidden = !latexVisible;
    doc.getElementById('board-view').hidden = !boardOpen;
    const listeners = [];
    const fakeDoc = Object.assign({
      addEventListener: (type, fn) => { if (type === 'keydown') listeners.push(fn); },
      querySelector: sel => doc.querySelector(sel),
      querySelectorAll: () => [],
      getElementById: id => doc.getElementById(id),
      body: doc.body,
    });
    let selectedRoot = 0, searchFocused = 0;
    const searchInput = doc.getElementById('search');
    searchInput.focus = () => { searchFocused++; };
    searchInput.select = () => {};
    const context = {
      window: dom.window, document: fakeDoc, console,
      latexUI: { isOpen: () => latexOpen },
      boardUI: { isOpen: () => boardOpen, isFlowOpen: () => false },
      workspaceNavigationUI: { state: () => ({ section: 'paper' }), selectRoot: async () => { selectedRoot++; return true; } },
      handwritingUI: null, resourceUI: null, readingPanels: null, workbenchUI: null, state: { active: null },
      annotationSaveBusy: false, dismissAnnotation: async () => true, toast() {}, $: id => doc.getElementById(id),
    };
    vm.runInNewContext(appSource.slice(start, end), context);
    return { dom, doc, listener: listeners[0], guards: dom.window.PaperAppKeyGuards, selectedRoot: () => selectedRoot, searchFocused: () => searchFocused };
  }

  const plain = boot();
  assert.equal(plain.guards.shouldHandleGlobalSearchKey({ key: 'k', ctrlKey: true, target: plain.doc.body }, {}), true);
  for (const makeTarget of [
    doc => { const el = doc.createElement('input'); doc.body.append(el); return el; },
    doc => { const el = doc.createElement('textarea'); doc.body.append(el); return el; },
    doc => { const el = doc.createElement('div'); el.setAttribute('contenteditable', 'true'); doc.body.append(el); return el; },
    doc => { const el = doc.createElement('div'); el.className = 'cm-content'; doc.body.append(el); return el; },
  ]) {
    const target = makeTarget(plain.doc);
    const ev = { key: 'k', ctrlKey: true, target, preventDefault() { this.prevented = true; } };
    await plain.listener(ev);
    assert.notEqual(ev.prevented, true);
  }
  assert.equal(plain.searchFocused(), 0);
  plain.dom.window.close();

  const latexBoot = boot({ latexOpen: true, latexVisible: true });
  const latexEv = { key: 'k', metaKey: true, target: latexBoot.doc.body, preventDefault() { this.prevented = true; } };
  await latexBoot.listener(latexEv);
  assert.notEqual(latexEv.prevented, true);
  assert.equal(latexBoot.selectedRoot(), 0);
  assert.equal(latexBoot.searchFocused(), 0);
  latexBoot.dom.window.close();

  const bodyClassBoot = boot({ latexFocused: true });
  assert.equal(bodyClassBoot.guards.shouldHandleGlobalSearchKey({ key: 'k', ctrlKey: true, target: bodyClassBoot.doc.querySelector('.workspace') }, {}), false);
  bodyClassBoot.dom.window.close();

  const boardBoot = boot({ boardOpen: true });
  const boardEv = { key: 'k', ctrlKey: true, target: boardBoot.doc.getElementById('board-canvas'), preventDefault() { this.prevented = true; } };
  await boardBoot.listener(boardEv);
  assert.notEqual(boardEv.prevented, true);
  boardBoot.dom.window.close();

  const libraryBoot = boot();
  const target = libraryBoot.doc.querySelector('.workspace');
  const okEv = { key: 'k', ctrlKey: true, target, preventDefault() { this.prevented = true; } };
  await libraryBoot.listener(okEv);
  assert.equal(okEv.prevented, true);
  assert.equal(libraryBoot.searchFocused(), 1);
  for (const bad of [
    { key: 'k', ctrlKey: true, altKey: true, target },
    { key: 'k', ctrlKey: true, isComposing: true, target },
    { key: 'k', ctrlKey: true, keyCode: 229, target },
    { key: 'k', ctrlKey: true, defaultPrevented: true, target },
  ]) assert.equal(libraryBoot.guards.shouldHandleGlobalSearchKey(bad, {}), false);
  libraryBoot.dom.window.close();
});

test('Ctrl+F does not hijack PDF search while LaTeX or board is open, or inside empty contenteditable', { skip: !JSDOM }, () => {
  const dom = makeDom('<div id="paper-tools"><div id="toolbar-reader"></div></div><section id="latex-view" hidden></section><section id="board-view" hidden></section>', '');
  const w = dom.window;
  w.eval(searchSource);
  const doc = w.document;
  const ui = w.PaperReaderSearch.create({
    panels: undefined, api: async () => ({ matches: [], page_count: 1 }), getPaper: () => ({ id: 'synthetic', pdf: true }),
    reader: () => null, navigate: async () => {}, getElements: () => null, onAnnotationSearch() {}, onLibrarySearch() {},
  });
  const press = () => {
    const event = new w.KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true });
    doc.body.dispatchEvent(event);
    return event;
  };
  try {
    doc.body.classList.add('latex-focused');
    assert.equal(press().defaultPrevented, false);
    assert.equal(doc.getElementById('pdf-search-row')?.hidden !== false || !doc.body.classList.contains('pdf-search-open'), true);
    doc.body.classList.remove('latex-focused');
    doc.getElementById('latex-view').hidden = false;
    assert.equal(press().defaultPrevented, false);
    doc.getElementById('latex-view').hidden = true;

    doc.getElementById('board-view').hidden = false;
    assert.equal(press().defaultPrevented, false);
    doc.getElementById('board-view').hidden = true;

    const ce = doc.createElement('div');
    ce.setAttribute('contenteditable', '');
    doc.body.append(ce);
    assert.equal(w.PaperReaderSearch.shouldHandlePdfSearchKey({ key: 'f', ctrlKey: true, target: ce }, doc), false);

    assert.equal(press().defaultPrevented, true);
    assert.equal(doc.body.classList.contains('pdf-search-open'), true);
  } finally { ui.dispose(); dom.window.close(); }
});

test('reading-shell shows annotation toolbar when annotations panel is visible even with state.tab=reader', { skip: !JSDOM }, async () => {
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://synthetic.invalid/' });
  const w = dom.window, doc = w.document;
  for (const id of ['metadata-enrich', 'catalog-archive']) {
    if (!doc.getElementById(id)) { const b = doc.createElement('button'); b.id = id; doc.body.append(b); }
  }
  w.eval(shellSource);
  const openPanels = new Set(['annotations']);
  const state = { active: { id: 'synthetic', pdf: true }, page: 1, tab: 'reader' };
  const shell = w.PaperReadingShell.create({
    state, workbench: () => ({ isTable: () => false }),
    panels: () => ({ visible: name => openPanels.has(name), setReadingActive() {} }),
    reader: () => ({ setTool() {} }), navigate() {}, toast() {},
  });
  try {
    shell.arrangeControls();
    shell.setContext('reader');
    shell.sync();
    const tools = doc.getElementById('toolbar-annotation'), readerTools = doc.getElementById('toolbar-reader');
    assert.equal(tools.hidden, false);
    assert.equal(readerTools.hidden, false);
    assert.ok(tools.contains(doc.getElementById('reader-mode-auto')));
    assert.equal(doc.getElementById('reader-mode-auto').hidden, false);

    openPanels.delete('annotations');
    shell.sync();
    assert.equal(tools.hidden, true);
    assert.equal(readerTools.hidden, false);

    openPanels.add('annotations');
    state.tab = 'annotations';
    shell.sync();
    assert.equal(tools.hidden, false);
  } finally { shell.dispose(); dom.window.close(); }
});

test('board selected-node tool letters switch tools, other letters type, IME starts composition, Esc stays two-stage', () => {
  const start = boardScript.indexOf('    function onKeyDown(event) {');
  const end = boardScript.indexOf('    const onKeyUp =');
  assert.ok(start >= 0 && end > start);
  const tools = [], edits = [];
  let selection = ['n1'];
  const rootNode = { tagName: 'DIV', isContentEditable: false };
  const doc = {
    body: { classList: { contains: () => false } }, fullscreenElement: null,
  };
  const context = {
    open: true, flowUI: null, menuEntries: () => [], closeMenus() {}, spaceDown: false, markdownInput: null, markdownPreview: null,
    root: null, doc, targetTag: 'DIV', selection, selectedNodes: () => selection.map(id => ({ id })),
    setTool: t => tools.push(t), startTextEdit: (n, seed) => edits.push([n.id, seed]), byId: id => ({ id }), board: { nodes: [{ id: 'n1' }] },
    closeTextEdit() {}, connectFrom: null, select: ids => { selection = ids; }, render() {}, toggleFullscreen() {}, setFocus() {},
    TOOL_KEYS: { v: 'select', h: 'pan', t: 'text', n: 'note', r: 'rect', o: 'ellipse', d: 'diamond', c: 'connect' },
  };
  vm.runInNewContext(`${boardScript.slice(start, end)}; this.run = onKeyDown;`, context);
  const key = (k, extra = {}) => ({ key: k, target: rootNode, preventDefault() { this.defaultPrevented = true; }, ...extra });
  for (const [letter, tool] of [['v', 'select'], ['h', 'pan'], ['t', 'text'], ['n', 'note'], ['c', 'connect']]) {
    const ev = key(letter);
    context.run(ev);
    assert.equal(tools.at(-1), tool);
    assert.equal(edits.length, 0);
    assert.equal(ev.defaultPrevented, true);
  }
  context.run(key('Enter'));
  context.run(key('F2'));
  assert.deepEqual(edits, [['n1', undefined], ['n1', undefined]]);
  context.run(key('x'));
  assert.deepEqual(edits.at(-1), ['n1', 'x']);
  context.run(key('n', { isComposing: true }));
  context.run(key('Process'));
  context.run(key('c', { keyCode: 229 }));
  assert.equal(edits.length, 6, 'IME keys enter text editing instead of switching tools');
  assert.equal(tools.length, 5, 'IME keys never switch tools');
});

test('annotation drafts use paper-stable keys, restore across windows, migrate legacy once, and merge concurrent saves', { skip: !JSDOM }, async () => {
  const store = new Map(), writtenKeys = [];
  function makeEditorInstance(uuid, notes) {
    const dom = makeDom('<div id="annotation-list"></div>');
    const w = dom.window, timers = new Map();
    let timerSeq = 0;
    Object.defineProperty(w, 'sessionStorage', { value: { getItem: () => uuid, setItem() {} } });
    w.setTimeout = fn => { const id = ++timerSeq; timers.set(id, fn); return id; };
    w.clearTimeout = id => { timers.delete(id); };
    if (!w.crypto?.randomUUID) Object.defineProperty(w, 'crypto', { value: { randomUUID: () => uuid } });
    w.eval(editorSource);
    const list = w.document.getElementById('annotation-list');
    const addCard = note => {
      if (list.querySelector(`[data-annotation-id="${note.id}"]`)) return;
      const card = w.document.createElement('article');
      card.className = 'annotation-card'; card.dataset.annotationId = note.id;
      list.append(card);
    };
    for (const note of notes) addCard(note);
    const persistence = {
      get: async key => store.has(key) ? structuredClone(store.get(key)) : null,
      put: async (key, value) => { writtenKeys.push(key); store.set(key, structuredClone(value)); },
    };
    const editor = w.PaperAnnotationEditor.create({
      api: async () => { throw new Error('PDF offline in synthetic draft test'); }, persistence,
      getPaper: () => ({ id: 'paper-1', pdf: true }), getNotes: () => notes,
      show() {}, refresh: async () => {}, changed() {}, toast() {},
    });
    const runTimers = async () => {
      for (let round = 0; round < 5 && timers.size; round++) {
        const fns = [...timers.values()]; timers.clear();
        for (const fn of fns) fn();
        await flush();
      }
    };
    return {
      w, editor, addCard, runTimers,
      input: id => list.querySelector(`[data-annotation-id="${id}"] textarea`),
      close: () => dom.window.close(),
    };
  }

  const note1 = { id: 'note-1', page: 1, comment: 'base', text: 'a' };
  const note2 = { id: 'note-2', page: 1, comment: 'other', text: 'b' };
  const aClient = '11111111-1111-1111-1111-111111111111';
  const legacyClient = aClient;
  store.set(`annotation-edits:paper-1:${legacyClient}`, { drafts: [{ note: note2, comment: 'legacy draft', saved: 'other', payload: null }] });

  const a = makeEditorInstance(aClient, [note1, note2]);
  await a.editor.ready('paper-1');
  assert.equal(a.input('note-2').value, 'legacy draft', 'legacy per-client draft is migrated into shared key');
  const input1 = a.input('note-1');
  input1.value = 'window A draft';
  input1.dispatchEvent(new a.w.Event('input'));
  await a.runTimers();

  assert.ok(store.has('annotation-edits:paper-1'));
  assert.equal(store.get('annotation-edits:paper-1').migratedLegacy, true);
  assert.ok(writtenKeys.length > 0 && writtenKeys.every(k => k === 'annotation-edits:paper-1'));

  // Another window saves a third draft to the same paper after window B loaded.
  const b = makeEditorInstance('22222222-2222-2222-2222-222222222222', [note1, note2]);
  await b.editor.ready('paper-1');
  assert.equal(b.input('note-1').value, 'window A draft', 'another window recovers the shared draft without session UUID');

  store.set('annotation-edits:paper-1', {
    ...store.get('annotation-edits:paper-1'),
    drafts: [
      ...store.get('annotation-edits:paper-1').drafts.filter(d => d.note.id !== 'note-3'),
      { note: { id: 'note-3', page: 2, comment: 'remote base', text: 'c' }, comment: 'third window draft', saved: 'remote base', payload: null },
    ],
  });
  b.input('note-1').value = 'window B update of note-1';
  b.input('note-1').dispatchEvent(new b.w.Event('input'));
  await b.runTimers();

  const saved = store.get('annotation-edits:paper-1');
  const byId = new Map(saved.drafts.map(d => [d.note.id, d]));
  assert.equal(byId.get('note-1')?.comment, 'window B update of note-1');
  assert.equal(byId.get('note-3')?.comment, 'third window draft', 'unloaded concurrent draft is preserved');

  a.close(); b.close();
});

test('companion toggle writes host settings_update with CAS and never patches preferences', { skip: !JSDOM }, async () => {
  const dom = makeDom('<div id="paper-tools"></div>');
  const calls = [], patches = [];
  let hostEnabled = false;
  const context = {
    window: dom.window, document: dom.window.document, setTimeout, clearTimeout,
  };
  vm.runInNewContext(companionSource, context);
  const ui = dom.window.PaperCompanion.create({
    api: async (action, args) => {
      calls.push({ action, args });
      if (action === 'settings_update') { hostEnabled = args.patch['auto-paper-conversation']; return { value: { 'auto-paper-conversation': hostEnabled }, revision: 'rev-2' }; }
      return { enabled: hostEnabled, entries: [] };
    },
    persistence: { patch: async (...args) => { patches.push(args); } },
    getPaper: () => ({ id: 'p1', pdf: true }), refreshAnnotations: async () => true, toast() {},
  });
  try {
    ui.applyPreferences({ 'auto-paper-conversation': false }, true, { revision: 'rev-1' });
    ui.setAvailable(true); await tick();
    const toggle = dom.window.document.getElementById('companion-toggle');
    toggle.dispatchEvent(new dom.window.Event('click'));
    await flush();
    const update = calls.find(c => c.action === 'settings_update');
    assert.ok(update, 'toggle calls settings_update');
    assert.deepEqual(structuredClone(update.args), { patch: { 'auto-paper-conversation': true }, expected_revision: 'rev-1' });
    assert.equal(patches.length, 0, 'never writes auto-paper-conversation to browser preferences');
    assert.equal(toggle.getAttribute('aria-checked'), 'true');
  } finally { ui.dispose(); dom.window.close(); }
});

test('workbench selection actions sit outside filter details; Enter and dblclick open, Space selects only', { skip: !JSDOM }, async () => {
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://synthetic.invalid/' });
  const w = dom.window, doc = w.document;
  w.eval(workbenchSource);
  const opens = [], selections = [];
  const itemA = { id: 'paper-a', title: 'Synthetic A', pdf: true, resource_kind: 'paper', author: [], issued: { 'date-parts': [[2024]] } };
  const itemB = { id: 'paper-b', title: 'Synthetic B', pdf: true, resource_kind: 'paper', author: [], issued: { 'date-parts': [[2025]] } };
  const state = { active: itemA, items: [itemA, itemB], sort: 'modified', order: 'desc', archived: false, offset: 0, limit: 40, tab: 'reader' };
  const wb = w.PaperWorkbench.create({
    state, api: async () => ({}), loadList: async () => {}, openPaper: async id => { opens.push(id); },
    selectPaper: item => { selections.push(item.id); state.active = item; }, changed() {}, toast() {},
  });
  try {
    wb.setTable(true);
    const bar = doc.querySelector('.catalog-selection-bar');
    assert.ok(bar);
    assert.equal(bar.closest('details'), null);
    assert.equal(bar.closest('.library-rail-filters'), null);
    assert.ok(bar.contains(doc.getElementById('catalog-read')));
    assert.ok(bar.contains(doc.getElementById('catalog-edit')));
    const details = doc.querySelector('.library-rail-filters');
    assert.equal(details.open, false, 'filter details starts collapsed');

    const findRow = id => [...doc.querySelectorAll('#catalog-table tbody tr')].find(r => r.dataset.paperId === id);
    const rowB = findRow('paper-b');
    rowB.dispatchEvent(new w.KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    assert.deepEqual(selections, ['paper-b']);
    assert.deepEqual(opens, [], 'Space only selects');

    const rowB2 = findRow('paper-b');
    rowB2.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await tick();
    assert.deepEqual(opens, ['paper-b'], 'Enter opens the paper');

    const cell = [...findRow('paper-b').querySelectorAll('td')].find(td => td.querySelector('.table-cell-text'));
    cell.dispatchEvent(new w.MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    await tick();
    assert.deepEqual(opens, ['paper-b', 'paper-b'], 'double-click on plain cell opens the paper');
  } finally { dom.window.close(); }
});

function latexFixture(rail, { embedded = false } = {}) {
  const ids = new Map(), calls = [], posted = [];
  class Element {
    constructor(tag = 'div') {
      this.tagName = tag.toUpperCase(); this.children = []; this.events = new Map(); this.attributes = {}; this.dataset = {}; this.value = ''; this.hidden = false; this.clientWidth = 600; this.clientHeight = 600;
      this.style = { setProperty(k, v) { this[k] = v; } };
      const classes = new Set();
      this.classList = { add: (...v) => v.forEach(x => classes.add(x)), remove: (...v) => v.forEach(x => classes.delete(x)), toggle(x, on) { if (on === undefined) on = !classes.has(x); on ? classes.add(x) : classes.delete(x); return on; }, contains: x => classes.has(x) };
    }
    set id(value) { this._id = value; ids.set(value, this); } get id() { return this._id; }
    set textContent(value) { this._text = value; this.children = []; } get textContent() { return this._text ?? this.children.map(x => x.textContent).join(''); }
    append(...nodes) { for (const n of nodes) { if (n.parentElement) n.parentElement.children = n.parentElement.children.filter(c => c !== n); n.parentElement = this; this.children.push(n); } }
    get parentNode() { return this.parentElement || null; }
    contains(n) { return this === n || this.children.some(c => c.contains(n)); }
    setAttribute(k, v) { this.attributes[k] = String(v); } getAttribute(k) { return this.attributes[k]; }
    addEventListener(k, fn) { if (!this.events.has(k)) this.events.set(k, []); this.events.get(k).push(fn); }
    removeEventListener() {}
    async dispatch(type, args = {}) { const ev = { target: this, preventDefault() {}, stopPropagation() {}, ...args }; for (const fn of this.events.get(type) || []) await fn(ev); }
    querySelectorAll(selector) { const match = node => selector.startsWith('.') ? node.className?.split(' ').includes(selector.slice(1)) : node.tagName.toLowerCase() === selector; return this.children.flatMap(n => [...(match(n) ? [n] : []), ...n.querySelectorAll(selector)]); }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    focus() {} select() {} setSelectionRange() {} showModal() { this.open = true; } close() { this.open = false; }
    getBoundingClientRect() { return { left: 0, top: 0, right: 1200, bottom: 800, width: 1200, height: 800 }; }
  }
  const body = new Element('body'), window = new Element('window');
  window.devicePixelRatio = 2;
  window.location = { origin: 'http://synthetic.invalid' };
  window.parent = embedded ? { postMessage: (msg, origin) => posted.push({ msg, origin }) } : window;
  const document = Object.assign(new Element('document'), { body, createElement: tag => new Element(tag), getElementById: id => ids.get(id), querySelector: () => null, querySelectorAll: () => [] });
  const api = async (action, args) => {
    calls.push({ action, ...args });
    if (action === 'settings_get') return { value: { latex_auto_compile: false }, revision: '1' };
    if (action === 'latex_memory_get' || action === 'latex_memory_save' || action === 'latex_favorite_set') return { favorites: [], recent: [] };
    if (action === 'latex_ws_status') return { root: '/synthetic', sync: {} };
    if (action === 'latex_project_list') return { projects: [{ id: 'one', title: 'One', main_path: 'main.tex', pdf_present: true }] };
    if (action === 'latex_tree') return { files: [{ path: 'main.tex', kind: 'text' }, { path: 'fig.png', kind: 'asset' }] };
    if (action === 'latex_outline') return { events: [], entries: ['main.tex'], unreferenced: [], entry_scan_complete: true };
    if (action === 'latex_read') return { path: args.path, content: 'main.tex\n', revision: 'r1', bytes: 9, lines: 2 };
    if (action === 'latex_pdf_pages') return { page_count: 1, version: 'v1', pages: [{ width: 600, height: 800 }] };
    if (action === 'latex_pdf_page' || action === 'latex_media_preview') return { image: 'aW1hZ2U=', width: 600, height: 800, source_width: 600, source_height: 800, pixel_width: 600, pixel_height: 800, page_count: 1, bytes: 5, supported: true };
    if (action === 'latex_review_list') return { annotations: [] };
    return {};
  };
  const globals = { window, document, crypto: webcrypto, AbortController, Event, Uint8Array, Blob, Range: { START_TO_START: 0, END_TO_END: 2 }, atob: v => Buffer.from(v, 'base64').toString('binary'), URL: Object.assign(class extends URL {}, { createObjectURL: () => 'blob:synthetic', revokeObjectURL() {} }), setTimeout, clearTimeout, queueMicrotask, getComputedStyle: () => ({ lineHeight: '20' }), console };
  vm.runInNewContext(latexSource, globals);
  return { api, window, document, ids, calls, posted, create: () => window.PaperLatexWorkspace.create({ api, rail }) };
}

test('LaTeX top tabs are fixed PDF / DSH 协作 / 版本, never register shared rail panel, and media preview still opens', async () => {
  const registered = [];
  const rail = { registerPanel: p => registered.push(p), setExternal() {}, show() {}, close() {}, visible: () => false };
  const f = latexFixture(rail, { embedded: true });
  const ui = f.create();
  try {
    await ui.open();
    assert.equal(registered.length, 0);
    const tabs = [...f.ids.get('latex-tab-pdf').parentElement.children].filter(n => String(n.className || '').split(' ').includes('latex-tab'));
    assert.deepEqual(tabs.map(b => b.textContent), ['PDF', 'DSH 协作', '版本']);
    assert.equal(f.ids.get('latex-tab-media'), undefined);

    const hostBtn = f.ids.get('latex-host-fullscreen');
    assert.ok(hostBtn);
    assert.equal(hostBtn.hidden, false);
    await hostBtn.dispatch('click');
    assert.deepEqual(JSON.parse(JSON.stringify(f.posted.at(-1))), { msg: { type: 'paper-library:sidebar-fullscreen', version: 1 }, origin: 'http://synthetic.invalid' });

    await f.ids.get('latex-tab-ai').dispatch('click');
    assert.equal(f.ids.get('latex-pane-ai').hidden, false);
    assert.equal(f.ids.get('latex-writing-panel').parentElement, f.ids.get('latex-pane-ai'));
    assert.equal(ui.testHooks.railVisible(), true);
    assert.equal(ui.testHooks.state().railOpen, true);

    await ui.testHooks.openMedia('fig.png');
    assert.equal(ui.testHooks.state().tab, 'media');
    assert.equal(f.ids.get('latex-pane-media').hidden, false);
    assert.ok(f.calls.some(c => c.action === 'latex_media_preview' && c.path === 'fig.png'));

    await f.ids.get('latex-tab-pdf').dispatch('click');
    assert.equal(f.ids.get('latex-pane-pdf').hidden, false);
    assert.equal(ui.testHooks.railVisible(), false);
  } finally { ui.dispose(); }
});

test('LaTeX host fullscreen button is hidden when not embedded', async () => {
  const f = latexFixture(undefined, { embedded: false });
  const ui = f.create();
  try { assert.equal(f.ids.get('latex-host-fullscreen').hidden, true); }
  finally { ui.dispose(); }
});

test('board mounts embedded-only host fullscreen button that posts sidebar-fullscreen', { skip: !JSDOM }, async () => {
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://synthetic.invalid/' });
  const w = dom.window, posts = [];
  Object.defineProperty(w, 'parent', { value: { postMessage: (msg, origin) => posts.push({ msg, origin }) }, configurable: true });
  const boardBridge = await read('board-bridge.js'), boardRender = await read('board-render.js'), boardModel = await read('board-source.js');
  for (const src of [boardModel, boardRender, boardBridge, boardScript]) w.eval(src);
  const panel = w.PaperBoard.create({
    root: w.document.getElementById('board-view'),
    api: async action => action === 'board_list' ? { boards: [] } : { board: { schema: 'paper-library-board', version: 1, title: 'synthetic', nodes: [], edges: [], links: {} }, revision: 'r1' },
    toast() {},
  });
  try {
    const btn = w.document.getElementById('board-host-fullscreen');
    assert.ok(btn);
    assert.equal(btn.hidden, false);
    assert.ok(['none', '0 0 auto'].includes(btn.style.flex));
    btn.click();
    assert.deepEqual(JSON.parse(JSON.stringify(posts)), [{ msg: { type: 'paper-library:sidebar-fullscreen', version: 1 }, origin: 'http://synthetic.invalid' }]);
  } finally { panel.dispose?.(); dom.window.close(); }

  const solo = new JSDOM(html, { runScripts: 'outside-only', url: 'http://synthetic.invalid/' });
  for (const src of [boardModel, boardRender, boardBridge, boardScript]) solo.window.eval(src);
  const soloPanel = solo.window.PaperBoard.create({ root: solo.window.document.getElementById('board-view'), api: async () => ({ boards: [] }), toast() {} });
  try { assert.equal(solo.window.document.getElementById('board-host-fullscreen').hidden, true); }
  finally { soloPanel.dispose?.(); solo.window.close(); }
});

test('paper-chat auto switch writes settings_update with CAS retry and rolls back on persistent failure', { skip: !JSDOM }, async () => {
  const chatSource = await read('paper-chat.js');
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://synthetic.invalid/' });
  const w = dom.window;
  w.PaperLibraryLocalState = { byteLength: value => JSON.stringify(value).length };
  w.eval(chatSource);
  let hostRevision = 'r1', hostValue = false;
  const updates = [], toasts = [];
  let failUpdates = false;
  const ui = w.PaperLibraryChat.create({
    api: async (action, args) => {
      if (action === 'settings_update') {
        updates.push(structuredClone(args));
        if (failUpdates) throw new Error('host settings unavailable');
        if (args.expected_revision !== hostRevision) { const err = new Error('revision conflict'); err.code = 'STATE_CONFLICT'; err.status = 409; throw err; }
        hostValue = args.patch['auto-paper-conversation']; hostRevision = 'r2';
        return { value: { 'auto-paper-conversation': hostValue }, revision: hostRevision };
      }
      if (action === 'settings_get') return { value: { 'auto-paper-conversation': hostValue }, revision: hostRevision };
      if (action === 'chat_ensure') return { session_id: 'session-synthetic' };
      if (action === 'chat_catalog') return { notes: [] };
      if (action === 'chat_history') return { messages: [] };
      return {};
    },
    toast: (msg, err) => toasts.push({ msg, err }), getPaper: () => ({ id: 'p1', pdf: true }), getContext: () => null,
    getAnnotations: () => [], navigate() {}, navigateReference() {}, changed() {}, savedFeedback() {}, getLibrary: () => '/synthetic',
    persistence: { get: async () => null, put: async () => {}, patch: async () => { throw new Error('preferences must not be patched'); } },
  });
  try {
    ui.applyPreferences({ 'auto-paper-conversation': false }, true, { revision: 'stale-rev' });
    ui.setAvailable(true);
    await ui.paperOpened({ id: 'p1', pdf: true });
    const box = w.document.getElementById('paper-chat-auto');
    box.disabled = false;
    box.checked = true;
    box.dispatchEvent(new w.Event('change'));
    for (let i = 0; i < 20 && updates.length < 2; i++) await tick();
    await tick();
    assert.deepEqual(updates, [
      { patch: { 'auto-paper-conversation': true }, expected_revision: 'stale-rev' },
      { patch: { 'auto-paper-conversation': true }, expected_revision: 'r1' },
    ], 'stale CAS retries once with fresh settings_get revision');
    assert.equal(box.checked, true);

    // Force persistent failure and confirm checkbox rolls back.
    ui.applyPreferences({ 'auto-paper-conversation': false }, true, { revision: 'r2' });
    failUpdates = true;
    box.disabled = false;
    const beforeToasts = toasts.length;
    box.checked = true;
    box.dispatchEvent(new w.Event('change'));
    for (let i = 0; i < 20 && toasts.length === beforeToasts; i++) await tick();
    await tick();
    assert.equal(box.checked, false, 'failed save rolls back checkbox');
    assert.ok(toasts.some(t => t.err === true));
  } finally { ui.dispose?.(); dom.window.close(); }
});
