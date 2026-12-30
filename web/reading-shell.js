'use strict';

/** Contextual office-style ribbon. It moves existing controls, keeping their handlers. */
window.PaperReadingShell = (() => {
  const readerToolsAvailable = new Set(['select','highlight','underline','strikeout','note','square','ink']);
  function placeMenu(disclosure, panel) {
    if (!disclosure?.open || !panel) return;
    const summary = disclosure.querySelector('summary');
    if (window.PaperFloatingWindows?.placeBelow) { window.PaperFloatingWindows.placeBelow(summary, panel); return; }
    const rect = summary?.getBoundingClientRect?.() || { left: 0, bottom: 0 };
    const width = panel.getBoundingClientRect?.().width || 280;
    const vw = window.innerWidth || 1024;
    const left = Math.max(8, Math.min(rect.left || 0, Math.max(8, vw - width - 8)));
    panel.style.position = 'fixed';
    panel.style.left = `${left}px`;
    panel.style.top = `${(rect.bottom || 0) + 4}px`;
  }
  function create({state, workbench, panels, reader, navigate, toast, contextChanged, persistence, diagnostics, saveInk, returnToInk, beforeToolChange, locateAnnotations, onAnnotationOrderChange, showReadingReturn, onAddSelectionToBoard, onHighlightWithNote, onQuickHighlight, onOpenLanguage}) {
    const $ = id => document.getElementById(id);
    const node = (tag, text, className) => { const n=document.createElement(tag);if(text)n.textContent=text;if(className)n.className=className;return n; };
    const button = (id, text, action) => {const n=node('button',text,'button subtle');n.type='button';n.id=id;n.addEventListener('click',action);return n;};
    const top=document.querySelector('.topbar'), workspace=document.querySelector('.workspace');
    const menus=[];
    const placeMenus=()=>{for(const {disclosure,panel} of menus)placeMenu(disclosure,panel);};
    const bindMenu=(disclosure,panel)=>{
      if(!disclosure||!panel)return;
      const toggle=()=>{if(!disclosure.open)return;for(const other of menus)if(other.disclosure!==disclosure)other.disclosure.open=false;placeMenu(disclosure,panel);};
      disclosure.addEventListener('toggle',toggle);menus.push({disclosure,panel,toggle});
    };
    let context='reader', tool='select', inkWidth=2, markup='highlight', focused=false, saveLayoutTimer=null, penOnly=false, darkPdf=false, bionic=false, appearanceTouched=false;
    let contextBox=null, workspaceEntryMenu=null, workspaceEntryPanel=null, ribbonMore=null, ribbonMorePanel=null, paperMore=null, paperMorePanel=null, ribbonExportLibrary=null;
    let ribbonGroups=[], toolbarGroups=[];
    const arrangeTopbarContext=()=>{
      if(!top)return;
      const brandGroup=top.querySelector?.('.brand-group');
      if(!contextBox)contextBox=top.querySelector?.('.topbar-context')||node('div',null,'topbar-context');
      if(contextBox.parentNode!==top){
        if(brandGroup?.nextSibling&&top.insertBefore)top.insertBefore(contextBox,brandGroup.nextSibling);
        else if(brandGroup?.after)brandGroup.after(contextBox);
        else top.append(contextBox);
      }
      const toolbarPaper=$('toolbar-paper');
      if(toolbarPaper&&toolbarPaper.parentNode!==contextBox)contextBox.append(toolbarPaper);
      const recentPanel=$('recent-papers-panel');
      if(recentPanel&&recentPanel.parentNode!==contextBox)contextBox.append(recentPanel);
    };
    function syncWorkbenchHeight(){
      if(!top)return;
      const height=top.getBoundingClientRect?.().height||top.offsetHeight||0;
      if(height>0)document.body.style.setProperty('--workbench-height',`${Math.ceil(height)}px`);
    }
    const workbenchHeightObserver=typeof window.ResizeObserver==='function'?new window.ResizeObserver(syncWorkbenchHeight):null;
    workbenchHeightObserver?.observe(top);
    function ensureWorkspaceEntryMenu(){
      const embedded=window.parent!==window||document.body.classList?.contains?.('dsh-embedded');
      const actions=document.querySelector('.topbar-actions');
      if(!embedded||!actions)return;
      if(!workspaceEntryMenu){
        workspaceEntryMenu=node('details',null,'workspace-entry-menu');
        workspaceEntryMenu.append(node('summary','工作台','button subtle'));
        workspaceEntryPanel=node('div',null,'workspace-entry-panel');workspaceEntryPanel.style.position='fixed';
        workspaceEntryMenu.append(workspaceEntryPanel);bindMenu(workspaceEntryMenu,workspaceEntryPanel);
      }
      for(const id of ['slides-open','board-open','latex-open']){const entry=$(id);if(entry)workspaceEntryPanel.append(entry);}
      const end=$('topbar-end');
      if(workspaceEntryMenu.parentNode!==actions){
        if(end?.parentNode===actions)actions.insertBefore(workspaceEntryMenu,end);else actions.append(workspaceEntryMenu);
      }
    }
    const annotationPalettes = window.PaperLibraryTheme?.annotationPalettes || {};
    let paletteName = document.documentElement.dataset.palette || 'system';
    const colorOverrides = new Map();
    const isPenTool = type => type === 'ink' || type === 'square';
    const colorPreference = (name, type) => `annotation:${name}:${isPenTool(type) ? 'ink' : 'text'}`;
    const annotationColor = (type = tool) => {
      const colors = annotationPalettes[paletteName];
      const style = type === 'select' ? markup : type;
      const defaultColor = colors ? (style === 'highlight' ? colors.highlight : colors.stroke) : (isPenTool(style) ? '#2455a4' : '#ffdb66');
      return colorOverrides.get(colorPreference(paletteName, style)) ?? defaultColor;
    };
    let autoMarkup=true, autoMarkupTouched=false;
    const QUICK_COLORS=window.PaperReaderModes?.QUICK_COLORS||[{color:'#ffdb66',name:'金黄'},{color:'#569976',name:'绿色'},{color:'#447dc4',name:'蓝色'},{color:'#df718b',name:'玫瑰'},{color:'#ed9c51',name:'橙色'},{color:'#9274bd',name:'紫色'}];
    const TOOL_NAMES={highlight:'高亮',underline:'下划线',strikeout:'删除线',note:'便笺',square:'矩形框',ink:'自由笔画',select:'选择'};
    function fallbackMachine(){
      const s={mode:'read',lensKind:null,pinned:false,tool:'select'};let color='#ffdb66';
      const copy=()=>({...s,color});
      return {get:copy,snapshot:copy,selectTool(t,{lock}={}){if(t==='select'||lock===false){s.mode='read';s.pinned=false;s.lensKind=null;s.tool=nextTool(t);}else{s.mode='locked';s.pinned=true;s.lensKind=null;s.tool=nextTool(t);}return copy();},unlock(){s.mode='read';s.pinned=false;s.lensKind=null;s.tool='select';return copy();},togglePin(){return s.pinned||s.mode==='locked'?this.unlock():this.selectTool(s.tool==='select'?'highlight':s.tool);},enterLens(k='translate'){s.mode='lens';s.lensKind=['translate','explain','ask'].includes(k)?k:'translate';s.pinned=false;s.tool='select';return copy();},lensResultDone:copy,setColor(c){if(typeof c==='string'&&c)color=c;return copy();}};
      function nextTool(t){return Object.hasOwn(TOOL_NAMES,t)?t:'select';}
    }
    const modeMachine=window.PaperReaderModes?.createModeMachine?window.PaperReaderModes.createModeMachine():fallbackMachine();
    function pillLabel(ms){
      if(window.PaperReaderModes?.pillText)return window.PaperReaderModes.pillText({...ms,color:annotationColor()});
      if(ms.mode==='lens'){const l=ms.lensKind==='translate'?'翻译镜头':ms.lensKind==='explain'?'解释镜头':'问 DSH 镜头';return `🔍 ${l}（选文不写入批注 · Esc 退出）`;}
      const names={'#ffdb66':'黄色','#569976':'绿色','#447dc4':'蓝色','#df718b':'玫瑰','#ed9c51':'橙色','#9274bd':'紫色'},c=annotationColor();
      return `🔒 ${TOOL_NAMES[ms.tool]||'标注'}已锁定 · ${names[c.toLowerCase()]||c}（Esc 退出）`;
    }
    let inkBusy=false, inkError='', inkTitle='', linkedSession=null, linkedBusy=false, finishLinked=null, inkRecords=[];
    const applyTool=()=>reader()?.setTool(tool,isPenTool(tool)?{color:annotationColor(),width:inkWidth}:annotationColor());
    function applyModeSnapshot(next){tool=next.tool;try{reader()?.setLensActive?.(next.mode==='lens');}catch{}applyTool();sync();return next;}
    function unlockToRead(){if(context==='annotations')context='reader';return applyModeSnapshot(modeMachine.unlock());}
    function enterLens(kind='translate'){context='reader';return applyModeSnapshot(modeMachine.enterLens(kind));}
    const ribbon=node('nav',null,'reader-ribbon');ribbon.setAttribute('aria-label','文献工作区');
    const projectActions=document.querySelector('.project-actions');
    projectActions?.addEventListener('click',event=>{if(event.target.closest('.project-actions-panel button'))projectActions.open=false;});
    bindMenu(projectActions,$('project-actions-panel'));
    const library=button('workspace-library','库',()=>{leaveFocus();$('catalog-expand').click();});
    library.title='展开或收起文献表格';ribbon.append(library);
    const tabs=document.querySelector('.tabs');for(const tab of [...tabs.children])ribbon.append(tab);tabs.remove();
    const citations=node('details',null,'citation-tools');citations.id='citation-tools';
    citations.append(node('summary','引用与导出'));
    citations.append($('toolbar-actions'));$('paper-tools').append(citations);
    bindMenu(citations,$('toolbar-actions'));
    // Metadata and chat stay within reading; graph is the only other paper surface.
    $('metadata-open').textContent='资料详情';$('metadata-open').title='查看与编辑文献资料详情';
    ribbon.append($('metadata-open'));if($('paper-reveal'))ribbon.append($('paper-reveal'));
    const fullscreen=button('reader-fullscreen','全屏阅读 ⤢',()=>void toggleFullscreen());
    fullscreen.title='全屏阅读；Esc 返回';ribbon.append(fullscreen);
    top.insertBefore(ribbon,$('paper-tools'));
    const readerTools=$('toolbar-reader'), annotationTools=node('div',null,'annotation-tool-group'), libraryTools=node('div',null,'library-tool-group');
    const handwritingToggle=button('annotation-handwriting-toggle','批注手写',()=>{
      const enabled=document.body.classList.toggle('annotation-handwriting-enabled');
      handwritingToggle.setAttribute('aria-checked',String(enabled));
    });
    handwritingToggle.classList.add('paper-switch');
    handwritingToggle.setAttribute('role','switch');
    handwritingToggle.setAttribute('aria-checked','false');
    handwritingToggle.title='在批注卡片中显示手写按钮';
    annotationTools.id='toolbar-annotation';annotationTools.setAttribute('role','group');annotationTools.setAttribute('aria-label','PDF 批注工具');libraryTools.id='toolbar-library';
    for(const [type,label] of [['select','选择'],['ink','自由笔画'],['square','矩形框'],['highlight','高亮'],['underline','下划线'],['strikeout','删除线'],['note','便笺']]){
      const b=button(`reader-tool-${type}`,label,async()=>{if(beforeToolChange&&!await beforeToolChange(type))return;if(type!=='select'&&tool===type&&modeMachine.get().mode==='locked'){unlockToRead();return;}tool=type;context='annotations';if(['highlight','underline','strikeout'].includes(type)){markup=type;saveLayoutLater();}applyModeSnapshot(modeMachine.selectTool(type));});b.dataset.readerTool=type;annotationTools.append(b);
    }
    const colorLabel=node('label','颜色','reader-color');const input=node('input');input.type='color';input.id='reader-color';input.value=annotationColor();input.setAttribute('aria-label','批注颜色');
    // Layout preferences share one write queue: overlapping read-modify-write
    // patches race the revision and would surface as a save conflict banner.
    let layoutQueue=Promise.resolve();
    const patchLayout=value=>{layoutQueue=layoutQueue.then(()=>persistence?persistence.patch('reader:layout',value):null).catch(()=>{});return layoutQueue;};
    const saveLayout=()=>patchLayout({markup,inkWidth});
    const appearance=node('details',null,'reader-appearance');appearance.id='reader-appearance';
    const appearanceSummary=node('summary','阅读显示');appearanceSummary.setAttribute('aria-controls','reader-appearance-options');appearance.append(appearanceSummary);
    const appearanceOptions=node('div',null,'reader-pen-options');appearanceOptions.id='reader-appearance-options';
    const darkCheck=node('input'),bionicCheck=node('input');darkCheck.type=bionicCheck.type='checkbox';darkCheck.id='reader-dark-pdf';bionicCheck.id='reader-bionic';
    for(const [check,label] of [[darkCheck,'深色 PDF'],[bionicCheck,'仿生阅读（英文）']]){const row=node('label');row.append(check,document.createTextNode(label));appearanceOptions.append(row);}
    bionicCheck.title='加粗英文单词前半部分；扫描页需要可用文字层。';darkCheck.title='仅调整页面显示，图表颜色也会变化；关闭可查看原色。';
    appearance.append(appearanceOptions);ribbon.insertBefore(appearance,fullscreen);bindMenu(appearance,appearanceOptions);
    const applyAppearance=()=>{darkCheck.checked=darkPdf;bionicCheck.checked=bionic;reader()?.setReadingAppearance?.({darkPdf,bionic});};
    const changeAppearance=()=>{appearanceTouched=true;darkPdf=darkCheck.checked;bionic=bionicCheck.checked;applyAppearance();void patchLayout({darkPdf,bionic});};
    darkCheck.addEventListener('change',changeAppearance);bionicCheck.addEventListener('change',changeAppearance);

    const annotationOrderLabel=node('label','批注顺序'), annotationOrder=node('select');
    annotationOrder.id='reader-annotation-order';
    annotationOrder.title='按 PDF 中的位置排列，或按批注创建时间由新到旧排列。';
    for(const [value,label] of [['position','原文顺序'],['time','批注时间']]){
      const option=node('option',label);option.value=value;annotationOrder.append(option);
    }
    annotationOrderLabel.append(annotationOrder);appearanceOptions.append(annotationOrderLabel);
    let annotationOrderTouched=false;
    annotationOrder.addEventListener('change',()=>{
      annotationOrderTouched=true;
      onAnnotationOrderChange?.(annotationOrder.value);
      void patchLayout({annotationOrder:annotationOrder.value});
    });

    const saveLayoutLater=()=>{if(saveLayoutTimer!==null)window.clearTimeout(saveLayoutTimer);saveLayoutTimer=window.setTimeout(()=>{saveLayoutTimer=null;saveLayout();},150);};
    function setAnnotationColor(value) {
      const key = colorPreference(paletteName, tool);
      colorOverrides.set(key, value);
      modeMachine.setColor(value);
      void patchLayout({[key]:value});
      applyTool();
      sync();
    }
    input.addEventListener('input',()=>setAnnotationColor(input.value));colorLabel.append(input);
    const presetsMenu=node('details',null,'reader-color-presets-menu'),presetsSummary=node('summary','常用配色');presetsMenu.append(presetsSummary);
    const presetsPanel=node('div',null,'reader-pen-options');
    const presets=window.PaperAnnotationStyle?.palette(input.value,value=>{input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));});
    const resetColor = button('reader-reset-annotation-color','使用主题默认色',()=>setAnnotationColor(null));
    if(presets){presetsPanel.append(presets.element,resetColor);presetsMenu.append(presetsPanel);bindMenu(presetsMenu,presetsPanel);}
    const widthLabel=node('label','粗细','reader-ink-width');const widthInput=node('select');widthInput.id='reader-ink-width';widthInput.setAttribute('aria-label','笔画与矩形边框粗细');
    for(const [value,label] of [[1,'细'],[2,'中'],[4,'粗']]){const option=node('option',label);option.value=String(value);widthInput.append(option);}widthInput.value=String(inkWidth);widthLabel.append(widthInput);
    widthInput.addEventListener('change',()=>{inkWidth=Number(widthInput.value);applyTool();saveLayout();});
    const autoToggle=button('reader-mode-auto','自动着色',()=>{
      autoMarkupTouched=true;
      autoMarkup=!autoMarkup;
      void patchLayout({autoMarkup});
      sync();
    });
    autoToggle.classList.add('paper-switch');
    autoToggle.setAttribute('role','switch');
    autoToggle.title='开启后选文自动添加批注，关闭后可临时选文并右键复制';
    const penSettings=node('details',null,'reader-pen-settings');penSettings.id='reader-pen-settings';
    const penSummary=node('summary','笔输入');penSummary.setAttribute('aria-controls','reader-pen-options');penSettings.append(penSummary);
    const penOptions=node('div',null,'reader-pen-options'),penLabel=node('label'),penCheck=node('input');penOptions.id='reader-pen-options';penCheck.type='checkbox';penCheck.id='reader-pen-only';penLabel.append(penCheck,document.createTextNode('仅用笔标注'));
    const inputKind=node('p','在页面上用笔或手指操作后显示识别结果。');inputKind.id='reader-input-kind';inputKind.setAttribute('role','status');
    penOptions.append(penLabel,inputKind,node('p','手写和划线标注时，手指拖动页面可滚动；选择和便笺仍可用鼠标操作。若 Pencil 被识别为鼠标兼容输入，请关闭「仅用笔标注」。'));penSettings.append(penOptions);
    if(diagnostics){const exportLog=button('reader-ink-diagnostics','导出手写诊断',async()=>{exportLog.disabled=true;try{const report=await diagnostics.exportReport(),url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='handwriting-diagnostics.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('手写诊断已导出，包含最近事件与笔数，不含正文或笔迹坐标。');}catch(error){toast(error.message,true);}finally{exportLog.disabled=false;}});penOptions.append(exportLog);}
    penCheck.addEventListener('change',()=>{penOnly=penCheck.checked;reader()?.setPenOnly?.(penOnly);void patchLayout({penOnly});status('');});
    function inputChanged(info){const labels={pen:'已识别：手写笔',touch:'已识别：触控',mouse:'收到：鼠标兼容输入',unknown:'输入类型未能识别'};inputKind.dataset.inputKind=info?.lastType||'';inputKind.textContent=labels[info?.lastType]||'在页面上用笔或手指操作后显示识别结果。';if(info?.seenPen&&info.lastType!=='pen')inputKind.textContent+=' · 已检测到手写笔';}
    bindMenu(penSettings,penOptions);
    penSettings.addEventListener('toggle',()=>{if(penSettings.open)inputChanged(reader()?.getInputInfo?.());});
    annotationTools.append(autoToggle,colorLabel);if(presets)annotationTools.append(presetsMenu);annotationTools.append(widthLabel,penSettings);
    const quickColorGroup=node('div',null,'reader-quick-colors');quickColorGroup.id='reader-quick-colors';quickColorGroup.setAttribute('role','group');quickColorGroup.setAttribute('aria-label','快捷批注颜色（数字键 1–6）');
    const quickColorButtons=[];
    QUICK_COLORS.forEach((entry,index)=>{const dot=button('',null,()=>setAnnotationColor(entry.color));dot.className='reader-color-dot';dot.style?.setProperty('--swatch',entry.color);dot.setAttribute('aria-label',`${entry.name}（数字键 ${index+1}）`);dot.title=`${entry.name} · 快捷键 ${index+1}`;dot.dataset.color=entry.color;quickColorButtons.push(dot);quickColorGroup.append(dot);});
    if(annotationTools.insertBefore)annotationTools.insertBefore(quickColorGroup,colorLabel.nextSibling);else annotationTools.append(quickColorGroup);
    const pinButton=button('reader-tool-lock','锁定工具',()=>{const next=modeMachine.togglePin();context=next.mode==='locked'?'annotations':'reader';applyModeSnapshot(next);});pinButton.className='button subtle reader-tool-lock';pinButton.setAttribute('role','switch');pinButton.setAttribute('aria-checked','false');pinButton.title='Keep-active 锁定当前颜色高亮；再次点击或按 Esc 回阅读态';
    const modePill=node('span',null,'reader-mode-pill');modePill.id='reader-mode-pill';modePill.setAttribute('role','status');modePill.setAttribute('aria-live','polite');modePill.hidden=true;
    const modePillText=node('span',null,'reader-mode-pill-text'),pillClose=button('reader-mode-pill-close','×',()=>unlockToRead());pillClose.className='button subtle reader-mode-pill-close';modePill.append(modePillText,pillClose);
    const smartFitButton=button('reader-fit-smart','去白边适应',()=>{const pdf=reader();if(!pdf?.setSmartFit)return;const enabled=pdf.setSmartFit(smartFitButton.getAttribute('aria-pressed')!=='true');smartFitButton.setAttribute('aria-pressed',String(Boolean(enabled)));});smartFitButton.setAttribute('aria-pressed',String(Boolean(reader()?.smartFit?.())));smartFitButton.title='裁剪左右页边白边放大正文宽度适应窄栏，不修改 PDF 文件（窄栏也可用 1–6 换色）';
    const lensTranslateButton=button('reader-lens-translate','翻译',()=>toggleToolbarLens('translate')),lensAskButton=button('reader-lens-ask','问 DSH',()=>toggleToolbarLens('ask'));
    function toggleToolbarLens(kind){if(modeMachine.get().mode==='lens'&&modeMachine.get().lensKind===kind){unlockToRead();return;}enterLens(kind);const sel=activeSelection();if(sel?.text)deliverLensSelection(sel,kind);}
    readerTools.append(pinButton,smartFitButton,lensTranslateButton,lensAskButton,modePill);
    // Fit-width default with free zoom: steppers, an explicit percentage and reset.
    let zoom=1, zoomSaveTimer=null;
    const zoomGroup=node('span',null,'reader-zoom');
    const zoomOut=button('reader-zoom-out','−',()=>setZoom(zoom/1.2));zoomOut.title='缩小';
    const percent=node('input');percent.id='reader-zoom-percent';percent.type='number';percent.min='25';percent.max='400';percent.step='5';percent.value='';percent.placeholder='100%';percent.setAttribute('aria-label','PDF 缩放百分比，相对于全宽');percent.title='输入 25–400 的缩放百分比，留空按区域宽度自适应';
    const zoomIn=button('reader-zoom-in','＋',()=>setZoom(zoom*1.2));zoomIn.title='放大';
    const zoomFit=button('reader-zoom-fit','适宽',()=>{const applied=reader()?.fitToWidth();if(applied!==undefined)zoomChanged(applied);});zoomFit.title='适配当前阅读区域宽度（全宽）';zoomFit.setAttribute('aria-pressed','true');
    const zoomPage=button('reader-zoom-page','整页',()=>{const applied=reader()?.fitPage();if(applied!==undefined)zoomChanged(applied);});zoomPage.title='完整显示当前页；双页布局适配整组页面';
    function showZoom(){const fit=Math.abs(zoom-1)<.001;percent.value=fit?'':String(Math.round(zoom*100));zoomFit.setAttribute('aria-pressed',String(fit));}
    function zoomChanged(value){if(!Number.isFinite(value))return;zoom=value;showZoom();if(zoomSaveTimer!==null)window.clearTimeout(zoomSaveTimer);if(persistence)zoomSaveTimer=window.setTimeout(()=>{zoomSaveTimer=null;void patchLayout({zoom});},250);}
    function setZoom(value){const applied=reader()?.setZoom(value);if(applied===undefined)return;zoomChanged(applied);}
    const commitZoom=()=>{if(percent.value.trim()){const value=Number(percent.value);if(Number.isFinite(value))setZoom(value/100);}showZoom();};
    percent.addEventListener('change',commitZoom);
    percent.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();commitZoom();}});
    zoomGroup.append(zoomOut,percent,zoomIn);readerTools.append(zoomGroup);
    const layoutGroup=node('span',null,'reader-layout');layoutGroup.setAttribute('role','group');layoutGroup.setAttribute('aria-label','PDF 阅读布局');layoutGroup.append(zoomFit,zoomPage);
    const layoutButtons={};let layoutTouched=false;
    function selectLayout(value){reader()?.setLayout?.(value);for(const[key,b]of Object.entries(layoutButtons))b.setAttribute('aria-pressed',String(key===value));}
    for(const[value,label,icon]of [['single','单页','rectangle-vertical'],['spread','双页','columns-2']]){
      const b=button(`reader-layout-${value}`,label,async()=>{if(beforeToolChange&&!await beforeToolChange())return;layoutTouched=true;selectLayout(value);void patchLayout({readerLayout:value});});
      b.title=value==='spread'?'两页并排连续阅读':'单页连续阅读';window.PaperIcons?.decorate(b,icon);layoutButtons[value]=b;layoutGroup.append(b);
    }
    readerTools.append(layoutGroup);selectLayout(reader()?.getLayout?.()||'single');
    const locateNotes=button('reader-locate-annotations','定位本页批注',()=>locateAnnotations?.());locateNotes.title='滚动批注栏到当前 PDF 页；无批注时定位最近页';readerTools.append(locateNotes);
    if(persistence)void persistence.get('reader:layout').then(value=>{
      if(!layoutTouched&&['single','spread'].includes(value?.readerLayout))selectLayout(value.readerLayout);
      const saved=Number(value?.zoom);if(Number.isFinite(saved)&&saved!==1)setZoom(saved);
      const validColor = color => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color);
      for (const name of new Set(['system', ...Object.keys(annotationPalettes)])) {
        for (const [type, legacy, oldDefault] of [['select', value?.color, '#ffdb66'], ['ink', value?.inkColor, '#2455a4']]) {
          const key = colorPreference(name, type);
          if (colorOverrides.has(key)) continue;
          const saved = value?.[key];
          if (saved === null || validColor(saved)) colorOverrides.set(key, saved);
          else if (name === 'system' && validColor(legacy) && legacy.toLowerCase() !== oldDefault) colorOverrides.set(key, legacy);
        }
      }
      if([1,2,4].includes(value?.inkWidth))inkWidth=value.inkWidth;
      if(!appearanceTouched){darkPdf=value?.darkPdf===true;bionic=value?.bionic===true;applyAppearance();}
      if(!annotationOrderTouched && value?.annotationOrder==='time'){
        annotationOrder.value='time';
        onAnnotationOrderChange?.('time');
      }
      if(typeof value?.penOnly==='boolean'){penOnly=value.penOnly;penCheck.checked=penOnly;reader()?.setPenOnly?.(penOnly);}
      if(typeof value?.markup==='string'&&['highlight','underline','strikeout'].includes(value.markup))markup=value.markup;
      const savedDockHeight=Number(value?.dockHeight);if(Number.isFinite(savedDockHeight)&&savedDockHeight>=140&&savedDockHeight<=620)dockBodyHeight=savedDockHeight;
      applyTool();
      if(!autoMarkupTouched&&typeof value?.autoMarkup==='boolean')autoMarkup=value.autoMarkup;
      sync();
    }).catch(()=>{});
    // One global import entry. Link intake belongs inside that same import surface.
    $('import-open').textContent='导入';libraryTools.append($('import-open'),$('build-bibliography'),$('metadata-enrich'));
    // The shelf disclosures keep their original IDs and toggle events. Their
    // content lives below the shared row so each expanded panel has full width.
    const organizerDisclosures=[['board-shelf','board-shelf-panel'],['latex-version-shelf','latex-version-shelf-panel']].map(([id,panelId])=>{
      const disclosure=$(id),panel=$(panelId);if(!disclosure||!panel)return null;const update=()=>{panel.hidden=!disclosure.open;};
      disclosure.addEventListener('toggle',update);update();return {disclosure,update};
    }).filter(Boolean);
    $('quick-import-form').hidden=true;
    const quick=$('quick-import-source');quick.disabled=true;
    $('paper-tools').append(libraryTools);
    // An unattached record has a direct recovery action on its empty reading surface.
    $('no-pdf').append($('attach-open'));
    $('previous-page').hidden=true;$('next-page').hidden=true;
    $('page-number').title='输入页码跳转，也可直接滚动阅读';
    const note=$('page-note');note.textContent='页便笺';annotationTools.append(note);
    const message=$('page-message');message.className='reader-inline-feedback';message.hidden=true;
    message.setAttribute('role','status');message.setAttribute('aria-live','polite');readerTools.append(message);
    $('paper-tools').after(annotationTools);
    const inkBar=node('div',null,'reader-ink-draft');inkBar.id='reader-ink-draft';inkBar.hidden=true;
    const inkLabel=node('span',null,'reader-ink-summary');inkLabel.id='reader-ink-status';inkLabel.setAttribute('role','status');
    const inkReturn=button('reader-ink-return','返回',()=>void returnToInk?.());inkReturn.title='返回待存笔迹';inkReturn.setAttribute('aria-label','返回待存笔迹');
    const inkUndo=button('reader-ink-undo','撤销',()=>reader()?.undoInk());inkUndo.title='撤销一笔';inkUndo.setAttribute('aria-label','撤销一笔');
    const inkDiscard=button('reader-ink-discard','清除',()=>reader()?.clearInk());inkDiscard.setAttribute('aria-label','清除待存笔迹');
    const inkSave=button('reader-ink-save','完成笔画',()=>{if(linkedSession){void finishLinked?.();return;}if(saveInk?.()&&!reader()?.getInkContext?.()){tool='select';applyTool();sync();}});
    inkSave.classList.add('primary');inkBar.append(inkSave,inkReturn,inkUndo,inkDiscard,inkLabel);$('paper-tools').prepend(inkBar);
    function syncInk(){
      const draft=reader()?.getInkDraft?.(),target=draft||linkedSession||reader()?.getInkContext?.()||{paperId:state.active?.id,page:state.page};
      const visible=tool==='ink'||Boolean(draft)||Boolean(linkedSession)||Boolean(reader()?.getInkContext?.());
      inkBar.hidden=!visible;document.body.classList.toggle('handwriting-tools-visible',visible);document.body.classList.toggle('has-ink-draft',Boolean(draft));
      const records=inkRecords.filter(job=>job.paperId===target.paperId&&job.page===target.page&&(job.parentId||null)===(target.parentId||null)),pending=records.filter(job=>job.status!=='saved');
      const failed=pending.some(job=>['stage_failed','uncertain'].includes(job.status));
      let progress=draft?`${draft.paths.length} 笔${draft.parentId?'待自动保存':'未保存'}`:failed?'保存待重试':pending.length?'后台保存中':records.length?'已保存，可继续写':'直接在 PDF 上写画';
      if(inkBusy)progress='正在保存…';else if(inkError&&draft)progress=inkError;
      inkLabel.textContent=`第 ${target.page||state.page||1} 页 · ${target.parentId?'批注手写':'自由手写'} · ${progress}`;
      if(draft&&draft.paperId===state.active?.id)inkTitle=state.active.title||'当前文献';else if(!draft)inkTitle='';
      inkLabel.title=[inkTitle,inkLabel.textContent].filter(Boolean).join(' · ');inkLabel.classList.toggle('error',failed||Boolean(inkError&&draft));
      for(const b of [inkReturn,inkUndo,inkDiscard])b.disabled=inkBusy||!draft;
      inkSave.disabled=linkedSession?linkedBusy:inkBusy;
      inkUndo.disabled=inkBusy||!draft||Boolean(inkError);
      inkDiscard.textContent=inkError?'放弃重试':'清除';
      inkDiscard.title=inkError?'仅移除草稿，已写入 PDF 的笔迹仍保留。':'清除待存笔迹，已保存的笔迹仍保留';
      input.disabled=tool==='ink'&&(inkBusy||Boolean(draft));widthInput.disabled=inkBusy||Boolean(draft);
      inkSave.textContent=inkError&&!linkedSession?'重试保存':linkedSession?'完成手写':'完成笔画';
      if(!draft)inkError='';
    }
    function linkedChanged(session,{ending=false,starting=false,finish}={}){linkedSession=session?{...session}:null;linkedBusy=ending||starting;finishLinked=finish;syncInk();}
    function inkChanged(){inkError='';syncInk();}
    function inkSaving(value,error=''){inkBusy=Boolean(value);inkError=error;inkBar.setAttribute('aria-busy',String(inkBusy));syncInk();}
    let inkQueue=null;
    const queueMenu=node('details',null,'ink-queue-menu');queueMenu.id='ink-queue-menu';queueMenu.hidden=true;
    const queueSummary=node('summary','笔迹');queueSummary.id='ink-queue-summary';queueSummary.setAttribute('aria-live','polite');queueMenu.append(queueSummary);
    const queuePanel=node('div',null,'ink-queue-panel');queuePanel.setAttribute('aria-label','手写保存进度');queueMenu.append(queuePanel);
    bindMenu(queueMenu,queuePanel);
    const ribbonStatus=node('div',null,'reader-ribbon-status');ribbonStatus.setAttribute('role','group');ribbonStatus.setAttribute('aria-label','保存状态');ribbonStatus.append(queueMenu);ribbon.append(ribbonStatus);
    function queueChanged(records){
      inkRecords=records;syncInk();
      const pending=records.filter(job=>job.status!=='saved');queueMenu.hidden=!records.length;queueSummary.textContent=pending.length?`笔迹 · ${pending.length} 待保存`:'笔迹已保存';
      const failed=pending.some(job=>['stage_failed','uncertain'].includes(job.status));
      queueMenu.dataset.state=failed?'error':pending.length?'pending':'saved';queueSummary.classList.toggle('error',failed);
      queuePanel.replaceChildren();
      const shown=pending.length?pending:records.slice(-1);
      for(const job of shown){const row=node('div',null,'ink-queue-item');row.dataset.inkId=job.annotation_id;
        const label=node('p',`第 ${job.page} 页 · ${window.PaperInkQueueClient.label(job.status)}`);label.setAttribute('role','status');row.append(label);
        if(job.error?.message)row.append(node('p',job.error.message,'small error'));
        if(['stage_failed','uncertain'].includes(job.status)){const retry=button('', '重试保存',async()=>{retry.disabled=true;try{await inkQueue?.retry(job.annotation_id);}catch(error){toast(error.message,true);}finally{retry.disabled=false;}});row.append(retry);}
        if(job.status!=='saved'){const exportInk=button('','导出笔迹',()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(job,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download=`handwriting-${job.annotation_id}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});row.append(exportInk);}queuePanel.append(row);
      }
      const refresh=button('','刷新保存状态',()=>void inkQueue?.refresh().catch(error=>toast(error.message,true)));queuePanel.append(refresh);
    }
    const backPosition=button('reader-return-position','返回刚才位置',async()=>{
      const pdf=reader(), position=pdf?.getReadingReturnPosition();
      if(!position||backPosition.disabled)return;
      backPosition.disabled=true;
      try{
        if(showReadingReturn&&!await showReadingReturn(position))return;
        if(await pdf.returnToReadingPosition()){
          const value=pdf.getLayout();selectLayout(value);void patchLayout({readerLayout:value});
        }
      }catch(error){status(`返回阅读位置未完成：${error.message}`,true);}
      finally{backPosition.disabled=false;}
    });
    backPosition.hidden=true;readerTools.append(backPosition);
    function focusChanged(info){
      backPosition.hidden=!info?.canReturn;
      backPosition.title=info?.returnPage?`返回第 ${info.returnPage} 页的阅读位置`:'';
      if(info?.pending)status('正在定位…');else status('',false,{clearIf:'正在定位…'});
    }
    const beforeUnload=event=>{if(reader()?.getInkDraft?.()||reader()?.isInking?.()||inkQueue?.blocked()){event.preventDefault();event.returnValue='';}};
    window.addEventListener('beforeunload',beforeUnload);
    const header=document.querySelector('.paper-header');header.classList.add('reader-document-summary');
    // The same summary remains available next to editable fields, without taking PDF space.
    $('metadata-form').prepend(header);
    $('back-library').hidden=true;
    document.querySelector('.topbar-actions').append($('queue-toggle'));
    const intro=$('annotations-tab').querySelector('.section-toolbar');if(intro)intro.hidden=true;
    const chatIntro=$('conversation-tab').querySelector('.section-toolbar h3');if(chatIntro)chatIntro.textContent='论文对话';
    $('paper-chat-input').rows=3;
    function status(text,error=false,options={}){
      if(options.clearIf!==undefined&&message.textContent!==options.clearIf)return;
      if(!text&&options.scope&&message.dataset.feedbackScope!==options.scope)return;
      const pdfActive=!readerTools.hidden&&!document.body.classList.contains('board-mode');
      const value=pdfActive?text||'':'';
      const host=error&&!annotationTools.hidden?annotationTools:readerTools;
      if(message.parentNode!==host)host.append(message);
      message.dataset.feedbackScope=options.scope||'';message.textContent=value;message.title=value;message.hidden=!value;message.classList.toggle('error',Boolean(value)&&error);
    }
    function syncModeUI(){
      const ms=modeMachine.get();
      document.body.classList.toggle('reader-lens-active',ms.mode==='lens');
      document.body.classList.toggle('reader-tool-locked',ms.mode==='locked');
      $('continuous-reader')?.classList.toggle('pdr-lens-active',ms.mode==='lens');
      pinButton.setAttribute('aria-checked',String(ms.pinned));pinButton.classList.toggle('active',ms.pinned);
      pinButton.title=ms.pinned?'已锁定批注工具；点击或按 Esc 解锁回阅读态':'锁定当前颜色高亮工具（Keep-active）；再点或 Esc 解锁';
      modePill.hidden=ms.mode==='read';modePill.classList.toggle('is-lens',ms.mode==='lens');modePill.classList.toggle('is-locked',ms.mode==='locked');modePill.dataset.mode=ms.mode;
      modePillText.textContent=pillLabel(ms);pillClose.textContent=ms.mode==='lens'?'结束镜头':'×';pillClose.setAttribute('aria-label',ms.mode==='lens'?'结束镜头（Esc）':'解锁回阅读（Esc）');
      lensTranslateButton.setAttribute('aria-pressed',String(ms.mode==='lens'&&ms.lensKind==='translate'));
      lensAskButton.setAttribute('aria-pressed',String(ms.mode==='lens'&&(ms.lensKind==='ask'||ms.lensKind==='explain')));
      smartFitButton.setAttribute('aria-pressed',String(Boolean(reader()?.smartFit?.())));
      const current=(input.value||annotationColor()).toLowerCase();
      for(const dot of quickColorButtons)dot.setAttribute('aria-pressed',String(String(dot.dataset.color).toLowerCase()===current));
      autoToggle.title=ms.mode==='lens'?'镜头模式下不自动写入高亮或批注':(autoMarkup?'开启后选文自动添加批注，关闭后可临时选文并右键复制':'当前为临时选文；开启自动着色后选文自动高亮');
    }
    function activeSelection(){
      const snap=reader()?.getSnapshot?.(),sel=snap?.selection;
      if(sel&&typeof sel.text==='string'&&sel.text.trim())return {...sel,id:sel.id||state.active?.id};
      const bar=$('selection-tools');
      if(bar&&!bar.hidden){const preview=$('selection-preview')?.textContent||'';if(preview.trim())return {id:state.active?.id,page:Number($('page-number')?.value)||state.page||1,text:preview.trim()};}
      return null;
    }
    function deliverLensSelection(sel,kind){
      if(!sel?.text?.trim()||typeof window.dispatchEvent!=='function')return;
      const type=kind==='translate'?'paper-reader:lens-translate':'paper-reader:lens-ask';
      try{window.dispatchEvent(new CustomEvent(type,{detail:{selection:{page:sel.page,text:sel.text,id:sel.id},lensKind:kind,paperId:sel.id||state.active?.id}}));}catch{}
    }
    const onPdfLensSelect=event=>{const ms=modeMachine.get();if(ms.mode!=='lens')return;deliverLensSelection(event?.detail?.selection,ms.lensKind||'ask');};
    window.addEventListener('paper-reader:lens-select',onPdfLensSelect);
    async function quickHighlight(sel,color,intent='highlight'){
      if(!sel?.text?.trim())return false;
      if(['highlight','underline','strikeout'].includes(intent)){markup=intent;saveLayoutLater();}
      if(color)setAnnotationColor(color);
      if(onQuickHighlight&&Array.isArray(sel.rects)&&sel.rects.length){await onQuickHighlight(sel,{intent,color:color||annotationColor()});return true;}
      $('annotate-selection')?.click();return true;
    }
    async function highlightWithNote(sel){
      if(!sel?.text?.trim())return false;
      if(onHighlightWithNote)await onHighlightWithNote(sel,{color:annotationColor()});
      else $('annotate-selection')?.click();
      $('annotation-comment')?.focus();return true;
    }
    async function addSelectionToBoard(sel){
      if(!sel?.text?.trim())return false;
      if(typeof onAddSelectionToBoard==='function'){
        try{const result=await onAddSelectionToBoard({...sel,paperId:sel.id||state.active?.id});if(result===false)toast?.('选文未放上画板：请先打开目标画板。');return result!==false;}
        catch(error){toast?.(`放上画板未完成：${error.message}`,true);return false;}
      }
      toast?.('请先从「画板」入口打开目标画板，再按 D 把选文放上画板；当前未自动新建画板。',true);return false;
    }
    const selectionQuick=node('div',null,'selection-quick');selectionQuick.id='selection-quick-actions';
    for(const [color,name] of [['#ffdb66','黄色'],['#569976','绿色'],['#447dc4','蓝色'],['#df718b','粉色']]){
      const b=button('',null,()=>void quickHighlight(activeSelection(),color,'highlight'));b.className='selection-color-swatch';b.style?.setProperty('--swatch',color);b.title=`${name}高亮（S 用当前色高亮）`;b.setAttribute('aria-label',`${name}高亮选文`);selectionQuick.append(b);
    }
    const selTranslate=button('selection-lens-translate','翻译',()=>{const sel=activeSelection();enterLens('translate');if(sel?.text){deliverLensSelection(sel,'translate');$('clear-selection')?.click();}});selTranslate.title='进入翻译镜头并翻译当前选文（划词只进翻译卡，不写批注）';
    const selExplain=button('selection-lens-explain','解释',()=>{const sel=activeSelection();enterLens('explain');if(sel?.text){deliverLensSelection(sel,'explain');$('clear-selection')?.click();}});selExplain.title='进入解释镜头：连续划词生成解释草稿（不自动发送）';
    const selSaveWord=button('selection-save-word','存词',()=>{const sel=activeSelection();if(!sel?.text?.trim()){toast?.('请先划选一个单词或短词组。',true);return;}try{window.dispatchEvent(new CustomEvent('paper-language:save-word',{detail:{term:sel.text,sourceText:sel.text,page:sel.page,paperId:sel.id||state.active?.id}}));}catch{toast?.('一键存词暂不可用',true);}});selSaveWord.title='一键存进生词本（自动带原句和页码，不弹表单）';
    const selAsk=button('selection-lens-ask','问 DSH',()=>{const sel=activeSelection();enterLens('ask');if(sel?.text){deliverLensSelection(sel,'ask');$('clear-selection')?.click();}else $('paper-chat-input')?.focus();});selAsk.title='进入问 DSH 镜头：选文放入 AI 材料草稿，不自动发送';
    const selMore=node('details',null,'selection-more'),selMoreSummary=node('summary','⋯','button subtle');selMoreSummary.setAttribute('aria-label','更多选区动作');selMore.append(selMoreSummary);
    const selMorePanel=node('div',null,'selection-more-panel');
    selMorePanel.append(button('selection-underline','下划线',()=>void quickHighlight(activeSelection(),annotationColor(),'underline')),button('selection-strikeout','删除线',()=>void quickHighlight(activeSelection(),annotationColor(),'strikeout')));selMore.append(selMorePanel);
    selectionQuick.append(selTranslate,selExplain,selSaveWord,selAsk,selMore);
    const selectionBar=$('selection-tools');if(selectionBar){if(selectionBar.insertBefore)selectionBar.insertBefore(selectionQuick,selectionBar.firstChild);else selectionBar.prepend(selectionQuick);}

    // Narrow reading context dock: a flex child of #paper-detail, so its height
    // reserves space and the PDF area shrinks naturally without DOM re-parenting of PDF nodes.
    let dockBottom=false,dockStripVisible=true,dockExpanded=false,dockTab=null,dockBodyHeight=null,dockedEntry=null,compactToolbar=false;
    const paperDetail=$('paper-detail');
    const dock=node('div',null,'reader-context-dock');dock.id='reader-context-dock';dock.hidden=true;dock.dataset.state='collapsed';
    const dockBar=node('div',null,'reader-dock-bar');dockBar.setAttribute('role','group');dockBar.setAttribute('aria-label','阅读上下文 Dock');
    const dockToggle=button('reader-dock-toggle','▴',()=>{if(dockExpanded&&dockTab)dockExpanded=false;else{dockExpanded=true;if(!dockTab)dockTab='annotations';}syncDock();});dockToggle.className='button subtle reader-dock-handle';dockToggle.title='展开或收起上下文 Dock';dockToggle.setAttribute('aria-expanded','false');dockToggle.setAttribute('aria-controls','reader-context-dock-body');
    const dockTabs=[];
    for(const [key,label] of [['annotations','批注'],['chat','AI'],['language','翻译'],['metadata','资料']]){
      const tab=button(`reader-dock-tab-${key}`,label,()=>{if(dockExpanded&&dockTab===key)dockExpanded=false;else{dockExpanded=true;dockTab=key;dockStripVisible=true;}syncDock();});tab.dataset.dockTab=key;tab.setAttribute('role','tab');tab.setAttribute('aria-selected','false');tab.className='button subtle reader-dock-tab';dockTabs.push(tab);
    }
    const dockAllClose=button('reader-dock-collapse-all','全收起',()=>{dockExpanded=false;dockStripVisible=false;syncDock();});dockAllClose.className='button subtle reader-dock-close-all';dockAllClose.title='完全收起 Dock，恢复 PDF 全部高度';
    dockBar.append(dockToggle,...dockTabs,dockAllClose);
    const dockResizer=node('div',null,'reader-dock-resizer');dockResizer.setAttribute('role','separator');dockResizer.setAttribute('aria-orientation','horizontal');dockResizer.title='拖动调整 Dock 高度';
    const dockBody=node('div',null,'reader-dock-body');dockBody.id='reader-context-dock-body';
    dock.append(dockBar,dockResizer,dockBody);
    const dockReopen=button('reader-dock-reopen','上下文 ▴',()=>{dockStripVisible=true;syncDock();});dockReopen.className='button subtle reader-dock-reopen';dockReopen.hidden=true;
    if(paperDetail)paperDetail.append(dock);
    const dockHost=$('reading-workspace')||paperDetail;if(dockHost)dockHost.append(dockReopen);
    function currentDockBodyPx(){const ph=paperDetail?.clientHeight||paperDetail?.getBoundingClientRect?.().height||0;const base=dockBodyHeight||(ph>0?Math.round(ph*.34):220);return Math.max(140,Math.min(620,base));}
    function mountDockPanel(key){
      restoreDockedNode();
      let el=null,host=null,panelKey=null,wasOpen=false;
      if(key==='annotations'){panelKey='annotations';wasOpen=Boolean(panels()?.visible?.('annotations'));panels()?.show?.('annotations');el=$('annotations-tab');}
      else if(key==='chat'){panelKey='chat';wasOpen=Boolean(panels()?.visible?.('chat'));panels()?.show?.('chat');el=$('conversation-tab');host=$('reading-chat-panel');}
      else if(key==='metadata'){panelKey='metadata';wasOpen=Boolean(panels()?.visible?.('metadata'));panels()?.show?.('metadata');el=$('metadata-dialog');host=$('reading-side-panel');}
      else if(key==='language'){
        if(typeof onOpenLanguage==='function'){try{onOpenLanguage();}catch{}}
        else $('ribbon-vocabulary')?.click?.();
        el=$('language-panel');const ownerDialog=el?.closest?.('dialog');if(ownerDialog?.open)ownerDialog.close();
      }
      if(!el){toast?.('该上下文面板暂不可用',true);return null;}
      const parent=el.parentNode,anchor=document.createComment(`dock-slot-${key}`);
      if(parent&&parent.insertBefore)parent.insertBefore(anchor,el);
      const wasHidden=Boolean(el.hidden);
      el.classList.add('in-bottom-dock');if(host)host.classList.add('reader-docked-empty-host');dockBody.append(el);
      if(key==='language')el.hidden=false;
      dockedEntry={key,element:el,anchor,fallbackParent:parent,host,wasOpen,panelKey,wasHidden};
      return el;
    }
    const onRestoreDockChat=()=>{if(!dockedEntry||dockedEntry.key!=='chat')return;dockExpanded=false;restoreDockedNode();syncDock();};
    document.addEventListener('paper-reading:restore-dock-chat',onRestoreDockChat);
    function restoreDockedNode(){
      const entry=dockedEntry;if(!entry)return;
      dockedEntry=null;
      const {element:el,anchor,fallbackParent,host,panelKey,wasOpen,wasHidden,key}=entry;
      el.classList.remove('in-bottom-dock');
      if(anchor.parentNode){anchor.parentNode.insertBefore(el,anchor);anchor.remove();}
      else if(fallbackParent)fallbackParent.appendChild(el);
      if(host)host.classList.remove('reader-docked-empty-host');
      if(key==='language')el.hidden=wasHidden;
      if(!wasOpen&&panelKey){try{panels()?.close?.(panelKey);}catch{}}
    }
    let dockBusy=false;
    function syncDock(){
      if(!dock||!paperDetail||dockBusy)return;
      dockBusy=true;
      try{
      const table=Boolean(workbench()?.isTable?.());
      const eligible=dockBottom&&Boolean(state.active?.pdf)&&!state.active?.archived&&!table&&state.tab!=='graph'&&paperDetail.hidden!==true&&!document.body.classList.contains('board-mode')&&!document.body.classList.contains('latex-focused');
      paperDetail.classList.toggle('reader-dock-bottom',dockBottom);
      dock.hidden=!(eligible&&dockStripVisible);dockReopen.hidden=!(eligible&&!dockStripVisible);
      const open=Boolean(eligible&&dockStripVisible&&dockExpanded&&dockTab);
      dock.classList.toggle('is-expanded',open);dock.classList.toggle('is-collapsed',!open);dock.dataset.state=dock.hidden?'hidden':open?'expanded':'collapsed';
      dockToggle.setAttribute('aria-expanded',String(open));dockToggle.textContent=open?'▾':'▴';
      dock.style.setProperty('--reader-dock-body-height',`${currentDockBodyPx()}px`);
      for(const tab of dockTabs){const on=open&&tab.dataset.dockTab===dockTab;tab.setAttribute('aria-selected',String(on));tab.classList.toggle('active',on);}
      if(open&&dockedEntry?.key!==dockTab){if(!mountDockPanel(dockTab)){dockExpanded=false;dock.classList.remove('is-expanded');dock.classList.add('is-collapsed');dock.dataset.state=dock.hidden?'hidden':'collapsed';}}
      else if(!open)restoreDockedNode();
      }finally{dockBusy=false;}
    }
    let dockDrag=null;
    dockResizer.addEventListener('pointerdown',event=>{if(!dockExpanded)return;event.preventDefault();dockDrag={startY:event.clientY,startHeight:currentDockBodyPx()};window.addEventListener('pointermove',dockDragMove);window.addEventListener('pointerup',dockDragEnd,{once:true});});
    function dockDragMove(event){if(!dockDrag)return;const maxH=Math.min(620,Math.round((paperDetail?.clientHeight||700)*.6));dockBodyHeight=Math.max(140,Math.min(maxH,dockDrag.startHeight+(dockDrag.startY-event.clientY)));dock.style.setProperty('--reader-dock-body-height',`${dockBodyHeight}px`);}
    function dockDragEnd(){window.removeEventListener('pointermove',dockDragMove);if(dockDrag){void patchLayout({dockHeight:dockBodyHeight});dockDrag=null;}}
    let compactToolbarObserver=null,dockResizeObserver=null;
    function applyToolbarWidth(width){
      if(!(width>0))return;
      const next=width<760;compactToolbar=next;
      top?.classList.toggle('reader-compact-toolbar',next);$('paper-tools')?.classList.toggle('reader-compact-toolbar',next);annotationTools.classList.toggle('reader-compact-toolbar',next);
      syncWorkbenchHeight();
    }
    if(typeof window.ResizeObserver==='function'&&top){compactToolbarObserver=new window.ResizeObserver(entries=>applyToolbarWidth(entries?.[0]?.contentRect?.width||top.getBoundingClientRect?.().width||0));compactToolbarObserver.observe(top);}
    const dockMeasureTarget=document.querySelector('.detail-pane')||paperDetail;
    if(typeof window.ResizeObserver==='function'&&dockMeasureTarget){dockResizeObserver=new window.ResizeObserver(entries=>{const w=entries?.[0]?.contentRect?.width||dockMeasureTarget.getBoundingClientRect?.().width||0;if(w>0){dockBottom=w<760;syncDock();}});dockResizeObserver.observe(dockMeasureTarget);}

    function sync(){
      const table=Boolean(workbench()?.isTable()), active=Boolean(state.active&&!state.active.archived&&state.active.resource_kind!=='dataset'), pdf=active&&Boolean(state.active.pdf);
      if((table||state.active?.resource_kind==='dataset')&&focused)leaveFocus();
      panels()?.setReadingActive?.(!table&&active&&state.tab!=='graph',{focused});
      const annotationsPanelOpen=Boolean(!table&&active&&state.tab!=='graph'&&panels()?.visible('annotations'));
      const surface=table?'library':(annotationsPanelOpen||(context==='annotations'&&tool!=='select'))?'annotations':context==='annotations'?'reader':context;
      document.body.classList.toggle('library-mode',table);document.body.classList.toggle('has-paper',active);
      library.setAttribute('aria-pressed',String(table));
      citations.hidden=!active||!['library','reader','annotations'].includes(surface);if(citations.hidden)citations.open=false;
      for(const tab of ribbon.querySelectorAll('[data-tab]')){
        const isPanel=tab.dataset.tab==='annotations'||tab.dataset.tab==='conversation';
        const on=isPanel?!table&&state.tab!=='graph'&&panels()?.visible(tab.dataset.tab==='conversation'?'chat':'annotations'):!table&&(state.tab===tab.dataset.tab||(tab.dataset.tab==='reader'&&(state.tab==='annotations'||state.tab==='conversation')));
        tab.disabled=!active;tab.classList.toggle('active',Boolean(on));tab.setAttribute('aria-pressed',String(Boolean(on)));
      }
      $('metadata-open').disabled=!active;$('metadata-open').setAttribute('aria-pressed',String(Boolean(panels()?.visible('metadata'))));
      appearance.hidden=!pdf;if(!pdf)appearance.open=false;
      fullscreen.disabled=!pdf;fullscreen.textContent=focused?'退出全屏 ⤡':'全屏阅读 ⤢';fullscreen.setAttribute('aria-pressed',String(focused));
      readerTools.hidden=table||!pdf||!['reader','annotations'].includes(surface);
      handwritingToggle.hidden=readerTools.hidden;
      annotationTools.hidden=table||!pdf||surface!=='annotations';
      document.body.classList.toggle('annotation-tools-visible',!annotationTools.hidden);
      if(annotationTools.hidden){penSettings.open=false;presetsMenu.open=false;}
      $('toolbar-actions').hidden=false;libraryTools.hidden=surface!=='library'&&active;
      $('import-open').disabled=false;$('build-bibliography').disabled=false;
      $('metadata-enrich').disabled=!active;
      for(const b of annotationTools.querySelectorAll('[data-reader-tool]'))b.setAttribute('aria-pressed',String(b.dataset.readerTool===tool));
      autoToggle.setAttribute('aria-checked',String(autoMarkup));
      autoToggle.hidden=['ink','square'].includes(tool);widthLabel.hidden=!['ink','square'].includes(tool);
      $('continuous-reader').classList.toggle('pdr-temporary-selection',!autoMarkup||modeMachine.get().mode==='lens');
      input.value=annotationColor();
      presets?.set(input.value);
      resetColor.disabled=!colorOverrides.get(colorPreference(paletteName,tool));
      widthInput.value=String(inkWidth);syncInk();
      if(readerTools.hidden||document.body.classList.contains('board-mode'))status('');
      else if(message.parentNode===annotationTools&&annotationTools.hidden)readerTools.append(message);
      syncModeUI();
      placeMenus();
      syncWorkbenchHeight();
      syncDock();
      contextChanged?.();
    }
    function setContext(value){context=value==='conversation'?'reader':value;sync();}
    function arrangeControls(){
      arrangeTopbarContext();
      ensureWorkspaceEntryMenu();
      if(!ribbon)return;
      const ribbonTabs=[...ribbon.querySelectorAll('[data-tab]')];
      const tabFor=name=>ribbonTabs.find(tab=>tab.dataset?.tab===name)||null;
      library.classList.add('view-tab');
      for(const tab of ribbonTabs){
        const key=tab.dataset?.tab;
        if(key==='reader'||key==='graph')tab.classList.add('view-tab');
        else if(key==='annotations'||key==='conversation')tab.classList.add('panel-toggle');
      }
      const nextGroups=[];
      const group=(parent,label,controls,extraClass)=>{
        const items=controls.filter(Boolean);
        if(!parent||!items.length)return null;
        const section=node('div',null,extraClass?`reader-control-group ${extraClass}`:'reader-control-group');
        section.setAttribute('role','group');section.setAttribute('aria-label',label);
        section.append(...items);parent.append(section);nextGroups.push(section);return section;
      };
      if(!ribbonMore){
        ribbonMore=node('details',null,'ribbon-overflow-menu');ribbonMore.append(node('summary','更多工具','button subtle'));
        ribbonMorePanel=node('div',null,'ribbon-overflow-panel');ribbonMorePanel.style.position='fixed';ribbonMore.append(ribbonMorePanel);
        bindMenu(ribbonMore,ribbonMorePanel);
      }
      if(!paperMore){
        paperMore=node('details',null,'paper-tools-more');paperMore.append(node('summary','更多操作','button subtle'));
        paperMorePanel=node('div',null,'paper-tools-more-panel');paperMorePanel.style.position='fixed';paperMore.append(paperMorePanel);
        bindMenu(paperMore,paperMorePanel);
      }
      group(ribbon,'阅读工作区',[library,tabFor('reader'),tabFor('graph')]);
      group(ribbon,'阅读面板',[tabFor('annotations'),tabFor('conversation')],'reader-panel-toggles');
      group(ribbon,'阅读显示',[appearance,fullscreen]);
      ribbon.append(ribbonMore);
      if(!ribbonExportLibrary)ribbonExportLibrary=button('ribbon-export-library','导出文献库',()=>{$('export-library')?.click();if(ribbonMore)ribbonMore.open=false;});
      group(ribbonMorePanel,'文献资料',[$('metadata-open'),$('paper-reveal'),ribbonExportLibrary]);
      group(ribbonMorePanel,'研究材料',[$('paper-datasets'),$('knowledge-open')]);
      group(ribbonMorePanel,'语言与参考',[$('ribbon-vocabulary'),$('ribbon-encyclopedia')]);
      ribbon.append(ribbonStatus);

      const find=$('reader-find');
      if(readerTools){
        readerTools.append(zoomGroup,layoutGroup,backPosition,...(find?[find]:[]),locateNotes);
        for(const old of [...readerTools.children])if(old.classList?.contains('reader-control-group'))old.remove();
        group(readerTools,'PDF 缩放与页面显示',[zoomGroup,layoutGroup,smartFitButton]);
        group(readerTools,'标注锁定与 AI 镜头',[pinButton,lensTranslateButton,lensAskButton,modePill]);
        group(readerTools,'返回与批注定位',[backPosition,find,locateNotes]);
      }
      const toolbar=$('paper-tools');
      if(toolbar){
        group(toolbar,'阅读布局',[$('reading-sidebar-toggle')]);
        group(toolbar,'PDF 导航',[readerTools],'reader-pdf-nav-group');
        group(toolbar,'引用与导出',[$('toolbar-copy-apa'),citations]);
        group(toolbar,'文献库与数据集',[libraryTools,$('toolbar-dataset')]);
        toolbar.append(paperMore);
        group(paperMorePanel,'批注与伴学',[handwritingToggle,$('companion-toggle'),$('paper-analysis-open')]);
        group(paperMorePanel,'阅读项目与画板',[$('paper-projects'),$('paper-board-open'),$('paper-board-new')]);
        if(inkBar){if(inkBar.parentNode!==toolbar)toolbar.prepend(inkBar);inkBar.style.order='99';}
      }
      for(const old of [...ribbonGroups,...toolbarGroups])if(!nextGroups.includes(old))old.remove?.();
      ribbonGroups=nextGroups.filter(g=>g.parentNode===ribbon||g.parentNode===ribbonMorePanel);
      toolbarGroups=nextGroups.filter(g=>g.parentNode===toolbar||g.parentNode===paperMorePanel);
      const headerCopy=$('toolbar-copy-apa');if(headerCopy)headerCopy.hidden=true;
      syncWorkbenchHeight();
    }
    function leaveFocus(){
      focused=false;document.body.classList.remove('reader-focused');
      if(document.fullscreenElement)void document.exitFullscreen().catch(()=>{});
    }
    async function toggleFullscreen(){
      if(focused){if(document.fullscreenElement)await document.exitFullscreen().catch(()=>{});focused=false;document.body.classList.remove('reader-focused');sync();reader()?.resize();return;}
      await navigate('reader');focused=true;document.body.classList.add('reader-focused');sync();
      try{if(document.documentElement.requestFullscreen)await document.documentElement.requestFullscreen();else status('已展开阅读区域。此窗口未提供系统全屏。');}
      catch{status('已展开阅读区域。此窗口未允许系统全屏，可用同一按钮退出。');}
      reader()?.resize();
    }
    const fullscreenChange=()=>{if(!document.fullscreenElement&&focused){focused=false;document.body.classList.remove('reader-focused');sync();reader()?.resize();}};
    const keydown=e=>{
      if(e.defaultPrevented)return;
      if(e.key==='Escape'){
        if(document.querySelector('dialog[open]:not(#metadata-dialog)'))return;
        if(menus.some(({disclosure})=>disclosure.open)||document.querySelector('details.selection-more[open]'))return;
        const bar=$('selection-tools');
        if(bar&&!bar.hidden){$('clear-selection')?.click?.();bar.hidden=true;try{reader()?.clearSelectionDraft?.();}catch{}e.stopPropagation();return;}
        const ms=modeMachine.get();
        if(ms.mode!=='read'||tool!=='select'){unlockToRead();e.stopPropagation();return;}
        if(focused){void toggleFullscreen();}
        return;
      }
      const hasSelection=Boolean(activeSelection()?.text?.trim());
      const surfaceActive=!workbench()?.isTable?.()&&Boolean(state.active?.pdf)&&(state.tab==='reader'||state.tab==='annotations'||Boolean(document.activeElement?.closest?.('#continuous-reader, #reader-content, #toolbar-annotation, #toolbar-reader')));
      const action=window.PaperReaderModes?.resolveReaderShortcut?.(e,{doc:document,mode:modeMachine.get().mode,hasSelection,surfaceActive});
      if(!action)return;
      if(action.type==='color'){e.preventDefault();setAnnotationColor(action.color);return;}
      e.preventDefault();
      if(action.type==='highlight')void quickHighlight(activeSelection(),annotationColor(),'highlight');
      else if(action.type==='highlight-note')void highlightWithNote(activeSelection());
      else if(action.type==='highlight-board')void addSelectionToBoard(activeSelection());
    };
    const closeMenus=e=>{for(const {disclosure} of menus)if(disclosure.open&&!disclosure.contains(e.target))disclosure.open=false;};
    const menuKey=e=>{if(e.key!=='Escape')return;const active=menus.find(({disclosure})=>disclosure.open);if(!active)return;active.disclosure.open=false;active.disclosure.querySelector('summary').focus();e.stopImmediatePropagation();};
    document.addEventListener('click',closeMenus);document.addEventListener('keydown',menuKey,true);
    document.addEventListener('scroll',placeMenus,true);window.addEventListener('resize',placeMenus);
    const menuObserver=typeof ResizeObserver==='function'?new ResizeObserver(placeMenus):null;menuObserver?.observe(top);
    document.addEventListener('fullscreenchange',fullscreenChange);document.addEventListener('keydown',keydown);
    // Prevent a homepage link from discarding a question/metadata draft.
    document.querySelector('.brand').addEventListener('click',e=>{e.preventDefault();workbench()?.setTable(true);});
    arrangeTopbarContext();
    ensureWorkspaceEntryMenu();
    applyTool();
    sync();
    return {sync,setContext,arrangeControls,status,leaveFocus,inkChanged,inkSaving,inputChanged,queueChanged,focusChanged,zoomChanged,linkedChanged,setInkQueue(value){inkQueue=value;},setTool(value){if(!readerToolsAvailable.has(value))return;tool=value;context='annotations';applyModeSnapshot(modeMachine.selectTool(value));},tool:()=>({type:tool,color:annotationColor(),width:inkWidth,markup}),autoMarkup:()=>autoMarkup&&modeMachine.get().mode!=='lens',markup:()=>markup,isFocused:()=>focused,
      mode:()=>({...modeMachine.get()}),unlock:()=>unlockToRead(),enterLens:kind=>enterLens(kind),isLensActive:()=>modeMachine.get().mode==='lens',
      setSmartFit(value){const enabled=reader()?.setSmartFit?.(value);smartFitButton.setAttribute('aria-pressed',String(Boolean(enabled)));return enabled;},
      dockState:()=>({bottom:dockBottom,visible:!dock.hidden,expanded:Boolean(dockExpanded&&dockTab),tab:dockTab,panelInDock:Boolean(dockedEntry)}),
      annotationColor, setAnnotationPalette(value) {
        if (!Object.hasOwn(annotationPalettes,value) || value===paletteName) return;
        paletteName=value;
        applyTool();
        sync();
      },
      dispose(){document.removeEventListener('paper-reading:restore-dock-chat',onRestoreDockChat);restoreDockedNode();compactToolbarObserver?.disconnect();dockResizeObserver?.disconnect();window.removeEventListener('pointermove',dockDragMove);window.removeEventListener('paper-reader:lens-select',onPdfLensSelect);dock.remove();dockReopen.remove();if(zoomSaveTimer!==null)window.clearTimeout(zoomSaveTimer);for(const {disclosure,update} of organizerDisclosures)disclosure.removeEventListener('toggle',update);for(const {disclosure,toggle} of menus)disclosure.removeEventListener('toggle',toggle);menuObserver?.disconnect();workbenchHeightObserver?.disconnect();window.removeEventListener('beforeunload',beforeUnload);window.removeEventListener('resize',placeMenus);document.removeEventListener('scroll',placeMenus,true);document.removeEventListener('click',closeMenus);document.removeEventListener('keydown',menuKey,true);document.removeEventListener('fullscreenchange',fullscreenChange);document.removeEventListener('keydown',keydown);}};
  }
  return {create};
})();
