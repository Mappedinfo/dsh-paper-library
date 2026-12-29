import { createElement as h, useEffect, useRef, useState } from 'react'

export async function apiRequest(action, args = {}) {
  const response = await fetch('/api/paper-library/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...args }) })
  const body = await response.json()
  if (!response.ok || !body.ok) throw Object.assign(new Error(body.error || 'Settings request failed'), { code: body.code })
  return body.result
}

export const settingsStyles = {
  muted: { color: 'var(--dsw-alias-label-secondary, #606771)', fontSize: '12px', lineHeight: 1.5 },
  control: { font: 'inherit', color: 'inherit', border: '1px solid var(--dsw-alias-border-l1, #d9dde2)', borderRadius: '7px', background: 'var(--dsw-alias-bg-base, transparent)', padding: '5px 8px', boxSizing: 'border-box', minWidth: 0, maxWidth: '100%' },
  group: { marginTop: '20px', minWidth: 0 },
  groupTitle: { fontSize: '14px', fontWeight: 600, margin: '0 0 4px', lineHeight: 1.5 },
  row: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(140px, auto)', alignItems: 'center', columnGap: '16px', rowGap: '6px', padding: '10px 0', borderTop: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))' },
  rowFirst: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(140px, auto)', alignItems: 'center', columnGap: '16px', rowGap: '6px', padding: '10px 0', borderTop: '0' },
  label: { display: 'block', fontWeight: 500, lineHeight: 1.5 },
  select: { font: 'inherit', color: 'inherit', border: '1px solid var(--dsw-alias-border-l1, #d9dde2)', borderRadius: '7px', background: 'var(--dsw-alias-bg-base, transparent)', padding: '5px 8px', boxSizing: 'border-box', minWidth: '140px', maxWidth: '100%' },
  textInput: { font: 'inherit', color: 'inherit', border: '1px solid var(--dsw-alias-border-l1, #d9dde2)', borderRadius: '7px', background: 'var(--dsw-alias-bg-base, transparent)', padding: '5px 8px', boxSizing: 'border-box', width: 'min(240px, 100%)', maxWidth: '100%', justifySelf: 'end' },
  checkbox: { margin: 0, flex: 'none', justifySelf: 'end', accentColor: 'var(--dsw-alias-brand-primary, #171a1f)' },
  button: { font: 'inherit', color: 'inherit', border: '1px solid var(--dsw-alias-border-l1, #d9dde2)', borderRadius: '7px', background: 'var(--dsw-alias-bg-base, transparent)', padding: '5px 10px', cursor: 'pointer', whiteSpace: 'nowrap' },
}

/** Local draft so typing never PATCHes per keystroke or loses the cursor on scope updates. */
export function DraftInput({ id, value, disabled, type = 'text', min, max, placeholder, style, onCommit, ...rest }) {
  const [draft, setDraft] = useState(String(value ?? ''))
  const lastSent = useRef(null)
  useEffect(() => { setDraft(String(value ?? '')); lastSent.current = null }, [value])
  const commit = async raw => {
    if (disabled) return false
    if (type === 'number') {
      const number = Number(raw)
      const next = Math.round(number)
      if (!String(raw).trim() || !Number.isFinite(number) || (min !== undefined && next < min) || (max !== undefined && next > max)) {
        setDraft(String(value ?? '')); return false
      }
      if (next === value) { setDraft(String(value ?? '')); return true }
      if (lastSent.current === next) return true
      lastSent.current = next
      const ok = await onCommit(next)
      if (ok === false) { lastSent.current = null; setDraft(String(value ?? '')) }
      return ok !== false
    }
    const next = String(raw).trim()
    if (next === String(value ?? '')) return true
    if (lastSent.current === next) return true
    lastSent.current = next
    const ok = await onCommit(next)
    if (ok === false) { lastSent.current = null; setDraft(String(value ?? '')) }
    return ok !== false
  }
  return h('input', { id, type, value: draft, disabled, min, max, placeholder, style, onChange: event => setDraft(event.currentTarget.value),
    onBlur: () => { void commit(draft) },
    onKeyDown: event => { if (event.key === 'Enter') { event.preventDefault(); void commit(draft) } },
    ...rest })
}

const routeKey = route => route?.provider && route?.model ? JSON.stringify({ provider: route.provider, model: route.model }) : ''
function parseRoute(key) {
  if (!key) return null
  try { const value = JSON.parse(key); return value?.provider && value?.model ? { provider: value.provider, model: value.model } : null } catch { return null }
}
const routeName = route => route ? `${route.provider} / ${route.model}` : ''
const scopeWritable = scope => scope?.status === 'ready' && scope?.mode === 'host' && !!scope?.writable && Number.isSafeInteger(scope?.revision)

/** Global paper model, reasoning effort and auxiliary model network rows in flat DSH row style. */
export function PaperLibraryModelAndNetworkSettings({ model, request = apiRequest, t }) {
  const [cardSnapshot, setCardSnapshot] = useState(() => model.getSnapshot())
  const [paper, setPaper] = useState(null)
  const [chosen, setChosen] = useState('')
  const [effort, setEffort] = useState('')
  const [efforts, setEfforts] = useState({ options: [], defaultEffort: undefined, loading: false, failed: false })
  const [modelSaving, setModelSaving] = useState(false)
  const [modelMessage, setModelMessage] = useState(null)
  const [network, setNetwork] = useState(null)
  const [networkError, setNetworkError] = useState('')
  const [networkBusy, setNetworkBusy] = useState('')
  const [probes, setProbes] = useState({})
  const [translation, setTranslation] = useState(null)
  const effortTicket = useRef(0)
  const disposedRef = useRef(false)

  useEffect(() => {
    const refresh = () => setCardSnapshot(model.getSnapshot())
    const unsubscribe = model.subscribe(refresh)
    refresh()
    return unsubscribe
  }, [model])

  const loadEfforts = async (route, savedEffort = '') => {
    const ticket = ++effortTicket.current
    setEfforts({ options: [], defaultEffort: undefined, loading: !!route, failed: false })
    if (!route) return
    try {
      const result = await request('paper_model_efforts', { model: route })
      if (disposedRef.current || ticket !== effortTicket.current) return
      setEfforts({ options: result.efforts || [], defaultEffort: result.defaultEffort, loading: false, failed: false })
      if (savedEffort && !(result.efforts || []).some(item => item.id === savedEffort)) setEffort(savedEffort)
    } catch (error) {
      if (disposedRef.current || ticket !== effortTicket.current) return
      setEfforts({ options: [], defaultEffort: undefined, loading: false, failed: true })
      setModelMessage({ text: error?.message || t('model.failed'), error: true })
    }
  }

  const loadPaper = async () => {
    try {
      const result = await request('paper_model_get', {})
      if (disposedRef.current) return
      setPaper(result)
      const saved = result.value?.model || null
      setChosen(routeKey(saved))
      setEffort(saved?.reasoningEffort || '')
      setModelMessage(null)
      await loadEfforts(saved ? { provider: saved.provider, model: saved.model } : null)
    } catch (error) {
      if (!disposedRef.current) setModelMessage({ text: error?.message || t('model.failed'), error: true })
    }
  }

  const loadNetwork = async () => {
    try {
      const result = await request('model_network_get', {})
      if (disposedRef.current) return
      setNetwork(result); setNetworkError('')
    } catch (error) { if (!disposedRef.current) setNetworkError(error?.message || t('network.failed')) }
  }

  useEffect(() => {
    disposedRef.current = false
    void loadPaper()
    void loadNetwork()
    return () => { disposedRef.current = true; effortTicket.current++ }
  }, [request])

  const scopeSnapshot = cardSnapshot?.scope || {}
  const scopeValues = scopeSnapshot.value || {}
  const scopeDisabled = !scopeWritable(scopeSnapshot) || cardSnapshot?.state === 'saving'
  const models = paper?.models || []
  const modelGroups = new Map()
  for (const item of models) {
    const key = item.provider_name || item.provider
    if (!modelGroups.has(key)) modelGroups.set(key, [])
    modelGroups.get(key).push(item)
  }
  const modelChoices = new Set(models.map(item => routeKey({ provider: item.provider, model: item.id })))
  const chosenMissing = !!chosen && !modelChoices.has(chosen)
  const effortChoices = new Set(efforts.options.map(item => item.id))
  const effortMissing = !!effort && !efforts.loading && !effortChoices.has(effort)
  const defaultEffortOption = efforts.options.find(item => item.id === efforts.defaultEffort)
  const effectiveEffort = paper?.effective_effort_label || paper?.effective_model?.reasoningEffort
  const modeOptions = [['direct', t('network.direct')], ['proxy', t('network.proxy')], ['system', t('system')]]

  const saveModel = async () => {
    if (modelSaving || !paper?.writable || chosenMissing || effortMissing) return
    const route = parseRoute(chosen)
    setModelSaving(true)
    setModelMessage({ text: t('model.saving'), error: false })
    try {
      const result = await request('paper_model_update', { expected_revision: paper.revision, model: route ? { ...route, ...(effort ? { reasoningEffort: effort } : {}) } : null })
      setPaper(result)
      const saved = result.value?.model || null
      setChosen(routeKey(saved))
      setEffort(saved?.reasoningEffort || '')
      setModelMessage({ text: t('model.saved'), error: false })
    } catch (error) {
      setModelMessage({ text: error?.message || t('model.failed'), error: true })
    } finally { setModelSaving(false) }
  }

  const probeProvider = async id => {
    if (networkBusy || network?.available === false) return
    setNetworkBusy(`probe:${id}`)
    try {
      const result = await request('model_network_probe', { provider: id })
      setProbes(previous => ({ ...previous, [id]: { message: result.message || String(result.http_status || ''), error: result.reachable === false } }))
    } catch (error) {
      setProbes(previous => ({ ...previous, [id]: { message: error?.message || t('network.failed'), error: true } }))
    } finally { setNetworkBusy('') }
  }

  const testTranslation = async () => {
    if (networkBusy || network?.available === false) return
    setNetworkBusy('translation')
    setTranslation({ text: t('network.testing'), error: false })
    try {
      const result = await request('model_translation_probe', {})
      setTranslation({ text: result.text || result.message || t('network.translationOk'), error: false })
    } catch (error) {
      setTranslation({ text: error?.message || t('network.failed'), error: true })
    } finally { setNetworkBusy('') }
  }

  const row = (key, labelText, hintText, control, first = false) => h('div', { key, 'data-setting-key': key, style: first ? settingsStyles.rowFirst : settingsStyles.row },
    h('div', { style: { minWidth: 0 } },
      labelText ? h('label', { htmlFor: key, style: settingsStyles.label }, labelText) : null,
      hintText ? h('p', { id: `${key}-hint`, style: { ...settingsStyles.muted, margin: '3px 0 0' } }, hintText) : null),
    control)

  const globalModelSelect = h('select', {
    id: 'paper-model-global', 'data-paper-model-select': true, value: chosen, disabled: modelSaving || !paper?.writable,
    'aria-label': t('model.label'), 'aria-describedby': 'paper-model-global-hint', style: { ...settingsStyles.select, width: 'min(300px, 100%)', justifySelf: 'end' },
    onChange: event => { const next = event.currentTarget.value; setChosen(next); setEffort(''); setModelMessage(null); void loadEfforts(parseRoute(next)) },
  },
  h('option', { value: '' }, t('model.default')),
  chosenMissing ? h('option', { value: chosen, disabled: true }, `${routeName(parseRoute(chosen))} (${t('model.unavailable')})`) : null,
  ...[...modelGroups].map(([groupLabel, items]) => h('optgroup', { key: groupLabel, label: groupLabel },
    ...items.map(item => {
      const value = routeKey({ provider: item.provider, model: item.id })
      return h('option', { key: value, value }, item.name || item.id)
    }))))

  const effortSelect = h('select', {
    id: 'paper-model-effort', value: effort, disabled: modelSaving || !chosen || efforts.loading || !paper?.writable,
    'aria-label': t('model.effort'), 'aria-describedby': 'paper-model-effort-hint', style: { ...settingsStyles.select, width: 'min(300px, 100%)', justifySelf: 'end' },
    onChange: event => { setEffort(event.currentTarget.value); setModelMessage(null) },
  },
  h('option', { value: '' }, defaultEffortOption ? `${t('model.effort.default')} (${defaultEffortOption.name || defaultEffortOption.id})` : t('model.effort.default')),
  effortMissing ? h('option', { value: effort, disabled: true }, `${effort} (${t('model.unavailable')})`) : null,
  ...efforts.options.map(item => h('option', { key: item.id, value: item.id }, item.name || item.id)))

  const modelGroup = h('section', { style: settingsStyles.group },
    h('h3', { style: settingsStyles.groupTitle }, t('model.group')),
    h('p', { style: { ...settingsStyles.muted, margin: '0 0 4px' } }, t('model.hint')),
    row('paper-model-global', t('model.label'), t('model.label.hint'),
      h('div', { style: { display: 'grid', gap: '6px', justifyItems: 'end', minWidth: 0 } },
        globalModelSelect,
        paper?.effective_model ? h('span', { style: settingsStyles.muted }, `${t('model.effective')}: ${routeName(paper.effective_model)}${effectiveEffort ? ` · ${effectiveEffort}` : ''}`) : null,
        paper?.warning ? h('span', { role: 'status', style: settingsStyles.muted }, paper.warning) : null), true),
    row('paper-model-effort', t('model.effort'), effortMissing ? t('model.effort.unavailableHint') : !chosen || (!efforts.loading && !efforts.failed && !efforts.options.length) ? t('model.effort.none') : t('model.effort.hint'), effortSelect),
    h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center', padding: '10px 0', borderTop: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))' } },
      h('button', { type: 'button', 'data-model-save': true, style: settingsStyles.button, disabled: modelSaving || !paper?.writable || efforts.loading || chosenMissing || effortMissing, onClick: () => { void saveModel() } }, t('model.save')),
      h('button', { type: 'button', style: settingsStyles.button, disabled: modelSaving, onClick: () => { void loadPaper(); void loadNetwork() } }, t('model.reload')),
      modelMessage ? h('span', { role: modelMessage.error ? 'alert' : 'status', style: { ...settingsStyles.muted, color: modelMessage.error ? 'var(--dsw-alias-state-error-primary, #b33939)' : settingsStyles.muted.color } }, modelMessage.text) : null))

  const providerRows = (network?.providers || []).map(provider => {
    const key = `network_${provider.id}`
    const probe = probes[provider.id]
    return h('div', { key: provider.id, 'data-network-provider': provider.id, style: settingsStyles.row },
      h('div', { style: { minWidth: 0 } },
        h('label', { htmlFor: `paper-library-setting-${key}`, style: settingsStyles.label }, provider.name || provider.id),
        provider.hosts?.length ? h('p', { id: `paper-library-setting-${key}-hint`, style: { ...settingsStyles.muted, margin: '3px 0 0' } }, provider.hosts.join(', ')) : null),
      h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', justifyContent: 'flex-end' } },
        h('select', { id: `paper-library-setting-${key}`, value: scopeValues[key] ?? provider.mode ?? 'system', disabled: scopeDisabled, 'aria-label': provider.name || provider.id, style: settingsStyles.select,
          onChange: event => { void model.set(key, event.currentTarget.value) } },
          ...modeOptions.map(([value, text]) => h('option', { key: value, value }, text))),
        h('button', { type: 'button', 'data-network-probe': provider.id, style: settingsStyles.button, disabled: !!networkBusy || network?.available === false, onClick: () => { void probeProvider(provider.id) } },
          networkBusy === `probe:${provider.id}` ? t('network.probing') : t('network.probe')),
        probe ? h('span', { role: probe.error ? 'alert' : 'status', style: settingsStyles.muted }, probe.message) : null))
  })

  const networkGroup = h('section', { style: settingsStyles.group },
    h('h3', { style: settingsStyles.groupTitle }, t('network.title')),
    h('p', { style: { ...settingsStyles.muted, margin: '0 0 4px' } }, t('network.hint')),
    networkError ? h('p', { role: 'alert', style: { ...settingsStyles.muted, color: 'var(--dsw-alias-state-error-primary, #b33939)' } }, networkError) : null,
    network && network.available === false ? h('p', { role: 'status', style: { ...settingsStyles.muted, margin: '4px 0' } }, network.warning || t('network.unavailable')) : null,
    network?.warning && network.available !== false ? h('p', { style: { ...settingsStyles.muted, margin: '4px 0' } }, network.warning) : null,
    row('paper-library-setting-network_proxy_url', t('network_proxy_url'), `${t('network_proxy_url.hint')}${network?.proxy_url ? ` · ${t('network.detected')}: ${network.proxy_url}${network.proxy_source ? ` (${network.proxy_source})` : ''}` : ''}`,
      h(DraftInput, { id: 'paper-library-setting-network_proxy_url', type: 'text', value: scopeValues.network_proxy_url ?? network?.proxy_url ?? '', disabled: scopeDisabled || (network !== null && network.available === false),
        placeholder: t('network_proxy_url.placeholder'), style: settingsStyles.textInput, 'aria-describedby': 'paper-library-setting-network_proxy_url-hint', 'data-network-proxy-url': true,
        onCommit: next => model.set('network_proxy_url', next) }), true),
    ...providerRows,
    h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center', padding: '10px 0', borderTop: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))' } },
      h('button', { type: 'button', 'data-network-translation': true, style: settingsStyles.button, disabled: !!networkBusy || !network || network.available === false, onClick: () => { void testTranslation() } },
        networkBusy === 'translation' ? t('network.testing') : t('network.testTranslation')),
      translation ? h('span', { role: translation.error ? 'alert' : 'status', style: { ...settingsStyles.muted, color: translation.error ? 'var(--dsw-alias-state-error-primary, #b33939)' : settingsStyles.muted.color } }, translation.text) : null))

  return h('section', { 'aria-label': t('model.group'), style: { minWidth: 0 } }, modelGroup, networkGroup)
}
