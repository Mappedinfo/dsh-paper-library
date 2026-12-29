import { createElement, useSyncExternalStore } from 'react'

/** External store for background job summaries observed passively from plugin iframes. */
export function createTaskCenterStore() {
  const listeners = new Set()
  let state = { count: 0, labels: [], expanded: false, dismissedCount: 0, updatedAt: 0 }
  const publish = patch => { state = { ...state, ...patch }; for (const l of [...listeners]) l() }
  return {
    getSnapshot: () => state,
    subscribe(l) { listeners.add(l); return () => listeners.delete(l) },
    applySummary(summary, sessionId = 'default') {
      const count = Math.max(0, Math.min(200, Number(summary?.count) || 0))
      const labels = Array.isArray(summary?.labels) ? summary.labels.filter(s => typeof s === 'string' && s.trim()).slice(0, 12) : []
      // New tasks started after user dismissed a completed/earlier count re-open the indicator.
      const dismissedCount = count > state.dismissedCount ? 0 : state.dismissedCount
      publish({ count, labels, dismissedCount, updatedAt: Date.now(), sessionId })
    },
    toggleExpanded() { publish({ expanded: !state.expanded }) },
    dismiss() { publish({ dismissedCount: state.count, expanded: false }) },
  }
}

const rowStyle = { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', padding: '4px 0', overflowWrap: 'anywhere' }
const btnStyle = { border: '1px solid var(--dsw-alias-border-l1, #d9dde2)', borderRadius: '6px', background: 'transparent', color: 'inherit', font: 'inherit', fontSize: '11px', padding: '2px 8px', cursor: 'pointer', flex: 'none' }

export function renderTaskCenterElement(create, state, actions, strings) {
  const visibleCount = Math.max(0, state.count - (state.dismissedCount >= state.count ? state.count : state.dismissedCount))
  if (!visibleCount && !state.count) return null
  if (state.dismissedCount === state.count) return null
  return create('section', {
    'aria-label': strings.title, role: 'status',
    'data-paper-task-center': true,
    style: {
      position: 'fixed', left: '50%', bottom: '14px', transform: 'translateX(-50%)', zIndex: 900,
      width: 'min(440px, calc(100vw - 40px))', boxSizing: 'border-box', padding: '8px 12px',
      borderRadius: 'var(--dsw-radius-lg, 12px)', border: '1px solid var(--dsw-alias-border-l1, #d9dde2)',
      background: 'var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-base, #fff))', color: 'var(--dsw-alias-label-primary, inherit)',
      boxShadow: '0 8px 28px rgba(0,0,0,0.14)', font: '12px/1.45 inherit',
    },
  },
    create('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' } },
      create('button', {
        type: 'button', onClick: actions.toggleExpanded,
        'aria-expanded': String(Boolean(state.expanded)),
        style: { border: 0, background: 'transparent', color: 'inherit', padding: 0, font: 'inherit', fontWeight: 500, cursor: 'pointer', textAlign: 'left', minWidth: 0 },
      }, `${strings.activePrefix} ${visibleCount} ${strings.activeSuffix}${state.labels[0] ? ` · ${state.labels[0].slice(0, 28)}` : ''}`),
      create('div', { style: { display: 'flex', gap: '6px', flex: 'none' } },
        create('button', { type: 'button', onClick: actions.openLibrary, style: btnStyle }, strings.view),
        create('button', { type: 'button', onClick: actions.dismiss, 'aria-label': strings.dismiss, style: { ...btnStyle, border: 0 } }, '×'),
      ),
    ),
    state.expanded && state.labels.length
      ? create('ul', { style: { listStyle: 'none', margin: '6px 0 0', padding: '6px 0 0', borderTop: '1px solid var(--dsw-alias-border-l1, #d9dde2)', maxHeight: '180px', overflowY: 'auto' } },
        ...state.labels.map((label, index) => create('li', { key: `${index}:${label.slice(0, 16)}`, style: rowStyle },
          create('span', { 'aria-hidden': 'true' }, '◌'), create('span', { style: { minWidth: 0 } }, label))))
      : null,
  )
}

export function installPaperTaskCenter(ctx, { window, openLibrary }) {
  const slots = ctx.slots
  if (!slots?.inject || !slots?.register) return null
  const store = createTaskCenterStore()
  const t = ctx.locale?.bind ? ctx.locale.bind('paperLibrary') : undefined
  const tr = (key, zh) => { const v = typeof t === 'function' ? t(key) : undefined; return !v || v === key ? zh : v }
  const currentStrings = () => ({
    title: tr('task.title', '后台任务进度'), activePrefix: tr('task.activePrefix', '后台任务'), activeSuffix: tr('task.activeSuffix', '项进行中'),
    view: tr('task.view', '打开文献库'), dismiss: tr('task.dismiss', '收起任务提示'),
  })
  const onMessage = event => {
    if (event.origin !== window.location.origin || event.data?.version !== 1 || event.data?.type !== 'paper-library:task-summary') return
    // Only accept from a Paper Library iframe window.
    const iframes = window.document?.querySelectorAll?.('iframe') || []
    let trusted = false
    for (const el of iframes) {
      if (el.contentWindow === event.source && (el.getAttribute?.('src') || '').includes('/api/paper-library/')) { trusted = true; break }
    }
    if (!trusted) return
    store.applySummary({ count: event.data.count, labels: event.data.labels })
  }
  ctx.effect(() => {
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, 'paper-library: task center bridge')
  ctx.effect(() => slots.inject('shell.overlay', () => slots.register({
    name: 'shell.overlay', id: '@mappedinfo/dsh-paper-library/task-center', order: 60, locale: 'paperLibrary',
  }, () => {
    const state = useSyncExternalStore(cb => store.subscribe(cb), () => store.getSnapshot())
    return renderTaskCenterElement(createElement, state, {
      toggleExpanded: () => store.toggleExpanded(),
      dismiss: () => store.dismiss(),
      openLibrary: () => { try { openLibrary ? openLibrary() : ctx.sidebarRight?.openTab?.('paper-library') } catch { /* Sidebar unavailable. */ } },
    }, currentStrings())
  })), 'paper-library: native task center shell')
  return { store }
}
