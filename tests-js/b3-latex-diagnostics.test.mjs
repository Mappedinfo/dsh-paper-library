/** Batch 3 LaTeX log parser and build/diagnostics workspace state machine. */
import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'
import { webcrypto } from 'node:crypto'

const parserSource = await readFile(new URL('../web/latex-log-parser.js', import.meta.url), 'utf8')
const workspaceSource = await readFile(new URL('../web/latex-workspace.js', import.meta.url), 'utf8')

const tick = () => new Promise(done => setImmediate(done))
async function settle(rounds = 16) { for (let i = 0; i < rounds; i++) await tick() }

function loadParser() {
  const window = {}
  vm.runInNewContext(parserSource, { window })
  return window.PaperLatexLogParser
}

test('parseLog classifies fontspec multi-line, file-line-error, Windows path, 79-col wrap, warnings, overfull and dedupes passes', () => {
  const parser = loadParser()
  const wrapPrefix = `main.tex:20: Package demo Error: ${'x'.repeat(45)} supercalifragilis`
  const log = [
    wrapPrefix,
    'ticexpialidocious fails here',
    'l.20 \\x',
    '',
    'main.tex:42: Undefined control sequence.',
    'l.42 \\notacommand',
    '',
    'C:/Users/demo/project/chapters/a.tex:12: Missing $ inserted.',
    '',
    '! Package fontspec Error:',
    '(fontspec) The font "FandolSong-Regular.otf" cannot be found.',
    '...',
    'For immediate help type H <return>.',
    'l.100 \\begin{document}',
    '',
    'c:/texlive/texmf-dist/tex/latex/ctex/fontset/ctex-fontset-fandol.def:100: Package fontspec Error:',
    '(fontspec) FandolSong cannot be found in font database.',
    'l.100 \\setCJKmainfont',
    '',
    'Runaway argument?',
    '{unclosed arg',
    '! Paragraph ended before \\foo was complete.',
    'l.77 \\par',
    '',
    "LaTeX Warning: Reference 'fig:1' on page 1 undefined on input line 55.",
    'Package ctex Warning: CJK family `x' + "'" + "' selected",
    '(ctex)                is not available on input line 77.',
    'LaTeX Font Warning: Font shape `TU/unknown' + "'" + '/m/n' + "'" + ' undefined',
    'LaTeX3 Warning: Experimental hook deprecated.',
    'Overfull \\hbox (12.34pt too wide) in paragraph at lines 88--90',
    'Underfull \\vbox (badness 10000) has occurred while \\output is active at lines 91',
    '',
    '! ==> Fatal error occurred, no output PDF file produced!',
    '',
    '% --- second latexmk pass repeats identical diagnostics ---',
    'main.tex:42: Undefined control sequence.',
    'l.42 \\notacommand',
    'Overfull \\hbox (12.34pt too wide) in paragraph at lines 88--90',
  ].join('\n')

  const parsed = parser.parseLog(log, { rootDir: 'C:/Users/demo/project' })
  const counts = parser.severityCounts(parsed)
  assert.equal(parsed.summary, '! ==> Fatal error occurred, no output PDF file produced!')
  assert.ok(!parsed.errors.some(entry => entry.message.includes('Fatal error occurred')), 'summary line is excluded from errors')
  assert.equal(parsed.errors.length, 6)
  assert.equal(parsed.warnings.length, 4)
  assert.equal(parsed.typesetting.length, 2)
  assert.equal(counts.errors, 6)
  assert.equal(counts.warnings, 4)
  assert.equal(counts.typesetting, 2)
  assert.equal(parsed.entries.length, 12)

  const winEntry = parsed.errors.find(entry => entry.file?.includes('chapters/a.tex'))
  assert.ok(winEntry, 'Windows drive path is parsed with file and line')
  assert.equal(winEntry.line, 12)
  assert.match(winEntry.message, /Missing \$ inserted/)

  const fontBang = parsed.errors.find(entry => entry.line === 100 && entry.message.includes('FandolSong-Regular.otf'))
  assert.ok(fontBang, 'fontspec multi-line reason and l.100 are joined')
  assert.match(fontBang.message, /cannot be found/)
  assert.equal(fontBang.pkg, 'fontspec')
  assert.match(fontBang.raw, /l\.100/)

  const defEntry = parsed.errors.find(entry => entry.file?.endsWith('ctex-fontset-fandol.def'))
  assert.ok(defEntry && defEntry.line === 100 && defEntry.message.includes('FandolSong'))
  assert.ok(!defEntry.message.includes('(fontspec)'), 'continuation pkg prefix is stripped')

  const wrapEntry = parsed.errors.find(entry => entry.line === 20)
  assert.ok(wrapEntry.message.includes('supercalifragilisticexpialidocious'), '79-column wrapped word is rejoined')

  const runaway = parsed.errors.find(entry => entry.message.startsWith('Runaway argument?'))
  assert.ok(runaway && runaway.line === 77)

  const ctexWarn = parsed.warnings.find(entry => entry.pkg === 'ctex')
  assert.equal(ctexWarn.line, 77)
  assert.ok(!ctexWarn.message.includes('(ctex)'))
  assert.ok(parsed.warnings.some(entry => entry.line === 55 && entry.message.startsWith('LaTeX Warning:')))
  assert.ok(parsed.warnings.some(entry => entry.message.startsWith('LaTeX Font Warning:')))
  assert.ok(parsed.warnings.some(entry => entry.message.startsWith('LaTeX3 Warning:')))

  const overfull = parsed.typesetting.find(entry => entry.message.startsWith('Overfull'))
  assert.equal(overfull.line, 88)
  assert.equal(overfull.level, 'typesetting')
})

test('parseMagicProgram, detectRecoveryActions and resolveJumpTarget pure contracts', () => {
  const parser = loadParser()
  assert.equal(parser.parseMagicProgram('% !TEX program = XeLaTeX\n\\documentclass{article}'), 'xelatex')
  assert.equal(parser.parseMagicProgram('   \n% !TeX TS-program = pdflatex\n'), 'pdflatex')
  assert.equal(parser.parseMagicProgram('line1\nline2\n% !TEX program = xelatex'), null)
  assert.equal(parser.parseMagicProgram('% !TEX program = tectonic\n'), null)

  const engineLog = parser.parseLog('c:/tex/ctex.def:1: Package fontspec Error: fontspec cannot use pdftex engine\nl.10 \\x')
  const engineActions = parser.detectRecoveryActions(engineLog, { engine: 'pdflatex', projectFiles: ['main.tex'] })
  assert.ok(engineActions.some(action => action.kind === 'switch-engine-xelatex' && action.label === '切换 XeLaTeX 并重新编译'))
  assert.equal(parser.detectRecoveryActions(engineLog, { engine: 'xelatex' }).some(action => action.kind === 'switch-engine-xelatex'), false)

  const fontLog = parser.parseLog('! Package fontspec Error:\n(fontspec) The font "FandolSong-Regular.otf" cannot be found.\nl.12 \\x')
  assert.ok(parser.detectRecoveryActions(fontLog, { engine: 'xelatex' }).some(action => action.kind === 'font-help'))

  const auxLog = parser.parseLog('output.aux:3: LaTeX Error: File ended while scanning use of \\@writefile.')
  const auxActions = parser.detectRecoveryActions(auxLog, { engine: 'xelatex' })
  assert.equal(auxActions[0].kind, 'clean-rebuild')
  const scanLog = parser.parseLog('main.tex:9: LaTeX Error: File ended while scanning use of \\@writefile.')
  assert.equal(parser.detectRecoveryActions(scanLog, {})[0].kind, 'clean-rebuild')

  const cascade = parser.parseLog(Array.from({ length: 5 }, (_, i) => `main.tex:${i + 2}: Error ${i}`).join('\n'))
  assert.ok(parser.detectRecoveryActions(cascade, {}).some(action => action.kind === 'stop-on-first-error'))

  const source = '\\documentclass{ctexart}\n\\usepackage[fontset=fandol]{ctex}\n\\begin{document}\n'
  const sysJump = parser.resolveJumpTarget({ file: 'ctex-fontset-fandol.def', line: 100, pkg: 'ctex', message: 'fontspec font error' }, ['main.tex', 'sub/a.tex'], 'main.tex', { source })
  assert.deepEqual({ ...sysJump }, { kind: 'source', path: 'main.tex', line: 2, isFallback: true, systemFile: 'ctex-fontset-fandol.def' })
  const relJump = parser.resolveJumpTarget({ file: './sub\\a.tex', line: 14 }, ['main.tex', 'sub/a.tex'], 'main.tex')
  assert.equal(relJump.path, 'sub/a.tex')
  assert.equal(relJump.line, 14)
  assert.equal(relJump.isFallback, false)
  const escapeJump = parser.resolveJumpTarget({ file: '../outside.tex', line: 3 }, ['main.tex'], 'main.tex')
  assert.equal(escapeJump.path, 'main.tex')
  assert.equal(escapeJump.isFallback, true)
})

// ---- DOM stub for workspace state machine tests ----

function matchesSelector(node, selector) {
  const match = /^([a-z0-9]*)((?:\.[^.[\]]+|\[[^\]]+\])*)$/i.exec(selector)
  if (!match) return false
  if (match[1] && node.tagName !== match[1].toUpperCase()) return false
  for (const token of match[2].match(/\.[^.[\]]+|\[[^\]]+\]/g) || []) {
    if (token.startsWith('.')) {
      if (!String(node.className || '').split(/\s+/).includes(token.slice(1))) return false
      continue
    }
    const inner = token.slice(1, -1)
    const eq = inner.indexOf('=')
    const attr = eq === -1 ? inner.trim() : inner.slice(0, eq).trim()
    const dataKey = attr.startsWith('data-') ? attr.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase()) : attr
    if (eq === -1) {
      if (!(node.dataset && dataKey in node.dataset) && node.getAttribute(attr) === undefined && !node[attr]) return false
    } else {
      const expected = inner.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '')
      const actual = attr.startsWith('data-') ? node.dataset?.[dataKey] : node.getAttribute(attr)
      if (String(actual) !== expected) return false
    }
  }
  return true
}

async function workspaceFixture(compileHandler, { preferences = { latex_auto_compile: true, latex_engine: 'xelatex' }, pdfPresent = true } = {}) {
  const ids = new Map(), calls = [], timers = new Map()
  let timerSeq = 0, revisionSeq = 1

  class Element {
    constructor(tag = 'div') {
      this.tagName = tag.toUpperCase()
      this.children = []
      this.parentElement = null
      this.events = new Map()
      this.attributes = {}
      this.dataset = {}
      this.style = { setProperty(key, value) { this[key] = value } }
      this.className = ''
      this._ownText = ''
      this.value = ''
      this.checked = false
      this.hidden = false
      this.disabled = false
      this.clientWidth = 1200
      this.clientHeight = 800
      this.scrollTop = 0
      this.selectionStart = 0
      this.selectionEnd = 0
      const node = this
      this.classList = {
        add(...values) { const set = new Set(node.className.split(/\s+/).filter(Boolean)); values.forEach(v => set.add(v)); node.className = [...set].join(' ') },
        remove(...values) { const set = new Set(node.className.split(/\s+/).filter(Boolean)); values.forEach(v => set.delete(v)); node.className = [...set].join(' ') },
        toggle(value, force) { const on = force === undefined ? !node.classList.contains(value) : Boolean(force); on ? this.add(value) : this.remove(value); return on },
        contains(value) { return node.className.split(/\s+/).includes(value) },
      }
    }
    set id(value) { this._id = value; ids.set(value, this) }
    get id() { return this._id }
    set textContent(value) { this._ownText = String(value ?? ''); for (const child of this.children) child.parentElement = null; this.children = [] }
    get textContent() { return (this._ownText || '') + this.children.map(child => child.textContent).join('') }
    append(...nodes) {
      for (const node of nodes) {
        if (!node) continue
        if (node.parentElement) node.parentElement.children = node.parentElement.children.filter(child => child !== node)
        node.parentElement = this
        this.children.push(node)
      }
    }
    remove() { if (this.parentElement) { this.parentElement.children = this.parentElement.children.filter(c => c !== this); this.parentElement = null } }
    contains(target) { return this === target || this.children.some(child => child.contains(target)) }
    closest(selector) { let current = this; while (current) { if (current.tagName && matchesSelector(current, selector)) return current; current = current.parentElement } return null }
    setAttribute(key, value) { this.attributes[key] = String(value) }
    getAttribute(key) { return this.attributes[key] }
    removeAttribute(key) { delete this.attributes[key] }
    addEventListener(key, fn) { if (!this.events.has(key)) this.events.set(key, []); this.events.get(key).push(fn) }
    removeEventListener(key, fn) { const list = this.events.get(key) || []; this.events.set(key, list.filter(item => item !== fn)) }
    async dispatch(key, args = {}) {
      const ev = { type: key, target: this, currentTarget: this, defaultPrevented: false, _stopped: false, preventDefault() { this.defaultPrevented = true }, stopPropagation() { this._stopped = true }, ...args }
      let node = this
      while (node) {
        ev.currentTarget = node
        for (const fn of [...(node.events.get(key) || [])]) await fn(ev)
        if (ev._stopped) break
        node = node.parentElement
      }
      return ev
    }
    querySelectorAll(selector) { return this.children.flatMap(node => [...(matchesSelector(node, selector) ? [node] : []), ...node.querySelectorAll(selector)]) }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null }
    focus() {} blur() {} showModal() { this.open = true } close() { this.open = false }
    setSelectionRange(start, end) { this.selectionStart = start; this.selectionEnd = end }
    getBoundingClientRect() { return { left: 0, top: 0, right: this.clientWidth, bottom: this.clientHeight, width: this.clientWidth, height: this.clientHeight } }
  }

  const body = new Element('body')
  const document = new Element('document')
  body.parentElement = document
  const window = new Element('window')
  window.devicePixelRatio = 1
  window.parent = window
  window.location = { origin: 'http://synthetic.invalid' }
  window.navigator = { clipboard: { writeText: async () => {} } }
  document.body = body
  document.createElement = tag => new Element(tag)
  document.getElementById = id => ids.get(id) || null
  document.querySelector = selector => selector === 'dialog[open]' ? body.querySelectorAll('dialog').find(node => node.open) || null : document.querySelectorAll(selector)[0] || null
  const bodyQuerySelectorAll = document.querySelectorAll.bind(document)
  document.querySelectorAll = selector => bodyQuerySelectorAll(selector)

  const mainSource = '\\documentclass{ctexart}\n\\usepackage[fontset=fandol]{ctex}\n\\begin{document}\nfirst\nsecond\n\\end{document}\n'
  let prefs = { ...preferences }, rev = '1'
  const defaultApi = async (action, args) => {
    if (action === 'settings_get') return { value: { ...prefs }, revision: rev }
    if (action === 'settings_update') {
      prefs = { ...prefs, ...args.patch }; rev = String(++revisionSeq)
      return { value: { ...prefs }, revision: rev }
    }
    if (action === 'latex_memory_get' || action === 'latex_memory_save' || action === 'latex_favorite_set') return { favorites: [], recent: [] }
    if (action === 'latex_ws_status') return { root: '/synthetic', sync: {} }
    if (action === 'latex_project_list') return { projects: [{ id: 'one', title: 'Synthetic', main_path: 'main.tex', pdf_present: pdfPresent, root: '/synthetic/one' }] }
    if (action === 'latex_tree') return { root: '/synthetic/one', files: [{ path: 'main.tex', kind: 'text' }, { path: 'sub/a.tex', kind: 'text' }, { path: 'fig.png', kind: 'asset' }] }
    if (action === 'latex_outline') return { events: [], entries: ['main.tex', 'sub/a.tex'], unreferenced: [], entry_scan_complete: true }
    if (action === 'latex_read') return { path: args.path, content: args.path === 'main.tex' ? mainSource : 'sub source line1\nline2\n', revision: 'src-rev-1', bytes: mainSource.length, lines: 6 }
    if (action === 'latex_write') return { revision: `src-rev-${++revisionSeq}`, changed: true, bytes: (args.content || '').length }
    if (action === 'latex_pdf_pages') return { page_count: 2, version: `pdf-${calls.length}`, pages: [{ width: 600, height: 800 }, { width: 600, height: 800 }], build: { verified: true, reason: 'SyncTeX 已核验' } }
    if (action === 'latex_pdf_page' || action === 'latex_media_preview') return { image: 'aW1hZ2U=', width: 600, height: 800, pixel_width: 600, pixel_height: 800, page_count: 2, bytes: 5, supported: true }
    if (action === 'latex_review_list') return { annotations: [] }
    if (action === 'latex_clean') return { removed: [], removed_count: 0 }
    if (action === 'latex_ai_status') return { available: false, models: [] }
    return {}
  }
  const api = async (action, args = {}, options) => {
    calls.push({ action, ...args })
    if (action === 'latex_compile') return compileHandler(args, calls)
    return defaultApi(action, args, options)
  }

  const FixtureURL = class extends URL {
    static createObjectURL() { return 'blob:synthetic' }
    static revokeObjectURL() {}
  }
  const globals = {
    window, document, navigator: window.navigator, crypto: webcrypto, AbortController, Event, Uint8Array, Blob,
    Range: { START_TO_START: 0, END_TO_END: 2 }, atob: value => Buffer.from(value, 'base64').toString('binary'),
    URL: FixtureURL,
    setTimeout: (fn, ms) => { const id = ++timerSeq; timers.set(id, { fn, ms }); return id },
    clearTimeout: id => timers.delete(id),
    getComputedStyle: () => ({ lineHeight: '20px' }),
    console,
  }
  vm.runInNewContext(parserSource, globals)
  vm.runInNewContext(workspaceSource, globals)
  const ui = window.PaperLatexWorkspace.create({ api, getLibrary: () => '/synthetic/library' })
  ids.get('latex-view').clientWidth = 1200
  await ui.open()
  await settle()
  return { ui, ids, calls, timers, window, document, view: ids.get('latex-view') }
}

const simpleFailureLog = 'main.tex:3: Undefined control sequence.\nl.3 \\badA\n\nmain.tex:5: Missing $ inserted.\nl.5 a_1\n'

test('three-channel pdfState: built-with-errors loads partial PDF with amber pill, stale-previous-good keeps old preview, none shows first-build diagnostics', async () => {
  let mode = 'partial', pdfPagesCalls = 0
  const f = await workspaceFixture(async args => {
    if (mode === 'partial') {
      return { ok: false, exit_code: 12, pdf_updated: true, pdf_path: 'main.pdf', pages: 2, duration_ms: 50, engine: args.engine, log_excerpt: simpleFailureLog, errors: ['main.tex:3: Undefined control sequence.', 'main.tex:5: Missing $ inserted.'], warnings: [] }
    }
    if (mode === 'ok') {
      return { ok: true, exit_code: 0, pdf_updated: true, pdf_path: 'main.pdf', pages: 2, duration_ms: 20, engine: args.engine, log_excerpt: '', errors: [], warnings: [] }
    }
    if (mode === 'stale') {
      return { ok: false, exit_code: 1, pdf_updated: false, pdf_built_at: '2026-12-29T06:20:00.000Z', duration_ms: 40, engine: args.engine, log_excerpt: simpleFailureLog, errors: [], warnings: [] }
    }
    return { ok: false, exit_code: 1, pdf_updated: false, duration_ms: 10, engine: args.engine, log_excerpt: 'main.tex:1: Fatal first error', errors: ['main.tex:1: Fatal first error'], warnings: [] }
  })
  try {
    // successful compile first establishes fresh-clean and PDF preview
    f.ui.testHooks.setTab('pdf')
    mode = 'ok'
    await f.ui.testHooks.compile('manual')
    assert.equal(f.ui.testHooks.state().pdfState.status, 'fresh-clean')
    assert.ok(f.ui.testHooks.state().pageCount > 0)

    // partial PDF build -> built-with-errors + amber capsule + Logs overlay inside PDF pane
    mode = 'partial'
    await f.ui.testHooks.compile('manual')
    await settle()
    let state = f.ui.testHooks.state()
    assert.equal(state.pdfState.status, 'built-with-errors')
    assert.equal(state.build.phase, 'stopped')
    const pill = f.ids.get('latex-pdf-state-pill')
    assert.equal(pill.hidden, false)
    assert.match(pill.textContent, /含 2 个错误构建/)
    const overlay = f.ids.get('latex-errors')
    assert.equal(overlay.hidden, false)
    assert.equal(overlay.parentElement.id, 'latex-pane-pdf', 'Logs overlay lives inside PDF pane rather than adding a column')
    assert.ok(overlay.className.includes('latex-logs-overlay'))
    assert.ok(overlay.querySelectorAll('.latex-problem-card').length >= 2)

    // failure without new PDF -> stale-previous-good, keeps existing preview pages and shows last-good time
    mode = 'stale'
    const pagesBefore = state.pageCount
    await f.ui.testHooks.compile('manual')
    await settle()
    state = f.ui.testHooks.state()
    assert.equal(state.pdfState.status, 'stale-previous-good')
    assert.equal(state.pageCount, pagesBefore)
    assert.match(pill.textContent, /上次成功编译/)
    assert.match(pill.textContent, /本次未生成新 PDF/)
    assert.equal(f.ids.get('latex-synctex-stale').hidden, false)

    // no PDF at all and failure -> none, diagnostic cards open instead of a bare exit-code line
    const f2 = await workspaceFixture(async args => ({ ok: false, exit_code: 1, pdf_updated: false, duration_ms: 10, engine: args.engine, log_excerpt: simpleFailureLog, errors: [] }), { pdfPresent: false })
    try {
      await f2.ui.testHooks.compile('manual')
      await settle()
      assert.equal(f2.ui.testHooks.state().pdfState.status, 'none')
      assert.equal(f2.ids.get('latex-errors').hidden, false)
      assert.ok(f2.ids.get('latex-errors').querySelectorAll('.latex-problem-card').length >= 2)
      assert.match(f2.ids.get('latex-preview').textContent, /首次编译未生成 PDF/)
    } finally { f2.ui.dispose() }
  } finally { f.ui.dispose() }
})

test('Logs overlay shows recovery actions, cascades fold after 3 errors, typesetting folded, font-help inline actions work', async () => {
  let compileCalls = 0
  const f = await workspaceFixture(async args => {
    compileCalls += 1
    const many = Array.from({ length: 5 }, (_, i) => `main.tex:${i + 2}: Error ${i}`).join('\n')
    const log = many + '\nOverfull \\hbox (5pt too wide) in paragraph at lines 30--31\n'
    return { ok: false, exit_code: 1, pdf_updated: false, duration_ms: 5, engine: args.engine, log_excerpt: log, errors: [], warnings: [] }
  }, { preferences: { latex_auto_compile: false, latex_engine: 'pdflatex' } })
  try {
    const compileResultLog = [
      'main.tex:12: Package fontspec Error: The fontspec engine cannot use pdftex.',
      'l.12 \\fontspec',
      'c:/tex/ctex-fontset-fandol.def:100: Package fontspec Error: The font "FandolSong-Regular.otf" cannot be found.',
      'l.100 \\setCJKmainfont',
      ...Array.from({ length: 4 }, (_, i) => `main.tex:${20 + i}: Cascaded error ${i}`),
      'Overfull \\hbox (8pt too wide) in paragraph at lines 30--31',
    ].join('\n')
    f.ui.dispose()
    const f2 = await workspaceFixture(async args => ({
      ok: false, exit_code: 12, pdf_updated: false, duration_ms: 5, engine: args.engine,
      log_excerpt: compileResultLog, errors: [], warnings: ['fontspec hint'],
    }), { preferences: { latex_auto_compile: false, latex_engine: 'pdflatex' } })
    try {
      await f2.ui.testHooks.compile('manual')
      await settle()
      const overlay = f2.ids.get('latex-errors')
      const recoveryKinds = overlay.querySelectorAll('.latex-recovery-action').map(btn => btn.dataset.recoveryKind)
      assert.ok(recoveryKinds.includes('switch-engine-xelatex'), 'pdflatex fontspec error offers engine switch')
      assert.ok(recoveryKinds.includes('font-help'))
      assert.ok(recoveryKinds.includes('stop-on-first-error'))
      assert.ok(overlay.querySelector('.latex-cascade-details'), 'errors beyond first 3 are folded')
      const typesettingGroup = overlay.querySelector('.latex-typesetting-details')
      assert.ok(typesettingGroup && typesettingGroup.open === false, 'typesetting group exists and is folded by default')
      const positions = overlay.querySelectorAll('.latex-diagnostic-position')
      assert.ok(positions.length >= 5)
      assert.ok(positions.some(pos => /main\.tex:12/.test(pos.textContent)), 'position label keeps file:line text')

      // switch engine action persists engine and recompiles with xelatex
      const switchBtn = overlay.querySelector('[data-recovery-kind="switch-engine-xelatex"]')
      await switchBtn.dispatch('click')
      await waitUntil(() => f2.calls.filter(c => c.action === 'latex_compile').length >= 2)
      const compiles = f2.calls.filter(c => c.action === 'latex_compile')
      assert.equal(compiles[0].engine, 'pdflatex')
      assert.equal(compiles.at(-1).engine, 'xelatex')

      // font-help expands inline help block with locate and copy buttons (no modal)
      const fontHelpBefore = f2.ids.get('latex-font-help')
      if (fontHelpBefore.hidden) {
        await overlay.querySelector('[data-recovery-kind="font-help"]').dispatch('click')
        await settle()
      }
      const fontHelp = f2.ids.get('latex-font-help')
      assert.equal(fontHelp.hidden, false)
      assert.ok(fontHelp.querySelector('#latex-font-help-locate') || f2.ids.get('latex-font-help-locate'))
      assert.ok(f2.ids.get('latex-font-help-copy'))
    } finally { f2.ui.dispose() }
  } finally { f.ui.dispose() }
})

async function waitUntil(predicate, attempts = 60) {
  for (let i = 0; i < attempts; i++) { if (predicate()) return true; await tick() }
  return predicate()
}

test('F8 and Shift+F8 cycle problems with peek bar, only while LaTeX focused and visible and no modal open', async () => {
  const f = await workspaceFixture(async args => ({
    ok: false, exit_code: 1, pdf_updated: false, duration_ms: 5, engine: args.engine,
    log_excerpt: simpleFailureLog, errors: [], warnings: [],
  }))
  try {
    await f.ui.testHooks.compile('manual')
    await settle()
    assert.equal(f.ui.testHooks.state().problems.errors.length, 2)
    const peek = f.ids.get('latex-diagnostic-peek')
    assert.equal(peek.hidden, true)

    const pressF8 = async (shiftKey = false) => {
      const ev = await f.document.dispatch('keydown', { key: 'F8', shiftKey, target: f.ids.get('latex-editor') })
      await settle()
      return ev
    }
    const ev1 = await pressF8()
    assert.equal(ev1.defaultPrevented, true)
    assert.equal(f.ui.testHooks.state().problemCursor, 0)
    assert.equal(peek.hidden, false)
    assert.match(peek.textContent, /Undefined control sequence/)

    await pressF8()
    assert.equal(f.ui.testHooks.state().problemCursor, 1)
    await pressF8(true)
    assert.equal(f.ui.testHooks.state().problemCursor, 0)
    await pressF8(true)
    assert.equal(f.ui.testHooks.state().problemCursor, 1, 'Shift+F8 wraps backwards')

    // Esc closes peek and keeps focus behavior non-modal
    await f.document.dispatch('keydown', { key: 'Escape', target: f.ids.get('latex-editor') })
    assert.equal(peek.hidden, true)

    // hidden workspace or missing latex-focused body class -> shortcut ignored
    f.document.body.classList.remove('latex-focused')
    const ignored = await pressF8()
    assert.notEqual(ignored.defaultPrevented, true)
    f.document.body.classList.add('latex-focused')
    f.view.hidden = true
    const ignoredHidden = await pressF8()
    assert.notEqual(ignoredHidden.defaultPrevented, true)
    f.view.hidden = false

    // open modal dialog blocks F8
    const dialog = f.document.createElement('dialog')
    dialog.open = true
    f.document.body.append(dialog)
    const blocked = await pressF8()
    assert.notEqual(blocked.defaultPrevented, true)
    dialog.remove()
  } finally { f.ui.dispose() }
})

test('auto compile circuit breaker pauses after 3 consecutive failures, exposes resume button, manual success resets counter', async () => {
  let fail = true
  const f = await workspaceFixture(async args => {
    return fail
      ? { ok: false, exit_code: 1, pdf_updated: false, duration_ms: 5, engine: args.engine, log_excerpt: simpleFailureLog, errors: [] }
      : { ok: true, exit_code: 0, pdf_updated: true, pdf_path: 'main.pdf', pages: 2, duration_ms: 5, engine: args.engine, log_excerpt: '', errors: [], warnings: [] }
  })
  try {
    const toggle = f.ids.get('latex-auto-state')
    await f.ui.testHooks.compile('auto')
    assert.equal(f.ui.testHooks.state().autoCircuitOpen, false)
    assert.match(toggle.textContent, /暂停/)
    await f.ui.testHooks.compile('auto')
    assert.equal(f.ui.testHooks.state().autoCircuitOpen, false)
    await f.ui.testHooks.compile('auto')
    let state = f.ui.testHooks.state()
    assert.equal(state.autoFailCount, 3)
    assert.equal(state.autoCircuitOpen, true)
    assert.match(toggle.textContent, /自动编译已暂停（连续失败）/)
    assert.equal(toggle.getAttribute('aria-checked'), 'false')
    assert.equal(f.ids.get('latex-auto-resume').hidden, false)

    // manual click resets failure counter immediately
    await f.ui.testHooks.compile('manual')
    state = f.ui.testHooks.state()
    assert.equal(state.autoFailCount, 0)
    assert.equal(state.autoCircuitOpen, false)

    // push circuit open again and resume via the explicit resume button
    await f.ui.testHooks.compile('auto'); await f.ui.testHooks.compile('auto'); await f.ui.testHooks.compile('auto')
    assert.equal(f.ui.testHooks.state().autoCircuitOpen, true)
    await f.ids.get('latex-auto-resume').dispatch('click')
    await settle()
    state = f.ui.testHooks.state()
    assert.equal(state.autoCircuitOpen, false)
    assert.equal(state.autoFailCount, 0)
    assert.equal(state.autoPaused, false)
    assert.equal(f.ids.get('latex-auto-resume').hidden, true)

    // one clean compile also resets counter and restores auto
    await f.ui.testHooks.compile('auto'); await f.ui.testHooks.compile('auto')
    fail = false
    await f.ui.testHooks.compile('auto')
    state = f.ui.testHooks.state()
    assert.equal(state.autoFailCount, 0)
    assert.equal(state.pdfState.status, 'fresh-clean')
    assert.equal(state.lastBuildOk, true)
  } finally { f.ui.dispose() }
})

test('Focus mode class + shortcut toggle and narrow single-surface classes/segmented control', async () => {
  const f = await workspaceFixture(async args => ({ ok: false, exit_code: 1, pdf_updated: false, duration_ms: 5, engine: args.engine, log_excerpt: simpleFailureLog }))
  try {
    const focusBtn = f.ids.get('latex-focus-mode-toggle')
    await focusBtn.dispatch('click')
    assert.equal(f.view.classList.contains('latex-focus-mode'), true)
    assert.equal(focusBtn.getAttribute('aria-pressed'), 'true')

    // Ctrl+Shift+M inside editor toggles off
    const ev = await f.ids.get('latex-editor').dispatch('keydown', { key: 'M', ctrlKey: true, shiftKey: true, target: f.ids.get('latex-editor') })
    assert.equal(ev.defaultPrevented, true)
    assert.equal(f.view.classList.contains('latex-focus-mode'), false)
    // bubbled view handler must not toggle twice when marked
    assert.equal(f.ui.testHooks.state().focusMode, false)

    // Ctrl+Shift+M in normal INPUT is ignored
    const input = f.document.createElement('input')
    const inputEv = await f.document.dispatch('keydown', { key: 'm', ctrlKey: true, shiftKey: true, target: input })
    assert.notEqual(inputEv.defaultPrevented, true)
    assert.equal(f.view.classList.contains('latex-focus-mode'), false)

    // Esc exits focus mode when no other popups open
    await f.document.dispatch('keydown', { key: 'Ctrl', target: f.ids.get('latex-editor') }) // no-op sanity
    focusBtn.dispatch('click')
    await f.document.dispatch('keydown', { key: 'Escape', target: f.ids.get('latex-editor') })
    assert.equal(f.view.classList.contains('latex-focus-mode'), false)

    // narrow surface switch via ResizeObserver-free width sync hook
    f.view.clientWidth = 500
    f.ui.testHooks.syncNarrow()
    assert.equal(f.view.classList.contains('latex-narrow'), true)
    assert.equal(f.ids.get('latex-narrow-switch').tagName, 'DIV')

    await f.ids.get('latex-narrow-pdf').dispatch('click')
    assert.equal(f.ui.testHooks.state().narrowSurface, 'pdf')
    assert.equal(f.view.dataset.narrowSurface, 'pdf')
    assert.equal(f.ui.testHooks.state().tab, 'pdf')

    await f.ids.get('latex-narrow-logs').dispatch('click')
    assert.equal(f.ui.testHooks.state().narrowSurface, 'logs')
    assert.equal(f.view.dataset.narrowSurface, 'logs')
    assert.equal(f.ids.get('latex-errors').hidden, false)

    await f.ids.get('latex-narrow-source').dispatch('click')
    assert.equal(f.view.dataset.narrowSurface, 'source')

    f.view.clientWidth = 1200
    f.ui.testHooks.syncNarrow()
    assert.equal(f.view.classList.contains('latex-narrow'), false)
    assert.equal(f.view.dataset.narrowSurface, undefined)
  } finally { f.ui.dispose() }
})

test('compile options pass stop_on_first_error, clean_build and draft_mode; clean-rebuild recovery uses clean_build', async () => {
  const f = await workspaceFixture(async args => ({ ok: false, exit_code: 1, pdf_updated: false, duration_ms: 5, engine: args.engine, log_excerpt: simpleFailureLog, errors: [] }))
  try {
    const stopOpt = f.ids.get('latex-opt-stop-on-error')
    stopOpt.checked = true
    await stopOpt.dispatch('change')
    const draftOpt = f.ids.get('latex-opt-draft-mode')
    draftOpt.checked = true
    await draftOpt.dispatch('change')
    assert.equal(f.ids.get('latex-stop-mode-chip').hidden, false)

    await f.ui.testHooks.compile('manual')
    const first = f.calls.filter(c => c.action === 'latex_compile').at(-1)
    assert.equal(first.stop_on_first_error, true)
    assert.equal(first.draft_mode, true)
    assert.equal(first.clean_build, false)

    // stopModeChip switches back to continue mode
    await f.ids.get('latex-stop-mode-chip').dispatch('click')
    assert.equal(f.ids.get('latex-stop-mode-chip').hidden, true)
    assert.equal(f.ui.testHooks.state().stopOnFirstError, false)

    // menu clean button triggers clean_build true
    await f.ids.get('latex-opt-clean-build').dispatch('click')
    await settle()
    const afterClean = f.calls.filter(c => c.action === 'latex_compile').at(-1)
    assert.equal(afterClean.clean_build, true)
  } finally { f.ui.dispose() }
})

test('compile continues to work with minimal parser fallback when log parser global is absent', async () => {
  const f = await workspaceFixture(async args => ({ ok: false, exit_code: 1, pdf_updated: false, duration_ms: 5, engine: args.engine, log_excerpt: '', errors: ['./a.tex:2: broken', '../outside.tex:1: unsafe'], warnings: ['backend warning'] }))
  try {
    f.window.PaperLatexLogParser = undefined
    await f.ui.testHooks.compile('manual')
    await settle()
    assert.equal(f.ui.testHooks.state().problems.errors.length, 2)
    assert.ok(f.ids.get('latex-errors').textContent.includes('broken'))
    assert.ok(f.ids.get('latex-errors').textContent.includes('outside.tex'))
  } finally { f.ui.dispose() }
})
