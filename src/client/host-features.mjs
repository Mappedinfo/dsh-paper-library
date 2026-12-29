import { createElement, useEffect, useRef, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { ANNOTATION_SOURCE } from './annotation-references.mjs'
import { BOARD_SOURCE } from './board-references.mjs'
import { createPaperReferences, paperReferenceToken, PAPER_SOURCE } from './paper-references.mjs'
import { paperTabAddress, paperTabKind, paperTabId } from './paper-tabs.mjs'
import { createIframeHostBridge } from './host-bridge.mjs'
import {
  QUICK_MODAL_ID, bindingDefaults, registerShortcutsSafely, buildQuickCommands,
  createQuickOpenController, createPaperUserTextRules, toggleSidebarFullscreen, registerCommandSafely,
} from './host-runtime.mjs'

const overlayStyles = {
  input: { boxSizing: 'border-box', width: '100%', padding: '8px 10px', font: 'inherit', fontSize: '14px', color: 'inherit', background: 'var(--dsw-alias-bg-base, transparent)', border: '1px solid var(--dsw-alias-border-l2, #cfd5de)', borderRadius: '8px', outline: 'none' },
  list: { listStyle: 'none', margin: '8px 0 0', padding: 0, maxHeight: 'min(360px, 52vh)', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '2px' },
  row: { boxSizing: 'border-box', width: '100%', display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 10px', border: 0, borderRadius: '7px', background: 'transparent', color: 'inherit', font: 'inherit', textAlign: 'left', cursor: 'pointer' },
  activeRow: { background: 'var(--dsw-specific-tip, #eef1f5)' },
  badge: { flex: 'none', fontSize: '11px', padding: '1px 6px', borderRadius: '4px', border: '1px solid var(--dsw-alias-border-l1, #d9dde2)', opacity: 0.85 },
  title: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  detail: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', opacity: 0.62, fontSize: '12px' },
  hint: { marginLeft: 'auto', flex: 'none', fontSize: '11px', opacity: 0.65, fontVariantNumeric: 'tabular-nums' },
}

const pillStyle = {
  display: 'inline-flex', alignItems: 'center', gap: '4px', maxWidth: '100%', verticalAlign: 'baseline',
  padding: '1px 8px', borderRadius: 'var(--dsw-radius-pill, 999px)', fontSize: '0.92em', lineHeight: 1.5,
  border: '1px solid var(--dsw-alias-border-l1, #d9dde2)', background: 'var(--dsw-specific-tip, #f3f5f8)', color: 'inherit',
}

export function ReferencePill({ label, title, onActivate, interactive }) {
  const active = Boolean(interactive && onActivate)
  const props = {
    style: { ...pillStyle, cursor: active ? 'pointer' : 'default', font: 'inherit' },
    title,
    onClick: active ? event => { event.preventDefault(); event.stopPropagation(); onActivate() } : undefined,
  }
  return active
    ? createElement('button', { type: 'button', ...props }, label)
    : createElement('span', props, label)
}

export function QuickOpenOverlay({ controller, t }) {
  const state = useSyncExternalStore(cb => controller.subscribe(cb), () => controller.getSnapshot())
  const inputRef = useRef(null), restoreFocus = useRef(null)
  useEffect(() => {
    if (!state.open) return undefined
    restoreFocus.current = typeof document !== 'undefined' ? document.activeElement : null
    inputRef.current?.focus()
    const onKeyDown = event => {
      if (event.key !== 'Escape' || event.isComposing) return
      event.preventDefault()
      event.stopImmediatePropagation()
      controller.close()
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      try { restoreFocus.current?.focus?.() } catch { /* Previous focus target gone. */ }
    }
  }, [state.open, controller])
  if (!state.open || typeof document === 'undefined') return null
  return createPortal(
    createElement('div', {
      role: 'presentation',
      onMouseDown: event => { if (event.target === event.currentTarget) controller.close() },
      style: { position: 'fixed', inset: 0, zIndex: 1200, background: 'rgba(0,0,0,0.26)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', paddingTop: 'min(16vh, 140px)' },
    },
      createElement('div', {
        role: 'dialog', 'aria-modal': 'true', 'aria-label': t('quick.title'), 'data-shortcut-modal': QUICK_MODAL_ID, tabIndex: -1,
        style: { boxSizing: 'border-box', width: 'min(580px, calc(100vw - 32px))', maxWidth: '100%', borderRadius: 'var(--dsw-radius-lg, 14px)', border: '1px solid var(--dsw-alias-border-l1, #d9dde2)', background: 'var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-base, #fff))', color: 'var(--dsw-alias-label-primary, inherit)', boxShadow: '0 16px 48px rgba(0,0,0,0.2)', padding: '14px 16px', overflow: 'hidden' },
      },
        createElement('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '8px' } },
          createElement('strong', { style: { fontSize: '14px', fontWeight: 600 } }, t('quick.title')),
          createElement('button', { type: 'button', onClick: () => controller.close(), style: { border: 0, background: 'transparent', color: 'inherit', cursor: 'pointer', font: 'inherit', opacity: 0.7 } }, t('quick.close'))),
        createElement('p', { style: { margin: '0 0 10px', fontSize: '12px', opacity: 0.65 } }, t('quick.hint')),
        createElement('input', {
          ref: inputRef,
          type: 'text', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'paper-library-quick-open-list', 'aria-activedescendant': state.items[state.activeIndex] ? `paper-quick-opt-${state.activeIndex}` : undefined,
          value: state.query,
          placeholder: t('quick.placeholder'),
          style: overlayStyles.input,
          onChange: event => controller.setQuery(event.target.value),
          onKeyDown: event => {
            if (event.key === 'ArrowDown') { event.preventDefault(); controller.move(1) }
            else if (event.key === 'ArrowUp') { event.preventDefault(); controller.move(-1) }
            else if (event.key === 'Enter') { event.preventDefault(); void controller.activate() }
          },
        }),
        state.error ? createElement('p', { role: 'alert', style: { fontSize: '12px', color: 'var(--dsw-alias-state-error-primary, #c93b2b)' } }, state.error) : null,
        createElement('ul', { id: 'paper-library-quick-open-list', role: 'listbox', style: overlayStyles.list },
          ...state.items.map((item, index) => createElement('li', { key: `${item.type}:${item.id}`, role: 'presentation' },
            createElement('button', {
              id: `paper-quick-opt-${index}`, type: 'button', role: 'option', 'aria-selected': String(index === state.activeIndex),
              style: { ...overlayStyles.row, ...(index === state.activeIndex ? overlayStyles.activeRow : {}) },
              onMouseMove: () => controller.setActive(index),
              onClick: () => { void controller.activate(index) },
            },
              createElement('span', { style: overlayStyles.badge }, item.type === 'command' ? t('quick.commandBadge') : (item.hint || t('quick.paperBadge'))),
              createElement('div', { style: { minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: '1px' } },
                createElement('span', { style: overlayStyles.title }, item.label),
                item.detail ? createElement('span', { style: overlayStyles.detail }, item.detail) : null),
              item.type === 'command' && item.hint ? createElement('kbd', { style: overlayStyles.hint }, item.hint) : null,
            ),
          )),
          !state.items.length && !state.loading ? createElement('li', { style: { padding: '12px', opacity: 0.7 } }, t('quick.empty')) : null,
        ),
      ),
    ),
    document.body,
  )
}

function ReferenceGlyph({ size = 14, className, kind }) {
  const paths = kind === PAPER_SOURCE
    ? [createElement('path', { key: 'a', d: 'M5 3.5h10l4 4V20.5H5z' }), createElement('path', { key: 'b', d: 'M15 3.5v4h4M8.5 12h7M8.5 15.5h5' })]
    : kind === BOARD_SOURCE
      ? [createElement('rect', { key: 'a', x: 3, y: 4, width: 7, height: 6, rx: 1.2 }), createElement('rect', { key: 'b', x: 14, y: 14, width: 7, height: 6, rx: 1.2 }), createElement('path', { key: 'c', d: 'M10 7h4a3 3 0 0 1 3 3v4' })]
      : [createElement('path', { key: 'a', d: 'M5 4h11a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2z' }), createElement('path', { key: 'b', d: 'M8.5 9h6M8.5 12.5h4' })]
  return createElement('svg', { width: size, height: size, viewBox: '0 0 24 24', className, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' }, ...paths)
}


function serviceOf(ctx, name) {
  try { return (typeof ctx.get === 'function' ? ctx.get(name) : undefined) ?? ctx[name] } catch { return ctx[name] }
}

export function installPaperHostFeatures(ctx, { window, annotationReferences, boardReferences, openKind, openPaper }) {
  const shortcuts = serviceOf(ctx, 'shortcuts')
  const commandUi = serviceOf(ctx, 'commandUi')
  const contextMenus = serviceOf(ctx, 'contextMenus')
  const inputTriggers = serviceOf(ctx, 'inputTriggers') || ctx.inputTriggers
  const t = ctx.locale.bind('paperLibrary')
  const openPaperSafe = (paperId, title) => {
    try { ctx.sidebarRight.openResource(paperTabAddress(paperId), { kind: paperTabKind, ...(title ? { params: { title: String(title).slice(0, 200) } } : {}) }) }
    catch (error) { contextMenus?.notify?.(error instanceof Error ? error.message : String(error)) }
  }
  const openPaperWrapped = openPaper || openPaperSafe
  const paperReferences = createPaperReferences({ window, openPaper: id => openPaperWrapped(id) })
  const notify = (message, success = false, action) => {
    try { contextMenus?.notify?.(message, success, action) } catch { /* Toast surface unavailable. */ }
  }
  const insertPaperChip = (sessionId, ref, label) => {
    const binding = ctx.sessions.binding(sessionId)
    if (!binding) return false
    const input = ctx.conversation.input.for(binding.ctx)
    if (!input.canInsertReferences()) return false
    return input.addReferences([{ source: PAPER_SOURCE, ref, label: String(label).slice(0, 200), clipboardText: String(label).slice(0, 200) }])
  }

  ctx.effect(() => ctx.inputTriggers.registerSource(paperReferences.source), 'paper-library: paper references source')

  let quickOpen
  const commands = buildQuickCommands({ openTabKind: kind => ctx.sidebarRight.openTab(kind), quickOpen: { open: () => quickOpen.open() }, t })
  const iframeHostBridge = createIframeHostBridge({ window, contextMenus })
  quickOpen = createQuickOpenController({ paperReferences, commands, openPaper: (id, title) => openPaperWrapped(id, title), t, bridge: { listSymbols: (q) => iframeHostBridge.listSymbols(q), getContextKind: () => iframeHostBridge.getContextKind(), jumpSymbol: item => iframeHostBridge.jumpSymbol(item), jumpLocation: q => iframeHostBridge.jumpLocation(q) } })
  ctx.effect(() => iframeHostBridge.start(), 'paper-library: iframe host bridge')
  const unsubscribeLocale = typeof ctx.locale?.subscribe === 'function' ? ctx.locale.subscribe(() => { try { quickOpen.refreshNow?.() } catch { /* Overlay closed. */ } }) : null
  ctx.effect(() => () => { unsubscribeLocale?.(); quickOpen.dispose(); paperReferences.dispose() }, 'paper-library: host feature stores')

  if (shortcuts?.register) {
    ctx.effect(() => registerShortcutsSafely(shortcuts, [
      ...commands.filter(command => command.id !== 'paperLibrary.quickOpen').map(command => ({
        id: command.id,
        label: () => command.label,
        aliases: command.keywords,
        defaults: bindingDefaults(command.id === 'paperLibrary.openLibrary' ? 'KeyL' : command.id === 'paperLibrary.openWhiteboard' ? 'KeyB' : command.id === 'paperLibrary.openLatex' ? 'KeyT' : command.id === 'paperLibrary.openSlides' ? 'KeyS' : 'KeyD'),
        regions: ['page', 'editable'],
        modals: [],
        resolve: context => {
          if (context?.modal != null) return { status: 'pass' }
          return { status: 'handled', run: () => { try { void Promise.resolve(command.run()).catch(error => notify(error instanceof Error ? error.message : String(error))) } catch { /* Notify best effort. */ } } }
        },
      })),
      {
        id: 'paperLibrary.quickOpen',
        label: () => t('cmd.quickOpen'),
        aliases: ['quick open', 'palette', 'command palette', '快速打开', '命令面板'],
        defaults: bindingDefaults('KeyP'),
        regions: ['page', 'editable'],
        modals: [],
        resolve: context => {
          if (context?.modal != null) return { status: 'pass' }
          return { status: 'handled', run: () => quickOpen.open() }
        },
      },
    ]), 'paper-library: shortcuts')
  }

  if (commandUi?.register) {
    ctx.effect(() => registerCommandSafely(commandUi, {
      name: 'papers',
      label: () => t('slash.papers.label'),
      description: () => t('slash.papers.description'),
      available: () => true,
      ui: {
        kind: 'popupSelect',
        searchLabels: () => ({ placeholder: t('slash.papers.placeholder'), empty: t('slash.papers.empty'), noResults: t('slash.papers.noResults') }),
        options: async (_session, signal) => [{ id: 'action:open-library', label: t('slash.papers.openMain'), detail: t('slash.papers.openMainDetail'), badge: t('slash.badgeLib'), group: { name: 'actions', label: t('slash.papers.group') }, action: 'open-library' }, ...await paperReferences.popupOptions(150, signal).catch(() => [])],
        onSelect: async (option) => {
          if (option.action === 'open-library') { ctx.sidebarRight.openTab('paper-library'); return }
          const paperId = option.paperId || option.id
          if (!paperId) throw new Error(t('slash.missingPaper'))
          openPaperSafe(paperId, option.label)
        },
      },
    }), 'paper-library: /papers command')
    ctx.effect(() => registerCommandSafely(commandUi, {
      name: 'citepaper',
      label: () => t('slash.cite.label'),
      description: () => t('slash.cite.description'),
      available: () => true,
      ui: {
        kind: 'popupSelect',
        searchLabels: () => ({ placeholder: t('slash.cite.placeholder'), empty: t('slash.papers.empty'), noResults: t('slash.papers.noResults') }),
        options: async (_session, signal) => paperReferences.popupOptions(150, signal).catch(() => []),
        onSelect: async (option, session) => {
          const paperId = option.paperId || option.id
          const year = option.detail ? String(option.detail).split(' · ').at(-1) : ''
          const label = `${option.label}${year ? `（${year}）` : ''}`
          if (!paperId || !insertPaperChip(session.sessionId, paperReferenceToken(paperId), label)) throw new Error(t('slash.citeBusy'))
        },
      },
    }), 'paper-library: /citepaper command')
    ctx.effect(() => registerCommandSafely(commandUi, {
      name: 'paper-library',
      label: () => t('slash.open.label'),
      description: () => t('slash.open.description'),
      available: () => true,
      ui: {
        kind: 'action',
        run: () => { try { ctx.sidebarRight.openTab('paper-library') } catch (error) { notify(error instanceof Error ? error.message : String(error)) } },
      },
    }), 'paper-library: /paper-library command')
  }

  if (ctx.slots?.inject && ctx.slots?.register) {
    for (const source of [PAPER_SOURCE, ANNOTATION_SOURCE, BOARD_SOURCE]) {
      ctx.effect(() => ctx.slots.inject('conversation.input.reference.icon', () => ctx.slots.register({
        name: 'conversation.input.reference.icon', key: source,
      }, props => createElement(ReferenceGlyph, { ...props, kind: source }))), `paper-library: chip icon ${source}`)
    }
    ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
      name: 'shell.overlay', id: `${'@mappedinfo/dsh-paper-library'}/quick-open`, order: 100,
      locale: 'paperLibrary',
    }, () => createElement(QuickOpenOverlay, { controller: quickOpen, t }))), 'paper-library: quick open overlay')

    const userText = serviceOf(ctx, 'uiConversation')?.userText || ctx.uiConversation?.userText
    const activate = (sessionId, data) => {
      if (data.kind === 'paper') { openPaperWrapped(data.paperId); return }
      if (data.kind === 'annotation') { void annotationReferences.preview(sessionId, data.ref); return }
      if (data.kind === 'board') { void boardReferences.preview(sessionId, data.ref); try { ctx.sidebarRight.openTab('paper-library-whiteboard') } catch { /* Sidebar unavailable. */ } }
    }
    for (const rule of createPaperUserTextRules({ paperReferences, annotationReferences, boardReferences })) {
      if (userText?.register) ctx.effect(() => userText.register(rule), `paper-library: user text rule ${rule.id}`)
      ctx.effect(() => ctx.slots.inject('conversation.user.text.node', () => ctx.slots.register({
        name: 'conversation.user.text.node', key: rule.id, priority: 100,
        inject: sessionId => ({ activateReference: data => activate(sessionId, data) }),
      }, ({ node, raw, interactive, activateReference }) => createElement(ReferencePill, {
        label: node.data.label, title: raw,
        ...(interactive ? { onActivate: () => activateReference(node.data) } : {}),
      }))), `paper-library: user text node ${rule.id}`)
    }
  }

  if (contextMenus?.register) {
    ctx.effect(() => contextMenus.register({
      id: 'paper-library.paper-menu', target: 'paperLibraryPaper', order: 100,
      resolve: target => {
        const paperId = target?.paperId
        if (typeof paperId !== 'string' || !paperId) return []
        const title = String(target?.title || paperId)
        return [
          { id: 'open', label: t('menu.openPaper'), run: () => openPaperSafe(paperId, title) },
          { id: 'open-pane', label: t('menu.openSplit'), run: () => { ctx.sidebarRight.openResource(paperTabAddress(paperId), { kind: paperTabKind, preferNewPane: true }) } },
          { id: 'open-library', label: t('menu.openLibrary'), commandId: 'paperLibrary.openLibrary', run: () => { ctx.sidebarRight.openTab('paper-library') } },
          {
            id: 'cite', label: t('menu.citePaper'), separatorBefore: true, failureLabel: t('menu.citeFailed'),
            run: async () => {
              const sessionId = ctx.sessions.list?.getSnapshot()?.current
              if (!sessionId || !insertPaperChip(sessionId, paperReferenceToken(paperId), title)) throw new Error(t('menu.citeNoInput'))
            },
          },
        ]
      },
    }), 'paper-library: paper context menu')
    ctx.effect(() => contextMenus.register({
      id: 'paper-library.tab-menu', target: 'tab', order: 120,
      resolve: target => {
        const tab = target?.tab
        if (!tab || tab.kind !== paperTabKind) return []
        const paperId = paperTabId(tab.contentId) || paperTabId(tab.navigation?.address)
        if (!paperId) return []
        return [
          {
            id: 'cite-paper', label: t('menu.citePaper'), failureLabel: t('menu.citeFailed'),
            run: async () => {
              const sessionId = target.sessionId || ctx.sessions.list?.getSnapshot()?.current
              if (!sessionId || !insertPaperChip(sessionId, paperReferenceToken(paperId), t('common.paper'))) throw new Error(t('menu.citeNoInput'))
            },
          },
          { id: 'open-pane', label: '在分栏中并排打开', run: () => { ctx.sidebarRight.openResource(paperTabAddress(paperId), { kind: paperTabKind, preferNewPane: true }) } },
          { id: 'fullscreen', label: t('menu.fullscreen'), run: () => { toggleSidebarFullscreen(ctx) } },
        ]
      },
    }), 'paper-library: tab context menu')
  }

  const onWindowMessage = event => {
    if (event.origin !== window.location.origin) return
    if (event.data?.type === 'paper-library:open-quick-open' && event.data?.version === 1) quickOpen.open()
  }
  ctx.effect(() => {
    window.addEventListener('message', onWindowMessage)
    return () => window.removeEventListener('message', onWindowMessage)
  }, 'paper-library: quick open message bridge')

  return { paperReferences, quickOpen, notifyUndo(text, runUndo) { notify(text, true, { label: t('common.undo'), run: () => runUndo(), failureLabel: t('common.undoFailed') }) } }
}

