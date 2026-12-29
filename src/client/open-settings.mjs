/** Accept a host-settings jump only from the same-origin plugin iframe this listener is bound to. */
export function bindOpenHostSettings({ window, target, ctx }) {
  const origin = window.location.origin
  const receive = event => {
    if (event.origin !== origin || event.source !== target || event.data?.type !== 'paper-library:open-host-settings'
      || event.data?.version !== 1 || event.data?.section !== 'paper-library') return
    try {
      const navigation = ctx?.get?.('settingsNavigation')
      Promise.resolve(navigation?.open({ section: 'paper-library' })).catch(() => {})
    } catch { /* The host service may be absent or torn down; ignore. */ }
  }
  window.addEventListener('message', receive)
  return () => window.removeEventListener('message', receive)
}
