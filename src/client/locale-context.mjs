export const LOCALE_MESSAGE_TYPE = 'paper-library:locale'
export const LOCALE_REQUEST_TYPE = 'paper-library:request-locale'

/** Collapse BCP-47 / language-pack ids into Paper Library's shipped dictionaries (zh or en). */
export function normalizeUiLocale(value) {
  const text = String(value || '').trim().toLowerCase()
  return text.startsWith('zh') ? 'zh' : 'en'
}

export function localePayload(value) {
  return { type: LOCALE_MESSAGE_TYPE, version: 1, locale: normalizeUiLocale(value), active: String(value || '') }
}

/** Push host locale to one plugin iframe and keep it updated via ctx.locale.subscribe. */
export function bindLocaleContext({ window, target, getLocale, subscribe }) {
  const origin = window.location.origin
  let active = true, last = ''
  const publish = force => {
    if (!active || !target) return
    const payload = localePayload(getLocale?.() || 'zh')
    const key = `${payload.locale}|${payload.active}`
    if (!force && key === last) return
    last = key
    try { target.postMessage(payload, origin) } catch { /* Frame navigated or closed. */ }
  }
  const receive = event => {
    if (!active || event.origin !== origin || event.source !== target) return
    if (event.data?.type === LOCALE_REQUEST_TYPE && event.data?.version === 1) publish(true)
  }
  window.addEventListener('message', receive)
  const unsubscribe = typeof subscribe === 'function' ? subscribe(() => publish(false)) : null
  publish(true)
  return () => {
    if (!active) return
    active = false
    window.removeEventListener('message', receive)
    try { unsubscribe?.() } catch { /* Subscription already disposed. */ }
  }
}
