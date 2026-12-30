'use strict';
// Reading overlays move the existing controls; their listeners, drafts and
// native-conversation state stay owned by the original reader components.
window.PaperReadingPanels = (() => {
  const names = new Set(['annotations','metadata','chat']);
  const SHORT_TAB_LABELS = { 'pdf-search': '搜索' };
  function create({root,annotationsRoot,conversationRoot,metadataRoot,libraryRoot,sidebarToggle,onAnnotationsRequest,onChatVisibility,onPanelChange,onChatPlacementChange,toast,persistence}) {
    if (!root || !annotationsRoot || !conversationRoot || !metadataRoot) throw new Error('Reading panels require the workspace and three existing content roots');
    let sidebar = null, side = 'left', sideRevision=0, chatOpen = false, collapsed = false, paper = null, disposed = false, lastChatVisible = false, readingActive=true, sharedOpen=false, railWidth=null;
    let chatPlacement='rail', chatPlacementTouched=false, lastNotifiedPlacement='', railReturnSidebar='annotations', railChatHost=null, railChatPanel=null;
    // Panels another surface owns (today the LaTeX workspace's DSH collaboration). They live in
    // the same rail, with the same side toggle, width and resizer as the annotation panel; the
    // reading tabs step aside while such a panel is active and come back untouched after.
    let externalActive = false, annotationContext = false, sharedHidden = false, focused = false;
    const narrow = window.matchMedia?.('(max-width: 620px)');
    const narrowBoard = window.matchMedia?.('(max-width: 640px)');
    const extraPanels = new Map();
    const panelAliases = new Map();
    const listeners = [], originals = [annotationsRoot,conversationRoot,metadataRoot].map(element=>({element,parent:element.parentNode,next:element.nextSibling,hidden:element.hidden,open:element.open}));
    const make = (tag,className,text) => {const element=document.createElement(tag);element.className=className;if(text!==undefined)element.textContent=text;return element;};
    const listen = (element,event,fn) => {element.addEventListener(event,fn);listeners.push(()=>element.removeEventListener(event,fn));};
    const button = (label,fn,className='reading-panel-button') => {const element=make('button',className,label);element.type='button';listen(element,'click',fn);return element;};
    const aside=make('aside','reading-side-panel');aside.id='reading-side-panel';aside.setAttribute('aria-label','阅读侧栏');
    const asideHeader=make('header','reading-panel-header'), asideTitle=make('strong','reading-panel-title','批注');
    const move=button('移至右侧',()=>setSide(side==='left'?'right':'left'));move.id='reading-panel-side';
    const asideClose=button('×',()=>close(sidebar));asideClose.setAttribute('aria-label','收起阅读侧栏');
    const asideBody=make('div','reading-panel-body');asideHeader.append(asideTitle,move,asideClose);asideBody.append(annotationsRoot,metadataRoot);aside.append(asideHeader,asideBody);
    // The existing shelf and annotations occupy one rail. Move, never clone,
    // their nodes so search, scroll positions and annotation handlers survive.
    const libraryChildren=libraryRoot?[...libraryRoot.children]:[];
    const libraryContent=libraryRoot?make('div','reading-library-content'):null;
    const sharedHeader=libraryRoot?make('header','reading-sidebar-header'):null;
    let libraryTab, annotationsTab, sharedMove, sharedClose;
    if(libraryRoot){
      libraryContent.id='reading-sidebar-library-content';libraryContent.setAttribute('role','tabpanel');libraryContent.setAttribute('aria-labelledby','reading-sidebar-library');
      libraryContent.append(...libraryChildren);
      const tablist=make('div','reading-sidebar-tabs');tablist.setAttribute('role','tablist');tablist.setAttribute('aria-label','阅读侧栏内容');
      libraryTab=button('资料库',showLibrary);libraryTab.id='reading-sidebar-library';
      annotationsTab=button('批注',()=>{if(onAnnotationsRequest)onAnnotationsRequest();else show('annotations');});annotationsTab.id='reading-sidebar-annotations';
      for(const [tab,panel,full] of [[libraryTab,libraryContent.id,'资料库'],[annotationsTab,annotationsRoot.id,'批注']]){tab.setAttribute('role','tab');tab.setAttribute('aria-controls',panel);tab.setAttribute('aria-label',full);tab.title=full;}
      const selectTab=tab=>{tab.focus();tab.click();};
      listen(tablist,'keydown',event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const tabs=[libraryTab,annotationsTab,...[...extraPanels.values()].map(panel=>panel.tab)].filter(tab=>!tab.hidden&&!tab.disabled);const index=tabs.indexOf(event.target);const next=event.key==='Home'?tabs[0]:event.key==='End'?tabs.at(-1):tabs[(index+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length];if(next)selectTab(next);});
      tablist.append(libraryTab,annotationsTab);
      sharedMove=button('⇄',()=>setSide(side==='left'?'right':'left'));sharedMove.id='reading-sidebar-side';
      sharedClose=button('×',()=>{
        if(canToggleRail()){setRailVisible(false);sidebarToggle?.focus();return;}
        sharedOpen=false;if(sidebar==='annotations'||extraPanels.has(sidebar))sidebar=null;render();
      });sharedClose.id='reading-sidebar-close';sharedClose.setAttribute('aria-label','收起阅读侧栏');
      const pager=make('div','annotation-pagination');pager.id='annotation-pagination';pager.setAttribute('aria-label','批注分页');pager.addEventListener('click',event=>{const action=event.target.closest('[data-note-action]')?.dataset.noteAction;if(action)annotationsRoot.dispatchEvent(new CustomEvent('annotation-page',{detail:action,bubbles:true}));});sharedHeader.append(tablist,pager,sharedMove,sharedClose);
      annotationsRoot.setAttribute('role','tabpanel');annotationsRoot.setAttribute('aria-labelledby',annotationsTab.id);
      libraryRoot.append(sharedHeader,libraryContent,annotationsRoot);libraryRoot.classList.add('shared-reading-sidebar');
    }
    const chat=make('aside','reading-chat-panel');chat.id='reading-chat-panel';chat.setAttribute('aria-label','浮动论文对话');
    const chatHeader=make('header','reading-panel-header'),chatTitle=make('strong','reading-panel-title','论文对话');
    const collapse=button('收起',()=>{collapsed=!collapsed;render();});collapse.id='reading-chat-collapse';collapse.setAttribute('aria-controls','reading-chat-content');
    const chatClose=button('×',()=>close('chat'));chatClose.setAttribute('aria-label','关闭浮动对话');
    const chatBody=make('div','reading-chat-content');chatBody.id='reading-chat-content';chatBody.append(conversationRoot);
    const railPlaceBtn=button('侧栏',()=>{setConversationPlacement('rail');openConversation();});railPlaceBtn.id='reading-chat-dock-rail';railPlaceBtn.title='停靠到右侧栏「对话」页签';
    chatHeader.append(chatTitle,collapse,chatClose);chat.append(chatHeader,chatBody);
    root.classList.add('paper-reading-workspace');root.append(aside,chat);
    // The catalogue can hide the reader while editing one of its rows. Keep the
    // same nonmodal form reachable there without creating a second editor.
    const globalHost=make('div','paper-reading-workspace reading-panels-global-host');globalHost.hidden=true;document.body.append(globalHost);
    annotationsRoot.classList.add('reading-annotations-content');metadataRoot.classList.add('reading-metadata-content');conversationRoot.classList.add('reading-conversation-content');
    let layoutReady=Promise.resolve();
    const ready=persistence?Promise.resolve().then(()=>persistence.get('preferences')).then(value=>{const saved=value?.['reading-panel-side'];if(!disposed&&!sideRevision&&(saved==='left'||saved==='right')){side=saved;render();}}).catch(error=>toast?.(`无法读取侧栏偏好：${error.message}`,true)):Promise.resolve();
    // Free rail width: a draggable separator between the rail and the document,
    // persisted per library; media-query defaults apply until the user drags.
    const workspace=libraryRoot?.parentNode;
    const resizer=workspace?make('div','reading-rail-resizer'):null;
    if(resizer){
      resizer.id='reading-rail-resizer';resizer.setAttribute('role','separator');resizer.setAttribute('aria-orientation','vertical');resizer.setAttribute('aria-label','拖动调整阅读与批注栏宽度');resizer.tabIndex=0;resizer.hidden=true;
      const clampWidth=value=>{const w=workspace?.getBoundingClientRect?.().width||0, maxByWorkspace=w>0?Math.max(160,Math.min(360,Math.floor(w*0.36))):320;return Math.max(160,Math.min(Math.min(720,maxByWorkspace),Math.round(value)));};
      function applyWidth(value){railWidth=clampWidth(value);workspace.style.setProperty('--rail-width',`${railWidth}px`);}
      function removeWidth(){railWidth=null;workspace.style.removeProperty('--rail-width');}
      const measureWidth=()=>libraryRoot.getBoundingClientRect().width;
      const resizeDirection=()=>side==='right'?-1:1;
      function saveWidth(){if(persistence)void persistence.patch('reader:layout',{rail_width:railWidth}).catch(error=>toast?.(`侧栏宽度尚未保存：${error.message}`,true));}
      let drag=null;
      listen(resizer,'pointerdown',event=>{
        if(event.button!==0||drag)return;
        event.preventDefault();resizer.setPointerCapture(event.pointerId);
        drag={id:event.pointerId,x:event.clientX,width:measureWidth(),direction:resizeDirection(),changed:false};
        resizer.classList.add('is-active');
      });
      listen(resizer,'pointermove',event=>{
        if(!drag||event.pointerId!==drag.id)return;
        const width=clampWidth(drag.width+(event.clientX-drag.x)*drag.direction);
        if(width===railWidth||(!drag.changed&&width===Math.round(drag.width)))return;
        applyWidth(width);drag.changed=true;
      });
      const finish=event=>{
        if(!drag||event.pointerId!==drag.id)return;
        if(drag.changed)saveWidth();
        drag=null;resizer.classList.remove('is-active');
      };
      listen(resizer,'pointerup',finish);listen(resizer,'pointercancel',finish);listen(resizer,'lostpointercapture',finish);
      listen(window,'resize',()=>{if(!disposed&&railWidth!==null)applyWidth(railWidth);});
      listen(resizer,'keydown',event=>{
        if(drag||!['ArrowLeft','ArrowRight'].includes(event.key))return;
        event.preventDefault();
        const step=(event.shiftKey?24:8)*(event.key==='ArrowRight'?1:-1)*resizeDirection();
        applyWidth(measureWidth()+step);saveWidth();
      });
      workspace.append(resizer);
      if(persistence)layoutReady=persistence.get('reader:layout').then(value=>{const saved=Number(value?.rail_width);if(!disposed&&Number.isFinite(saved)&&saved>=160&&saved<=720)applyWidth(saved);if(!disposed&&!chatPlacementTouched&&(value?.chat_placement==='rail'||value?.chat_placement==='float')){chatPlacement=value.chat_placement;notify();render(false);}}).catch(()=>{});
    }
    function chatPanelVisible() {
      if(disposed)return false;
      const inRail=Boolean(libraryRoot&&sidebar==='paper-chat'&&sharedOpen&&!sharedHidden&&!externalActive&&!railChatHost?.hidden);
      return Boolean((chatOpen&&!collapsed&&conversationRoot.parentNode===chatBody)||inRail);
    }
    function notify() {
      const visible=chatPanelVisible();
      if(visible!==lastChatVisible){lastChatVisible=visible;onChatVisibility?.(visible);}
      onPanelChange?.({side,sidebar,chat:visible,chatOpen,chatCollapsed:chatOpen&&collapsed,chatPlacement});
      if(chatPlacement!==lastNotifiedPlacement){lastNotifiedPlacement=chatPlacement;onChatPlacementChange?.(chatPlacement);}
    }
    function railVisible() {
      const compact = annotationContext ? narrowBoard?.matches : narrow?.matches;
      return !sharedHidden && (sharedOpen || (!compact && !focused));
    }
    function canToggleRail() {
      return Boolean(libraryRoot && !externalActive && (annotationContext || (readingActive && paper && !paper.archived)));
    }
    function setRailVisible(value) {
      sharedHidden=!value;
      sharedOpen=value;
      render();
    }
    if(sidebarToggle)listen(sidebarToggle,'click',()=>{if(canToggleRail())setRailVisible(!railVisible());});
    const setAttrIfChanged=(el,name,value)=>{if(el&&el.getAttribute(name)!==String(value))el.setAttribute(name,String(value));};
    function render(emit=true) {
      if(disposed)return;
      root.dataset.readingSide=side;root.classList.toggle('has-reading-sidebar',Boolean(sidebar)&&(!libraryRoot||sidebar==='metadata')&&!aside.classList.contains('paper-floating-positioned'));
      placeSidebar();
      aside.hidden=!sidebar||(Boolean(libraryRoot)&&(sidebar==='annotations'||extraPanels.has(sidebar)));asideTitle.textContent=sidebar==='metadata'?'资料详情':'批注';
      move.textContent=side==='left'?'移至右侧':'移至左侧';
      const annotationActive = readingActive || annotationContext;
      const railToggleAvailable=canToggleRail();
      annotationsRoot.hidden=sidebar!=='annotations'||(Boolean(libraryRoot)&&(!annotationActive||(railToggleAvailable&&sharedHidden)));metadataRoot.hidden=sidebar!=='metadata';
      if(sidebarToggle){
        const expanded = railToggleAvailable && railVisible();
        sidebarToggle.hidden=!railToggleAvailable;
        setAttrIfChanged(sidebarToggle,'aria-checked',String(expanded));
        sidebarToggle.title=expanded?'收起侧边栏':'展开侧边栏';
      }
      if(libraryRoot){
        const selectedExtra=extraPanels.has(sidebar)&&(externalActive||readingActive)?sidebar:null;
        const annotations=annotationActive&&!externalActive&&sidebar==='annotations';
        sharedHeader.hidden=!(annotationActive||externalActive);
        libraryContent.hidden=annotations||externalActive||Boolean(selectedExtra);
        libraryRoot.dataset.sidebarPanel=selectedExtra||(annotations?'annotations':'library');
        libraryRoot.parentNode.classList.toggle('shared-sidebar-open',(annotationActive||externalActive)&&sharedOpen);
        libraryRoot.parentNode.classList.toggle('reading-sidebar-hidden',railToggleAvailable&&sharedHidden);
        libraryRoot.parentNode.dataset.sidebarSide=(annotationActive||externalActive)?side:'left';
        libraryTab.hidden=externalActive;
        annotationsTab.hidden=externalActive;
        setAttrIfChanged(libraryTab,'aria-selected',String(!annotations&&!externalActive&&!selectedExtra));libraryTab.tabIndex=annotations||externalActive||selectedExtra?-1:0;
        setAttrIfChanged(annotationsTab,'aria-selected',String(annotations));annotationsTab.tabIndex=annotations?0:-1;annotationsTab.disabled=externalActive||(!annotationContext&&(!paper||paper.archived));
        for(const panel of extraPanels.values()){
          const active=selectedExtra===panel.id;
          panel.tab.hidden=panel.reading?externalActive:!externalActive;panel.tab.disabled=panel.reading&&(!paper||paper.archived);setAttrIfChanged(panel.tab,'aria-selected',String(active));panel.tab.tabIndex=active?0:-1;
          panel.element.hidden=!active;
        }
        const direction=side==='left'?'移至右侧':'移至左侧';sharedMove.title=direction;setAttrIfChanged(sharedMove,'aria-label',direction);
      }
      if(resizer)resizer.hidden=!((annotationActive||externalActive)&&sharedOpen);
      if(metadataRoot.tagName==='DIALOG') {
        if(sidebar==='metadata'&&!metadataRoot.open)metadataRoot.show();
        else if(sidebar!=='metadata'&&metadataRoot.open)metadataRoot.close();
      }
      const chatInFloat=conversationRoot.parentNode===chatBody;
      chat.hidden=!chatInFloat||!chatOpen;chatBody.hidden=chatInFloat&&collapsed;if(chatInFloat)conversationRoot.hidden=!chatOpen||collapsed;
      chat.classList.toggle('is-collapsed',Boolean(chatInFloat&&collapsed));collapse.textContent=collapsed?'展开':'收起';setAttrIfChanged(collapse,'aria-expanded',String(!(chatInFloat&&collapsed)));
      railPlaceBtn.hidden=chatPlacement!=='float';
      chatTitle.textContent=paper?.title?`论文对话 · ${paper.title}`:'论文对话';chatTitle.title=paper?.title||'';
      if(emit)notify();
    }
    function placeSidebar() {
      const global=sidebar==='metadata'&&(aside.classList.contains('paper-floating-positioned')||typeof root.getClientRects==='function'&&root.getClientRects().length===0);
      const floatingChat=chat.classList.contains('paper-floating-positioned');
      globalHost.dataset.readingSide=side;globalHost.hidden=!global&&!(floatingChat&&chatOpen);
      const host=global?globalHost:root;if(aside.parentNode!==host)host.append(aside);
      if(floatingChat&&chat.parentNode!==globalHost)globalHost.append(chat);
    }
    function known(name) {const canonical=panelAliases.get(name)||name;if(!names.has(canonical)&&!extraPanels.has(canonical))throw new Error('Unknown reading panel');return canonical;}
    let softRevealTimer = null;
    function softReveal(name) {
      const canonical = panelAliases.get(name) || name;
      if (disposed || (!names.has(canonical) && !extraPanels.has(canonical))) return false;
      const open = visible(canonical);
      if (open) return true;
      // Zotero 7.0.9 style: clicking a highlight in the PDF never steals the rail tab.
      // Leave only a quiet badge on the annotations tab; card linking scrolls when open.
      const tab = canonical === 'annotations' ? annotationsTab : null;
      if (tab?.classList) {
        tab.classList.toggle('soft-reveal-pending', true);
        if (softRevealTimer !== null) window.clearTimeout(softRevealTimer);
        softRevealTimer = window.setTimeout(() => { softRevealTimer = null; tab.classList.toggle('soft-reveal-pending', false); }, 1800);
      }
      return false;
    }
    function setConversationPlacement(value,{open=chatPanelVisible()}={}){
      if(value!=='rail'&&value!=='float')return chatPlacement;
      chatPlacement=value;chatPlacementTouched=true;
      if(persistence)void persistence.patch('reader:layout',{chat_placement:value}).catch(()=>{});
      if(open)openConversation();else render();return chatPlacement;
    }
    function openConversation({placement}={}){
      if(disposed)return false;
      if(placement==='rail'||placement==='float'){chatPlacement=placement;chatPlacementTouched=true;}
      if(!railChatHost){chatPlacement='float';}
      if(!paper||paper.archived){toast?.('请先打开一篇可阅读的文献。',true);return false;}
      if(conversationRoot.classList.contains('in-bottom-dock')&&typeof document.dispatchEvent==='function'&&typeof window.CustomEvent==='function')document.dispatchEvent(new window.CustomEvent('paper-reading:restore-dock-chat'));
      if(chatPlacement==='rail'){
        if(sidebar&&sidebar!=='paper-chat')railReturnSidebar=sidebar;
        if(conversationRoot.parentNode!==railChatHost)railChatHost.append(conversationRoot);
        conversationRoot.hidden=false;railChatHost.hidden=false;
        chatOpen=false;collapsed=false;externalActive=false;sidebar='paper-chat';sharedOpen=true;sharedHidden=false;
        render();return true;
      }
      if(conversationRoot.parentNode!==chatBody)chatBody.append(conversationRoot);
      conversationRoot.hidden=false;
      if(sidebar==='paper-chat'){sidebar=railReturnSidebar||'annotations';sharedOpen=true;}
      return show('chat');
    }
    function closeConversation(){
      if(disposed)return;
      if(sidebar==='paper-chat'){sidebar=railReturnSidebar||'annotations';sharedOpen=true;}
      chatOpen=false;collapsed=false;render();
    }
    function toggleConversation(){if(chatPanelVisible()){closeConversation();return true;}return openConversation();}
    function show(name, options = {}) {
      name=known(name);if(disposed)return false;
      if(name==='paper-chat')return openConversation({placement:'rail'});
      if (options?.fromPdfClick) return softReveal(name);
      // A panel another surface owns needs no paper: it belongs to that surface, not the reader.
      if(extraPanels.has(name)){const panel=extraPanels.get(name);if(panel.reading&&(!paper||paper.archived))return false;externalActive=!panel.reading;sidebar=name;sharedOpen=true;if(panel.reading)sharedHidden=false;render();panel.onShow?.();return true;}
      if(name!=='metadata'&&!(name==='annotations'&&annotationContext)&&(!paper||paper.archived)){toast?.('请先打开一篇可阅读的文献。',true);return false;}
      if(name==='chat'){chatOpen=true;collapsed=false;}else {sidebar=name;if(name==='annotations'){sharedOpen=true;sharedHidden=false;}}
      render();return true;
    }
    function close(name) {
      if(name===null||name===undefined||disposed)return;
      name=known(name);
      if(name==='paper-chat'){closeConversation();return;}
      if(name==='chat')chatOpen=false;
      else if(sidebar===name){
        sidebar=null;
        if(extraPanels.has(name))sharedOpen=false;
      }else return;
      render();
    }
    function visible(name) {name=panelAliases.get(name)||name;if(!names.has(name)&&!extraPanels.has(name))return false;if(name==='chat')return chatPanelVisible();if(name==='paper-chat')return chatPanelVisible()&&sidebar==='paper-chat';return !disposed&&(sidebar===name&&(!extraPanels.get(name)?.reading||readingActive)&&!(canToggleRail()&&sharedHidden&&(name==='annotations'||extraPanels.get(name)?.reading)));}
    function toggle(name) {return visible(name)?close(name):show(name);}
    function setSide(value,{persist=true}={}) {
      if(!['left','right'].includes(value))throw new Error('Reading sidebar side must be left or right');
      if(disposed)return;sideRevision++;if(side===value&&!persist)return;window.PaperFloatingWindows?.reset(aside);side=value;if(persist&&persistence)void persistence.patch('preferences',{'reading-panel-side':side}).catch(error=>toast?.(`侧栏偏好尚未保存：${error.message}`,true));render();
    }
    function paperChanged(value) {
      paper=value&&typeof value.id==='string'?{id:value.id,title:String(value.title||'').slice(0,500),archived:Boolean(value.archived)}:null;
      if(!paper||paper.archived){if(!annotationContext)sidebar=null;chatOpen=false;}
      render();
    }
    function setReadingActive(value,{focused:inFocus=focused}={}){const next=Boolean(value);if(next===readingActive&&inFocus===focused)return;readingActive=next;focused=inFocus;render(false);}
    /** Register a rail panel another surface owns; nothing changes until it is shown. */
    function registerPanel({id,label,element,aliases=[],reading=false,onShow}={}) {
      if(typeof id!=='string'||!id.trim()||typeof label!=='string'||!label.trim()||!element)throw new Error('A rail panel needs an id, a label and an element');
      if(disposed)throw new Error('Reading panels are disposed');
      if(extraPanels.has(id))return extraPanels.get(id);
      if(panelAliases.has(id)||!Array.isArray(aliases)||new Set(aliases).size!==aliases.length||aliases.some(alias=>typeof alias!=='string'||!alias.trim()||alias===id||names.has(alias)||extraPanels.has(alias)||panelAliases.has(alias)))throw new Error('Panel aliases must be unique unused names');
      const tab=button(SHORT_TAB_LABELS[id]||label,()=>{if(sidebar===id&&!reading)close(id);else show(id);});
      tab.id=`reading-sidebar-${id}`;tab.setAttribute('role','tab');tab.setAttribute('aria-controls',element.id||id);tab.setAttribute('aria-label',label);tab.title=label;
      if(!element.id)element.id=id;
      element.setAttribute('role','tabpanel');element.setAttribute('aria-labelledby',tab.id);element.hidden=true;
      const tablist=sharedHeader?sharedHeader.querySelector('.reading-sidebar-tabs'):null;
      if(tablist)tablist.append(tab);
      if(libraryRoot&&annotationsRoot.parentNode===libraryRoot)libraryRoot.insertBefore(element,annotationsRoot);
      else if(annotationsRoot.parentNode)annotationsRoot.parentNode.insertBefore(element,annotationsRoot.nextSibling);
      const panel={id,label,element,tab,reading:Boolean(reading),onShow};extraPanels.set(id,panel);for(const alias of aliases)panelAliases.set(alias,id);render(false);return panel;
    }
    /** Hand the rail to an external surface (its tabs only) or give it back to reading. */
    function setExternal(value) {
      const next=Boolean(value);if(next===externalActive)return;
      externalActive=next;
      if(next){sidebar=null;sharedOpen=false;}
      else if(extraPanels.has(sidebar))sidebar=null;
      render(false);
    }
    function showLibrary(){if(disposed)return;sharedOpen=true;sharedHidden=false;if(sidebar==='annotations'||extraPanels.get(sidebar)?.reading)sidebar=null;render();}
    const resize = () => {if(disposed)return;root.classList.toggle('reading-panels-roomy',root.clientWidth>=880);placeSidebar();};
    const observer=typeof window.ResizeObserver==='function'?new window.ResizeObserver(resize):null;
    observer?.observe(root);listen(window,'resize',resize);resize();
    for(const query of [narrow,narrowBoard])if(query?.addEventListener)listen(query,'change',()=>render(false));
    listen(metadataRoot,'close',()=>{if(sidebar==='metadata')close('metadata');});
    for(const panel of [aside,chat])listen(panel,'paper-floating-positioned',()=>render(false));
    for(const panel of [aside,chat])listen(panel,'keydown',event=>{if(event.key==='Escape'&&!event.defaultPrevented){event.preventDefault();close(panel===chat?'chat':sidebar);}});
    if(libraryRoot)listen(libraryRoot,'keydown',event=>{if(event.key==='Escape'&&sidebar==='annotations'&&!event.defaultPrevented){event.preventDefault();sharedOpen=false;close('annotations');}});
    if(libraryRoot){
      railChatHost=make('div','paper-chat-rail-host');railChatHost.id='paper-chat-rail-host';
      railChatPanel=registerPanel({id:'paper-chat',label:'对话',element:railChatHost,reading:true});
      const tablist=sharedHeader?.querySelector('.reading-sidebar-tabs');if(tablist)tablist.insertBefore(railChatPanel.tab,annotationsTab.nextSibling);
    }
    render(false);
    return {toggle,show,softReveal,close,setSide,paperChanged,setReadingActive,showLibrary,visible,registerPanel,setExternal,openConversation,closeConversation,toggleConversation,setConversationPlacement,getConversationPlacement:()=>chatPlacement,setAnnotationContext(value){annotationContext=Boolean(value);if(!annotationContext&&(!paper||paper.archived)&&sidebar==='annotations'){sidebar=null;sharedOpen=false;}render(false);},ready:Promise.all([ready,layoutReady]).then(()=>undefined),dispose(){
      if(disposed)return;disposed=true;if(softRevealTimer!==null)window.clearTimeout(softRevealTimer);observer?.disconnect();for(const off of listeners)off();
      if(lastChatVisible)onChatVisibility?.(false);
      for(const {element,parent,next,hidden,open} of originals){
        if(element.tagName==='DIALOG'&&element.open&&!open)element.close();
        if(parent){if(next?.parentNode===parent)parent.insertBefore(element,next);else parent.append(element);}
        element.hidden=hidden;
      }
      annotationsRoot.classList.remove('reading-annotations-content');metadataRoot.classList.remove('reading-metadata-content');conversationRoot.classList.remove('reading-conversation-content');
      for(const panel of extraPanels.values()){panel.tab.remove();panel.element.remove();}
      extraPanels.clear();
      panelAliases.clear();
      if(sidebarToggle){sidebarToggle.hidden=true;sidebarToggle.setAttribute('aria-checked','false');}
      if(libraryRoot){libraryRoot.append(...libraryChildren);sharedHeader.remove();libraryContent.remove();libraryRoot.classList.remove('shared-reading-sidebar');delete libraryRoot.dataset.sidebarPanel;libraryRoot.parentNode.classList.remove('shared-sidebar-open','reading-sidebar-hidden');delete libraryRoot.parentNode.dataset.sidebarSide;annotationsRoot.removeAttribute('role');annotationsRoot.removeAttribute('aria-labelledby');}
      aside.remove();chat.remove();globalHost.remove();root.classList.remove('paper-reading-workspace','has-reading-sidebar','reading-panels-roomy');delete root.dataset.readingSide;
      if(resizer){resizer.remove();workspace.style?.removeProperty('--rail-width');}
    }};
  }
  return {create};
})();
