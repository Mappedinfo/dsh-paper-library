/** Bounded public-paper acquisition. These bytes still require a PDF parser before import. */
import http from 'node:http'
import https from 'node:https'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { mkdir, open, rm } from 'node:fs/promises'
import { renameAtomic } from './fs-portability.mjs'
import { isAbsolute, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { networkInterfaces } from 'node:os'

const TEXT_LIMIT = 2 * 1024 * 1024
const PDF_LIMIT = 250 * 1024 * 1024
const USER_AGENT = 'Mappedinfo-Paper-Library/0.1 (public scholarly PDF retrieval)'
const ARXIV_ID = /^(?:\d{2}(?:0[1-9]|1[0-2])\.\d{4,5}|[a-z]+(?:-[a-z]+)*(?:\.[A-Z]{2})?\/\d{2}(?:0[1-9]|1[0-2])\d{3})(?:v[1-9]\d*)?$/
const DOI = /^10\.\d{4,9}\/[^\s?#]+$/i
const PUBLIC_METADATA_HOSTS = new Set(['api.crossref.org', 'api.datacite.org', 'export.arxiv.org', 'api2.openreview.net', 'pub.orcid.org'])

export function isDirectPDFURL(value) {
  if (typeof value !== 'string') return false
  try {
    const url = new URL(value)
    return /\.pdf$/i.test(decodeURIComponent(url.pathname)) ||
      (['arxiv.org', 'www.arxiv.org', 'export.arxiv.org'].includes(url.hostname) && url.pathname.startsWith('/pdf/'))
  } catch { return false }
}

function bounded(value, fallback, ceiling, label) {
  if (value === undefined) return fallback
  if (!Number.isInteger(value) || value < 1 || value > ceiling) throw new Error(`${label} must be an integer between 1 and ${ceiling}`)
  return value
}

function ipv4Number(address) {
  return address.split('.').reduce((value, octet) => value * 256 + Number(octet), 0)
}

function v4In(address, base, bits) {
  return Math.floor(ipv4Number(address) / 2 ** (32 - bits)) === Math.floor(ipv4Number(base) / 2 ** (32 - bits))
}

function ipv6Number(address) {
  if (address.includes('.') || address.includes('%')) return null
  const [left, right] = address.toLowerCase().split('::')
  const before = left ? left.split(':') : []
  const after = right ? right.split(':') : []
  const groups = right === undefined ? before : [...before, ...Array(8 - before.length - after.length).fill('0'), ...after]
  if (groups.length !== 8) return null
  return groups.reduce((value, group) => (value << 16n) + BigInt(`0x${group}`), 0n)
}

/** Conservative globally routed address allowlist; mixed public/private DNS answers reject.
 * Special-purpose registries verified 2026-09-14:
 * https://www.iana.org/assignments/iana-ipv4-special-registry/
 * https://www.iana.org/assignments/iana-ipv6-special-registry/
 */
export function isPublicAddress(address) {
  if (isIP(address) === 4) {
    return ![
      ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
      ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
      ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
      ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
    ].some(([base, bits]) => v4In(address, base, bits))
  }
  if (isIP(address) !== 6) return false
  const number = ipv6Number(address)
  if (number === null || number >> 125n !== 1n) return false // only 2000::/3 global unicast
  return ![['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]].some(([base, bits]) => number >> BigInt(128 - bits) === ipv6Number(base) >> BigInt(128 - bits))
}

function publicURL(value) {
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only public HTTP(S) URLs are supported')
  if (url.username || url.password) throw new Error('URL credentials are not permitted')
  if (url.port) throw new Error('Nonstandard URL ports are not permitted')
  const hostname = url.hostname.replace(/^\[|\]$/g, '')
  if (!hostname || hostname.endsWith('.') || hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local')) throw new Error('Local or ambiguous hostnames are not permitted')
  if (isIP(hostname) && !isPublicAddress(hostname)) throw new Error('Private, local, or reserved addresses are not permitted')
  url.hash = ''
  return url
}

function isLocalInterface(address) {
  const key = value => isIP(value) === 6 ? ipv6Number(value)?.toString() : value
  return Object.values(networkInterfaces()).flat().some(entry => entry && key(entry.address) === key(address))
}

function abortable(promise, signal) {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    Promise.resolve(promise).then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

/** The sole production transport. DNS is never resolved again by the socket. */
function pinnedRequest({ url, address, family, signal, headers }) {
  return new Promise((resolve, reject) => {
    const hostname = url.hostname.replace(/^\[|\]$/g, '')
    const request = (url.protocol === 'https:' ? https : http).request(url, {
      method: 'GET', agent: false, autoSelectFamily: false, family, signal, headers,
      lookup: (_hostname, options, callback) => {
        if (_hostname !== hostname) return callback(new Error('Unexpected DNS lookup hostname'))
        if (options?.all) callback(null, [{ address, family }])
        else callback(null, address, family)
      },
    }, response => resolve({
      statusCode: response.statusCode, headers: response.headers, body: response,
      close: () => { response.destroy(); request.destroy() },
    }))
    request.on('error', reject)
    request.end()
  })
}

function context(options, target) {
  const timeoutMs = bounded(options.timeoutMs, 60_000, 120_000, 'timeoutMs')
  const signal = options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs)
  if (options.transport !== undefined && typeof options.transport !== 'function') throw new Error('transport is an internal function-only test seam')
  if (options.resolver !== undefined && typeof options.resolver !== 'function') throw new Error('resolver is an internal function-only test seam')
  return {
    options, signal, transport: options.transport ?? pinnedRequest,
    resolver: options.resolver ?? (hostname => lookup(hostname, { all: true, verbatim: true })),
    maxBytes: bounded(options.maxBytes, PDF_LIMIT, PDF_LIMIT, 'maxBytes'),
    maxCandidates: bounded(options.maxCandidates, 8, 8, 'maxCandidates'),
    requests: 0, warnings: [], provenance: { target, fetched_at: new Date().toISOString(), requests: [] },
  }
}

function errorText(error) { return String(error?.message ?? error).slice(0, 500) }

function warn(ctx, error) {
  ctx.options.signal?.throwIfAborted()
  ctx.warnings.push(errorText(error))
}

/** Resolve proxy Fake-IP only for known metadata hosts, never arbitrary download hosts. */
export async function resolveMetadataFakeIP(hostname, answers, signal) {
  if (!PUBLIC_METADATA_HOSTS.has(hostname) || !answers?.length ||
      !answers.every(answer => isIP(answer.address) === 4 && v4In(answer.address, '198.18.0.0', 15))) return null
  const dnsSignal = AbortSignal.any([signal, AbortSignal.timeout(6000)])
  const dns = await pinnedRequest({
    url: new URL(`https://1.1.1.1/dns-query?name=${encodeURIComponent(hostname)}&type=A`),
    address: '1.1.1.1', family: 4, signal: dnsSignal, headers: { Accept: 'application/dns-json' },
  })
  try {
    if (dns.statusCode !== 200) throw Error('公开题录 DNS 查询失败')
    const data = JSON.parse(await readText({ ...dns, signal: dnsSignal }, 16384))
    return (data.Answer || []).filter(row => row.type === 1).map(row => ({ address: row.data, family: 4 }))
  } finally { dns.close() }
}

async function requestPublic(value, ctx, kind, timeoutMs, { allowNotFound = false, followRedirects = true } = {}) {
  let url = publicURL(value)
  const signal = timeoutMs ? AbortSignal.any([ctx.signal, AbortSignal.timeout(timeoutMs)]) : ctx.signal
  for (let redirects = 0; redirects <= 5; redirects++) {
    signal.throwIfAborted()
    if (++ctx.requests > 16) throw new Error('Public request limit reached')
    const record = { url: url.href, kind }
    ctx.provenance.requests.push(record)
    let response
    try {
      const hostname = url.hostname.replace(/^\[|\]$/g, '')
      let answers = isIP(hostname) ? [{ address: hostname, family: isIP(hostname) }] : await abortable(ctx.resolver(hostname), signal)
      const publicAnswers = !ctx.options.resolver && await resolveMetadataFakeIP(hostname, answers, signal)
      if (publicAnswers) { answers = publicAnswers; record.dns_provider = 'Cloudflare DoH' }
      if (!Array.isArray(answers) || !answers.length || answers.some(answer => !isPublicAddress(answer.address) || isLocalInterface(answer.address) || isIP(answer.address) !== answer.family)) throw new Error('DNS resolved to a private, local, reserved, or invalid address')
      const { address, family } = answers.find(answer => answer.family === 4) ?? answers[0]
      const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(15_000)])
      response = await abortable(ctx.transport({ url, address, family, signal: requestSignal, headers: {
        'User-Agent': USER_AGENT, Accept: kind === 'metadata' ? 'application/json, application/atom+xml, application/xml;q=0.9' : kind === 'landing-metadata' ? 'text/html, application/xhtml+xml;q=0.9' : 'application/pdf, text/html;q=0.9, */*;q=0.1',
        'Accept-Encoding': 'identity',
      } }), requestSignal)
      record.status = response.statusCode
      if ([301, 302, 303, 307, 308].includes(response.statusCode)) {
        if (!followRedirects) throw new Error('Public source redirected the request')
        const location = response.headers.location
        response.close?.()
        if (typeof location !== 'string') throw new Error('Redirect response omitted a Location URL')
        if (redirects === 5) throw new Error('Redirect limit reached')
        url = publicURL(new URL(location, url).href)
        continue
      }
      if (response.statusCode === 404 && allowNotFound) { response.close?.(); return null }
      if (response.statusCode !== 200) throw new Error(`Public source returned HTTP ${response.statusCode}; login, payment, and retry bypasses are not attempted`)
      if (response.headers['content-encoding'] && response.headers['content-encoding'] !== 'identity') throw new Error('Compressed response was not accepted; the source ignored identity encoding')
      return { ...response, close: response.close?.bind(response), url: url.href, signal: requestSignal }
    } catch (error) {
      response?.close?.()
      record.error = errorText(error)
      throw error
    }
  }
}

async function readText(response, limit = TEXT_LIMIT, metadataOnly = false) {
  if (metadataOnly && /application\/pdf/i.test(response.headers['content-type'] ?? '')) {
    response.close?.()
    throw Object.assign(new Error('Metadata refresh does not download PDFs; provide a DOI or article landing URL'), { code:'PUBLIC_PDF_URL' })
  }
  const length = Number(response.headers['content-length'])
  if (Number.isFinite(length) && length > limit) { response.close?.(); throw new Error('Metadata or landing page exceeds 2 MiB limit') }
  const chunks = []
  let size = 0
  let signatureChecked = false
  try {
    const iterator = response.body[Symbol.asyncIterator]()
    while (true) {
      const next = await abortable(iterator.next(), response.signal)
      if (next.done) break
      const chunk = next.value
      size += chunk.length
      if (size > limit) throw new Error('Metadata or landing page exceeds 2 MiB limit')
      chunks.push(Buffer.from(chunk))
      if (metadataOnly && !signatureChecked && size >= 5) {
        signatureChecked = true
        if (Buffer.concat(chunks, size).subarray(0, 5).toString('ascii') === '%PDF-') throw Object.assign(new Error('Metadata refresh received a PDF; stopped after its signature'), { code:'PUBLIC_PDF_URL' })
      }
    }
    return Buffer.concat(chunks, size).toString('utf8')
  } finally { response.close?.() }
}

const decode = text => String(text ?? '').replace(/&(?:amp|quot|apos|lt|gt|#\d+|#x[0-9a-f]+);/gi, entity => {
  const named = { '&amp;': '&', '&quot;': '"', '&apos;': "'", '&lt;': '<', '&gt;': '>' }
  if (named[entity.toLowerCase()]) return named[entity.toLowerCase()]
  const hex = entity[2].toLowerCase() === 'x'
  const code = parseInt(entity.slice(hex ? 3 : 2, -1), hex ? 16 : 10)
  return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : ''
})
const clean = text => decode(String(text ?? '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim()
const first = value => Array.isArray(value) ? value[0] : value

// Partial dates preserve source precision; never synthesize January 1 or accept
// Date.parse rollover. Crossref created/deposited are registry dates, not history:
// https://github.com/CrossRef/rest-api-doc/blob/master/api_format.md
function partialDate(value) {
  const raw = Array.isArray(value?.['date-parts']?.[0]) ? value['date-parts'][0] : value
  const parts = Array.isArray(raw) ? raw : typeof raw === 'string' && /^\d{4}(?:[-/]\d{1,2}){0,2}$/.test(raw.trim()) ? raw.trim().split(/[-/]/).map(Number) : []
  if (!parts.length || parts.length > 3 || parts.some(part => !Number.isInteger(part))) return undefined
  const [year, month, day] = parts
  if (year < 1 || year > 9999 || month !== undefined && (month < 1 || month > 12)) return undefined
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  if (day !== undefined && (day < 1 || day > [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1])) return undefined
  return parts.map((part, index) => String(part).padStart(index ? 2 : 4, '0')).join('-')
}

function affiliations(value, warnings = []) {
  if (!Array.isArray(value)) return []
  const names = value.map(entry => clean(typeof entry === 'string' ? entry : entry?.name)).filter(Boolean)
  const valid = [...new Set(names.filter(name => name.length <= 500))]
  if (names.some(name => name.length > 500) || valid.length > 30) warnings.push('Some affiliations exceed the 30-institution / 500-character limits and were omitted; review the source metadata')
  return valid.slice(0, 30).map(name => ({ name }))
}

function sourceDates(entries) {
  return Object.fromEntries(entries.flatMap(([key, value]) => {
    const date = partialDate(value)
    return date ? [[key, date]] : []
  }))
}

export function normalizeDOI(value) {
  let doi = String(value).trim().replace(/^doi:\s*/i, '')
  if (/^https?:\/\/(?:dx\.)?doi\.org\//i.test(doi)) doi = decodeURIComponent(new URL(doi).pathname.slice(1))
  if (doi.length > 512 || !DOI.test(doi)) throw new Error('Invalid DOI')
  return doi
}

/** Fetch only an inbound citation count for the exact registered DOI. */
export async function lookupCitationCount(value, options = {}) {
  const doi = normalizeDOI(value).toLowerCase()
  const ctx = context({ ...options, timeoutMs: 10000 }, doi)
  const openalex = `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(doi)}?select=id,doi,cited_by_count`
  const crossref = `https://api.crossref.org/works/${encodeURIComponent(doi)}`
  let unavailable = false
  for (const [source, url] of [['OpenAlex', openalex], ['Crossref', crossref]]) {
    try {
      const response = await requestPublic(url, ctx, 'metadata', 5000, { allowNotFound: true, followRedirects: false })
      if (!response) continue
      const payload = JSON.parse(await readText(response, TEXT_LIMIT, true))
      const work = source === 'OpenAlex' ? payload : payload.message
      const returned = work?.doi ?? work?.DOI
      const count = source === 'OpenAlex' ? work?.cited_by_count : work?.['is-referenced-by-count']
      if (typeof returned !== 'string' || normalizeDOI(returned).toLowerCase() !== doi ||
          !Number.isSafeInteger(count) || count < 0) continue
      const workId = /^https:\/\/openalex\.org\/(W\d{1,20})$/.exec(work.id)?.[0]
      return { doi, status: 'found', count, source, url: source === 'OpenAlex' ? workId || openalex : crossref,
        fetched_at: ctx.provenance.fetched_at }
    } catch {
      options.signal?.throwIfAborted()
      unavailable = true
    }
  }
  return { doi, status: unavailable ? 'unavailable' : 'not_found', fetched_at: ctx.provenance.fetched_at }
}

export function publicORCID(value) {
  const id = typeof value === 'string' ? value.trim().replace(/^https?:\/\/orcid\.org\//i, '').toUpperCase() : ''
  if (!/^\d{4}-\d{4}-\d{4}-\d{3}[0-9X]$/.test(id)) return null
  const digits = id.replaceAll('-', '')
  const total = [...digits.slice(0, 15)].reduce((sum, digit) => (sum + Number(digit)) * 2, 0)
  const check = (12 - total % 11) % 11
  return digits[15] === (check === 10 ? 'X' : String(check)) ? id : null
}

/** Public registry data only, queried by a previously matched identifier. */
export async function readAuthorEmployments(value, options = {}) {
  const id = publicORCID(value)
  if (!id) throw new Error('Invalid ORCID')
  const url = `https://pub.orcid.org/v3.0/${id}/employments`
  const ctx = context({ ...options, timeoutMs: 6500 }, id)
  const record = `https://orcid.org/${id}`
  try {
    const response = await requestPublic(url, ctx, 'metadata', undefined, { allowNotFound: true, followRedirects: false })
    const result = response ? JSON.parse(await readText(response, 256 * 1024)) : { 'affiliation-group': [] }
    if (!Array.isArray(result?.['affiliation-group'])) throw new Error('Unexpected ORCID employment record')
    const groups = result['affiliation-group']
    const cleanDate = date => {
      const parts = ['year', 'month', 'day'].map(key => date?.[key]?.value)
      return /^\d{4}$/.test(parts[0] || '') && (parts[1] || !parts[2])
        ? partialDate(parts.filter(Boolean).join('-')) || null : null
    }
    const records = groups.slice(0, 12).flatMap(group => (Array.isArray(group?.summaries) ? group.summaries.slice(0, 4) : [])
      .flatMap(summary => {
        const row = summary?.['employment-summary']
        const organization = clean(row?.organization?.name).slice(0, 240)
        if (!organization || row.visibility && row.visibility !== 'PUBLIC') return []
        return [{ organization, department: clean(row['department-name']).slice(0, 240) || null,
          role: clean(row['role-title']).slice(0, 160) || null, start_date: cleanDate(row['start-date']),
          end_date: cleanDate(row['end-date']), asserted_by: clean(row.source?.['source-name']?.value).slice(0, 160) || null }]
      })).slice(0, 12)
    return { source: 'ORCID', url: record, status: records.length ? 'found' : 'empty', records }
  } catch {
    options.signal?.throwIfAborted()
    return { source: 'ORCID', url: record, status: 'unavailable', records: [] }
  }
}

const conferenceEdition = /\b([A-Z][A-Z0-9-]{1,20})\s+((?:19|20)\d{2})\b/
function conferenceLabel(value) {
  const name = clean(value)
  const short = conferenceEdition.exec(name)
  return short ? `${short[1]} ${short[2]}` : name
}

function crossrefCSL(item, doi, ctx) {
  if (item.DOI && String(item.DOI).toLowerCase() !== doi.toLowerCase()) throw new Error('Crossref returned metadata for a different DOI')
  const type = { 'journal-article': 'article-journal', 'proceedings-article': 'paper-conference', 'book-chapter': 'chapter', book: 'book', 'edited-book': 'book', report: 'report', dissertation: 'thesis', dataset: 'dataset' }[item.type] ?? 'article'
  const csl = { id: doi, type, DOI: doi, title: clean(first(item.title)), URL: item.URL || `https://doi.org/${doi}` }
  if(item.type==='posted-content'&&item.subtype==='preprint')csl.genre='Preprint'
  for (const role of ['author','editor']) if (Array.isArray(item[role])) csl[role] = item[role].slice(0, 100).filter(person => person && typeof person === 'object').map(person => {
    const author = person.family ? { family: clean(person.family), ...(person.given ? { given: clean(person.given) } : {}) } : { literal: clean(person.name || person.given) }
    const affiliation = affiliations(person.affiliation, ctx.warnings)
    if (affiliation.length) author.affiliation = affiliation
    const orcid = publicORCID(person.ORCID)
    if (orcid && role === 'author') author.ORCID = orcid
    return author
  }).filter(person => person.family || person.literal)
  for (const [key, value] of Object.entries({ 'container-title': first(item['container-title']), volume: item.volume, issue: item.issue, page: item.page, number: item['article-number'], publisher: item.publisher, abstract: item.abstract })) if (value) csl[key] = clean(value)
  const containers = Array.isArray(item['container-title']) ? item['container-title'].slice(0, 5).map(clean) : []
  const series = containers[0]
  // Springer deposits proceedings articles as book chapters and often lists
  // the series before the actual volume. A bare series name proves no venue.
  const proceedings = ['Lecture Notes in Computer Science', 'Lecture Notes in Artificial Intelligence', 'Communications in Computer and Information Science'].includes(series)
    ? containers.slice(1).find(name => /\b(?:conference|symposium|workshop|congress)\b/i.test(name) || conferenceEdition.test(name))
    : undefined
  const event = clean(item.event?.name)
  if (type === 'paper-conference' || type === 'chapter' && (event || proceedings)) {
    csl.type = 'paper-conference'
    if (event || proceedings) csl['event-title'] = conferenceLabel(event || proceedings)
    if (proceedings) {
      csl['container-title'] = proceedings
      csl['collection-title'] = series
    }
    const eventYear = partialDate(item.event?.start)?.slice(0, 4)
    if (eventYear) csl.event_year = Number(eventYear)
  }
  const relations = item.relation || {}
  csl.publication_links = ['is-preprint-of', 'has-preprint', 'is-version-of', 'has-version'].flatMap(key =>
    (Array.isArray(relations[key]) ? relations[key].slice(0, 4) : []).filter(link => link?.['id-type'] === 'doi').map(link => link.id)).slice(0, 4)
  const dates = sourceDates([['published', item.published], ['online', item['published-online']], ['print', item['published-print']], ['accepted', item.accepted]])
  if (Object.keys(dates).length) csl.publication_dates = dates
  const issued = [item.published, item['published-print'], item['published-online'], item.issued].map(partialDate).find(Boolean)
  if (issued) csl.issued = { 'date-parts': [issued.split('-').map(Number)] }
  for (const key of ['ISSN', 'ISBN']) if (Array.isArray(item[key])) csl[key] = item[key].filter(value => typeof value === 'string').slice(0, 20).map(clean)
  return csl
}

async function doiMetadata(doi, ctx) {
  const response = await requestPublic(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, ctx, 'metadata')
  const data = JSON.parse(await readText(response))
  if (!data.message || typeof data.message !== 'object') throw new Error('Crossref response has no work metadata')
  if (typeof data.message.DOI !== 'string' || !data.message.DOI.trim()) throw new Error('Crossref response has no DOI')
  const metadata = crossrefCSL(data.message, doi, ctx)
  const links = Array.isArray(data.message.link) ? data.message.link : []
  const candidates = links.filter(link => link?.['content-type'] === 'application/pdf' || /\.pdf(?:$|[?#])/i.test(link?.URL ?? '')).map(link => link.URL).filter(value => typeof value === 'string').slice(0, 3)
  if (data.message.resource?.primary?.URL) candidates.push(data.message.resource.primary.URL)
  if (data.message.URL) candidates.push(data.message.URL)
  candidates.push(`https://doi.org/${doi}`)
  const landingCandidates = [data.message.resource?.primary?.URL, data.message.URL, `https://doi.org/${doi}`].filter(value => typeof value === 'string')
  return { metadata, candidates, landingCandidates }
}

const dataciteTypes = {
  JournalArticle:'article-journal', ConferencePaper:'paper-conference', Book:'book', BookChapter:'chapter',
  Dissertation:'thesis', Report:'report', Preprint:'article', Text:'article', DataPaper:'article-journal', Dataset:'dataset',
}
function dataciteCSL(record) {
  const a = record?.attributes, kind = a?.types?.resourceTypeGeneral
  if (!Object.hasOwn(dataciteTypes, kind)) return undefined
  const doi = normalizeDOI(a.doi), title = clean(a.titles?.[0]?.title)
  if (!title) return undefined
  const metadata = { type:dataciteTypes[kind], DOI:doi, title, URL:`https://doi.org/${doi}` }
  if(kind==='Preprint')metadata.genre='Preprint'
  if(kind==='Dataset'&&a.version)metadata.version=clean(a.version)
  const abstracts=(Array.isArray(a.descriptions)?a.descriptions:[]).filter(value=>value?.descriptionType==='Abstract'&&typeof value.description==='string').slice(0,2)
  if(abstracts.length===1)metadata.abstract=clean(abstracts[0].description)
  const authors = Array.isArray(a.creators) ? a.creators.slice(0, 100).filter(Boolean).map(person => {
    const author = person.familyName && person.nameType !== 'Organizational'
      ? { family:clean(person.familyName), ...(person.givenName ? { given:clean(person.givenName) } : {}) }
      : { literal:clean(person.name) }
    const identifiers = Array.isArray(person.nameIdentifiers) ? person.nameIdentifiers : []
    const orcids = new Set(identifiers.slice(0, 8).filter(entry => entry?.nameIdentifierScheme === 'ORCID')
      .map(entry => publicORCID(entry.nameIdentifier)).filter(Boolean))
    if (orcids.size === 1 && person.nameType !== 'Organizational') author.ORCID = [...orcids][0]
    const affiliation = affiliations(person.affiliation)
    if (affiliation.length) author.affiliation = affiliation
    return author
  }).filter(person => person.family || person.literal) : []
  if (authors.length) metadata.author = authors
  const year = Number(a.publicationYear)
  if (Number.isInteger(year) && year > 0 && year < 10000) metadata.issued = { 'date-parts':[[year]] }
  const parents = Array.isArray(a.relatedItems) ? a.relatedItems.filter(item => item?.relationType === 'IsPublishedIn') : []
  const parent = parents.length === 1 ? parents[0] : undefined
  const first = clean(parent?.firstPage), last = clean(parent?.lastPage)
  const publisher = parent?.publisher || (typeof a.publisher === 'string' ? a.publisher : a.publisher?.name)
  for (const [key,value] of Object.entries({ 'container-title':parent?.titles?.[0]?.title, publisher, volume:parent?.volume,
    issue:parent?.issue, page:first && last && first !== last ? `${first}-${last}` : first,
    number:parent?.numberType === 'Article' ? parent.number : undefined })) {
    if (value) metadata[key] = clean(value)
  }
  return metadata
}

function exactTitleRecords(rows, expected, titleOf, doiOf, limit = 5) {
  const matches = new Map()
  if (Array.isArray(rows)) for (const row of rows.slice(0, limit)) {
    if (identityText(titleOf(row)) !== expected) continue
    try { matches.set(normalizeDOI(doiOf(row)).toLowerCase(), row) } catch { /* Invalid identifiers are not candidates. */ }
  }
  return [...matches.values()]
}

/** 用户明确补全当前条目时，按题名检索公开题录；不发送 PDF 文本。 */
export async function resolveTitleMetadata(title, options = {}) {
  if(typeof title!=='string'||title.trim().length<8||title.length>1000)throw new Error('题名过短或过长，请先核对文献标题。')
  const ctx=context(options,title), expected=identityText(title);
  let metadata;
  try {
    const response=await requestPublic(`https://api.crossref.org/works?query.title=${encodeURIComponent(title)}&rows=5`,ctx,'metadata',11000);
    const data=JSON.parse(await readText(response));
    const matches=exactTitleRecords(data.message?.items,expected,item=>first(item?.title),item=>item?.DOI)
      .filter(item=>(!options.publishedOnly || item.type !== 'posted-content')&&(!options.doiType ||
        item.type===({'article-journal':'journal-article','paper-conference':'proceedings-article',preprint:'posted-content',dataset:'dataset'}[options.doiType])&&
        (options.doiType!=='preprint'||item.subtype==='preprint')));
    if(matches.length===1){
      metadata=crossrefCSL(matches[0],normalizeDOI(matches[0].DOI),ctx);
      if(matches[0].type==='posted-content')ctx.warnings.push('找到同题名的预印本或早期稿 DOI，请核对引用版本。');
    }
    else if(matches.length>1)ctx.warnings.push('题名对应多个 DOI，请指定 DOI 后再补全。');
    if(matches.length>1)return {metadata,ambiguous:true,provenance:ctx.provenance,warnings:ctx.warnings};
  }catch(error){warn(ctx,error)}
  if (!metadata && !options.crossrefOnly) try {
    // Phrase search supplies candidates. Accept only an exact title and a DOI
    // registered for the requested version of the work.
    const escaped = title.replace(/["\\]/g, ' ')
    const response = await requestPublic(`https://api.datacite.org/dois?query=${encodeURIComponent(`titles.title:"${escaped}"`)}&page%5Bsize%5D=5`,ctx,'metadata',8000)
    const data = JSON.parse(await readText(response))
    const matches = exactTitleRecords(data.data,expected,row=>row?.attributes?.titles?.[0]?.title,row=>row?.attributes?.doi)
      .filter(row=>(!options.publishedOnly || !['Preprint','Text'].includes(row.attributes.types?.resourceTypeGeneral))&&
        (!options.doiType || row.attributes.types?.resourceTypeGeneral===({'article-journal':'JournalArticle','paper-conference':'ConferencePaper',preprint:'Preprint',dataset:'Dataset'}[options.doiType])&&
          (options.doiType!=='dataset'||!row.attributes.version&&!row.attributes.relatedIdentifiers?.some(link=>link.relationType==='IsVersionOf'))))
      .map(dataciteCSL).filter(Boolean)
    if (matches.length > 1) {
      ctx.warnings.push('DataCite 找到多个同题名 DOI，请提供该出版版本的 DOI。')
      return { metadata, ambiguous:true, provenance:ctx.provenance, warnings:ctx.warnings }
    }
    metadata = matches[0]
    if (metadata?.type === 'article' && /^10\.48550\/arxiv\./i.test(metadata.DOI)) ctx.warnings.push('找到同题名的 arXiv 预印本 DOI，请核对引用版本。')
  } catch(error) { warn(ctx,error) }
  if(!metadata&&!options.crossrefOnly&&!options.publishedOnly&&!options.doiType)try{
    const response=await requestPublic(`https://export.arxiv.org/api/query?search_query=${encodeURIComponent('ti:"'+title.replace(/"/g,'')+'"')}&max_results=5`,ctx,'metadata');
    const xml=await readText(response);if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw new Error('Unexpected XML document entities');
    const matches=[...xml.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi)].map(match=>match[1]).filter(entry=>identityText(entry.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]||'')===expected);
    if(matches.length===1){const id=arxivID(clean(matches[0].match(/<id[^>]*>([\s\S]*?)<\/id>/i)?.[1]));if(id)metadata=await arxivMetadata(id,ctx);}
    else if(matches.length>1)ctx.warnings.push('arXiv 返回多个同题名条目，请指定论文链接。');
  }catch(error){warn(ctx,error)}
  return {metadata,provenance:ctx.provenance,warnings:ctx.warnings};
}

/** Resolve a recognized DOI for local-PDF enrichment; does not download a PDF. */
export async function resolveDOIMetadata(value, options = {}) {
  const doi = normalizeDOI(value)
  const ctx = context(options, doi)
  let result = { candidates: [`https://doi.org/${doi}`] }
  try {
    if(options.doiType==='preprint'&&/^10\.48550\/arxiv\./i.test(doi)){
      const response=await requestPublic(`https://api.datacite.org/dois/${encodeURIComponent(doi)}`,ctx,'metadata');
      const metadata=dataciteCSL(JSON.parse(await readText(response)).data);
      if(metadata?.DOI.toLowerCase()!==doi.toLowerCase())throw Error('DataCite returned no metadata for the requested DOI');
      result={metadata};
    }else result=await doiMetadata(doi,ctx);
  } catch (error) { warn(ctx, error) }
  return { ...result, provenance: ctx.provenance, warnings: ctx.warnings }
}

function datasetAccess(rights) {
  const codes = rights.map(right => String(right?.rightsUri || '').split(/[\/#]/).filter(Boolean).at(-1)?.toLowerCase())
  // COAR Access Rights 1.1 and equivalent EPrints terms.
  if (codes.some(code => ['c_16ec', 'c_f1cf', 'c_14cb', 'restrictedaccess', 'closedaccess', 'embargoedaccess'].includes(code))) return 'restricted'
  return codes.some(code => ['c_abf2', 'openaccess'].includes(code)) ? 'accessible' : 'unknown'
}

function repositoryDataset(html) {
  const found = []
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (attrs(match[1]).type?.toLowerCase() !== 'application/ld+json') continue
    let item
    try { item = JSON.parse(match[2]) } catch { continue }
    const top = Array.isArray(item) ? item : Array.isArray(item?.['@graph']) ? item['@graph'] : [item]
    for (const record of top) {
      if (![record?.['@type']].flat().some(type => ['Dataset', 'https://schema.org/Dataset', 'http://schema.org/Dataset'].includes(type))) continue
      const title = clean(record.name || record.headline)
      if (!title) continue
      const version = clean(record.version)
      const people = record.creator ?? record.author
      const author = (Array.isArray(people) ? people : people ? [people] : []).slice(0, 100).flatMap(person => {
        if (typeof person === 'string') return clean(person) ? [{ literal: clean(person) }] : []
        if (!person || typeof person !== 'object') return []
        const family = clean(person.familyName), given = clean(person.givenName), name = clean(person.name)
        if (name) return [{ literal: name }]
        return family || given ? [{ ...(family ? { family } : {}), ...(given ? { given } : {}) }] : []
      })
      const publisher = typeof record.publisher === 'string' ? clean(record.publisher) : clean(record.publisher?.name)
      const date = partialDate(record.datePublished)
      let DOI
      for (const value of [record.doi, record.identifier, record['@id'], record.url]) {
        for (const candidate of Array.isArray(value) ? value : [value]) {
          const raw = candidate && typeof candidate === 'object' ? candidate.value || candidate['@id'] || candidate.identifier : candidate
          if (typeof raw !== 'string') continue
          try { DOI = normalizeDOI(raw); if (DOI) break } catch { /* Not a DOI. */ }
        }
        if (DOI) break
      }
      found.push({
        title, version, access: record.isAccessibleForFree === true ? 'accessible' : record.isAccessibleForFree === false ? 'restricted' : 'unknown',
        ...(author.length ? { author } : {}), ...(publisher ? { publisher } : {}),
        ...(date ? { issued: date } : {}), ...(DOI ? { DOI } : {}),
      })
    }
  }
  return found.length === 1 ? found[0] : undefined
}

/** Verify one explicitly cited dataset identifier without downloading data. */
export async function verifyDatasetSource(identifier, options = {}) {
  let doi
  try { doi = normalizeDOI(identifier) } catch {}
  let url
  try { url = doi ? `https://doi.org/${doi}` : publicURL(identifier).href }
  catch { return { status: 'unverified', access: 'unknown' } }
  const ctx = context(options, url)
  if (doi) {
    try {
      const response = await requestPublic(`https://api.datacite.org/dois/${encodeURIComponent(doi)}`, ctx, 'metadata', 7000)
      const record = JSON.parse(await readText(response, 256 * 1024)).data
      const metadata = dataciteCSL(record)
      if (metadata?.type === 'dataset' && metadata.DOI.toLowerCase() === doi.toLowerCase()) {
        const rights = Array.isArray(record.attributes.rightsList) ? record.attributes.rightsList.slice(0, 20) : []
        return { url, status: 'verified', access: datasetAccess(rights), doi: metadata.DOI, version: metadata.version || '', title: metadata.title }
      }
    } catch { options.signal?.throwIfAborted() }
    try {
      const response = await requestPublic(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, ctx, 'metadata', 7000)
      const work = JSON.parse(await readText(response, 256 * 1024)).message
      if (work?.type === 'dataset' && typeof work.DOI === 'string' && work.DOI.toLowerCase() === doi.toLowerCase() && clean(first(work.title)))
        return { url, status: 'verified', access: 'unknown', doi: work.DOI, title: clean(first(work.title)) }
    } catch { options.signal?.throwIfAborted() }
    const answered = ctx.provenance.requests.some(item => [200, 404].includes(item.status))
    return { url, status: answered ? 'unverified' : 'unreachable', access: 'unknown' }
  }
  try {
    const response = await requestPublic(url, ctx, 'landing-metadata', 7000)
    let metadata
    if (/\b(?:html|xhtml)\b/i.test(response.headers['content-type'] || '')) {
      try { metadata = repositoryDataset(await readText(response, 256 * 1024, true)) }
      catch { options.signal?.throwIfAborted() }
    } else response.close?.()
    return metadata ? { ...metadata, url, status: 'verified' } : { url, status: 'reachable', access: 'unknown' }
  } catch {
    options.signal?.throwIfAborted()
    const status = ctx.provenance.requests.at(-1)?.status
    return { url, status: status === 401 || status === 403 ? 'restricted' : 'unreachable',
      access: status === 401 || status === 403 ? 'restricted' : 'unknown' }
  }
}

function attrs(tag) {
  const result = {}
  for (const match of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) result[match[1].toLowerCase()] = decode(match[2] ?? match[3] ?? match[4])
  return result
}

function documentTitle(html) {
  const match = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)
  return match ? clean(match[1]) : undefined
}

function landingMetadata(html, url, ctx) {
  const meta = new Map()
  const citationAuthors = []
  let currentAuthor
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attributes = attrs(match[0])
    const key = (attributes.name ?? attributes.property ?? '').toLowerCase()
    if (key && attributes.content) meta.set(key, [...(meta.get(key) ?? []), attributes.content.slice(0, 20_000)].slice(0, 100))
    // Highwire's institution tag belongs to the immediately preceding author;
    // do not zip a separate institution list to author indices.
    if (key === 'citation_author') {
      const literal = clean(attributes.content)
      currentAuthor = literal && citationAuthors.length < 100 ? { literal } : undefined
      if (currentAuthor) citationAuthors.push(currentAuthor)
    } else if (['citation_author_institution', 'citation_author_affiliation'].includes(key) && currentAuthor) {
      const affiliation = affiliations([...(currentAuthor.affiliation ?? []), { name: attributes.content }], ctx.warnings)
      if (affiliation.length) currentAuthor.affiliation = affiliation
    }
  }
  const get = key => first(meta.get(key))
  const conference = get('citation_conference_title'), journal = get('citation_journal_title');
  const academic = [...meta.keys()].some(key => key.startsWith('citation_')) || Boolean(conference || journal);
  const metadata = { type: conference ? 'paper-conference' : journal ? 'article-journal' : 'article', URL: url }
  if (conference) metadata['event-title'] = conferenceLabel(conference)
  const title = get('citation_title') ?? get('dc.title') ?? get('og:title') ?? get('twitter:title') ?? documentTitle(html)
  if (title) metadata.title = clean(title)
  const abstract=get('citation_abstract')??get('dc.description.abstract')
  if(abstract)metadata.abstract=clean(abstract)
  const authors = meta.get('dc.creator')
  if (citationAuthors.length) metadata.author = citationAuthors
  else if (authors) metadata.author = authors.map(name => ({ literal: clean(name) })).filter(person => person.literal)
  const doi = get('citation_doi') ?? get('dc.identifier')
  if (doi) { try { metadata.DOI = normalizeDOI(doi) } catch {} }
  const dates = sourceDates([
    ['published', get('citation_publication_date') ?? get('citation_date')],
    ['online', get('citation_online_date') ?? get('citation_publication_date_online')],
    ['print', get('citation_print_date') ?? get('citation_publication_date_print')],
    ['received', get('citation_date_received') ?? get('citation_received_date') ?? get('dc.date.received')],
    ['accepted', get('citation_date_accepted') ?? get('citation_accepted_date') ?? get('dc.date.accepted')],
  ])
  if (Object.keys(dates).length) metadata.publication_dates = dates
  const date = dates.published ?? dates.print ?? dates.online ?? partialDate(get('dc.date'))
  if (date) metadata.issued = { 'date-parts': [date.split('-').map(Number)] }
  const firstPage = get('citation_firstpage'), lastPage = get('citation_lastpage');
  const pages = firstPage && lastPage && firstPage !== lastPage ? `${firstPage}-${lastPage}` : firstPage;
  for (const [key, value] of [['container-title', conference || journal], ['volume', get('citation_volume')], ['issue', get('citation_issue')], ['page', pages], ['number', get('citation_article_number')], ['publisher', get('citation_publisher')]]) if (value) metadata[key] = clean(value)
  const candidates = [...(meta.get('citation_pdf_url') ?? [])]
  for (const match of html.matchAll(/<(?:link|a)\b[^>]*>/gi)) {
    const attributes = attrs(match[0])
    if (attributes.href && (attributes.type?.toLowerCase() === 'application/pdf' || /\.pdf(?:$|[?#])/i.test(attributes.href))) candidates.push(attributes.href)
    if (candidates.length >= 12) break
  }
  const dataset = repositoryDataset(html)
  if (dataset) {
    metadata.type = 'dataset'
    if (!metadata.title) metadata.title = dataset.title
    if (dataset.version) metadata.version = dataset.version
    if (dataset.DOI) metadata.DOI = dataset.DOI
    if (dataset.author?.length) metadata.author = dataset.author
    if (dataset.publisher) metadata.publisher = dataset.publisher
    if (dataset.issued) metadata.issued = { 'date-parts': [dataset.issued.split('-').map(Number)] }
  }
  return {
    metadata: metadata.title || metadata.DOI ? metadata : undefined,
    candidates: candidates.slice(0, 12).flatMap(candidate => { try { return [new URL(candidate, url).href] } catch { return [] } }),
    webpage: !academic && !dataset,
  }
}

const identityText = value => clean(value).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const authorNames = person => person.literal ? [identityText(person.literal)] : [identityText(`${person.given ?? ''} ${person.family ?? ''}`), identityText(`${person.family ?? ''} ${person.given ?? ''}`)]

function mergeMetadata(primary, supplement, ctx) {
  if (!primary) return supplement
  if (!supplement) return primary
  const bothDOI = primary.DOI && supplement.DOI
  if (bothDOI && primary.DOI.toLowerCase() !== supplement.DOI.toLowerCase()) throw new Error('Landing page identifies a different DOI; its metadata and PDF links were not used')
  const title = identityText(primary.title)
  if (!bothDOI && !(title.length >= 8 && title === identityText(supplement.title))) {
    ctx.warnings.push('Supplementary landing metadata has no matching DOI or exact title; it was not merged')
    return primary
  }
  const metadata = { ...supplement, ...primary }
  if (bothDOI && primary.type === 'chapter' && supplement.type === 'paper-conference' && supplement['container-title']) {
    metadata.type = supplement.type
    metadata['container-title'] = supplement['container-title']
  }
  const dates = { ...supplement.publication_dates, ...primary.publication_dates }
  if (Object.keys(dates).length) metadata.publication_dates = dates
  if (primary.author?.length && supplement.author?.length) {
    metadata.author = primary.author.map(person => {
      if (person.affiliation?.length) return person
      const names = authorNames(person)
      const matches = supplement.author.filter(candidate => authorNames(candidate).some(name => name && names.includes(name)))
      return matches.length === 1 && matches[0].affiliation?.length ? { ...person, affiliation: matches[0].affiliation } : person
    })
  } else if (!primary.author?.length && supplement.author?.length) metadata.author = supplement.author
  return metadata
}

export function arxivID(value) {
  if (typeof value !== 'string') return null
  let id = value.trim()
  if (/^arxiv:/i.test(id)) {
    id = id.replace(/^arxiv:\s*/i, '')
    return ARXIV_ID.test(id) ? id : null
  }
  // Match the raw authority/path before URL normalization: no credentials, ports,
  // escaped hostnames, backslashes or dot segments may turn into a trusted URL.
  const link = id.match(/^(?:https?:\/\/)?((?:www\.|export\.)?arxiv\.org)(\/[^?#]*)(?:[?#].*)?$/i)
  if (link) {
    if (/[\s\\\u0000-\u001f\u007f]/.test(id)) return null
    const path = link[2].match(/^\/(?:abs|pdf|html)\/(.+?)(?:\.pdf)?\/?$/)
    if (!path) return null
    id = path[1]
  }
  return ARXIV_ID.test(id) ? id : null
}

async function arxivMetadata(id, ctx) {
  const response = await requestPublic(`https://export.arxiv.org/api/query?id_list=${encodeURIComponent(id)}`, ctx, 'metadata')
  const xml = await readText(response)
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('Unexpected XML document entities')
  const entry = xml.match(/<entry\b[^>]*>([\s\S]*?)<\/entry>/i)?.[1]
  if (!entry) throw new Error('arXiv API returned no entry')
  const record = arxivEntry(entry, ctx)
  const returned = record?.archive_location
  if (!returned || returned.replace(/v\d+$/, '') !== id.replace(/v\d+$/, '') || /v\d+$/.test(id) && returned !== id) throw new Error('arXiv API returned a different article or version')
  return record
}

function arxivEntry(entry, ctx) {
  const field = tag => clean(entry.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'))?.[1])
  const returnedID = arxivID(field('id'))
  if (!returnedID) return undefined
  const metadata = { id: `arxiv:${returnedID}`, type: 'article', title: field('title'), URL: `https://arxiv.org/abs/${returnedID}`, archive: 'arXiv', archive_location: returnedID }
  metadata.author = [...entry.matchAll(/<author\b[^>]*>([\s\S]*?)<\/author>/gi)].slice(0, 100).map(match => {
    const author = { literal: clean(match[1].match(/<name\b[^>]*>([\s\S]*?)<\/name>/i)?.[1]) }
    const affiliation = affiliations([...match[1].matchAll(/<arxiv:affiliation\b[^>]*>([\s\S]*?)<\/arxiv:affiliation>/gi)].map(value => clean(value[1])), ctx.warnings)
    if (affiliation.length) author.affiliation = affiliation
    return author
  }).filter(person => person.literal)
  const published = field('published')
  const date = /^\d{4}-\d{2}-\d{2}(?:T|$)/.test(published) ? partialDate(published.slice(0, 10)) : undefined
  // arXiv's published means first-version submission, not journal publication.
  // Keep the preprint citation date without inventing editorial-history dates.
  // https://info.arxiv.org/help/api/user-manual.html#3321-title-id-published-and-updated
  if (date) metadata.issued = { 'date-parts': [date.split('-').map(Number)] }
  if (field('summary')) metadata.abstract = field('summary')
  if (field('arxiv:doi')) { try { metadata.DOI = normalizeDOI(field('arxiv:doi')) } catch {} }
  return metadata
}

/** Find version candidates for a title already verified against a public identifier. */
export async function publicationCandidates(anchor, { arxiv, matches, ...options }) {
  const ctx = context({ ...options, timeoutMs: Math.min(options.timeoutMs ?? 9500, 9500) }, anchor.DOI || arxiv)
  const request = async (url, parse) => {
    try {
      const response = await requestPublic(url, ctx, 'metadata', undefined, { allowNotFound: true })
      return response ? parse(await readText(response)) : []
    } catch (error) {
      warn(ctx, error)
      return []
    }
  }
  const phrase = encodeURIComponent(anchor.title)
  const [registry, preprints, reviews] = await Promise.all([
    request(`https://api.crossref.org/works?query.title=${phrase}&rows=8`, text => {
      const expected = identityText(anchor.title)
      return exactTitleRecords(JSON.parse(text).message?.items, expected, row => first(row?.title), row => row?.DOI, 8)
        .map(row => crossrefCSL(row, normalizeDOI(row.DOI), ctx)).filter(matches)
    }),
    arxiv && arxivID(anchor.archive_location)
      ? [anchor]
      : arxiv
        ? arxivMetadata(arxiv, ctx).then(record => matches(record) ? [record] : []).catch(error => (warn(ctx, error), []))
        : request(`https://export.arxiv.org/api/query?search_query=${encodeURIComponent(`ti:"${anchor.title.replace(/"/g, ' ')}"`)}&max_results=6`, text => {
          if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error('Unexpected XML document entities')
          return [...text.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi)].slice(0, 6)
            .map(entry => arxivEntry(entry[1], ctx)).filter(record => record && matches(record))
        }),
    request(`https://api2.openreview.net/notes/search?term=${phrase}&content=title&source=forum&limit=6`, text => {
      const notes = JSON.parse(text).notes
      return Array.isArray(notes) ? notes.slice(0, 6).flatMap(note => {
        const { id, pdate, domain, content } = note || {}
        const venueId = content?.venueid?.value
        const venue = clean(content?.venue?.value)
        const kind = /\/(?:Conference|Workshop)(?:\/[^/]+)?$/i.test(venueId) ? 'conference'
          : (venueId === 'TMLR' || /\/Journal$/i.test(venueId)) ? 'journal' : null
        if (!kind || domain !== venueId || typeof id !== 'string' || id !== note.forum || !/^[A-Za-z0-9_-]{1,80}$/.test(id) ||
            !Number.isSafeInteger(pdate) || pdate <= 0 || pdate > Date.now() || !venue) return []
        const authors = content.authors?.value
        const item = { title: content.title?.value, author: Array.isArray(authors) ? authors.map(name => ({ literal: typeof name === 'string' ? name : name?.fullname })) : [] }
        if (!matches(item)) return []
        const date = new Date(pdate).toISOString().slice(0, 10)
        const label = kind === 'conference' ? conferenceLabel(venue) : venue
        const year = Number(venueId.match(/(?:^|\/)((?:19|20)\d{2})(?:\/|$)/)?.[1] || date.slice(0, 4))
        return [{ kind, status: 'accepted', venue: label, year, date, source: 'OpenReview', url: `https://openreview.net/forum?id=${id}` }]
      }) : []
    }),
  ])
  // Registered preprint/edition links can fill gaps in a title search.
  const linked = new Set()
  for (const record of [anchor, ...registry, ...preprints]) {
    for (const value of [...(record.publication_links || []), ...(record.archive === 'arXiv' ? [record.DOI] : [])]) {
      try { linked.add(normalizeDOI(value).toLowerCase()) } catch { /* Missing or invalid DOI. */ }
    }
  }
  const known = new Set([anchor, ...registry].map(record => record.DOI?.toLowerCase()))
  const related = await Promise.all([...linked].filter(doi => !known.has(doi) && !/^10\.48550\/arxiv\./i.test(doi)).slice(0, 3)
    .map(doi => request(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, text => {
      const row = JSON.parse(text).message
      if (row?.DOI?.toLowerCase() !== doi) return []
      const item = crossrefCSL(row, doi, ctx)
      return matches(item) ? [item] : []
    })))
  options.signal?.throwIfAborted()
  return { registry: [...registry, ...related.flat()], preprints, reviews, warnings: [...new Set(ctx.warnings)] }
}

/** Bounded metadata refresh: no file writes, PDF candidates, model or library access.
 * Caller must validate the returned identity before updating an existing record.
 * JCR is deliberately absent: year/category rankings require a sourced import or
 * manual record, and cannot be derived from Crossref citation counts or an IF.
 */
export async function resolveMetadata(target, options = {}) {
  if (typeof target !== 'string' || !target.trim() || target.length > 4096) throw new Error('Provide a DOI, arXiv ID, or public article landing URL')
  target = target.trim()
  const ctx = context(options, target)
  let metadata, doi, pdfURL = false
  try { doi = normalizeDOI(target) } catch {}
  try {
    if (doi) {
      let candidates = [`https://doi.org/${doi}`]
      try {
        const result = await doiMetadata(doi, ctx)
        metadata = result.metadata
        candidates = result.landingCandidates
      } catch (error) { warn(ctx, error) }
      if (!metadata) try {
        const response = await requestPublic(`https://api.datacite.org/dois/${encodeURIComponent(doi)}`, ctx, 'metadata')
        const record = JSON.parse(await readText(response)).data
        const item = dataciteCSL(record)
        if (!item || item.DOI.toLowerCase() !== doi.toLowerCase()) throw new Error('DataCite returned no metadata for the requested DOI')
        metadata = item
        candidates = []
      } catch (error) { warn(ctx, error) }
      // One landing page can supply explicit editorial dates missing in Crossref.
      // PDF links are never followed by this metadata-only path.
      const landingURL = candidates.find(value => !/\.pdf(?:$|[?#])/i.test(value))
      if (landingURL) {
        const response = await requestPublic(landingURL, ctx, 'landing-metadata')
        const landing = landingMetadata(await readText(response, TEXT_LIMIT, true), response.url, ctx)
        if (landing.metadata?.DOI && landing.metadata.DOI.toLowerCase() !== doi.toLowerCase()) throw new Error('Landing page identifies a different DOI')
        // Without a successful Crossref record, the landing must assert the DOI.
        if (!metadata && landing.metadata?.DOI?.toLowerCase() !== doi.toLowerCase()) throw new Error('Landing metadata does not establish the requested DOI')
        metadata = mergeMetadata(metadata, landing.metadata, ctx)
      }
    } else {
      const id = arxivID(target)
      if (id) metadata = await arxivMetadata(id, ctx)
      else {
        const url = publicURL(target)
        if (/\.pdf$/i.test(url.pathname)) throw new Error('Metadata refresh needs a DOI or article landing URL, not a PDF URL')
        const response = await requestPublic(url.href, ctx, 'landing-metadata')
        const landing = landingMetadata(await readText(response, TEXT_LIMIT, true), response.url, ctx)
        metadata = landing.metadata
        if (metadata?.DOI) {
          try {
            const result = await doiMetadata(metadata.DOI, ctx)
            metadata = mergeMetadata(result.metadata, metadata, ctx)
          } catch (error) { warn(ctx, error) }
        }
      }
    }
  } catch (error) { pdfURL = error.code === 'PUBLIC_PDF_URL'; warn(ctx, error) }
  ctx.options.signal?.throwIfAborted()
  if (ctx.signal.aborted) ctx.warnings.push('Metadata refresh deadline reached')
  if (!metadata && !ctx.warnings.length) ctx.warnings.push('The article page exposed no supported bibliographic metadata')
  return { status: metadata ? 'metadata_only' : 'unavailable', metadata, ...(pdfURL ? { pdf_url:true } : {}), provenance: { ...ctx.provenance, kind: 'metadata-refresh' }, warnings: [...new Set(ctx.warnings)] }
}

async function consumeCandidate(response, directory, ctx) {
  const iterator = response.body[Symbol.asyncIterator]()
  const prefix = []
  let size = 0
  let handle
  let partial
  try {
    while (size < 5) {
      const result = await abortable(iterator.next(), response.signal)
      if (result.done) break
      const chunk = Buffer.from(result.value)
      prefix.push(chunk); size += chunk.length
      if (size > ctx.maxBytes) throw new Error('PDF exceeds configured byte limit')
    }
    const signature = Buffer.concat(prefix, size).subarray(0, 5).toString('ascii')
    if (signature !== '%PDF-') {
      const body = { async *[Symbol.asyncIterator]() { yield* prefix; while (true) { const next = await abortable(iterator.next(), response.signal); if (next.done) break; yield next.value } } }
      if (/application\/pdf/i.test(response.headers['content-type'] ?? '')) throw new Error('Source claimed PDF but returned a non-PDF payload (possibly a login or block page)')
      return { html: await readText({ ...response, body }) }
    }
    const length = Number(response.headers['content-length'])
    if (Number.isFinite(length) && length > ctx.maxBytes) throw new Error('PDF exceeds configured byte limit')
    const path = join(directory, `paper-${randomUUID()}.pdf`)
    partial = `${path}.part`
    handle = await open(partial, 'wx', 0o600)
    for (const chunk of prefix) await handle.writeFile(chunk)
    while (true) {
      const next = await abortable(iterator.next(), response.signal)
      if (next.done) break
      const chunk = Buffer.from(next.value)
      size += chunk.length
      if (size > ctx.maxBytes) throw new Error('PDF exceeds configured byte limit')
      await handle.writeFile(chunk)
    }
    response.signal.throwIfAborted()
    await handle.close(); handle = undefined
    await renameAtomic(partial, path); partial = undefined
    return { path, bytes: size }
  } finally {
    response.close?.()
    await handle?.close()
    if (partial) await rm(partial, { force: true })
  }
}

/** Download public bytes to the caller's temporary directory; no user-library mutations. */
export async function resolveAndFetch(target, options = {}) {
  if (typeof target !== 'string' || !target.trim() || target.length > 4096) throw new Error('Provide a DOI, arXiv ID, or public paper URL')
  if (typeof options.directory !== 'string' || !isAbsolute(options.directory)) throw new Error('A caller-owned absolute temporary directory is required')
  target = target.trim()
  const ctx = context(options, target)
  const queue = []
  const seen = new Set()
  let metadata
  const add = (value, depth = 0) => {
    if (typeof value !== 'string' || value.length > 8192) return
    try {
      const url = publicURL(value).href
      if (!seen.has(url) && queue.length < ctx.maxCandidates) { seen.add(url); queue.push({ url, depth }) }
    } catch (error) { warn(ctx, error) }
  }
  let doi
  try { doi = normalizeDOI(target) } catch {}
  if (doi) {
    try { const result = await doiMetadata(doi, ctx); metadata = result.metadata; result.candidates.forEach(url => add(url)) } catch (error) { warn(ctx, error) }
    if (!metadata) try {
      const response = await requestPublic(`https://api.datacite.org/dois/${encodeURIComponent(doi)}`, ctx, 'metadata')
      const record = JSON.parse(await readText(response)).data
      const item = dataciteCSL(record)
      if (item && item.DOI.toLowerCase() === doi.toLowerCase()) metadata = item
    } catch (error) { warn(ctx, error) }
    if (metadata?.type === 'dataset') return { status: 'metadata_only', metadata, provenance: ctx.provenance, warnings: [...new Set(ctx.warnings)] }
    add(`https://doi.org/${doi}`)
  } else {
    const id = arxivID(target)
    if (id) {
      try { metadata = await arxivMetadata(id, ctx) } catch (error) { warn(ctx, error) }
      const version = metadata?.archive_location ?? id
      add(`https://arxiv.org/pdf/${version}`)
      add(`https://arxiv.org/abs/${version}`)
    } else add(target)
  }
  const identifierMetadata = Boolean(metadata)
  let webpageLanding = false
  await mkdir(options.directory, { recursive: true })
  for (let index = 0; index < queue.length && index < ctx.maxCandidates; index++) {
    if (ctx.signal.aborted || ctx.requests >= 16) break
    const candidate = queue[index]
    try {
      const response = await requestPublic(candidate.url, ctx, 'paper')
      const result = await consumeCandidate(response, options.directory, ctx)
      if (result.path) return { status: 'downloaded', path: result.path, metadata, bytes: result.bytes, provenance: { ...ctx.provenance, source_url: response.url, validation: 'pdf_signature_only' }, warnings: ctx.warnings }
      const landing = landingMetadata(result.html, response.url, ctx)
      metadata = mergeMetadata(metadata, landing.metadata, ctx)
      if (landing.webpage && !identifierMetadata) webpageLanding = true
      if (metadata?.type === 'dataset') break
      if (candidate.depth < 2) landing.candidates.forEach(url => add(url, candidate.depth + 1))
      if (!landing.candidates.length) ctx.warnings.push('Landing page exposed no public PDF link; no login, cookies, or paywall bypass attempted')
    } catch (error) { warn(ctx, error) }
  }
  ctx.options.signal?.throwIfAborted()
  if (ctx.signal.aborted) ctx.warnings.push('Public acquisition deadline reached')
  if (ctx.requests >= 16) ctx.warnings.push('Public request limit reached')
  if (metadata && webpageLanding && metadata.type === 'article') metadata = { ...metadata, type: 'webpage' }
  return { status: metadata ? 'metadata_only' : 'unavailable', metadata, provenance: ctx.provenance, warnings: [...new Set(ctx.warnings)] }
}

/** Fetch one bounded public HTML page without following it as a paper PDF. */
export async function fetchPublicWebpage(target, options = {}) {
  if (typeof target !== 'string' || !target.trim() || target.length > 4096) throw new Error('Provide a public webpage URL')
  const ctx = context(options, target.trim()), url = publicURL(target.trim())
  if (isDirectPDFURL(url.href)) throw new Error('A direct PDF URL is not an HTML webpage')
  const response = await requestPublic(url.href, ctx, 'landing-metadata')
  if (!/\b(?:html|xhtml)\b/i.test(response.headers['content-type'] ?? '')) {
    response.close?.()
    throw new Error('The public URL did not return HTML')
  }
  const html = await readText(response, 4 * 1024 * 1024, true)
  return { status: 'webpage', url: response.url, html, provenance: ctx.provenance, warnings: [...new Set(ctx.warnings)] }
}

/** Resolve dataset metadata from a DataCite/Crossref dataset DOI or a public repository page. */
export async function resolveDatasetMetadata(target, options = {}) {
  if (typeof target !== 'string' || !target.trim() || target.length > 4096) throw new Error('Provide a dataset DOI or public repository URL')
  target = target.trim()
  const ctx = context(options, target)
  let doi
  try { doi = normalizeDOI(target) } catch {}
  if (doi) {
    try {
      const response = await requestPublic(`https://api.datacite.org/dois/${encodeURIComponent(doi)}`, ctx, 'metadata')
      const record = JSON.parse(await readText(response)).data
      const metadata = dataciteCSL(record)
      if (metadata?.type === 'dataset' && metadata.DOI.toLowerCase() === doi.toLowerCase()) {
        return { status: 'dataset', metadata, provenance: ctx.provenance, warnings: [...new Set(ctx.warnings)] }
      }
    } catch (error) { warn(ctx, error) }
    try {
      const fallback = await resolveMetadata(target, options)
      if (fallback.metadata?.type === 'dataset') return { status: 'dataset', metadata: fallback.metadata, provenance: fallback.provenance, warnings: fallback.warnings }
    } catch (error) { warn(ctx, error) }
    throw new Error('DOI does not identify a public dataset')
  }
  const page = await fetchPublicWebpage(target, options)
  const landing = landingMetadata(page.html, page.url, ctx)
  if (!landing.metadata?.title) throw new Error('The public repository page exposed no dataset title')
  landing.metadata.type = 'dataset'
  landing.metadata.URL = page.url
  return {
    status: 'dataset', metadata: landing.metadata,
    provenance: { ...ctx.provenance, requests: [...(ctx.provenance.requests ?? []), ...(page.provenance?.requests ?? [])] },
    warnings: [...new Set([...ctx.warnings, ...(page.warnings ?? [])])],
  }
}

export function openReviewId(value) {
  if (typeof value !== 'string' || !value.trim()) return undefined
  let url
  try { url = new URL(value.trim()) } catch { return undefined }
  if (!['openreview.net', 'www.openreview.net'].includes(url.hostname)) return undefined
  if (!['/forum', '/pdf'].includes(url.pathname.replace(/\/$/, ''))) return undefined
  const id = url.searchParams.get('id')
  return typeof id === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(id) ? id : undefined
}

function openReviewValue(note, key) {
  const value = note?.content?.[key]
  return value && typeof value === 'object' && !Array.isArray(value) && Object.hasOwn(value, 'value') ? value.value : value
}

function openReviewAuthors(value) {
  if (!Array.isArray(value)) return []
  return value.slice(0, 300).flatMap(person => {
    if (typeof person === 'string') {
      const name = clean(person)
      return name && !/^anonymous(?:\s+authors?)?$/i.test(name) ? [{ literal: name }] : []
    }
    if (!person || typeof person !== 'object') return []
    const name = clean(person.fullname || person.name)
    if (name && /^anonymous(?:\s+authors?)?$/i.test(name)) return []
    if (person.family || person.given) return [{
      ...(person.family ? { family: clean(person.familyName || person.family) } : {}),
      ...(person.given ? { given: clean(person.givenName || person.given) } : {}),
    }]
    return name ? [{ literal: name }] : []
  })
}

function openReviewStatus(venue, venueId) {
  const text = `${venue || ''} ${venueId || ''}`.toLowerCase()
  if (/withdraw/.test(text)) return 'withdrawn'
  if (/reject/.test(text)) return 'rejected'
  if (/under[\s_-]*review|submitted|submission/.test(text)) return 'under-review'
  if (/accepted|published/.test(text)) return 'accepted'
  return venue && venueId ? 'accepted' : 'unknown'
}

/** Resolve a public OpenReview forum as a metadata-only working paper/preprint. */
export async function resolveOpenReview(target, options = {}) {
  const id = openReviewId(target)
  if (!id) throw new Error('Provide a public OpenReview forum URL')
  const ctx = context(options, target), forumURL = `https://openreview.net/forum?id=${id}`
  let note
  for (const endpoint of [`https://api2.openreview.net/notes?forum=${encodeURIComponent(id)}`, `https://api2.openreview.net/notes?id=${encodeURIComponent(id)}`]) {
    if (note) break
    try {
      const response = await requestPublic(endpoint, ctx, 'metadata', 7000)
      const notes = JSON.parse(await readText(response, 2 * 1024 * 1024)).notes
      if (Array.isArray(notes)) note = notes.find(entry => entry?.id === id && (!entry.forum || entry.forum === id))
    } catch (error) { warn(ctx, error) }
  }
  if (!note) throw new Error('OpenReview returned no public submission metadata for this forum')
  const title = clean(openReviewValue(note, 'title'))
  if (!title) throw new Error('OpenReview submission has no public title')
  const authors = openReviewAuthors(openReviewValue(note, 'authors'))
  const venue = clean(openReviewValue(note, 'venue')), venueId = clean(openReviewValue(note, 'venueid'))
  const status = openReviewStatus(venue, venueId)
  const timestamp = [note.pdate, note.tcdate, note.cdate].map(Number).find(value => Number.isSafeInteger(value) && value > 0 && value <= Date.now())
  const date = timestamp ? new Date(timestamp).toISOString().slice(0, 10) : undefined
  const metadata = {
    type: 'article', genre: 'Preprint', title, URL: forumURL, archive: 'OpenReview', archive_location: id,
    source_id: `openreview:${id}`, review_status: status,
    ...(authors.length ? { author: authors } : {}), ...(venue ? { venue } : {}), ...(venueId ? { venue_id: venueId } : {}),
    ...(date ? { submitted_at: date } : {}),
    publication_versions: [{
      kind: 'preprint', status: 'posted', venue: 'OpenReview', source: 'OpenReview', url: forumURL,
      ...(date ? { date, year: Number(date.slice(0, 4)) } : {}),
    }],
  }
  return { status: 'working-paper', metadata, provenance: ctx.provenance, warnings: [...new Set(ctx.warnings)] }
}
