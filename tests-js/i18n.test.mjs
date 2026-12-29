import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { bindLocaleContext, localePayload, normalizeUiLocale } from '../src/client/locale-context.mjs'

const i18nSource = await readFile(new URL('../web/i18n.js', import.meta.url), 'utf8')

function makeElement(tag = 'div', text = '', attrs = {}) {
  const attrMap = new Map(Object.entries(attrs))
  const el = {
    tagName: tag.toUpperCase(), textContent: text, children: [], childNodes: text ? [{ nodeType: 3, nodeValue: text }] : [],
    value: attrs.value || '', parentElement: null, listeners: {},
    setAttribute(k, v) { attrMap.set(k, String(v)); if (k === 'value') el.value = String(v) },
    getAttribute(k) { return attrMap.has(k) ? attrMap.get(k) : null },
    hasAttribute(k) { return attrMap.has(k) },
    removeAttribute(k) { attrMap.delete(k) },
    addEventListener(type, fn) { (el.listeners[type] ||= []).push(fn) },
    matches(selector) {
      return selector.split(',').some(part => matchSimple(el, part.trim()))
    },
    querySelectorAll(selector) {
      const out = []
      const visit = node => {
        for (const c of node.children || []) { if (matchSelectorList(c, selector)) out.push(c); visit(c) }
      }
      visit(el)
      return out
    },
  }
  return el
}
function matchSimple(el, sel) {
  if (!el) return false
  if (sel.startsWith('[') && sel.endsWith(']')) {
    const name = sel.slice(1, -1).split('=')[0]
    return el.hasAttribute(name)
  }
  return el.tagName.toLowerCase() === sel.toLowerCase()
}
function matchSelectorList(el, selector) {
  return selector.split(',').some(s => matchSimple(el, s.trim()))
}

function bootI18n({ storage = {}, hostWindow = false, readyState = 'complete' } = {}) {
  const messages = []
  const windowListeners = {}
  const store = { ...storage }
  const root = makeElement('html')
  const body = makeElement('body')
  root.appendChild = c => { c.parentElement = root; root.children.push(c); root.childNodes.push(...(c.childNodes || [])) }
  body.appendChild = c => { c.parentElement = body; body.children.push(c); body.childNodes.push(...(c.childNodes || [])) }
  root.appendChild(body)
  const allEls = []
  const track = el => { allEls.push(el); for (const c of el.children) track(c) }
  const origBodyAppend = body.appendChild
  body.appendChild = c => { origBodyAppend(c); track(c) }
  const origElAppend = (parent) => (c) => { c.parentElement = parent; parent.children.push(c); parent.childNodes.push(...(c.childNodes || [])); track(c) }
  // Track nested creation helper via document.createElement wrapper
  const doc = {
    documentElement: root, body, readyState,
    createElement: tag => { const el = makeElement(tag); track(el); return el },
    querySelectorAll: selector => allEls.filter(el => matchSelectorList(el, selector)),
    addEventListener: () => {},
  }
  const win = {
    document: doc,
    location: { origin: 'http://localhost:3080' },
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v) } },
    addEventListener: (type, fn) => { (windowListeners[type] ||= []).push(fn) },
    parent: hostWindow ? { postMessage: msg => messages.push(msg) } : null,
  }
  if (!hostWindow) win.parent = win
  const ctx = { window: win, globalThis: win, setTimeout: (fn) => { fn(); return 1 }, clearTimeout: () => {}, WeakMap, console }
  vm.runInNewContext(i18nSource, ctx)
  return { api: win.PaperI18n, win, doc, body, store, messages, windowListeners, make: tag => { const el = makeElement(tag); track(el); return el } }
}

test('i18n defaults to Chinese verbatim and translates exact strings/templates in English with lossless round trip', () => {
  const h = bootI18n()
  const { api } = h
  assert.equal(api.getLocale(), 'zh')
  assert.equal(api.t('项目位置（文件夹）'), '项目位置（文件夹）')
  assert.equal(api.t('编译：{path}', { path: 'main.tex' }), '编译：main.tex')

  const btn = h.make('button')
  api.mark(btn, '选择文件夹…')
  const opt = h.make('option')
  opt.textContent = '自动编译'
  opt.setAttribute('value', 'auto')
  opt.value = 'auto'
  api.mark(opt, '自动编译')
  bodyAppend(h.body, btn); bodyAppend(h.body, opt)

  api.setLocale('en')
  assert.equal(api.getLocale(), 'en')
  assert.equal(btn.textContent, 'Choose folder…')
  assert.equal(opt.textContent, 'Auto-compile')
  assert.equal(opt.value, 'auto', 'translating option text never alters option value')
  assert.equal(api.t('编译：{path}', { path: 'review/main.tex' }), 'Entry: review/main.tex')
  assert.equal(api.t('含 3 个错误构建 · 预览可能不完整'), 'Built with 3 errors · preview may be incomplete')
  assert.equal(api.t('关闭'), 'Close')

  api.setLocale('system')
  assert.equal(api.getLocale(), 'zh')
  assert.equal(btn.textContent, '选择文件夹…')
  assert.equal(opt.textContent, '自动编译')
})

function bodyAppend(body, el) {
  el.parentElement = body
  body.children.push(el)
  body.childNodes.push({ nodeType: 1 })
  for (const n of el.childNodes || []) { void n }
}

test('i18n never overwrites externally updated dynamic labels once bound', () => {
  const h = bootI18n()
  const label = h.make('button')
  label.textContent = '阅读'
  bodyAppend(h.body, label)
  h.api.mark(label, '阅读')
  h.api.applyDom(h.doc)
  h.api.setLocale('en')
  assert.equal(label.textContent, 'Read')

  // Simulate module code changing the label dynamically (like count or state toggle)
  label.textContent = '自定义动态状态 42'
  h.api.applyDom(h.doc)
  assert.equal(label.textContent, '自定义动态状态 42', 'externally changed label is released from i18n binding')
  assert.equal(label.getAttribute('data-i18n'), null)

  const titleBtn = h.make('button')
  titleBtn.textContent = '论文标题示例'
  bodyAppend(h.body, titleBtn)
  titleBtn.setAttribute('data-i18n', '阅读')
  h.api.applyDom(h.doc)
  assert.equal(titleBtn.textContent, '论文标题示例', 'first-sight element showing non-source text is never clobbered')
})

test('i18n priority: settings override beats host locale; host bridge messages update and validate origin', () => {
  const h = bootI18n({ hostWindow: true })
  const { api } = h
  assert.equal(api.getLocale(), 'zh', 'embedded iframe defaults to Chinese until host bridge or setting says otherwise')
  assert.ok(h.messages.some(m => m.type === 'paper-library:request-locale'))

  h.windowListeners.message.forEach(fn => fn({ origin: 'http://localhost:3080', source: h.win.parent, data: { type: 'paper-library:locale', version: 1, locale: 'en' } }))
  assert.equal(api.getLocale(), 'en')
  assert.equal(api.t('编译'), 'Compile')

  api.applySettings({ ui_language: 'zh' })
  assert.equal(api.getLocale(), 'zh', 'explicit zh setting beats English host locale')
  assert.equal(api.t('编译'), '编译')

  // Wrong-origin message must be ignored
  h.windowListeners.message.forEach(fn => fn({ origin: 'http://evil.example', source: h.win.parent, data: { type: 'paper-library:locale', version: 1, locale: 'en' } }))
  assert.equal(api.getLocale(), 'zh')

  api.applySettings({ ui_language: 'system' })
  assert.equal(api.getLocale(), 'en', 'back to system follows host English again')
})

test('host locale bridge normalizes ids, pushes on subscribe, answers iframe requests and respects source', () => {
  const listeners = [], posted = [], windowListeners = {}
  const origin = 'http://localhost:3080'
  const target = { postMessage: (msg, o) => posted.push({ msg, o }) }
  const win = {
    location: { origin },
    addEventListener: (type, fn) => { if (type === 'message') (windowListeners.message ||= []).push(fn) },
    removeEventListener: (type, fn) => { windowListeners.message = (windowListeners.message || []).filter(f => f !== fn) },
  }
  let currentHost = 'zh-CN'
  const dispose = bindLocaleContext({
    window: win, target,
    getLocale: () => currentHost,
    subscribe: fn => { listeners.push(fn); return () => listeners.splice(listeners.indexOf(fn), 1) },
  })
  assert.equal(normalizeUiLocale('ja'), 'en')
  assert.equal(localePayload('zh-CN').locale, 'zh')
  assert.equal(posted.length, 1)
  assert.equal(posted[0].msg.locale, 'zh')

  currentHost = 'en-US'
  listeners.forEach(fn => fn())
  assert.equal(posted.length, 2)
  assert.equal(posted[1].msg.locale, 'en')
  assert.equal(posted[1].msg.active, 'en-US')

  // Repeated same value is deduped on change-driven publish
  listeners.forEach(fn => fn())
  assert.equal(posted.length, 2)

  // Request from a different window is ignored; from our target is answered
  windowListeners.message.forEach(fn => fn({ origin, source: { other: true }, data: { type: 'paper-library:request-locale', version: 1 } }))
  assert.equal(posted.length, 2)
  windowListeners.message.forEach(fn => fn({ origin, source: target, data: { type: 'paper-library:request-locale', version: 1 } }))
  assert.equal(posted.length, 3)

  dispose()
  assert.equal(listeners.length, 0)
})

test('host locale NS dictionaries have symmetric zh/en keys covering every referenced key', () => {
  const src = readFileSync(new URL('../src/client/index.mjs', import.meta.url), 'utf8')
  const start = src.indexOf('ctx.locale.register(NS, {')
  const dictStart = src.indexOf('{', start)
  let depth = 0, end = -1, quote = null, esc = false
  for (let i = dictStart; i < src.length; i++) {
    const ch = src[i]
    if (quote) {
      if (esc) esc = false
      else if (ch === '\\') esc = true
      else if (ch === quote) quote = null
      continue
    }
    if (ch === "'" || ch === '"' || ch === String.fromCharCode(96)) { quote = ch; continue }
    if (ch === '{') depth++
    else if (ch === '}') { depth--; if (depth === 0) { end = i + 1; break } }
  }
  const dicts = vm.runInNewContext('(' + src.slice(dictStart, end) + ')')
  assert.deepEqual(Object.keys(dicts.zh).sort(), Object.keys(dicts.en).sort())

  const files = ['host-features.mjs', 'host-runtime.mjs', 'pdf-handoff.mjs', 'task-center.mjs', 'index.mjs']
  const keys = new Set()
  for (const f of files) {
    const code = readFileSync(new URL('../src/client/' + f, import.meta.url), 'utf8')
    for (const m of code.matchAll(/\bt\(\s*'([^']+)'/g)) keys.add(m[1])
    for (const m of code.matchAll(/\btr\(\s*'([^']+)'/g)) keys.add(m[1])
  }
  for (const k of ['openLibrary', 'openWhiteboard', 'openLatex', 'openSlides', 'openLanguage', 'quickOpen']) {
    keys.add('cmd.' + k); keys.add('cmd.' + k + 'Desc')
  }
  for (const k of ['cmdLabel', 'cmdDetail', 'atLabel', 'atDetail', 'colonLabel', 'colonDetail', 'titleLabel', 'titleDetail', 'kbdLabel', 'kbdDetail']) keys.add('quick.help.' + k)
  for (const k of keys) {
    if (k.endsWith('.')) continue
    assert.ok(k in dicts.zh, 'zh missing ' + k)
    assert.ok(k in dicts.en, 'en missing ' + k)
  }
})
