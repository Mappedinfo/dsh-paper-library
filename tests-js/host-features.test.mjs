import test from 'node:test'
import assert from 'node:assert/strict'
import { createAnnotationReferences } from '../src/client/annotation-references.mjs'
import { createBoardReferences } from '../src/client/board-references.mjs'
import { createPaperReferences, formatPaperContext, parsePaperReference, paperReferenceToken, PAPER_SOURCE } from '../src/client/paper-references.mjs'
import { buildQuickCommands, createPaperUserTextRules, createQuickOpenController, parseQuickQuery, registerShortcutsSafely, textMatchScore } from '../src/client/host-runtime.mjs'

const hash = 'b'.repeat(64)

function mockStorage(initial = {}) {
  const data = new Map(Object.entries(initial))
  return { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: k => data.delete(k), dump: () => Object.fromEntries(data) }
}

test('annotation and board recent identities persist only tokens and labels and restore after refresh', async () => {
  const store = mockStorage()
  const token = `[[paper-library-ref:v1:paper-a:${hash}]]`
  const boardToken = `[[paper-library-board:v1:board-a:${hash}]]`
  const a1 = createAnnotationReferences({ window: { localStorage: store }, openPaper: () => {}, notify: () => {} })
  a1.remember('session-1', { ref: token, label: '批注 2 条', clipboardText: token })
  a1.dispose()
  const a2 = createAnnotationReferences({ window: { localStorage: store }, openPaper: () => {}, notify: () => {} })
  let scheduled = null
  const candidates = await a2.source.candidates({ sessionId: 'session-1' }, { query: '批注', signal: new AbortController().signal, refreshAfter: ms => { scheduled = ms } })
  assert.equal(candidates.length, 1)
  assert.equal(candidates[0].value, token)
  assert.equal(scheduled, 5000)
  assert.equal(a2.labelFor(token), '批注 2 条')
  assert.equal((await a2.source.candidates({ sessionId: 'other' }, { query: '', signal: new AbortController().signal })).length, 0)
  a2.dispose()

  const b1 = createBoardReferences({ window: { localStorage: store } })
  b1.remember('session-1', { ref: boardToken, label: '画板：路线', clipboardText: boardToken })
  b1.dispose()
  const b2 = createBoardReferences({ window: { localStorage: store } })
  assert.equal(b2.labelFor(boardToken), '画板：路线')
  b2.dispose()
  // Corrupt cache payloads never break startup or inject malformed refs.
  const corrupt = mockStorage({ 'paper-library:recent-annotation-refs:v1': JSON.stringify([{ sessionId: 's', ref: 'bad', label: 'x' }, { bad: 1 }]) })
  const clean = createAnnotationReferences({ window: { localStorage: corrupt }, openPaper: () => {}, notify: () => {} })
  assert.equal((await clean.source.candidates({ sessionId: 's' }, { query: '', signal: new AbortController().signal })).length, 0)
  clean.dispose()
})

function paperEnvelope(result) {
  return { ok: true, text: async () => JSON.stringify({ ok: true, result }) }
}

test('paper @ source searches the live backend, drills into projects with header crumbs and serializes readable context', async () => {
  const requests = []
  const fakeFetch = async (_url, init) => {
    const body = JSON.parse(init.body)
    requests.push(body)
    if (body.action === 'project_list') return paperEnvelope({ projects: [{ id: 'proj-1', title: '交通推断', paper_count: 3 }] })
    if (body.action === 'get') return paperEnvelope({ id: body.id, title: 'Traffic Flow', author: [{ family: 'Li', given: 'Ming' }], issued: { 'date-parts': [[2024]] } })
    assert.equal(body.kind, 'paper')
    return paperEnvelope({ items: [{ id: 'paper-1', title: 'Traffic Flow', author: [{ family: 'Li' }], issued: { 'date-parts': [[2024]] }, pdf: true }] })
  }
  const opened = []
  const refs = createPaperReferences({ window: { fetch: fakeFetch }, openPaper: id => { opened.push(id) }, fetchImpl: fakeFetch })
  const session = { sessionId: 's-1' }
  let refreshed = 0
  const top = await refs.source.candidates(session, { query: '', signal: new AbortController().signal, refreshAfter: () => { refreshed++ } })
  assert.ok(refreshed >= 1)
  const folder = top.find(c => c.drill === true)
  assert.ok(folder && folder.value === 'project:proj-1' && folder.section === '阅读项目')
  const papers = top.filter(c => !c.drill)
  assert.equal(papers.length, 1)
  assert.equal(papers[0].section, '论文')

  // Drill into the project synchronously.
  const drillOutcome = refs.source.onPick({ candidate: folder, session, action: 'drill' })
  assert.deepEqual(drillOutcome, { text: '@', continue: true })
  assert.deepEqual(refs.source.header(session), [
    { label: '文献库', value: 'root' },
    { label: '交通推断', value: 'project:proj-1', current: true },
  ])
  requests.length = 0
  await refs.source.candidates(session, { query: '', drilled: true, signal: new AbortController().signal })
  const listReq = requests.find(r => r.action === 'catalog_resource_list')
  assert.equal(listReq.project, 'proj-1')
  assert.equal(requests.some(r => r.action === 'project_list'), false, 'project folders hidden inside a drilled project')

  const pick = refs.source.onPick({ candidate: papers[0], session, action: 'pick' })
  assert.equal(pick.insert.source, PAPER_SOURCE)
  assert.ok(parsePaperReference(pick.insert.ref))
  assert.equal(refs.source.onPick({ candidate: { value: paperReferenceToken('paper-1') }, session, action: 'pick' }).insert.source, PAPER_SOURCE)

  // Crumb click back to root resets drill stack and reopens root menu.
  const crumb = refs.source.header(session)[0]
  assert.deepEqual(refs.source.onPick({ candidate: { value: crumb.value }, session, action: 'drill' }), { text: '@', continue: true })
  assert.equal(refs.source.header(session), undefined)

  const serialized = await refs.source.codec.serialize(pick.insert.ref, new AbortController().signal)
  assert.match(serialized, /Traffic Flow/)
  assert.match(serialized, /paper-1/)
  assert.ok(!serialized.includes(paperReferenceToken('paper-1')), 'model sees readable citation context rather than opaque token')
  assert.equal(await refs.source.codec.serialize(pick.insert.ref, new AbortController().signal).catch(() => '') !== '', true)

  assert.equal(refs.source.openReference(session, { ref: pick.insert.ref }), true)
  assert.deepEqual(opened, ['paper-1'])
  assert.equal(refs.source.openReference(session, { ref: 'nope' }), false)
  refs.dispose()
})

test('paper codec falls back to cached title on network failure and respects abort signal', async () => {
  let failNetwork = false
  const fakeFetch = async () => {
    if (failNetwork) throw new Error('offline')
    return paperEnvelope({ items: [{ id: 'p-1', title: 'Cached Title' }] })
  }
  const refs = createPaperReferences({ window: { fetch: fakeFetch }, openPaper: () => {}, fetchImpl: fakeFetch })
  await refs.searchPaperItems('', 10, new AbortController().signal)
  const ref = paperReferenceToken('p-1')
  failNetwork = true
  assert.match(await refs.source.codec.serialize(ref, new AbortController().signal), /Cached Title/)
  await assert.rejects(refs.source.codec.serialize(ref, AbortSignal.abort()), /取消/)
  refs.dispose()
  assert.equal(formatPaperContext(null, 'abc'), 'Paper Library 文献（文献 ID: abc）')
})

test('shortcuts register with verified descriptor shape and fall back to defaults:{} on overlap conflicts', () => {
  const registered = []
  const fakeShortcuts = {
    register(cmd) {
      if (Object.keys(cmd.defaults).length && registered.some(c => c.id !== cmd.id && JSON.stringify(c.defaults) === JSON.stringify(cmd.defaults))) throw new Error('conflict')
      if (cmd.label !== undefined && typeof cmd.label !== 'function') throw new Error('label must be function')
      registered.push(cmd)
      return () => { const i = registered.indexOf(cmd); if (i >= 0) registered.splice(i, 1) }
    },
  }
  const commands = buildQuickCommands({ openTabKind: () => {}, quickOpen: { open: () => {} } })
  assert.equal(commands.length, 6)
  // Build real descriptors and simulate conflict for one.
  const descriptors = commands.map(command => ({
    id: command.id, label: () => command.label, aliases: command.keywords,
    defaults: { 'web:windows': { code: 'KeyL', modifiers: ['primary', 'alt'] } },
    regions: ['page', 'editable'], modals: [],
    resolve: ctx => ctx.modal !== null ? { status: 'pass' } : { status: 'handled', run: () => {} },
  }))
  const dispose = registerShortcutsSafely(fakeShortcuts, descriptors)
  // First command keeps its default; the rest fall back to defaults:{} and still register.
  assert.equal(registered.length, 6)
  assert.deepEqual(registered[0].defaults, { 'web:windows': { code: 'KeyL', modifiers: ['primary', 'alt'] } })
  assert.deepEqual(registered[1].defaults, {})
  for (const command of registered) {
    assert.match(command.id, /^paperLibrary\./)
    assert.equal(command.resolve({ modal: 'settings' }).status, 'pass')
  }
  dispose()
  assert.equal(registered.length, 0)
})

test('quick open query prefixes, fuzzy text score and controller keyboard navigation work without network for commands', async () => {
  assert.deepEqual(parseQuickQuery('>compile'), { mode: 'commands', query: 'compile' })
  assert.deepEqual(parseQuickQuery('  transformer'), { mode: 'mixed', query: 'transformer' })
  assert.ok(textMatchScore('快速打开文献', '快速') > textMatchScore('别的', '快速'))

  let timers = 0
  const scheduled = new Map()
  const controller = createQuickOpenController({
    paperReferences: { searchPaperItems: async () => [{ id: 'p1', title: 'Alpha Paper', authors: 'Li', year: '2025', pdf: true }] },
    commands: [{ id: 'cmd.a', label: '编译 LaTeX', description: '编译', keywords: ['compile', '编译'], hint: 'Ctrl+Enter', run: () => {} }],
    openPaper: () => {},
    setTimer: (fn, ms) => { const id = ++timers; scheduled.set(id, fn); return id },
    clearTimer: id => scheduled.delete(id),
  })
  controller.open('>编译')
  assert.equal(controller.getSnapshot().items.length, 1)
  assert.equal(controller.getSnapshot().items[0].type, 'command')
  controller.close()

  controller.open('alpha')
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(controller.getSnapshot().open, true)
  // Flush debounce timer for mixed query.
  for (const fn of scheduled.values()) fn()
  scheduled.clear()
  await new Promise(resolve => setImmediate(resolve))
  const items = controller.getSnapshot().items
  assert.ok(items.some(item => item.type === 'paper' && item.id === 'p1'))
  const before = controller.getSnapshot().activeIndex
  controller.move(1)
  controller.move(-2)
  assert.ok(controller.getSnapshot().activeIndex >= 0 && controller.getSnapshot().activeIndex < items.length)
  controller.dispose()
  assert.equal(controller.getSnapshot().open, false)
})

test('user text rules return pure JSON nodes with exact UTF-16 spans and next-match iteration', () => {
  const token = paperReferenceToken('paper-x'), bToken = `[[paper-library-board:v1:b-1:${hash}]]`
  const labelStore = createPaperReferences({ window: {}, openPaper: () => {} })
  const rules = createPaperUserTextRules({
    paperReferences: { labelFor: ref => `文献 ${ref.slice(24, 30)}` },
    annotationReferences: { labelFor: () => '批注 3 条' },
    boardReferences: { labelFor: () => '画板 A' },
  })
  labelStore.dispose()
  const text = `前缀😀${token} 中段 ${bToken} 尾巴`
  let cursor = 0
  const spans = []
  while (true) {
    let best = undefined
    for (const rule of rules) {
      const found = rule.match(text, cursor)
      if (found && (!best || found.start < best.start)) best = found
    }
    if (!best) break
    spans.push(best)
    cursor = best.end
  }
  assert.equal(spans.length, 2)
  assert.equal(text.slice(spans[0].start, spans[0].end), token)
  assert.equal(text.slice(spans[1].start, spans[1].end), bToken)
  for (const node of spans) { assert.doesNotThrow(() => JSON.stringify(node.data)); assert.ok(node.end > node.start) }
})

test('paper search queue serializes network calls to one in-flight and retries transient 429 safely', async () => {
  let inFlight = 0, maxInFlight = 0, calls = 0
  const fakeFetch = async (_url, init) => {
    calls++
    const body = JSON.parse(init.body)
    inFlight++; maxInFlight = Math.max(maxInFlight, inFlight)
    await new Promise(resolve => setTimeout(resolve, 15))
    inFlight--
    if (calls === 1) return { ok: false, status: 429, text: async () => JSON.stringify({ ok: false, error: 'busy' }) }
    const items = body.action === 'project_list' ? [] : undefined
    return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, result: body.action === 'project_list' ? { projects: [] } : { items: [{ id: 'q1', title: 'Queued Paper' }] } }) }
  }
  const refs = createPaperReferences({ window: {}, openPaper: () => {}, fetchImpl: fakeFetch })
  const results = await Promise.all([
    refs.source.candidates({ sessionId: 's' }, { query: 'queue-a', signal: new AbortController().signal }),
    refs.searchPaperItems('queue-b', 10, new AbortController().signal),
  ])
  assert.equal(maxInFlight, 1, 'never exceed one concurrent search request')
  assert.ok(results[0].some(c => c.value.includes('q1')))
  assert.equal(results[1][0].title, 'Queued Paper')
  refs.dispose()
})
