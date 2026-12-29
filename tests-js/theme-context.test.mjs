import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { THEME_TOKENS, bindThemeContext, themeContext } from '../src/client/theme-context.mjs'

const script = readFileSync(new URL('../web/theme.js', import.meta.url), 'utf8')
const tick = () => new Promise(resolve => queueMicrotask(resolve))
function eventTarget() {
  const listeners = new Map()
  return { listeners,
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn) },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn) },
    emit(type, event = {}) { for (const fn of [...(listeners.get(type) || [])]) fn(event) },
  }
}
function host() {
  const messages = [], observers = [], subscribers = new Set(), values = new Map([
    ['--dsw-alias-bg-base', 'rgb(255, 255, 255)'], ['--dsw-font-family', 'Arial, sans-serif'], ['--dsh-content-font-size', '14px'],
  ])
  let snapshot = { active: { id: 'custom-light', colorScheme: 'light', tokens: {}, private: 'must-not-cross' }, fontSize: 14, revision: 1 }
  const body = { dark: false, hasAttribute(name) { return name === 'data-ds-dark-theme' && this.dark } }
  const document = { ...eventTarget(), body, documentElement: {} }
  const window = { ...eventTarget(), document, location: { origin: 'http://localhost:3080' }, queueMicrotask,
    getComputedStyle: () => ({ getPropertyValue: name => values.get(name) || '', fontFamily: 'Arial, sans-serif' }),
    MutationObserver: class { constructor(fn) { this.fn = fn; this.observations = []; observers.push(this) } observe(...args) { this.observations.push(args) } disconnect() { this.disconnected = true } },
  }
  const target = { postMessage: (data, origin) => messages.push({ data, origin }) }
  return { window, target, messages, observers, values, subscribers, getTheme: () => snapshot,
    subscribe: fn => { subscribers.add(fn); return () => subscribers.delete(fn) },
    update(next) { snapshot = next; for (const fn of subscribers) fn(next) },
  }
}
function child({ embedded = true, dark = false, withBody = true, withCSS = true } = {}) {
  const properties = new Map(), media = { ...eventTarget(), matches: dark }, sent = [], supportsCalls = [], bodyClasses = new Set()
  const root = { dataset: {}, style: { setProperty: (key, value) => properties.set(key, value), removeProperty: key => properties.delete(key) } }
  const document = { documentElement: root }
  if (withBody) document.body = { classList: { toggle: (name, force) => { if (force) bodyClasses.add(name); else bodyClasses.delete(name) } } }
  const window = { ...eventTarget(), document, location: { origin: 'http://localhost:3080' }, matchMedia: () => media }
  if (withCSS) window.CSS = { supports: (property, value) => { supportsCalls.push([property, value]); return !value.includes('invalid-css') } }
  Object.defineProperty(window, 'localStorage', { get: () => { throw new Error('Theme must not access browser storage') } })
  Object.defineProperty(window, 'caches', { get: () => { throw new Error('Theme must not access caches') } })
  window.parent = embedded ? { postMessage: (data, origin) => sent.push({ data, origin }) } : window
  vm.runInNewContext(script, { window }, { filename: 'web/theme.js' })
  const send = (data, overrides = {}) => window.emit('message', { data, source: window.parent, origin: window.location.origin, ...overrides })
  return { window, root, properties, media, sent, send, supportsCalls, bodyClasses, api: window.PaperLibraryTheme }
}
const packet = (tokens = {}, mode = 'dark') => ({ type: 'paper-library:theme', version: 1, status: 'ready', mode, tokens })

test('annotation palette fills keep PDF text readable and companion strokes contrast with paper', () => {
  const { api } = child({ embedded: false })
  const luminance = hex => hex.slice(1).match(/../g)
    .map(value => Number.parseInt(value, 16) / 255)
    .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
    .reduce((sum, value, i) => sum + value * [.2126, .7152, .0722][i], 0)
  assert.equal(Object.keys(api.annotationPalettes).length, 6)
  for (const [name, { highlight, stroke }] of Object.entries(api.annotationPalettes)) {
    assert.ok((luminance(highlight) + .05) / (luminance('#18212b') + .05) >= 7, name)
    assert.ok(1.05 / (luminance(highlight) + .05) >= 1.25, name)
    assert.ok(1.05 / (luminance(stroke) + .05) >= 4.5, name)
  }
})

test('official theme semantics and font size win over custom theme names and earlier DOM projection', async () => {
  const f = host(), dispose = bindThemeContext(f)
  await tick()
  assert.equal(f.messages[0].data.mode, 'light')
  f.update({ active: { id: 'moonlight', colorScheme: 'dark', tokens: {} }, fontSize: 17, revision: 2 })
  f.values.set('--dsw-alias-bg-base', 'rgb(21, 21, 23)')
  await tick()
  assert.equal(f.messages.at(-1).data.mode, 'dark')
  assert.equal(f.messages.at(-1).data.tokens['--dsw-alias-bg-base'], 'rgb(21, 21, 23)')
  assert.equal(f.messages.at(-1).data.tokens['--dsh-content-font-size'], '17px')
  assert.equal(JSON.stringify(f.messages).includes('must-not-cross'), false)
  dispose()
})

test('host transmits only bounded presentation values, including resolved rather than dependent CSS variables', () => {
  const f = host()
  f.values.set('--unknown-token', 'private')
  f.values.set('--dsw-alias-bg-layer-1', 'url(https://invalid.test/tracking)')
  f.values.set('--dsw-alias-bg-layer-2', 'var(--arbitrary-host-value)')
  f.values.set('--dsw-alias-bg-layer-3', 'x'.repeat(513))
  f.values.set('--dsw-font-family', "-apple-system,\n 'PingFang SC', sans-serif")
  const context = themeContext(f)
  assert.deepEqual(Object.keys(context.tokens).sort(), ['--dsh-content-font-size', '--dsw-alias-bg-base', '--dsw-font-family'])
  assert.equal(context.version, 1)
  assert.equal(Object.keys(context).length, 5)
  assert.equal(context.tokens['--dsw-font-family'], "-apple-system,  'PingFang SC', sans-serif")
})

test('host handshake requires exact origin, source and version and rehydrates the same frame after reload', async () => {
  const f = host(), dispose = bindThemeContext(f)
  await tick()
  const request = { type: 'paper-library:request-theme', version: 1 }
  for (const overrides of [{ origin: 'https://invalid.test' }, { source: {} }, { data: { ...request, version: 2 } }]) {
    f.window.emit('message', { origin: f.window.location.origin, source: f.target, data: request, ...overrides })
  }
  await tick(); assert.equal(f.messages.length, 1)
  f.window.emit('message', { origin: f.window.location.origin, source: f.target, data: request })
  await tick(); assert.equal(f.messages.length, 2)
  assert.deepEqual(f.messages[0], f.messages[1])
  dispose()
})

test('bridge coalesces appearance changes, observes no subtree and fully disposes late work', async () => {
  const f = host(), dispose = bindThemeContext(f), late = [...f.subscribers][0]
  await tick()
  for (const [element, options] of f.observers[0].observations) {
    assert.ok([f.window.document.body, f.window.document.documentElement].includes(element))
    assert.equal(options.subtree, undefined)
    assert.equal(options.childList, undefined)
  }
  for (let n = 0; n < 100; n++) f.observers[0].fn()
  await tick(); assert.equal(f.messages.length, 1)
  f.values.set('--dsw-alias-bg-base', 'rgb(2, 3, 4)')
  late(); dispose(); dispose(); late(); f.observers[0].fn()
  await tick()
  assert.equal(f.messages.length, 2)
  assert.equal(f.messages.at(-1).data.status, 'unavailable')
  assert.equal(f.subscribers.size, 0)
  assert.equal(f.window.listeners.get('message').size, 0)
  assert.equal(f.window.document.listeners.get('load').size, 0)
  assert.equal(f.observers[0].disconnected, true)
})

test('bootstrap without optional theme service derives only the host theme attribute and safe content size', () => {
  const f = host(); f.window.document.body.dark = true; f.values.set('--dsh-content-font-size', '99px')
  const context = themeContext({ window: f.window })
  assert.equal(context.mode, 'dark')
  assert.equal(context.tokens['--dsh-content-font-size'], undefined)
})

test('standalone preview follows system theme changes without browser persistence', () => {
  const f = child({ embedded: false })
  assert.equal(f.root.dataset.theme, 'light'); assert.equal(f.sent.length, 0)
  f.media.matches = true; f.media.emit('change')
  assert.equal(f.root.dataset.theme, 'dark')
  f.send(packet({ '--dsw-alias-bg-base': 'red' }, 'light'))
  assert.equal(f.root.dataset.theme, 'dark'); assert.equal(f.properties.size, 0)
  f.api.instance.dispose(); f.media.matches = false; f.media.emit('change')
  assert.equal(f.root.dataset.theme, 'dark')
})

test('embedded palette requires same-origin parent and the current protocol', () => {
  const f = child()
  for (const overrides of [{ origin: 'https://invalid.test' }, { source: {} }]) f.send(packet(), overrides)
  f.send({ ...packet(), version: 2 }); f.send({ ...packet(), mode: 'system' })
  assert.equal(f.root.dataset.theme, 'light')
  f.send(packet({ '--dsw-alias-bg-base': 'rgb(21,21,23)' }))
  assert.equal(f.root.dataset.theme, 'dark')
  assert.equal(f.sent[0].data.type, 'paper-library:request-theme')
  assert.equal(f.sent[0].origin, f.window.location.origin)
})

test('palette replaces only its own allowlisted values and rejects CSS payloads and unsupported font sizes', () => {
  const f = child()
  f.properties.set('--unrelated-style', 'keep')
  f.send(packet({ '--dsw-alias-bg-base': 'rgb(21,21,23)', '--dsw-alias-label-primary': 'white', '--dsh-content-font-size': '16px' }))
  f.send(packet({ '--dsw-alias-bg-base': 'url(https://invalid.test)', '--dsw-alias-link': 'invalid-css', '--dsh-content-font-size': '40px', '--dsw-font-family': 'Arial, sans-serif', '--unrelated-style': 'overwrite' }, 'light'))
  assert.equal(f.properties.get('--unrelated-style'), 'keep')
  assert.equal(f.properties.get('--dsw-alias-label-primary'), undefined)
  assert.equal(f.properties.get('--dsw-alias-bg-base'), undefined)
  assert.equal(f.properties.get('--dsh-content-font-size'), undefined)
  assert.equal(f.properties.get('--dsw-font-family'), 'Arial, sans-serif')
})

test('host theme overrides system preference and retains last known good tokens when bridge is unavailable', () => {
  const f = child()
  f.send(packet({ '--dsw-alias-bg-base': 'black' }, 'dark'))
  f.media.matches = false; f.media.emit('change')
  assert.equal(f.root.dataset.theme, 'dark')
  f.send({ type: 'paper-library:theme', version: 1, status: 'unavailable' })
  assert.equal(f.root.dataset.theme, 'dark')
  assert.equal(f.properties.get('--dsw-alias-bg-base'), 'black')
  f.media.matches = true; f.media.emit('change'); f.media.matches = false; f.media.emit('change')
  assert.equal(f.root.dataset.theme, 'dark')
  assert.equal(f.properties.get('--dsw-alias-bg-base'), 'black')
  f.send(packet({ '--dsw-alias-bg-base': 'white' }, 'light'))
  assert.equal(f.root.dataset.theme, 'light')
  assert.equal(f.properties.get('--dsw-alias-bg-base'), 'white')
  f.send({ type: 'paper-library:theme', version: 1, status: 'unavailable' })
  assert.equal(f.root.dataset.theme, 'light')
  assert.equal(f.properties.get('--dsw-alias-bg-base'), 'white')
  f.api.instance.dispose()
  assert.equal(f.properties.size, 0)
})

test('unavailable before any host ready follows system media changes', () => {
  const f = child({ dark: false })
  f.send({ type: 'paper-library:theme', version: 1, status: 'unavailable' })
  assert.equal(f.root.dataset.theme, 'light')
  f.media.matches = true; f.media.emit('change')
  assert.equal(f.root.dataset.theme, 'dark')
  f.media.matches = false; f.media.emit('change')
  assert.equal(f.root.dataset.theme, 'light')
})

test('host snapshot includes computed non-color tokens for radius, corner shape and code font', () => {
  const f = host()
  f.values.set('--dsw-radius-xs', '2px'); f.values.set('--dsw-radius-md', '8px')
  f.values.set('--dsw-radius-panel', '1.25rem'); f.values.set('--dsw-corner-shape', 'round')
  f.values.set('--ds-font-family-code', '"JetBrains Mono", monospace')
  const { tokens } = themeContext(f)
  assert.equal(tokens['--dsw-radius-xs'], '2px')
  assert.equal(tokens['--dsw-radius-md'], '8px')
  assert.equal(tokens['--dsw-radius-panel'], '1.25rem')
  assert.equal(tokens['--dsw-corner-shape'], 'round')
  assert.equal(tokens['--ds-font-family-code'], '"JetBrains Mono", monospace')
})

test('non-color tokens use property-specific CSS.supports checks and never color validation', () => {
  const f = child()
  const nonColorValues = ['4px', '0.5rem', 'inherit', '4px 8px', 'invalid-css', 'superellipse(1.5)', 'round', 'invalid-shape', '"JetBrains Mono", monospace', '"Fira Code", monospace']
  f.send(packet({
    '--dsw-radius-xs': '4px', '--dsw-radius-md': '0.5rem', '--dsw-radius-sm': 'inherit',
    '--dsw-radius-lg': '4px 8px', '--dsw-radius-xl': 'invalid-css',
    '--ds-font-family-code': '"JetBrains Mono", monospace', '--dsw-corner-shape': 'superellipse(1.5)',
    '--dsw-alias-bg-base': 'rgb(10, 20, 30)',
  }, 'dark'))
  assert.equal(f.properties.get('--dsw-radius-xs'), '4px')
  assert.equal(f.properties.get('--dsw-radius-md'), '0.5rem')
  assert.equal(f.properties.get('--dsw-radius-sm'), undefined)
  assert.equal(f.properties.get('--dsw-radius-lg'), undefined)
  assert.equal(f.properties.get('--dsw-radius-xl'), undefined)
  assert.equal(f.properties.get('--ds-font-family-code'), '"JetBrains Mono", monospace')
  assert.equal(f.properties.get('--dsw-corner-shape'), 'superellipse(1.5)')
  assert.ok(f.supportsCalls.some(([property, value]) => property === 'border-radius' && value === '4px'))
  assert.ok(f.supportsCalls.some(([property, value]) => property === 'border-radius' && value === '0.5rem'))
  assert.ok(!f.supportsCalls.some(([property, value]) => property === 'border-radius' && (value === 'inherit' || value === '4px 8px')))
  assert.ok(f.supportsCalls.some(([property, value]) => property === 'font-family' && value === '"JetBrains Mono", monospace'))
  assert.ok(f.supportsCalls.some(([property, value]) => property === 'corner-shape' && value === 'superellipse(1.5)'))
  assert.ok(f.supportsCalls.some(([property]) => property === 'color'))

  f.send(packet({ '--ds-font-family-code': 'invalid-css-font', '--dsw-corner-shape': 'invalid-css' }, 'dark'))
  assert.equal(f.properties.get('--ds-font-family-code'), undefined)
  assert.equal(f.properties.get('--dsw-corner-shape'), undefined)
  assert.ok(f.supportsCalls.some(([property, value]) => property === 'corner-shape' && value === 'invalid-css'))

  f.supportsCalls.length = 0
  f.send(packet({ '--dsw-corner-shape': 'round' }, 'dark'))
  assert.equal(f.properties.get('--dsw-corner-shape'), 'round')
  assert.deepEqual(f.supportsCalls, [])

  f.send(packet({ '--dsw-radius-xs': '4px', '--ds-font-family-code': '"Fira Code", monospace' }, 'dark'))
  assert.ok(!f.supportsCalls.some(([property, value]) => property === 'color' && nonColorValues.includes(value)))
})

test('embedded body class and system default palette reflect embedding, tolerating minimal documents', () => {
  const embedded = child({ embedded: true })
  assert.equal(embedded.bodyClasses.has('dsh-embedded'), true)
  assert.equal(embedded.root.dataset.palette, 'system')
  const standalone = child({ embedded: false })
  assert.equal(standalone.bodyClasses.has('dsh-embedded'), false)
  const minimal = child({ withBody: false, withCSS: false })
  minimal.send(packet({ '--dsw-radius-md': '6px', '--dsw-radius-sm': 'inherit' }))
  assert.equal(minimal.properties.get('--dsw-radius-md'), '6px')
  assert.equal(minimal.properties.get('--dsw-radius-sm'), undefined)
})

test('bfcache restore requests fresh host context and final page release removes listeners', () => {
  const f = child()
  f.window.emit('pagehide', { persisted: true }); f.window.emit('pageshow')
  assert.equal(f.sent.length, 2)
  f.send(packet()); assert.equal(f.root.dataset.theme, 'dark')
  f.window.emit('pagehide', { persisted: false })
  for (const type of ['message', 'pageshow', 'pagehide']) assert.equal(f.window.listeners.get(type).size, 0)
  assert.equal(f.media.listeners.get('change').size, 0)
  f.send(packet({}, 'light')); assert.equal(f.root.dataset.theme, 'dark')
})

test('host and browser share the exact presentation allowlist', () => {
  const f = child()
  assert.deepEqual(Array.from(f.api.tokens), THEME_TOKENS)
  assert.equal(new Set(THEME_TOKENS).size, THEME_TOKENS.length)
})

test('all workspace palettes switch without changing host light/dark mode; unknown palettes are ignored', () => {
  const f = child(); f.send(packet({}, 'dark'));
  for (const palette of ['neutral', 'rose', 'apricot', 'navy', 'jade', 'system']) {
    f.api.setPalette(palette); assert.equal(f.root.dataset.palette, palette); assert.equal(f.root.dataset.theme, 'dark');
  }
  f.api.setPalette('url(unsafe)'); assert.equal(f.root.dataset.palette, 'system');
});

test('new palette text and primary actions remain readable in both light and dark modes', async () => {
  const css=readFileSync(new URL('../web/theme.css', import.meta.url),'utf8');
  const luminance=hex=>{const values=hex.slice(1).match(/../g).map(n=>parseInt(n,16)/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4);return values[0]*.2126+values[1]*.7152+values[2]*.0722;};
  const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
  for(const palette of ['neutral','rose','apricot']) {
    const block=css.match(new RegExp(`:root\\[data-palette="${palette}"\\] \\{([^}]+)\\}`))[1];
    const tokens=Object.fromEntries([...block.matchAll(/(--[\w-]+): light-dark\((#[a-f0-9]{6}), (#[a-f0-9]{6})\)/g)].map(([,key,light,dark])=>[key,[light,dark]]));
    for(const mode of [0,1]) {
      for(const background of ['--pl-base','--pl-surface'])for(const text of ['--dsw-alias-label-primary','--dsw-alias-label-secondary','--dsw-alias-label-tertiary']) {
        assert.ok(contrast(tokens[background][mode],tokens[text][mode])>=4.5,`${palette} ${mode} ${text} on ${background}`);
      }
      assert.ok(contrast(tokens['--pl-primary'][mode],tokens['--dsw-alias-label-primary-foreground'][mode])>=4.5,`${palette} ${mode} primary button`);
    }
  }
});
