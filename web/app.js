'use strict';

// Catalogs stay paginated; continuous reading retains at most three nearby PDF pages.
const $ = (id) => document.getElementById(id);
const catalogPageSizes = new Set([20, 40, 60, 100, 200]);
const state = {
  items: [], total: 0, libraryCount: 0, offset: 0, limit: 40, query: '', sort: 'modified', order: 'desc', archived: false, kind: 'all', type: '', favorite: false, tag: '', pendingImports: [], importQueue: false, active: null, tab: 'reader',
  page: 1, pageCount: 0, pageData: null, selection: null, annotations: [], noteOffset: 0, annotationOrder: 'position',
  models: [], harnessContext: null, modelTicket: 0, library: '', project: '', listTicket: 0, itemTicket: 0, pageTicket: 0, metadataDraft: null, openedId: null,
  pageWanted: null, pageRunning: false, pagePromise: null, annotationDraft: null, aiBusy: false,
};
let paperChatUI;
let workbenchUI;
let fieldRadarUI;
let organizationUI;
let knowledgeGraphUI;
let pdfReader;
let readingPanels;
let documentElementsUI;
let outlineUI;
let readerSearchUI;
let readingShell;
let languageUI;
let annotationTranslationAvailable = false, annotationCaptionAvailable = false;
const translatingAnnotations = new Set(), failedTranslations = new Set();
let resourceUI;
let knowledgeUI;
let analysisUI;
let settingsUI;
let challengeUI;
let boardUI;
let workspaceNavigationUI, scholarsUI, workspaceNavigationTransition = false;
let canvasNotesUI, canvasNotesContext = null, canvasNotesPending = false;
let latexUI;
let libraryLatexVersions;
let companionUI;
let annotationEditor;
let handwritingUI;
let linkedHandwritingUI;
let inkQueue;
let handwritingAvailable = false;
let preferences = {};
let durableReaderLoaded = false;
let readerStateReady = false;
const persistence = window.PaperLibraryLocalState?.create({api,onError:error=>toast(error.message || String(error),true)});
const floatingWindows = window.PaperFloatingWindows?.start({persistence});
const inkDiagnostics = window.PaperInkDiagnostics?.create({api});
let readerPaperId = null;
let readerRestore = null;
let restoringReader = false;
let initializedReader = false;
const intake = { pending: [], records: [], running: false, current: null, sequence: 0, total: 0, completed: 0, failed: 0, metadataOnly: 0, promise: null };
const relationNames = { related: '相关', supports: '支持', contradicts: '相矛盾', cites: '引用', tagged: '标签', tag: '标签', has_tag: '标签' };
const paperTypeLabel = item => window.PaperWorkbench?.typeLabel?.(item) || '文献';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
async function api(action, args = {}, options = {}) {
  let response;
  const speech = action === 'language_speech';
  // The server rejects excess requests before reading or dispatching them. Retry
  // only that explicit admission response; an uncertain mutation is never replayed.
  for (let attempt = 0; attempt < 5; attempt++) {
    response = await fetch(speech?'./language-speech':action.startsWith('state_')?'./state':'./api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(speech?args:{ action, ...args }),...(options.keepalive?{keepalive:true}:{}),...(options.signal?{signal:options.signal}:{}) });
    if (speech || response.status !== 429 || attempt === 4) break;
    await response.text();
    await new Promise(resolve => setTimeout(resolve, 250 * 2 ** attempt));
  }
  if (speech && response.ok && response.headers.get('content-type') === 'audio/wav') return response.blob();
  let data;
  try { data = await response.json(); } catch { throw new Error(`服务返回无法读取的响应（HTTP ${response.status}）。请刷新后重试。`); }
  if (!response.ok || !data.ok) {
    const error = new Error(typeof data.error === 'string' ? data.error : data.error?.message || `请求未完成（HTTP ${response.status}）`);
    error.status=response.status;error.code=data.code || data.error?.code;error.current=data.current || data.error?.current;error.generation_status=data.generation_status||data.error?.generation_status;error.retry_with_new_request=data.retry_with_new_request??data.error?.retry_with_new_request;throw error;
  }
  if(['annotate','annotation_update','annotation_style','annotation_delete','annotation_reselect','attach'].includes(action))organizationUI?.invalidateDistribution(args.id);
  if(action==='metadata_lookup'&&data.result?.citation_snapshot?.status==='found')refreshCitationCatalog();
  return data.result;
}
function errorAt(id, error) {
  const node = $(id); node.textContent = error?.message || String(error || ''); node.hidden = !error;
  if (error && id === 'detail-error') { const retry = el('button', 'button subtle', '重新读取'); retry.addEventListener('click', () => state.active?.pdf ? requestPage(state.page) : state.openedId && openPaper(state.openedId)); node.append(retry); }
}
let toastTimer;
function toast(message, isError = false) {
  clearTimeout(toastTimer); $('toast').textContent = message; $('toast').classList.toggle('error', isError); $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, isError ? 7000 : 3500);
}
function debounce(fn, delay = 220) { let timer; return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), delay); }; }
const refreshCitationCatalog = debounce(loadList, 450);
function tags(item) { return (item.tags || []).map((tag) => typeof tag === 'string' ? tag : tag.tag || tag.name || '').filter(Boolean); }
function authorName(author) { return window.PaperWorkbench?.authorName?.(author) || author.literal || [author.given, author.family].filter(Boolean).join(' ') || ''; }
function authors(item) { const full=(item.author||[]).map(authorName).filter(Boolean).join(' · ');return full?full+(window.PaperWorkbench?.incompleteAuthor?.(item)?'（姓名待补全）':''):'作者信息待补充'; }
function year(item) { return item.issued?.['date-parts']?.[0]?.[0] || item.year || ''; }
function title(item) { return item.title || '未命名文献'; }
function displayDate(value) { if (!value) return ''; const pdfDate = /^D:(\d{4})(\d{2})(\d{2})/.exec(String(value)); if (pdfDate) return `${pdfDate[1]}/${pdfDate[2]}/${pdfDate[3]}`; const date = new Date(value); return Number.isNaN(date.valueOf()) ? String(value) : date.toLocaleDateString('zh-CN'); }
function emptyState(heading, description) { const box = el('div', 'empty-state'); box.append(el('h3', '', heading), el('p', '', description)); return box; }
function preferenceKey() { return `paper-library:${state.library || 'default'}:auto-feedback`; }
function modelKey() { return `paper-library:${state.library || 'default'}:model`; }
function readPreference(key) { const value=preferences[key.split(':').at(-1)];return typeof value==='boolean'?String(value):value??null; }
function savePreference(key, value) { const name=key.split(':').at(-1);const stored=name.startsWith('auto-')?value==='true':value;preferences[name]=stored;void persistence?.patch('preferences',{[name]:stored}).catch(()=>{}); }
function openDialog(id) { const dialog = $(id); if (!dialog.open) dialog.showModal(); }
function closeDialog(id) { $(id).close(); }
function setBusy(form, busy) { form.querySelectorAll('button[type="submit"]').forEach((node) => { node.disabled = busy; }); form.classList.toggle('busy', busy); }

async function loadStatus() {
  try {
    const result = await api('status'); state.library = result.library || '';
    if(persistence){await persistence.migrateLegacy(()=>state.library);preferences=await persistence.get('preferences')||{};const backups=await api('state_list',{prefix:'migration:',offset:0,limit:1});if($('legacy-draft-export'))$('legacy-draft-export').hidden=!backups.records?.length;}
    $('library-status').textContent = '本地文献库'; $('library-status').title = state.library;
    $('item-count').textContent = result.count ?? '0';
    state.libraryCount = result.count || 0; state.importQueue = result.import_queue === true; renderWelcome();
    state.paperDatasetSearch = result.paper_dataset_search === true;
    $('auto-feedback').checked = readPreference(preferenceKey()) === 'true';
    paperChatUI?.setAvailable(result.paper_conversations);
    paperChatUI?.setHostCompanion(result.realtime_companion);
    companionUI?.setAvailable(result.realtime_companion);
    languageUI?.setAvailable(result.language_learning);
    annotationTranslationAvailable = result.language_learning === true;
    annotationCaptionAvailable = result.annotation_caption === true;
    handwritingAvailable = result.handwriting_recognition === true;
    knowledgeUI?.setAvailable(result.knowledge_generation);
    void analysisUI?.setAvailable(result.paper_analysis);
    challengeUI?.setAvailable(result.challenge_mining);
    // The board is a local-only surface: it appears once the host advertises it.
    $('board-open').hidden = result.whiteboard !== true;
    setProjectsAvailable(result.projects === true);
    void settingsUI?.refresh();
  } catch (error) { $('library-status').textContent = '连接未完成'; errorAt('library-error', error); }
}
let catalogLoaded = false, catalogInitialization;
const importWatch = { timer: null, busy: false, activity: null, signature: '', jobs: new Map() };
async function loadList() {
  catalogSearchUI?.syncProject();
  const ticket = ++state.listTicket;
  errorAt('library-error', null);
  if (!state.items.length) $('paper-list').replaceChildren(el('div', 'loading', '正在检索文献…'));
  try {
    const result = await api('catalog_resource_list', { kind: state.kind, query: state.query, limit: state.limit, offset: state.offset, sort: state.sort, order: state.order, archived: state.archived, favorite: state.favorite, tag: state.tag, ...(state.project ? { project: state.project } : {}), ...(state.type ? { type: state.type } : {}) });
    if (ticket !== state.listTicket) return;
    // Removing a star/tag can empty the last filtered page; return to the last
    // existing page rather than showing an impossible range such as 41–40.
    if(!result.items?.length&&state.offset>0&&state.offset>=result.total){state.offset=Math.max(0,Math.floor(((result.total||1)-1)/state.limit)*state.limit);return loadList();}
    state.items = result.items || []; state.total = result.total || 0;
    catalogLoaded = true;
    if (result.active_count !== undefined) { state.libraryCount = result.active_count; $('item-count').textContent = result.active_count; }
    if (typeof result.catalog_activity === 'string') importWatch.activity = result.catalog_activity;
    renderList();
  } catch (error) {
    if (ticket !== state.listTicket) return;
    errorAt('library-error', error);
    if (!state.items.length) $('paper-list').replaceChildren(emptyState('暂时无法读取文献', '检索条件已保留。使用右上方刷新按钮重试。'));
  }
}
function pendingImportsVisible() {
  return state.offset === 0 && !state.query && !state.archived && !state.project && !state.favorite && !state.tag && !state.type && state.kind === 'all';
}
function pendingImportLabel(job) {
  if (job.status === 'completing') return '正在更新文献列表…';
  if (job.kind === 'url') return job.status === 'processing' ? '正在获取 arXiv PDF，完成后自动更新…' : '等待获取 arXiv PDF…';
  return job.status === 'processing' ? '正在解析 PDF，完成后自动更新…' : '已保存，等待后台解析…';
}
function pendingImportCard(job) {
  const card = el('div', 'paper-card pending-import');
  card.setAttribute('aria-busy', 'true');
  card.setAttribute('role', 'status');
  card.title = `${job.title || job.filename || 'PDF'}\n后台导入中，完成后自动更新`;
  card.append(el('h3', '', job.title || job.filename || (job.kind === 'url' ? 'arXiv PDF' : '正在导入的 PDF')));
  card.append(el('div', 'pending-import-status', pendingImportLabel(job)));
  for (const className of ['pending-import-skeleton pending-author', 'pending-import-skeleton pending-meta']) {
    const bar = el('div', className);
    bar.setAttribute('aria-hidden', 'true');
    card.append(bar);
  }
  return card;
}
function stopImportWatch() {
  if (importWatch.timer) clearTimeout(importWatch.timer);
  importWatch.timer = null;
}
function scheduleImportWatch(delay) {
  stopImportWatch();
  if (!state.importQueue || ENTRY_VIEW !== 'library' || document.visibilityState === 'hidden') return;
  importWatch.timer = setTimeout(() => { importWatch.timer = null; void pollImportWatch(); }, delay);
}
function ensureImportWatch() {
  if (!state.importQueue || ENTRY_VIEW !== 'library' || importWatch.busy || importWatch.timer) return;
  scheduleImportWatch(0);
}
async function pollImportWatch() {
  if (importWatch.busy) return;
  if (!state.importQueue || ENTRY_VIEW !== 'library' || document.visibilityState === 'hidden') { importWatch.timer = null; return; }
  importWatch.busy = true;
  try {
    const result = await api('import_queue_list', { limit: 50 });
    const jobs = Array.isArray(result?.jobs) ? result.jobs : [];
    const previous = importWatch.jobs;
    const current = new Map(jobs.map(job => [job.id, job]));
    const active = jobs.filter(job => job.status === 'queued' || job.status === 'processing');
    const completing = [];
    for (const job of jobs) {
      const before = previous.get(job.id);
      if (before?.status !== 'queued' && before?.status !== 'processing') continue;
      if (job.status === 'succeeded') completing.push(job);
      if (job.status === 'failed') toast(`${job.title || job.filename || 'PDF'} 后台导入失败${job.error ? `：${job.error}` : ''}`, true);
    }
    importWatch.jobs = current;
    const activity = typeof result?.catalog_activity === 'string' ? result.catalog_activity : null;
    const activityChanged = activity !== null && importWatch.activity !== null && activity !== importWatch.activity;
    if (activity !== null) importWatch.activity = activity;
    const signature = active.map(job => `${job.id}:${job.status}:${job.kind}:${job.title || ''}:${job.target_item_id || ''}`).join('|');
    const activeChanged = signature !== importWatch.signature;
    importWatch.signature = signature;
    if (completing.length) {
      state.pendingImports = [...active, ...completing.map(job => ({ ...job, status: 'completing' }))];
      renderList();
      await loadList();
      state.pendingImports = active;
      renderList();
    } else {
      if (activeChanged) {
        state.pendingImports = active;
        renderList();
      }
      if (activityChanged) await loadList();
    }
  } catch { /* The catalog remains usable; retry on the next interval. */ }
  finally {
    importWatch.busy = false;
    scheduleImportWatch(state.pendingImports.length ? 1000 : 2000);
  }
}
function renderList() {
  const fragment = document.createDocumentFragment();
  const pendingPdfItems = new Set();
  const pendingCards = [];
  if (pendingImportsVisible()) {
    const itemIds = new Set(state.items.map(item => item.id));
    for (const job of state.pendingImports) {
      if (job.kind === 'url' && job.target_item_id && itemIds.has(job.target_item_id)) pendingPdfItems.add(job.target_item_id);
      else if (!job.item_id || !itemIds.has(job.item_id)) pendingCards.push(job);
    }
  }
  const pendingCardNodes = pendingCards.map(pendingImportCard);
  for (const node of pendingCardNodes) fragment.append(node);
  for (const item of state.items) {
    const selected=state.active?.id === item.id || state.catalogSlideId === item.id;
    const pendingPdf = pendingPdfItems.has(item.id) && item.pdf !== true;
    const card = el('button', `paper-card${selected ? ' selected' : ''}`);
    card.title=item.resource_kind==='slides' ? `${title(item)}\n演示文稿 · ${item.slide_count} 页` : [title(item),[authors(item),year(item)].filter(Boolean).join(' · '),item['container-title'],item.citekey].filter(Boolean).join('\n');
    if (pendingPdf) card.title += '\nPDF 后台导入中，完成后自动更新';
    card.type = 'button'; card.dataset.id = item.id; card.dataset.resourceKind = item.resource_kind || 'paper'; card.setAttribute('aria-pressed', String(selected));
    // Papers can be dragged straight onto the whiteboard; datasets are not board material.
    if ((item.resource_kind || 'paper') === 'paper') {
      card.draggable = true;
      card.addEventListener('dragstart', event => {
        const payload = JSON.stringify({ id: item.id, title: title(item), year: year(item), citekey: item.citekey });
        event.dataTransfer?.setData('application/x-paper-library-paper', payload);
        event.dataTransfer?.setData('text/plain', title(item));
        if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copy';
      });
    }
    card.append(el('h3', '', title(item)), el('p', '', item.resource_kind==='slides' ? `${item.slide_count} 页` : `${item.resource_kind === 'dataset' ? item.publisher || '发布者未提供' : authors(item)}${year(item) ? ` · ${year(item)}` : ''}`));
    card.append(el('p', 'card-journal', item.resource_kind === 'slides' ? '演示文稿' : item.resource_kind === 'dataset' ? '数据集' : item['container-title'] || paperTypeLabel(item)));
    const footer = el('div', 'card-footer');
    if (item.resource_kind === 'dataset') footer.append(el('span', 'chip', '数据集'));
    if (item.resource_kind === 'slides') footer.append(el('span', 'chip', '演示文稿'));
    if (pendingPdf) footer.append(el('span', 'pdf-chip pending-import-chip', 'PDF 导入中…'));
    else if (item.pdf) footer.append(el('span', 'pdf-chip', 'PDF'));
    else if (item.web_clips?.length) footer.append(el('span', 'pdf-chip', '网页快照'));
    if (item.journal_rankings?.length) footer.append(el('span', 'chip', window.PaperWorkbench?.ranking(item)));
    if (item.citekey) footer.append(el('span', 'card-key', item.citekey));
    if(item.resource_kind==='dataset')for (const tag of tags(item).slice(0, 3)) footer.append(el('span', 'chip', tag));
    if (!footer.children.length) footer.append(el('span', 'chip', item.citekey || paperTypeLabel(item)));
    card.append(footer);
    if(organizationUI && (!item.resource_kind || item.resource_kind==='paper')){const entry=el('article',`paper-entry${selected?' selected':''}`);entry.append(card,organizationUI.actions(item,{compact:true}));fragment.append(entry);}else fragment.append(card);
  }
  if (!state.items.length && !pendingCardNodes.length) fragment.append(emptyState('没有匹配的条目', state.project && state.kind==='slides' ? '演示文稿不属于阅读项目；切回全部条目查看。' : state.query ? '试试更短的检索词。' : '导入文献或数据集，或新建演示文稿。'));
  $('paper-list').replaceChildren(fragment);
  $('search-summary').textContent = state.query || state.favorite || state.tag ? `筛选结果 · ${state.total}` : '全部条目';
  if (!state.query && !state.archived && !state.project && !state.favorite && !state.tag && !state.type && state.kind === 'all') { $('item-count').textContent = state.total; state.libraryCount = state.total; }
  organizationUI?.sync();
  renderWelcome();
  if(typeof refreshBoardShelf==='function')void refreshBoardShelf();
  $('list-range').textContent = state.total ? `${state.offset + 1}–${Math.min(state.offset + state.limit, state.total)} / ${state.total}` : '0 条';
  $('previous-list').disabled = state.offset === 0;
  $('next-list').disabled = state.offset + state.limit >= state.total;
  workbenchUI?.render();
}
function renderWelcome() {
  $('welcome-import').textContent = state.libraryCount ? '选择文献，继续阅读 ↗' : '打开文献库 ↗';
  document.querySelector('.welcome > p:not(.eyebrow)').textContent = state.libraryCount ? '从文献库选择一篇论文，标记值得追问的段落，再把文献之间的联系串起来。' : '导入论文，标记值得追问的段落，再把文献之间的联系串起来。';
}
function clearPage() {
  if (annotationRangeEdit) closeRangeEdit();
  pdfReader?.clear();
  state.pageData = null; $('page-image').removeAttribute('src'); $('word-layer').replaceChildren(); $('pdf-page').hidden = true;
  clearSelection();
}
function readerSurfaceActive() { return !latexUI?.isOpen() && !boardUI?.isOpen(); }
function cancelReaderOpening() { ++state.itemTicket; ++state.pageTicket; state.pageWanted = null; readerStateReady = false; }
function publishPaperWorkspace(item) {
  if (!item || workspaceNavigationTransition || !readerSurfaceActive()) return;
  workspaceNavigationUI?.setCurrent({ kind: 'paper', id: item.id, title: title(item) });
}
async function openPaper(id, { background = false } = {}) {
  const mayRestore = () => readerSurfaceActive() && (!workspaceNavigationUI || workspaceNavigationUI.state().section === 'paper');
  if (background && !mayRestore()) return;
  if(linkedHandwritingUI?.session()?.paperId!==id && linkedHandwritingUI?.session() && !await linkedHandwritingUI.finish())return;
  if (background && !mayRestore()) return;
  // A deliberate paper open leaves the writer through its existing save guard;
  // delayed restoration must never take over the surface the user just chose.
  if (latexUI?.isOpen()) { await latexUI.close(); if (latexUI.isOpen()) return; }
  state.catalogSlideId=null;state.catalogSlideTitle=null;
  // Opening a paper takes over the detail column the board occupies; the board settles
  // its pending edits and is left without stealing focus from the chosen paper.
  if (boardUI?.isOpen() && !await boardUI.close({ focus: false })) return;
  if (!readerSurfaceActive()) return;
  resourceUI?.hide(); knowledgeUI?.hide();
  publishReaderState();
  readerStateReady=false;
  readerPaperId = null;
  paperChatUI?.visible(false);
  workbenchUI?.setTable(false);
  const ticket = ++state.itemTicket;
  const current = () => ticket === state.itemTicket && readerSurfaceActive();
  state.openedId = id;
  ++state.pageTicket; state.pageWanted = null; clearPage(); state.annotations = []; state.annotationsTruncated = false; state.noteOffset = 0;
  $('annotation-list').replaceChildren(); $('annotation-count').textContent = ''; $('feedback-list').replaceChildren(); $('feedback-status').textContent = ''; knowledgeGraphUI?.clear(); $('download-pdf').hidden = true; $('open-in-pane').hidden = true;
  errorAt('detail-error', null);
  document.querySelector('.workspace').classList.add('show-detail');
  $('welcome').hidden = true; $('paper-detail').hidden = false;
  $('paper-title').textContent = '正在打开文献…'; $('paper-authors').textContent = ''; $('paper-tags').replaceChildren(); $('paper-file-meta').hidden = true;
  state.active = null; state.selection = null; state.page = 1; state.pageCount = 0;resourceUI?.syncPaper?.();
  void languageUI?.paperChanged(null);
  workbenchUI?.header();
  $('reader-content').hidden = true; $('no-pdf').hidden = true;
  try {
    const item = await api('get', { id }); if (!current()) return;
    state.active = item; renderPaperHeader(); renderList(); resourceUI?.sync();
    workbenchUI?.paperChanged(item); readingPanels?.paperChanged(item);outlineUI?.sync();resourceUI?.syncPaper?.();
    const chatOpening=paperChatUI?.paperOpened(item);
    void languageUI?.paperChanged(item);
    readerPaperId = item.id;
    const savedReader=await persistence?.get(`reader:${item.id}`);
    if(!current())return;
    await switchTab('reader');
    await chatOpening;
    if(!current())return;
    readerStateReady=true;
    if(savedReader&&!restoringReader)await applyReaderSnapshot(savedReader,false);
    if(!current())return;
    if (item.pdf) loadAnnotations(id); else renderAnnotations(); loadFeedback(id);
    publishReaderState({ rememberOpen: !background });
    publishPaperWorkspace(item);
    return ticket;
  } catch (error) { if (current()) { $('paper-title').textContent = '文献未能打开'; errorAt('detail-error', error); } }
}
async function openResource(item){
  if(!item)return;
  if(item.resource_kind==='slides'){
    if(!/^pd-[a-f0-9]{32}$/.test(item.id))return;
    const embedded=window.parent!==window, ticket=state.itemTicket;
    const pending=embedded?null:window.open('about:blank','_blank');
    if(!embedded&&!pending){toast('浏览器阻止了新窗口，请允许弹出窗口后重试。',true);return;}
    if(pending)pending.opener=null;
    try {
      if(linkedHandwritingUI?.session() && !await linkedHandwritingUI.finish()){pending?.close();return;}
      if(ticket!==state.itemTicket){pending?.close();return;}
      if(embedded)window.parent.postMessage({type:'paper-library:open-slides',version:1,id:item.id},window.location.origin);
      else pending.location.href=`./slides.html?project=${encodeURIComponent(item.id)}`;
    } catch(error){pending?.close();toast(error.message||'无法打开演示文稿。',true);return;}
    publishReaderState();readerStateReady=false;readerPaperId=null;++state.itemTicket;++state.pageTicket;state.pageWanted=null;clearPage();
    state.active=null;state.openedId=null;state.catalogSlideId=item.id;state.catalogSlideTitle=title(item);
    resourceUI?.hide();knowledgeUI?.hide();paperChatUI?.visible(false);knowledgeGraphUI?.clear();
    $('paper-detail').hidden=true;$('welcome').hidden=false;
    workbenchUI?.paperChanged(null);workbenchUI?.header();readingPanels?.paperChanged(null);outlineUI?.sync();void languageUI?.paperChanged(null);readingShell?.sync();resourceUI?.sync();renderList();
    return;
  }
  state.catalogSlideId=null;state.catalogSlideTitle=null;
  if(item.resource_kind==='dataset')return workspaceNavigationUI?.navigate({kind:'dataset',id:item.id,title:item.title})??resourceUI?.open(item.id);
  return openPaper(item.id);
}function renderPaperHeader() {
  const item = state.active; if (!item) return;
  publishPaperTabLabel();
  $('paper-title').textContent = title(item);
  const details = [authors(item), year(item), item['container-title']].filter(Boolean);
  $('paper-authors').textContent = details.join(' · ');
  $('paper-type').textContent = `${paperTypeLabel(item)}${item.citekey ? ` / ${item.citekey}` : ''}`;
  $('paper-tags').replaceChildren(...(organizationUI?[organizationUI.actions(item)]:tags(item).map((tag) => el('span', 'chip', tag))));
  const fileNotes = [item.pdf_filename ? `PDF：${item.pdf_filename}` : '', item.parse?.needs_review ? '自动识别的文献资料待核对' : ''].filter(Boolean);
  $('paper-file-meta').textContent = fileNotes.join(' · '); $('paper-file-meta').hidden = !fileNotes.length; $('paper-file-meta').classList.toggle('needs-review', Boolean(item.parse?.needs_review));
  $('download-pdf').hidden = !item.pdf; $('download-pdf').href = `./pdf/${encodeURIComponent(item.id)}`;
  $('open-in-pane').hidden = window.parent === window;
  $('no-pdf').hidden = Boolean(item.pdf); $('reader-content').hidden = !item.pdf;
  if (!item.pdf) {
    const snapshot = Boolean(item.web_clips?.length), heading = $('no-pdf').querySelector('h3'), copy = $('no-pdf').querySelector('p'), attach = $('attach-open');
    if (heading) heading.textContent = snapshot ? '网页快照已保存' : '添加 PDF，开始精读';
    if (copy) copy.textContent = snapshot ? 'HTML 与 Markdown 正文保存在资料库中；无需 PDF，仍可作为知识来源、引用和关联。' : '文献资料已保存。关联本地 PDF 后，即可逐页阅读、批注与反馈。';
    if (attach) attach.textContent = snapshot ? '补充 PDF' : '关联 PDF';
  }
  workbenchUI?.header();
  readingShell?.sync();
  languageUI?.sync();
  analysisUI?.sync();
  // The ribbon badges describe this paper, so they follow the header rather than the tab.
  syncPaperBoardControls();
  void syncPaperProjectCount();
}
async function switchTab(tab) {
  if (tab === 'annotations' && canvasNotesContext && boardUI?.isOpen()) { await openCanvasNotes(canvasNotesContext); return; }
  if (state.active?.resource_kind === 'dataset') return;
  if (typeof knowledgeUI !== 'undefined') knowledgeUI?.hide();
  if (workbenchUI?.isTable() && state.active && !state.active.archived) {
    if (readerPaperId !== state.active.id || $('paper-detail').hidden || (state.active.pdf && !state.pageData)) { const id=state.active.id; await openPaper(id); if(state.active?.id!==id)return; }
    else workbenchUI.setTable(false);
  }
  state.tab = tab;
  for (const node of document.querySelectorAll('.tab')) { const selected = node.dataset.tab === tab; node.classList.toggle('active', selected); if (selected) node.setAttribute('aria-current', 'page'); else node.removeAttribute('aria-current'); }
  if (readingPanels) {
    $('reading-workspace').hidden = tab === 'graph'; $('reader-tab').hidden = false; $('graph-tab').hidden = tab !== 'graph';
    if (tab === 'annotations') readingPanels.show('annotations');
    if (tab === 'conversation') readingPanels.openConversation ? readingPanels.openConversation() : readingPanels.show('chat');
    paperChatUI?.visible(tab !== 'graph' && readingPanels.visible('chat') && !workbenchUI?.isTable());
  } else {
    for (const name of ['reader', 'annotations', 'conversation', 'graph']) $(`${name}-tab`).hidden = name !== tab;
    paperChatUI?.visible(tab === 'conversation');
  }
  workbenchUI?.header();
  readingShell?.setContext(tab);
  if (!state.active) return;
  const tabPaperId=state.active.id;
  if (tab !== 'graph' && state.active.pdf && !state.pageData) await requestPage(state.page);
  if(state.active?.id!==tabPaperId||state.tab!==tab)return;
  if (tab === 'annotations') {
    if (state.active.pdf) await loadAnnotations(tabPaperId); else renderAnnotations();
    if(state.active?.id!==tabPaperId||state.tab!==tab)return;
    loadFeedback(tabPaperId); if (!paperChatUI?.available() && !currentHarnessRoute() && !state.models.length) loadModels();
  }
  if (tab === 'graph') await loadGraph();
  publishReaderState();
}
function requestPage(page) {
  if (!state.active?.pdf) return;
  const next = Math.max(1, Math.min(Number(page) || 1, state.pageCount || Infinity));
  if (pdfReader) {
    return (pdfReader.getSnapshot().paperId === state.active.id ? pdfReader.goTo(next) : pdfReader.open(state.active, {page:next}))
      .catch(error => { readingShell?.status(error.message, true); return false; });
  }
  state.pageWanted = { id: state.active.id, page: next, ticket: ++state.pageTicket };
  clearPage();
  if (state.pageRunning) return state.pagePromise;
  state.pageRunning = true;
  state.pagePromise = renderPageQueue();
  return state.pagePromise;
}
function advancePage(delta){
  const pending=pdfReader?.advance?pdfReader.advance(delta):requestPage(state.page+delta);
  return pending?.catch(error=>{readingShell?.status(error.message,true);return false;});
}
async function refreshPage(page) {
  if (!state.active?.pdf) return;
  if (pdfReader) return pdfReader.refresh(page);
  return requestPage(page || state.page);
}
async function renderPageQueue() {
  try {
    // Serialize page renders even when the user switches documents rapidly.
    while (state.pageWanted) {
      const wanted = state.pageWanted; state.pageWanted = null;
      $('page-loading').hidden = false; $('previous-page').disabled = true; $('next-page').disabled = true;
      try {
        const pageData = await api('page', { id: wanted.id, page: wanted.page, scale: 1.25 });
        if (wanted.ticket !== state.pageTicket || wanted.id !== state.active?.id) continue;
        state.page = pageData.page; state.pageCount = pageData.page_count;
        state.pageData = { width: pageData.width, height: pageData.height }; // Never retain the image or word array twice.
        $('page-number').value = state.page; $('page-number').max = state.pageCount; $('page-total').textContent = `/ ${state.pageCount}`;
        $('page-image').src = `data:image/png;base64,${pageData.image}`;
        $('pdf-page').hidden = false; renderWords(pageData.words || [], pageData.width, pageData.height);
        readingShell?.status(pageData.words?.length ? '' : '这一页没有可选择的文字，可能是扫描页面。你仍可添加页批注。', false, {scope:'page'});
        errorAt('detail-error', null);
        publishReaderState();
      } catch (error) { if (wanted.ticket === state.pageTicket && wanted.id === state.active?.id) errorAt('detail-error', error); }
    }
  } finally {
    state.pageRunning = false; state.pagePromise = null; $('page-loading').hidden = true;
    $('previous-page').disabled = state.page <= 1; $('next-page').disabled = !state.pageCount || state.page >= state.pageCount;
  }
}
function renderWords(words, width, height) {
  const fragment = document.createDocumentFragment();
  for (const word of words) {
    if (!Array.isArray(word) || word.length < 5) continue;
    const [x0, y0, x1, y1, text] = word;
    const span = el('span', 'pdf-word', `${text} `);
    span.dataset.rect = JSON.stringify([x0, y0, x1, y1]);
    span.style.left = `${x0 / width * 100}%`; span.style.top = `${y0 / height * 100}%`;
    span.style.width = `${(x1 - x0) / width * 100}%`; span.style.height = `${(y1 - y0) / height * 100}%`;
    span.dataset.height = y1 - y0; fragment.append(span);
  }
  $('word-layer').replaceChildren(fragment); sizeWordLayer();
}
function sizeWordLayer() {
  if (!state.pageData) return;
  const scale = $('pdf-page').clientWidth / state.pageData.width;
  for (const span of $('word-layer').children) span.style.fontSize = `${Number(span.dataset.height) * scale * .85}px`;
}
new ResizeObserver(sizeWordLayer).observe($('pdf-page'));
function readSelection() {
  const selection = window.getSelection(); if (!selection?.rangeCount || selection.isCollapsed || !state.pageData) return;
  if (!$('word-layer').contains(selection.anchorNode) || !$('word-layer').contains(selection.focusNode)) return;
  const words = [];
  for (const node of $('word-layer').children) if (selection.containsNode(node, true)) words.push(node);
  if (!words.length) return;
  const rects = [];
  for (const word of words) {
    const rect = JSON.parse(word.dataset.rect); const last = rects.at(-1);
    // Merge adjacent words on one line; keep columns and separate lines distinct.
    const height = rect[3] - rect[1];
    if (last && Math.abs(last[1] - rect[1]) < 2 && Math.abs(last[3] - rect[3]) < 2 && rect[0] >= last[2] - 2 && rect[0] - last[2] < height * 1.5) { last[2] = Math.max(last[2], rect[2]); last[1] = Math.min(last[1], rect[1]); last[3] = Math.max(last[3], rect[3]); }
    else rects.push(rect);
  }
  const text = words.map((node) => node.textContent.trim()).join(' ');
  if (rects.length > 200 || text.length > 20000) { state.selection = null; $('selection-tools').hidden = true; toast('选择范围超过单次批注上限。请缩小到较短的段落后重试；当前尚未保存批注。', true); return; }
  state.selection = { id: state.active.id, page: state.page, text, rects };
  $('selection-count').textContent = `第 ${state.page} 页 · ${words.length} 个词`;
  $('selection-preview').textContent = state.selection.text; $('selection-tools').hidden = false;
}
let annotationRangeEdit=null;
function clearSelection() {
  state.selection = null;
  $('selection-tools').hidden = true;
  if (typeof pdfReader !== 'undefined') pdfReader?.clearSelectionDraft?.();
  window.getSelection()?.removeAllRanges();
}
function showReaderSelection(selection, intent, temporary = false) {
  if (!selection) { clearSelection(); publishReaderState(); return; }
  if (selection.id && selection.id !== state.active?.id) return;
  state.selection={...selection,id:state.active.id,intent,...(temporary ? {temporary:true} : {})};
  $('selection-count').textContent=selection.segments
    ? `第 ${selection.page}–${selection.segments.at(-1).page} 页 · 已选择文字`
    : `第 ${selection.page} 页 · 已选择文字`;
  const preview = $('selection-preview');
  preview.parentElement.querySelector('.selection-review')?.remove();
  const save = $('annotate-selection');
  save.textContent = selection.review ? '保存批注' : '添加批注';
  save.title = '按住 Shift 拖选可追加选段';
  if (selection.review) preview.after(selectionReviewControls(selection.review));
  preview.textContent=selection.text;$('selection-tools').hidden=false;publishReaderState();
}
function handlePdfSelection(selection, intent) {
  const edit = annotationRangeEdit;
  if (edit && edit.id === state.active?.id) {
    if (edit.manual) setRangeDraft(selection);
    return;
  }
  if (!selection) { showReaderSelection(null); return; }
  if (selection.id !== state.active?.id) return;
  const automatic = readingShell?.autoMarkup() ?? true;
  showReaderSelection(selection, intent, !automatic);
  if (automatic && !selection.review) void autoMarkup(selection, intent);
}
function selectionReviewControls(review) {
  const details = el('div','selection-review');
  const button = (label, run) => {
    const control = el('button','button subtle',label);
    control.type = 'button';
    control.addEventListener('click', run);
    return control;
  };
  if (review.collecting) {
    $('selection-count').textContent += ` · ${review.parts.length} 段`;
    const list = el('ol','selection-review-parts');
    for (const [index, part] of review.parts.entries()) {
      const item = el('li');
      const remove = button('移除', () => pdfReader?.editSelectionReview({ remove:index }));
      remove.setAttribute('aria-label', `移除第 ${index + 1} 段`);
      item.append(el('span','',`第 ${part.page} 页 · ${part.text}`), remove);
      list.append(item);
    }
    details.append(list);
  }
  if (review.excluded.length) {
    const skipped = el('details');
    skipped.append(el('summary','',`${review.includeMargins ? '已恢复' : '已跳过'} ${review.excluded.length} 行页边文字`));
    const list = el('ul','selection-review-margins');
    for (const line of review.excluded) list.append(el('li','',`第 ${line.page} 页 · ${line.text}`));
    skipped.append(list);
    details.append(skipped, button(review.includeMargins ? '跳过这些行' : '恢复这些行',
      () => pdfReader?.editSelectionReview({ restore:!review.includeMargins })));
  }
  return details;
}

const annotationLoadJobs=new Map();
let favoriteAnnotationIds=new Set();
const favoriteAnnotationWrites=new Set();
async function loadAnnotations(id) {
  const previous=annotationLoadJobs.get(id);if(previous){previous.again=true;return previous.promise;}
  const job={again:false,promise:null};annotationLoadJobs.set(id,job);
  job.promise=(async()=>{
    let loaded=false;
    do{
      job.again=false;
      try{
        const result=await api('annotations',{id});if(id!==state.active?.id)return false;
        state.annotations=result.annotations||[];favoriteAnnotationIds=new Set(result.favorites||[]);const count=annotationThreads(state.annotations).notes.length;$('annotation-count').textContent=`${count}${result.truncated?'+':''}`;
        state.annotationsTruncated=Boolean(result.truncated);state.noteOffset=Math.min(state.noteOffset,Math.max(0,Math.ceil(count/40)-1)*40);renderAnnotations();loaded=true;
      }catch(error){
        if(id===state.active?.id){
          $('annotation-count').textContent='显示待更新';
          if(!state.annotations.length&&!$('annotation-list').querySelector('.annotation-card'))$('annotation-list').replaceChildren(emptyState('批注暂时未能读取',error.message));
          else toast(`现有批注与笔迹已保留，显示待更新：${error.message}`,true);
        }
        return false;
      }
    }while(job.again&&id===state.active?.id);
    if(loaded){void linkedHandwritingUI?.paperReady(id);if(typeof annotationEditor!=='undefined')void annotationEditor?.ready(id);}return loaded;
  })().finally(()=>annotationLoadJobs.delete(id));return job.promise;
}
// Threading lives in web/annotation-threads.js so the no-duplication rule is
// unit-testable without the DOM. The inline fallback keeps the rail correct when
// an already-running host has not yet been restarted after this asset was added.
function annotationThreads(annotations) {
  if (window.PaperAnnotationThreads) return window.PaperAnnotationThreads.threads(annotations, state.annotationOrder);
  const list=Array.isArray(annotations)?annotations:[];
  const ai=note=>note.kind==='ai-feedback'||note.type==='ai_feedback'||note.ai_generated===true;
  const notes=list.filter(note=>!ai(note)&&!['handwriting-note','linked-handwriting','linked-handwriting-transcript','paper-remark'].includes(note.kind)),replies=new Map(notes.map(note=>[note.id,[]])),unlinked=[];
  for(const reply of list.filter(ai)){
    const declared=(Array.isArray(reply.annotation_ids)&&reply.annotation_ids.length?reply.annotation_ids:[reply.reply_to]).filter(id=>typeof id==='string'&&replies.has(id));
    const anchor=replies.has(reply.reply_to)?reply.reply_to:declared[0],parents=anchor?[anchor]:[];
    if(!parents.length)unlinked.push(reply);else for(const id of parents)replies.get(id).push(reply);
  }
  return {notes,replies,unlinked};
}
function visibleAnnotationThreads() {
  const grouped=annotationThreads(state.annotations);
  return readerSearchUI?.filter(grouped)||grouped;
}
let pendingAnnotationSearchId=null;
let pendingPdfAnnotationLink=null;
function setAnnotationOrder(order) {
  if (!['position', 'time'].includes(order) || state.annotationOrder === order) return;
  state.annotationOrder = order;
  state.noteOffset = 0;
  pendingPdfAnnotationLink = pendingAnnotationSearchId = null;
  $('annotation-list').scrollTop = 0;
  if (state.active?.pdf) renderAnnotations();
}
function paintRangeEditButton(button, annotationId) {
  const edit = annotationRangeEdit;
  const samePaper = edit && edit.id === state.active?.id;
  const editing = samePaper && edit.annotationId === annotationId;
  button.textContent = !editing ? '编辑原文范围' : edit.starting ? '正在打开…' :
    edit.saving ? '正在保存…' : edit.draft ? '结束并保存' : '结束编辑';
  button.disabled = Boolean(samePaper && (edit.saving || (editing && edit.starting)));
}
function syncRangeEditButtons() {
  for (const button of $('annotation-list').querySelectorAll('[data-note-action="reselect"]')) {
    paintRangeEditButton(button, button.closest('[data-annotation-id]').dataset.annotationId);
  }
}
function renderAnnotations() {
  if(typeof annotationEditor!=='undefined'&&annotationEditor?.deferRender?.(renderAnnotations))return;
  const restoreEditorFocus = typeof annotationEditor!=='undefined'?annotationEditor?.beforeRender():null;
  const tagUI = typeof annotationTagsUI !== 'undefined' ? annotationTagsUI : null;
  tagUI?.beforeRender();
  linkedHandwritingUI?.beforeRender();
  const fragment = document.createDocumentFragment();
  const {notes,replies,unlinked,parts,remarks=new Map()}=visibleAnnotationThreads();
  if (state.active?.pdf && typeof paperRemarkUI !== 'undefined' && paperRemarkUI)
    fragment.append(paperRemarkUI.sidebar(state.active,state.annotations.find(note=>note.kind==='paper-remark')));
  state.noteOffset=Math.min(state.noteOffset,Math.max(0,Math.ceil(notes.length/40)-1)*40);
  function qaField(label,text){
    const field=el('div','annotation-qa-field');field.append(el('strong','small',label),el('p','',text));return field;
  }
  function legacyQa(note){
    const record=window.PaperAnnotationEditor?.legacyQa(note.comment||note.content);
    if(!record)return null;
    const block=el('details','annotation-reply annotation-qa-legacy');
    block.append(el('summary','','旧备注中的 AI 问答'),el('p','small muted',[record.model||'模型未记录',record.date?`备注标注日期 ${record.date}`:'时间未记录'].join(' · ')));
    block.append(qaField('问题',record.question),qaField(`原答复${record.qualifier?' '+record.qualifier:''}`,record.answer));
    return block;
  }
  function replyCard(reply){
    const details=el('details','annotation-reply');details.dataset.annotationId=reply.id;details.open=true;
    const conversation=reply.source_kind==='dsh-conversation',model=typeof reply.model==='string'&&!reply.model.includes('model not available')?reply.model:'';
    details.append(el('summary','',[reply.source_kind === 'annotation-translation' ? '翻译：AI 译文' : reply.source_kind === 'annotation-caption' ? 'AI 图像说明' : conversation?'AI 问答':'AI 批注',model||(conversation?'模型未记录':''),reply.annotation_ids?.length>1?`涉及 ${reply.annotation_ids.length} 条批注`:''].filter(Boolean).join(' · ')));
    const answered=reply.answered_at?new Date(reply.answered_at):null;
    details.append(el('p','small muted',answered&&!Number.isNaN(answered.valueOf())?`回复时间 ${answered.toLocaleString('zh-CN',{hour12:false})}`:[conversation?'保存日期':'',displayDate(reply.generated||reply.created)].filter(Boolean).join(' ')));
    if(reply.source_kind==='annotation-translation'&&reply.translation_range_stale===true)details.append(el('p','small muted','AI 译文可能基于较早的原文范围，请对照核验。'));
    if(conversation&&reply.question)details.append(qaField('问题',reply.question));
    let body=(reply.comment||reply.content||reply.text||'').replace(/^AI-generated (?:conversation )?feedback[^\n]*\n\n/,'');
    if(reply.source_kind==='annotation-translation')body=body.replace(/\n\nAI 翻译 · [^\n]*\s*$/,'');
    if(reply.source_kind==='annotation-caption')body=body.replace(/^图像描述：/,'').replace(/\n\nAI 图像描述 · [^\n]*\s*$/,'');
    if(conversation)details.append(el('strong','small','AI 回答'));
    const rendered=el('div','annotation-reply-body paper-markdown');if(window.PaperMarkdown)window.PaperMarkdown.render(rendered,body);else rendered.textContent=body;rendered.classList.add('is-preview');details.append(rendered);const expand=el('button','button subtle','展开全文');expand.type='button';expand.setAttribute('aria-expanded','false');expand.addEventListener('click',()=>{const expanded=rendered.classList.toggle('is-preview');expand.textContent=expanded?'展开全文':'收起全文';expand.setAttribute('aria-expanded',String(!expanded));});details.append(expand);
    const actions=el('div','annotation-actions'),copy=el('button','button subtle','复制回复'),follow=el('button','button subtle','引用并追问'),remove=el('button','button subtle delete-note','删除回复');
    copy.type=follow.type=remove.type='button';copy.addEventListener('click',()=>void copyText(body,{label:'AI 回复'}));
    const parent=state.annotations.find(n=>n.id===reply.reply_to)||state.annotations.find(n=>reply.annotation_ids?.includes(n.id)&&!n.ai_generated&&n.kind!=='ai-feedback');
    follow.disabled=!parent;let selected='';
    const selectedReply=()=>{const selection=window.getSelection();return selection&&!selection.isCollapsed&&rendered.contains(selection.anchorNode)&&rendered.contains(selection.focusNode)?selection.toString():'';};
    follow.addEventListener('pointerdown',()=>{selected=selectedReply();});
    follow.addEventListener('click',()=>{const quote=selectedReply()||selected||body;selected='';if(quote.length>4000){toast('回复较长，请先选取需要追问的部分。',true);return;}if(parent&&typeof annotationEditor!=='undefined')void annotationEditor?.create('reply',{note:parent,page:parent.page,comment:`针对 AI 回复继续提问：\n${quote.split('\n').map(line=>'> '+line).join('\n')}\n\n我的问题：`});});
    remove.dataset.noteAction='delete';actions.append(copy,follow,remove);details.append(actions);return details;
  }
  for (const note of notes.slice(state.noteOffset, state.noteOffset + 40)) {
    const card = el('article', 'annotation-card'); card.dataset.annotationId = note.id; card.dataset.paperId = state.active?.id || '';
    const group = parts?.get(note.id), sourceText = group ? group.map(part => part.text).join('\n\n') : note.text;
    if (group) card.dataset.annotationParts = JSON.stringify(group.map(part => part.id));
    const stroke=note.color?.stroke;
    if(Array.isArray(stroke)&&stroke.length===3&&stroke.every(Number.isFinite))card.style.setProperty('--annotation-card-color',`rgb(${stroke.map(value=>Math.round(Math.max(0,Math.min(1,value))*255)).join(',')})`);
    if(note.version)card.dataset.annotationVersion=note.version;
    card.dataset.companionText=String([note.text,note.comment,note.content,note.handwriting?.transcript,note.linked_ink?.transcript].some(value=>typeof value==='string'&&value.trim()));
    const meta = el('div', 'annotation-meta'); const pageLink = el('button', 'page-link', `第 ${group ? group.map(part => part.page).join('、') : note.page} 页`); pageLink.dataset.noteAction = 'page';
    const date = el('span', '', displayDate(note.created || note.modified));
    if (note.created && note.modified && note.created !== note.modified) date.title = `最后修改：${displayDate(note.modified)}`;
    const typeBadge = el('span', 'note-type', note.kind === 'ai-feedback' || note.type === 'ai_feedback' || note.ai_generated ? 'AI 生成' : ({highlight:'高亮',underline:'下划线',strikeout:'删除线',note:'便笺',ink:'自由笔画',square:'矩形框'})[note.type] || '批注');
    const metaInfo = el('span', 'annotation-meta-info'); metaInfo.append(pageLink, typeBadge, date);
    const metaActions=el('div','annotation-meta-actions');
    const styleFor = part => window.PaperAnnotationStyle?.editor({note:part,paperId:card.dataset.paperId,api,
      isCurrent:()=>state.active?.id===card.dataset.paperId,onSaved:async()=>{
        if(state.active?.id!==card.dataset.paperId)return;
        await loadAnnotations(card.dataset.paperId);
        if(state.active?.id!==card.dataset.paperId)return;
        try{await refreshPage(part.page);}
        catch(error){if(state.active?.id===card.dataset.paperId)toast(`样式已保存，PDF 显示待更新：${error.message}`,true);}
    }});
    const style = group ? null : styleFor(note);
    if(style)metaActions.append(style);
    if(note.text){
      const locate=el('button','button subtle','定位');
      locate.type='button';locate.dataset.noteAction='page';locate.setAttribute('aria-label',`定位原文：${note.text}`);
      metaActions.append(locate);
    }
    const starred=favoriteAnnotationIds.has(note.id), star=el('button','button subtle annotation-favorite',starred?'★':'☆');
    star.type='button';star.dataset.noteAction='favorite';star.setAttribute('aria-pressed',String(starred));
    star.title=starred?'取消收藏批注':note.identity_reliable===false?'此批注没有稳定标识':'收藏批注';
    star.setAttribute('aria-label',star.title);star.disabled=(!starred&&note.identity_reliable===false)||favoriteAnnotationWrites.has(JSON.stringify([state.active?.id,note.id]));metaActions.append(star);
    const translateFor = part => {
      if (!annotationTranslationAvailable || window.PaperAnnotationThreads?.isAi(part)) return null;
      const translating = translatingAnnotations.has(`${state.active?.id}:${part.id}`);
      const translate = el('button', 'button subtle annotation-translate', translating ? '翻译中…' : '翻译');
      translate.type = 'button'; translate.dataset.noteAction = 'translate';
      translate.dataset.annotationId = part.id;
      translate.title = '翻译这条批注的文字，并作为「翻译：」AI 批注保存到 PDF';
      if (!part.version) translate.title = '批注文字超过 8000 字符或内容不完整，请缩小后再翻译';
      translate.disabled = !part.version || translating || ![part.text,part.comment,part.content,part.handwriting?.transcript,part.linked_ink?.transcript]
        .some(value=>typeof value==='string'&&value.trim());
      return translate;
    };
    const translate = group ? null : translateFor(note);
    if (translate) metaActions.append(translate);
    meta.append(metaInfo, metaActions);
    card.append(meta);
    const translations=(replies.get(note.id)||[]).filter(reply=>reply.source_kind==='annotation-translation');
    if (sourceText) { const excerpt=el('section','annotation-excerpt'),heading=el('div','annotation-excerpt-heading');heading.append(el('span','small muted','原文'));
      if(!group&&['highlight','underline','strikeout','note'].includes(note.type)&&note.edit_version&&!note.id.startsWith('external-')&&(note.type!=='note'||note.source==='paper-library')){
        const reselect=el('button','button subtle');reselect.type='button';reselect.dataset.noteAction='reselect';
        paintRangeEditButton(reselect,note.id);heading.append(reselect);
      }
      const quote=el('p','annotation-quote',sourceText),expand=el('button','button subtle','展开原文');
      const expanded=state.expandedAnnotationExcerpts ||= new Set(),key=JSON.stringify([state.active.id,note.id]);
      quote.id=`annotation-excerpt-${crypto.randomUUID()}`;expand.type='button';expand.setAttribute('aria-controls',quote.id);
      const paintExcerpt=()=>{const open=expanded.has(key);quote.classList.toggle('is-collapsed',!open);expand.textContent=open?'收起原文':'展开原文';expand.setAttribute('aria-expanded',String(open));const fits=quote.scrollHeight>0&&quote.scrollHeight<=quote.clientHeight+2;expand.hidden=!open&&fits;};
      expand.addEventListener('click',()=>{if(expanded.has(key))expanded.delete(key);else expanded.add(key);paintExcerpt();});
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { if (expand.isConnected) paintExcerpt(); });
      paintExcerpt();heading.append(expand);excerpt.append(heading,quote);
      if (group) {
        const partsControls = el('details','annotation-part');
        partsControls.append(el('summary','small','分页面定位与编辑'));
        for (const part of group) {
          const controls = el('div','annotation-excerpt-heading');
          const locate = el('button','button subtle',`定位第 ${part.page} 页`);
          locate.type = 'button'; locate.dataset.noteAction = 'page'; locate.dataset.annotationId = part.id;
          controls.append(locate);
          if (part.edit_version) {
            const reselect = el('button','button subtle');
            reselect.type = 'button'; reselect.dataset.noteAction = 'reselect'; reselect.dataset.annotationId = part.id;
            paintRangeEditButton(reselect,part.id);controls.append(reselect);
          }
          const partStyle = styleFor(part), partTranslation = translateFor(part);
          if (partStyle) controls.append(partStyle);
          if (partTranslation) controls.append(partTranslation);
          partsControls.append(controls);
        }
        excerpt.append(partsControls);
      }
      if(translations.length){const translated=el('div','annotation-translations'),toggle=el('button','button subtle','展开翻译');toggle.type='button';const openTranslations=state.expandedAnnotationTranslations ||= new Set();translated.id=`annotation-translations-${crypto.randomUUID()}`;toggle.setAttribute('aria-controls',translated.id);for(const reply of translations)translated.append(replyCard(reply));const paintTranslation=()=>{const open=openTranslations.has(key);translated.hidden=!open;toggle.textContent=open?'收起翻译':'展开翻译';toggle.setAttribute('aria-expanded',String(open));};toggle.addEventListener('click',()=>{if(openTranslations.has(key))openTranslations.delete(key);else openTranslations.add(key);paintTranslation();});paintTranslation();heading.append(toggle);excerpt.append(translated);}
      card.append(excerpt); }
    if (note.comment || note.content) card.append(legacyQa(note)||el('p', 'annotation-comment', note.comment || note.content));
    if (note.handwriting) { const handwritten = el('div', 'annotation-handwriting'); handwritten.append(el('p', 'small muted', note.handwriting.transcription_source === 'model' ? '手写便签 · AI 识别待校对' : '手写便签 · 原笔迹已保留')); if (note.handwriting.transcript) handwritten.append(el('p', '', note.handwriting.transcript)); card.append(handwritten); }
    linkedHandwritingUI?.decorate(card,note);
    const actions = el('div', 'annotation-actions'), noteTools = el('div', 'annotation-note-tools');
    noteTools.setAttribute('role', 'group'); noteTools.setAttribute('aria-label', '备注与标签整理');
    const edit = el('button', 'button subtle', '编辑'); edit.type = 'button'; edit.dataset.noteAction = 'edit'; edit.title = '展开并聚焦上方备注输入框进行编辑';
    const remove = el('button', 'button subtle delete-note', '删除'); remove.type = 'button'; remove.dataset.noteAction = 'delete';
    const copy = el('button', 'button subtle', '复制原文'); copy.type = 'button'; copy.dataset.noteAction = 'copy-source'; copy.disabled = typeof note.text !== 'string' || !note.text.trim(); copy.title = copy.disabled ? '这条批注没有选中的 PDF 原文' : '仅复制选中的 PDF 原文，不包含评论或 AI 回复';
    if (note.kind !== 'ai-feedback' && note.type !== 'ai_feedback' && !note.ai_generated) {
      const handwriting = el('button', 'button subtle', '手写'); handwriting.type = 'button'; handwriting.dataset.noteAction = 'handwriting'; handwriting.title = '在这处批注上手写补充（需先在工具栏开启批注手写）';
      const primary = el('div', 'annotation-primary-actions'); primary.append(handwriting, edit); noteTools.append(primary);
      const independent = el('button', 'button subtle', '＋ 备注 / 追问'); independent.type = 'button'; independent.dataset.noteAction = 'remark'; independent.title = '在这处划线下追加一条新的独立备注，保留已有内容与问答';
      noteTools.append(independent);
      if (note.handwriting) { const legacy = el('button', 'button subtle', '打开原便签'); legacy.type = 'button'; legacy.dataset.noteAction = 'handwriting-legacy'; noteTools.append(legacy); }
    } else noteTools.append(edit);
    if (tagUI) noteTools.append(tagUI.editButton(note, state.active.id));

    const aiGroup = el('div', 'annotation-action-group'), manageGroup = el('div', 'annotation-action-group');
    aiGroup.dataset.group = 'knowledge'; aiGroup.setAttribute('role', 'group'); aiGroup.setAttribute('aria-label', '提问材料与词条');
    manageGroup.dataset.group = 'manage'; manageGroup.setAttribute('role', 'group'); manageGroup.setAttribute('aria-label', '复制原文与删除批注');
    if (paperChatUI?.available() && note.kind !== 'ai-feedback' && note.type !== 'ai_feedback' && !note.ai_generated) { const selected = (group || [note]).every(part => paperChatUI.hasAnnotation(part.id)); const discuss = el('button', 'button subtle', selected ? '移出提问材料' : '选作提问材料'); discuss.dataset.noteAction = 'discuss'; discuss.title = '可多选批注作为提问材料，再到对话框统一发送；此按钮不会发送消息'; discuss.setAttribute('aria-pressed', String(selected)); aiGroup.append(discuss); }
    const phrase = (note.text || note.comment || note.content || '').trim(); if (phrase && phrase.length <= 200) { const entry = el('button', 'button subtle', '词条'); entry.type = 'button'; entry.title = '匹配百科词条或创建带来源的词条'; entry.addEventListener('click', () => wikiUI.show('encyclopedia', phrase, { paper_id: state.active.id, title: state.active.title, page: note.page, annotation_id: note.id, quote: phrase })); aiGroup.append(entry); }
    manageGroup.append(remove, copy);
    if (aiGroup.childNodes.length) actions.append(aiGroup);
    actions.append(manageGroup);
    card.dataset.remarkNumber = '1'; card.append(noteTools, actions);
    const tagStrip=tagUI?.strip(note);if(tagStrip)card.append(tagStrip);
    for(const reply of replies.get(note.id)||[])if(!note.text||reply.source_kind!=='annotation-translation')card.append(replyCard(reply));
    for(const [index,remark]of (remarks.get(note.id)||[]).entries()){
      const entry=el('article','annotation-remark');entry.dataset.annotationId=remark.id;entry.dataset.paperId=state.active?.id||'';entry.dataset.remarkNumber=String(index+2);entry.dataset.annotationVersion=remark.version||'';entry.dataset.companionText=String(Boolean(remark.text||remark.comment));
      const previousQa=legacyQa(remark);if(previousQa)entry.append(previousQa);
      const tools=el('div','annotation-actions'),remove=el('button','button subtle','删除备注');remove.dataset.noteAction='delete';tools.append(remove);entry.append(tools);
      for(const reply of replies.get(remark.id)||[])entry.append(replyCard(reply));card.append(entry);
    }
    fragment.append(card);
  }
  if (!notes.length&&!unlinked.length) fragment.append(state.annotations.length?el('p','small muted','没有匹配的批注。'):emptyState('第一条批注，从一个问题开始', '在阅读页选择文字以高亮，或添加一条整页笔记。'));
  const pagerHost=$('annotation-pagination');pagerHost?.replaceChildren();
  if (notes.length > 40) {
    const pagination = el('div', 'pagination'); const previous = el('button', 'button subtle', '‹'); previous.title='上一页批注'; previous.disabled = state.noteOffset === 0; previous.dataset.noteAction = 'previous';previous.setAttribute('aria-label','上一页批注'); const next = el('button', 'button subtle', '›'); next.title='下一页批注'; next.disabled = state.noteOffset + 40 >= notes.length; next.dataset.noteAction = 'next';next.setAttribute('aria-label','下一页批注');
    pagination.append(previous, el('span', 'muted', `${Math.floor(state.noteOffset/40)+1}/${Math.ceil(notes.length/40)}`), next); if(pagerHost)pagerHost.append(pagination);else fragment.prepend(pagination);
  }
  if(unlinked.length){const group=el('details','annotation-unlinked');group.append(el('summary','',`未关联回复 · ${unlinked.length}`),el('p','small muted','这类回复没有可核实的批注关联，或原批注已删除。已有内容仍保存在 PDF 中。'));for(const reply of unlinked)group.append(replyCard(reply));fragment.append(group);}
  if (state.annotationsTruncated) fragment.append(el('p', 'small muted', '批注数量或文本量已达读取上限，当前只显示已读取的部分。PDF 中的原始批注仍被保留。'));
  $('annotation-list').replaceChildren(fragment);
  if(typeof annotationEditor!=='undefined')annotationEditor?.decorate();restoreEditorFocus?.();
  companionUI?.decorate();paperChatUI?.decorateAnnotations?.();linkedHandwritingUI?.sync();linkedHandwritingUI?.afterRender();
  if(pendingAnnotationSearchId){
    const target=[...$('annotation-list').querySelectorAll('[data-annotation-id]')].find(node=>node.dataset.annotationId===pendingAnnotationSearchId);
    if(target){for(let parent=target.parentElement;parent&&parent!==$('annotation-list');parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;target.scrollIntoView({block:'start',inline:'nearest'});target.classList.add('is-linked');setTimeout(()=>target.classList.remove('is-linked'),2400);}
    pendingAnnotationSearchId=null;
  }
  if(pendingPdfAnnotationLink?.cardId){
    const {cardId,paperId,itemTicket}=pendingPdfAnnotationLink;
    pendingPdfAnnotationLink=null;
    if(paperId===state.active?.id&&itemTicket===state.itemTicket)linkAnnotationCard(cardId);
  }
}
/** 自动着色：拖选即按当前颜色写成自然批注（不弹对话框）。
 * Questioning stays available afterwards through the rail and the selection tools. */
let autoMarkupBusy = false;
let inkSaveBusy = false, inkSaveIdentity = null, restoringInkDraft = false, inkDraftStorageBlocked = false, inkSaveUncertain = false, inkDraftUpdatedAt=0;
let pendingInkHandoff=null;
async function adoptInkHandoff(record){
  if(inkQueue?.blocked()){pendingInkHandoff=record;return;}
  restoringInkDraft=true;pdfReader.setInkEnabled(false);
  try{
    pdfReader.clearInk();pdfReader.restoreInkDraft(record.draft);const restored=pdfReader.getInkDraft();
    inkSaveIdentity={paperId:restored.paperId,revision:restored.revision,requestRevision:record.draft.revision,id:record.annotation_id};inkSaveUncertain=record.attempted;inkDraftUpdatedAt=record.updatedAt;
    pendingInkHandoff=null;
    readingShell?.inkChanged();if(inkSaveUncertain)readingShell?.inkSaving(false,'上次保存尚待确认，请重试后继续书写。');
    if(!record.frozen)await linkedHandwritingUI?.restore(record.draft.parentId?{paperId:record.draft.paperId,page:record.draft.page,parentId:record.draft.parentId,previousTool:'highlight'}:false);
    if(!inkDraftStorageBlocked)await persistence?.put('reader:ink-draft',{...record,draft:{...restored,revision:record.draft.revision}});
    if(record.frozen||record.attempted)queueMicrotask(()=>saveInkDraft());
  }catch(error){toast(`后续笔迹已保留，恢复未完成：${error.message}`,true);}
  finally{restoringInkDraft=false;pdfReader.setInkEnabled(!restoringReader&&!inkSaveUncertain&&!pendingInkHandoff&&!inkQueue?.blocked());publishReaderState();}
}
function inkDraftChanged(){
  readingShell?.inkChanged();
  if(restoringInkDraft)return;
  const draft=pdfReader?.getInkDraft?.();inkDraftUpdatedAt=Date.now();
  inkDiagnostics?.record({event:'draft_changed',paperId:draft?.paperId,page:draft?.page,revision:draft?.revision,strokes:draft?.paths.length||0,points:draft?.paths.reduce((sum,path)=>sum+path.length,0)||0});
  if(!draft){inkSaveUncertain=false;pdfReader?.setInkEnabled(!restoringReader&&!pendingInkHandoff&&!inkQueue?.blocked());}
  inkSaveIdentity=draft?{paperId:draft.paperId,revision:draft.revision,id:window.crypto.randomUUID()}:null;
  // Failed restoration must not overwrite an unreadable or unavailable draft.
  if(!inkDraftStorageBlocked&&!inkQueue?.blocked())void persistence?.put('reader:ink-draft',draft?{draft,annotation_id:inkSaveIdentity.id,updatedAt:inkDraftUpdatedAt}:null).catch(()=>{});
  linkedHandwritingUI?.draftChanged();publishReaderState();
}
async function restoreInkDraft(){
  pdfReader?.setInkEnabled(false);restoringInkDraft=true;
  try{
    const saved=await persistence?.get('reader:ink-draft');
    if(saved!=null&&(!saved.draft||typeof saved.annotation_id!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(saved.annotation_id)))throw new Error('本机手写草稿格式无效，原记录仍保留');
    if(saved?.draft){
      pdfReader?.restoreInkDraft(saved.draft);
      const draft=pdfReader?.getInkDraft?.();
      if(draft)inkSaveIdentity={paperId:draft.paperId,revision:draft.revision,requestRevision:saved.draft.revision,id:typeof saved.annotation_id==='string'?saved.annotation_id:window.crypto.randomUUID()};
      inkSaveUncertain=saved.attempted===true;inkDraftUpdatedAt=saved.updatedAt||0;
      if(saved.frozen||saved.attempted)queueMicrotask(()=>saveInkDraft());
    }
  }catch(error){inkDraftStorageBlocked=true;toast(`手写草稿未能恢复：${error.message}。本次新笔迹请保存到 PDF 后再离开。`,true);}
  finally{
    restoringInkDraft=false;pdfReader?.setInkEnabled(!restoringReader&&!inkSaveUncertain&&!pendingInkHandoff&&!inkQueue?.blocked());readingShell?.inkChanged();
    if(inkSaveUncertain)readingShell?.inkSaving(false,'上次保存尚待确认，请重试后继续书写。');
  }
}
function saveInkDraft() {
  const draft=pdfReader?.getInkDraft?.();
  if(inkSaveBusy)return false;if(!draft)return true;
  if(pdfReader?.isInking())return false;
  if(!inkSaveIdentity||inkSaveIdentity.paperId!==draft.paperId||inkSaveIdentity.revision!==draft.revision){
    inkSaveIdentity={paperId:draft.paperId,revision:draft.revision,id:window.crypto.randomUUID()};
  }
  try{
    if(!inkQueue)throw new Error('手写暂存服务尚未就绪，请保留笔迹后重试。');
    inkQueue.freeze({...draft,revision:inkSaveIdentity.requestRevision??draft.revision},inkSaveIdentity.id,{attempted:inkSaveUncertain,updatedAt:inkDraftUpdatedAt});
    inkDiagnostics?.record({event:'batch_freeze',paperId:draft.paperId,page:draft.page,annotationId:inkSaveIdentity.id,revision:draft.revision,strokes:draft.paths.length,points:draft.paths.reduce((sum,path)=>sum+path.length,0)});
    restoringInkDraft=true;pdfReader.clearInk(draft.revision);restoringInkDraft=false;
    inkSaveIdentity=null;inkSaveUncertain=false;pdfReader.setInkEnabled(false);readingShell?.inkChanged();publishReaderState();
    return true;
  }catch(error){
    restoringInkDraft=false;toast(error.message,true);return false;
  }
}
async function returnToInkDraft(){
  const draft=pdfReader?.getInkDraft?.();if(!draft)return;
  if(state.active?.id!==draft.paperId)await openPaper(draft.paperId);
  if(state.active?.id!==draft.paperId)return;
  await switchTab('annotations');await requestPage(draft.page);
}
const MARKUP_LABELS = { highlight: '高亮', underline: '下划线', strikeout: '删除线' };
async function autoMarkup(selection, intent = {}) {
  if (!selection?.rects?.length || !selection.text?.trim()) return;
  if(typeof annotationEditor!=='undefined'&&annotationEditor){if(selection.id!==state.active?.id)return;const result=annotationEditor.create(['highlight','underline','strikeout'].includes(intent.intent)?intent.intent:(readingShell?.markup()||'highlight'),{selection,color:intent.color||readingShell?.tool().color||'#ffdb66'});clearSelection();return result;}
  if(autoMarkupBusy)return;
  const type = ['highlight', 'underline', 'strikeout'].includes(intent.intent) ? intent.intent : (readingShell?.markup() || 'highlight');
  const color = intent.color || readingShell?.tool().color || '#ffdb66';
  autoMarkupBusy = true;
  try {
    const geometry = selection.segments
      ? { annotation_id: window.crypto.randomUUID(), segments: selection.segments.map(({page,text,rects})=>({page,text,rects})) }
      : { page: selection.page, text: selection.text, rects: selection.rects };
    const result=await api('annotate', { id: selection.id, type, ...geometry, comment: '', author: 'Reader', color });
    clearSelection();
    toast(`已${MARKUP_LABELS[type] || '批注'} · 可在批注栏继续提问`);
    await loadAnnotations(selection.id);
    if(state.active?.id===selection.id){readingPanels?.show('annotations');if(result.annotation?.id)linkAnnotationCard(result.annotation.id);}
    publishReaderState();
    if (state.active?.id === selection.id) await Promise.all((result.annotations || [{page:selection.page}]).map(note=>refreshPage(note.page)));
    await companionUI?.refresh();
  } catch (error) {
    toast(`着色未保存：${error.message}`, true);
  } finally { autoMarkupBusy = false; }
}
let annotationSaveBusy = false;
function openAnnotation(mode, note = null, options = {}) {
  const color = options.color || readingShell?.annotationColor?.(mode) || readingShell?.tool().color || '#ffdb66';
  if (typeof annotationEditor !== 'undefined' && annotationEditor) return annotationEditor.create(mode,{note,selection:options.selection||(['highlight','underline','strikeout'].includes(mode)?state.selection:null),color,width:options.width??2,page:note?.page||options.selection?.page||state.page});
  if (annotationSaveBusy) { toast('正在保存批注，请稍候。'); return; }
  if (!state.active?.pdf) return;
  const markup = ['highlight','underline','strikeout'].includes(mode);
  if (markup && !state.selection && !options.selection) return;
  if (mode === 'square' && !options.selection?.rects?.length) return;
  const selection = options.selection || (markup ? state.selection : null);
  state.annotationDraft = { mode, id: state.active.id, page: note?.page || selection?.page || state.page, note, selection, color, ...(mode === 'square' ? {width: options.width ?? 2} : {}) };
  $('annotation-dialog-title').textContent = ({edit:'编辑批注',highlight:'高亮并批注',underline:'下划线批注',strikeout:'删除线批注',square:'矩形框批注',note:'添加便笺'})[mode] || '添加批注';
  $('annotation-page-label').textContent = `第 ${state.annotationDraft.page} 页`;
  $('annotation-quote').textContent = note?.text || selection?.text || ''; $('annotation-quote').hidden = !$('annotation-quote').textContent;
  $('annotation-comment').value = note?.comment || note?.content || ''; $('annotation-comment').required = mode === 'note';
  errorAt('annotation-error', null); openDialog('annotation-dialog');
  $('annotation-save-ask').hidden = !companionUI?.available(); publishReaderState();
}
async function saveAnnotation(event) {
  event.preventDefault(); const draft = state.annotationDraft; if (!draft || annotationSaveBusy) return false;
  const form = $('annotation-form'), comment = $('annotation-comment').value;
  const ask = event.submitter?.id === 'annotation-save-ask';
  if (ask && !companionUI?.available()) { errorAt('annotation-error', new Error('DSH 暂不可用，请仅保存批注，稍后从卡片提问。')); return false; }
  if (ask && ![comment, draft.selection?.text, draft.note?.text, draft.note?.handwriting?.transcript, draft.note?.linked_ink?.transcript].some(value => value?.trim())) {
    errorAt('annotation-error', new Error('这条批注没有选文，请先填写备注或问题再问 DSH。')); return false;
  }
  annotationSaveBusy = true; setBusy(form, true); $('annotation-comment').readOnly = true; errorAt('annotation-error', null);
  try {
    let result;
    try {
      result = draft.mode === 'edit'
        ? await api('annotation_update', { id: draft.id, annotation_id: draft.note.id, comment, companion_skip:true })
        : await api('annotate', { id: draft.id, type: draft.mode,
          ...(draft.selection?.segments ? {annotation_id: draft.batchId ||= window.crypto.randomUUID(), segments: draft.selection.segments.map(({page,text,rects})=>({page,text,rects}))} :
            {page:draft.page,text:draft.selection?.text||'',rects:draft.selection?.rects||[[20,20,40,40]]}),
          comment, author: 'Reader', color: draft.color || '#ffdb66', ...(draft.mode === 'square' ? {width:draft.width ?? 2} : {}), companion_skip:true });
    } catch (error) {
      if (state.annotationDraft === draft) { errorAt('annotation-error', error); if (!$('annotation-dialog').open) openDialog('annotation-dialog'); }
      else toast(`批注未保存：${error.message}`, true);
      return false;
    }
    // The write has completed. Refresh or chat failures must never offer a
    // second create request for this already-saved annotation.
    if (state.annotationDraft === draft) { state.annotationDraft = null; closeDialog('annotation-dialog'); }
    if (state.active?.id === draft.id) clearSelection();
    toast('批注已保存到 PDF');
    if(result.companion?.error)toast(result.companion.error,true);
    // Explicit asking is independent of page refresh and always targets the
    // saved note. Suppress automatic admission above to avoid a second request.
    if (ask) {
      try {
        const annotationId = result.annotation?.id || draft.note?.id;
        if (!annotationId) throw new Error('未取得已保存批注的标识，请刷新批注后重试。');
        const request = await api('companion_ask', { id:draft.id, annotation_id:annotationId, ...(result.annotation?.version ? {version:result.annotation.version} : {}) });
        if (request?.status === 'failed' || request?.recoverable) toast('批注已保存；上次提问尚未完成，请从批注卡片点「重试」。', true);
        else toast(request?.status === 'saved' ? '这条批注已有 AI 回复，可在批注卡片查看。' : '批注已保存，已提交 DSH；回复会保存在这条批注下。');
      } catch (error) { toast(`批注已保存；提问未完成：${error.message} 可从批注卡片重试。`, true); }
    }
    try {
      void companionUI?.refresh();
      if (state.active?.id === draft.id) { await loadAnnotations(draft.id); if (state.active?.id === draft.id) await Promise.all((result.annotations || [{page:draft.page}]).map(note=>refreshPage(note.page))); }
      publishReaderState();
      if (state.active?.id === draft.id) {
        await paperChatUI?.annotationsChanged(draft.id);
      }
    } catch (error) { toast(`批注已保存；后续操作未完成：${error.message}`, true); }
    return true;
  } finally { annotationSaveBusy = false; setBusy(form, false); $('annotation-comment').readOnly = false; }
}
async function dismissAnnotation() {
  if (annotationSaveBusy) return false;
  if (!$('annotation-dialog').open) return true;
  if (!$('annotation-comment').value.trim()) { state.annotationDraft = null; closeDialog('annotation-dialog'); return true; }
  return saveAnnotation({ preventDefault() {}, target: $('annotation-form'), submitter: null });
}
/** Scroll and flash a mounted rail card without moving the PDF. */
let annotationLinkTimer = null;
function linkAnnotationCard(annotationId, {block='center'}={}) {
  const escaped = window.CSS?.escape ? window.CSS.escape(annotationId) : annotationId.replace(/["\\]/g, '\\$&');
  const card = document.querySelector(`#annotation-list > .annotation-card[data-annotation-id="${escaped}"]`);
  if (!card) return false;
  for (const other of document.querySelectorAll('#annotation-list > .annotation-card.is-linked')) other.classList.remove('is-linked');
  card.classList.add('is-linked');
  if (readingPanels?.visible('annotations')) card.scrollIntoView({ block, inline: 'nearest' });
  if (annotationLinkTimer !== null) window.clearTimeout(annotationLinkTimer);
  annotationLinkTimer = window.setTimeout(() => { annotationLinkTimer = null; if (card.isConnected) card.classList.remove('is-linked'); }, 2400);
  return true;
}
async function locatePdfAnnotation(annotationId) {
  const paperId=state.active?.id;
  if(!paperId||!annotationId)return;
  if(state.annotations.some(note=>note.id===annotationId&&note.kind==='paper-remark')){
    if(!readingPanels?.visible('annotations')){readingPanels?.softReveal?.('annotations');return;}
    const panel=$('annotation-list').querySelector('.paper-remark-card');
    if(panel){panel.open=true;panel.scrollIntoView({block:'nearest'});}
    return;
  }
  const request={paperId,itemTicket:state.itemTicket};
  pendingAnnotationSearchId=null;
  pendingPdfAnnotationLink=request;
  const current=()=>pendingPdfAnnotationLink===request&&paperId===state.active?.id&&request.itemTicket===state.itemTicket;
  function target(){
    const group=annotationThreads(state.annotations);
    const hit=state.annotations.find(note=>note.id===annotationId);
    const id=hit?.kind==='linked-handwriting'?hit.parent_id:annotationId;
    const parent=!group.roots?.has(id)?[...group.replies].find(([,replies])=>replies.some(reply=>reply.id===id))?.[0]:undefined;
    const cardId=group.roots?.get(parent??id)??parent??id;
    return {group,cardId,index:group.notes.findIndex(note=>note.id===cardId)};
  }
  let {group,cardId,index}=target();
  if(index<0){
    const loaded=await (annotationLoadJobs.get(paperId)?.promise??loadAnnotations(paperId));
    if(!current())return;
    if(!loaded){pendingPdfAnnotationLink=null;return;}
    ({group,cardId,index}=target());
  }
  if(index<0){
    pendingPdfAnnotationLink=null;
    if(state.annotationsTruncated)toast('这条批注超出侧栏当前读取范围。');
    return;
  }
  const visible=readerSearchUI?.filter(group)||group;
  const visibleIndex=visible.notes.findIndex(note=>note.id===cardId);
  if(visibleIndex<0)readerSearchUI?.clearAnnotationFilter();
  const offset=Math.floor((visibleIndex<0?index:visibleIndex)/40)*40;
  readingPanels?.softReveal?.('annotations');
  if(visibleIndex>=0&&state.noteOffset===offset&&linkAnnotationCard(cardId)){pendingPdfAnnotationLink=null;return;}
  state.noteOffset=offset;
  request.cardId=cardId;
  renderAnnotations();
}
// 只同步批注侧栏，保持 PDF 当前页、缩放和阅读位置。
function locateCurrentPageAnnotations(clickedPage) {
  if(!state.active?.pdf)return;
  pendingPdfAnnotationLink=null;
  const snapshot=pdfReader?.getSnapshot(),page=clickedPage??(snapshot?.paperId===state.active.id?snapshot.page:state.page);
  if(!Number.isInteger(page)||page<1)return;
  const {notes,parts}=annotationThreads(state.annotations);
  let index=-1, nearest;
  for(let i=0;i<notes.length;i++){
    for (const candidate of parts?.get(notes[i].id) || [notes[i]]) {
      if(!Number.isInteger(candidate.page)||candidate.page<1)continue;
      if(!nearest||Math.abs(candidate.page-page)<Math.abs(nearest.page-page)||
        (Math.abs(candidate.page-page)===Math.abs(nearest.page-page)&&candidate.page<nearest.page)){
        index=i;nearest=candidate;
      }
    }
  }
  if(index<0){toast(state.annotationsTruncated?'已读取的批注中没有可定位的页码。':'当前文献暂无可定位的批注。');return;}
  readerSearchUI?.clearAnnotationFilter();
  readingPanels?.show('annotations');
  state.noteOffset=Math.floor(index/40)*40;renderAnnotations();
  linkAnnotationCard(notes[index].id,{block:'start'});
  if(nearest.page!==page||state.annotationsTruncated)toast(`已定位${state.annotationsTruncated?'已读取批注中':''}第 ${nearest.page} 页的${nearest.page===page?'':'最近'}批注。`);
}
async function handleNoteAction(event) {
  const button = event.target.closest('[data-note-action]'); if (!button) return;
  const action = button.dataset.noteAction;
  if (action === 'previous' || action === 'next') { pendingPdfAnnotationLink=null;state.noteOffset += action === 'next' ? 40 : -40; renderAnnotations();$('annotation-list').scrollTop=0; return; }
  const note = state.annotations.find((entry) => entry.id === button.closest('[data-annotation-id]').dataset.annotationId); if (!note) return;
  const group = note.markup_group === note.id ? annotationThreads(state.annotations).parts?.get(note.id) : null;
  if(action==='favorite'){
    const id=state.active?.id, key=JSON.stringify([id,note.id]), favorite=!favoriteAnnotationIds.has(note.id);
    if(!id||favoriteAnnotationWrites.has(key))return;
    favoriteAnnotationWrites.add(key);button.disabled=true;
    try{
      await api('annotation_favorite_set',{id,annotation_id:note.id,page:note.page,favorite});
      if(state.active?.id===id){if(favorite)favoriteAnnotationIds.add(note.id);else favoriteAnnotationIds.delete(note.id);await loadAnnotations(id);}
    }catch(error){toast(error.message,true);}
    finally{favoriteAnnotationWrites.delete(key);if(state.active?.id===id)renderAnnotations();}
    return;
  }
  if (action === 'copy-source') {
    const text = group ? group.map(part => part.text).join('\n\n') : note.text;
    if (typeof text === 'string' && text.trim()) await copyText(text, { label: '批注原文' });
    return;
  }
  if (action === 'discuss') {
    if (group) await paperChatUI?.useAnnotations(group); else await paperChatUI?.useAnnotation(note);
    if (state.active?.id) renderAnnotations();
    return;
  }
  if (action === 'reselect') {
    const id = state.active.id;
    if (annotationRangeEdit?.id === id && annotationRangeEdit.annotationId === note.id) {
      await finishRangeEdit();
      return;
    }
    if (annotationRangeEdit?.saving) return;
    closeRangeEdit();
    const edit = { id, annotationId: note.id, page: note.page, starting: true };
    annotationRangeEdit = edit;
    syncRangeEditButtons();
    try {
      const saved = await annotationEditor?.beforeAsk(id, note.id);
      if (annotationRangeEdit !== edit || state.active?.id !== id) return;
      const current = state.annotations.find(item => item.id === note.id) || note;
      edit.version = saved || current.edit_version;
      await switchTab('reader');
      if (annotationRangeEdit !== edit || state.active?.id !== id) return;
      readingShell?.setTool('select');
      const handles = await pdfReader?.startRangeEdit(current, draft => {
        if (annotationRangeEdit === edit) setRangeDraft(draft);
      });
      if (annotationRangeEdit !== edit) return;
      edit.starting = false;
      edit.manual = !handles;
      updateRangeEditBar();
      rangeEditBar.hidden = false;
    } catch (error) {
      if (annotationRangeEdit === edit) { closeRangeEdit(); toast(error.message, true); }
    }
    return;
  }
  if (action === 'page') { await switchTab('reader'); await pdfReader?.revealAnnotation(note.id,{page:note.page});return; }
  if (action === 'linked-ink') { await linkedHandwritingUI?.reveal(note,button.dataset.regionId);return; }
  if (action === 'ink-retry') { try{await inkQueue?.retry(button.dataset.inkId);}catch(error){toast(error.message,true);}return; }
  if (action === 'translate') {
    const id = state.active?.id, key = `${id}:${note.id}`;
    if (!id || translatingAnnotations.has(key)) return;
    translatingAnnotations.add(key); renderAnnotations();
    try {
      const result = await api('annotation_translate', { id, annotation_id: note.id, version: note.version, retry: failedTranslations.has(key) });
      failedTranslations.delete(key);
      const cardId = annotationThreads(state.annotations).roots?.get(note.id) || note.id;
      (state.expandedAnnotationTranslations ||= new Set()).add(JSON.stringify([id,cardId]));
      toast(result.duplicate ? '已有译文保存在原批注下。' : '译文已作为 PDF 批注保存。');
      if (state.active?.id === id) { await loadAnnotations(id); await refreshPage(note.page); }
    } catch (error) { failedTranslations.add(key); toast(`翻译未完成：${error.message}`, true); }
    finally { translatingAnnotations.delete(key); if (state.active?.id === id) renderAnnotations(); }
    return;
  }
  if (action === 'edit') {openAnnotation('edit', note);return;}
  if (action === 'remark') {await annotationEditor?.create('reply',{note,page:note.page});return;}
  if (action === 'handwriting') { await linkedHandwritingUI?.toggle(state.active, note); return; }
  if (action === 'handwriting-legacy') { await handwritingUI?.open(state.active,note);return; }
  if (action === 'linked-recognize'||action === 'linked-recognize-new') { await linkedHandwritingUI?.recognize(state.active.id,note,{fresh:action==='linked-recognize-new'});return; }
  if (action === 'delete') {
    const members = group || [note];
    if(members.some(part=>inkQueue?.hasPending(state.active.id,part.id))){toast('这条批注还有待保存笔迹，请先处理后再删除。',true);return;}
    if (button.dataset.confirm !== 'true') { button.dataset.confirm = 'true'; button.textContent = group ? '确认删除整组' : '确认删除'; setTimeout(() => { if (button.isConnected) { delete button.dataset.confirm; button.textContent = '删除'; } }, 5000); return; }
    if(members.some(part=>linkedHandwritingUI?.active(state.active.id,part.id))&&!await linkedHandwritingUI.finish())return;
    const id = state.active.id; button.disabled = true;
    try {
      for (const part of members) await annotationEditor?.beforeAsk(id,part.id);
      const result = await api('annotation_delete', { id, annotation_id: note.id, ...(group ? {markup_group:note.id} : {}) });
      for (const part of members) annotationEditor?.discard(id,part.id);
      toast('批注已删除');
      if (state.active?.id === id) {
        await loadAnnotations(id); await paperChatUI?.annotationsChanged(id);
        await Promise.all((result?.pages || [note.page]).map(refreshPage));
      }
    }
    catch (error) { toast(error.message, true); button.disabled = false; }
  }
}

function fileBase64(file) { return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = () => reject(new Error('无法读取所选文件。')); reader.readAsDataURL(file); }); }
function linkArguments(value) {
  const source = String(value || '').trim().replace(/^<(.*)>$/, '$1');
  if (/^(?:doi:\s*)?10\.\d{4,9}\/\S+$/i.test(source)) return { doi: source.replace(/^doi:\s*/i, '') };
  if (/^https?:\/\//i.test(source)) { try { const url = new URL(source); if (!url.username && !url.password && url.href.length <= 4096) return { url: url.href }; } catch {} }
  return null;
}
function importWarning(value) { return typeof value === 'string' ? value : value?.message || JSON.stringify(value); }
function importCount(value) { return Array.isArray(value) ? value.length : Number(value) || 0; }
function newImportSummary() { return { imported: 0, duplicates: 0, skipped: 0, pdfCount: 0, recordCount: 0, firstItem: null, filenames: [], needsReview: false, parseStatuses: [], warnings: [], warningCount: 0, acquisition: null }; }
function addImportResult(summary, result) {
  summary.imported += importCount(result.imported); summary.duplicates += importCount(result.duplicates); summary.skipped += importCount(result.skipped);
  const items = result.items || []; summary.recordCount += items.length; summary.pdfCount += items.filter(item => item.pdf).length;
  if (!summary.firstItem && items[0]) summary.firstItem = { id: items[0].id, title: title(items[0]), pdf: Boolean(items[0].pdf) };
  for (const item of items) {
    if (item.pdf_filename && summary.filenames.length < 3) summary.filenames.push(item.pdf_filename);
    summary.needsReview ||= Boolean(item.parse?.needs_review);
    if (item.parse?.status && !summary.parseStatuses.includes(item.parse.status)) summary.parseStatuses.push(item.parse.status);
  }
  if (result.acquisition) summary.acquisition = { status: result.acquisition.status, source_url: result.acquisition.source_url };
  const warnings = new Set([...(result.warnings || []), ...(result.acquisition?.warnings || []), ...items.flatMap(item => item.parse?.warnings || [])].map(importWarning));
  for (const warning of warnings) { if (summary.warnings.includes(warning)) continue; summary.warningCount++; if (summary.warnings.length < 100) summary.warnings.push(warning); }
}
function importOutcome(summary) {
  let text;
  if (summary.pdfCount) text = `${summary.pdfCount} 篇 PDF 已在文献库中保存`;
  else if (summary.recordCount || summary.imported || summary.duplicates) text = '仅保存文献资料，尚未取得 PDF';
  else text = '未保存文献或 PDF';
  if (summary.imported > 1) text += ` · 新增 ${summary.imported} 篇`;
  if (summary.duplicates) text += ` · 重复 ${summary.duplicates} 篇`;
  if (summary.skipped) text += ` · 跳过 ${summary.skipped} 项`;
  if (summary.needsReview) text += ' · 自动识别资料待核对';
  else if (summary.parseStatuses.includes('embedded-metadata')) text += ' · 已读取 PDF 内的文献资料';
  else if (summary.parseStatuses.includes('local-parse')) text += ' · 已提取 PDF 资料';
  return text;
}
async function uploadPdf(file) {
  if (file.size > 250 * 1024 * 1024) throw new Error('PDF 超过 250 MiB，请使用较小文件。');
  // A File is sent directly. No FileReader/base64/ArrayBuffer copy for PDFs.
  const response = await fetch(`./upload?filename=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: file });
  let data;
  try { data = await response.json(); } catch { throw new Error(`PDF 上传未返回可读取的结果（HTTP ${response.status}）。可重新拖入重试。`); }
  if (!response.ok || !data.ok) throw new Error(typeof data.error === 'string' ? data.error : data.error?.message || `PDF 未保存（HTTP ${response.status}）`);
  return data.result;
}
async function executeImport(job) {
  const summary = newImportSummary(); job.summary = summary;
  if (job.file && /\.pdf$/i.test(job.file.name)) {
    job.message = '正在上传、保存并解析 PDF…'; renderImportQueue();
    addImportResult(summary, await uploadPdf(job.file)); return summary;
  }
  let args = job.args;
  if (job.file) {
    if (!/\.(json|ris|bib)$/i.test(job.file.name)) throw new Error('文件格式暂不支持。请导入 PDF、JSON、RIS 或 BIB。');
    if (job.file.size > 32 * 1024 * 1024) throw new Error('资料文件超过 32 MiB，请分批导出后重新导入。');
    args = { filename: job.file.name, content_base64: await fileBase64(job.file) };
  }
  let offset = 0;
  while (true) {
    job.message = args.url || args.doi ? '正在获取论文、保存并解析资料…' : '正在保存并解析文献资料…'; renderImportQueue();
    const result = await api('import', { ...args, offset, limit: 100 }); addImportResult(summary, result);
    const total = result.total_files ?? result.total_records;
    if (total !== undefined) { job.message = `已处理 ${result.next_offset ?? total} / ${total} ${result.total_files !== undefined ? '个 PDF' : '条记录'} · 已导入 ${summary.imported} 篇`; renderImportQueue(); }
    if (result.done !== false || result.next_offset === null || result.next_offset === undefined) break;
    if (result.next_offset <= offset) throw new Error('批量导入未继续推进。已完成的记录已保留，可重试。');
    offset = result.next_offset;
  }
  return summary;
}
function renderImportQueue() {
  $('queue-toggle').hidden = !intake.total;
  const done = intake.completed + intake.failed;
  $('queue-toggle').textContent = intake.running ? `导入 ${done}/${intake.total}` : '导入结果';
  $('queue-summary').textContent = `${intake.running ? '正在依次处理' : '处理已结束'} · ${done}/${intake.total}${intake.failed ? ` · 失败 ${intake.failed}` : ''}${intake.metadataOnly ? ` · 仅文献资料 ${intake.metadataOnly}` : ''}`;
  const fragment = document.createDocumentFragment();
  for (const job of intake.records.slice(-50)) {
    const row = el('li', `queue-entry ${job.status}`); row.dataset.queueId = String(job.id);
    row.append(el('strong', '', `${job.status === 'pending' ? '等待 · ' : job.status === 'working' ? '正在处理 · ' : job.status === 'failed' ? '未完成 · ' : ''}${job.label}`), el('p', '', job.message || '等待前一项完成'));
    const summary = job.summary;
    if (summary?.filenames.length) row.append(el('p', 'saved-name', `保存文件：${summary.filenames.join('；')}`));
    if (summary?.warnings.length) row.append(el('p', 'queue-warning', `${summary.warnings.slice(0, 3).join('\n')}${summary.warningCount > 3 ? `\n还有 ${summary.warningCount - 3} 条提示，打开文献后请核对资料。` : ''}`));
    if (summary?.firstItem?.id) { const open = el('button', 'queue-paper', `打开：${summary.firstItem.title}`); open.dataset.queuePaper = summary.firstItem.id; row.append(open); }
    if (job.status === 'failed' && job.args) { const retry = el('button', 'button subtle queue-retry', '重试'); retry.dataset.queueRetry = String(job.id); row.append(retry); }
    if (job.status === 'failed' && !job.args) row.append(el('p', '', '可重新拖入这个文件重试。'));
    fragment.append(row);
  }
  $('queue-list').replaceChildren(fragment);
}
function enqueueImports(sources) {
  const capacity = Math.max(0, 50 - intake.pending.length - (intake.current ? 1 : 0));
  const accepted = sources.slice(0, capacity);
  for (const source of accepted) {
    const job = { ...source, id: ++intake.sequence, status: 'pending', message: '', summary: null };
    intake.pending.push(job); intake.records.push(job); intake.total++;
  }
  // Completed history never holds File objects or grows with library size.
  if (intake.records.length > 50) intake.records.splice(0, intake.records.length - 50);
  if (sources.length > accepted.length) toast(`队列最多同时处理 50 项；还有 ${sources.length - accepted.length} 项尚未加入，请稍后分批导入。`, true);
  if (accepted.length) { $('import-queue').hidden = false; renderImportQueue(); if (!intake.running) intake.promise = runImportQueue(); }
  return accepted.length;
}
async function runImportQueue() {
  intake.running = true;
  try {
    while (intake.pending.length) {
      const job = intake.pending.shift(); intake.current = job; job.status = 'working'; renderImportQueue();
      try {
        const summary = await executeImport(job);
        job.status = summary.pdfCount ? 'done' : summary.recordCount || summary.imported || summary.duplicates ? 'review' : 'skipped';
        job.message = importOutcome(summary); intake.completed++; if (!summary.pdfCount && (summary.recordCount || summary.imported || summary.duplicates)) intake.metadataOnly++;
        if (job.inputId && $(job.inputId).value.trim() === job.originalInput) $(job.inputId).value = '';
      } catch (error) {
        job.status = 'failed'; intake.failed++;
        const partial = job.summary && (job.summary.imported || job.summary.duplicates) ? `\n已完成部分已保留：${importOutcome(job.summary)}` : '';
        job.message = `${error.message || '导入未完成'}${partial}`;
      } finally {
        job.file = null; intake.current = null; renderImportQueue();
      }
      state.offset = 0; await loadList(); await loadStatus();
      if (!state.active && !state.openedId && job.summary?.firstItem?.id) await openPaper(job.summary.firstItem.id);
    }
  } finally { intake.running = false; intake.current = null; renderImportQueue(); }
}
function enqueueFiles(files) {
  const sources = Array.from(files || []).map(file => ({ file, label: file.name || '未命名文件' }));
  const count = enqueueImports(sources);
  if (count && $('import-dialog').open) closeDialog('import-dialog');
  return count;
}
function enqueueLink(value, inputId = null) {
  const originalInput = String(value || '').trim(); const args = linkArguments(originalInput); if (!args) return false;
  return enqueueImports([{ args, label: originalInput, originalInput, inputId }]) > 0;
}
function editableTarget(target) { return Boolean(target?.isContentEditable || target?.closest?.('input, textarea, select, [contenteditable]')); }
function handlePaste(event) {
  const text = event.clipboardData?.getData('text/plain')?.trim(); if (!text || !linkArguments(text)) return;
  const inputId = ['quick-import-source', 'import-source'].includes(event.target?.id) ? event.target.id : null;
  if (inputId === 'import-source') return;
  if (!inputId && editableTarget(event.target)) return;
  event.preventDefault();
  if (inputId) $(inputId).value = text;
  enqueueLink(text, inputId);
}
function transferLinks(transfer) {
  const value = transfer?.getData('text/uri-list') || transfer?.getData('text/plain') || '';
  return value.split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#')).map(value => ({ value, args: linkArguments(value) })).filter(entry => entry.args);
}
function handleDrop(event) {
  $('window-drop-overlay').hidden = true;
  if (boardUI?.isFlowOpen()) { event.preventDefault(); toast('请将 JSON 文件拖到流程面板内。'); return; }
  const files = event.dataTransfer?.files;
  if (files?.length) { event.preventDefault(); enqueueFiles(files); return; }
  if (editableTarget(event.target) && !['quick-import-source', 'import-source'].includes(event.target.id)) return;
  const links = transferLinks(event.dataTransfer); if (!links.length) return;
  event.preventDefault(); enqueueImports(links.map(entry => ({ args: entry.args, label: entry.value })));
  if ($('import-dialog').open) closeDialog('import-dialog');
}
function handleDragOver(event) {
  if (boardUI?.isFlowOpen()) { event.preventDefault(); $('window-drop-overlay').hidden = true; return; }
  const types = Array.from(event.dataTransfer?.types || []);
  if (types.includes('Files')) { event.preventDefault(); if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'; $('window-drop-overlay').hidden = false; }
  else if (!editableTarget(event.target) && (types.includes('text/uri-list') || types.includes('text/plain'))) event.preventDefault();
}
function importPapers(event) {
  event.preventDefault(); const source = $('import-source').value.trim(); errorAt('import-error', null);
  if (!source) { errorAt('import-error', '请粘贴资料链接、DOI 或填写本地路径，也可直接选择文件。'); return; }
  const args = linkArguments(source) || { path: source };
  if (enqueueImports([{ args, label: source, inputId: 'import-source', originalInput: source }])) closeDialog('import-dialog');
}
function openMetadata() {
  if (readingPanels?.visible('metadata')) { readingPanels.close('metadata'); return; }
  if (workbenchUI) return workbenchUI.edit(state.active);
  const item = state.active; if (!item) return;
  $('edit-title').value = item.title || ''; $('edit-authors').value = (item.author || []).map((author) => author.literal || [author.family, author.given].filter(Boolean).join(', ')).join('\n');
  $('edit-year').value = year(item); $('edit-citekey').value = item.citekey || ''; $('edit-tags').value = tags(item).join(', ');
  state.metadataDraft = { item: structuredClone(item), authorsText: $('edit-authors').value, yearText: $('edit-year').value };
  $('metadata-form').dataset.itemId = item.id; errorAt('metadata-error', null); openDialog('metadata-dialog');
}
async function saveMetadata(event) {
  event.preventDefault(); const id = event.target.dataset.itemId; setBusy(event.target, true); errorAt('metadata-error', null);
  try {
    const original = state.metadataDraft;
    const author = $('edit-authors').value === original?.authorsText ? original.item.author || [] : $('edit-authors').value.split(/[\n;；]/).map((line) => line.trim()).filter(Boolean).map((line) => { const parts = line.split(','); return parts.length > 1 ? { family: parts.shift().trim(), given: parts.join(',').trim() } : { literal: line }; });
    const issued = $('edit-year').value === original?.yearText ? original.item.issued || {} : $('edit-year').value ? { 'date-parts': [[Number($('edit-year').value)]] } : {};
    const metadata = { title: $('edit-title').value.trim(), author, citekey: $('edit-citekey').value.trim(), tags: $('edit-tags').value.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean), issued };
    const result = await api('update', { id, metadata });
    if (state.active?.id === id) { state.active = result; renderPaperHeader(); }
    closeDialog('metadata-dialog'); await loadList(); toast('文献资料已保存');
  } catch (error) { errorAt('metadata-error', error); } finally { setBusy(event.target, false); }
}
async function attachPdf(event) {
  event.preventDefault(); const id = event.target.dataset.itemId; setBusy(event.target, true); errorAt('attach-error', null);
  try { const result = await api('attach', { id, path: $('attach-path').value.trim() }); closeDialog('attach-dialog'); if (state.active?.id === id) { state.active = result; renderPaperHeader(); await requestPage(1); await loadAnnotations(id); } await loadList(); toast('PDF 已复制并关联'); }
  catch (error) { errorAt('attach-error', error); } finally { setBusy(event.target, false); }
}

function downloadText(result) {
  const blob = new Blob([result.text || ''], { type: result.mime || 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob); const anchor = el('a'); anchor.href = url; anchor.download = result.filename || 'export.txt'; document.body.append(anchor); anchor.click(); anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function escapeHtml(value) { return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]); }
function safeCitationHtml(html, plain) {
  // Parse in an inert document, then serialize only formatting tags and text; no source attributes survive.
  if (!html) return `<p>${escapeHtml(plain)}</p>`;
  const doc = new DOMParser().parseFromString(String(html), 'text/html');
  const allowed = new Set(['I', 'EM', 'B', 'STRONG', 'SPAN', 'DIV', 'P', 'BR', 'SUP', 'SUB']);
  function clean(node) {
    if (node.nodeType === Node.TEXT_NODE) return escapeHtml(node.textContent);
    if (node.nodeType !== Node.ELEMENT_NODE || ['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT'].includes(node.tagName)) return '';
    const body = [...node.childNodes].map(clean).join('');
    if (!allowed.has(node.tagName)) return body;
    const tag = node.tagName.toLowerCase(); return tag === 'br' ? '<br>' : `<${tag}>${body}</${tag}>`;
  }
  return [...doc.body.childNodes].map(clean).join('');
}
async function copyText(text, { label = '文本', html } = {}) {
  try {
    if (html !== undefined && navigator.clipboard?.write && window.ClipboardItem) await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([text], { type: 'text/plain' }), 'text/html': new Blob([safeCitationHtml(html, text)], { type: 'text/html' }) })]);
    else if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
    else throw new Error('clipboard unavailable');
    toast(`${label}已复制`);
  } catch { $('copy-fallback').value = text; $('text-dialog-title').textContent = label; openDialog('text-dialog'); $('copy-fallback').select(); }
}
let apaCopyPending = false;
async function cite(format) {
  const id = state.active?.id, apa = format === 'apa';
  if (!id || (apa && apaCopyPending)) return;
  const buttons = (apa ? [$('copy-apa'), $('toolbar-copy-apa')] : [$('export-bib')]).filter(Boolean);
  if (apa) {
    apaCopyPending = true;
    toast('正在核对 APA 7 引用资料…');
  }
  for (const button of buttons) { button.disabled = true; button.setAttribute('aria-busy', 'true'); }
  try {
    const result = await api('cite', { ids: [id], format, ...(apa ? { prepare_metadata: true } : {}) });
    if (!apa) { downloadText(result); toast('BibLaTeX 已导出'); return; }
    if (state.active?.id !== id) return;
    if (result.prepared !== true) throw new Error('引用资料检查尚未启用，请重新加载 Paper Library 插件后再试。');
    if (result.missing_fields?.length) {
      toast(`未复制 APA 7。缺少${result.missing_fields.join('、')}。${result.lookup_message || '请在「资料详情」核对后重试。'}`, true);
      return;
    }
    await copyText(result.text, { label: 'APA 7 引用', html: result.html });
  } catch (error) {
    if (!apa || state.active?.id === id) toast(error.message, true);
  } finally {
    if (apa) apaCopyPending = false;
    for (const button of buttons) {
      button.removeAttribute('aria-busy');
      button.disabled = !state.active || Boolean(state.active.archived || state.catalogSlideId);
    }
  }
}
async function exportNotes() {
  const format = $('export-notes').value; if (!format || !state.active) return;
  try { downloadText(await api('export_annotations', { id: state.active.id, format })); toast('批注已导出'); } catch (error) { toast(error.message, true); } finally { $('export-notes').value = ''; }
}
async function exportLibrary() {
  const button = $('export-library'); button.disabled = true; button.textContent = '正在导出…';
  try {
    const result = await api('export_library', { format: 'biblatex' });
    downloadText(result); toast(`已导出 ${result.count} 条文献与数据集引用资料的 BibLaTeX`);
  } catch (error) { toast(`文献库导出未完成：${error.message}`, true); }
  finally { button.disabled = false; button.textContent = '导出文献库'; }
}
async function buildBibliography() {
  const button = $('build-bibliography'); button.disabled = true; button.textContent = '正在生成…';
  try {
    const result = await api('bibliography_build', {});
    const lines = [
      `已为 ${result.count} 条文献与数据集生成 BibTeX 引用文件；此操作不选择本次引用。`, ``,
      `references.bib：${result.bib_path}（${result.bib_bytes} 字节）`,
      `身份审计：${result.audit_path}`, ``,
      `引用键冲突：${result.conflicts}；DOI 重复：${result.doi_duplicates}；PDF 文件缺失：${result.pdf_missing}`,
      `缺 DOI：${result.missing?.doi ?? 0}（其中 ${result.actionable?.lookup_by_url ?? 0} 条有页面链接可用「补全资料」，${result.actionable?.manual_only ?? 0} 条需手工补齐）；缺年份：${result.missing?.year ?? 0}；缺作者：${result.missing?.author ?? 0}；缺题名：${result.missing?.title ?? 0}`, ``,
      result.verification?.requested
        ? `在线核验 ${result.verification.checked} 条：登记一致 ${result.verification.provider_confirmed}；字段冲突 ${result.verification.conflict}；不可用 ${result.verification.unavailable}${result.verification.truncated ? `；其余 ${result.verification.remaining} 条未核验` : ''}。逐字段明细见审计文件，核验不回写目录。`
        : `未做在线 DOI 核验。需要时通过 library_bibliography 工具（verify:true，有界分批）显式触发；核验只比较公开登记信息，不回写目录。`,
      ...(result.warnings || []).map(warning => `注意：${warning}`),
    ];
    $('copy-fallback').value = lines.join('\n'); $('text-dialog-title').textContent = 'references.bib 与文献核对报告'; openDialog('text-dialog');
    toast(result.conflicts || result.doi_duplicates ? `引用库已构建，发现 ${result.conflicts + result.doi_duplicates} 处身份问题，请查看审计。` : '引用库与身份审计已写入文献库 exports 目录');
  } catch (error) { toast(`引用库构建未完成：${error.message}`, true); }
  finally { button.disabled = false; button.textContent = '生成 references.bib'; }
}

function currentHarnessRoute() {
  const context = state.harnessContext;
  return context?.status === 'ready' && context.provider && context.model ? { provider: context.provider, id: context.model, sessionId: context.sessionId, reasoningEffort: context.reasoningEffort } : null;
}
function manualModel() {
  const value = $('feedback-model').value;
  return value === '' ? null : state.models[Number(value)] || null;
}
function renderModelRoute() {
  const route = currentHarnessRoute();
  const loading = state.harnessContext?.status === 'loading';
  $('feedback-model').closest('label').hidden = Boolean(route) || loading;
  $('current-harness-model').hidden = !route && !loading;
  $('refresh-models').hidden = Boolean(route);
  if (route) {
    $('current-harness-model-name').textContent = `${route.provider} / ${route.id}`;
    $('model-status').textContent = '自动跟随当前 DSH 会话的模型。请求会发送当前文献资料与批注，并使用模型额度。';
  } else if (loading) {
    $('current-harness-model-name').textContent = '正在读取当前会话的模型…';
    $('model-status').textContent = '模型就绪后即可请求反馈；已保存的批注不受影响。';
  }
  $('request-feedback').disabled = state.aiBusy || loading || !(route || manualModel());
}
function announceReady() {
  if (window.parent !== window) window.parent.postMessage({ type: 'paper-library:ready', version: 1 }, window.location.origin);
}
function receiveHarnessContext(event) {
  if (event.origin === window.location.origin && event.source === window.parent && window.parent !== window && event.data?.version === 1) {
    if (event.data.type === 'paper-library:restore') {
      if(durableReaderLoaded){if(initializedReader&&event.data.snapshot?.workspace)void restoreWorkspaceSnapshot(event.data.snapshot.workspace);return;}
      readerRestore = event.data.snapshot;
      if (initializedReader) void restoreReaderState().then(()=>restoreWorkspaceSnapshot(event.data.snapshot?.workspace));
      return;
    }
    if (event.data.type === 'paper-library:reader-state-error') { toast(event.data.error || '阅读草稿暂未保存到主窗口。', true); return; }
    if (event.data.type === 'paper-library:open-paper') {
      // The host re-navigated this mounted tab to another paper (split panes).
      const id = event.data.id;
      if (typeof id === 'string' && /^[A-Za-z0-9_-]{1,160}$/.test(id) && id !== state.active?.id) void openPaper(id).catch(error => toast(error.message, true));
      return;
    }
  }
  if (window.parent === window || event.source !== window.parent || event.origin !== window.location.origin) return;
  const data = event.data;
  if (!data || typeof data !== 'object' || data.type !== 'paper-library:context' || data.version !== 1) return;
  const stringValue = (value) => typeof value === 'string' && value.length <= 500 ? value : '';
  const ready = data.status === 'ready';
  const context = { provider: ready ? stringValue(data.provider) : '', model: ready ? stringValue(data.model) : '', sessionId: stringValue(data.sessionId), reasoningEffort: ready ? stringValue(data.reasoningEffort) : '', status: ['ready', 'loading', 'unavailable'].includes(data.status) ? data.status : 'unavailable' };
  if (JSON.stringify(context) === JSON.stringify(state.harnessContext)) return;
  state.harnessContext = context; ++state.modelTicket; state.models = [];
  $('feedback-model').replaceChildren(el('option', '', '正在确认可用模型…'));
  $('feedback-model').firstElementChild.value = '';
  renderModelRoute();
  if (!currentHarnessRoute()) loadModels();
}
async function loadModels() {
  if (currentHarnessRoute() || state.harnessContext?.status === 'loading') { renderModelRoute(); return; }
  const ticket = ++state.modelTicket;
  const select = $('feedback-model');
  try {
    const result = await api('models');
    if (ticket !== state.modelTicket || currentHarnessRoute()) return;
    const candidates = Array.isArray(result) ? result : result.models || [];
    state.models = candidates.map((model) => typeof model === 'string' ? { id: model, name: model } : { ...model, id: model.id || model.model || model.modelId, provider: model.provider || model.providerId }).filter((model) => model.id);
    const options = state.models.map((model, index) => { const option = el('option', '', model.name || model.label || model.id); option.value = String(index); return option; });
    const placeholder = el('option', '', '选择已配置的模型'); placeholder.value = '';
    select.replaceChildren(placeholder, ...options);
    if (!options.length) { select.append(el('option', '', '没有可用模型')); $('model-status').textContent = result.reason || result.message || '请在 DeepSeek Harness 中配置模型后重试。'; }
    else {
      const saved = readPreference(modelKey()); const index = state.models.findIndex((model) => `${model.provider || ''}/${model.id}` === saved); select.value = index >= 0 ? String(index) : '';
      $('model-status').textContent = '尚未收到当前 DSH 会话的模型信息，可明确选择已配置的模型。请求会使用模型额度。';
    }
    renderModelRoute();
  } catch (error) { if (ticket !== state.modelTicket || currentHarnessRoute()) return; state.models = []; select.replaceChildren(el('option', '', '模型服务暂不可用')); $('model-status').textContent = error.message; renderModelRoute(); }
}
async function loadFeedback(id) {
  try {
    const result = await api('feedback', { id }); if (state.active?.id !== id) return;
    const fragment = document.createDocumentFragment();
    for (const feedback of (result.feedback || []).filter(value=>!state.active?.pdf).slice(-10).reverse()) {
      const entry = el('article', 'feedback-entry'); const header = el('header');
      header.append(el('span', 'ai-badge', 'AI 生成'), el('span', '', [feedback.model, displayDate(feedback.generated || feedback.created || feedback.timestamp)].filter(Boolean).join(' · ')));
      entry.append(header, el('p', '', feedback.text || feedback.comment || feedback.content || ''));
      if (feedback.annotation_ids?.length) entry.append(el('p', 'small muted', `依据 ${feedback.annotation_ids.length} 条批注`)); fragment.append(entry);
    }
    $('feedback-list').replaceChildren(fragment);
  } catch (error) { if (state.active?.id === id) { $('feedback-status').textContent = `已有反馈暂未读取：${error.message}`; $('feedback-status').classList.add('error'); } }
}
async function requestFeedback(id = state.active?.id, automatic = false) {
  if (!id) return;
  if (state.harnessContext?.status === 'loading') { toast('当前 DSH 会话的模型尚在读取。批注已保存，模型就绪后可请求反馈。'); return; }
  if (state.aiBusy) { if (automatic) toast('AI 请求仍在进行；本次批注已保存，可稍后手动请求新反馈。'); return; }
  if (!currentHarnessRoute() && !state.models.length) await loadModels();
  const model = currentHarnessRoute() || manualModel();
  if (!model) { toast('批注已保留。请在 DSH 当前会话选择模型，或在此明确选择已配置的模型。', true); return; }
  state.aiBusy = true; $('request-feedback').disabled = true;
  $('feedback-status').classList.remove('error'); $('feedback-status').textContent = '正在根据已保存批注生成反馈…';
  if (automatic) toast('批注已保存，正在请求 AI 反馈…');
  try {
    const result = await api('ai_feedback', { id, model: model.id, provider: model.provider, ...(model.sessionId ? { session_id: model.sessionId } : {}), ...(model.reasoningEffort ? { reasoning_effort: model.reasoningEffort } : {}) });
    const warnings = result?.warnings || [];
    const summary = result?.split ? `已按 ${result.replies?.length || 0} 条批注分别写入回复。`
      : result?.combined ? '模型返回了一条合并回答；已保存为一条反馈，未复制到每条批注。'
      : '反馈已保存，标记为 AI 生成。';
    if (state.active?.id === id) { $('feedback-status').textContent = [summary, ...warnings].join(' '); await loadFeedback(id); await loadAnnotations(id); if (state.active.pdf) await requestPage(state.page); }
    toast([summary, ...warnings].join(' '), warnings.length > 0);
  } catch (error) {
    if (state.active?.id === id) { $('feedback-status').textContent = `反馈未生成：${error.message}\n批注已保存，可修复模型配置后重试。`; $('feedback-status').classList.add('error'); }
    toast(`AI 反馈未完成：${error.message}`, true);
  } finally { state.aiBusy = false; renderModelRoute(); }
}

function svgEl(tag, attrs, text) { const node = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [key, value] of Object.entries(attrs || {})) node.setAttribute(key, value); if (text !== undefined) node.textContent = text; return node; }
async function loadGraph() {
  if (knowledgeGraphUI) return knowledgeGraphUI.load(state.active);
  if (!state.active) return; const id = state.active.id;
  $('graph-stage').replaceChildren(el('div', 'loading', '正在整理文献联系…'));
  try {
    const graph = await api('graph', { id, limit: 80 }); if (id !== state.active?.id) return;
    renderGraph(graph);
  } catch (error) { if (id === state.active?.id) $('graph-stage').replaceChildren(emptyState('图谱暂未读取', error.message)); }
}
function renderGraph(graph) {
  const nodes = (graph.nodes || []).slice(0, 80); const byId = new Map(nodes.map((node) => [node.id, node]));
  const edges = (graph.edges || []).filter((edge) => byId.has(edge.source) && byId.has(edge.target)).slice(0, 160);
  if (!nodes.length) { $('graph-stage').replaceChildren(emptyState('从一条联系开始', '添加文献关系或标签，图谱会随之生长。')); $('graph-links').replaceChildren(); $('graph-status').textContent = ''; return; }
  const width = 760, height = nodes.length > 18 ? 500 : 390; const center = nodes.find((node) => node.id === state.active?.id) || nodes[0];
  const positions = new Map([[center.id, { x: width / 2, y: height / 2 }]]); const rest = nodes.filter((node) => node.id !== center.id);
  rest.forEach((node, index) => { const ring = rest.length > 18 && index >= 18 ? 2 : 1; const start = ring === 2 ? 18 : 0; const count = ring === 2 ? rest.length - 18 : Math.min(rest.length, 18); const angle = ((index - start) / count) * Math.PI * 2 - Math.PI / 2; positions.set(node.id, { x: width / 2 + Math.cos(angle) * (ring === 2 ? 295 : rest.length > 18 ? 150 : 225), y: height / 2 + Math.sin(angle) * (ring === 2 ? 210 : rest.length > 18 ? 112 : 132) }); });
  const svg = svgEl('svg', { viewBox: `0 0 ${width} ${height}`, role: 'group', 'aria-label': '文献关系图，文献节点可通过 Tab 键选中并打开' });
  for (const edge of edges) { const source = positions.get(edge.source), target = positions.get(edge.target); const line = svgEl('line', { x1: source.x, y1: source.y, x2: target.x, y2: target.y, stroke: edge.relation === 'contradicts' ? '#b27b64' : '#cbd4c4', 'stroke-width': 1.2, 'stroke-dasharray': edge.relation === 'related' ? '4 4' : 'none' }); line.append(svgEl('title', {}, `${relationNames[edge.relation] || edge.relation} · ${provenanceText(edge.provenance)}`)); svg.append(line); }
  for (const node of nodes) {
    const point = positions.get(node.id); const isPaper = node.type !== 'tag'; const isCenter = node.id === center.id;
    const group = svgEl('g', { transform: `translate(${point.x},${point.y})`, class: 'graph-node', ...(isPaper ? { tabindex: '0', role: 'button', 'aria-label': `打开文献：${node.label}` } : { role: 'img', 'aria-label': `标签：${node.label}` }) });
    group.dataset.graphId = node.id; group.dataset.nodeType = node.type || 'paper';
    group.append(svgEl('title', {}, node.label), svgEl('circle', { r: isCenter ? 15 : isPaper ? 8 : 5, fill: isPaper ? '#28675c' : '#b8995a', stroke: '#fdfcf8', 'stroke-width': 3 }));
    if (nodes.length <= 22 || isCenter) { const label = String(node.label || ''); group.append(svgEl('text', { x: 0, y: isCenter ? 34 : 24, 'text-anchor': 'middle', fill: '#61715e', 'font-size': isCenter ? 12 : 10 }, label.length > 24 ? `${label.slice(0, 23)}…` : label)); }
    svg.append(group);
  }
  $('graph-stage').replaceChildren(svg);
  $('graph-status').textContent = `${nodes.length} 个节点 · ${edges.length} 条联系${graph.truncated || graph.nodes?.length > 80 || (graph.edges?.length > 160) ? ' · 当前展示范围已达上限' : ''}。关系依据见下方；节点位置仅用于浏览。`;
  const fragment = document.createDocumentFragment();
  for (const edge of edges.slice(0, 40)) {
    const row = el('div', 'graph-link-row'); row.append(el('span', '', `${byId.get(edge.source)?.label || edge.source} `), el('strong', '', relationNames[edge.relation] || edge.relation), el('span', '', ` ${byId.get(edge.target)?.label || edge.target}`));
    row.append(el('p', '', `依据：${provenanceText(edge.provenance)}${edge.note ? ` · ${edge.note}` : ''}`)); fragment.append(row);
  }
  if (!edges.length) fragment.append(el('p', 'muted small', '当前文献还没有联系。可添加标签，或手动记录文献之间的支持、矛盾与引用关系。'));
  if (edges.length > 40) fragment.append(el('p', 'small muted', '下方列出前 40 条关系。打开具体文献可缩小图谱范围。'));
  $('graph-links').replaceChildren(fragment);
}
function provenanceText(provenance) { if (!provenance) return '来源未记录'; if (typeof provenance === 'string') return ({ manual: '手动记录', 'user-asserted': '读者明确记录', tag: '文献标签', metadata: '文献资料', 'catalog-metadata': '文献库标签资料' })[provenance] || provenance; return [provenance.kind || provenance.type || provenance.source, provenance.note, provenance.created].filter(Boolean).join(' · ') || JSON.stringify(provenance); }
async function loadLinkTargets() {
  const query = $('link-search').value.trim(); const source = $('link-form').dataset.itemId;
  try { const result = await api('list', { query, limit: 40, offset: 0 }); if (query !== $('link-search').value.trim() || source !== $('link-form').dataset.itemId) return; const options = [el('option', '', '选择目标文献')]; options[0].value = ''; for (const item of (result.items || []).filter((entry) => entry.id !== source)) { const option = el('option', '', title(item)); option.value = item.id; options.push(option); } $('link-target').replaceChildren(...options); }
  catch (error) { errorAt('link-error', error); }
}
function openLink() { if (!state.active) return; $('link-form').dataset.itemId = state.active.id; $('link-source').textContent = title(state.active); $('link-search').value = ''; $('link-note').value = ''; errorAt('link-error', null); openDialog('link-dialog'); loadLinkTargets(); }
async function saveLink(event) {
  event.preventDefault(); setBusy(event.target, true); errorAt('link-error', null);
  try { await api('link', { source: event.target.dataset.itemId, target: $('link-target').value, relation: $('link-relation').value, note: $('link-note').value.trim() }); closeDialog('link-dialog'); await loadGraph(); toast('文献联系已保存'); }
  catch (error) { errorAt('link-error', error); } finally { setBusy(event.target, false); }
}

$('paper-list').addEventListener('click', (event) => { const card = event.target.closest('[data-id]'); if (card) openResource(state.items.find(item => item.id === card.dataset.id)); });
const searchMetadata = debounce(() => {
  if ($('catalog-search-scope').value !== 'metadata') return;
  state.query = $('search').value.trim();
  state.offset = 0;
  void loadList();
});
const catalogSearchUI = window.PaperCatalogSearch?.create({
  api, toast, prepare: prepareWorkspaceNavigation,
  project: () => state.project ? { id: state.project, title: projectList.find(item => item.id === state.project)?.title || '当前阅读项目' } : null,
  searchMetadata,
  async navigate({ paper_id, page }) {
    const ticket = await openPaper(paper_id);
    if (ticket !== state.itemTicket || state.active?.id !== paper_id || !state.active.pdf || page > state.pageCount) return false;
    return Boolean(await requestPage(page));
  },
});
if (!catalogSearchUI) {
  $('catalog-search-scope').value = 'metadata';
  $('catalog-search-scope').hidden = true;
  $('search').addEventListener('input', searchMetadata);
  $('catalog-search-form').addEventListener('submit', event => { event.preventDefault(); searchMetadata(); });
}
$('previous-list').addEventListener('click', () => { state.offset = Math.max(0, state.offset - state.limit); loadList(); });
$('next-list').addEventListener('click', () => { state.offset += state.limit; loadList(); });
$('list-page-size').addEventListener('change', event => {
  const limit = Number(event.currentTarget.value);
  if (!catalogPageSizes.has(limit) || limit === state.limit) return;
  state.limit = limit;
  state.offset = 0;
  void persistence?.patch('catalog:view', { pageSize: limit }).catch(() => {});
  void loadList();
});
$('refresh').addEventListener('click', () => { organizationUI?.invalidateDistribution();void loadStatus().then(() => { if (state.importQueue) ensureImportWatch(); else stopImportWatch(); }); loadList(); if (state.active && state.tab === 'annotations') loadModels(); });
$('export-library').addEventListener('click', exportLibrary);
$('build-bibliography').addEventListener('click', buildBibliography);
$('back-library').addEventListener('click', () => { document.querySelector('.workspace').classList.remove('show-detail'); paperChatUI?.visible(false); });
for (const button of document.querySelectorAll('[data-tab]')) button.addEventListener('click', () => {
  const panel = button.dataset.tab === 'annotations' ? 'annotations' : button.dataset.tab === 'conversation' ? 'chat' : null;
  if (panel && state.tab !== 'graph' && !workbenchUI?.isTable()) {
    const wasOpen = Boolean(readingPanels?.visible(panel));
    if (panel === 'chat') {
      if (readingPanels?.toggleConversation) readingPanels.toggleConversation(); else if (wasOpen) readingPanels.close('chat'); else readingPanels?.show('chat');
    } else if (wasOpen) readingPanels.close(panel); else readingPanels?.show(panel);
    const paperId = state.active?.id;
    void switchTab('reader').then(() => {
      if (panel === 'annotations' && !wasOpen && state.active?.id === paperId) { void loadAnnotations(paperId); loadFeedback(paperId); if (!paperChatUI?.available() && !currentHarnessRoute() && !state.models.length) loadModels(); }
    });
    return;
  }
  void switchTab(button.dataset.tab);
});
$('import-open').addEventListener('click', () => { errorAt('import-error', null); $('import-result').textContent = ''; openDialog('import-dialog'); });
$('welcome-import').addEventListener('click', () => { if (state.libraryCount) { if (state.items[0]) openResource(state.items[0]); else { document.querySelector('.workspace').classList.remove('show-detail'); $('search').focus(); } } else { workbenchUI?.setTable(true); } });
for (const button of document.querySelectorAll('.dialog-close')) button.addEventListener('click', () => { const dialog = button.closest('dialog'); if (dialog.id === 'annotation-dialog' && annotationSaveBusy) return; dialog.close(); });
for (const dialog of document.querySelectorAll('dialog')) dialog.addEventListener('click', (event) => { if (event.target === dialog) { const rect = dialog.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) { if (dialog.id === 'annotation-dialog') void dismissAnnotation(); else dialog.close(); } } });
$('annotation-dialog').addEventListener('cancel', event => { if (annotationSaveBusy) event.preventDefault(); });
$('import-form').addEventListener('submit', importPapers);
$('import-manual')?.addEventListener('click',()=>{
  if(!workbenchUI)return;
  const url=linkArguments($('import-source').value)?.url;
  closeDialog('import-dialog');
  if(workbenchUI.edit(null)&&url){
    const field=$('edit-url');field.value=url;field.dispatchEvent(new Event('input',{bubbles:true}));
  }
});
$('import-file').addEventListener('change', () => { enqueueFiles($('import-file').files); $('import-file').value = ''; });
$('quick-import-form').addEventListener('submit', (event) => { event.preventDefault(); if (!enqueueLink($('quick-import-source').value, 'quick-import-source')) toast('请输入完整论文链接或 DOI。', true); });
$('drop-zone').addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); $('import-file').click(); } });
$('queue-toggle').addEventListener('click', () => { $('import-queue').hidden = !$('import-queue').hidden; });
$('queue-hide').addEventListener('click', () => { $('import-queue').hidden = true; });
$('queue-list').addEventListener('click', (event) => {
  const paper = event.target.closest('[data-queue-paper]'); if (paper) { openPaper(paper.dataset.queuePaper); return; }
  const retry = event.target.closest('[data-queue-retry]'); if (!retry) return;
  const job = intake.records.find(entry => String(entry.id) === retry.dataset.queueRetry);
  if (job?.args) enqueueImports([{ args: job.args, label: job.label, inputId: job.inputId, originalInput: job.originalInput }]);
});
document.addEventListener('paste', handlePaste);
document.addEventListener('dragover', handleDragOver);
document.addEventListener('dragenter', handleDragOver);
document.addEventListener('dragleave', (event) => { if (!event.relatedTarget) $('window-drop-overlay').hidden = true; });
document.addEventListener('dragend', () => { $('window-drop-overlay').hidden = true; });
document.addEventListener('drop', handleDrop);
$('metadata-open').addEventListener('click', openMetadata); $('metadata-form').addEventListener('submit', event => { if (!workbenchUI) return saveMetadata(event); });
$('attach-open').addEventListener('click', () => { if (!state.active) return; $('attach-form').dataset.itemId = state.active.id; errorAt('attach-error', null); openDialog('attach-dialog'); }); $('attach-form').addEventListener('submit', attachPdf);
$('copy-apa').addEventListener('click', () => cite('apa'));
const headerCitation=el('button','button subtle','复制 APA 7');headerCitation.id='toolbar-copy-apa';headerCitation.type='button';headerCitation.title='复制当前文献的 APA 7 引用';headerCitation.hidden=true;headerCitation.addEventListener('click',()=>void cite('apa'));$('toolbar-paper').after(headerCitation); $('export-bib').addEventListener('click', () => cite('biblatex')); $('export-notes').addEventListener('change', exportNotes);
$('previous-page').addEventListener('click', () => advancePage(-1)); $('next-page').addEventListener('click', () => advancePage(1));
$('page-number').addEventListener('change', () => requestPage($('page-number').value));
$('word-layer').addEventListener('pointerup', () => setTimeout(readSelection, 0)); $('word-layer').addEventListener('keyup', readSelection);
$('clear-selection').addEventListener('click', () => {clearSelection();publishReaderState();});
$('annotate-selection').addEventListener('click', () => {
  const selection = state.selection;
  if (!selection) return;
  if (selection.review) { void autoMarkup(selection, selection.intent); return; }
  const { intent, color } = selection.intent || {};
  openAnnotation(Object.hasOwn(MARKUP_LABELS, intent) ? intent : (readingShell?.markup() || 'highlight'), null, {selection,color});
});
$('discuss-selection').addEventListener('click', () => {
  if (state.selection?.segments) return toast('请先保存跨页批注，再从侧栏选作提问材料。', true);
  paperChatUI?.useSelection(state.selection);
});
$('annotation-comment').addEventListener('input', publishReaderState);
$('annotation-dialog').addEventListener('close', publishReaderState);
$('page-note').addEventListener('click', () => openAnnotation('note')); $('annotation-form').addEventListener('submit', saveAnnotation); $('annotation-list').addEventListener('click', event=>void handleNoteAction(event).catch(error=>toast(error.message,true)));
document.addEventListener('annotation-page',event=>{if(!['previous','next'].includes(event.detail))return;pendingPdfAnnotationLink=null;const total=visibleAnnotationThreads().notes.length;state.noteOffset=Math.max(0,Math.min(Math.max(0,Math.ceil(total/40)-1)*40,state.noteOffset+(event.detail==='next'?40:-40)));renderAnnotations();$('annotation-list').scrollTop=0;});
// Rail → PDF: clicking a card body (never its action buttons) reveals the
// matching markup in the document and flashes it.
$('annotation-list').addEventListener('click', event => {
  if (event.target.closest('button, a, input, textarea, summary, details, [data-note-action]')) return;
  const card = event.target.closest('.annotation-card[data-annotation-id]');
  if (!card || !state.active?.pdf) return;
  const note = state.annotations.find(entry => entry.id === card.dataset.annotationId);
  if (!note) return;
  linkAnnotationCard(note.id);
  if (state.tab !== 'reader' && state.tab !== 'annotations') void switchTab('reader');
  void pdfReader?.revealAnnotation(note.id, { page: note.page }).catch(error=>toast(error.message,true));
});
$('request-feedback').addEventListener('click', () => requestFeedback());
$('auto-feedback').addEventListener('change', () => { savePreference(preferenceKey(), String($('auto-feedback').checked)); if ($('auto-feedback').checked) toast('已开启：保存批注后会调用所选模型，并使用模型额度。'); });
$('feedback-model').addEventListener('change', () => { const model = manualModel(); if (model) savePreference(modelKey(), `${model.provider || ''}/${model.id}`); renderModelRoute(); });
$('link-open').addEventListener('click', openLink); $('link-form').addEventListener('submit', saveLink); $('link-search').addEventListener('input', debounce(loadLinkTargets));
function activateGraphNode(event) { const node = event.target.closest('[data-graph-id]'); if (node && node.dataset.nodeType !== 'tag') openPaper(node.dataset.graphId); }
$('graph-stage').addEventListener('click', activateGraphNode); $('graph-stage').addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activateGraphNode(event); } });
function shouldHandleGlobalSearchKey(event, env = {}) {
  if (!event || event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.altKey) return false;
  if (!(event.metaKey || event.ctrlKey) || String(event.key || '').toLowerCase() !== 'k') return false;
  const target = event.target;
  const doc = env.document || (typeof document !== 'undefined' ? document : null);
  if (target?.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable=""], .cm-editor, .cm-content')) return false;
  if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName || ''))) return false;
  if (env.latexOpen || env.body?.classList?.contains?.('latex-focused') || doc?.body?.classList?.contains?.('latex-focused')) return false;
  const latexView = doc?.getElementById?.('latex-view');
  if (latexView && latexView.hidden === false) return false;
  if (env.boardOpen) {
    const inBoard = !target || target === (env.body || doc?.body) || target.closest?.('#board-view, .board-view, #board-canvas, .board-canvas') || env.boardCanvasFocused;
    if (inBoard) return false;
  }
  return true;
}
window.PaperAppKeyGuards = { shouldHandleGlobalSearchKey };
document.addEventListener('keydown', async (event) => {
  if (!shouldHandleGlobalSearchKey(event, { latexOpen: latexUI?.isOpen(), boardOpen: boardUI?.isOpen() })) return;
  event.preventDefault();
  if(annotationSaveBusy){toast('批注正在保存，请稍候再检索。',true);return;}
  if(!await dismissAnnotation())return;
  if(workspaceNavigationUI&&(workspaceNavigationUI.state().section!=='paper'||boardUI?.isOpen()||latexUI?.isOpen())){
    if(!await workspaceNavigationUI.selectRoot('paper'))return;
  }
  if(boardUI?.isFlowOpen()&&!await boardUI.close({focus:false}))return;
  if(handwritingUI?.isOpen()){toast('请先保存或关闭手写便签。');return;}
  if($('resource-dialog')?.open&&resourceUI?.closeDialog&&!await resourceUI.closeDialog())return;
  for(const dialog of document.querySelectorAll('dialog[open]'))if(dialog.id!=='resource-dialog')dialog.close();
  if(readingPanels&&state.active&&!workbenchUI?.isTable())readingPanels.showLibrary();
  else document.querySelector('.workspace').classList.remove('show-detail');
  $('search').focus();$('search').select();
});
let workspaceStorageKey;
async function workspaceStateKey(){
  if(!workspaceStorageKey)workspaceStorageKey=(async()=>{
    let scope=new URLSearchParams(location.search).get('workspace')||'';
    if(!scope&&window.parent===window){
      const previous=history.state;
      scope=typeof previous?.paperLibraryWorkspace==='string'?previous.paperLibraryWorkspace:crypto.randomUUID();
      if(scope!==previous?.paperLibraryWorkspace)history.replaceState({...previous,paperLibraryWorkspace:scope},'');
    }
    const identity=JSON.stringify([ENTRY_VIEW,ENTRY_PAPER,scope.slice(0,500)]);
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(identity));
    workspaceStorageKey='workspace:last:tab-'+Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
    return workspaceStorageKey;
  })();
  return workspaceStorageKey;
}
function publishWorkspaceState(workspace){if(persistence){if(typeof workspaceStorageKey==='string')void persistence.put(workspaceStorageKey,workspace).catch(()=>{});else void workspaceStateKey().then(key=>persistence.put(key,workspace)).catch(()=>{});}if(window.parent!==window)window.parent.postMessage({type:'paper-library:workspace-state',version:1,workspace},window.location.origin);}
function workspaceSnapshot(){const current=latexUI?.isOpen()?latexUI.current?.():boardUI?.isOpen()?boardUI.current?.():workspaceNavigationUI?.state().current;return {section:workspaceNavigationUI?.state().section||'paper',current:current?{kind:current.kind,id:current.id,title:current.title}:null,table:workbenchUI?.isTable()===true};}
async function restoreWorkspaceSnapshot(value){if(ENTRY_PAPER||!value||!['paper','dataset','board','latex','project','notes','scholar'].includes(value.section))return;try{if(value.current&&['dataset','board','latex'].includes(value.current.kind)){await workspaceNavigationUI?.navigate(value.current);}else if(value.table||value.section!=='paper'){await workspaceNavigationUI?.selectRoot(value.section);}}catch(error){toast(`工作区恢复失败：${error.message}`,true);}}
function publishReaderState({ rememberOpen = false } = {}) {
  if(initializedReader&&!restoringReader)publishWorkspaceState(workspaceSnapshot());

  if (restoringReader || !state.active || state.active.resource_kind === 'dataset' || workbenchUI?.isTable() || (workbenchUI && readerPaperId !== state.active.id)) return true;
  const snapshot = { workspace:workspaceSnapshot(), paperId: state.active.id, page: state.page, tab: state.tab, chatDraft: paperChatUI?.draft() || '', chatContext: paperChatUI?.context() || { annotationRefs: [] },
    ...(readingPanels ? {panels:{outline:readingPanels.visible('outline'),elements:documentElementsUI?.selected(),annotations:readingPanels.visible('annotations'),metadata:readingPanels.visible('metadata'),chat:readingPanels.visible('chat'),side:$('reading-workspace').dataset.readingSide || 'left'}} : {}),
    ...(state.selection?.id===state.active.id && !state.selection.temporary ? {readerSelection:{page:state.selection.page,text:state.selection.text,rects:state.selection.rects,...(state.selection.segments?{segments:state.selection.segments}:{})}} : {}),
  };
  if ($('annotation-dialog').open && state.annotationDraft?.id === state.active.id) {
    const draft = state.annotationDraft;
    snapshot.annotationDraft = { mode: draft.mode, id: draft.id, page: draft.page, color: draft.color, ...(draft.width !== undefined ? {width:draft.width} : {}), comment: $('annotation-comment').value,
      ...(draft.note ? { note: { id: draft.note.id, page: draft.note.page } } : {}),
      ...(draft.selection ? { selection: { page: draft.selection.page, text: draft.selection.text, rects: draft.selection.rects,
        ...(draft.selection.segments ? {segments:draft.selection.segments} : {}) } } : {}),
      ...(draft.batchId ? {batchId:draft.batchId} : {}),
    };
  }
  const handwritingDraft = handwritingUI?.handoff();
  if (handwritingDraft?.id === state.active.id) snapshot.handwritingDraft = handwritingDraft;
  const linked=linkedHandwritingUI?.session();if(linked?.paperId===state.active.id)snapshot.linkedHandwriting=linked;
  const ink=pdfReader?.getInkDraft();if(ink?.paperId===state.active.id&&inkSaveIdentity)snapshot.inkDraftRecord={draft:{...ink,revision:inkSaveIdentity.requestRevision??ink.revision},annotation_id:inkSaveIdentity.id,attempted:inkSaveUncertain,updatedAt:inkDraftUpdatedAt};
  const frozen=inkQueue?.handoff();if(frozen?.draft.paperId===state.active.id)snapshot.inkDraftRecord=frozen;
  if(inkQueue)snapshot.inkQueueRefs=inkQueue.references();
  if(pendingInkHandoff?.draft.paperId===state.active.id){snapshot.inkDraftRecord=pendingInkHandoff;delete snapshot.linkedHandwriting;const draft=pendingInkHandoff.draft;if(draft.parentId)snapshot.linkedHandwriting={paperId:draft.paperId,page:draft.page,parentId:draft.parentId,previousTool:'highlight'};}
  const serialized = JSON.stringify(snapshot);
  if (new Blob([serialized]).size > 256 * 1024) return false;
  if(persistence&&readerStateReady){
    const durable={...snapshot};delete durable.chatDraft;delete durable.chatContext;delete durable.handwritingDraft;delete durable.linkedHandwriting;delete durable.inkDraftRecord;
    void persistence.put(`reader:${state.active.id}`,durable,{ touch: rememberOpen }).catch(()=>{});
    void persistence.put(readerEntryKey,{paperId:state.active.id}).catch(()=>{});
  }
  if(window.parent!==window)window.parent.postMessage({ type: 'paper-library:reader-state', version: 1, snapshot }, window.location.origin);
  return true;
}
async function restoreReaderState() {
  if (!readerRestore || restoringReader) return;
  const snapshot = readerRestore; readerRestore = null;
  if (typeof snapshot.paperId !== 'string' || !snapshot.paperId || !Number.isInteger(snapshot.page) || snapshot.page < 1) return;
  restoringReader = true;pdfReader?.setInkEnabled(false);
  try {
    const ticket = await openPaper(snapshot.paperId, { background: true });
    if (ticket === undefined || state.active?.id !== snapshot.paperId || !readerSurfaceActive()) return;
    await applyReaderSnapshot(snapshot,!durableReaderLoaded);
  } finally {
    restoringReader = false;
    if(pendingInkHandoff&&!restoringInkDraft&&!inkQueue?.blocked()&&!pdfReader?.getInkDraft?.())await adoptInkHandoff(pendingInkHandoff);
    pdfReader?.setInkEnabled(!restoringInkDraft&&!inkSaveUncertain&&!pendingInkHandoff&&!inkQueue?.blocked());publishReaderState();
  }
}
async function applyReaderSnapshot(snapshot,legacyChat=false) {
  const wasRestoring=restoringReader;restoringReader=true;pdfReader?.setInkEnabled(false);
  try {
    if(!snapshot||snapshot.paperId!==state.active?.id||!readerSurfaceActive())return;
    if (state.active.pdf && snapshot.page !== state.page) await requestPage(snapshot.page);
    if(snapshot.paperId!==state.active?.id||!readerSurfaceActive())return;
    if(legacyChat&&!paperChatUI?.hasStoredDraft?.()){paperChatUI?.restoreDraft(snapshot.chatDraft);paperChatUI?.restoreContext(snapshot.chatContext);}
    if (['reader', 'annotations', 'conversation', 'graph'].includes(snapshot.tab)) await switchTab(snapshot.panels && snapshot.tab!=='graph' ? 'reader' : snapshot.tab);
    if(snapshot.paperId!==state.active?.id||!readerSurfaceActive())return;
    if (readingPanels && snapshot.panels) {
      readingPanels.setSide(snapshot.panels.side, { persist: false });
      if(snapshot.panels.annotations)readingPanels.show('annotations');else readingPanels.close('annotations');
      if(snapshot.panels.metadata)workbenchUI?.edit(state.active);else readingPanels.close('metadata');
      if(snapshot.panels.chat)readingPanels.show('chat');else readingPanels.close('chat');
      if(snapshot.panels.elements)documentElementsUI?.restore(snapshot.panels.elements);
      if(snapshot.panels.outline)readingPanels.show('outline');
    }
    if(snapshot.readerSelection)showReaderSelection(snapshot.readerSelection);
    const draft = snapshot.annotationDraft;
    if (draft?.id === state.active.id && ['note', 'highlight', 'underline', 'strikeout', 'square', 'edit'].includes(draft.mode)) {
      if (typeof annotationEditor!=='undefined'&&annotationEditor) {
        const note=draft.mode==='edit'?state.annotations.find(n=>n.id===draft.note?.id):null;
        if(note){annotationEditor.focus(state.active.id,note.id);await annotationEditor.restoreDraft(state.active.id,note,draft.comment||'');}
        else await annotationEditor.create(draft.mode==='edit'?'note':draft.mode,{selection:draft.selection,color:draft.color,width:draft.width,page:draft.page,comment:draft.comment||'',batchId:draft.batchId});
      } else {
      if (draft.mode === 'edit') {
        await loadAnnotations(state.active.id);
        if(snapshot.paperId!==state.active?.id||!readerSurfaceActive())return;
        const note = state.annotations.find(note => note.id === draft.note?.id);
        if (!note) { openAnnotation('note');toast('原批注已变化，未保存的文字保留为待保存便笺。',true); }
        else openAnnotation('edit', note);
      } else {
        if (draft.selection) state.selection = draft.selection;
        openAnnotation(draft.mode, null, {selection:draft.selection,color:draft.color,width:draft.width});
        // A queued page render may still be completing. The saved draft's page
        // is authoritative for this annotation, independent of the reader image.
        state.annotationDraft.page = draft.page;
        $('annotation-page-label').textContent = `第 ${draft.page} 页`;
      }
      $('annotation-comment').value = draft.comment || '';
      }
    }
    if(snapshot.inkDraftRecord?.draft?.paperId===state.active.id&&snapshot.inkDraftRecord.updatedAt>inkDraftUpdatedAt&&!inkSaveBusy){
      pendingInkHandoff=snapshot.inkDraftRecord;
      // Reconcile the old immutable request before adopting later strokes. The
      // newer handoff remains published even if that reconciliation fails.
      const existing=pdfReader.getInkDraft();
      if(inkSaveUncertain){saveInkDraft();}
      else if(!existing||existing.paperId===state.active.id)await adoptInkHandoff(snapshot.inkDraftRecord);
    }
    if(!pendingInkHandoff&&snapshot.linkedHandwriting?.paperId===state.active.id)await linkedHandwritingUI?.restore(snapshot.linkedHandwriting);
    if (snapshot.handwritingDraft?.id === state.active?.id) {
      await loadAnnotations(state.active.id);
      if (snapshot.paperId !== state.active?.id || !readerSurfaceActive()) return;
      const note = state.annotations.find(value => value.id === snapshot.handwritingDraft.annotation_id);
      if (note) await handwritingUI?.open(state.active, note, snapshot.handwritingDraft);
      else toast('原手写便签所属批注已变化，未自动附到其他批注。', true);
    }
  } finally {
    restoringReader = wasRestoring;
    if(!restoringReader&&pendingInkHandoff&&!restoringInkDraft&&!inkQueue?.blocked()&&!pdfReader?.getInkDraft?.())await adoptInkHandoff(pendingInkHandoff);
    pdfReader?.setInkEnabled(!restoringReader&&!restoringInkDraft&&!inkSaveUncertain&&!pendingInkHandoff&&!inkQueue?.blocked());
  }
}
let pendingReferenceOpen = null;
async function openReferencedPaper(value) {
  if (!initializedReader) { pendingReferenceOpen = value; return; }
  if ($('annotation-dialog').open) {
    toast('批注草稿仍在编辑。请先保存或关闭批注，再点击这条引用跳转。');
    return;
  }
  if (state.active?.id !== value.paperId) await openPaper(value.paperId);
  if (state.active?.id !== value.paperId) return;
  await switchTab('reader');
  if (state.active.pdf && value.page !== state.page) await requestPage(value.page);
  publishReaderState();
}
/**
 * Which of the two entry surfaces this page was opened as. The plugin registers the
 * whiteboard as its own DSH tab, and that tab loads this same page with `?view=board`, so
        if(draft.batchId)state.annotationDraft.batchId=draft.batchId;
 * one page serves both entries without a second copy of the canvas.
 */
function entryView(){
  try{const view=new URLSearchParams(location.search).get('view');return view==='board'?'board':view==='latex'?'latex':view==='language'?'language':'library';}
  catch{return 'library';}
}
/** A library tab opened for one specific paper (split-pane reading) carries it here. */
function entryPaper(){
  try{const id=new URLSearchParams(location.search).get('paper');return id&&/^[A-Za-z0-9_-]{1,160}$/.test(id)?id:null;}
  catch{return null;}
}
const ENTRY_VIEW=entryView();
const ENTRY_PAPER=entryPaper();
const readerEntryKey=ENTRY_PAPER?`reader:tab:${ENTRY_PAPER}`:'reader';
const readerLabelKey=`reader:tab-label:${ENTRY_PAPER||'main'}`;
let customPaperTabLabel='';
function publishPaperTabLabel() {
  const label=customPaperTabLabel||String(state.active?.title||'').trim().slice(0,200);
  document.title=label||'Paper Library';
  if(window.parent!==window)window.parent.postMessage({type:'paper-library:tab-label',version:1,label},window.location.origin);
}
function openPaperTab(paper) {
  if(paper.archived||typeof paper.id!=='string'||!/^[A-Za-z0-9_-]{1,160}$/u.test(paper.id))return;
  if(!publishReaderState()){toast('当前阅读草稿过大，请先保存再打开新标签页。',true);return;}
  if(window.parent!==window){
    window.parent.postMessage({type:'paper-library:open-tab',version:1,id:paper.id,title:String(paper.title||'').slice(0,200)},window.location.origin);
  }else{
    const url=new URL(window.location.pathname,window.location.origin);
    url.searchParams.set('paper',paper.id);
    window.open(url.href,'_blank','noopener');
  }
}
// DSH opens its own slide tab; standalone uses the link's separate browser tab.
$('slides-open')?.addEventListener('click', event => {
  if (window.parent === window) return;
  event.preventDefault();
  window.parent.postMessage({ type: 'paper-library:open-slides', version: 1 }, window.location.origin);
});
/** Each entry surface is a pure page: open it and leave only it on screen. */
async function applyEntryView(){
  if(ENTRY_VIEW==='board'&&boardUI){
    try{await boardUI.open();boardUI.setFocus?.(true);}
    catch(error){toast(error.message||'画板未能打开',true);}
    return;
  }
  if(ENTRY_VIEW==='latex'&&latexUI){
    try{await latexUI.open();}
    catch(error){toast(error.message||'LaTeX 工作台未能打开',true);}
    return;
  }
  if(ENTRY_VIEW==='language'&&wikiUI){
    try{
      await languageUI?.paperChanged(null);
      if(!wikiUI.openWorkspace('words'))wikiUI.openWorkspace('work');
    }
    catch(error){toast(error.message||'百科/词典工作台未能打开',true);}
  }
}
// Hide the rest of the page before the first paint: entering the board and *then* hiding the
// library reads as two jumps, and the plate is empty either way for the few hundred ms until
// the board itself is loaded.
if(ENTRY_VIEW==='board')document.body.classList.add('board-focused');
if(ENTRY_VIEW==='latex')document.body.classList.add('latex-focused');
if(ENTRY_VIEW==='language')document.body.classList.add('language-focused');
async function loadInitialCatalog() {
  try {
    const saved = await persistence?.get('catalog:view');
    if (catalogPageSizes.has(saved?.pageSize)) state.limit = saved.pageSize;
  } catch { /* The persistence layer already reports read failures. */ }
  const pageSize = $('list-page-size');
  pageSize.value = String(state.limit);
  pageSize.disabled = false;
  await loadList();
}
function ensureCatalogLoaded() {
  if (catalogLoaded) return;
  catalogInitialization ||= loadInitialCatalog().finally(() => { catalogInitialization = null; });
  return catalogInitialization;
}
async function initialize() {
  announceReady();await loadStatus();
  if(ENTRY_VIEW==='board'||ENTRY_VIEW==='latex'||ENTRY_VIEW==='language'){await applyEntryView();return;}
  try{
    const saved=await persistence?.get(readerLabelKey);
    if(typeof saved?.label==='string')customPaperTabLabel=saved.label.slice(0,80);
  }catch{}
  publishPaperTabLabel();
  await ensureCatalogLoaded();
  if (state.importQueue) ensureImportWatch();
  let savedWorkspace;try{savedWorkspace=readerRestore?.workspace||await persistence?.get(await workspaceStateKey());}catch{}
  if(ENTRY_PAPER){
    const saved=await persistence?.get(readerEntryKey).catch(()=>null);
    const target=typeof saved?.paperId==='string'&&/^[A-Za-z0-9_-]{1,160}$/u.test(saved.paperId)?saved.paperId:ENTRY_PAPER;
    initializedReader=true;
    const opened=await openPaper(target);
    if(opened===undefined&&target!==ENTRY_PAPER&&!state.active)await openPaper(ENTRY_PAPER);
  } else if (readerRestore?.paperId) {
    initializedReader=true;await restoreReaderState();
  } else {
    durableReaderLoaded=true;readerRestore=null;initializedReader=true;
    if(typeof workbenchUI!=='undefined')workbenchUI?.setTable(true);
    if(typeof readingPanels!=='undefined')readingPanels?.showLibrary?.();
  }
  await restoreWorkspaceSnapshot(savedWorkspace);
  if(pendingReferenceOpen){const value=pendingReferenceOpen;pendingReferenceOpen=null;await openReferencedPaper(value);}
  if(!paperChatUI?.available())loadModels();
}
const currentModelDisplay = el('div', 'current-harness-model'); currentModelDisplay.id = 'current-harness-model'; currentModelDisplay.hidden = true;
currentModelDisplay.append(el('span', '', '当前 DSH 模型'));
const currentModelName = el('strong'); currentModelName.id = 'current-harness-model-name'; currentModelDisplay.append(currentModelName);
$('feedback-model').closest('label').before(currentModelDisplay);
const refreshModels = el('button', 'button subtle', '刷新模型');
refreshModels.id = 'refresh-models';
refreshModels.type = 'button'; refreshModels.style.marginTop = '6px'; refreshModels.style.padding = '3px 0'; refreshModels.style.fontSize = '10px';
refreshModels.addEventListener('click', () => { announceReady(); loadModels(); }); $('model-status').after(refreshModels);
const paperAbstractUI=window.PaperAbstract?.create({api});
const paperRemarkUI=window.PaperRemark?.create({api,toast,
  async onSaved(id){
    if(state.active?.id!==id||readerPaperId!==id)return;
    await loadAnnotations(id);
    if(state.active?.id===id&&readerPaperId===id)await refreshPage(1);
  },
  locate(item,note){if(state.active?.id===item.id)pdfReader?.revealAnnotation(note.id,{page:1})
    .catch(error=>toast(error.message,true));},
});
workbenchUI = window.PaperWorkbench?.create({ state, api, persistence, loadList, organization: () => organizationUI, openPaper: id => openResource(state.items.find(item => item.id === id) || {id}), toast, el, resource: () => resourceUI,
  paperRemarks:paperRemarkUI,
  openAbstract:paperAbstractUI?.open,
  enableAutomaticDoi:()=>!workspaceNavigationUI||workspaceNavigationUI.state().section==='paper',
  tableChanged: table => { paperChatUI?.visible(!table && state.tab!=='graph' && readerPaperId===state.active?.id && (readingPanels?.visible('chat') ?? state.tab==='conversation')); queueMicrotask(()=>{readingShell?.sync();resourceUI?.sync();}); },
  selectPaper: item => { if(item.resource_kind === 'dataset'||item.resource_kind === 'slides'){void openResource(item);return;}state.catalogSlideId=null;state.catalogSlideTitle=null;resourceUI?.hide();knowledgeUI?.hide();publishReaderState();readerStateReady=false;++state.itemTicket; ++state.pageTicket; state.pageWanted=null; clearPage(); state.active=item; state.openedId=item.id; workbenchUI?.paperChanged(item); readingPanels?.paperChanged(item);outlineUI?.sync();resourceUI?.syncPaper?.();void languageUI?.paperChanged(item);renderPaperHeader(); renderList();publishPaperWorkspace(item); },
  changed: (item, removedId) => {
    if (removedId && state.active?.id === removedId) { ++state.itemTicket; ++state.pageTicket; state.pageWanted=null; clearPage(); state.active=null; state.openedId=null;readerStateReady=false;void languageUI?.paperChanged(null);$('paper-detail').hidden=true; $('welcome').hidden=false; knowledgeGraphUI?.clear(); workbenchUI?.header(); readingPanels?.paperChanged(null);outlineUI?.sync(); readingShell?.sync(); }
    else if (item && state.active?.id === item.id) { state.active=item; renderPaperHeader(); if(state.tab==='graph')void loadGraph(); }
  },
});
organizationUI = window.PaperOrganization?.create({state,api,loadList,toast,root:document.querySelector('.catalog-controls'),onChanged:patch=>{
  for(const item of state.items)if(item.id===patch.id)Object.assign(item,patch);
  if(state.active?.id===patch.id){Object.assign(state.active,patch);$('paper-tags').replaceChildren(organizationUI.actions(state.active));}
  renderList();
}});
const libraryGraphView=el('section','library-graph-workspace');libraryGraphView.id='library-graph-workspace';libraryGraphView.setAttribute('aria-label','全库图谱');
const libraryGraphHeader=el('header','library-graph-header');
const libraryGraphRefresh=el('button','button subtle','刷新图谱');libraryGraphRefresh.id='library-graph-refresh';libraryGraphRefresh.type='button';
libraryGraphRefresh.addEventListener('click',()=>void libraryGraphUI?.reload());
const libraryGraphFullscreen=el('button','button subtle','全屏');libraryGraphFullscreen.id='library-graph-fullscreen';libraryGraphFullscreen.type='button';
libraryGraphFullscreen.title='全屏显示图谱';
const libraryGraphRoot=el('section','library-graph-content');libraryGraphRoot.id='library-graph-content';
libraryGraphHeader.append(libraryGraphRefresh,libraryGraphFullscreen);libraryGraphView.append(libraryGraphHeader,libraryGraphRoot);
let graphWindowExpanded=false,graphFullscreenTask=null;
function setGraphExpanded(value){
  graphWindowExpanded=value;
  libraryGraphView.classList.toggle('is-expanded',value);
  libraryGraphFullscreen.textContent=value?'退出全屏':'全屏';
  libraryGraphUI?.resize?.();
}
async function exitGraphFullscreen(){
  if(document.fullscreenElement===libraryGraphView){
    try{await document.exitFullscreen();}catch{toast('请先按 Esc 退出图谱全屏。',true);return false;}
  }
  setGraphExpanded(false);
  return true;
}
async function toggleGraphFullscreen(){
  if(graphFullscreenTask)return graphFullscreenTask;
  graphFullscreenTask=(async()=>{
    if(graphWindowExpanded)return exitGraphFullscreen();
    setGraphExpanded(true);
    if(libraryGraphView.requestFullscreen){
      try{await libraryGraphView.requestFullscreen();}catch{ /* Use the expanded workspace if fullscreen is unavailable. */ }
    }
    return true;
  })();
  libraryGraphFullscreen.disabled=true;
  try{return await graphFullscreenTask;}finally{graphFullscreenTask=null;libraryGraphFullscreen.disabled=false;}
}
libraryGraphFullscreen.addEventListener('click',()=>void toggleGraphFullscreen());
libraryGraphView.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&graphWindowExpanded){event.preventDefault();event.stopPropagation();void exitGraphFullscreen();}
});
document.addEventListener('fullscreenchange',()=>{
  if(document.fullscreenElement===libraryGraphView){libraryGraphView.dataset.fullscreen='true';libraryGraphUI?.resize?.();}
  else if(libraryGraphView.dataset.fullscreen){delete libraryGraphView.dataset.fullscreen;setGraphExpanded(false);}
});
async function openGraphPaper(id){
  if(graphFullscreenTask)await graphFullscreenTask;
  if(!await exitGraphFullscreen())return;
  fieldRadarUI?.hide();
  const ticket=await openPaper(id);
  return Number.isInteger(ticket)&&ticket===state.itemTicket&&state.active?.id===id?ticket:undefined;
}
async function openGraphSource(id,page){
  const ticket=await openGraphPaper(id);if(ticket===undefined)return;
  await switchTab('reader');if(state.active?.id===id&&state.itemTicket===ticket)await requestPage(page);
}
const libraryGraphUI=window.PaperKnowledgeGraph?.create({root:libraryGraphRoot,scope:'library',api,getPaper:()=>null,openPaper:id=>void openGraphPaper(id),navigatePaper:openGraphSource,toast});
function openLibraryGraph(options={}){void fieldRadarUI?.open({view:'graph',focusId:options.focus_id});}
knowledgeGraphUI = window.PaperKnowledgeGraph?.create({root:$('graph-tab'),api,getPaper:()=>state.active,onOpenLibrary:openLibraryGraph,onAnalyze:()=>analysisUI?.startFullGraph(),openPaper,navigatePaper:openGraphSource,navigatePage:async page=>{const id=state.active?.id,ticket=state.itemTicket;await switchTab('reader');if(state.active?.id===id&&state.itemTicket===ticket)await requestPage(page);},toast,onAddToBoard:node=>void boardUI?.addGraphNode(node.type==='paper'?{kind:'paper',label:node.label,paper:{id:node.paper_id||node.id,title:node.label}}:{kind:'concept',label:node.label})});
paperChatUI = window.PaperLibraryChat?.create({ api, toast, persistence, getPaper: () => state.active, getContext: () => state.harnessContext,
  beforeSendAnnotations:async(id,ids)=>{for(const annotationId of ids)await annotationEditor?.beforeAsk(id,annotationId);},
  getAnnotations: () => state.annotations, getLibrary: () => state.library,
  navigate: switchTab, navigateReference: (paperId, page) => openReferencedPaper({ paperId, page }), changed: publishReaderState,
  panels: { show: name => readingPanels?.show(name), close: name => readingPanels?.close(name), openConversation: () => readingPanels?.openConversation(), closeConversation: () => readingPanels?.closeConversation(), setConversationPlacement: value => readingPanels?.setConversationPlacement(value), getConversationPlacement: () => readingPanels?.getConversationPlacement?.() || 'rail' },
  onShowPanel: () => { if (readingPanels?.openConversation) readingPanels.openConversation(); else readingPanels?.show('chat'); paperChatUI?.visible(true); },
  savedFeedback: async id => { if (state.active?.id !== id) return; await loadFeedback(id); await loadAnnotations(id); if (state.active.pdf) await refreshPage(); },
});
readingPanels = window.PaperReadingPanels?.create({persistence,root:$('reading-workspace'),annotationsRoot:$('annotations-tab'),conversationRoot:$('conversation-tab'),metadataRoot:$('metadata-dialog'),libraryRoot:$('reading-sidebar'),sidebarToggle:$('reading-sidebar-toggle'),onAnnotationsRequest:()=>canvasNotesContext?void openCanvasNotes(canvasNotesContext):void switchTab('annotations'),
  onChatVisibility: visible => paperChatUI?.visible(visible && state.tab!=='graph' && !workbenchUI?.isTable()),
  onPanelChange: value => { outlineUI?.sync();documentElementsUI?.sync(value);workbenchUI?.metadataVisibility(value.sidebar==='metadata'); readingShell?.sync(); publishReaderState(); },
  onChatPlacementChange: value => paperChatUI?.syncPlacement?.(value), toast,
});
workbenchUI?.setPanelHost({openMetadataPanel:()=>readingPanels?.show('metadata'),closeMetadataPanel:()=>readingPanels?.close('metadata')});
pdfReader = window.PaperPDFReader?.create({root:$('continuous-reader'),api,getPaper:()=>state.active,
  onZoomChange:value=>{readingShell?.zoomChanged(value);publishReaderState();},
  onInkTrace:info=>inkDiagnostics?.record(info),
  onActivePage: (page,info) => {
    if(info.paperId!==state.active?.id)return;
    if (annotationRangeEdit && annotationRangeEdit.id !== info.paperId) closeRangeEdit();
    state.page=page;outlineUI?.setPage(page);state.pageCount=info.pageCount;state.pageData={width:info.width,height:info.height};
    $('page-number').value=page;$('page-number').max=info.pageCount;$('page-total').textContent=`/ ${info.pageCount}`;publishReaderState();
  },
  onSelection: handlePdfSelection,
  isLensActive: () => readingShell?.mode?.()?.mode === 'lens',
  onRectangle: (selection,intent) => {if(selection.id===state.active?.id)return openAnnotation('square',null,{selection,color:intent.color,width:intent.width});},
  onPageNote: (selection,intent) => {if(selection.id===state.active?.id)openAnnotation('note',null,{selection,color:intent.color});},
  onAnnotationActivate: annotationId => {void locatePdfAnnotation(annotationId);},
  onInkChange: inkDraftChanged,
  onInputChange: info => readingShell?.inputChanged(info),
  onFocusChange: info => readingShell?.focusChanged(info),
  onStatus: (message,error,options) => readingShell?.status(message,error,options),
});
readingShell = window.PaperReadingShell?.create({state,workbench:()=>workbenchUI,panels:()=>readingPanels,reader:()=>pdfReader,navigate:switchTab,toast,persistence,diagnostics:inkDiagnostics,saveInk:saveInkDraft,returnToInk:returnToInkDraft,beforeToolChange:()=>linkedHandwritingUI?.finish()??true,locateAnnotations:locateCurrentPageAnnotations,onAnnotationOrderChange:setAnnotationOrder,showReadingReturn,
  onQuickHighlight:async(sel,opts)=>{return autoMarkup(sel,{intent:opts?.intent||'highlight',color:opts?.color});},
  onAddSelectionToBoard:async sel=>{
    if(!boardUI?.isOpen()){toast('请先打开目标画板，再按 D 放上选文（不会自动新建画板）',true);return false;}
    await autoMarkup(sel,{intent:'highlight',color:readingShell?.tool().color});
    const label=`「${sel.text}」
—— p.${sel.page}${state.active?.title?' · '+state.active.title:''}`.slice(0,2000);
    return boardUI.addGraphNode({kind:'text',label});
  },
  onOpenLanguage:()=>{void languageUI?.show('work');},
  contextChanged:()=>{readerSearchUI?.sync();resourceUI?.sync();analysisUI?.sync();companionUI?.sync();}});
const rangeEditBar=el('div','annotation-range-edit');rangeEditBar.hidden=true;
rangeEditBar.dataset.notificationAvoid = 'bottom';
rangeEditBar.setAttribute('role', 'group');
rangeEditBar.setAttribute('aria-label', '调整原文范围');
const rangeEditLabel = el('span'), rangeEditSave = el('button','button primary','保存新范围'), rangeEditCancel = el('button','button subtle','取消');
rangeEditLabel.setAttribute('role', 'status');
rangeEditSave.type = rangeEditCancel.type = 'button';
rangeEditSave.disabled = true;
rangeEditBar.append(rangeEditLabel, rangeEditSave, rangeEditCancel);
$('reader-content').append(rangeEditBar);
function closeRangeEdit() {
  annotationRangeEdit = null;
  pdfReader?.endRangeEdit();
  rangeEditBar.hidden = true;
  rangeEditSave.disabled = true;
  rangeEditCancel.disabled = false;
  syncRangeEditButtons();
  clearSelection();
}
function setRangeDraft(selection) {
  const edit = annotationRangeEdit;
  if (edit.saving) return;
  const hadDraft = Boolean(edit.draft);
  edit.draft = selection?.id === edit.id && !selection.segments && selection.page === edit.page && selection.text.trim() ? selection : null;
  if (hadDraft !== Boolean(edit.draft)) updateRangeEditBar();
}
function updateRangeEditBar() {
  const { saving, draft, manual } = annotationRangeEdit;
  rangeEditSave.disabled = saving || !draft;
  rangeEditCancel.disabled = Boolean(saving);
  rangeEditLabel.textContent = saving ? '正在保存新范围…' : draft ? '范围已调整，尚未保存' :
    manual ? '无法定位旧选区，请在原页重新选字' : '拖动起点或终点以调整范围';
  syncRangeEditButtons();
}
rangeEditCancel.addEventListener('click', closeRangeEdit);
rangeEditSave.addEventListener('click', finishRangeEdit);
async function finishRangeEdit() {
  const edit = annotationRangeEdit;
  if (!edit || edit.starting || edit.saving || state.active?.id !== edit.id) return;
  const { draft } = edit;
  if (!draft) { closeRangeEdit(); return; }
  edit.saving = true;
  updateRangeEditBar();
  pdfReader?.lockRangeEdit?.(true);
  try {
    await api('annotation_reselect', { id: edit.id, annotation_id: edit.annotationId, page: edit.page,
      rects: draft.rects, text: draft.text, expected_version: edit.version });
  } catch (error) {
    if (annotationRangeEdit === edit) {
      edit.saving = false;
      updateRangeEditBar();
      pdfReader?.lockRangeEdit?.(false);
      toast(`原文范围未更新：${error.message}`, true);
    }
    return;
  }
  if (annotationRangeEdit === edit) closeRangeEdit();
  if (state.active?.id === edit.id) {
    toast('原文范围已更新。已有译文和回复请重新核对。');
    await loadAnnotations(edit.id);
    if (state.active?.id === edit.id) {
      try { await refreshPage(edit.page); }
      catch (error) { toast(`原文范围已保存，页面显示待更新：${error.message}`, true); }
    }
  }
}
outlineUI=window.PaperOutline?.create({api,panels:readingPanels,getPaper:()=>state.active,getPage:()=>state.page,navigate:async source=>{if(state.active?.id!==source.paperId)return;await switchTab('reader');if(state.active?.id!==source.paperId)return;if(source.rects?.length)await pdfReader?.revealRegion(source);else await requestPage(source.page);}});
readerSearchUI=window.PaperReaderSearch?.create({api,panels:readingPanels,getPaper:()=>state.active,reader:()=>pdfReader,navigate:()=>switchTab('reader'),getElements:()=>documentElementsUI,
  onAnnotationSearch:()=>{pendingPdfAnnotationLink=null;pendingAnnotationSearchId=null;state.noteOffset=0;renderAnnotations();},
  onAnnotationNavigate:hit=>{pendingPdfAnnotationLink=null;pendingAnnotationSearchId=hit.id;state.noteOffset=hit.offset;renderAnnotations();},
  onLibrarySearch(query) {
    if (catalogSearchUI) catalogSearchUI.setMetadataQuery(query);
    else { $('search').value = query; searchMetadata(); }
  },
});
documentElementsUI = window.PaperDocumentElements?.create({api,panels:readingPanels,getPaper:()=>state.active,toast,sharedSearch:Boolean(window.PaperReaderSearch),
  openSettings:()=>settingsUI?.showResources(),
  navigate:async source=>{if(state.active?.id!==source.paperId)return;await switchTab('reader');await pdfReader?.revealRegion(source);},
  annotated:async(id,page)=>{if(state.active?.id!==id)return;await loadAnnotations(id);if(state.active?.id===id)await pdfReader?.refresh(page,{defer:true});},
});
const annotationTagsUI = window.PaperAnnotationTags?.create({ api, el, onSaved: id => {
  if (state.active?.id === id) void loadAnnotations(id);
} });
function installRecentPapers() {
  const trigger = $('toolbar-paper');
  const panel = el('section', 'reader-context-menu recent-papers');
  panel.id = 'recent-papers-panel';
  panel.setAttribute('aria-label', '最近阅读');
  panel.hidden = true;
  trigger.after(panel);
  function action(name, click, className = 'button subtle') {
    const control = el('button', className, name);
    control.type = 'button';
    control.addEventListener('click', click);
    return control;
  }
  let request;

  function close(restoreFocus = false) {
    if (panel.hidden) return;
    request?.abort();
    panel.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus) trigger.focus({ preventScroll: true });
  }
  function place() {
    if (!panel.hidden) window.PaperFloatingWindows?.placeBelow(trigger, panel);
  }
  trigger.addEventListener('click', async () => {
    if (!panel.hidden) return close();
    const controls = el('div', 'recent-paper-actions');
    const active = state.active;
    if (active && !active.archived && active.resource_kind !== 'dataset' && !state.catalogSlideId) {
      controls.append(action('在新标签页打开', () => { close(true); openPaperTab(active); }));
    }
    const renameForm = el('form', 'recent-paper-name');
    renameForm.hidden = true;
    const label = el('input');
    label.maxLength = 80;
    label.setAttribute('aria-label', '标签页名称');
    label.placeholder = '留空时使用论文标题';
    const save = el('button', 'button primary', '保存');
    save.type = 'submit';
    renameForm.append(label, save);
    controls.append(action('重命名标签页', () => {
      label.value = customPaperTabLabel;
      renameForm.hidden = false;
      label.focus();
    }));
    renameForm.addEventListener('submit', async event => {
      event.preventDefault();
      if (save.disabled) return;
      const name = label.value.trim().slice(0,80);
      save.disabled = true;
      try {
        await persistence?.put(readerLabelKey, {label:name});
        customPaperTabLabel = name;
        publishPaperTabLabel();
        close(true);
      } catch (error) { toast(`标签页名称未保存：${error.message}`, true); }
      finally { save.disabled = false; }
    });
    const heading = el('div', 'reader-context-heading', '最近阅读');
    const status = el('div', 'reader-context-heading', '正在读取…');
    status.setAttribute('role', 'status');
    panel.replaceChildren(controls, renameForm, heading, status);
    panel.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    place();
    const controller = new AbortController();
    request = controller;
    try {
      const { items } = await api('recent_papers', {}, { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (!items.length) {
        status.textContent = '还没有阅读记录';
        return;
      }
      status.remove();
      for (const item of items) {
        const choice = el('button', 'reader-context-item', title(item));
        choice.type = 'button';
        if (item.id === state.active?.id) choice.setAttribute('aria-current', 'true');
        choice.addEventListener('click', () => {
          close(true);
          if (readerStateReady && readerPaperId === item.id && state.active?.id === item.id &&
            readerSurfaceActive() && !workbenchUI?.isTable()) return;
          void openPaper(item.id).catch(error => toast(error.message, true));
        });
        const row = el('div', 'recent-paper-row');
        const separately = action('↗', () => { close(true); openPaperTab(item); });
        separately.setAttribute('aria-label', `在新标签页打开：${title(item)}`);
        separately.title = '在新标签页打开';
        row.append(choice, separately);
        panel.append(row);
      }
    } catch (error) {
      if (!controller.signal.aborted) status.textContent = error.message;
    } finally {
      if (request === controller) request = null;
    }
  });
  const outside = event => {
    if (!trigger.contains(event.target) && !panel.contains(event.target)) close();
  };
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('focusin', outside);
  trigger.addEventListener('contextmenu', () => close());
  for (const element of [trigger, panel]) {
    element.addEventListener('keydown', event => {
      if (panel.hidden || event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close(true);
    });
  }
  window.addEventListener('resize', place);
}
installRecentPapers();

function installReaderContextMenu() {
  const reader = $('continuous-reader'), title = $('toolbar-paper');
  const brand = title.closest('.brand-group') || title;
  const menu = el('div', 'reader-context-menu');
  menu.hidden = true;
  menu.setAttribute('role', 'menu');
  document.body.append(menu);
  let returnFocus = null;

  function close(restoreFocus = false) {
    if (menu.hidden) return;
    menu.hidden = true;
    menu.replaceChildren();
    if (restoreFocus && returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    returnFocus = null;
  }
  function show(event, surface, keyboard = false) {
    const paper = state.active;
    if (!paper || paper.archived || paper.resource_kind === 'dataset' || state.catalogSlideId || event.defaultPrevented) return;
    if (event.target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"])')) return;
    if (surface === reader && (!paper.pdf || event.target.closest('a,button:not(.pdr-range-handle)'))) return;

    const edit = surface === reader && !rangeEditBar.hidden && annotationRangeEdit?.id === paper.id ? annotationRangeEdit : null;
    const selection = surface === reader ? window.getSelection() : null;
    const nativeText = selection && reader.contains(selection.anchorNode) && reader.contains(selection.focusNode) ? selection.toString().trim() : '';
    const captured = surface === reader && !$('selection-tools').hidden && state.selection?.id === paper.id ? state.selection : null;
    const selected = captured?.temporary || captured?.review || nativeText ? captured?.text || nativeText : '';
    const page = Number(event.target.closest('.pdr-sheet')?.dataset.pdfPage) || undefined;
    let label, actions;
    if (edit) {
      label = '调整原文范围';
      actions = [['保存新范围', () => rangeEditSave.click(), rangeEditSave.disabled], ['取消调整', () => rangeEditCancel.click(), rangeEditCancel.disabled]];
    } else if (surface === reader) {
      label = 'PDF 阅读';
      actions = [
        ...(selected ? [['复制选中文字', () => copyText(selected, { label: '选中文字' })]] : []),
        ['文内搜索', () => readerSearchUI?.showPDF(), !$('reader-find') || $('reader-find').disabled],
        ['定位本页批注', () => locateCurrentPageAnnotations(page)],
        ['整页显示', () => pdfReader?.fitPage()],
      ];
    } else {
      label = '当前论文';
      actions = [
        ['复制论文标题', () => copyText(paper.title, { label: '论文标题' }), !paper.title],
        ['复制 APA 7 引用', () => cite('apa'), $('copy-apa').disabled],
        ['资料详情', openMetadata],
        ...(paper.pdf ? [['下载批注 PDF', () => $('download-pdf').click()]] : []),
      ];
    }
    event.preventDefault();
    close();
    returnFocus = keyboard ? event.target : surface === reader ? reader : title;
    menu.setAttribute('aria-label', label);
    const heading = el('div', 'reader-context-heading', label);
    heading.setAttribute('aria-hidden', 'true');
    menu.append(heading);
    for (const [text, action, disabled] of actions) {
      const item = el('button', 'reader-context-item', text);
      item.type = 'button';
      item.tabIndex = -1;
      item.disabled = Boolean(disabled);
      item.setAttribute('role', 'menuitem');
      item.addEventListener('click', async () => {
        close(true);
        if (state.active?.id !== paper.id || (edit && annotationRangeEdit !== edit)) return;
        try { await action(); } catch (error) { toast(error.message, true); }
      });
      menu.append(item);
    }
    const anchor = event.target.getBoundingClientRect();
    const x = keyboard ? anchor.left : event.clientX, y = keyboard ? anchor.top + 24 : event.clientY;
    menu.hidden = false;
    menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - menu.offsetHeight - 8))}px`;
    (menu.querySelector('button:not(:disabled)') || menu).focus({ preventScroll: true });
  }
  menu.tabIndex = -1;
  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); return; }
    if (event.key === 'Tab') { close(true); return; }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    const items = [...menu.querySelectorAll('button:not(:disabled)')];
    if (!items.length) return;
    event.preventDefault();
    const current = items.indexOf(document.activeElement), step = event.key === 'ArrowUp' ? -1 : 1;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (current + step + items.length) % items.length;
    items[next].focus();
  });
  for (const surface of [reader, brand]) {
    surface.addEventListener('contextmenu', event => show(event, surface));
    surface.addEventListener('keydown', event => {
      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) show(event, surface, true);
    });
  }
  document.addEventListener('pointerdown', event => { if (!menu.contains(event.target)) close(); }, true);
  document.addEventListener('scroll', event => { if (!menu.contains(event.target)) close(); }, true);
  window.addEventListener('resize', () => close());
  window.addEventListener('blur', () => close());
}
installReaderContextMenu();
inkQueue=window.PaperInkQueueClient?.create({api,persistence,
  onChange:records=>{pdfReader?.setInkEnabled(!inkQueue?.blocked()&&!inkSaveUncertain&&!pendingInkHandoff&&!restoringInkDraft&&!restoringReader);pdfReader?.setInkOverlays([...records.filter(job=>job.status!=='saved'),...records.filter(job=>job.status==='saved').slice(-16)]);readingShell?.queueChanged(records);if(state.active)renderAnnotations();publishReaderState();},
  onAccepted:async batch=>{inkDiagnostics?.record({event:'batch_accepted',paperId:batch.paperId,page:batch.page,annotationId:batch.annotation_id});if(!inkDraftStorageBlocked)await persistence?.put('reader:ink-draft',null);inkDraftUpdatedAt=Math.max(inkDraftUpdatedAt,batch.frozenAt||0);if(pendingInkHandoff&&!restoringReader){const record=pendingInkHandoff;setTimeout(()=>void adoptInkHandoff(record),0);}},
  onSaved:async job=>{inkDiagnostics?.record({event:'batch_saved',paperId:job.paperId,page:job.page,annotationId:job.annotation_id});if(state.active?.id!==job.paperId)return;const loaded=await loadAnnotations(job.paperId);if(state.active?.id!==job.paperId)return;if(!loaded)throw new Error('已保存到 PDF，显示待更新；可在「笔迹」中刷新保存状态。');void pdfReader?.refresh(job.page,{defer:true});void paperChatUI?.annotationsChanged(job.paperId);linkedHandwritingUI?.saved(job.paperId,job.parentId);},
  onError:error=>{inkDiagnostics?.record({event:'queue_error',reason:error.code||'unknown'});toast(`手写笔迹已保留：${error.message}`,true);},
});
linkedHandwritingUI=window.PaperLinkedHandwriting?.create({api,persistence,reader:()=>pdfReader,shell:()=>readingShell,state,toast,saveInk:saveInkDraft,inkBusy:()=>inkQueue?.blocked(),inkUncertain:()=>inkSaveUncertain,queue:()=>inkQueue,navigate:async page=>{await switchTab('annotations');await requestPage(page);},changed:async(id,page)=>{if(state.active?.id===id){await loadAnnotations(id);await paperChatUI?.annotationsChanged(id);}},publish:publishReaderState,available:()=>handwritingAvailable});
readingShell?.setInkQueue(inkQueue);
void restoreInkDraft().then(()=>inkQueue?.refresh()).then(()=>linkedHandwritingUI?.restore()).then(()=>inkQueue&&state.active?.id?loadAnnotations(state.active.id):null).catch(error=>toast(error.message,true));
handwritingUI = window.PaperHandwritingNote?.create({ api, persistence, toast, draftChanged: publishReaderState, available: () => handwritingAvailable, changed: async (id, page) => { if (state.active?.id === id) { await loadAnnotations(id); await paperChatUI?.annotationsChanged(id); await refreshPage(page); } } });
annotationEditor=window.PaperAnnotationEditor?.create({api,persistence,captionAvailable:()=>annotationCaptionAvailable,getPaper:()=>state.active,getNotes:()=>state.annotations,
  show:annotationId=>{readingPanels?.show('annotations');if(annotationId){const grouped=annotationThreads(state.annotations),root=grouped.roots?.get(annotationId)||annotationId;const index=grouped.notes.findIndex(n=>n.id===root);if(index>=0){state.noteOffset=Math.floor(index/40)*40;renderAnnotations();}}},
  refresh:async(id,note,{reveal=false,pages=[note.page]}={})=>{if(state.active?.id!==id)return;await loadAnnotations(id);if(state.active?.id===id){if(reveal)annotationEditor.focus(id,note.id);await Promise.all(pages.map(refreshPage));await paperChatUI?.annotationsChanged(id);}},
  changed:()=>companionUI?.decorate(),toast});
companionUI=window.PaperCompanion?.create({api,persistence,getPaper:()=>state.active,refreshAnnotations:loadAnnotations,beforeAsk:(id,annotationId)=>annotationEditor?.beforeAsk(id,annotationId),toast});
const wikiUI=window.PaperEncyclopedia.create({api,toast,openReference:openReferencedPaper,standalone:ENTRY_VIEW==='language',
  synthesizeSpeech:(text,signal)=>api('language_speech',{text},{signal}),
  getSource:()=>state.active?.pdf?{paper_id:state.active.id,title:state.active.title,page:state.selection?.id===state.active.id?state.selection.page:state.page,quote:state.selection?.id===state.active.id?state.selection.text:''}:null,
  searchUsage:async term=>{
    if(!catalogSearchUI)throw Error('当前工作台无法搜索全文。');
    const opened=workspaceNavigationUI ? await workspaceNavigationUI.selectRoot('paper') :
      await prepareWorkspaceNavigation() && await openWorkspaceRoot('paper');
    return opened && catalogSearchUI.searchLibrary(term);
  },
});
const wikiButton=el('button','button subtle','百科/词典');wikiButton.id='ribbon-encyclopedia';wikiButton.type='button';wikiButton.addEventListener('click',()=>wikiUI.show());document.querySelector('.reader-ribbon').insertBefore(wikiButton,$('reader-fullscreen'));
languageUI=window.PaperLanguageLearning?.create({api,persistence,embedded:true,global:ENTRY_VIEW==='language',onOpen:next=>wikiUI.openLanguage(next),onClose:()=>wikiUI.close(),openVocabulary:()=>wikiUI.show('words'),getPaper:()=>state.active,getSelection:()=>state.selection,toast,openReference:openReferencedPaper,
  getAnnotations:()=>state.annotations,onAnnotationWritten:async id=>{if(state.active?.id!==id)return;await loadAnnotations(id);if(state.active.pdf)await refreshPage();},
  beforeOpen:()=>{if(readingPanels?.closeConversation)readingPanels.closeConversation();else readingPanels?.close('chat');},prepareChat:async(text,source)=>{
    if(source?.paperId!==state.active?.id){toast('请先返回这条语言记录所属的论文。',true);return;}
    await switchTab('conversation');
    if(source.paperId!==state.active?.id||source.paperId!==readerPaperId)return;
    if(!paperChatUI||$('paper-chat-input').disabled){toast('对话草稿尚未恢复，请等待加载完成或重试读取后再带入。',true);return;}
    const combined=[paperChatUI?.draft(),text].filter(Boolean).join('\n\n');
    if(combined.length>4000){toast('当前对话已有草稿，合并后超过长度限制。请复制所需片段。',true);return;}
    paperChatUI?.restoreDraft(combined);languageUI.close();
  }});
if(languageUI){
  wikiUI.attachLanguage(languageUI);
  const wordsButton=el('button','button subtle','翻译与词典');wordsButton.id='ribbon-vocabulary';wordsButton.type='button';wordsButton.addEventListener('click',()=>{void languageUI.paperChanged(state.active);wikiUI.show('language');});document.querySelector('.reader-ribbon').insertBefore(wordsButton,$('reader-fullscreen'));
  for(const[mode,label]of [['translate','直接翻译'],['polish','优化表述']]){const b=el('button','button',label);b.type='button';b.id=`language-selection-${mode}`;b.addEventListener('click',()=>void languageUI.useSelection(mode));$('selection-tools').insertBefore(b,$('clear-selection'));}
  languageUI.sync();
}
resourceUI = window.ResourceLibrary?.create({state,api,persistence,toast,loadList,openPaper,panels:readingPanels,requestPage,
  openDatasetCatalog:()=>workspaceNavigationUI?.selectRoot('dataset'),
  openDataset:item=>workspaceNavigationUI?.navigate({...item,kind:'dataset'}),
  refreshDatasetCatalog:()=>workspaceNavigationUI?.refresh(),
  renderDatasetCatalog:()=>workspaceNavigationUI?.renderCatalog(),
  returnToPaper:async owner=>{if(await workspaceNavigationUI?.navigate({...owner,kind:'paper'}))resourceUI?.showPaperLinks();},
  workbench:()=>workbenchUI,readingShell:()=>readingShell,knowledge:()=>knowledgeUI,prepare:()=>{publishReaderState();readerStateReady=false;readerPaperId=null;++state.itemTicket;state.pageWanted=null;clearPage();paperChatUI?.visible(false);if(readingPanels?.closeConversation)readingPanels.closeConversation();else readingPanels?.close('chat');readingPanels?.close('metadata');readingPanels?.setReadingActive(false);void languageUI?.paperChanged(null);},changed:()=>{renderList();readingShell?.sync();resourceUI?.sync();}});
knowledgeUI = window.LibraryKnowledge?.create({state,api,persistence,toast,getSelection:()=>state.selection,getAnnotations:()=>state.annotations,openPaper,readingPanels:()=>readingPanels,resource:()=>resourceUI});
challengeUI = window.ChallengeMining?.create({state,api,toast});
analysisUI = window.PaperAnalysis?.create({state,api,persistence,toast,onOpenGraph:async()=>{await switchTab('graph');await knowledgeGraphUI?.showReading();},graphChanged:async id=>{if(state.active?.id===id)await knowledgeGraphUI?.reload();if(fieldRadarUI?.isOpen()&&!libraryGraphView.hidden)await libraryGraphUI?.reload();},openKnowledge:()=>knowledgeUI?.show(state.active),metadataChanged:async id=>{const item=await api('get',{id});if(state.active?.id===id){state.active=item;renderPaperHeader();}await loadList();},prepareChat:async(text,id)=>{
  if(state.active?.id!==id)throw new Error('请先返回这条整理结果所属的论文。');
  await switchTab('conversation');
  if(state.active?.id!==id||readerPaperId!==id||!paperChatUI||$('paper-chat-input').disabled)throw new Error('论文对话草稿尚未恢复，请稍后重试。');
  const combined=[paperChatUI.draft(),text].filter(Boolean).join('\n\n');
  if(combined.length>4000)throw new Error('合并后超过对话草稿预算，请减少选中节点或先处理已有草稿。');
  paperChatUI.restoreDraft(combined);await paperChatUI.saveDraft();toast('选定材料已加入论文对话草稿；可编辑后发送，也可放入 DSH 主输入框。');
}});
latexUI = window.PaperLatexWorkspace?.create({api,toast,getLibrary:()=>state.library,rail:readingPanels,onContext:workspaceContextChanged,
  onSettingsClose:()=>{workspaceNavigationUI?.closePopovers();closeWorkspaceVersions();},
  onVersionSaved:()=>{void refreshProjects();if($('workspace-versions')?.open)void libraryLatexVersions?.refresh();}});
window.PaperHostBridgeTargets=Object.assign(window.PaperHostBridgeTargets||{},{latex:()=>latexUI,reader:()=>pdfReader,shell:()=>readingShell,panels:()=>readingPanels});
if ($('library-latex-versions')) libraryLatexVersions = window.PaperLatexVersions?.create({ root:$('library-latex-versions'), api,
  scope:()=>{const target=workspaceNavigationUI?.state().current;return target?.kind==='latex'?{id:target.id}:null;},
  openVersion:async(version,reviewPdfVersion)=>{if(await latexUI?.open(version.project_id)===false||latexUI?.current()?.id!==version.project_id)return;await latexUI?.showVersion(version.id,reviewPdfVersion);closeWorkspaceVersions();},
});
$('latex-version-shelf')?.addEventListener('toggle',()=>{if($('latex-version-shelf').open)void libraryLatexVersions?.refresh();});
bindWorkspaceVersions();
settingsUI = window.PaperLibrarySettings?.create({onLanguageSettings:()=>languageUI?.showSettings(),api,persistence,getPaper:()=>state.active,getLibrary:()=>state.library,onChange:(value,descriptor)=>{
  preferences={...preferences,...value};
  if(descriptor.available!==false)organizationUI?.applyPreferences(value);
  documentElementsUI?.applyResources(descriptor.resource_policy);
  window.PaperLibraryTheme?.setPalette(value.ui_palette);
  window.PaperI18n?.applySettings(value);
  readingShell?.setAnnotationPalette?.(value.ui_palette);
  const annotationSize=value.annotation_font_size;
  document.documentElement.style.setProperty('--annotation-font-size',`${Number.isInteger(annotationSize)&&annotationSize>=12&&annotationSize<=24?annotationSize:14}px`);
  analysisUI?.applyPreferences(value,descriptor.writable);
  paperChatUI?.applyPreferences(value,descriptor.writable,descriptor);
  companionUI?.applyPreferences(value,descriptor.writable,descriptor);
  if(value['reading-panel-side'])readingPanels?.setSide(value['reading-panel-side'],{persist:false});
}});
/** Boards are their own files: the shelf lists them and shows which paper each one is linked to. */
let boardSummaries=[];
async function refreshBoardShelf(){
  const list=$('board-shelf-list'); if(!list||!boardUI)return;
  try{
    const result=await api('board_list',{});
    boardSummaries=result.boards||[];
    cachedBoardLinks.clear();
    for(const summary of boardSummaries){try{const record=await api('board_get',{id:summary.id});cachedBoardLinks.set(summary.id,{papers:[...(record.board.links?.papers??[])],projects:[...(record.board.links?.projects??[])],slides:[...(record.board.links?.slides??[])]});}catch{cachedBoardLinks.set(summary.id,{papers:[],projects:[]});}}
    $('board-shelf-count').textContent=String(boardSummaries.length);
    list.replaceChildren();
    if(!boardSummaries.length){list.append(el('p','small muted','还没有画板。打开「画板」即可新建，或从论文里点「＋ 画板」。'));}
    for(const summary of boardSummaries.slice(0,20)){
      const row=el('div','board-shelf-row');
      // Rows are rebuilt on a host read, which can happen while a paper is still opening:
      // the id the view already has is the one the control must act on.
      const linkedId=currentPaperId();
      const linked=Boolean(linkedId)&&boardSummaryLinks(summary.id).includes(linkedId);
      row.classList.toggle('is-linked',linked);
      const title=el('strong',null,summary.title);
      title.title=`${summary.node_count} 个节点 · ${summary.edge_count} 条连线`;
      row.append(title,el('small',null,`${summary.node_count}节点 · 关联${summary.linked_papers??0}篇/ ${summary.linked_projects??0}项目`));
      const open=el('button',null,'打开'); open.type='button';
      open.addEventListener('click',()=>{void boardUI.open().then(()=>boardUI.load(summary.id));});
      const toggle=el('button',null,linked?'解除':'关联本篇'); toggle.type='button';
      toggle.disabled=!linkedId;
      toggle.addEventListener('click',async()=>{
        const paperId=currentPaperId();
        if(!paperId){toast('请先打开一篇文献，再关联画板');return;}
        try{
          await linkBoardToPaper(summary.id,paperId,!linked);
          if(boardUI.board()?.id===summary.id)await boardUI.load(summary.id);
          await refreshBoardShelf();
        }catch(error){toast(error.message||'关联失败',true);}
      });
      row.append(open,toggle);
      list.append(row);
    }
    if(boardSummaries.length>20)list.append(el('p','small muted',`仅显示最近 20 张，共 ${boardSummaries.length} 张。`));
    syncPaperBoardControls();
  }catch(error){$('board-shelf-count').textContent='—';list.replaceChildren(el('p','small muted',error.message||'无法读取画板'));}
}
function boardSummaryLinks(id){const found=cachedBoardLinks.get(id);return found?found.papers:[];}
const cachedBoardLinks=new Map();
/**
 * Link or unlink one board directly through the host, so the shelf never has to switch the
 * app into the board view just to change an association.
 */
async function linkBoardToPaper(id,paperId,on){
  const got=await api('board_get',{id});
  const papers=[...(got.board.links?.papers??[])],projects=[...(got.board.links?.projects??[])],slides=[...(got.board.links?.slides??[])];
  if(papers.includes(paperId)===on)return;
  const next=on?[...papers,paperId]:papers.filter(value=>value!==paperId);
  const links={};
  if(next.length)links.papers=next;
  if(projects.length)links.projects=projects;
  if(slides.length)links.slides=slides;
  await api('board_save',{id,board:{...got.board,links:Object.keys(links).length?links:undefined},expected_revision:got.revision});
}
async function syncPaperProjectCount(){
  const node=$('paper-project-count'); if(!node||!projectsAvailable)return;
  const id=currentPaperId();
  if(!id){node.textContent='0';return;}
  try{const result=await api('project_for_paper',{paper_id:id});node.textContent=String(result.total??(result.projects||[]).length);}
  catch{node.textContent='0';}
}
function syncPaperBoardControls(){
  const count=$('paper-board-count'); if(!count)return;
  const active=currentPaperId();
  count.textContent=String(active?boardSummaries.filter(summary=>boardSummaryLinks(summary.id).includes(active)).length:0);
}
// The workbench moves them out of the removed .paper-actions block, but its destination is a
// collapsed citation menu; a board control belongs on the always-visible reading ribbon.
// Board controls for the current paper. They are created here rather than living in the
// static markup because the workbench moves and then removes that block on every setup pass.
// openPaper() clears state.active while it awaits the record, so a ribbon button pressed during
// that window must fall back to the id it already has: a silent no-op looks like a dead button.
function currentPaperId(){
  const item=state.active;
  if(item)return (item.resource_kind||'paper')==='paper'?item.id:null;
  return state.openedId||null;
}
async function currentPaper(){
  const item=state.active;
  if(item&&(item.resource_kind||'paper')==='paper')return item;
  const id=currentPaperId(); if(!id)return null;
  try{return await api('get',{id});}catch{return null;}
}
const paperBoardNew=el('button','button subtle','新建画板');paperBoardNew.id='paper-board-new';paperBoardNew.type='button';paperBoardNew.title='新建一张画板并关联到这篇论文';
const paperBoardOpen=el('button','button subtle','打开本文画板 ');paperBoardOpen.id='paper-board-open';paperBoardOpen.type='button';
const paperBoardCount=el('span','count','0');paperBoardCount.id='paper-board-count';paperBoardOpen.append(paperBoardCount);
const paperProjects=el('button','button subtle','阅读项目 ');paperProjects.id='paper-projects';paperProjects.type='button';paperProjects.title='按学习或研究主题组织文献；查看或修改本篇所属的阅读项目（与 LaTeX 写作项目不同）';
const paperProjectCount=el('span','count','0');paperProjectCount.id='paper-project-count';paperProjects.append(paperProjectCount);
$('paper-tools').append(paperBoardNew,paperBoardOpen,paperProjects);
$('project-select').addEventListener('change',()=>{void selectProject($('project-select').value);});
$('project-new').addEventListener('click',()=>projectDialogOpen(null));
$('project-edit').addEventListener('click',()=>projectDialogOpen(projectList.find(project=>project.id===state.project)));
$('project-archive').addEventListener('click',async()=>{
  if(!state.project)return;
  try{await api('project_archive',{id:state.project});state.project='';await refreshProjects();await loadList();toast('项目已归档；文献本身不受影响');}
  catch(error){toast(error.message||'归档失败',true);}
});
$('project-save').addEventListener('click',()=>void projectDialogSave());
$('project-title').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();void projectDialogSave();}});
paperProjects.addEventListener('click',()=>{
  const id=currentPaperId();
  if(!id){toast('请先打开一篇文献，再查看它的阅读项目');return;}
  void openMembership(id);
});
$('project-membership-new').addEventListener('keydown',async event=>{
  if(event.key!=='Enter')return;
  event.preventDefault();
  const title=$('project-membership-new').value.trim();
  const id=currentPaperId();
  if(!title||!id)return;
  try{
    const created=await api('project_create',{title});
    await api('project_link',{id:created.project.id,paper_id:id});
    $('project-membership-new').value='';
    await refreshProjects();
    await openMembership(id);
    $('project-membership-status').textContent='已新建项目并加入';
  }catch(error){$('project-membership-status').textContent=error.message||'新建失败';}
});
for(const button of document.querySelectorAll('#project-dialog .dialog-close, #project-membership-dialog .dialog-close'))button.addEventListener('click',()=>button.closest('dialog')?.close?.());
$('paper-board-new').addEventListener('click',async()=>{
  const item=await currentPaper();
  if(!item){toast('请先打开一篇文献，再新建画板');return;}
  try{
    const created=await api('board_create',{board:{title:`${title(item)} · 画板`,nodes:[],edges:[],links:{papers:[item.id]}}});
    await refreshBoardShelf();
    await boardUI.open();
    await boardUI.load(created.board.id);
    toast('已新建并关联到这篇论文的画板');
  }catch(error){toast(error.message||'新建画板失败',true);}
});
$('paper-board-open').addEventListener('click',async()=>{
  const item=await currentPaper();
  if(!item){toast('请先打开一篇文献，再打开它的画板');return;}
  const mine=boardSummaries.filter(summary=>boardSummaryLinks(summary.id).includes(item.id));
  await boardUI.open();
  if(mine.length)await boardUI.load(mine[0].id);
  else toast('这篇论文还没有画板，可以点左边的「＋ 画板」。');
});
let projectList=[];
let projectsAvailable=false;
function setProjectsAvailable(available){
  projectsAvailable=Boolean(available);
  const bar=document.querySelector('.project-bar'); if(bar)bar.hidden=!projectsAvailable;
  const button=$('paper-projects'); if(button)button.hidden=!projectsAvailable;
  if(projectsAvailable){void refreshProjects();void syncPaperProjectCount();}
}
async function refreshProjects(){
  if(!projectsAvailable)return;
  try{
    const result=await api('project_list',{include_archived:false,limit:200});
    projectList=result.projects||[];
    // Keep an explicitly selected project reachable beyond the legacy first page.
    if(state.project&&!projectList.some(project=>project.id===state.project)){
      try{const exact=await api('project_get',{id:state.project});if(exact.project?.id===state.project&&!exact.project.archived)projectList.push(exact.project);}catch{/* The stale filter is cleared below. */}
    }
    const select=$('project-select');
    if(select){
      select.replaceChildren(new Option('全部文献',''));
      for(const project of projectList)select.append(new Option(`${project.title}（${project.paper_count}）`,project.id));
      select.value=state.project;
      if(select.value!==state.project){state.project='';select.value='';}
    }
    boardUI?.setProjects?.(projectList.map(project=>({id:project.id,title:`${project.title}（${project.paper_count}）`})));
    catalogSearchUI?.syncProject();
    const edit=$('project-edit'),archive=$('project-archive');
    if(edit)edit.disabled=!state.project;
    if(archive)archive.disabled=!state.project;
    const active=projectList.find(project=>project.id===state.project);
    $('project-status').textContent=active?`项目内 ${active.paper_count} 篇`:`共 ${projectList.length} 个项目`;
    if($('latex-version-shelf')?.open)void libraryLatexVersions?.refresh();
  }catch(error){const status=$('project-status');if(status)status.textContent=error.message||'无法读取项目';}
}
function projectDialogOpen(project){
  const dialog=$('project-dialog'); if(!dialog)return;
  $('project-dialog-title').textContent=project?'编辑阅读项目':'新建阅读项目';
  $('project-title').value=project?project.title:'';
  $('project-description').value=project?(project.description||''):'';
  $('project-tags').value=project?(project.tags||[]).join(', '):'';
  $('project-error').hidden=true;
  dialog.dataset.editing=project?project.id:'';
  dialog.showModal?.();
}
async function projectDialogSave(){
  const title=$('project-title').value.trim();
  const description=$('project-description').value;
  const tags=$('project-tags').value.split(',').map(value=>value.trim()).filter(Boolean);
  const editing=$('project-dialog').dataset.editing;
  try{
    const result=editing
      ?await api('project_update',{id:editing,title,description,tags})
      :await api('project_create',{title,description,tags});
    $('project-dialog').close?.();
    if(!editing)state.project=result.project.id;
    await refreshProjects();
    await loadList();
    if(workspaceNavigationUI?.state().section==='project') {
      if(editing&&workspaceNavigationUI.state().current?.id===editing)workspaceNavigationUI.setCurrent({kind:'project',id:editing,title:result.project.title});
      await workspaceNavigationUI.refresh();
    }
    toast(editing?'项目已更新':'已新建项目');
  }catch(error){const node=$('project-error');node.textContent=error.message||'保存失败';node.hidden=false;}
}
async function selectProject(id){
  state.project=id||'';
  state.offset=0;
  await loadList();
  await refreshProjects();
}
/** Membership is a checkbox list per paper: ticking links, unticking unlinks. */
async function openMembership(paperId){
  const dialog=$('project-membership-dialog'); if(!dialog)return;
  const list=$('project-membership-list'),status=$('project-membership-status');
  // Open first, fill second: a failed read must leave a readable dialog, never a silent no-op.
  $('project-membership-new').value='';
  status.textContent='';
  list.replaceChildren(el('p','small muted','正在读取项目…'));
  dialog.showModal?.();
  try{
    if(!projectList.length)await refreshProjects();
    const mine=new Set(((await api('project_for_paper',{paper_id:paperId})).projects||[]).map(project=>project.id));
    list.replaceChildren();
    if(!projectList.length)list.append(el('p','small muted','还没有阅读项目；在下面输入标题即可新建。'));
    for(const project of projectList){
      const row=el('label','board-picker-row');
      const box=el('input');box.type='checkbox';box.checked=mine.has(project.id);
      box.addEventListener('change',async()=>{
        try{
          if(box.checked)await api('project_link',{id:project.id,paper_id:paperId});
          else await api('project_unlink',{id:project.id,paper_id:paperId});
          await refreshProjects();
          await syncPaperProjectCount();
          status.textContent=box.checked?'已加入项目':'已移出项目';
        }catch(error){box.checked=!box.checked;status.textContent=error.message||'操作失败';}
      });
      const label=el('span');label.append(el('strong',null,project.title),el('small',null,`${project.paper_count} 篇`));
      row.append(box,label);list.append(row);
    }
    if(mine.size)status.textContent=`已属于 ${mine.size} 个项目`;
  }catch(error){
    list.replaceChildren();
    status.textContent=error.message||'无法读取项目；请稍后重试。';
  }
}
function canvasContextChanged(value) {
  const previous = canvasNotesContext?.id;
  canvasNotesContext = value;
  $('annotations-tab').classList.toggle('canvas-annotations-active', !!value);
  $('board-annotation-panel').hidden = !value;
  readingPanels?.setAnnotationContext(!!value);
  if (value && previous !== value.id && readingPanels?.visible('annotations')) void canvasNotesUI?.open();
  else if (value) canvasNotesUI?.updateTarget(value.target);
}
async function openCanvasNotes(value) {
  if (!value || !boardUI?.isOpen()) return;
  try {
    if (!await boardUI.prepareLeave({ annotations: false })) return;
    if (document.fullscreenElement) await document.exitFullscreen();
    boardUI.setFocus(false);
    canvasContextChanged(value);
    if (await canvasNotesUI?.open(value.target)) readingPanels?.show('annotations');
  } catch (error) { toast(`打开画板批注失败：${error.message || error}`, true); }
}
canvasNotesUI = window.PaperBoardAnnotations?.create({root:$('board-annotation-panel'),
  api:async(action,payload)=>{
    if(action==='board_annotations_create'){
      if(!await boardUI?.prepareLeave({annotations:false})||canvasNotesContext?.id!==payload.id)throw Error('画板尚未保存或已切换；批注文字仍保留。');
    }
    return api(action,payload);
  },boardId:()=>canvasNotesContext?.id,target:()=>canvasNotesContext?.target,toast,
  onChange:value=>{canvasNotesPending=value.dirty||value.busy;boardUI?.syncFlowWindow();},
  onFocus:async target=>{if(!boardUI?.isOpen())return;if(target.kind==='flow'){if(!await boardUI.openFlow())return;}else if(boardUI.isFlowOpen()){if(!await boardUI.closeFlow())return;}boardUI.focusAnnotation(target);},
});
window.addEventListener('beforeunload',event=>{if(canvasNotesUI?.hasDraft()){event.preventDefault();event.returnValue='';}});
boardUI = window.PaperBoard?.create({root:$('board-view'),api,toast,
  onContext:workspaceContextChanged,
  onCanvasContext:canvasContextChanged,onAnnotations:value=>void openCanvasNotes(value),prepareAnnotationsLeave:()=>canvasNotesUI?.prepareLeave()??true,
  hasPendingAnnotations:()=>canvasNotesPending,
  prepareReturnToDsh,
  onClose:({focus})=>{void refreshBoardShelf();if(focus)$('board-open').focus();},
  onRequestPapers:()=>openBoardPaperPicker(),
  onOpenPaper:id=>{const item=state.items.find(value=>value.id===id);void openResource(item||{id});},
  getSessionId:()=>state.harnessContext?.sessionId||null,
  getActivePaperId:()=>state.active&&(state.active.resource_kind||'paper')==='paper'?state.active.id:null,
});

/** The same navigation DOM follows the active surface; related items remain references. */
function closeWorkspaceVersions({focus=false}={}) {
  const menu=$('workspace-versions');if(!menu?.open)return;
  menu.open=false;const trigger=menu.querySelector('summary');trigger?.setAttribute('aria-expanded','false');if(focus)trigger?.focus();
}
function placeWorkspaceVersions() {
  const menu=$('workspace-versions');if(menu?.open)window.PaperFloatingWindows?.placeBelow(menu.querySelector('summary'),$('workspace-version-popup'));
}
function bindWorkspaceVersions() {
  const menu=$('workspace-versions');if(!menu||menu.dataset.bound)return;menu.dataset.bound='true';
  menu.addEventListener('toggle',()=>{
    menu.querySelector('summary')?.setAttribute('aria-expanded',String(menu.open));
    if(!menu.open)return;
    document.dispatchEvent(new CustomEvent('paper-library:workspace-popup',{detail:{id:'workspace-version-popup'}}));
    placeWorkspaceVersions();void libraryLatexVersions?.refresh();
  });
  $('workspace-versions-close')?.addEventListener('click',()=>closeWorkspaceVersions({focus:true}));
  document.addEventListener('pointerdown',event=>{if(menu.open&&!menu.contains(event.target))closeWorkspaceVersions();});
  document.addEventListener('keydown',event=>{if(menu.open&&event.key==='Escape'){event.preventDefault();event.stopPropagation();closeWorkspaceVersions({focus:true});}});
  document.addEventListener('paper-library:workspace-popup',event=>{if(event.detail?.id!=='workspace-version-popup')closeWorkspaceVersions();});
  document.addEventListener('scroll',placeWorkspaceVersions,true);window.addEventListener('resize',placeWorkspaceVersions);
}
function placeWorkspaceNavigation(writing = false) {
  const area = $('workspace-navigation-area'), home = $('workspace-navigation-home');
  const writingBar = writing ? document.querySelector('#latex-view .latex-topbar') : null;
  if (area && writingBar) { if (area.parentNode !== writingBar) writingBar.prepend(area); }
  else if (area && home?.parentNode && area.parentNode !== home.parentNode) home.after(area);
  workspaceNavigationUI?.mountActions(writingBar ? $('latex-navigation-actions') || undefined : undefined);
  const returnButton = $('library-return-to-dsh');
  if (!returnButton) return;
  const returnHost = $('topbar-end') || document.querySelector('.topbar-actions');
  if (returnHost && returnButton.parentNode !== returnHost) returnHost.append(returnButton);
}
function applyWorkspaceNavigation(value) {
  if(initializedReader&&!restoringReader)publishWorkspaceState({section:value.section,current:value.current,table:workbenchUI?.isTable()===true});
  const pane = document.querySelector('.library-pane');
  if (pane) { pane.dataset.workspaceSection = value.section; pane.dataset.workspaceFocus = value.current?.kind || ''; }
  $('library-literature-content').hidden = value.section !== 'paper';
  $('library-favorite-notes').hidden = value.section !== 'notes';
  if (value.section !== 'notes') notesLibraryUI?.close();
  scholarsUI?.setVisible(value.section === 'scholar');
  resourceUI?.navigationChanged?.(value);
  const versions = $('workspace-versions'), showVersions = value.current?.kind === 'latex';
  if (!showVersions || versions.dataset.projectId !== value.current?.id) { versions.open = false; libraryLatexVersions?.clear(); }
  versions.hidden = !showVersions; versions.dataset.projectId = showVersions ? value.current.id : '';
  placeWorkspaceNavigation(latexUI?.isOpen() === true);
}
const notesLibraryUI = window.PaperLibraryNotes?.create({
  root: $('library-favorite-notes'), api, toast, getPaper: () => state.active,
  async openNote(note) {
    if (!await workspaceNavigationUI?.navigate({kind:'paper',id:note.paper_id,title:note.title})) return;
    const ticket = state.itemTicket;
    await loadAnnotations(note.paper_id);
    if (state.active?.id !== note.paper_id || state.itemTicket !== ticket) return;
    readerSearchUI?.clearAnnotationFilter();
    readingPanels?.show('annotations');
    await locatePdfAnnotation(note.annotation_id);
    if (state.active?.id === note.paper_id && state.itemTicket === ticket)
      await pdfReader?.revealAnnotation(note.annotation_id,{page:note.page});
  },
});
function workspaceContextChanged(target) {
  const writing = latexUI?.isOpen() === true, canvas = boardUI?.isOpen() === true;
  // Context notifications may arrive after a metadata read or an old surface's
  // close. The visible workspace owns navigation, not that callback's source.
  if (writing) target = latexUI.current?.() || null;
  else if (canvas) target = boardUI.current?.() || null;
  else if (target && target.kind !== 'paper') return;
  placeWorkspaceNavigation(writing);
  if (!workspaceNavigationUI || workspaceNavigationTransition) return;
  if (target) {
    const before = workspaceNavigationUI.state().current;
    if (before?.kind === target.kind && before.id === target.id && before.title === target.title) return;
    if (target.kind !== 'paper') cancelReaderOpening();
    workbenchUI?.setTable(false);
    workspaceNavigationUI.setCurrent(target);
    if (target.kind === 'board') readingPanels?.showLibrary();
  } else if (writing || canvas) {
    cancelReaderOpening();
    workspaceNavigationUI.setCurrent(null, { section: writing ? 'latex' : 'board' });
  }
  else {
    workspaceNavigationUI.setCurrent(null, { section: 'paper' });
    workbenchUI?.setTable(true);
    readingPanels?.showLibrary();
    void ensureCatalogLoaded();
  }
}
async function prepareWorkspaceNavigation() {
  if (annotationSaveBusy) { toast('批注正在保存，请稍候再切换。', true); return false; }
  if(!await dismissAnnotation())return false;
  if (restoringReader || restoringInkDraft || inkSaveBusy || pdfReader?.isInking() || handwritingUI?.isOpen()) { toast('请先完成当前笔迹或关闭手写便签。', true); return false; }
  if (linkedHandwritingUI?.session() && !await linkedHandwritingUI.finish()) return false;
  if (!publishReaderState()) return false;
  if(state.active&&!state.active.archived&&state.active.resource_kind!=='dataset')await paperChatUI?.saveDraft();
  await persistence?.flush();
  return true;
}
async function closeWorkspaceSurfaces() {
  fieldRadarUI?.hide();
  if (boardUI?.isOpen() && !await boardUI.close({ focus: false })) return false;
  if (latexUI?.isOpen()) { await latexUI.close(); if (latexUI.isOpen()) return false; }
  if (document.fullscreenElement) await document.exitFullscreen();
  resourceUI?.hide(); knowledgeUI?.hide();
  return true;
}
async function showReadingReturn({paperId}) {
  const sameReader = () => state.active?.id === paperId && pdfReader?.getSnapshot().paperId === paperId;
  if (!sameReader()) return false;
  if (!readerSurfaceActive() && !await closeWorkspaceSurfaces()) return false;
  if (!sameReader() || !readerSurfaceActive()) return false;
  workbenchUI?.setTable(false);
  await switchTab('reader');
  if (!sameReader() || !readerSurfaceActive()) return false;
  publishPaperWorkspace(state.active);
  return true;
}
async function openWorkspaceRoot(kind) {
  workspaceNavigationTransition = true;
  try {
    if (!await closeWorkspaceSurfaces()) return false;
    cancelReaderOpening();
    workbenchUI?.setTable(true); readingPanels?.showLibrary();
    if (kind === 'paper') await ensureCatalogLoaded();
    return true;
  } finally { workspaceNavigationTransition = false; }
}
async function openWorkspaceTarget(target) {
  workspaceNavigationTransition = true;
  try {
    if (target.kind === 'board' && boardUI?.isOpen() && !latexUI?.isOpen()) { cancelReaderOpening(); await boardUI.open({ id: target.id }); return boardUI.current()?.id === target.id; }
    if (target.kind === 'latex' && latexUI?.isOpen() && !boardUI?.isOpen()) { cancelReaderOpening(); if (await latexUI.open(target.id) === false) return false; return latexUI.current()?.id === target.id; }
    const source = await api(target.kind === 'paper' ? 'get' : target.kind === 'dataset' ? 'dataset_get' : target.kind === 'board' ? 'board_get' : target.kind === 'project' ? 'project_get' : 'latex_project_get', { id: target.id });
    const resolved = target.kind === 'board' ? source.board : ['latex','project'].includes(target.kind) ? source.project : source;
    if (resolved?.id !== target.id || resolved.archived || resolved.exists === false || target.kind === 'paper' && resolved.resource_kind && resolved.resource_kind !== 'paper') throw Error('这条关联内容已不可用，请刷新目录后重试。');
    if (!await closeWorkspaceSurfaces()) return false;
    cancelReaderOpening();
    if (target.kind === 'project') {
      await selectProject(target.id);
      workbenchUI?.setTable(true);readingPanels?.showLibrary();
      return state.project===target.id;
    }
    workbenchUI?.setTable(false);
    if (target.kind === 'dataset') { await resourceUI?.open(target.id, resolved); return state.active?.id === target.id; }
    if (target.kind === 'paper') { const opened = await openPaper(target.id); return opened !== undefined && state.active?.id === target.id; }
    if (target.kind === 'board') { await boardUI.open({ id: target.id }); return boardUI.current()?.id === target.id; }
    if (target.kind === 'latex') { if (await latexUI.open(target.id) === false) return false; return latexUI.current()?.id === target.id; }
    return false;
  } finally { workspaceNavigationTransition = false; }
}
if ($('workspace-navigation') && window.PaperWorkspaceNavigation) {
  const versions = $('library-latex-versions'); if (versions) $('workspace-version-list').append(versions);
  scholarsUI = window.PaperScholars?.create({root:$('library-scholars'),api,toast,
    openPaper: paper => workspaceNavigationUI.navigate({kind:'paper',id:paper.id,title:paper.title})});
  workspaceNavigationUI = window.PaperWorkspaceNavigation.create({root:$('workspace-navigation'),catalogRoot:$('workspace-catalog-body'),relatedRoot:$('workspace-related'),paperSearch:$('catalog-search-form'),paperHeading:document.querySelector('#library-literature-content>.pane-heading'),api,toast,
    actions:$('workspace-versions'),prepare:prepareWorkspaceNavigation,onRootChange:openWorkspaceRoot,onNavigate:openWorkspaceTarget,onChange:applyWorkspaceNavigation,onNotes:()=>notesLibraryUI?.open(),scholars:Boolean(scholarsUI),datasetCatalogActions:host=>resourceUI?.catalogActions(host),decorateDatasetRow:(row,item)=>resourceUI?.catalogRow(row,item),onCreateProject:()=>projectDialogOpen(null)});
  applyWorkspaceNavigation(workspaceNavigationUI.state());
  $('workspace-library')?.addEventListener('click',event=>{if(workspaceNavigationUI.state().section!=='paper'||boardUI?.isOpen()||latexUI?.isOpen()){event.preventDefault();event.stopImmediatePropagation();void workspaceNavigationUI.selectRoot('paper');}},true);
}
fieldRadarUI = window.PaperFieldRadar?.create({api,toast,persistence,
  openAbstract:paperAbstractUI?.open,
  libraryGraph:{
    element:libraryGraphView,
    open:id=>libraryGraphUI?.focusPaper(id),
    close:()=>{void exitGraphFullscreen();libraryGraphUI?.clear();},
  },
  prepare: async () => {
    if (!await prepareWorkspaceNavigation() || !await closeWorkspaceSurfaces()) return false;
    readingPanels?.close('metadata');
    return true;
  },
  onOpenPaper: async id => { const ok = await workspaceNavigationUI?.navigate({kind:'paper',id,title:'文献'}); return ok !== false; },
  onKnowledge: async id => { const ok = await workspaceNavigationUI?.navigate({kind:'paper',id,title:'文献'}); if(ok===false)return false; await knowledgeUI?.show(state.active); return true; },
});
for (const id of ['board-open','latex-open','import-open']) $(id)?.addEventListener('click',()=>fieldRadarUI?.hide(),{capture:true});
let returningToDsh = false;
async function prepareReturnToDsh(){
  if(returningToDsh)return false;
  returningToDsh=true;
  const wasInert=document.body.inert;document.body.inert=true;
  try{
    if(annotationSaveBusy){toast('批注正在保存，请稍候再返回 DSH。',true);return false;}
    if(restoringReader||restoringInkDraft||inkSaveBusy||pdfReader?.isInking()||handwritingUI?.isOpen()){
      toast('请先完成当前笔迹或关闭手写便签，再返回 DSH。',true);return false;
    }
    if(inkDraftStorageBlocked&&pdfReader?.getInkDraft()){toast('笔迹草稿尚未安全暂存，请先保存或导出。',true);return false;}
    if(boardUI?.isOpen()&&!await boardUI.prepareLeave())return false;
    if(document.fullscreenElement)await document.exitFullscreen();
    if(latexUI?.isOpen()){await latexUI.close();if(latexUI.isOpen())return false;}
    if(!publishReaderState()){toast('当前阅读草稿过大，无法安全保留；请先处理草稿。',true);return false;}
    if(state.active?.id&&readerPaperId===state.active.id)await paperChatUI?.saveDraft();
    await persistence?.flush();
    if(pdfReader?.isInking()||boardUI?.isOpen()&&!await boardUI.prepareLeave()){toast('请先完成当前编辑，再返回 DSH。',true);return false;}
    return true;
  }catch(error){toast(`无法返回 DSH：${error.message||error}。草稿仍在当前页面。`,true);return false;}
  finally{document.body.inert=wasInert;returningToDsh=false;}
}
for(const host of [document.querySelector('.topbar-actions'),document.querySelector('.board-toolbar')]) {
  const button = window.PaperReturnToDsh?.create({host,prepare:prepareReturnToDsh,onError:error=>toast(error.message||String(error),true)});
  if (button && host.classList.contains('topbar-actions')) button.id = 'library-return-to-dsh';
}
placeWorkspaceNavigation(latexUI?.isOpen() === true);
$('board-open').addEventListener('click',()=>{void boardUI?.open();});
let boardPickerTicket=0,boardPickerTimer=null;
for(const button of document.querySelectorAll('#board-paper-dialog .dialog-close'))button.addEventListener('click',()=>$('board-paper-dialog').close?.());
/** Keyboard-accessible alternative to dragging: pick one or many papers, then add them
 * to the current board or build a new mind map from them. */
function openBoardPaperPicker(){
  const dialog=$('board-paper-dialog');
  if(!dialog||!boardUI)return;
  const list=$('board-paper-list'),search=$('board-paper-search'),status=$('board-paper-status');
  const chosen=new Map();
  const addButton=$('board-paper-add'),generateButton=$('board-paper-generate'),selectedLabel=$('board-paper-selected'),topic=$('board-paper-topic');
  const syncChosen=()=>{
    const count=chosen.size;
    selectedLabel.textContent=count?`已勾选 ${count} 篇文献。`:'尚未勾选文献。';
    addButton.disabled=!count;generateButton.disabled=!count;
  };
  async function render(){
    const ticket=++boardPickerTicket;
    list.replaceChildren(el('p','small muted','正在检索…'));
    try{
      const result=await api('resource_list',{kind:'paper',query:search.value.trim(),limit:30,offset:0,sort:'modified',order:'desc'});
      if(ticket!==boardPickerTicket)return;
      const items=(result.items||[]).filter(item=>(item.resource_kind||'paper')==='paper');
      status.textContent=items.length?`共 ${result.total||items.length} 篇；勾选后可加入画板或新建画板。`:'没有匹配的文献。';
      list.replaceChildren();
      for(const item of items){
        const row=el('label','board-picker-row');
        const box=el('input');box.type='checkbox';box.checked=chosen.has(item.id);
        box.addEventListener('change',()=>{
          if(box.checked)chosen.set(item.id,{id:item.id,title:title(item),year:year(item),citekey:item.citekey});
          else chosen.delete(item.id);
          syncChosen();
        });
        const text=el('span');text.append(el('strong',null,title(item)),el('small',null,[authors(item),year(item)].filter(Boolean).join(' · ')||'文献'));
        row.append(box,text);list.append(row);
      }
    }catch(error){if(ticket!==boardPickerTicket)return;status.textContent=error.message||'检索失败';list.replaceChildren();}
  }
  addButton.onclick=()=>{if(!chosen.size)return;const added=boardUI.addPapers([...chosen.values()]);if(added){toast(`已加入 ${added} 篇文献`);dialog.close?.();}};
  generateButton.onclick=async()=>{
    if(!chosen.size)return;
    try{const id=await boardUI.generateFromPapers([...chosen.values()],topic.value.trim()||'文献结构');if(id){toast('已按勾选的文献新建画板');dialog.close?.();}}
    catch(error){toast(error.message||'新建画板失败',true);}
  };
  search.value='';topic.value='';chosen.clear();syncChosen();
  search.oninput=()=>{clearTimeout(boardPickerTimer);boardPickerTimer=setTimeout(()=>void render(),200);};
  dialog.showModal?.();
  void render();
}

if(persistence){
  let legacyOffset=0;
  const legacyExport=el('button','button subtle','导出旧草稿');legacyExport.id='legacy-draft-export';legacyExport.type='button';legacyExport.hidden=true;legacyExport.title='下载旧浏览器草稿与当前内容冲突时留下的本机备份';
  legacyExport.addEventListener('click',async()=>{try{const result=await api('state_list',{prefix:'migration:',offset:legacyOffset,limit:20});const url=URL.createObjectURL(new Blob([JSON.stringify({schema:1,backups:result.records},null,2)],{type:'application/json'}));const a=el('a');a.href=url;a.download=`paper-library-legacy-drafts-${legacyOffset+1}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);legacyOffset=result.hasMore?result.next_offset:0;toast(result.hasMore?'本批备份已导出；再次点击可导出下一批。':'旧草稿备份已导出，原备份仍保存在本机。');}catch(error){toast(error.message,true);}});document.querySelector('.topbar-actions').prepend(legacyExport);
  const saveStatus=el('div','local-save-status');saveStatus.id='local-save-status';saveStatus.hidden=true;saveStatus.setAttribute('role','status');
  const label=el('span');const retry=el('button','button subtle','重试保存');retry.type='button';retry.addEventListener('click',()=>void persistence.flush().catch(()=>{}));
  const backup=el('button','button subtle','导出未保存草稿');backup.type='button';backup.addEventListener('click',()=>{const values=persistence.exportPending?.()||[];const url=URL.createObjectURL(new Blob([JSON.stringify({schema:1,drafts:values},null,2)],{type:'application/json'}));const a=el('a');a.href=url;a.download='paper-library-unsaved-drafts.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});saveStatus.append(label,retry,backup);$('notification-region').append(saveStatus);
  const pending=new Map();persistence.subscribe(event=>{if(event.status==='saved')pending.delete(event.key);else if(event.error||!pending.get(event.key)?.error)pending.set(event.key,event);const errors=[...pending.values()].filter(value=>value.error);saveStatus.hidden=!errors.length;label.textContent=errors.some(value=>value.status==='conflict')?'另一浏览器已有修改，本窗口草稿尚未落盘。请导出并核对。':`本地保存未完成${errors.length?`（${errors.length} 项）：${errors[0].error?.message||'请重试'}`:''}，草稿仍保留。`;});
}
window.addEventListener('pagehide', () => { publishReaderState(); floatingWindows?.dispose(); organizationUI?.dispose();boardUI?.dispose(); companionUI?.dispose();settingsUI?.dispose();paperChatUI?.dispose(); languageUI?.dispose(); resourceUI?.dispose();knowledgeUI?.dispose();analysisUI?.dispose(); void persistence?.flush({keepalive:true}).catch(()=>{});pdfReader?.dispose(); outlineUI?.dispose();documentElementsUI?.dispose();readerSearchUI?.dispose();readingPanels?.dispose(); readingShell?.dispose(); });
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='hidden'){stopImportWatch();publishReaderState();void persistence?.flush({keepalive:true}).catch(()=>{});}
  else ensureImportWatch();
});
window.addEventListener('focus',()=>{ if(state.importQueue){ stopImportWatch(); ensureImportWatch(); } });
window.addEventListener('message', event => {
  receiveHarnessContext(event);
  const value = event.data;
  if (event.source !== window.parent || event.origin !== window.location.origin || value?.type !== 'paper-library:reference-open' || value.version !== 1 || typeof value.paperId !== 'string' || !value.paperId || value.paperId.length > 160 || !Number.isInteger(value.page) || value.page < 1 || value.page > 2000) return;
  void openReferencedPaper(value).catch(error => toast(error.message, true));
});
{
  const openPaneButton = $('open-in-pane');
  if (openPaneButton) openPaneButton.addEventListener('click', () => {
    if (!state.active?.id || window.parent === window) return;
    window.parent.postMessage({ type: 'paper-library:open-pane', version: 1, id: state.active.id }, window.location.origin);
  });
}
// Shared local Lucide decoration survives later label/status updates.
for(const[id,icon]of [['library-graph-open','waypoints'],['library-graph-refresh','refresh-cw'],['library-graph-fullscreen','layout-dashboard'],['catalog-expand','maximize-2'],['refresh','refresh-cw'],['settings-open','settings'],['settings-expand','layout-dashboard'],['settings-language','languages'],['slides-open','presentation'],['latex-open','file-text'],['board-open','layout-dashboard'],['paper-board-new','plus'],['paper-board-open','layout-dashboard'],['import-open','download'],['export-library','download'],['build-bibliography','file-text'],['catalog-archive','trash-2'],['metadata-open','circle-help'],['metadata-enrich','sparkles'],['ribbon-vocabulary','book-open'],['workspace-library','library'],['paper-datasets','layout-dashboard'],['knowledge-open','file-text'],['language-settings-open','settings'],['language-close','x'],['open-in-pane','panel-left'],['copy-apa','file-text'],['export-bib','download'],['project-new','plus'],['project-edit','pencil'],['project-archive','archive']]){const button=$(id);if(button&&window.PaperIcons){if(button.classList.contains('icon-button'))button.textContent='';window.PaperIcons.decorate(button,icon);}}
for(const tab of document.querySelectorAll('[data-tab]')){const icon={reader:'book-open',annotations:'pencil',conversation:'sparkles',graph:'waypoints'}[tab.dataset.tab];if(icon)window.PaperIcons?.decorate(tab,icon);}
{
  const hint=workbenchUI?.searchShortcutHint?.(navigator.userAgentData?.platform||navigator.platform||navigator.userAgent)||'Ctrl K';
  const shortcut=$('catalog-search-shortcut');if(shortcut)shortcut.textContent=hint;
  $('search')?.setAttribute('aria-keyshortcuts',hint==='⌘ K'?'Meta+K':'Control+K');
}
readingShell?.arrangeControls();
initialize();
