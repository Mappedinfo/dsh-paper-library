/** Bounded in-process LRU cache for browser PDF page rasters and thumbnail batches.
 * Read-only rendering stays on-demand Python workers; repeat views of unchanged PDFs
 * skip spawning Python. Entries carry the PDF file fingerprint (size + mtime + inode)
 * and are discarded on mismatch or explicit paper invalidation. Never touches disk. */

export function createPageRenderCache({ maxEntries = 40, maxChars = 48_000_000 } = {}) {
  const entries = new Map()
  let totalChars = 0

  function remove(key) {
    const entry = entries.get(key)
    if (!entry) return false
    entries.delete(key)
    totalChars -= entry.chars
    return true
  }

  function get(key, fingerprint) {
    const entry = entries.get(key)
    if (!entry) return undefined
    if (entry.fingerprint !== fingerprint) { remove(key); return undefined }
    entries.delete(key)
    entries.set(key, entry)
    return entry.result
  }

  function put(key, paperId, result, fingerprint) {
    if (!fingerprint || !result || typeof result !== 'object') return false
    let chars
    try { chars = JSON.stringify(result).length } catch { return false }
    if (!Number.isFinite(chars) || chars <= 0 || chars > maxChars) return false
    if (entries.has(key)) remove(key)
    entries.set(key, { key, paperId, result, fingerprint, chars })
    totalChars += chars
    while (entries.size > maxEntries || totalChars > maxChars) {
      const oldest = entries.keys().next().value
      if (oldest === undefined || !remove(oldest)) break
    }
    return true
  }

  function clearPaper(paperId) {
    if (paperId === undefined || paperId === null) return 0
    let removed = 0
    for (const [key, entry] of entries) if (entry.paperId === paperId && remove(key)) removed++
    return removed
  }

  function clear() {
    entries.clear()
    totalChars = 0
  }

  return {
    get, put, clearPaper, clear,
    stats: () => ({ size: entries.size, totalChars }),
  }
}

/** Resolves managed PDF paths lazily once per paper and reads a cheap stat fingerprint. */
export function createPdfFingerprintResolver({ resolvePath, statImpl, maxPaths = 500 }) {
  const paths = new Map()
  async function pathFor(id, signal) {
    if (paths.has(id)) {
      const cached = paths.get(id)
      paths.delete(id); paths.set(id, cached)
      return cached
    }
    const path = await resolvePath(id, signal)
    if (typeof path !== 'string' || !path) return null
    paths.set(id, path)
    while (paths.size > maxPaths) paths.delete(paths.keys().next().value)
    return path
  }
  return async function fingerprintFor(id, signal) {
    try {
      const path = await pathFor(id, signal)
      if (!path) return null
      const st = await statImpl(path)
      if (!st || !Number.isFinite(Number(st.size))) return null
      return `${st.size}:${Math.trunc(Number(st.mtimeMs) || 0)}:${st.ino || ''}`
    } catch {
      return null
    }
  }
}
