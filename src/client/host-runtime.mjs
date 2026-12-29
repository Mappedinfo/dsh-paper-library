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
  return { mode: 'mixed', query: raw.replace(/^\s+/, '').slice(0, 500) }
}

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

export function buildQuickCommands({ openTabKind, quickOpen }) {
  const rows = [
    ['paperLibrary.openLibrary', 'KeyL', '打开文献库', 'Paper Library 文献检索', ['library', 'papers', 'paper library', '文献库', '文献'], 'paper-library'],
    ['paperLibrary.openWhiteboard', 'KeyB', '打开画板', '自由画布与证据关联', ['whiteboard', 'canvas', 'board', '画板', '白板'], 'paper-library-whiteboard'],
    ['paperLibrary.openLatex', 'KeyT', '打开 LaTeX 工作台', '本地 LaTeX 写作与编译', ['latex', 'tex', '写作', '编译'], 'paper-library-latex'],
    ['paperLibrary.openSlides', 'KeyS', '打开 Slides 工作台', 'PlainDeck 演示文稿', ['slides', 'presentation', '幻灯片', '演示文稿'], 'paper-library-slides'],
    ['paperLibrary.openLanguage', 'KeyD', '打开百科与词典', '词典、词组、百科与翻译', ['dictionary', 'encyclopedia', 'translate', '词典', '百科', '翻译'], 'paper-library-language'],
  ]
  const commands = rows.map(([id, code, label, description, keywords, kind]) => ({
    id, label, description, keywords,
    hint: shortcutHintLabel(bindingDefaults(code)['web:windows']),
    run: () => openTabKind(kind),
  }))
  commands.push({ id: 'paperLibrary.quickOpen', label: '快速打开文献与命令', description: '打开本快速选择器', keywords: ['quick open', 'palette', 'command palette', '命令面板', '快速打开'], hint: shortcutHintLabel(bindingDefaults('KeyP')['web:windows']), run: () => quickOpen.open() })
  return commands
}

/** Pure state machine behind the shell.overlay quick picker. */
export function createQuickOpenController({ paperReferences, commands, openPaper, setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = id => clearTimeout(id) }) {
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
  async function refresh() {
    const parsed = parseQuickQuery(state.query), current = ++ticket
    inflight?.abort()
    inflight = null
    if (parsed.mode === 'commands') { publish({ items: commandItems(parsed.query), loading: false, error: '' }); return }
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
      close()
      try {
        if (item.type === 'command') item.command.run()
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
