import { ANNOTATION_SOURCE } from './annotation-references.mjs'
import { BOARD_SOURCE } from './board-references.mjs'
import { paperReferenceToken, PAPER_SOURCE } from './paper-references.mjs'
import { paperTabAddress, paperTabKind, paperTabId } from './paper-tabs.mjs'

export const QUICK_MODAL_ID = 'paper-library-quick-open'
const PAPER_REF_IN_TEXT = /\[\[paper-library-paper:v1:([A-Za-z0-9_-]{1,160})\]\]/g
const ANNOTATION_REF_IN_TEXT = /\[\[paper-library-ref:v1:([A-Za-z0-9_-]{1,160}):([a-f0-9]{64})\]\]/g
const BOARD_REF_IN_TEXT = /\[\[paper-library-board:v1:([A-Za-z0-9_-]{1,60}):([a-f0-9]{64})\]\]/g

export const bindingDefaults = code => ({
  'desktop:macos': { code, modifiers: ['primary', 'alt'] },
  'desktop:windows': { code, modifiers: ['primary', 'alt'] },
  'desktop:linux': { code, modifiers: ['primary', 'alt'] },
  'web:macos': { code, modifiers: ['primary', 'alt'] },
  'web:windows': { code, modifiers: ['primary', 'alt'] },
})

export function shortcutHintLabel(binding, platform = 'win') {
  const parts = binding.modifiers.map(m => m === 'primary' ? (platform === 'mac' ? '⌘' : 'Ctrl') : m === 'alt' ? (platform === 'mac' ? '⌥' : 'Alt') : m === 'shift' ? (platform === 'mac' ? '⇧' : 'Shift') : m)
  const key = binding.code.startsWith('Key') ? binding.code.slice(3) : binding.code
  return [...parts, key].join(platform === 'mac' ? '' : '+')
}

/** Register each command independently: fall back to an unbound definition when a default conflicts. */
export function registerShortcutsSafely(shortcuts, commands) {
  const disposers = []
  for (const command of commands) {
    let dispose = null
    try { dispose = shortcuts.register(command) }
    catch {
      try { dispose = shortcuts.register({ ...command, defaults: {} }) } catch { dispose = () => {} }
    }
    disposers.push(dispose)
  }
  return () => { for (const dispose of disposers.reverse()) { try { dispose() } catch { /* Idempotent cleanup. */ } } }
}

export function parseQuickQuery(query) {
  const raw = String(query || '')
  if (raw.startsWith('>')) return { mode: 'commands', query: raw.slice(1).replace(/^\s+/, '').slice(0, 300) }
  if (raw.startsWith('@')) return { mode: 'symbols', query: raw.slice(1).replace(/^\s+/, '').slice(0, 300) }
  if (raw.startsWith(':')) return { mode: 'jump', query: raw.slice(1).replace(/^\s+/, '').slice(0, 200) }
  if (raw.startsWith('?')) return { mode: 'help', query: raw.slice(1).replace(/^\s+/, '').slice(0, 100) }
  return { mode: 'mixed', query: raw.replace(/^\s+/, '').slice(0, 500) }
}

export const QUICK_HELP_ITEMS = [
  { type: 'prefix', prefix: '>', id: 'help->', label: '> 命令', detail: '只搜索工作台命令（打开 LaTeX、画板、文献库等），右侧显示快捷键' },
  { type: 'prefix', prefix: '@', id: 'help-@', label: '@ 当前文档大纲 / 符号', detail: '当前 LaTeX 章节（含加粗标题辅助导航）或 PDF 大纲，回车跳转' },
  { type: 'prefix', prefix: ':', id: 'help-:', label: ': 跳页码或源码行号', detail: '在阅读器跳 PDF 页码（如 :42），在 LaTeX 跳源码行（如 :38 或 main.tex:38）' },
  { type: 'info', id: 'help-mixed', label: '直接输入题名：搜索文献库论文与命令', detail: 'Enter 在右侧打开论文；Shift 浏览器右键可在列表内保留原生浏览器菜单' },
  { type: 'info', id: 'help-shortcuts', label: '全部快捷键查阅：按 Ctrl+/（macOS ⌘/）打开 DSH 原生快捷键参考', detail: '所有快捷键已注册到宿主，可在 DSH 设置中改绑' },
]

export function textMatchScore(candidateText, needle) {
  const text = String(candidateText || '').toLocaleLowerCase(), query = String(needle || '').trim().toLocaleLowerCase()
  if (!query) return 1
  if (text.startsWith(query)) return 100
  if (text.includes(query)) return 60
  let cursor = 0
  for (const ch of query) {
    const at = text.indexOf(ch, cursor)
    if (at < 0) return 0
    cursor = at + 1
  }
  return 20
}

function quickTranslate(t) {
  return (key, zh, params) => {
    const raw = typeof t === 'function' ? t(key, params) : undefined
    const template = !raw || raw === key ? zh : raw
    return template.replace(/\{(\w+)\}/g, (m, name) => params && Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : m)
  }
}

export function buildQuickCommands({ openTabKind, quickOpen, t }) {
  const tr = quickTranslate(t)
  const rows = [
    ['paperLibrary.openLibrary', 'KeyL', 'openLibrary', '打开文献库', 'Paper Library 文献检索', ['library', 'papers', 'paper library', '文献库', '文献'], 'paper-library'],
    ['paperLibrary.openWhiteboard', 'KeyB', 'openWhiteboard', '打开画板', '自由画布与证据关联', ['whiteboard', 'canvas', 'board', '画板', '白板'], 'paper-library-whiteboard'],
    ['paperLibrary.openLatex', 'KeyT', 'openLatex', '打开 LaTeX 工作台', '本地 LaTeX 写作与编译', ['latex', 'tex', '写作', '编译'], 'paper-library-latex'],
    ['paperLibrary.openSlides', 'KeyS', 'openSlides', '打开 Slides 工作台', 'PlainDeck 演示文稿', ['slides', 'presentation', '幻灯片', '演示文稿'], 'paper-library-slides'],
    ['paperLibrary.openLanguage', 'KeyD', 'openLanguage', '打开百科与词典', '词典、词组、百科与翻译', ['dictionary', 'encyclopedia', 'translate', '词典', '百科', '翻译'], 'paper-library-language'],
  ]
  const commands = rows.map(([id, code, key, zhLabel, zhDesc, keywords, kind]) => ({
    id,
    get label() { return tr('cmd.' + key, zhLabel) },
    get description() { return tr('cmd.' + key + 'Desc', zhDesc) },
    keywords: [...keywords, tr('cmd.' + key, zhLabel), tr('cmd.' + key + 'Desc', zhDesc)],
    hint: shortcutHintLabel(bindingDefaults(code)['web:windows']),
    run: () => openTabKind(kind),
  }))
  commands.push({
    id: 'paperLibrary.quickOpen',
    get label() { return tr('cmd.quickOpen', '快速打开文献与命令') },
    get description() { return tr('cmd.quickOpenDesc', '打开本快速选择器') },
    keywords: ['quick open', 'palette', 'command palette', '命令面板', '快速打开'],
    hint: shortcutHintLabel(bindingDefaults('KeyP')['web:windows']),
    run: () => quickOpen.open(),
  })
  return commands
}

/** Pure state machine behind the shell.overlay quick picker. */
export function createQuickOpenController({ paperReferences, commands, openPaper, bridge = null, setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = id => clearTimeout(id), t }) {
  const tr = quickTranslate(t)
  const listeners = new Set()
  let state = { open: false, query: '', items: [], activeIndex: 0, loading: false, error: '' }
  let timer = null, inflight = null, ticket = 0
  const publish = patch => {
    state = { ...state, ...patch }
    for (const listener of [...listeners]) listener()
  }
  function commandItems(query) {
    return commands.map(command => ({ command, score: Math.max(textMatchScore(command.label, query), textMatchScore(command.keywords.join(' '), query)) }))
      .filter(row => row.score > 0).sort((a, b) => b.score - a.score)
      .map(({ command }) => ({ type: 'command', id: command.id, label: command.label, detail: command.description, hint: command.hint, command }))
  }
  const helpKeys = {
      'help->': ['cmdLabel', 'cmdDetail'],
      'help-@': ['atLabel', 'atDetail'],
      'help-:': ['colonLabel', 'colonDetail'],
      'help-mixed': ['titleLabel', 'titleDetail'],
      'help-shortcuts': ['kbdLabel', 'kbdDetail'],
    }
  function helpItems(query) {
    const q = String(query || '').trim().toLocaleLowerCase()
    return QUICK_HELP_ITEMS.map(item => {
      const [lk, dk] = helpKeys[item.id] || []
      const zhLabel = item.label, zhDetail = item.detail
      const localizedLabel = lk ? tr('quick.help.' + lk, zhLabel) : zhLabel
      const localizedDetail = dk ? tr('quick.help.' + dk, zhDetail) : zhDetail
      const hay = `${localizedLabel} ${localizedDetail} ${zhLabel} ${zhDetail}`.toLocaleLowerCase()
      return { ...item, label: localizedLabel, detail: localizedDetail, _match: hay }
    }).filter(item => !q || item._match.includes(q)).map(({ _match, ...item }) => item)
  }
  async function refresh() {
    const parsed = parseQuickQuery(state.query), current = ++ticket
    inflight?.abort()
    inflight = null
    if (parsed.mode === 'commands') { publish({ items: commandItems(parsed.query), loading: false, error: '' }); return }
    if (parsed.mode === 'help') { publish({ items: helpItems(parsed.query), loading: false, error: '' }); return }
    if (parsed.mode === 'symbols') {
      publish({ items: [], loading: true, error: '' })
      try {
        const symbols = bridge?.listSymbols ? await bridge.listSymbols(parsed.query) : []
        if (current !== ticket) return
        publish({
          items: symbols.map(s => ({ type: 'symbol', id: String(s.id), symbolId: String(s.id), label: s.label, detail: s.detail || s.kind || '', hint: s.kind || '符号' })),
          loading: false, error: symbols.length ? '' : (bridge?.listSymbols ? tr('quick.noOutline', '当前工作台没有匹配的大纲项') : tr('quick.noBridge', '快速选择器桥接未就绪')), activeIndex: 0,
        })
      } catch (error) {
        if (current !== ticket) return
        publish({ items: [], loading: false, error: error instanceof Error ? error.message : String(error) })
      }
      return
    }
    if (parsed.mode === 'jump') {
      publish({ loading: true, error: '' })
      const kind = bridge?.getContextKind ? await bridge.getContextKind() : 'library'
      if (current !== ticket) return
      const raw = parsed.query.trim(), numeric = /^\d+$/.test(raw) || /^.+?:\d+$/.test(raw)
      const label = kind === 'latex' ? tr('quick.jumpLineLabel', '跳到源码第 {line} 行', { line: raw || '?' }) : tr('quick.jumpPdfLabel', '跳到 PDF 第 {page} 页', { page: raw || '?' })
      publish({
        loading: false, error: '',
        items: numeric
          ? [{ type: 'jump', id: 'jump-main', label, query: raw, detail: kind === 'latex' ? tr('quick.jumpLineDetail', '在 LaTeX 编辑器中定位并选中该行') : tr('quick.jumpPdfDetail', '在 PDF 阅读器中跳到该页'), hint: 'Enter' }]
          : [{ type: 'info', id: 'jump-hint', label: tr('quick.jumpHintLabel', '输入页码或行号后按 Enter'), detail: kind === 'latex' ? tr('quick.jumpHintLine', '示例 :38 或 :main.tex:38') : tr('quick.jumpHintPdf', '示例 :42（需先打开 PDF 阅读页或 LaTeX 源码）'), hint: '' }],
        activeIndex: 0,
      })
      return
    }
    publish({ items: commandItems(parsed.query).slice(0, 4), loading: true, error: '' })
    const controller = new AbortController()
    inflight = controller
    try {
      const papers = await paperReferences.searchPaperItems(parsed.query, 20, controller.signal)
      if (current !== ticket || controller.signal.aborted) return
      inflight = null
      const paperItems = papers.map(p => ({ type: 'paper', id: p.id, paperId: p.id, label: p.title, detail: [p.authors, p.year].filter(Boolean).join(' · '), hint: p.pdf ? 'PDF' : '题录' }))
      publish({ items: [...commandItems(parsed.query).slice(0, 3), ...paperItems], loading: false, error: '', activeIndex: 0 })
    } catch (error) {
      if (current !== ticket || controller.signal.aborted) return
      inflight = null
      publish({ loading: false, error: error instanceof Error ? error.message : String(error) })
    }
  }
  function scheduleRefresh() {
    if (timer !== null) clearTimer(timer)
    timer = setTimer(() => { timer = null; void refresh() }, 120)
  }
  function close() {
    ++ticket
    if (timer !== null) { clearTimer(timer); timer = null }
    inflight?.abort(); inflight = null
    if (state.open) publish({ open: false, loading: false, error: '' })
  }
  return {
    getSnapshot: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    open(initialQuery = '') {
      if (timer !== null) { clearTimer(timer); timer = null }
      publish({ open: true, query: initialQuery, items: commandItems('').slice(0, 3), activeIndex: 0, loading: true, error: '' })
      void refresh()
    },
    close,
    refreshNow() { if (state.open) void refresh() },
    setQuery(query) { publish({ query: String(query).slice(0, 500), activeIndex: 0 }); scheduleRefresh() },
    move(delta) {
      const length = state.items.length
      if (!length) return
      publish({ activeIndex: (state.activeIndex + delta + length * 2) % length })
    },
    setActive(index) { if (index >= 0 && index < state.items.length) publish({ activeIndex: index }) },
    async activate(index = state.activeIndex) {
      const item = state.items[index]
      if (!item) return false
      if (item.type === 'prefix') { this.setQuery(item.prefix); return true }
      if (item.type === 'info') return false
      if (item.type === 'jump') {
        if (!bridge?.jumpLocation) { publish({ error: tr('quick.noBridgeShort', '桥接未就绪') }); return false }
        try {
          const res = await bridge.jumpLocation(item.query)
          if (res && res.ok === false) { publish({ error: res.message || tr('quick.jumpFailed', '跳转失败') }); return false }
          close(); return true
        } catch (error) { publish({ error: error instanceof Error ? error.message : String(error) }); return false }
      }
      close()
      try {
        if (item.type === 'command') item.command.run()
        else if (item.type === 'symbol') { if (bridge?.jumpSymbol) void bridge.jumpSymbol(item).catch(() => {}) }
        else openPaper(item.paperId, item.label)
      } catch { /* Handled inside shortcut/open wrappers. */ }
      return true
    },
    dispose() { close(); listeners.clear() },
  }
}


/** Pure UserTextRule factory: finds the next canonical token at or after `from` using UTF-16 offsets. */
export function createPaperUserTextRules({ paperReferences, annotationReferences, boardReferences }) {
  const rule = (id, regex, buildData) => ({
    id, order: 20,
    match(text, from) {
      regex.lastIndex = Math.max(0, from)
      const match = regex.exec(text)
      if (!match || match[0].length === 0) return undefined
      return { id, start: match.index, end: match.index + match[0].length, data: buildData(match) }
    },
  })
  return [
    rule('paper-library-paper-ref', PAPER_REF_IN_TEXT, match => ({ kind: 'paper', paperId: match[1], ref: match[0], label: paperReferences.labelFor(match[0]) })),
    rule('paper-library-annotation-ref', ANNOTATION_REF_IN_TEXT, match => ({ kind: 'annotation', ref: match[0], label: annotationReferences.labelFor(match[0]) })),
    rule('paper-library-board-ref', BOARD_REF_IN_TEXT, match => ({ kind: 'board', ref: match[0], label: boardReferences.labelFor(match[0]) })),
  ]
}


export function toggleSidebarFullscreen(ctx) {
  const sidebar = ctx.sidebarRight
  if (!sidebar) return false
  try {
    if (sidebar.mounted && sidebar.mounted.getSnapshot() === undefined) return false
    if (sidebar.isFullscreen?.()) sidebar.exitFullscreen()
    else sidebar.enterFullscreen()
    return true
  } catch { return false }
}


/** Guard command registration so a name collision degrades to a prefixed name instead of aborting apply. */
export function registerCommandSafely(commandUi, contribution) {
  try { return commandUi.register(contribution) } catch (error) {
    try { return commandUi.register({ ...contribution, name: `paper-library-${contribution.name}` }) }
    catch { console.warn('paper-library: command not registered', contribution.name, error); return () => {} }
  }
}
