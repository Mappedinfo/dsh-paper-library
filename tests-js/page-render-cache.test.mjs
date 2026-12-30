import test from 'node:test'
import assert from 'node:assert/strict'
import { createPageRenderCache, createPdfFingerprintResolver } from '../src/page-render-cache.mjs'

test('page render cache is LRU bounded, fingerprint-checked and selectively invalidatable', () => {
  const cache = createPageRenderCache({ maxEntries: 3, maxChars: 500 })
  cache.put('a', 'p1', { image: 'a'.repeat(40) }, 'fp1')
  cache.put('b', 'p1', { image: 'b'.repeat(40) }, 'fp1')
  assert.deepEqual(cache.get('a', 'fp1'), { image: 'a'.repeat(40) }, 'hit refreshes recency')
  cache.put('c', 'p2', { image: 'c'.repeat(40) }, 'fp1')
  cache.put('d', 'p2', { image: 'd'.repeat(40) }, 'fp1')
  assert.equal(cache.get('b', 'fp1'), undefined, 'oldest non-touched entry evicted over capacity')
  assert.equal(cache.get('a', 'fp1')?.image.length, 40)
  assert.equal(cache.get('a', 'fp2'), undefined, 'changed PDF fingerprint invalidates entry')
  cache.clearPaper('p2')
  assert.equal(cache.get('c', 'fp1'), undefined)
  assert.equal(cache.get('d', 'fp1'), undefined)
  assert.equal(cache.stats().size, 0)
})

test('cache skips oversized single payloads and char budget pressure', () => {
  const cache = createPageRenderCache({ maxEntries: 10, maxChars: 220 })
  cache.put('x', 'p1', { image: 'x'.repeat(150) }, 'fp')
  assert.equal(cache.stats().size, 1)
  cache.put('y', 'p1', { image: 'y'.repeat(150) }, 'fp')
  assert.equal(cache.get('x', 'fp'), undefined, 'char budget evicts oldest')
  assert.equal(cache.put('z', 'p1', { image: 'z'.repeat(400) }, 'fp'), false, 'single entry larger than total budget not cached')
  assert.equal(cache.stats().size, 1)
})

test('PDF fingerprint resolver resolves path once per paper but stats on every lookup', async () => {
  let resolveCalls = 0, mtime = 1000
  const resolver = createPdfFingerprintResolver({
    resolvePath: async id => { resolveCalls++; return `/library/pdfs/${id}.pdf` },
    statImpl: async path => { if (String(path).includes('missing')) throw new Error('ENOENT'); return { size: 2048, mtimeMs: mtime, ino: 7 } },
  })
  const f1 = await resolver('abc')
  mtime = 2000
  const f2 = await resolver('abc')
  assert.equal(resolveCalls, 1, 'PDF path resolution not repeated on cache lookups')
  assert.notEqual(f1, f2, 'mtime change produces new fingerprint automatically')
  assert.equal(await resolver('missing'), null, 'stat failure returns null (cache bypass) rather than throwing')
})

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { core } from '../src/bridge.mjs'
import { createFetchHandler } from '../src/http.mjs'
import { createLocalStateStore } from '../src/local-state.mjs'

test('HTTP page render cache serves repeat views from memory and never serves stale PDF after annotation write', async t => {
  const python = join(process.cwd(), process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python')
  const run = await mkdtemp(join(tmpdir(), 'pl-page-cache-test-'))
  t.after(async () => { await rm(run, { recursive: true, force: true }) })
  const pdf = join(run, 'synthetic.pdf')
  const gen = spawnSync(python, ['-c', 'import pymupdf,sys\nd=pymupdf.open()\np=d.new_page();p.insert_text((50,60),"Synthetic cached page one")\np=d.new_page();p.insert_text((50,60),"Synthetic cached page two")\nd.save(sys.argv[1])\nd.close()', pdf], { encoding: 'utf8' })
  assert.equal(gen.status, 0, gen.stderr)
  const library = join(run, 'library')
  const paper = (await core({ action: 'import', items: [{ id: 'SyntheticCache1', title: 'Synthetic cache paper', attachments: [{ path: pdf }] }] }, { library, python })).items[0]
  const store = createLocalStateStore({ library, home: join(run, 'home') })
  const cache = createPageRenderCache({ maxEntries: 20, maxChars: 20_000_000 })
  let hits = 0
  const origGet = cache.get.bind(cache)
  cache.get = (key, fp) => { const r = origGet(key, fp); if (r !== undefined) hits++; return r }
  const handle = createFetchHandler({ library, python, localState: store, pageRenderCache: cache })
  t.after(async () => { await handle.disposeInkQueue?.() })
  const call = async payload => {
    const response = await handle(new Request('http://localhost/api', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }))
    const body = await response.json()
    assert.equal(response.status, 200, JSON.stringify(body))
    assert.equal(body.ok, true, JSON.stringify(body.error || ''))
    return body.result
  }

  const first = await call({ action: 'page', id: paper.id, page: 1, scale: 1 })
  assert.equal(first.annotations.length, 0)
  assert.equal(hits, 0)
  const second = await call({ action: 'page', id: paper.id, page: 1, scale: 1 })
  assert.equal(hits, 1, 'second identical page view served from LRU cache')
  assert.deepEqual(second, first)

  const annotated = await call({ action: 'annotate', id: paper.id, page: 1, type: 'highlight', rects: [[45, 45, 200, 65]], text: 'Synthetic cached page one', comment: 'cache invalidation check' })
  assert.ok(annotated?.annotation || annotated?.id || annotated)
  const third = await call({ action: 'page', id: paper.id, page: 1, scale: 1 })
  assert.equal(hits, 1, 'PDF write invalidated page cache (no stale cache hit)')
  assert.ok(third.annotations.length >= 1, 'fresh render reflects newly written standard PDF annotation')
  assert.ok(third.image !== first.image, 're-rendered raster updated after annotation write')
})
