/** Parent-side bridge for allowlisted iframe context menus, Undo toasts and workbench RPC. Pure JS, no React. */

const PAPER_ID = /^[A-Za-z0-9_-]{1,160}$/
const TARGET_KINDS = new Set(['paperLibraryPaper'])
const RPC_METHODS = new Set(['context.info', 'outline.list', 'outline.jump', 'jump'])

export function createIframeHostBridge({ window, contextMenus, setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = id => clearTimeout(id) }) {
  const origin = window.location.origin
  let active = true, lastActiveWin = null, counter = 0, sequence = 0
  const pending = new Map()

  function findPluginFrame(source) {
    if (!source) return null
    const iframes = window.document?.querySelectorAll?.('iframe') || []
    for (const el of iframes) {
      if (el.contentWindow !== source) continue
      const src = el.getAttribute?.('src') || ''
      if (!src.includes('/api/paper-library/')) return null
      return el
    }
    return null
  }

  function isFrameUsable(el) {
    if (!el || el.isConnected === false) return false
    const rect = el.getBoundingClientRect?.()
    return !rect || (rect.width > 0 && rect.height > 0)
  }

  function pickTargetFrame() {
    const iframes = Array.from(window.document?.querySelectorAll?.('iframe') || [])
      .filter(el => (el.getAttribute?.('src') || '').includes('/api/paper-library/') && isFrameUsable(el))
    if (!iframes.length) return null
    if (lastActiveWin) {
      const active = iframes.find(el => el.contentWindow === lastActiveWin)
      if (active) return active
    }
    // Prefer a visible library/reader workbench over slides if several are visible.
    iframes.sort((a, b) => (b.getBoundingClientRect?.().width || 0) - (a.getBoundingClientRect?.().width || 0))
    return iframes[0]
  }

  function onMessage(event) {
    if (!active || event.origin !== origin) return
    const data = event.data
    if (!data || typeof data !== 'object' || data.version !== 1) return

    if (data.type === 'paper-library:activity') {
      if (findPluginFrame(event.source)) lastActiveWin = event.source
      return
    }
    if (data.type === 'paper-library:host-contextmenu') {
      const frameEl = findPluginFrame(event.source)
      if (!frameEl || !contextMenus?.open) return
      if (!TARGET_KINDS.has(data.targetKind)) return
      const value = data.value
      if (data.targetKind === 'paperLibraryPaper') {
        if (!value || typeof value.paperId !== 'string' || !PAPER_ID.test(value.paperId)) return
      }
      const cleanValue = data.targetKind === 'paperLibraryPaper'
        ? { paperId: value.paperId, ...(typeof value.title === 'string' ? { title: value.title.slice(0, 300) } : {}) }
        : null
      const rect = frameEl.getBoundingClientRect?.() || { left: 0, top: 0 }
      const x = Number(data.x), y = Number(data.y)
      if (!Number.isFinite(x) || !Number.isFinite(y)) return
      lastActiveWin = event.source
      try { contextMenus.open({ kind: data.targetKind, value: cleanValue }, { x: Math.round(rect.left + x), y: Math.round(rect.top + y) }) } catch { /* Menu service tearing down. */ }
      return
    }
    if (data.type === 'paper-library:notify-undo') {
      const frameEl = findPluginFrame(event.source)
      if (!frameEl) return
      const targetWin = event.source
      const undoId = typeof data.undoId === 'string' ? data.undoId.slice(0, 64) : ''
      const text = String(data.text || '').slice(0, 300)
      if (!undoId || !text || !contextMenus?.notify) return
      try {
        contextMenus.notify(text, true, {
          label: data.label ? String(data.label).slice(0, 20) : '撤销',
          run: () => { try { targetWin.postMessage({ type: 'paper-library:undo-action', version: 1, undoId }, origin) } catch { /* Frame navigated away. */ } },
          failureLabel: '撤销失败，请重试',
        })
      } catch { /* Toast unavailable. */ }
      return
    }
    if (data.type === 'paper-library:rpc-response') {
      const entry = pending.get(data.requestId)
      if (!entry || entry.source !== event.source) return
      pending.delete(data.requestId)
      clearTimer(entry.timer)
      entry.signal?.removeEventListener?.('abort', entry.onAbort)
      if (data.ok) entry.resolve(data.result)
      else entry.reject(new Error(String(data.error || '工作台操作未完成').slice(0, 500)))
    }
  }

  function requestRpc(method, params = {}, { timeoutMs = 4000, signal } = {}) {
    if (!RPC_METHODS.has(method)) return Promise.reject(new Error('不支持的快速操作'))
    if (signal?.aborted) return Promise.reject(new Error('操作已取消'))
    const frameEl = pickTargetFrame()
    const target = frameEl?.contentWindow
    if (!target) return Promise.reject(new Error('当前没有打开可用的文献阅读或写作视图'))
    const requestId = `plrpc-${Date.now().toString(36)}-${++sequence}`
    return new Promise((resolve, reject) => {
      const entry = { resolve, reject, source: target, signal, timer: null, onAbort: null }
      entry.timer = setTimer(() => {
        pending.delete(requestId)
        signal?.removeEventListener?.('abort', entry.onAbort)
        reject(new Error('工作台响应超时，请稍后重试'))
      }, Math.max(200, Math.min(15000, timeoutMs)))
      entry.onAbort = () => {
        if (!pending.has(requestId)) return
        pending.delete(requestId)
        clearTimer(entry.timer)
        reject(new Error('操作已取消'))
      }
      signal?.addEventListener?.('abort', entry.onAbort, { once: true })
      pending.set(requestId, entry)
      try { target.postMessage({ type: 'paper-library:rpc-request', version: 1, requestId, method, params }, origin) }
      catch (error) { clearTimer(entry.timer); pending.delete(requestId); reject(error) }
    })
  }

  return {
    start() { window.addEventListener('message', onMessage); return this.dispose },
    dispose() {
      if (!active) return
      active = false
      window.removeEventListener('message', onMessage)
      for (const entry of pending.values()) { clearTimer(entry.timer); entry.reject(new Error('桥接已关闭')) }
      pending.clear()
    },
    requestRpc,
    async getContextKind() {
      try { const res = await requestRpc('context.info', {}, { timeoutMs: 2500 }); return res?.kind || 'library' } catch { return 'library' }
    },
    async listSymbols(query, signal) {
      const res = await requestRpc('outline.list', { query: String(query || '').slice(0, 200) }, { signal })
      return Array.isArray(res?.items) ? res.items : []
    },
    async jumpSymbol(item) {
      const res = await requestRpc('outline.jump', { id: String(item.symbolId || item.id) })
      if (res && res.ok === false) throw new Error(res.message || '无法跳转到该位置')
      return true
    },
    async jumpLocation(query) {
      return requestRpc('jump', { query: String(query || '').slice(0, 200) }, { timeoutMs: 8000 })
    },
    _pendingCount: () => pending.size,
  }
}
