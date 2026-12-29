import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { Script } from 'node:vm'

const bundle = new URL('../lib/client.js', import.meta.url)

test('published client bundle registers entry tabs and preserves hidden slide drafts', { skip: !existsSync(bundle) && 'Run npm run build before client bundle tests' }, () => {
  let plugin
  const registrations = new Map()
  const tabs = new Map()
  const bodies = new Map()
  const sources = []
  const effects = []
  let flowActive = false
  const react = { createElement: (type, props) => ({ type, props }), useRef: value => ({ current: value }), useEffect: () => {}, useState: value => [flowActive ? true : value, () => {}], useSyncExternalStore: (_subscribe, snapshot) => snapshot() }
  new Script(readFileSync(bundle, 'utf8')).runInNewContext({
    window: { location: { origin: 'http://localhost:3080' }, addEventListener: () => {}, removeEventListener: () => {}, __ModuleLoader__: { load: entry => {
      assert.equal(entry.id, '@mappedinfo/dsh-paper-library')
      plugin = entry.factory(name => {
        if (name === 'react') return react
        if (name === 'react-dom') return { createPortal: node => node }
        throw new Error(`Unexpected external module: ${name}`)
      })
    } } },
  })
  const ctx = {
    effect: callback => effects.push(callback()),
    locale: { register: () => () => {}, bind: () => key => ({ title: 'Paper Library', 'canvas.title': 'Whiteboard', 'language.title': 'Dictionary', 'language.description': 'language.description' })[key] ?? key },
    sidebarRightTabs: { register: definition => { tabs.set(definition.id, definition); return () => tabs.delete(definition.id) } },
    modelDirectories: { directoryFor: sessionId => ({ sessionId }) },
    sessions: { subagentAddress: () => undefined },
    inputTriggers: { registerSource: source => { sources.push(source); return () => { const index = sources.indexOf(source); if (index >= 0) sources.splice(index, 1) } } },
    slots: {
      inject: (name, callback) => { assert.ok(['sidebar.right.pane.tab', 'sidebar.right.pane.tab.title', 'conversation.input.overlay', 'conversation.input.dock', 'settings.section', 'conversation.input.reference.icon', 'conversation.user.text.node', 'shell.overlay', 'settings.section.icon', 'plugins.bundle.config', 'sidebar.right.tab.document.actions', 'sidebar.right.tab.document.unpreviewable'].includes(name)); return callback() },
      register: (definition, component) => {
        const key = definition.name.startsWith('sidebar.right.pane.tab') ? `${definition.name}:${definition.key}`
          : definition.name === 'conversation.input.dock' ? `dock:${definition.id}`
          : definition.name === 'shell.overlay' ? `shell:${definition.id}` : definition.name === 'settings.section.icon' ? `icon:${definition.id}` : definition.name === 'plugins.bundle.config' ? `bundle:${definition.key}`
          : definition.name === 'conversation.input.reference.icon' || definition.name === 'conversation.user.text.node' ? `keyed:${definition.name}:${definition.key}`
          : definition.name === 'settings.section' ? `settings:${definition.id}` : 'mount'
        if (definition.name === 'sidebar.right.pane.tab') bodies.set(definition.key, { definition, component })
        registrations.set(key, { definition, component })
        return () => { registrations.delete(key); bodies.delete(definition.key) }
      },
    },
  }
  plugin.apply(ctx)
  // One plugin, two entries: the library and the whiteboard are separate tab types with
  // separate start-page capsules, so each opens its own tab next to the other.
  const libraryTab = tabs.get('@mappedinfo/dsh-paper-library')
  const canvasTab = tabs.get('@mappedinfo/dsh-paper-library/whiteboard')
  const latexTab = tabs.get('@mappedinfo/dsh-paper-library/latex')
  const slidesTab = tabs.get('@mappedinfo/dsh-paper-library/slides')
  const languageTab = tabs.get('@mappedinfo/dsh-paper-library/language')
  const paperTab = tabs.get('@mappedinfo/dsh-paper-library/paper')
  const address = 'dsh-resource://paper-library/paper/paper-one'
  assert.equal(paperTab.canOpen(address), true)
  assert.equal(paperTab.canOpen(address + '/../../file'), false)
  assert.equal(paperTab.guide, undefined)
  const paperView = bodies.get(paperTab.id).component({ useTabInfo: () => ({tab:{visible:false,contentId:address}}) })
  const paperFrame = paperView.type(paperView.props)
  assert.equal(paperFrame.props.src,'/api/paper-library/?paper=paper-one')
  assert.equal(paperFrame.props.style.display,'none','hidden paper tabs preserve their independent reader')
  const chip = registrations.get(`sidebar.right.pane.tab.title:${paperTab.id}`).component({ useTabInfo: () => ({tab:{navigation:{params:{title:'Synthetic title'}}}}) })
  assert.equal(chip.type(chip.props).props.title,'Synthetic title')
  const mainChip = registrations.get(`sidebar.right.pane.tab.title:${libraryTab.id}`).component({ useTabInfo: () => ({tab:{id:'main',navigation:{params:{title:'Reader paper'}}}}) })
  assert.equal(mainChip.type(mainChip.props).props.title,'Paper Library','main library tab title ignores paper reader labels')
  const splitChip = registrations.get(`sidebar.right.pane.tab.title:${libraryTab.id}`).component({ useTabInfo: () => ({tab:{id:'split',navigation:{params:{paper:'paper-one',title:'Split paper'}}}}) })
  assert.equal(splitChip.type(splitChip.props).props.title,'Split paper','library-type tab carrying a paper param may show paper label')
  assert.equal(slidesTab.kind, 'paper-library-slides')
  assert.equal(slidesTab.keepMounted, true, 'the host must retain the draft-bearing editor body too')
  assert.equal(slidesTab.multiple, true)
  assert.equal(slidesTab.guide[0].order, 18)
  assert.equal(languageTab.kind, 'paper-library-language')
  assert.equal(languageTab.keepMounted, true, 'the global dictionary tab keeps unsaved drafts while switching host tabs')
  assert.equal(languageTab.guide[0].order, 19)
  assert.equal(libraryTab.kind, 'paper-library')
  assert.equal(canvasTab.kind, 'paper-library-whiteboard')
  assert.equal(libraryTab.keepMounted, true, 'the library body keeps a live flow on tab switch')
  assert.equal(canvasTab.keepMounted, true, 'the board body keeps a live flow on tab switch')
  assert.notEqual(canvasTab.kind, libraryTab.kind, 'two tab types may not share a kind')
  assert.equal(canvasTab.priority, 'extension')
  // Read the vm realm's arrays through a host-realm Array.from: a mapped result would carry
  // the bundle's prototypes and never compare equal to a literal here.
  const guideRows = definition => Array.from(definition.guide, entry => [entry.order, entry.title(), entry.description()])
  assert.deepEqual(guideRows(libraryTab), [[15, 'Paper Library', 'description']])
  assert.deepEqual(guideRows(canvasTab), [[16, 'Whiteboard', 'canvas.description']])
  assert.deepEqual(guideRows(languageTab), [[19, 'Dictionary', 'language.description']])
  assert.equal(typeof libraryTab.guide[0].icon, 'function')
  assert.equal(typeof canvasTab.guide[0].icon, 'function')
  assert.deepEqual(Array.from(libraryTab.guide, entry => [entry.id, entry.commandId]), [['library', 'paperLibrary.openLibrary']])
  for (const tab of [libraryTab, canvasTab, latexTab, slidesTab, languageTab]) assert.ok(tab.guide[0].id && tab.guide[0].commandId)
  // Both frozen reference families stay registered alongside the live paper reference source.
  assert.deepEqual(sources.map(source => source.name), ['paper-library-annotations', 'paper-library-boards', 'paper-library-papers'])
  assert.deepEqual(sources.map(source => source.trigger), ['@', '@', '@'])
  assert.deepEqual(sources.map(source => source.order), [20, 30, 10])
  assert.equal(sources[0].showGroupTitle, false)
  assert.equal(sources[1].showGroupTitle, false)
  assert.equal(paperFrame.props.style.minHeight, 0)
  assert.equal(bodies.get(libraryTab.id).definition.key, libraryTab.id)
  assert.equal(bodies.get(canvasTab.id).definition.key, canvasTab.id)
  assert.equal(bodies.get(libraryTab.id).definition.locale, 'paperLibrary')
  const injected = bodies.get(libraryTab.id).definition.inject('session-1')
  assert.equal(injected.sessionId, 'session-1')
  assert.equal(injected.directory.sessionId, 'session-1')
  assert.equal(injected.modelAvailable, true)
  assert.ok(injected.conversationBridge)
  assert.equal(injected.ctx, ctx)
  assert.equal(registrations.get('mount').definition.name, 'conversation.input.overlay')
  assert.equal(registrations.get('dock:@mappedinfo/dsh-paper-library/references').definition.name, 'conversation.input.dock')
  assert.equal(registrations.get('dock:@mappedinfo/dsh-paper-library/boards').definition.name, 'conversation.input.dock')
  const boardInspector = registrations.get('dock:@mappedinfo/dsh-paper-library/boards')
  assert.deepEqual(boardInspector.definition.inject('session-1').sessionId, 'session-1')
  // Neither inspector shows chrome until an explicit preview exists.
  const boardElement = boardInspector.component({ sessionId: 'session-1', boardReferences: { getSnapshot: () => null, subscribe: () => () => {} }, t: key => key })
  assert.equal(boardElement.type(boardElement.props), null)
  const component = bodies.get(libraryTab.id).component
  const hidden = component({ useTabInfo: () => ({ tab: { visible: false } }) })
  assert.equal(hidden.type(hidden.props), null)
  flowActive = true
  const retainedElement = component({ useTabInfo: () => ({ tab: { visible: false } }) })
  const retained = retainedElement.type(retainedElement.props)
  assert.equal(retained.type, 'iframe'); assert.equal(retained.props.style.display, 'none')
  flowActive = false
  const visible = component({ useTabInfo: () => ({ tab: { visible: true } }) })
  const iframe = visible.type(visible.props)
  assert.equal(iframe.type, 'iframe')
  assert.equal(iframe.props.src, '/api/paper-library/')
  assert.equal(iframe.props.title, 'Paper Library')
  const frameFor = (kind, tab) => { const element = bodies.get(kind).component({ useTabInfo: () => ({ tab }) }); return element.type(element.props) }
  const libraryScope = frameFor(libraryTab.id, { id: 'library-tab', visible: true })
  const writerScope = frameFor(latexTab.id, { id: 'writer-tab', visible: true })
  const languageScope = frameFor(languageTab.id, { id: 'language-tab', visible: true })
  const paperScope = frameFor(paperTab.id, { id: 'reader/tab 1', visible: true, contentId: address })
  for (const [frame, expected] of [[libraryScope, 'library-tab'], [writerScope, 'writer-tab'], [languageScope, 'language-tab'], [paperScope, 'reader/tab 1']]) {
    assert.equal(new URL(frame.props.src, 'http://localhost').searchParams.get('workspace'), expected)
  }
  assert.equal(new URL(paperScope.props.src, 'http://localhost').searchParams.get('paper'), 'paper-one')
  assert.equal(new URL(writerScope.props.src, 'http://localhost').searchParams.get('view'), 'latex')
  assert.equal(new URL(languageScope.props.src, 'http://localhost').searchParams.get('view'), 'language')
  assert.equal(languageScope.props.title, 'Dictionary')
  // The whiteboard tab is the same page asking for its board-only entry view.
  const canvasInjected = bodies.get(canvasTab.id).definition.inject('session-1')
  assert.ok(canvasInjected.conversationBridge, 'the canvas keeps the composer bridge, so 「放入对话」 works there too')
  const canvasFrame = bodies.get(canvasTab.id).component({ useTabInfo: () => ({ tab: { visible: true } }), ...canvasInjected })
  const canvasIframe = canvasFrame.type(canvasFrame.props)
  assert.equal(canvasIframe.props.src, '/api/paper-library/?view=board')
  assert.equal(canvasIframe.props.title, 'Whiteboard')
  const slidesFrame = bodies.get(slidesTab.id).component({ useTabInfo: () => ({ tab: { visible: true } }) })
  const slidesIframe = slidesFrame.type(slidesFrame.props)
  assert.equal(slidesIframe.props.src, '/api/paper-library/slides.html')
  assert.equal(slidesIframe.props.title, 'slides.title')
  const id = 'pd-' + 'a'.repeat(32)
  const linked = bodies.get(slidesTab.id).component({ useTabInfo: () => ({ tab: { visible: true, navigation: { params: { project: id } } } }) })
  assert.equal(linked.type(linked.props).props.src, `/api/paper-library/slides.html?project=${id}`)
  const invalid = bodies.get(slidesTab.id).component({ useTabInfo: () => ({ tab: { visible: true, navigation: { params: { project: '../unsafe' } } } }) })
  assert.equal(invalid.type(invalid.props).props.src, '/api/paper-library/slides.html')
  const hiddenSlides = bodies.get(slidesTab.id).component({ useTabInfo: () => ({ tab: { visible: false } }) })
  const preservedSlides = hiddenSlides.type(hiddenSlides.props)
  assert.equal(preservedSlides.type, 'iframe', 'switching host tabs keeps an unsaved slide draft mounted')
  assert.equal(preservedSlides.props.src, slidesIframe.props.src)
  assert.equal(preservedSlides.props.style.display, 'none')
  assert.equal(registrations.get('icon:paper-library')?.definition.name, 'settings.section.icon')
  assert.equal(registrations.get('bundle:@mappedinfo/dsh-paper-library')?.definition.key, '@mappedinfo/dsh-paper-library')
  for (const dispose of effects.reverse()) dispose()
  assert.equal(sources.length, 0)
  assert.equal(registrations.size, 0)
  assert.equal(tabs.size, 0)
  assert.equal(bodies.size, 0)
})
