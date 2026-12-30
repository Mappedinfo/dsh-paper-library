import { createLatexProjectMemory } from './latex-project-memory.mjs';
import { createPaperDatasets, PAPER_DATASET_ACTIONS } from './harness/paper-datasets.mjs';
import { createFieldRadarExporter } from './harness/field-radar-export.mjs';
import { createFieldRadarAnalysis } from './harness/field-radar-analysis.mjs';
import { createFieldRadarStore } from './harness/field-radar.mjs';
import { createEncyclopedia } from './encyclopedia.mjs';
import { createAnnotationTranslation } from './harness/annotation-translation.mjs';
import { createPaperAbstracts } from './harness/paper-abstracts.mjs';
import { arxivID, resolveMetadata } from './paper-fetch.mjs';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { createReadStream, createWriteStream } from 'node:fs';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { core, defaultLibrary, dispatch, projectRoot, LATEX_RETRIEVAL_ACTIONS } from './bridge.mjs';
import { createPageRenderCache, createPdfFingerprintResolver } from './page-render-cache.mjs';
import { createLocalStateStore, LocalStateError } from './local-state.mjs';
import { createLanguageLearning } from './harness/language-learning.mjs';
import { createPaperAnalysis } from './harness/paper-analysis.mjs';
import { createChallengeMining } from './harness/challenge-mining.mjs';
import { createBoardStore } from './harness/board-store.mjs';
import { createBoardFlowStore } from './harness/board-flow-store.mjs';
import { handleBoardRequest } from './harness/board-tools.mjs';
import { createBoardAnnotationStore, handleBoardAnnotationRequest } from './harness/board-annotations.mjs';
import { createWorkspaceNavigation } from './harness/workspace-navigation.mjs';
import { createPaperLibrarySettings } from './harness/settings.mjs';
import { createInkQueue } from './ink-queue.mjs';
import { createImportQueue } from './import-queue.mjs';
import { createInkDiagnostics } from './ink-diagnostics.mjs';
import { catalogResources } from './catalog-resources.mjs';
import { createCatalogCitations } from './catalog-citations.mjs';
import { createScholars } from './harness/scholars.mjs';
import { createResearchDirectory } from './harness/research-directory.mjs';

const staticFiles = { '': ['index.html','text/html;charset=utf-8'], 'index.html': ['index.html','text/html;charset=utf-8'], 'app.js':['app.js','text/javascript;charset=utf-8'], 'paper-chat.js':['paper-chat.js','text/javascript;charset=utf-8'], 'style.css':['style.css','text/css;charset=utf-8'] };
staticFiles['latex-search.js'] = ['latex-search.js', 'text/javascript;charset=utf-8'];
staticFiles['reading-distribution.js'] = ['reading-distribution.js', 'text/javascript;charset=utf-8'];
staticFiles['paper-organization.js'] = ['paper-organization.js', 'text/javascript;charset=utf-8'];
staticFiles['paper-abstract.js'] = ['paper-abstract.js', 'text/javascript;charset=utf-8'];
staticFiles['catalog-search.js'] = ['catalog-search.js', 'text/javascript;charset=utf-8'];
staticFiles['catalog-citations.js'] = ['catalog-citations.js', 'text/javascript;charset=utf-8'];
for (const name of ['paper-outline.js','paper-outline.css','settings-models.js','reader-search.js','annotation-style.js','document-elements.js','document-elements.css','encyclopedia.js','workbench.js','knowledge-graph.js','workbench.css','knowledge-graph.css','pdf-reader.js','pdf-reader.css','reading-panels.js','reading-panels.css','reading-shell.js','reading-shell.css','local-state.js','floating-windows.js', 'floating-windows.css', 'language-learning.js','language-learning.css','theme.js','theme.css','latex-workspace.js','latex-workspace.css','latex-review.js','latex-versions.js','latex-writing-tools.js','latex-formulas.js']) staticFiles[name] = [name, name.endsWith('.js') ? 'text/javascript;charset=utf-8' : 'text/css;charset=utf-8'];
for (const name of ['resource-library.js','resource-library.css','knowledge-workflow.js']) staticFiles[name] = [name, name.endsWith('.js') ? 'text/javascript;charset=utf-8' : 'text/css;charset=utf-8'];
for (const name of ['paper-analysis.js','paper-analysis.css']) staticFiles[name] = [name, name.endsWith('.js') ? 'text/javascript;charset=utf-8' : 'text/css;charset=utf-8'];
for (const name of ['icons.js','icons.css','settings.js','settings.css']) staticFiles[name] = [name, name.endsWith('.js') ? 'text/javascript;charset=utf-8' : 'text/css;charset=utf-8'];
staticFiles['return-to-dsh.js']=['return-to-dsh.js','text/javascript;charset=utf-8'];
for (const name of ['challenge-mining.js','challenge-mining.css','annotation-threads.js']) staticFiles[name] = [name, name.endsWith('.js') ? 'text/javascript;charset=utf-8' : 'text/css;charset=utf-8'];
for (const name of ['board.js','board.css','board-flow.js','board-source.js','board-render.js','board-bridge.js','board-annotations.js','board-annotations.css','board-mermaid.js','board-drawio.js']) staticFiles[name] = [name, name.endsWith('.js') ? 'text/javascript;charset=utf-8' : 'text/css;charset=utf-8'];
for (const name of ['workspace-navigation.js','workspace-navigation.css']) staticFiles[name] = [name, name.endsWith('.js') ? 'text/javascript;charset=utf-8' : 'text/css;charset=utf-8'];
for (const name of ['i18n.js','script-loader.js','host-bridge.js','reader-modes.js','latex-log-parser.js']) staticFiles[name] = [name, 'text/javascript;charset=utf-8'];
for (const name of ['scholars.js','scholars.css']) staticFiles[name] = [name, name.endsWith('.js') ? 'text/javascript;charset=utf-8' : 'text/css;charset=utf-8'];
for (const name of ['field-radar-relations-renderer.js','field-radar-relations.js','field-radar-data.js','field-radar.js','field-radar.css','field-radar-legacy.js','field-radar-legacy.css']) staticFiles[name] = [name, name.endsWith('.js') ? 'text/javascript;charset=utf-8' : 'text/css;charset=utf-8'];
const languageActions = new Set(['language_settings_get','language_settings_update','language_prompt_preview','language_generate','language_history','language_vocabulary_sync','vocabulary_create','vocabulary_list','vocabulary_update','vocabulary_delete','vocabulary_export','vocabulary_explain','vocabulary_pronunciation']);
for (const name of ['handwriting-note.js','handwriting-note.css','linked-handwriting.js','ink-preview.js','ink-queue-client.js','ink-diagnostics.js']) staticFiles[name] = [name, name.endsWith('.js') ? 'text/javascript;charset=utf-8' : 'text/css;charset=utf-8'];
staticFiles['annotation-editor.js']=['annotation-editor.js','text/javascript;charset=utf-8'];
staticFiles['annotation-tags.js']=['annotation-tags.js','text/javascript;charset=utf-8'];
staticFiles['companion.js']=['companion.js','text/javascript;charset=utf-8'];
staticFiles['slides.html']=['slides.html','text/html;charset=utf-8'];
staticFiles['fonts/silkscreen-regular.ttf']=['fonts/silkscreen-regular.ttf','font/ttf'];
const browserStatePrefixes = ['reader:', 'chat:', 'metadata:', 'language-draft:', 'resource-draft:', 'knowledge-draft:', 'annotation-edits:'];
const browserStateSingletons = new Set(['preferences', 'reader', 'catalog:view']);
function browserStateKey(key, listPrefix = false) {
  if (typeof key !== 'string' || !(browserStateSingletons.has(key) || /^workspace:last:[A-Za-z0-9_-]{1,160}$/.test(key) || browserStatePrefixes.some(prefix => key.startsWith(prefix)) || /^migration:[a-f0-9]{64}$/.test(key) || (listPrefix && key === 'migration:'))) throw new LocalStateError('此状态类别不能直接从浏览器访问。', 'STATE_FORBIDDEN', 403);
  return key;
}
async function stateRequest(store, input) {
  if (input.action === 'state_get') return store.get(browserStateKey(input.key));
  if (input.action === 'state_put') return store.put(browserStateKey(input.key), input.value, input.expected_revision);
  if (input.action !== 'state_list') throw new LocalStateError('未知的本地状态操作。');
  const prefix = browserStateKey(input.prefix, true);
  // Exact singleton keys must not make a new namespace readable by prefix.
  if (browserStateSingletons.has(prefix)) {
    const offset = input.offset ?? 0, limit = input.limit ?? 20;
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10000 || !Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw new LocalStateError('状态分页要求 offset 0–10000、limit 1–50。');
    const record = await store.get(prefix), total = record.revision === 0 ? 0 : 1;
    return { records: offset === 0 && total ? [record] : [], total, offset, limit, next_offset: null, hasMore: false, truncated: false };
  }
  return store.list({ prefix, offset: input.offset ?? 0, limit: input.limit ?? 20 });
}
const baseHeaders = {
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'",
};
function json(result, status=200) { return new Response(JSON.stringify(result), { status, headers: { ...baseHeaders, 'Content-Type':'application/json;charset=utf-8' } }); }
const MAX_PDF_BYTES = 250 * 1024 * 1024;
let uploads = 0;
let jsonRequests = 0, stateRequests = 0;

/** Stream a browser File to disk with backpressure; never encode a whole PDF as JSON. */
async function importUpload(request, url, options, importQueue) {
  if (!request.headers.get('content-type')?.startsWith('application/pdf')) return json({ok:false,error:'PDF 上传需要 application/pdf。'},415);
  if (!request.body) return json({ok:false,error:'缺少 PDF 文件。'},400);
  if (Number(request.headers.get('content-length') || 0) > MAX_PDF_BYTES) return json({ok:false,error:'PDF 超过 250 MiB 上限。'},413);
  if (uploads >= 2) return json({ok:false,error:'已有文件正在导入，请稍后重试。'},429);
  const filename = basename(url.searchParams.get('filename') || 'import.pdf');
  if (!/\.pdf$/i.test(filename) || /[\x00-\x1f]/.test(filename) || Buffer.byteLength(filename) > 240) return json({ok:false,error:'需要有效的 PDF 文件名。'},400);
  uploads++;
  let directory;
  try {
    if (url.searchParams.get('deferred') === '1') {
      return json({ ok: true, result: await importQueue.acceptPdf({ filename, body: request.body }) });
    }
    directory = await mkdtemp(join(tmpdir(),'paper-library-upload-'));
    const path = join(directory,filename);
    let size = 0;
    const limit = new Transform({transform(chunk,encoding,callback) {
      size += chunk.length;
      callback(size > MAX_PDF_BYTES ? new Error('PDF 超过 250 MiB 上限。') : null,chunk);
    }});
    const signal = AbortSignal.any([request.signal,AbortSignal.timeout(180000)]);
    await pipeline(Readable.fromWeb(request.body),limit,createWriteStream(path,{flags:'wx',mode:0o600}),{signal});
    if (!size) throw new Error('PDF 文件为空。');
    return json({ok:true,result:await dispatch({action:'import',path},{...options,signal})});
  } finally {
    uploads--;
    if (directory) await rm(directory,{recursive:true,force:true});
  }
}

async function readBounded(request, maxBytes, limitMessage = '上传超过 32 MB，请使用本地路径。') {
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > maxBytes) throw new Error(limitMessage);
  const chunks = []; let size = 0;
  if (!request.body) throw new Error('缺少请求内容。');
  for await (const chunk of request.body) {
    size += chunk.length;
    if (size > maxBytes) throw new Error(limitMessage);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function clipArxivId(clip) {
  if (!clip || typeof clip !== 'object' || Array.isArray(clip)) return null;
  const metadata = clip.metadata && typeof clip.metadata === 'object' && !Array.isArray(clip.metadata) ? clip.metadata : {};
  const archive = typeof metadata.archive === 'string' ? metadata.archive.trim().toLowerCase() : '';
  const candidates = [
    clip.arxiv_id,
    !archive || archive === 'arxiv' ? metadata.archive_location : null,
    metadata.URL,
    clip.pdf_url,
    clip.canonical_url,
    clip.url,
  ];
  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue;
    try {
      const id = arxivID(candidate.trim());
      if (id) return id;
    } catch { /* Continue with the next page-declared identity. */ }
  }
  return null;
}

function clipWithArxivMetadata(clip, arxiv) {
  const metadata = clip.metadata && typeof clip.metadata === 'object' && !Array.isArray(clip.metadata) ? clip.metadata : {};
  const archive = typeof metadata.archive === 'string' ? metadata.archive.trim() : '';
  if (archive && archive.toLowerCase() !== 'arxiv') return clip;
  return {
    ...clip,
    metadata: {
      ...metadata,
      archive: 'arXiv',
      ...(metadata.archive_location ? {} : { archive_location: arxiv }),
    },
  };
}

/** Cheap cross-process catalog change signal for open library surfaces. */
async function catalogActivity(library) {
  try {
    const root = resolve(library);
    const parts = [];
    for (const name of ['catalog.sqlite3', 'catalog.sqlite3-wal']) {
      try {
        const info = await stat(join(root, name));
        parts.push(`${name}:${Math.trunc(info.mtimeMs)}:${info.size}`);
      } catch (error) {
        if (error.code !== 'ENOENT') return null;
        parts.push(`${name}:0:0`);
      }
    }
    return parts.join('|');
  } catch { return null; }
}

export function createFetchHandler(options = {}) {
  const pageRenderCache = options.pageRenderCache || createPageRenderCache({ maxEntries: 40, maxChars: 48_000_000 });
  const pdfFingerprintFor = createPdfFingerprintResolver({
    resolvePath: async (id, signal) => (await core({ action: 'export_pdf', id }, { ...options, signal }))?.path || null,
    statImpl: target => stat(target),
  });
  const PDF_CACHE_INVALIDATING = new Set(['annotate','annotation_reply_create','annotation_style','annotation_update','annotation_reselect','annotation_delete','attach']);
  async function cachedRenderDispatch(input, signal, settings) {
    const action = input?.action;
    const dispatchNow = () => dispatch(input, { ...options, settings, signal, publicationLookup: true });
    if (!['page', 'paper_thumbnails', 'annotation_preview'].includes(action) || typeof input?.id !== 'string' || !input.id) return dispatchNow();
    if (action === 'page' && input.scale !== undefined && (typeof input.scale !== 'number' || !Number.isFinite(input.scale))) return dispatchNow();
    const fingerprint = await pdfFingerprintFor(input.id, signal);
    const key = action === 'page'
      ? JSON.stringify(['page', options.library || defaultLibrary, input.id, input.page ?? 1, input.scale ?? 1.25, input.include_layout === true, input.render_width ?? null])
      : action === 'annotation_preview'
        ? JSON.stringify(['annot-prev', options.library || defaultLibrary, input.id, input.page, input.annotation_id, input.render_width || 640])
        : JSON.stringify(['thumbs', options.library || defaultLibrary, input.id, input.start_page ?? 1, input.limit ?? 24, input.max_edge ?? 256]);
    if (fingerprint) {
      const hit = pageRenderCache.get(key, fingerprint);
      if (hit !== undefined) return hit;
    }
    const result = await dispatchNow();
    if (fingerprint && result && (action !== 'paper_thumbnails' ? typeof result.image === 'string' : Array.isArray(result.items))) {
      pageRenderCache.put(key, input.id, result, fingerprint);
    }
    return result;
  }
  const basePath = (options.basePath || '').replace(/\/$/, '');
  const store = options.localState || createLocalStateStore({ library: options.library || defaultLibrary, home: options.localStateHome });
  const settings = options.settings || createPaperLibrarySettings({store});
  let slidesStore;
  const getSlidesStore = () => {
    slidesStore ??= import('./slides-store.mjs').then(({ createSlidesStore }) => createSlidesStore({ library: options.library || defaultLibrary }));
    return slidesStore;
  };
  const slidesRequest = async input => (await getSlidesStore()).handle(input);
  const localState = options.settings ? store : settings.localState;
  const latexMemory = createLatexProjectMemory({store:localState});
  const catalogCitations = createCatalogCitations({ store: localState, fetchOptions: options.fetchOptions });
  async function recentPapers(signal) {
    const ids = await store.recentReaderIds();
    const items = [];
    for (let start = 0; start < ids.length && items.length < 10; start += 100) {
      const batch = await core({ action: 'recent_reading', ids: ids.slice(start, start + 100), limit: 10 - items.length }, { ...options, signal });
      items.push(...batch.items);
    }
    return { items };
  }
  async function catalogList(input, signal) {
    // Keep all worker pages and the mixed slide merge on one citation snapshot.
    const catalogCitationCache = input.kind === 'slides' || input.kind === 'dataset' ? undefined : await catalogCitations.snapshot();
    return catalogResources(input, {
      slidesList: () => slidesRequest({ action: 'slides_catalog' }),
      resourceList: payload => dispatch(payload, { ...options, signal, catalogCitationCache }),
    });
  }
  async function enrichMetadata(input, signal) {
    const result = await dispatch(input, { ...options, signal, settings, publicationLookup: true });
    const citation_snapshot = await catalogCitations.enrich(result.item, signal);
    return citation_snapshot ? { ...result, citation_snapshot } : result;
  }
  // Browsing saved learning data is local and does not initialize an AI route or
  // paper conversation. Only the host-injected adapter may generate new output.
  const paperDatasets = createPaperDatasets({ store: localState,
    request: (payload, signal) => dispatch(payload, { ...options, signal }),
    ai: options.paperDatasetAI, getModel: options.paperDatasetModel, verify: options.paperDatasetVerify,
  });
  const learningRecords = options.languageLearning || createLanguageLearning({ store: localState, dispatch, library: options.library || defaultLibrary, python: options.python });
  const encyclopedia=createEncyclopedia({store:localState,dispatch,library:options.library||defaultLibrary,python:options.python,generate:options.encyclopediaAI});
  const annotationTranslation = createAnnotationTranslation({ store: localState, languageLearning: learningRecords, dispatch, library: options.library || defaultLibrary, python: options.python });
  const analysisRecords = options.paperAnalysis || createPaperAnalysis({store:localState,dispatch,library:options.library||defaultLibrary,python:options.python});
  const challengeRecords = options.challengeMining || createChallengeMining({store:localState,dispatch,library:options.library||defaultLibrary,python:options.python});
  // Whiteboards are local state only: they never initialize a model route or the Python worker.
  const boards = options.boards || createBoardStore({ localState });
  const boardFlows = options.boardFlows || createBoardFlowStore({ localState, boards });
  const boardAnnotations = createBoardAnnotationStore({ localState, boards, flowStore: boardFlows });
  const workspaceNavigation = options.workspaceNavigation || createWorkspaceNavigation({ boards, request: (payload, signal) => dispatch(payload, { ...options, signal }) });
  const inkQueue = options.inkQueue || createInkQueue({store:localState,dispatch,library:options.library||defaultLibrary,python:options.python,autoStart:false});
  const importQueue = options.importQueue || createImportQueue({
    library: options.library || defaultLibrary,
    process: async job => {
      const request = job.kind === 'pdf' ? { action: 'import', path: job.source_path } : { action: 'import', url: job.url };
      const result = await dispatch(request, { ...options, signal: undefined, workerPriority: 'background' });
      if (job.kind === 'url' && !result?.items?.some(item => item.pdf === true)) {
        throw Object.assign(new Error(result?.warnings?.[0] || 'arXiv PDF 未能下载或解析。'), { code: 'IMPORT_QUEUE_NO_PDF' });
      }
      return result;
    },
    autoStart: false,
  });
  const inkDiagnostics = createInkDiagnostics({store:localState});
  const fieldRadar = options.fieldRadar || createFieldRadarStore({ store: localState, library: options.library || defaultLibrary, request: (payload, signal) => dispatch(payload, { ...options, signal }) });
  const directoryRequest = (payload, signal) => core(payload, { ...options, signal });
  const researchDirectory = createResearchDirectory({ store: localState, request: directoryRequest, radar: fieldRadar });
  const scholars = createScholars({ store: localState, request: directoryRequest, directory: researchDirectory, nativeResearch: options.nativeResearch });
  const paperAbstracts=createPaperAbstracts({store:localState,radar:fieldRadar,language:learningRecords,canTranslate:Boolean(options.languageLearning),
    request:(payload,signal)=>dispatch(payload,{...options,signal}),
    extract:(id,signal)=>core({action:'paper_abstract_pdf',id},{...options,signal}),
    lookup:(id,signal)=>resolveMetadata(id,{timeoutMs:15000,...options.fetchOptions,signal})});
  const fieldRadarAnalysis = options.fieldRadarAnalysis || createFieldRadarAnalysis({ store: localState, radar: fieldRadar });
  const fieldRadarExport = options.fieldRadarExport || createFieldRadarExporter({ library: options.library || defaultLibrary, radar: fieldRadar, getAnalysis: input=>fieldRadarAnalysis.handle(input) });
  let speechRequests = 0;
  const handleCore = async function handleCore(request) {
    const url = new URL(request.url);
    if (options.loopbackOnly) {
      if (!['127.0.0.1','localhost','[::1]'].includes(url.hostname)) return json({ok:false,error:'仅允许本机访问。'},403);
    }
    const origin = request.headers.get('origin');
    const extensionOrigin = options.allowExtensionOrigins === true && /^chrome-extension:\/\/[a-p]{32}$/.test(origin || '');
    if (origin && origin !== url.origin && !extensionOrigin) return json({ok:false,error:'拒绝跨站请求。'},403);
    if (url.pathname !== basePath && !url.pathname.startsWith(`${basePath}/`)) return new Response('Not found',{status:404});
    if (url.pathname === basePath && !url.pathname.endsWith('/')) return new Response(null,{status:302,headers:{location:`${basePath}/`}});
    const path = url.pathname.slice(basePath.length).replace(/^\//,'');
    try {
      if (path.startsWith('field-radar-export/') && request.method === 'GET') {
        const match = /^field-radar-export\/([a-f0-9]{64})\.(png|svg|html|tsv|csv|markdown)$/.exec(path);
        if (!match) return json({ok:false,error:'Invalid export identifier'},400);
        const exported = await fieldRadarExport.get(match[1], match[2]).catch(error => { if (error.code === 'ENOENT') throw Object.assign(new Error('Export not found'), {status:404}); throw error; });
        return new Response(exported.bytes,{headers:{...baseHeaders,'Content-Type':exported.mime,'Content-Disposition':`attachment; filename="field-radar-${match[1]}.${match[2]}"`,'Content-Security-Policy':"default-src 'none'; sandbox"}});
      }
      if (path === 'upload' && request.method === 'POST') return await importUpload(request,url,options,importQueue);
      if (path === 'language-speech' && request.method === 'POST') {
        if (!options.languageSpeech) return json({ok:false,error:'DeepSeek 朗读需要连接 DSH。'},409);
        if (!request.headers.get('content-type')?.startsWith('application/json')) return json({ok:false,error:'需要 application/json 请求。'},415);
        if (speechRequests >= 2) return json({ok:false,error:'已有朗读请求正在处理，请稍后再试。'},429);
        speechRequests++;
        try {
          const { text } = JSON.parse(await readBounded(request, 16 * 1024, '朗读请求超出大小限制。')) || {};
          const audio = await options.languageSpeech(text, request.signal);
          return new Response(audio, { headers: { ...baseHeaders, 'Content-Type': 'audio/wav' } });
        } finally { speechRequests--; }
      }
      // 小体积草稿独立限流，不被长时间模型调用占满；仍校验命名空间与修订。
      if(path==='state'&&request.method==='POST'){
        if(!request.headers.get('content-type')?.startsWith('application/json'))return json({ok:false,error:'需要 application/json 请求。'},415);
        if(stateRequests>=8)return json({ok:false,error:'草稿保存繁忙，请稍后重试。'},429);
        stateRequests++;
        try{const input=JSON.parse(await readBounded(request,512*1024));if(!['state_get','state_put','state_list'].includes(input?.action))return json({ok:false,error:'此入口仅用于本地草稿。'},403);return json({ok:true,result:await stateRequest(localState,input)});}finally{stateRequests--;}
      }
      if (path === 'api' && request.method === 'POST') {
        if (!request.headers.get('content-type')?.startsWith('application/json')) return json({ok:false,error:'需要 application/json 请求。'},415);
        // Reserve admission before reading bodies, so parallel large JSON uploads
        // cannot allocate unbounded strings while waiting for serial workers.
        if (jsonRequests >= 2) return json({ok:false,error:'已有请求正在处理，请稍后重试。'},429);
        jsonRequests++;
        try {
          let input = JSON.parse(await readBounded(request, 45*1024*1024));
          const clipArxiv = input?.action === 'web_clip_import' ? clipArxivId(input.clip) : null;
          if (clipArxiv && input?.clip && typeof input.clip === 'object' && !Array.isArray(input.clip)) {
            input = { ...input, clip: clipWithArxivMetadata(input.clip, clipArxiv) };
          }
          if (input?.action === 'slides_export_pptx') {
            const { bytes, mime, filename, warnings } = await (await getSlidesStore()).exportPptx(input, { signal: request.signal });
            const encoded = encodeURIComponent(filename).replace(/['()*]/g, char => `%${char.charCodeAt(0).toString(16)}`);
            return new Response(bytes, { headers: {
              ...baseHeaders, 'Content-Type': mime,
              'Content-Disposition': `attachment; filename="presentation.pptx"; filename*=UTF-8''${encoded}`,
              'X-PlainDeck-Export-Warnings': warnings.join(','),
            } });
          }
          // Browser cannot forge AI output or arbitrary worker internals.
          if (LATEX_RETRIEVAL_ACTIONS.has(input?.action) || ['annotation_translation_result','save_feedback','save_conversation_feedback','export_pdf','inspect_pdf','metadata_probe','companion_excerpt','paper_analysis_sources','paper_analysis_batch','paper_analysis_apply_metadata','external_rebind','latex_portable_copy','dataset_candidate_confirmed','dataset_candidate_matches','dataset_candidate_commit','paper_dataset_sources','citation_claim_prepare','citation_claim_commit'].includes(input?.action)) return json({ok:false,error:'此操作不能直接提交。'},403);
          const companionAction=['companion_status','companion_ask','companion_retry','companion_cancel'].includes(input?.action);
          if(companionAction&&!options.companion)return json({ok:false,error:'批注提问需要连接 DSH 服务。'},409);
          const chatAction = typeof input?.action === 'string' && input.action.startsWith('chat_');
          const stateAction = typeof input?.action === 'string' && input.action.startsWith('state_');
          const boardAction = typeof input?.action === 'string' && input.action.startsWith('board_');
          const languageAction = languageActions.has(input?.action);
          const latexAIAction = typeof input?.action === 'string' && input.action.startsWith('latex_ai_');
          const latexWsAction = typeof input?.action === 'string' && input.action.startsWith('latex_ws_');
          if (chatAction && !options.paperChat) return json({ok:false,error:'请从 DeepSeek Harness 的文献库面板打开论文对话。'},400);
          if (['annotation_translate','language_generate','vocabulary_create'].includes(input?.action) && !options.languageLearning && !(input.action === 'vocabulary_create' && input.mode === 'manual')) return json({ok:false,error:'请从 DeepSeek Harness 的文献库面板生成翻译或润色，已保存记录仍可在此查看。'},400);
          if (input?.action === 'handwriting_recognize' && !options.handwriting) return json({ok:false,error:'转文字需要 DSH 中支持图片的模型；笔迹可继续保存。'},409);
          if (input?.action === 'annotation_caption_result') return json({ok:false,error:'图像描述只能由宿主模型生成并写入。'},403);
          if (input?.action === 'annotation_caption' && !options.annotationCaption) return json({ok:false,error:'图像描述需要 DSH 中支持图像输入的模型；矩形批注仍保留。',code:'ANNOTATION_CAPTION_MODEL_REQUIRED'},409);
          if (input?.action === 'knowledge_generate' && !options.libraryKnowledge) return json({ok:false,error:'尚未连接 DSH 模型服务；已保存的来源和知识笔记仍可查看。'},409);
          if (latexAIAction && !options.latexAI) return json({ok:false,error:'LaTeX 提问与合写需要连接 DSH 模型服务。'},409);
          if (latexWsAction && !options.latexWorkspace) return json({ok:false,error:'LaTeX 工作区需要连接 DSH 主机。'},409);
          const paperModelAction = ['paper_model_get','paper_model_update','paper_model_efforts'].includes(input?.action);
          if (paperModelAction && !options.paperModel && input.action !== 'paper_model_get') return json({ok:false,error:'论文模型设置需要连接 DSH。'},409);
          let result = paperModelAction ? (options.paperModel ? await options.paperModel.handle(input, {signal:request.signal}) : {writable:false,value:{model:null},models:[],warning:'论文模型设置需要连接 DSH。'})
            : input?.action === 'annotation_translate' ? await annotationTranslation(input, { signal: request.signal })
            : ['paper_abstract_read','paper_abstract_translate'].includes(input?.action) ? await paperAbstracts(input,{signal:request.signal})
            : input?.action === 'annotation_caption' ? await options.annotationCaption(input, { signal: request.signal })
            : ['encyclopedia_list','encyclopedia_put','encyclopedia_generate','encyclopedia_enrich','encyclopedia_supplement_remove'].includes(input?.action) ? await encyclopedia(input, { signal: request.signal })
            : PAPER_DATASET_ACTIONS.has(input?.action) ? await paperDatasets(input, { signal: request.signal })
            : companionAction ? await options.companion.handle(input)
            : input?.action === 'field_radar_table' ? await fieldRadarExport.tablePreview(input)
            : input?.action === 'field_radar_table_export' ? await fieldRadarExport.tableExport(input).then(({path,...receipt})=>({...receipt,download_url:`${basePath}/field-radar-export/${receipt.id}.${receipt.format}`}))
            : input?.action === 'field_radar_render' ? await fieldRadarExport.render(input).then(({path,...receipt})=>({...receipt,download_url:`${basePath}/field-radar-export/${receipt.id}.${receipt.format}`}))
            : ['field_radar_analyze','field_radar_analysis_get'].includes(input?.action) ? await fieldRadarAnalysis.handle(input, { signal: request.signal })
            : typeof input?.action === 'string' && input.action.startsWith('field_radar_') ? await fieldRadar.handle(input, { signal: request.signal })
            : ['workspace_catalog','workspace_related'].includes(input?.action) ? await workspaceNavigation.handle(input, { signal: request.signal })
            : ['scholar_list','scholar_get','scholar_save','scholar_publications','scholar_work_save','scholar_review','scholar_import','scholar_source_publications','scholar_verify'].includes(input?.action) ? await scholars(input, { signal: request.signal })
            : ['ink_diagnostics_append','ink_diagnostics_get'].includes(input?.action) ? await inkDiagnostics.handle(input)
            : typeof input?.action === 'string' && input.action.startsWith('ink_queue_') ? await inkQueue.handle(input)
            : ['latex_memory_get','latex_memory_save','latex_favorite_set'].includes(input?.action) ? await latexMemory(input)
            : input?.action === 'model_translation_probe' ? (options.languageLearning?.translateAbstract ? await options.languageLearning.translateAbstract({text:'This study compares two methods.',target:'zh-CN'},{signal:request.signal}) : (()=>{throw Object.assign(new Error('翻译测试需要连接 DSH。'),{status:409})})())
            : input?.action === 'model_network_get' ? (options.modelNetwork ? await options.modelNetwork.describe() : {available:false,providers:[],warning:'网络分流需要连接 DSH。'})
            : input?.action === 'model_network_probe' ? (options.modelNetwork ? await options.modelNetwork.probe(input.provider, request.signal) : (()=>{throw Object.assign(new Error('网络检查需要连接 DSH。'),{status:409})})())
            : input?.action === 'settings_get' ? await settings.get()
            : input?.action === 'settings_update' ? await settings.update(input.patch, input.expected_revision)
            : input?.action === 'settings_reset' ? await settings.reset(input.expected_revision)
            : input?.action === 'import_queue_list' ? {
              ...await importQueue.list(input), catalog_activity: await catalogActivity(options.library || defaultLibrary),
            }
            : input?.action === 'import_queue_retry' ? await importQueue.retry(input)
            : input?.action === 'import_queue_discard' ? await importQueue.discard(input)
            : input?.action === 'catalog_citation_counts' ? await catalogCitations.refresh(input, { signal: request.signal })
            : input?.action === 'recent_papers' ? await recentPapers(request.signal)
            : input?.action === 'catalog_resource_list' ? {
              catalog_activity: await catalogActivity(options.library || defaultLibrary),
              ...await catalogList(input, request.signal),
            }
            : input?.action === 'metadata_lookup' ? await enrichMetadata(input, request.signal)
            : stateAction ? await stateRequest(localState, input)
            : typeof input?.action === 'string' && input.action.startsWith('slides_') ? await slidesRequest(input)
            : typeof input?.action === 'string' && input.action.startsWith('board_annotations_') ? await handleBoardAnnotationRequest(boardAnnotations, input)
            : boardAction ? await handleBoardRequest(boards, input, { writer: 'user', flowStore: boardFlows, python: options.python })
            : typeof input?.action === 'string' && input.action.startsWith('paper_analysis_') ? await analysisRecords(input)
            : typeof input?.action === 'string' && (input.action.startsWith('challenge_extract_') || input.action.startsWith('challenge_theme_suggest_')) ? await challengeRecords(input, { signal: request.signal })
            : input?.action === 'knowledge_generate' ? await options.libraryKnowledge(input, { signal: request.signal })
            : latexAIAction ? await options.latexAI(input, { signal: request.signal })
            : latexWsAction ? await options.latexWorkspace(input, { signal: request.signal })
            : languageAction ? await learningRecords(input, { signal: request.signal })
            : input?.action === 'handwriting_recognize' ? await options.handwriting(input, { signal: request.signal })
            : chatAction
            ? await options.paperChat(input, { signal: request.signal })
            : await cachedRenderDispatch(input, request.signal, settings);
          if (clipArxiv && result?.item) {
            if (result.item.pdf === true) {
              result.pdf_followup = { queued: false, status: 'already_saved', arxiv: clipArxiv };
            } else {
              try {
                const followup = await importQueue.enqueueArxiv({ arxiv: clipArxiv, title: result.item.title || input.clip?.title, itemId: result.item.id });
                result.pdf_followup = followup;
                if (followup.queued === false && followup.already === true) {
                  result.warnings = [...(result.warnings || []), '该 arXiv PDF 的先前后台任务已完成，但未关联到当前网页条目，请检查文献条目。'];
                }
              } catch (error) {
                result.pdf_followup = { queued: false, status: 'failed', arxiv: clipArxiv, error: String(error?.message || error).slice(0, 500) };
                result.warnings = [...(result.warnings || []), `网页已剪藏，但对应的 arXiv PDF 未自动排队：${error?.message || error}`];
              }
            }
          }
          if(options.companion&&['annotate','annotation_update'].includes(input?.action)&&input.view!=='paper-remark'&&input.companion_skip!==true){
            try{result.companion=await options.companion.saved(input.id,result.annotation)}
            catch(error){result.companion={status:'failed',error:`批注已保存，伴学未入队：${error.message}`}}
          }
          if(input.action==='status')result={...result,realtime_companion:Boolean(options.companion)};
          if(input.action==='status')result={...result,handwriting_recognition:Boolean(options.handwriting),annotation_caption:Boolean(options.annotationCaption),durable_ink_queue:true};
          if (input.action === 'status') result = { ...result, paper_conversations: Boolean(options.paperChat), annotation_references: options.paperChat?.annotationReferences === true, catalog_management: true, typed_graph: true, reading_workspace: true, durable_state: true, learning_records: true, language_learning: Boolean(options.languageLearning), import_queue: true };
          if (input.action === 'status') result = { ...result, latex_ai: Boolean(options.latexAI), latex_workspace: Boolean(options.latexWorkspace), latex_root: options.latexRoot || null };
          if (input.action === 'status') result = { ...result, dataset_library:true, dataset_preview:true, paper_dataset_search:Boolean(options.paperDatasetAI && options.paperDatasetModel), knowledge_workflow:true, knowledge_generation:Boolean(options.libraryKnowledge),paper_analysis:Boolean(options.paperAnalysis),paper_analysis_records:true, challenge_mining:Boolean(options.challengeMining), challenge_scan:true, challenge_themes:true, challenge_export:true, challenge_comparison:true, challenge_review_packet:true, whiteboard:true };
          if (result && PDF_CACHE_INVALIDATING.has(input?.action) && typeof input?.id === 'string') pageRenderCache.clearPaper(input.id);
          else if (input?.action === 'import' && result) pageRenderCache.clear();
          return json({ok:true,result});
        } finally { jsonRequests--; }
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') return json({ok:false,error:'不支持的请求方法。'},405);
      if (path.startsWith('latex-review-pdf/')) {
        const id = decodeURIComponent(path.slice('latex-review-pdf/'.length));
        if (!/^lt-[a-f0-9]{12}$/.test(id)) return new Response('Not found', {status:404});
        const values = url.searchParams.getAll('binding_generation');
        if (values.length > 1 || (values.length && (!/^(0|[1-9]\d*)$/.test(values[0]) || !Number.isSafeInteger(Number(values[0]))))) return new Response('Not found', {status:404});
        const result = await dispatch({action:'latex_review_export', id, format:'pdf', ...(values.length ? {expected_binding_generation:Number(values[0])} : {})}, {...options, signal:request.signal});
        const info = await stat(result.path);
        return new Response(request.method === 'HEAD' ? null : Readable.toWeb(createReadStream(result.path)), {
          headers:{...baseHeaders,'Content-Type':'application/pdf','Content-Length':String(info.size),'Content-Disposition':'attachment; filename="manuscript-review.pdf"'},
        });
      }
      if (path.startsWith('latex-version-pdf/')) {
        const version_id = decodeURIComponent(path.slice('latex-version-pdf/'.length));
        if (!/^lv-[a-f0-9]{32}$/.test(version_id)) return new Response('Not found', {status:404});
        const annotated = url.searchParams.get('annotated');
        if (annotated !== null && (annotated !== '1' || url.searchParams.has('review'))) return new Response('Not found', {status:404});
        if (annotated === '1') {
          const result = await dispatch({action:'latex_version_review_export', version_id}, {...options, signal:request.signal});
          const info = await stat(result.path);
          return new Response(request.method === 'HEAD' ? null : Readable.toWeb(createReadStream(result.path)), {
            headers:{...baseHeaders,'Content-Type':'application/pdf','Content-Length':String(info.size),'Content-Disposition':'attachment; filename="annotated-version.pdf"'},
          });
        }
        const review_pdf_version = url.searchParams.get('review') || undefined;
        if (review_pdf_version && !/^[a-f0-9]{64}$/.test(review_pdf_version)) return new Response('Not found', {status:404});
        const result = await dispatch({action:'latex_version_get', version_id, review_pdf_version}, {...options, signal:request.signal});
        const info = await stat(result.pdf_path);
        return new Response(request.method === 'HEAD' ? null : Readable.toWeb(createReadStream(result.pdf_path)), {
          headers:{...baseHeaders,'Content-Type':'application/pdf','Content-Length':String(info.size),'Content-Disposition':'inline; filename="manuscript-version.pdf"'},
        });
      }
      if (path.startsWith('pdf/')) {
        const id = decodeURIComponent(path.slice(4));
        if (!id || id.includes('/')) return new Response('Not found',{status:404});
        const result = await dispatch({action:'export_pdf',id}, { ...options, signal: request.signal });
        const info = await stat(result.path);
        const filename = String(result.filename || 'annotated.pdf').replace(/[\r\n"\\]/g,'_');
        return new Response(request.method === 'HEAD' ? null : Readable.toWeb(createReadStream(result.path)), {
          headers:{...baseHeaders,'Content-Type':'application/pdf','Content-Length':String(info.size),'Content-Disposition':`attachment; filename="paper.pdf"; filename*=UTF-8''${encodeURIComponent(filename)}`},
        });
      }
      if (['paper-markdown.js', 'latex-editor.js', 'latex-spelling.js', 'slides-editor.js', 'slides-editor.css', 'paper-flow-editor.js', 'paper-flow-editor.css'].includes(path)) {
        const body = await readFile(join(projectRoot, 'lib', path));
        return new Response(request.method === 'HEAD' ? null : body, { headers: { ...baseHeaders, 'Content-Type': path.endsWith('.css') ? 'text/css;charset=utf-8' : 'text/javascript;charset=utf-8' } });
      }
      if (!Object.hasOwn(staticFiles,path)) return new Response('Not found',{status:404});
      const [file,mime] = staticFiles[path];
      const body = await readFile(join(projectRoot,'web',file));
      return new Response(request.method === 'HEAD' ? null : body,{headers:{...baseHeaders,'Content-Type':mime}});
    } catch(error) {
      const status = Number.isInteger(error.status) && error.status >= 400 && error.status <= 599 ? error.status : 400;
      return json({ok:false,error:error.message || '操作失败，请重试。', ...(error.code ? {code:error.code} : {}), ...(error.code === 'STATE_CONFLICT' ? {current:error.current} : {}), ...(['failed','pending','committing'].includes(error.generation_status) ? {generation_status:error.generation_status} : {}), ...(typeof error.retry_with_new_request === 'boolean' ? {retry_with_new_request:error.retry_with_new_request} : {})},status);
    }
  };
  const handle = async function handle(request) {
    const origin = request.headers.get('origin');
    const extensionOrigin = options.allowExtensionOrigins === true && /^chrome-extension:\/\/[a-p]{32}$/.test(origin || '');
    if (!extensionOrigin) return handleCore(request);
    const cors = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'content-type, x-paper-library-token',
      'Access-Control-Max-Age': '600',
      'Vary': 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (options.extensionToken && request.headers.get('x-paper-library-token') !== options.extensionToken) {
      const denied = json({ ok: false, error: 'Chrome 扩展配对令牌不正确。' }, 401);
      const headers = new Headers(denied.headers);
      for (const [key, value] of Object.entries(cors)) headers.set(key, value);
      return new Response(denied.body, { status: denied.status, headers });
    }
    const response = await handleCore(request);
    const headers = new Headers(response.headers);
    for (const [key, value] of Object.entries(cors)) {
      if (key === 'Vary' && headers.has('Vary')) headers.set('Vary', `${headers.get('Vary')}, ${value}`);
      else headers.set(key, value);
    }
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  };
  handle.startInkQueue = () => inkQueue.list({});
  handle.disposeInkQueue = () => inkQueue.dispose();
  handle.startImportQueue = () => importQueue.start();
  handle.disposeImportQueue = () => importQueue.dispose();
  return handle;
}
