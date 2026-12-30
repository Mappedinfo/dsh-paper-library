import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { arxivID, fetchPublicWebpage, isDirectPDFURL, normalizeDOI, openReviewId, publicationCandidates, resolveAndFetch, resolveDOIMetadata, resolveDatasetMetadata, resolveMetadata, resolveOpenReview, resolveTitleMetadata } from './paper-fetch.mjs';
import { bibliographicMetadata, importPDF } from './import-pdf.mjs';
import { createTranslationServerClient } from './translation-server.mjs';
import { resourcePolicyFor } from './resource-policy.mjs';
import { createWorkerScheduler, workerScheduler } from './worker-scheduler.mjs';
import { revealPDF } from './reveal-pdf.mjs';
import { apaCopyReadiness } from './citations.mjs';
import { lookupVenueRanking } from './venue-rankings.mjs';
import { lookupPaperAuthors } from './harness/paper-authors.mjs';

export const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
export function chooseDefaultLibrary({ platform = process.platform, env = process.env, home = homedir(), legacyExists = existsSync(join(home, '.local', 'share', 'dsh-paper-library')) } = {}) {
  const legacy = join(home, '.local', 'share', 'dsh-paper-library');
  if (platform !== 'win32' || legacyExists) return legacy;
  // Sandboxed Windows hosts can run under a low-integrity token that cannot
  // create directories below the real user profile even when the DACL allows
  // it. DSH's own home is provisioned for the host, so keep a fresh Windows
  // library there instead. Existing libraries at the historical path stay put.
  const profile = env.DSH_PROFILE_DIR?.trim();
  const dshHome = env.DSH_HOME?.trim() || (profile ? dirname(dirname(profile)) : '');
  return dshHome ? join(dshHome, 'paper-library') : legacy;
}
export const defaultLibrary = chooseDefaultLibrary();
const actions = new Set(['paper_outline','paper_dataset_sources','paper_visual_read','paper_thumbnails','paper_text_find','paper_text_search','paper_text_read','document_elements_scan','document_elements_clear','document_elements_list','document_element_preview','document_element_download','document_element_favorite_set','document_element_annotate','document_element_flow','web_clip_import','web_clip_get','status','import','list','get','create','archive','restore','update','paper_organization_update','paper_tags_list','attach','page_layout','page','reading_distribution','annotations','annotation_preview','annotation_caption_result','annotation_catalog','annotation_context_exact','annotation_translation_result','annotate','annotation_reply_create','annotation_update','annotation_reselect','annotation_style','annotation_delete','export_annotations','export_pdf','link','graph','graph_statistics','graph_references_extract','graph_references_get','graph_node_put','graph_node_delete','graph_edge_put','graph_edge_delete','feedback_context','save_feedback','feedback']);
const challengeActions = new Set(['challenge_scan','challenge_themes','challenge_theme_list','challenge_theme_get','challenge_theme_review','challenge_theme_merge','challenge_theme_check','challenge_export','challenge_comparison','challenge_comparison_list','challenge_comparison_get','challenge_review_packet']);
const projectActions = new Set(['project_create','project_update','project_get','project_list','project_archive','project_restore','project_link','project_unlink','project_for_paper']);
// Ordinary external sources come from deployment/settings. Management-only
// external_rebind accepts an explicit repair plan; browsers cannot invoke it.
// None of these actions deletes or moves an original PDF.
const externalActions = new Set(['external_status','external_scan','external_prune','external_promote','external_rebind']);
// LaTeX projects edit the reader's own folder: writes are revision-checked and
// compiling runs their local latexmk, so every action stays behind this list.
export const LATEX_RETRIEVAL_ACTIONS = new Set(['latex_retrieval_list', 'latex_search', 'latex_retrieval_read', 'latex_pdf_text']);
const latexActions = new Set(['latex_citation_search','latex_citation_insert','latex_git_status','latex_git_commit','latex_git_push','latex_project_create','latex_project_list','latex_project_get','latex_project_update','latex_project_archive','latex_project_restore','latex_project_link_reading','latex_portability','latex_portable_copy','latex_version_list','latex_version_get','latex_version_pdf_pages','latex_version_pdf_page','latex_version_read','latex_version_review','latex_version_review_export','latex_tree',...LATEX_RETRIEVAL_ACTIONS,'latex_source_search','latex_asset_import','latex_table_import','latex_formula_check','latex_outline','latex_media_preview','latex_review_list','latex_review_question_context','latex_review_put','latex_review_export','latex_review_delete','latex_read','latex_lint','latex_write','latex_compile','latex_pdf_pages','latex_pdf_page','latex_pdf_page_batch','latex_pdf_search','latex_history','latex_diff','latex_compare','latex_synctex_edit','latex_synctex_view','latex_clean']);

const libraryActions = new Set(['resource_list','resource_export','dataset_import','dataset_put','dataset_get','dataset_archive','dataset_restore','dataset_release_put','dataset_release_get','dataset_release_list','dataset_link_put','dataset_candidate_confirmed','dataset_candidate_matches','dataset_candidate_commit','dataset_link_list','dataset_link_delete','dataset_asset_put','dataset_asset_list','dataset_asset_preview','dataset_graph_promote','knowledge_source_put','knowledge_source_get','knowledge_source_check','knowledge_source_list','knowledge_draft_put','knowledge_draft_get','knowledge_draft_list','knowledge_draft_review','knowledge_draft_lint','knowledge_note_put','knowledge_note_get','knowledge_note_list','knowledge_export']);
/** Every action the reader bridge admits, grouped by the module that owns it.
 * Exported so a test can prove the tool surface and the bridge agree. */
export const BRIDGE_ACTIONS = {core: actions, challenge: challengeActions, project: projectActions, library: libraryActions, external: externalActions, latex: latexActions};
let importsPending = Promise.resolve();
const doiLookups = new Map();
for (const action of ['annotation_favorite_set','annotation_favorites_list']) actions.add(action);
for (const action of ['citation_context_candidates','citation_claim_search','citation_claim_status','citation_claim_verify_source','citation_claim_extract']) actions.add(action);
let importCount = 0;
let importPayloadBytes = 0;
const MAX_QUEUED_PAYLOAD = 96 * 1024 * 1024;

function payloadSize(request) {
  // Conservative UTF-16 accounting without making a second JSON/string copy.
  // Admission applies to tool/CLI callers too, not just browser uploads.
  const remaining = [request];
  let bytes = 0, nodes = 0;
  while (remaining.length) {
    const value = remaining.pop();
    if (++nodes > 100000) throw new Error('导入数据结构过大，请拆分文件。');
    if (typeof value === 'string') bytes += value.length * 2;
    else if (value && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        bytes += key.length * 2 + 16;
        remaining.push(child);
      }
    } else bytes += 8;
    if (bytes > MAX_QUEUED_PAYLOAD) throw new Error('导入数据超过内存预算，请拆分文件或使用本地路径。');
  }
  return bytes;
}

function enqueueImport(request,options) {
  if (importCount >= 50) throw new Error('导入队列已满，请等待当前文件处理完毕。');
  const bytes = payloadSize(request);
  if (importPayloadBytes + bytes > MAX_QUEUED_PAYLOAD) throw new Error('导入队列内存预算已满，请等待当前文件处理完毕。');
  importCount++;
  importPayloadBytes += bytes;
  const result = importsPending.catch(()=>{}).then(()=>{
    options.signal?.throwIfAborted();
    return importFile(request,options);
  }).finally(()=>{importCount--; importPayloadBytes -= bytes;});
  importsPending=result.then(()=>{},()=>{});
  return result;
}

const gitWorkerSymbol = Symbol.for('mappedinfo.paper-library.git-worker.v1');
const gitWorkerScheduler = globalThis[gitWorkerSymbol] ||= createWorkerScheduler({ maxQueued: 4 });
const gitMutation = new Set(['latex_git_commit', 'latex_git_push']);

export async function core(request, options = {}) {
  if (gitMutation.has(request.action)) {
    return gitWorkerScheduler.schedule(({ signal }) => runWorker(request, { ...options, signal }), { signal: options.signal });
  }
  const documentAction = /^document_element/.test(request.action || '');
  const resourcePolicy = documentAction ? await resourcePolicyFor(options) : null;
  options = {...options, ...(resourcePolicy?{resourcePolicy}: {})};
  // 优先级只来自内部调用选项，不读取浏览器/工具请求正文的同名字段。
  const background = request.action !== 'status' && (options.workerPriority === 'background'
    || ['document_elements_scan', 'document_element_preview', 'document_element_flow', 'paper_thumbnails'].includes(request.action));
  const scan = request.action === 'document_elements_scan';
  const key = scan ? scanKey(request, options) : undefined;
  return workerScheduler.schedule(
    ({ signal }) => runWorker(request, { ...options, signal }),
    { priority: background ? 'background' : 'foreground', key, signal: options.signal, cancelRunning: scan, cooldownMs:request.action === 'paper_thumbnails' ? 250 : resourcePolicy?.worker_idle_ms },
  );
}

/** Internal helper for the offline whole-library backup command. The action is
 * deliberately absent from the browser/tool allowlist. */
export async function snapshotLibraryDatabase(output, options = {}) {
  if (typeof output !== 'string' || !output.trim()) throw new Error('需要备份数据库的目标路径。');
  return core({ action: 'library_snapshot', output }, options);
}

function scanKey(request, options) {
  const stable = value => Array.isArray(value) ? value.map(stable)
    : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])])) : value;
  const payload = { request, resourcePolicy: options.resourcePolicy, library: resolve(options.library || defaultLibrary), python: options.python || 'managed' };
  return `scan:${createHash('sha256').update(JSON.stringify(stable(payload))).digest('hex')}`;
}

function venvPython() {
  return process.platform === 'win32'
    ? join(projectRoot, '.venv', 'Scripts', 'python.exe')
    : join(projectRoot, '.venv', 'bin', 'python');
}

function commandExists(command) {
  return new Promise(accept => {
    const probe = spawn(command, ['--version'], { stdio: 'ignore' });
    probe.on('error', () => accept(false));
    probe.on('close', code => accept(code === 0));
  });
}

function runSetup(command, args, label) {
  return new Promise((accept, reject) => {
    const child = spawn(command, args, { cwd: projectRoot, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    const collect = chunk => { if (output.length < 4000) output += chunk; };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    const timeout = setTimeout(() => { child.kill(); reject(new Error(`文献内核自动安装超时（${label}）；请检查网络后重试。`)); }, 10 * 60 * 1000);
    child.on('error', error => { clearTimeout(timeout); reject(error); });
    child.on('close', code => {
      clearTimeout(timeout);
      if (code === 0) return accept();
      reject(new Error(`文献内核自动安装失败（${label}，退出码 ${code}）：${output.trim().slice(-600)}`));
    });
  });
}

/** The published package ships pyproject.toml/uv.lock but no virtualenv.
 * Provision one on first use instead of asking the reader to run uv sync. */
async function provisionVenv(python) {
  const requirements = ['pymupdf>=1.26.6,<2', 'pymupdf4llm==0.2.9', 'openpyxl>=3.1.5,<4', 'filelock>=3.32.7,<4'];
  if (await commandExists('uv')) {
    try {
      await runSetup('uv', ['sync', '--no-dev'], 'uv sync');
      if (existsSync(python)) return;
    } catch { /* fall through to direct venv creation */ }
    await runSetup('uv', ['venv', '.venv'], 'uv venv');
    await runSetup('uv', ['pip', 'install', '--python', python, ...requirements], 'uv pip install PDF dependencies');
    return;
  }
  for (const command of process.platform === 'win32' ? ['python', 'python3'] : ['python3']) {
    if (await commandExists(command)) {
      await runSetup(command, ['-m', 'venv', '.venv'], `${command} -m venv`);
      await runSetup(python, ['-m', 'pip', 'install', ...requirements], 'pip install PDF dependencies');
      return;
    }
  }
  throw new Error('文献内核需要 Python 3.11+：请安装 uv（https://docs.astral.sh/uv/）或 Python 后重试，插件会自动完成依赖安装。');
}

let venvProvisioning = null;
const dependencyRuntimes = new Map();
async function ensurePythonDependency(python, moduleName, requirement, label, install, probe = `import ${moduleName}`, workerEnv = process.env) {
  const identity = `${python}\0${moduleName}`;
  if (!dependencyRuntimes.has(identity)) dependencyRuntimes.set(identity, (async () => {
    const available = await new Promise(accept => {
      const child = spawn(python, ['-c', probe], { stdio: 'ignore', env: workerEnv });
      const timer = setTimeout(() => { child.kill(); accept(false); }, 10000);
      child.on('error', () => { clearTimeout(timer); accept(false); }); child.on('close', code => { clearTimeout(timer); accept(code === 0); });
    });
    if (available) return;
    if (!install) throw new Error(`指定的 Python 缺少${label}，请在该环境安装 ${requirement}。`);
    if (await commandExists('uv')) await runSetup('uv', ['pip', 'install', '--python', python, requirement], label);
    else await runSetup(python, ['-m', 'pip', 'install', requirement], label);
  })().catch(error => { dependencyRuntimes.delete(identity); throw error; }));
  return dependencyRuntimes.get(identity);
}
async function ensureVenv() {
  const python = venvPython();
  if (existsSync(python)) return python;
  if (!venvProvisioning) {
    // A failed attempt is retried on the next call rather than cached.
    venvProvisioning = provisionVenv(python).then(() => python, error => { venvProvisioning = null; throw error; });
  }
  return venvProvisioning;
}

async function runWorker(request, options) {
  const python = options.python || await ensureVenv();
  // Old plugin-owned venvs survive package updates; provision new core imports
  // once before starting a worker. Never mutate an explicitly selected runtime.
  await ensurePythonDependency(python, 'filelock', 'filelock>=3.32.7,<4', '跨平台文件锁依赖', !options.python,
    'import filelock; assert (3,32,7) <= tuple(map(int,filelock.__version__.split("."))) < (4,)', options.workerEnv);
  if (request.action === 'latex_table_import') await ensurePythonDependency(python, 'openpyxl', 'openpyxl>=3.1.5,<4', 'XLSX 读取依赖', !options.python);
  return runProcess(python, ['-m', 'dsh_paper_library.worker'], { ...request, _resource_policy: options.resourcePolicy || null, library: resolve(options.library || defaultLibrary) }, options);
}

function citationJob(request, options) {
  // CSL can allocate a large temporary heap. Keep that heap out of Harness and
  // release it with process exit, even when V8 would otherwise retain RSS.
  return workerScheduler.schedule(
    ({ signal }) => runProcess(process.execPath, [join(projectRoot,'src/citation-worker.mjs')], request, { ...options, signal }),
    { signal: options.signal, priority: options.workerPriority === 'background' ? 'background' : 'foreground' },
  );
}

function workerTimeout(request) {
  if (request.action === 'latex_git_commit') return 360000;
  if (request.action === 'latex_git_push') return 240000;
  if (['catalog_text_search', 'catalog_search_prepare'].includes(request.action)) return 15000;
  if (request.action === 'annotation_favorites_list' && request.view === 'notes') return 15000;
  if (['paper_visual_read','paper_thumbnails','paper_text_find', 'paper_text_search', 'paper_text_read'].includes(request.action)) return 15000;
  if (request.action === 'document_elements_scan') return 20000;
  if (request.action === 'latex_pdf_page_batch') return 30000;
  if (request.action === 'latex_compile') {
    const configured = request.timeout_seconds;
    const numeric = typeof configured === 'number' || typeof configured === 'string';
    const seconds = configured == null ? 120 : numeric ? Math.trunc(Number(configured)) : NaN;
    // Python caps TeX at 600 s. Leave time for the build lock and snapshots
    // so it can return compiler diagnostics and register the verified PDF.
    if (seconds >= 5 && seconds <= 600) return (seconds + 60) * 1000;
  }
  const retrieval = LATEX_RETRIEVAL_ACTIONS.has(request.action) || ['latex_source_search', 'latex_pdf_search'].includes(request.action);
  return request.action === 'dataset_asset_preview' || retrieval ? 15000 : 90000;
}

function runProcess(command, args, request, options) {
  const timeoutMs = workerTimeout(request);
  const scan = request.action === 'document_elements_scan';
  const boundedDocumentRead = ['catalog_text_search', 'paper_visual_read', 'paper_thumbnails','paper_text_find', 'paper_text_search', 'paper_text_read', 'document_elements_scan', 'document_elements_list', 'document_element_flow', 'document_element_preview', 'document_element_download'].includes(request.action);
  const maxOutputBytes = boundedDocumentRead ? 8 * 1024 * 1024 : 32 * 1024 * 1024;
  return new Promise((accept, reject) => {
    if (options.signal?.aborted) return reject(new Error('操作已取消。'));
    const child = spawn(command, args, {
      cwd: projectRoot, stdio: ['pipe','pipe','pipe'],
      env: { ...(options.workerEnv ?? process.env), PYTHONPATH: join(projectRoot, 'src'), PYTHONDONTWRITEBYTECODE: '1', PYTHONIOENCODING: 'utf-8' },
    });
    let stdout = '', stderr = '', bytes = 0, fail, scanKillTimer;
    const terminate = error => {
      if (fail) return;
      fail = error;
      child.kill();
      // 仅可重建的后台索引允许强杀兜底；正常 PDF 写入不采用此策略。
      if (scan) scanKillTimer = setTimeout(() => child.kill('SIGKILL'), 1000);
    };
    const abort = () => terminate(new Error('操作已取消。'));
    const timeout = setTimeout(() => terminate(new Error(`操作超过 ${timeoutMs / 1000} 秒；请缩小读取范围或检查文件。`)), timeoutMs);
    options.signal?.addEventListener('abort', abort, { once: true });
    child.stdout.on('data', chunk => {
      bytes += chunk.length;
      if (bytes > maxOutputBytes) terminate(new Error('结果过大，请缩小批次。'));
      else stdout += chunk;
    });
    child.stderr.on('data', chunk => { if (stderr.length < 4000) stderr += chunk; });
    child.stdin.on('error', () => {});
    const cleanup = () => { clearTimeout(timeout); clearTimeout(scanKillTimer); options.signal?.removeEventListener('abort', abort); };
    child.on('error', error => { cleanup(); reject(new Error(`无法运行文献内核（${error.code || error.message}）；自动安装可能未完成，请重试或在插件目录手动运行 uv sync。`)); });
    child.on('close', code => {
      cleanup();
      if (fail) return reject(fail);
      try {
        const response = JSON.parse(stdout);
        if (!response.ok) {
          const error = new Error(typeof response.error === 'string' ? response.error : response.error?.message || '文献操作失败');
          if (typeof response.code === 'string') error.code = response.code;
          if (response.code === 'STATE_CONFLICT') { error.current = response.current; error.status = 409; }
          throw error;
        }
        if (code !== 0) throw new Error('文献内核意外退出。');
        accept(response.result);
      } catch (error) { reject(stdout.trim() ? error : new Error(`文献内核未返回结果。${stderr.slice(0, 1000)}`)); }
    });
    child.stdin.end(JSON.stringify(request));
  });
}

const WEB_IMPORT_TYPES = new Set(['webpage', 'website', 'web', 'post-weblog', 'post', 'article-newspaper', 'article-magazine', 'news', 'blog']);
const WORKING_IMPORT_TYPES = new Set(['working-paper', 'working paper', 'working_paper', 'preprint', 'manuscript']);
function normalizeImportType(value) {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || value.length > 80) throw new Error('导入类型无效。');
  const type = value.trim().toLowerCase();
  if (!type) return undefined;
  if (['working-paper', 'working paper', 'working_paper'].includes(type)) return 'working-paper';
  return type;
}
function isWebImportType(type) { return WEB_IMPORT_TYPES.has(type); }
function webCaptureWarnings(warnings) {
  return (warnings || []).filter(warning => warning !== 'Landing page exposed no public PDF link; no login, cookies, or paywall bypass attempted');
}
function importOverrides(request, type = normalizeImportType(request.type)) {
  const overrides = {};
  for (const key of ['genre', 'review_status', 'venue', 'venue_id', 'source_id', 'submitted_at']) if (request[key] !== undefined) overrides[key] = request[key];
  if (type === 'report') overrides.type = 'report';
  else if (WORKING_IMPORT_TYPES.has(type)) {
    overrides.type = 'article';
    overrides.genre = overrides.genre ?? 'Preprint';
    overrides.review_status = overrides.review_status ?? (type === 'working-paper' ? 'under-review' : 'unknown');
  } else if (type && !isWebImportType(type) && type !== 'dataset') overrides.type = type;
  return overrides;
}
async function importWebpage(request, options, type, fetchedMetadata = {}, fetchedWarnings = []) {
  const url = typeof request.url === 'string' ? request.url.trim() : '';
  if (!url) throw new Error('网页导入需要公开 URL。');
  const warnings = [...fetchedWarnings];
  let html = typeof request.html === 'string' ? request.html : '';
  let finalUrl = typeof request.canonical_url === 'string' ? request.canonical_url : undefined;
  if (!html) {
    try {
      const page = await fetchPublicWebpage(url, { ...(options.fetchOptions || {}), signal: options.signal });
      html = page.html; finalUrl = page.url; warnings.push(...(page.warnings || []));
    } catch (error) {
      if (!(typeof request.markdown === 'string' && request.markdown.trim()) && !(typeof request.text === 'string' && request.text.trim())) throw error;
      warnings.push('未能抓取 HTML 快照；仅保存调用方提供的正文。');
    }
  }
  const explicit = normalizeImportType(type ?? request.type);
  const overrides = importOverrides(request, explicit);
  const metadata = { ...(fetchedMetadata && typeof fetchedMetadata === 'object' ? fetchedMetadata : {}), ...(request.metadata && typeof request.metadata === 'object' ? request.metadata : {}), ...overrides };
  if (explicit && isWebImportType(explicit)) metadata.type = ['news', 'blog', 'website', 'web'].includes(explicit) ? 'webpage' : explicit;
  else if (!explicit && (!metadata.type || metadata.type === 'article')) metadata.type = 'webpage';
  if (request.title !== undefined) metadata.title = String(request.title);
  const clip = {
    url, ...(finalUrl ? { canonical_url: finalUrl } : {}), ...(html ? { html } : {}),
    ...(typeof request.markdown === 'string' ? { markdown: request.markdown } : {}),
    ...(typeof request.text === 'string' ? { text: request.text } : {}),
    ...(Object.keys(metadata).length ? { metadata } : {}), source: { kind: 'headless' },
  };
  const result = await core({ action: 'web_clip_import', clip }, options);
  return {
    imported: result.imported ?? (result.duplicate ? 0 : 1), duplicates: result.duplicate ? 1 : 0,
    items: [result.item], warnings: [...warnings, ...(result.warnings || [])],
    acquisition: { status: metadata.type === 'report' ? 'metadata_only' : 'webpage', source_url: result.clip?.url || url },
    clip: result.clip, clip_id: result.clip_id,
  };
}
async function importDatasetMetadata(metadata, options, acquisition) {
  if (!metadata || typeof metadata !== 'object') throw new Error('未能解析数据集题录。');
  const result = await core({ action: 'import', items: [{ ...metadata, type: 'dataset' }] }, options);
  result.acquisition = acquisition || { status: 'dataset', source_url: metadata.URL || metadata.DOI };
  return result;
}
async function importOpenReviewPaper(target, request, options, overrides) {
  const id = openReviewId(target), forumURL = `https://openreview.net/forum?id=${id}`;
  const placeholderTitle = `OpenReview submission ${id}`;
  let resolved;
  try {
    resolved = await resolveOpenReview(target, { ...(options.fetchOptions || {}), signal: options.signal });
  } catch (error) {
    const supplied = request.metadata && typeof request.metadata === 'object' ? request.metadata : {};
    const fallback = {
      type: 'article', genre: 'Preprint', title: typeof request.title === 'string' && request.title.trim() ? request.title.trim() : supplied.title || placeholderTitle,
      URL: forumURL, archive: 'OpenReview', archive_location: id, source_id: `openreview:${id}`,
      review_status: request.review_status || overrides.review_status || 'unknown',
      ...(supplied.author?.length ? { author: supplied.author } : {}),
      ...(request.venue ? { venue: request.venue } : supplied.venue ? { venue: supplied.venue } : {}),
      ...(request.venue_id ? { venue_id: request.venue_id } : supplied.venue_id ? { venue_id: supplied.venue_id } : {}),
      ...(request.submitted_at || supplied.submitted_at ? { submitted_at: request.submitted_at || supplied.submitted_at } : {}),
      publication_versions: [{ kind: 'preprint', status: 'posted', venue: 'OpenReview', source: 'OpenReview', url: forumURL }],
    };
    resolved = {
      metadata: fallback,
      warnings: [`OpenReview 公开题录暂不可用（${String(error.message).slice(0, 160)}）；已按来源 URL 登记 metadata-only 工作论文，未猜测作者或会议信息。`],
    };
  }
  const metadata = { ...resolved.metadata, ...overrides };
  if (request.title !== undefined) metadata.title = String(request.title);
  const result = await core({ action: 'import', items: [metadata] }, options);
  if (result.duplicates && result.items?.[0]) {
    const existing = result.items[0], patch = {};
    for (const key of ['type', 'genre', 'review_status', 'venue', 'venue_id', 'source_id', 'submitted_at']) {
      if (metadata[key] !== undefined && metadata[key] !== existing[key] && !(key === 'review_status' && metadata[key] === 'unknown' && existing[key])) patch[key] = metadata[key];
    }
    if ((!existing.title || existing.title === 'Untitled' || existing.title === placeholderTitle) &&
        metadata.title && metadata.title !== existing.title) patch.title = metadata.title;
    if (metadata.author?.length && !existing.author?.length) patch.author = metadata.author;
    const versions = [], seen = new Set();
    for (const version of [...(existing.publication_versions || []), ...(metadata.publication_versions || [])]) {
      const key = version?.doi || version?.arxiv || version?.url || `${version?.venue}|${version?.status}`;
      if (!key || seen.has(key)) continue;
      seen.add(key); versions.push(version);
    }
    if (versions.length && JSON.stringify(versions) !== JSON.stringify(existing.publication_versions || [])) patch.publication_versions = versions.slice(-16);
    if (Object.keys(patch).length) result.items[0] = await core({ action: 'update', id: existing.id, metadata: patch, expected_modified: existing.modified }, options);
  }
  result.acquisition = { status: 'metadata_only', source_url: metadata.URL };
  result.warnings = [...(resolved.warnings || []), ...(result.warnings || [])];
  return result;
}

async function importFile(request, options) {
  const requestedType = normalizeImportType(request.type);
  const overrides = importOverrides(request, requestedType);
  if (request.content_base64 !== undefined) {
    const content = String(request.content_base64);
    if (content.length > 44 * 1024 * 1024 || !/^[A-Za-z0-9+/]*={0,2}$/.test(content)) throw new Error('上传文件无效或超过 32 MB；大文件请用本地路径导入。');
    const filename = basename(String(request.filename || 'import.pdf'));
    if (!['.pdf','.json','.ris','.bib'].includes(extname(filename).toLowerCase())) throw new Error('支持 PDF、JSON、RIS 和 BIB 文件。');
    const dir = await mkdtemp(join(tmpdir(), 'paper-library-upload-'));
    try {
      const path = join(dir, filename);
      await writeFile(path, Buffer.from(content, 'base64'), { mode: 0o600 });
      return await importFile({ ...request, action: 'import', path, content_base64: undefined }, options);
    } finally { await rm(dir, { recursive: true, force: true }); }
  }
  if (request.doi || request.url) {
    const target = String(request.doi || request.url).trim();
    if (isWebImportType(requestedType)) {
      if (!request.url) throw new Error('网页导入需要公开 URL，不能只传 DOI。');
      return await importWebpage(request, options, requestedType);
    }
    if (requestedType === 'dataset') {
      const resolved = await resolveDatasetMetadata(target, { ...(options.fetchOptions || {}), signal: options.signal });
      return await importDatasetMetadata({ ...resolved.metadata, ...overrides }, options, { status: 'dataset', source_url: resolved.metadata.URL || target, source: 'DataCite' });
    }
    if (openReviewId(target) && (!requestedType || WORKING_IMPORT_TYPES.has(requestedType))) {
      return await importOpenReviewPaper(target, request, options, overrides);
    }
    const doi=target.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,'').replace(/^doi:\s*/i,'').toLowerCase();
    if (/^10\.\d{4,9}\/[^\s?#]+$/i.test(doi)) {
      const found=await core({action:'list',query:doi,limit:100},options);
      const existing=found.items.find(item=>item.DOI?.toLowerCase()===doi && item.pdf);
      if(existing) return {imported:0,duplicates:1,items:[existing],warnings:[],acquisition:{status:'reused',source_url:target}};
    }
    const directory = await mkdtemp(join(tmpdir(),'paper-library-fetch-'));
    try {
      const fetched=await resolveAndFetch(target,{...options.fetchOptions,directory,signal:options.signal});
      const arxiv = options.publicationLookup && arxivReference({ DOI: target, URL: target });
      const publicRecord = fetched.metadata;
      if (arxiv && publicRecord?.DOI && !/^10\.48550\/arxiv\./i.test(publicRecord.DOI)) {
        // arxiv:doi can point to a later publication, not to the imported PDF.
        fetched.metadata = { ...publicRecord, DOI: undefined };
      }
      if (fetched.metadata?.type === 'dataset') {
        return await importDatasetMetadata({ ...fetched.metadata, ...overrides }, options, { status: 'dataset', source_url: fetched.metadata.URL || target, source: fetched.provenance });
      }
      if(fetched.path) {
        const result = await importPDF(fetched.path, options, core, fetched, overrides);
        return await enrichImportedPreprint(result, publicRecord, arxiv, options);
      }
      if (requestedType === 'report' || WORKING_IMPORT_TYPES.has(requestedType)) {
        if (!request.doi && request.url && !isDirectPDFURL(target)) {
          try { return await importWebpage(request, options, undefined, { ...(fetched.metadata || {}), ...overrides }, webCaptureWarnings(fetched.warnings)); }
          catch (webError) { if (!fetched.metadata?.title) throw webError; }
        }
        if (fetched.metadata?.title) {
          const metadata = { ...bibliographicMetadata(fetched.metadata), acquisition: fetched.provenance, ...overrides };
          const result = await core({ action: 'import', items: [metadata] }, options);
          result.acquisition = { ...fetched, path: undefined };
          result.warnings = [...(result.warnings || []), ...(fetched.warnings || []), '已保存文献资料；尚未获得可读 PDF，可拖入文件继续关联。'];
          return result;
        }
        throw new Error(fetched.warnings?.join('；') || '未找到可公开获取的报告或工作论文资料。');
      }
      if (!requestedType && fetched.metadata?.type === 'webpage') {
        return await importWebpage(request, options, undefined, fetched.metadata, webCaptureWarnings(fetched.warnings));
      }
      if(fetched.metadata?.title) {
        const metadata={...bibliographicMetadata(fetched.metadata),acquisition:fetched.provenance,...overrides};
        const result=await core({action:'import',items:[metadata]},options);
        result.acquisition={...fetched,path:undefined};
        result.warnings=[...(result.warnings || []),...(fetched.warnings || []),'已保存文献资料；尚未获得可读 PDF，可拖入文件继续关联。'];
        return await enrichImportedPreprint(result, publicRecord, arxiv, options);
      }
      if (request.url && !request.doi && !isDirectPDFURL(target)) {
        try { return await importWebpage(request, options, requestedType, {}, webCaptureWarnings(fetched.warnings)); }
        catch (webError) { /* Keep the original acquisition error. */ }
      }
      throw new Error(fetched.warnings?.join('；') || '未找到可公开获取的 PDF。请拖入已有 PDF，或使用论文的直接下载链接。');
    } finally {await rm(directory,{recursive:true,force:true});}
  }
  if (request.path && extname(String(request.path)).toLowerCase() === '.pdf') {
    if (isWebImportType(requestedType)) throw new Error('网页导入需要公开 URL，不能使用 PDF 文件路径。');
    if (requestedType === 'dataset') throw new Error('数据集导入需要 DOI 或数据仓库 URL，不能使用 PDF 文件路径。');
    return importPDF(request.path, options, core, {}, overrides);
  }
  if (request.path && extname(String(request.path)).toLowerCase() === '.bib') {
    if ((await stat(request.path)).size > 16 * 1024 * 1024) throw new Error('BibTeX 文件超过 16 MB；请分批导入。');
    const items = await citationJob({ action:'parse', text:await readFile(request.path,'utf8') }, options);
    const mapped = Object.keys(overrides).length ? items.map(item => ({ ...item, ...overrides })) : items;
    return core({ action: 'import', items: mapped, offset:request.offset, limit:request.limit }, options);
  }
  if (Array.isArray(request.items) && Object.keys(overrides).length) {
    return core({ ...request, items: request.items.map(item => item && typeof item === 'object' && !Array.isArray(item) ? { ...item, ...overrides } : item) }, options);
  }
  return core(request, options);
}

const normalizedIdentity = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const joinHan = value => value.replace(/(?<=\p{Script=Han}) (?=\p{Script=Han})/gu,'');
const canonicalDOI = value => String(value || '').trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,'').replace(/^doi:\s*/i,'').toLowerCase();
const doiTypes = new Set(['article-journal','paper-conference','preprint','dataset']);
function lookupType(item) {
  if (item.type==='article' && (/^preprint$/i.test(item.genre || '') || /^arxiv$/i.test(item.archive || ''))) return 'preprint';
  return item.type;
}
async function fillDoi(request, options) {
  const id=request.id, dataset=request.kind==='dataset';
  if(typeof id!=='string'||!id||id.length>160)throw Error('请选择要查 DOI 的条目。');
  const current=await core({action:dataset?'dataset_get':'get',id,include_details:false},options);
  const fetchOptions={timeoutMs:19000,...options.fetchOptions,signal:options.signal};
  const save=async DOI=>{
    options.signal?.throwIfAborted();
    const item=await core(dataset?
      {action:'dataset_put',id,expected_revision:current.revision,metadata:{DOI}}:
      {action:'update',id,expected_modified:current.modified,metadata:{DOI}},options);
    return {status:'saved',DOI:item.DOI};
  };
  if(request.arxiv){
    if(dataset)throw Error('arXiv 链接对应预印本文献，不能保存到数据集条目。');
    if(current.DOI)throw Error('此条目已有 DOI，请在资料详情核对预印本关联。');
    const sources=current.arxiv_sources===undefined?[]:current.arxiv_sources;
    if(!Array.isArray(sources)||sources.length>32)throw Error('已有 arXiv 来源记录无法安全合并，请先在资料详情核对。');
    const workID=value=>value.replace(/v\d+$/,'');
    const version=value=>value.match(/v\d+$/)?.[0]||null;
    const existingIDs=[arxivID(current.archive_location),arxivID(current.URL)].filter(Boolean);
    const requested=request.arxiv, work=workID(requested);
    if(!missingMetadata(current.archive)&&!/^arxiv$/i.test(current.archive)||
        !missingMetadata(current.archive_location)&&!arxivID(current.archive_location))
      throw Error('此条目已有其他档案标识，请在资料详情核对后再保存。');
    // Older observations of "latest" are not pins. Explicit source versions and
    // catalog links are pins, so a new lookup cannot mix another version into them.
    const sourceIDs=sources.map(source=>arxivID(source?.requested_id)).filter(Boolean);
    if([...existingIDs,...sourceIDs].some(value=>workID(value)!==work))
      throw Error('此条目已有其他 arXiv 标识，请在资料详情核对后再保存。');
    const pins=[...new Set([...existingIDs,...sourceIDs].filter(value=>version(value)))];
    if(pins.length>1||version(requested)&&pins.some(value=>value!==requested))
      throw Error('此条目已关联其他 arXiv 版本，请在资料详情核对后再保存。');
    if(!normalizedIdentity(current.title))throw Error('请先补齐条目标题，再核对预印本。');
    const {metadata:registered}=await resolveMetadata(requested,fetchOptions);
    const resolved=arxivID(registered?.archive_location);
    if(!resolved||!normalizedIdentity(registered.title)||!registered.author?.length)
      throw Error('未取得此 arXiv 预印本的完整题录，尚未保存。请检查链接或网络后重试。');
    if(pins.some(value=>value!==resolved))
      throw Error(`此链接当前解析为 ${resolved}，与已保存版本 ${pins[0]} 不同。原来源未改，请核对后重试。`);
    const titleMatches=joinHan(normalizedIdentity(registered.title))===joinHan(normalizedIdentity(current.title));
    const authorsMatch=!current.author?.length||sameAuthorList(current.author,registered.author);
    if(!titleMatches||!authorsMatch)return {status:'mismatch',titleMatches,authorsMatch,registered:{title:registered.title,author:registered.author}};
    const metadata={};
    // The user's unversioned reference must stay unversioned. The API's current
    // version is an observation stored separately, never an implicit source pin.
    const incoming={...registered,archive_location:requested,URL:`https://arxiv.org/abs/${requested}`};
    // Do not copy arxiv:doi: it can identify a later published article rather than
    // this preprint. Never overwrite manual data or create a second catalog row.
    for(const field of ['archive','archive_location','URL','author','issued','abstract']){
      if(missingMetadata(current[field])&&!missingMetadata(incoming[field]))metadata[field]=incoming[field];
    }
    if(current.type==='article'&&missingMetadata(current.genre))metadata.genre='preprint';
    let source=sources.find(value=>value?.requested_id===requested&&value?.resolved_id===resolved);
    if(!source){
      if(sources.length>=32)throw Error('arXiv 来源记录已达 32 条，未覆盖旧来源，请先核对后再保存。');
      source={input:request.identifier_input,requested_id:requested,work_id:work,requested_version:version(requested),
        resolved_id:resolved,resolved_version:version(resolved),resolved_url:registered.URL,
        retrieved_at:new Date().toISOString(),filled_fields:Object.keys(metadata)};
      metadata.arxiv_sources=[...sources,source];
      if(Buffer.byteLength(JSON.stringify(metadata.arxiv_sources),'utf8')>64*1024)throw Error('arXiv 来源记录超过 64 KiB，未覆盖旧来源。');
    }
    const publication = options.publicationLookup ? await publicationDraft(current, registered, { ...fetchOptions, arxiv: requested }) : {};
    Object.assign(metadata, publication.patch);
    options.signal?.throwIfAborted();
    if(Object.keys(metadata).length)await core({action:'update',id,expected_modified:current.modified,metadata},options);
    const preserved=arxivID(current.archive_location)||arxivID(current.URL);
    return {status:'saved',arxiv:requested,resolved_arxiv:resolved,source,metadata,...(publication.warning ? { publication_warning: publication.warning } : {}),
      ...(preserved&&preserved!==requested?{preserved_arxiv:preserved}:{})};
  }
  if(request.doi!==undefined){
    const doi=request.doi;
    if(current.DOI&&canonicalDOI(current.DOI)!==doi)
      throw Error('此条目已有其他 DOI，请刷新后核对最新资料。');
    if(!normalizedIdentity(current.title)||!current.author?.length)throw Error('请先在资料详情补齐标题和作者，再核对 DOI。');
    const {metadata:registered}=await resolveMetadata(doi,fetchOptions);
    if(canonicalDOI(registered?.DOI)!==doi)throw Error('未查到此 DOI 的可核对题录，请检查输入或稍后重试。');
    if(!normalizedIdentity(registered.title)||!registered.author?.length)throw Error('此 DOI 的公开题录缺少标题或作者，暂时无法核对。');
    const titleMatches=joinHan(normalizedIdentity(registered.title))===joinHan(normalizedIdentity(current.title));
    const authorsMatch=sameAuthorList(current.author,registered.author);
    if(!titleMatches||!authorsMatch)return {status:'mismatch',titleMatches,authorsMatch,registered:{title:registered.title,author:registered.author}};
    if(dataset!==(registered.type==='dataset')||dataset&&registered.version)
      throw Error('此 DOI 对应的资源类型或数据集版本与当前条目不一致。');
    return current.DOI?{status:'saved',DOI:current.DOI}:save(doi);
  }
  const type=lookupType(current);
  if(current.doi_status==='not-applicable'&&!current.DOI)return {status:'skipped'};
  if(current.DOI||!doiTypes.has(type))return {status:current.DOI?'saved':'skipped',DOI:current.DOI};
  let arxiv, publicLink;
  try{arxiv=arxivID(current.archive_location || current.URL || '');}catch{}
  try{
    const url=new URL(current.URL||current.landing_url);
    publicLink=url.protocol==='https:'&&/\.[a-z]{2,}$/i.test(url.hostname)&&!/(?:\.local|\.internal|\.test|\.invalid)$/i.test(url.hostname);
  }catch{}
  const publishedVenue=['article-journal','paper-conference'].includes(type)&&current['container-title'];
  if(request.manual!==true&&!publishedVenue&&!publicLink&&!arxiv)return {status:'needs-source'};
  fetchOptions.doiType=type;
  const result=type==='preprint'&&arxiv
    ? await resolveDOIMetadata(`10.48550/arXiv.${arxiv.replace(/v\d+$/,'')}`,fetchOptions)
    : await resolveTitleMetadata(current.title,fetchOptions);
  const found=result.metadata, DOI=canonicalDOI(found?.DOI);
  const currentYear=current.issued?.['date-parts']?.[0]?.[0], foundYear=found?.issued?.['date-parts']?.[0]?.[0];
  const authors=new Set((current.author||[]).flatMap(authorIdentities));
  const authorMatch=found?.author?.some(author=>authorIdentities(author).some(name=>authors.has(name)));
  const publisherMatch=dataset&&current.publisher&&normalizedIdentity(current.publisher)===normalizedIdentity(found?.publisher);
  const matchesArxiv=type==='preprint'&&arxiv&&DOI===`10.48550/arxiv.${arxiv.replace(/v\d+$/,'').toLowerCase()}`;
  if(!DOI||normalizedIdentity(found.title)!==normalizedIdentity(current.title)||
      !(lookupType(found)===type||matchesArxiv)||currentYear&&foundYear&&currentYear!==foundYear||
      !(matchesArxiv||authorMatch||publisherMatch&&currentYear&&currentYear===foundYear))
    return {status:result.ambiguous?'ambiguous':DOI?'unverified':'not-found'};
  return save(DOI);
}
const missingMetadata = value => value === undefined || value === null || typeof value === 'string' && !value.trim() || Array.isArray(value) && !value.length || value && typeof value === 'object' && !Object.keys(value).length;

function authorIdentities(person) {
  if (!person || typeof person !== 'object') return [];
  if (person.literal) return [normalizedIdentity(person.literal)];
  const family = [person['non-dropping-particle'],person.family].filter(Boolean).join(' ');
  const given = [person.given,person['dropping-particle']].filter(Boolean).join(' ');
  return [[given,family,person.suffix],[family,given,person.suffix]].map(parts=>normalizedIdentity(parts.filter(Boolean).join(' '))).filter(Boolean);
}

function sameAuthorList(local, registered) {
  // Some imports store a semicolon-delimited author list in one CSL literal.
  // Expand it only for verification against a longer registered list.
  if (local.length < registered.length) {
    local = local.flatMap(person => {
      if (typeof person?.literal !== 'string' || !/[;；]/u.test(person.literal)) return [person];
      const names = person.literal.split(/[;；]/u).map(name => name.trim());
      return names.every(normalizedIdentity) ? names.map(literal => ({ literal })) : [person];
    });
  }
  if(local.length!==registered.length)return false;
  const remaining=registered.map(person=>authorIdentities(person).map(joinHan));
  for(const person of local){
    const names=authorIdentities(person).filter(Boolean).map(joinHan);
    const index=remaining.findIndex(variants=>variants.some(name=>names.includes(name)));
    if(index===-1)return false;
    remaining.splice(index,1);
  }
  return true;
}

function arxivReference(item) {
  const fromDOI = value => {
    const id = /^10\.48550\/arxiv\.(.+)$/i.exec(canonicalDOI(value))?.[1];
    return arxivID(id?.replace(/\.([a-z]{2})\//, (_, category) => `.${category.toUpperCase()}/`));
  };
  return (/^arxiv$/i.test(item.archive || '') && arxivID(item.archive_location)) || arxivID(item.URL)
    || fromDOI(item.DOI) || (Array.isArray(item.publication_links) && item.publication_links.map(fromDOI).find(Boolean));
}

function versionDate(issued) {
  const parts = issued?.['date-parts']?.[0];
  return Array.isArray(parts) && parts.length && Number.isInteger(parts[0])
    ? parts.map((value, index) => String(value).padStart(index ? 2 : 4, '0')).join('-') : '';
}

function registeredVersion(item, source) {
  const kind = { 'paper-conference': 'conference', 'article-journal': 'journal' }[item.type];
  const venue = (item['event-title'] || item['container-title'] || '').slice(0, 350);
  const doi = canonicalDOI(item.DOI);
  if (!kind || !venue || !doi) return null;
  const dates = item.publication_dates || {};
  const published = dates.published || dates.online || dates.print;
  const status = !published && dates.accepted ? 'accepted' : 'published';
  const date = published || dates.accepted || versionDate(item.issued);
  const year = item.event_year || Number(/\b(?:19|20)\d{2}\b/.exec(venue)?.[0] || date.slice(0, 4)) || undefined;
  return { kind, status, venue, ...(year ? { year } : {}), date, doi, source, url: `https://doi.org/${doi}`,
    ...(item['collection-title'] ? { series: item['collection-title'].slice(0, 200) } : {}) };
}

function versionTag({ kind, venue, year }) {
  if (kind === 'preprint') return '#预印本/arXiv';
  const label = (venue || '').replace(/[#/，,\p{C}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 175);
  if (!label) return '';
  const edition = year && !label.includes(String(year)) ? `${label} ${year}` : label;
  return `#${kind === 'conference' ? '会议' : '期刊'}/${edition}`;
}

async function publicationDraft(current, anchor, options) {
  const arxiv = options.arxiv || arxivReference(anchor) || arxivReference(current);
  const title = joinHan(normalizedIdentity(anchor.title));
  const matches = item => title === joinHan(normalizedIdentity(item?.title)) &&
    Array.isArray(item?.author) && sameAuthorList(anchor.author, item.author);
  if ((!arxiv && !canonicalDOI(anchor.DOI)) || title.length < 8 || !Array.isArray(anchor.author) || !anchor.author.length ||
      title !== joinHan(normalizedIdentity(current.title)) || current.author?.length && !matches(current)) return {};
  if (!arxiv && !registeredVersion(anchor, options.source)) return {};
  const { registry, preprints, reviews, warnings } = await publicationCandidates(anchor, { ...options, arxiv, matches });
  const incoming = [
    ...preprints.flatMap(record => {
      const arxiv = arxivID(record.archive_location);
      if (!arxiv) return [];
      const date = versionDate(record.issued);
      return [{ kind: 'preprint', status: 'posted', venue: 'arXiv', arxiv, ...(date ? { year: Number(date.slice(0, 4)) } : {}),
        date, source: 'arXiv', url: `https://arxiv.org/abs/${arxiv}` }];
    }),
    ...[anchor, ...registry].map(record => registeredVersion(record, record === anchor ? options.source || 'Crossref' : 'Crossref')).filter(Boolean),
    ...reviews,
  ];
  const patch = {};
  const previous = Array.isArray(current.publication_versions) ? current.publication_versions : [];
  const key = value => value?.doi || value?.arxiv || value?.url;
  const versions = new Map(previous.filter(key).map(version => [key(version), version]));
  const seen = new Set();
  for (const version of incoming) {
    const id = key(version);
    if (seen.has(id)) continue;
    seen.add(id);
    const saved = versions.get(id);
    if (saved?.status === 'published' && version.status === 'accepted') continue;
    if (saved || versions.size < 16) versions.set(id, version);
  }
  if (versions.size && !isDeepStrictEqual([...versions.values()], previous)) patch.publication_versions = [...versions.values()];
  const tags = Array.isArray(current.tags) ? current.tags : [];
  const newTags = [...new Set(incoming.map(versionTag).filter(Boolean))]
    .filter(tag => !tags.some(value => (typeof value === 'string' ? value : value?.tag) === tag));
  if (newTags.length && tags.length < 100) patch.tags = [...tags, ...newTags.slice(0, 100 - tags.length)];
  const fromDOI = [anchor, ...registry].find(record => record.type === 'paper-conference' &&
    canonicalDOI(record.DOI) && canonicalDOI(record.DOI) === canonicalDOI(current.DOI));
  if (fromDOI?.['event-title'] && (!current['container-title'] || current['container-title'] === fromDOI['collection-title']
      || current['container-title'] === fromDOI['container-title']) && ['article', 'chapter', 'paper-conference'].includes(current.type)) {
    for (const field of ['type', 'container-title', 'collection-title', 'event-title']) {
      if (fromDOI[field] && fromDOI[field] !== current[field]) patch[field] = fromDOI[field];
    }
  }
  const warning = arxiv && !incoming.some(version => version.kind !== 'preprint') &&
    (warnings.length ? '部分公开来源暂不可用，暂未核验到会议或期刊版本。' : '暂未查到可核验的会议或期刊版本。');
  return { patch, warning };
}

async function enrichImportedPreprint(result, record, arxiv, options) {
  const [item] = result.items || [];
  if (!arxiv || !item || !record?.title) return result;
  try {
    const { patch, warning } = await publicationDraft(item, record, { ...options.fetchOptions, arxiv, signal: options.signal });
    if (patch && Object.keys(patch).length) {
      result.items[0] = await core({ action: 'update', id: item.id, expected_modified: item.modified, metadata: patch }, options);
    }
    if (warning) result.warnings = [...(result.warnings || []), warning];
  } catch (error) {
    result.warnings = [...(result.warnings || []), `论文已导入，版本资料暂未更新：${String(error.message).slice(0, 180)}`];
  }
  return result;
}

function metadataDraft(current, fetched) {
  const item = structuredClone(current);
  const incoming = bibliographicMetadata(fetched);
  for (const [field,value] of Object.entries(incoming)) {
    // Rankings are user/import-sourced. An online lookup never replaces or adds
    // them, nor does it substitute a different author list for a manual list.
    if (field === 'journal_rankings' || missingMetadata(value) || field === 'DOI' && current.doi_status === 'not-applicable') continue;
    if (missingMetadata(item[field])) item[field] = structuredClone(value);
  }
  if (incoming.publication_dates && current.publication_dates) {
    for (const [field,value] of Object.entries(incoming.publication_dates)) {
      if (missingMetadata(item.publication_dates[field]) && !missingMetadata(value)) item.publication_dates[field] = value;
    }
  }
  if (current.author?.length && incoming.author?.length) {
    const matches = (left,right) => authorIdentities(left).some(name=>authorIdentities(right).includes(name));
    item.author = current.author.map(person=>{
      // 缺少名字的姓氏只在远端唯一匹配时补齐；已填写的名字不覆盖。
      if(person.family&&!person.given&&!person.literal){
        const family=normalizedIdentity(person.family);
        const candidates=incoming.author.filter(candidate=>normalizedIdentity(candidate.family)===family||candidate.literal&&(normalizedIdentity(candidate.literal).endsWith(' '+family)||normalizedIdentity(candidate.literal)===family));
        if(candidates.length===1&&current.author.filter(other=>normalizedIdentity(other.family)===family).length===1){const candidate=candidates[0];return {...structuredClone(person),...(candidate.literal?{literal:candidate.literal}:candidate.given?{given:candidate.given}:{}),...(missingMetadata(person.affiliation)&&candidate.affiliation?{affiliation:structuredClone(candidate.affiliation)}:{})};}
      }
      if (!missingMetadata(person.affiliation)) return structuredClone(person);
      const candidates = incoming.author.filter(candidate=>matches(person,candidate));
      const localMatches = current.author.filter(candidate=>matches(person,candidate));
      return candidates.length === 1 && localMatches.length === 1 && !missingMetadata(candidates[0].affiliation)
        ? {...structuredClone(person),affiliation:structuredClone(candidates[0].affiliation)} : structuredClone(person);
    });
  }
  if (Buffer.byteLength(JSON.stringify(item),'utf8') > 256 * 1024) throw new Error('补全后的资料超过 256 KiB；请先缩短较长字段，再刷新资料。');
  return item;
}

async function lookupMetadata(request, options, { forCitation = false, current } = {}) {
  if (typeof request.id !== 'string' || !request.id || request.id.length > 200) throw new Error('请选择一篇文献，再刷新资料。');
  current ??= await core({action:'get',id:request.id},options);
  const doi = canonicalDOI(current.DOI);
  const noDoi = current.doi_status === 'not-applicable' && !doi;
  const url = typeof current.URL === 'string' ? current.URL.trim() : '';
  let pdfLink = isDirectPDFURL(url);
  const knownPreprint = options.publicationLookup && (lookupType(current) === 'preprint' || /^10\.48550\/arxiv\./i.test(doi));
  const publishedOnly = !knownPreprint && (Boolean(current['container-title']) || ['article-journal','paper-conference','chapter','book'].includes(current.type));
  let arxivHint;
  if (pdfLink) try { arxivHint = arxivID(url); } catch { /* Unusable URLs are not lookup targets. */ }
  let target = doi || (!pdfLink && url) || arxivHint || (String(current.archive||'').toLowerCase()==='arxiv'&&current.archive_location);
  let detected=false;
  const warnings = [];
  if(!target&&!pdfLink&&current.pdf&&!noDoi){
    try {
      const probe=await core({action:'metadata_probe',id:request.id},options);
      target=probe.doi||probe.arxiv;detected=Boolean(target);
    } catch (error) {
      options.signal?.throwIfAborted();
      warnings.push(`未能从本地 PDF 核对标识符：${String(error.message).slice(0,160)}`);
    }
  }
  const allowTitle = !noDoi && (!forCitation || Boolean(current['container-title'] || current.parse?.verified));
  if (!target && !allowTitle) throw new Error('请在资料详情中填写缺失项，或添加 DOI／公开论文链接以补全。');
  const fetchOptions={timeoutMs:21000,...options.fetchOptions,signal:options.signal};
  const targetOptions=!doi&&allowTitle ? {...fetchOptions,timeoutMs:Math.min(fetchOptions.timeoutMs,8000)} : fetchOptions;
  let result=target?await resolveMetadata(target,targetOptions):{ warnings, provenance:{ kind:'metadata-refresh', requests:[] } };
  pdfLink ||= Boolean(result.pdf_url && target === url);
  const identity = normalizedIdentity(current.title);
  const fitsTitle = item => identity.length >= 8 && normalizedIdentity(item?.title) === identity;
  const fitsEdition = item => !publishedOnly || Boolean(item?.['container-title']) || (item?.type && item.type !== 'article');
  if (detected && (!fitsTitle(result.metadata) || !fitsEdition(result.metadata))) result.metadata=undefined;
  // A PDF URL, an unavailable landing page, or a landing page without a DOI
  // must not prevent the registered-title search for this one work.
  const explicitPreprint = options.publicationLookup && !doi && arxivID(target) && arxivID(result.metadata?.archive_location) && fitsTitle(result.metadata);
  if (!doi && allowTitle && (!result.metadata?.DOI && !explicitPreprint || !fitsTitle(result.metadata) || !fitsEdition(result.metadata))) {
    try {
      const byTitle = await resolveTitleMetadata(current.title,{...fetchOptions,publishedOnly});
      if (fitsTitle(byTitle.metadata) && fitsEdition(byTitle.metadata)) result=byTitle;
      else result = {...result, warnings:[...(result.warnings||[]),...byTitle.warnings]};
    } catch (error) {
      options.signal?.throwIfAborted();
      result.warnings = [...(result.warnings||[]),String(error.message).slice(0,160)];
    }
  }

  if (!result.metadata && target && options.translationServer) {
    // Optional loopback Zotero translation-server: translators supply candidate
    // metadata for identifiers/pages the primary path could not resolve. The
    // same identity gates apply; candidates that fail them are discarded.
    try {
      const client = createTranslationServerClient(typeof options.translationServer === 'string' ? { url: options.translationServer } : options.translationServer);
      const candidates = await client.lookup(target);
      const matched = candidates.find(item => doi ? canonicalDOI(item.DOI) === doi : normalizedIdentity(current.title).length >= 8 && normalizedIdentity(item.title) === normalizedIdentity(current.title));
      if (matched) {
        result.metadata = matched;
        result.warnings = [...(result.warnings || []), '元数据候选来自本机 translation-server，已通过身份核对。'];
        result.provenance = { target, provider: 'translation-server', fetched_at: new Date().toISOString() };
      } else if (candidates.length) {
        result.warnings = [...(result.warnings || []), 'translation-server 返回的条目未能通过 DOI 或题名核对，未采用。'];
      } else {
        result.warnings = [...(result.warnings || []), 'translation-server 没有找到可用条目。'];
      }
    } catch (error) {
      options.signal?.throwIfAborted();
      result.warnings = [...(result.warnings || []), `translation-server 不可用：${String(error.message).slice(0, 300)}`];
    }
  }
  if (!result.metadata) {
    const error = new Error(`未取得可用文献资料。请核对题名、DOI 或正式出版页面，也可以手工编辑。${result.warnings?.length?' '+result.warnings.join('；'):''}`);
    if (pdfLink) error.code = 'CITATION_PDF_LINK';
    throw error;
  }
  // Network latency must not put an older manual edit back into the editor.
  const latest = await core({action:'get',id:request.id},options);
  if (canonicalDOI(latest.DOI) !== doi || !doi && (latest.URL !== current.URL || latest.title !== current.title)) throw new Error('获取期间 DOI 或论文链接发生变化；请按最新资料重新刷新。');
  current = latest;
  if (doi) {
    if (canonicalDOI(result.metadata.DOI) !== doi) throw new Error('在线资料的 DOI 与当前文献不一致，未生成补全草稿；请核对当前 DOI。');
  } else {
    const title = normalizedIdentity(current.title);
    if (title.length < 8 || title !== normalizedIdentity(result.metadata.title)) throw new Error('在线题名与当前文献不能准确匹配，未生成补全草稿；请核对题名，或保存 DOI 后重试。');
  }
  const fetched = result.metadata;
  if (!fitsEdition(fetched)) {
    throw new Error('检索结果未能确认当前出版出处，请核对已发表版本的 DOI 或链接。');
  }
  if (forCitation && doi && fetched.title && normalizedIdentity(current.title) && normalizedIdentity(current.title) !== 'untitled' &&
      normalizedIdentity(current.title) !== normalizedIdentity(fetched.title)) {
    throw Object.assign(new Error('DOI 登记题名与当前文献不一致，请在资料详情核对。'), { code: 'CITATION_IDENTITY_CONFLICT' });
  }
  const preprintCandidate = explicitPreprint ? { ...fetched, DOI: undefined } : fetched;
  const item = metadataDraft(current, preprintCandidate);
  let publication = {};
  if (!forCitation && options.publicationLookup && current.doi_status !== 'not-applicable') {
    const hosts = result.provenance?.requests || [];
    const source = hosts.some(entry => entry.status === 200 && entry.url?.startsWith('https://api.crossref.org/')) ? 'Crossref'
      : hosts.some(entry => entry.status === 200 && entry.url?.startsWith('https://api.datacite.org/')) ? 'DataCite' : 'Publisher';
    publication = await publicationDraft(current, fetched, { ...fetchOptions, source });
    Object.assign(item, publication.patch);
  }
  if (forCitation) {
    if (pdfLink && fetched.URL && !isDirectPDFURL(fetched.URL)) item.URL = fetched.URL;
    if (fetched.type && fetched.type !== 'article' &&
        (!current.type || current.type === 'article')) item.type = fetched.type;
    if (current.title === 'Untitled' && fetched.title) item.title = fetched.title;
    if (current.parse?.field_sources?.author === 'pdf-info-author-literal' && fetched.author?.length) {
      item.author = fetched.author;
    } else if (Array.isArray(item.author) && fetched.author?.length) {
      item.author = item.author.map(person => {
        if (!person.literal || person.family) return person;
        const matches = fetched.author.filter(candidate => candidate.family && authorIdentities(candidate).includes(normalizedIdentity(person.literal)));
        if (matches.length !== 1) return person;
        const { literal, ...rest } = person;
        const { given, family, suffix } = matches[0];
        return { given, family, suffix, ...rest };
      });
    }
  }
  const changes = Object.fromEntries(Object.entries(bibliographicMetadata(item))
    .filter(([field, value]) => field !== 'journal_rankings' && !isDeepStrictEqual(value, current[field])));
  Object.assign(changes, publication.patch);
  return {item,changes,author_candidates:fetched.author||[],warnings:[...(result.warnings || []), ...(publication.warning ? [publication.warning] : [])],provenance:result.provenance};
}

/** Parse one reply per annotation. Returns null when the model answered with a
 * single combined text, so the caller can store it once instead of duplicating. */
export function splitFeedbackReplies(text, annotations) {
  const ids = annotations.map(annotation => annotation.id);
  const allowed = new Set(ids);
  const raw = String(text).trim().replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i, '$1');
  let value;
  try { value = JSON.parse(raw); } catch { return null; }
  const list = Array.isArray(value) ? value : Array.isArray(value?.replies) ? value.replies : null;
  if (!list) return null;
  if (!list.length || list.length > ids.length) throw new Error('模型返回的逐条回复数量与所选批注不符；未写入任何内容。');
  const seen = new Set(), replies = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') throw new Error('模型返回的逐条回复格式无效；未写入任何内容。');
    const annotation_id = item.annotation_id ?? item.annotationId ?? item.id;
    const comment = item.comment ?? item.text ?? item.reply;
    if (typeof annotation_id !== 'string' || !allowed.has(annotation_id)) throw new Error('模型回复引用了本次未提供的批注；未写入，以免回复错配。');
    if (typeof comment !== 'string' || !comment.trim()) throw new Error('模型返回了空回复；未写入任何内容。');
    if (comment.length > 8000) throw new Error('单条回复超过 8000 字符上限；未写入任何内容。');
    if (seen.has(annotation_id)) throw new Error('模型对同一条批注返回了多条回复；未写入任何内容。');
    seen.add(annotation_id);
    replies.push({ annotation_id, comment: comment.trim() });
  }
  return { replies, missing: ids.filter(id => !seen.has(id)) };
}

function citationIdentityMatches(item, local) {
  const doi = value => String(value || '').trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').toLowerCase();
  const paperDoi = doi(item.DOI), localDoi = doi(local.DOI);
  if (paperDoi && localDoi) return paperDoi === localDoi;
  const normalize = value => String(value || '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const title = normalize(item.title);
  if (!title || title !== normalize(local.title)) return false;
  const author = value => normalize(value?.author?.[0]?.family || value?.author?.[0]?.literal);
  const paperAuthor = author(item), localAuthor = author(local);
  return !paperAuthor || !localAuthor || paperAuthor === localAuthor;
}

async function insertLatexCitation(request, options) {
  const { id, paper_id, citekey, bibliography, expected_root, expected_binding_generation } = request;
  if (typeof id !== 'string' || !/^lt-[0-9a-f]{12}$/.test(id) ||
      typeof paper_id !== 'string' || !paper_id || paper_id.length > 160 ||
      typeof citekey !== 'string' || !citekey || citekey.length > 160 ||
      (bibliography !== undefined && (typeof bibliography !== 'string' || !bibliography || bibliography.length > 500))) {
    throw new Error('请选择有效的文献引用及项目书目。');
  }
  if (typeof expected_root !== 'string' || !Number.isSafeInteger(expected_binding_generation)) {
    throw new Error('请重新打开当前 LaTeX 项目后插入引用。');
  }
  const binding = { id, expected_root, expected_binding_generation };
  const item = await core({ action: 'get', id: paper_id }, options);
  if (item.citekey !== citekey) throw new Error('Paper Library 的引用键已变化，请重新搜索。');
  for (let attempt = 0; ; attempt++) {
    const snapshot = await core({ action: 'latex_citation_sources', ...binding }, options);
    const { resources, linked } = snapshot;
    const matches = await citationJob({ action: 'latex-citation-check', citekey, resources }, options);
    if (matches.length) {
      const local = matches[0];
      if (matches.length > 1 || local.citekey !== citekey || !citationIdentityMatches(item, local)) {
        throw new Error(`项目书目中已有重名或无法确认身份的引用键「${citekey}」。请先核对书目条目。`);
      }
      const target = resources.find(resource => resource.path === local.path);
      return { citekey, path: local.path, added: false, linked, resource: target.resource };
    }
    if (!bibliography && resources.length > 1) return { choices: resources.map(resource => resource.path) };
    const target = bibliography ? resources.find(resource => resource.path === bibliography) : resources[0];
    if (!target) throw new Error('所选书目已不在当前编译主文件的引用范围内，请重新选择。');
    const { text } = await citationJob({ action: 'cite', items: [item], format: target.format }, options);
    try {
      return await core({ action: 'latex_citation_append', ...binding, path: target.path, version: snapshot.version, entry: text, citekey }, options);
    } catch (error) {
      if (attempt || error.code !== 'LATEX_CITATION_CHANGED') throw error;
    }
  }
}

export async function dispatch(request, options = {}) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) throw new Error('请求必须是 JSON 对象。');
  const { library: ignoredLibrary, python: ignoredPython, ...safe } = request;
  if (safe.action === 'latex_citation_insert') return insertLatexCitation(safe, options);
  if (safe.action === 'citation_claim_extract') {
    if (typeof options.citationClaims !== 'function') throw Object.assign(new Error('提取引用描述需要已配置的模型。'), { code: 'CITATION_MODEL_REQUIRED', status: 409 });
    return options.citationClaims(safe, { signal: options.signal });
  }
  if (safe.action === 'paper_reveal') {
    if (typeof safe.id !== 'string' || !safe.id || safe.id.length > 200) throw Error('请先选择一篇附有 PDF 的文献。');
    const file = await core({ action: 'export_pdf', id: safe.id }, options);
    return revealPDF(file.path, { signal: options.signal });
  }
  if (['handwriting_get','handwriting_save','linked_handwriting_text'].includes(safe.action)) {
    if (Buffer.byteLength(JSON.stringify(safe), 'utf8') > 512 * 1024) throw new Error('手写便签超过 512 KiB，请缩短笔迹或文字。');
    return core(safe, options);
  }
  if (['paper_analysis_sources','paper_analysis_batch','paper_analysis_apply_metadata','companion_excerpt'].includes(safe.action)) {
    if (Buffer.byteLength(JSON.stringify(safe)) > 128 * 1024) throw new Error('所选论文整理请求超过预算。');
    return core(safe,options);
  }
  if (challengeActions.has(safe.action)) {
    // P1 scans PDFs; P3 aggregates saved drafts and writes exports/. Both are
    // explicit-scope requests, so the same 128 KiB admission guard applies.
    if (Buffer.byteLength(JSON.stringify(safe)) > 128 * 1024) throw new Error('难点请求超过预算；请缩小所选文献范围。');
    return core(safe, options);
  }
  if (safe.action === 'web_clip_import' || safe.action === 'web_clip_get') {
    const bytes = Buffer.byteLength(JSON.stringify(safe), 'utf8');
    if (safe.action === 'web_clip_import' && bytes > 12 * 1024 * 1024) throw new Error('网页剪藏请求超过 12 MiB；请缩小页面内容后重试。');
    if (safe.action === 'web_clip_get' && bytes > 64 * 1024) throw new Error('网页剪藏读取请求过大。');
    if (safe.action === 'web_clip_import') {
      const nested = safe.clip && typeof safe.clip === 'object' && !Array.isArray(safe.clip);
      const raw = nested ? safe.clip : safe;
      const hasBody = ['html', 'text', 'markdown', 'selection'].some(key => typeof raw[key] === 'string' && raw[key].trim());
      if (!hasBody && typeof raw.url === 'string' && raw.url.trim()) {
        const page = await fetchPublicWebpage(raw.url, { ...(options.fetchOptions || {}), signal: options.signal });
        const next = { ...raw, html: page.html, canonical_url: raw.canonical_url || page.url, source: raw.source || { kind: 'headless' } };
        if (nested) safe.clip = next; else Object.assign(safe, next);
      }
    }
    return core(safe, options);
  }
  if (libraryActions.has(safe.action) || safe.action === 'dataset_cite') {
    if (Buffer.byteLength(JSON.stringify(safe), 'utf8') > 1024 * 1024) throw new Error('库请求超过 1 MiB；请缩小选中材料。');
    if (safe.action === 'dataset_cite') {
      const result = await core({action:'dataset_cite',id:safe.id,release_id:safe.release_id},options);
      return { ...await citationJob({action:'cite',items:[result.item],format:safe.format || 'apa'},options), warnings:result.warnings || [] };
    }
    if (safe.action === 'resource_list') {
      const { _citation_cache, ...request } = safe;
      return core({ ...request, _citation_cache: options.catalogCitationCache }, options);
    }
    return core(safe, options);
  }
  if (safe.action === 'metadata_lookup') return lookupMetadata(safe,options);
  if (safe.action === 'paper_authors_lookup') return lookupPaperAuthors(safe, {
    request: (payload, signal) => core(payload, { ...options, signal }),
    fetchOptions: options.fetchOptions, signal: options.signal,
  });
  if (safe.action === 'catalog_doi_lookup') {
    if(typeof safe.id!=='string'||safe.id.length>160)throw Error('文献标识无效。');
    let doi, arxiv;
    const input=safe.identifier!==undefined?safe.identifier:safe.doi;
    if(safe.identifier!==undefined&&safe.doi!==undefined)throw Error('请一次输入一个 DOI 或预印本链接。');
    if(input!==undefined){
      try{
        if(typeof input!=='string'||!input.trim()||input.length>2048)throw Error();
        arxiv=arxivID(input);
        if(!arxiv)doi=normalizeDOI(input).toLowerCase();
      }catch{throw Error('请输入有效的 DOI、doi.org 链接或 arXiv 预印本链接 / 编号。');}
    }
    const key=JSON.stringify([options.library||defaultLibrary,safe.id,safe.kind==='dataset',arxiv?`arxiv:${arxiv}`:doi]);
    if(doiLookups.has(key))return doiLookups.get(key);
    if(doiLookups.size>=2)throw Error('DOI 查询繁忙，请稍后重试。');
    const lookup=fillDoi({...safe,doi,arxiv,identifier_input:typeof input==='string'?input.trim():undefined},options).finally(()=>doiLookups.delete(key));
    doiLookups.set(key,lookup);
    return lookup;
  }
  if (safe.action === 'venue_ranking_lookup') return lookupVenueRanking(safe);
  if (safe.action === 'models') return options.models ? options.models(options.signal) : { models: [], configured: false };
  if (safe.action === 'bibliography_build') {
    // Canonical on-disk bibliography + factual audit. Verification is explicit,
    // bounded and read-only: online records are compared, never written back.
    const kind = safe.include_datasets === false ? 'paper' : 'all';
    const verify = safe.verify === true;
    const verifyLimit = safe.verify_limit === undefined ? 25 : safe.verify_limit;
    if (!Number.isSafeInteger(verifyLimit) || verifyLimit < 1 || verifyLimit > 100) throw new Error('核验条数须为 1–100 的整数。');
    const texts = []; const items = []; let offset = 0, revision, bytes = 0;
    while (true) {
      const page = await core({ action:'resource_export', offset, limit:100, kind, ...(revision===undefined?{}:{expected_catalog_revision:revision}) }, options);
      revision = page.catalog_revision;
      bytes += Buffer.byteLength(JSON.stringify(page.items),'utf8');
      if (bytes > 24*1024*1024) throw new Error('引用目录超过 24 MiB，请先缩小条目资料。');
      items.push(...page.items);
      if (page.items.length) texts.push((await citationJob({ action:'cite', items:page.items, format:'biblatex' }, options)).text);
      if (page.done) break;
      if (!Number.isInteger(page.next_offset) || page.next_offset <= offset) throw new Error('引用目录分页未推进，构建已停止。');
      offset = page.next_offset;
    }
    if (!items.length) throw new Error('文献库为空，无法构建引用库。');
    const audit = await core({ action:'bibliography_audit' }, options);
    // Field-level comparison keeps every differing value explicit: catalog and
    // online values are both recorded, and a conflict never writes back.
    const compareField = (catalogValue, onlineValue, normalize) => {
      const catalog = String(catalogValue ?? '').trim(), online = String(onlineValue ?? '').trim();
      const c = normalize(catalog), o = normalize(online);
      if (!c && !o) return { validation_status: 'missing-both' };
      if (!c) return { validation_status: 'missing-catalog', online: online.slice(0, 300) };
      if (!o) return { validation_status: 'missing-online', catalog: catalog.slice(0, 300) };
      // Values are compared normalized but reported as stored/registered.
      return c === o ? { validation_status: 'match' } : { validation_status: 'conflict', catalog: catalog.slice(0, 300), online: online.slice(0, 300) };
    };
    const firstAuthor = value => Array.isArray(value) && value.length ? normalizedIdentity(value[0]?.family || value[0]?.literal || '') : '';
    const issuedYear = value => Number.isInteger(value?.['date-parts']?.[0]?.[0]) ? String(value['date-parts'][0][0]) : '';
    const verification = { requested: verify, checked: 0, provider_confirmed: 0, conflict: 0, unavailable: 0, results: [] };
    if (verify) {
      const candidates = items.filter(item => item.resource_kind === 'paper' && typeof item.DOI === 'string' && canonicalDOI(item.DOI));
      for (const item of candidates.slice(0, verifyLimit)) {
        options.signal?.throwIfAborted();
        const doi = canonicalDOI(item.DOI);
        const entry = { id: item.external_id, citekey: item['citation-key'] || item.id, doi, checked_at: new Date().toISOString() };
        try {
          const found = await resolveMetadata(doi, { ...options.fetchOptions, signal: options.signal });
          const online = found.metadata;
          const sourceUrl = found.provenance?.requests?.find(request => request.kind === 'metadata')?.url;
          try { entry.source = sourceUrl ? new URL(sourceUrl).hostname : undefined; } catch {}
          if (!online || canonicalDOI(online.DOI) !== doi) { entry.validation_status = 'unavailable'; verification.unavailable++; }
          else {
            entry.fields = [
              { field: 'title', ...compareField(item.title, online.title, normalizedIdentity) },
              { field: 'year', ...compareField(issuedYear(item.issued), issuedYear(online.issued), value => value) },
              { field: 'container-title', ...compareField(item['container-title'], online['container-title'], normalizedIdentity) },
              { field: 'first-author', ...compareField(firstAuthor(item.author), firstAuthor(online.author), value => value) },
            ];
            entry.validation_status = entry.fields.some(field => field.validation_status === 'conflict') ? 'conflict' : 'provider-confirmed';
            verification[entry.validation_status === 'conflict' ? 'conflict' : 'provider_confirmed']++;
          }
        } catch (error) { entry.validation_status = 'unavailable'; entry.error = String(error.message).slice(0, 300); verification.unavailable++; }
        verification.results.push(entry);
        verification.checked++;
      }
      verification.truncated = candidates.length > verifyLimit;
      verification.remaining = Math.max(0, candidates.length - verifyLimit);
    }
    const report = { ...audit, verification, bibliography: { count: items.length, kind } };
    const written = await core({ action:'bibliography_write', bib_text: texts.join('\n'), audit: report }, options);
    return { count: items.length, kind, ...written,
      conflicts: audit.citekey_conflict_count, doi_duplicates: audit.doi_duplicate_count,
      missing: Object.fromEntries(Object.entries(audit.missing).map(([field, value]) => [field, value.count])),
      doi_not_applicable: audit.doi_not_applicable.count,
      actionable: { lookup_by_url: audit.actionable.lookup_by_url.count, manual_only: audit.actionable.manual_only.count },
      pdf_missing: audit.totals.pdf_files_missing, verification,
      warnings: ['references.bib 保存引用元数据；文件、使用关联与知识正文不属于此格式。', ...(verification.truncated ? [`DOI 核验覆盖前 ${verifyLimit} 条，剩余 ${verification.remaining} 条未核验；请分批再次运行。`] : [])] };
  }
  if (safe.action === 'export_library') {
    const format = safe.format || 'biblatex';
    if (!['biblatex','csl-json'].includes(format)) throw new Error('整库导出支持 BibLaTeX 或 CSL JSON。');
    const texts = []; const records = []; let count = 0;
    let offset=0, revision, bytes=0;
    while (true) {
      const page = await core({action:'resource_export',offset,limit:100,...(revision===undefined?{}:{expected_catalog_revision:revision})}, options);
      revision=page.catalog_revision;
      const items=page.items;
      bytes+=Buffer.byteLength(JSON.stringify(items),'utf8');
      if(bytes>24*1024*1024) throw new Error('引用目录导出超过 24 MiB，请缩小条目资料。');
      count+=items.length;
      if(format==='csl-json') records.push(...items);
      else if(items.length) texts.push((await citationJob({action:'cite',items,format},options)).text);
      if(page.done) break;
      if(!Number.isInteger(page.next_offset)||page.next_offset<=offset) throw new Error('引用目录分页未推进，导出已停止。');
      offset=page.next_offset;
    }
    return {text:format==='csl-json'?JSON.stringify(records,null,2):texts.join('\n'),filename:format==='csl-json'?'library.json':'library.bib',mime:format==='csl-json'?'application/json':'application/x-bibtex',count,scope:'citation-metadata',warnings:format==='biblatex'?['BibLaTeX 保存引用信息；数据系列映射、文件、使用关联与知识正文不属于此格式。']:['CSL JSON 保存引用与数据版本身份；文件、使用关联与知识正文不属于此导出。']};
  }
  if (safe.action === 'cite') {
    if (!Array.isArray(safe.ids) || safe.ids.length < 1 || safe.ids.length > 500) throw new Error('请选择 1–500 篇文献。');
    if (safe.format === 'apa' && safe.prepare_metadata === true) {
      if (safe.ids.length !== 1) throw new Error('请逐篇核对并复制 APA 7 引用。');
      const [id] = safe.ids;
      let item = await core({ action: 'get', id }, options), lookupMessage = '', pdfLink = false;
      if (apaCopyReadiness(item).lookup || (!item.DOI && isDirectPDFURL(item.URL))) {
        try { ({ item } = await lookupMetadata({ id }, options, { forCitation: true, current: item })); }
        catch (error) {
          options.signal?.throwIfAborted();
          if (error.code === 'CITATION_IDENTITY_CONFLICT') throw error;
          pdfLink = error.code === 'CITATION_PDF_LINK';
          lookupMessage = String(error.message).slice(0, 300);
          // Use the latest local data even if an online source was unavailable.
          item = await core({ action: 'get', id }, options);
        }
      }
      const { missing } = apaCopyReadiness(item);
      if (!item.DOI && (pdfLink || isDirectPDFURL(item.URL))) missing.push('DOI 或已核对的出版页面');
      if (missing.length) return { prepared: true, missing_fields: missing, lookup_message: lookupMessage };
      const result = await citationJob({ action:'cite', items:[item], format:'apa' }, options);
      return { ...result, prepared: true };
    }
    const items = [];
    for (const id of safe.ids) items.push(await core({ action: 'get', id }, options));
    return citationJob({ action:'cite', items, format:safe.format }, options);
  }
  if (safe.action === 'ai_feedback') {
    if (!options.ai) throw new Error('AI 尚未连接。请在 DeepSeek Harness 中打开插件并选择已配置的模型。');
    const context = await core({ action: 'feedback_context', id: safe.id, annotation_ids: safe.annotation_ids }, options);
    if (!context.annotations?.length) throw new Error('请先添加批注，再生成反馈。');
    const provider = safe.provider || options.provider;
    const model = safe.model || options.model;
    if (!provider || !model) throw new Error('请先选择 AI 服务和模型。');
    const text = await options.ai({ prompt: context.prompt, provider, model, reasoningEffort: safe.reasoning_effort ?? options.reasoningEffort, signal: options.signal });
    if (typeof text !== 'string' || !text.trim()) throw new Error('模型没有返回反馈；批注已保留。');
    if (text.length > 28000) throw new Error('模型反馈超过保存上限，请缩小所选批注后重试。');
    const ids = context.annotations.map(a => a.id);
    const latest = await core({ action: 'feedback_context', id: safe.id, annotation_ids: ids }, options);
    if (JSON.stringify(latest.annotations) !== JSON.stringify(context.annotations)) throw new Error('生成期间批注发生变化；请重新生成以使用最新批注。');
    const common = { id: safe.id, model: `${provider}/${model}`, annotation_ids: ids, expected_context_hash: context.context_hash };
    if (context.annotations.length > 1) {
      // Several annotations were asked about together: each answer must land under
      // the annotation it addresses. A combined answer is saved once, never copied.
      const split = splitFeedbackReplies(text, context.annotations);
      if (!split) {
        const combined = await core({ action: 'save_feedback', text, ...common }, options);
        return { ...combined, combined: true, warnings: [...(combined.warnings || []), '模型没有按批注分别回复；已保存为一条合并反馈，没有复制到每条批注。'] };
      }
      const saved = await core({ action: 'save_feedback', replies: split.replies, ...common }, options);
      return { ...saved, ...(split.missing.length ? { warnings: [...(saved.warnings || []), `${split.missing.length} 条批注没有获得对应回复；可重新生成补齐。`] } : {}) };
    }
    return core({ action: 'save_feedback', text, ...common }, options);
  }
  if (['catalog_text_search', 'catalog_search_prepare'].includes(safe.action)) {
    if (Buffer.byteLength(JSON.stringify(safe)) > 4096) throw new Error('全文搜索请求过大，请重新输入关键词。');
    return core(safe, safe.action === 'catalog_search_prepare' ? { ...options, workerPriority: 'background' } : options);
  }
  if (['annotation_tags_update', 'annotation_tag_suggestions'].includes(safe.action)) {
    if (Buffer.byteLength(JSON.stringify(safe)) > 24 * 1024) throw new Error('批注标签请求超过大小上限。');
    return core(safe, options);
  }
  if (safe.action === 'annotation_favorites_list' && safe.view === 'notes' && safe.prepare === true) {
    return core(safe, { ...options, workerPriority: 'background' });
  }
  if (!actions.has(safe.action) && !projectActions.has(safe.action) && !externalActions.has(safe.action) && !latexActions.has(safe.action)) throw new Error('未知文献操作。');
  if (safe.action === 'import') {
    const sources=['path','doi','url','items','content_base64'].filter(key=>safe[key]!==undefined && safe[key]!==null && safe[key]!=='');
    if(sources.length!==1) throw new Error('请提供一种导入来源：PDF/文件路径、链接、DOI、元数据或上传文件。');
    const result=await enqueueImport(safe, options);
    if(options.onImported){try{result.analysis_queue=await options.onImported(result.items||[]);for(const item of result.analysis_queue||[])if(item.status==='failed')result.warnings=[...(result.warnings||[]),`文献已导入，自动整理未排队：${item.error}`]}catch(error){result.warnings=[...(result.warnings||[]),`文献已导入，自动整理未排队：${error.message}`]}}
    return result;
  }
  const result=await core(safe, options);
  if(safe.action==='attach'&&options.onImported){try{result.analysis_queue=await options.onImported([result])}catch(error){result.analysis_queue=[{status:'failed',error:error.message}]}}
  return result;
}
