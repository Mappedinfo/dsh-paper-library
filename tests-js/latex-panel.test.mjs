/** The shipped panel under a small DOM: deterministic races and failure recovery. */
import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'
import { webcrypto } from 'node:crypto'

const source = await readFile(new URL('../web/latex-workspace.js', import.meta.url), 'utf8')
const logParserSource = await readFile(new URL('../web/latex-log-parser.js', import.meta.url), 'utf8')
const reviewSource = await readFile(new URL('../web/latex-review.js', import.meta.url), 'utf8')
const searchSource = await readFile(new URL('../web/latex-search.js', import.meta.url), 'utf8')
const versionSource = await readFile(new URL('../web/latex-versions.js', import.meta.url), 'utf8')
const tick = () => new Promise(done => setImmediate(done))
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b }); return { promise, resolve, reject } }
const image = { image: 'aW1hZ2U=', width: 600, height: 800, pixel_width: 1200, pixel_height: 1600, page_count: 4, bytes: 5, supported: true }

async function fixture(override = () => undefined, { review = false, versions = false, spellChecker, writingTools, sourceEditor, memoryFactory, onContext, rail, onSettingsClose } = {}) {
  let timerSequence=0;
  const ids = new Map(), revoked = [], calls = [], urls = [], timers = new Map()
  class Element {
    constructor(tag = 'div') {
      this.tagName = tag.toUpperCase(); this.children = []; this.events = new Map(); this.attributes = {}; this.dataset = {}; this.value = ''; this.hidden = false; this.clientWidth = 600; this.clientHeight = 600
      this.style = { setProperty(key, value) { this[key] = value } }
      const classes = new Set(); this.classList = { add: (...v) => v.forEach(x => classes.add(x)), remove: (...v) => v.forEach(x => classes.delete(x)), toggle(x, on) { if (on === undefined) on = !classes.has(x); on ? classes.add(x) : classes.delete(x); return on }, contains: x => classes.has(x) }
    }
    set id(value) { this._id = value; ids.set(value, this) } get id() { return this._id }
    set textContent(value) { this._text = value; this.children = [] } get textContent() { return this._text || this.children.map(x => x.textContent).join('') }
    append(...nodes) { for (const node of nodes) { if (node.parentElement) node.parentElement.children = node.parentElement.children.filter(child => child !== node); node.parentElement = this; this.children.push(node) } }
    get firstChild() { return this.children[0] || null }
    contains(node) { return this === node || this.children.some(child => child.contains(node)) }
    setAttribute(key, value) { this.attributes[key] = String(value) } getAttribute(key) { return this.attributes[key] }
    addEventListener(key, value) { if (!this.events.has(key)) this.events.set(key, []); this.events.get(key).push(value) }
    removeEventListener() {}
    dispatchEvent(event) { void this.dispatch(event.type); return true }
    async dispatch(key, args = {}) { await Promise.all((this.events.get(key) || []).map(fn => fn({ target: this, preventDefault() {}, stopPropagation() {}, ...args }))) }
    querySelectorAll(selector) { const matches = node => selector === 'button[data-path]' ? node.tagName === 'BUTTON' && node.dataset.path : selector.startsWith('.') ? node.className?.split(' ').includes(selector.slice(1)) : node.tagName.toLowerCase() === selector; return this.children.flatMap(node => [...(matches(node) ? [node] : []), ...node.querySelectorAll(selector)]) }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null }
    get selectedOptions() { return this.querySelectorAll('option').filter(node => node.value === this.value) }
    focus() {} showModal() { this.open = true } close() { this.open = false }
    setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b }
    getBoundingClientRect() { return { left: 0, top: 0, right: this.clientWidth, bottom: this.clientHeight, width: this.clientWidth, height: this.clientHeight } }
  }
  const body = new Element('body'), window = new Element('window'); window.devicePixelRatio = 2
  const document = Object.assign(new Element('document'), { body, createElement: tag => new Element(tag), getElementById: id => ids.get(id), querySelector: () => null })
  const api = async (action, args, options) => {
    if (action === 'latex_pdf_page_batch') {
      const pages = args.pages || []
      const pending = pages.map(page => {
        try { return Promise.resolve(api('latex_pdf_page', { ...args, page }, options)).then(item => ({ ok: true, item }), error => ({ ok: false, error })) }
        catch (error) { return Promise.resolve({ ok: false, error }) }
      })
      const settled = await Promise.all(pending)
      const items = settled.map((entry, i) => entry.ok ? { ...entry.item, page: Number.isInteger(entry.item?.page) ? entry.item.page : pages[i] } : { page: pages[i], error: entry.error?.message || String(entry.error) })
      return { items, next_pages: [] }
    }
    calls.push({ action, ...args, signal: options?.signal })
    const response = override(action, args, options); if (response !== undefined) return await response
    if (action === 'latex_memory_get' || action === 'latex_memory_save' || action === 'latex_favorite_set') return {favorites:[],recent:[]};
    if (action === 'settings_get') return { value: { latex_auto_compile: false }, revision: '1' }
    if (action === 'latex_ws_status') return { root: '/synthetic', sync: {} }
    if (action === 'latex_project_list') return { projects: ['one', 'two'].map(id => ({ id, title: id, main_path: 'main.tex', pdf_present: true })) }
    if (action === 'latex_tree') return { files: ['main.tex', 'draft.tex', 'a.tex', 'b.tex'].map(path => ({ path, kind: 'text' })) }
    if (action === 'latex_outline') return { events: [{ kind: 'heading', path: 'a.tex', line: 2, title: '第一章', level: 2 }], entries: ['main.tex', 'draft.tex'], unreferenced: [], entry_scan_complete: true }
    if (action === 'latex_read') return { path: args.path, content: `${args.path}\nsecond line`, revision: 'revision', bytes: 10, lines: 2 }
    if (action === 'latex_pdf_pages') return { page_count: 4, version: 'pdf-v1', pages: Array.from({ length: 4 }, () => ({ width: 600, height: 800 })) }
    if (action === 'latex_pdf_page' || action === 'latex_media_preview') return { ...image, ...args }
    if (action === 'latex_write') return { revision: 'new', changed: true, bytes: 10 }
    if (action === 'latex_review_list') return { annotations: [] }
    throw new Error(`unexpected action ${action}`)
  }
  const FixtureURL = class extends URL {
    static createObjectURL() { const url = `blob:${urls.length}`; urls.push(url); return url }
    static revokeObjectURL(url) { revoked.push(url) }
  }
  const globals = { window, document, crypto: webcrypto, AbortController, Event, Uint8Array, Blob, Range: { START_TO_START: 0, END_TO_END: 2 }, atob: value => Buffer.from(value, 'base64').toString('binary'), URL: FixtureURL, setTimeout: (fn, ms) => { const id = ++timerSequence; timers.set(id, { fn, ms }); return id }, clearTimeout: id => timers.delete(id), getComputedStyle: () => ({ lineHeight: '20' }) }
  if (spellChecker) window.PaperLatexSpelling = { checkSpelling: spellChecker }
  if (writingTools) window.PaperLatexWritingTools = { create: () => writingTools }
  if (sourceEditor) window.PaperLatexEditor = { create: () => sourceEditor }
  if(memoryFactory)window.PaperLatexEditor={...window.PaperLatexEditor,createProjectMemory:memoryFactory};
  if (review) vm.runInNewContext(reviewSource, globals)
  if (versions) vm.runInNewContext(versionSource, globals)
  vm.runInNewContext(searchSource, globals)
  vm.runInNewContext(logParserSource, globals)
  vm.runInNewContext(source, globals)
  const ui = window.PaperLatexWorkspace.create({ api, onContext, rail, onSettingsClose })
  ids.get('latex-view').clientWidth = 1200
  await ui.open(); return { ui, ids, calls, revoked, urls, window, document, timers }
}

async function submitWorkspaceSearch(f, scope, query) {
  const panel = f.ids.get('latex-workspace-search');
  if (panel.hidden) await f.ids.get('latex-workspace-search-open').dispatch('click');
  const select = f.ids.get('latex-workspace-search-scope');
  select.value = scope;
  await select.dispatch('change');
  f.ids.get('latex-workspace-search-query').value = query;
  await panel.querySelector('form').dispatch('submit');
  await tick();
}

test('workspace PDF search skips empty batches and places an active highlight on the matching page', async () => {
  const f = await fixture((action, args) => {
    if (action !== 'latex_pdf_search') return;
    assert.equal(args.expected_version, 'pdf-v1');
    if (args.start_page === 1) return { version: 'pdf-v1', matches: [], next_page: 3 };
    assert.equal(args.start_page, 3);
    return { version: 'pdf-v1', matches: [{ page: 4, rects: [[60, 240, 180, 320]] }] };
  });
  await submitWorkspaceSearch(f, 'pdf', 'needle');
  assert.deepEqual(f.calls.filter(call => call.action === 'latex_pdf_search').map(call => call.start_page), [1, 3]);
  assert.equal(f.ui.testHooks.state().page, 4);
  const stage = f.ids.get('latex-preview').querySelectorAll('.latex-page-stage').find(item => item.dataset.page === '4');
  const highlight = stage.querySelector('.latex-search-pdf-hit');
  assert.match(highlight.className, /\bactive\b/);
  assert.equal(highlight.style.left, '10%');
  assert.equal(highlight.style.top, '30%');
  await f.ids.get('latex-workspace-search-open').dispatch('click');
  assert.equal(stage.querySelector('.latex-search-pdf-hit'), null);
  f.ui.dispose();
});

test('workspace source search opens the matching file, converts Unicode ranges, and clears marks on edit', async () => {
  const content = '😀 first line\n😀needle end';
  const start = content.indexOf('needle');
  const codepoint = Array.from(content.slice(0, start)).length;
  const hit = { path: 'b.tex', revision: 'saved-b', line: 2, column: 2, start: codepoint, end: codepoint + 6, text: '😀needle end' };
  const applied = [];
  const f = await fixture((action, args) => {
    if (action === 'latex_outline') return {
      events: [
        { kind: 'file', path: 'main.tex', title: 'main.tex', line: 1 },
        { kind: 'file', path: 'b.tex', title: 'b.tex', line: 1 },
        { kind: 'heading', path: 'b.tex', title: '方法', level: 2, line: 2 },
        { kind: 'warning', path: 'missing.tex', title: '文件不存在', line: 1 },
        { kind: 'file', path: 'a.tex', title: 'a.tex', line: 1 },
      ],
      unreferenced: ['revisions/old.tex', 'other.tex'],
      entry_scan_complete: true,
    };
    if (action === 'latex_source_search') {
      assert.deepEqual(Array.from(args.paths), ['main.tex', 'b.tex', 'a.tex']);
      return { matches: [hit] };
    }
    if (action === 'latex_read' && args.path === hit.path) return { path: hit.path, content, revision: hit.revision, bytes: 32, lines: 2 };
  }, { sourceEditor: { setProjectSearchMatches: matches => applied.push(matches), destroy() {} } });
  await submitWorkspaceSearch(f, 'source', 'needle');
  assert.equal(f.ui.testHooks.state().file, hit.path);
  const editor = f.ids.get('latex-editor');
  assert.equal(editor.selectionStart, start);
  assert.equal(editor.value.slice(editor.selectionStart, editor.selectionEnd), 'needle');
  assert.equal(applied.at(-1)[0].from, start);
  assert.equal(applied.at(-1)[0].active, true);
  editor.value = 'unsaved';
  await editor.dispatch('input');
  assert.equal(applied.at(-1).length, 0);
  assert.equal(f.ids.get('latex-workspace-search-results').hidden, true);
  assert.equal(f.calls.some(call => call.action === 'latex_write'), false);
  f.ui.dispose();
});

test('workspace source search cannot restore results from before a project location rebind', async () => {
  const pending = deferred();
  const project = { id: 'one', title: 'One', root: '/old/project', main_path: 'main.tex', binding_generation: 0 };
  const f = await fixture((action, args) => {
    if (action === 'latex_project_list') return { projects: [project] };
    if (action === 'latex_outline') return {
      events: [{ kind: 'file', path: args.expected_binding_generation === 1 ? 'draft.tex' : 'main.tex', title: '入口', line: 1 }],
      entry_scan_complete: true,
    };
    if (action === 'latex_source_search') return args.expected_binding_generation === 0 ? pending.promise : { matches: [] };
    if (action === 'latex_project_update') return { project: { ...project, root: '/new/project', main_path: 'draft.tex', binding_generation: 1 } };
  });
  await submitWorkspaceSearch(f, 'source', 'old');
  const request = f.calls.find(call => call.action === 'latex_source_search');
  assert.equal(request.expected_binding_generation, 0);
  assert.deepEqual(Array.from(request.paths), ['main.tex']);
  f.ids.get('latex-location-root').value = '/new/project';
  f.ids.get('latex-location-main').value = 'draft.tex';
  await f.ids.get('latex-location-save').dispatch('click');
  assert.equal(request.signal.aborted, true);
  pending.resolve({ matches: [{ path: 'b.tex', revision: 'revision', line: 1, column: 1, start: 0, end: 3, text: 'old' }] });
  await tick();
  assert.equal(f.ui.testHooks.state().file, 'draft.tex');
  assert.equal(f.ids.get('latex-workspace-search-results').hidden, true);
  assert.equal(f.calls.some(call => call.action === 'latex_read' && call.path === 'b.tex'), false);
  await submitWorkspaceSearch(f, 'source', 'new');
  assert.deepEqual(Array.from(f.calls.filter(call => call.action === 'latex_source_search').at(-1).paths), ['draft.tex']);
  f.ui.dispose();
});

test('a changed chapter list cancels searches against the previous outline', async () => {
  const pending = deferred();
  let chapter = 'a.tex';
  const f = await fixture(action => {
    if (action === 'latex_outline') return { events: [{ kind: 'file', path: chapter, title: chapter, line: 1 }], entry_scan_complete: true };
    if (action === 'latex_source_search') return pending.promise;
  });
  await submitWorkspaceSearch(f, 'source', 'needle');
  const request = f.calls.find(call => call.action === 'latex_source_search');
  chapter = 'b.tex';
  await f.ui.testHooks.loadOutline();
  assert.equal(request.signal.aborted, true);
  pending.resolve({ matches: [{ path: 'a.tex', revision: 'revision', line: 1, column: 1, start: 0, end: 1, text: 'old' }] });
  await tick();
  assert.equal(f.ids.get('latex-workspace-search-results').hidden, true);
  assert.equal(f.calls.some(call => call.action === 'latex_read' && call.path === 'a.tex'), false);
  f.ui.dispose();
});

test('closing refuses to discard a writing-tool draft', async () => {
  let pending = true
  const f = await fixture(() => undefined, { writingTools: { hasDraft: () => pending, dispose() {} } })
  await f.ui.close(); assert.equal(f.ui.isOpen(), true)
  pending = false; await f.ui.close(); assert.equal(f.ui.isOpen(), false)
  f.ui.dispose()
})

test('DSH collaboration tab hosts manual review and drafts without a shared rail panel', async () => {
  const registered = []
  const rail = { registerPanel(panel) { registered.push(panel) }, show() { throw new Error('unexpected shared rail show') }, visible: () => false }
  const f = await fixture(undefined, { review: true, rail })
  assert.equal(registered.length, 0, 'LaTeX does not register a shared rail panel')
  const panel = f.ids.get('latex-writing-panel'), paneAi = f.ids.get('latex-pane-ai')
  assert.equal(panel.parentElement, paneAi)
  const navigator = f.ids.get('latex-navigator'), navToggle = f.ids.get('latex-nav-toggle')
  assert.equal(paneAi.hidden, true, 'AI tab starts closed until the user opens it')
  assert.equal(f.ui.testHooks.state().tab, 'pdf')
  await f.ids.get('latex-ai-open').dispatch('click')
  assert.equal(paneAi.hidden, false)
  assert.equal(f.ui.testHooks.state().tab, 'ai')
  assert.equal(navigator.hidden, false)
  await navToggle.dispatch('click')
  assert.equal(navigator.hidden, true)
  assert.equal(paneAi.hidden, false, 'Collapsing project navigation keeps the AI tab visible')
  await navToggle.dispatch('click')
  assert.equal(f.ids.get('latex-review-panel').parentElement, panel)
  assert.equal(f.ids.get('latex-review-open').hidden, true)
  const reviewSwitch = f.ids.get('latex-ai-open')
  assert.equal(reviewSwitch.textContent, '批注与写作')
  assert.equal(reviewSwitch.getAttribute('role'), 'switch')
  assert.equal(reviewSwitch.getAttribute('aria-checked'), 'true')
  assert.equal(f.ids.get('latex-review-export-pdf').type, 'button')
  await f.ids.get('latex-source-note').dispatch('click')
  f.ids.get('latex-review-comment').value = 'Synthetic manual annotation'
  assert.equal(f.ui.testHooks.state().tab, 'ai')
  assert.equal(f.ids.get('latex-review-composer').hidden, false)
  await reviewSwitch.dispatch('click')
  assert.equal(reviewSwitch.getAttribute('aria-checked'), 'false')
  assert.equal(f.ui.testHooks.state().tab, 'pdf')
  assert.equal(paneAi.hidden, true)
  assert.equal(navigator.hidden, false, 'Closing the AI tab keeps project navigation visible')
  await reviewSwitch.dispatch('click')
  assert.equal(reviewSwitch.getAttribute('aria-checked'), 'true')
  assert.equal(paneAi.hidden, false)
  assert.equal(f.ids.get('latex-review-comment').value, 'Synthetic manual annotation')
  await f.ui.close()
  assert.equal(f.ui.isOpen(), true, 'Closing the AI surface never discards an unfinished manual note')
  await f.ids.get('latex-review-cancel').dispatch('click')
  await f.ui.close()
  assert.equal(f.ui.isOpen(), false)
  f.ui.dispose()
})

test('standalone review actions open the same combined preview instead of an additional overlay', async () => {
  const f = await fixture(undefined, { review: true })
  assert.equal(f.ui.testHooks.state().tab, 'pdf', 'Opening the writer still starts on its PDF')
  await f.ids.get('latex-source-note').dispatch('click')
  assert.equal(f.ui.testHooks.state().tab, 'ai')
  assert.equal(f.ids.get('latex-tab-ai').textContent, 'DSH 协作')
  assert.equal(f.ids.get('latex-review-panel').parentElement, f.ids.get('latex-writing-panel'))
  assert.equal(f.ids.has('latex-ai'), false)
  assert.equal(f.ids.get('latex-review-composer').hidden, false)
  f.ui.dispose()
})

test('writer context reports only active project identity and stays put when unsaved work blocks leaving', async () => {
  const contexts = []; let pending = false
  const f = await fixture(undefined, { onContext: value => contexts.push(value && { ...value }), writingTools: { hasDraft: () => pending, dispose() {} } })
  assert.deepEqual({ ...f.ui.current() }, { kind: 'latex', id: 'one', title: 'one' })
  assert.deepEqual(contexts.at(-1), { ...f.ui.current() })
  pending = true
  const before = contexts.length
  await f.ui.testHooks.setProject('two'); await f.ui.close()
  assert.equal(contexts.length, before)
  assert.equal(f.ui.current().id, 'one')
  pending = false
  await f.ui.testHooks.setProject('two')
  assert.equal(f.ui.current().id, 'two')
  assert.equal(contexts.at(-1).id, 'two')
  assert.deepEqual(Object.keys(contexts.at(-1)).sort(), ['id', 'kind', 'title'])
  await f.ui.close()
  assert.equal(f.ui.current(), null)
  assert.equal(contexts.at(-1), null)
  f.ui.dispose()
})

test('empty writer reports no project context and a selected project keeps its identity when navigation reading fails', async () => {
  const emptyEvents = []
  const empty = await fixture(action => action === 'latex_project_list' ? { projects: [] } : undefined, { onContext: value => emptyEvents.push(value) })
  assert.equal(empty.ui.isOpen(), true)
  assert.equal(empty.ui.current(), null)
  assert.equal(emptyEvents.at(-1), null)
  empty.ui.dispose()
  const contexts = []
  const f = await fixture(action => { if (action === 'latex_tree') throw Error('synthetic tree error') }, { onContext: value => contexts.push(value && { ...value }) })
  assert.equal(f.ui.current().id, 'one')
  assert.equal(contexts.at(-1).id, 'one')
  assert.deepEqual(Object.keys(contexts.at(-1)).sort(), ['id', 'kind', 'title'])
  f.ui.dispose()
})

test('an explicit missing writer project never falls back or clears an existing draft', async () => {
  let rejectSave = false
  const contexts = []
  const f = await fixture((action, args) => {
    if (action === 'latex_project_get') throw Error('synthetic project missing')
    if (action === 'latex_write' && rejectSave) throw Error('synthetic unsaved draft')
  }, { onContext: value => contexts.push(value && { ...value }) })
  rejectSave = true
  await f.ui.testHooks.type('unsaved source must stay here')
  const original = { ...f.ui.current() }, before = contexts.length
  assert.equal(await f.ui.open('missing'), false)
  assert.deepEqual({ ...f.ui.current() }, original)
  assert.equal(contexts.length, before)
  assert.equal(f.ui.testHooks.state().dirty, true)
  assert.equal(f.ids.get('latex-editor').value, 'unsaved source must stay here')
  f.ui.dispose()
})

test('an exact writer project beyond the listing page is fetched by ID and an invalid identity is never selected', async () => {
  const contexts = []
  const f = await fixture((action, args) => {
    if (action === 'latex_project_get') return { project: { id: args.id === 'third' ? 'third' : 'unrelated', title: 'Third project', main_path: 'main.tex', pdf_present: false } }
  }, { onContext: value => contexts.push(value && { ...value }) })
  assert.equal(await f.ui.open('third'), true)
  assert.deepEqual({ ...f.ui.current() }, { kind: 'latex', id: 'third', title: 'Third project' })
  assert.equal(f.calls.some(call => call.action === 'latex_project_get' && call.id === 'third'), true)
  const before = contexts.length
  assert.equal(await f.ui.open('not-third'), false)
  assert.equal(f.ui.current().id, 'third')
  assert.equal(contexts.length, before)
  f.ui.dispose()
})

test('a missing or archived writer target cannot open a hidden workspace, and late lookup cannot reopen after close', async () => {
  const lookup = deferred()
  const f = await fixture((action, args) => {
    if (action === 'latex_project_get') return args.id === 'late' ? lookup.promise : { project: { id: args.id, title: 'Archived', archived: true } }
  })
  await f.ui.close()
  assert.equal(await f.ui.open('archived'), false)
  assert.equal(f.ui.isOpen(), false)
  assert.equal(f.ui.current(), null)
  const opening = f.ui.open('late'); await tick()
  await f.ui.close()
  lookup.resolve({ project: { id: 'late', title: 'Late project', main_path: 'main.tex', pdf_present: false } })
  assert.equal(await opening, false)
  assert.equal(f.ui.isOpen(), false)
  assert.equal(f.ui.current(), null)
  f.ui.dispose()
})

test('an explicitly unavailable writer folder is refused before replacing the current draft', async () => {
  let missingListedFolder = false, rejectSave = false
  const contexts = []
  const f = await fixture((action, args) => {
    if (action === 'latex_project_list' && missingListedFolder) return { projects: [{ id: 'one', title: 'Unavailable folder', exists: false }] }
    if (action === 'latex_project_get') return { project: { id: args.id, title: 'Unavailable folder', exists: false } }
    if (action === 'latex_write' && rejectSave) throw Error('synthetic unsaved source')
  }, { onContext: value => contexts.push(value && { ...value }) })
  rejectSave = true; await f.ui.testHooks.type('keep the current draft')
  const before = contexts.length
  assert.equal(await f.ui.open('outside-list'), false)
  missingListedFolder = true
  assert.equal(await f.ui.open('one'), false)
  assert.equal(contexts.length, before)
  assert.equal(f.ui.current().id, 'one')
  assert.equal(f.ids.get('latex-editor').value, 'keep the current draft')
  assert.equal(f.ui.testHooks.state().dirty, true)
  f.ui.dispose()
})

test('a project whose folder moved remains selectable for safe location repair', async () => {
  const missing = { id: 'moved', title: 'Moved', root: '/old/project', main_path: 'main.tex', binding_generation: 0, exists: false, pdf_present: false }
  const f = await fixture((action, args) => {
    if (action === 'latex_project_get' && args.id === 'moved') return { project: missing }
    if (action === 'latex_project_update') return { project: { ...missing, root: '/new/project', main_path: 'review/main.tex', binding_generation: 1, exists: true } }
  })
  assert.equal(await f.ui.open('moved'), true)
  assert.equal(f.ui.current().id, 'moved')
  assert.equal(f.ids.get('latex-location-root').value, '/old/project')
  assert.equal(f.ids.get('latex-location-main').value, 'main.tex')
  assert.equal(f.ids.get('latex-editor').disabled, true)
  assert.equal(f.ids.get('latex-compile').disabled, true)
  assert.equal(f.calls.some(call => call.id === 'moved' && ['latex_tree', 'latex_read'].includes(call.action)), false)
  assert.match(f.ids.get('latex-status').textContent, /项目文件夹已不可用/)
  await f.ids.get('latex-compile').dispatch('click')
  assert.equal(f.calls.some(call => call.id === 'moved' && call.action === 'latex_compile'), false)
  f.ids.get('latex-location-root').value = '/new/project'
  f.ids.get('latex-location-main').value = 'review/main.tex'
  await f.ids.get('latex-location-save').dispatch('click')
  assert.equal(f.ui.testHooks.state().file, 'review/main.tex')
  assert.equal(f.ids.get('latex-compile').disabled, false)
  const request = f.calls.find(call => call.action === 'latex_project_update')
  assert.equal(request.expected_root, '/old/project'); assert.equal(request.expected_binding_generation, 0)
  f.ui.dispose()
})

test('textarea fallback can turn on local spelling and navigate to a detected word', async () => {
  const f = await fixture(action => {
    if (action === 'state_get') return { value: { enabled: false }, revision: 0 }
    if (action === 'state_put') return { revision: 'saved' }
  }, { spellChecker: () => ({ items: [{ word: 'typoo', from: 0, to: 5 }], truncated: false }) })
  const editor = f.ids.get('latex-editor'); editor.value = 'typoo in text';
  await f.ids.get('latex-spell-toggle').dispatch('click')
  const job = [...f.timers.values()].find(timer => timer.ms === 450); assert.ok(job); await job.fn()
  const result = f.ids.get('latex-spelling-results'); assert.equal(result.hidden, false)
  const button = result.querySelector('button'); assert.equal(button.textContent, 'typoo'); await button.dispatch('click')
  assert.equal(editor.selectionStart, 0); assert.equal(editor.selectionEnd, 5)
  assert.equal(f.calls.some(call => call.action === 'state_put' && call.key === 'reader:latex-spelling'), true)
  f.ui.dispose()
})

test('spelling is on by default and renders suggestions without applying them', async () => {
  const marks = [];
  const f = await fixture(action => { if (action === 'state_get') return { value: null, revision: 0 } }, {
    sourceEditor: { setSpellingMarks: rows => marks.push(...rows), destroy() {} },
  });
  f.window.PaperLatexSpelling = {
    checkSpelling: () => ({ items: [{ word: 'typoo', from: 0, to: 5 }] }),
    spellingSuggestions: () => ({ terms: ['technical term'], suggestions: ['typo'] }),
  };
  const editor = f.ids.get('latex-editor'); editor.value = 'typoo and text';
  await editor.dispatch('input');
  await [...f.timers.values()].find(timer => timer.ms === 450).fn();
  assert.equal(f.ids.get('latex-spell-toggle').getAttribute('aria-pressed'), 'true');
  assert.equal(marks.at(-1).word, 'typoo');
  const result = f.ids.get('latex-spelling-results');
  await result.querySelector('button').dispatch('click');
  assert.match(result.textContent, /technical term.*typo/);
  assert.equal(editor.value, 'typoo and text');
  assert.ok(!f.calls.some(call => call.action === 'latex_write'));
  f.ui.dispose();
});

test('spelling actions save accepted words and manual terms without editing the LaTeX source', async () => {
  let words = [], meanings = [], updates = 0;
  const f = await fixture((action, args) => {
    if (action === 'state_get') return args.key === 'reader:latex-custom-dictionary'
      ? { value: { words }, revision: 'dictionary' } : { value: null, revision: 0 };
    if (action === 'state_put' && args.key === 'reader:latex-custom-dictionary') {
      if (++updates === 1) {
        words = ['Other'];
        throw Object.assign(Error('conflict'), { code: 'STATE_CONFLICT' });
      }
      words = [...args.value.words];
      return { value: { words }, revision: 'confirmed' };
    }
    if (action === 'vocabulary_list') return { items: meanings, view: 'latex-glossary' };
    if (action === 'vocabulary_create') {
      assert.equal(args.mode, 'manual'); assert.equal(args.term, 'GeoGraph');
      meanings = [{ term: args.term, meaning: args.meaning }];
      return meanings[0];
    }
  });
  f.window.PaperLatexSpelling = {
    buildGlossary: rows => rows,
    checkSpelling: (_text, _limit, glossary, dictionary) => ({ items: [
      { word: 'SPOK', from: 0, to: 4 }, { word: 'GeoGraph', from: 5, to: 13 },
    ].filter(item => !dictionary?.has(item.word.toLowerCase()) && !glossary.some(row => row.term === item.word)) }),
  };
  const editor = f.ids.get('latex-editor'), source = 'SPOK GeoGraph';
  editor.value = source; await editor.dispatch('input');
  const scan = () => [...f.timers.values()].find(timer => timer.ms === 450).fn();
  const results = f.ids.get('latex-spelling-results');
  const issue = word => results.querySelectorAll('button').find(button => button.textContent === word);
  await scan();
  await issue('SPOK').dispatch('click');
  await f.ids.get('latex-spelling-add-dictionary').dispatch('click');
  assert.deepEqual(words, ['Other', 'SPOK']);
  await scan();
  assert.equal(issue('SPOK'), undefined);
  await issue('GeoGraph').dispatch('click');
  await f.ids.get('latex-spelling-add-term').dispatch('click');
  assert.equal(f.ids.get('latex-term-word').value, 'GeoGraph');
  f.ids.get('latex-term-meaning').value = 'Synthetic expansion';
  await f.ids.get('latex-term-form').dispatch('submit');
  assert.equal(f.ids.get('latex-term-dialog').open, false);
  await scan();
  assert.equal(issue('GeoGraph'), undefined);
  assert.equal(editor.value, source);
  assert.ok(!f.calls.some(call => call.action === 'latex_write'));
  f.ui.dispose();
});

test('native note and shortcut insert one comment line and preserve the selected prose', async () => {
  const f = await fixture();
  const editor = f.ids.get('latex-editor');
  const body = String.raw`\section{Synthetic}
  Model output.
Following line.`;
  editor.value = body;
  const start = body.indexOf('Model');
  editor.setSelectionRange(start, start + 5);
  await f.ids.get('latex-native-note').dispatch('click');
  assert.equal(editor.value, body.replace('Model output.\n', 'Model output.\n  % \n'));
  await f.ids.get('latex-view').dispatch('keydown', { key: 'Enter', metaKey: true, shiftKey: true, target: editor });
  assert.equal(editor.value, body.replace('Model output.\n', 'Model output.\n  % \n  % TODO: \n'));
  assert.equal(editor.value.slice(editor.selectionStart - 8, editor.selectionStart), '% TODO: ');
  editor.value = String.raw`\begin{verbatim}
Literal output
\end{verbatim}`;
  editor.setSelectionRange(editor.value.indexOf('Literal'), editor.value.indexOf('Literal'));
  await f.ids.get('latex-todo-note').dispatch('click');
  assert.ok(!editor.value.includes('% TODO'));
  f.ui.dispose();
});

test('source review displays only verified current anchors using UTF-16 offsets', async () => {
  const marks = [];
  const f = await fixture((action, args) => {
    if (action === 'latex_read') return { path: args.path, content: '😀 road traffic', revision: 'v1', bytes: 17, lines: 1 };
    if (action === 'latex_review_list') return { annotations: [
      { id: 'a', status: 'open', text: 'road', comment: 'Synthetic note', anchor: { kind: 'source', path: 'main.tex', revision: 'v1', start: 2, end: 6 } },
      { id: 'b', status: 'open', text: 'traffic', comment: 'Old anchor', anchor: { kind: 'source', path: 'main.tex', revision: 'old', start: 7, end: 14 } },
    ] };
  }, { review: true, sourceEditor: { setReviewMarks: rows => marks.push(rows), destroy() {} } });
  assert.deepEqual(JSON.parse(JSON.stringify(marks.at(-1))), [{ from: 3, to: 7, title: 'Synthetic note' }]);
  assert.equal(f.ids.get('latex-editor').value, '😀 road traffic');
  await f.ui.testHooks.openFile('draft.tex');
  assert.equal(marks.at(-1).length, 0);
  f.ui.dispose();
});

test('Paper Library picker waits for bibliography choice before inserting the citation', async () => {
  const item = { id: 'p-1', citekey: 'Example2022', title: 'Synthetic title', authors: ['A. Example'], year: 2022 };
  const f = await fixture((action, args) => {
    if (action === 'latex_citation_search') return { items: [item] };
    if (action === 'latex_citation_insert') return args.bibliography
      ? { path: args.bibliography, citekey: item.citekey, added: true, linked: true }
      : { choices: ['paper.bib', 'local.bib'] };
  });
  const editor = f.ids.get('latex-editor');
  editor.setSelectionRange(0, 0);
  await f.ids.get('latex-insert-citation').dispatch('click'); await tick();
  const dialog = f.ids.get('latex-citation-dialog');
  const select = label => dialog.querySelectorAll('button').find(node => node.textContent.startsWith(label));
  await select(item.title).dispatch('click'); await tick();
  assert.equal(editor.value, 'main.tex\nsecond line');
  assert.equal(dialog.open, true);
  await select('local.bib').dispatch('click'); await tick();
  assert.equal(editor.value, '\\cite{Example2022}main.tex\nsecond line');
  assert.equal(dialog.open, false);
  const copy = f.calls.filter(call => call.action === 'latex_citation_insert');
  assert.equal(copy[1].bibliography, 'local.bib');
  assert.equal(copy[1].paper_id, item.id);
  f.ui.dispose();
});

test('Versions separates compiled PDF snapshots from Git actions and preserves failed commit inputs', async () => {
  const oid = 'a'.repeat(40); let attempts = 0;
  const f = await fixture((action) => {
    if (action === 'latex_git_status') return { available: true, branch: 'main', repository: '/synthetic/repo', scope: 'manuscript',
      changes: [{ path: 'main.tex', status: ' M' }], change_count: 1, history: [], version: 'state',
      push_version: 'push-state', upstream: { ready: true, remote: 'origin', branch: 'main', destinations: ['example.invalid/repo'], ahead: 1, behind: 0, outgoing: [] } };
    if (action === 'latex_git_commit') {
      if (++attempts === 1) throw Error('Git 提交超过时间限制');
      return { head: oid, index_lock_recovered: true };
    }
    if (action === 'latex_git_push') return { head: oid, remote: 'origin', branch: 'main' };
    if (action === 'latex_version_list') return { total: 1, versions: [{ id: 'snapshot', project_title: 'Synthetic PDF', created: '2026-01-01', main_path: 'main.tex', engine: 'pdflatex', source_count: 2, review_count: 0 }] };
  }, { versions: true });
  assert.equal(f.calls.some(call => call.action === 'latex_git_status'), false);
  await f.ids.get('latex-tab-version').dispatch('click'); await tick();
  const snapshots = f.ids.get('latex-version-compiled-panel'), git = f.ids.get('latex-version-git-panel');
  assert.equal(snapshots.hidden, false);
  assert.match(snapshots.textContent, /Synthetic PDF/);
  assert.equal(git.hidden, true);
  await f.ids.get('latex-version-compiled').dispatch('keydown', { key: 'ArrowRight' }); await tick();
  assert.equal(snapshots.hidden, true);
  assert.equal(git.hidden, false);
  assert.match(git.textContent, /main · \/synthetic\/repo/);
  const button = label => git.querySelectorAll('button').find(node => node.textContent === label);
  const [all, file, message, confirm] = git.querySelectorAll('input');
  assert.equal(button('提交所选文件').disabled, true);
  assert.equal(button('推送').disabled, true);
  all.checked = true; await all.dispatch('change'); assert.equal(file.checked, true);
  message.value = 'Synthetic update'; message.oninput();
  assert.equal(button('提交所选文件').disabled, false);
  await button('提交所选文件').dispatch('click'); await tick();
  const [retryAll, retryFile, retryMessage] = git.querySelectorAll('input');
  assert.equal(retryAll.checked, true); assert.equal(retryFile.checked, true);
  assert.equal(retryMessage.value, 'Synthetic update');
  assert.equal(button('提交所选文件').disabled, false);
  await button('提交所选文件').dispatch('click'); await tick();
  assert.equal(git.querySelectorAll('input')[1].checked, false);
  assert.match(git.textContent, /已移开失效的索引锁。已提交 aaaaaaaa/);
  const commit = f.calls.find(call => call.action === 'latex_git_commit');
  assert.deepEqual(Array.from(commit.paths), ['main.tex']); assert.equal(commit.expected_version, 'state');
  const nextConfirm = git.querySelectorAll('input')[3];
  assert.notEqual(nextConfirm, confirm);
  nextConfirm.checked = true; await nextConfirm.dispatch('change');
  await button('推送').dispatch('click'); await tick();
  assert.equal(f.calls.find(call => call.action === 'latex_git_push').expected_version, 'push-state');
  await f.ids.get('latex-version-compiled').dispatch('click'); await tick();
  assert.equal(git.hidden, true);
  assert.equal(snapshots.hidden, false);
  f.ui.dispose();
});

test('translation sends only an unsaved selection and never writes the source', async () => {
  const f = await fixture((action) => {
    if (action === 'language_settings_get') return { models: [{ provider: 'host', id: 'mini', name: 'Mini' }] }
    if (action === 'state_get') return { value: null, revision: 0 }
    if (action === 'latex_ai_translate') return { answer: '合成译文', model: { provider: 'host', model: 'mini' }, prompt_version: 'latex-translate-v1:test' }
  })
  const editor = f.ids.get('latex-editor'); editor.value = 'UNSAVED draft selected text and private remainder'; editor.setSelectionRange(8, 27); await editor.dispatch('input')
  await f.ids.get('latex-translate-selection').dispatch('click')
  const request = f.calls.find(call => call.action === 'latex_ai_translate')
  assert.equal(request.selection, 'draft selected text'); assert.equal(request.target_language, undefined, 'the server resolves the current shared target')
  assert.equal(f.calls.some(call => call.action === 'latex_write'), false)
  assert.match(f.ids.get('latex-translation-results').textContent, /来源为编辑草稿/)
  await f.ids.get('latex-translation-close').dispatch('click')
  assert.equal(f.ids.get('latex-translation-results').hidden, true)
  assert.doesNotMatch(f.ids.get('latex-translation-results').textContent, /合成译文/)
  assert.equal(f.ui.testHooks.state().dirty, true); f.ui.dispose()
})

test('closing a pending translation ignores its late answer', async () => {
  const late = deferred()
  const f = await fixture(action => {
    if (action === 'language_settings_get') return { models: [] }
    if (action === 'state_get') return { value: null, revision: 0 }
    if (action === 'latex_ai_translate') return late.promise
  })
  const editor = f.ids.get('latex-editor'), translate = f.ids.get('latex-translate-selection')
  editor.setSelectionRange(0, 4)
  const pending = translate.dispatch('click'); await tick()
  await f.ids.get('latex-translation-close').dispatch('click')
  assert.equal(f.calls.find(call => call.action === 'latex_ai_translate').signal.aborted, true)
  late.resolve({ answer: 'late result' }); await pending
  assert.equal(f.ids.get('latex-translation-results').hidden, true)
  assert.doesNotMatch(f.ids.get('latex-translation-results').textContent, /late result/)
  assert.equal(translate.disabled, false)
  f.ui.dispose()
})

test('project translation settings persist an explicit model, language and prompt with CAS', async () => {
  const f = await fixture((action, args) => {
    if (action === 'language_settings_get') return { models: [{ provider: 'host', id: 'mini', name: 'Mini' }] }
    if (action === 'state_get') return { value: null, revision: 0 }
    if (action === 'state_put') return { value: args.value, revision: 'revision-new' }
    if (action === 'project_list') return { projects: [] }
    if (action === 'latex_ai_translate') return { answer: 'Synthetic translation', model: { provider: 'host', model: 'mini' }, prompt_version: 'latex-translate-v1:test' }
  })
  await f.ids.get('latex-menu-open').dispatch('click'); await tick()
  f.ids.get('latex-translate-model').value = JSON.stringify({ provider: 'host', model: 'mini' })
  f.ids.get('latex-translate-target').value = 'en'; f.ids.get('latex-translate-prompt').value = '保留缩写'
  await f.ids.get('latex-translate-settings-save').dispatch('click')
  const saved = f.calls.find(call => call.action === 'state_put' && call.key === 'reader:latex-translation-one')
  assert.equal(saved.expected_revision, 0);assert.equal(saved.value.model.model, 'mini');assert.equal(saved.value.target_language, 'en')
  const editor = f.ids.get('latex-editor');editor.value = '合成草稿';editor.setSelectionRange(0, 4)
  await f.ids.get('latex-translate-selection').dispatch('click')
  const request = f.calls.find(call => call.action === 'latex_ai_translate')
  assert.equal(request.target_language, 'en');assert.equal(request.model_override.model, 'mini');assert.equal(request.prompt, '保留缩写')
  f.ui.dispose()
})

test('project translation can explicitly use auto or follow shared language settings', async () => {
  const f = await fixture((action, args) => {
    if (action === 'language_settings_get') return { value: { target_language: 'en' }, models: [{ provider: 'host', id: 'mini', name: 'Mini' }, { provider: 'other', id: 'basic', name: 'Basic' }] }
    if (action === 'state_get') return { value: null, revision: 0 }
    if (action === 'state_put') return { value: args.value, revision: 'next' }
    if (action === 'project_list') return { projects: [] }
    if (action === 'latex_ai_translate') return { answer: 'Synthetic', model: { provider: 'host', model: 'mini' }, target_language: 'en', prompt_version: 'test' }
  })
  await f.ids.get('latex-menu-open').dispatch('click'); await tick()
  assert.deepEqual(f.ids.get('latex-translate-model').children.filter(node => node.tagName === 'OPTGROUP').map(node => node.label), ['host', 'other'])
  f.ids.get('latex-translate-target').value = 'auto'
  await f.ids.get('latex-translate-settings-save').dispatch('click')
  const editor = f.ids.get('latex-editor'); editor.value = '合成选文'; editor.setSelectionRange(0, 4)
  await f.ids.get('latex-translate-selection').dispatch('click')
  assert.equal(f.calls.filter(call => call.action === 'latex_ai_translate').at(-1).target_language, 'auto')
  f.ids.get('latex-translate-target').value = ''
  await f.ids.get('latex-translate-settings-save').dispatch('click')
  assert.equal(f.calls.filter(call => call.action === 'state_put' && call.key === 'reader:latex-translation-one').at(-1).value.target_language, null)
  await f.ids.get('latex-translate-selection').dispatch('click')
  assert.equal(f.calls.filter(call => call.action === 'latex_ai_translate').at(-1).target_language, undefined)
  f.ui.dispose()
})

test('changing files cancels translation and ignores a late response', async () => {
  const late = deferred()
  const f = await fixture(action => {
    if (action === 'language_settings_get') return { models: [] }
    if (action === 'state_get') return { value: null, revision: 0 }
    if (action === 'latex_ai_translate') return late.promise
  })
  const editor = f.ids.get('latex-editor');editor.setSelectionRange(0, 4)
  const pending = f.ids.get('latex-translate-selection').dispatch('click');await tick()
  const request = f.calls.find(call => call.action === 'latex_ai_translate');assert.ok(request)
  await f.ui.testHooks.openFile('a.tex');assert.equal(request.signal.aborted, true)
  late.resolve({ answer: 'late result', model: { provider: 'host', model: 'default' }, prompt_version: 'v1' });await pending
  assert.equal(f.ids.get('latex-translation-results').hidden, true)
  assert.doesNotMatch(f.ids.get('latex-translation-results').textContent, /late result/)
  f.ui.dispose()
})

test('navigation keeps an unsaved conflict in place across file, project and close actions', async () => {
  const f = await fixture(action => action === 'latex_write' ? Promise.reject(Object.assign(new Error('changed elsewhere'), { code: 'STATE_CONFLICT', current: { revision: 'other', content: 'other' } })) : undefined)
  await f.ui.testHooks.type('my unsaved writing')
  await f.ui.testHooks.openFile('a.tex')
  await f.ui.testHooks.setProject('two')
  f.ids.get('latex-entry').value = 'draft.tex'; await f.ids.get('latex-entry').dispatch('change')
  await f.ui.testHooks.compile()
  await f.ui.close()
  assert.equal(f.ui.testHooks.state().project, 'one')
  assert.equal(f.ui.testHooks.state().file, 'main.tex')
  assert.equal(f.ids.get('latex-editor').value, 'my unsaved writing')
  assert.equal(f.ui.testHooks.state().dirty, true)
  assert.equal(f.ui.isOpen(), true)
  assert.equal(f.ids.get('latex-conflict').hidden, false)
  assert.equal(f.calls.some(call => ['latex_compile', 'latex_project_update'].includes(call.action)), false)
  f.ui.dispose()
})

test('an unsaved review draft blocks entry/project changes, compilation, close and browser unload', async () => {
  const f = await fixture(undefined, { review: true })
  f.ui.testHooks.reviewer().beginSource()
  f.ids.get('latex-review-comment').value = 'My unfinished thought'
  await f.ui.testHooks.setProject('two')
  f.ids.get('latex-entry').value = 'draft.tex'; await f.ids.get('latex-entry').dispatch('change')
  await f.ui.testHooks.compile(); await f.ui.close()
  let prevented = false
  await f.window.dispatch('beforeunload', { preventDefault() { prevented = true } })
  assert.equal(prevented, true)
  assert.equal(f.ui.testHooks.state().project, 'one')
  assert.equal(f.ui.isOpen(), true)
  assert.equal(f.ids.get('latex-entry').value, 'main.tex')
  assert.equal(f.ids.get('latex-review-comment').value, 'My unfinished thought')
  assert.equal(f.calls.some(call => ['latex_compile', 'latex_project_update'].includes(call.action)), false)
  await f.ids.get('latex-review-cancel').dispatch('click')
  assert.equal(f.ui.testHooks.reviewer().hasDraft(), false)
  f.ui.dispose()
})

test('engine choice is saved and shared by manual and automatic compilation', async () => {
  let preferences = { latex_engine: 'xelatex', latex_auto_compile: true }, fail = false
  const f = await fixture((action, args) => {
    if (action === 'settings_get') return { value: preferences, revision: '1' }
    if (action === 'settings_update') { preferences = { ...preferences, ...args.patch }; return { value: preferences, revision: '2' } }
    if (action === 'latex_compile') return { ok: !fail, engine: args.engine, duration_ms: 1, errors: [], warnings: [], log_tail: 'synthetic log', exit_code: fail ? 1 : 0, pdf_path: 'main.pdf', pages: 4 }
  })
  for (const engine of ['xelatex', 'pdflatex', 'lualatex']) {
    f.ids.get('latex-setting-engine').value = engine
    await f.ids.get('latex-setting-engine').dispatch('change'); await tick()
    await f.ui.testHooks.compile('manual'); await f.ui.testHooks.compile('auto')
    assert.deepEqual(f.calls.filter(call => call.action === 'latex_compile').slice(-2).map(call => call.engine), [engine, engine])
  }
  assert.equal(preferences.latex_engine, 'lualatex')
  fail = true
  await f.ui.testHooks.compile('auto')
  assert.match(f.ids.get('latex-auto-state').textContent, /暂停/)
  assert.equal(f.ids.get('latex-diagnostics-toggle').getAttribute('aria-expanded'), 'true')
  assert.match(f.ids.get('latex-errors').textContent, /synthetic log/)
  f.ui.dispose()
})

test('the toolbar switch shares the saved auto-compile setting and cancels a queued compile', async () => {
  let preferences = { latex_auto_compile: false }, revision = 1
  const f = await fixture((action, args) => {
    if (action === 'settings_get') return { value: preferences, revision: String(revision) }
    if (action === 'settings_update') {
      assert.equal(args.expected_revision, String(revision))
      preferences = { ...preferences, ...args.patch }
      return { value: preferences, revision: String(++revision) }
    }
  })
  const toggle = f.ids.get('latex-auto-state'), setting = f.ids.get('latex-setting-auto')
  assert.equal(toggle.getAttribute('role'), 'switch')
  assert.equal(toggle.getAttribute('aria-checked'), 'false')
  await toggle.dispatch('click'); await tick()
  assert.equal(toggle.getAttribute('aria-checked'), 'true')
  assert.equal(setting.checked, true)
  assert.equal(preferences.latex_auto_compile, true)
  const scheduled = [...f.timers.values()].find(timer => timer.ms === 2500)
  assert.ok(scheduled)
  await toggle.dispatch('click'); await tick()
  assert.equal(toggle.getAttribute('aria-checked'), 'false')
  assert.equal(setting.checked, false)
  assert.equal(preferences.latex_auto_compile, false)
  assert.equal([...f.timers.values()].some(timer => timer.ms === 2500), false)
  scheduled.fn(); await tick()
  assert.equal(f.calls.some(call => call.action === 'latex_compile'), false)
  f.ui.dispose()
})

test('successful compilation reports verification separately and clears an old SyncTeX failure after recovery', async () => {
  let builds = 0
  const f = await fixture((action, args) => {
    if (action === 'latex_compile') {
      builds++
      return { ok: true, engine: args.engine, duration_ms: 1, pdf_path: 'main.pdf', pages: 4, warnings: [] }
    }
    if (action === 'latex_pdf_pages') return {
      version: `pdf-${builds}`, page_count: 4, pages: Array.from({ length: 4 }, () => ({ width: 600, height: 800 })),
      build: builds < 2 ? { verified: false, reason: '本次编译没有生成新的 SyncTeX 数据' } : { verified: true, reason: 'SyncTeX 已核验；双击正文定位源码' },
    }
  })
  const diagnostics = f.ids.get('latex-diagnostics-toggle'), status = f.ids.get('latex-status')
  await f.ui.testHooks.compile()
  assert.match(diagnostics.textContent, /编译成功 · SyncTeX 待核验/)
  assert.match(status.textContent, /没有生成新的 SyncTeX 数据/)
  await f.ui.testHooks.compile()
  assert.equal(diagnostics.textContent, '编译成功')
  assert.match(status.textContent, /编译完成/)
  assert.match(f.ids.get('latex-sync-hint').textContent, /SyncTeX 已核验/)
  f.ui.dispose()
})

test('settings changes serialize and keep the newest choice until all writes complete', async () => {
  const firstWrite = deferred(); let revision = 1
  let preferences = { latex_engine: 'xelatex', latex_auto_compile: true }
  let updates = 0
  const f = await fixture((action, args) => {
    if (action === 'settings_get') return { value: { ...preferences }, revision: String(revision) }
    if (action === 'settings_update') {
      assert.equal(args.expected_revision, String(revision))
      updates++
      if (updates === 1) return firstWrite.promise
      preferences = { ...preferences, ...args.patch }; revision++
      return { value: { ...preferences }, revision: String(revision) }
    }
    if (action === 'latex_compile') return { ok: false, engine: args.engine, duration_ms: 1, errors: [], warnings: [], exit_code: 1 }
  })
  f.ids.get('latex-setting-auto').checked = false
  await f.ids.get('latex-setting-auto').dispatch('change')
  f.ids.get('latex-setting-engine').value = 'pdflatex'
  await f.ids.get('latex-setting-engine').dispatch('change')
  await tick()
  assert.equal(updates, 1, 'the second write must wait for the first')
  assert.equal(f.ids.get('latex-setting-engine').value, 'pdflatex')
  const compile = f.ui.testHooks.compile()
  preferences = { ...preferences, latex_auto_compile: false }; revision++
  firstWrite.resolve({ value: { ...preferences }, revision: String(revision) })
  await compile
  assert.equal(updates, 2)
  assert.equal(preferences.latex_auto_compile, false)
  assert.equal(preferences.latex_engine, 'pdflatex')
  assert.equal(f.calls.find(call => call.action === 'latex_compile').engine, 'pdflatex')
  f.ui.dispose()
})

test('compile waits for an engine selection queued during another settings save', async () => {
  const firstWrite = deferred(), secondWrite = deferred(); let revision = 1, count = 0
  let preferences = { latex_engine: 'xelatex', latex_auto_compile: true }
  const f = await fixture((action, args) => {
    if (action === 'settings_get') return { value: { ...preferences }, revision: String(revision) }
    if (action === 'settings_update') {
      count++
      return count === 1 ? firstWrite.promise : secondWrite.promise
    }
    if (action === 'latex_compile') return { ok: false, engine: args.engine, duration_ms: 1, errors: [], warnings: [], exit_code: 1 }
  })
  f.ids.get('latex-setting-auto').checked = false
  await f.ids.get('latex-setting-auto').dispatch('change'); await tick()
  const compile = f.ui.testHooks.compile()
  f.ids.get('latex-setting-engine').value = 'pdflatex'
  await f.ids.get('latex-setting-engine').dispatch('change')
  preferences.latex_auto_compile = false; revision++
  firstWrite.resolve({ value: { ...preferences }, revision: String(revision) })
  await tick()
  assert.equal(count, 2)
  assert.equal(f.calls.some(call => call.action === 'latex_compile'), false)
  preferences.latex_engine = 'pdflatex'; revision++
  secondWrite.resolve({ value: { ...preferences }, revision: String(revision) })
  await compile
  assert.equal(f.calls.find(call => call.action === 'latex_compile').engine, 'pdflatex')
  f.ui.dispose()
})

test('external settings conflict rebases the chosen engine and preserves other fields', async () => {
  let revision = 1, first = true
  let preferences = { latex_engine: 'xelatex', latex_auto_compile: true }
  const f = await fixture((action, args) => {
    if (action === 'settings_get') return { value: { ...preferences }, revision: String(revision) }
    if (action === 'settings_update') {
      if (first) { first = false; revision++; preferences.latex_auto_compile = false; return Promise.reject(Object.assign(new Error('external change'), { code: 'STATE_CONFLICT' })) }
      assert.equal(args.expected_revision, String(revision))
      preferences = { ...preferences, ...args.patch }; revision++
      return { value: { ...preferences }, revision: String(revision) }
    }
    if (action === 'latex_compile') return { ok: false, engine: args.engine, duration_ms: 1, errors: [], warnings: [], exit_code: 1 }
  })
  f.ids.get('latex-setting-engine').value = 'lualatex'
  await f.ids.get('latex-setting-engine').dispatch('change')
  await f.ui.testHooks.compile()
  assert.equal(preferences.latex_engine, 'lualatex')
  assert.equal(preferences.latex_auto_compile, false)
  assert.equal(f.ids.get('latex-setting-auto').checked, false)
  assert.equal(f.calls.find(call => call.action === 'latex_compile').engine, 'lualatex')
  f.ui.dispose()
})

test('a failed engine save preserves the choice and requires retry before compiling', async () => {
  let fail = true, revision = 1
  let preferences = { latex_engine: 'xelatex' }
  const f = await fixture((action, args) => {
    if (action === 'settings_get') return { value: { ...preferences }, revision: String(revision) }
    if (action === 'settings_update') {
      if (fail) return Promise.reject(new Error('synthetic failure'))
      preferences = { ...preferences, ...args.patch }; revision++
      return { value: { ...preferences }, revision: String(revision) }
    }
    if (action === 'latex_compile') return { ok: false, engine: args.engine, duration_ms: 1, errors: [], warnings: [], exit_code: 1 }
  })
  f.ids.get('latex-setting-engine').value = 'pdflatex'
  await f.ids.get('latex-setting-engine').dispatch('change')
  await f.ui.testHooks.compile()
  assert.equal(f.ids.get('latex-setting-engine').value, 'pdflatex')
  assert.equal(f.ids.get('latex-settings-retry').hidden, false)
  assert.equal(f.calls.some(call => call.action === 'latex_compile'), false)
  fail = false
  await f.ids.get('latex-settings-retry').dispatch('click')
  await f.ui.testHooks.compile()
  assert.equal(f.ids.get('latex-settings-retry').hidden, true)
  assert.equal(f.calls.find(call => call.action === 'latex_compile').engine, 'pdflatex')
  f.ui.dispose()
})

test('retry reloads the settings revision after the service was initially unavailable', async () => {
  let reads = 0, saved = false
  const f = await fixture((action, args) => {
    if (action === 'settings_get') {
      if (++reads <= 2) return Promise.reject(new Error('settings offline'))
      return { value: { latex_engine: 'xelatex', latex_auto_compile: false }, revision: 'recovered' }
    }
    if (action === 'settings_update') {
      assert.equal(args.expected_revision, 'recovered')
      saved = true
      return { value: { latex_engine: args.patch.latex_engine, latex_auto_compile: false }, revision: 'saved' }
    }
    if (action === 'latex_compile') return { ok: false, engine: args.engine, duration_ms: 1, errors: [], warnings: [], exit_code: 1 }
  })
  f.ids.get('latex-setting-engine').value = 'lualatex'
  await f.ids.get('latex-setting-engine').dispatch('change')
  await f.ui.testHooks.compile()
  assert.equal(saved, false)
  assert.equal(f.ids.get('latex-setting-engine').value, 'lualatex')
  assert.equal(f.ids.get('latex-settings-retry').hidden, false)
  await f.ids.get('latex-settings-retry').dispatch('click')
  await f.ui.testHooks.compile()
  assert.equal(saved, true)
  assert.equal(f.calls.find(call => call.action === 'latex_compile').engine, 'lualatex')
  f.ui.dispose()
})

test('diagnostics only link project files and preserve a conflicting draft when navigating', async () => {
  const f = await fixture(action => {
    if (action === 'latex_compile') return { ok: false, engine: 'xelatex', duration_ms: 1, errors: ['./a.tex:2: broken', '../outside.tex:1: unsafe', '! unknown'], warnings: [], log_tail: 'synthetic log', exit_code: 1 }
    if (action === 'latex_write') return Promise.reject(Object.assign(new Error('changed elsewhere'), { code: 'STATE_CONFLICT', current: { revision: 'other', content: 'other' } }))
  })
  await f.ui.testHooks.compile()
  const diagnostics = f.ids.get('latex-errors')
  const links = diagnostics.querySelectorAll('.latex-diagnostic-position')
  assert.ok(links.length >= 1)
  const projectLink = links.find(link => /a\.tex:2/.test(link.textContent))
  assert.ok(projectLink, 'project .tex error exposes a position button')
  assert.ok(!links.some(link => /outside\.tex/.test(link.textContent)), 'paths escaping the project are never linked directly')
  assert.match(diagnostics.textContent, /outside.tex/)
  await f.ui.testHooks.type('my unsaved writing')
  await projectLink.dispatch('click'); await tick(); await tick()
  assert.equal(f.ui.testHooks.state().file, 'main.tex')
  assert.equal(f.ids.get('latex-editor').value, 'my unsaved writing')
  assert.equal(f.ids.get('latex-conflict').hidden, false)
  f.ui.dispose()
})

test('late file reads cannot replace a newer selected file even if transport ignores abort', async () => {
  const a = deferred(), b = deferred()
  const f = await fixture((action, args) => action === 'latex_read' && args.path !== 'main.tex' ? (args.path === 'a.tex' ? a.promise : b.promise) : undefined)
  const first = f.ui.testHooks.openFile('a.tex'); await tick()
  const second = f.ui.testHooks.openFile('b.tex'); await tick()
  b.resolve({ path: 'b.tex', content: 'B', revision: 'b', bytes: 1, lines: 1 }); await second
  a.resolve({ path: 'a.tex', content: 'A', revision: 'a', bytes: 1, lines: 1 }); await first
  assert.equal(f.ids.get('latex-editor').value, 'B')
  assert.equal(f.ui.testHooks.state().file, 'b.tex')
  assert.equal(f.calls.find(call => call.path === 'a.tex').signal.aborted, true)
  f.ui.dispose()
})

test('returning to the current file cancels an in-flight switch to another file', async () => {
  const late = deferred()
  const f = await fixture((action, args) => action === 'latex_read' && args.path === 'a.tex' ? late.promise : undefined)
  const opening = f.ui.testHooks.openFile('a.tex'); await tick()
  assert.equal(f.ids.get('latex-editor').disabled, true)
  await f.ui.testHooks.openFile('main.tex')
  late.resolve({ path: 'a.tex', content: 'late A', revision: 'a', bytes: 6, lines: 1 }); await opening
  assert.equal(f.ui.testHooks.state().file, 'main.tex')
  assert.equal(f.ids.get('latex-editor').disabled, false)
  assert.notEqual(f.ids.get('latex-editor').value, 'late A')
  f.ui.dispose()
})

test('DPR and zoom increase requested density; latest page wins and failed page can retry', async () => {
  const late = deferred(); let fail = true
  const f = await fixture((action, args) => {
    if (action !== 'latex_pdf_page') return undefined
    if (args.page === 2) return late.promise
    if (args.page === 4 && fail) return Promise.reject(new Error('synthetic render failure'))
  })
  const fitScale = f.calls.find(call => call.action === 'latex_pdf_page').scale
  f.ids.get('latex-zoom').value = '2'; await f.ids.get('latex-zoom').dispatch('change'); await tick()
  assert.ok(f.calls.filter(call => call.action === 'latex_pdf_page').at(-1).scale >= fitScale * 1.9)
  const first = f.ui.testHooks.renderPage(2); await tick()
  await f.ui.testHooks.renderPage(3)
  late.resolve(image); await first
  assert.ok(f.ids.get('latex-preview').querySelectorAll('img').some(img => img.dataset.page === '3'))
  await f.ui.testHooks.renderPage(4)
  assert.match(f.ids.get('latex-render-state').textContent, /失败/)
  fail = false; await f.ui.testHooks.renderPage(4)
  assert.ok(f.ids.get('latex-preview').querySelectorAll('img').some(img => img.dataset.page === '4'))
  f.ui.dispose(); assert.equal(f.revoked.length, f.urls.length)
})

test('scrolling moves through PDF pages with a bounded viewport-aware window', async () => {
  const f = await fixture(action => action === 'latex_pdf_pages' ? { page_count: 20, version: 'pdf-v1', pages: Array.from({ length: 20 }, () => ({ width: 600, height: 800 })) } : undefined)
  const preview = f.ids.get('latex-preview')
  preview.scrollTop = 5200
  await preview.dispatch('scroll'); await tick(); await tick()
  const activePage = f.ui.testHooks.state().page
  const pages = preview.querySelectorAll('img').map(img => Number(img.dataset.page))
  assert.ok(pages.includes(activePage), 'active page is rendered')
  assert.ok(preview.querySelectorAll('.latex-page-stage').length <= 10, 'mounted window stays within 10-row single-page budget')
  assert.ok(pages.length >= 3, 'neighboring pages stay mounted in the window')
  f.ui.dispose()
})

test('top-level PDF display settings fit spreads, navigate by rows, and reuse rasters in dark mode', async () => {
  const f = await fixture(action => {
    if (action === 'latex_pdf_pages') return { page_count: 5, version: 'pdf-v1', pages: [600, 900, 800, 800, 800].map(height => ({ width: 600, height })) }
    if (action === 'latex_synctex_edit') return { path: 'main.tex', line: 2 }
  })
  const preview = f.ids.get('latex-preview'), spread = f.ids.get('latex-pdf-spread'), dark = f.ids.get('latex-pdf-dark')
  const zoom = f.ids.get('latex-zoom'), next = f.ids.get('latex-page-next'), prev = f.ids.get('latex-page-prev')
  assert.equal(zoom.parentElement, spread.parentElement)
  assert.equal(dark.parentElement.parentElement.getAttribute('aria-label'), 'LaTeX 工作台工具栏')
  const pages = () => preview.querySelectorAll('.latex-page-row').map(row => row.children.map(stage => Number(stage.dataset.page)))
  await f.ui.testHooks.renderPage(2)
  await spread.dispatch('click'); await tick()
  assert.equal(f.ui.testHooks.state().page, 2)
  assert.equal(spread.getAttribute('aria-pressed'), 'true')
  assert.equal(prev.disabled, true)
  assert.match(f.ids.get('latex-sync-hint').textContent, /^第 1–2 \/ 5 页/)
  assert.ok(pages().some(r => r[0] === 1 && r[1] === 2) && pages().some(r => r[0] === 3 && r[1] === 4), 'active spread and surrounding spreads are mounted')
  const [row] = preview.querySelectorAll('.latex-page-row')
  assert.equal(row.style.width, '576px')
  assert.equal(row.children[1].style.width, '280px')
  const currentImg = row.children[1].querySelector('img')
  const renders = f.calls.filter(call => call.action === 'latex_pdf_page').length
  await dark.dispatch('click')
  assert.equal(dark.getAttribute('aria-pressed'), 'true')
  assert.ok(preview.classList.contains('latex-dark-pdf'))
  assert.equal(row.children[1].querySelector('img'), currentImg)
  assert.equal(f.calls.filter(call => call.action === 'latex_pdf_page').length, renders)
  await next.dispatch('click'); await tick()
  assert.equal(f.ui.testHooks.state().page, 3)
  assert.equal(preview.scrollTop, 436, 'the tallest page determines the spread height')
  await next.dispatch('click'); await tick()
  assert.ok(pages().some(r => r[0] === 3 && r[1] === 4) && pages().every(r => r.length <= 2))
  assert.equal(next.disabled, true)
  await prev.dispatch('click'); await tick()
  await f.ui.testHooks.renderPage(4)
  preview.clientWidth = 720
  await f.window.dispatch('resize')
  const resize = [...f.timers.values()].find(timer => timer.ms === 180)
  resize.fn(); await tick()
  assert.equal(f.ui.testHooks.state().page, 4)
  assert.equal(preview.scrollTop, 526, 'resizing preserves the current spread')
  zoom.value = '2'; await zoom.dispatch('change'); await tick()
  assert.equal(preview.scrollLeft, 696, 'jumping to a magnified right page reveals its column')
  zoom.value = '1'; await zoom.dispatch('change'); await tick()
  assert.equal(preview.querySelector('.latex-page-row').style.width, '696px')
  const rightStage = preview.querySelectorAll('.latex-page-stage').find(stage => stage.dataset.page === '4')
  await rightStage.dispatch('dblclick', { clientX: 50, clientY: 60 })
  assert.ok(f.calls.some(call => call.action === 'latex_synctex_edit' && call.page === 4))
  await spread.dispatch('click'); await tick()
  assert.equal(f.ui.testHooks.state().page, 4)
  assert.ok(pages().every(row => row.length === 1))
  f.ui.dispose()
})

test('the approaching page preloads before it enters and keeps visible raster nodes', async () => {
  const f = await fixture()
  await tick(); await tick()
  const preview = f.ids.get('latex-preview')
  const second = preview.querySelectorAll('.latex-page-stage').find(stage => stage.dataset.page === '2')
  const image = second.querySelector('img')
  assert.ok(image)
  preview.scrollTop = 1153
  await preview.dispatch('scroll'); await tick(); await tick()
  assert.equal(f.ui.testHooks.state().page, 2, 'the fourth page loads while page two is still active')
  assert.ok(f.calls.some(call => call.action === 'latex_pdf_page' && call.page === 4))
  assert.equal(preview.querySelectorAll('.latex-page-stage').find(stage => stage.dataset.page === '2'), second)
  assert.equal(second.querySelector('img'), image)
  assert.ok(preview.querySelectorAll('img').length <= 10)
  assert.match(f.ids.get('latex-sync-hint').textContent, /^第 2 \/ 4 页 · /)
  f.ui.dispose()
})

test('scrolling into an in-flight prefetched page does not cancel or repeat its request', async () => {
  const next = deferred()
  const f = await fixture((action, args) => action === 'latex_pdf_page' && args.page === 2 ? next.promise : undefined)
  const request = f.calls.find(call => call.action === 'latex_pdf_page' && call.page === 2)
  assert.ok(request, 'the next page starts alongside the initial page')
  f.ids.get('latex-preview').scrollTop = 650
  await f.ids.get('latex-preview').dispatch('scroll')
  assert.equal(f.ui.testHooks.state().page, 2)
  assert.equal(request.signal.aborted, false)
  assert.equal(f.calls.filter(call => call.action === 'latex_pdf_page' && call.page === 2).length, 1)
  next.resolve(image); await tick(); await tick()
  assert.ok(f.ids.get('latex-preview').querySelectorAll('img').some(img => img.dataset.page === '2'))
  f.ui.dispose()
})

test('an over-budget prefetched raster mounts at the first visible gap while the previous page is still active', async () => {
  const next = deferred(), large = { ...image, pixel_width: 2800, pixel_height: 3720 }
  const f = await fixture((action, args) => {
    if (action !== 'latex_pdf_page') return undefined
    if (args.page === 1) return large
    if (args.page === 2) return next.promise
  })
  const preview = f.ids.get('latex-preview')
  const stage = number => preview.querySelectorAll('.latex-page-stage').find(item => Number(item.dataset.page) === number)
  const outgoing = stage(1).querySelector('img')
  next.resolve(large); await tick()
  assert.equal(stage(2).dataset.renderState, 'prefetched')
  assert.equal(stage(2).querySelector('img'), null, 'the offscreen page avoids the decoded-memory budget')

  // Page one ends at 768 px, plus 12 px of preview padding. The viewport
  // bottom crosses that edge while the 35% active-page marker is still on page one.
  preview.scrollTop = 179; await preview.dispatch('scroll')
  assert.equal(stage(2).querySelector('img'), null)
  preview.scrollTop = 181; await preview.dispatch('scroll'); await tick()
  assert.equal(f.ui.testHooks.state().page, 1)
  assert.equal(stage(1).querySelector('img'), outgoing)
  assert.ok(stage(2).querySelector('img'), 'the raster appears at the gap')
  assert.equal(f.calls.filter(call => call.action === 'latex_pdf_page' && call.page === 2).length, 1)
  assert.ok(preview.querySelectorAll('img').length <= 3)
  f.ui.dispose()
  assert.equal(f.revoked.length, f.urls.length)
})

test('turning a page keeps the visible and pending stages across a PDF render window change', async () => {
  const next = deferred()
  const f = await fixture((action, args) => action === 'latex_pdf_page' && args.page === 2 ? next.promise : undefined)
  const preview = f.ids.get('latex-preview')
  const stage = number => preview.querySelectorAll('.latex-page-stage').find(item => Number(item.dataset.page) === number)
  const firstImage = stage(1).querySelector('img'), pending = stage(2)
  const request = f.calls.find(call => call.action === 'latex_pdf_page' && call.page === 2)
  preview.scrollTop = 760
  await preview.dispatch('scroll')
  assert.equal(f.ui.testHooks.state().page, 2)
  assert.equal(stage(1).querySelector('img'), firstImage, 'the last visible part of page one stays drawn')
  const firstStage = stage(1)
  preview.scrollTop = 781
  await preview.dispatch('scroll'); await tick()
  assert.equal(stage(1), firstStage, 'page one stays mounted across a nearby window change instead of being dropped')
  assert.equal(stage(1).querySelector('img'), firstImage, 'its decoded image element is reused without re-rendering')
  assert.equal(stage(2), pending)
  assert.equal(request.signal.aborted, false)
  assert.equal(f.calls.filter(call => call.action === 'latex_pdf_page' && call.page === 2).length, 1)
  assert.ok(f.calls.some(call => call.action === 'latex_pdf_page' && call.page === 4))
  next.resolve(image); await tick()
  assert.ok(pending.querySelector('img'))
  assert.equal(preview.getAttribute('aria-busy'), 'false')
  assert.equal(f.ids.get('latex-render-state').textContent, '1200 × 1600')
  f.ui.dispose()
})

test('scrolling back preloads the preceding PDF page before it reenters the viewport', async () => {
  const f = await fixture(action => action === 'latex_pdf_pages' ? { page_count: 6, version: 'pdf-v1', pages: Array.from({ length: 6 }, () => ({ width: 600, height: 800 })) } : undefined)
  const preview = f.ids.get('latex-preview')
  await f.ui.testHooks.renderPage(3); await tick()
  const page2Initial = preview.querySelectorAll('img').find(item => item.dataset.page === '2') || null
  preview.scrollTop = 1700; await preview.dispatch('scroll'); await tick()
  preview.scrollTop = 1572; await preview.dispatch('scroll'); await tick()
  assert.equal(f.ui.testHooks.state().page, 3)
  const preceding = preview.querySelectorAll('img').find(item => item.dataset.page === '2')
  assert.ok(preceding, 'page two is available before its bottom reenters')
  if (page2Initial) assert.equal(preceding, page2Initial, 'preceding page image node was not recreated')
  preview.scrollTop = 1500; await preview.dispatch('scroll'); await tick()
  assert.ok(preview.querySelectorAll('img').includes(preceding))
  f.ui.dispose()
})

test('select-mode PDF text exposes one-click highlighting while historical pages stay read-only', async () => {
  const layout = { page_count: 2, version: 'pdf-v1', build: { pdf_version: 'synthetic-sha' }, pages: [{ width: 600, height: 800 }, { width: 600, height: 800 }] };
  const f = await fixture((action, args) => {
    if (action === 'latex_pdf_pages' || action === 'latex_version_pdf_pages') return layout;
    if (action === 'latex_pdf_page' || action === 'latex_version_pdf_page') return { ...image, ...args, words: [[10, 20, 50, 35, 'Synthetic']] };
    if (action === 'latex_review_put') return { saved: true };
    if (action === 'latex_synctex_edit') return { path: 'main.tex', line: 1 };
    if (action === 'latex_version_get') return { version: { id: args.version_id, project_id: 'one' } };
  }, { review: true });
  const readerSource = await readFile(new URL('../web/pdf-reader.js', import.meta.url), 'utf8');
  vm.runInNewContext(readerSource, { window: f.window });
  const preview = f.ids.get('latex-preview');
  async function selectWord(stage = preview) {
    const layer = stage.querySelector('.latex-text-layer'), word = layer.querySelector('.latex-pdf-word').firstChild;
    const rect = { left: 10, right: 50, top: 15, bottom: 28, width: 40, height: 13 };
    f.document.createRange = () => ({ selectNodeContents() {}, toString: () => 'Synthetic', getBoundingClientRect: () => rect });
    const range = {
      startContainer: word, endContainer: word, startOffset: 0, endOffset: 9,
      intersectsNode: node => node === word, compareBoundaryPoints: () => 0,
      getBoundingClientRect: () => rect, cloneRange() { return { ...this }; },
    };
    const selection = { rangeCount: 1, isCollapsed: false, getRangeAt: () => range, removeAllRanges() { this.rangeCount = 0; this.isCollapsed = true; } };
    f.window.getSelection = () => selection;
    await layer.dispatch('pointerdown', { button: 0 });
    await layer.dispatch('pointerup', { button: 0 });
    for (const [id, timer] of f.timers) if (timer.ms === 0) { f.timers.delete(id); timer.fn(); }
    return selection;
  }
  const selection = await selectWord();
  const highlight = preview.querySelector('.latex-selection-highlight');
  assert.equal(highlight.hidden, false);
  assert.equal(f.calls.some(call => call.action === 'latex_review_put'), false);
  await highlight.dispatch('click'); await tick();
  const [saved] = f.calls.filter(call => call.action === 'latex_review_put');
  assert.equal(saved.type, 'highlight');
  assert.deepEqual(JSON.parse(JSON.stringify(saved.anchor)), { kind: 'pdf', page: 1, pdf_version: 'synthetic-sha', rects: [[10, 20, 50, 35]], text: 'Synthetic' });
  assert.equal(highlight.hidden, true);
  assert.equal(selection.isCollapsed, true);
  assert.equal(f.ids.get('latex-tool-select').getAttribute('aria-pressed'), 'true');

  const nextSelection = await selectWord();
  assert.equal(highlight.hidden, false);
  nextSelection.removeAllRanges();
  await f.document.dispatch('selectionchange');
  assert.equal(highlight.hidden, true);

  await selectWord();
  await preview.querySelector('.latex-page-stage').dispatch('dblclick', { clientX: 20, clientY: 20 });
  assert.equal(highlight.hidden, true);
  assert.ok(f.calls.some(call => call.action === 'latex_synctex_edit' && call.page === 1));

  await f.ids.get('latex-pdf-spread').dispatch('click'); await tick();
  const rightStage = preview.querySelectorAll('.latex-page-stage').find(stage => stage.dataset.page === '2');
  await selectWord(rightStage);
  await highlight.dispatch('click'); await tick();
  assert.deepEqual(f.calls.filter(call => call.action === 'latex_review_put').map(call => call.anchor.page), [1, 2]);

  assert.equal(await f.ui.showVersion('synthetic-version'), true);
  await selectWord();
  assert.equal(preview.querySelector('.latex-selection-highlight'), null);
  await highlight.dispatch('click');
  assert.equal(f.calls.filter(call => call.action === 'latex_review_put').length, 2);
  f.ui.dispose();
});

test('a confirmed PDF annotation patches only its overlay without reloading raster or selection layers', async () => {
  let annotations = []
  const anchor = { kind: 'pdf', page: 1, pdf_version: 'synthetic-sha', rects: [[10, 20, 50, 35]], text: 'synthetic selection' }
  const f = await fixture((action, args) => {
    if (action === 'latex_pdf_pages') return { page_count: 4, version: 'pdf-v1', build: { pdf_version: 'synthetic-sha', reason: 'SyncTeX 已核验' }, pages: Array.from({ length: 4 }, () => ({ width: 600, height: 800 })) }
    if (action === 'latex_review_list') return { annotations }
    if (action === 'latex_review_put') {
      annotations = [{ id: `pdf:synthetic-sha:${args.request_id}`, type: args.type, text: anchor.text, comment: '', status: 'open', anchor, version: 'saved-native' }]
      return { saved: true, pdf_version: 'synthetic-sha' }
    }
  }, { review: true })
  await tick(); await tick()
  const preview = f.ids.get('latex-preview')
  preview.scrollTop = 120
  const stage = preview.querySelectorAll('.latex-page-stage').find(stage => stage.dataset.page === '1')
  const image = stage.querySelector('img'), layer = stage.querySelector('.latex-text-layer')
  const rasterCalls = f.calls.filter(call => call.action === 'latex_pdf_page').length
  const urls = f.urls.length
  f.ui.testHooks.reviewer().beginPdf(anchor, 'highlight')
  await f.ui.testHooks.reviewer().testHooks.saveDraft()
  assert.equal(f.calls.filter(call => call.action === 'latex_pdf_page').length, rasterCalls)
  assert.equal(f.urls.length, urls)
  assert.equal(preview.scrollTop, 120)
  assert.equal(stage.querySelector('img'), image)
  assert.equal(stage.querySelector('.latex-text-layer'), layer)
  assert.equal(stage.querySelectorAll('.latex-saved-mark').length, 1)
  assert.equal(f.ui.testHooks.reviewer().hasDraft(), false)
  f.ui.dispose()
})

test('automatic matches project current PDF marks across pages while preserving the saved annotation anchor', async () => {
  const original = { kind: 'pdf', page: 4, pdf_version: 'old-sha', rects: [[1, 1, 12, 15]] }
  const anchors = [1, 2].map(page => ({ kind: 'pdf', page, pdf_version: 'current-sha', rects: [[20, 30, 120, 45]], text: 'Synthetic current quotation' }))
  const note = { id: 'pdf:old-sha:synthetic', type: 'highlight', text: 'Synthetic original quotation', comment: 'preserved', status: 'open', stale: true, version: 'saved-version', anchor: original,
    relocation: { status: 'matched', method: 'normalized', score: 1, anchor: anchors[0], anchors } }
  const f = await fixture(action => {
    if (action === 'latex_pdf_pages') return { page_count: 4, version: 'pdf-v1', build: { pdf_version: 'current-sha' }, pages: Array.from({ length: 4 }, () => ({ width: 600, height: 800, rotation: 90 })) }
    if (action === 'latex_review_list') return { annotations: [note] }
  }, { review: true })
  await tick(); await tick(); await f.ui.testHooks.reviewer().refresh()
  const stages = f.ids.get('latex-preview').querySelectorAll('.latex-page-stage')
  for (const page of [1, 2]) {
    const stage = stages.find(value => value.dataset.page === String(page)), marks = stage.querySelectorAll('.latex-saved-mark')
    assert.equal(marks.length, 1); assert.match(marks[0].style.outline, /dashed/)
    assert.equal(marks[0].style.left, `${20 / 600 * 100}%`)
  }
  assert.equal(f.ui.testHooks.reviewer().annotations()[0].anchor, original)
  assert.equal(f.calls.some(call => call.action === 'latex_review_put'), false)
  f.ui.dispose()
})

test('display-coordinate PDF anchors can flash on rotated pages while unconverted SyncTeX coordinates remain guarded', async () => {
  const snippet = source.slice(source.indexOf('    async function highlightPdf('), source.indexOf('    async function jumpToPdf('))
  const markers = [], messages = [], stage = { querySelector: () => null, append: value => markers.push(value) }
  const img = { parentElement: stage, decode: async () => {}, getBoundingClientRect: () => ({ width: 300, height: 400 }) }
  const context = vm.createContext({ pageGeometry: [{ width: 600, height: 800, rotation: 90 }], preview: { querySelector: () => img }, say: message => messages.push(message),
    make: () => ({ style: {}, scrollIntoView() {}, remove() {} }), clearTimeout() {}, setTimeout: () => 1, syncFlash: null })
  vm.runInContext(snippet, context)
  const target = { page: 1, h: 20, v: 50, W: 40, H: 20 }
  await context.highlightPdf(target); assert.equal(markers.length, 0); assert.equal(messages.length, 1)
  await context.highlightPdf({ ...target, displayCoordinates: true })
  assert.equal(markers.length, 1); assert.equal(markers[0].style.left, '10px'); assert.equal(markers[0].style.top, '15px')
})

test('historical PDF preview isolates page requests and disables editing until current PDF returns', async () => {
  const f = await fixture((action, args) => {
    if (action === 'latex_version_get') return { version: { id: args.version_id, project_id: 'one' } }
    if (action === 'latex_version_pdf_pages') return { version: 'historical', page_count: 2, pages: [{ width: 600, height: 800 }, { width: 600, height: 800 }] }
    if (action === 'latex_version_pdf_page') return image
  })
  assert.equal(await f.ui.showVersion('v1', 'review-sha'), true)
  assert.equal(f.ui.testHooks.state().pdfSource.kind, 'version')
  assert.equal(f.ids.get('latex-tool-highlight').disabled, true)
  assert.equal(f.ids.get('latex-synctex-forward').disabled, true)
  assert.equal(f.calls.find(call => call.action === 'latex_version_pdf_page').review_pdf_version, 'review-sha')
  assert.equal(await f.ui.showCurrentPdf(), true)
  assert.equal(f.ui.testHooks.state().pdfSource.kind, 'current')
  assert.equal(f.ids.get('latex-tool-highlight').disabled, false)
  assert.equal(f.ids.get('latex-synctex-forward').disabled, false)
  f.ui.dispose()
})

test('a delayed historical version cannot replace a newer requested version', async () => {
  const old = deferred()
  const f = await fixture((action, args) => {
    if (action === 'latex_version_get') return args.version_id === 'old' ? old.promise : { version: { id: args.version_id, project_id: 'one' } }
    if (action === 'latex_version_pdf_pages') return { version: 'historical', page_count: 1, pages: [{ width: 600, height: 800 }] }
    if (action === 'latex_version_pdf_page') return image
  })
  const first = f.ui.showVersion('old'); await tick()
  assert.equal(await f.ui.showVersion('new'), true)
  old.resolve({ version: { id: 'old', project_id: 'one' } }); assert.equal(await first, false)
  assert.equal(f.ui.testHooks.state().pdfSource.versionId, 'new')
  f.ui.dispose()
})

test('a late historical page cannot overwrite the current PDF after returning', async () => {
  const late = deferred()
  const f = await fixture((action, args) => {
    if (action === 'latex_version_get') return { version: { id: args.version_id, project_id: 'one' } }
    if (action === 'latex_version_pdf_pages') return { version: 'historical', page_count: 1, pages: [{ width: 600, height: 800 }] }
    if (action === 'latex_version_pdf_page') return late.promise
  })
  const opening = f.ui.showVersion('old'); await tick(); await tick()
  assert.equal(await f.ui.showCurrentPdf(), true)
  late.resolve(image); assert.equal(await opening, false)
  assert.equal(f.ui.testHooks.state().pdfSource.kind, 'current')
  assert.ok(f.ids.get('latex-preview').querySelectorAll('img').some(img => img.dataset.page === '1'))
  f.ui.dispose()
})

test('media switches discard stale results, expose unsupported types and retry failures', async () => {
  const late = deferred()
  const f = await fixture((action, args) => {
    if (action !== 'latex_media_preview') return undefined
    if (args.path === 'media/late.svg') return late.promise
    if (args.path === 'media/unknown.bin') return { supported: false, bytes: 42, reason: 'unsupported type' }
    if (args.path === 'media/bad.svg') return Promise.reject(new Error('unsafe SVG'))
  })
  const first = f.ui.testHooks.openMedia('media/late.svg'); await tick()
  await f.ui.testHooks.openMedia('media/next.png')
  late.resolve(image); await first
  assert.equal(f.ids.get('latex-media-path').textContent, 'media/next.png')
  assert.equal(f.ids.get('latex-media-preview').querySelector('img').alt, 'media/next.png')
  await f.ui.testHooks.openMedia('media/unknown.bin')
  assert.match(f.ids.get('latex-media-preview').textContent, /unsupported/)
  await f.ui.testHooks.openMedia('media/bad.svg')
  assert.match(f.ids.get('latex-media-info').textContent, /失败/)
  f.ui.dispose()
})

test('navigation and focus modes preserve split and reveal a selected source or media', async () => {
  const f = await fixture((action, args) => action === 'settings_update'
    ? { value: { latex_auto_compile: false, ...args.patch }, revision: '2' }
    : undefined)
  const nav = f.ids.get('latex-navigator'), toggle = f.ids.get('latex-nav-toggle')
  const view = f.ids.get('latex-view')
  const surface = view.querySelector('.latex-editor-surface')
  const source = f.ids.get('latex-current-file').parentElement
  const preview = f.ids.get('latex-pane-pdf').parentElement
  const splitter = f.ids.get('latex-splitter')
  assert.equal(nav.parentElement, view)
  assert.equal(surface.parentElement, view)
  assert.equal(surface.querySelector('.latex-topbar').parentElement, surface)
  assert.equal(surface.querySelector('.latex-footer').parentElement, surface)

  await splitter.dispatch('keydown', { key: 'ArrowRight' })
  const split = f.ui.testHooks.state().split
  await toggle.dispatch('click')
  assert.equal(nav.hidden, true)
  assert.equal(toggle.getAttribute('aria-expanded'), 'false')
  assert.equal(view.classList.contains('latex-nav-collapsed'), true)
  await toggle.dispatch('click')
  assert.equal(nav.hidden, false)
  assert.equal(toggle.getAttribute('aria-expanded'), 'true')
  assert.equal(view.classList.contains('latex-nav-collapsed'), false)

  await f.ids.get('latex-layout-source').dispatch('click')
  assert.equal(source.hidden, false)
  assert.equal(preview.hidden, true)
  assert.equal(splitter.hidden, true)
  assert.equal(f.ids.get('latex-layout-source').getAttribute('aria-pressed'), 'true')
  await f.ui.testHooks.openMedia('media/picture.png')
  assert.equal(preview.hidden, false)
  assert.equal(f.ids.get('latex-layout-split').getAttribute('aria-pressed'), 'true')
  await f.ids.get('latex-layout-pdf').dispatch('click')
  assert.equal(source.hidden, true)
  assert.equal(preview.hidden, false)
  const sourceButton = f.ids.get('latex-outline').querySelector('button')
  await sourceButton.dispatch('click'); await tick(); await tick()
  assert.equal(source.hidden, false)
  assert.equal(f.ui.testHooks.state().file, 'a.tex')
  assert.equal(f.ui.testHooks.state().split, split)
  assert.equal(f.ids.get('latex-layout-split').getAttribute('aria-pressed'), 'true')
  f.ui.dispose()
})

test('workspace title and return action share the main toolbar and retain the project menu', async () => {
  const f = await fixture()
  const title = f.ids.get('latex-workspace-title')
  const toolbar = title.parentElement
  assert.equal(toolbar.tagName, 'HEADER')
  assert.equal(toolbar.getAttribute('aria-label'), 'LaTeX 工作台工具栏')
  assert.equal(f.ids.get('latex-back').parentElement, toolbar)
  assert.equal(f.ids.get('latex-project').parentElement, toolbar)
  assert.equal(f.ids.get('latex-menu').parentElement, toolbar.parentElement)
  await f.ids.get('latex-menu-open').dispatch('click', { stopPropagation() {} })
  assert.equal(f.ids.get('latex-menu').hidden, false)
  assert.equal(f.ids.get('latex-menu-open').getAttribute('aria-expanded'), 'true')
  await f.ids.get('latex-back').dispatch('click')
  await tick()
  assert.equal(f.ui.isOpen(), false)
  f.ui.dispose()
})

test('compile entry is selected from the project menu and the toolbar shows it once', async () => {
  const f = await fixture((action, args) => action === 'latex_project_update'
    ? { project: { id: args.id, title: args.id, main_path: args.main_path, pdf_present: false } }
    : undefined)
  const entry = f.ids.get('latex-entry'), main = f.ids.get('latex-main')
  assert.equal(entry.parentElement.parentElement, f.ids.get('latex-menu'))
  assert.equal(entry.getAttribute('aria-label'), '编译主文件')
  assert.equal(main.textContent, '编译：main.tex')
  assert.equal(f.ids.get('latex-project').selectedOptions[0].textContent, 'one')
  entry.value = 'draft.tex'; await entry.dispatch('change')
  assert.equal(main.textContent, '编译：draft.tex')
  assert.equal(f.ids.get('latex-project').selectedOptions[0].textContent, 'one')
  assert.equal(f.ui.testHooks.state().file, 'draft.tex')
  f.ui.dispose()
})

test('writing model selection belongs to settings and remains the route for DSH questions', async () => {
  const note = savedReview()
  const f = await fixture(action => {
    if (action === 'latex_review_list') return { annotations: [note] }
    if (action === 'models') return { models: [{ provider: 'first', id: 'basic', name: 'Basic' }, { provider: 'second', id: 'chosen', name: 'Chosen' }] }
    if (action === 'latex_ai_status') return { configured: false, entries: [] }
    if (action === 'latex_ai_ask') return { answer: 'Synthetic answer', model: { provider: 'second', model: 'chosen' }, material: { truncated: false } }
  }, { review: true })
  const selector = f.ids.get('latex-ai-model'), settings = f.ids.get('latex-writing-model-settings')
  assert.equal(selector.parentElement, settings)
  assert.equal(settings.parentElement, f.ids.get('latex-menu'))
  assert.deepEqual(f.ids.get('latex-writing-panel').querySelectorAll('select').map(item => item.id), ['latex-review-filter'])
  assert.equal(f.ids.get('latex-menu-open').getAttribute('aria-label'), '设置')
  assert.equal(f.ids.get('latex-menu-open').title, '设置')
  await f.ids.get('latex-ai-open').dispatch('click'); await tick()
  selector.value = '1'
  await f.ids.get('latex-menu-open').dispatch('click'); await tick()
  await f.ids.get('latex-menu-open').dispatch('click'); await tick()
  assert.equal(selector.value, '1', 'Toggling settings must retain the original selector and its current value')
  await f.ui.testHooks.reviewer().refresh()
  assert.equal(await f.ui.testHooks.reviewer().testHooks.runNote('ask', note), true)
  const request = f.calls.find(call => call.action === 'latex_ai_ask')
  assert.equal(request.provider, 'second'); assert.equal(request.model, 'chosen')
  f.ui.dispose()
})

test('settings keeps workspace popup actions usable and dismisses them when closed', async () => {
  let closed = 0
  const f = await fixture(undefined, { onSettingsClose: () => { closed++ } })
  const menu = f.ids.get('latex-menu'), trigger = f.ids.get('latex-menu-open'), view = f.ids.get('latex-view')
  assert.equal(f.ids.get('latex-navigation-actions').parentElement, menu)
  await trigger.dispatch('click')
  await view.dispatch('click', { target: f.ids.get('latex-navigation-actions') })
  await view.dispatch('click', { target: { closest: () => ({ id: 'workspace-related' }) } })
  assert.equal(menu.hidden, false)
  assert.equal(closed, 0)
  await trigger.dispatch('click')
  assert.equal(menu.hidden, true)
  assert.equal(closed, 1)
  await trigger.dispatch('click')
  await view.dispatch('keydown', { key: 'Escape' })
  assert.equal(menu.hidden, true)
  assert.equal(closed, 2)
  f.ui.dispose()
})

test('registering a folder sends the explicitly chosen nested main file', async () => {
  const nested = { id: 'nested', title: 'Nested', root: '/synthetic/project', main_path: 'review/main.tex', pdf_present: false }
  let registered = false
  const f = await fixture((action, args) => {
    if (action === 'latex_project_create') { registered = true; return { project: nested } }
    if (action === 'latex_project_list' && registered) return { projects: [nested] }
    if (action === 'latex_ws_pick_tex') return { path: '/synthetic/project/review/main.tex' }
  })
  f.ids.get('latex-new-root').value = '/synthetic/project'
  await f.ids.get('latex-new-main-pick').dispatch('click'); await tick()
  assert.equal(f.ids.get('latex-new-main').value, '/synthetic/project/review/main.tex')
  await f.ids.get('latex-new-submit').dispatch('click')
  const call = f.calls.find(call => call.action === 'latex_project_create')
  assert.equal(call.root, '/synthetic/project'); assert.equal(call.main_path, '/synthetic/project/review/main.tex')
  assert.equal(f.ui.testHooks.state().file, 'review/main.tex')
  f.ui.dispose()
})

test('updating project location protects drafts and locks the workspace until the new root is loaded', async () => {
  const pending = deferred(); let failSave = true
  const initial = { id: 'one', title: 'one', root: '/old/project', main_path: 'main.tex', binding_generation: 0, pdf_present: true }
  const f = await fixture((action, args) => {
    if (action === 'latex_project_list') return { projects: [initial, { ...initial, id: 'two', title: 'two' }] }
    if (action === 'latex_write' && failSave) throw Error('synthetic unsaved draft')
    if (action === 'latex_project_update') return pending.promise
  })
  f.ids.get('latex-location-root').value = '/new/project'
  f.ids.get('latex-location-main').value = 'review/main.tex'
  await f.ui.testHooks.type('unsaved source')
  await f.ids.get('latex-location-save').dispatch('click')
  assert.equal(f.calls.some(call => call.action === 'latex_project_update'), false)
  assert.equal(f.ids.get('latex-editor').value, 'unsaved source')
  failSave = false
  const update = f.ids.get('latex-location-save').dispatch('click'); await tick()
  const request = f.calls.find(call => call.action === 'latex_project_update')
  assert.equal(request.root, '/new/project'); assert.equal(request.main_path, 'review/main.tex'); assert.equal(request.expected_root, '/old/project'); assert.equal(request.expected_binding_generation, 0)
  const write = f.calls.filter(call => call.action === 'latex_write').at(-1); assert.equal(write.expected_root, '/old/project'); assert.equal(write.expected_binding_generation, 0)
  await f.ids.get('latex-compile').dispatch('click'); await f.ui.testHooks.setProject('two'); await f.ui.close()
  assert.equal(f.ui.current().id, 'one'); assert.equal(f.ui.isOpen(), true)
  assert.equal(f.calls.some(call => call.action === 'latex_compile'), false)
  pending.resolve({ project: { ...initial, root: '/new/project', main_path: 'review/main.tex', binding_generation: 1, pdf_present: false } })
  await update
  assert.equal(f.ui.testHooks.state().file, 'review/main.tex')
  const read = f.calls.filter(call => call.action === 'latex_read').at(-1)
  assert.equal(read.expected_root, '/new/project'); assert.equal(read.expected_binding_generation, 1)
  assert.equal(f.ids.get('latex-location-root').value, '/new/project')
  f.ui.dispose()
})

test('a delayed main file picker cannot replace a different project location', async () => {
  const pick = deferred()
  const f = await fixture(action => action === 'latex_ws_pick_tex' ? pick.promise : undefined)
  f.ids.get('latex-location-main-pick').dispatch('click'); await tick()
  await f.ui.testHooks.setProject('two')
  pick.resolve({ path: '/old/review/main.tex' }); await tick()
  assert.equal(f.ids.get('latex-location-main').value, 'main.tex')
  f.ui.dispose()
})

test('preview actions share a toolbar and switch with the active preview', async () => {
  const f = await fixture()
  const tabs = f.ids.get('latex-tab-pdf').parentElement
  const bar = tabs.parentElement
  assert.equal(f.ids.get('latex-page-prev').parentElement.parentElement, bar)
  assert.equal(f.ids.get('latex-tool-highlight').parentElement.parentElement, bar)
  assert.equal(f.ids.get('latex-media-prev').parentElement.parentElement, bar)
  assert.equal(f.ids.get('latex-page-prev').parentElement.hidden, false)
  assert.equal(f.ids.get('latex-media-prev').parentElement.hidden, true)
  await f.ui.testHooks.openMedia('figures/diagram.png'); await tick()
  assert.equal(f.ids.get('latex-page-prev').parentElement.hidden, true)
  assert.equal(f.ids.get('latex-tool-highlight').parentElement.hidden, true)
  assert.equal(f.ids.get('latex-media-prev').parentElement.hidden, false)
  f.ui.dispose()
})

test('media preview opens the project picker and identifies the selected file', async () => {
  const first = 'figures/diagram.png', second = 'references/sample.pdf';
  const f = await fixture((action, args) => {
    if (action !== 'latex_tree') return;
    const assets = args.id === 'one' ? [first, second].map(path => ({ path, kind: 'asset', bytes: 10 })) : [];
    return { files: [{ path: 'main.tex', kind: 'text' }, ...assets] };
  });
  const navigator = f.ids.get('latex-navigator'), media = f.ids.get('latex-media');
  const [diagram, reference] = media.querySelectorAll('button');
  await f.ids.get('latex-nav-toggle').dispatch('click');
  assert.equal(navigator.hidden, true);
  await f.ui.testHooks.openMedia(first); await tick();
  assert.equal(f.ui.testHooks.state().tab, 'media');
  if (navigator.hidden) await f.ids.get('latex-nav-toggle').dispatch('click');
  assert.equal(navigator.hidden, false);
  assert.equal(f.ids.get('latex-nav-media').getAttribute('aria-selected'), 'true');
  await diagram.dispatch('click'); await tick();
  assert.equal(diagram.getAttribute('aria-current'), 'true');
  assert.equal(f.ids.get('latex-media-path').textContent, first);
  await reference.dispatch('click'); await tick();
  assert.equal(diagram.getAttribute('aria-current'), 'false');
  assert.equal(reference.getAttribute('aria-current'), 'true');
  assert.equal(f.ids.get('latex-media-preview').querySelector('img').alt, second);
  await f.ids.get('latex-nav-outline').dispatch('click');
  await f.ids.get('latex-media-pick').dispatch('click');
  assert.equal(media.hidden, false);
  await f.ui.testHooks.setProject('two');
  assert.equal(f.ids.get('latex-media-preview').querySelector('img'), null);
  assert.equal(f.ids.get('latex-media-next').disabled, true);
  f.ui.dispose();
});

test('workspace theme persists as a local preference without changing the host', async () => {
  let preferences = { latex_theme: 'system', latex_auto_compile: false }
  const f = await fixture((action, args) => {
    if (action === 'settings_get') return { value: preferences, revision: '1' }
    if (action === 'settings_update') { preferences = { ...preferences, ...args.patch }; return { value: preferences, revision: '2' } }
  })
  const theme = f.ids.get('latex-setting-theme')
  theme.value = 'midnight'; await theme.dispatch('change'); await tick()
  assert.equal(preferences.latex_theme, 'midnight')
  assert.equal(f.ids.get('latex-view').dataset.latexTheme, 'midnight')
  assert.equal(f.window.dataset.latexTheme, undefined)
  theme.value = 'parchment'; await theme.dispatch('change'); await tick()
  assert.equal(preferences.latex_theme, 'parchment')
  assert.equal(f.ids.get('latex-view').dataset.latexTheme, 'parchment')
  f.ui.dispose()
})

function sectionOutline() {
  return { events: [{ kind: 'file', path: 'main.tex', line: 1, title: 'main.tex' },
    { kind: 'file', path: 'a.tex', line: 1, title: 'a.tex' },
    ...[1, 4, 8].map(line => ({ kind: 'heading', path: 'a.tex', line, title: `Section ${line}`, level: 2 })),
    { kind: 'file', path: 'b.tex', line: 1, title: 'b.tex' }, { kind: 'heading', path: 'b.tex', line: 1, title: 'Other section', level: 2 }],
    entries: ['main.tex'], unreferenced: [], entry_scan_complete: true }
}
const sectionText = Array.from({ length: 10 }, (_, index) => `Synthetic line ${index + 1}`).join('\n')
const outlineButtons = f => f.ids.get('latex-outline').querySelectorAll('button[data-path]')
const strongOutline = f => outlineButtons(f).filter(button => button.classList.contains('active'))

test('outline distinguishes one current heading from same-file context and follows the cursor', async () => {
  const f = await fixture((action, args) => {
    if (action === 'latex_outline') return sectionOutline()
    if (action === 'latex_read') return { path: args.path, content: sectionText, revision: 'synthetic', bytes: sectionText.length, lines: 10 }
  })
  await f.ui.testHooks.gotoSource('a.tex', 4)
  assert.equal(strongOutline(f).length, 1); assert.equal(strongOutline(f)[0].dataset.line, '4')
  assert.equal(strongOutline(f)[0].getAttribute('aria-current'), 'location')
  assert.equal(outlineButtons(f).filter(button => button.classList.contains('current-file')).length, 4)
  const editor = f.ids.get('latex-editor'), offset = sectionText.split('\n').slice(0, 7).join('\n').length + 1
  editor.setSelectionRange(offset, offset); await editor.dispatch('select')
  assert.equal(strongOutline(f).length, 1); assert.equal(strongOutline(f)[0].dataset.line, '8')
  await f.ui.testHooks.loadOutline()
  assert.equal(strongOutline(f)[0].dataset.line, '8', 'navigation refresh keeps the current section')
  await f.ui.testHooks.gotoSource('b.tex', 1)
  assert.equal(strongOutline(f).length, 1); assert.equal(strongOutline(f)[0].dataset.path, 'b.tex')
  assert.ok(outlineButtons(f).filter(button => button.dataset.path === 'a.tex').every(button => !button.classList.contains('current-file')))
  f.ui.dispose()
})

test('a failed cross-file jump preserves the current heading and unsaved draft', async () => {
  const f = await fixture((action, args) => {
    if (action === 'latex_outline') return sectionOutline()
    if (action === 'latex_read') return { path: args.path, content: sectionText, revision: 'synthetic', bytes: sectionText.length, lines: 10 }
    if (action === 'latex_write') throw Object.assign(new Error('changed elsewhere'), { code: 'STATE_CONFLICT', current: { revision: 'other', content: 'external edit' } })
  })
  await f.ui.testHooks.gotoSource('a.tex', 4)
  const editor = f.ids.get('latex-editor'); editor.value += '\nMy unsaved synthetic draft'; await editor.dispatch('input')
  await f.ui.testHooks.gotoSource('b.tex', 1)
  assert.equal(f.ui.testHooks.state().file, 'a.tex'); assert.equal(strongOutline(f).length, 1)
  assert.equal(strongOutline(f)[0].dataset.path, 'a.tex'); assert.equal(strongOutline(f)[0].dataset.line, '4')
  assert.match(editor.value, /My unsaved synthetic draft$/); assert.equal(f.ui.testHooks.state().dirty, true)
  f.ui.dispose()
})

test('a late heading jump cannot steal highlight from a newer file', async () => {
  const pending = deferred()
  const f = await fixture((action, args) => {
    if (action === 'latex_outline') return sectionOutline()
    if (action === 'latex_read' && args.path === 'a.tex') return pending.promise
    if (action === 'latex_read') return { path: args.path, content: sectionText, revision: 'synthetic', bytes: sectionText.length, lines: 10 }
  })
  const earlier = f.ui.testHooks.gotoSource('a.tex', 4); await tick()
  await f.ui.testHooks.gotoSource('b.tex', 1)
  pending.resolve({ path: 'a.tex', content: sectionText, revision: 'late', bytes: sectionText.length, lines: 10 }); await earlier
  assert.equal(f.ui.testHooks.state().file, 'b.tex'); assert.equal(strongOutline(f).length, 1); assert.equal(strongOutline(f)[0].dataset.path, 'b.tex')
  f.ui.dispose()
})

test('UI accent follows DSH by default and saves presets, custom colour and reset', async () => {
  let preferences = { latex_accent: 'system', latex_auto_compile: false }, revision = 1
  const f = await fixture((action, args) => {
    if (action === 'settings_get') return { value: preferences, revision: String(revision) }
    if (action === 'settings_update') { preferences = { ...preferences, ...args.patch }; return { value: preferences, revision: String(++revision) } }
  })
  const root = f.ids.get('latex-view'), select = f.ids.get('latex-setting-accent'), colour = f.ids.get('latex-setting-accent-color')
  assert.equal(root.dataset.latexAccent, 'system'); assert.equal(select.value, 'system'); assert.equal(colour.hidden, true)
  select.value = '#4176e6'; await select.dispatch('change'); await tick()
  assert.equal(preferences.latex_accent, '#4176e6'); assert.equal(root.dataset.latexAccent, 'custom')
  select.value = 'custom'; await select.dispatch('change'); assert.equal(colour.hidden, false)
  colour.value = '#c13d82'; await colour.dispatch('change'); await tick()
  assert.equal(preferences.latex_accent, '#c13d82'); assert.equal(root.style['--latex-accent-color'], '#c13d82')
  select.value = 'system'; await select.dispatch('change'); await tick()
  assert.equal(preferences.latex_accent, 'system'); assert.equal(root.dataset.latexAccent, 'system'); assert.equal(colour.hidden, true)
  f.ui.dispose()
})

function savedReview(id = 'note-source', kind = 'source') {
  return { id, version: 'note-v1', status: 'open', text: 'Synthetic original excerpt', comment: 'Explain this saved annotation', stale: kind === 'pdf',
    anchor: kind === 'source' ? { kind, path: 'a.tex', line: 1, revision: 'revision', start: 0, end: 5, text: 'a.tex' } : { kind, page: 1, pdf_version: 'old-build', rects: [[1, 2, 10, 12]] } }
}
function reviewAiResponse(action, note) {
  const review_note = { id: note.id, version: note.version, kind: note.anchor.kind, stale: note.stale }, model = { provider: 'synthetic', model: 'small' }
  const entry = { kind: action === 'latex_ai_ask' ? 'ask' : 'proposal', created: 'synthetic-time', review_note, answer: 'Synthetic note-specific reply', summary: 'Synthetic revision', path: 'a.tex', model: 'synthetic/small' }
  if (action === 'latex_ai_ask') return { answer: entry.answer, model, material: {}, review_note, entry }
  return { changed: true, proposal: { id: 'note-proposal', path: 'a.tex', summary: entry.summary, replacements: [{ find: 'a.tex', replace: 'revised' }], model, review_note, created: entry.created }, entry }
}

test('saved note actions use their own reference and source file instead of unrelated editor selection', async () => {
  const note = savedReview()
  const f = await fixture((action) => {
    if (action === 'latex_review_list') return { annotations: [note] }
    if (action === 'latex_ai_status') return { configured: true, entries: [] }
    if (action === 'models') return [{ provider: 'synthetic', id: 'small' }]
    if (action === 'latex_ai_ask') return reviewAiResponse(action, note)
  }, { review: true })
  await tick(); f.ids.get('latex-review-filter').value = 'open'; await f.ui.testHooks.reviewer().refresh()
  const editor = f.ids.get('latex-editor'); editor.setSelectionRange(0, 4)
  assert.equal(await f.ui.testHooks.reviewer().testHooks.runNote('ask', note), true)
  const request = f.calls.find(call => call.action === 'latex_ai_ask')
  assert.equal(request.path, 'a.tex'); assert.equal(request.review_note.id, note.id); assert.equal(request.review_note.version, note.version)
  assert.equal(Object.hasOwn(request, 'selection'), false)
  assert.match(f.ids.get('latex-review-list').textContent, /Synthetic note-specific reply/)
  assert.equal(f.calls.some(call => call.action === 'latex_write'), false)
  f.ui.dispose()
})

test('an original PDF note asks directly while the current source and another note have drafts', async () => {
  const pdfNote = savedReview('note-pdf', 'pdf'), other = savedReview();
  const f = await fixture(action => {
    if (action === 'latex_review_list') return { annotations: [pdfNote, other] };
    if (action === 'latex_ai_status') return { entries: [] };
    if (action === 'latex_ai_ask') return reviewAiResponse(action, pdfNote);
  }, { review: true });
  const reviewer = f.ui.testHooks.reviewer();
  await tick();
  f.ids.get('latex-review-filter').value = 'open';
  await reviewer.refresh();
  reviewer.testHooks.edit(other);
  f.ids.get('latex-review-comment').value = 'Keep unrelated draft';
  const editor = f.ids.get('latex-editor');
  editor.value = 'An unsaved manuscript edit'; await editor.dispatch('input');
  const card = f.ids.get('latex-review-list').querySelectorAll('.latex-review-card').find(row => row.dataset.note === pdfNote.id);
  const ask = card.querySelectorAll('button').find(button => button.dataset.reviewAction === 'ask');
  assert.equal(ask.disabled, false);
  await ask.dispatch('click'); await tick();
  const request = f.calls.find(call => call.action === 'latex_ai_ask');
  assert.equal(request.review_note.id, pdfNote.id);
  assert.equal(Object.hasOwn(request, 'path'), false);
  assert.equal(f.calls.some(call => call.action === 'latex_write'), false);
  assert.equal(f.ids.get('latex-review-comment').value, 'Keep unrelated draft');
  assert.match(f.ids.get('latex-review-list').textContent, /Synthetic note-specific reply/);
  f.ui.dispose();
});

test('a historical PDF note explicitly targets current source and proposal acceptance opens the proposed file', async () => {
  const note = savedReview('note-pdf', 'pdf')
  const f = await fixture(action => {
    if (action === 'latex_review_list') return { annotations: [note] }
    if (action === 'latex_ai_status') return { configured: true, entries: [] }
    if (action === 'models') return [{ provider: 'synthetic', id: 'small' }]
    if (action === 'latex_ai_propose') return reviewAiResponse(action, note)
    if (action === 'latex_ai_accept') return { origin: 'ai:synthetic/small', written: { bytes: 20 } }
  }, { review: true })
  await tick(); f.ids.get('latex-review-filter').value = 'open'; await f.ui.testHooks.reviewer().refresh()
  assert.equal(await f.ui.testHooks.reviewer().testHooks.runNote('propose', note), true)
  const request = f.calls.find(call => call.action === 'latex_ai_propose')
  assert.equal(request.path, 'main.tex'); assert.equal(Object.hasOwn(request, 'selection'), false)
  assert.match(f.ids.get('latex-ai-proposal').textContent, /目标源码 a\.tex/)
  const list = f.ids.get('latex-review-list')
  assert.equal(list.querySelector('.latex-review-pending-proposal')?.parentElement?.dataset.note, note.id)
  assert.equal(list.querySelectorAll('.latex-review-collaboration').length, 0, 'The active proposal is displayed once')
  const filter = f.ids.get('latex-review-filter')
  filter.value = 'resolved'; await filter.dispatch('change')
  assert.equal(list.querySelector('.latex-review-pending-proposal')?.parentElement?.dataset.note, note.id, 'The reviewable proposal stays accessible when filtered')
  await f.ids.get('latex-ai-accept').dispatch('click'); await tick()
  assert.equal(f.ui.testHooks.state().file, 'a.tex')
  assert.equal(list.querySelector('.latex-review-pending-proposal'), null)
  f.ui.dispose()
})

test('an older pending proposal without an annotation remains actionable in settings only', async () => {
  const note = savedReview()
  const legacy = { ...reviewAiResponse('latex_ai_propose', note).proposal, id: 'legacy-proposal', review_note: undefined }
  const f = await fixture(action => {
    if (action === 'latex_review_list') return { annotations: [note] }
    if (action === 'latex_ai_status') return { proposal: legacy, entries: [] }
    if (action === 'models') return [{ provider: 'synthetic', id: 'small' }]
    if (action === 'project_list') return { projects: [] }
    if (action === 'latex_ai_discard') return {}
  }, { review: true })
  await f.ids.get('latex-menu-open').dispatch('click'); await tick()
  const detached = f.ids.get('latex-detached-proposal')
  assert.equal(detached.hidden, false)
  assert.equal(f.ids.get('latex-review-list').querySelector('.latex-review-pending-proposal'), null)
  assert.ok(detached.contains(f.ids.get('latex-ai-discard')))
  await f.ids.get('latex-ai-discard').dispatch('click')
  assert.equal(f.calls.find(call => call.action === 'latex_ai_discard').proposal_id, legacy.id)
  assert.equal(detached.hidden, true)
  f.ui.dispose()
})

test('late note answers cannot attach to a different writing project', async () => {
  const pending = deferred(), note = savedReview()
  const f = await fixture(action => {
    if (action === 'latex_review_list') return { annotations: [note] }
    if (action === 'latex_ai_status') return { configured: true, entries: [] }
    if (action === 'models') return [{ provider: 'synthetic', id: 'small' }]
    if (action === 'latex_ai_ask') return pending.promise
  }, { review: true })
  await tick(); f.ids.get('latex-review-filter').value = 'open'; await f.ui.testHooks.reviewer().refresh()
  const asking = f.ui.testHooks.reviewer().testHooks.runNote('ask', note); await tick()
  await f.ui.testHooks.setProject('two'); await tick()
  pending.resolve(reviewAiResponse('latex_ai_ask', note)); assert.equal(await asking, false)
  assert.doesNotMatch(f.ids.get('latex-review-list').textContent, /Synthetic note-specific reply/)
  const actions = f.ids.get('latex-review-list').querySelector('.latex-review-card-actions')
  assert.equal(actions.children[2].disabled, false)
  f.ui.dispose()
})

test('the source annotation composer saves a manual note with four actions', async () => {
  let notes = []
  const f = await fixture((action, args) => {
    if (action === 'latex_review_list') return { annotations: notes }
    if (action === 'latex_ai_status') return { configured: true, entries: [] }
    if (action === 'models') return [{ provider: 'synthetic', id: 'small' }]
    if (action === 'latex_review_put') { const note = { ...savedReview(), anchor: args.anchor, text: args.anchor.text, comment: args.comment }; notes = [note]; return { annotation: note } }
  }, { review: true })
  await tick(); f.ids.get('latex-review-filter').value = 'open'
  await f.ids.get('latex-source-note').dispatch('click')
  f.ids.get('latex-review-comment').value = 'Synthetic saved comment'
  await f.ids.get('latex-review-save').dispatch('click'); await tick()
  assert.equal(notes[0].comment, 'Synthetic saved comment'); assert.equal(notes[0].anchor.path, 'main.tex')
  assert.equal(f.ids.get('latex-review-composer').hidden, true)
  const actions = f.ids.get('latex-review-list').querySelector('.latex-review-card-actions')
  assert.deepEqual(actions.children.map(child => child.textContent), ['编辑', '解决', '问 DSH', '生成修改提案'])
  assert.equal(actions.children[2].disabled, false)
  assert.equal(f.calls.some(call => call.action === 'latex_ai_ask' || call.action === 'latex_ai_propose'), false)
  f.ui.dispose()
})

test('an older collaboration status cannot erase a newly generated note proposal or its card entry', async () => {
  const status = deferred(), note = savedReview()
  const f = await fixture(action => {
    if (action === 'latex_review_list') return { annotations: [note] }
    if (action === 'latex_ai_status') return status.promise
    if (action === 'models') return [{ provider: 'synthetic', id: 'small' }]
    if (action === 'latex_ai_propose') return reviewAiResponse(action, note)
  }, { review: true })
  f.ids.get('latex-review-filter').value = 'open'; await f.ui.testHooks.reviewer().refresh()
  assert.equal(await f.ui.testHooks.reviewer().testHooks.runNote('propose', note), true)
  status.resolve({ configured: true, proposal: null, entries: [] }); await tick()
  assert.equal(f.ui.testHooks.state().ai.proposal, 'note-proposal')
  assert.match(f.ids.get('latex-review-list').textContent, /synthetic\/small · 修改提案（待确认）/)
  f.ui.dispose()
})

const writingAnswer = (answer = 'Synthetic writing answer', retrieval) => ({ answer, model: { provider: 'synthetic', model: 'small' }, entry: { kind: 'ask', answer, retrieval } })
const requestScope = call => JSON.parse(JSON.stringify(call.retrieval))

test('public queries require explicit one-use input and never fall back to the question or selected source', async () => {
  const note = savedReview()
  const f = await fixture(action => {
    if (action === 'latex_review_list') return { annotations: [note] }
    if (action === 'latex_ai_ask') return reviewAiResponse(action, note)
  }, { review: true })
  const local = f.ids.get('latex-retrieval-project'), external = f.ids.get('latex-retrieval-public'), queries = f.ids.get('latex-retrieval-queries')
  const reviewer = f.ui.testHooks.reviewer()
  await reviewer.refresh()
  assert.equal(local.checked, true); assert.equal(external.checked, false)
  assert.equal(f.ids.get('latex-retrieval-public-options').hidden, true)
  f.ids.get('latex-editor').setSelectionRange(0, 8)
  assert.equal(await reviewer.testHooks.runNote('ask', note), true)
  let requests = f.calls.filter(call => call.action === 'latex_ai_ask')
  assert.deepEqual(requestScope(requests[0]), { project: true, public_queries: [] })
  assert.equal(requests[0].review_note.id, note.id)
  assert.equal(Object.hasOwn(requests[0], 'selection'), false)
  await f.ids.get('latex-menu-open').dispatch('click')
  assert.equal(f.ids.get('latex-menu').hidden, false)
  local.checked = false; await local.dispatch('change')
  external.checked = true; await external.dispatch('change')
  assert.equal(f.ids.get('latex-retrieval-public-options').hidden, false)
  queries.value = '  synthetic graph theory  \n\nsynthetic networks'
  assert.equal(await reviewer.testHooks.runNote('ask', note), true)
  requests = f.calls.filter(call => call.action === 'latex_ai_ask')
  assert.deepEqual(requestScope(requests[1]), { project: false, public_queries: ['synthetic graph theory', 'synthetic networks'] })
  assert.equal(requests[1].question, requests[0].question)
  assert.equal(external.checked, false); assert.equal(queries.value, '')
  assert.equal(await reviewer.testHooks.runNote('ask', note), true)
  requests = f.calls.filter(call => call.action === 'latex_ai_ask')
  assert.deepEqual(requestScope(requests[2]), { project: false, public_queries: [] })
  assert.equal(f.calls.some(call => ['state_put', 'settings_update'].includes(call.action)), false)
  f.ui.dispose()
})

test('empty or over-limit public queries block the request without silently trimming away a line', async () => {
  const note = savedReview()
  const f = await fixture(action => action === 'latex_review_list' ? { annotations: [note] } : undefined, { review: true })
  const reviewer = f.ui.testHooks.reviewer()
  await reviewer.refresh()
  const external = f.ids.get('latex-retrieval-public'), queries = f.ids.get('latex-retrieval-queries');
  external.checked = true; await external.dispatch('change')
  for (const invalid of ['', 'one\ntwo\nthree\nfour', 'x'.repeat(201), 'invalid\tterm', '???']) {
    queries.value = invalid
    assert.equal(await reviewer.testHooks.runNote('ask', note), false)
    assert.equal(queries.value, invalid)
    assert.match(f.ids.get('latex-review-message').textContent, /公开检索词/)
  }
  assert.equal(f.calls.some(call => call.action === 'latex_ai_ask'), false)
  f.ui.dispose()
})

test('annotation cards display their exact earlier answers and proposals with their recorded provenance', async () => {
  const retrieval = {
    project: true, truncated: true, rounds: 2, calls: 3, used_tools: true,
    sources: [
      { id: 'F1', kind: 'file', path: 'sections/synthetic.tex', line: 4, end_line: 7, revision: 'file-rev', evidence_level: 'project-text', text: 'source content should not render' },
      { id: 'F2', kind: 'pdf', page: 3, pdf_version: 'pdf-version', evidence_level: 'project-text' },
      { id: 'S1', kind: 'scholar', title: 'Synthetic paper', authors: ['Alice Example'], year: 2025, doi: '10.1234/synthetic', url: 'https://doi.org/10.1234/synthetic', evidence_level: 'abstract', abstract: 'abstract text should not render' },
    ],
    trace: [{ name: 'search_project', status: 'ok', round: 1, args: { query: 'trace query should not render' } }, { name: 'scholar_search', status: 'ok', round: 2 }],
    public_search: { requested: 2, attempted: 2, outcomes: [{ index: 1, status: 'ok', providers: [{ provider: 'crossref', status: 'ok', count: 1 }] }, { index: 2, status: 'unavailable', providers: [{ provider: 'arxiv', status: 'error', count: 0 }] }] },
  }
  const note = savedReview()
  const f = await fixture(action => {
    if (action === 'latex_review_list') return { annotations: [note] }
    if (action === 'latex_ai_status') return { configured: true, entries: [
      { ...writingAnswer('Evidence summary', retrieval).entry, model: 'synthetic/small', review_note: { id: note.id, version: note.version } },
      { ...writingAnswer('Unanchored legacy reply').entry, path: note.anchor.path, revision: note.anchor.revision },
    ] }
    if (action === 'models') return [{ provider: 'synthetic', id: 'small' }]
    if (action === 'latex_ai_propose') {
      const response = reviewAiResponse(action, note)
      response.proposal.retrieval = retrieval
      return response
    }
  }, { review: true })
  await f.ids.get('latex-ai-open').dispatch('click'); await tick()
  const reviewer = f.ui.testHooks.reviewer()
  f.ids.get('latex-review-filter').value = 'open'; await reviewer.refresh()
  const answer = f.ids.get('latex-review-list').querySelector('.latex-review-card')
  assert.match(answer.textContent, /用户.*synthetic\/small · 回复/)
  assert.doesNotMatch(answer.textContent, /Unanchored legacy reply/)
  assert.match(answer.textContent, /Evidence summary/)
  assert.match(answer.textContent, /\[F1\]sections\/synthetic\.tex:4–7/)
  assert.match(answer.textContent, /第 3 页.*pdf-version/)
  assert.match(answer.textContent, /Alice Example.*2025.*10\.1234\/synthetic/)
  assert.match(answer.textContent, /题录或摘要；未读取论文全文/)
  assert.match(answer.textContent, /检索不可用/); assert.match(answer.textContent, /已截断/)
  assert.doesNotMatch(answer.textContent, /should not render/)
  assert.equal(answer.querySelector('a').href, 'https://doi.org/10.1234/synthetic')
  assert.equal(await reviewer.testHooks.runNote('propose', note), true)
  assert.match(f.ids.get('latex-ai-proposal').textContent, /检索来源 · 3 条/)
  assert.deepEqual(requestScope(f.calls.find(call => call.action === 'latex_ai_propose')), { project: true, public_queries: [] })
  f.ui.dispose()
})

test('stop, project switch, workspace close and disposal abort in-flight writing calls and ignore late responses', async () => {
  let pending
  const note = savedReview()
  const f = await fixture(action => {
    if (action === 'latex_review_list') return { annotations: [note] }
    if (action === 'latex_ai_ask' || action === 'latex_ai_propose') { pending = deferred(); return pending.promise }
  }, { review: true })
  const stop = f.ids.get('latex-review-ai-stop')
  for (const [kind, leave] of [
    ['ask', () => stop.dispatch('click')],
    ['propose', () => f.ui.testHooks.setProject('two')],
    ['ask', () => f.ui.close()],
    ['ask', () => f.ui.dispose()],
  ]) {
    if (!f.ui.isOpen()) assert.equal(await f.ui.open('two'), true)
    const reviewer = f.ui.testHooks.reviewer()
    await reviewer.refresh()
    const running = reviewer.testHooks.runNote(kind, note); await tick()
    const request = f.calls.filter(call => call.action === `latex_ai_${kind}`).at(-1)
    assert.equal(stop.hidden, false); assert.equal(request.signal.aborted, false)
    await leave(); assert.equal(request.signal.aborted, true)
    pending.resolve(kind === 'propose' ? { changed: true, proposal: { id: 'late', path: 'main.tex', summary: 'Late proposal must not appear', replacements: [], model: { provider: 'synthetic', model: 'small' } } } : writingAnswer('Late result must not appear'))
    assert.equal(await running, false)
    assert.doesNotMatch(f.ids.get('latex-review-list').textContent, /Late result/)
    assert.doesNotMatch(f.ids.get('latex-ai-proposal').textContent, /Late proposal/)
    if (f.ui.isOpen()) assert.equal(stop.hidden, true)
  }
})

test('a note-specific stop aborts its request and immediately re-enables the saved annotation actions', async () => {
  const pending = deferred(), note = savedReview()
  const f = await fixture(action => {
    if (action === 'latex_review_list') return { annotations: [note] }
    if (action === 'latex_ai_ask') return pending.promise
  }, { review: true })
  f.ids.get('latex-review-filter').value = 'open'; await f.ui.testHooks.reviewer().refresh()
  const asking = f.ui.testHooks.reviewer().testHooks.runNote('ask', note); await tick()
  const stop = f.ids.get('latex-review-ai-stop'); assert.equal(stop.hidden, false)
  await stop.dispatch('click')
  const request = f.calls.find(call => call.action === 'latex_ai_ask')
  assert.equal(request.signal.aborted, true); assert.equal(stop.hidden, true)
  assert.match(f.ids.get('latex-review-message').textContent, /已停止/)
  const row = f.ids.get('latex-review-list').querySelector('.latex-review-card-actions')
  assert.equal(row.children[2].disabled, false)
  pending.reject(Error('Late transport error')); assert.equal(await asking, false)
  assert.doesNotMatch(f.ids.get('latex-review-message').textContent, /Late transport error/)
  f.ui.dispose()
})

test('toolbar font and size changes preserve unsaved source and queue only appearance settings',async()=>{
 let preferences={latex_auto_compile:false},revision=1,measures=0;
 const f=await fixture((action,args)=>{
  if(action==='settings_get')return{value:preferences,revision:String(revision)};
  if(action==='settings_update'){assert.equal(args.expected_revision,String(revision));preferences={...preferences,...args.patch};return{value:preferences,revision:String(++revision)};}
 },{sourceEditor:{requestMeasure(){measures++},setReviewMarks(){},destroy(){}}});
 const editor=f.ids.get('latex-editor'),font=f.ids.get('latex-editor-font'),size=f.ids.get('latex-editor-font-size'),root=f.ids.get('latex-view');
 editor.value='Synthetic unsaved paragraph';editor.selectionStart=5;editor.selectionEnd=9;
 font.value='serif';await font.dispatch('change');await tick();
 size.value='21';await size.dispatch('change');await tick();
 assert.equal(preferences.latex_editor_font,'serif');assert.equal(root.style['--latex-editor-font-size'],'21px');assert.match(root.style['--latex-editor-font'],/Georgia/);assert.ok(measures>0);
 assert.equal(editor.value,'Synthetic unsaved paragraph');assert.equal(editor.selectionStart,5);assert.equal(editor.selectionEnd,9);
 await f.ids.get('latex-editor-font-larger').dispatch('click');await tick();assert.equal(preferences.latex_editor_font_size,22);
 size.value='10';await size.dispatch('change');await tick();assert.equal(f.ids.get('latex-editor-font-smaller').disabled,true);
 size.value='28';await size.dispatch('change');await tick();assert.equal(f.ids.get('latex-editor-font-larger').disabled,true);
 const before=f.calls.filter(call=>call.action==='settings_update').length;size.value='500';await size.dispatch('change');await tick();assert.equal(size.value,'28');assert.equal(f.calls.filter(call=>call.action==='settings_update').length,before);
 assert.ok(!f.calls.some(call=>call.action==='latex_write'||call.action==='latex_compile'));
 assert.ok(font.parentElement.parentElement.parentElement.attributes['aria-label']==='LaTeX 工作台工具栏');
 f.ui.dispose();
});

test('preset themes and custom backgrounds are local, readable and restore without touching PDF modes',async()=>{
 let preferences={latex_auto_compile:false},revision=1;
 const f=await fixture((action,args)=>{
  if(action==='settings_get')return{value:preferences,revision:String(revision)};
  if(action==='settings_update'){preferences={...preferences,...args.patch};return{value:preferences,revision:String(++revision)};}
 });
 const root=f.ids.get('latex-view'),theme=f.ids.get('latex-setting-theme'),background=f.ids.get('latex-setting-editor-background'),reset=f.ids.get('latex-setting-background-reset');
 for(const value of ['overleaf-light','overleaf-dark','vscode-light','vscode-dark','quiet-light']){theme.value=value;await theme.dispatch('change');await tick();assert.equal(root.dataset.latexTheme,value);}
 background.value='#121212';await background.dispatch('change');await tick();assert.equal(root.dataset.latexEditorTone,'dark');assert.equal(root.style['--latex-editor-background'],'#121212');
 theme.value='vscode-light';await theme.dispatch('change');await tick();assert.equal(root.dataset.latexEditorTone,'dark','custom writing background remains explicit across theme changes');
 background.value='#eeeeee';await background.dispatch('change');await tick();assert.equal(root.dataset.latexEditorTone,'light');
 await reset.dispatch('click');await tick();assert.equal(preferences.latex_editor_background,'theme');assert.equal(root.style['--latex-editor-background'],'var(--panel)');assert.equal(root.dataset.latexEditorTone,'theme');
 const line=f.ids.get('latex-setting-editor-line-height');line.value='relaxed';await line.dispatch('change');await tick();assert.equal(root.style['--latex-editor-line-height'],'1.9');
 assert.equal(f.window.dataset.latexTheme,undefined);assert.equal(f.ids.get('latex-preview').classList.contains('latex-dark-pdf'),false);
 f.ui.dispose();
});

async function projectMemoryFixture(seed=[]){
 const {createLatexProjectMemory}=await import('../src/latex-project-memory.mjs');const records=new Map();
 const store={get:async key=>structuredClone(records.get(key)||{value:null,revision:0}),put:async(key,value,expected)=>{const previous=records.get(key)||{revision:0};if(previous.revision!==expected)throw Object.assign(Error('conflict'),{code:'STATE_CONFLICT'});const record={value:structuredClone(value),revision:expected+1};records.set(key,record);return structuredClone(record);}};
 const memory=createLatexProjectMemory({store});for(const input of seed)await memory(input);return memory;
}
const memoryActions=new Set(['latex_memory_get','latex_memory_save','latex_favorite_set']);
const savedPosition=(id='two',extra={})=>({action:'latex_memory_save',id,title:id,root:'',binding_generation:0,path:'b.tex',revision:'revision',selection_start:5,selection_end:9,line:1,column:5,scroll_top:50,pdf_page:3,zoom:1.5,layout:'source',...extra});

test('swapping source and preview preserves the draft, adjusts splitter direction, and resumes per project',async()=>{
 const memory=await projectMemoryFixture([]);
 const f=await fixture((action,args)=>memoryActions.has(action)?memory({action,...args}):action==='settings_update'?{value:{latex_auto_compile:false,...args.patch},revision:'2'}:undefined);
 const editor=f.ids.get('latex-editor');editor.value='unsaved synthetic draft';await editor.dispatch('input');
 const before=f.calls.filter(c=>c.action==='latex_write').length;
 await f.ids.get('latex-swap-panes').dispatch('click');
 assert.equal(f.ui.testHooks.state().paneOrder,'pdf-first');assert.equal(editor.value,'unsaved synthetic draft');
 assert.equal(f.ids.get('latex-swap-panes').getAttribute('aria-pressed'),'true');assert.equal(f.calls.filter(c=>c.action==='latex_write').length,before);
 const split=f.ui.testHooks.state().split;await f.ids.get('latex-splitter').dispatch('keydown',{key:'ArrowRight'});assert.equal(f.ui.testHooks.state().split,split-2);
 await f.ids.get('latex-layout-pdf').dispatch('click');await f.ids.get('latex-swap-panes').dispatch('click');assert.equal(f.ui.testHooks.state().layout,'split');assert.equal(f.ui.testHooks.state().paneOrder,'source-first');
 f.ui.testHooks.setPaneOrder('pdf-first');await f.ui.testHooks.flush();await f.ui.close();
 assert.equal((await memory({action:'latex_memory_get',id:'one'})).session.pane_order,'pdf-first');f.ui.dispose();
})

test('visual mode, format actions and resumed display use the same editor without source writes on mode changes',async()=>{
 const modes=[],formats=[],memory=await projectMemoryFixture([savedPosition('one',{path:'main.tex',pane_order:'pdf-first',editor_mode:'visual'})]);
 const enhanced={setMode:mode=>modes.push(mode),format:kind=>{formats.push(kind);return true},requestMeasure(){},destroy(){}};
 const f=await fixture((action,args)=>memoryActions.has(action)?memory({action,...args}):undefined,{sourceEditor:enhanced});
 assert.equal(f.ids.get('latex-editor-mode').value,'visual');assert.equal(f.ui.testHooks.state().paneOrder,'pdf-first');assert.equal(f.ids.get('latex-format-bar').hidden,false);
 await f.ids.get('latex-format-bold').dispatch('click');assert.deepEqual(formats,['bold']);
 const editor=f.ids.get('latex-editor'),source=editor.value,writes=f.calls.filter(c=>c.action==='latex_write').length;
 f.ids.get('latex-editor-mode').value='source';await f.ids.get('latex-editor-mode').dispatch('change');assert.equal(f.ids.get('latex-format-bar').hidden,true);assert.equal(modes.at(-1),'source');
 assert.equal(editor.value,source);assert.equal(f.calls.filter(c=>c.action==='latex_write').length,writes);
 await f.ui.close();assert.equal((await memory({action:'latex_memory_get',id:'one'})).session.editor_mode,'source');f.ui.dispose();
})

test('native fallback keeps source editing available and never advertises an unavailable visual editor',async()=>{
 const f=await fixture();assert.equal(f.ids.get('latex-editor-mode').disabled,true);f.ui.testHooks.setEditorMode('visual');assert.equal(f.ui.testHooks.state().editorMode,'source');assert.equal(f.ids.get('latex-format-bar').hidden,true);f.ui.dispose();
})

test('favorites lead the picker while reopening resumes the last project, file, cursor and PDF page',async()=>{
 const memory=await projectMemoryFixture([{action:'latex_favorite_set',id:'one',title:'one',favorite:true},savedPosition()]);
 const override=(action,args)=>memoryActions.has(action)?memory({action,...args}):undefined;
 const f=await fixture(override);await tick();
 assert.equal(f.ui.testHooks.state().project,'two');assert.equal(f.ui.testHooks.state().file,'b.tex');assert.equal(f.ui.testHooks.state().page,3);
 assert.equal(f.ids.get('latex-editor').selectionStart,5);assert.equal(f.ids.get('latex-editor').selectionEnd,9);assert.equal(f.ids.get('latex-editor').scrollTop,50);assert.equal(f.ids.get('latex-zoom').value,'1.5');
 assert.equal(f.ids.get('latex-project').children[0].label,'收藏项目');assert.equal(f.ids.get('latex-project').children[0].children[0].value,'one');
 await f.ids.get('latex-project-favorite').dispatch('click');assert.equal((await memory({action:'latex_memory_get'})).favorites.length,2);assert.equal(f.ids.get('latex-project-favorite').attributes['aria-pressed'],'true');
 const editor=f.ids.get('latex-editor');editor.selectionStart=2;editor.selectionEnd=2;editor.scrollTop=85;
 await f.ui.close();f.ui.dispose();const next=await fixture(override);
 assert.equal(next.ui.testHooks.state().file,'b.tex');assert.equal(next.ids.get('latex-editor').selectionStart,2);assert.equal(next.ids.get('latex-editor').scrollTop,85);
 assert.ok(!next.calls.some(call=>call.action==='latex_write'));next.ui.dispose();
});

test('updated source resumes by line, while a relocated project never reuses the old folder position',async()=>{
 const memory=await projectMemoryFixture([savedPosition('one',{path:'main.tex',revision:'older',line:2,column:3,selection_start:999,selection_end:999})]);
 const f=await fixture((action,args)=>memoryActions.has(action)?memory({action,...args}):undefined);
 assert.equal(f.ids.get('latex-editor').selectionStart,'main.tex\n'.length+3);f.ui.dispose();
 const rebound=await projectMemoryFixture([savedPosition('one',{root:'/old',binding_generation:0})]);
 const next=await fixture((action,args)=>{
  if(memoryActions.has(action))return rebound({action,...args});
  if(action==='latex_project_list')return{projects:[{id:'one',title:'one',root:'/new',binding_generation:1,main_path:'main.tex',pdf_present:false}]};
 });assert.equal(next.ui.testHooks.state().file,'main.tex');assert.notEqual(next.ids.get('latex-editor').selectionStart,5);next.ui.dispose();
});

test('a missing remembered file falls back to the main file without changing source or dropping favorites',async()=>{
 const memory=await projectMemoryFixture([{action:'latex_favorite_set',id:'one',title:'one',favorite:true},savedPosition('one',{path:'deleted.tex'})]);
 const f=await fixture((action,args)=>{
  if(memoryActions.has(action))return memory({action,...args});
  if(action==='latex_read'&&args.path==='deleted.tex')throw Error('synthetic missing file');
 });assert.equal(f.ui.testHooks.state().file,'main.tex');assert.equal(f.ids.get('latex-project-favorite').attributes['aria-pressed'],'true');assert.ok(!f.calls.some(call=>call.action==='latex_write'));f.ui.dispose();
});

test('a late project position cannot steal a newer selected project',async()=>{
 const memory=await projectMemoryFixture();let delay=false;const pending=deferred();
 const f=await fixture((action,args)=>{
  if(action==='latex_memory_get'&&args.id==='one'&&delay)return pending.promise;
  if(memoryActions.has(action))return memory({action,...args});
 });delay=true;const old=f.ui.testHooks.setProject('one');await tick();await f.ui.testHooks.setProject('two');pending.resolve({session:savedPosition('one')});await old;
 assert.equal(f.ui.testHooks.state().project,'two');assert.equal(f.ui.testHooks.state().file,'main.tex');f.ui.dispose();
});

test('a favorite outside the first catalog batch remains selectable and loads its current identity',async()=>{
 const memory=await projectMemoryFixture([{action:'latex_favorite_set',id:'outside',title:'Favorite outside the batch',favorite:true}]);
 const f=await fixture((action,args)=>{
  if(memoryActions.has(action))return memory({action,...args});
  if(action==='latex_project_get'&&args.id==='outside')return{project:{id:'outside',title:'Favorite outside the batch',main_path:'main.tex',pdf_present:false}};
 });
 assert.equal(f.ids.get('latex-project').children[0].children[0].value,'outside');await f.ui.testHooks.setProject('outside');
 assert.equal(f.ui.testHooks.state().project,'outside');assert.equal(f.ui.testHooks.state().file,'main.tex');f.ui.dispose();
});

test('a rejected favorite save leaves the star unchanged and never blocks closing a saved source',async()=>{
 const memory=await projectMemoryFixture();
 const f=await fixture((action,args)=>{
  if(action==='latex_favorite_set')throw Error('synthetic storage unavailable');
  if(memoryActions.has(action))return memory({action,...args});
 });await tick();await f.ids.get('latex-project-favorite').dispatch('click');
 assert.equal(f.ids.get('latex-project-favorite').attributes['aria-pressed'],'false');await f.ui.close();assert.equal(f.ui.isOpen(),false);f.ui.dispose();
});

test('editor shared memory works through the existing host state API without reloading a busy plugin',async()=>{
 const{createLatexProjectMemory}=await import('../src/latex-project-memory.mjs');const records=new Map();
 const f=await fixture((action,args)=>{
  if(action==='state_get')return records.get(args.key)||{value:null,revision:0};
  if(action==='state_put'){const current=records.get(args.key)||{revision:0};assert.equal(current.revision,args.expected_revision);const next={value:args.value,revision:current.revision+1};records.set(args.key,next);return next;}
 },{memoryFactory:createLatexProjectMemory});await tick();
 await f.ids.get('latex-project-favorite').dispatch('click');await f.ui.close();
 assert.equal(records.get('reader:latex-projects:index').value.favorites[0].id,'one');assert.equal(records.get('reader:latex-projects:session:one').value.path,'main.tex');
 assert.ok(!f.calls.some(call=>memoryActions.has(call.action)));f.ui.dispose();
});


test('bold heading extractor only matches standalone bold title lines in document body', async () => {
  const f = await fixture();
  const fn = f.window.PaperLatexWorkspace.extractBoldHeadingLines;
  const text = [
    '\\newcommand{\\x}{\\textbf{定义内不算}}',
    '\\begin{document}',
    '% \\textbf{注释不算}\\par',
    '\\noindent\\textbf{SOCH 5000 --- 作业标题}\\par',
    '正文里有 \\textbf{重点词} 但整句不是标题。',
    '\\noindent\\textbf{第一问：为什么？}',
    '\\textbf{第二问}',
    '\\end{document}',
    '\\textbf{文档后不算}',
  ].join('\n');
  const out = Array.from(fn(text), item => ({ title: item.title, line: item.line }));
  assert.deepEqual(out.map(x => x.title), ['SOCH 5000 — 作业标题', '第一问：为什么？', '第二问']);
  assert.deepEqual(out.map(x => x.line), [4, 6, 7]);
  f.ui.dispose();
});

test('chapter panel offers clickable bold-heading fallback when outline has zero section headings', async () => {
  const sourceText = [
    '\\begin{document}',
    '\\noindent\\textbf{总问题：为什么监管滞后？}\\par',
    '正文普通句子，含 \\textbf{粗体强调} 不算标题。',
    '\\noindent\\textbf{子问题一：成本}\\par',
    '\\end{document}',
  ].join('\n');
  const f = await fixture((action, args) => {
    if (action === 'latex_outline') return { events: [{ kind: 'file', path: 'main.tex', title: 'main.tex', line: 1 }], entries: ['main.tex'], unreferenced: [], entry_scan_complete: true };
    if (action === 'latex_read') return { path: args.path, content: sourceText, revision: 'rev-bold', bytes: sourceText.length, lines: sourceText.split('\n').length };
  });
  await f.ui.testHooks.loadOutline();
  await tick();
  const outline = f.ids.get('latex-outline');
  const buttons = Array.from(outline.querySelectorAll('button[data-path]'));
  const fallbackButtons = buttons.filter(b => b.dataset.navKind === 'heading');
  assert.deepEqual(fallbackButtons.map(b => b.textContent), ['总问题：为什么监管滞后？', '子问题一：成本']);
  assert.deepEqual(fallbackButtons.map(b => b.dataset.line), ['2', '4']);
  assert.match(outline.textContent, /正文未使用 \\section 标题/);
  assert.ok(f.calls.filter(call => call.action === 'latex_read').every(call => call.path === 'main.tex'), 'fallback reads only main source file');
  f.ui.dispose();
});

test('standard section headings keep normal outline without bold fallback', async () => {
  const f = await fixture();
  await f.ui.testHooks.loadOutline();
  const outline = f.ids.get('latex-outline');
  assert.equal(outline.querySelector('.latex-outline-fallback-note'), null);
  f.ui.dispose();
});

test("LaTeX menu orders folder location before main file and cleans pasted paths", async () => {
  const f = await fixture();
  const menu = f.ids.get("latex-menu");
  const order = menu.children.map(c => c.id);
  const iLoc = order.indexOf("latex-location-row"), iEntry = order.indexOf("latex-entry-row"), iAppear = order.indexOf("latex-appearance");
  assert.ok(iLoc > 0 && iLoc < iEntry && iEntry < iAppear, JSON.stringify(order.slice(0, 6)));
  const line = f.ids.get("latex-location-root").parentElement;
  assert.deepEqual(line.children.map(c => c.id), ["latex-location-root", "latex-location-pick", "latex-location-save"]);
  const clean = f.window.PaperLatexWorkspace.cleanPastedPath;
  assert.equal(clean('"E:\papers\my paper"'), 'E:\papers\my paper');
  assert.equal(clean("file:///C:/Users/me/paper%20folder"), "C:/Users/me/paper folder");
  assert.equal(clean("file:///Users/admin/tex"), "/Users/admin/tex");
  const rootInput = f.ids.get("latex-location-root");
  rootInput.value = '"E:\new-papers\review"';
  await rootInput.dispatch("change");
  assert.equal(rootInput.value, "E:\new-papers\review");
  f.ui.dispose();
});

test('tall portrait viewport mounts all visible pages and scrolls back without re-rendering or revoking cached blobs', async () => {
  const f = await fixture(action => action === 'latex_pdf_pages'
    ? { page_count: 20, version: 'pdf-v1', pages: Array.from({ length: 20 }, () => ({ width: 600, height: 800 })) } : undefined)
  const preview = f.ids.get('latex-preview')
  preview.clientHeight = 2400 // portrait monitor: many pages visible at once
  await f.ui.testHooks.renderPage(1); await tick(); await tick(); await tick()
  const topImages = preview.querySelectorAll('img')
  assert.ok(topImages.length >= 4, 'more than 3 pages visible in a tall viewport are rendered, got ' + topImages.length)
  const topPages = topImages.map(img => Number(img.dataset.page))
  assert.ok(topPages.includes(1) && topPages.includes(2) && topPages.includes(3))
  const callsAfterTop = f.calls.filter(call => call.action === 'latex_pdf_page').length
  const revokedAfterTop = f.revoked.length

  preview.scrollTop = 4600; await preview.dispatch('scroll'); await tick(); await tick(); await tick()
  preview.scrollTop = 6100; await preview.dispatch('scroll'); await tick(); await tick(); await tick()
  assert.equal(f.revoked.length, revokedAfterTop, 'scrolling down never revokes Blob URLs of pages just scrolled off the top')
  const callsAfterDown = f.calls.filter(call => call.action === 'latex_pdf_page').length
  assert.ok(callsAfterDown > callsAfterTop, 'newly visited lower pages did render during downward scroll')

  preview.scrollTop = 0; await preview.dispatch('scroll'); await tick(); await tick(); await tick()
  const backImages = preview.querySelectorAll('img')
  for (const p of topPages.slice(0, 3)) {
    assert.ok(backImages.some(img => Number(img.dataset.page) === p), 'page ' + p + ' re-mounted on return')
  }
  const callsAfterReturn = f.calls.filter(call => call.action === 'latex_pdf_page').length
  assert.equal(callsAfterReturn, callsAfterDown, 'returning to top reuses Blob cache with zero new PDF page renders')
  f.ui.dispose()
})
