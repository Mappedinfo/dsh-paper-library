export const PAPER_SOURCE = 'paper-library-papers'
const PAPER_TOKEN = /^\[\[paper-library-paper:v1:([A-Za-z0-9_-]{1,160})\]\]$/
const MAX_META = 500

export function paperReferenceToken(paperId) {
  if (typeof paperId !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(paperId)) throw new Error('文献标识无效')
  return `[[paper-library-paper:v1:${paperId}]]`
}

export function parsePaperReference(ref) {
  const match = typeof ref === 'string' && PAPER_TOKEN.exec(ref)
  return match ? { paperId: match[1], ref } : null
}

function paperYear(item) {
  const raw = item?.issued?.['date-parts']?.[0]?.[0] ?? item?.year
  return raw === undefined || raw === null || raw === '' ? '' : String(raw)
}

export function paperAuthorsText(item) {
  if (!Array.isArray(item?.author)) return ''
  return item.author.slice(0, 4).map(person => {
    if (typeof person === 'string') return person
    return person?.literal || [person?.family, person?.given].filter(Boolean).join(' ') || ''
  }).filter(Boolean).join('、') + (item.author.length > 4 ? ' 等' : '')
}

export function paperSummary(item) {
  if (!item || typeof item.id !== 'string' || !item.id) return null
  const title = String(item.title || '未命名文献').trim() || '未命名文献'
  const year = paperYear(item), authors = paperAuthorsText(item)
  const chipLabel = `${title.length > 64 ? `${title.slice(0, 64)}…` : title}${year ? `（${year}）` : ''}`.slice(0, 200)
  const display = `${title}${year ? ` · ${year}` : ''}`
  return { id: item.id, title, year, authors, chipLabel, display, pdf: item.pdf === true }
}

/** Model-facing serialization carries readable citation facts and the library ID, never a bare opaque hash. */
export function formatPaperContext(item, id) {
  const summary = item?.title ? paperSummary({ ...item, id }) : null
  if (!summary) return `Paper Library 文献（文献 ID: ${id}）`
  const parts = [`《${summary.title}》`]
  if (summary.authors) parts.push(summary.authors)
  if (summary.year) parts.push(summary.year)
  return `${parts.join(' · ')}（Paper Library 文献 ID: ${summary.id}）`
}

function abortableDelay(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error('请求已取消')); return }
    const timer = setTimeout(() => { signal?.removeEventListener?.('abort', onAbort); resolve() }, ms)
    const onAbort = () => { clearTimeout(timer); reject(new Error('请求已取消')) }
    signal?.addEventListener?.('abort', onAbort, { once: true })
  })
}

export function createPaperReferences({ window, openPaper, fetchImpl }) {
  const metaCache = new Map(), drillStacks = new Map(), queryCache = new Map()
  let projectsCache = null, projectsCachedAt = 0
  // Host /api/paper-library/api admits at most 2 concurrent POSTs (by design, to bound large uploads).
  // Queue our search traffic through 1 slot so candidates never starve the library UI or itself.
  let tail = Promise.resolve()
  const enqueue = task => {
    const run = tail.then(task, task)
    tail = run.then(() => undefined, () => undefined)
    return run
  }
  const doFetch = fetchImpl || ((...args) => window.fetch(...args))
  const rememberMeta = item => {
    const summary = paperSummary(item)
    if (!summary) return null
    metaCache.delete(summary.id)
    metaCache.set(summary.id, summary)
    while (metaCache.size > MAX_META) metaCache.delete(metaCache.keys().next().value)
    return summary
  }
  async function fetchApiNow(action, payload = {}, signal) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const response = await doFetch('/api/paper-library/api', {
        method: 'POST', credentials: 'same-origin', signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...payload }),
      })
      const raw = await response.text()
      // Jittered backoff avoids lockstep retry collisions across library/reader iframes and search.
      if (response.status === 429 && attempt < 3) { await abortableDelay(350 + Math.random() * 350 + attempt * 300, signal); continue }
      if (raw.length > 8 * 1024 * 1024) throw new Error('文献检索响应过大')
      const envelope = JSON.parse(raw)
      if (!response.ok || !envelope.ok) throw new Error(typeof envelope.error === 'string' ? envelope.error : envelope.error?.message || '文献检索失败')
      return envelope.result
    }
    throw new Error('文献检索暂时繁忙')
  }
  const fetchApi = (action, payload = {}, signal) => enqueue(async () => {
    if (signal?.aborted) throw new Error('请求已取消')
    return fetchApiNow(action, payload, signal)
  })
  async function searchPaperItems(query, limit = 30, signal, extra = {}) {
    const cleanQuery = String(query || '').slice(0, 500)
    const cacheKey = JSON.stringify([cleanQuery, limit, extra.project || ''])
    const cached = queryCache.get(cacheKey)
    if (cached && Date.now() - cached.at < 8000) return cached.items
    const result = await fetchApi('catalog_resource_list', {
      kind: 'paper', query: cleanQuery, limit, offset: 0,
      sort: 'modified', order: 'desc', archived: false, ...extra,
    }, signal)
    const items = (result.items || []).map(rememberMeta).filter(Boolean)
    queryCache.set(cacheKey, { at: Date.now(), items })
    while (queryCache.size > 24) queryCache.delete(queryCache.keys().next().value)
    return items
  }
  async function listProjects(signal) {
    if (projectsCache && Date.now() - projectsCachedAt < 60000) return projectsCache
    try {
      const result = await fetchApi('project_list', { include_archived: false, limit: 200 }, signal)
      projectsCache = (result.projects || []).filter(p => p && typeof p.id === 'string' && typeof p.title === 'string')
      projectsCachedAt = Date.now()
      return projectsCache
    } catch { return [] }
  }
  function stackFor(sessionId, create = false) {
    if (!drillStacks.has(sessionId) && create) drillStacks.set(sessionId, [])
    return drillStacks.get(sessionId) || []
  }
  const source = {
    trigger: '@', name: PAPER_SOURCE, order: 10,
    async candidates(session, req) {
      const { query = '', signal, refreshAfter } = req || {}
      refreshAfter?.(8000)
      if (signal?.aborted) return []
      const stack = stackFor(session.sessionId), top = stack.at(-1)
      const needle = String(query || '').trim()
      const [papers, projects] = await Promise.all([
        searchPaperItems(needle, top ? 24 : 18, signal, top ? { project: top.projectId } : {}).catch(() => []),
        !top && !needle ? listProjects(signal) : Promise.resolve([]),
      ])
      if (signal?.aborted) return []
      const projectRows = projects.slice(0, 5).map(project => ({
        name: project.title,
        label: project.title,
        description: `${project.paper_count ?? ''} 篇文献 · Tab 钻取`,
        icon: 'folder',
        section: '阅读项目',
        value: `project:${project.id}`,
        drill: true,
      }))
      const paperRows = papers.map(p => ({
        name: p.display,
        label: p.display,
        description: p.authors || (p.pdf ? '含 PDF' : '题录'),
        icon: 'file',
        section: top ? `项目内论文 · ${top.label}` : '论文',
        value: paperReferenceToken(p.id),
      }))
      return [...projectRows, ...paperRows]
    },
    header(session) {
      const stack = stackFor(session.sessionId)
      if (!stack.length) return undefined
      return [
        { label: '文献库', value: 'root' },
        ...stack.map((entry, index) => ({ label: entry.label, value: entry.value, ...(index === stack.length - 1 ? { current: true } : {}) })),
      ]
    },
    onPick({ candidate, session, action }) {
      const sessionId = session.sessionId
      if (action === 'drill') {
        if (candidate.drill === true && typeof candidate.value === 'string' && candidate.value.startsWith('project:')) {
          const stack = [...stackFor(sessionId), { value: candidate.value, label: candidate.label || candidate.name || '阅读项目', projectId: candidate.value.slice(8) }].slice(-3)
          drillStacks.set(sessionId, stack)
        } else if (candidate.value === 'root') {
          drillStacks.delete(sessionId)
        } else if (typeof candidate.value === 'string') {
          const stack = stackFor(sessionId), index = stack.findIndex(entry => entry.value === candidate.value)
          if (index >= 0) drillStacks.set(sessionId, stack.slice(0, index + 1))
          else drillStacks.delete(sessionId)
        }
        return { text: '@', continue: true }
      }
      const identity = parsePaperReference(candidate.value)
      if (!identity) return undefined
      const meta = metaCache.get(identity.paperId)
      const label = String(meta?.chipLabel || candidate.label || candidate.name || '文献').slice(0, 200)
      return { insert: { source: PAPER_SOURCE, ref: identity.ref, label, clipboardText: label } }
    },
    openReference(_session, { ref }) {
      const identity = parsePaperReference(ref)
      if (!identity) return false
      void Promise.resolve(openPaper(identity.paperId)).catch(() => {})
      return true
    },
    codec: {
      clipboardText(ref) {
        const identity = parsePaperReference(ref)
        if (!identity) throw new Error('文献引用标识无效')
        return metaCache.get(identity.paperId)?.chipLabel || `Paper Library 文献 ${identity.paperId}`
      },
      async serialize(ref, signal) {
        if (signal.aborted) throw new Error('文献引用提交已取消')
        const identity = parsePaperReference(ref)
        if (!identity) throw new Error('文献引用标识无效')
        try {
          const item = await fetchApi('get', { id: identity.paperId }, signal)
          return formatPaperContext(item, identity.paperId)
        } catch (error) {
          if (signal.aborted) throw error
          return formatPaperContext(metaCache.get(identity.paperId), identity.paperId)
        }
      },
    },
  }
  /** Build popupSelect options (local filtering happens inside the host command popup). */
  async function popupOptions(limit = 150, signal) {
    const items = await searchPaperItems('', limit, signal)
    return items.map(p => ({
      id: p.id,
      paperId: p.id,
      label: p.title,
      detail: [p.authors, p.year].filter(Boolean).join(' · ') || undefined,
      badge: p.pdf ? 'PDF' : undefined,
      group: { name: 'papers', label: '文献库论文' },
      _meta: p,
    }))
  }
  return {
    source, searchPaperItems, labelFor: ref => {
      const identity = parsePaperReference(ref)
      return (identity && metaCache.get(identity.paperId)?.chipLabel) || (identity ? `文献 ${identity.paperId}` : '文献')
    },
    formatPaperContext: id => formatPaperContext(metaCache.get(id), id), popupOptions,
    dispose() { drillStacks.clear(); metaCache.clear(); projectsCache = null },
  }
}
