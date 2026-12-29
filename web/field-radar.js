'use strict';
// A native library surface. Opening the radar never parses PDFs or sends a model request.
window.PaperFieldRadar = (() => {
  const make = (tag, text, cls) => { const n = document.createElement(tag); if (text !== undefined) n.textContent = text; if (cls) n.className = cls; return n; };
  const button = (text, action, id) => { const n = make('button', text, 'button subtle'); n.type = 'button'; if (id) n.id = id; n.addEventListener('click', action); return n; };
  const {list,text,filteredPapers,filterResearchRecords,selectViewRows}=globalThis.PaperFieldRadarData;
  function safeURL(value) { try { const u = new URL(value); return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password ? u.href : null; } catch { return null; } }
  function create({ api, persistence, prepare, onOpenPaper, onKnowledge, openAbstract, libraryGraph, toast, host = document.querySelector('.workspace'), triggerHost = document.querySelector('.topbar-actions') }) {
    let alive = true, opened = false, loading = false, epoch = 0, current = null, revision = 0, topics = [], topicOffset = 0, topicNext = null, tab = 'overview', offset = 0, query = '', task = '', year = '', matches = new Map(), matching = false, legacy = null, legacyData = null, importing = false, analysis = null, analysisRequest = null, analyzing = false, legacyLoading = false, legacyLookup = 0, claimLimit = 40, renderingImage = false;
    const root = make('section', undefined, 'field-radar'); root.id = 'field-radar'; root.hidden = true; root.setAttribute('aria-label', '领域研究与学者雷达'); host.append(root);
    const trigger = button('领域研究', () => void open(), 'field-radar-open'); trigger.title = '浏览研究主题和全库图谱'; trigger.setAttribute('aria-expanded', 'false');trigger.setAttribute('aria-controls',root.id); triggerHost.prepend(trigger);
    const heading = make('header', undefined, 'radar-heading');
    const back = button('返回文献库', hide, 'field-radar-close');
    window.PaperIcons?.decorate(back,'arrow-left');
    heading.append(make('h1','领域研究'),back);
    root.append(heading);
    const research = make('div',undefined,'radar-research');
    research.id='field-radar-research';
    const views = make('nav',undefined,'radar-views');
    views.setAttribute('aria-label','领域研究工作区');
    const researchView = button('研究主题',()=>void showView('research'),'field-radar-research-open');
    researchView.setAttribute('aria-controls',research.id);
    views.append(researchView);
    let graphView, view='research';
    if(libraryGraph){
      graphView=button('全库图谱',()=>void showView('graph'),'library-graph-open');
      graphView.setAttribute('aria-controls',libraryGraph.element.id);
      views.append(graphView);
      libraryGraph.element.hidden=true;
    }
    root.append(views,research);
    if(libraryGraph)root.append(libraryGraph.element);
    const toolbar = make('div', undefined, 'radar-toolbar'), choose = make('select'); choose.id = 'field-radar-topic'; choose.setAttribute('aria-label', '研究主题');
    const topicPrev = button('上一组主题', () => { topicOffset = Math.max(0, topicOffset - 20); void loadTopics(false); }); const topicMore = button('下一组主题', () => { if (topicNext !== null) { topicOffset = topicNext; void loadTopics(false); } });
    const upload = make('input'); upload.type = 'file'; upload.accept = '.json,application/json'; upload.hidden = true; upload.id = 'field-radar-upload';
    const exportButton=button('导出当前研究',()=>{if(!current)return;const blob=new Blob([JSON.stringify(current,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=make('a');a.href=url;a.download=current.topic.id+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);},'field-radar-export');
    const importButton = button('导入研究 JSON', () => upload.click(), 'field-radar-import'), refresh = button('刷新主题', () => void loadTopics(), 'field-radar-refresh');
    const imageView=make('select');imageView.id='field-radar-image-view';imageView.setAttribute('aria-label','后端导图类型');for(const [value,label]of [['overview','图：研究地图'],['timeline','图：作品时间线'],['concepts','图：概念对照'],['research-lines','图：研究脉络'],['scholars','图：学者与机构']]){const o=make('option',label);o.value=value;imageView.append(o);}
    for(const [value,label]of [['frequency','图：任务 / 方法 / 数据频次'],['publications','图：年度堆叠发表量'],['citations','图：已核验引用网络'],['geography','图：研究地区与空间数据']]){const o=make('option',label);o.value=value;imageView.append(o);}
    const imageLanguage=make('select');imageLanguage.id='field-radar-image-language';imageLanguage.setAttribute('aria-label','Chart language / 图表语言');for(const [value,label]of [['zh','中文为主 / Chinese + English'],['en','English only']]){const o=make('option',label);o.value=value;imageLanguage.append(o);}
    const imageFormat=make('select');imageFormat.id='field-radar-image-format';imageFormat.setAttribute('aria-label','导出图片格式');for(const value of ['png','svg']){const o=make('option',value.toUpperCase());o.value=value;imageFormat.append(o);}
    const imageGroup=make('select');imageGroup.id='field-radar-image-group';imageGroup.setAttribute('aria-label','年度图分组');for(const [value,label]of [['subtopic','按小主题分组'],['task','按任务分组'],['research_group','按研究组分组']]){const o=make('option',label);o.value=value;imageGroup.append(o);}
    const frequencyBy=make('select');frequencyBy.id='field-radar-frequency-by';frequencyBy.setAttribute('aria-label','频次统计字段');for(const [value,label]of [['task','任务频次'],['method','方法频次'],['dataset','数据集频次']]){const o=make('option',label);o.value=value;frequencyBy.append(o);}
    frequencyBy.addEventListener('change',()=>{chartOffset=0;if(tab==='charts')render();});frequencyBy.disabled=true;
    let imagePreview=null, chartOffset=0;
    const previewButton=button('预览图表',()=>void renderImage(true),'field-radar-preview');
    const renderButton=button('后端导出 PNG',()=>void renderImage(),'field-radar-render');
    imageFormat.addEventListener('change',()=>{renderButton.textContent=chartText('后端导出 ')+imageFormat.value.toUpperCase();});
    imageView.addEventListener('change',()=>{chartOffset=0;imageGroup.disabled=imageView.value!=='publications';frequencyBy.disabled=imageView.value!=='frequency';if(tab==='charts')render();});
    imageGroup.addEventListener('change',()=>{chartOffset=0;if(tab==='charts')render();});imageGroup.disabled=true;
    toolbar.append(choose, topicPrev, topicMore, importButton, exportButton, refresh, upload);research.append(toolbar);
    const chartTools=make('details',undefined,'radar-chart-tools');chartTools.id='field-radar-chart-tools';
    const chartToolsLabel=make('summary','图表工具'),imageTools=make('div',undefined,'radar-toolbar radar-image-tools');
    imageTools.append(imageLanguage,imageView,imageGroup,frequencyBy,imageFormat,previewButton,renderButton);chartTools.append(chartToolsLabel,imageTools);
    const status = make('p', '', 'radar-status'); status.id = 'field-radar-status'; status.setAttribute('role', 'status'); research.append(status);
    const summary = make('div', undefined, 'radar-summary'); research.append(summary);
    const tabs = make('nav', undefined, 'radar-tabs'); tabs.setAttribute('aria-label', '领域研究视图'); const tabButtons = new Map();
    for (const [id, label] of [['overview', '问题与方法'], ['table', '文献对照表'], ['people', '学者与组织'], ['lines', '概念与脉络'], ['timeline', '作品时间线'], ['relations', '多维关系'], ['charts', '图表与地图'], ['evidence', '来源与待核'], ['analysis', 'AI 自动分析'], ['legacy', '完整学者雷达']]) { const b = button(label, () => { tab = id; offset = 0; if(id==='charts'&&!['frequency','publications','citations','geography'].includes(imageView.value)){imageView.value='frequency';chartOffset=0;imageGroup.disabled=true;frequencyBy.disabled=false;} render(); if (id === 'legacy') void loadLegacy(); }, `field-radar-tab-${id}`); b.setAttribute('aria-pressed', 'false'); tabButtons.set(id, b); tabs.append(b); } research.append(tabs);
    const filters = make('form', undefined, 'radar-filters'); filters.addEventListener('submit', event => event.preventDefault());
    const search = make('input'); search.type = 'search'; search.placeholder = '检索作品、作者、方法…'; search.setAttribute('aria-label', '检索领域研究'); search.id = 'field-radar-query';
    const taskSelect = make('select'); taskSelect.setAttribute('aria-label', '任务类型'); taskSelect.id = 'field-radar-task'; const yearSelect = make('select'); yearSelect.setAttribute('aria-label', '收录年份'); yearSelect.id = 'field-radar-year';
    const reset = button('清空筛选', () => { clearTableFilters(); clearRelationSelection(); query = task = year = ''; offset = 0; chartOffset=0; search.value = ''; taskSelect.value = ''; yearSelect.value = ''; render(); });
    search.addEventListener('input', () => { query = search.value; offset = 0; chartOffset=0; render(); }); taskSelect.addEventListener('change', () => { task = taskSelect.value; offset = 0; chartOffset=0; render(); }); yearSelect.addEventListener('change', () => { year = yearSelect.value; offset = 0; chartOffset=0; render(); }); filters.append(search, taskSelect, yearSelect, reset); research.append(filters);
    research.append(chartTools);
    const content = make('div', undefined, 'radar-content'); content.id = 'field-radar-content'; research.append(content);
    const legacyRoot = make('div', undefined, 'radar-legacy-mount'); legacyRoot.id = 'field-radar-legacy'; legacyRoot.hidden = true; research.append(legacyRoot);
    const relationDensityBar=make('div',undefined,'radar-toolbar field-radar-relations-density');relationDensityBar.id='field-radar-relations-density';relationDensityBar.hidden=true;
    const relationDensityLabel=make('label','关系图密度 ','field-radar-relations-density-label'),relationDensitySelect=make('select');
    relationDensitySelect.id='field-radar-graph-density';relationDensitySelect.setAttribute('aria-label','关系图密度');
    for(const [value,label]of [['compact','精简（联动主题筛选 · 前 6 个维度列）'],['all','完整（当前范围 · 全部可见维度列）']]){const o=make('option',label);o.value=value;relationDensitySelect.append(o);}
    relationDensityLabel.append(relationDensitySelect);
    let relationDensityMode='compact',relationDensityApplied=false,relationDensityTimer=null;
    const applyRelationDensity=()=>{
      if(!relationsView||tab!=='relations')return;
      for(let pass=0;pass<12;pass++){
        const boxes=[...relationsRoot.querySelectorAll('input[data-dimension]')];
        if(!boxes.length){if(pass===0&&!relationDensityTimer)relationDensityTimer=setTimeout(()=>{relationDensityTimer=null;applyRelationDensity();},600);return;}
        const desired=new Set(relationDimensionIds(boxes.map(b=>b.dataset.dimension),relationDensityMode));
        const target=boxes.find(b=>!b.disabled&&b.checked!==desired.has(b.dataset.dimension));
        if(!target)return;
        target.click();
      }
    };
    relationDensitySelect.addEventListener('change',()=>{relationDensityMode=relationDensitySelect.value;applyRelationDensity();});
    const relationResetButton=button('重置关系图筛选',()=>{relationsView?.clear();applyRelationDensity();message('已重置关系图筛选并应用当前密度视图；原始关系数据未修改。');},'field-radar-graph-reset');
    relationDensityBar.append(relationDensityLabel,relationResetButton);
    const relationsRoot=make('div');relationsRoot.id='field-radar-relations';relationsRoot.hidden=true;research.append(relationDensityBar,relationsRoot);let relationsView=null,relationPaperIds=null;
    function relationContext(){const request=selectedTableAnalysis();return current?{id:current.topic.id,expected_revision:revision,filters:{query,task,year},column_filters:{...tableFilters},...(request?{analysis_request_id:request}:{})}:null;}
    function ensureRelations(){if(!relationsView){relationsView=window.PaperFieldRadarRelations.create({root:relationsRoot,api,context:relationContext(),onOpenPaper:id=>openLinked({id}),onSelection:ids=>{if(JSON.stringify(relationPaperIds)===JSON.stringify(ids))return;relationPaperIds=ids;offset=0;render();},onShowTable:()=>{tab='table';offset=0;render();}});if(relationDensityMode==='compact')setTimeout(applyRelationDensity,500);}return relationsView;}
    function clearRelationSelection(){relationPaperIds=null;relationsView?.clear();}

    const chartTranslations={"后端导出 ": "Export ", "预览图表": "Preview chart", "图：研究地图": "Chart: Research overview", "图：作品时间线": "Chart: Publication timeline", "图：概念对照": "Chart: Concept comparison", "图：研究脉络": "Chart: Research lines", "图：学者与机构": "Chart: Scholars and institutions", "图：任务 / 方法 / 数据频次": "Chart: Task / method / dataset frequency", "图：年度堆叠发表量": "Chart: Annual publications", "图：已核验引用网络": "Chart: Verified citations", "图：研究地区与空间数据": "Chart: Study areas and spatial data", "按小主题分组": "Group by subtopic", "按任务分组": "Group by task", "按研究组分组": "Group by research group", "任务频次": "Task frequency", "方法频次": "Method frequency", "数据集频次": "Dataset frequency", "任务、方法与数据频次": "Task, method and dataset frequency", "按文献统计已记录标签；一篇可有多个标签，缺失不是零。": "Count recorded labels per paper. Papers can carry multiple labels; missing data is not zero.", "年度堆叠发表量": "Annual stacked publications", "按小主题、任务或明确研究组分组；多组归属按 1/k 分摊，每篇总计一。历史署名不代表当前实验室。": "Group by subtopic, task or explicit research group. Overlapping memberships receive 1/k weight per paper. Historical affiliations do not identify current labs.", "已核验引用网络": "Verified citation network", "仅展示有来源的有向引用关系；相似方法、同作者或引用数不产生引用边。": "Only sourced directed citations are shown. Similar methods, shared authors and citation counts do not establish citation edges.", "研究地区与空间数据": "Study areas and spatial data", "仅展示提供的坐标、GeoJSON 或数值。只有地区名称时提示待补坐标，不猜边界或伪造热力图。": "Only supplied coordinates, GeoJSON or values are shown. Place names alone require geometry; boundaries and heatmaps are never invented.", "已选择": "Selected", "选择图表": "Select chart", "当前范围缺少此图需要的已核验数据。下图说明缺失项，不表示零值。": "Verified data required for this chart is unavailable in the current selection. The figure describes missing evidence, not zero values.", "研究图表": "Research chart", "图片预览未能加载，请重新生成或导出查看。": "The preview could not load. Regenerate or export the chart.", "上一页图表": "Previous chart page", "下一页图表": "Next chart page", "筛选或图种已变化。点击「预览图表」生成当前范围的新图。": "Chart settings have changed. Select Preview chart to regenerate the current selection.", "选择图种并点击「预览图表」。证据不足时会直接显示缺失说明。": "Choose a chart and select Preview chart. Missing evidence will be reported explicitly.", "正在由本机后端绘制当前筛选的研究图…": "Rendering the current selection locally…", "导出下载地址无效。": "Invalid export download URL.", "筛选条件已改变，请重新预览当前结果。": "Chart settings changed. Preview the current selection again."};
    function chartText(value){return imageLanguage.value==='en'?(chartTranslations[value]||value):value;}
    function localizeChartControls(){for(const node of [imageView,imageGroup,frequencyBy])for(const option of node.options){option.dataset.zh ||= option.textContent;option.textContent=chartText(option.dataset.zh);}previewButton.textContent=chartText('预览图表');renderButton.textContent=chartText('后端导出 ')+imageFormat.value.toUpperCase();imageView.setAttribute('aria-label',imageLanguage.value==='en'?'Chart type':'后端导图类型');imageGroup.setAttribute('aria-label',imageLanguage.value==='en'?'Publication grouping':'年度图分组');frequencyBy.setAttribute('aria-label',imageLanguage.value==='en'?'Frequency field':'频次统计字段');imageFormat.setAttribute('aria-label',imageLanguage.value==='en'?'Export format':'导出图片格式');tabButtons.get('charts').textContent=imageLanguage.value==='en'?'Charts and maps':'图表与地图';}
    imageLanguage.addEventListener('change',()=>{chartOffset=0;localizeChartControls();message(imageLanguage.value==='en'?'English edition selected. Preview to regenerate; filters are unchanged.':'已选择中文版。请重新预览，现有筛选不变。');if(tab==='charts')render();});
    function imageScope(){return JSON.stringify([current?.topic.id,revision,imageView.value,imageGroup.value,frequencyBy.value,imageLanguage.value,query,task,year,chartOffset]);}
    async function renderImage(preview=false){
      if(!current||renderingImage)return;renderingImage=true;renderButton.disabled=true;const ticket=epoch;message(chartText("正在由本机后端绘制当前筛选的研究图…"));
      const scope=imageScope(),view=imageView.value,format=preview?'svg':imageFormat.value;previewButton.disabled=true;
      try{const result=await api('field_radar_render',{id:current.topic.id,expected_revision:revision,view,filters:{query,task,year},group_by:imageGroup.value,frequency_by:frequencyBy.value,language:imageLanguage.value,format,width:2400,offset:chartOffset,limit:12});if(ticket!==epoch)return;const url=new URL(result.download_url,window.location.href);if(url.origin!==window.location.origin||url.username||url.password||!url.pathname.includes('/field-radar-export/'))throw Error(chartText("导出下载地址无效。"));if(preview){if(scope!==imageScope()){message(chartText("筛选条件已改变，请重新预览当前结果。"));return;}imagePreview={scope,url:url.href,result};tab='charts';render();}else{const a=make('a');a.href=url.href;a.download=result.filename||current.topic.id+'-'+view+'.'+format;a.click();}message(imageLanguage.value==='en'?`${preview?'Chart ready.':'Chart ready; download started.'} ${result.count} / ${result.total} records. ${result.has_more?'Use chart pagination to preview or export another page. ':''}Revision ${String(result.topic_revision||'').slice(0,8)}`:(preview?'当前图表已生成。':'后端图片已生成，下载已发起。')+'收录 '+result.count+' / '+result.total+' 条。'+(result.has_more?'可在图表下方翻页预览或导出当前页。':'')+' 依据版本 '+String(result.topic_revision||'').slice(0,8));}
      catch(error){if(ticket===epoch)message(error.message,true);}finally{renderingImage=false;renderButton.disabled=false;previewButton.disabled=false;if(tab==='charts'&&ticket===epoch)render();}
    }
    function renderCharts(papers){
      content.append(make('p',imageLanguage.value==='en'?`${papers.length} papers in the current selection. Charts summarize saved evidence, not the entire field. Select Preview chart to render locally without a model call.`:`当前筛选收录 ${papers.length} 篇作品。图表只统计已保存证据，不代表领域总体。切换图种后点击「预览图表」，所有计算在本机完成，不调用模型。`,'radar-notice'));
      const gallery=make('div',undefined,'radar-chart-gallery');
      for(const [view,title,description]of [['frequency',chartText("任务、方法与数据频次"),chartText("按文献统计已记录标签；一篇可有多个标签，缺失不是零。")],['publications',chartText("年度堆叠发表量"),chartText("按小主题、任务或明确研究组分组；多组归属按 1/k 分摊，每篇总计一。历史署名不代表当前实验室。")],['citations',chartText("已核验引用网络"),chartText("仅展示有来源的有向引用关系；相似方法、同作者或引用数不产生引用边。")],['geography',chartText("研究地区与空间数据"),chartText("仅展示提供的坐标、GeoJSON 或数值。只有地区名称时提示待补坐标，不猜边界或伪造热力图。")]]){const card=make('article',undefined,'radar-card');card.append(make('h3',chartText(title)),make('p',chartText(description)));const select=button(imageView.value===view?chartText("已选择"):chartText("选择图表"),()=>{imageView.value=view;chartOffset=0;imageGroup.disabled=view!=='publications';frequencyBy.disabled=view!=='frequency';render();});select.setAttribute('aria-pressed',String(imageView.value===view));card.append(select);gallery.append(card);}content.append(gallery);
      if(imagePreview?.scope===imageScope()){for(const warning of imagePreview.result.warnings||[])content.append(make('p',String(warning),'radar-warning'));if(imagePreview.result.available===false)content.append(make('p',chartText("当前范围缺少此图需要的已核验数据。下图说明缺失项，不表示零值。"),'radar-warning'));const figure=make('figure',undefined,'radar-chart-preview'),img=make('img');img.src=imagePreview.url;img.alt=imageView.selectedOptions[0]?.textContent||chartText("研究图表");img.addEventListener('error',()=>message(chartText("图片预览未能加载，请重新生成或导出查看。"),true));figure.append(img,make('figcaption',imageLanguage.value==='en'?`Current selection · Revision ${String(imagePreview.result.topic_revision||'').slice(0,8)} · Sources and missing data are documented in the chart and receipt`:`当前筛选 · 版本 ${String(imagePreview.result.topic_revision||'').slice(0,8)} · 来源及缺失说明见图内与导出回执`));content.append(figure);const paging=make('div',undefined,'radar-pager'),receipt=imagePreview.result;const previous=button(chartText("上一页图表"),()=>{if(renderingImage)return;chartOffset=Math.max(0,chartOffset-12);void renderImage(true);},'field-radar-chart-prev'),next=button(chartText("下一页图表"),()=>{if(renderingImage)return;chartOffset+=receipt.count;void renderImage(true);},'field-radar-chart-next');previous.disabled=renderingImage||chartOffset===0;next.disabled=renderingImage||!receipt.has_more||!receipt.count;paging.append(previous,make('span',`${receipt.total?chartOffset+1:0}–${chartOffset+receipt.count} / ${receipt.total}`),next);content.append(paging);}else content.append(make('p',imagePreview?chartText("筛选或图种已变化。点击「预览图表」生成当前范围的新图。"):chartText("选择图种并点击「预览图表」。证据不足时会直接显示缺失说明。"),'radar-empty'));
    }
    let tablePreview=null, tableLoad=null, tableFailure=null, tableBusy=false, useTableAnalysis=false, tableSize='all', tableSort='', tableDirection='asc', tableExportScope='all';
    const tableFilters={},tableFilterInputs=new Map();let renderedTab;
    const tableColumns=[['research_group','研究组'],['short_name','论文简称'],['task_output','具体解决／生成什么'],['datasets','数据集与开放性'],['method','方法'],['year','年份'],['poi_usage','POI 使用／处理'],['building_usage','建筑信息使用／处理'],['od_generation','推理无需目标区域历史 OD？']];
    // Keep controls outside the rerendered result so typing retains focus, selection and IME state.
    const tableTools=make('section',undefined,'radar-table-tools');tableTools.hidden=true;tableTools.setAttribute('aria-label','文献表显示与按列筛选');research.insertBefore(tableTools,content);
    const tableViewTools=make('div',undefined,'radar-toolbar'),pageLabel=make('label','显示 '),pageSize=make('select');pageSize.id='field-radar-table-size';pageSize.setAttribute('aria-label','文献表显示篇数');
    for(const [value,label]of [['all','全部文献'],['20','每页 20 篇'],['50','每页 50 篇'],['100','每页 100 篇']]){const o=make('option',label);o.value=value;pageSize.append(o);}pageSize.value=tableSize;pageSize.addEventListener('change',()=>{tableSize=pageSize.value;offset=0;render();});pageLabel.append(pageSize);
    const exportLabel=make('label','复制／导出范围 '),exportScope=make('select');exportScope.id='field-radar-table-export-scope';exportScope.setAttribute('aria-label','文献表导出范围');for(const [value,label]of [['all','全部筛选结果'],['page','当前显示页']]){const o=make('option',label);o.value=value;exportScope.append(o);}exportScope.addEventListener('change',()=>{tableExportScope=exportScope.value;render();});exportLabel.append(exportScope);
    tableViewTools.append(pageLabel,exportLabel,button('清空列筛选与排序',()=>{clearTableFilters();offset=0;render();},'field-radar-table-clear'));tableTools.append(tableViewTools);
    const columnDisclosure=make('details',undefined,'radar-column-disclosure');columnDisclosure.id='field-radar-column-filters';
    const columnLabel=make('summary','按列筛选');columnDisclosure.append(columnLabel);tableViewTools.append(columnDisclosure);
    const columnFilters=make('form',undefined,'radar-table-column-filters');columnFilters.addEventListener('submit',event=>event.preventDefault());
    for(const [key,label]of tableColumns){const wrapper=make('label',label),input=make(key==='od_generation'?'select':'input');input.id='field-radar-table-filter-'+key;input.setAttribute('aria-label','按'+label+'筛选');
      if(key==='od_generation'){for(const [value,name]of [['','全部判定'],['yes','是（已核验）'],['no','否（已核验）'],['unknown','未知／待核／冲突']]){const o=make('option',name);o.value=value;input.append(o);}}
      else{input.type='search';input.maxLength=500;input.placeholder='包含文字…';}
      const update=()=>{tableFilters[key]=input.value;offset=0;render();};input.addEventListener(key==='od_generation'?'change':'input',event=>{if(!event.isComposing)update();});input.addEventListener('compositionend',update);wrapper.append(input);columnFilters.append(wrapper);tableFilterInputs.set(key,input);
    }columnDisclosure.append(columnFilters);
    function clearTableFilters(){for(const input of tableFilterInputs.values())input.value='';for(const key of Object.keys(tableFilters))delete tableFilters[key];tableSort='';tableDirection='asc';}

    const availableTableAnalysis=()=>analysisRequest&&analysis?.status==='complete'&&analysis.topic_revision===revision&&analysis.draft?.paper_comparisons?.length;
    const selectedTableAnalysis=()=>useTableAnalysis&&availableTableAnalysis()?analysisRequest:null;
    const tableScope=()=>JSON.stringify([current?.topic.id,revision,query,task,year,offset,tableSize,tableFilters,tableSort,tableDirection,selectedTableAnalysis(),relationPaperIds]);
    const tableArgs=()=>{const request=selectedTableAnalysis();return {id:current.topic.id,expected_revision:revision,filters:{query,task,year},column_filters:{...tableFilters},sort_by:tableSort,sort_direction:tableDirection,offset,limit:tableSize==='all'?100:Number(tableSize),all:tableSize==='all',...(relationPaperIds!==null?{paper_ids:relationPaperIds}:{}),...(request?{analysis_request_id:request}:{})};};
    function currentTable(){return tablePreview?.scope===tableScope()?tablePreview.result:null;}
    function cancelTableLoad(){
      if(!tableLoad)return;
      clearTimeout(tableLoad.timer);
      tableLoad.controller.abort();
      tableLoad=null;
    }
    function syncTable(){
      if(!opened||!current||tab!=='table'){cancelTableLoad();return;}
      const scope=tableScope();
      if(tableLoad?.scope===scope)return;
      cancelTableLoad();
      if(tableFailure?.scope!==scope)tableFailure=null;
      if(currentTable()||tableFailure?.scope===scope)return;
      const args=tableArgs(),request={scope,controller:new AbortController()};
      tableLoad=request;
      request.timer=setTimeout(async()=>{
        try{
          const result=await api('field_radar_table',args,{signal:request.controller.signal});
          if(tableLoad===request)tablePreview={scope,result};
        }catch(error){
          if(tableLoad===request)tableFailure={scope,message:error.message};
        }finally{
          if(tableLoad===request){tableLoad=null;render();}
        }
      },120);
    }
    async function copyTable(){
      let result=currentTable();if(!result||tableBusy)return;const ticket=epoch,scope=tableScope(),all=tableExportScope==='all',args=tableArgs();tableBusy=true;
      const copyResult=async()=>{if(all&&(args.offset||result.has_more))result=await api('field_radar_table',{...args,offset:0,all:true});if(ticket!==epoch||scope!==tableScope())throw Error('筛选条件已改变，请重新复制。');return result;};
      try{
        // Promise-backed ClipboardItems retain the originating click's clipboard permission.
        if(navigator.clipboard?.write&&window.ClipboardItem){const ready=copyResult();await navigator.clipboard.write([new ClipboardItem({'text/html':ready.then(r=>new Blob([r.clipboard_html||r.html],{type:'text/html'})),'text/plain':ready.then(r=>new Blob([r.clipboard_tsv||r.tsv],{type:'text/plain'}))})]);if(ticket===epoch&&scope===tableScope())message('已复制 '+result.count+' / '+result.total+' 篇富文本表格和 TSV，可粘贴到 Slides。');}
        else if(navigator.clipboard?.writeText){await copyResult();await navigator.clipboard.writeText(result.clipboard_tsv||result.tsv);if(ticket===epoch&&scope===tableScope())message('已复制 '+result.count+' / '+result.total+' 篇 TSV。可先粘贴到电子表格再复制到 Slides。');}
        else throw Error('当前浏览器不能写剪贴板。请导出 HTML 或 TSV 后复制。');
      }catch(error){if(ticket===epoch)message('复制未完成：'+error.message+'。可导出 HTML / TSV。',true);}finally{tableBusy=false;if(ticket===epoch)render();}
    }
    async function exportTable(format){
      if(!currentTable()||tableBusy)return;const ticket=epoch,scope=tableScope(),args=tableArgs();if(tableExportScope==='all'){args.offset=0;args.all=true;}tableBusy=true;render();
      try{const result=await api('field_radar_table_export',{...args,format});if(ticket!==epoch||scope!==tableScope())return;const url=new URL(result.download_url,window.location.href);if(url.origin!==window.location.origin||url.username||url.password||!url.pathname.includes('/field-radar-export/'))throw Error('表格下载地址无效。');const a=make('a');a.href=url.href;a.download=current.topic.id+'-table.'+(format==='markdown'?'md':format);a.click();message('已生成 '+result.count+' / '+result.total+' 篇文献的 '+format.toUpperCase()+'，下载已发起。完整证据保留在本机同名 JSON。');}
      catch(error){if(ticket===epoch)message(error.message,true);}finally{tableBusy=false;if(ticket===epoch)render();}
    }
    function renderTable(){
      content.append(make('p','九列文献表复用当前主题、筛选与保存证据。判定标准：生成 OD 流量，推理目标区域时不使用其历史 OD；训练阶段使用历史 OD 可以。评估真值不等于推理输入，补全／校准若需要目标区域 OD 则不符合。缺证据显示未知。','radar-notice'));
      const controls=make('div',undefined,'radar-toolbar');const label=make('label'),check=make('input');check.type='checkbox';check.checked=Boolean(selectedTableAnalysis());check.id='field-radar-table-use-analysis';const available=availableTableAnalysis();check.disabled=tableBusy||!available;check.addEventListener('change',()=>{useTableAnalysis=check.checked;offset=0;render();});label.append(check,document.createTextNode('使用已保存 AI 表格草稿（待核对）'));controls.append(label);
      controls.append(button('查看联动桑基图',()=>{tab='relations';render();},'field-radar-table-relations'));if(relationPaperIds!==null)controls.append(button('清除桑基图选择（'+relationPaperIds.length+' 篇）',()=>{clearRelationSelection();offset=0;render();},'field-radar-table-clear-relations'));
      const ai=button('AI 整理证据／查询状态',()=>{tab='analysis';render();},'field-radar-table-ai');controls.append(ai);
      const result=currentTable(),copy=button(tableExportScope==='all'?'复制全部筛选结果到 Slides':'复制当前页到 Slides',()=>void copyTable(),'field-radar-table-copy');copy.disabled=tableBusy||!result;controls.append(copy);
      for(const format of ['html','tsv','csv','markdown']){const download=button((tableExportScope==='all'?'导出全部筛选结果 ':'导出当前页 ')+format.toUpperCase(),()=>void exportTable(format),'field-radar-table-'+format);download.disabled=tableBusy||!result;controls.append(download);}content.append(controls);
      content.append(make('p','表格默认显示当前主题的全部已保存文献，不要求先做 AI 分析。单次 AI 整理的 20 篇预算不限制查看、筛选或导出；未覆盖、未知和待核项保留原状态。','muted'));
      if(!result){
        const failed=tableFailure?.scope===tableScope()?tableFailure:null;
        const note=make('p',failed?`文献表读取失败：${failed.message}`:'正在载入文献表…','radar-empty');
        note.setAttribute('role','status');
        if(failed)note.append(button('重试读取',()=>{tableFailure=null;render();}));
        content.append(note);return;
      }
      if(!result.rows.length){content.append(make('p','当前筛选没有匹配的文献。','radar-empty'));return;}
      for(const warning of result.warnings||[])content.append(make('p',String(warning),'radar-warning'));
      const wrap=make('div',undefined,'radar-table-scroll');wrap.tabIndex=0;wrap.setAttribute('role','region');wrap.setAttribute('aria-label','文献对照表，可横向滚动');const table=make('table',undefined,'radar-literature-table');const head=make('thead'),headRow=make('tr');for(const column of result.columns){const cell=make('th');cell.scope='col';cell.setAttribute('aria-sort',tableSort===column.key?(tableDirection==='asc'?'ascending':'descending'):'none');const sort=button(column.label+(tableSort===column.key?(tableDirection==='asc'?' ↑':' ↓'):''),()=>{tableDirection=tableSort===column.key&&tableDirection==='asc'?'desc':'asc';tableSort=column.key;offset=0;render();});sort.title='按'+column.label+'排序';cell.append(sort);headRow.append(cell);}head.append(headRow);table.append(head);
      const body=make('tbody'), sources=new Map((result.sources||[]).map(source=>[source.id,source])), papers=new Map(current.papers.map(paper=>[paper.id,paper]));
      for(const row of result.rows){
        const tr=make('tr');
        for(const value of row.values)tr.append(make('td',value));
        const evidence=make('tr',undefined,'radar-literature-evidence'),cell=make('td');
        cell.colSpan=result.columns.length;
        const details=make('details');
        details.open=true;
        details.append(make('summary',`本行依据 · ${row.source_ids.length} 条来源`));
        details.append(make('p',row.evidence_scope,'muted'));
        if(openAbstract)details.append(abstractButton(row.paper_id,papers.get(row.paper_id)?.title));
        details.append(button('在桑基图定位此篇',()=>{tab='relations';render();ensureRelations().focusPaper(row.paper_id);}));
        if(row.source_ids.length){
          const names=row.source_ids.slice(0,8).map(id=>(sources.get(id)?.title||id).slice(0,180));
          const remaining=row.source_ids.length-names.length;
          details.append(make('p',names.join('；')+(remaining?`；另有 ${remaining} 条见本页来源`:'')));
        }
        cell.append(details);evidence.append(cell);body.append(tr,evidence);
      }
      table.append(body);wrap.append(table);content.append(wrap);
      content.append(make('p',`已显示 ${result.count} / ${result.total} 篇筛选结果 · 主题共 ${result.corpus_total??current.papers.length} 篇 · 主题版本 ${String(result.topic_revision).slice(0,8)} · ${selectedTableAnalysis()?'AI 草稿，未核验':'保存的结构化证据'}`,'muted'));
      refs(result.source_ids,content,true);if(tableSize!=='all')pager(result.total,content,Number(tableSize));
    }
    function message(value, error = false) { status.textContent = value; status.classList.toggle('error', error); }
    function options(node, values, first) { node.replaceChildren(); for (const value of ['', ...values]) { const o = make('option', value || first); o.value = value; node.append(o); } }
    function fillFilters() { options(taskSelect, [...new Set((current?.papers || []).flatMap(p => list(p.task)))].sort(), '全部任务'); options(yearSelect, [...new Set((current?.papers || []).map(p => p.year).filter(Boolean))].sort((a,b) => b-a), '全部年份'); taskSelect.value = task; yearSelect.value = year; }
    function refs(ids, parent, open=false) {
      if (!ids?.length) { parent.append(make('p', '未附可核验来源，保留为待核线索。', 'radar-warning')); return; }
      const details = make('details', undefined, 'radar-sources'); details.open=open; details.append(make('summary', `依据 · ${ids.length} 条来源`));
      for (const id of ids) { const source = current?.sources?.find(s => s.id === id); if (!source) { details.append(make('p', `${id}：来源缺失`, 'radar-warning')); continue; } const row = make('div', undefined, 'radar-source'); const href = safeURL(source.url); if (href) { const a = make('a', source.title || id); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; row.append(a); } else row.append(make('strong', source.title || id)); row.append(make('p', `${source.evidence_level || '层级未注明'} · 核验 ${source.accessed_at || '日期未注明'}${source.published_at ? ` · 来源日期 ${source.published_at}` : ''}`, 'muted')); if (source.excerpt) row.append(make('p', source.excerpt)); details.append(row); } parent.append(details);
    }
    function pager(total, target, size=20) { const p = make('div', undefined, 'radar-pager'); const previous = button('上一页', () => { offset = Math.max(0, offset - size); render(); }), next = button('下一页', () => { offset += size; render(); }); previous.disabled = !offset; next.disabled = offset + size >= total; p.append(previous, make('span', `${total ? offset + 1 : 0}–${Math.min(offset + size, total)} / ${total}`), next); target.append(p); }
    async function openLinked(candidate, knowledge = false) {
      const ticket = epoch; try { const result = await (knowledge ? onKnowledge?.(candidate.id) : onOpenPaper?.(candidate.id)); if (result !== false && ticket === epoch) hide(); } catch (error) { message(error.message, true); }
    }
    function abstractButton(id,title){
      const control=button('摘要',()=>void openAbstract({id,topic_id:current.topic.id,expected_revision:revision},title));
      control.setAttribute('aria-haspopup','dialog');
      return control;
    }
    function libraryActions(paper, box) {
      const match = matches.get(paper.id); if (!match) { const b = button('在本库匹配', () => void matchPapers([paper])); b.disabled = matching; box.append(b); return; }
      const labels = { matched: match.candidates?.[0]?.match_basis === 'doi' ? '本库 DOI 精确匹配' : '本库同题名候选，需核对版本', ambiguous: '候选需核对：重复版本或题名不完整', unmatched: '本次范围未找到', incomplete: '匹配范围未完整读取' }; box.append(make('span', labels[match.status] || match.status, 'radar-badge'));
      for (const candidate of match.candidates || []) { const row = make('div', undefined, 'radar-library-link'); row.append(make('span', `${candidate.title || candidate.id} · ${candidate.match_basis || '候选'}`)); row.append(button('打开本库文献', () => void openLinked(candidate))); if (onKnowledge) row.append(button('知识笔记', () => void openLinked(candidate, true))); box.append(row); }
    }
    function structured(value,depth=0){
      const box=make('div',undefined,'radar-structured');if(depth>7){box.textContent='内容层级较深，请导出查看。';return box;}
      if(Array.isArray(value)){for(const row of value)box.append(structured(row,depth+1));return box;}
      if(value&&typeof value==='object'){const names={name:'名称',place:'地区',period:'时间',reported_trajectories:'报告轨迹数量',mean_time_min:'平均时间（分钟）',mean_distance_km:'平均距离（公里）',details:'说明',section:'原文位置',metrics:'指标',split:'划分与条件',limitations:'局限',spatial_unit:'空间单元',input:'输入',output:'输出',forecast_horizon:'时间语义',summary:'贡献',kind:'依据类型',citation_count:'引用数',adoption_verified:'应用核验'};for(const [key,child]of Object.entries(value)){if(key==='source_ids'){refs(child,box);continue;}const line=make('div',undefined,'radar-data-line');line.append(make('strong',(names[key]||key)+'：'));if(child&&typeof child==='object')line.append(structured(child,depth+1));else line.append(make('span',child==null?'未报告':String(child)));box.append(line);}return box;}
      box.textContent=value==null?'未报告':String(value);return box;
    }
    function paperCard(p) { const card = make('article', undefined, 'radar-card radar-paper'); const top = make('div', undefined, 'radar-card-meta'); top.append(make('span', p.year || '年份待核', 'radar-year'), make('span', text(p.task) || '任务待核', 'radar-badge')); card.append(top, make('h3', p.title || p.id), make('p', text(p.authors) || '作者待核', 'muted'));
      for (const [field, label] of [['method','方法'], ['summary','工作内容'], ['input','输入'], ['output','输出'], ['dataset','数据'], ['limitations','边界'], ['organization_at_publication','发表时单位']]) if (p[field]) { const row = make('p'); row.append(make('strong', `${label}：`), make('span', text(p[field]))); card.append(row); }
      for(const [field,label]of [['definition','任务定义'],['datasets','实验数据'],['evaluation','评估与划分'],['task_axes','建模对象与条件'],['impact','贡献与影响']])if(p[field]){const details=make('details',undefined,'radar-data-details');details.append(make('summary',label),structured(p[field]));card.append(details);}
      if(p.uncertainty)card.append(make('p',p.uncertainty,'radar-warning'));
      card.append(make('p', `个人阅读状态：${({read:'用户已标记已读',unread:'未读','needs-reading':'未确认（不限制 AI 分析）'})[p.reading_status] || '未确认'} · ${p.evidence_scope || '题录 / 摘要级来源；快速分析与个人阅读状态分别记录'}`, 'radar-reading'));
      refs(p.source_ids, card); const actions = make('div', undefined, 'radar-paper-actions'); if(openAbstract)actions.append(abstractButton(p.id,p.title)); libraryActions(p, actions); const href = safeURL(p.url || (p.doi ? `https://doi.org/${p.doi}` : '')); if (href) { const a = make('a', '论文来源 ↗', 'button subtle'); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; actions.append(a); } card.append(actions); return card;
    }
    function renderOverview(papers) {
      const notice = make('div', undefined, 'radar-notice'); notice.append(make('strong', current.topic.question || current.topic.title), make('p', text(current.topic.scope) || '这是有来源的研究地图，不声称穷尽领域。')); content.append(notice);
      const claims = current.claims || []; if (claims.length) { const box = make('div', undefined, 'radar-grid'); for (const claim of claims.slice(0, claimLimit)) { const c = make('article', undefined, 'radar-card'); c.append(make('p', claim.text || claim.summary), make('span', claim.confidence || '待核', 'radar-badge')); refs(claim.source_ids, c); box.append(c); } content.append(box); if (claims.length > claimLimit) content.append(button('继续显示论断（'+claimLimit+' / '+claims.length+'）',()=>{claimLimit+=40;render();})); }
      const heading = make('div', undefined, 'radar-section-heading'); const match = button('匹配本页文献', () => void matchPapers(papers.slice(offset, offset + 20)), 'field-radar-match'); match.disabled = matching || !papers.length; heading.append(make('h2', `研究路线与作品 · ${papers.length}`), match); content.append(heading); const grid = make('div', undefined, 'radar-grid'); for (const p of papers.slice(offset, offset + 20)) grid.append(paperCard(p)); content.append(grid); pager(papers.length, content);
    }
    function renderPeople(papers) {
      const paperIds = new Set(papers.map(p => p.id)); const people = selectViewRows(current,'scholars',{query,task,year});
      content.append(make('p', '身份核验、发表时单位与当前任职分开；共同发表不证明稳定团队。年份只表示当前收录作品区间。', 'radar-notice'));
      const grid = make('div', undefined, 'radar-grid'); for (const s of people.slice(offset, offset + 20)) { const card = make('article', undefined, 'radar-card'); card.append(make('h2', s.name), make('p', text(s.aliases), 'muted'), make('span', s.identity_status || '身份待核', 'radar-badge')); card.append(make('p', `机构记录：${text(s.organization) || '未确认'}${s.organization_as_of ? `（${s.organization_as_of}）` : '（适用日期待核）'}`)); if (s.research_interests) card.append(make('p', text(s.research_interests))); if (s.identity_note) card.append(make('p', s.identity_note, 'radar-warning')); refs(s.source_ids, card);
        const contributions = make('ol', undefined, 'radar-contributions'); for (const c of list(s.contributions).filter(c => !task && !year || paperIds.has(c.paper_id))) { const item = make('li'); const paper = current.papers.find(p => p.id === c.paper_id); item.append(make('strong', `${c.year || paper?.year || '?'} · ${paper?.title || c.title || '作品待核'}`), make('p', c.summary || '贡献待核')); refs(c.source_ids || paper?.source_ids, item); if (paper) libraryActions(paper, item); contributions.append(item); } card.append(contributions); if (s.impact) { card.append(make('h3','影响与贡献'), make('p', text(s.impact))); } grid.append(card); } content.append(grid); pager(people.length, content);
    }
    function renderEvidence() {
      content.append(make('p', '来源层级与核验日期不等于研究完成日期。缺失不是零，近期作品不等于当前兴趣证明。', 'radar-notice'));
      const gaps = [...list(current.topic.gaps), ...list(current.gaps), ...(current.scholars || []).filter(s => !['verified','verified-metadata','verified-official'].includes(s.identity_status)).map(s => `${s.name}：${s.identity_note || '作者身份或当前任职仍需核验'}`)]; if (gaps.length) { const box = make('section', undefined, 'radar-card'); box.append(make('h2', '待核与下一步')); const ul = make('ul'); for (const gap of gaps) ul.append(make('li', text(gap))); box.append(ul); content.append(box); }
      const sources = (current.sources || []).filter(s => !query || [s.title, s.url, s.evidence_level].join(' ').toLocaleLowerCase().includes(query.toLocaleLowerCase())); for (const s of sources.slice(offset, offset + 20)) { const box = make('article', undefined, 'radar-card'); box.append(make('strong', s.id)); refs([s.id], box); box.querySelector('details').open = true; content.append(box); } pager(sources.length, content);
    }
    function researchRow(row, label) {
      const card=make('article',undefined,'radar-card');card.append(make('h3',row.name||row.title||row.label||label));
      for(const [field,caption] of [['text','论述'],['definition','定义'],['distinguishes_from','区分'],['question','问题'],['focus','研究重点'],['time','时间'],['place','地点'],['location','地点'],['group','研究组'],['institution','机构'],['collaborators','合作对象'],['datasets','数据'],['relations','关系'],['relation','关系类型'],['relationship','关系描述'],['section','原文位置'],['status','证据状态'],['evidence_scope','覆盖范围'],['relationship_type','关系性质'],['limitations','边界']])if(row[field]){const p=make('p');p.append(make('strong',caption+'：'),make('span',text(row[field])));card.append(p);}
      if(row.not_a_verified_current_lab)card.append(make('p','这是按研究主题组织的论文分组，不是已核验的现任实验室成员关系。','radar-warning'));
      if(row.source_ids)refs(row.source_ids,card);
      const people=list(row.scholar_ids).map(id=>current.scholars.find(s=>s.id===id)?.name||id);if(people.length)card.append(make('p','涉及学者：'+people.join(' · '),'muted'));
      for(const id of [...new Set([...list(row.paper_ids),...list(row.source_paper_id),...list(row.target_paper_id)])]){const p=current.papers.find(p=>p.id===id);if(!p)continue;const b=button((p.year||'?')+' · '+p.title,()=>{query=p.title;search.value=query;task=year='';taskSelect.value=yearSelect.value='';tab='timeline';offset=0;render();});card.append(b);}
      return card;
    }
    function renderLines(){
      content.append(make('p','区分任务定义、研究对象与评价条件；同名任务不代表相同设定。研究者、历史署名机构和主题分组分别保留来源。','radar-notice'));
      const groups=[['概念与定义',current.concepts],['概念区分',current.distinctions],['研究脉络',current.research_lines],['研究分组',current.groups],['机构记录',current.organizations],['有来源的关系',current.relationships||current.relations],['方法沿革',current.method_lineage]];
      for(const [label,allRows] of groups){const rows=filterResearchRecords(current,allRows,{query,task,year});if(!rows.length)continue;content.append(make('h2',label));const grid=make('div',undefined,'radar-grid');let shown=0;const more=button('继续显示',()=>append());function append(){for(const row of rows.slice(shown,shown+40))grid.append(researchRow(row,label));shown=Math.min(rows.length,shown+40);more.hidden=shown>=rows.length;more.textContent='继续显示（'+shown+' / '+rows.length+'）';}append();content.append(grid,more);}
    }
    const analysisKey=()=>current?'knowledge-draft:field-radar:'+current.topic.id:null;
    async function restoreAnalysis(){analysis=null;analysisRequest=null;useTableAnalysis=false;if(!current)return;const ticket=epoch;try{const saved=await persistence?.get(analysisKey());if(ticket!==epoch)return;analysisRequest=saved?.request_id||null;if(analysisRequest){const result=await api('field_radar_analysis_get',{id:current.topic.id,request_id:analysisRequest});if(ticket!==epoch)return;analysis=result;}}catch(error){if(ticket===epoch)message('已保存分析暂不可读：'+error.message,true);}if(ticket===epoch&&['analysis','table'].includes(tab))render();}
    async function analyze({fresh=false,read=false}={}){
      if(analyzing||!current)return;analyzing=true;const ticket=epoch,topicId=current.topic.id,topicRevision=revision;try{
        if(fresh)analysisRequest=null;if(!analysisRequest)analysisRequest=crypto.randomUUID();
        await persistence?.put(analysisKey(),{request_id:analysisRequest});await persistence?.flush();if(ticket!==epoch)return;
        message(read?'正在查询已保存的分析状态…':'正在调用 DSH 模型分析当前主题证据…');render();
        const result=await api(read?'field_radar_analysis_get':'field_radar_analyze',{id:topicId,expected_revision:topicRevision,request_id:analysisRequest});if(ticket!==epoch)return;analysis=result;
        message(result.status==='complete'?'AI 分析已保存。研究结论保留为待核对推断，不覆盖原有证据。':result.status==='pending'?'分析仍在进行或上次结果未确认；查询状态不会重复调用模型。':result.error||'尚无已完成分析。');
      }catch(error){if(ticket===epoch){message(error.message,true);analysis={status:'uncertain',error:error.message};}}finally{analyzing=false;if(ticket===epoch)render();}
    }
    function renderAnalysis(){
      content.append(make('div','快速构建学术视野：直接让 AI 分析当前主题的来源、论文与研究者。个人阅读状态不限制分析。只发送已保存的主题证据，不自动下载全文；需要全文时可从本库原有「后台整理」获得分析后作为证据导入。','radar-notice'));
      const controls=make('div',undefined,'radar-toolbar');const run=button('AI 分析当前证据',()=>void analyze(),'field-radar-analyze');run.disabled=analyzing||!!analysisRequest;controls.append(run);
      if(analysisRequest){const check=button('查询分析状态',()=>void analyze({read:true}),'field-radar-analysis-check');check.disabled=analyzing;controls.append(check);if(!analyzing&&['complete','failed','missing'].includes(analysis?.status)){const again=button('重新分析（再次调用模型）',()=>void analyze({fresh:true}),'field-radar-analysis-new');controls.append(again);}}content.append(controls);
      if(!analysis){content.append(make('p',analyzing?'正在分析…':'还没有 AI 分析结果。当前主题证据就绪后点击开始。','radar-empty'));return;}
      if(analysis.topic_revision&&analysis.topic_revision!==revision)content.append(make('p','这个结果基于较早证据版本。原结果保留，可明确重新分析。','radar-warning'));
      if(analysis.status!=='complete'){content.append(make('p',analysis.error||('状态：'+analysis.status),'radar-warning'));return;}
      const draft=analysis.draft;if(draft.paper_comparisons?.length)content.append(button('查看 AI 文献表草稿（'+draft.paper_comparisons.length+' 篇）',()=>{useTableAnalysis=true;tab='table';offset=0;render();},'field-radar-analysis-table'));content.append(make('h2',draft.title),make('p',draft.summary),make('p','AI 推断 · 待核对 · '+(analysis.model?.provider||'')+' / '+(analysis.model?.model||'')+' · '+(analysis.completed_at||''),'muted'));
      for(const [key,label] of [['concepts','概念定义'],['distinctions','概念区分'],['research_lines','研究脉络'],['relations','人物、机构与数据关系'],['gaps','证据缺口']]){if(!draft[key]?.length)continue;content.append(make('h2',label));const grid=make('div',undefined,'radar-grid');for(const row of draft[key])grid.append(researchRow(row,label));content.append(grid);}
    }
    function render() {
      if (!alive) return; tableTools.hidden=!['table','relations'].includes(tab)||!current;relationDensityBar.hidden=tab!=='relations';relationDensityBar.style.display=tab==='relations'?'':'none';exportScope.disabled=tableBusy;syncTable(); for (const [id, b] of tabButtons) b.setAttribute('aria-pressed', String(id === tab)); filters.hidden = ['legacy','analysis'].includes(tab); content.hidden = ['legacy','relations'].includes(tab); legacyRoot.hidden = tab !== 'legacy'; relationsRoot.hidden=tab!=='relations'; summary.replaceChildren();
      chartTools.hidden=!current||tab==='legacy';chartToolsLabel.hidden=tab==='charts';
      if(tab!==renderedTab){chartTools.open=tab==='charts';renderedTab=tab;}
      const activeColumns=Object.values(tableFilters).filter(value=>value.trim()).length;
      columnLabel.textContent=activeColumns?`按列筛选 · ${activeColumns} 项`:'按列筛选';
      relationsView?.updateContext(relationContext());
      if (current) { summary.append(make('h2', current.topic.title), make('p', `${current.papers.length} 篇收录作品 · ${current.scholars.length} 位学者 · ${current.sources.length} 条来源 · ${current.topic.as_of || current.topic.updated_at || '时间以各条来源为准'}`, 'muted')); } else summary.append(make('p', '选择一个研究主题，或导入有来源的研究 JSON。完整雷达保留原有全名单数据。', 'muted'));
      if(tab==='relations'){summary.append(make('p','共享论文身份与筛选；原始主题、关系分类及来源分别保留。未在图中的论文仍保留在文献表。','radar-notice'));ensureRelations();return;}
      if (tab === 'legacy') return; content.replaceChildren(); if (!current) { content.append(make('p', '尚未载入研究主题。', 'radar-empty')); return; }
      const papers = filteredPapers(current, { query, task, year }); if (tab === 'overview') renderOverview(papers); else if (tab === 'charts') renderCharts(papers); else if (tab === 'table') renderTable(); else if (tab === 'people') renderPeople(papers); else if (tab === 'timeline') { content.append(make('p', '按收录作品年份排列。最早收录不等于开始研究，最近收录不等于停止研究。', 'radar-notice')); const sorted = [...papers].sort((a,b) => (b.year || 0) - (a.year || 0)); for (const p of sorted.slice(offset, offset+20)) content.append(paperCard(p)); pager(sorted.length, content); } else if (tab === 'lines') renderLines(); else if (tab === 'analysis') renderAnalysis(); else renderEvidence();
    }
    async function loadTopics(loadSelection = true) {
      if (loading) return; loading = true; const ticket = epoch; refresh.disabled = true; message('正在读取本机研究主题…'); try { const result = await api('field_radar_list', { offset: topicOffset, limit: 20 }); if (ticket !== epoch || !alive) return; topics = result.topics || []; topicNext = result.next_offset ?? null; topicPrev.disabled = !topicOffset; topicMore.disabled = topicNext === null; choose.replaceChildren(); for (const t of topics) { const o = make('option', t.topic.title); o.value = t.topic.id; choose.append(o); } if (current && topics.some(t => t.topic.id === current.topic.id)) choose.value = current.topic.id; if ((loadSelection || !current || !topics.some(t => t.topic.id === current.topic.id)) && choose.value) await loadTopic(choose.value); else { message(topics.length ? '主题已载入。点击主题查看证据。' : '尚无研究主题，可导入 JSON；完整雷达独立保留原快照。'); render(); } } catch (error) { if (ticket === epoch) message(error.message, true); } finally { loading = false; refresh.disabled = false; }
    }
    async function loadTopic(id) { const ticket = ++epoch; cancelTableLoad(); message('正在载入研究主题…'); try { const record = await api('field_radar_get', { id }); if (ticket !== epoch || !alive) return; if (!record.document) throw Error('这个研究主题不存在，请刷新主题列表。'); current = record.document; revision = record.revision; relationPaperIds=null;clearTableFilters();tableFailure=null; chartOffset=0; claimLimit=40; matches = new Map(); offset = 0; query = task = year = ''; search.value = ''; fillFilters(); void restoreAnalysis(); render(); message('已载入本机证据快照。可据此自动分析研究脉络；各条来源标明实际证据范围。'); } catch (error) { if (ticket === epoch) {message(error.message, true);render();} } }
    async function matchPapers(papers) { if (matching || !papers.length) return; matching = true; const ticket = epoch; message('仅匹配当前候选的本库题录…'); render(); try { const result = await api('field_radar_match', { papers: papers.slice(0,20).map(p => ({ id:p.id, title:p.title, doi:p.doi, ...(p.local_paper_id?{local_paper_id:p.local_paper_id}:{}) })), limit:20 }); if (ticket !== epoch) return; for (const match of result.matches || []) matches.set(match.paper_id, match); message('匹配完成。多个版本或题名候选保持可核对，不自动合并。'); } catch (error) { if (ticket === epoch) message(error.message, true); } finally { matching = false; if (ticket === epoch) render(); } }
    async function loadLegacy() { if (legacy || legacyData || legacyLoading) return; legacyLoading=true; const ticket = epoch; legacyRoot.replaceChildren(make('p', '正在读取完整学者雷达快照…', 'radar-empty')); try { const result = await api('field_radar_snapshot_get'); if (!opened || ticket !== epoch || !alive) return; legacyData = result.snapshot; if (!legacyData) throw Error('尚未导入原有学者雷达快照。请从原快照导入到当前资料库。'); if (!window.PaperFieldRadarLegacy) throw Error('完整雷达界面未加载，请刷新插件。'); legacy = window.PaperFieldRadarLegacy.create({ root:legacyRoot, data:legacyData, onSearchPaper: async p => { const owner=++legacyLookup,at=epoch;try{ const result = await api('field_radar_match', { papers:[{id:'legacy-selection',title:p.title,doi:p.doi}],limit:1 }); if(!opened||at!==epoch||owner!==legacyLookup)return; const match = result.matches?.[0]; const old = legacyRoot.querySelector('.radar-legacy-match'); old?.remove(); const box = make('section', undefined, 'radar-legacy-match radar-card'); box.append(make('h3', p.title)); if (!match?.candidates?.length) box.append(make('p', '本次匹配范围未找到；可从原文献导入入口补充。')); for (const c of match?.candidates || []) box.append(button(`打开本库：${c.title}`, () => void openLinked(c))); legacyRoot.prepend(box); box.scrollIntoView?.({block:'nearest'}); }catch(error){if(opened&&at===epoch&&owner===legacyLookup)message(error.message,true);} }, onOpenPaper: id => openLinked({id}) }); } catch (error) { legacyData = null; if (ticket === epoch) legacyRoot.replaceChildren(make('p', error.message, 'radar-warning'), button('重试读取快照', () => void loadLegacy())); } finally {legacyLoading=false;} }
    choose.addEventListener('change', () => void loadTopic(choose.value));
    upload.addEventListener('change', async () => { const file = upload.files?.[0]; if (!file || importing) return; importing = true; importButton.disabled = true; const ticket = epoch; try { if (file.size > 4 * 1024 * 1024) throw Error('研究 JSON 超过 4 MiB，请拆分主题。'); const document = JSON.parse(await file.text()); if (!document.topic?.id) throw Error('缺少 topic.id。'); const existing = await api('field_radar_get',{id:document.topic.id}); if (existing.document && !window.confirm('这个主题已存在。更新会保存新版本并保留旧快照，是否继续？')) return; if (ticket !== epoch) return; const result = await api('field_radar_import', { document, expected_revision:existing.revision }); if (ticket !== epoch) return; const importedId=result.document.topic.id; ++epoch; current=null;matches=new Map();analysis=null;analysisRequest=null;query=task=year='';offset=0;search.value='';topicOffset=0; await loadTopics(false); if(current?.topic.id!==importedId)await loadTopic(importedId); choose.value=importedId; render(); message('研究主题已保存到当前资料库。原论文与批注未修改。'); } catch (error) { if (ticket === epoch) message(error.message, true); } finally { importing=false; importButton.disabled=false; upload.value=''; } });
    async function showView(value,{focusId=null,refresh=false}={}){
      const previous=view;
      view=value==='graph'&&libraryGraph?'graph':'research';
      const graphActive=view==='graph';
      research.hidden=graphActive;
      views.hidden=!libraryGraph;
      researchView.setAttribute('aria-pressed',String(!graphActive));
      graphView?.setAttribute('aria-pressed',String(graphActive));
      if(libraryGraph)libraryGraph.element.hidden=!graphActive;
      if(previous!==view)host.scrollTop=0;
      if(refresh)(graphActive?graphView:libraryGraph?researchView:back).focus();
      if(!graphActive&&previous==='graph')libraryGraph.close();
      if(graphActive){
        if(previous!==view||focusId||refresh)await libraryGraph.open(focusId);
        return;
      }
      render();
      if(refresh||!current)await loadTopics();
      if(opened&&view==='research'&&tab==='legacy')await loadLegacy();
    }
    let opening=null;
    async function open({view:requestedView,focusId=null}={}){
      try{
        if(!opened&&opening)await opening;
        if(opened){if(requestedView)await showView(requestedView,{focusId});return;}
        const start=opening=(async()=>{
          if(await prepare?.()===false||!alive)return;
          opened=true;++epoch;loading=false;root.hidden=false;
          host.classList.add('field-radar-active');document.body.classList.add('has-field-radar');
          trigger.setAttribute('aria-expanded','true');
          await showView(requestedView||'research',{focusId,refresh:true});
        })();
        try{await start;}finally{if(opening===start)opening=null;}
      }catch(error){toast?.(error.message,true);message(error.message,true);}
    }
    function hide() {
      if(!opened)return;
      opened=false;cancelTableLoad();++epoch;++legacyLookup;
      if(view==='graph')libraryGraph.close();
      root.hidden=true;host.classList.remove('field-radar-active');document.body.classList.remove('has-field-radar');
      trigger.setAttribute('aria-expanded','false');trigger.focus?.();
    }
    root.addEventListener('keydown',event=>{if(event.key==='Escape'&&!['INPUT','TEXTAREA','SELECT'].includes(event.target.tagName)){event.preventDefault();hide();}});
    render(); return { open, hide, isOpen:()=>opened, loadTopic, state:()=>({opened,view,topic:current?.topic.id,tab,query,task,year,revision}), dispose(){hide();alive=false;if(relationDensityTimer){clearTimeout(relationDensityTimer);relationDensityTimer=null;}relationsView?.destroy();++epoch;legacy?.destroy?.();root.remove();trigger.remove();} };
  }
  /** Pure view-density budget: never touches analysis data, only visible dimension columns (2–10). */
  function relationDimensionIds(dimensionIds, mode = 'compact') {
    const list = Array.isArray(dimensionIds) ? [...new Set(dimensionIds.filter(id => typeof id === 'string'))] : [];
    const cap = mode === 'all' ? 10 : 6, minimum = Math.min(2, list.length);
    return list.slice(0, Math.max(minimum, Math.min(cap, list.length)));
  }
  return Object.freeze({create,safeURL,filteredPapers,relationDimensionIds});
})();
