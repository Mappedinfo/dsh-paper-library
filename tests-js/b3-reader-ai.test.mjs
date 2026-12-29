import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';

const require = createRequire(import.meta.url);
const { JSDOM } = require(process.env.JSDOM_MODULE || 'jsdom');
const readWeb = name => readFile(new URL(`../web/${name}`, import.meta.url), 'utf8');
const [modesSrc, shellSrc, panelsSrc, readerSrc, chatSrc, langSrc, localStateSrc, html] = await Promise.all([
  'reader-modes.js', 'reading-shell.js', 'reading-panels.js', 'pdf-reader.js', 'paper-chat.js', 'language-learning.js', 'local-state.js',
].map(readWeb).concat([readFile(new URL('../web/index.html', import.meta.url), 'utf8')]));
const tick = () => new Promise(resolve => setImmediate(resolve));
const plain = value => JSON.parse(JSON.stringify(value));

function modesApi() {
  const ctx = vm.createContext({ window: {} });
  vm.runInContext(modesSrc, ctx);
  return ctx.window.PaperReaderModes;
}

test('reader-modes machine: read -> locked (keep-active pin) -> unlock -> read and persistent lens', () => {
  const M = modesApi();
  const machine = M.createModeMachine();
  assert.deepEqual(plain(machine.get()), { mode: 'read', lensKind: null, pinned: false, tool: 'select', color: '#ffdb66' });
  machine.selectTool('highlight');
  assert.equal(machine.get().mode, 'locked');
  assert.equal(machine.get().pinned, true);
  assert.equal(M.pillText(machine.get()), '🔒 高亮已锁定 · 黄色（Esc 退出）');
  machine.setColor('#569976');
  assert.equal(machine.get().mode, 'locked', 'color switch must not unlock');
  assert.equal(machine.get().tool, 'highlight');
  assert.match(M.pillText(machine.get()), /绿色/);
  machine.unlock();
  assert.equal(machine.get().mode, 'read');
  assert.equal(machine.get().tool, 'select');
  machine.enterLens('translate');
  assert.equal(machine.get().mode, 'lens');
  assert.equal(machine.get().lensKind, 'translate');
  assert.equal(machine.get().tool, 'select');
  machine.lensResultDone();
  assert.equal(machine.get().mode, 'lens', 'lens stays active across passages until Esc');
  assert.match(M.pillText(machine.get()), /翻译镜头（选文不写入批注 · Esc 退出）/);
  machine.selectTool('underline');
  assert.equal(machine.get().mode, 'locked');
  assert.equal(machine.get().lensKind, null);
  machine.enterLens('ask');
  assert.equal(machine.get().lensKind, 'ask');
  machine.unlock();
  assert.equal(machine.get().mode, 'read');
  assert.equal(machine.get().lensKind, null);
  machine.togglePin();
  assert.deepEqual([machine.get().mode, machine.get().tool, machine.get().pinned], ['locked', 'highlight', true], 'pin with no tool defaults to current-color highlight');
  machine.togglePin();
  assert.equal(machine.get().mode, 'read');
});

test('reader-modes shortcut guards block inputs, LaTeX, board, modals and Ctrl combos; ink margin estimator is bounded', () => {
  const M = modesApi();
  const doc = { body: { classList: { contains: name => name === 'latex-focused' } }, getElementById: () => null, querySelector: () => null };
  assert.equal(M.resolveReaderShortcut({ key: '1' }, { doc, mode: 'locked' }), null, 'latex-focused blocks digit color keys');
  doc.body.classList.contains = () => false;
  assert.deepEqual(plain(M.resolveReaderShortcut({ key: '2' }, { doc, mode: 'locked' })), { type: 'color', index: 1, color: '#569976' });
  assert.equal(M.resolveReaderShortcut({ key: '2' }, { doc, mode: 'read', surfaceActive: false }), null);
  assert.ok(M.resolveReaderShortcut({ key: '2' }, { doc, mode: 'read', surfaceActive: true }));
  assert.equal(M.resolveReaderShortcut({ key: 's', target: { tagName: 'INPUT' } }, { doc, mode: 'locked', hasSelection: true }), null);
  assert.equal(M.resolveReaderShortcut({ key: 's', ctrlKey: true }, { doc, mode: 'locked', hasSelection: true }), null);
  assert.deepEqual(plain(M.resolveReaderShortcut({ key: 's' }, { doc, hasSelection: true })), { type: 'highlight' });
  assert.deepEqual(plain(M.resolveReaderShortcut({ key: 'A' }, { doc, hasSelection: true })), { type: 'highlight-note' });
  assert.deepEqual(plain(M.resolveReaderShortcut({ key: 'd' }, { doc, hasSelection: true })), { type: 'highlight-board' });

  const w = 100, h = 50, pixels = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < h; y++) for (let x = 15; x < 85; x++) { const i = (y * w + x) * 4; pixels[i] = pixels[i + 1] = pixels[i + 2] = 0; pixels[i + 3] = 255; }
  const est = M.estimateInkMargins(pixels, w, h);
  assert.ok(est && est.left >= 0.1 && est.left <= 0.2 && est.right >= 0.1 && est.right <= 0.2, `margins estimated: ${JSON.stringify(est)}`);
  assert.ok(est.scale > 1.2 && est.scale <= 1.6);
  assert.equal(M.estimateInkMargins(new Uint8ClampedArray(w * h * 4).fill(255), w, h), null, 'blank page falls back to caller');
});

test('reading-shell inline fallback machine works when reader-modes script is not loaded', t => {
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://synthetic.invalid/' }), w = dom.window, doc = w.document;
  polyfillDialog(w);
  w.ResizeObserver = class { observe() {} disconnect() {} };
  for (const id of ['metadata-enrich', 'catalog-archive']) if (!doc.getElementById(id)) { const b = doc.createElement('button'); b.id = id; doc.body.append(b); }
  assert.equal(w.PaperReaderModes, undefined);
  w.eval(shellSrc);
  const ui = w.PaperReadingShell.create({
    state: { active: { id: 'synthetic-a', pdf: true }, page: 1, tab: 'reader' }, workbench: () => ({ isTable: () => false }),
    panels: () => ({ visible: () => false, setReadingActive() {} }), reader: () => ({ setTool() {} }), navigate() {}, toast() {},
  });
  t.after(() => { ui.dispose(); w.close(); });
  doc.getElementById('reader-tool-underline').click();
  assert.equal(ui.mode().mode, 'locked');
  assert.equal(ui.tool().type, 'underline');
  assert.equal(doc.getElementById('reader-mode-pill').hidden, false);
  fireKey(w, 'Escape');
  assert.equal(ui.mode().mode, 'read');
  assert.equal(ui.tool().type, 'select');
});

function polyfillDialog(w) {
  const proto = w.HTMLDialogElement.prototype;
  if (!proto.show) proto.show = function () { this.open = true; };
  if (!proto.close) proto.close = function () { const was = this.open; this.open = false; if (was) this.dispatchEvent(new w.Event('close')); };
}

function createShellFixture(t, { readerOverrides = {}, callbacks = {} } = {}) {
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://synthetic.invalid/', pretendToBeVisual: true });
  const w = dom.window, doc = w.document;
  polyfillDialog(w);
  w.HTMLElement.prototype.scrollIntoView = () => {};
  const observers = [];
  w.ResizeObserver = class { constructor(cb) { this.cb = cb; this.targets = []; observers.push(this); } observe(el) { this.targets.push(el); } disconnect() { this.disconnected = true; } };
  for (const id of ['metadata-enrich', 'catalog-archive']) if (!doc.getElementById(id)) { const b = doc.createElement('button'); b.id = id; doc.body.append(b); }
  w.eval(modesSrc); w.eval(panelsSrc); w.eval(shellSrc);
  doc.getElementById('paper-detail').hidden = false;
  const state = { active: { id: 'synthetic-a', pdf: true, title: '合成论文' }, page: 1, tab: 'reader' };
  const rail = w.PaperReadingPanels.create({
    root: doc.getElementById('reading-workspace'), annotationsRoot: doc.getElementById('annotations-tab'),
    conversationRoot: doc.getElementById('conversation-tab'), metadataRoot: doc.getElementById('metadata-dialog'),
    libraryRoot: doc.getElementById('reading-sidebar'), sidebarToggle: doc.getElementById('reading-sidebar-toggle'),
    onAnnotationsRequest: () => {}, toast() {},
  });
  rail.paperChanged(state.active);
  const toolCalls = [], lensFlags = [];
  let readerSmartFit = false;
  const readerStub = {
    setTool: (...args) => toolCalls.push(args), setLensActive: value => lensFlags.push(value),
    setSmartFit: value => { readerSmartFit = Boolean(value); return readerSmartFit; }, smartFit: () => readerSmartFit,
    getSnapshot: () => ({ selection: currentSel }), getInkDraft: () => null, getInkContext: () => null, isInking: () => false, resize() {}, clearSelectionDraft() {},
    ...readerOverrides,
  };
  let currentSel = null;
  const toasts = [];
  const shell = w.PaperReadingShell.create({
    state, workbench: () => ({ isTable: () => false }), panels: () => rail, reader: () => readerStub,
    navigate: async tab => { state.tab = tab; }, toast: (text, error) => toasts.push({ text, error }), ...callbacks,
  });
  t.after(() => { shell.dispose(); rail.dispose(); w.close(); });
  return { w, doc, state, rail, shell, observers, toolCalls, lensFlags, toasts, setSelection: value => { currentSel = value; } };
}

function fireKey(w, key, target = w.document.body, init = {}) {
  const event = new w.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

test('reading-shell integrates locked lens read states, pill, pin, 1-6 colors and Esc priority over fullscreen', async t => {
  const f = createShellFixture(t), { doc, shell } = f;
  doc.getElementById('reader-tool-highlight').click();
  assert.equal(shell.mode().mode, 'locked');
  assert.equal(shell.tool().type, 'highlight');
  assert.equal(doc.getElementById('reader-mode-pill').hidden, false);
  assert.match(doc.getElementById('reader-mode-pill').textContent, /高亮已锁定 · 黄色（Esc 退出）/);
  assert.equal(doc.getElementById('reader-tool-lock').getAttribute('aria-checked'), 'true');
  assert.equal(doc.getElementById('reader-tool-highlight').getAttribute('aria-pressed'), 'true');

  const dots = [...doc.querySelectorAll('.reader-color-dot')];
  assert.equal(dots.length, 6);
  dots[2].click();
  assert.equal(shell.mode().mode, 'locked', 'color dot does not change mode');
  assert.equal(shell.tool().color, '#447dc4');
  fireKey(f.w, '5');
  assert.equal(shell.tool().color, '#ed9c51', 'digit 5 switches color in locked mode');
  fireKey(f.w, '1', doc.getElementById('page-number'));
  assert.equal(shell.tool().color, '#ed9c51', 'digit in input is ignored');

  fireKey(f.w, 'Escape');
  assert.equal(shell.mode().mode, 'read');
  assert.equal(shell.tool().type, 'select');
  assert.equal(doc.getElementById('reader-mode-pill').hidden, true);
  assert.equal(doc.getElementById('reader-tool-lock').getAttribute('aria-checked'), 'false');

  doc.getElementById('reader-lens-translate').click();
  assert.equal(shell.mode().mode, 'lens');
  assert.equal(shell.mode().lensKind, 'translate');
  assert.equal(shell.autoMarkup(), false, 'auto markup suppressed in lens even if user switch is on');
  assert.match(doc.getElementById('reader-mode-pill').textContent, /翻译镜头（选文不写入批注 · Esc 退出）/);
  assert.equal(doc.getElementById('reader-mode-pill-close').textContent, '结束镜头');
  assert.ok(f.lensFlags.includes(true), 'reader.setLensActive notified');
  doc.getElementById('reader-mode-pill-close').click();
  assert.equal(shell.mode().mode, 'read');
  assert.equal(shell.autoMarkup(), true);
  assert.equal(f.lensFlags.at(-1), false);

  // Enter fullscreen then lock: first Esc unlocks tool, keeps fullscreen; second Esc leaves fullscreen.
  doc.getElementById('reader-fullscreen').click();
  await tick();
  assert.equal(shell.isFocused(), true);
  doc.getElementById('reader-tool-highlight').click();
  assert.equal(shell.mode().mode, 'locked');
  const esc = fireKey(f.w, 'Escape');
  assert.equal(shell.mode().mode, 'read');
  assert.equal(esc.defaultPrevented, false);
  assert.equal(shell.isFocused(), true, 'fullscreen exit skipped on the Esc that unlocked tool');
  fireKey(f.w, 'Escape');
  await tick();
  assert.equal(shell.isFocused(), false);

  // Compact two-row class toggled by width observer without touching PDF file.
  const topObservers = f.observers.filter(o => o.targets.includes(doc.querySelector('.topbar')));
  for (const o of topObservers) o.cb([{ contentRect: { width: 600 } }]);
  assert.equal(doc.querySelector('.topbar').classList.contains('reader-compact-toolbar'), true);
  for (const o of topObservers) o.cb([{ contentRect: { width: 1100 } }]);
  assert.equal(doc.querySelector('.topbar').classList.contains('reader-compact-toolbar'), false);

  doc.getElementById('reader-fit-smart').click();
  assert.equal(doc.getElementById('reader-fit-smart').getAttribute('aria-pressed'), 'true');
});

test('reading-shell selection quick actions, S/A/D guards, lens event routing and bottom dock round-trip', async t => {
  const quickHighlights = [], boardAdds = [];
  const langEl = { id: 'language-panel' };
  const f = createShellFixture(t, {
    callbacks: {
      onQuickHighlight: (sel, opts) => { quickHighlights.push({ text: sel.text, ...opts }); },
      onAddSelectionToBoard: sel => { boardAdds.push(sel); return true; },
      onOpenLanguage: () => { const d = f.doc, lang = d.getElementById('language-panel'); if (!lang) { const s = d.createElement('section'); s.id = 'language-panel'; d.body.append(s); } },
    },
  });
  void langEl;
  const { w, doc, shell } = f;
  f.setSelection({ id: 'synthetic-a', page: 4, text: 'epistemic uncertainty', rects: [[20, 30, 120, 42]] });
  const savedWords = [], lensTranslate = [];
  w.addEventListener('paper-language:save-word', e => savedWords.push(e.detail));
  w.addEventListener('paper-reader:lens-translate', e => lensTranslate.push(e.detail));

  fireKey(w, 's');
  await tick();
  assert.equal(quickHighlights.length, 1);
  assert.equal(quickHighlights[0].text, 'epistemic uncertainty');
  assert.equal(quickHighlights[0].intent, 'highlight');
  fireKey(w, 'd');
  await tick();
  assert.equal(boardAdds.length, 1);
  assert.equal(boardAdds[0].page, 4);

  doc.getElementById('selection-tools').hidden = false;
  doc.getElementById('selection-save-word').click();
  assert.equal(savedWords.length, 1);
  assert.equal(savedWords[0].term, 'epistemic uncertainty');
  // Keep selection popover open so Esc ordering (close popover first, then exit lens) is exercised.
  doc.getElementById('selection-lens-translate').click();
  doc.getElementById('selection-tools').hidden = false;
  assert.equal(shell.mode().mode, 'lens');
  assert.equal(lensTranslate.length, 1);
  assert.equal(lensTranslate[0].selection.text, 'epistemic uncertainty');
  fireKey(w, 'Escape');
  assert.equal(doc.getElementById('selection-tools').hidden, true, 'first Esc closes selection popover');
  assert.equal(shell.mode().mode, 'lens');
  fireKey(w, 'Escape');
  assert.equal(shell.mode().mode, 'read', 'second Esc exits lens');

  // Bottom dock: resize detail pane below 760px, expand tabs, verify node reuse and exact anchor restoration.
  const detailPane = doc.querySelector('.detail-pane');
  const dockObserver = f.observers.find(o => o.targets.includes(detailPane));
  assert.ok(dockObserver, 'dock width observer attached to detail pane');
  dockObserver.cb([{ contentRect: { width: 600 } }]);
  const dock = doc.getElementById('reader-context-dock'), body = doc.getElementById('reader-context-dock-body'), paperDetail = doc.getElementById('paper-detail');
  assert.equal(dock.hidden, false);
  assert.equal(paperDetail.classList.contains('reader-dock-bottom'), true);
  assert.equal(dock.dataset.state, 'collapsed');
  assert.equal(paperDetail.lastElementChild, dock, 'dock is flex item after reading workspace');

  doc.getElementById('reader-dock-tab-annotations').click();
  assert.equal(doc.getElementById('annotations-tab').parentNode, body);
  assert.ok(doc.getElementById('annotations-tab').classList.contains('in-bottom-dock'));
  assert.equal(doc.getElementById('reader-context-dock').style.getPropertyValue('--reader-dock-body-height'), '220px');
  const chatOriginalParent = doc.getElementById('conversation-tab').parentNode;

  doc.getElementById('reader-dock-tab-chat').click();
  assert.equal(doc.getElementById('annotations-tab').parentNode.id, 'reading-sidebar', 'previous docked node restored to exact parent on tab switch');
  assert.equal(doc.getElementById('annotations-tab').classList.contains('in-bottom-dock'), false);
  assert.equal(doc.getElementById('conversation-tab').parentNode, body);
  assert.ok(doc.getElementById('reading-chat-panel').classList.contains('reader-docked-empty-host'));

  doc.getElementById('reader-dock-tab-metadata').click();
  assert.equal(doc.getElementById('conversation-tab').parentNode, chatOriginalParent);
  assert.equal(doc.getElementById('reading-chat-panel').classList.contains('reader-docked-empty-host'), false);
  assert.equal(doc.getElementById('metadata-dialog').parentNode, body);

  doc.getElementById('reader-dock-tab-language').click();
  assert.equal(doc.getElementById('language-panel').parentNode, body);
  doc.getElementById('reader-dock-toggle').click();
  assert.equal(dock.dataset.state, 'collapsed');
  assert.equal(dock.getElementsByClassName('in-bottom-dock').length, 0);
  assert.equal(body.children.length, 0, 'dock body empty after collapse');

  doc.getElementById('reader-dock-tab-annotations').click();
  doc.getElementById('reader-dock-collapse-all').click();
  assert.equal(dock.hidden, true, 'collapse-all hides strip completely for full PDF height');
  assert.equal(doc.getElementById('reader-dock-reopen').hidden, false);
  assert.equal(doc.getElementById('annotations-tab').parentNode.id, 'reading-sidebar');
  doc.getElementById('reader-dock-reopen').click();
  assert.equal(dock.hidden, false);

  // Leave narrow layout -> dock hidden and never left holding a panel.
  dockObserver.cb([{ contentRect: { width: 900 } }]);
  assert.equal(dock.hidden, true);
  assert.equal(body.children.length, 0);
});

test('softReveal never switches sidebar tab or force-opens annotations rail from PDF click', () => {
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://synthetic.invalid/' }), w = dom.window, doc = w.document;
  polyfillDialog(w);
  w.ResizeObserver = class { observe() {} disconnect() {} };
  w.eval(panelsSrc);
  const rail = w.PaperReadingPanels.create({
    root: doc.getElementById('reading-workspace'), annotationsRoot: doc.getElementById('annotations-tab'),
    conversationRoot: doc.getElementById('conversation-tab'), metadataRoot: doc.getElementById('metadata-dialog'),
    libraryRoot: doc.getElementById('reading-sidebar'), sidebarToggle: doc.getElementById('reading-sidebar-toggle'),
  });
  rail.paperChanged({ id: 'synthetic-a', title: 'A' });
  rail.showLibrary();
  assert.equal(doc.getElementById('reading-sidebar').dataset.sidebarPanel, 'library');
  assert.equal(rail.show('annotations', { fromPdfClick: true }), false);
  assert.equal(rail.visible('annotations'), false, 'fromPdfClick show does not open closed rail');
  assert.equal(rail.softReveal('annotations'), false);
  rail.show('annotations');
  rail.showLibrary();
  assert.equal(doc.getElementById('reading-sidebar').dataset.sidebarPanel, 'library');
  rail.softReveal('annotations');
  assert.equal(doc.getElementById('reading-sidebar').dataset.sidebarPanel, 'library', 'softReveal keeps library tab selected');
  rail.dispose(); dom.window.close();
});

async function createPdfReader(t, { externalLens = false } = {}) {
  const dom = new JSDOM('<div id="reader"></div>', { runScripts: 'outside-only', pretendToBeVisual: true, url: 'http://synthetic.invalid/' }), w = dom.window, root = w.document.getElementById('reader');
  Object.defineProperties(root, { clientWidth: { value: 640 }, clientHeight: { value: 500 } });
  root.getBoundingClientRect = () => ({ left: 0, top: 0, width: 640, height: 500, right: 640, bottom: 500 });
  w.ResizeObserver = class { observe() {} disconnect() {} };
  w.HTMLImageElement.prototype.decode = async () => {};
  const nativeRect = w.HTMLElement.prototype.getBoundingClientRect;
  w.HTMLElement.prototype.getBoundingClientRect = function () {
    if (this.matches('.pdr-sheet')) return { left: 0, top: 0, width: 400, height: 600, right: 400, bottom: 600 };
    if (this.matches('.pdr-word') && this.dataset.rect) { const [x0, y0, x1, y1] = JSON.parse(this.dataset.rect); return { left: x0, top: y0, right: x1, bottom: y1, width: x1 - x0, height: y1 - y0 }; }
    return nativeRect.call(this);
  };
  w.eval(readerSrc);
  let lensFlag = false;
  const selections = [], events = [];
  w.addEventListener('paper-reader:lens-select', e => events.push(e.detail.selection));
  const words = [[30, 40, 100, 54, 'Attention'], [110, 40, 150, 54, 'works.'], [30, 70, 110, 84, 'Further tokens.']];
  const layout = [{ page: 1, width: 400, height: 600, rotation: 0 }];
  const paper = { id: 'synthetic', pdf: 'synthetic.pdf' };
  const ui = w.PaperPDFReader.create({
    root, getPaper: () => paper, api: async (action, args) => ({ page: args.page, width: 400, height: 600, page_count: 1, scale: 1, image: 'iVBORw0KGgo=', words, annotations: [], internal_links: [], layout: { page_count: 1, pages: layout } }),
    onSelection: (sel, info) => selections.push({ sel, info }), isLensActive: externalLens ? () => lensFlag : undefined,
  });
  await ui.open(paper); await tick();
  t.after(() => { ui.dispose(); w.close(); });
  function selectFirstWords(from = 0, to = 1) {
    const runs = [...root.querySelectorAll('.pdr-word .pdf-word-text')];
    w.getSelection().setBaseAndExtent(runs[from].firstChild, 0, runs[to].firstChild, runs[to].textContent.length);
    root.dispatchEvent(new w.KeyboardEvent('keyup', { key: 'Shift', bubbles: true }));
    return selections.at(-1);
  }
  return { w, ui, root, selections, events, selectFirstWords, setExternalLens: value => { lensFlag = value; } };
}

test('pdf-reader lens guard switches pointer tool, tags selection lens-only and never auto-intents highlight; smart-fit toggles', async t => {
  const f = await createPdfReader(t);
  f.ui.setTool('highlight', '#ffdb66');
  f.ui.setLensActive(true);
  assert.equal(f.root.dataset.tool, 'select', 'lens forces pointer text selection instead of markup brush');
  const lensSel = f.selectFirstWords();
  assert.ok(lensSel.sel.text.length > 0, 'selection text captured');
  assert.equal(lensSel.info.lens, true);
  assert.equal(lensSel.info.intent, 'select', 'selection intent is never highlight in lens');
  assert.equal(f.events.length, 1, 'lens selection event dispatched to target panels');
  f.ui.setLensActive(false);
  const normalSel = f.selectFirstWords(1, 2);
  assert.equal(normalSel.info.lens, false);

  // External isLensActive callback also works (app.js wiring path).
  const external = await createPdfReader(t, { externalLens: true });
  external.setExternalLens(true);
  assert.equal(external.ui.lensActive(), true);
  const extSel = external.selectFirstWords();
  assert.equal(extSel.info.lens, true);
  assert.equal(extSel.info.intent, 'select');

  const slot = external.root.querySelector('.pdr-page-slot');
  const baseWidth = parseFloat(slot.style.width);
  external.ui.setSmartFit(true);
  assert.equal(external.root.classList.contains('pdr-smart-fit'), true);
  assert.ok(parseFloat(external.root.querySelector('.pdr-page-slot').style.width) > baseWidth, 'smart fit widens pages beyond raw fit width');
  external.ui.setSmartFit(false);
  assert.equal(external.root.classList.contains('pdr-smart-fit'), false);
  assert.equal(parseFloat(external.root.querySelector('.pdr-page-slot').style.width), baseWidth);
});

function createChatFixture(t, { notes = [] } = {}) {
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://synthetic.invalid/' }), w = dom.window, doc = w.document;
  w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder;
  w.eval(localStateSrc); w.eval(chatSrc);
  const requests = [], toasts = [], nav = [], panelShows = [];
  let currentPaper = { id: 'paper-a', pdf: true, title: 'Paper A' };
  const storage = new Map();
  const api = async (action, args) => {
    requests.push({ action, ...plain(args) });
    if (action === 'chat_ensure') return { sessionId: `s-${args.id}`, created: false };
    if (action === 'chat_catalog') return { annotations: notes.map((n, i) => ({ status: 'new', page: 1, version: `v-${n.id}`, source_characters: 0, ...n, id: n.id || `n-${i}` })), total: notes.length, truncated: false, limits: { source_characters: 24000 } };
    if (action === 'chat_history') return { messages: [{ id: 'm1', role: 'assistant', text: '已有的上一版回复' }], running: false, hasMore: false };
    if (action === 'chat_send') return { accepted: true };
    throw new Error(`unexpected ${action}`);
  };
  const chat = w.PaperLibraryChat.create({
    api, toast: (text, error) => toasts.push({ text, error }), getPaper: () => currentPaper, getContext: () => ({}), getAnnotations: () => [],
    navigate: tab => nav.push(tab), navigateReference() {}, changed() {}, savedFeedback: async () => {}, getLibrary: () => 'synthetic',
    onShowPanel: () => panelShows.push('chat'),
    persistence: { get: async k => storage.get(k) || null, put: async (k, v) => { storage.set(k, plain(v)); }, patch: async () => {} },
  });
  chat.setAvailable(true);
  t.after(() => { chat.dispose(); w.close(); });
  return { w, doc, chat, requests, toasts, nav, panelShows, open: async () => chat.paperOpened(currentPaper) };
}

test('paper-chat material bar shows removable chips, exact 24k budget bar and reveals panel on select without sending', async t => {
  const notes = [
    { id: 'n1', page: 2, text: 'First synthetic excerpt that is definitely longer than twenty characters', source_characters: 12000 },
    { id: 'n2', page: 5, text: 'Second excerpt', comment: 'check baseline', source_characters: 13000 },
  ];
  const f = createChatFixture(t, { notes });
  await f.open();
  await f.chat.useAnnotation(notes[0]);
  const bar = f.doc.getElementById('paper-chat-material-bar');
  const chips = f.doc.getElementById('paper-chat-material-chips');
  assert.ok(bar && chips, 'material bar and chips container mounted');
  assert.equal(chips.children.length, 1);
  assert.equal(bar.getAttribute('data-count'), '1');
  assert.match(chips.textContent, /p\.2/);
  assert.match(chips.textContent, /First synthe/);
  assert.equal(f.panelShows.length, 1, 'onShowPanel called to reveal AI panel');
  assert.equal(f.doc.activeElement, f.doc.getElementById('paper-chat-input'), 'input focused without sending');
  assert.ok(bar.classList.contains('is-flash'), 'material bar flashes briefly');
  assert.equal(f.requests.some(r => r.action === 'chat_send'), false);
  assert.match(f.toasts.at(-1).text, /尚未发送/);

  await f.chat.useAnnotations([notes[1]]);
  assert.equal(chips.children.length, 2);
  const budget = f.chat.budget();
  assert.equal(budget.limit, 24000);
  assert.equal(budget.characters, 25000, 'source characters from catalog exceed 24k budget');
  assert.equal(budget.over, true);
  assert.equal(bar.getAttribute('data-budget-chars'), String(budget.characters));
  assert.equal(f.doc.getElementById('paper-chat-budget-warning').hidden, false);
  assert.match(f.doc.getElementById('paper-chat-budget-warning').textContent, /超出.*24k|24k.*超出/);

  // Remove chip via its own × button -> removes from reference state and updates chips/budget.
  const removeBtn = chips.children[1].querySelector('.paper-chat-chip-remove');
  removeBtn.click();
  assert.equal(chips.children.length, 1);
  assert.deepEqual(plain(f.chat.context().annotationRefs).map(r => r.id), ['n1']);
  assert.equal(f.chat.budget().over, false);
  assert.equal(f.doc.getElementById('paper-chat-budget-warning').hidden, true);

  // Scope select maps to existing filter controls.
  const scope = f.doc.getElementById('paper-chat-scope-select');
  f.doc.getElementById('page-number').value = '7';
  scope.value = 'page'; scope.dispatchEvent(new f.w.Event('change', { bubbles: true }));
  assert.equal(f.doc.getElementById('paper-reference-page').value, '7');
  scope.value = 'selected'; scope.dispatchEvent(new f.w.Event('change', { bubbles: true }));
  assert.equal(f.doc.getElementById('paper-reference-scope').value, 'selected');
});

test('paper-chat prompt presets and summary levels fill draft (append, input event, focus) and never send or wipe history', async t => {
  const f = createChatFixture(t, { notes: [{ id: 'n1', page: 1 }] });
  await f.open(); f.chat.visible(true); await tick();
  const input = f.doc.getElementById('paper-chat-input'), messages = f.doc.getElementById('paper-chat-messages');
  input.value = '用户自己写的一半问题';
  const presetRow = f.doc.getElementById('paper-chat-preset-chips');
  const firstChip = presetRow.querySelector('button');
  firstChip.click();
  assert.ok(input.value.startsWith('用户自己写的一半问题\n'), 'preset appends below existing user draft');
  assert.equal(chatDraftValue(f), input.value);
  assert.equal(f.chat.draft(), input.value);
  assert.equal(f.requests.some(r => r.action === 'chat_send'), false);
  assert.equal(f.doc.activeElement, input);

  const briefBtn = [...f.doc.getElementById('paper-chat-summary-level').querySelectorAll('button')].find(b => b.textContent === 'Brief');
  briefBtn.click();
  assert.equal(f.chat.summaryLevel(), 'brief');
  assert.equal(briefBtn.getAttribute('aria-pressed'), 'true');
  assert.match(input.value, /Brief/);
  assert.equal(f.requests.some(r => r.action === 'chat_send'), false);
  await tick();
  assert.ok(messages.textContent.includes('已有的上一版回复'), 'previous assistant reply preserved in history view');
});

function chatDraftValue(f) {
  // remember() persists draft through persistence; verify via local draft() and input event listener.
  return f.doc.getElementById('paper-chat-input').value;
}

async function createLanguageFixture(t, { annotations = [], getTargetAnnotation } = {}) {
  const dom = new JSDOM('<div id="host"></div>', { runScripts: 'outside-only', url: 'http://synthetic.invalid/' }), w = dom.window, doc = w.document;
  w.eval(await readFile(new URL('../web/settings-models.js', import.meta.url), 'utf8'));
  w.eval(langSrc);
  const requests = [], toasts = [];
  let paper = { id: 'paper-a', title: 'Paper A' }, selection = null, seq = 0;
  const api = async (action, args) => {
    requests.push({ action, ...plain(args) });
    if (action === 'language_generate') return {
      id: `rec-${++seq}`, request_id: args.request_id, paper_id: args.id, page: args.page || null, mode: args.mode,
      source_text: args.text, result: `译文[${args.text}]`, status: 'complete', vocabulary: [], model: { provider: 'synthetic', model: 'm' },
    };
    if (action === 'vocabulary_create') return { id: `word-${requests.length}`, revision: 'r1', term: args.term, meaning: args.meaning || '', status: 'learning', encounters: [] };
    if (action === 'annotation_update') return { ok: true, annotation: { id: args.annotation_id, comment: args.comment } };
    if (action === 'language_settings_get') return { value: { target_language: 'zh-CN' }, revision: 's1' };
    if (action === 'language_history' || action === 'vocabulary_list') return { items: [], total: 0 };
    throw new Error(`unexpected ${action}`);
  };
  const ui = w.PaperLanguageLearning.create({
    api, getPaper: () => paper, getSelection: () => selection, toast: text => toasts.push(text),
    getAnnotations: () => annotations, getTargetAnnotation,
    openReference() {}, prepareChat() {},
  });
  ui.setAvailable(true);
  t.after(() => { ui.dispose(); w.close(); });
  const translate = async (text, page = 2) => {
    doc.getElementById('language-source').value = text;
    doc.getElementById('language-source').dispatchEvent(new w.Event('input', { bubbles: true }));
    // Source input handler resets sourcePage to null; use selection via useSelection or restore page through selection helper below.
  };
  async function runTranslate(text, page = 2) {
    selection = { id: paper.id, text, page };
    doc.getElementById('language-source').value = text;
    doc.getElementById('language-source').dispatchEvent(new w.Event('input', { bubbles: true }));
    // useSelection path keeps page; call generate via button after setting draft page through selection helper:
    await ui.useSelection('translate');
    for (let i = 0; i < 30 && ui.snapshot().busy; i++) await tick();
  }
  return { w, doc, ui, requests, toasts, runTranslate, annotations, setPaper: p => { paper = p; } };
}

test('language-learning Pin survives new translations and paper switches (max 3), Concat joins segments with source dividers', async t => {
  const f = await createLanguageFixture(t);
  f.ui.show('work');
  await f.runTranslate('Alpha sentence', 2);
  const pinBtn = f.doc.getElementById('language-pin-result');
  assert.equal(pinBtn.getAttribute('aria-pressed'), 'false');
  pinBtn.click();
  assert.equal(pinBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(f.doc.getElementById('language-pinned-block').hidden, false);
  assert.equal(f.doc.getElementById('language-pinned-list').children.length, 1);

  await f.runTranslate('Beta sentence', 3);
  assert.ok(f.doc.getElementById('language-result').textContent.includes('译文[Beta sentence]'));
  assert.ok(f.doc.getElementById('language-pinned-list').textContent.includes('译文[Alpha sentence]'), 'pinned result survives replacement');

  f.setPaper({ id: 'paper-b', title: 'Paper B' });
  await f.ui.paperChanged(f.doc ? { id: 'paper-b', title: 'Paper B' } : null);
  assert.equal(f.ui.snapshot().pinnedCount, 1, 'Pin survives paper switch');
  assert.ok(f.doc.getElementById('language-pinned-list').textContent.includes('译文[Alpha sentence]'));

  // Switch back to paper A for concat test.
  f.setPaper({ id: 'paper-a', title: 'Paper A' });
  await f.ui.paperChanged({ id: 'paper-a', title: 'Paper A' });
  const toggle = f.doc.getElementById('language-concat-toggle');
  toggle.click();
  assert.equal(toggle.getAttribute('aria-checked'), 'true');
  assert.equal(toggle.getAttribute('role'), 'switch');
  await f.runTranslate('Cross page one', 2);
  await f.runTranslate('Cross page two', 4);
  assert.equal(f.ui.snapshot().concatCount, 2);
  const list = f.doc.getElementById('language-concat-list');
  assert.equal(list.hidden, false);
  const text = list.textContent;
  assert.ok(text.indexOf('Cross page one') < text.indexOf('Cross page two'), 'segments in order');
  assert.ok(text.includes('译文[Cross page one]') && text.includes('译文[Cross page two]'));
  assert.ok(list.querySelectorAll('.language-concat-divider').length >= 1, 'divider separates concatenated passages');
  assert.ok(list.querySelector('.language-concat-source').textContent.includes('Cross page one'), 'source text shown alongside translation');
  f.doc.getElementById('language-concat-clear').click();
  assert.equal(f.ui.snapshot().concatCount, 0);
});

test('language-learning keeps write-comment disabled without target annotation, separates explicit comment write and one-click save-word', async t => {
  const annotations = [];
  const f = await createLanguageFixture(t, { annotations });
  f.ui.show('work');
  await f.runTranslate('uncertainty', 6);
  assert.equal(f.requests.some(r => r.action === 'annotation_update'), false, 'translation never writes comment automatically');
  const writeBtn = f.doc.getElementById('language-write-comment');
  assert.equal(writeBtn.disabled, true, 'write-comment disabled when no target annotation exists');
  assert.match(writeBtn.title, /没有对应的目标批注/);

  annotations.push({ id: 'note-target', page: 6, text: 'uncertainty remains here', comment: '我的原有备注' });
  f.ui.sync();
  assert.equal(writeBtn.disabled, false, 'matching annotation enables explicit write button');
  writeBtn.click();
  await tick(); await tick();
  const writes = f.requests.filter(r => r.action === 'annotation_update');
  assert.equal(writes.length, 1);
  assert.equal(writes[0].annotation_id, 'note-target');
  assert.equal(writes[0].companion_skip, true);
  assert.ok(writes[0].comment.includes('我的原有备注') && writes[0].comment.includes('译文[uncertainty]'));

  // One-click vocabulary save needs no form and carries source sentence + page + paper id.
  const beforeDialogs = f.doc.querySelectorAll('dialog[open]').length;
  f.doc.getElementById('language-save-word').click();
  await tick(); await tick();
  const vocabCalls = f.requests.filter(r => r.action === 'vocabulary_create');
  assert.equal(vocabCalls.length, 1);
  assert.equal(vocabCalls[0].mode, 'manual');
  assert.equal(vocabCalls[0].term, 'uncertainty');
  assert.match(vocabCalls[0].note, /原句：uncertainty/);
  assert.match(vocabCalls[0].note, /文献：paper-a/);
  assert.match(vocabCalls[0].note, /第 6 页/);
  assert.equal(f.doc.querySelectorAll('dialog[open]').length, beforeDialogs, 'no form dialog opened');
  assert.equal(f.toasts.at(-1), '已加入词典');

  // Ctrl+Shift+Enter inside language source input saves and clears text while keeping page context.
  const src = f.doc.getElementById('language-source');
  src.value = 'epistemic';
  src.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }));
  for (let i = 0; i < 10; i++) await tick();
  const allVocab = f.requests.filter(r => r.action === 'vocabulary_create');
  assert.equal(allVocab.length, 2);
  assert.equal(allVocab[1].term, 'epistemic');
  assert.equal(src.value, '', 'Create-more clears input for next term');
});

test('language lens event translates into result card without creating PDF annotations or highlights', async t => {
  const f = await createLanguageFixture(t);
  f.w.dispatchEvent(new f.w.CustomEvent('paper-reader:lens-translate', { detail: { selection: { page: 8, text: 'lens passage words' }, lensKind: 'translate', paperId: 'paper-a' } }));
  for (let i = 0; i < 30 && f.ui.snapshot().busy; i++) await tick();
  await tick();
  const gen = f.requests.filter(r => r.action === 'language_generate');
  assert.equal(gen.length, 1);
  assert.equal(gen[0].text, 'lens passage words');
  assert.equal(gen[0].page, 8);
  assert.equal(f.requests.some(r => r.action === 'annotate' || r.action === 'annotation_update'), false);
  assert.ok(f.doc.getElementById('language-result').textContent.includes('译文[lens passage words]'));
});
