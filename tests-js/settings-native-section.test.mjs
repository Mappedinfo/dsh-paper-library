import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { RESOURCE_FIELDS } from '../src/resource-policy.mjs'

const require = createRequire(import.meta.url)
const { JSDOM } = require('jsdom')
const rootDir = fileURLToPath(new URL('../', import.meta.url))

const compiled = await build({
  stdin: {
    contents: `import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { registerPaperLibrarySettings } from './src/client/settings.mjs'
export function mountSection(el, ctx, win) {
  let section
  ctx.slots = {
    inject: (name, callback) => callback(),
    register: (def, render) => { if (def.name === 'settings.section') section = { def, render }; return () => {} },
  }
  const disposers = []
  const locales = {}
  ctx.effect = callback => { disposers.push(callback()) }
  ctx.locale = {
    register: (ns, copy) => { locales[ns] = copy.zh || copy; return () => {} },
    bind: ns => key => locales[ns]?.[key] ?? key,
  }
  registerPaperLibrarySettings(ctx, win)
  const root = createRoot(el)
  const render = () => flushSync(() => root.render(section.render(section.def.inject())))
  render()
  return {
    render,
    unmount: () => { flushSync(() => root.unmount()); for (const dispose of disposers.reverse()) dispose?.() },
  }
}`,
    resolveDir: rootDir,
  },
  format: 'iife',
  globalName: 'SettingsNativeTest',
  platform: 'browser',
  bundle: true,
  write: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'silent',
})

const modelDefaults = {
  auto_analysis: true, analysis_fill: true, auto_review: true, 'auto-paper-conversation': false, 'reading-panel-side': 'left',
  ui_palette: 'system', ui_language: 'system', annotation_font_size: 14, reading_distribution_enabled: false, reading_distribution_mode: 'density',
  reading_distribution_ai: true, reading_distribution_smoothing: 3, resource_profile: 'custom',
  resource_memory_mb: 512, resource_preview_mb: 48, resource_batch_pages: 2, resource_batch_gap_ms: 1000,
  resource_paper_index_mb: 64, resource_library_index_mb: 1024, resource_disk_reserve_mb: 512,
  network_opencode_go: 'proxy', network_deepseek: 'direct', network_glm: 'direct', network_kimi: 'direct', network_proxy_url: '',
  sync_config: '', external_sources: '',
}

function setControlValue(w, element, value) {
  const proto = Object.getPrototypeOf(element)
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(element, value)
  element.dispatchEvent(new w.Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
}

async function waitFor(check, label, timeout = 4000) {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    if (check()) return
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  throw new Error(`Timed out waiting for: ${label}`)
}

function backendFixture({ effortBehavior } = {}) {
  const calls = []
  let settingsRevision = 1
  let descriptor = { backend: 'dsh', available: true, writable: true, revision: `sr-${settingsRevision}`, value: { ...modelDefaults }, user: {}, base: { ...modelDefaults }, resource_fields: RESOURCE_FIELDS, resource_profiles: {} }
  let paperModel = {
    models: [{ provider: 'openai', id: 'gpt-x', name: 'GPT X' }, { provider: 'anthropic', id: 'claude-x', name: 'Claude X' }],
    value: { model: { provider: 'openai', model: 'gpt-x', reasoningEffort: 'medium' } }, revision: 'pm-1',
    effective_model: { provider: 'openai', model: 'gpt-x', reasoningEffort: 'medium' }, effective_effort_label: 'Medium', warning: '', writable: true,
  }
  let language = { value: { model: null, translate_prompt: '保留术语', polish_prompt: '简洁', target_language: 'auto' }, revision: 3,
    models: [{ provider: 'host', id: 'mini', name: 'Mini' }], default_model: { provider: 'host', model: 'main' }, translation_default_model: { provider: 'host', model: 'mini' } }
  const effortsCalls = []
  const fetch = async (url, init) => {
    assert.equal(url, '/api/paper-library/api')
    const input = JSON.parse(init.body)
    calls.push(input)
    let result
    if (input.action === 'settings_get') result = descriptor
    else if (input.action === 'settings_update') {
      settingsRevision++
      descriptor = { ...descriptor, revision: `sr-${settingsRevision}`, value: { ...descriptor.value, ...input.patch }, user: { ...descriptor.user, ...input.patch } }
      result = descriptor
    } else if (input.action === 'settings_reset') {
      settingsRevision++
      descriptor = { ...descriptor, revision: `sr-${settingsRevision}`, value: { ...descriptor.base }, user: {} }
      result = descriptor
    } else if (input.action === 'paper_model_get') result = paperModel
    else if (input.action === 'paper_model_efforts') {
      effortsCalls.push(input)
      if (effortBehavior) result = await effortBehavior(input)
      else if (input.model.model === 'claude-x') result = { efforts: [{ id: 'high', name: 'High' }], defaultEffort: 'high' }
      else result = { efforts: [{ id: 'low', name: 'Low' }, { id: 'medium', name: 'Medium' }], defaultEffort: 'low' }
    } else if (input.action === 'paper_model_update') {
      assert.equal(input.expected_revision, paperModel.revision)
      paperModel = { ...paperModel, revision: 'pm-2', value: { model: input.model }, effective_model: input.model }
      result = paperModel
    } else if (input.action === 'model_network_get') result = {
      providers: [
        { id: 'deepseek', name: 'DeepSeek', hosts: ['api.deepseek.com'], mode: 'direct' },
        { id: 'glm', name: 'GLM', hosts: ['open.bigmodel.cn'], mode: 'direct' },
      ], available: true, proxy_url: '', proxy_source: '未检测到代理', warning: '',
    }
    else if (input.action === 'model_network_probe') result = { provider: input.provider, mode: 'direct', reachable: true, http_status: 200, message: `synthetic reachable ${input.provider}` }
    else if (input.action === 'model_translation_probe') result = { text: '合成翻译结果' }
    else if (input.action === 'language_settings_get') result = language
    else if (input.action === 'language_settings_update') {
      assert.equal(input.expected_revision, language.revision)
      language = { ...language, revision: language.revision + 1, value: input.value }
      result = language
    } else if (input.action === 'export_library') {
      assert.equal(input.format, 'biblatex')
      result = { text: '@article{synthetic, title={Synthetic}}', filename: 'synthetic.bib', mime: 'application/x-bibtex', count: 1 }
    } else throw new Error(`Unexpected action ${input.action}`)
    return { ok: true, status: 200, json: async () => ({ ok: true, result }) }
  }
  return { fetch, calls, effortsCalls }
}

async function environment(t, options = {}) {
  const dom = new JSDOM('<!doctype html><div id="host"></div>', { runScripts: 'outside-only', url: 'https://synthetic.invalid/' })
  const w = dom.window
  const backend = backendFixture(options)
  w.fetch = backend.fetch
  w.TextDecoder = TextDecoder
  const createdUrls = [], revokedUrls = [], anchorClicks = []
  w.URL.createObjectURL = blob => { createdUrls.push(blob); return `blob:synthetic-${createdUrls.length}` }
  w.URL.revokeObjectURL = url => { revokedUrls.push(url) }
  w.HTMLAnchorElement.prototype.click = function () { anchorClicks.push({ href: this.href, download: this.download }) }
  w.eval(compiled.outputFiles[0].text)
  const el = w.document.getElementById('host')
  const handle = w.SettingsNativeTest.mountSection(el, { locale: {}, effect: () => {} }, w)
  t.after(() => { handle.unmount(); dom.window.close() })
  return { w, doc: w.document, el, backend, createdUrls, revokedUrls, anchorClicks, handle }
}

test('settings.section renders full native groups without card-in-card chrome and commits drafts on blur', async t => {
  const { w, doc, el, backend, createdUrls, revokedUrls, anchorClicks } = await environment(t)

  await waitFor(() => doc.querySelector('#paper-library-setting-network_glm') && doc.querySelector('select[data-paper-model-select] optgroup') && doc.querySelectorAll('textarea').length === 2, 'native controls loaded')

  for (const id of ['auto_review', 'sync_config', 'external_sources', 'resource_profile', 'resource_memory_mb', 'network_proxy_url', 'network_deepseek', 'network_glm']) {
    assert.ok(doc.getElementById(`paper-library-setting-${id}`), `missing control ${id}`)
  }
  assert.ok(doc.querySelector('button[data-export-library]'), 'export button present')
  assert.ok(doc.querySelector('select[data-paper-model-select]'), 'global model select present')
  assert.equal(doc.querySelectorAll('fieldset').length, 0, 'no fieldset card-in-card anywhere in section')

  const card = doc.querySelector('[data-paper-library-settings]')
  assert.equal(card.style.border, '')
  assert.equal(card.style.borderRadius, '')
  assert.equal(card.style.background, '')
  assert.ok(card.style.padding === '0' || card.style.padding === '0px')
  assert.equal(el.firstElementChild.style.maxWidth, '760px')

  const syncInput = doc.getElementById('paper-library-setting-sync_config')
  assert.equal(syncInput.type, 'text')
  const updatesBefore = backend.calls.filter(call => call.action === 'settings_update').length
  setControlValue(w, syncInput, '  /tmp/sync-config.json  ')
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(backend.calls.filter(call => call.action === 'settings_update').length, updatesBefore, 'typing does not PATCH per keystroke')
  syncInput.dispatchEvent(new w.Event('focusout', { bubbles: true }))
  await waitFor(() => backend.calls.some(call => call.action === 'settings_update' && call.patch.sync_config === '/tmp/sync-config.json'), 'sync_config committed on blur')
  await waitFor(() => !doc.getElementById('paper-library-setting-resource_memory_mb').disabled, 'card idle after sync_config save')

  const memoryInput = doc.getElementById('paper-library-setting-resource_memory_mb')
  assert.equal(memoryInput.disabled, false, 'custom profile enables resource numeric inputs')
  const beforeMemory = backend.calls.filter(call => call.action === 'settings_update').length
  setControlValue(w, memoryInput, '768')
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(backend.calls.filter(call => call.action === 'settings_update').length, beforeMemory, 'numeric typing does not PATCH per keystroke')
  memoryInput.dispatchEvent(new w.Event('focusout', { bubbles: true }))
  await waitFor(() => backend.calls.some(call => call.action === 'settings_update' && call.patch.resource_memory_mb === 768), 'resource numeric committed on blur')

  // Global model + effort flow.
  const modelSelect = doc.querySelector('select[data-paper-model-select]')
  assert.equal(modelSelect.value, JSON.stringify({ provider: 'openai', model: 'gpt-x' }))
  await waitFor(() => doc.getElementById('paper-model-effort').value === 'medium', 'saved effort selected')
  setControlValue(w, modelSelect, JSON.stringify({ provider: 'anthropic', model: 'claude-x' }))
  await waitFor(() => doc.getElementById('paper-model-effort').querySelectorAll('option').length >= 2 && !doc.getElementById('paper-model-effort').disabled, 'efforts loaded for new model')
  setControlValue(w, doc.getElementById('paper-model-effort'), 'high')
  doc.querySelector('button[data-model-save]').click()
  await waitFor(() => backend.calls.some(call => call.action === 'paper_model_update' && call.model?.model === 'claude-x' && call.model?.reasoningEffort === 'high'), 'global model saved with effort')
  await waitFor(() => doc.body.textContent.includes('全局模型已保存'), 'global model saved status rendered')

  // Network provider route, probe and translation test.
  setControlValue(w, doc.getElementById('paper-library-setting-network_deepseek'), 'proxy')
  await waitFor(() => backend.calls.some(call => call.action === 'settings_update' && call.patch.network_deepseek === 'proxy'), 'provider network mode saved via model.set')

  doc.querySelector('button[data-network-probe="deepseek"]').click()
  await waitFor(() => doc.body.textContent.includes('synthetic reachable deepseek'), 'network probe message rendered inline')

  doc.querySelector('button[data-network-translation]').click()
  await waitFor(() => doc.body.textContent.includes('合成翻译结果'), 'translation probe result rendered')

  // Export triggers browser download lifecycle.
  doc.querySelector('button[data-export-library]').click()
  await waitFor(() => anchorClicks.length === 1 && revokedUrls.length === 1, 'download link clicked and URL revoked')
  assert.equal(anchorClicks[0].download, 'synthetic.bib')
  assert.equal(anchorClicks[0].href, 'blob:synthetic-1')
  assert.equal(createdUrls.length, 1)

  // Language prompt fields remain intact and save through their own revision.
  const translateArea = [...doc.querySelectorAll('textarea')].find(node => node.value === '保留术语')
  assert.ok(translateArea, 'language translate prompt field present')
  setControlValue(w, translateArea, '保留术语与引用格式')
  const saveLanguage = [...doc.querySelectorAll('button')].find(node => node.textContent === '保存语言设置')
  assert.ok(saveLanguage && !saveLanguage.disabled)
  saveLanguage.click()
  await waitFor(() => backend.calls.some(call => call.action === 'language_settings_update' && call.value?.translate_prompt === '保留术语与引用格式'), 'language settings saved')
})

test('effort loading ignores stale responses and marks saved unavailable effort as disabled with hint', async t => {
  const pending = new Map()
  const { w, doc } = await environment(t, {
    effortBehavior: input => {
      if (input.model.model === 'gpt-x') return new Promise(resolve => pending.set('first', resolve))
      if (input.model.model === 'claude-x') return Promise.resolve({ efforts: [{ id: 'max', name: 'Max effort' }], defaultEffort: 'max' })
      return Promise.resolve({ efforts: [{ id: 'low', name: 'Low' }], defaultEffort: 'low' })
    },
  })
  await waitFor(() => doc.querySelector('select[data-paper-model-select]'), 'model select mounted')
  const modelSelect = doc.querySelector('select[data-paper-model-select]')
  await waitFor(() => pending.has('first'), 'initial effort request pending')

  // Switch to claude-x (fast), then switch to a third request to supersede everything before claude-x resolves is not needed;
  // first gpt-x response arrives after claude-x's list and must be discarded.
  setControlValue(w, modelSelect, JSON.stringify({ provider: 'anthropic', model: 'claude-x' }))
  await waitFor(() => [...doc.getElementById('paper-model-effort').querySelectorAll('option')].some(option => option.value === 'max'), 'latest model effort option rendered')
  pending.get('first')({ efforts: [{ id: 'stale-only', name: 'Stale option' }], defaultEffort: 'stale-only' })
  await new Promise(resolve => setTimeout(resolve, 60))
  const effortOptions = [...doc.getElementById('paper-model-effort').querySelectorAll('option')].map(option => option.value)
  assert.ok(effortOptions.includes('max') && !effortOptions.includes('stale-only'), 'stale effort response ignored')
  assert.equal(doc.getElementById('paper-model-effort').value, '', 'changing model resets effort to model default')
})

test('saved effort outside supported list renders disabled option and hint', async t => {
  const { doc } = await environment(t, {
    effortBehavior: () => ({ efforts: [{ id: 'low', name: 'Low' }], defaultEffort: 'low' }),
  })
  await waitFor(() => doc.getElementById('paper-model-effort')?.querySelector('option[disabled]'), 'unavailable saved effort option disabled')
  const effortSelect = doc.getElementById('paper-model-effort')
  const disabledOption = effortSelect.querySelector('option[disabled]')
  assert.equal(disabledOption.value, 'medium', 'initial fixture saves medium effort, which is missing from supported list')
  assert.equal(effortSelect.value, 'medium')
  assert.ok(doc.body.textContent.includes('已保存的推理强度当前不可用'))
  const saveButton = doc.querySelector('button[data-model-save]')
  assert.equal(saveButton.disabled, true, 'cannot save an unavailable effort selection silently')
})

