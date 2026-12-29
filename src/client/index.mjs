import { createElement, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { bindModelContext } from './model-context.mjs'
import { bindThemeContext } from './theme-context.mjs'
import { createConversationBridge } from './conversation-context.mjs'
import { createAnnotationReferences, draftAnnotationReferences } from './annotation-references.mjs'
import { createBoardReferences } from './board-references.mjs'
import { registerPaperLibrarySettings } from './settings.mjs'
import { bindReturnToDsh } from './return-to-dsh.mjs'
import { bindOpenHostSettings } from './open-settings.mjs'
import { bindFlowWindow, retainFlowFrame } from './flow-lifecycle.mjs'
import { paperTabAddress, paperTabId, paperTabKind, paperTabPrefix } from './paper-tabs.mjs'
import { installPaperHostFeatures } from './host-features.mjs'
import { toggleSidebarFullscreen } from './host-runtime.mjs'
import { installPaperTaskCenter } from './task-center.mjs'
import { installPdfPreviewHandoff } from './pdf-handoff.mjs'

const ID = '@mappedinfo/dsh-paper-library'
const PAPER_ID = `${ID}/paper`
const NS = 'paperLibrary'
const referenceButtonStyle = {
  boxSizing: 'border-box', maxWidth: '100%', minWidth: 0, padding: '4px 8px',
  border: '1px solid var(--dsw-alias-border-l1, #d9dde2)', borderRadius: '7px',
  background: 'var(--dsw-alias-bg-base, transparent)', color: 'inherit',
  font: 'inherit', lineHeight: 1.4, whiteSpace: 'normal', overflowWrap: 'anywhere', cursor: 'pointer',
}
/** The whiteboard is another entry of this plugin: the same bundle
 *  registers separate tab types, so the start page offers 文献库 and 画板 side by side and each
 *  opens its own tab. Its iframe asks the page for the board-only view. */
const CANVAS_ID = `${ID}/whiteboard`
const CANVAS_KIND = 'paper-library-whiteboard'
/** The LaTeX workbench is a third entry of this same plugin: its own tab type opens the
 *  same page with `?view=latex`, so writing stays open beside the library and the board. */
const LATEX_ID = `${ID}/latex`
const LATEX_KIND = 'paper-library-latex'
const SLIDES_ID = `${ID}/slides`
const SLIDES_KIND = 'paper-library-slides'
/** 百科/词典 is a global workspace: it needs no selected paper, while the
 *  library tab keeps its in-reader encyclopedia and language tools. */
const LANGUAGE_ID = `${ID}/language`
const LANGUAGE_KIND = 'paper-library-language'
/** Coloured sheet glyphs for the start page's capsules, drawn at the seat's size. */
function LibraryGlyph({ size = 20, className }) {
  return createElement('svg', { width: size, height: size, viewBox: '0 0 24 24', className, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
    createElement('path', { d: 'M4 4.5A2.5 2.5 0 0 1 6.5 2H19v20H6.5A2.5 2.5 0 0 1 4 19.5z' }),
    createElement('path', { d: 'M4 17.5h15' }))
}
function CanvasGlyph({ size = 20, className }) {
  return createElement('svg', { width: size, height: size, viewBox: '0 0 24 24', className, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
    createElement('rect', { x: 2.5, y: 4, width: 8, height: 5.5, rx: 1.4 }),
    createElement('rect', { x: 13.5, y: 14.5, width: 8, height: 5.5, rx: 1.4 }),
    createElement('path', { d: 'M6.5 9.5v5a2 2 0 0 0 2 2h5' }))
}
function LatexGlyph({ size = 20, className }) {
  return createElement('svg', { width: size, height: size, viewBox: '0 0 24 24', className, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
    createElement('path', { d: 'M5 3h9l5 5v13H5z' }),
    createElement('path', { d: 'M14 3v5h5' }),
    createElement('path', { d: 'M8.5 13h7M8.5 16.5h7' }))
}
function SlidesGlyph({ size = 20, className }) {
  return createElement('svg', { width: size, height: size, viewBox: '0 0 24 24', className, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
    createElement('rect', { x: 3, y: 3, width: 18, height: 13, rx: 1.5 }),
    createElement('path', { d: 'M12 16v5m-4 0h8M7 8h10M7 11h6' }))
}
function DictionaryGlyph({ size = 20, className }) {
  return createElement('svg', { width: size, height: size, viewBox: '0 0 24 24', className, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
    createElement('path', { d: 'M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16.5H6.5A2.5 2.5 0 0 0 4 22z' }),
    createElement('path', { d: 'M4 5.5V22M8 7.5h7M8 11h4.5' }))
}
export const name = 'paper-library-client'
export const inject = ['slots', 'locale', 'sidebarRightTabs', 'sidebarRight', 'modelDirectories', 'sessions', 'conversation', 'inputTriggers']

/** A hidden reader is released unless it contains a live flow workspace.
 *  The slide editor keeps its iframe mounted when hidden to protect editing drafts.
 *  `view` picks which surface this pane shows: the library, the whiteboard alone
 *  (`?view=board`), or the LaTeX workbench alone (`?view=latex`). A library tab may
 *  carry a target paper (`?paper=`), which is how several papers stay open in split
 *  panes; the bridge keys each tab's reading snapshot by its stable tab id. */
export function LibraryPane({ useTabInfo, t, sessionId, directory, modelAvailable, conversationBridge, bindTheme, bindSettings, sidebarRight, view = 'library', ctx }) {
  const canvas = view === 'board'
  const latex = view === 'latex'
  const slides = view === 'slides'
  const language = view === 'language'
  const paperTab = view === 'paper'
  const { tab } = useTabInfo()
  const frame = useRef(null)
  const frameVisible = useRef(tab.visible)
  frameVisible.current = tab.visible
  const bridgeActive = tab.visible || paperTab
  const [flowActive, setFlowActive] = useState(false)
  const requestedPaper = paperTab ? paperTabId(tab.navigation?.address || tab.contentId)
    : !canvas && !latex && !slides && !language ? tab.navigation?.params?.paper : undefined
  const requestedSlides = slides && /^pd-[a-f0-9]{32}$/.test(tab.navigation?.params?.project || '') ? tab.navigation.params.project : undefined
  const paperForFrame = useRef(requestedPaper)
  if (!flowActive) paperForFrame.current = requestedPaper
  const initialSlides = useRef(requestedSlides).current
  const navigationRevision = tab.navigation?.revision ?? 0
  const lastNavigation = useRef(navigationRevision)
  useEffect(() => bindFlowWindow({ window, getFrame: () => frame.current, onChange: setFlowActive }), [])
  useEffect(() => {
    if (!bridgeActive || !frame.current?.contentWindow) return undefined
    return conversationBridge.attach(frame.current.contentWindow, tab.id, () => frameVisible.current)
  }, [conversationBridge, bridgeActive, tab.id])
  useEffect(() => {
    if (!tab.signal || canvas || latex || slides || language) return undefined
    const closed = () => conversationBridge.forgetTabLabel(tab.id)
    tab.signal.addEventListener('abort', closed, { once: true })
    return () => tab.signal.removeEventListener('abort', closed)
  }, [conversationBridge, tab.signal, tab.id, canvas, latex, slides])
  // Re-navigating an already-mounted tab (split budget exhausted, or a second
  // 「分栏打开」 landing in the same pane) bumps the navigation revision with new
  // params; forward the target paper to the live iframe instead of remounting it.
  useEffect(() => {
    if (!tab.visible || !frame.current?.contentWindow || !requestedPaper) return
    if (paperTab && lastNavigation.current === navigationRevision) return
    lastNavigation.current = navigationRevision
    conversationBridge.openPaper(frame.current.contentWindow, requestedPaper)
  }, [conversationBridge, tab.visible, navigationRevision, requestedPaper, paperTab])
  useEffect(() => {
    if (tab.visible && frame.current?.contentWindow && requestedSlides) frame.current.contentWindow.postMessage({ type: 'paper-library:open-slide-project', id: requestedSlides }, window.location.origin)
  }, [tab.visible, navigationRevision, requestedSlides])
  useEffect(() => {
    if (!tab.visible || !frame.current?.contentWindow) return undefined
    return bindModelContext({ window, target: frame.current.contentWindow, sessionId, directory, available: modelAvailable })
  }, [sessionId, directory, modelAvailable, tab.visible])
  useEffect(() => {
    if (!tab.visible || !frame.current?.contentWindow) return undefined
    return bindTheme(frame.current.contentWindow)
  }, [bindTheme, tab.visible])
  useEffect(() => {
    if (!tab.visible || !frame.current?.contentWindow) return undefined
    return bindSettings(frame.current.contentWindow)
  }, [bindSettings, tab.visible])
  useEffect(() => {
    if (!tab.visible || !frame.current?.contentWindow) return undefined
    return bindReturnToDsh({ window, target: frame.current.contentWindow, tabId: tab.id, sessionId, sidebar: sidebarRight })
  }, [sidebarRight, sessionId, tab.id, tab.visible])
  useEffect(() => {
    if (!tab.visible || !frame.current?.contentWindow) return undefined
    return bindOpenHostSettings({ window, target: frame.current.contentWindow, ctx })
  }, [ctx, tab.visible])
  useEffect(() => {
    if (!tab.visible || !frame.current?.contentWindow) return undefined
    const origin = window.location.origin
    const receive = event => {
      if (event.origin !== origin || event.source !== frame.current?.contentWindow || event.data?.type !== 'paper-library:sidebar-fullscreen' || event.data?.version !== 1) return
      toggleSidebarFullscreen({ sidebarRight })
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [sidebarRight, tab.visible])
  // A dedicated reader keeps its page, search, and any in-progress selection in place.
  if (!paperTab && !retainFlowFrame({ visible: tab.visible, slides: slides || language, flowActive })) return null
  const src = canvas ? '/api/paper-library/?view=board'
    : latex ? '/api/paper-library/?view=latex'
    : slides ? `/api/paper-library/slides.html${initialSlides ? `?project=${encodeURIComponent(initialSlides)}` : ''}`
    : language ? '/api/paper-library/?view=language'
    : paperForFrame.current ? `/api/paper-library/?paper=${encodeURIComponent(paperForFrame.current)}`
    : '/api/paper-library/'
  // Host tab identity isolates navigation memory even when two tabs read the same paper.
  const scopedSrc = !slides && typeof tab.id === 'string' && tab.id
    ? `${src}${src.includes('?') ? '&' : '?'}workspace=${encodeURIComponent(tab.id)}` : src
  return createElement('iframe', {
    ref: frame,
    title: t(canvas ? 'canvas.title' : latex ? 'latex.title' : slides ? 'slides.title' : language ? 'language.title' : 'title'),
    src: scopedSrc,
    loading: 'lazy',
    referrerPolicy: 'same-origin',
    allow: 'clipboard-write; fullscreen',
    allowFullScreen: true,
    style: { display: tab.visible ? undefined : 'none', width: '100%', height: '100%', minHeight: 0, border: 0, background: 'var(--dsw-alias-bg-base, transparent)' },
  })
}

export function paperTabTitleLabel(tab, bridgeLabel, t, fixedLibrary = false) {
  if (fixedLibrary && !tab?.navigation?.params?.paper) return t('title')
  return bridgeLabel || tab?.navigation?.params?.title || t('title')
}

function PaperTabTitle({ useTabInfo, bridge, t, fixedLibrary = false }) {
  const { tab } = useTabInfo()
  const label = paperTabTitleLabel(tab, useSyncExternalStore(bridge.subscribeTabLabels, () => bridge.tabLabel(tab.id)), t, fixedLibrary)
  return createElement('span', { title: label }, label)
}

/** Observe an always-mounted composer extension seat without adding visual chrome. */
export function ConversationMount({ sessionId, conversationBridge }) {
  useEffect(() => conversationBridge.mountedSession(sessionId), [conversationBridge, sessionId])
  return null
}

/** Native dock is an additive seat; neither the input nor message renderer is replaced. */
export function AnnotationReferenceInspector({ sessionId, annotationReferences, useInput, t }) {
  const readInput = useInput || (selector => selector({ draft: '', occurrences: [] }))
  const input = readInput(state => state)
  const [preview, setPreview] = useState(annotationReferences.getSnapshot())
  useEffect(() => annotationReferences.subscribe(() => setPreview(annotationReferences.getSnapshot())), [annotationReferences])
  const restored = draftAnnotationReferences(input.draft).filter(reference => !input.occurrences.some(occurrence => occurrence.ref === reference.ref))
  const shown = preview?.sessionId === sessionId && (input.occurrences?.some(occurrence => occurrence.ref === preview.ref) || input.draft.includes(preview.ref)) ? preview : null
  if (!shown && !restored.length) return null
  const controls = restored.map((reference, index) => createElement('button', {
    type: 'button', key: reference.ref,
    onClick: () => { void annotationReferences.preview(sessionId, reference.ref) },
    style: referenceButtonStyle,
  }, `${t('reference.preview')} ${index + 1}`))
  if (shown) {
    controls.push(createElement('button', { type: 'button', key: 'close', onClick: () => annotationReferences.close(), style: { ...referenceButtonStyle, marginLeft: 'auto' } }, t('reference.close')))
  }
  const pages = shown?.snapshot ? [...new Set(shown.snapshot.annotation_refs.map(note => note.page).filter(page => Number.isSafeInteger(page) && page > 0 && page <= 2000))] : []
  return createElement('section', { 'aria-label': t('reference.title'), 'data-paper-reference-inspector': true, style: {
    boxSizing: 'border-box', flex: 'none', minWidth: 0, contain: 'inline-size',
    width: 'calc(100% - var(--dsh-composer-side-clearance, 16px) - var(--dsh-composer-side-clearance, 16px) - var(--dsh-composer-dock-inset, 8px) - var(--dsh-composer-dock-inset, 8px) - var(--dsh-composer-dock-inset, 8px) - var(--dsh-composer-dock-inset, 8px))',
    maxWidth: 'min(100%, var(--dsh-chat-content-width, 680px))', margin: '0 auto', padding: '10px 12px',
    overflow: 'hidden', overflowWrap: 'anywhere', fontSize: '12px', lineHeight: 1.5,
    border: '1px solid var(--dsw-alias-border-l1, #d9dde2)', borderRadius: '12px',
    background: 'var(--dsw-specific-tip, #f6f7f8)', color: 'inherit',
  } },
    createElement('div', { style: { display: 'flex', minWidth: 0, maxWidth: '100%', flexWrap: 'wrap', alignItems: 'center', gap: '6px' } }, ...controls),
    shown?.loading ? createElement('p', { role: 'status' }, t('reference.loading')) : null,
    shown?.error ? createElement('p', { role: 'alert' }, shown.error) : null,
    shown?.snapshot ? createElement('details', { open: true, style: { boxSizing: 'border-box', width: '100%', minWidth: 0, maxWidth: '100%', marginTop: '8px', overflow: 'hidden' } },
      createElement('summary', { style: { cursor: 'pointer', overflowWrap: 'anywhere', fontWeight: 500 } }, `${t('reference.frozen')} · ${shown.snapshot.annotation_refs.length} ${t('reference.notes')}`),
      createElement('div', { style: { display: 'flex', gap: '4px', flexWrap: 'wrap', padding: '6px 0' } },
        ...pages.slice(0, 12).map(page => createElement('button', {
          key: page, type: 'button', style: referenceButtonStyle, onClick: () => { void annotationReferences.openPage(page) },
        }, `${t('reference.page')} ${page}`)),
        pages.length > 12 ? createElement('span', null, `${t('reference.morePages')} ${pages.length - 12}`) : null),
      createElement('pre', { style: { boxSizing: 'border-box', minWidth: 0, width: '100%', maxWidth: '100%', margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', wordBreak: 'break-word', font: 'inherit', maxHeight: 'min(200px, 30vh)', overflowY: 'auto', overflowX: 'hidden', padding: '8px 10px', border: '1px solid var(--dsw-alias-border-l1, #d9dde2)', borderRadius: '8px', background: 'var(--dsw-alias-bg-base, transparent)' } }, shown.snapshot.text),
    ) : null,
  )
}

/** Frozen board material is shown from its snapshot, never re-rendered from the live board. */
export function BoardReferenceInspector({ sessionId, boardReferences, useInput, t }) {
  const [preview, setPreview] = useState(boardReferences.getSnapshot())
  useEffect(() => boardReferences.subscribe(() => setPreview(boardReferences.getSnapshot())), [boardReferences])
  const readInput = useInput || (selector => selector({ draft: '', occurrences: [] }))
  const input = readInput(state => state)
  const shown = preview?.sessionId === sessionId && (input.occurrences?.some(occurrence => occurrence.ref === preview.ref) || input.draft.includes(preview.ref)) ? preview : null
  if (!shown) return null
  const snapshot = shown.snapshot ?? null
  return createElement('section', { 'aria-label': t('board.title'), 'data-paper-board-reference': true, style: {
    boxSizing: 'border-box', flex: 'none', minWidth: 0, contain: 'inline-size',
    width: 'calc(100% - var(--dsh-composer-side-clearance, 16px) - var(--dsh-composer-side-clearance, 16px) - var(--dsh-composer-dock-inset, 8px) - var(--dsh-composer-dock-inset, 8px) - var(--dsh-composer-dock-inset, 8px) - var(--dsh-composer-dock-inset, 8px))',
    maxWidth: 'min(100%, var(--dsh-chat-content-width, 680px))', margin: '0 auto', padding: '10px 12px',
    overflow: 'hidden', overflowWrap: 'anywhere', fontSize: '12px', lineHeight: 1.5,
    border: '1px solid var(--dsw-alias-border-l1, #d9dde2)', borderRadius: '12px',
    background: 'var(--dsw-specific-tip, #f6f7f8)', color: 'inherit',
  } },
    createElement('div', { style: { display: 'flex', minWidth: 0, maxWidth: '100%', flexWrap: 'wrap', alignItems: 'center', gap: '6px' } },
      createElement('strong', { style: { fontWeight: 500 } }, snapshot ? `${t('board.frozen')} · ${snapshot.board_title}` : t('board.title')),
      createElement('button', { type: 'button', onClick: () => boardReferences.close(), style: { ...referenceButtonStyle, marginLeft: 'auto' } }, t('board.close'))),
    shown.loading ? createElement('p', { role: 'status' }, t('board.loading')) : null,
    shown.error ? createElement('p', { role: 'alert' }, shown.error) : null,
    snapshot ? createElement('pre', { style: { boxSizing: 'border-box', minWidth: 0, width: '100%', maxWidth: '100%', margin: '8px 0 0', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', wordBreak: 'break-word', font: 'inherit', maxHeight: 'min(260px, 36vh)', overflowY: 'auto', overflowX: 'hidden', padding: '8px 10px', border: '1px solid var(--dsw-alias-border-l1, #d9dde2)', borderRadius: '8px', background: 'var(--dsw-alias-bg-base, transparent)' } }, snapshot.text) : null,
  )
}

/** Add a Library entry to Harness's right-panel guide using its public tab registry. */
export function apply(ctx) {
  let conversationBridge
  let annotationReferences
  let boardReferences
  const { bind: bindSettings } = registerPaperLibrarySettings(ctx, window)
  const bindTheme = target => bindThemeContext({
    window, target,
    getTheme: () => ctx.get('theme')?.getTheme(),
    subscribe: listener => ctx.on('theme/change', listener),
  })
  ctx.effect(() => {
    annotationReferences = createAnnotationReferences({
      window,
      openPaper: request => conversationBridge.openReference(request),
      notify: (sessionId, message) => {
        const binding = ctx.sessions.binding(sessionId)
        if (binding) ctx.conversation.input.for(binding.ctx).notify('error', message)
      },
    })
    boardReferences = createBoardReferences({
      window,
      notify: (sessionId, message) => {
        const binding = ctx.sessions.binding(sessionId)
        if (binding) ctx.conversation.input.for(binding.ctx).notify('error', message)
      },
    })
    conversationBridge = createConversationBridge({
      window, ctx,
      rememberReference: annotationReferences.remember,
      rememberBoardReference: boardReferences.remember,
    })
    return () => { annotationReferences.dispose(); boardReferences.dispose(); conversationBridge.dispose() }
  }, 'paper-library: conversation bridge')
  ctx.effect(() => ctx.inputTriggers.registerSource(annotationReferences.source), 'paper-library: annotation references')
  ctx.effect(() => ctx.inputTriggers.registerSource(boardReferences.source), 'paper-library: board references')
  ctx.effect(() => ctx.locale.register(NS, {
    zh: { 'slides.title': 'Slides 工作台', 'slides.description': '使用 PlainDeck 制作、编辑与导出本地演示文稿', title: '文献库', description: '检索、引用、PDF 批注与论文对话', 'canvas.title': '画板', 'canvas.description': '自由画布、连线与自动排版；可关联论文与阅读项目', 'latex.title': 'LaTeX 工作台', 'latex.description': '管理、编辑并编译本地 LaTeX 项目，与文献库并排写作', 'language.title': '百科/词典', 'language.description': '无需打开论文，查词典与词组、浏览百科、翻译或优化文本', 'reference.title': '论文批注引用', 'reference.preview': '查看引用', 'reference.close': '收起', 'reference.loading': '正在读取引用快照…', 'reference.frozen': '发送材料快照', 'reference.notes': '条批注', 'reference.page': '第', 'reference.morePages': '其他页数：', 'board.title': '画板引用', 'board.close': '收起', 'board.loading': '正在读取画板快照…', 'board.frozen': '画板材料快照', 'quick.title': '快速打开文献与命令', 'quick.close': '关闭', 'quick.hint': '题名搜文献；> 命令 · @ 大纲 · : 页码/行号 · ? 帮助。↑↓ 选择，Enter 执行，Esc 关闭。', 'quick.placeholder': '搜索文献，或输入 > 命令 / @ 大纲 / : 跳转…', 'quick.empty': '没有匹配的项目', 'quick.commandBadge': '命令', 'quick.paperBadge': '文献' },
    en: { 'slides.title': 'Slides Workbench', 'slides.description': 'Create, edit and export local presentations with PlainDeck', title: 'Paper Library', description: 'Search, cite, annotate PDFs and discuss each paper', 'canvas.title': 'Whiteboard', 'canvas.description': 'A free canvas with connectors and automatic layout; link papers and reading projects', 'latex.title': 'LaTeX Workbench', 'latex.description': 'Manage, edit and compile local LaTeX projects beside the library', 'language.title': 'Dictionary & Encyclopedia', 'language.description': 'Look up words and phrases, browse encyclopedia entries, translate or polish text without opening a paper', 'reference.title': 'Paper annotation references', 'reference.preview': 'Inspect reference', 'reference.close': 'Close', 'reference.loading': 'Loading reference snapshot…', 'reference.frozen': 'Frozen reference material', 'reference.notes': 'annotations', 'reference.page': 'Page', 'reference.morePages': 'More pages:', 'board.title': 'Whiteboard references', 'board.close': 'Close', 'board.loading': 'Loading whiteboard snapshot…', 'board.frozen': 'Frozen whiteboard material', 'quick.title': 'Quick Open Papers & Commands', 'quick.close': 'Close', 'quick.hint': 'Search papers; > commands · @ outline · : line/page · ? help. Arrows select, Enter runs, Esc closes.', 'quick.placeholder': 'Search papers, or > command / @ outline / : jump…', 'quick.empty': 'No matching items', 'quick.commandBadge': 'Cmd', 'quick.paperBadge': 'Paper' },
  }), 'paper-library: locale')
  if (annotationReferences && boardReferences) installPaperHostFeatures(ctx, { window, annotationReferences, boardReferences })
  installPaperTaskCenter(ctx, { window, openLibrary: () => ctx.sidebarRight.openTab('paper-library') })
  installPdfPreviewHandoff(ctx, { window })
  const t = ctx.locale.bind(NS)
  ctx.effect(() => ctx.sidebarRightTabs.register({
    id: ID,
    kind: 'paper-library',
    keepMounted: true,
    priority: 'extension',
    title: () => t('title'),
    guide: [{ id: 'library', commandId: 'paperLibrary.openLibrary', order: 15, title: () => t('title'), description: () => t('description'), icon: LibraryGlyph }],
  }), 'paper-library: tab type')
  ctx.effect(() => ctx.sidebarRightTabs.register({
    id: PAPER_ID,
    kind: paperTabKind,
    patterns: [`${paperTabPrefix}*`],
    canOpen: address => paperTabId(address) !== null,
    keepMounted: true,
    priority: 'extension',
    title: () => t('title'),
  }), 'paper-library: individual reader tab type')
  for (const id of [ID, PAPER_ID]) {
    ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register({
      name: 'sidebar.right.pane.tab.title', key: id,
    }, props => createElement(PaperTabTitle, { ...props, bridge: conversationBridge, t, fixedLibrary: id === ID }))), 'paper-library: tab title')
  }
  // The whiteboard is its own tab type of the same plugin: its own start-page capsule, its
  // own tab, and the same bridge bindings, so 「放入对话」 works from either surface.
  ctx.effect(() => ctx.sidebarRightTabs.register({
    id: CANVAS_ID,
    kind: CANVAS_KIND,
    keepMounted: true,
    priority: 'extension',
    title: () => t('canvas.title'),
    guide: [{ id: 'whiteboard', commandId: 'paperLibrary.openWhiteboard', order: 16, title: () => t('canvas.title'), description: () => t('canvas.description'), icon: CanvasGlyph }],
  }), 'paper-library: whiteboard tab type')
  ctx.effect(() => ctx.sidebarRightTabs.register({
    id: LATEX_ID,
    kind: LATEX_KIND,
    priority: 'extension',
    title: () => t('latex.title'),
    guide: [{ id: 'latex', commandId: 'paperLibrary.openLatex', order: 17, title: () => t('latex.title'), description: () => t('latex.description'), icon: LatexGlyph }],
  }), 'paper-library: latex tab type')
  ctx.effect(() => ctx.sidebarRightTabs.register({
    id: SLIDES_ID,
    kind: SLIDES_KIND,
    multiple: true,
    keepMounted: true,
    priority: 'extension',
    title: () => t('slides.title'),
    guide: [{ id: 'slides', commandId: 'paperLibrary.openSlides', order: 18, title: () => t('slides.title'), description: () => t('slides.description'), icon: SlidesGlyph }],
  }), 'paper-library: slides tab type')
  ctx.effect(() => ctx.sidebarRightTabs.register({
    id: LANGUAGE_ID,
    kind: LANGUAGE_KIND,
    keepMounted: true,
    priority: 'extension',
    title: () => t('language.title'),
    guide: [{ id: 'language', commandId: 'paperLibrary.openLanguage', order: 19, title: () => t('language.title'), description: () => t('language.description'), icon: DictionaryGlyph }],
  }), 'paper-library: language tab type')
  const paneProps = sessionId => ({
    sessionId,
    ctx,
    conversationBridge,
    bindTheme,
    bindSettings,
    sidebarRight: ctx.sidebarRight,
    directory: ctx.modelDirectories.directoryFor(sessionId),
    modelAvailable: ctx.sessions.subagentAddress(sessionId) === undefined,
  })
  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab',
    key: ID,
    locale: NS,
    inject: paneProps,
  }, props => createElement(LibraryPane, { ...props, t }))), 'paper-library: tab body')
  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab',
    key: PAPER_ID,
    locale: NS,
    inject: paneProps,
  }, props => createElement(LibraryPane, { ...props, t, view: 'paper' }))), 'paper-library: individual reader tab body')
  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab',
    key: CANVAS_ID,
    locale: NS,
    inject: paneProps,
  }, props => createElement(LibraryPane, { ...props, t, view: 'board' }))), 'paper-library: whiteboard tab body')
  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab',
    key: LATEX_ID,
    locale: NS,
    inject: paneProps,
  }, props => createElement(LibraryPane, { ...props, t, view: 'latex' }))), 'paper-library: latex tab body')
  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab',
    key: SLIDES_ID,
    locale: NS,
    inject: paneProps,
  }, props => createElement(LibraryPane, { ...props, t, view: 'slides' }))), 'paper-library: slides tab body')
  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab',
    key: LANGUAGE_ID,
    locale: NS,
    inject: paneProps,
  }, props => createElement(LibraryPane, { ...props, t, view: 'language' }))), 'paper-library: language tab body')
  ctx.effect(() => ctx.slots.inject('conversation.input.overlay', () => ctx.slots.register({
    name: 'conversation.input.overlay',
    id: ID,
    inject: sessionId => ({ sessionId, conversationBridge }),
  }, props => createElement(ConversationMount, props))), 'paper-library: session navigation mount')
  ctx.effect(() => ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
    name: 'conversation.input.dock',
    id: `${ID}/references`, order: 20,
    inject: sessionId => ({ sessionId, annotationReferences }),
  }, props => createElement(AnnotationReferenceInspector, { ...props, t }))), 'paper-library: reference inspector')
  ctx.effect(() => ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
    name: 'conversation.input.dock',
    id: `${ID}/boards`, order: 21,
    inject: sessionId => ({ sessionId, boardReferences }),
  }, props => createElement(BoardReferenceInspector, { ...props, t }))), 'paper-library: board reference inspector')
}
