import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Script } from 'node:vm'
import { createIframeHostBridge } from '../src/client/host-bridge.mjs'
import { createQuickOpenController, parseQuickQuery } from '../src/client/host-runtime.mjs'
import { createTaskCenterStore, renderTaskCenterElement } from '../src/client/task-center.mjs'

function bridgeEnv() {
  const listeners = new Set()
  const timers = new Map()
  let seq = 0
  const frameA = { contentWindow: { posted: [], postMessage: (m, o) => frameA.contentWindow.posted.push({ m, o }) }, getAttribute: () => '/api/paper-library/?paper=p1', isConnected: true, getBoundingClientRect: () => ({ left: 500, top: 40, width: 400, height: 700 }) }
  const frameB = { contentWindow: { posted: [], postMessage: (m, o) => frameB.contentWindow.posted.push({ m, o }) }, getAttribute: () => 'https://other.test/app', isConnected: true, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 800 }) }
  const menusOpened = [], notices = []
  const window = {
    location: { origin: 'http://localhost:3080' },
    addEventListener: (_, fn) => listeners.add(fn),
    removeEventListener: (_, fn) => listeners.delete(fn),
    document: { querySelectorAll: () => [frameA, frameB] },
  }
  const contextMenus = {
    open: (target, point) => menusOpened.push({ target, point }),
    notify: (text, success, action) => notices.push({ text, success, action }),
  }
  const bridge = createIframeHostBridge({
    window, contextMenus,
    setTimer: fn => { const id = ++seq; timers.set(id, fn); return id },
    clearTimer: id => timers.delete(id),
  })
  bridge.start()
  const emit = (data, source = frameA.contentWindow, origin = window.location.origin) => {
    for (const fn of listeners) fn({ data: { version: 1, ...data }, source, origin })
  }
  return { bridge, frameA, frameB, menusOpened, notices, emit, timers, runTimers: () => { for (const fn of [...timers.values()]) fn(); timers.clear() } }
}

test('iframe host bridge translates contextmenu coordinates and blocks non-plugin frames or kinds', () => {
  const e = bridgeEnv()
  e.emit({ type: 'paper-library:host-contextmenu', targetKind: 'paperLibraryPaper', value: { paperId: 'p-1', title: 'T' }, x: 30, y: 50 })
  assert.deepEqual(e.menusOpened, [{ target: { kind: 'paperLibraryPaper', value: { paperId: 'p-1', title: 'T' } }, point: { x: 530, y: 90 } }])

  // Non-plugin iframe source cannot open a menu.
  e.emit({ type: 'paper-library:host-contextmenu', targetKind: 'paperLibraryPaper', value: { paperId: 'p-1' }, x: 1, y: 1 }, e.frameB.contentWindow)
  // Forged kind rejected.
  e.emit({ type: 'paper-library:host-contextmenu', targetKind: 'file', value: { paperId: 'p-1' }, x: 1, y: 1 })
  // Cross origin rejected.
  e.emit({ type: 'paper-library:host-contextmenu', targetKind: 'paperLibraryPaper', value: { paperId: 'p-1' }, x: 1, y: 1 }, e.frameA.contentWindow, 'https://evil.test')
  assert.equal(e.menusOpened.length, 1)
})

test('Undo toast action posts back to exact iframe window and RPC binds response to requesting source', async () => {
  const e = bridgeEnv()
  e.emit({ type: 'paper-library:notify-undo', undoId: 'u-1', text: '已加入项目' })
  assert.equal(e.notices.length, 1)
  assert.equal(e.notices[0].action.label, '撤销')
  assert.equal(typeof e.notices[0].action.failureLabel, 'string')
  e.notices[0].action.run()
  assert.equal(e.frameA.contentWindow.posted.at(-1).m.type, 'paper-library:undo-action')
  assert.equal(e.frameA.contentWindow.posted.at(-1).m.undoId, 'u-1')

  // RPC response from wrong window is ignored; correct window resolves.
  e.frameA.contentWindow.posted.length = 0
  const p = e.bridge.requestRpc('context.info', {})
  const req = e.frameA.contentWindow.posted[0].m
  assert.equal(req.method, 'context.info')
  e.emit({ type: 'paper-library:rpc-response', requestId: req.requestId, ok: true, result: { kind: 'latex' } }, e.frameB.contentWindow)
  e.emit({ type: 'paper-library:rpc-response', requestId: req.requestId, ok: true, result: { kind: 'pdf' } })
  assert.deepEqual(await p, { kind: 'pdf' })
  assert.equal(e.bridge._pendingCount(), 0)

  // Disallowed method rejects immediately without network.
  await assert.rejects(e.bridge.requestRpc('eval.anything'), /不支持/)
  // Timeout rejects cleanly and clears timer map.
  const p2 = e.bridge.requestRpc('jump', { query: '42' })
  const assertion = assert.rejects(p2, /超时/)
  e.runTimers()
  await assertion
  assert.equal(e.bridge._pendingCount(), 0)
  e.bridge.dispose()
  assert.equal(e.bridge._pendingCount(), 0)
})

test('QuickOpen supports @ symbols, : jump, and ? help prefixes without touching network papers', async () => {
  assert.equal(parseQuickQuery('@method').mode, 'symbols')
  assert.equal(parseQuickQuery(':42').mode, 'jump')
  assert.equal(parseQuickQuery('?').mode, 'help')

  const jumped = [], openedPaper = []
  const controller = createQuickOpenController({
    paperReferences: { searchPaperItems: () => assert.fail('prefix modes must not query paper list') },
    commands: [],
    openPaper: id => openedPaper.push(id),
    bridge: {
      listSymbols: async q => [{ id: 's1', label: '3.2 Method', kind: '章节' }].filter(s => s.label.includes(q || '')),
      getContextKind: async () => 'latex',
      jumpSymbol: item => { jumped.push(['symbol', item.symbolId]) },
      jumpLocation: async q => q === '99999' ? { ok: false, message: '行号超范围' } : { ok: true },
    },
    setTimer: () => 1, clearTimer: () => {},
  })
  controller.open('@Method')
  await new Promise(r => setImmediate(r))
  assert.equal(controller.getSnapshot().items[0].type, 'symbol')
  await controller.activate(0)
  assert.deepEqual(jumped, [['symbol', 's1']])
  assert.equal(controller.getSnapshot().open, false)

  controller.open(':42')
  await new Promise(r => setImmediate(r))
  assert.match(controller.getSnapshot().items[0].label, /源码第 42 行/)
  assert.equal(await controller.activate(0), true)

  controller.open(':99999')
  await new Promise(r => setImmediate(r))
  assert.equal(await controller.activate(0), false)
  assert.match(controller.getSnapshot().error, /超范围/)
  assert.equal(controller.getSnapshot().open, true)

  controller.open('?')
  assert.ok(controller.getSnapshot().items.length >= 4)
  const prefixIdx = controller.getSnapshot().items.findIndex(i => i.prefix === '>')
  await controller.activate(prefixIdx)
  assert.equal(controller.getSnapshot().query, '>')
  controller.dispose()
})

test('Task center store and native React element view render summaries and dismiss state', () => {
  const store = createTaskCenterStore()
  store.applySummary({ count: 2, labels: ['论文甲.pdf', '论文乙.pdf'] })
  assert.equal(store.getSnapshot().count, 2)
  const strings = { title: '后台任务进度', activePrefix: '后台任务', activeSuffix: '项进行中', view: '打开文献库', dismiss: '收起任务提示' }
  let opened = 0
  const actions = { toggleExpanded: () => store.toggleExpanded(), dismiss: () => store.dismiss(), openLibrary: () => { opened++ } }
  const create = (type, props, ...children) => ({ type, props: { ...(props || {}), children } })
  const view = renderTaskCenterElement(create, store.getSnapshot(), actions, strings)
  assert.equal(view.props['data-paper-task-center'], true)
  const textOf = node => !node || typeof node !== 'object' ? String(node ?? '') : (node.props?.children || []).map(textOf).join('')
  const buttonsOf = node => !node || typeof node !== 'object' ? [] : [...(node.type === 'button' ? [node] : []), ...(node.props?.children || []).flatMap(buttonsOf)]
  assert.match(textOf(view), /后台任务 2 项进行中/)
  const buttons = buttonsOf(view)
  buttons.find(b => textOf(b).includes('打开文献库')).props.onClick()
  assert.equal(opened, 1)
  store.dismiss()
  assert.equal(renderTaskCenterElement(create, store.getSnapshot(), actions, strings), null)
})

test('iframe web/host-bridge.js pure utils identify rows, context and line queries safely', () => {
  const sandbox = { window: {} }
  new Script(readFileSync(new URL('../web/host-bridge.js', import.meta.url), 'utf8')).runInNewContext(sandbox)
  const u = sandbox.window.PaperHostBridgeUtils
  const p1 = u.parseLineQuery(':42'); assert.equal(p1.path, null); assert.equal(p1.line, 42)
  const p2 = u.parseLineQuery('main.tex:38'); assert.equal(p2.path, 'main.tex'); assert.equal(p2.line, 38)
  assert.equal(u.parseLineQuery('abc'), null)
  assert.equal(u.isEditableTarget({ closest: sel => (sel.includes('input') ? {} : null) }), true)
  const card = { dataset: { id: 'paper-9' }, textContent: 'T', querySelector: sel => sel === 'h3, .table-title' ? { textContent: 'Paper Title' } : null }
  const target = { closest: sel => (sel.includes('#paper-list') ? card : null) }
  const info = u.rowPaperInfo(target); assert.equal(info.paperId, 'paper-9'); assert.equal(info.title, 'Paper Title')
  assert.equal(u.rowPaperInfo({ closest: () => null }), null)
})
