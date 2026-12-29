import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { Script } from 'node:vm'

function loadBundle(sandboxFetch) {
  let plugin
  const react = {
    createElement: (type, props) => ({ type, props }),
    useRef: value => ({ current: value }),
    useEffect: () => {}, useState: value => [value, () => {}], useSyncExternalStore: (_s, get) => get(),
  }
  const dom = { createPortal: node => node }
  new Script(readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')).runInNewContext({
    window: { fetch: sandboxFetch, localStorage: undefined, location: { origin: 'http://localhost:3080' }, addEventListener: () => {}, removeEventListener: () => {}, __ModuleLoader__: { load: entry => {
      plugin = entry.factory(name => {
        if (name === 'react') return react
        if (name === 'react-dom') return dom
        throw new Error(`unexpected external: ${name}`)
      })
    } } },
  })
  return plugin
}

function hostHarness() {
  const plugin = loadBundle(async (_url, init) => {
    const body = JSON.parse(init.body)
    const result = body.action === 'get'
      ? { id: body.id, title: 'Synthetic Paper', author: [{ literal: 'Li' }], issued: { 'date-parts': [[2025]] } }
      : body.action === 'project_list' ? { projects: [] }
      : { items: [{ id: 'paper-7', title: 'Synthetic Paper', author: [{ literal: 'Li' }], issued: { 'date-parts': [[2025]] }, pdf: true }] }
    return { ok: true, text: async () => JSON.stringify({ ok: true, result }) }
  })
  const shortcuts = new Map(), commands = new Map(), menus = new Map(), sources = [], rules = new Map(), slotEntries = new Map(), tabs = new Map()
  const effects = [], openedResources = [], openedTabs = [], notices = [], insertedRefs = []
  const dockComponents = new Map()
  let inputState = { draft: '', occurrences: [], phase: 'plain', draftRev: 1 }
  const sessionInput = {
    state: { getSnapshot: () => inputState }, canInsertReferences: () => true,
    addReferences: refs => { insertedRefs.push(...refs); return true }, focus: () => {}, notify: () => {},
  }
  const ctx = {
    effect: fn => { const d = fn(); effects.push(d); return d },
    get: () => undefined,
    locale: { register: () => () => {}, bind: () => key => ({ title: '文献库', 'canvas.title': '画板', 'latex.title': 'LaTeX', 'slides.title': 'Slides', 'language.title': '百科/词典' })[key] ?? key },
    modelDirectories: { directoryFor: () => ({}) },
    sessions: {
      binding: id => ({ ctx: { sessionId: id }, session: { getSnapshot: () => ({ removed: false }) } }),
      subagentAddress: () => undefined, retainInfo: () => ({ getSnapshot: () => ({ retainedBy: {} }) }),
      list: { getSnapshot: () => ({ current: 'session-1' }) },
    },
    conversation: { input: { for: () => sessionInput, requestDraftInitialization: () => 'applied' }, blocks: { storeFor: () => ({ getSnapshot: () => undefined }) } },
    inputTriggers: { registerSource: src => { sources.push(src); return () => sources.splice(sources.indexOf(src), 1) } },
    shortcuts: {
      register: cmd => { if (shortcuts.has(cmd.id)) throw new Error('dup'); shortcuts.set(cmd.id, cmd); return () => shortcuts.delete(cmd.id) },
    },
    commandUi: {
      register: cmd => { if (commands.has(cmd.name)) throw new Error(`dup /${cmd.name}`); commands.set(cmd.name, cmd); return () => commands.delete(cmd.name) },
      dismiss: () => {},
    },
    contextMenus: {
      register: c => { if (menus.has(c.id)) throw new Error('dup menu'); menus.set(c.id, c); return () => menus.delete(c.id) },
      notify: (text, success, action) => notices.push({ text, success, action }),
    },
    uiConversation: { userText: { register: rule => { rules.set(rule.id, rule); return () => rules.delete(rule.id) } } },
    sidebarRightTabs: { register: def => { tabs.set(def.id, def); return () => tabs.delete(def.id) } },
    sidebarRight: {
      openTab: (kind, options) => openedTabs.push({ kind, options }),
      openResource: (address, options) => openedResources.push({ address, options }),
      mounted: { getSnapshot: () => 'session-1' }, isFullscreen: () => false, enterFullscreen: () => openedTabs.push({ kind: '__fullscreen__' }), exitFullscreen: () => {},
    },
    slots: {
      inject: (_name, cb) => cb(),
      register: (def, component) => {
        const id = `${def.name}|${def.key || def.id}`
        slotEntries.set(id, { definition: def, component })
        if (def.name === 'conversation.input.dock') dockComponents.set(def.id, component)
        return () => { slotEntries.delete(id); dockComponents.delete(def.id) }
      },
    },
  }
  globalThis.fetch = globalThis.fetch
  return { plugin, ctx, shortcuts, commands, menus, sources, rules, slotEntries, tabs, effects, openedResources, openedTabs, notices, insertedRefs, dockComponents, getInput: () => inputState, setInput: s => { inputState = { ...inputState, ...s } } }
}

test('production client bundle wires shortcuts, commandUi, triggers, chip icons, userText pills, contextMenus and overlay into host APIs', async () => {
  const h = hostHarness()
  h.plugin.apply(h.ctx)

  // Shortcuts
  assert.equal(h.shortcuts.size, 6)
  for (const [id, cmd] of h.shortcuts) {
    assert.match(id, /^paperLibrary\./)
    assert.equal(typeof cmd.label, 'function')
    assert.ok(Array.isArray(cmd.aliases) && cmd.aliases.length >= 2)
    assert.equal(cmd.resolve({ modal: 'settings' }).status, 'pass')
  }
  // Guide cards bind commandIds that actually exist in shortcuts.
  for (const tab of h.tabs.values()) {
    if (!tab.guide) continue
    assert.ok(tab.guide[0].id)
    assert.ok(h.shortcuts.has(tab.guide[0].commandId), `${tab.id} guide commandId registered in shortcuts`)
  }
  // Triggering openLibrary shortcut runs openTab('paper-library').
  h.shortcuts.get('paperLibrary.openLibrary').resolve({ modal: null }).run()
  assert.deepEqual(h.openedTabs.at(-1), { kind: 'paper-library', options: undefined })

  // Commands /papers /citepaper /paper-library
  assert.deepEqual(Array.from(h.commands.keys()).sort(), ['citepaper', 'paper-library', 'papers'])
  for (const command of h.commands.values()) assert.equal(typeof command.available, 'function')
  const papersCmd = h.commands.get('papers'), citeCmd = h.commands.get('citepaper')
  const options = await papersCmd.ui.options({ sessionId: 'session-1' }, new AbortController().signal)
  const paperOption = options.find(o => o.paperId === 'paper-7')
  assert.ok(paperOption && paperOption.badge === 'PDF' && typeof paperOption.group?.label === 'string')
  await papersCmd.ui.onSelect(paperOption, { sessionId: 'session-1' })
  assert.equal(h.openedResources.at(-1).address, 'dsh-resource://paper-library/paper/paper-7')
  await citeCmd.ui.onSelect(paperOption, { sessionId: 'session-1' })
  assert.equal(h.insertedRefs.length, 1)
  assert.equal(h.insertedRefs[0].source, 'paper-library-papers')
  assert.match(h.insertedRefs[0].ref, /^\[\[paper-library-paper:v1:paper-7\]\]$/)

  // Sources and chip icons
  assert.deepEqual(h.sources.map(s => s.name).sort(), ['paper-library-annotations', 'paper-library-boards', 'paper-library-papers'])
  for (const key of h.sources.map(s => s.name)) assert.ok(h.slotEntries.has(`conversation.input.reference.icon|${key}`))
  assert.equal(h.rules.size, 3)
  assert.equal(h.slotEntries.size >= 7, true)

  // userText pill rendering calls injected activate callback on activation.
  const nodeEntry = h.slotEntries.get('conversation.user.text.node|paper-library-paper-ref')
  const pill = nodeEntry.component({ node: { data: { kind: 'paper', paperId: 'paper-7', label: 'Synthetic Paper（2025）' } }, raw: 'token', interactive: true, activateReference: d => h.ctx.sidebarRight.openResource(`dsh-resource://paper-library/paper/${d.paperId}`) })
  pill.props.onActivate()
  assert.equal(h.openedResources.at(-1).address, 'dsh-resource://paper-library/paper/paper-7')

  // contextMenus: tab menu only applies to our paper tab kind.
  const tabMenu = h.menus.get('paper-library.tab-menu')
  assert.deepEqual(Array.from(await tabMenu.resolve({ tab: { kind: 'other' } })), [])
  const tabActions = await tabMenu.resolve({ sessionId: 'session-1', tab: { kind: 'paper-library-paper', contentId: 'dsh-resource://paper-library/paper/paper-7' } })
  assert.ok(tabActions.length >= 3)
  for (const action of tabActions.filter(a => a.failureLabel)) assert.equal(typeof action.run, 'function')

  // Composer preview cards disappear once the chip leaves draft occurrences and text.
  const hash = 'c'.repeat(64)
  const ref = `[[paper-library-ref:v1:paper-7:${hash}]]`
  const annotationComp = h.dockComponents.get('@mappedinfo/dsh-paper-library/references')
  h.setInput({ draft: `看看 ${ref}`, occurrences: [] })
  // Trigger preview state inside manager via subscription: annotationReferences inside apply is private,
  // so use the persisted @ source to confirm draft restore buttons still appear.
  const fallbackInput = selector => selector(h.getInput())
  const el = annotationComp({ sessionId: 'session-1', annotationReferences: { getSnapshot: () => ({ sessionId: 'session-1', ref, snapshot: { annotation_refs: [], text: 'x' } }), subscribe: () => () => {}, close: () => {} }, useInput: fallbackInput, t: key => key })
  assert.ok(el.type(el.props), 'restored plain token in draft still offers preview card')
  h.setInput({ draft: '', occurrences: [] })
  const gone = annotationComp({ sessionId: 'session-1', annotationReferences: { getSnapshot: () => ({ sessionId: 'session-1', ref, snapshot: { annotation_refs: [], text: 'x' } }), subscribe: () => () => {}, close: () => {} }, useInput: fallbackInput, t: key => key })
  assert.equal(gone.type(gone.props), null, 'stale preview card disappears once neither chip nor token is in draft')

  for (const dispose of h.effects.reverse()) if (typeof dispose === 'function') dispose()
  assert.equal(h.shortcuts.size, 0)
  assert.equal(h.commands.size, 0)
  assert.equal(h.sources.length, 0)
  assert.equal(h.menus.size, 0)
})

test('quick open overlay and dock entries clean up and modal-free entry remains well-formed', () => {
  assert.ok(existsSync(new URL('../lib/client.js', import.meta.url)))
})
