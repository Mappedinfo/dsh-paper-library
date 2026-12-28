import { FIELD_RADAR_TOOL_SPECS, fieldRadarToolRequest, handleFieldRadarTool } from './field-radar-tools.mjs'
import { resolve } from 'node:path'
import { RESOURCE_TOOL_SPECS, resourceToolRequest } from './resource-tools.mjs'
import { BOARD_TOOL_SPECS, boardToolRequest, handleBoardRequest } from './board-tools.mjs'
import { PROJECT_TOOL_SPECS, projectToolRequest } from './project-tools.mjs'
import { LATEX_TOOL_SPECS, latexToolRequest } from './latex-tools.mjs'
import { SOURCE_TOOL_SPECS, handleSourceRequest } from './external-sources.mjs'
import { defaultLibrary } from '../bridge.mjs'
import { paperVisualOutput, readPaperVisual } from './paper-visual.mjs'

const string = (description, required = false) => ({ type: 'string', description, ...(required ? { required: true } : {}) })
const ids = { type: 'array', items: { type: 'string' } }
const output = { schema: { type: 'json' }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] }
const choice = (values, description, required = false) => ({ type: 'string', enum: values, description, ...(required ? { required: true } : {}) })
const object = (properties, description, required = false) => ({ type: 'object', properties, additionalProperties: false, description, ...(required ? { required: true } : {}) })
const person = object({ family: string('Family name'), given: string('Given name'), literal: string('Institutional or literal author name'), ORCID: string('Supplied ORCID identifier'), affiliation: { type: 'array', items: object({ name: string('Supplied institution name', true), ror: string('Supplied ROR identifier'), source: string('Metadata source') }, 'Supplied affiliation') } }, 'Supplied author metadata; do not infer missing names or affiliations')
const metadata = object({
  title: string('Paper title'), type: string('CSL document type'), citekey: string('Unique writing citation key'),
  DOI: string('Verified DOI'), URL: string('Source URL'), abstract: string('Supplied abstract'),
  author: { type: 'array', items: person }, editor: { type: 'array', items: person },
  'container-title': string('Journal or proceedings title'), publisher: string('Publisher'), volume: string('Volume'), issue: string('Issue'), page: string('Published page range'),
  issued: object({ 'date-parts': { type: 'array', items: { type: 'array', items: { type: 'integer' } } } }, 'CSL year, optional month/day; do not invent unknown dates'),
  tags: { type: 'array', items: { type: 'string' } },
  publication_dates: object(Object.fromEntries(['published', 'online', 'print', 'received', 'accepted'].map(key => [key, string('Known YYYY, YYYY-MM or YYYY-MM-DD')])), 'Only known publication and manuscript dates'),
  journal_rankings: { type: 'array', items: object({ system: choice(['JCR', 'OJR', 'SJR', 'CiteScore', 'CCF', 'ICORE'], 'Ranking system', true), year: { type: 'integer', required: true }, category: string('Reported subject category', true), quartile: choice(['Q1', 'Q2', 'Q3', 'Q4'], 'Reported quartile for JCR, OJR, SJR or CiteScore'), grade: choice(['A*', 'A', 'B', 'C'], 'Reported grade for CCF or ICORE; CCF has no A*'), source: string('Evidence source', true), release: string('Published dataset edition'), verified_at: string('Verification date or ISO timestamp') }, 'Evidence-backed category/year record with a quartile or grade for the selected system') },
}, 'Structured bibliographic metadata only; no paths, library settings or runtime state', true)
const evidence = object({ page: { oneOf: [{ type: 'integer' }, { type: 'null' }], description: 'Known one-based PDF page, otherwise null or omitted' }, quote: string('Exact supplied quote, at most 4000 characters'), note: string('Reader interpretation, at most 2000 characters'), source: string('Source URL or location, at most 1000 characters'), annotation_id: string('Known PDF annotation ID, at most 200 characters') }, 'Explicit provenance; missing evidence stays empty')
const graphTypes = ['method', 'dataset', 'claim', 'evidence', 'concept', 'author', 'institution']
const graphRelations = ['supports', 'contradicts', 'uses', 'evaluates', 'derived_from', 'explains', 'extends', 'cites', 'related', 'authored_by', 'affiliated_with', 'published_by']
const citationRelations = ['studies', 'proposes', 'uses', 'reports', 'strength', 'limitation', 'compares', 'adopts']
const citationPages = { type: 'array', items: { type: 'integer' }, description: 'Optional 1–20 consecutive physical PDF body pages. Default scans recognized introductory sections in the first 12 pages.' }

/** Small schemas keep scope explicit and avoid exposing core write/feedback internals. */
export const TOOL_SPECS = [
  ...FIELD_RADAR_TOOL_SPECS,
  { name: 'library_citation_contexts', action: 'citation_context_candidates', title: 'Locate citation contexts and bibliography bindings in one selected PDF without a model', parameters: { id: string('Citing library paper ID', true), pages: citationPages, offset: { type: 'integer' }, expected_fingerprint: string('Fingerprint returned by the preceding page') } },
  { name: 'library_citation_claim_search', action: 'citation_claim_search', title: 'Find saved source-attributed descriptions of prior work, with citation roles, scope and exact PDF evidence', parameters: { source_id: string('Citing paper ID'), target_id: string('Cited paper ID, external bibliography node ID, doi:… or arxiv:…'), relation: choice(citationRelations, 'One relation kind'), query: string('Literal keywords in saved descriptions or terms'), method: string('Literal method keyword'), task: string('Literal task keyword'), individual_only: { type: 'boolean', description: 'Exclude collective assessments' }, offset: { type: 'integer' }, limit: { type: 'integer', description: '1–24 records' } } },
  { name: 'library_citation_claim_extract', action: 'citation_claim_extract', mutate: true, title: 'Use the configured model to extract and save reviewable citation descriptions for one explicitly selected paper', parameters: { id: string('Citing library paper ID', true), pages: citationPages, force: { type: 'boolean', description: 'Explicitly regenerate and replace the same scope' } } },
  { name: 'library_paper_view', action: 'paper_visual_read', title: 'View the actual PDF page image to inspect figures, tables (including image/vector tables), formulas and scanned text; zoom into details with region instead of relying only on extracted text', parameters: { id: string('Exact library paper ID supplied by the question', true), page: { type: 'integer', required: true, description: 'One physical PDF page number' }, region: { type: 'array', items: { type: 'number' }, description: 'Optional crop [left,top,right,bottom], each 0–1 relative to the displayed page. Default full page. Use after viewing the page to inspect small details.' }, max_edge: { type: 'integer', description: '512–2048 pixels on longest side; default 1600. One PNG at most 2 MiB, annotations excluded.' }, expected_version: string('source_version from search/read/view; recheck if PDF changed') } },
  { name: 'library_paper_search', action: 'paper_text_search', title: 'Search text inside one current paper PDF before answering cross-section questions; follow next_page for unsearched pages, then read matching pages', parameters: { id: string('Exact library paper ID supplied by the question', true), query: string('Literal short term or phrase, 1–200 characters; not catalog search or a regex', true), start_page: { type: 'integer', description: 'First physical PDF page, default 1; follow returned next_page' }, page_limit: { type: 'integer', description: '1–20 pages per call, default 12' }, expected_version: string('source_version returned by a previous read/search; omit only when starting or explicitly rechecking a changed PDF') } },
  { name: 'library_paper_read', action: 'paper_text_read', title: 'Read source text from selected physical PDF pages to verify methods, objectives and claims beyond the annotation page', parameters: { id: string('Exact library paper ID', true), pages: { type: 'array', items: { type: 'integer' }, required: true, description: '1–3 unique physical page numbers; at most 4000 characters per page' }, text_offset: { type: 'integer', description: 'Continue one page using its returned next_offset; default 0' }, expected_version: string('source_version from search/read; changed versions must be rechecked') } },
  { name: 'library_paper_authors', action: 'paper_authors_lookup', title: 'Verify paper authors and publication affiliations, match local papers, and look up linked public ORCID employment', parameters: {
    id: string('Exact library paper ID', true),
    names: { type: 'array', items: { type: 'string' }, description: 'Optional 1–8 full names to match locally, defaults to the first eight paper authors' },
    public_lookup: { type: 'boolean', description: 'Check the saved public DOI or arXiv ID and up to four linked ORCID profiles; does not send names or annotation text' },
  } },
  ...SOURCE_TOOL_SPECS,
  ...LATEX_TOOL_SPECS,
  ...RESOURCE_TOOL_SPECS,
  ...PROJECT_TOOL_SPECS,
  ...BOARD_TOOL_SPECS,
  { name: 'library_slides_list', action: 'slides_list', slides: true, title: 'List saved PlainDeck projects', parameters: { offset: { type: 'integer', description: 'Pagination offset, 0–1000' }, limit: { type: 'integer', description: '1–50 projects, default 30' } } },
  { name: 'library_slides_export_pptx', action: 'slides_export_pptx', slides: true, title: 'Export a saved PlainDeck project to an editable PPTX and return its local path', mutate: true, parameters: { id: string('Saved project ID (pd-…)', true), expected_revision: string('Optional exact saved document revision') } },
  { name: 'library_search', action: 'list', title: 'Search papers', parameters: { query: string('Title, author, tag, DOI or abstract metadata only; use library_paper_search for PDF body text'), limit: { type: 'integer', description: '1–200 records; default 40' }, offset: { type: 'integer', description: 'Pagination offset, 0–10000000' }, sort: choice(['title', 'author', 'year', 'journal', 'modified', 'created', 'citekey', 'jcr', 'ranking'], 'Ranking groups by system, then uses the latest reported year and its lowest category rank; jcr is JCR-only'), order: choice(['asc', 'desc'], 'Requires a sort field'), archived: { type: 'boolean', description: 'Read trash instead of active papers; default false' } } },
  { name: 'library_get', action: 'get', title: 'Read paper metadata', parameters: { id: string('Library paper ID', true), include_archived: { type: 'boolean', description: 'Inspect archived metadata; does not restore or open the PDF' } } },
  { name: 'library_create', action: 'create', title: 'Create paper metadata', mutate: true, parameters: { metadata: { ...metadata, properties: { ...metadata.properties, title: string('Paper title', true) } } } },
  { name: 'library_update', action: 'update', title: 'Update paper metadata', mutate: true, parameters: { id: string('Library paper ID', true), metadata } },
  { name: 'library_archive', action: 'archive', title: 'Move paper to trash', mutate: true, parameters: { id: string('Library paper ID; retains managed PDF and records for restoration', true) } },
  { name: 'library_restore', action: 'restore', title: 'Restore paper from trash', mutate: true, parameters: { id: string('Archived library paper ID', true) } },
  { name: 'library_import', action: 'import', title: 'Fetch and import papers and resources', mutate: true, parameters: { path: string('Local PDF, a directory of PDFs, CSL JSON, Zotero JSON, RIS or BibTeX path; originals remain unchanged'), offset: { type: 'integer', description: 'Directory or record paging offset, 0–20000; pass next_offset from the previous result to continue; default 0' }, limit: { type: 'integer', description: 'Directory or record page size, 1–100; default 100' }, doi: string('DOI to resolve and import; DataCite dataset DOIs route to the dataset catalog'), url: string('Public PDF/article/report/repository/OpenReview URL or arXiv ID; webpages and working papers may be metadata-only'), type: string('Optional explicit type: webpage (news/blog), report, dataset, preprint, working-paper, manuscript, or a CSL type'), title: string('Optional known title for a webpage, OpenReview, or metadata-only source when public metadata is unavailable; never inferred'), genre: string('Optional CSL genre, for example working paper or Manual'), review_status: choice(['under-review','accepted','published','rejected','withdrawn','unknown'], 'Optional review lifecycle status for working papers'), venue: string('Optional target venue or journal; never inferred when absent'), venue_id: string('Optional venue or group identifier, for example an OpenReview venueid'), submitted_at: string('Optional submission date: YYYY, YYYY-MM or YYYY-MM-DD; never inferred'), source_id: string('Optional stable source identifier, for example openreview:<forum-id>') } },
  { name: 'library_challenges', action: 'challenge_scan', title: 'Mine research difficulty candidates', parameters: { ids: { type: 'array', items: { type: 'string' }, required: true, description: 'Explicit paper ids (1–50); the scan never searches the library on its own' }, sections: { type: 'array', items: { type: 'string' }, description: 'Optional subset of known section names' }, persist: { type: 'boolean', description: 'Freeze one paper\'s candidates as immutable reviewable sources; requires exactly one id' } } },
  { name: 'library_challenge_themes', action: 'challenge_themes', title: 'Aggregate saved difficulty records into reviewable corpus themes', mutate: true, parameters: { ids: { type: 'array', items: { type: 'string' }, required: true, description: 'Explicit paper ids (1–200) whose saved difficulty drafts are aggregated; drafts are read, no PDF is opened' }, include: choice(['accepted', 'all'], 'accepted (default) uses reviewed drafts only; all also includes needs-review drafts'), persist: { type: 'boolean', description: 'Store the themes as needs-review records; default true' } } },
  { name: 'library_challenge_theme_review', action: 'challenge_theme_review', title: 'Accept or reject a challenge theme', mutate: true, parameters: { id: string('Theme id (ct-…)', true), decision: choice(['accepted', 'rejected'], 'Reviewer decision', true), reviewed_by: { type: 'string', enum: ['user'], required: true, description: 'Only an explicit human review may decide' }, expected_revision: { type: 'integer', required: true, description: 'Current theme revision; a mismatch is a conflict, not a retry' } } },
  { name: 'library_challenge_theme_merge', action: 'challenge_theme_merge', title: 'Merge selected challenge themes after review', mutate: true, parameters: { theme_ids: { type: 'array', items: { type: 'string' }, required: true, description: '2–10 theme ids from one corpus scope' }, expected_revisions: { type: 'array', items: { type: 'integer' }, required: true, description: 'Revisions aligned positionally with theme_ids; a mismatch is a conflict, not a retry' }, label: string('Optional merged theme label; omitted keeps the representative label'), reviewed_by: { type: 'string', enum: ['user'], required: true } } },
  { name: 'library_challenge_export', action: 'challenge_export', title: 'Export reviewed challenge themes as CSV, Markdown and BibTeX', mutate: true, parameters: { ids: { type: 'array', items: { type: 'string' }, required: true, description: 'The corpus paper ids that define the export scope' }, scope: string('Corpus scope hash returned by a previous aggregation'), include_unreviewed: { type: 'boolean', description: 'Also export needs-review themes; default false' } } },
  { name: 'library_challenge_theme_check', action: 'challenge_theme_check', title: 'Structurally check stored challenge themes', parameters: { scope: string('Corpus scope hash returned by an aggregation', true), statuses: { type: 'array', items: { type: 'string' }, description: 'Optional subset of needs-review/accepted/rejected/merged' } } },
  { name: 'library_challenge_comparison', action: 'challenge_comparison', title: 'Compare themes against a user-owned checklist', mutate: true, parameters: { ids: { type: 'array', items: { type: 'string' }, required: true, description: 'The corpus paper ids that define the scope' }, scope: string('Corpus scope hash returned by an aggregation'), checklist_text: string('Pasted checklist text (at most 65536 characters)'), checklist_path: string('Local text/Markdown/JSON/CSV/BibTeX file (at most 1 MiB)'), checklist_label: string('How this checklist should be cited in the report'), checklist_date: string('Known YYYY-MM-DD; a file path otherwise records its modified date') } },
  { name: 'library_challenge_review_packet', action: 'challenge_review_packet', title: 'Write the human review packet for stored themes', mutate: true, parameters: { ids: { type: 'array', items: { type: 'string' }, required: true, description: 'The corpus paper ids that define the scope' }, scope: string('Corpus scope hash returned by an aggregation'), comparison_id: string('Optional stored comparison to include'), statuses: { type: 'array', items: { type: 'string' }, description: 'Optional subset of needs-review/accepted/rejected/merged' } } },
  { name: 'library_cite', action: 'cite', title: 'Format citations', parameters: { ids: { ...ids, required: true }, format: { type: 'string', enum: ['apa', 'biblatex', 'csl-json'], required: true } } },
  { name: 'library_bibliography', action: 'bibliography_build', title: 'Build canonical references.bib with identity audit', mutate: true, parameters: { verify: { type: 'boolean', description: 'Explicitly verify DOIs against public registration; read-only comparison, default false' }, verify_limit: { type: 'integer', description: '1–100 DOIs to verify this run; default 25' }, include_datasets: { type: 'boolean', description: 'Include datasets and releases; default true' } } },
  { name: 'library_annotations', action: 'annotations', title: 'Read PDF annotations', parameters: { id: string('Library paper ID', true), ai_reading_only: { type: 'boolean', description: 'Only native blue dashed reading marks and their native PDF replies; no text matching' } } },
  { name: 'library_annotate', action: 'annotate', title: 'Annotate managed PDF with AI blue dashed style (highlight becomes underline; note becomes bordered square)', mutate: true, parameters: { id: string('Library paper ID', true), page: { type: 'number', required: true }, type: { type: 'string', enum: ['highlight', 'underline', 'strikeout', 'note', 'ink', 'square'], required: true }, rects: { type: 'array', items: { type: 'array', items: { type: 'number' } }, description: 'Displayed PDF-point rectangles; required for text markup; square requires exactly one region; optional for note/ink' }, paths: { type: 'array', items: { type: 'array', items: { type: 'array', items: { type: 'number' } } }, description: 'Ink only: 1–64 strokes of [x,y] displayed PDF points, at least 2 points each, 4096 total maximum' }, width: { type: 'number', description: 'AI reading marks use fixed 1.1 pt width; this value is retained only for protocol compatibility' }, annotation_id: string('Ink only: optional lowercase UUID for idempotent save retries; changed content requires a new ID'), text: string('Exact quoted passage'), comment: string('Reader comment'), author: string('Annotation author'), color: string('AI reading marks always use #2F80ED; this value is retained only for protocol compatibility') } },
  { name: 'library_graph', action: 'graph', title: 'Read literature graph', parameters: { id: string('Optional single paper ID'), focus_id: string('Keep this paper visible in the bounded global window'), view: choice(['all','citations'], 'All saved relationships or paper citations only'), offset: {type:'integer',description:'Global catalog offset; default zero'}, limit: { type: 'integer', description: '1–200 nodes; result reports partial coverage' } } },
  { name: 'library_graph_node_put', action: 'graph_node_put', title: 'Create or edit knowledge node', mutate: true, parameters: { id: string('Owning library paper ID', true), node_id: string('Existing editable node ID to update; omit to create'), type: choice(graphTypes, 'Reader-authored object type', true), label: string('Node name, at most 500 characters', true), description: string('Description, at most 4000 characters'), evidence } },
  { name: 'library_graph_node_delete', action: 'graph_node_delete', title: 'Delete knowledge node and its relationships', mutate: true, parameters: { id: string('Owning library paper ID', true), node_id: string('Editable node ID; associated graph edges are also removed', true) } },
  { name: 'library_graph_edge_put', action: 'graph_edge_put', title: 'Create or edit directed knowledge relation', mutate: true, parameters: { id: string('Owning library paper ID', true), edge_id: string('Existing editable edge ID to update; omit to create'), source: string('Source node ID from this paper graph', true), target: string('Target node ID from this paper graph', true), relation: choice(graphRelations, 'Direction is source → relation → target; no inferred scientific claims', true), evidence } },
  { name: 'library_graph_edge_delete', action: 'graph_edge_delete', title: 'Delete knowledge relationship', mutate: true, parameters: { id: string('Owning library paper ID', true), edge_id: string('Editable relation ID', true) } },
  { name: 'library_link', action: 'link', title: 'Connect papers', mutate: true, parameters: { source: string('Source paper ID', true), target: string('Target paper ID', true), relation: { type: 'string', enum: ['related', 'supports', 'contradicts', 'cites'], required: true }, note: string('Reason and provenance for the relationship') } },
  { name: 'library_feedback', action: 'ai_feedback', title: 'Request annotation feedback', mutate: true, parameters: { id: string('Library paper ID', true), annotation_ids: ids, provider: string('Configured Harness provider; defaults to calling agent route'), model: string('Configured model; defaults to calling agent route'), reasoning_effort: string('Optional provider-owned effort; defaults to current conversation effort when following its route') } },
]

/** Pick only declared tool arguments, including on programmatic direct calls. */
export function requestFromTool(spec, args, exec) {
  if (spec.radar) return fieldRadarToolRequest(spec, args)
  if (spec.board) return boardToolRequest(spec, args)
  if (spec.action === 'project_tool') return projectToolRequest(spec, args)
  if (spec.action === 'latex_tool') return latexToolRequest(spec, args)
  if (spec.action === 'dataset_tool' || spec.action === 'knowledge_tool') {
    const request = resourceToolRequest(spec, args)
    if (request.path !== undefined) request.path = resolve(exec.agent?.session?.header?.cwd ?? process.cwd(), request.path)
    return request
  }
  const request = { action: spec.action }
  // Agent-created reading marks use the portable blue+dashed protocol. UI writes remain reader styles.
  if (spec.action === 'annotate') request.annotation_profile = 'ai-reading'
  for (const key of Object.keys(spec.parameters)) if (args[key] !== undefined) request[key] = args[key]
  // The official schema DSL has closed objects but no maxLength/maxItems
  // keywords. Bound the selected payload before dispatch; core validates field
  // lengths and collection limits. Also enforce closed nested objects on direct
  // programmatic calls that do not pass through the Harness schema validator.
  if (Buffer.byteLength(JSON.stringify(request), 'utf8') > 128 * 1024) throw new Error('Paper Library tool arguments exceed the 128 KiB request budget')
  for (const key of ['metadata', 'evidence']) if (request[key] !== undefined) validateStructured(spec.parameters[key], request[key], key)
  if (request.path !== undefined) request.path = resolve(exec.agent?.session?.header?.cwd ?? process.cwd(), request.path)
  return request
}

function validateStructured(schema, value, path) {
  if (!schema) throw new Error(`Unsupported structured field ${path}`)
  if (schema.oneOf) {
    for (const branch of schema.oneOf) { try { validateStructured(branch, value, path); return } catch {} }
    throw new Error(`${path} has an invalid value type`)
  }
  if (schema.type === 'object') {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${path} must be an object`)
    for (const [key, child] of Object.entries(schema.properties || {})) if (child.required && value[key] === undefined) throw new Error(`${path}.${key} is required`)
    for (const key of Object.keys(value)) {
      if (!Object.hasOwn(schema.properties || {}, key)) throw new Error(`${path}.${key} is not a supported bibliographic or evidence field`)
      validateStructured(schema.properties[key], value[key], `${path}.${key}`)
    }
  } else if (schema.type === 'array') {
    if (!Array.isArray(value) || value.length > 300) throw new Error(`${path} must be an array of at most 300 entries`)
    for (const entry of value) validateStructured(schema.items, entry, `${path}[]`)
  } else if (schema.type === 'null' ? value !== null : schema.type === 'integer' ? !Number.isInteger(value) : typeof value !== schema.type) throw new Error(`${path} has an invalid value type`)
  if (schema.enum && !schema.enum.includes(value)) throw new Error(`${path} has an unsupported value`)
}

/** Register tools through the normal Harness policy/approval pipeline. */
export function registerLibraryTools(ctx, defineTool, dispatch, options, config) {
  const disposers = []
  let slidesStore
  try {
    if (config.requireToolApproval) {
      const mutations = new Set(TOOL_SPECS.filter(spec => spec.mutate).map(spec => spec.name))
      disposers.push(ctx.on('tools/pre-execute', async (exec, next) => {
        const decision = await next()
        if (decision.kind !== 'allow' || !mutations.has(exec.name)) return decision
        if (exec.name === 'library_citation_claim_extract') return { kind: 'ask', reason: 'Use the configured model quota on the selected PDF passages and save the resulting citation descriptions for review.' }
        return { kind: 'ask', reason: exec.name === 'library_field_radar_analyze' ? 'Send this saved topic evidence to the configured DSH model once and save a separate AI draft; consumes model quota.' : exec.name === 'library_feedback' ? 'Send the selected annotation context to the chosen model and save its labelled feedback in the managed library.' : 'Apply the requested change to the managed paper library. Imported source files remain unchanged.' }
      }))
    }
    for (const spec of TOOL_SPECS) {
      disposers.push(ctx.tools.register(defineTool({
        name: spec.name,
        description: `${spec.title} in the independent Paper Library. Pages are one-based; ${spec.action === 'paper_visual_read' ? 'region uses normalized displayed-page coordinates (0–1)' : 'rectangles use PDF points'}. Library configuration cannot be changed through tool arguments.`,
        parameters: spec.parameters,
        output: spec.action === 'paper_visual_read' ? paperVisualOutput : output,
        // The shared catalog and managed PDF writer serialize all operations.
        isConcurrencySafe: () => false,
        execute: async (args, exec) => {
          exec.signal.throwIfAborted()
          const request = requestFromTool(spec, args, exec)
          if (spec.radar) return handleFieldRadarTool(options, request, exec.signal)
          if (spec.action === 'paper_visual_read') return readPaperVisual(ctx, exec, request, dispatch, options)
          // Synced corpora are indexed through deployment-configured roots only.
          if (spec.sources) {
            if (!options.sources) throw new Error('Synced paper folders are not configured for this deployment')
            const preferences = await options.settings?.get?.()
            return handleSourceRequest(options.sources, spec, request, dispatch, options, exec.signal, preferences?.value || {})
          }
          // Whiteboards are host state, not managed-library work: they never enter the Python worker.
          if (spec.board) {
            if (!options.boards) throw new Error('Whiteboards require the local state store')
            return handleBoardRequest(options.boards, request, { writer: 'llm' })
          }
          if (spec.slides) {
            slidesStore ??= import('../slides-store.mjs').then(({ createSlidesStore }) => createSlidesStore({ library: options.library || defaultLibrary }))
            const store = await slidesStore
            if (spec.action === 'slides_list') return store.handle(request)
            return store.exportPptx(request, { persist: true, signal: exec.signal })
          }
          if (spec.action === 'import' && Number(Boolean(request.path)) + Number(Boolean(request.doi)) + Number(Boolean(request.url)) !== 1) throw new Error('Specify exactly one local path, DOI or paper URL')
          const selected = exec.agent?.options
          const route = selected?.provider && selected?.model ? selected : config
          return dispatch(request, {
            ...options,
            signal: exec.signal,
            provider: route.provider,
            model: route.model,
            reasoningEffort: request.provider === undefined && request.model === undefined ? route.reasoningEffort : undefined,
          })
        },
        presentCall: args => ({ card: 'generic', title: spec.title, kind: spec.mutate ? 'other' : 'read', ...(args.path ? { locations: [{ path: args.path }] } : {}) }),
      })))
    }
  } catch (error) {
    for (const dispose of disposers.reverse()) dispose()
    throw error
  }
  return () => { for (const dispose of disposers.reverse()) dispose() }
}
