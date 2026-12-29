import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { bindOpenHostSettings } from '../src/client/open-settings.mjs'
import { paperTabTitleLabel } from '../src/client/index.mjs'

function harness({ service } = {}) {
  const listeners = new Map()
  const target = {}
  const opened = []
  let current = service
  const window = {
    location: { origin: 'https://synthetic.invalid' },
    addEventListener: (type, callback) => { listeners.set(type, callback) },
    removeEventListener: (type, callback) => { if (listeners.get(type) === callback) listeners.delete(type) },
  }
  const ctx = { get: name => name === 'settingsNavigation' ? current : undefined }
  const dispose = bindOpenHostSettings({ window, target, ctx })
  const send = ({ source = target, origin = window.location.origin, data } = {}) => listeners.get('message')?.({
    source, origin,
    data: data === null ? null : { type: 'paper-library:open-host-settings', version: 1, section: 'paper-library', ...data },
  })
  return { window, target, opened, ctx, send, dispose, setService: next => { current = next } }
}

test('only same-origin iframe messages with the exact section allowlist open host settings', () => {
  const f = harness({ service: { open: section => f.opened.push(section) } })
  for (const overrides of [
    { origin: 'https://evil.invalid' },
    { source: {} },
    { data: { type: 'paper-library:settings-ready' } },
    { data: { version: 2 } },
    { data: { version: '1' } },
    { data: { section: 'general' } },
    { data: { section: 'plugins' } },
    { data: null },
  ]) f.send(overrides)
  assert.deepEqual(f.opened, [])

  f.send()
  f.send({ data: { section: 'paper-library', extra: 'ignored' } })
  assert.deepEqual(f.opened, [{ section: 'paper-library' }, { section: 'paper-library' }])

  f.dispose()
  assert.equal(f.opened.length, 2)
  f.send()
  assert.equal(f.opened.length, 2, 'disposed listener stops handling messages')
})

test('late or missing settingsNavigation service never throws and is looked up per request', () => {
  const f = harness()
  assert.doesNotThrow(() => f.send())
  const opened = []
  f.setService({ open: arg => { opened.push(arg); return Promise.resolve() } })
  assert.doesNotThrow(() => f.send())
  assert.deepEqual(opened, [{ section: 'paper-library' }])

  f.setService({ open() { throw new Error('teardown in progress') } })
  assert.doesNotThrow(() => f.send())

  f.setService(undefined)
  f.ctx.get = undefined
  assert.doesNotThrow(() => f.send())
  f.dispose()
})

test('paper tab title labels stay fixed for the main library tab unless a paper param is present', () => {
  const t = key => key === 'title' ? '文献库' : key
  assert.equal(paperTabTitleLabel({ id: 'lib' }, 'Attention Paper', t, true), '文献库')
  assert.equal(paperTabTitleLabel({ id: 'lib', navigation: { params: { title: 'Stale nav title' } } }, 'Attention Paper', t, true), '文献库')
  assert.equal(paperTabTitleLabel({ id: 'split', navigation: { params: { paper: 'paper-a', title: 'Paper A title' } } }, 'Bridge A', t, true), 'Bridge A')
  assert.equal(paperTabTitleLabel({ id: 'split', navigation: { params: { paper: 'paper-a', title: 'Paper A title' } } }, '', t, true), 'Paper A title')
  assert.equal(paperTabTitleLabel({ id: 'paper', navigation: { params: { title: 'Reader title' } } }, 'Reader bridge', t, false), 'Reader bridge')
  assert.equal(paperTabTitleLabel({ id: 'paper' }, undefined, t, false), '文献库')
})

test('embedded settings trigger asks the host to open settings while standalone keeps the local dialog', async () => {
  const source = readFileSync(new URL('../web/settings.js', import.meta.url), 'utf8')
  for (const embedded of [true, false]) {
    const ids = new Map(), posted = []
    class Element {
      constructor(tag) { this.tagName = tag; this.children = []; this.listeners = new Map(); this.classList = { toggle() {} }; this.checked = false; this.disabled = false; this.open = false; this.value = '' }
      set id(value) { this._id = value; ids.set(value, this) } get id() { return this._id }
      append(...nodes) { this.children.push(...nodes) }
      setAttribute() {} removeAttribute() {} removeEventListener() {}
      addEventListener(name, fn) { this.listeners.set(name, [...(this.listeners.get(name) || []), fn]) }
      emit(name, event = {}) { for (const fn of this.listeners.get(name) || []) fn(event) }
      showModal() { this.open = true } close() { this.open = false; this.emit('close') }
    }
    const bar = new Element('div'), document = new Element('document'), window = new Element('window')
    document.body = new Element('body'); document.hidden = false; document.createElement = tag => new Element(tag); document.querySelector = () => bar; document.getElementById = () => null
    window.location = { origin: 'https://synthetic.invalid' }
    window.parent = embedded ? { postMessage: (message, origin) => posted.push([message, origin]) } : window
    vm.runInNewContext(source, { window, document, setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask })
    const ui = window.PaperLibrarySettings.create({ persistence: { subscribe: () => () => {} }, api: async () => ({ value: {}, user: {}, revision: 'r', backend: 'local', available: true, writable: true }) })
    ids.get('settings-open').emit('click')
    await new Promise(resolve => setImmediate(resolve))
    const dialog = ids.get('library-settings')
    if (embedded) {
      assert.equal(dialog.open, false)
      assert.equal(JSON.stringify(posted.filter(([message]) => message.type === 'paper-library:open-host-settings')),
        JSON.stringify([[{ type: 'paper-library:open-host-settings', version: 1, section: 'paper-library' }, 'https://synthetic.invalid']]))
    } else {
      assert.equal(dialog.open, true)
      assert.deepEqual(posted, [])
    }
    ui.dispose()
  }
})
