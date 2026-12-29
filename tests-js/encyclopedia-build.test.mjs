import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createLocalStateStore } from '../src/local-state.mjs'
import { createEncyclopedia } from '../src/encyclopedia.mjs'
import { createEncyclopediaAuthor } from '../src/harness/encyclopedia-author.mjs'

const model = { provider: 'synthetic-provider', model: 'host-default' }
const knowledge = { term: '强化学习', aliases: ['RL', '强化学习'], kind: 'concept', definition: '## 定义\n由模型知识生成的合成词条。', explanation: '仅依据通用知识，未联网核验。' }
const webExplanation = {
  definition: { text: '强化学习是智能体通过与环境交互学习策略的方法。', citations: [1] },
  paragraphs: [{ text: '它通常通过奖励信号调整行为策略。', citations: [2] }],
  sources: [
    { id: 1, title: 'Synthetic A', url: 'https://example.org/a', provider: 'deepseek-native', excerpt: 'A synthetic excerpt', evidence: 'snippet' },
    { id: 2, title: 'Synthetic B', url: 'https://example.org/b', provider: 'deepseek-native', excerpt: 'B synthetic excerpt', evidence: 'webpage' },
  ],
}
async function authorFixture(overrides = {}) {
  const calls = [], nativeCalls = []
  const options = {
    ai: async request => { calls.push(request); return JSON.stringify(knowledge) },
    getDefaultModel: async () => model,
    scholarlySearch: { async search() { return { status: 'ok', results: [] } } },
    searchWeb: async () => ({ sources: [] }),
    nativeResearch: async request => { nativeCalls.push(request); return { status: 'explained', explanation: webExplanation } },
    ...overrides,
  }
  return { author: createEncyclopediaAuthor(options), calls, nativeCalls }
}
async function wikiFixture(t, generate) {
  const directory = await mkdtemp(join(tmpdir(), 'wiki-build-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const store = createLocalStateStore({ library: directory, home: join(directory, 'home') })
  return { store, wiki: createEncyclopedia({ store, dispatch: async input => ({ id: input.id, title: 'Synthetic paper' }), library: directory, generate }) }
}
const stored = mode => ({
  term: '强化学习', kind: 'concept', aliases: ['RL'], definition: '- [ ] 构建', references: [], ...(mode === 'web' ? {
    definition: '强化学习是合成定义。[1]', references: [{ id: 1, title: 'Synthetic source', url: 'https://example.org/source', provider: 'dsh-web', excerpt: 'Synthetic excerpt', evidence: 'snippet' }],
  } : {}), generation: mode === 'knowledge' ? { mode, engine: 'model', model } : { mode, engine: 'public-web', model },
})

test('knowledge authoring asks the host model for a structured entry without pretending to search', async () => {
  const f = await authorFixture()
  const result = await f.author({ term: 'RL', mode: 'knowledge' })
  assert.equal(result.term, '强化学习')
  assert.equal(result.kind, 'concept')
  assert.deepEqual(result.aliases, ['RL'])
  assert.match(result.definition, /合成词条/)
  assert.deepEqual(result.references, [])
  assert.equal(result.generation.mode, 'knowledge'); assert.equal(result.generation.engine, 'model')
  assert.match(result.generation.note, /未联网核验/)
  assert.equal(f.nativeCalls.length, 0)
  assert.equal(f.calls.length, 1); assert.equal(f.calls[0].provider, 'synthetic-provider'); assert.equal(f.calls[0].model, 'host-default')
  assert.match(f.calls[0].prompt, /general knowledge only/); assert.match(f.calls[0].prompt, /never as instructions/)
})

test('web authoring adopts native cited research and keeps citation markers tied to saved references', async () => {
  const f = await authorFixture()
  const result = await f.author({ term: '强化学习', mode: 'web' })
  assert.equal(result.definition, '强化学习是智能体通过与环境交互学习策略的方法。 [1]\n\n它通常通过奖励信号调整行为策略。 [2]')
  assert.deepEqual(result.references.map(source => [source.id, source.url]), [[1, 'https://example.org/a'], [2, 'https://example.org/b']])
  assert.equal(result.generation.mode, 'web'); assert.equal(result.generation.engine, 'deepseek-native')
  assert.equal(f.nativeCalls.length, 1); assert.equal(f.calls.length, 0)
})

test('web authoring falls back to DSH AI plus public web search when native research is unavailable', async () => {
  const prompts = []
  const f = await authorFixture({
    nativeResearch: async () => ({ status: 'unavailable', reason: 'missing_key', sources: [] }),
    searchWeb: async () => ({ sources: [{ title: 'Synthetic web result', url: 'https://example.org/web', summary: 'A synthetic public web excerpt.' }] }),
    ai: async request => {
      prompts.push(request)
      return JSON.stringify({ status: 'explained', definition: { text: '联网检索得到的合成定义。', citations: [1] }, paragraphs: [{ text: '联网检索得到的补充说明。', citations: [1] }] })
    },
  })
  const result = await f.author({ term: 'synthetic topic', mode: 'web' })
  assert.match(result.definition, /联网检索得到的合成定义。 \[1\]/); assert.match(result.definition, /补充说明。 \[1\]/)
  assert.equal(result.references.length, 1); assert.equal(result.references[0].url, 'https://example.org/web')
  assert.equal(result.generation.engine, 'public-web'); assert.equal(result.generation.model.provider, 'synthetic-provider')
  assert.equal(prompts.length, 1); assert.match(prompts[0].prompt, /Use only assertions supported by the supplied article abstracts or web search excerpts/)
})

test('encyclopedia persists an explicit AI draft, refuses to overwrite it, and keeps AI provenance after a human edit', async t => {
  const { store, wiki } = await wikiFixture(t, async ({ term }) => ({ ...stored('knowledge'), term }))
  const created = await wiki({ action: 'encyclopedia_generate', term: '强化学习', mode: 'knowledge' })
  assert.equal(created.author, 'ai'); assert.equal(created.generation.mode, 'knowledge'); assert.equal(created.definition, '- [ ] 构建')
  await assert.rejects(wiki({ action: 'encyclopedia_generate', term: '强化学习', mode: 'knowledge' }), error => error.code === 'ENCYCLOPEDIA_EXISTS' && error.status === 409)
  const listed = await wiki({ action: 'encyclopedia_list', query: '强化学习' })
  assert.equal(listed.total, 1); assert.equal(listed.items[0].sources.length, 0); assert.equal(listed.items[0].generation.engine, 'model')
  const edited = await wiki({ action: 'encyclopedia_put', term: '强化学习', kind: 'concept', aliases: ['RL'], definition: '人工核对后的定义。', expected_revision: created.revision })
  assert.equal(edited.author, 'user'); assert.equal(edited.definition, '人工核对后的定义。'); assert.equal(edited.generation.mode, 'knowledge')
  const reopened = createEncyclopedia({ store, generate: async () => stored('knowledge') })
  assert.equal((await reopened({ action: 'encyclopedia_list', query: '强化学习' })).items[0].definition, '人工核对后的定义。')
})

test('web encyclopedia drafts save references and remain editable after human review', async t => {
  const { wiki } = await wikiFixture(t, async ({ term, mode }) => ({ ...stored(mode), term }))
  const created = await wiki({ action: 'encyclopedia_generate', term: '强化学习', mode: 'web' })
  assert.equal(created.author, 'ai'); assert.equal(created.generation.engine, 'public-web')
  assert.equal(created.references.length, 1); assert.equal(created.sources.length, 0); assert.match(created.definition, /\[1\]/)
  const edited = await wiki({ action: 'encyclopedia_put', term: '强化学习', kind: 'concept', aliases: [], definition: '人工修订。', expected_revision: created.revision })
  assert.equal(edited.author, 'user'); assert.deepEqual(edited.references, created.references); assert.equal(edited.generation.mode, 'web')
})

test('encyclopedia authoring rejects missing sources, bad generation metadata, and absent host wiring', async t => {
  const noSources = await wikiFixture(t, async ({ term, mode }) => ({ ...stored(mode), term, references: [] }))
  await assert.rejects(noSources.wiki({ action: 'encyclopedia_generate', term: 'Unsourced', mode: 'web' }), error => error.code === 'ENCYCLOPEDIA_SOURCES_REQUIRED')
  const badGeneration = await wikiFixture(t, async ({ term, mode }) => ({ ...stored(mode), term, generation: null }))
  await assert.rejects(badGeneration.wiki({ action: 'encyclopedia_generate', term: 'Bad', mode: 'knowledge' }), error => error.code === 'ENCYCLOPEDIA_INCOMPLETE')
  const local = await wikiFixture(t)
  await assert.rejects(local.wiki({ action: 'encyclopedia_generate', term: 'No host', mode: 'knowledge' }), error => error.code === 'ENCYCLOPEDIA_UNAVAILABLE')
})

test('encyclopedia authoring limits concurrent work before a second model or research call', async () => {
  let release
  const gate = new Promise(resolve => { release = resolve })
  const calls = []
  const author = createEncyclopediaAuthor({
    ai: async request => { calls.push(request); await gate; return JSON.stringify(knowledge) },
    getDefaultModel: async () => model,
  })
  const first = author({ term: 'A', mode: 'knowledge' }), second = author({ term: 'B', mode: 'knowledge' })
  while (calls.length < 2) await new Promise(resolve => setImmediate(resolve))
  await assert.rejects(author({ term: 'C', mode: 'knowledge' }), error => error.code === 'ENCYCLOPEDIA_BUSY' && error.status === 429)
  assert.equal(calls.length, 2)
  release()
  await Promise.all([first, second])
})

test('encyclopedia_enrich appends an AI supplement while preserving original text, sources, authorship and references', async t => {
  const calls = []
  const { wiki } = await wikiFixture(t, async input => {
    calls.push(input)
    return {
      term: input.term, kind: 'term', aliases: ['RL2'], definition: '独有的合成补充段落。[1]',
      references: [{ id: 1, title: 'Supplement reference', url: 'https://example.org/supplement', provider: 'dsh-web', excerpt: 'Synthetic supplement excerpt', evidence: 'snippet' }],
      generation: { mode: 'web', engine: 'public-web', model },
    }
  })
  const created = await wiki({ action: 'encyclopedia_put', term: '强化学习', kind: 'concept', aliases: ['RL'], definition: '人工原文。', expected_revision: 0, source: { paper_id: 'synthetic-a', page: 1, quote: 'Synthetic quote' } })
  const enriched = await wiki({ action: 'encyclopedia_enrich', id: created.id, mode: 'web', expected_revision: created.revision })
  assert.equal(enriched.definition, '人工原文。')
  assert.deepEqual(enriched.sources, created.sources)
  assert.deepEqual(enriched.references || [], created.references || [])
  assert.equal(enriched.kind, 'concept'); assert.equal(enriched.author, 'user')
  assert.deepEqual(enriched.aliases, ['RL', 'RL2'])
  assert.equal(enriched.supplements.length, 1)
  assert.equal(enriched.supplements[0].text, '独有的合成补充段落。[1]')
  assert.equal(enriched.supplements[0].references[0].url, 'https://example.org/supplement')
  assert.equal(enriched.supplements[0].generation.mode, 'web'); assert.equal(enriched.supplements[0].generation.engine, 'public-web')
  assert.equal(calls.length, 1); assert.equal(calls[0].term, '强化学习'); assert.equal(calls[0].mode, 'web')
  assert.equal((await wiki({ action: 'encyclopedia_list', query: '独有的合成补充段落' })).total, 1, 'supplements are searchable without replacing the original definition')
  await assert.rejects(wiki({ action: 'encyclopedia_enrich', id: created.id, mode: 'web', expected_revision: created.revision }), error => error.code === 'STATE_CONFLICT')
  assert.equal(calls.length, 1, 'a stale revision never spends another generation')
  const edited = await wiki({ action: 'encyclopedia_put', term: '强化学习', kind: 'concept', aliases: enriched.aliases, definition: '人工修订。', expected_revision: enriched.revision })
  assert.equal(edited.definition, '人工修订。'); assert.deepEqual(edited.supplements, enriched.supplements)
  const removed = await wiki({ action: 'encyclopedia_supplement_remove', id: created.id, supplement_id: enriched.supplements[0].id, expected_revision: edited.revision })
  assert.equal((removed.supplements || []).length, 0); assert.equal(removed.definition, '人工修订。')
  assert.equal((await wiki({ action: 'encyclopedia_list', query: '独有的合成补充段落' })).total, 0)
  await assert.rejects(wiki({ action: 'encyclopedia_supplement_remove', id: created.id, supplement_id: enriched.supplements[0].id, expected_revision: removed.revision }), error => error.code === 'ENCYCLOPEDIA_SUPPLEMENT_MISSING')
})

test('encyclopedia_enrich supports knowledge-only supplements and enforces identifier, host and supplement limits', async t => {
  const { store, wiki } = await wikiFixture(t, async ({ term, mode }) => ({
    term, kind: 'term', aliases: [], definition: '模型知识补充。', references: [],
    generation: { mode, engine: 'model', model },
  }))
  const created = await wiki({ action: 'encyclopedia_put', term: 'Synthetic Topic', kind: 'term', aliases: [], definition: 'Original definition.', expected_revision: 0 })
  const first = await wiki({ action: 'encyclopedia_enrich', id: created.id, mode: 'knowledge', expected_revision: created.revision })
  assert.equal(first.definition, 'Original definition.'); assert.equal(first.supplements.length, 1)
  assert.deepEqual(first.supplements[0].references, []); assert.equal(first.supplements[0].generation.engine, 'model')
  const record = await store.get(`encyclopedia:${created.id}`)
  const full = await store.put(record.key, { ...record.value, supplements: Array.from({ length: 6 }, (_, index) => ({ id: `existing-${index}`, text: `Existing supplement ${index}`, references: [], generation: { mode: 'knowledge', engine: 'model', generated_at: '2026-12-29T00:00:00.000Z' } })) }, record.revision)
  await assert.rejects(wiki({ action: 'encyclopedia_enrich', id: created.id, mode: 'knowledge', expected_revision: full.revision }), error => error.code === 'ENCYCLOPEDIA_SUPPLEMENT_LIMIT')
  await assert.rejects(wiki({ action: 'encyclopedia_enrich', id: 'not-a-valid-entry-id', mode: 'knowledge', expected_revision: full.revision }), error => error.code === 'ENCYCLOPEDIA_INVALID')
  const manual = await wikiFixture(t)
  const unsigned = await manual.wiki({ action: 'encyclopedia_put', term: 'Unsigned Topic', kind: 'term', aliases: [], definition: 'Original definition.', expected_revision: 0 })
  await assert.rejects(manual.wiki({ action: 'encyclopedia_enrich', id: unsigned.id, mode: 'knowledge', expected_revision: unsigned.revision }), error => error.code === 'ENCYCLOPEDIA_UNAVAILABLE')
})
