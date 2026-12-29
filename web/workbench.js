'use strict';
// Metadata-only table and editor. Pagination is owned by the disk catalog;
// clicking a title opens the reader (a metadata-only record shows its no-PDF
// surface without fetching pages), while plain row selection stays read-only.
window.PaperWorkbench = (() => {
  const $ = id => document.getElementById(id);
  const node = (tag, text, className) => { const n = document.createElement(tag); if (text !== undefined) n.textContent = text; if (className) n.className = className; return n; };
  const name = a => {
    if(a.literal)return a.literal;
    const family=String(a.family||'').trim(),given=String(a.given||'').trim();
    if(/^[\p{Script=Han}]+$/u.test(family)&&(!given||/^[\p{Script=Han}]+$/u.test(given)))return family+given;
    return [given,a['non-dropping-particle'],family,a.suffix].filter(Boolean).join(' ');
  };
  const incompleteAuthor = item => item.parse?.field_sources?.author==='synced-filename'&&(item.author||[]).some(a=>!a.literal&&!a.given&&/^[\p{Script=Latin}'’-]+$/u.test(a.family||''));
  const institutions = item => [...new Set((item.author || []).flatMap(a => (a.affiliation || []).map(v => typeof v === 'string' ? v : v.name)).filter(Boolean))];
  const gradeScales = {CCF:['A','B','C'],ICORE:['A*','A','B','C']};
  const quartiles = ['Q1','Q2','Q3','Q4'];
  const ranking = item => [...(item.journal_rankings || [])].sort((a,b)=>a.system.localeCompare(b.system)||b.year-a.year)
    .map(r => `${r.system} ${r.quartile||r.grade} · ${r.year} ${r.category}`).join('；');
  const types = {
    'article-journal':'期刊论文','paper-conference':'会议论文',preprint:'预印本',manuscript:'未发表稿件',
    thesis:'学位论文',book:'图书',chapter:'书籍章节',manual:'说明书 / 用户手册',report:'报告',standard:'标准',patent:'专利',
    software:'软件 / 代码',dataset:'数据集',webpage:'网页','post-weblog':'博客文章',post:'在线帖子',
    'article-newspaper':'报纸文章','article-magazine':'杂志文章',review:'评论','review-book':'书评',
    entry:'参考条目','entry-dictionary':'词典条目','entry-encyclopedia':'百科条目',
    speech:'演讲 / 会议报告',map:'地图',graphic:'图片 / 图形',figure:'插图',motion_picture:'电影 / 视频',
    song:'音频',broadcast:'广播 / 播客',interview:'访谈',personal_communication:'私人通信',
    legislation:'法规',legal_case:'判例',bill:'法案',hearing:'听证会',treaty:'条约',
    article:'文章',document:'通用文档',presentation:'演示文稿',
  };
  const typeOf = item => item.resource_kind==='slides'?'presentation':item.resource_kind==='dataset'?'dataset':
    item.type==='report'&&/^(?:manual|user manual|user guide|technical manual|说明书|用户手册)$/i.test(item.genre||'')?'manual':
    item.type==='article'&&(/^preprint$/i.test(item.genre||'')||/^arxiv$/i.test(item.archive||''))?'preprint':item.type;
  const typeLabel = item => types[typeOf(item)] || typeOf(item) || '文献';
  function sourceLink(value) {
    try {
      const url = new URL(value);
      return ['http:','https:'].includes(url.protocol)&&!url.username&&!url.password ? url.href : null;
    } catch { return null; }
  }
  const fileType = item => item.resource_kind==='slides'?'PlainDeck':item.pdf?'PDF':
    item.web_clips?.length?'网页快照':
    item.storage_formats?.length?item.storage_formats.slice(0,3).map(format=>/^[a-z0-9]+$/i.test(format)?format.toUpperCase():format).join(' / ')+(item.storage_formats.length>3?'…':''):'无附件';
  const columns = [
    ['title','标题'], [null,'备注','remark'], ['author','作者'], ['year','年份'], ['journal','期刊 / 出处'],
    ['ranking','文章分区','jcr'], ['citekey','引用键'], [null,'DOI / 预印本 / 来源','doi'],
    ['citations','引用量'], [null,'单位','institution'],
    ['published','发表日期'], ['received','收稿日期'], ['accepted','接收日期'],
    [null,'文献类型','kind'], [null,'文件格式','storage'],
  ];
  const descendingByDefault = new Set(['citations','published','received','accepted']);
  const columnDefs = columns.map(([sortKey, label, field]) => ({ key: sortKey || field, field: field || sortKey, label, sortKey: sortKey || null }));
  const allColumnKeys = columnDefs.map(c => c.key);
  const BUILTIN_COLUMN_PRESETS = {
    '默认完整': [...allColumnKeys],
    '分诊': ['title','author','year','journal','remark'],
    '精读': ['title','author','year','remark','citekey'],
    '出处与引文': ['title','journal','ranking','citekey','doi','citations'],
  };
  function create({state,api,loadList,openPaper,selectPaper,changed,tableChanged,toast,el,resource,organization,openMetadataPanel,closeMetadataPanel,persistence,enableAutomaticDoi,openAbstract,paperRemarks}) {
    let table = false, wideTable = false, editing = null, revision = 0, readingId = null;
    let editorVisible=false, initialFields=null, initialRankings=null, restoring=false, selectingForEdit=false, loadingEditId=null, drafts=new Map();
    const draftFields=['title','authors','year','citekey','tags','type','journal','volume','issue','page','publisher','doi','doi-status','url','published','online','print','received','accepted','affiliations'];
    const metadataKeys=['id','modified','title','author','issued','type','genre','archive','archive_location','citekey','tags','container-title','collection-title','event-title','volume','issue','page','publisher','DOI','doi_status','URL','publication_dates','publication_versions','journal_rankings'];
    const versionInfo=node('section',undefined,'metadata-versions small');
    versionInfo.hidden=true;
    $('metadata-error').before(versionInfo);
    const datasetInfo=node('section',undefined,'metadata-versions small');
    datasetInfo.id='metadata-datasets';datasetInfo.hidden=true;
    $('metadata-error').before(datasetInfo);
    const datasetJobs=new Set();
    let datasetInfoRequest=0;
    async function showMetadataDatasets(id, archived=false) {
      const token=++datasetInfoRequest;
      datasetInfo.hidden=!id;
      datasetInfo.replaceChildren(node('strong','关联数据集'));
      if(!id)return;
      const status=node('p',datasetJobs.has(id)?'正在检索本文采用的数据集…':'正在读取关联…');
      datasetInfo.append(status);
      try{
        const {dataset_links:links}=await api('get',{id,include_dataset_links:true,...(archived?{include_archived:true}:{})});
        if(token!==datasetInfoRequest||editing?.id!==id)return;
        const items=links?.items||[];
        if(items.length){
          const list=node('ul');
          const relations={uses:'使用',mentions:'提及',cites:'引用',produces:'产出',describes:'描述'};
          for(const entry of items)list.append(node('li',[entry.dataset_title,entry.release_version,relations[entry.relation],
            entry.review_status==='needs-review'?'待核对':entry.review_status==='rejected'?'已排除':''].filter(Boolean).join(' · ')));
          status.before(list);
        }
        status.textContent=[datasetJobs.has(id)?'正在检索本文采用的数据集…':'',!items.length?'尚未关联数据集。':'',
          links?.total>items.length?`显示 ${items.length} / ${links.total} 条。完整关系请查看「数据集」。`:''].filter(Boolean).join(' ');
        if(!archived)datasetInfo.append(button('查看数据集关系','metadata-dataset-links',()=>{void resource()?.showPaperLinks();}));
      }catch(error){if(token===datasetInfoRequest&&editing?.id===id)status.textContent=`读取数据集关系失败：${error.message}`;}
    }
    async function discoverDatasets(item) {
      const id=item.id;
      if(!state.paperDatasetSearch||!isPaper(item)||!item.pdf||datasetJobs.has(id))return;
      datasetJobs.add(id);
      try{
        const result=await api('paper_datasets_auto',{id});
        if(state.active?.id===id){
          const pending=result.candidates.filter(candidate=>candidate.relation==='uses'&&!candidate.confirmed).length;
          toast(`数据集检索完成 · ${result.auto_linked} 条已关联${pending?` · ${pending} 条使用候选待核对`:''}`);
        }
        resource()?.refreshPaperData?.(id);
      }catch(error){if(state.active?.id===id)toast(`数据集检索未完成：${error.message}`,true);}
      finally{
        datasetJobs.delete(id);
        if(editorVisible&&editing?.id===id)void showMetadataDatasets(id);
      }
    }
    function versionList(versions) {
      const list=node('ul');
      const statuses={posted:'预印本',accepted:'已接收',published:'已发表'};
      for(const version of versions){
        const date=version?.date && !version.venue?.endsWith(` ${version.date}`) ? version.date : '';
        const description=[statuses[version?.status],version?.venue,version?.arxiv,date,version?.source].filter(Boolean).join(' · ');
        if(!description)continue;
        const item=node('li');
        let source;
        try{
          const url=new URL(version.url);
          if(url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&['arxiv.org','doi.org','openreview.net'].includes(url.hostname))source=url.href;
        }catch{}
        if(source){
          const link=node('a',description);
          link.href=source;link.target='_blank';link.rel='noopener noreferrer';item.append(link);
        }else item.textContent=description;
        if(version.series)item.append(node('small',` · ${version.series}`));
        list.append(item);
      }
      return list;
    }
    const draftLimit=256*1024, draftCount=12;
    const draftId=item=>item?.id||'@new';
    const stateKey=id=>`metadata:${id==='@new'?'new':id}`;
    const validDraft=value=>value?.base&&value?.fields&&value?.initialFields&&Array.isArray(value.rankings)&&Array.isArray(value.initialRankings)?value:null;
    function persistDraft(key,value){if(persistence)void persistence.put(stateKey(key),value).catch(error=>toast(`资料草稿尚未保存到本地服务：${error.message}`,true));}
    function formFields(){return Object.fromEntries(draftFields.map(key=>[key,$(`edit-${key}`).value]));}
    function formRankings(){return [...$('ranking-rows').children].map(row=>({original:JSON.parse(row.dataset.original),fields:Object.fromEntries([...row.querySelectorAll('[data-rank-field]')].map(input=>[input.dataset.rankField,input.value]))}));}
    function snapshotDraft(){return {base:Object.fromEntries(metadataKeys.filter(key=>editing[key]!==undefined).map(key=>[key,structuredClone(editing[key])])),fields:formFields(),rankings:formRankings(),initialFields,initialRankings,...(editing._publicationDraft?{publicationDraft:true}:{})};}
    function rememberDraft() {
      if(!editing||restoring)return true;
      const key=draftId(editing),draft=snapshotDraft();
      if(window.PaperLibraryLocalState.byteLength([[key,draft]])>draftLimit){toast('这份资料草稿超过 256 KiB，请先保存或缩短内容，再切换资料。',true);return false;}
      drafts.delete(key);drafts.set(key,draft);
      persistDraft(key,draft);
      // Only the working cache is bounded. Every paper has its own durable file.
      while(drafts.size>draftCount||window.PaperLibraryLocalState.byteLength([...drafts])>draftLimit)drafts.delete(drafts.keys().next().value);
      return true;
    }
    function dirty(){if(restoring||!editing)return;revision++;rememberDraft();}
    function setEditorLoading(value){oldForm.inert=value;oldForm.setAttribute('aria-busy',String(value));for(const input of oldForm.querySelectorAll('input, textarea, select, button'))input.disabled=value;}
    function metadataVisibility(value){const next=Boolean(value);if(editorVisible&&!next){rememberDraft();revision++;loadingEditId=null;setEditorLoading(false);}editorVisible=next;}
    function setPanelHost(value={}){openMetadataPanel=value.openMetadataPanel;closeMetadataPanel=value.closeMetadataPanel;}
    function paperChanged(item){if(selectingForEdit)return;const loadingChanged=loadingEditId!==null&&loadingEditId!==draftId(item);if(loadingChanged){revision++;loadingEditId=null;setEditorLoading(false);}if(editorVisible&&(loadingChanged||editing&&draftId(item)!==draftId(editing)))return edit(item);}
    const button = (text, id, fn, className='button subtle') => { const b=node('button',text,className); b.type='button'; if(id)b.id=id; b.addEventListener('click',fn); return b; };
    const cellPreview=node('div',undefined,'catalog-cell-preview');cellPreview.id='catalog-cell-preview';cellPreview.setAttribute('role','tooltip');cellPreview.hidden=true;document.body.append(cellPreview);
    let previewTarget=null;
    function hideCellPreview(){previewTarget?.removeAttribute('aria-describedby');previewTarget=null;cellPreview.hidden=true;}
    function showCellPreview(target){
      const text=target?.closest?.('.table-title, .table-cell-text');
      if(!text||!$('catalog-table').contains(text)||text.scrollHeight<=text.clientHeight+1&&text.scrollWidth<=text.clientWidth+1){hideCellPreview();return;}
      hideCellPreview();previewTarget=text;cellPreview.textContent=text.textContent;cellPreview.hidden=false;text.setAttribute('aria-describedby',cellPreview.id);
      const box=text.getBoundingClientRect(),preview=cellPreview.getBoundingClientRect();
      cellPreview.style.left=`${Math.max(8,Math.min(box.left,innerWidth-preview.width-8))}px`;
      cellPreview.style.top=`${box.bottom+preview.height+8<innerHeight?box.bottom+5:Math.max(8,box.top-preview.height-5)}px`;
    }
    $('catalog-table').addEventListener('pointerover',e=>showCellPreview(e.target));
    $('catalog-table').addEventListener('pointerout',e=>{if(!e.target.contains(e.relatedTarget)&&previewTarget!==document.activeElement)hideCellPreview();});
    $('catalog-table').addEventListener('focusin',e=>showCellPreview(e.target));
    $('catalog-table').addEventListener('focusout',hideCellPreview);
    $('catalog-table').addEventListener('scroll',hideCellPreview,{passive:true});
    $('catalog-table').addEventListener('keydown',e=>{if(e.key==='Escape')hideCellPreview();});
    const catalogCitations = window.PaperCatalogCitations?.create({ root: $('catalog-table'), api, toast, onResort: loadList,
      sortScope: () => state.sort === 'citations' ? JSON.stringify([state.library,state.archived,state.project,state.kind,state.type,state.query,state.tag,state.favorite,state.order,state.offset,state.limit]) : null });
    window.addEventListener('resize',hideCellPreview);
    const brand=document.querySelector('.brand'), brandGroup=node('div',undefined,'brand-group');brand.before(brandGroup);brandGroup.append(brand);
    // Move the existing controls, retaining their event handlers and IDs.
    // Board controls for the current paper travel with the other per-paper actions; the
    // container below is removed, so anything not moved here would disappear at boot.
    for (const id of ['copy-apa','export-bib','download-pdf','open-in-pane','metadata-open','attach-open']) $('toolbar-actions').append($(id));
    $('toolbar-actions').append(button('补全资料','metadata-enrich',enrich));$('metadata-enrich').title='选中文献后，按标识符或题名查询 Crossref / arXiv；PDF 正文不上传。';
    $('toolbar-actions').append($('export-notes').closest('label'));
    $('toolbar-reader').append(document.querySelector('.page-controls'),$('page-note'));
    $('paper-tools').prepend($('toolbar-reader'));
    document.querySelector('.paper-actions').remove();
    document.querySelector('.reader-toolbar').remove();
    const metadata = node('dl',undefined,'paper-metadata'); metadata.id='paper-metadata'; $('paper-authors').after(metadata);
    const file = node('details',undefined,'paper-file-disclosure'); file.append(node('summary','文件与解析信息'),$('paper-file-meta')); $('paper-tags').after(file);
    const expand=button('展开表格','catalog-expand',()=>{if(table){setCatalogLayout(wideTable?'list':'table');return;}wideTable=true;setTable(true);}); expand.setAttribute('aria-expanded','false');expand.setAttribute('aria-label','展开表格');expand.title='展开表格';window.PaperIcons?.decorate(expand,'maximize-2');document.querySelector('.shelf-actions').prepend(expand);
    const controls=node('div',undefined,'catalog-controls');
    const scope=node('select'); scope.id='catalog-scope'; scope.setAttribute('aria-label','文献范围');
    for(const [value,label] of [['active','在库条目'],['archived','回收站']]) { const o=node('option',label);o.value=value;scope.append(o); }
    scope.addEventListener('change',()=>{state.archived=scope.value==='archived';state.offset=0;expand.disabled=state.archived;if(state.archived)setTable(true);void loadList();});
    const sort=node('select');sort.id='catalog-sort';sort.setAttribute('aria-label','文献排序');
    for(const [value,label] of [['modified','最近修改'],['created','最近导入'],...columns.filter(c=>c[0])]) { const o=node('option',label);o.value=value;sort.append(o); }
    sort.addEventListener('change',()=>sortBy(sort.value,descendingByDefault.has(sort.value)&&state.sort!==sort.value?'desc':state.order));
    const order=button('降序 ↓','catalog-order',()=>sortBy(state.sort,state.order==='asc'?'desc':'asc'));
    const kind=node('select');kind.id='catalog-kind';kind.setAttribute('aria-label','条目类型');for(const [value,label] of [['all','全部类型'],['paper','文献'],['dataset','数据集'],['slides','演示文稿']]){const option=node('option',label);option.value=value;kind.append(option);}kind.addEventListener('change',()=>{state.kind=kind.value;state.offset=0;void loadList();});
    const resourceType=node('select');resourceType.id='catalog-resource-type';resourceType.setAttribute('aria-label','资料类型');for(const [value,label] of [['','全部资料'],['webpage','网页 / 新闻 / 博客'],['report','报告'],['dataset','数据集'],['preprint','预印本'],['working-paper','工作论文 / 审稿中']]){const option=node('option',label);option.value=value;resourceType.append(option);}resourceType.value=state.type||'';resourceType.addEventListener('change',()=>{state.type=resourceType.value;state.offset=0;void loadList();});
    const projectFilter=document.querySelector('.library-filterbar > .library-organizer-row');
    if(projectFilter)controls.append(projectFilter);
    controls.append(kind,resourceType,scope,sort,order,button('＋ 文献','catalog-create',()=>edit(null)),button('＋ 数据集','dataset-create',()=>resource()?.edit()));
    document.querySelector('.list-heading').replaceWith(controls);
    const filterBar=controls.closest('.library-filterbar')||controls;
    const railFilters=node('details',undefined,'library-rail-filters');
    const railFilterToggle=node('summary','筛选与管理');
    railFilters.append(railFilterToggle);
    filterBar.before(railFilters);
    railFilters.append(filterBar);
    let railFiltersOpen=false;
    // Existing list status ID remains available to the shared paginator.
    const summary=node('span',undefined,'small muted');summary.id='search-summary';railFilters.after(summary);
    const archive=button('移入回收站','catalog-archive',()=>{const item=selectedItem();if(item&&item.resource_kind!=='slides')return archivePaper(item);},'button');
    const selectedItem=()=>state.catalogSlideId?state.items.find(item=>item.id===state.catalogSlideId):state.items.find(item=>item.id===state.active?.id);
    function openCatalogItem(item) {
      if (!item || item.archived) return;
      if (item.resource_kind === 'slides') return selectPaper(item);
      setTable(false);
      void openPaper(item.id);
    }
    const read=button('阅读','catalog-read',()=>openCatalogItem(selectedItem()));
    const editSelected=button('编辑','catalog-edit',()=>{const item=selectedItem();if(item&&!item.archived&&item.resource_kind!=='slides')edit(item);});
    const isPaper=item=>item&&(!item.resource_kind||item.resource_kind==='paper');
    let lastTitleClick = null;
    function openDoubleClickedTitle(item, event) {
      // Selection can replace the title button before the browser dispatches dblclick.
      const eligible = table && !event.shiftKey && isPaper(item) && !item.archived;
      const open = eligible && event.detail === 2 && lastTitleClick === item.id;
      lastTitleClick = eligible && event.detail === 1 ? item.id : null;
      if (open) openCatalogItem(item);
      return open;
    }
    function showAbstract(item){if(isPaper(item)&&!item.archived)void openAbstract?.({id:item.id},item.title);}
    const abstractSelected=button('摘要','catalog-abstract',()=>showAbstract(selectedItem()));
    const abstractCurrent=button('摘要','paper-abstract',()=>showAbstract(state.active));
    for(const control of [abstractSelected,abstractCurrent])control.setAttribute('aria-haspopup','dialog');
    const editTags=button('管理标签','catalog-manage-tags',()=>{const item=selectedItem();if(isPaper(item)&&!item.archived)void organization?.()?.edit(item);});
    editTags.setAttribute('aria-haspopup','dialog');
    const findRank=button('查出处评级','catalog-venue-rank',()=>{const item=selectedItem();if(isPaper(item)&&!item.archived)openVenueRanking(item);});
    findRank.setAttribute('aria-haspopup','dialog');
    let revealing=false;
    async function reveal(item){if(!item?.pdf||item.archived||revealing)return;revealing=true;syncCatalogActions();try{await api('paper_reveal',{id:item.id});toast('已在运行 DSH 的主机上打开 PDF 所在文件夹。');}catch(error){toast(error.message,true);}finally{revealing=false;syncCatalogActions();}}
    const revealSelected=button('所在文件夹','catalog-reveal',()=>reveal(selectedItem()));
    const revealCurrent=button('所在文件夹','paper-reveal',()=>reveal(state.catalogSlideId?null:state.active));
    revealSelected.title=revealCurrent.title='在运行 DSH 的主机上显示 PDF；macOS 使用 Finder';
    $('toolbar-reader').append(revealCurrent);
    const selectedActions=node('span',undefined,'catalog-selection-actions');selectedActions.setAttribute('role','group');selectedActions.setAttribute('aria-label','选中条目的操作');selectedActions.append(read,editSelected);
    if(openAbstract){selectedActions.append(abstractSelected);$('toolbar-actions').append(abstractCurrent);}
    const moreSelection=node('details',undefined,'catalog-selection-more');
    const moreSummary=node('summary','⋯','button subtle');moreSummary.title='更多选中项操作';moreSummary.setAttribute('aria-label','更多选中项操作');moreSummary.setAttribute('aria-haspopup','true');
    const morePanel=node('div',undefined,'catalog-selection-more-panel');
    morePanel.append(editTags,findRank,revealSelected,archive);
    moreSelection.append(moreSummary,morePanel);
    selectedActions.append(moreSelection);
    const selectionBar=node('div',undefined,'catalog-selection-bar');selectionBar.append(selectedActions);
    const railRow=node('div',undefined,'catalog-filter-rail-row');
    railFilters.replaceWith(railRow);railRow.append(railFilters,selectionBar);
    document.addEventListener?.('click',event=>{if(moreSelection.open&&!moreSelection.contains(event.target))moreSelection.open=false;});
    document.addEventListener?.('keydown',event=>{if(event.key==='Escape'&&moreSelection.open){moreSelection.open=false;moreSummary.focus?.();}});
    function syncCatalogActions(){const item=selectedItem(),valid=Boolean(item),live=valid&&!item.archived,slide=item?.resource_kind==='slides';read.disabled=!live;read.textContent=slide?'打开':item?.resource_kind==='dataset'?'浏览':'阅读';editSelected.disabled=!live||slide;findRank.disabled=!live||!isPaper(item);abstractSelected.disabled=findRank.disabled;editTags.disabled=findRank.disabled||!organization?.();revealSelected.disabled=!live||!item.pdf||revealing;archive.disabled=!valid||slide;archive.textContent=item?.archived?'恢复':'移入回收站';revealCurrent.disabled=!state.active?.pdf||state.active?.archived||Boolean(state.catalogSlideId)||revealing;}
    syncCatalogActions();
    const rankDialog=node('dialog',undefined,'paper-tag-editor');
    rankDialog.setAttribute('aria-labelledby','venue-rank-title');
    const rankHeading=node('header'),rankTitle=node('h2','查出处评级');
    rankTitle.id='venue-rank-title';
    const closeRank=button('关闭',null,()=>rankDialog.close());
    rankHeading.append(rankTitle,closeRank);
    const rankForm=node('form'),rankField=node('label','会议或期刊名称 / ISSN','field'),rankInput=node('input');
    rankInput.required=true;rankInput.maxLength=500;rankField.append(rankInput);
    const searchOjr=node('button','查开放分区','button primary');searchOjr.type='submit';
    const searchCcf=node('button','查 CCF','button');searchCcf.type='submit';
    const rankStatus=node('p',undefined,'small');rankStatus.setAttribute('role','status');
    const rankResults=node('ul',undefined,'venue-rank-results');
    const rankSources=node('p',undefined,'venue-rank-sources small');
    for(const [label,url] of [['OpenJournalRank','https://openjournalrank.com/en/methodology/'],['CCF 目录','https://www.ccf.org.cn/Academic_Evaluation/By_category/'],['ICORE 会议评级','https://icore.dsi.uclm.es/'],['SCImago SJR','https://www.scimagojr.com/'],['Clarivate JCR（需订阅）','https://jcr.clarivate.com/jcr/home']]){
      const link=node('a',label);link.href=url;link.target='_blank';link.rel='noopener noreferrer';rankSources.append(link);
    }
    rankForm.append(rankField,searchOjr,searchCcf,rankStatus,rankResults);
    rankDialog.append(rankHeading,rankForm,rankSources,node('p','开放分区采用 OpenJournalRank 子领域的报告年份。可在资料中同时登记不同评级体系。','small muted'));
    document.body.append(rankDialog);
    let rankRequest=0,rankItem=null,rankSystem='OJR';
    const rankBusy=value=>{searchOjr.disabled=value;searchCcf.disabled=value;};
    rankDialog.addEventListener('close',()=>{++rankRequest;});
    function openVenueRanking(item){
      if(!item)return;
      rankItem=item;
      rankSystem=item.type==='paper-conference'?'CCF':'OJR';
      rankInput.value=item['event-title']||item['container-title']||'';
      rankInput.value||=(Array.isArray(item.ISSN)?item.ISSN[0]:item.ISSN)||'';
      rankStatus.textContent='';rankResults.replaceChildren();rankBusy(false);
      showInlineDialogCard(rankDialog,'rel');
      rankInput.focus();
      if(rankInput.value.trim())void searchVenueRanking(rankSystem);
    }
    async function searchVenueRanking(system){
      const request=++rankRequest,venue=rankInput.value.trim(),item=rankItem;
      rankSystem=system;rankBusy(true);rankStatus.textContent=`正在查 ${system}…`;rankResults.replaceChildren();
      try{
        const originalVenue=item['event-title']||item['container-title']||'';
        const result=await api('venue_ranking_lookup',{venue,system,...(venue===originalVenue?{type:item.type,...(item.ISSN?{issn:item.ISSN}:{})}:{})});
        if(request!==rankRequest)return;
        const matches=result.matches||[];
        rankStatus.textContent=matches.length?`${system} · ${matches.length} 条候选，请核对出处后填入资料。`:
          system==='OJR'?'OpenJournalRank 未找到子领域分区，可试期刊全称或 ISSN。':'CCF 未匹配，可试会议或期刊的全称、官方简称。';
        for(const value of matches){
          const record={system,year:value.year||result.year,category:value.category,source:value.source||result.source,
            ...(system==='CCF'?{grade:value.rank}:{quartile:value.quartile}),...(value.release?{release:value.release}:{}),verified_at:new Date().toISOString()};
          const line=node('li',`${system} ${record.quartile||record.grade} · ${record.year} · ${value.kind==='conference'?'会议':'期刊'} · ${value.category} · ${value.name}${value.acronym?` (${value.acronym})`:''}`);
          if(value.release)line.append(node('small',` · 版本 ${value.release}`));
          const source=node('a','来源');source.href=record.source;source.target='_blank';source.rel='noopener noreferrer';line.append(source);
          line.append(button('填入资料',null,async()=>{
            rankDialog.close();
            if(!await edit(item))return;
            const exists=formRankings().some(({fields})=>fields.system===record.system&&Number(fields.year)===record.year&&fields.category===record.category&&fields.quartile===(record.quartile||record.grade));
            if(!exists){addRanking(record);dirty();}
            $('ranking-rows').scrollIntoView?.({block:'nearest'});
          }));
          rankResults.append(line);
        }
      }catch(error){if(request===rankRequest)rankStatus.textContent=`${system} 查询失败：${error.message}`;}
      finally{if(request===rankRequest)rankBusy(false);}
    }
    rankForm.addEventListener('submit',event=>{event.preventDefault();void searchVenueRanking(event.submitter===searchCcf?'CCF':event.submitter===searchOjr?'OJR':rankSystem);});
    rankInput.addEventListener('input',()=>{++rankRequest;rankStatus.textContent='';rankResults.replaceChildren();rankBusy(false);});
    const oldForm=$('metadata-form');
    oldForm.addEventListener('submit',save);
    oldForm.addEventListener('input',dirty);oldForm.addEventListener('change',dirty);
    $('metadata-dialog').addEventListener('close',()=>metadataVisibility(false));
    $('metadata-dialog').querySelector('h2').id='metadata-dialog-title';
    const extra=node('div',undefined,'metadata-extra');
    const doiStateLabel=node('label','DOI 状态','field'),doiState=node('select');doiState.id='edit-doi-status';
    for(const [value,label] of [['','未标记'],['not-applicable','无 DOI']]){const choice=node('option',label);choice.value=value;doiState.append(choice);}
    doiStateLabel.append(doiState);
    const fields=[['journal','期刊 / 出处'],['volume','卷'],['issue','期'],['page','页码'],['publisher','出版方'],['doi','DOI'],['url','资料来源网址'],['published','发表日期'],['online','在线发表'],['print','印刷发表'],['received','收稿日期'],['accepted','接收日期']];
    for(const [id,label] of fields) {
      const field=node('label',label,'field'),input=node('input');input.id=`edit-${id}`;
      if(['published','online','print','received','accepted'].includes(id)){input.placeholder='YYYY 或 YYYY-MM 或 YYYY-MM-DD';input.pattern='[0-9]{4}(-[0-9]{2}(-[0-9]{2})?)?';}
      field.append(input);extra.append(field);if(id==='doi')extra.append(doiStateLabel);
    }
    const typeField=node('label','文献类型','field');const type=node('select');type.id='edit-type';for(const [v,t] of Object.entries(types)) {if(['dataset','presentation'].includes(v))continue;const o=node('option',t);o.value=v;type.append(o);}typeField.append(type);extra.prepend(typeField);
    const affiliationLabel=node('label','作者单位','field full-width');
    const affiliation=node('textarea');affiliation.id='edit-affiliations';affiliation.rows=3;affiliation.placeholder='作者序号 | 单位；另一单位\n1 | University of Example';
    affiliationLabel.append(node('span','每行填写一位作者，序号对应上方作者顺序。留空表示未提供。'),affiliation);extra.append(affiliationLabel);
    const ranks=node('section',undefined,'ranking-editor full-width');ranks.append(node('h3','文章分区'),node('p','每条记录填写评级体系、报告年份、学科和来源。','small muted'));const rows=node('div');rows.id='ranking-rows';ranks.append(rows,button('＋ 添加分区','ranking-add',()=>{addRanking();dirty();}));extra.append(ranks);
    $('edit-tags').closest('label').after(extra);
    function addRanking(value={},draft={}) {
      const row=node('div',undefined,'ranking-row');
      const fields={};
      for(const [key,label] of [['system','评级体系'],['year','报告年份'],['quartile','分区或等级'],['category','学科'],['source','来源 URL 或书目']]){
        const labelNode=node('label',label,'field'),input=node(['system','quartile'].includes(key)?'select':'input');
        input.dataset.rankField=key;input.setAttribute('aria-label',label);input.required=true;fields[key]=input;
        if(key==='year'){input.type='number';input.min='1900';input.max='9999';}
        labelNode.append(input);row.append(labelNode);
      }
      for(const system of ['JCR','OJR','SJR','CiteScore','CCF','ICORE']){const option=node('option',system);option.value=system;fields.system.append(option);}
      function scale(selected=''){
        const labels=gradeScales[fields.system.value]||quartiles;
        fields.quartile.replaceChildren(...labels.map(label=>{const option=node('option',label);option.value=label;return option;}));
        fields.quartile.value=labels.includes(selected)?selected:'';
      }
      fields.system.value=draft.system??value.system??'JCR';
      scale(draft.quartile??value.quartile??value.grade);
      fields.system.addEventListener('change',()=>scale(fields.quartile.value));
      for(const key of ['year','category','source'])fields[key].value=draft[key]??value[key]??'';
      row.dataset.original=JSON.stringify(value);row.append(button('移除',null,()=>{row.remove();dirty();}));$('ranking-rows').append(row);return row;
    }
    function sortBy(key,dir) {state.sort=key||'modified';state.order=dir||'desc';state.offset=0;sort.value=state.sort;order.textContent=state.order==='asc'?'升序 ↑':'降序 ↓';void loadList();}
    function applyLayoutVisibility() {
      const wide=Boolean(table&&wideTable);
      document.querySelector('.workspace').classList.toggle('catalog-table-view',wide);
      $('catalog-table').hidden=!wide;$('paper-list').hidden=wide;
      const label=wide?'收起表格':'展开表格';
      expand.textContent=label;expand.setAttribute('aria-label',label);expand.title=label;expand.setAttribute('aria-expanded',String(wide));
      window.PaperIcons?.decorate(expand,wide?'minimize-2':'maximize-2');
    }
    function setCatalogLayout(mode) {
      wideTable=mode==='table';
      if(table)setTable(true);else applyLayoutVisibility();
    }
    function searchShortcutHint(platform) {
      return /Mac|iPhone|iPad|iPod/i.test(platform||'')?'⌘ K':'Ctrl K';
    }
    function setTable(value) {
      if(!value)lastTitleClick=null;
      if(value&&!table){readingId=state.active?.id;railFiltersOpen=railFilters.open;}
      table=Boolean(value);railFilterToggle.hidden=false;
      applyLayoutVisibility();
      tableChanged?.(table);document.querySelector('.workspace').classList.toggle('catalog-expanded',table);render();header();
    }
    const canEnterDoi=item=>item&&!item.archived&&!item.DOI&&(isPaper(item)||item.resource_kind==='dataset');
    const doiEligible=item=>canEnterDoi(item)&&item.doi_status!=='not-applicable'&&['article-journal','paper-conference','preprint','dataset'].includes(typeOf(item));
    const doiAttempts=new Map();
    const doiKey=item=>JSON.stringify([item.id,item.modified,item.revision]);
    let doiBusy=false;
    const doiDialog=node('dialog',undefined,'paper-tag-editor');doiDialog.id='catalog-doi-dialog';
    const doiHeading=node('header'),doiTitle=node('h2','DOI / 预印本 / 资料来源');doiTitle.id='catalog-doi-title';doiDialog.setAttribute('aria-labelledby',doiTitle.id);
    const closeDoi=button('关闭',null,()=>doiDialog.close());doiHeading.append(doiTitle,closeDoi);
    const doiIdentity=node('p',undefined,'catalog-doi-identity'),doiAuthors=node('p',undefined,'small muted');
    const doiForm=node('form'),doiLabel=node('label','DOI 或 arXiv 预印本链接 / 编号','field'),doiInput=node('input');
    doiInput.id='catalog-doi-input';doiInput.required=true;doiInput.maxLength=2048;doiInput.spellcheck=false;doiInput.autocapitalize='off';doiInput.placeholder='10.… 或 https://arxiv.org/abs/2601.01234';doiLabel.append(doiInput);
    const doiSubmit=node('button','核对并保存','button primary');doiSubmit.type='submit';
    const doiStatus=node('p',undefined,'small');doiStatus.id='catalog-doi-status';doiStatus.setAttribute('role','status');
    const editSource=button('编辑资料来源',null,async()=>{
      const item=doiItem;if(!isPaper(item)||verifyingDoi)return;
      doiDialog.close();if(await edit(item))$('edit-url').focus();
    });
    const markNoDoi=button('标记无 DOI',null,async()=>{
      const item=doiItem;if(!isPaper(item)||verifyingDoi)return;
      verifyingDoi=true;markNoDoi.disabled=editSource.disabled=doiInput.disabled=doiSubmit.disabled=closeDoi.disabled=true;
      try{
        const status=item.doi_status==='not-applicable'?'':'not-applicable';
        const saved=await api('update',{id:item.id,...(item.modified?{expected_modified:item.modified}:{}),metadata:{doi_status:status}});
        for(const entry of [state.active,...state.items])if(entry?.id===item.id){entry.doi_status=saved.doi_status;entry.modified=saved.modified;}
        doiDialog.close();toast(status?'已标记无 DOI':'已清除无 DOI 标记');
        try{await loadList();}catch(error){toast(`标记已保存，文献列表刷新失败：${error.message}`,true);}
      }catch(error){doiStatus.textContent=error.code==='STATE_CONFLICT'?'条目资料已更新，请刷新列表后重试。':error.message;}
      finally{verifyingDoi=false;markNoDoi.disabled=editSource.disabled=doiInput.disabled=doiSubmit.disabled=closeDoi.disabled=false;render();header();}
    });
    const doiActions=node('div',undefined,'catalog-doi-actions');doiActions.append(markNoDoi,editSource);
    doiForm.append(doiLabel,doiSubmit,doiStatus);doiDialog.append(doiHeading,doiIdentity,doiAuthors,doiForm,doiActions);document.body.append(doiDialog);
    let doiItem=null,verifyingDoi=false;
    doiDialog.addEventListener('cancel',event=>{if(verifyingDoi)event.preventDefault();});
    function enterDoi(item){
      if(!canEnterDoi(item)||verifyingDoi)return;
      doiItem=item;doiInput.value='';doiStatus.textContent='核对后补充缺失资料；arXiv 原始输入与解析版本分开记录，不覆盖已有来源。';
      doiIdentity.textContent=item.title;doiAuthors.textContent=(item.author||[]).map(name).join(' · ')||'当前条目缺少作者';
      doiActions.hidden=!isPaper(item);markNoDoi.textContent=item.doi_status==='not-applicable'?'清除无 DOI 标记':'标记无 DOI';
      showInlineDialogCard(doiDialog,'rel');doiInput.focus();
    }
    async function showSavedDoi(item,doi){
      for(const entry of [state.active,...state.items])if(entry?.id===item.id&&!entry.DOI){entry.DOI=doi;delete entry.doi_status;}
      await loadList();
    }
    doiForm.addEventListener('submit',async event=>{
      event.preventDefault();
      const item=doiItem,identifier=doiInput.value.trim();
      if(!item||!identifier||verifyingDoi)return;
      verifyingDoi=true;markNoDoi.disabled=editSource.disabled=doiInput.disabled=doiSubmit.disabled=closeDoi.disabled=true;doiStatus.textContent='正在核对登记标题和作者…';
      try{
        const result=await api('catalog_doi_lookup',{id:item.id,kind:item.resource_kind,identifier});
        if(result.status==='mismatch'){
          const fields=[!result.titleMatches?'标题':'',!result.authorsMatch?'作者':''].filter(Boolean).join('和');
          doiStatus.textContent=`登记${fields}与库内资料不一致。\n登记标题：${result.registered.title}\n登记作者：${result.registered.author.map(name).join(' · ')}`;
          return;
        }
        if(result.status!=='saved'||!result.DOI&&!result.arxiv)throw Error('未能确认此 DOI 或预印本，请核对后重试。');
        if(result.arxiv){
          for(const entry of [state.active,...state.items])if(entry?.id===item.id){
            for(const [key,value] of Object.entries(result.metadata||{})){
              if(key==='arxiv_sources'&&Array.isArray(value)){
                if(entry[key]===undefined)entry[key]=structuredClone(value);
                else if(Array.isArray(entry[key]))for(const source of value)if(!entry[key].some(saved=>saved?.requested_id===source.requested_id&&saved?.resolved_id===source.resolved_id))entry[key].push(structuredClone(source));
              }else if(['tags','publication_versions'].includes(key)||entry[key]===undefined||entry[key]===null||entry[key]===''||Array.isArray(entry[key])&&!entry[key].length)entry[key]=structuredClone(value);
            }
          }
        }else for(const entry of [state.active,...state.items])if(entry?.id===item.id&&!entry.DOI){entry.DOI=result.DOI;delete entry.doi_status;}
        doiDialog.close();
        const versionNote=result.arxiv&&!/v\d+$/.test(result.arxiv)?`（未指定版本；本次解析 ${result.resolved_arxiv||result.arxiv}）`:'';
        toast(result.arxiv?`已保存 arXiv 来源：${result.arxiv}${versionNote}${result.preserved_arxiv?`；原有标识 ${result.preserved_arxiv} 保持不变`:''}${result.publication_warning?` · ${result.publication_warning}`:''}`:`已核对并保存 DOI：${result.DOI}`);
        try{await loadList();}catch(error){toast(`资料已保存，但文献列表刷新失败：${error.message}`,true);}
      }catch(error){doiStatus.textContent=error.code==='STATE_CONFLICT'?'核对期间条目资料已更新。请刷新文献列表后重新核对。':error.message;}
      finally{verifyingDoi=false;markNoDoi.disabled=editSource.disabled=doiInput.disabled=doiSubmit.disabled=closeDoi.disabled=false;render();header();}
    });
    async function findDoi(item,manual=false){
      if(doiBusy||!doiEligible(item))return;
      const key=doiKey(item);
      doiBusy=true;doiAttempts.set(key,'查找中…');render();
      try{
        const result=await api('catalog_doi_lookup',{id:item.id,kind:item.resource_kind,manual});
        if(result.status==='saved'&&result.DOI)await showSavedDoi(item,result.DOI);
        else doiAttempts.set(key,({'needs-source':'查找 DOI','not-found':'未找到 · 重试',ambiguous:'多个结果 · 重试',unverified:'待核对 · 重试',skipped:'查找 DOI'})[result.status]||'查找 DOI');
      }catch(error){doiAttempts.set(key,'查找失败 · 重试');if(manual)toast(error.message,true);}
      finally{
        doiBusy=false;
        while(doiAttempts.size>256)doiAttempts.delete(doiAttempts.keys().next().value);
        render();header();
      }
    }
    const hasClass=(el,cls)=>Boolean(el&&(el.classList?.contains?.(cls)||(typeof el.className==='string'&&el.className.split(/\s+/).includes(cls))));
    const clickDomElement=el=>{if(!el)return;if(typeof el.click==='function')el.click();else if(typeof el.dispatch==='function')void el.dispatch('click');};
    function triggerControl(id){clickDomElement($(id));}
    const setTimer=(fn,ms)=>{const st=window.setTimeout||globalThis.setTimeout;return st?{timer:st(fn,ms)}:(queueMicrotask(fn),{micro:true});};
    const clearTimerHandle=h=>{if(!h||h.micro)return;(window.clearTimeout||globalThis.clearTimeout)?.(h.timer);};
    function persistObject(key,patchValue){
      if(!persistence)return Promise.resolve(null);
      if(typeof persistence.patch==='function')return Promise.resolve(persistence.patch(key,patchValue));
      if(typeof persistence.get==='function'&&typeof persistence.put==='function')return Promise.resolve(persistence.get(key)).then(cur=>persistence.put(key,{...(cur||{}),...patchValue}));
      return Promise.resolve(null);
    }
    const scheduleScroll=el=>el?.scrollIntoView?.({block:'start',behavior:'smooth'});

    // Column configuration and single non-modal manager panel.
    const columnKeySet=new Set(allColumnKeys);
    let columnOrder=[...allColumnKeys],hiddenColumnSet=new Set(),activeColumnPreset='默认完整',customColumnPresets={},columnConfigRevision=0;
    const visibleColumnKeys=()=>columnOrder.filter(key=>key==='title'||!hiddenColumnSet.has(key));
    function normalizeVisibleKeys(keys){
      const seen=new Set(),out=[];
      for(const key of keys||[])if(columnKeySet.has(key)&&!seen.has(key)){seen.add(key);out.push(key);}
      if(!seen.has('title'))out.unshift('title');
      return out;
    }
    async function commitColumnConfig(presetName,{prev,persist=true}={}){
      const snapshot=prev||{order:[...columnOrder],hidden:[...hiddenColumnSet],preset:activeColumnPreset};
      activeColumnPreset=presetName;
      renderColumnManager();render();
      if(!persist)return true;
      try{
        await persistObject('preferences',{'catalog-column-config':{columns:visibleColumnKeys()},'catalog-active-preset':activeColumnPreset});
        return true;
      }catch(error){
        columnOrder=[...snapshot.order];hiddenColumnSet=new Set(snapshot.hidden);activeColumnPreset=snapshot.preset;
        renderColumnManager();render();
        toast(`列配置保存失败，已恢复原布局：${error.message}`,true);
        return false;
      }
    }
    async function applyVisibleKeys(keys,presetName,opts={}){
      const prev={order:[...columnOrder],hidden:[...hiddenColumnSet],preset:activeColumnPreset};
      const visible=normalizeVisibleKeys(keys),visibleSet=new Set(visible);
      columnOrder=[...visible,...allColumnKeys.filter(key=>!visibleSet.has(key))];
      hiddenColumnSet=new Set(allColumnKeys.filter(key=>!visibleSet.has(key)));
      columnConfigRevision++;
      return commitColumnConfig(presetName,{prev,persist:opts.persist!==false});
    }
    async function applyColumnPreset(name){
      const list=BUILTIN_COLUMN_PRESETS[name]?.slice()||(Array.isArray(customColumnPresets[name]?.columns)?customColumnPresets[name].columns.slice():null);
      if(!list)return false;
      return applyVisibleKeys(list,name,{persist:true});
    }
    async function saveCustomColumnPreset(name){
      const clean=String(name||'').trim();
      if(!clean){toast('请先输入预设名称。',true);return false;}
      const prevCustom={...customColumnPresets},prevPreset=activeColumnPreset;
      customColumnPresets={...customColumnPresets,[clean]:{columns:visibleColumnKeys()}};
      const ok=await commitColumnConfig(clean,{prev:{order:[...columnOrder],hidden:[...hiddenColumnSet],preset:prevPreset},persist:false});
      if(!ok){customColumnPresets=prevCustom;return false;}
      try{
        await persistObject('preferences',{'catalog-column-presets':customColumnPresets,'catalog-active-preset':clean,'catalog-column-config':{columns:visibleColumnKeys()}});
        renderColumnManager();return true;
      }catch(error){
        customColumnPresets=prevCustom;activeColumnPreset=prevPreset;renderColumnManager();render();
        toast(`预设未保存：${error.message}`,true);return false;
      }
    }
    const columnManager=node('details',undefined,'catalog-column-manager');columnManager.id='catalog-column-manager';
    const columnSummary=node('summary','列设置','button subtle');columnSummary.title='列预设、显隐与排序';columnSummary.setAttribute('aria-label','列设置');columnSummary.setAttribute('aria-expanded','false');
    columnManager.append(columnSummary);selectedActions.append(columnManager);
    const columnPanel=node('div',undefined,'catalog-column-manager-panel');columnPanel.id='catalog-column-manager-panel';columnPanel.hidden=true;document.body.append(columnPanel);
    function positionColumnPanel(){
      const r=columnSummary.getBoundingClientRect?.()||{left:8,bottom:36,right:80};
      const vw=window.innerWidth||1024,vh=window.innerHeight||800;
      const width=Math.min(320,vw-16),left=Math.max(8,Math.min(r.left,vw-width-8));
      columnPanel.style.left=`${left}px`;columnPanel.style.top=`${Math.max(8,Math.min(r.bottom+4,vh-120))}px`;
    }
    function syncColumnPanel(){
      if(typeof document==='undefined'||!document.createElement)return;
      columnPanel.hidden=!columnManager.open;columnSummary.setAttribute('aria-expanded',String(Boolean(columnManager.open)));
      if(columnManager.open){positionColumnPanel();renderColumnManager();}
    }
    columnManager.addEventListener('toggle',syncColumnPanel);
    function moveColumnKey(key,delta){
      const index=columnOrder.indexOf(key),target=index+delta;if(index<0||target<0||target>=columnOrder.length)return;
      const next=columnOrder.slice(),[moved]=next.splice(index,1);next.splice(target,0,moved);columnOrder=next;
      columnConfigRevision++;void commitColumnConfig('自定义');
    }
    function renderColumnManager(){
      if(typeof document==='undefined'||!document.createElement)return;
      const presetOptions=[...Object.keys(BUILTIN_COLUMN_PRESETS),...Object.keys(customColumnPresets).filter(key=>!BUILTIN_COLUMN_PRESETS[key])];
      if(activeColumnPreset&&!presetOptions.includes(activeColumnPreset))presetOptions.push(activeColumnPreset);
      const presetSelect=node('select');presetSelect.id='catalog-column-preset';presetSelect.setAttribute('aria-label','列预设');
      for(const name of presetOptions){const o=node('option',name);o.value=name;presetSelect.append(o);}presetSelect.value=activeColumnPreset;
      presetSelect.addEventListener('change',()=>{if(presetSelect.value&&presetSelect.value!=='自定义')void applyColumnPreset(presetSelect.value);});
      const presetLabel=node('label','列预设','field catalog-preset-label');presetLabel.append(presetSelect);
      const rowsBox=node('div',undefined,'catalog-column-rows');
      columnOrder.forEach((key,index)=>{
        const def=columnDefs.find(d=>d.key===key);if(!def)return;
        const row=node('div',undefined,'catalog-column-row');
        const label=node('label',undefined,'catalog-column-check'),cb=node('input');cb.type='checkbox';cb.checked=key==='title'||!hiddenColumnSet.has(key);cb.disabled=key==='title';
        if(key==='title')label.title='标题列始终显示';cb.addEventListener('change',()=>{if(key==='title'){cb.checked=true;return;}const prev={order:[...columnOrder],hidden:[...hiddenColumnSet],preset:activeColumnPreset};if(cb.checked)hiddenColumnSet.delete(key);else hiddenColumnSet.add(key);columnConfigRevision++;void commitColumnConfig('自定义',{prev});});
        label.append(cb,node('span',def.label));row.append(label);
        const controlsBox=node('span',undefined,'catalog-column-move');
        const up=button('↑',null,()=>moveColumnKey(key,-1),'button subtle catalog-column-move-up');up.disabled=index===0;up.title=`上移 ${def.label}`;up.setAttribute('aria-label',`上移 ${def.label}`);
        const down=button('↓',null,()=>moveColumnKey(key,1),'button subtle catalog-column-move-down');down.disabled=index===columnOrder.length-1;down.title=`下移 ${def.label}`;down.setAttribute('aria-label',`下移 ${def.label}`);
        controlsBox.append(up,down);row.append(controlsBox);rowsBox.append(row);
      });
      const nameInput=node('input');nameInput.id='catalog-column-preset-name';nameInput.placeholder='新预设名称';nameInput.setAttribute('aria-label','新预设名称');nameInput.maxLength=60;
      const saveBtn=button('另存为当前预设','catalog-column-preset-save',()=>void saveCustomColumnPreset(nameInput.value),'button subtle');
      nameInput.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();void saveCustomColumnPreset(nameInput.value);}});
      const saveRow=node('div',undefined,'catalog-preset-save-row');saveRow.append(nameInput,saveBtn);
      const footerRow=node('div',undefined,'catalog-preset-footer');
      footerRow.append(button('恢复默认完整',null,()=>void applyColumnPreset('默认完整'),'button subtle'),button('关闭',null,()=>{columnManager.open=false;syncColumnPanel();},'button subtle'));
      columnPanel.replaceChildren(node('strong','列设置','catalog-column-manager-title'),presetLabel,rowsBox,saveRow,footerRow);
    }
    renderColumnManager();
    function openColumnManager(){columnManager.open=true;syncColumnPanel();}
    if(persistence?.get){
      Promise.resolve().then(()=>persistence.get('preferences')).then(saved=>{
        if(!saved||columnConfigRevision)return;
        if(saved['catalog-column-presets']&&typeof saved['catalog-column-presets']==='object')customColumnPresets={...saved['catalog-column-presets']};
        const savedConfig=Array.isArray(saved['catalog-column-config']?.columns)?saved['catalog-column-config'].columns:null;
        const savedName=typeof saved['catalog-active-preset']==='string'?saved['catalog-active-preset']:'';
        if(savedConfig?.length)void applyVisibleKeys(savedConfig,savedName||'默认完整',{persist:false});
        else if(savedName&&(BUILTIN_COLUMN_PRESETS[savedName]||customColumnPresets[savedName]))void applyColumnPresetFromCache(savedName);
      }).catch(()=>{});
    }
    async function applyColumnPresetFromCache(name){
      const list=BUILTIN_COLUMN_PRESETS[name]||(customColumnPresets[name]?.columns||null);
      if(list)await applyVisibleKeys(list,name,{persist:false});
    }

    // Unified non-modal inspector shell built inside the existing metadata form.
    const headerCellText=(item,key)=>{
      const dates=item.publication_dates||{},kind=typeOf(item);
      const venue=item.resource_kind==='dataset'?item.publisher:(kind==='paper-conference'&&item['event-title'])||item['container-title']||(kind==='preprint'&&item.archive);
      return {title:item.title,author:(item.author||[]).map(name).join(' · '),year:item.issued?.['date-parts']?.[0]?.[0],journal:venue,ranking:ranking(item),citekey:item.citekey,doi:item.DOI||(item.doi_status==='not-applicable'?'无 DOI':null),institution:institutions(item).join('；'),published:dates.published||dates.online||dates.print,received:dates.received,accepted:dates.accepted,kind:typeLabel(item),storage:fileType(item)}[key];
    };
    let inspectorHeaderMode='title',citationFormat='apa';
    const inspectorHeader=node('div',undefined,'inspector-header');inspectorHeader.id='inspector-header';
    const modeRow=node('div',undefined,'inspector-mode-row'),modeSeg=node('div',undefined,'inspector-segment');modeSeg.setAttribute('role','group');modeSeg.setAttribute('aria-label','头部显示模式');
    const modeButtons={};
    for(const [mode,label] of [['title','题名'],['title-author-year','题名+作者年'],['citation','引用预览']]){
      const b=button(label,`inspector-mode-${mode}`,()=>setInspectorHeaderMode(mode),'inspector-mode-button');b.dataset.headerMode=mode;modeButtons[mode]=b;modeSeg.append(b);
    }
    modeRow.append(modeSeg);inspectorHeader.append(modeRow);
    const headerTextBox=node('div',undefined,'inspector-header-text'),headerPrimary=node('div',undefined,'inspector-header-title'),headerSecondary=node('div',undefined,'inspector-header-sub small muted');
    headerPrimary.id='inspector-header-title';headerSecondary.id='inspector-header-sub';headerTextBox.append(headerPrimary,headerSecondary);
    const citationBox=node('div',undefined,'inspector-citation-box');citationBox.hidden=true;
    const citeFormatSelect=node('select');citeFormatSelect.id='inspector-cite-format';citeFormatSelect.setAttribute('aria-label','引用预览格式');
    for(const [v,l] of [['apa','APA 7（CSL）'],['biblatex','BibLaTeX']]){const o=node('option',l);o.value=v;citeFormatSelect.append(o);}
    citeFormatSelect.value=citationFormat;
    citeFormatSelect.addEventListener('change',()=>{citationFormat=citeFormatSelect.value==='biblatex'?'biblatex':'apa';scheduleCitationPreview({immediate:true});});
    const citationTools=node('div',undefined,'inspector-citation-tools');citationTools.append(citeFormatSelect,button('刷新',null,()=>scheduleCitationPreview({immediate:true}),'button subtle inspector-cite-refresh'));
    const citationTextEl=node('p',undefined,'inspector-citation-text');citationTextEl.id='inspector-citation-text';citationTextEl.setAttribute('role','status');
    const citationNoteEl=node('p',undefined,'small muted inspector-citation-warnings');citationNoteEl.id='inspector-citation-warnings';
    citationBox.append(citationTools,citationTextEl,citationNoteEl);
    const quickRow=node('div',undefined,'inspector-quick-row');
    const inspectorOpenBtn=button('阅读','inspector-open-pdf',()=>{const item=currentEditorSourceItem();if(item)openCatalogItem(item);},'button subtle');
    const copyCitationBtn=button('复制引用','inspector-copy-citation',()=>void copyInspectorCitation(),'button subtle');
    const exportBibBtn=button('导出 BibTeX','inspector-export-bib',()=>void exportInspectorBibtex(),'button subtle');
    const doiLinkEl=node('a','DOI 链接 ↗','button subtle inspector-doi-link');doiLinkEl.id='inspector-doi-link';doiLinkEl.target='_blank';doiLinkEl.rel='noopener noreferrer';doiLinkEl.hidden=true;doiLinkEl.addEventListener('click',event=>event.stopPropagation?.());
    quickRow.append(inspectorOpenBtn,copyCitationBtn,exportBibBtn,doiLinkEl);
    inspectorHeader.append(headerTextBox,citationBox,quickRow);

    const sections={};
    for(const [key,label] of [['bib','题录'],['org','组织'],['files','附件与数据'],['rel','关联与出处']]){
      const details=node('details',undefined,`inspector-section inspector-section-${key}`);details.id=`inspector-section-${key}`;details.dataset.section=key;details.open=true;
      const summary=node('summary',label),body=node('div',undefined,'inspector-section-body');details.append(summary,body);
      const entry={details,summary,body,label};sections[key]=entry;
    }
    const anchorBar=node('nav',undefined,'inspector-anchor-bar');anchorBar.setAttribute('aria-label','检查器分区跳转');
    for(const key of ['bib','org','files','rel'])anchorBar.append(button(sections[key].label,null,()=>{const s=sections[key].details;s.open=true;scheduleScroll(s);},'button subtle inspector-anchor-button'));

    const bibGrid=node('div',undefined,'inspector-bib-grid');
    const labelTitle=$('edit-title').closest('label'),labelAuthors=$('edit-authors').closest('label'),labelYear=$('edit-year').closest('label'),labelCitekey=$('edit-citekey').closest('label'),labelTags=$('edit-tags').closest('label');
    labelTitle?.classList?.add?.('full-width');labelAuthors?.classList?.add?.('full-width');
    for(const label of [labelTitle,labelAuthors,labelYear,typeField,labelCitekey,$('edit-journal').closest('label'),$('edit-doi').closest('label'),doiStateLabel,$('edit-published').closest('label')])if(label)bibGrid.append(label);
    const optionalOrder=[['volume','edit-volume'],['issue','edit-issue'],['page','edit-page'],['publisher','edit-publisher'],['url','edit-url'],['online','edit-online'],['print','edit-print'],['received','edit-received'],['accepted','edit-accepted']];
    const optionalLabels=optionalOrder.map(([key,id])=>({key,label:$(id).closest('label')})).filter(entry=>entry.label);
    const moreFieldsDetails=node('details',undefined,'inspector-more-fields');moreFieldsDetails.open=false;moreFieldsDetails.id='inspector-more-fields';
    moreFieldsDetails.append(node('summary','更多字段（卷期页 / 出版方 / 网址与收稿日期）'));
    const moreGrid=node('div',undefined,'inspector-more-grid');moreFieldsDetails.append(moreGrid);
    function groupOptionalBibFields(){
      for(const {key,label} of optionalLabels){const hasValue=Boolean(String($(`edit-${key}`)?.value||'').trim());(hasValue?bibGrid:moreGrid).append(label);}
    }
    sections.bib.body.append(bibGrid,moreFieldsDetails);
    if(affiliationLabel){affiliationLabel.classList?.add?.('full-width');sections.bib.body.append(affiliationLabel);}
    sections.bib.body.append(ranks,versionInfo);
    oldForm.querySelectorAll('div').forEach(div=>{if((hasClass(div,'field-row')||hasClass(div,'metadata-extra'))&&!div.children.length)div.remove();});

    const orgNote=node('p','三套标签各归其位，互不影响。','small muted inspector-org-note');
    const bibTagGroup=node('div',undefined,'inspector-tag-group');bibTagGroup.id='inspector-group-biblio-tags';bibTagGroup.append(node('strong','书目关键词（题录自带 / 通用）','inspector-tag-title'));if(labelTags)bibTagGroup.append(labelTags);
    const manualTagGroup=node('div',undefined,'inspector-tag-group');manualTagGroup.id='inspector-group-manual-tags';
    const manualChips=node('div',undefined,'inspector-chip-list');
    const manageTagsBtn=button('管理我的整理标签','inspector-manage-tags',()=>{const item=currentEditorSourceItem();if(isPaper(item)&&!item.archived)void organization?.()?.edit(item);},'button subtle');
    manageTagsBtn.setAttribute('aria-haspopup','dialog');
    const hiddenTagsDetails=node('details',undefined,'inspector-hidden-source'),hiddenTagsBody=node('div',undefined,'inspector-hidden-body');hiddenTagsDetails.append(node('summary','隐藏来源标签说明'),hiddenTagsBody);
    manualTagGroup.append(node('strong','我的整理标签（manual_tags）','inspector-tag-title'),manualChips,manageTagsBtn,hiddenTagsDetails);
    const annotationTagGroup=node('div',undefined,'inspector-tag-group');annotationTagGroup.id='inspector-group-annotation-tags';
    const annotationTagsBox=node('div',undefined,'inspector-annotation-tags');annotationTagGroup.append(node('strong','批注标签（聚合 · 只读）','inspector-tag-title'),annotationTagsBox);
    const projectGroup=node('div',undefined,'inspector-project-group');projectGroup.id='inspector-group-projects';
    const membershipChips=node('div',undefined,'inspector-chip-list');
    const projectSelect=node('select');projectSelect.id='inspector-project-select';projectSelect.setAttribute('aria-label','选择阅读项目');
    const projectSelectRow=node('div',undefined,'inspector-project-row');projectSelectRow.append(projectSelect,button('刷新',null,()=>{void loadProjectOptions(true).catch(()=>{});void loadMemberships().catch(()=>{});},'button subtle inspector-project-refresh'));
    const projectBtnRow=node('div',undefined,'inspector-action-row');
    projectBtnRow.append(
      button('加入项目','inspector-project-add',()=>void projectMembershipAction('add'),'button subtle'),
      button('移动到项目','inspector-project-move',()=>void projectMembershipAction('move'),'button subtle'),
      button('从项目移出','inspector-project-remove',()=>void projectMembershipAction('remove'),'button subtle'),
    );
    const projectStatusEl=node('p',undefined,'small inspector-project-status');projectStatusEl.id='inspector-project-status';projectStatusEl.setAttribute('role','status');
    const projectUndoBtn=button('撤销','inspector-project-undo',()=>void runProjectUndo(),'button subtle');projectUndoBtn.hidden=true;
    const projectStatusRow=node('div',undefined,'inspector-project-status-row');projectStatusRow.append(projectStatusEl,projectUndoBtn);
    projectGroup.append(node('strong','所属阅读项目（Move To / Copy To）','inspector-tag-title'),membershipChips,projectSelectRow,projectBtnRow,projectStatusRow);
    sections.org.body.append(orgNote,bibTagGroup,manualTagGroup,annotationTagGroup,projectGroup);

    const fileSummaryBox=node('div',undefined,'inspector-file-summary');fileSummaryBox.id='inspector-file-summary';
    const filesBtnRow=node('div',undefined,'inspector-action-row');
    const attachProxy=button('附件 / 补充材料','inspector-attach-open',()=>triggerControl('attach-open'),'button subtle');
    const datasetsProxy=button('关联数据集','inspector-open-datasets',()=>triggerControl('paper-datasets'),'button subtle');
    const enrichProxy=button('补全资料','inspector-enrich-btn',()=>triggerControl('metadata-enrich'),'button subtle');
    filesBtnRow.append(attachProxy,datasetsProxy,enrichProxy);
    sections.files.body.append(fileSummaryBox,file,filesBtnRow,node('p','以上入口直接复用原面板/抽屉与原有动作。','small muted'),datasetInfo);

    const relBtnRow=node('div',undefined,'inspector-action-row');
    const relRankBtn=button('查出处评级','inspector-venue-rank-btn',()=>{sections.rel.details.open=true;triggerControl('catalog-venue-rank');},'button subtle');
    const relDoiBtn=button('核对 / 补录 DOI','inspector-doi-card-btn',()=>{sections.rel.details.open=true;const item=currentEditorSourceItem();if(item)enterDoi(item);},'button subtle');
    const relBoardOpen=button('本文画板',null,()=>triggerControl('paper-board-open'),'button subtle'),relBoardNew=button('新建画板',null,()=>triggerControl('paper-board-new'),'button subtle');
    relBtnRow.append(relRankBtn,relDoiBtn,relBoardOpen,relBoardNew);
    const relCardsHost=node('div',undefined,'inspector-inline-cards');
    rankDialog.classList.add('inspector-inline-card');doiDialog.classList.add('inspector-inline-card');
    relCardsHost.append(rankDialog,doiDialog);
    const relatedHead=node('div',undefined,'inspector-related-head');
    const relatedLoadBtn=button('查看关联','inspector-related-load',()=>void toggleRelatedList(),'button subtle');
    relatedHead.append(relatedLoadBtn,node('span','相关文献（只读，不扫描源码）','small muted'));
    const relatedListEl=node('ul',undefined,'inspector-related-list');relatedListEl.id='inspector-related-list';
    const relatedStatusEl=node('p',undefined,'small inspector-related-status');relatedStatusEl.id='inspector-related-status';relatedStatusEl.setAttribute('role','status');
    const relatedMoreBtn=button('更多','inspector-related-more',()=>void loadRelatedPage(false),'button subtle');relatedMoreBtn.hidden=true;
    sections.rel.body.append(relBtnRow,relCardsHost,relatedHead,relatedListEl,relatedStatusEl,relatedMoreBtn);

    const sectionsWrap=node('div',undefined,'inspector-sections');sectionsWrap.append(sections.bib.details,sections.org.details,sections.files.details,sections.rel.details);
    oldForm.prepend(inspectorHeader,anchorBar);oldForm.append(sectionsWrap);
    const submitButton=[...oldForm.querySelectorAll('button')].find(b=>b.type==='submit');
    let bottomBar=null;
    if(submitButton){let p=submitButton.parentNode;while(p&&p!==oldForm){if(hasClass(p,'dialog-actions')){bottomBar=p;break;}p=p.parentNode;}}
    if(!bottomBar&&submitButton){bottomBar=node('div',undefined,'dialog-actions inspector-dialog-actions');bottomBar.append(submitButton);}
    if(bottomBar){oldForm.append($('metadata-error'),bottomBar);}else oldForm.append($('metadata-error'));
    groupOptionalBibFields();

    const chipNode=value=>node('span',String(value),'inspector-chip');
    function currentEditorSourceItem(){
      if(!editing?.id)return editing||selectedItem()||null;
      return state.items.find(entry=>entry.id===editing.id)||editing;
    }
    function updateDoiLink(){
      const raw=String($('edit-doi')?.value||editing?.DOI||'').trim().replace(/^https?:\/\/doi\.org\//i,'');
      if(!raw){doiLinkEl.hidden=true;doiLinkEl.removeAttribute('href');return;}
      doiLinkEl.href='https://doi.org/'+raw.split('/').map(part=>encodeURIComponent(part)).join('/');
      doiLinkEl.hidden=false;doiLinkEl.title=raw;
    }
    function syncInspectorHeader(){
      for(const [mode,b] of Object.entries(modeButtons))b.setAttribute('aria-pressed',String(mode===inspectorHeaderMode));
      const citationMode=inspectorHeaderMode==='citation';
      citationBox.hidden=!citationMode;headerTextBox.hidden=citationMode;
      if(!citationMode){
        const title=$('edit-title')?.value||editing?.title||'（未命名草稿）';headerPrimary.textContent=title;
        const authorsText=String($('edit-authors')?.value||'').split(/[\n;；]/).map(v=>v.trim()).filter(Boolean).slice(0,3).join(' · ');
        const yearValue=$('edit-year')?.value||'';
        headerSecondary.textContent=[authorsText||'作者未填',yearValue||'年份未填'].join(' · ');
        headerSecondary.hidden=inspectorHeaderMode!=='title-author-year';
      }
      const sourceItem=currentEditorSourceItem();
      inspectorOpenBtn.disabled=!sourceItem?.id||Boolean(sourceItem?.archived);
      inspectorOpenBtn.textContent=sourceItem?.pdf?'打开 PDF / 阅读':'阅读';
      copyCitationBtn.disabled=!sourceItem?.id;exportBibBtn.disabled=!sourceItem?.id;
      updateDoiLink();
    }
    function setInspectorHeaderMode(mode,{persist=true}={}){
      if(!['title','title-author-year','citation'].includes(mode))return;
      inspectorHeaderMode=mode;syncInspectorHeader();
      if(mode==='citation')scheduleCitationPreview({immediate:true});
      if(persist)void persistObject('reader:layout',{inspector_header_mode:mode}).catch(()=>{});
    }
    const citationCache=new Map(),citationInflight=new Map();
    let citationTicket=0,citationTimer=null;
    function fetchCitationText(id,format){
      const key=`${id}:${format}`;
      if(citationCache.has(key))return Promise.resolve(citationCache.get(key));
      if(citationInflight.has(key))return citationInflight.get(key);
      const pending=Promise.resolve().then(()=>api('cite',{ids:[id],format,prepare_metadata:false})).then(result=>{
        if(typeof result?.text!=='string')throw new Error('引用服务未返回文本。');
        const entry={text:result.text,warnings:Array.isArray(result.warnings)?result.warnings:[],raw:result};
        citationCache.set(key,entry);
        while(citationCache.size>100)citationCache.delete(citationCache.keys().next().value);
        return entry;
      }).finally(()=>{citationInflight.delete(key);});
      citationInflight.set(key,pending);return pending;
    }
    function invalidateCitationPreview(id){if(!id)return;for(const key of [...citationCache.keys()])if(key.startsWith(`${id}:`))citationCache.delete(key);}
    function scheduleCitationPreview({immediate=false}={}){
      clearTimerHandle(citationTimer);citationTimer=null;const ticket=++citationTicket;
      if(inspectorHeaderMode!=='citation'||!editorVisible)return;
      const id=editing?.id,format=citationFormat;
      if(!id){citationTextEl.textContent='保存文献后可生成引用预览（由 CSL 服务格式化，不手写引用）。';citationNoteEl.textContent='';return;}
      citationTextEl.textContent='加载中…';citationNoteEl.textContent='';
      const run=async()=>{
        try{
          const entry=await fetchCitationText(id,format);
          if(ticket!==citationTicket||!editorVisible||editing?.id!==id||inspectorHeaderMode!=='citation'||citationFormat!==format)return;
          citationTextEl.textContent=entry.text||'（CSL 未返回文本）';
          citationNoteEl.textContent=entry.warnings.length?`题录提示：${entry.warnings.join('；')}`:'';
        }catch(error){
          if(ticket!==citationTicket||!editorVisible||editing?.id!==id||inspectorHeaderMode!=='citation')return;
          citationTextEl.textContent=`引用预览失败：${error.message||error}`;
          citationNoteEl.textContent=/429|too many|频繁/i.test(String(error.message||error))?'请求较密集，请稍后手动点击「刷新」重试。':'';
        }
      };
      if(immediate||citationCache.has(`${id}:${format}`))void run();else citationTimer=setTimer(()=>{citationTimer=null;void run();},180);
    }
    async function writeClipboard(text){
      const nav=typeof navigator!=='undefined'?navigator:window.navigator;
      if(!nav?.clipboard?.writeText)throw new Error('剪贴板不可用');
      await nav.clipboard.writeText(text);
    }
    async function copyInspectorCitation(){
      const item=currentEditorSourceItem();if(!item?.id)return;
      try{
        const entry=await fetchCitationText(item.id,citationFormat);
        try{await writeClipboard(entry.text);toast('已复制');}
        catch{triggerControl(citationFormat==='apa'?'copy-apa':'export-bib');}
      }catch(error){toast(`复制引用失败：${error.message||error}`,true);}
    }
    async function exportInspectorBibtex(){
      const item=currentEditorSourceItem();if(!item?.id)return;
      exportBibBtn.disabled=true;
      try{
        const result=await api('cite',{ids:[item.id],format:'biblatex'});
        const text=result?.text||'';
        let downloaded=false;
        try{
          if(typeof Blob==='function'&&typeof URL.createObjectURL==='function'&&typeof document.createElement==='function'){
            const blob=new Blob([text],{type:result.mime||'application/x-bibtex;charset=utf-8'});
            const url=URL.createObjectURL(blob),a=node('a');a.href=url;a.download=result.filename||'references.bib';a.hidden=true;document.body.append(a);clickDomElement(a);a.remove();URL.revokeObjectURL?.(url);downloaded=true;
          }
        }catch{downloaded=false;}
        if(downloaded){toast('BibLaTeX 已导出');return;}
        try{await writeClipboard(text);toast('BibLaTeX 已复制到剪贴板（当前环境不支持直接下载）');}
        catch{triggerControl('export-bib');}
      }catch(error){toast(`导出 BibTeX 失败：${error.message||error}`,true);}
      finally{syncInspectorHeader();}
    }
    oldForm.addEventListener('input',()=>{if(inspectorHeaderMode!=='citation')syncInspectorHeader();else updateDoiLink();});
    if(persistence?.get){
      Promise.resolve().then(()=>persistence.get('reader:layout')).then(layout=>{
        if(layout?.inspector_header_mode&&['title','title-author-year','citation'].includes(layout.inspector_header_mode))setInspectorHeaderMode(layout.inspector_header_mode,{persist:false});
        if(layout?.inspector_sections&&typeof layout.inspector_sections==='object'){
          for(const [key,val] of Object.entries(layout.inspector_sections))if(sections[key]&&typeof val==='boolean')sections[key].details.open=val;
        }
      }).catch(()=>{});
    }
    for(const key of Object.keys(sections))sections[key].details.addEventListener('toggle',()=>{
      if(persistence)void persistObject('reader:layout',{inspector_sections:Object.fromEntries(Object.entries(sections).map(([k,v])=>[k,v.details.open]))}).catch(()=>{});
    });
    oldForm.addEventListener('keydown',event=>{if(event.key!=='Escape')return;if(rankDialog.open||doiDialog.open){if(doiDialog.open&&verifyingDoi){event.preventDefault();return;}rankDialog.open&&rankDialog.close();doiDialog.open&&doiDialog.close();event.preventDefault();event.stopPropagation?.();}});
    rankDialog.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation?.();rankDialog.close();}});
    doiDialog.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation?.();if(!verifyingDoi)doiDialog.close();}});

    function showInlineDialogCard(card,sectionKey){
      const section=sections[sectionKey];if(section)section.details.open=true;
      card.hidden=false;
      if(typeof card.show==='function'){if(!card.open)card.show();}
      else card.open=true;
      const target=card===doiDialog?doiItem:rankItem;
      ensureInspectorHostVisible(target,section?.details);
      scheduleScroll(card);
    }
    function ensureInspectorHostVisible(item,sectionDetails){
      const hostOpen=Boolean(editorVisible);
      if(hostOpen&&(!item?.id||editing?.id===item.id)){
        if(openMetadataPanel)openMetadataPanel();else if(!$('metadata-dialog').open)$('metadata-dialog').showModal();
        sectionDetails&&scheduleScroll(sectionDetails);return;
      }
      if(item?.id&&!item.archived){
        Promise.resolve(edit(item)).then(opened=>{if(opened&&sectionDetails){sectionDetails.open=true;scheduleScroll(sectionDetails);}});
      }else if(openMetadataPanel)openMetadataPanel();else if(!$('metadata-dialog').open)$('metadata-dialog').showModal();
    }

    // Three tag groups and reading-project membership in the Organization section.
    let projectOptionsCache=[],projectListPromise=null,currentMemberships=[],membershipTicket=0,projectUndoAction=null;
    function chipListInto(container,values,emptyText){
      container.replaceChildren(...(values?.length?values.map(chipNode):[node('span',emptyText,'small muted')]));
    }
    function annotationTagsFor(item){
      if(!item?.id)return null;
      const fromState=state.active?.id===item.id&&Array.isArray(state.annotations)&&state.annotations.length?state.annotations.flatMap(a=>Array.isArray(a.tags)?a.tags:[]):null;
      if(fromState?.length)return [...new Set(fromState.map(v=>typeof v==='string'?v:v?.tag||v?.name).filter(Boolean))];
      if(Array.isArray(item.annotation_tags)&&item.annotation_tags.length)return item.annotation_tags.map(String).filter(Boolean);
      return null;
    }
    function syncOrgPanel(){
      chipListInto(manualChips,editing?.manual_tags||[],'暂无整理标签');
      const hidden=editing?.hidden_source_tags||[];
      hiddenTagsBody.replaceChildren(node('p',hidden.length?'已隐藏以下题录来源标签（只读说明）：':'当前没有隐藏的来源标签。','small muted'));
      if(hidden.length){const hc=node('div',undefined,'inspector-chip-list');hc.append(...hidden.map(chipNode));hiddenTagsBody.append(hc);}
      hiddenTagsBody.append(node('p','隐藏只影响合并展示，不修改题录 tags；底层字段 hidden_source_tags 保持不变。','small muted'));
      const annTags=annotationTagsFor(editing||currentEditorSourceItem());
      annotationTagsBox.replaceChildren(...(annTags?.length?annTags.map(chipNode):[node('p','打开文献后可聚合本篇批注标签','small muted')]));
      chipListInto(membershipChips,currentMemberships.map(p=>p.title||p.id),'尚未读取或无所属阅读项目');
      const target=Boolean(editing?.id);
      for(const b of projectBtnRow.querySelectorAll('button'))b.disabled=!target;
      syncRelPanel();
    }
    projectSelect.addEventListener('focus',()=>{void loadProjectOptions().catch(()=>{});});
    projectSelect.addEventListener('pointerdown',()=>{void loadProjectOptions().catch(()=>{});});
    function renderProjectOptions(){
      const current=projectSelect.value;
      projectSelect.replaceChildren(node('option','选择阅读项目…'));projectSelect.options[0].value='';
      for(const p of projectOptionsCache){const o=node('option',p.title||p.id);o.value=p.id;projectSelect.append(o);}
      projectSelect.value=projectOptionsCache.some(p=>p.id===current)?current:'';
    }
    function loadProjectOptions(force=false){
      if(projectListPromise&&!force)return projectListPromise;
      if(projectOptionsCache.length&&!force){renderProjectOptions();return Promise.resolve(projectOptionsCache);}
      projectListPromise=Promise.resolve().then(()=>api('project_list',{include_archived:false,limit:200,offset:0})).then(result=>{
        projectOptionsCache=(result?.projects||[]).map(p=>({id:p.id,title:p.title||p.id}));
        renderProjectOptions();renderRowMenuProjects();return projectOptionsCache;
      }).catch(error=>{projectStatusEl.textContent=`阅读项目列表读取失败：${error.message||error}`;return [];}).finally(()=>{projectListPromise=null;});
      return projectListPromise;
    }
    function loadMemberships(){
      const id=editing?.id;if(!id)return Promise.resolve([]);
      const ticket=++membershipTicket;
      return Promise.resolve().then(()=>api('project_for_paper',{paper_id:id})).then(result=>{
        if(ticket!==membershipTicket||editing?.id!==id)return currentMemberships;
        currentMemberships=result?.projects||[];syncOrgPanel();return currentMemberships;
      }).catch(error=>{if(ticket===membershipTicket)projectStatusEl.textContent=`项目归属读取失败：${error.message||error}`;return currentMemberships;});
    }
    async function setProjectUndo(label,fn){projectUndoAction=fn;projectUndoBtn.hidden=false;projectStatusEl.textContent=label;}
    async function runProjectUndo(){
      const fn=projectUndoAction;if(!fn)return;projectUndoAction=null;projectUndoBtn.hidden=true;
      try{await fn();projectStatusEl.textContent='已撤销项目归属变更';}catch(error){projectStatusEl.textContent=`撤销失败：${error.message||error}`;toast(error.message||String(error),true);}
      void loadMemberships();renderRowMenuProjects();
    }
    function projectTargetForAction(){
      const item=currentEditorSourceItem();
      if(!item?.id||item.archived||item.resource_kind==='slides'){projectStatusEl.textContent='请先选择已保存的文献。';return null;}
      return item;
    }
    async function applyProjectAction(kind,item,projectId){
      const fresh=(await api('project_for_paper',{paper_id:item.id}).catch(()=>null))?.projects;
      const memberships=Array.isArray(fresh)?fresh:currentMemberships;
      const chosen=projectId||projectSelect.value||memberships[0]?.id||'';
      const title=projectOptionsCache.find(p=>p.id===chosen)?.title||memberships.find(p=>p.id===chosen)?.title||chosen;
      if(!chosen){projectStatusEl.textContent='请先在下拉框中选择目标阅读项目。';return false;}
      try{
        if(kind==='add'){
          const res=await api('project_link',{id:chosen,paper_id:item.id});
          toast(res?.duplicate?`该项目已包含这篇文献`:`已加入阅读项目「${title}」`);
          await setProjectUndo(res?.duplicate?`已存在于「${title}」`:`已加入「${title}」`,async()=>{await api('project_unlink',{id:chosen,paper_id:item.id});});
        }else if(kind==='move'){
          const linkRes=await api('project_link',{id:chosen,paper_id:item.id});
          const removed=[];
          for(const m of memberships)if(m.id!==chosen){await api('project_unlink',{id:m.id,paper_id:item.id});removed.push(m.id);}
          const addedNew=linkRes?.linked===true;
          toast(`已移动到阅读项目「${title}」`);
          await setProjectUndo(`已移动到「${title}」`,async()=>{
            if(addedNew)await api('project_unlink',{id:chosen,paper_id:item.id});
            for(const oldId of removed)await api('project_link',{id:oldId,paper_id:item.id});
          });
        }else{
          const res=await api('project_unlink',{id:chosen,paper_id:item.id});
          toast(res?.unlinked===false?'该项目原本未关联这篇文献':`已从阅读项目「${title}」移出`);
          await setProjectUndo(`已从「${title}」移出`,async()=>{await api('project_link',{id:chosen,paper_id:item.id});});
        }
        void loadMemberships();return true;
      }catch(error){projectStatusEl.textContent=`操作失败：${error.message||error}`;toast(`项目归属操作失败：${error.message||error}`,true);return false;}
    }
    function projectMembershipAction(kind){const item=projectTargetForAction();if(item)return applyProjectAction(kind,item);}

    // Inline attachment and relation section state.
    function syncFilesSection(){
      const item=currentEditorSourceItem();if(!item){fileSummaryBox.textContent='选择条目后显示附件信息。';return;}
      const facts=[];
      if(item.pdf_filename)facts.push(`PDF：${item.pdf_filename}`);else if(item.pdf)facts.push('已关联主 PDF');
      if(Number.isFinite(item.page_count))facts.push(`共 ${item.page_count} 页`);
      if(item.web_clips?.length)facts.push(`网页快照 ${item.web_clips.length} 份`);
      if(item.storage_formats?.length)facts.push(`格式 ${item.storage_formats.join(' / ')}`);
      fileSummaryBox.textContent=facts.length?facts.join(' · '):'主附件：暂无已确认 PDF 文件';
      attachProxy.disabled=!item.id||Boolean(item.archived)||Boolean(attachOriginalDisabled());
      datasetsProxy.disabled=!item.id||Boolean(item.archived)||Boolean($('paper-datasets')?.disabled);
      enrichProxy.disabled=!item.id||Boolean($('metadata-enrich')?.disabled);
      syncRelPanel();
    }
    const attachOriginalDisabled=()=>$('attach-open')?.disabled;
    function syncRelPanel(){
      const item=currentEditorSourceItem();
      relDoiBtn.disabled=!item||!canEnterDoi(item);relDoiBtn.title=relDoiBtn.disabled?'仅无 DOI 的在库条目可直接核对补录；已有 DOI 可在「题录」修改':'在下方内联卡核对 DOI 或预印本链接';
      relBoardOpen.disabled=relBoardNew.disabled=!item?.id||Boolean(item?.archived);
    }
    let relatedTicket=0,relatedOffset=0,relatedItems=[],relatedHasMore=false,relatedForId=null;
    function relatedTypeLabel(kind){return ({paper:'文献',dataset:'数据集',board:'画板',latex:'写作',project:'项目'})[kind]||kind||'关联';}
    async function toggleRelatedList(){
      if(relatedListEl.dataset.expanded==='true'&&relatedForId===editing?.id){relatedListEl.dataset.expanded='false';relatedListEl.hidden=true;relatedMoreBtn.hidden=true;relatedLoadBtn.textContent='查看关联';return;}
      relatedListEl.hidden=false;relatedListEl.dataset.expanded='true';await loadRelatedPage(true);
    }
    async function loadRelatedPage(reset=true){
      const id=editing?.id;if(!id){relatedStatusEl.textContent='保存条目后可查看关联。';return;}
      const ticket=reset?++relatedTicket:relatedTicket;
      const offset=reset?0:relatedOffset;
      if(reset){relatedItems=[];relatedListEl.replaceChildren();relatedListEl.hidden=false;relatedListEl.dataset.expanded='true';}
      relatedStatusEl.textContent='正在读取关联…';relatedLoadBtn.textContent='查看关联';relatedMoreBtn.disabled=true;
      try{
        const result=await api('workspace_related',{kind:'paper',id,group_kind:'paper',offset,limit:10});
        if(ticket!==relatedTicket||editing?.id!==id)return;
        const group=result?.groups?.paper||{items:result?.items||[],has_more:false};
        const seen=new Set(relatedItems.map(entry=>entry.id));
        for(const record of group.items||[])if(record?.id&&!seen.has(record.id)){seen.add(record.id);relatedItems.push(record);}
        relatedOffset=offset+(group.items||[]).length;relatedHasMore=Boolean(group.has_more);relatedForId=id;
        renderRelatedList();
        relatedStatusEl.textContent=relatedItems.length?(relatedHasMore?`已显示 ${relatedItems.length} 条关联文献，可加载更多。`:`共 ${relatedItems.length} 条关联文献。`):'暂无明确关联的文献。';
      }catch(error){if(ticket===relatedTicket)relatedStatusEl.textContent=`关联读取失败：${error.message||error}`;}
      finally{if(ticket===relatedTicket)relatedMoreBtn.disabled=false;}
    }
    function renderRelatedList(){
      relatedListEl.replaceChildren();
      for(const record of relatedItems){
        const li=node('li',undefined,'inspector-related-item');
        const openBtn=button(record.title||record.id,null,()=>{void openPaper(record.id);},'button subtle inspector-related-open');
        li.append(node('span',`[${relatedTypeLabel(record.kind)}]`,'small muted'),openBtn);
        if(record.relation)li.append(node('small',record.relation,'muted'));
        relatedListEl.append(li);
      }
      relatedMoreBtn.hidden=!relatedHasMore;relatedMoreBtn.textContent=relatedHasMore?'更多':'';
    }

    // Inline A / Y / I (N alias) expansions shared by compact list and wide table.
    const inlineExpanded=new Map(),abstractCache=new Map(),abstractTokens=new Map(),abstractFullSet=new Set();
    const tableRowAnchorById=new Map(),tableInlineRows=new Map(),compactHostMap=new Map();
    const inlineKindsFor=id=>{const s=inlineExpanded.get(id);return s?[...s]:[];};
    function toggleInline(idOrItem,kind){
      const key=String(kind||'').toLowerCase(),mapped=key==='n'?'i':key==='y'?'y':key==='i'?'i':'a';
      const id=typeof idOrItem==='object'?idOrItem?.id:idOrItem;if(!id)return false;
      const item=state.items.find(entry=>entry.id===id)||(typeof idOrItem==='object'?idOrItem:null);if(!item)return false;
      let set=inlineExpanded.get(id);if(!set){set=new Set();inlineExpanded.set(id,set);}
      const opening=!set.has(mapped);if(opening)set.add(mapped);else set.delete(mapped);
      if(!set.size)inlineExpanded.delete(id);
      if(opening&&mapped==='a'&&isPaper(item))void loadInlineAbstract(item,false);
      syncTableInlineRows();syncCompactInlineBlocks();
      return opening;
    }
    function abstractSourceLabel(source){
      if(!source)return '';
      if(source.kind==='pdf')return `PDF 第 ${source.page} 页 · 自动提取，待核对`;
      return ({radar:'研究主题已存摘要',catalog:'文献资料已存摘要',doi:'DOI 对应的公开摘要'})[source.kind]||'已存摘要';
    }
    async function loadInlineAbstract(item,force=false){
      const id=item.id,existing=abstractCache.get(id);
      if(!force&&existing&&(existing.status==='ready'||existing.status==='loading'))return;
      const token=(abstractTokens.get(id)||0)+1;abstractTokens.set(id,token);
      abstractCache.set(id,{status:'loading'});refreshOpenInlineHosts();
      try{
        const result=await api('paper_abstract_read',{id});
        if(abstractTokens.get(id)!==token)return;
        abstractCache.set(id,{status:'ready',text:result?.text||'',missing:!result?.text,unreadable:Boolean(result?.unreadable),sourceLabel:abstractSourceLabel(result?.source)});
      }catch(error){if(abstractTokens.get(id)!==token)abstractCache.set(id,{status:'error',error:String(error.message||error)});}
      refreshOpenInlineHosts();
    }
    function refreshOpenInlineHosts(){
      for(const item of state.items){
        if(!inlineExpanded.get(item.id)?.size)continue;
        const compactRecs=[...compactHostMap.values()].filter(rec=>rec.id===item.id);
        for(const rec of compactRecs)renderInlineBlocksInto(rec.body,item);
        const trec=tableInlineRows.get(item.id);if(trec)renderInlineBlocksInto(trec.host,item);
      }
    }
    function syncTableInlineRows(){
      for(const rec of tableInlineRows.values())rec.tr.remove();
      tableInlineRows.clear();
      if(!table)return;
      for(const item of state.items){
        if(!inlineExpanded.get(item.id)?.size)continue;
        const anchor=tableRowAnchorById.get(item.id);if(!anchor)continue;
        const tr=node('tr',undefined,'catalog-inline-detail'),td=node('td');td.colSpan=Math.max(1,visibleColumnKeys().length);
        const host=node('div',undefined,'catalog-inline-host');td.append(host);tr.append(td);anchor.after(tr);
        tableInlineRows.set(item.id,{tr,host});renderInlineBlocksInto(host,item);
      }
    }
    function syncCompactInlineBlocks(){
      for(const rec of compactHostMap.values())syncCompactRec(rec);
    }
    function inlineContentSignature(item,open){
      const a=abstractCache.get(item.id);
      return JSON.stringify([[...open].sort(),open.has('a')?[abstractFullSet.has(item.id),a?.status||'',a?.text||'',a?.missing||false,a?.unreadable||false,a?.error||'']:null,open.has('y')?[item.pdf,item.pdf_filename,item.page_count,item.web_clips?.length,item.storage_formats]:null,open.has('i')?[item.DOI,ranking(item),item.citekey,item.manual_tags,item.remark]:null]);
    }
    function renderInlineBlocksInto(box,item){
      const open=inlineExpanded.get(item.id);
      const sig=open?inlineContentSignature(item,open):'';
      if(box._inlineSig===sig)return;
      box._inlineSig=sig;box.replaceChildren();
      if(!open)return;
      if(open.has('a')){
        const block=node('div',undefined,'catalog-inline-block catalog-inline-abstract-block');block.dataset.inlineKind='a';
        const entry=abstractCache.get(item.id);
        if(!isPaper(item))block.append(node('p','仅文献支持摘要读取。','small muted'));
        else if(!entry||entry.status==='loading')block.append(node('p','正在读取摘要…','small muted'));
        else if(entry.status==='error'){
          block.append(node('p',`摘要读取失败：${entry.error}`,'small muted'),button('重试',null,()=>void loadInlineAbstract(item,true),'button subtle'));
        }else if(entry.missing)block.append(node('p',entry.unreadable?'摘要来源暂不可读，可稍后重试。':'没有找到可确认的摘要原文。','small muted'));
        else{
          const full=abstractFullSet.has(item.id),p=node('p',entry.text,`catalog-inline-abstract paper-abstract-text${full?' is-full':''}`);
          const toggle=button(full?'收起':'展开全文',null,()=>{if(abstractFullSet.has(item.id))abstractFullSet.delete(item.id);else abstractFullSet.add(item.id);p.classList.toggle('is-full',abstractFullSet.has(item.id));toggle.textContent=abstractFullSet.has(item.id)?'收起':'展开全文';},'button subtle catalog-inline-full');
          block.append(p,node('span',entry.sourceLabel,'small muted'),toggle);
        }
        box.append(block);
      }
      if(open.has('y')){
        const block=node('div',undefined,'catalog-inline-block catalog-inline-files-block');block.dataset.inlineKind='y';
        const facts=[];
        facts.push(item.pdf_filename?`PDF：${item.pdf_filename}`:item.pdf?'已关联 PDF':'无 PDF');
        if(Number.isFinite(item.page_count))facts.push(`页数：${item.page_count}`);
        if(item.web_clips?.length)facts.push(`网页快照：${item.web_clips.length} 份`);
        if(item.storage_formats?.length)facts.push(`格式：${item.storage_formats.join(' / ')}`);
        const btns=node('div',undefined,'inspector-action-row');
        btns.append(
          button('打开阅读',null,()=>openCatalogItem(item),'button subtle'),
          button('附件入口',null,()=>{selectPaper?.(item);triggerControl('attach-open');},'button subtle'),
          button('数据集入口',null,()=>{selectPaper?.(item);triggerControl('paper-datasets');},'button subtle'),
        );
        block.append(node('p',facts.join(' · '),'small'),btns);box.append(block);
      }
      if(open.has('i')){
        const block=node('div',undefined,'catalog-inline-block catalog-inline-info-block');block.dataset.inlineKind='i';
        const lines=[`DOI：${item.DOI||'未提供'}`,`文章分区：${ranking(item)||'未提供'}`,`引用键：${item.citekey||'未提供'}`,`整理标签：${(item.manual_tags||[]).join('、')||'无'}`];
        if(typeof item.remark==='string'&&item.remark.trim())lines.push(`最近备注：${item.remark.trim().slice(0,180)}`);
        block.append(node('p',lines.join(' · '),'small catalog-inline-info-text'),node('span','完整备注请见备注列或阅读页批注面板。','small muted'));box.append(block);
      }
    }
    function walkFindCard(root){if(hasClass(root,'paper-card'))return root;for(const child of root?.children||[]){const found=walkFindCard(child);if(found)return found;}return null;}
    function decorateCompactList(){
      if(typeof document==='undefined'||!document.getElementById)return;
      const list=$('paper-list');if(!list)return;
      const liveCards=new Set();
      for(const child of [...list.children]){
        const card=hasClass(child,'paper-card')?child:walkFindCard(child);if(!card)continue;
        const id=card.dataset?.id||card.getAttribute?.('data-id');const item=state.items.find(entry=>entry.id===id);if(!item)continue;
        liveCards.add(card);
        let rec=compactHostMap.get(card);
        if(!rec){
          const host=node('div',undefined,'catalog-card-inline'),tools=node('div',undefined,'catalog-card-inline-tools');
          const toggleBtn=button('展开摘要',null,()=>toggleInline(item.id,'a'),'button subtle catalog-inline-toggle');toggleBtn.id=`compact-inline-toggle-${item.id}`;
          toggleBtn.setAttribute('aria-label',`展开或收起摘要：${item.title||item.id}`);toggleBtn.title='展开/收起摘要（快捷键 A）';
          const body=node('div',undefined,'catalog-card-inline-body');host.append(tools,body);tools.append(toggleBtn);
          card.after(host);rec={host,body,toggleBtn,id,item};compactHostMap.set(card,rec);
        }
        rec.item=item;rec.id=item.id;
        syncCompactRec(rec);
      }
      for(const [card,rec] of [...compactHostMap])if(!liveCards.has(card)){rec.host.remove();compactHostMap.delete(card);}
    }
    function syncCompactRec(rec){
      const openKinds=inlineExpanded.get(rec.id)||new Set(),open=openKinds.size>0;
      rec.host.hidden=!open;
      const label=openKinds.has('a')?'收起摘要':'展开摘要';
      if(rec.toggleBtn.textContent!==label)rec.toggleBtn.textContent=label;
      rec.toggleBtn.setAttribute('aria-expanded',String(openKinds.has('a')));
      renderInlineBlocksInto(rec.body,rec.item);
    }
    const paperListEl=$('paper-list');
    paperListEl?.addEventListener?.('contextmenu',event=>{
      let el=event.target;while(el&&el!==paperListEl&&!hasClass(el,'paper-card'))el=el.parentNode;
      if(!el||el===paperListEl)return;const item=state.items.find(entry=>entry.id===(el.dataset?.id||el.getAttribute?.('data-id')));if(!item)return;
      event.preventDefault?.();openRowContextMenu(item,event.clientX,event.clientY);
    });
    if(typeof window.MutationObserver==='function'&&paperListEl){
      const compactObserver=new window.MutationObserver(()=>decorateCompactList());
      compactObserver.observe(paperListEl,{childList:true,subtree:true});
    }
    decorateCompactList();

    // Lightweight non-modal row context menu with Move To / Copy To equivalents.
    const rowMenu=node('div',undefined,'catalog-row-menu');rowMenu.id='catalog-row-menu';rowMenu.hidden=true;rowMenu.setAttribute('role','menu');
    const rowMenuProjectSelect=node('select');rowMenuProjectSelect.id='catalog-row-menu-project';rowMenuProjectSelect.setAttribute('aria-label','右键菜单阅读项目');
    let rowMenuItem=null;
    function renderRowMenuProjects(){
      const current=rowMenuProjectSelect.value;rowMenuProjectSelect.replaceChildren(node('option','选择阅读项目…'));rowMenuProjectSelect.options[0].value='';
      for(const p of projectOptionsCache){const o=node('option',p.title||p.id);o.value=p.id;rowMenuProjectSelect.append(o);}
      if(projectOptionsCache.some(p=>p.id===current))rowMenuProjectSelect.value=current;
    }
    function closeRowContextMenu(){rowMenu.hidden=true;rowMenuItem=null;}
    function openRowContextMenu(item,x=20,y=20){
      rowMenuItem=item;rowMenu.hidden=false;rowMenu.replaceChildren();
      rowMenu.append(
        button('打开阅读',null,()=>{closeRowContextMenu();openCatalogItem(item);},'catalog-row-menu-item'),
        button('编辑资料',null,()=>{closeRowContextMenu();void edit(item);},'catalog-row-menu-item'),
        button('摘要展开 / 收起 (A)',null,()=>{closeRowContextMenu();toggleInline(item.id,'a');},'catalog-row-menu-item'),
        button('文件展开 / 收起 (Y)',null,()=>{closeRowContextMenu();toggleInline(item.id,'y');},'catalog-row-menu-item'),
        button('详情展开 / 收起 (I)',null,()=>{closeRowContextMenu();toggleInline(item.id,'i');},'catalog-row-menu-item'),
      );
      renderRowMenuProjects();void loadProjectOptions().catch(()=>{});
      const projectActionsRow=node('div',undefined,'catalog-row-menu-project-row');
      projectActionsRow.append(rowMenuProjectSelect,
        button('加入项目',null,()=>{const pid=rowMenuProjectSelect.value;const target=rowMenuItem;closeRowContextMenu();if(target)void applyProjectAction('add',target,pid);},'catalog-row-menu-item'),
        button('移动到项目',null,()=>{const pid=rowMenuProjectSelect.value;const target=rowMenuItem;closeRowContextMenu();if(target)void applyProjectAction('move',target,pid);},'catalog-row-menu-item'),
        button('移出项目',null,()=>{const pid=rowMenuProjectSelect.value;const target=rowMenuItem;closeRowContextMenu();if(target)void applyProjectAction('remove',target,pid);},'catalog-row-menu-item'),
      );
      rowMenu.append(projectActionsRow,button('列设置…',null,()=>{closeRowContextMenu();openColumnManager();},'catalog-row-menu-item'));
      const vw=window.innerWidth||1024,vh=window.innerHeight||800;
      rowMenu.style.left=`${Math.max(8,Math.min(Number(x)||20,vw-240))}px`;rowMenu.style.top=`${Math.max(8,Math.min(Number(y)||20,vh-320))}px`;
      document.body.append(rowMenu);
    }
    document.addEventListener?.('click',event=>{if(!rowMenu.hidden&&event.target!==rowMenu&&!rowMenu.contains?.(event.target))closeRowContextMenu();if(columnManager.open&&!columnManager.contains?.(event.target)&&!columnPanel.contains?.(event.target)){columnManager.open=false;syncColumnPanel();}});

    function isEditableEventTarget(target){
      for(let el=target;el;el=el.parentNode){
        const tag=el.tagName;if(tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT')return true;
        if(el.isContentEditable||String(el.getAttribute?.('contenteditable')||'').toLowerCase()==='true'||el.getAttribute?.('contenteditable')==='')return true;
      }
      return false;
    }
    function hasOpenModalDialog(){
      for(const d of document.querySelectorAll?.('dialog')||[]){
        if(!d.open)continue;
        if(typeof d.matches==='function'){try{if(d.matches(':modal'))return true;continue;}catch{}}
        if(d.id!=='metadata-dialog')return true;
      }
      return false;
    }
    function inlineShortcutContextOk(event){
      if(event.defaultPrevented||event.ctrlKey||event.metaKey||event.altKey||event.isComposing)return false;
      if(isEditableEventTarget(event.target))return false;
      if(hasOpenModalDialog())return false;
      if(document.body?.classList?.contains?.('latex-focused'))return false;
      const lv=document.querySelector?.('#latex-view');if(lv&&lv.querySelector?.('textarea, .cm-editor')&&!lv.hidden)return false;
      return true;
    }
    document.addEventListener?.('keydown',event=>{
      if(event.key==='Escape'){
        if(!rowMenu.hidden){closeRowContextMenu();event.preventDefault?.();return;}
        if(columnManager.open){columnManager.open=false;syncColumnPanel();}
        return;
      }
      if(!inlineShortcutContextOk(event))return;
      const key=String(event.key||'').toLowerCase();if(!['a','y','i','n'].includes(key))return;
      const item=state.items.find(entry=>entry.id===(selectedItem()?.id||state.active?.id))||state.items.find(entry=>entry.id===focusedPaperId());
      if(!item)return;event.preventDefault?.();toggleInline(item.id,key);
    });
    function focusedPaperId(){
      for(let el=document.activeElement;el;el=el.parentNode){if(el.dataset?.paperId)return el.dataset.paperId;if(el.dataset?.id)return el.dataset.id;}
      return null;
    }

    function cellRenderersFor(item,selected){
      const textSpan=key=>{const td=node('td');const text=String(headerCellText(item,key)||'—'),span=node('span',text,'table-cell-text');span.title=text;td.append(span);return td;};
      return {
        title:()=>{
          const td=node('td');
          const b=button(item.title||'未命名条目',null,event=>{if(!openDoubleClickedTitle(item,event))selectPaper(item);},'table-title');
          b.setAttribute('aria-pressed',String(selected));b.title=b.textContent;td.append(b);
          if(isPaper(item)){const t=button('▤',null,()=>toggleInline(item.id,'a'),'button subtle catalog-inline-toggle');t.title='展开/收起摘要（快捷键 A）';t.setAttribute('aria-label',`展开摘要：${item.title||item.id}`);t.setAttribute('aria-expanded',String(Boolean(inlineExpanded.get(item.id)?.has('a'))));td.append(t);}
          return td;
        },
        remark:()=>{const td=node('td',undefined,'catalog-remark-cell');if(paperRemarks)td.append(paperRemarks.cell(item));return td;},
        author:()=>textSpan('author'),
        year:()=>{
          const td=node('td',undefined,'catalog-year-cell'),value=headerCellText(item,'year');
          if(!value&&isPaper(item)&&!item.archived){const addYear=button('填年份',null,async()=>{if(await edit(item))$('edit-year').focus();},'button subtle catalog-add-year');addYear.setAttribute('aria-label',`填写年份：${item.title}`);td.append(addYear);}
          else{const text=String(value||'—'),span=node('span',text,'table-cell-text');span.title=text;td.append(span);}
          return td;
        },
        journal:()=>{
          const td=textSpan('journal');
          if(Array.isArray(item.publication_versions)&&item.publication_versions.length){const details=node('details',undefined,'catalog-publications');details.append(node('summary',`版本 · ${item.publication_versions.length}`),versionList(item.publication_versions));td.append(details);}
          return td;
        },
        ranking:()=>textSpan('ranking'),
        citekey:()=>textSpan('citekey'),
        doi:()=>{
          const td=node('td');
          if(!canEnterDoi(item)){const text=String(headerCellText(item,'doi')||'—'),span=node('span',text,'table-cell-text');span.title=text;td.append(span);return td;}
          const controlsBox=node('div',undefined,'catalog-doi-actions');
          if(doiEligible(item)){const search=button(doiAttempts.get(doiKey(item))||'查找 DOI',null,()=>void findDoi(item,true));search.title='使用题名或公开标识到 DOI 注册库核对';search.disabled=doiBusy;controlsBox.append(search);}
          if(/^arxiv$/i.test(item.archive||'')&&item.archive_location){
            const label=node('span',`arXiv: ${item.archive_location}`,'table-cell-text');
            const sources=Array.isArray(item.arxiv_sources)?item.arxiv_sources:[],source=sources.at(-1),explicit=sources.filter(value=>value?.requested_version).at(-1);
            if(source)label.title=`输入：${source.input}\n指定版本：${source.requested_version||'未指定'}\n本次解析：${source.resolved_id}`;
            controlsBox.append(label);if(explicit&&explicit.requested_id!==item.archive_location)controlsBox.append(node('span',`核对来源：${explicit.requested_id}`,'table-cell-text'));
          }
          const url=sourceLink(item.URL);
          if(url&&!/^arxiv$/i.test(item.archive||'')){const link=node('a','资料来源','table-cell-text');link.href=url;link.title=url;link.target='_blank';link.rel='noopener noreferrer';link.addEventListener('click',event=>event.stopPropagation());controlsBox.append(link);}
          const enter=button(item.doi_status==='not-applicable'?'无 DOI':'输入 DOI 或预印本链接',null,()=>enterDoi(item));enter.setAttribute('aria-haspopup','dialog');controlsBox.append(enter);td.append(controlsBox);
          return td;
        },
        citations:()=>{
          const td=node('td');if(catalogCitations&&isPaper(item))td.append(catalogCitations.cell(item));else{const span=node('span','—','table-cell-text');span.title='—';td.append(span);}return td;
        },
        institution:()=>textSpan('institution'),
        published:()=>textSpan('published'),
        received:()=>textSpan('received'),
        accepted:()=>textSpan('accepted'),
        kind:()=>{const td=node('td'),text=String(headerCellText(item,'kind')||'—');if(isPaper(item)&&!item.archived)td.append(button(text,null,async()=>{if(await edit(item))type.focus();}));else{const span=node('span',text,'table-cell-text');span.title=text;td.append(span);}return td;},
        storage:()=>textSpan('storage'),
      };
    }

    function render() {
      hideCellPreview();
      catalogCitations?.reset();
      syncCatalogActions();
      const selected=selectedItem();
      if(enableAutomaticDoi?.()&&!doiBusy&&!doiDialog.open&&doiEligible(selected)&&!doiAttempts.has(doiKey(selected)))queueMicrotask(()=>{
        const latest=selectedItem();
        if(enableAutomaticDoi()&&!doiDialog.open&&doiEligible(latest)&&!doiAttempts.has(doiKey(latest)))void findDoi(latest);
      });
      if(!table){tableRowAnchorById.clear();tableInlineRows.clear();return;}
      const activeKeys=visibleColumnKeys();
      const grid=node('table');grid.setAttribute('aria-label','文献、数据集与演示文稿资料表');const widths=node('colgroup');grid.append(widths);const head=node('thead');const headerRow=node('tr');
      for(const col of activeKeys.map(key=>columnDefs.find(d=>d.key===key)).filter(Boolean)){
        widths.append(node('col',undefined,`catalog-column-${col.field}`));
        const th=node('th');th.scope='col';th.dataset.columnKey=col.key;
        th.addEventListener('contextmenu',event=>{event.preventDefault?.();openColumnManager();});
        if(col.sortKey){
          const key=col.sortKey,sorted=state.sort===key;
          th.setAttribute('aria-sort',sorted?(state.order==='asc'?'ascending':'descending'):'none');
          th.append(button(`${col.label}${sorted?(state.order==='asc'?' ↑':' ↓'):''}`,null,
            ()=>sortBy(key,(state.sort===key?state.order==='asc':descendingByDefault.has(key))?'desc':'asc')));
        }else th.textContent=col.label;
        if(col.key==='citations')catalogCitations?.mountHeader(th);
        headerRow.append(th);
      }head.append(headerRow);grid.append(head);
      tableRowAnchorById.clear();
      const body=node('tbody');for(const item of state.items){const selected=state.active?.id===item.id||state.catalogSlideId===item.id;const row=node('tr',undefined,selected?'selected':'');row.dataset.paperId=item.id;row.tabIndex=0;row.setAttribute('aria-selected',String(selected));const choose=()=>selectPaper(item);row.addEventListener('click',e=>{if(!e.target.closest('button,a,input,select,textarea,summary'))choose();});row.addEventListener('keydown',e=>{if(e.target===row&&e.key==='Enter'&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();openCatalogItem(item);}else if(e.target===row&&e.key===' '){e.preventDefault();choose();}});row.addEventListener('dblclick',e=>{if(!e.target.closest?.('button, a, input, select, textarea, summary, details'))openCatalogItem(item);});
        row.addEventListener('contextmenu',e=>{e.preventDefault?.();choose();openRowContextMenu(item,e.clientX,e.clientY);});
        const renderers=cellRenderersFor(item,selected);
        for(const key of activeKeys){const renderer=renderers[key];if(renderer)row.append(renderer());}
        body.append(row);let anchor=row;
        const actions=isPaper(item)?organization?.()?.actions(item):null;
        if(actions?.children.length){
          row.classList.add('has-catalog-tags');
          const tagsRow=node('tr',undefined,selected?'catalog-tags-row selected':'catalog-tags-row');
          const cell=node('td');cell.colSpan=activeKeys.length;cell.append(actions);tagsRow.append(cell);body.append(tagsRow);
          tagsRow.addEventListener('click',e=>{if(!e.target.closest('button'))choose();});
          anchor=tagsRow;
        }
        tableRowAnchorById.set(item.id,anchor);
      }grid.append(body);$('catalog-table').replaceChildren(grid);paperRemarks?.connectTable($('catalog-table'));catalogCitations?.connect();if(!state.items.length)$('catalog-table').append(node('p',state.archived?'回收站为空。':state.project&&state.kind==='slides'?'演示文稿不属于阅读项目；切回全部条目查看。':'没有匹配的条目。','empty-state'));
      syncTableInlineRows();
    }
    function header() {
      syncCatalogActions();
      const item=state.active;const enabled=Boolean(item&&!item.archived&&!state.catalogSlideId);
      document.querySelectorAll('[data-tab]').forEach(n=>n.disabled=!enabled);
      $('toolbar-paper').textContent=state.catalogSlideTitle||(item?[item.title,item.issued?.['date-parts']?.[0]?.[0]].filter(Boolean).join(' · '):'选择一篇文献');const copy=$('toolbar-copy-apa');if(copy)copy.hidden=true;$('toolbar-paper').title=state.catalogSlideTitle||item?.title||'';
      for(const n of $('toolbar-actions').querySelectorAll('button'))n.disabled=!enabled;
      abstractCurrent.disabled=!enabled||!isPaper(item);
      $('download-pdf').hidden=!enabled||!item.pdf;
      $('export-notes').disabled=!enabled||!item.pdf;
      $('toolbar-reader').hidden=!enabled||!item.pdf||table||state.tab!=='reader';
      $('attach-open').hidden=!enabled||Boolean(item.pdf);
      if(!item){metadata.replaceChildren();return;}
      const dates=item.publication_dates||{};const publication=dates.published||dates.online||dates.print;const preprint=String(item.archive||'').toLowerCase()==='arxiv';const pairs=[['单位',institutions(item).join('；')||'未提供'],[item.type==='manuscript'?'稿件日期':!publication&&preprint?'预印本提交':'发表',publication||String(item.issued?.['date-parts']?.[0]?.join('-')||'未提供')],['收稿',dates.received||'未提供'],['接收',dates.accepted||'未提供'],['文章分区',ranking(item)||'未提供'],['DOI',item.DOI||'未提供']];
      metadata.replaceChildren();for(const [label,value] of pairs){const d=node('div');const dd=node('dd',value);if(label==='文章分区'&&item.journal_rankings?.length)dd.title=item.journal_rankings.map(r=>`${r.system} ${r.year} ${r.category} ${r.quartile||r.grade} · ${r.source}`).join('\n');d.append(node('dt',label),dd);metadata.append(d);}
      file.hidden=!item.pdf_filename&&!item.parse?.needs_review;
      syncFilesSection();
    }
    function edit(item=state.active,{lookup=false}={}) {
      if(item?.resource_kind==='dataset')return resource()?.edit(item);
      if(!rememberDraft())return false;
      if(!persistence)return renderEditor(item,drafts.get(draftId(item)),lookup);
      const ticket=++revision;loadingEditId=draftId(item);setEditorLoading(true);editorVisible=true;$('metadata-dialog-title').textContent='正在读取资料草稿…';
      if(openMetadataPanel)openMetadataPanel();else if(!$('metadata-dialog').open)$('metadata-dialog').showModal();
      return persistence.get(stateKey(draftId(item))).then(value=>{
        if(ticket!==revision)return false;loadingEditId=null;setEditorLoading(false);
        return renderEditor(item,validDraft(value),lookup);
      }).catch(error=>{if(ticket===revision){loadingEditId=null;setEditorLoading(false);editorVisible=false;if(closeMetadataPanel)closeMetadataPanel();else $('metadata-dialog').close();toast(`无法读取资料草稿，已有内容仍保留：${error.message}`,true);}return false;});
    }
    function renderEditor(item,saved,lookup) {
      $('metadata-author-candidates')?.remove();
      // Row editing selects metadata only. Its summary and toolbar must describe
      // the same record that Save will update, even if another PDF was open.
      if(item?.id&&state.active?.id!==item.id&&selectPaper){
        selectingForEdit=true;try{selectPaper(item);}finally{selectingForEdit=false;}
      }
      const summary=document.querySelector('.paper-header');if(summary)summary.hidden=!item?.id;
      if(saved&&!lookup)item=saved.base;
      restoring=true;
      editing=structuredClone(item||{});revision++;$('metadata-dialog-title').textContent=editing.id?'编辑文献资料':'新建文献条目';
      void showMetadataDatasets(editing.id, Boolean(editing.archived));
      editing._publicationDraft=Boolean((lookup||saved?.publicationDraft)&&Array.isArray(editing.publication_versions));
      versionInfo.hidden=!Array.isArray(editing.publication_versions)||!editing.publication_versions.length;
      versionInfo.replaceChildren();
      if(!versionInfo.hidden)versionInfo.append(node('strong','出处与版本'),versionList(editing.publication_versions));
      oldForm.querySelectorAll('button').forEach(b=>b.disabled=false);
      $('edit-title').value=item?.title||'';$('edit-authors').value=(item?.author||[]).map(a=>a.literal||[a.family,a.given].filter(Boolean).join(', ')).join('\n');
      $('edit-year').value=item?.issued?.['date-parts']?.[0]?.[0]||'';$('edit-citekey').value=item?.citekey||'';$('edit-tags').value=(item?.tags||[]).map(t=>typeof t==='string'?t:t.tag).filter(Boolean).join(', ');
      const typeValue=item?typeOf(item)||'document':'article-journal';if(![...type.options].some(o=>o.value===typeValue)){const o=node('option',typeValue);o.value=typeValue;type.append(o);}type.value=typeValue;
      $('edit-journal').value=item?.['container-title']||'';$('edit-doi').value=item?.DOI||'';$('edit-url').value=item?.URL||'';
      doiState.value=item?.doi_status||'';
      for(const key of ['volume','issue','page','publisher'])$(`edit-${key}`).value=item?.[key]||'';
      for(const k of ['published','online','print','received','accepted'])$(`edit-${k}`).value=item?.publication_dates?.[k]||'';
      $('edit-affiliations').value=(item?.author||[]).map((a,i)=>{const names=(a.affiliation||[]).map(v=>typeof v==='string'?v:v.name).filter(Boolean);return names.length?`${i+1} | ${names.join('；')}`:'';}).filter(Boolean).join('\n');
      editing._affiliationsText=$('edit-affiliations').value;
      editing._authorsText=$('edit-authors').value;editing._yearText=$('edit-year').value;
      $('ranking-rows').replaceChildren();for(const r of item?.journal_rankings||[])addRanking(r);
      initialFields=formFields();initialRankings=formRankings();
      if(saved){
        for(const key of draftFields)if(saved.fields[key]!==undefined&&(!lookup||saved.fields[key]!==saved.initialFields[key]))$(`edit-${key}`).value=saved.fields[key];
        if(!lookup||JSON.stringify(saved.rankings)!==JSON.stringify(saved.initialRankings)){
          $('ranking-rows').replaceChildren();for(const value of saved.rankings)addRanking(value.original,value.fields);
        }
        if(!lookup){initialFields=saved.initialFields;initialRankings=saved.initialRankings;}
      }
      restoring=false;editorVisible=true;$('metadata-error').hidden=true;
      groupOptionalBibFields();syncInspectorHeader();syncOrgPanel();syncFilesSection();
      relatedTicket++;relatedForId=null;relatedItems=[];relatedHasMore=false;relatedOffset=0;relatedListEl.dataset.expanded='false';relatedListEl.hidden=true;relatedMoreBtn.hidden=true;relatedStatusEl.textContent='';
      if(openMetadataPanel)openMetadataPanel();else if(!$('metadata-dialog').open)$('metadata-dialog').showModal();
      if(inspectorHeaderMode==='citation')scheduleCitationPreview({immediate:true});
      return true;
    }
    async function save(event) {
      event.preventDefault();event.stopImmediatePropagation();if(!editing)return;rememberDraft();const editRevision=revision;const editId=editing.id;const savedDraftKey=draftId(editing),submittedDraft=JSON.stringify(snapshotDraft());const buttons=[...oldForm.querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);
      try {
        const lines=$('edit-authors').value.split(/[\n;；]/).map(l=>l.trim()).filter(Boolean);
        const author=$('edit-authors').value===editing._authorsText?structuredClone(editing.author||[]):lines.map(l=>{const p=l.split(',');return p.length>1?{family:p.shift().trim(),given:p.join(',').trim()}:{literal:l};});
        if($('edit-authors').value!==editing._authorsText||$('edit-affiliations').value!==editing._affiliationsText){
          for(const a of author)delete a.affiliation;
          const seen=new Set();for(const line of $('edit-affiliations').value.split('\n').filter(l=>l.trim())){const m=/^\s*(\d+)\s*\|\s*(.+)$/.exec(line);if(!m||!author[Number(m[1])-1]||seen.has(Number(m[1])))throw new Error('单位请填写「作者序号 | 单位」，每位作者一行，多个单位以分号分隔。');seen.add(Number(m[1]));const a=author[Number(m[1])-1];const matches=(editing.author||[]).filter(v=>name(v)===name(a));const previous=$('edit-authors').value===editing._authorsText?editing.author?.[Number(m[1])-1]:matches.length===1?matches[0]:null;a.affiliation=m[2].split(/[;；]/).map(v=>v.trim()).filter(Boolean).map(value=>structuredClone((previous?.affiliation||[]).find(v=>v.name===value)||{name:value}));}
        }
        const journal_rankings=formRankings().map(({original,fields})=>{
          const field=gradeScales[fields.system]?'grade':'quartile';
          const record={system:fields.system,year:Number(fields.year),category:fields.category.trim(),source:fields.source.trim(),[field]:fields.quartile};
          if(Object.keys(record).every(key=>record[key]===original[key])){
            if(original.verified_at)record.verified_at=original.verified_at;
            if(original.release)record.release=original.release;
          }
          return record;
        });
        const publication_dates={};for(const k of ['published','online','print','received','accepted']){const v=$(`edit-${k}`).value.trim();if(v)publication_dates[k]=v;}
        const metadata={title:$('edit-title').value.trim(),author,type:type.value,issued:$('edit-year').value===editing._yearText?editing.issued||{}:$('edit-year').value?{'date-parts':[[Number($('edit-year').value)]]}:{},citekey:$('edit-citekey').value.trim(),tags:$('edit-tags').value.split(/[,，]/).map(t=>t.trim()).filter(Boolean),'container-title':$('edit-journal').value.trim(),DOI:$('edit-doi').value.trim(),URL:$('edit-url').value.trim(),publication_dates,journal_rankings};
        for(const key of ['volume','issue','page','publisher'])metadata[key]=$(`edit-${key}`).value.trim();
        if(type.value==='manual'){metadata.type='report';metadata.genre=typeOf(editing)==='manual'?editing.genre:'Manual';}
        else if(type.value==='preprint'){metadata.type='article';metadata.genre='Preprint';}
        else if(['manual','preprint'].includes(typeOf(editing)))metadata.genre='';
        if(doiState.value!==String(editing.doi_status||'')){
          if(metadata.DOI&&doiState.value==='not-applicable')throw Error('已填写 DOI，请先清空 DOI 或将状态改为未标记。');
          metadata.doi_status=doiState.value;
        }
        if(!metadata.DOI&&!editing.DOI&&(!editId||type.value===typeOf(editing)))delete metadata.DOI;
        const verifiedVersions=editing._publicationDraft;
        if(verifiedVersions){
          for(const key of ['publication_versions','collection-title','event-title','archive','archive_location']){
            if(editing[key]!==undefined)metadata[key]=editing[key];
          }
        }
        const result=await api(editId?'update':'create',{...(editId?{id:editId}:{}),...(verifiedVersions&&editing.modified?{expected_modified:editing.modified}:{}),metadata});
        if(JSON.stringify(drafts.get(savedDraftKey))===submittedDraft){drafts.delete(savedDraftKey);persistDraft(savedDraftKey,null);}
        if(editRevision===revision){editing=null;editorVisible=false;if(closeMetadataPanel)closeMetadataPanel();else $('metadata-dialog').close();}changed(result);invalidateCitationPreview(editId);await loadList();toast('文献资料已保存');
        if(editorVisible&&editing?.id){syncInspectorHeader();if(inspectorHeaderMode==='citation')scheduleCitationPreview({immediate:true});}
      }catch(e){if(editRevision===revision){$('metadata-error').textContent=e.message;$('metadata-error').hidden=false;}else toast(e.message,true);}finally{if(editRevision===revision)buttons.forEach(b=>b.disabled=false);}
    }
    async function archivePaper(item) {
      if(!item||item.resource_kind==='slides')return;if(item.resource_kind==='dataset')return resource()?.archive(item);const restoring=Boolean(item.archived);
      try{await api(restoring?'restore':'archive',{id:item.id});changed(null,item.id);if(state.items.length===1&&state.offset)state.offset=Math.max(0,state.offset-state.limit);await loadList();toast(restoring?'文献已恢复':'已移入回收站，可在文献范围中恢复；PDF 和批注保留。');}catch(e){toast(e.message,true);}
    }
    function citationStatus(snapshot) {
      if(snapshot?.status==='found')return `引用量 ${snapshot.count.toLocaleString()}（${snapshot.source}）`;
      if(snapshot?.status==='not_found')return '暂无可核对的引用量';
      if(snapshot?.status==='unavailable')return '引用量暂时无法查询';
      return '';
    }
    async function enrich() {
      const item=state.active;if(!item||!rememberDraft())return;const id=item.id;const token=++revision;$('metadata-enrich').disabled=true;$('metadata-enrich').textContent='正在查找…';
      void discoverDatasets(item);
      try{const result=await api('metadata_lookup',{id});if(token!==revision||state.active?.id!==id)return;const draft=result.author_candidates?.length?{...result.item,author:result.author_candidates}:result.item;if(!await edit(draft,{lookup:true}))return;
            toast(['已将可核验资料填入编辑表单，请核对后保存。',citationStatus(result.citation_snapshot)].filter(Boolean).join(' · '));if(result.warnings?.length){$('metadata-error').textContent=result.warnings.join('；');$('metadata-error').hidden=false;}}
      catch(e){toast(e.message,true);}finally{$('metadata-enrich').textContent='补全资料';header();}
    }
    header();return {render,header,edit,setTable,isTable:()=>table,setCatalogLayout,catalogLayout:()=>wideTable?'table':'list',searchShortcutHint,setPanelHost,paperChanged,metadataVisibility,toggleInline,applyColumnPreset,saveCustomColumnPreset,getColumnState:()=>({preset:activeColumnPreset,columns:visibleColumnKeys(),order:[...columnOrder]}),openColumnManager,setInspectorHeaderMode,openVenueRanking,enterDoi,sections};
  }
  return {create,institutions,ranking,typeLabel,authorName:name,incompleteAuthor};
})();
