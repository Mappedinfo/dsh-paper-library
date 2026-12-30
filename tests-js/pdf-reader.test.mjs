import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
const context = vm.createContext({ window: {} });
const readerSource = await readFile(new URL('../web/pdf-reader.js', import.meta.url), 'utf8');
vm.runInContext(readerSource, context);
const { createPageWindow, validateLayout, pageMetrics, pageAt, visibleWindow, mergeSelection, clipWords, joinSelection, hexTint, annotationTint, inkPoint, createInkBuffer, createInputPolicy, createInkTrace, createInkOverlays, regionRects, minimumScroll, nearestTextPosition } = context.window.PaperPDFReader;
const plain = value => JSON.parse(JSON.stringify(value));
const flush = () => new Promise(resolve => setImmediate(resolve));
test('saved range endpoints preserve partial words and disambiguate repeated text by location', () => {
  const { annotationEndpoints } = context.window.PaperPDFReader;
  const words = [
    { text: 'Source', rect: [10, 10, 40, 20] }, { text: 'word', rect: [42, 10, 60, 20] },
    { text: 'Source', rect: [200, 10, 230, 20] }, { text: 'word', rect: [232, 10, 250, 20] },
  ];
  const quote = { text: 'ource wo', type: 'underline', rects: [[205, 10, 242, 20]] };
  assert.deepEqual(plain(annotationEndpoints(words, quote)), { start: { index: 2, offset: 1 }, end: { index: 3, offset: 2 } });
  assert.equal(annotationEndpoints(words, { ...quote, rects: [[100, 10, 150, 20]] }), null);
  assert.deepEqual(plain(annotationEndpoints(words.slice(0, 2), { ...quote, type: 'note' })), { start: { index: 0, offset: 1 }, end: { index: 1, offset: 2 } });
});
function inputLifecycle() {
  const buffer = createInkBuffer(), paths = [], events = [], messages = [], style = { width: 2, color: '#336699' }, origin = { paperId: 'paper-a', page: 1 };
  let captured = true;
  const root = { hasPointerCapture: () => captured, releasePointerCapture: () => { captured = false; } };
  const scope = vm.createContext({ ink: buffer, root, inkGesture: null, inkFrame: null, inkEnabled: true, markupGesture: null, rectangleGesture: null, touchPan: null, handledTouches: new Set(),
    inkDetails: () => { const draft = buffer.preview(); return { ...origin, strokes: draft?.paths.length || 0, points: draft?.paths.reduce((sum, path) => sum + path.length, 0) || 0, revision: draft?.revision }; },
    traceInk: createInkTrace(value => events.push(plain(value))), inkChanged: () => paths.push(plain(buffer.snapshot())), paintInk() {}, inputEnded() {},
    nativePointerEnded() {}, endTouchPan() {}, endTouch() {}, endMarkup() {}, endRectangle() {}, onStatus: message => messages.push(message), window: { cancelAnimationFrame() {} } });
  const extract = (start, end) => readerSource.slice(readerSource.indexOf(start), readerSource.indexOf(end, readerSource.indexOf(start)));
  vm.runInContext(extract('function endInk(', 'function appendInk(') + '\n' + extract('function pointerCancel(', 'function restoreInkDraft(') + '\n' + extract('function setInkEnabled(', 'function setPenOnly('), scope);
  function start(pointerType = 'pen') { captured = true; buffer.start(origin, [10, 20], style); buffer.append([30, 40]); scope.inkGesture = { pointerId: 7, pointerType }; }
  const event = (type, extra = {}) => ({ type, pointerId: 7, pointerType: 'pen', target: root, ...extra });
  return { buffer, paths, events, messages, scope, root, start, event, loseCapture() { captured = false; } };
}
test('browser interruptions retain collected Ink and a later pointerup cannot duplicate it', () => {
  for (const reason of ['pointercancel', 'lostpointercapture', 'pointerleave']) {
    const f = inputLifecycle(); f.start(); if (reason !== 'pointercancel') f.loseCapture();
    f.scope[reason === 'pointerleave' ? 'pointerLeave' : 'pointerCancel'](f.event(reason));
    assert.deepEqual(plain(f.buffer.snapshot().paths), [[[10, 20], [30, 40]]], reason);
    assert.equal(f.scope.inkGesture, null); assert.equal(f.paths.length, 1); assert.equal(f.scope.endInk(), false);
    assert.match(f.messages[0], /已保留/); assert.equal(f.events[0].event, 'stroke_end'); assert.equal(f.events[0].reason, reason);
    f.start(); f.scope.endInk(); assert.equal(f.buffer.snapshot().paths.length, 2, 'Writing can resume without replacing the retained stroke');
  }
});
test('capture transfer, extra touch and captured pointerleave never interrupt the pen stroke', () => {
  const f = inputLifecycle(); f.start();
  f.scope.pointerCancel(f.event('lostpointercapture', { target: {} }));
  f.scope.pointerCancel(f.event('lostpointercapture'));
  f.scope.pointerCancel(f.event('pointercancel', { pointerType: 'touch', pointerId: 8 }));
  f.scope.pointerLeave(f.event('pointerleave'));
  assert.equal(f.buffer.isDrawing(), true); assert.equal(f.buffer.snapshot(), null); assert.equal(f.events.length, 0);
  f.scope.endInk(); assert.equal(f.buffer.snapshot().paths.length, 1);
});
test('an asynchronous input lock and non-discard reader transitions preserve the current partial stroke', () => {
  const f = inputLifecycle(); f.start();
  const changed = f.scope.inkChanged; f.scope.inkChanged = () => { assert.equal(f.scope.inkEnabled, false, 'The lock is visible before notification callbacks run'); changed(); f.scope.setInkEnabled(true); };
  f.scope.setInkEnabled(false); f.scope.inkChanged = changed;
  assert.equal(f.scope.inkEnabled, false); assert.deepEqual(plain(f.buffer.snapshot().paths), [[[10, 20], [30, 40]]]);
  assert.equal(f.events[0].reason, 'disabled'); assert.match(f.messages[0], /已保留/);
  for (const reason of ['reader_clear', 'tool_change', 'pen_only']) {
    f.scope.setInkEnabled(true); f.start(); f.scope.endInk(false, reason);
    assert.equal(f.events.at(-1).reason, reason); assert.equal(f.buffer.isDrawing(), false);
  }
  assert.equal(f.buffer.snapshot().paths.length, 4);
});
test('explicit undo cancels only the current stroke and explicit clear still discards the draft', () => {
  const f = inputLifecycle(); f.start(); f.scope.endInk(); const complete = plain(f.buffer.snapshot());
  f.start(); assert.equal(f.scope.undoInk(), true); assert.deepEqual(plain(f.buffer.snapshot()), complete);
  assert.equal(f.events.at(-1).event, 'stroke_cancel'); assert.equal(f.events.at(-1).reason, 'undo');
  f.start(); assert.equal(f.scope.clearInk(complete.revision - 1), false); assert.equal(f.buffer.isDrawing(), true, 'Stale save cleanup cannot cancel newer input');
  assert.equal(f.scope.clearInk(), true); assert.equal(f.buffer.snapshot(), null); assert.equal(f.buffer.isDrawing(), false);
});
test('Ink diagnostics expose only bounded metadata and cannot throw into drawing', async () => {
  const events = [], trace = createInkTrace(value => events.push(value));
  trace('stroke_end', { paperId: 'paper-a', page: 1, annotationId: 'ink-a', pointerType: 'pen', reason: 'pointercancel', strokes: 2, points: 5, revision: 3, count: 1,
    paths: [[[1, 2], [3, 4]]], text: 'private text', image: 'private pixels', pointerId: 7 });
  assert.deepEqual(plain(events[0]), { event: 'stroke_end', paperId: 'paper-a', annotationId: 'ink-a', page: 1, strokes: 2, points: 5, revision: 3, count: 1, pointerType: 'pen', reason: 'pointercancel' });
  trace('pointer_move', {}); assert.equal(events.length, 1, 'No per-move diagnostic stream');
  trace('input_blocked', { paperId: 'x'.repeat(257), page: NaN, count: -1, reason: 'private error text', pointerType: 'invented' });
  assert.deepEqual(plain(events[1]), { event: 'input_blocked' });
  assert.doesNotThrow(() => createInkTrace(() => { throw new Error('trace unavailable'); })('stroke_start'));
  createInkTrace(async () => { throw new Error('async trace unavailable'); })('stroke_start'); await flush();
});
test('region geometry supports dots and display-space bounds without selecting unrelated text', () => {
  const geometry = { width: 800, height: 600 };
  assert.deepEqual(plain(regionRects([[799, 599, 800, 600]], geometry, 3)), [[796, 596, 800, 600]]);
  assert.deepEqual(plain(regionRects([[10, 20, 10, 20]], geometry, 3)), [[7, 17, 13, 23]]);
  assert.deepEqual(plain(regionRects([[900, 20, 910, 30]], geometry)), []);
  assert.deepEqual(plain(regionRects([[10, 20, 5, 30]], geometry)), []);
  assert.deepEqual(plain(regionRects([[10, NaN, 20, 30]], geometry)), []);
  assert.deepEqual(plain(regionRects(Array.from({ length: 201 }, () => [1, 2, 3, 4]), geometry)), []);
});
test('focus scroll preserves already-visible content and moves the nearest edge on either axis', () => {
  assert.equal(minimumScroll(130, 250, 100, 500), 100);
  assert.equal(minimumScroll(110, 250, 100, 500), 90);
  assert.equal(minimumScroll(400, 750, 100, 500), 270);
  assert.equal(minimumScroll(100, 900, 100, 500), 250, 'Oversized regions center without changing zoom');
  assert.equal(minimumScroll(0, 10, 100, 500), 0);
});
const overlay = (id, status = 'queued', extra = {}) => ({ paperId: 'paper-a', page: 1, annotation_id: id, paths: [[[10, 20], [30, 40]]], width: 2, color: '#336699', status, ...extra });
test('frozen overlays survive acknowledgment and producer removal until matching decoded raster IDs arrive', () => {
  const store = createInkOverlays();
  store.replace([overlay('ink-a'), overlay('ink-b')]);
  store.replace([overlay('ink-a', 'saved'), overlay('ink-b', 'writing')]);
  store.replace([]); assert.deepEqual(plain(store.snapshot().map(value => value.annotation_id)), ['ink-a'], 'Omitted pending ink is cancellable, saved ink must remain visible');
  store.confirm('paper-b', 1, ['ink-a']); assert.equal(store.snapshot().length, 1);
  store.confirm('paper-a', 2, ['ink-a']); assert.equal(store.snapshot().length, 1);
  store.confirm('paper-a', 1, ['another-ink']); assert.equal(store.snapshot().length, 1);
  store.confirm('paper-a', 1, ['ink-a']); assert.equal(store.snapshot().length, 0);
  store.replace([overlay('ink-a', 'saved')]); assert.equal(store.snapshot().length, 0, 'Polling a receipt already present in the raster cannot redraw it');
  store.forget('paper-a', 1); store.replace([overlay('ink-a', 'saved')]); assert.equal(store.snapshot().length, 1, 'A discarded raster cannot confirm what the next raster contains');
});
test('overlay snapshots validate atomically, bound producer input, and never mutate a frozen save identity', () => {
  const store = createInkOverlays(), batch = overlay('ink-a', 'staging'); store.replace([batch]);
  batch.paths[0][0][0] = 500; assert.equal(store.snapshot()[0].paths[0][0][0], 10);
  const copy = store.snapshot(); copy[0].paths[0][0][0] = 99; assert.equal(store.snapshot()[0].paths[0][0][0], 10);
  assert.throws(() => store.replace([overlay('ink-a', 'saved', { width: 4 })]), /保存身份/);
  assert.throws(() => store.replace([overlay('ink-b', 'queued', { paths: [[[NaN, 1], [2, 3]]] })]), /不完整/);
  assert.throws(() => store.replace(Array.from({ length: 33 }, (_, i) => overlay(`ink-${i}`))), /上限/);
  assert.equal(store.snapshot()[0].annotation_id, 'ink-a');
  store.replace([overlay('ink-a', 'saved')]); store.replace([overlay('ink-a', 'uncertain')]); assert.equal(store.snapshot()[0].status, 'saved');
});
test('annotation input defaults to Sidecar mouse compatibility and uses only declared pointer types for pen-only mode', () => {
  const policy = createInputPolicy();
  assert.deepEqual(plain(policy.info()), { lastType: null, seenPen: false, penOnly: false });
  assert.equal(policy.accepts({ pointerType: 'mouse', pressure: .7 }), true);
  assert.equal(policy.accepts({ pointerType: 'pen', pressure: 0 }), true);
  assert.equal(policy.accepts({ pointerType: 'touch', pressure: 1 }), false, 'Pressure never turns a finger or palm into a pen');
  assert.equal(policy.accepts({ pointerType: '' }), true, 'Older compatibility events continue to work by default');
  policy.setPenOnly(true);
  assert.equal(policy.accepts({ pointerType: 'mouse', pressure: .7 }), false);
  assert.equal(policy.accepts({ pointerType: 'pen', pressure: 0 }), true);
  assert.equal(policy.accepts({ pointerType: 'touch', pressure: 1 }), false);
  assert.equal(policy.accepts({ pointerType: '' }), false, 'Strict mode requires the browser to report a pen');
  policy.setPenOnly(false); assert.equal(policy.accepts({ pointerType: 'mouse' }), true);
});
test('transient input reporting records trusted browser types and does not infer hardware or spam identical moves', () => {
  const changes = [], policy = createInputPolicy(info => changes.push(info));
  policy.observe({ pointerType: 'pen', isTrusted: false, pressure: .8 }); assert.equal(policy.info().lastType, null);
  policy.observe({ pointerType: 'mouse', isTrusted: true, pressure: .8 }); assert.equal(policy.info().seenPen, false);
  policy.observe({ pointerType: 'mouse', isTrusted: true, pressure: 0 }); assert.equal(changes.length, 1);
  policy.observe({ pointerType: 'pen', isTrusted: true }); policy.observe({ pointerType: 'touch', isTrusted: true });
  assert.deepEqual(plain(policy.info()), { lastType: 'touch', seenPen: true, penOnly: false });
  policy.observe({ pointerType: 'unrecognized-device', isTrusted: true }); assert.equal(policy.info().lastType, 'unknown');
  policy.setPenOnly(true); policy.setPenOnly(true); assert.equal(changes.length, 5);
  changes.at(-1).seenPen = false; const copy = policy.info(); copy.lastType = 'pen';
  assert.deepEqual(plain(policy.info()), { lastType: 'unknown', seenPen: true, penOnly: true });
});
test('pen text snapping chooses measured text on its current line and limits empty-space starts', () => {
  const boxes = [{ left: 10, top: 20, right: 50, bottom: 30 }, { left: 60, top: 20, right: 100, bottom: 30 }, { left: 10, top: 40, right: 50, bottom: 50 }];
  assert.deepEqual(plain(nearestTextPosition(boxes, 25, 25)), { index: 0, x: 25, y: 25 });
  assert.deepEqual(plain(nearestTextPosition(boxes, 55, 25)), { index: 0, x: 49.99, y: 25 }, 'A gap endpoint remains at the preceding measured word edge');
  assert.deepEqual(plain(nearestTextPosition(boxes, 25, 47)), { index: 2, x: 25, y: 47 }, 'Multi-line geometry selects the actual target line');
  assert.equal(nearestTextPosition(boxes, 200, 200, 18), null, 'A distant blank-page start never becomes text');
  assert.equal(nearestTextPosition(boxes, NaN, 25), null);
  assert.equal(nearestTextPosition([{ left: 1, top: 1, right: 1, bottom: 3 }], 1, 2), null);
});
test('ink maps zoomed and rotated display geometry, clamps edges and rejects invalid pointer samples', () => {
  assert.deepEqual(plain(inkPoint({ clientX: 500, clientY: 450 }, { left: 100, top: 50, width: 1600, height: 1200 }, { width: 800, height: 600 })), [200, 200]);
  assert.deepEqual(plain(inkPoint({ clientX: -20, clientY: 2000 }, { left: 100, top: 50, width: 800, height: 600 }, { width: 800, height: 600 })), [0, 600]);
  assert.deepEqual(plain(inkPoint({ clientX: 800, clientY: 600 }, { left: 0, top: 0, width: 800, height: 600 }, { width: 600.1239, height: 400.5678 })), [600.1239, 400.5678], 'Rounding cannot put edge points outside a fractional PDF page');
  assert.equal(inkPoint({ clientX: NaN, clientY: 1 }, { width: 20, height: 20 }, { width: 10, height: 10 }), null);
  assert.equal(inkPoint({ clientX: 1, clientY: 1 }, { width: 0, height: 20 }, { width: 10, height: 10 }), null);
});
test('ink snapshots include only finished strokes, retain original styling, undo and isolate revisions', () => {
  const buffer = createInkBuffer(), origin = { paperId: 'paper-a', page: 2 }, style = { width: 2, color: '#336699' };
  buffer.start(origin, [10, 20], style); assert.equal(buffer.snapshot(), null);
  buffer.append([30, 40]); buffer.end(); const first = buffer.snapshot();
  assert.deepEqual(plain(first.paths), [[[10, 20], [30, 40]]]);
  first.paths[0][0][0] = 999; assert.equal(buffer.snapshot().paths[0][0][0], 10);
  buffer.start(origin, [50, 60], { width: 4, color: '#abcdef' }); buffer.end();
  const next = buffer.snapshot(); assert.equal(next.width, 2); assert.equal(next.color, '#336699'); assert.ok(next.revision > first.revision);
  assert.deepEqual(plain(next.paths[1]), [[50, 60], [50, 60]], 'A dot remains a standard two-point Ink path');
  assert.equal(buffer.clear(first.revision), false, 'An old save cannot erase newer ink');
  assert.equal(buffer.undo(), true); assert.equal(buffer.snapshot().paths.length, 1);
  assert.equal(buffer.clear(buffer.snapshot().revision), true); assert.equal(buffer.snapshot(), null);
});
test('ink cancellation retains finished strokes and rejects accidental cross-page or cross-paper mixing', () => {
  const buffer = createInkBuffer(), origin = { paperId: 'paper-a', page: 1 }, style = { width: 2, color: '#336699' };
  buffer.start(origin, [1, 2], style); buffer.end(true); assert.equal(buffer.snapshot(), null);
  buffer.start(origin, [1, 2], style); buffer.append([3, 4]); buffer.end(); const saved = plain(buffer.snapshot());
  buffer.start(origin, [5, 6], style); buffer.append([7, 8]); buffer.end(true); assert.deepEqual(plain(buffer.snapshot()), saved);
  assert.throws(() => buffer.start({ ...origin, page: 2 }, [1, 2], style), /原页面/);
  assert.throws(() => buffer.start({ ...origin, paperId: 'paper-b' }, [1, 2], style), /原页面/);
  assert.deepEqual(plain(buffer.snapshot()), saved);
});
test('ink enforces stroke and point caps while retaining captured strokes for saving', () => {
  const buffer = createInkBuffer(), origin = { paperId: 'paper-a', page: 1 }, style = { width: 2, color: '#336699' };
  for (let n = 0; n < 64; n++) { buffer.start(origin, [n, n], style); buffer.end(); }
  assert.throws(() => buffer.start(origin, [80, 80], style), /上限/); assert.equal(buffer.snapshot().paths.length, 64);
  buffer.clear(); buffer.start(origin, [0, 0], style);
  for (let n = 1; n < 4096; n++) buffer.append([n, n]);
  assert.throws(() => buffer.append([4096, 4096]), /点数上限/); buffer.end();
  assert.equal(buffer.snapshot().paths[0].length, 4096); assert.deepEqual(plain(buffer.snapshot().paths[0].at(-1)), [4095, 4095]);
  assert.throws(() => buffer.start(origin, [0, 0], style), /上限/);
});
test('restored ink validates every persisted field and cannot overwrite live drafts', () => {
  const value = { paperId: 'paper-a', page: 1, width: 2, color: '#336699', revision: 4, paths: [[[10, 20], [30, 40]]] }, buffer = createInkBuffer();
  assert.equal(buffer.restore(value), true); assert.deepEqual(plain(buffer.snapshot()), value);
  value.paths[0][0][0] = 999; assert.equal(buffer.snapshot().paths[0][0][0], 10);
  assert.throws(() => buffer.restore(value), /覆盖/);
  for (const patch of [{ paperId: '' }, { page: 0 }, { width: 9 }, { color: 'red' }, { revision: NaN }, { paths: [] }, { paths: [[[1, 2]]] }, { paths: [[[1, -2], [3, 4]]] }, { paths: [[[1, Infinity], [3, 4]]] }, { paths: Array.from({ length: 65 }, () => [[1, 2], [3, 4]]) }]) {
    const fresh = createInkBuffer(); assert.throws(() => fresh.restore({ ...value, ...patch }), /不完整或超出/); assert.equal(fresh.snapshot(), null);
  }
});
test('linked ink binds completed strokes to one parent and refuses other pages without losing them', () => {
  const buffer = createInkBuffer(), origin = { paperId: 'paper-a', page: 2 }, context = { ...origin, parentId: 'highlight-a' }, style = { width: 2, color: '#336699' };
  assert.equal(buffer.getContext(), null);
  buffer.setContext(context); context.parentId = 'mutated';
  const copy = buffer.getContext(); copy.page = 9;
  assert.deepEqual(plain(buffer.getContext()), { ...origin, parentId: 'highlight-a' });
  assert.throws(() => buffer.start({ ...origin, page: 1 }, [1, 2], style), /第 2 页/);
  assert.throws(() => buffer.start({ ...origin, paperId: 'paper-b' }, [1, 2], style), /返回该文献/);
  assert.equal(buffer.snapshot(), null);
  buffer.start(origin, [10, 20], style); assert.equal(buffer.snapshot(), null); buffer.append([30, 40]); buffer.end();
  const saved = plain(buffer.snapshot()); assert.equal(saved.parentId, 'highlight-a');
  for (const next of [null, { ...origin, parentId: 'highlight-b' }, { ...origin, page: 1, parentId: 'highlight-a' }, { ...origin, paperId: 'paper-b', parentId: 'highlight-a' }]) {
    assert.throws(() => buffer.setContext(next), /先保存或取消/); assert.deepEqual(plain(buffer.snapshot()), saved);
  }
  buffer.setContext({ ...origin, parentId: 'highlight-a' });
  buffer.start(origin, [50, 60], style); buffer.end(true); assert.deepEqual(plain(buffer.snapshot()), saved);
  buffer.undo(); assert.equal(buffer.snapshot(), null); assert.equal(buffer.getContext().parentId, 'highlight-a');
  buffer.setContext(null); assert.equal(buffer.getContext(), null);
});
test('choosing a parent cannot relabel a free ink draft or its in-progress stroke', () => {
  const buffer = createInkBuffer(), origin = { paperId: 'paper-a', page: 1 }, style = { width: 2, color: '#336699' };
  buffer.start(origin, [1, 2], style);
  assert.throws(() => buffer.setContext({ ...origin, parentId: 'highlight-a' }), /先保存或取消/);
  assert.equal(buffer.isDrawing(), true); assert.equal(buffer.getContext(), null);
  buffer.end(); const free = plain(buffer.snapshot()); assert.equal(Object.hasOwn(free, 'parentId'), false);
  assert.throws(() => buffer.setContext({ ...origin, parentId: 'highlight-a' }), /先保存或取消/);
  assert.deepEqual(plain(buffer.snapshot()), free);
  buffer.clear(free.revision); buffer.setContext({ ...origin, parentId: 'highlight-a' });
  buffer.start(origin, [3, 4], style); buffer.end(); const linked = buffer.snapshot();
  buffer.clear(linked.revision); assert.equal(buffer.getContext().parentId, 'highlight-a', 'Save/clear permits continued writing on the same parent until explicitly leaving');
});
test('linked draft restoration retains its parent context and rejects malformed identities atomically', () => {
  const value = { paperId: 'paper-a', page: 2, parentId: 'highlight-a', width: 2, color: '#336699', revision: 4, paths: [[[10, 20], [30, 40]]] }, buffer = createInkBuffer();
  buffer.restore(value); assert.deepEqual(plain(buffer.snapshot()), value);
  assert.deepEqual(plain(buffer.getContext()), { paperId: value.paperId, page: value.page, parentId: value.parentId });
  for (const parentId of ['', null, 123, 'a\u0000b', 'a'.repeat(257)]) {
    const fresh = createInkBuffer(); assert.throws(() => fresh.restore({ ...value, parentId }), /不完整或超出/); assert.equal(fresh.getContext(), null); assert.equal(fresh.snapshot(), null);
  }
  for (const patch of [{ parentId: '' }, { paperId: '' }, { page: 0 }, { page: 2001 }, { page: 1.5 }]) assert.throws(() => buffer.setContext({ ...value, ...patch }), /有效的 PDF 批注/);
  assert.equal(buffer.getContext().parentId, value.parentId);
  buffer.clear(); buffer.restore({ ...value, parentId: undefined }); assert.equal(buffer.getContext(), null, 'Legacy unlinked drafts remain free ink');
});
function scheduler({ delayedInstall = false, maxResident, maxWanted } = {}) {
  const requests = [], installed = new Map(), decoded = [], errors = [], evicted = [];
  let inFlight = 0, peakInFlight = 0, peakResident = 0;
  const queue = createPageWindow({
    ...(maxResident === undefined ? {} : { maxResident }), ...(maxWanted === undefined ? {} : { maxWanted }),
    load: job => new Promise((resolve, reject) => { inFlight++; peakInFlight = Math.max(peakInFlight, inFlight); requests.push({ ...job, resolve: result => { inFlight--; resolve(result ?? { ...job }); }, reject: error => { inFlight--; reject(error); } }); }),
    install: (page, result) => { installed.set(page, result); peakResident = Math.max(peakResident, installed.size); return delayedInstall ? new Promise((resolve, reject) => decoded.push({ page, resolve, reject })) : undefined; },
    evict: page => { installed.delete(page); evicted.push(page); },
    onError: (page, error) => errors.push({ page, error }),
  });
  return { queue, requests, installed, decoded, errors, evicted, peaks: () => ({ inFlight: peakInFlight, resident: peakResident }) };
}

test('continuous renderer prioritizes latest viewport, serializes loads and bounds resident pages', async () => {
  const h = scheduler({ maxResident: 3 }); h.queue.reset('paper-a'); h.queue.want([1, 2, 3]);
  const oldReady = h.queue.ready(1); assert.equal(h.requests.length, 1);
  h.queue.want([10, 11, 9]); assert.equal(await oldReady, false);
  h.requests[0].resolve(); await flush(); assert.deepEqual([...h.installed.keys()], []); assert.equal(h.requests[1].page, 10);
  const ready = h.queue.ready(10); h.requests[1].resolve(); assert.equal(await ready, true); await flush();
  h.requests[2].resolve(); await flush(); h.requests[3].resolve(); await h.queue.idle();
  assert.deepEqual([...h.queue.snapshot().residents].sort((a, b) => a - b), [9, 10, 11]);
  h.queue.want([20, 21, 19]);
  assert.equal(h.installed.size, 3, 'already-rendered pages stay mounted until replacement pages are ready, never blanked upfront');
  for (let guard = 0; guard < 30; guard++) {
    const inFlight = h.queue.snapshot().inFlight;
    if (!inFlight) { await flush(); if (!h.queue.snapshot().inFlight) break; continue; }
    const job = h.requests.find(r => r.page === inFlight.page && !r.done);
    if (!job) { await flush(); continue; }
    job.done = true; job.resolve(); await flush();
  }
  await h.queue.idle();
  assert.deepEqual([...h.queue.snapshot().residents].sort((a, b) => a - b), [19, 20, 21]);
  assert.ok(h.queue.snapshot().residents.length <= 3);
  assert.equal(h.peaks().inFlight, 1, 'loads remain strictly serial');
});

test('paper switches and disposal discard obsolete raster responses without writing into another paper', async () => {
  const h = scheduler(); h.queue.reset('old'); h.queue.want([1]); const old = h.queue.ready(1);
  h.queue.reset('new'); h.queue.want([1]); assert.equal(await old, false); assert.equal(h.requests.length, 1);
  h.requests[0].resolve(); await flush(); assert.equal(h.installed.size, 0); assert.equal(h.requests[1].id, 'new');
  h.requests[1].resolve(); await h.queue.idle(); assert.equal(h.installed.get(1).id, 'new');
  h.queue.want([2]); const pending = h.queue.ready(2); h.queue.dispose(); assert.equal(await pending, false); h.requests[2].resolve(); await h.queue.idle(); assert.equal(h.installed.size, 0); assert.deepEqual(h.errors, []);
});

test('annotation refresh invalidates an older in-flight render and waits for the newer page version', async () => {
  const h = scheduler(); h.queue.reset('paper'); h.queue.want([2]); const pending = h.queue.ready(2);
  h.queue.invalidate(2); h.requests[0].resolve({ version: 'before-save' }); await flush();
  assert.equal(h.installed.size, 0); assert.equal(h.requests.length, 2); assert.equal(h.requests[1].page, 2);
  h.requests[1].resolve({ version: 'after-save' }); assert.equal(await pending, true); await h.queue.idle(); assert.equal(h.installed.get(2).version, 'after-save');
});

test('page failure remains retryable and does not block neighboring pages', async () => {
  const h = scheduler(); h.queue.reset('paper'); h.queue.want([2, 3]); const pending = h.queue.ready(2); const rejection = assert.rejects(pending, /broken page/);
  h.requests[0].reject(new Error('broken page')); await rejection; await flush();
  assert.equal(h.requests[1].page, 3); h.requests[1].resolve(); await h.queue.idle(); assert.equal(h.installed.has(3), true);
  h.queue.invalidate(2); const retry = h.queue.ready(2); h.requests[2].resolve(); assert.equal(await retry, true); await h.queue.idle(); assert.equal(h.errors.length, 1);
});

test('background invalidation preserves the old raster until the new version is installed', async () => {
  const h = scheduler(); h.queue.reset('paper'); h.queue.want([1]); h.requests[0].resolve({ version: 'old' }); await h.queue.idle();
  h.queue.invalidate(1, { preserve: true }); const ready = h.queue.ready(1);
  assert.equal(h.installed.get(1).version, 'old'); assert.deepEqual(h.evicted, []);
  h.queue.invalidate(1, { preserve: true }); h.requests[1].resolve({ version: 'superseded' }); await flush();
  assert.equal(h.installed.get(1).version, 'old'); assert.equal(h.requests.length, 3);
  h.requests[2].resolve({ version: 'fresh' }); assert.equal(await ready, true); await h.queue.idle();
  assert.equal(h.installed.get(1).version, 'fresh'); assert.deepEqual(h.evicted, []);
});
test('a failed background render leaves the old raster available for reading and can retry', async () => {
  const h = scheduler(); h.queue.reset('paper'); h.queue.want([1]); h.requests[0].resolve({ version: 'old' }); await h.queue.idle();
  h.queue.invalidate(1, { preserve: true }); const failed = assert.rejects(h.queue.ready(1), /render unavailable/);
  h.requests[1].reject(new Error('render unavailable')); await failed; await h.queue.idle();
  assert.equal(h.installed.get(1).version, 'old'); assert.deepEqual(h.evicted, []);
  h.queue.invalidate(1, { preserve: true }); const ready = h.queue.ready(1); h.requests[2].resolve({ version: 'fresh' }); assert.equal(await ready, true);
  await h.queue.idle(); assert.equal(h.installed.get(1).version, 'fresh');
});

test('jump readiness waits for image decoding, nearby want keeps it and explicit invalidation evicts safely', async () => {
  const h = scheduler({ delayedInstall: true }); h.queue.reset('paper'); h.queue.want([1]); let finished = false; const ready = h.queue.ready(1).then(value => { finished = true; return value; });
  h.requests[0].resolve(); await flush(); assert.equal(h.installed.size, 1); assert.equal(finished, false);
  h.queue.want([1, 2]); assert.equal(h.installed.size, 1, 'scrolling to neighbor page does not evict an already visible page still decoding');
  h.queue.invalidate(1); assert.equal(h.installed.size, 0, 'explicit invalidation evicts the image being decoded');
  h.decoded[0].resolve(); await flush();
  assert.equal(finished, false, 'stale decode completion never settles current ready promise as success');
  assert.ok(h.requests.some(r => r.page === 1));
});

test('duplicate and excessive viewport requests cannot expand the render window', async () => {
  const h = scheduler({ maxResident: 3 }); h.queue.reset('paper'); h.queue.want([1, 1, 2, 3, 4, 5, NaN, -1]);
  assert.deepEqual(plain(h.queue.snapshot().wanted), [1, 2, 3]);
  h.requests[0].resolve(); await flush(); h.requests[1].resolve(); await flush(); h.requests[2].resolve(); await h.queue.idle();
  assert.equal(h.requests.length, 3); assert.equal(h.installed.size, 3);
});

test('spread renderer has four bounded residents and contracts safely to the single-page budget', async () => {
  let capacity = 4;
  const h = scheduler({ maxResident: () => capacity }); h.queue.reset('paper'); h.queue.want([2, 1, 3, 4, 5]);
  assert.deepEqual(plain(h.queue.snapshot().wanted), [2, 1, 3, 4]);
  for (let index = 0; index < 4; index++) { h.requests[index].resolve(); await flush(); }
  await h.queue.idle(); assert.deepEqual(h.peaks(), { inFlight: 1, resident: 4 });
  capacity = 3; h.queue.want([2, 3, 1, 4]);
  assert.equal(h.installed.size, 3); assert.equal(h.installed.has(4), false);
  h.queue.want([50, 51, 49]); const obsolete = h.queue.ready(50); await flush();
  capacity = 4; h.queue.want([100, 99, 101, 102]); assert.equal(await obsolete, false);
  h.requests[4].resolve(); await flush(); assert.equal(h.installed.has(50), false);
  for (let index = 5; index < 9; index++) { h.requests[index].resolve(); await flush(); }
  await h.queue.idle(); assert.deepEqual(plain(h.queue.snapshot().residents), [100, 99, 101, 102]);
  assert.deepEqual(h.peaks(), { inFlight: 1, resident: 4 });
});

test('spread geometry pairs mixed page sizes without overlap and keeps an odd final page addressable', () => {
  const pages = [{ page: 1, width: 600, height: 800 }, { page: 2, width: 800, height: 600 }, { page: 3, width: 600, height: 600 }, { page: 4, width: 600, height: 900 }, { page: 5, width: 400, height: 400 }];
  const metrics = pageMetrics(pages, 300, 'spread');
  assert.deepEqual(plain(metrics.map(page => [page.page, page.top, page.height, page.rowStart])), [[1, 12, 424, 1], [2, 12, 249, 1], [3, 452, 324, 3], [4, 452, 474, 3], [5, 942, 324, 5]]);
  assert.equal(pageAt(metrics, 200), 1); assert.equal(pageAt(metrics, 500), 3); assert.equal(pageAt(metrics, 950), 5);
  assert.deepEqual(plain(visibleWindow(metrics, 0, 600, 2, 'spread')), [2, 1, 3, 4]);
  assert.deepEqual(plain(visibleWindow(metrics, 0, 600, 5, 'spread')), [5, 3, 4]);
  assert.deepEqual(plain(visibleWindow(pageMetrics(pages.slice(0, 1), 300, 'spread'), 0, 600, 1, 'spread')), [1]);
  const rotatedSelection = mergeSelection([[20, 30, 70, 50, 'Synthetic']], 2);
  assert.deepEqual(plain(rotatedSelection.rects), [[20, 30, 70, 50]], 'Spread geometry never changes PDF point coordinates');
});

test('the outgoing and incoming spreads remain rendered together across a vertical page seam', async () => {
  const pages = Array.from({ length: 6 }, (_, index) => ({ page: index + 1, width: 600, height: 900 }));
  const metrics = pageMetrics(pages, 300, 'spread');
  const seam = metrics[2].top, height = 300;
  const h = scheduler({ maxResident: 4 });
  h.queue.reset('synthetic');
  const scroll = top => h.queue.want(visibleWindow(metrics, top, height, undefined, 'spread'));

  scroll(seam - height - 20);
  for (let index = 0; index < 4; index++) { h.requests[index].resolve(); await flush(); }
  assert.deepEqual([...h.installed.keys()], [1, 2, 3, 4], 'The next spread is prepared before the seam is visible');

  scroll(seam - 80);
  assert.deepEqual(plain(h.queue.snapshot().wanted), [3, 4, 1, 2]);
  assert.deepEqual(h.evicted, [], 'Changing the active page must not blank the outgoing spread');

  scroll(seam); await flush();
  assert.deepEqual(h.evicted, [], 'Outgoing spread is not blanked before incoming pages are decoded');
  assert.equal(h.requests[4].page, 5, 'Preload the following spread once the outgoing spread leaves');
  h.requests[4].resolve(); await flush(); h.requests[5].resolve(); await h.queue.idle();
  assert.deepEqual([...h.evicted].sort((a, b) => a - b), [1, 2], 'Outgoing spread evicted after replacements install');
  assert.ok(h.queue.snapshot().residents.length <= 4);
  assert.equal(h.peaks().inFlight, 1);
});

test('recently read pages stay mounted and do not reload when scrolling away briefly and back', async () => {
  const h = scheduler({ maxResident: 8, maxWanted: 5 });
  h.queue.reset('paper');
  const loadPages = async (pages) => {
    h.queue.want(pages);
    for (let guard = 0; guard < 30; guard++) {
      const inFlight = h.queue.snapshot().inFlight;
      if (!inFlight) break;
      const job = h.requests.find(r => r.page === inFlight.page && r.id === h.queue.snapshot().id && !r.done);
      if (!job) { await flush(); continue; }
      job.done = true; job.resolve(); await flush();
    }
    await h.queue.idle();
  };
  await loadPages([1, 2, 3, 4, 5]);
  const callsAfterFirst = h.requests.length;
  assert.ok(callsAfterFirst > 0);
  await loadPages([4, 5, 6, 7, 8]);
  await loadPages([2, 3, 4, 5, 6]); // scroll back to pages just read
  assert.equal(h.evicted.length, 0, 'pages within 8-page resident budget were never evicted or destroyed');
  assert.equal(h.requests.length <= callsAfterFirst + 4, true, 'returning to recently read pages issues no new renders for retained pages');
  for (const p of [2, 3, 4, 5]) assert.equal(h.queue.snapshot().residents.includes(p), true);
});

test('short pages at the bottom of a zoomed-out viewport take priority over offscreen neighbors', () => {
  const pages = [1200, 180, 50, 700, 700].map((height, index) => ({ page: index + 1, width: 600, height }));
  const metrics = pageMetrics(pages, 600);
  assert.deepEqual(plain(visibleWindow(metrics, metrics[1].top, 400)), [2, 3, 4]);
});

test('a new page can finish during touch scrolling while replacement and pinch still wait', async () => {
  const scope = vm.createContext({
    inkGesture: null, markupGesture: null, rectangleGesture: null, nativeGesture: null, rangeDrag: null, browserPinch: null,
    touchPan: { pointerId: 1 }, touchPoints: new Set([1]), inputWaiters: new Set(), scheduleRefresh() {},
  });
  const start = readerSource.indexOf('    function inputBusy(');
  vm.runInContext(readerSource.slice(start, readerSource.indexOf('    function paintOverlays(', start)), scope);
  const valid = () => true;
  const replacement = scope.waitForInput(1, valid);
  assert.equal(scope.inputWaiters.size, 1);
  assert.equal(await scope.waitForInput(2, valid, true), true);

  scope.touchPan = null; scope.touchPoints.add(2);
  const firstPaint = scope.waitForInput(3, valid, true);
  assert.equal(scope.inputWaiters.size, 2);
  scope.touchPoints.delete(2); scope.touchPan = { pointerId: 1 }; scope.inputEnded();
  assert.equal(await firstPaint, true);
  assert.equal(scope.inputWaiters.size, 1);
  scope.touchPan = null; scope.touchPoints.clear(); scope.inputEnded();
  assert.equal(await replacement, true);
});

test('layout switching preserves the exact right-hand page and linked Ink points while finishing a partial stroke', async () => {
  const pages = Array.from({ length: 5 }, (_, index) => ({ page: index + 1, width: 600, height: 800 })), buffer = createInkBuffer();
  const origin = { paperId: 'paper-a', page: 2, parentId: 'parent-a' };
  buffer.setContext(origin); buffer.start(origin, [10, 20], { width: 2, color: '#336699' }); buffer.append([30, 40]);
  const metrics = pageMetrics(pages, 600), calls = [], root = { dataset: {}, scrollTop: metrics[1].top + metrics[1].height * .2 };
  const scope = vm.createContext({ layout: 'single', root, pages, metrics, active: 2, layoutWidth: 600,
    endInk: cancelled => { calls.push(['end-ink', cancelled]); buffer.end(cancelled); }, endMarkup() {}, endRectangle() {}, endTouchPan() {}, resetTouchZoom() {}, nativeGesture: {}, inputEnded() {}, cancelNavigation() {},
    arrangeSlots() {}, resize: anchor => { scope.metrics = pageMetrics(pages, scope.layout === 'spread' ? 300 : 600, scope.layout); root.scrollTop = scope.metrics[anchor.page - 1].top + anchor.fraction * scope.metrics[anchor.page - 1].height; },
    queue: { want: values => calls.push(['want', plain(values)]) }, wantedPages: page => visibleWindow(scope.metrics, root.scrollTop, 600, page, scope.layout),
    updateWindow: page => calls.push(['window', page]), announce() {}, paintInk() {}, paintOverlays() {}, goTo: page => Promise.resolve(Math.max(1, Math.min(5, page))) });
  const start = readerSource.indexOf('    function setLayout('), end = readerSource.indexOf('    // Clearing a browser selection', start);
  vm.runInContext(readerSource.slice(start, end), scope);
  assert.equal(scope.setLayout('spread'), 'spread'); assert.equal(scope.active, 2);
  assert.deepEqual(plain(buffer.snapshot()), { ...origin, paths: [[[10, 20], [30, 40]]], width: 2, color: '#336699', revision: 1 });
  assert.ok(Math.abs(root.scrollTop - scope.metrics[1].top - scope.metrics[1].height * .2) < 1e-8);
  assert.deepEqual(calls[0], ['end-ink', false]);
  assert.equal(await scope.advance(1), 3); assert.equal(await scope.advance(-1), 1);
  scope.active = 5; assert.equal(await scope.advance(1), 5); assert.equal(await scope.advance(-1), 3);
  assert.equal(scope.setLayout('single'), 'single'); assert.equal(scope.active, 5);
  assert.equal(await scope.advance(-1), 4); assert.throws(() => scope.setLayout('invented'), /布局/);
});

test('a hidden reader contracts the spread residency budget without relying on resize or scroll events', async () => {
  const pages = Array.from({ length: 6 }, (_, index) => ({ page: index + 1, width: 600, height: 800 }));
  const scope = vm.createContext({ layout: 'spread', pages, metrics: pageMetrics(pages, 300, 'spread'), active: 2, layoutWidth: 300,
    root: { dataset: {}, scrollTop: 0, clientWidth: 0, clientHeight: 0 }, endInk() {}, endMarkup() {}, endRectangle() {}, endTouchPan() {}, resetTouchZoom() {}, nativeGesture: null, inputEnded() {}, cancelNavigation() {}, arrangeSlots() {}, resize() {}, updateWindow() {}, announce() {}, paintInk() {}, paintOverlays() {} });
  const installed = new Set(), evicted = [];
  scope.queue = createPageWindow({ maxResident: () => scope.layout === 'spread' ? 4 : 3, load: async job => ({ page: job.page }), install: page => installed.add(page), evict: page => { installed.delete(page); evicted.push(page); } });
  scope.wantedPages = page => visibleWindow(scope.metrics, 0, 0, page, scope.layout);
  scope.queue.reset('paper'); scope.queue.want([2, 1, 3, 4]); await scope.queue.idle(); assert.equal(installed.size, 4);
  const start = readerSource.indexOf('    function setLayout('), end = readerSource.indexOf('    // Clearing a browser selection', start); vm.runInContext(readerSource.slice(start, end), scope);
  assert.equal(scope.setLayout('single'), 'single'); assert.equal(installed.size, 3); assert.deepEqual(evicted, [4]);
  assert.deepEqual(plain(scope.queue.snapshot().wanted), [2, 3, 1]); await scope.queue.idle();
});

test('text fitting removes the previous transform from its measurement and batches layout reads before writes', () => {
  const events = [], sizes = [{ box: 30, natural: 20 }, { box: 80, natural: 40 }];
  const spans = sizes.map((size, index) => {
    const run = { style: new Proxy({ transform: `scaleX(${index ? 2 : 1.5})` }, { set(target, key, value) { events.push('write'); target[key] = value; return true; } }), size };
    return { run, dataset: { textScale: String(index ? 2 : 1.5) }, querySelector: () => run, getBoundingClientRect: () => { events.push('read'); return { width: size.box }; } };
  });
  const scope = vm.createContext({ textWidth: run => { events.push('read'); return run.size.natural * Number(/scaleX\(([^)]+)\)/.exec(run.style.transform)?.[1] || 1); } });
  const start = readerSource.indexOf('    function fitWordLayer('), end = readerSource.indexOf('    /** A space run', start); vm.runInContext(readerSource.slice(start, end), scope);
  const layer = { querySelectorAll: () => spans };
  scope.fitWordLayer(layer); assert.deepEqual(spans.map(span => span.run.style.transform), ['scaleX(1.5)', 'scaleX(2)']);
  assert.deepEqual(events, ['read', 'read', 'read', 'read', 'write', 'write']);
  sizes.forEach(size => { size.box /= 2; size.natural /= 2; }); scope.fitWordLayer(layer);
  assert.deepEqual(spans.map(span => Number(span.dataset.textScale)), [1.5, 2], 'Switching layout preserves the raster-to-glyph fit');
});

test('geometry-only layout supports 2000 pages, mixed orientation and stable scroll anchors', () => {
  const pages = validateLayout({ page_count: 2000, pages: Array.from({ length: 2000 }, (_, i) => ({ page: i + 1, width: i % 2 ? 800 : 600, height: i % 2 ? 600 : 800, rotation: i % 2 ? 90 : 0 })) });
  const first = pageMetrics(pages, 600), second = pageMetrics(pages, 900), original = first[949];
  const scrollTop = original.top + original.height * .3; assert.equal(pageAt(first, scrollTop), 950);
  const preserved = second[949].top + (scrollTop - original.top) / original.height * second[949].height;
  assert.equal(pageAt(second, preserved), 950); assert.ok(Math.abs((preserved - second[949].top) / second[949].height - .3) < 1e-10);
  assert.deepEqual(plain(visibleWindow(first, scrollTop, 500, 950)), [950, 951, 949]);
  assert.deepEqual(plain(visibleWindow(first, 0, 500, 1)), [1, 2, 3]);
  assert.deepEqual(plain(visibleWindow(first, first.at(-1).top, 500, 2000)), [2000, 1999, 1998]);
});

test('layout rejects missing, duplicate, invalid and oversized page geometry instead of inventing dimensions', () => {
  const valid = { page_count: 1, pages: [{ page: 1, width: 600, height: 800 }] };
  assert.throws(() => validateLayout({ ...valid, page_count: 2 }), /不完整/);
  assert.throws(() => validateLayout({ ...valid, pages: [{ page: 2, width: 600, height: 800 }] }), /尺寸/);
  assert.throws(() => validateLayout({ ...valid, pages: [{ page: 1, width: 0, height: 800 }] }), /尺寸/);
  assert.throws(() => validateLayout({ ...valid, page_count: 2001 }), /2,000/);
});

test('selection uses displayed PDF coordinates, merges only adjacent words on a line and preserves columns', () => {
  const selection = mergeSelection([[10, 20, 30, 30, 'First'], [32, 20, 50, 30, 'line'], [250, 20, 300, 30, 'column'], [10, 40, 30, 50, 'Next']], 2);
  assert.deepEqual(plain(selection), { page: 2, text: 'First line column Next', rects: [[10, 20, 50, 30], [250, 20, 300, 30], [10, 40, 30, 50]], wordCount: 4 });
  assert.throws(() => mergeSelection([[0, 0, 10, 10, 'x'.repeat(20001)]], 1), /上限/);
  assert.throws(() => mergeSelection(Array.from({ length: 201 }, (_, i) => [0, i * 20, 10, i * 20 + 10, 'x']), 1), /上限/);
});

test('cross-page selection filters both text and geometry, supports restore and appends independent ranges', () => {
  const { window } = new JSDOM('<main></main>');
  try {
    const { document } = window, root = document.querySelector('main'), detections = [];
    const { marginLines, skippableMargins, combineSelectionParts } = context.window.PaperPDFReader;
    const dom = (tag, className) => Object.assign(document.createElement(tag), { className: className || '' });
    const row = (y, text) => [25, y, 230, y + 10, text];
    const pages = [{ width: 500, height: 800 }, { width: 500, height: 800 }];
    const input = [
      [row(682, 'The road'), row(715, '© The Author(s) 2023'),
        row(730, 'A. Reader (Eds.): Proceedings, pp. 57–69'), row(745, 'https://doi.org/10.1234/synthetic'),
        [300, 715, 470, 725, 'A second column']],
      [[25, 32, 40, 42, '58'], [98, 32, 230, 42, 'S. Reader et al.'],
        row(72, 'type and speed limit.'), row(100, 'Another paragraph.')],
    ];
    const marginBySheet = new WeakMap();
    const slots = input.map((words, index) => {
      const sheet = dom('div','pdr-sheet'), layer = dom('div','pdr-word-layer'), spans = new Map();
      const y = index * 800;
      sheet.dataset.loaded = 'true'; layer.dataset.pdfPage = index + 1;
      sheet.getBoundingClientRect = () => ({ left:0,top:y,width:500,height:800 });
      for (const word of words) {
        const span = dom('span','pdr-word');
        span.textContent=word[4]; spans.set(word,span);
        span.getBoundingClientRect = () => ({left:word[0],top:y+word[1],right:word[2],bottom:y+word[3]});
        layer.append(span);
      }
      marginBySheet.set(sheet,{margins:marginLines(words,800),spans});
      root.append(sheet); sheet.append(layer);
      return { sheet, layer };
    });
    const scope = vm.createContext({ window, document, Range:window.Range, slots, pages, root, dom, marginBySheet,
      mergeSelection, clipWords, combineSelectionParts, skippableMargins, MAX_SELECTION_PAGES:3,
      paperId:'synthetic-paper', tool:'underline', color:'#336699',
      rangeEdit:null, markupGesture:null, pendingRange:null, selection:null, lastSelection:'',
      reviewParts:[], collecting:false, includeMargins:false, queue:{snapshot:()=>({residents:[1,2]})},
      onSelection: selection=>detections.push(plain(selection)), onStatus: message=>assert.fail(message),
    });
    const extract=(from,to)=>readerSource.slice(readerSource.indexOf(from),readerSource.indexOf(to,readerSource.indexOf(from)));
    vm.runInContext(extract('    function layerOf(', '    const sameEndpoint') +
      extract('    function paintSelectionDraft(', '    /** Annotation hit-testing'), scope);
    function select(start, end, gesture) {
      window.getSelection().setBaseAndExtent(start.firstChild, 0, end.firstChild, end.textContent.length);
      scope.captureSelection(gesture);
      return detections.at(-1);
    }
    const [first, second] = slots.map(slot=>[...slot.layer.children]);
    const filtered = select(first[0],second[2]);
    assert.equal(filtered.review.excluded.length,5);
    assert.deepEqual(filtered.segments.map(part=>part.rects), [[[25,682,230,692],[300,715,470,725]],[[25,72,230,82]]]);
    assert.equal(filtered.segments[0].text,'The road A second column');
    assert.equal(filtered.segments[1].text,'type and speed limit.');
    assert.equal(root.querySelectorAll('.pdr-selection-draft').length,2);
    scope.editSelectionReview({restore:true});
    assert.match(detections.at(-1).segments[0].text,/The Author/);
    scope.editSelectionReview({restore:false});
    assert.equal(detections.at(-1).segments[1].rects.length,1);

    scope.clearSelectionDraft();
    const base = select(first[0],first[0]);
    const appended = select(second[3],second[3],{append:true,base});
    assert.deepEqual(appended.segments.map(part=>part.text),['The road','Another paragraph.']);
    scope.editSelectionReview({remove:0});
    assert.equal(detections.at(-1).text,'Another paragraph.');
    assert.equal(detections.at(-1).segments,undefined);
    const samePage = select(second[0],second[0],{append:true});
    assert.deepEqual(samePage.rects,[[25,100,230,110],[25,32,40,42]]);
    assert.equal(samePage.segments,undefined);
    scope.clearSelectionDraft();
    assert.equal(root.querySelectorAll('.pdr-selection-draft').length,0);
  } finally { window.close(); }
});

test('a partial selection keeps only the selected slice of each word', () => {
  // The slice rectangles come from the browser's own range for that word, so a
  // word partially selected at either end keeps exactly the covered characters.
  const entries = [
    { box: [100, 300, 200, 326], parts: [[102, 200]], text: 'ence' },
    { box: [210, 300, 300, 326], parts: [[210, 300]], text: 'sentence' },
    { box: [420, 300, 520, 326], parts: [[420, 520]], text: 'stan' },
    { box: [680, 300, 720, 326], parts: [[680, 700]], text: 'dard' },
    { box: [530, 340, 600, 366], parts: [[530, 560]], text: 'Next' },
  ];
  assert.deepEqual(plain(clipWords(entries)), [
    [102, 300, 200, 326, 'ence'],
    [210, 300, 300, 326, 'sentence'],
    [420, 300, 520, 326, 'stan'],
    [680, 300, 700, 326, 'dard'],
    [530, 340, 560, 366, 'Next'],
  ]);
  // Clipped words merge into the exact selected span, not the whole line.
  const merged = mergeSelection(clipWords(entries), 1);
  assert.deepEqual(plain(merged), { page: 1, text: 'ence sentence stan dard Next', wordCount: 5,
    rects: [[102, 300, 300, 326], [420, 300, 520, 326], [680, 300, 700, 326], [530, 340, 560, 366]] },
    'Adjacent words merge; a large gap and a second line stay separate rectangles');
});

test('clipWords never drops a selected word and only skips whitespace', () => {
  // A word whose slice could not be measured keeps its whole box: silently
  // dropping it would hide text the reader saw highlighted.
  assert.deepEqual(plain(clipWords([{ box: [10, 20, 40, 30], parts: [], text: 'Whole' }])), [[10, 20, 40, 30, 'Whole']]);
  // A word covered by a wider slice rectangle is clipped to its own box.
  assert.deepEqual(plain(clipWords([{ box: [10, 20, 40, 30], parts: [[5, 60]], text: ' Word ' }])), [[10, 20, 40, 30, 'Word']]);
  // Whitespace-only slices (the separator space) and unusable entries are skipped.
  assert.deepEqual(plain(clipWords([
    { box: [10, 20, 40, 30], parts: [[10, 12]], text: '   ' },
    { box: [70, 20, 70, 30], parts: [[70, 80]], text: 'Degenerate' },
    { box: [0, 0, 10, 10], parts: [[2, 8]], text: 'Kept' },
  ])), [[2, 0, 8, 10, 'Kept']]);
  assert.deepEqual(plain(clipWords([])), []);
  assert.deepEqual(plain(clipWords([null, { box: [1, 2, 3] }])), []);
});


test('selected words keep spaces across lines while CJK and hyphenated wraps join directly', () => {
  const piece = (text, left, top, right, bottom) => ({ text, left, top, right, bottom });
  assert.equal(joinSelection([piece('the', 10, 20, 30, 30), piece('reader.', 34, 20, 60, 30)]), 'the reader.');
  assert.equal(joinSelection([piece('explicit', 72, 20, 115, 30), piece('constraint', 10, 34, 71, 44)]), 'explicit constraint');
  // A hyphenated wrap stays one word, exactly as the page prints it.
  assert.equal(joinSelection([piece('measure-', 10, 20, 60, 30), piece('ment', 10, 34, 40, 44)]), 'measure-ment');
  assert.equal(joinSelection([piece('measure\u00ad', 10, 20, 60, 30), piece('ment', 10, 34, 40, 44)]), 'measure\u00adment');
  assert.equal(joinSelection([piece('measure-', 10, 20, 60, 30), piece('phase', 64, 20, 106, 30)]), 'measure- phase');
  // Chinese has no separators, on a line or across one.
  assert.equal(joinSelection([piece('这是', 10, 20, 40, 30), piece('一个例子', 44, 20, 90, 30)]), '这是一个例子');
  assert.equal(joinSelection([piece('这是', 10, 20, 40, 30), piece('一个例子', 10, 34, 90, 44)]), '这是一个例子');
  // Mixed Chinese and Latin follow the same rule and never insert a space next to CJK.
  assert.equal(joinSelection([piece('方法', 10, 20, 40, 30), piece('A', 44, 20, 60, 30)]), '方法A');
  // Rotated pages lay a line out vertically: words of one line share left/right.
  assert.equal(joinSelection([piece('first', 10, 20, 30, 30), piece('second', 10, 34, 30, 44)]), 'first second');
  assert.equal(joinSelection([piece('first', 10, 20, 30, 30), piece('second', 40, 34, 60, 44)]), 'first second');
  assert.equal(joinSelection([]), '');
});

test('selection and flash colours come from the picked and stored colours', () => {
  // The live selection wash must be the colour that will be written to the PDF.
  assert.equal(hexTint('#fed766', .5), 'rgba(254, 215, 102, 0.5)');
  assert.equal(hexTint('#2674BA', .45), 'rgba(38, 116, 186, 0.45)');
  assert.equal(hexTint('#abc', 1), 'rgba(170, 187, 204, 1)');
  assert.equal(hexTint('#abc', 9), 'rgba(170, 187, 204, 1)', 'Alpha is clamped');
  assert.equal(hexTint('#abc', -3), 'rgba(170, 187, 204, 0)', 'Alpha is clamped');
  assert.equal(hexTint('rgb(1,2,3)'), '', 'Only hex colours are accepted');
  assert.equal(hexTint(undefined), '');
  assert.equal(hexTint(''), '');
  // A saved annotation flashes in its own colour, not a fixed UI colour.
  assert.equal(annotationTint({ color: { stroke: [1, 0.5, 0] } }), 'rgba(255, 128, 0, 0.38)');
  assert.equal(annotationTint({ color: { stroke: [0, 0, 0] } }, 1), 'rgba(0, 0, 0, 1)');
  assert.equal(annotationTint({ color: { stroke: [2, -1, 0.2] } }), 'rgba(255, 0, 51, 0.38)', 'Channels are clamped');
  assert.equal(annotationTint({}), '');
  assert.equal(annotationTint({ color: { stroke: [1, 2] } }), '');
  assert.equal(annotationTint(null), '');
});

test('internal PDF links accept only bounded page destinations and keep point hit testing exact', () => {
  const { normalizeInternalLinks, internalLinkAt } = context.window.PaperPDFReader;
  const pages = [{ width: 600, height: 800 }, { width: 800, height: 600 }];
  const valid = { rect: [20, 30, 70, 45], page: 2, to: [40, 520] };
  const links = normalizeInternalLinks([valid, { ...valid, page: 3 }, { ...valid, page: 0 }, { ...valid, to: [NaN, 10] }, { ...valid, rect: [70, 30, 20, 45] }, { uri: 'javascript:alert(1)' }], pages[0], pages);
  assert.deepEqual(plain(links), [valid]);
  assert.deepEqual(plain(internalLinkAt(links, 30, 35)), valid);
  assert.equal(internalLinkAt(links, 71, 35), null);
  assert.equal(internalLinkAt(links, 30, 46), null);
  assert.equal(normalizeInternalLinks(Array(1200).fill(valid), pages[0], pages).length, 1000);
});

test('plain citation clicks take priority over annotation hits without consuming markup drags or ink', () => {
  const sheet = {}, calls = [];
  const scope = vm.createContext({ handledTouches: new Set(), nativePointerEnded() {}, markupGesture: null, rectangleGesture: null, inkGesture: null, tool: 'select', MARKUP_TOOLS: new Set(['underline']),
    nativeGesture: { pointerId: 1, x: 25, y: 30, dragged: false }, selectionTimer: null,
    window: { getSelection: () => ({ isCollapsed: true }), setTimeout: () => 1, clearTimeout() {} },
    activateInternalLink: () => { calls.push('link'); return true; }, activateAnnotation: () => calls.push('annotation'), captureSelection: () => calls.push('selection'),
    moveMarkup() {}, endMarkup: () => { scope.markupGesture = null; }, appendInk() {}, endInk: () => calls.push('ink') });
  const start = readerSource.indexOf('    function pointerUp('), end = readerSource.indexOf('    function followInternalLink(', start);
  vm.runInContext(readerSource.slice(start, end), scope);
  const event = { pointerId: 1, pointerType: 'mouse', clientX: 25, clientY: 30, target: { closest: () => sheet }, preventDefault() {} };
  scope.tool = 'note';scope.pointerUp({ ...event, button: 2 });scope.pointerUp({ ...event, button: 0, ctrlKey: true });assert.deepEqual(calls, []);
  scope.tool = 'select';
  scope.pointerUp(event); assert.deepEqual(calls, ['link']);
  calls.length = 0; scope.nativeGesture.dragged = true; scope.pointerUp(event); assert.ok(!calls.includes('link'));
  calls.length = 0; scope.window.getSelection = () => ({ isCollapsed: false }); scope.pointerUp(event); assert.deepEqual(calls, []);
  calls.length = 0; scope.tool = 'ink'; scope.inkGesture = { pointerId: 1 }; scope.pointerUp(event); assert.deepEqual(calls, ['ink']);
  calls.length = 0; scope.inkGesture = null; scope.tool = 'underline'; sheet.getBoundingClientRect = () => ({ left: 0, top: 0, right: 600, bottom: 800 });
  scope.markupGesture = { pointerId: 1, sheet, dragged: true }; scope.pointerUp(event); assert.deepEqual(calls, ['selection']);
  calls.length = 0; scope.markupGesture = { pointerId: 1, sheet, dragged: false }; scope.pointerUp(event); assert.deepEqual(calls, ['link']);
});

test('reference destination navigation restores exact original page, both scroll axes, zoom, layout and toolbar page callback', async () => {
  const pages = Array.from({ length: 4 }, (_, i) => ({ page: i + 1, width: 600, height: 800 }));
  const announcedPages = [];
  const root = { scrollTop: 210, scrollLeft: 300, clientWidth: 900, clientHeight: 500, getBoundingClientRect: () => ({ left: 0, top: 0 }) };
  const scope = vm.createContext({ paperId: 'synthetic-reference', pages, root, layout: 'spread', zoom: 1.84, layoutWidth: 600, metrics: pageMetrics(pages, 600, 'spread'), active: 2,
    returnPosition: null, generation: 1, focusSequence: 0, focusCancelled: null, focusState: null, disposed: false, jumpTarget: null, flashTimer: null, pageAt, regionRects, minimumScroll,
    current: () => true, waitForInput: async () => true, cancelNavigation: () => { scope.focusCancelled?.(); scope.jumpTarget = null; scope.focusSequence++; }, emitFocus() {}, paintFocus() {}, clearFocus() {}, onActivePage: page => announcedPages.push(page),
    window: { setTimeout: () => 1 }, dirtyPages: new Set(), refreshWaiters: new Map(), pageAnnotations: new Map(),
    queue: { want() {}, ready: async () => true, snapshot: () => ({ residents: [1, 2, 3, 4] }) }, wantedPages: page => [page], annotationTint: () => '#333333', updateWindow() {}, onZoomChange() {}, arrangeSlots() {},
    resize: () => { scope.layoutWidth = root.clientWidth * 2 / 3; scope.metrics = pageMetrics(pages, scope.layoutWidth, scope.layout); } });
  scope.slots = pages.map((page, i) => ({ sheet: { dataset: { loaded: 'true' }, getBoundingClientRect: () => ({
    left: (scope.layout === 'spread' && i % 2 ? scope.layoutWidth + 16 : 0) - root.scrollLeft,
    top: scope.metrics[i].top + 24 - root.scrollTop, width: scope.layoutWidth, height: scope.layoutWidth * page.height / page.width,
  }) } }));
  const announceStart = readerSource.indexOf('    function announce('), announceEnd = readerSource.indexOf('    function placeholder(', announceStart);
  vm.runInContext(readerSource.slice(announceStart, announceEnd), scope);
  const start = readerSource.indexOf('    function viewportAnchor('), end = readerSource.indexOf('    function pointerUp(', start); vm.runInContext(readerSource.slice(start, end), scope);
  assert.equal(await scope.revealRegion({ paperId: scope.paperId, page: 4, rects: [[80, 500, 200, 520]] }), true);
  assert.equal(scope.active, 4); assert.equal(scope.returnPosition.page, 2); assert.ok(root.scrollTop > 210);
  scope.layout = 'single'; scope.zoom = 1; root.scrollLeft = 0;
  assert.equal(await scope.returnToReadingPosition(), true);
  assert.equal(scope.active, 2); assert.equal(scope.layout, 'spread'); assert.equal(scope.zoom, 1.84);
  assert.equal(root.scrollTop, 210); assert.equal(root.scrollLeft, 300); assert.equal(scope.returnPosition, null);
  assert.deepEqual(announcedPages, [4, 2], 'Toolbar receives the restored page even when updateWindow sees active unchanged');

  const reference = { paperId: scope.paperId, page: 4, rects: [[80, 500, 200, 520]] };
  await scope.revealRegion(reference);
  root.scrollTop = scope.metrics[2].top - 50;
  const destination = { paperId: scope.paperId, page: 1, rects: [[80, 80, 200, 100]] };
  await scope.revealRegion(destination);
  const saved = scope.returnPosition;
  assert.equal(saved.page, 4, 'A sliver of the preceding spread leaves the current spread active');
  await scope.revealRegion(destination);
  assert.equal(scope.returnPosition, saved, 'In-view focus does not replace the return position');
  assert.equal(await scope.revealAnnotation('missing', { page: 2 }), false);
  assert.equal(scope.returnPosition, saved);

  root.clientWidth = 0;
  assert.equal(await scope.returnToReadingPosition(), false);
  assert.equal(scope.returnPosition, saved, 'A hidden pane preserves the return position');
  root.clientWidth = 720; root.clientHeight = 400;
  let ready;
  scope.queue.ready = page => {
    assert.equal(page, 4);
    return new Promise(resolve => { ready = resolve; });
  };
  const returning = scope.returnToReadingPosition();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(scope.returnPosition, saved, 'Wait for the restored page before consuming the return position');
  ready(true);
  assert.equal(await returning, true);
  const restored = scope.readingPosition();
  assert.equal(restored.page, 4);
  assert.ok(Math.abs(restored.x - saved.x) < 1e-9);
  assert.ok(Math.abs(restored.y - saved.y) < 1e-9);
  assert.equal(scope.returnPosition, null);
});

test('full width remeasures the pane, fills wide single/spread layouts and clears horizontal panning', () => {
  const pages = [{page:1,width:595,height:842},{page:2,width:595,height:842}];
  const root = {clientWidth:1512,scrollLeft:210,scrollTop:120};
  const slots = pages.map(() => ({outer:{style:{}},sheet:{style:{}}})), row = {style:{}};
  const scope = vm.createContext({root,pages,slots,strip:{querySelectorAll:()=>[row]},
    PADDING:12,GAP:16,CAPTION:24,layout:'single',zoom:1,layoutWidth:1100,
    metrics:pageMetrics(pages,1100),pageMetrics,pageAt,disposed:false,rectangleGesture:null,
    resizeTimer:null,queue:{snapshot:()=>({residents:[]})},window:{setTimeout:()=>1,clearTimeout(){}},
    updateWindow(){},endRectangle(){},cancelNavigation(){},onZoomChange(){}});
  const extract = (start,end) => readerSource.slice(readerSource.indexOf(start),readerSource.indexOf(end,readerSource.indexOf(start)));
  vm.runInContext(extract('const fitWidth =','const residentLimit =') + extract('function sizeSlots(','/** One invisible') + extract('function resize(anchor)','function clear()') + extract('function fitToWidth()','function setZoom('),scope);
  scope.fitToWidth();
  assert.equal(parseFloat(slots[0].outer.style.width),1488,'No 1100 px display cap');
  assert.equal(root.scrollLeft,0);
  const fraction=(root.scrollTop-scope.metrics[0].top)/scope.metrics[0].height;
  root.clientWidth=800;scope.resize();
  assert.equal(parseFloat(slots[0].outer.style.width),776,'Sidebar resize updates available width');
  assert.ok(Math.abs((root.scrollTop-scope.metrics[0].top)/scope.metrics[0].height-fraction)<1e-9);
  scope.layout='spread';scope.zoom=1.8;root.scrollLeft=170;scope.fitToWidth();
  assert.equal(parseFloat(slots[0].outer.style.width),380);
  assert.equal(parseFloat(row.style.width),776,'Both pages plus their gap fit inside the pane');
  assert.equal(root.scrollLeft,0);
  root.clientWidth=1200;scope.fitToWidth();
  assert.equal(parseFloat(row.style.width),1176,'Repeated fit remeasures even at zoom 1');
});

test('fit page uses both viewport dimensions, preserves the current page and includes the taller spread page',()=>{
 const pages=[{page:1,width:600,height:900},{page:2,width:600,height:1200}];
 const root={clientWidth:1200,clientHeight:600,scrollLeft:300,scrollTop:200};
 const scope=vm.createContext({pages,root,active:2,layout:'single',zoom:2.15,PADDING:12,CAPTION:24,GAP:16,
  metrics:pageMetrics(pages,1176),pageMetrics,endRectangle(){},cancelNavigation(){},announce(){},updateWindow(){},onZoomChange(){}});
 const extract=(start,end)=>readerSource.slice(readerSource.indexOf(start),readerSource.indexOf(end,readerSource.indexOf(start)));
 vm.runInContext(extract('const fitWidth =','const residentLimit =')+'function resize(){metrics=pageMetrics(pages,fitWidth()*zoom,layout);}\n'+extract('function fitPage()','function setZoom('),scope);
 scope.fitPage();assert.equal(scope.active,2);assert.equal(root.scrollLeft,0);
 assert.ok(scope.zoom<.25,'Automatic page fit is not blocked by the manual zoom minimum');
 assert.ok(scope.metrics[1].height+24<=root.clientHeight+.01);
 assert.equal(root.scrollTop,scope.metrics[1].top-12);
 scope.layout='spread';scope.active=1;scope.fitPage();
 assert.ok(scope.metrics[1].height+24<=root.clientHeight+.01,'Tall neighbor also fits');
 assert.ok(2*(1176-16)/2*scope.zoom+16<=root.clientWidth);
 root.clientWidth=400;root.clientHeight=1600;scope.layout='single';scope.fitPage();
 assert.equal(scope.zoom,1,'Width constrains a tall viewport');
});
