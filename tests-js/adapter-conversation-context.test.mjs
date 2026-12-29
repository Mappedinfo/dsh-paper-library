import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { appendConversationDraft, createConversationBridge, readerSnapshot } from '../src/client/conversation-context.mjs'

test('rectangle draft and linked-handwriting return tool survive host tab handoff', () => {
  const draft={mode:'square',id:'paper-1',page:2,color:'#2455a4',width:4,comment:'Figure detail',selection:{page:2,text:'',rects:[[10,20,80,90]]}};
  const snapshot={paperId:'paper-1',page:2,annotationDraft:draft,linkedHandwriting:{paperId:'paper-1',page:2,parentId:'region-1',previousTool:'square'}};
  const result=readerSnapshot(snapshot);assert.deepEqual(result.annotationDraft,draft);assert.equal(result.linkedHandwriting.previousTool,'square');
  for(const width of [0,9,NaN,Infinity,'2',true])assert.throws(()=>readerSnapshot({...snapshot,annotationDraft:{...draft,width}}),/粗细/);
});

const tick = async () => { for (let i = 0; i < 6; i++) await Promise.resolve() }

function handwrittenDraft() {
  return {
    id: 'paper-1', annotation_id: 'original-annotation', page: 3,
    board: { width: 640, height: 360, strokes: [{ points: [[10, 20], [30.5, 40]], color: '#204080', width: 2 }] },
    transcript: '这里是读者的想法', transcription_source: 'edited', expected_version: 'a'.repeat(64), boardDirty: true,
    uncertain: { request_id: 'c8b9f5c0-d9de-4a65-ae74-71a7d87e0f43', expected_version: 'a'.repeat(64) },
    recognition: { request_id: '341ce2fb-a377-423a-942f-94a60c164d77' }, updatedAt: 1791000000000,
  }
}

function inlineInkRecord(parentId = 'original-annotation') {
  return { draft: { paperId: 'paper-1', page: 3, paths: [[[10, 20], [30.5, 40]]], width: 2, color: '#204080', revision: 7, ...(parentId ? { parentId } : {}) },
    annotation_id: 'ea1c165f-177e-40b1-a55e-71c2e912a052', attempted: true, updatedAt: 1791000000000 }
}
const inlineContext = () => ({ paperId: 'paper-1', page: 3, parentId: 'original-annotation', previousTool: 'underline' })

test('inline linked ink crosses the authorized iframe handoff with exact retry identity and detached vectors', () => {
  const e = environment(), record = inlineInkRecord(), linked = inlineContext()
  const snapshot = { paperId: 'paper-1', page: 1, tab: 'reader', chatDraft: '', linkedHandwriting: linked, inkDraftRecord: record }
  const expected = structuredClone(snapshot)
  e.message({ type: 'paper-library:reader-state', snapshot })
  record.draft.paths[0][0][0] = 999; record.annotation_id = 'mutated'; record.attempted = false; linked.parentId = 'mutated'
  e.detach()
  // An obsolete child cannot replace the frozen handoff, even at the same origin.
  e.message({ type: 'paper-library:reader-state', snapshot: { paperId: 'paper-1', page: 1, chatDraft: 'obsolete' } })
  const target = { postMessage: (value, origin) => e.messages.push({ value, origin }) }
  e.bridge.attach(target); e.message({ type: 'paper-library:ready' }, target)
  assert.deepEqual(e.messages.at(-1).value.snapshot, expected)
  const count = e.messages.length; e.message({ type: 'paper-library:ready' }, target); assert.equal(e.messages.length, count)
  e.bridge.dispose()
})

test('inline handoff keeps free ink and strips images and unknown fields at every retained boundary', () => {
  const record = inlineInkRecord(null), image = 'data:image/png;base64,' + 'x'.repeat(300000)
  record.image = image; record.ownerConfig = 'never-retain'; record.draft.image = image; record.draft.model = 'never-retain'
  record.draft.paths[0].image = image; record.draft.paths[0][0].image = image
  const snapshot = readerSnapshot({ paperId: 'paper-1', page: 1, inkDraftRecord: record, image })
  assert.deepEqual(snapshot.inkDraftRecord, inlineInkRecord(null))
  assert.equal(Object.hasOwn(snapshot, 'linkedHandwriting'), false)
  assert.equal(JSON.stringify(snapshot).includes('data:image'), false)
  assert.equal(JSON.stringify(snapshot).includes('never-retain'), false)
  for (const previousTool of ['select', 'highlight', 'underline', 'strikeout', 'note']) {
    const linked = { ...inlineContext(), previousTool, image, privateConfig: 'never-retain' }
    assert.deepEqual(readerSnapshot({ paperId: 'paper-1', page: 1, linkedHandwriting: linked }).linkedHandwriting, { ...inlineContext(), previousTool })
  }
  const blank = readerSnapshot({ paperId: 'paper-1', page: 1, inkDraftRecord: null, linkedHandwriting: null })
  assert.equal(Object.hasOwn(blank, 'inkDraftRecord'), false); assert.equal(Object.hasOwn(blank, 'linkedHandwriting'), false)
})

test('frozen batches survive handoff while durable queue payloads cross only by bounded reference',()=>{
  const record={...inlineInkRecord(null),frozen:true};
  const ref={paperId:'paper-1',annotation_id:record.annotation_id,paths:'must not cross'};
  const clean=readerSnapshot({paperId:'paper-1',page:1,inkDraftRecord:record,inkQueueRefs:[ref]});
  assert.equal(clean.inkDraftRecord.frozen,true);assert.deepEqual(clean.inkQueueRefs,[{paperId:ref.paperId,annotation_id:ref.annotation_id}]);
  assert.throws(()=>readerSnapshot({paperId:'paper-1',page:1,inkQueueRefs:Array(33).fill(ref)}));
  assert.throws(()=>readerSnapshot({paperId:'paper-1',page:1,inkQueueRefs:[{...ref,annotation_id:'bad'}]}));
})

test('inline handoff rejects cross-paper, mismatched parent and malformed save identities', () => {
  const base = { paperId: 'paper-1', page: 1 }
  for (const change of [{ paperId: 'paper-2' }, { paperId: '' }, { parentId: '' }, { parentId: ' ' }, { parentId: 'x'.repeat(161) }, { parentId: 'a\u007fb' }, { parentId: 'a\nb' }, { page: 0 }, { page: 2001 }, { previousTool: 'ink' }, { previousTool: 'eraser' }, { previousTool: undefined }]) {
    assert.throws(() => readerSnapshot({ ...base, linkedHandwriting: { ...inlineContext(), ...change } }), Error, JSON.stringify(change))
  }
  for (const change of [{ annotation_id: '' }, { annotation_id: 'not-a-uuid' }, { attempted: undefined }, { attempted: 1 }, { updatedAt: 0 }, { updatedAt: -1 }, { updatedAt: NaN }, { updatedAt: Infinity }, { draft: null }]) {
    assert.throws(() => readerSnapshot({ ...base, inkDraftRecord: { ...inlineInkRecord(), ...change } }), Error, JSON.stringify(change))
  }
  for (const change of [{ paperId: 'paper-2' }, { paperId: '' }, { page: 0 }, { page: 2001 }, { revision: 0 }, { revision: 1.5 }, { revision: Number.MAX_SAFE_INTEGER + 1 }, { parentId: '' }, { parentId: null }, { parentId: 'a'.repeat(161) }, { parentId: 'a\nb' }]) {
    const record = inlineInkRecord(); record.draft = { ...record.draft, ...change }
    assert.throws(() => readerSnapshot({ ...base, inkDraftRecord: record }), Error, JSON.stringify(change))
  }
  for (const paperId of [null, 'paper-2']) {
    assert.throws(() => readerSnapshot({ ...base, paperId, linkedHandwriting: inlineContext() }), /身份/)
    assert.throws(() => readerSnapshot({ ...base, paperId, inkDraftRecord: inlineInkRecord() }), /身份/)
  }
  for (const change of [{ parentId: 'another-annotation' }, { page: 2 }]) {
    assert.throws(() => readerSnapshot({ ...base, linkedHandwriting: { ...inlineContext(), ...change }, inkDraftRecord: inlineInkRecord() }), /不一致/)
  }
  assert.throws(() => readerSnapshot({ ...base, linkedHandwriting: inlineContext(), inkDraftRecord: inlineInkRecord(null) }), /不一致/)
})

test('inline handoff bounds stroke counts, point geometry, pen style and total snapshot bytes', () => {
  const base = { paperId: 'paper-1', page: 1 }, record = inlineInkRecord(), draft = record.draft
  const invalid = [
    { paths: [] }, { paths: Array(65).fill([[0, 0], [1, 1]]) }, { paths: [Array(4097).fill([1, 2])] },
    ...[null, [], [[0, 0]], [[0, 0], [20001, 1]], [[0, 0], [1, 20001]], [[0, 0], [-1, 2]], [[0, 0], [Infinity, 1]], [[0, 0], [NaN, 1]], [[0, 0], [true, 1]], [[0, 0], [1, 2, 3]]].map(path => ({ paths: [path] })),
    ...[0, .49, 8.01, NaN, true].map(width => ({ width })), ...['red', '#fff', '#12345678'].map(color => ({ color })),
  ]
  for (const change of invalid) assert.throws(() => readerSnapshot({ ...base, inkDraftRecord: { ...record, draft: { ...draft, ...change } } }), Error, JSON.stringify(change)?.slice(0, 120))
  for (const width of [.5, 8]) {
    const bounded = { ...record, draft: { ...draft, width, paths: [Array(4096).fill([0, 20000])] } }
    assert.equal(readerSnapshot({ ...base, inkDraftRecord: bounded }).inkDraftRecord.draft.paths[0].length, 4096)
  }
  assert.equal(readerSnapshot({ ...base, inkDraftRecord: { ...record, draft: { ...draft, paths: Array(64).fill([[0, 0], [1, 1]]) } } }).inkDraftRecord.draft.paths.length, 64)
  const unrestorable = { ...record, draft: { ...draft, paths: [Array(4096).fill([1.123456789012345, 2.123456789012345])] } }
  assert.throws(() => readerSnapshot({ ...base, inkDraftRecord: unrestorable }), /128 KiB/)
  const large = { ...record, draft: { ...draft, paths: [Array(4096).fill([1000.123456, 1000.654321])] } }
  assert.ok(Buffer.byteLength(JSON.stringify(large)) < 256 * 1024)
  assert.throws(() => readerSnapshot({ ...base, chatDraft: '字'.repeat(64000), inkDraftRecord: large }), /256 KiB/)
})

test('an invalid linked update retains the last good attempted ink for replacement-frame recovery', () => {
  const e = environment(), snapshot = { paperId: 'paper-1', page: 3, tab: 'annotations', chatDraft: '', linkedHandwriting: inlineContext(), inkDraftRecord: inlineInkRecord() }
  e.message({ type: 'paper-library:reader-state', snapshot })
  e.message({ type: 'paper-library:reader-state', snapshot: { ...snapshot, inkDraftRecord: { ...inlineInkRecord(), annotation_id: 'corrupt-retry-id' } } })
  assert.equal(e.messages.at(-1).value.type, 'paper-library:reader-state-error')
  e.detach(); const target = { postMessage: (value, origin) => e.messages.push({ value, origin }) }; e.bridge.attach(target)
  e.message({ type: 'paper-library:ready' }, target)
  assert.deepEqual(e.messages.at(-1).value.snapshot, snapshot)
  e.bridge.dispose()
})

test('handwriting handoff retains exact bounded vectors, CAS and retry identity across iframe replacement', () => {
  const e = environment()
  const draft = handwrittenDraft()
  // This valid board exceeds the browser keepalive body ceiling. Its parent
  // snapshot must survive independently of an unfinished state_put request.
  draft.board.strokes[0].points = Array.from({ length: 6000 }, (_, index) => [10 + index % 600, 20.125])
  const snapshot = { paperId: 'paper-1', page: 3, tab: 'annotations', chatDraft: '', handwritingDraft: draft }
  assert.ok(Buffer.byteLength(JSON.stringify(draft)) > 60000)
  const expected = structuredClone(snapshot)
  e.message({ type: 'paper-library:reader-state', snapshot })
  // Handoff stores a detached copy, even if the outgoing child keeps editing.
  draft.board.strokes[0].points[0][0] = 999
  e.detach()
  const target = { postMessage: (value, origin) => e.messages.push({ value, origin }) }
  e.bridge.attach(target); e.message({ type: 'paper-library:ready' }, target)
  assert.deepEqual(e.messages.at(-1).value.snapshot, expected)
  e.bridge.dispose()
})

test('handwriting handoff strips PNGs and unknown fields at every retained object boundary', () => {
  const draft = handwrittenDraft(), image = 'data:image/png;base64,' + 'x'.repeat(300000)
  draft.image = image; draft.pdf = image; draft.ownerConfig = { secret: 'never retain' }
  draft.board.image = image; draft.board.strokes[0].image = image
  draft.uncertain.image = image; draft.uncertain.board = { bad: 'payload' }
  draft.recognition.image = image; draft.recognition.model = 'never retain'
  const snapshot = readerSnapshot({ paperId: 'paper-1', page: 3, chatDraft: '', handwritingDraft: draft, image })
  assert.deepEqual(snapshot.handwritingDraft, handwrittenDraft())
  assert.equal(JSON.stringify(snapshot).includes('never retain'), false)
  assert.equal(JSON.stringify(snapshot).includes('data:image'), false)
})

test('handwriting handoff rejects cross-paper identity, malformed versions and invalid provenance', () => {
  const snapshot = { paperId: 'paper-1', page: 3, tab: 'annotations', chatDraft: '' }
  const invalid = [
    { id: 'paper-2' }, { id: '' }, { annotation_id: '' }, { annotation_id: 'a'.repeat(161) },
    { annotation_id: 'control\nid' }, { page: 0 }, { page: 2001 },
    { expected_version: 'not-a-version' }, { expected_version: undefined },
    { uncertain: { request_id: 'not-a-uuid', expected_version: null } },
    { uncertain: { request_id: handwrittenDraft().uncertain.request_id, expected_version: 'bad' } },
    { recognition: { request_id: 'bad' } }, { recognition: [] },
    { transcription_source: 'guessed' }, { transcription_source: 'none' },
    { transcript: '字'.repeat(12001) }, { transcript: '😀'.repeat(12001) },
    { boardDirty: 'true' }, { updatedAt: 0 }, { updatedAt: -1 }, { updatedAt: Infinity }, { updatedAt: NaN },
  ]
  for (const change of invalid) {
    assert.throws(() => readerSnapshot({ ...snapshot, handwritingDraft: { ...handwrittenDraft(), ...change } }), Error, JSON.stringify(change))
  }
  assert.throws(() => readerSnapshot({ ...snapshot, paperId: null, handwritingDraft: handwrittenDraft() }), /身份/)
  const e = environment()
  const good = { ...snapshot, handwritingDraft: handwrittenDraft() }
  e.message({ type: 'paper-library:reader-state', snapshot: good })
  e.message({ type: 'paper-library:reader-state', snapshot: { ...good, handwritingDraft: { ...good.handwritingDraft, id: 'paper-2' } } })
  assert.equal(e.messages.at(-1).value.type, 'paper-library:reader-state-error')
  e.message({ type: 'paper-library:ready' })
  assert.deepEqual(e.messages.at(-1).value.snapshot, good)
  e.bridge.dispose()
})

test('handwriting handoff validates finite in-board coordinates, strokes and byte budgets', () => {
  const base = handwrittenDraft(), stroke = base.board.strokes[0]
  const invalidBoards = [
    null, [], { ...base.board, width: 0 }, { ...base.board, height: 4097 }, { ...base.board, width: Infinity },
    { ...base.board, strokes: Array(129).fill(stroke) },
    { ...base.board, strokes: [{ ...stroke, points: Array(8193).fill([10, 20]) }] },
    ...[null, [], [[0, 0]], [[0, 0], [641, 1]], [[0, 0], [1, 361]], [[0, 0], [-1, 2]],
      [[0, 0], [Infinity, 0]], [[0, 0], [NaN, 0]], [[0, 0], [true, 0]], [[0, 0], [1, 2, 3]]
    ].map(points => ({ ...base.board, strokes: [{ ...stroke, points }] })),
    ...['red', '#fff', '#12345678'].map(color => ({ ...base.board, strokes: [{ ...stroke, color }] })),
    ...[0, 16.1, NaN, true].map(width => ({ ...base.board, strokes: [{ ...stroke, width }] })),
  ]
  for (const board of invalidBoards) {
    assert.throws(() => readerSnapshot({ paperId: 'paper-1', page: 3, handwritingDraft: { ...base, board } }), Error, JSON.stringify(board)?.slice(0, 120))
  }
  const oversizedBoard = { ...base.board, strokes: [{ ...stroke, points: Array(8192).fill([1.123456789012345, 2.123456789012345]) }] }
  assert.throws(() => readerSnapshot({ paperId: 'paper-1', page: 3, handwritingDraft: { ...base, board: oversizedBoard } }), /256 KiB/)
  const bigBoard = { width: 2048, height: 2048, strokes: [{ ...stroke, points: Array(7000).fill([1000.123456, 1000.654321]) }] }
  assert.ok(Buffer.byteLength(JSON.stringify(bigBoard)) < 256 * 1024)
  assert.throws(() => readerSnapshot({ paperId: 'paper-1', page: 3, chatDraft: '字'.repeat(64000), handwritingDraft: { ...base, board: bigBoard } }), /256 KiB/)
})

test('handwriting handoff accepts blank boards, full worker dimensions and Unicode transcript limit', () => {
  const draft = { ...handwrittenDraft(), board: { width: 4096, height: 1, strokes: [{ points: [[0, 0], [4096, 1]], color: '#Ab12Cd', width: 16 }] },
    transcript: '😀'.repeat(12000), uncertain: null, recognition: null, expected_version: null, boardDirty: false }
  const snapshot = readerSnapshot({ paperId: 'paper-1', page: 3, handwritingDraft: draft })
  assert.deepEqual(snapshot.handwritingDraft, draft)
  const blank = { ...draft, board: { width: 640, height: 360, strokes: [] }, transcript: '', transcription_source: 'none' }
  assert.deepEqual(readerSnapshot({ paperId: 'paper-1', page: 3, handwritingDraft: blank }).handwritingDraft, blank)
  assert.equal(Object.hasOwn(readerSnapshot({ paperId: 'paper-1', page: 3, handwritingDraft: null }), 'handwritingDraft'), false)
})

function environment({ modern = false } = {}) {
  const listeners = new Set(), frames = new Map(), timers = new Map(), messages = []
  let sequence = 0, current = 'source', state = { draft: '', phase: 'plain', occurrences: [], attachmentIds: [], draftRev: 1 }
  const operations = [], inputEdits = [], refInserts = [], draftWrites = [], tabOptions = [], resourceOptions = []
  const window = {
    location: { origin: 'http://localhost:3080' },
    addEventListener: (_, listener) => listeners.add(listener),
    removeEventListener: (_, listener) => listeners.delete(listener),
    requestAnimationFrame: fn => { frames.set(++sequence, fn); return sequence },
    cancelAnimationFrame: id => frames.delete(id),
    setTimeout: fn => { timers.set(++sequence, fn); return sequence },
    clearTimeout: id => timers.delete(id),
  }
  let block, applied = true
  const scope = {}
  const binding = { ctx: scope, session: { getSnapshot: () => ({ removed: false }) } }
  const sessionInput = {
    state: { getSnapshot: () => state },
    focus: () => {},
    notify: (level, text) => { inputEdits.push({ name: 'notify', request: { level, text } }) },
    canInsertReferences: () => !['adjudicating', 'submitting', 'sending'].includes(state.phase) && !block,
    insertReference: (insert, span) => {
      refInserts.push({ insert, span })
      if (!applied) return false
      state = { ...state, draft: `${state.draft}${state.draft ? ' ' : ''}${insert.clipboardText} `, draftRev: state.draftRev + 1, occurrences: [...state.occurrences, { ref: insert.ref, offset: state.draft.length, length: insert.clipboardText.length }] }
      return true
    },
  }
  const ctx = {
    sessions: {
      refresh: async () => { operations.push('refresh') },
      binding: id => ['source', 'paper', 'other'].includes(id) ? binding : undefined,
      open: id => { current = id; operations.push(`open:${id}`) },
      subagentAddress: () => undefined,
      list: { getSnapshot: () => ({ current }) },
    },
    conversation: {
      input: {
        for: actx => { assert.equal(actx, scope); return sessionInput },
        requestDraftInitialization: (target, options) => {
          assert.equal(target, binding)
          draftWrites.push({ prompt: options.prompt, whenDraftExists: options.whenDraftExists })
          if (!applied) return 'blocked'
          state = { ...state, draft: state.draft ? `${state.draft}\n\n${options.prompt}` : options.prompt, draftRev: state.draftRev + 1 }
          return 'applied'
        },
      },
      blocks: { storeFor: () => ({ getSnapshot: () => block }) },
    },
    sidebarRight: {
      openTab: (kind, options) => { operations.push(`tab:${current}:${kind}`); tabOptions.push({ kind, options }) },
      openResource: (address, options) => { resourceOptions.push({ address, options }) },
    },
  }
  if (modern) {
    let retained = false, refreshes = 0
    const open = ctx.sessions.open
    delete ctx.sessions.open
    ctx.get = key => key === 'uiWorkspace' ? { openSession: open } : undefined
    ctx.sessions.refresh = async () => { refreshes++; operations.push('refresh') }
    ctx.sessions.list = { getSnapshot: () => ({ byId: refreshes > 1 ? { paper: { id: 'paper' } } : {} }) }
    ctx.sessions.binding = id => current === id || (id === 'paper' && retained) ? binding : undefined
    ctx.sessions.retainInfo = id => ({ getSnapshot: () => ({ retainedBy: current === id ? { mainView: 1 } : {} }) })
    ctx.sessions.using = async (id, options, operation) => {
      assert.equal(id, 'paper')
      assert.equal(options.source, 'controllerOperation')
      retained = true
      operations.push(`retain:${id}`)
      try { return await operation({ binding }) }
      finally { retained = false; operations.push(`release:${id}`) }
    }
  }
  const bridge = createConversationBridge({ window, ctx })
  const target = { postMessage: (value, origin) => messages.push({ value, origin }) }
  const detach = bridge.attach(target)
  const message = (data, source = target, origin = window.location.origin) => {
    for (const listener of listeners) listener({ source, origin, data: { version: 1, ...data } })
  }
  const frame = () => { for (const [id, fn] of [...frames]) { frames.delete(id); fn() } }
  const action = (action, extra = {}) => message({ type: 'paper-library:conversation-action', requestId: 'request-1', action, sessionId: 'paper', ...extra })
  return { window, ctx, bridge, target, detach, message, action, frame, timers, messages, operations, inputEdits, refInserts, draftWrites, listeners, tabOptions, resourceOptions, getDraft: () => state.draft,
    setState: value => { state = { ...state, ...value } },
    setCurrent: value => { current = value }, setBlock: value => { block = value }, setApplied: value => { applied = value },
  }
}

test('current DSH appends the draft while retaining the cold session without stealing the right sidebar tab', async () => {
  const e = environment({ modern: true })
  assert.equal(e.ctx.sessions.binding('paper'), undefined)
  e.action('draft', { text: 'Synthetic paper question' })
  await tick()
  assert.deepEqual(e.operations, ['refresh', 'refresh', 'retain:paper', 'open:paper', 'release:paper'])
  assert.deepEqual(e.draftWrites, [{ prompt: 'Synthetic paper question', whenDraftExists: 'append' }])
  assert.equal(e.tabOptions.length, 0)
  assert.equal(e.getDraft(), 'Synthetic paper question')
  assert.equal(e.messages.at(-1).value.ok, true)
  e.bridge.dispose()
})

test('only the registered iframe, same origin and supported message version may access main conversations', async () => {
  const e = environment()
  const data = { type: 'paper-library:conversation-action', requestId: 'a', action: 'refresh' }
  e.message(data, {}, e.window.location.origin)
  e.message(data, e.target, 'https://attacker.invalid')
  e.message({ ...data, version: 2 })
  await tick()
  assert.deepEqual(e.operations, [])
  e.message(data)
  await tick()
  assert.deepEqual(e.operations, ['refresh'])
  assert.deepEqual(e.messages.at(-1), { value: { type: 'paper-library:conversation-result', version: 1, requestId: 'a', ok: true }, origin: e.window.location.origin })
  e.detach()
  e.message({ ...data, requestId: 'b' })
  await tick()
  assert.deepEqual(e.operations, ['refresh'])
  e.bridge.dispose()
})

test('draft appends onto an existing draft via host CAS API and never reopens a generic library tab', async () => {
  const e = environment()
  e.setState({ draft: '已有问题', draftRev: 9 })
  e.action('draft', { text: '第 3 页：这个假设成立吗？' })
  await tick()
  assert.deepEqual(e.operations, ['refresh', 'open:paper'])
  assert.deepEqual(e.draftWrites, [{ prompt: '第 3 页：这个假设成立吗？', whenDraftExists: 'append' }])
  assert.equal(e.getDraft(), '已有问题\n\n第 3 页：这个假设成立吗？')
  assert.equal(e.tabOptions.length, 0)
  assert.equal(e.messages.at(-1).value.ok, true)
  assert.equal(e.timers.size, 0)
  e.bridge.dispose()
})

test('appending to chip-bearing drafts preserves existing chips and attachments', () => {
  const e = environment()
  const occurrences = [{ offset: 2, length: 11, ref: 'opaque-file' }, { offset: 14, length: 6, ref: 'opaque-session' }]
  const attachmentIds = ['image-1']
  e.setState({ draft: '看 @paper.pdf  和 @其他会话', occurrences, attachmentIds, draftRev: 23 })
  appendConversationDraft(e.ctx, 'paper', '引用的原文')
  assert.deepEqual(e.draftWrites, [{ prompt: '引用的原文', whenDraftExists: 'append' }])
  const after = e.ctx.conversation.input.for(e.ctx.sessions.binding('paper').ctx).state.getSnapshot()
  assert.equal(after.occurrences, occurrences)
  assert.equal(after.attachmentIds, attachmentIds)
  assert.ok(after.draft.includes('引用的原文'))
  e.bridge.dispose()
})

const harness = resolve(process.env.DSH_CHECKOUT ?? join(dirname(fileURLToPath(import.meta.url)), '../../../deepseek-ai/deepseek-harness'))
const cordisModule = join(harness, 'vendor/cordis/lib/index.js')
test('public SessionInput resolver targets the requested retained binding without touching other sessions', () => {
  const drafts = { hidden: 'Hidden draft A.', target: 'Existing draft B.' }
  const makeInput = key => ({ state: { getSnapshot: () => ({ phase: 'plain', draft: drafts[key], draftRev: 1, occurrences: [] }) }, focus: () => {} })
  const inputs = { hidden: makeInput('hidden'), target: makeInput('target') }
  const bindings = { hidden: { ctx: 'ctx-hidden', session: { getSnapshot: () => ({ removed: false }) } }, target: { ctx: 'ctx-target', session: { getSnapshot: () => ({ removed: false }) } } }
  const ctx = {
    sessions: { binding: id => bindings[id], subagentAddress: () => undefined },
    conversation: {
      input: {
        for: actx => actx === 'ctx-hidden' ? inputs.hidden : inputs.target,
        requestDraftInitialization: (binding, options) => { drafts.target = `${drafts.target}\n\n${options.prompt}`; return 'applied' },
      },
      blocks: { storeFor: () => ({ getSnapshot: () => undefined }) },
    },
  }
  appendConversationDraft(ctx, 'target', 'The quoted paper passage.')
  assert.equal(drafts.hidden, 'Hidden draft A.')
  assert.equal(drafts.target, 'Existing draft B.\n\nThe quoted paper passage.')
})

test('submission and blocked inputs reject append while claimed chip drafts accept it', () => {
  const e = environment()
  for (const phase of ['adjudicating', 'submitting', 'sending']) {
    e.setState({ draft: '/model pending', phase })
    assert.throws(() => appendConversationDraft(e.ctx, 'paper', 'new note'), /现有草稿已保留/)
  }
  e.setState({ draft: '/model pending', phase: 'claimed' })
  assert.equal(appendConversationDraft(e.ctx, 'paper', 'new note'), true)
  e.setState({ phase: 'plain' }); e.setBlock({ reason: '模型尚未加载' })
  assert.throws(() => appendConversationDraft(e.ctx, 'paper', 'new note'), /模型尚未加载/)
  assert.equal(e.draftWrites.length, 1)
  e.setBlock(undefined); e.setApplied(false)
  assert.throws(() => appendConversationDraft(e.ctx, 'paper', 'new note'), /现有草稿已保留/)
  e.bridge.dispose()
})

test('open completes immediately without composer mutation or sidebar tab switching', async () => {
  const e = environment()
  e.action('open')
  await tick()
  assert.deepEqual(e.operations, ['refresh', 'open:paper'])
  assert.equal(e.draftWrites.length, 0)
  assert.equal(e.tabOptions.length, 0)
  assert.equal(e.messages.at(-1).value.ok, true)
  e.bridge.dispose()
})

test('same-frame duplicate request IDs replay results without a second insertion', async () => {
  const e = environment()
  e.action('draft', { text: 'one note' }); e.action('draft', { text: 'one note' })
  await tick()
  e.action('draft', { text: 'one note' })
  await tick()
  assert.equal(e.draftWrites.length, 1)
  assert.deepEqual(e.messages.at(-1).value, e.messages.at(-2).value)
  e.bridge.dispose()
})

test('missing sessions, invalid actions, and invalid draft payloads leave navigation and inputs untouched', async () => {
  const e = environment()
  e.action('open', { sessionId: 'missing', requestId: 'missing' })
  e.action('send', { requestId: 'send' })
  e.action('draft', { text: '', requestId: 'empty' })
  await tick()
  assert.equal(e.messages.length, 3)
  assert.ok(e.messages.every(message => message.value.ok === false))
  assert.equal(e.draftWrites.length, 0)
  assert.ok(e.operations.every(operation => operation === 'refresh'))
  e.bridge.dispose()
})

test('reference navigation timeout cleans up and plugin disposal releases its listener and timers', async () => {
  const e = environment()
  const hash = 'a'.repeat(64)
  const timedOut = e.bridge.openReference({ sessionId: 'source', paperId: 'paper-1', page: 3, snapshot_id: hash })
  const check = assert.rejects(timedOut, /超时/)
  for (const fn of e.timers.values()) fn()
  await check
  assert.equal(e.timers.size, 0)
  assert.equal(e.resourceOptions.length, 1)
  e.action('open')
  await tick()
  const pending = e.bridge.openReference({ sessionId: 'paper', paperId: 'paper-1', page: 3, snapshot_id: hash })
  const rejected = assert.rejects(pending, /文献库插件已卸载/)
  e.bridge.dispose()
  await rejected
  assert.equal(e.listeners.size, 0)
  assert.equal(e.timers.size, 0)
})

test('a terminal navigation failure reaches a replacement frame once and never repeats on later mounts', async () => {
  const e = environment()
  e.setState({ phase: 'submitting' })
  e.action('draft', { text: 'My annotation' })
  e.detach()
  await tick()
  const replacement = { postMessage: (value, origin) => e.messages.push({ value, origin }) }
  const detach = e.bridge.attach(replacement)
  e.message({ type: 'paper-library:ready' }, replacement)
  const result = e.messages.at(-1).value
  assert.equal(result.relay, true)
  assert.equal(result.sessionId, 'paper')
  assert.equal(result.ok, false)
  assert.match(result.error, /现有草稿已保留/)
  const count = e.messages.length
  e.message({ type: 'paper-library:ready' }, replacement)
  assert.equal(e.messages.length, count)
  detach()
  const later = { postMessage: () => assert.fail('An already consumed action must not be replayed') }
  e.bridge.attach(later)
  e.message({ type: 'paper-library:ready' }, later)
  e.bridge.dispose()
})

test('an unmounting source frame still delivers the completed result to a ready replacement frame', async () => {
  const e = environment()
  e.action('open')
  e.detach()
  const replacement = { postMessage: (value, origin) => e.messages.push({ value, origin }) }
  e.bridge.attach(replacement)
  e.message({ type: 'paper-library:ready' }, replacement)
  await tick()
  assert.equal(e.messages.at(-1).value.relay, true)
  assert.equal(e.messages.at(-1).value.ok, true)
  e.bridge.dispose()
})

test('a reading snapshot keeps both pages of a pending text selection', () => {
  const segments = [{page:3,text:'First half',rects:[[1,50,30,61]]},{page:4,text:'Second half',rects:[[1,2,30,13]]}];
  const selection = {...segments[0],text:'First half\n\nSecond half',segments};
  const annotationDraft = {mode:'underline',id:'paper-1',page:3,comment:'',selection,batchId:'12345678-1234-1234-1234-123456789abc'};
  const snapshot = readerSnapshot({paperId:'paper-1',page:4,readerSelection:selection,annotationDraft});
  assert.deepEqual(snapshot.readerSelection,selection);
  assert.deepEqual(snapshot.annotationDraft,annotationDraft);
});

test('the latest bounded reading snapshot restores once per new iframe, preserving PDF and chat drafts', () => {
  const e = environment()
  const snapshot = { paperId: 'paper-1', page: 3, tab: 'conversation', chatDraft: '这里需要进一步核验', chatContext: { annotationIds: ['note-1'], selection: { page: 3, text: 'The selected source passage.' } }, annotationDraft: { mode: 'highlight', id: 'paper-1', page: 3, comment: '我的问题', selection: { page: 3, text: 'Quoted evidence.', rects: [[1, 2, 30, 40]] } }, image: 'data:must-not-be-retained' }
  e.message({ type: 'paper-library:reader-state', snapshot })
  e.detach()
  const target = { postMessage: (value, origin) => e.messages.push({ value, origin }) }
  e.bridge.attach(target)
  e.message({ type: 'paper-library:ready' }, target)
  const restored = e.messages.at(-1).value
  assert.equal(restored.type, 'paper-library:restore')
  assert.equal(restored.snapshot.chatDraft, snapshot.chatDraft)
  assert.deepEqual(restored.snapshot.chatContext, snapshot.chatContext)
  assert.deepEqual(restored.snapshot.annotationDraft, snapshot.annotationDraft)
  assert.equal(Object.hasOwn(restored.snapshot, 'image'), false)
  const count = e.messages.length
  e.message({ type: 'paper-library:ready' }, target)
  assert.equal(e.messages.length, count)
  e.bridge.dispose()
})

test('invalid or oversized snapshots preserve the last good reading state and never retain arbitrary fields', () => {
  const e = environment()
  const snapshot = { paperId: 'paper-1', page: 1, tab: 'reader', chatDraft: 'small draft' }
  e.message({ type: 'paper-library:reader-state', snapshot })
  e.message({ type: 'paper-library:reader-state', snapshot: { ...snapshot, annotationDraft: { mode: 'note', id: 'paper-1', page: 1, comment: '文'.repeat(64000), quote: '文'.repeat(64000) } } })
  assert.equal(e.messages.at(-1).value.type, 'paper-library:reader-state-error')
  e.message({ type: 'paper-library:ready' })
  assert.deepEqual(e.messages.at(-1).value.snapshot, snapshot)
  assert.throws(() => readerSnapshot({ ...snapshot, page: -1 }), /页码/)
  assert.throws(() => readerSnapshot({ ...snapshot, annotationDraft: { mode: 'image' } }), /草稿类型/)
  assert.throws(() => readerSnapshot({ ...snapshot, chatContext: { annotationIds: Array(1001).fill('note') } }), /1000/)
  assert.throws(() => readerSnapshot({ ...snapshot, chatContext: { annotationIds: [], selection: { page: 2, text: 'x'.repeat(8001) } } }), /长度/)
  assert.throws(() => readerSnapshot({ ...snapshot, annotationDraft: { mode: 'note', id: 'paper-1', page: 1, comment: '文'.repeat(64000), quote: '文'.repeat(64000) } }), /256 KiB/)
  e.bridge.dispose()
})

test('reading panel position and underline or strikeout drafts survive iframe replacement without raster caches', () => {
  for (const mode of ['underline', 'strikeout']) {
    const e = environment()
    const snapshot = { paperId: 'paper-1', page: 2, tab: 'reader', chatDraft: 'A continuing paper question',
      panels: { side: 'left', annotations: true, metadata: false, chat: true, image: 'discard-me', width: 9000 },
      annotationDraft: { id: 'paper-1', page: 2, mode, color: '#4b8CDD', comment: 'Reader interpretation',
        selection: { page: 2, text: 'Exact original passage', rects: [[10, 20, 90, 35]], renderedImage: 'discard-me' } },
      residentPages: [{ page: 1, image: 'discard-me', words: ['discard-me'] }],
    }
    e.message({ type: 'paper-library:reader-state', snapshot }); e.detach()
    const target = { postMessage: (value, origin) => e.messages.push({ value, origin }) }; e.bridge.attach(target)
    e.message({ type: 'paper-library:ready' }, target)
    const restored = e.messages.at(-1).value.snapshot
    assert.deepEqual(restored.panels, { side: 'left', annotations: true, metadata: false, chat: true })
    assert.equal(restored.annotationDraft.mode, mode); assert.equal(restored.annotationDraft.color, '#4b8CDD')
    assert.deepEqual(restored.annotationDraft.selection, { page: 2, text: 'Exact original passage', rects: [[10, 20, 90, 35]] })
    assert.equal(Object.hasOwn(restored, 'residentPages'), false)
    assert.equal(restored.chatDraft, snapshot.chatDraft)
    e.bridge.dispose()
  }
})

test('invalid panel placement or annotation color cannot overwrite the last good reader snapshot', () => {
  const e = environment()
  const snapshot = { paperId: 'paper-1', page: 4, tab: 'annotations', chatDraft: '', panels: { side: 'right', annotations: true, metadata: false, chat: false }, annotationDraft: { id: 'paper-1', page: 4, mode: 'strikeout', color: '#ffdb66', comment: '' } }
  e.message({ type: 'paper-library:reader-state', snapshot })
  for (const color of ['red', '#fff', '#11223344', '', 42]) {
    assert.throws(() => readerSnapshot({ ...snapshot, annotationDraft: { ...snapshot.annotationDraft, color } }), /颜色/)
    e.message({ type: 'paper-library:reader-state', snapshot: { ...snapshot, annotationDraft: { ...snapshot.annotationDraft, color } } })
    assert.equal(e.messages.at(-1).value.type, 'paper-library:reader-state-error')
  }
  assert.throws(() => readerSnapshot({ ...snapshot, panels: { side: 'bottom' } }), /侧栏位置/)
  e.message({ type: 'paper-library:reader-state', snapshot: { ...snapshot, panels: { side: 'bottom' } } })
  assert.equal(e.messages.at(-1).value.type, 'paper-library:reader-state-error')
  e.message({ type: 'paper-library:ready' })
  assert.deepEqual(e.messages.at(-1).value.snapshot, snapshot)
  e.bridge.dispose()
})

test('up to 1000 annotation identities and revisions restore without retaining note bodies', () => {
  const refs = Array.from({ length: 1000 }, (_, index) => ({ id: `note-${index}`, version: 'a'.repeat(64), text: 'not retained' }))
  const snapshot = readerSnapshot({ paperId: 'paper-1', page: 1, tab: 'conversation', chatDraft: '', chatContext: { annotationRefs: refs } })
  assert.equal(snapshot.chatContext.annotationRefs.length, 1000)
  assert.equal(Object.hasOwn(snapshot.chatContext.annotationRefs[0], 'text'), false)
  assert.throws(() => readerSnapshot({ paperId: 'paper-1', page: 1, chatContext: { annotationRefs: [{ id: 'note', version: 'stale?' }] } }), /版本/)
})

test('the bridge transfers canonical draft tokens as structured chips and rejects mismatched snapshot identity', async () => {
  const e = environment()
  const hash = 'a'.repeat(64), ref = `[[paper-library-ref:v1:paper-1:${hash}]]`
  const reference = { ref, label: '批注 3 条', clipboardText: ref }
  e.action('draft', { text: 'Readable snapshot', draft_text: `${ref}\n\n我的问题`, reference, snapshot_id: hash })
  await tick()
  assert.equal(e.refInserts.length, 1)
  assert.equal(e.refInserts[0].insert.ref, ref)
  assert.equal(e.refInserts[0].insert.source, 'paper-library-annotations')
  assert.equal(e.draftWrites.at(-1).prompt, '我的问题')
  e.action('draft', { requestId: 'wrong', text: 'Readable snapshot', draft_text: ref, reference, snapshot_id: 'b'.repeat(64) })
  await tick()
  assert.match(e.messages.at(-1).value.error, /快照不一致/)
  assert.equal(e.refInserts.length, 1)
  e.bridge.dispose()
})

test('reference page navigation uses an existing ready reader or opens the paper resource without touching composer', async () => {
  const e = environment()
  e.setCurrent('paper')
  const pending = e.bridge.openReference({ sessionId: 'paper', paperId: 'paper-1', page: 8, snapshot_id: 'a'.repeat(64) })
  assert.equal(e.resourceOptions[0]?.address, 'dsh-resource://paper-library/paper/paper-1')
  e.message({ type: 'paper-library:ready' })
  await pending
  assert.equal(e.messages.at(-1).value.type, 'paper-library:reference-open')
  assert.equal(e.messages.at(-1).value.page, 8)
  assert.equal(e.draftWrites.length, 0)
  e.setCurrent('other')
  await assert.rejects(e.bridge.openReference({ sessionId: 'paper', paperId: 'paper-1', page: 8, snapshot_id: 'a'.repeat(64) }), /其他对话/)
  e.bridge.dispose()
})

test('each sidebar tab restores only its own reading snapshot', () => {
  const e = environment()
  const a = [], b = []
  const targetA = { postMessage: (value, origin) => a.push({ value, origin }) }
  const targetB = { postMessage: (value, origin) => b.push({ value, origin }) }
  const detachA = e.bridge.attach(targetA, 'tab-a')
  const detachB = e.bridge.attach(targetB, 'tab-b')
  e.message({ type: 'paper-library:reader-state', snapshot: { paperId: 'paper-1', page: 3 } }, targetA)
  e.message({ type: 'paper-library:reader-state', snapshot: { paperId: 'paper-2', page: 7 } }, targetB)
  detachA(); detachB()
  const targetA2 = { postMessage: (value, origin) => a.push({ value, origin }) }
  const targetB2 = { postMessage: (value, origin) => b.push({ value, origin }) }
  e.bridge.attach(targetA2, 'tab-a')
  e.bridge.attach(targetB2, 'tab-b')
  e.message({ type: 'paper-library:ready' }, targetA2)
  e.message({ type: 'paper-library:ready' }, targetB2)
  assert.equal(a.at(-1).value.type, 'paper-library:restore')
  assert.equal(a.at(-1).value.snapshot.paperId, 'paper-1')
  assert.equal(b.at(-1).value.type, 'paper-library:restore')
  assert.equal(b.at(-1).value.snapshot.paperId, 'paper-2')
  e.bridge.dispose()
})

test('the reader may ask for a split pane, opened as a reload-safe paper resource address', () => {
  const e = environment()
  e.message({ type: 'paper-library:open-pane', id: 'paper-9' })
  assert.deepEqual(e.resourceOptions, [{ address: 'dsh-resource://paper-library/paper/paper-9', options: { kind: 'paper-library-paper', preferNewPane: true } }])
  e.message({ type: 'paper-library:open-pane', id: '' })
  e.message({ type: 'paper-library:open-pane', id: 'x'.repeat(201) })
  assert.equal(e.resourceOptions.length, 1)
  assert.equal(e.tabOptions.length, 0)
  assert.equal(e.messages.at(-1).value.type, 'paper-library:reader-state-error')
  e.bridge.dispose()
})

test('native paper tabs use a per-paper resource and the tab label is scoped to the originating frame', () => {
  const e = environment(), opened = []
  e.ctx.sidebarRight.openResource = (address, options) => opened.push({address,options})
  e.message({ type: 'paper-library:open-tab', id: 'paper-9', title: 'Example paper', url: 'https://invalid.test' })
  e.message({ type: 'paper-library:open-tab', id: '../private' })
  assert.deepEqual(opened,[{address:'dsh-resource://paper-library/paper/paper-9',
    options:{kind:'paper-library-paper',params:{title:'Example paper'}}}])
  assert.equal(e.messages.at(-1).value.type,'paper-library:reader-state-error')
  const background = {postMessage(){}}
  e.bridge.attach(background, 'paper-tab-2', () => false)
  e.message({type:'paper-library:open-tab',id:'another'},background)
  assert.equal(opened.length,1)
  e.message({type:'paper-library:tab-label',label:'对照阅读'},background)
  assert.equal(e.bridge.tabLabel('paper-tab-2'),'对照阅读')
  assert.equal(e.bridge.tabLabel('default'),undefined)
  e.bridge.forgetTabLabel('paper-tab-2')
  assert.equal(e.bridge.tabLabel('paper-tab-2'),undefined)
  e.bridge.dispose()
})

test('the library opens the fixed slides workbench without forwarding page URLs or paths', () => {
  const e = environment()
  e.message({ type: 'paper-library:open-slides', url: 'https://invalid.test', root: '/private' })
  assert.deepEqual(e.tabOptions, [{ kind: 'paper-library-slides', options: { preferNewPane: true } }])
  e.detach()
  e.message({ type: 'paper-library:open-slides' })
  assert.equal(e.tabOptions.length, 1)
  e.bridge.dispose()
})

test('catalog slide links use validated ids and independent tabs', () => {
  const e = environment()
  const id = 'pd-' + 'a'.repeat(32)
  e.message({ type: 'paper-library:open-slides', id })
  assert.deepEqual(e.tabOptions, [{ kind: 'paper-library-slides', options: { preferNewPane: true, revealIfOpened: false, params: { project: id } } }])
  e.message({ type: 'paper-library:open-slides', id: '../../private' })
  assert.equal(e.tabOptions.length, 1)
  assert.equal(e.messages.at(-1).value.type, 'paper-library:reader-state-error')
  e.bridge.dispose()
})

test('the bridge navigates a ready tab to a re-requested paper only', () => {
  const e = environment()
  assert.equal(e.bridge.openPaper(e.target, 'paper-4'), false)
  e.message({ type: 'paper-library:ready' })
  assert.equal(e.bridge.openPaper(e.target, 'paper-4'), true)
  assert.deepEqual(e.messages.at(-1).value, { type: 'paper-library:open-paper', version: 1, id: 'paper-4' })
  e.bridge.dispose()
})

test('reference jumps land in the pane the reader last touched', async () => {
  const e = environment()
  const b = []
  const targetB = { postMessage: (value, origin) => b.push({ value, origin }) }
  e.bridge.attach(targetB, 'tab-b')
  e.message({ type: 'paper-library:ready' })
  e.message({ type: 'paper-library:ready' }, targetB)
  // Without the activity hint the older bridge delivered to the newest frame (B).
  e.message({ type: 'paper-library:reader-state', snapshot: { paperId: 'paper-1', page: 2 } })
  e.setCurrent('paper')
  await e.bridge.openReference({ sessionId: 'paper', paperId: 'paper-1', page: 9, snapshot_id: 'a'.repeat(64) })
  assert.equal(b.filter(m => m.value.type === 'paper-library:reference-open').length, 0)
  assert.equal(e.messages.at(-1).value.type, 'paper-library:reference-open')
  assert.equal(e.messages.at(-1).value.page, 9)
  e.bridge.dispose()
})

test('reader handoff preserves the current board surface separately from PDF position',()=>{
 const workspace={section:'board',current:{kind:'board',id:'synthetic-board',title:'Synthetic board'},table:false};
 const snapshot=readerSnapshot({paperId:'paper-1',page:8,tab:'annotations',workspace});
 assert.deepEqual(snapshot.workspace,workspace);assert.equal(snapshot.page,8);
 assert.deepEqual(readerSnapshot({paperId:null,page:1,workspace}).workspace,workspace);
});

test('board switch survives frame recreation without overwriting retained annotation draft',()=>{
 const e=environment(),workspace={section:'board',current:{kind:'board',id:'synthetic-board',title:'Synthetic board'},table:false};
 e.message({type:'paper-library:reader-state',snapshot:{paperId:'paper-1',page:3,chatDraft:'kept draft'}});
 e.message({type:'paper-library:workspace-state',workspace});
 e.detach();e.bridge.attach(e.target);e.message({type:'paper-library:ready'});
 const restored=e.messages.at(-1).value.snapshot;assert.deepEqual(restored.workspace,workspace);assert.equal(restored.chatDraft,'kept draft');assert.equal(restored.page,3);
});
