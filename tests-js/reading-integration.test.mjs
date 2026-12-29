import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {readerSnapshot} from '../src/client/conversation-context.mjs';

// Exercise the shipped application coordinators. Rendering and model/PDF
// transports are doubles; browser fixtures separately verify the actual layout.
const source=await readFile(new URL('../web/app.js',import.meta.url),'utf8');
function snippet(name,endMarker){const start=source.indexOf(`async function ${name}(`),end=source.indexOf(endMarker,start);assert.ok(start>=0&&end>start);return source.slice(start,end);}
const tabSource=snippet('switchTab','function requestPage(');
const restoreSource=snippet('restoreReaderState','let pendingReferenceOpen');
const referenceSource=snippet('openReferencedPaper','function entryView(');
const selectionSource=source.slice(source.indexOf('function showReaderSelection('),source.indexOf('async function loadAnnotations('));
const inkSource=snippet('adoptInkHandoff','async function returnToInkDraft(');
const resourceOpenSource=snippet('openResource','function renderPaperHeader(');
const publishSource=source.slice(source.indexOf('function publishReaderState('),source.indexOf('async function restoreReaderState()'));
const inkModule=vm.createContext({window:{}});
vm.runInContext(await readFile(new URL('../web/pdf-reader.js',import.meta.url),'utf8'),inkModule);
test('project, type and search filters preserve the full-library count', () => {
  const nodes=new Map(), node=()=>({textContent:'',append(){},replaceChildren(){}});
  const get=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);};
  const state={items:[],libraryCount:430,query:'',archived:false,project:'synthetic-project',kind:'all',total:2,offset:0,limit:40};
  get('item-count').textContent=430;
  const context={state,$:get,document:{createDocumentFragment:node},emptyState:node,renderWelcome(){},workbenchUI:null,organizationUI:null,pendingImportsVisible:()=>false,pendingImportCard:node};
  vm.createContext(context);vm.runInContext(source.slice(source.indexOf('function renderList()'),source.indexOf('function renderWelcome()')),context);
  for(const filter of [{project:'synthetic-project',kind:'all',query:''},{project:null,kind:'paper',query:''},{project:null,kind:'all',query:'synthetic'}]){
    Object.assign(state,filter);context.renderList();assert.equal(state.libraryCount,430);assert.equal(get('item-count').textContent,430);
  }
  Object.assign(state,{project:null,kind:'all',query:'',total:431});context.renderList();assert.equal(state.libraryCount,431);assert.equal(get('item-count').textContent,431);
});
test('failed handwriting preparation never navigates to a slide project', async () => {
  for (const embedded of [false, true]) {
    const navigation=[], pending={location:{href:'about:blank'},close(){navigation.push('closed')}};
    const window={location:{origin:'http://localhost'},open:(url)=>{navigation.push(url);return pending}};
    window.parent=embedded?{postMessage:()=>navigation.push('posted')}:window;
    const context={window,state:{itemTicket:1,active:{id:'paper-a'}},linkedHandwritingUI:{session:()=>({paperId:'paper-a'}),finish:async()=>false},toast(){}};
    vm.createContext(context);vm.runInContext(resourceOpenSource,context);
    await context.openResource({id:'pd-'+'a'.repeat(32),resource_kind:'slides'});
    assert.deepEqual(navigation,embedded?[]:['about:blank','closed']);
    assert.equal(pending.location.href,'about:blank');
    assert.equal(context.state.active.id,'paper-a');
  }
});
test('finishing or cancelling a jump clears only its own loading status',async()=>{
  const shell=await readFile(new URL('../web/reading-shell.js',import.meta.url),'utf8');
  const body=shell.slice(shell.indexOf('function focusChanged(info)'),shell.indexOf('const beforeUnload'));let value='';
  const context={backPosition:{hidden:true},status:(text,error,options)=>{if(options?.clearIf&&value!==options.clearIf)return;value=text;}};
  vm.createContext(context);vm.runInContext(body,context);
  context.focusChanged({pending:true,canReturn:true,returnPage:4});assert.equal(value,'正在定位…');assert.equal(context.backPosition.hidden,false);assert.match(context.backPosition.title,/第 4 页/);
  context.focusChanged({pending:false,canReturn:true});assert.equal(value,'');
  value='保存未确认';context.focusChanged({pending:false,canReturn:false});assert.equal(value,'保存未确认');assert.equal(context.backPosition.hidden,true);
});

test('return to reading reveals the current PDF through the board save guard', async () => {
  const calls = [], paper = { id: 'synthetic-paper' };
  let boardOpen = true, canClose = false;
  const context = vm.createContext({
    state: { active: paper }, pdfReader: { getSnapshot: () => ({ paperId: paper.id }) },
    readerSurfaceActive: () => !boardOpen,
    closeWorkspaceSurfaces: async () => { calls.push('close'); if (canClose) boardOpen = false; return canClose; },
    workbenchUI: { setTable: value => calls.push(['table', value]) },
    switchTab: async tab => calls.push(['tab', tab]), publishPaperWorkspace: item => calls.push(['paper', item.id]),
  });
  vm.runInContext(snippet('showReadingReturn', 'async function openWorkspaceRoot('), context);
  assert.equal(await context.showReadingReturn({ paperId: paper.id }), false);
  assert.deepEqual(calls, ['close']);
  calls.length = 0; canClose = true;
  assert.equal(await context.showReadingReturn({ paperId: 'other-paper' }), false);
  assert.deepEqual(calls, []);
  assert.equal(await context.showReadingReturn({ paperId: paper.id }), true);
  assert.deepEqual(calls, ['close', ['table', false], ['tab', 'reader'], ['paper', paper.id]]);
});

async function handwritingBarFixture(){
  const shell=await readFile(new URL('../web/reading-shell.js',import.meta.url),'utf8'),classes=new Set(),node=()=>({hidden:false,disabled:false,textContent:'',classList:{toggle(){}}});
  let draft=null,inkContext=null,saveCalls=0;
  const context={state:{active:{id:'paper-a',title:'Synthetic paper'},page:1},tool:'ink',inkBusy:false,inkError:'',inkTitle:'',linkedSession:null,linkedBusy:false,finishLinked:null,inkRecords:[],
    inkBar:node(),inkLabel:node(),inkReturn:node(),inkUndo:node(),inkDiscard:node(),inkSave:node(),input:node(),widthInput:node(),
    reader:()=>({getInkDraft:()=>draft,getInkContext:()=>inkContext}),document:{body:{classList:{toggle:(name,value)=>value?classes.add(name):classes.delete(name)}}},
    button:(id,text,action)=>({...node(),action}),saveInk:()=>{saveCalls++;draft=null;return true;},applyTool(){},sync:()=>context.syncInk()};
  const start=shell.indexOf('function syncInk()'),end=shell.indexOf('function inkChanged()',start);assert.ok(start>=0&&end>start);
  vm.createContext(context);vm.runInContext(shell.slice(start,end),context);
  const finishLine=shell.split('\n').find(line=>line.includes("const inkSave=button('reader-ink-save'"));assert.ok(finishLine);
  vm.runInContext(finishLine.replace('const inkSave=','inkSave='),context);
  return {context,classes,setDraft:value=>{draft=value;},setContext:value=>{inkContext=value;},saveCalls:()=>saveCalls};
}

test('the shared handwriting bar safely starts without an active paper or a draft',async()=>{
  const f=await handwritingBarFixture(),c=f.context;c.state.active=null;c.tool='select';
  assert.doesNotThrow(()=>c.syncInk());
  assert.equal(c.inkBar.hidden,true);assert.equal(f.classes.has('handwriting-tools-visible'),false);assert.equal(c.inkTitle,'');
  assert.equal(c.inkUndo.disabled,true);assert.equal(c.inkDiscard.disabled,true);assert.equal(c.inkReturn.disabled,true);
  c.tool='ink';assert.doesNotThrow(()=>c.syncInk());assert.equal(c.inkBar.hidden,false);assert.equal(c.inkSave.disabled,false);
});

test('the shared handwriting bar stays visible as drafts become queued, saved or retryable',async()=>{
  const f=await handwritingBarFixture(),c=f.context;c.syncInk();
  assert.equal(c.inkBar.hidden,false);assert.equal(f.classes.has('handwriting-tools-visible'),true);assert.equal(c.inkSave.disabled,false);
  assert.equal(c.inkUndo.disabled,true);assert.equal(c.inkDiscard.disabled,true);assert.equal(c.inkReturn.disabled,true);
  f.setDraft({paperId:'paper-a',page:1,paths:[[[10,20],[30,40]]]});c.syncInk();assert.equal(c.inkBar.hidden,false);assert.equal(c.inkUndo.disabled,false);
  f.setDraft(null);
  for(const status of ['staging','queued','writing','saved','stage_failed','uncertain']){
    c.inkRecords=[{paperId:'paper-a',page:1,status}];c.syncInk();
    assert.equal(c.inkBar.hidden,false,status);assert.equal(f.classes.has('handwriting-tools-visible'),true,status);assert.equal(c.inkSave.disabled,false,status);
    assert.equal(c.inkUndo.disabled,true,status);assert.equal(c.inkDiscard.disabled,true,status);
  }
  c.inkSave.action();assert.equal(f.saveCalls(),1);assert.equal(c.tool,'select');assert.equal(c.inkBar.hidden,true);
  f.setDraft({paperId:'paper-b',page:3,paths:[[[50,60],[70,80]]]});c.syncInk();
  assert.equal(c.inkBar.hidden,false,'A different-paper draft keeps its actions reachable outside Ink mode');assert.match(c.inkLabel.textContent,/第 3 页/);assert.equal(c.inkReturn.disabled,false);
});

test('the shared finish action follows its copied linked session and stays available after autosave',async()=>{
  const f=await handwritingBarFixture(),c=f.context,session={paperId:'paper-a',page:2,parentId:'parent-a'};let finishes=0;
  c.linkedChanged(session,{starting:true,finish:()=>{finishes++;}});session.page=9;
  assert.equal(c.linkedSession.page,2);assert.equal(c.inkSave.disabled,true);assert.equal(c.inkBar.hidden,false);
  c.linkedChanged({...session,page:2},{finish:()=>{finishes++;}});c.inkRecords=[{paperId:'paper-a',page:2,parentId:'parent-a',status:'saved'}];c.syncInk();
  assert.equal(c.inkSave.disabled,false);assert.equal(c.inkBar.hidden,false);c.inkSave.action();assert.equal(finishes,1);assert.equal(f.saveCalls(),0,'Linked completion must not also invoke the free-Ink save path');
  c.linkedChanged({...session,page:2},{ending:true,finish:()=>{finishes++;}});assert.equal(c.inkSave.disabled,true);
  c.linkedChanged(null,{});assert.equal(c.inkBar.hidden,false,'Clearing the linked session while free Ink remains selected does not remove the shared row');
  c.tool='highlight';c.syncInk();assert.equal(c.inkBar.hidden,true);
});

function environment({table=false,readerId='paper-a',paper={id:'paper-a',pdf:true},panelValues={},snapshot=null}={}){
  const nodes=new Map(),calls=[],visibility=[],panels={annotations:false,metadata:false,chat:false,...panelValues};
  const element=id=>{if(!nodes.has(id))nodes.set(id,{hidden:false,open:false,value:'',dataset:{readingSide:'left'},classList:{toggle(){}},setAttribute(){},removeAttribute(){}});return nodes.get(id);};
  element('selection-preview').parentElement={querySelector:()=>null};
  const context={state:{active:paper,tab:'reader',page:1,pageData:null,models:[],annotations:[]},readerPaperId:readerId,readerRestore:snapshot,restoringReader:false,durableReaderLoaded:false,persistence:null,readerStateReady:false,
    $:element,document:{querySelectorAll:()=>[]},documentElementsUI:null,publishWorkspaceState(){},workspaceSnapshot:()=>({section:"paper",current:null,table}),
    workbenchUI:{isTable:()=>table,setTable:value=>{table=value;calls.push(['table',value]);},header(){},edit:item=>{panels.metadata=true;calls.push(['edit',item.id]);}},
    readingPanels:{show:name=>{panels[name]=true;calls.push(['show',name]);},close:name=>{panels[name]=false;calls.push(['close',name]);},visible:name=>panels[name],setSide:side=>calls.push(['side',side])},
    paperChatUI:{visible:value=>visibility.push(value),available:()=>true,draft:()=>'',context:()=>({annotationRefs:[]}),restoreDraft:value=>calls.push(['draft',value]),restoreContext:value=>calls.push(['context',value])},
    readingShell:{setContext:value=>calls.push(['mode',value])},
    openPaper:async id=>{calls.push(['openPaper',id]);table=false;context.readerPaperId=id;context.state.active={...paper,id};return 1;},
    requestPage:async page=>{calls.push(['page',page]);context.state.page=page;context.state.pageData={width:600,height:800};},
    loadAnnotations:async id=>calls.push(['annotations',id]),renderAnnotations(){},loadFeedback:id=>calls.push(['feedback',id]),loadModels(){},
    loadGraph:async()=>calls.push(['graph']),publishReaderState:()=>calls.push(['publish']),currentHarnessRoute:()=>null,toast:(...args)=>calls.push(['toast',...args]),
    openAnnotation:()=>{throw new Error('This fixture has no annotation dialog draft');},
    clearSelection:()=>{context.state.selection=null;element('selection-tools').hidden=true;},initializedReader:true,pendingReferenceOpen:null,pendingInkHandoff:null,inkQueue:null,
    readerSurfaceActive:()=>true,pdfReader:null,restoringInkDraft:false,inkSaveUncertain:false,canvasNotesContext:null,
  };
  vm.createContext(context);vm.runInContext(tabSource+'\n'+selectionSource+'\n'+restoreSource+'\n'+referenceSource,context,{filename:'web/app.js:reading-coordinators'});
  return {context,calls,visibility,panels,element,isTable:()=>table};
}

function inkRestorationFixture(snapshot){
  const f=environment({snapshot}),c=f.context,buffer=inkModule.window.PaperPDFReader.createInkBuffer();let enabled=true,blocked=false;
  Object.assign(c,{inkDiagnostics:null,inkSaveBusy:false,inkSaveIdentity:null,inkDraftStorageBlocked:false,inkDraftUpdatedAt:0,queueMicrotask,setTimeout,clearTimeout,
    window:{crypto:{randomUUID:()=> '77b13212-461d-491e-89a3-d8973b949164'}},
    persistence:{get:async()=>null,put:async()=>{}},
    pdfReader:{getInkDraft:()=>buffer.snapshot(),isInking:()=>buffer.isDrawing(),setInkEnabled:value=>{enabled=value;},setInkOverlays(){},restoreInkDraft:value=>{buffer.restore(value);c.inkDraftChanged();},clearInk:revision=>{const result=buffer.clear(revision);if(result)c.inkDraftChanged();return result;}},
    inkQueue:{blocked:()=>blocked,freeze:()=>{blocked=true;}},linkedHandwritingUI:{session:()=>null,draftChanged(){},restore:async()=>{}},handwritingUI:{open:async()=>{}},
  });
  Object.assign(c.readingShell,{inkChanged(){},inkSaving(){},queueChanged(){}});vm.runInContext(inkSource,c);
  const callback=prefix=>{const start=source.indexOf(prefix),end=source.indexOf('\n',start);assert.ok(start>=0);return vm.runInContext('('+source.slice(start+prefix.length,end).trim().replace(/,$/,'')+')',c);};
  return {...f,buffer,get enabled(){return enabled;},setBlocked:value=>{blocked=value;},queueChanged:callback('  onChange:'),queueAccepted:callback('  onAccepted:')};
}

test('parent reader restoration locks Ink before opening and stale draft or queue completion cannot unlock it',async()=>{
  const f=inkRestorationFixture({paperId:'paper-a',page:1,tab:'reader'}),c=f.context;let resume;
  c.openPaper=()=>new Promise(resolve=>{resume=resolve;});
  const restoration=c.restoreReaderState();assert.equal(f.enabled,false);assert.equal(c.restoringReader,true);
  await c.restoreInkDraft();assert.equal(f.enabled,false,'Draft restoration may finish before the parent snapshot');
  f.queueChanged([]);assert.equal(f.enabled,false,'Queue acknowledgment cannot expose input during restore');
  c.inkDraftChanged();assert.equal(f.enabled,false,'Empty-draft callbacks cannot reopen input');
  assert.equal(c.saveInkDraft(),true);assert.equal(f.enabled,false);
  resume();await restoration;assert.equal(c.restoringReader,false);assert.equal(f.enabled,true);
});

test('a delayed page and handoff persistence stay locked until the exact restored draft is adopted',async()=>{
  const record={draft:{paperId:'paper-a',page:2,paths:[[[10,20],[30,40]]],width:2,color:'#336699',revision:5},annotation_id:'55928353-ff78-43a3-960c-03d253ee9523',attempted:false,updatedAt:100};
  const snapshot={paperId:'paper-a',page:2,tab:'reader',inkDraftRecord:record},f=inkRestorationFixture(snapshot),c=f.context;let pageDone,stored;
  c.requestPage=()=>new Promise(resolve=>{pageDone=()=>{c.state.page=2;c.state.pageData={width:600,height:800};resolve();};});
  c.persistence.put=()=>new Promise(resolve=>{stored=resolve;});
  const restoration=c.applyReaderSnapshot(snapshot);assert.equal(f.enabled,false);assert.equal(f.buffer.snapshot(),null);
  f.queueChanged([]);assert.equal(f.enabled,false);pageDone();
  for(let i=0;i<10&&!stored;i++)await new Promise(resolve=>setImmediate(resolve));assert.ok(stored);
  assert.equal(c.restoringReader,true);assert.equal(f.enabled,false);assert.deepEqual(JSON.parse(JSON.stringify(f.buffer.snapshot().paths)),record.draft.paths);
  f.queueChanged([]);assert.equal(f.enabled,false,'A queue status transition during the durable adoption cannot unlock input');
  stored();await restoration;assert.equal(f.enabled,true);assert.equal(c.inkSaveIdentity.id,record.annotation_id);
});

test('an acknowledgment during parent restoration adopts a queued later handoff after restoration completes',async()=>{
  const record={draft:{paperId:'paper-a',page:1,paths:[[[50,60],[70,80]]],width:2,color:'#336699',revision:8},annotation_id:'51175682-c95b-4b5a-a3c1-75e9b240c065',attempted:false,updatedAt:200};
  const snapshot={paperId:'paper-a',page:1,tab:'reader',inkDraftRecord:record,handwritingDraft:{id:'paper-a',annotation_id:'legacy-a'}},f=inkRestorationFixture(snapshot),c=f.context;let annotationsDone;
  f.buffer.restore({...record.draft,paths:[[[10,20],[30,40]]],revision:5});c.inkSaveUncertain=true;c.inkSaveIdentity={paperId:'paper-a',revision:5,id:'55928353-ff78-43a3-960c-03d253ee9523'};c.inkDraftUpdatedAt=100;
  c.loadAnnotations=()=>new Promise(resolve=>{annotationsDone=resolve;});
  const restoration=c.applyReaderSnapshot(snapshot);
  for(let i=0;i<10&&!annotationsDone;i++)await new Promise(resolve=>setImmediate(resolve));assert.ok(annotationsDone);
  assert.equal(f.buffer.snapshot(),null);assert.equal(f.enabled,false);assert.equal(c.pendingInkHandoff.annotation_id,record.annotation_id);
  await f.queueAccepted({paperId:'paper-a',page:1,annotation_id:c.inkQueue.annotation_id,frozenAt:100});f.setBlocked(false);f.queueChanged([]);
  assert.equal(f.enabled,false);annotationsDone();await restoration;
  assert.equal(c.pendingInkHandoff,null);assert.equal(c.inkSaveIdentity.id,record.annotation_id);assert.equal(f.enabled,true);
  assert.deepEqual(JSON.parse(JSON.stringify(f.buffer.snapshot().paths)),record.draft.paths);
});

test('entering a reading panel from a newly selected catalogue row first initializes the whole paper',async()=>{
  const f=environment({table:true,readerId:'paper-a',paper:{id:'paper-b',pdf:true}});
  await f.context.switchTab('conversation');
  assert.deepEqual(f.calls[0],['openPaper','paper-b']);assert.equal(f.context.readerPaperId,'paper-b');assert.equal(f.isTable(),false);
  assert.ok(f.calls.findIndex(value=>value[0]==='show')>0);assert.equal(f.panels.chat,true);assert.deepEqual(f.visibility,[true]);
  assert.equal(f.context.state.tab,'conversation');assert.equal(f.element('reading-workspace').hidden,false);
});

test('returning from the catalogue to the already opened paper preserves its reader without reopening it',async()=>{
  const f=environment({table:true,panelValues:{chat:true}});f.context.state.pageData={width:600,height:800};
  await f.context.switchTab('reader');
  assert.equal(f.isTable(),false);assert.equal(f.calls.filter(value=>value[0]==='openPaper').length,0);assert.equal(f.calls.filter(value=>value[0]==='page').length,0);
  assert.deepEqual(f.visibility,[true]);
});

test('graph navigation hides floating chat and avoids a PDF page request even if its panel remains open',async()=>{
  const f=environment({panelValues:{chat:true}});await f.context.switchTab('graph');
  assert.equal(f.element('reading-workspace').hidden,true);assert.equal(f.element('graph-tab').hidden,false);assert.deepEqual(f.visibility,[false]);
  assert.equal(f.calls.filter(value=>value[0]==='page').length,0);assert.equal(f.calls.filter(value=>value[0]==='graph').length,1);
});

test('a superseded catalogue open cannot activate the requested panel for a different paper',async()=>{
  const f=environment({table:true,readerId:'paper-a',paper:{id:'paper-b',pdf:true}});
  f.context.openPaper=async()=>{f.context.state.active={id:'paper-c',pdf:true};};
  await f.context.switchTab('conversation');
  assert.equal(f.context.state.tab,'reader');assert.equal(f.panels.chat,false);assert.deepEqual(f.visibility,[]);
});

test('a paper switch during annotation loading cannot read feedback for a cleared or different paper',async()=>{
  for(const replacement of [null,{id:'paper-b',pdf:true}]){
    const f=environment();f.context.state.pageData={width:600,height:800};
    f.context.loadAnnotations=async()=>{f.context.state.active=replacement;};
    await f.context.switchTab('annotations');
    assert.equal(f.calls.filter(value=>value[0]==='feedback').length,0);
  }
});

for(const oldTab of ['conversation','annotations'])test(`restoring closed panels overrides the old ${oldTab} tab instead of reopening them`,async()=>{
  const snapshot={paperId:'paper-a',page:1,tab:oldTab,chatDraft:'Unsent question',chatContext:{annotationRefs:[]},panels:{side:'right',annotations:false,metadata:false,chat:false}};
  const f=environment({paper:{id:'paper-a',pdf:false},snapshot});await f.context.restoreReaderState();
  assert.equal(f.context.state.tab,'reader');assert.deepEqual(f.panels,{annotations:false,metadata:false,chat:false});
  assert.equal(f.calls.filter(value=>value[0]==='show').length,0);assert.ok(f.visibility.every(value=>value===false));
  assert.ok(f.calls.some(value=>value[0]==='draft'&&value[1]==='Unsent question'));assert.equal(f.context.restoringReader,false);
});

test('table visibility callbacks never resume polling behind the graph or under a different paper identity',()=>{
  const match=source.match(/tableChanged: (table => \{[^\n]*\}),\r?\n/);assert.ok(match,'The production callback must be tested');
  const visibility=[],context={state:{tab:'graph',active:{id:'paper-a'}},readerPaperId:'paper-a',readingPanels:{visible:()=>true},paperChatUI:{visible:value=>visibility.push(value)},readingShell:{sync(){}},resourceUI:null,queueMicrotask:fn=>fn()};
  vm.createContext(context);const callback=vm.runInContext(`(${match[1]})`,context);
  callback(false);context.state.tab='reader';context.readerPaperId='other-paper';callback(false);
  context.readerPaperId='paper-a';callback(true);callback(false);
  assert.deepEqual(visibility,[false,false,false,true]);
});

test('an unsaved reader selection survives the host snapshot and restores its source page and action bar',async()=>{
  const selection={page:3,text:'Synthetic unsaved passage',rects:[[10,20,100,35]]};
  const snapshot=readerSnapshot({paperId:'paper-a',page:1,tab:'reader',readerSelection:selection,chatDraft:''});
  const f=environment({snapshot});await f.context.restoreReaderState();
  assert.deepEqual(JSON.parse(JSON.stringify(f.context.state.selection)),{...selection,id:'paper-a'});
  assert.equal(f.element('selection-tools').hidden,false);assert.match(f.element('selection-count').textContent,/第 3 页/);
  assert.equal(f.element('selection-preview').textContent,selection.text);
});

test('selection changes publish only the current paper coordinates and clearing publishes their removal',()=>{
  const f=environment(),messages=[];
  f.context.handwritingUI = null;
  Object.assign(f.context, { linkedHandwritingUI: null, pdfReader: null, inkSaveIdentity: null, inkSaveUncertain: false, inkDraftUpdatedAt: 0 });
  f.context.window={parent:{postMessage:value=>messages.push(value)},location:{origin:'http://localhost:43121'}};f.context.Blob=Blob;
  const start=source.indexOf('function publishReaderState('),end=source.indexOf('async function restoreReaderState()',start);
  vm.runInContext(source.slice(start,end),f.context);
  const selection={id:'paper-a',page:2,text:'Synthetic selected text',rects:[[1,2,8,9]]};
  f.context.showReaderSelection(selection);
  assert.deepEqual(JSON.parse(JSON.stringify(messages[0].snapshot.readerSelection)),{page:2,text:selection.text,rects:selection.rects});
  f.context.showReaderSelection({...selection,id:'another-paper'});assert.equal(messages.length,1,'A stale PDF callback cannot relabel its selection');
  f.context.showReaderSelection(null);assert.equal(messages.length,2);assert.equal(messages[1].snapshot.readerSelection,undefined);
  f.context.showReaderSelection(selection,{intent:'select'},true);
  assert.equal(f.context.state.selection.text,selection.text);
  assert.equal(messages.at(-1).snapshot.readerSelection,undefined,'Temporary text does not leave the active reader');
});

test('PDF selections only enter the annotation flow while automatic markup is on',()=>{
  const {context,element}=environment();
  const writes=[], rangeDrafts=[];
  const selection={id:'paper-a',page:1,text:'Synthetic passage',rects:[[1,2,8,9]]};
  const intent={intent:'underline',color:'#336699'};
  let automatic=false;
  Object.assign(context,{
    annotationRangeEdit:null, autoMarkup:(...args)=>writes.push(args), setRangeDraft:value=>rangeDrafts.push(value),
    readingShell:{autoMarkup:()=>automatic},
  });
  context.handlePdfSelection(selection,intent);
  assert.equal(context.state.selection.temporary,true);
  assert.equal(element('selection-tools').hidden,false);
  assert.deepEqual(writes,[]);
  automatic=true;
  context.handlePdfSelection(selection,intent);
  assert.equal(context.state.selection.temporary,undefined);
  assert.deepEqual(writes,[[selection,intent]]);
  context.annotationRangeEdit={id:'paper-a',manual:true};
  context.handlePdfSelection(selection,intent);
  assert.deepEqual(rangeDrafts,[selection]);
  assert.equal(writes.length,1);
});

test('reader selection snapshots reject excess or invalid coordinates and detach retained arrays',()=>{
  const base={paperId:'paper-a',page:1,tab:'reader',chatDraft:''},selection={page:1,text:'x',rects:[[1,2,3,4]]};
  const frozen=readerSnapshot({...base,readerSelection:selection});selection.rects[0][0]=99;assert.equal(frozen.readerSelection.rects[0][0],1);
  assert.throws(()=>readerSnapshot({...base,readerSelection:{...selection,text:'x'.repeat(20001)}}));
  assert.throws(()=>readerSnapshot({...base,readerSelection:{...selection,rects:Array.from({length:201},()=>[1,2,3,4])}}));
  assert.throws(()=>readerSnapshot({...base,readerSelection:{...selection,rects:[[1,2,NaN,4]]}}));
});

test('a durable paper chat draft wins over an older parent-frame handoff',async()=>{
  const f=environment({snapshot:{paperId:'paper-a',page:1,tab:'reader',chatDraft:'Stale parent text',chatContext:{annotationRefs:[]}}});
  f.context.paperChatUI.hasStoredDraft=()=>true;
  await f.context.restoreReaderState();
  assert.equal(f.calls.some(value=>value[0]==='draft'||value[0]==='context'),false);
});

for(const oldPaperId of ['paper-a','paper-b'])for(const failAdoption of [false,true])test(`host acceptance of immutable old ink preserves a later handoff from ${oldPaperId}${failAdoption?' through storage failure':''}`,async()=>{
  const old={draft:{paperId:oldPaperId,page:2,parentId:'source-note',paths:[[[10,20],[30,40]]],width:2,color:'#336699',revision:5},annotation_id:'55928353-ff78-43a3-960c-03d253ee9523',attempted:true,updatedAt:100};
  const newer={draft:{paperId:'paper-a',page:2,parentId:'source-note',paths:[[[50,60],[70,80]]],width:2,color:'#336699',revision:8},annotation_id:'51175682-c95b-4b5a-a3c1-75e9b240c065',attempted:false,updatedAt:200};
  const snapshot={paperId:'paper-a',page:2,tab:'reader',chatDraft:'',inkDraftRecord:structuredClone(newer)};
  const f=environment({snapshot}),c=f.context,buffer=inkModule.window.PaperPDFReader.createInkBuffer(),messages=[],requests=[];
  const plain=value=>JSON.parse(JSON.stringify(value));let enabled=true,fail=true,durable=structuredClone(old);
  Object.assign(c,{inkDiagnostics:null,inkSaveBusy:false,inkSaveIdentity:null,restoringInkDraft:false,inkDraftStorageBlocked:false,inkSaveUncertain:false,inkDraftUpdatedAt:0,handwritingUI:null,Blob,TextEncoder,queueMicrotask,setTimeout,clearTimeout,
    window:{parent:{postMessage:value=>messages.push(plain(value))},location:{origin:'http://localhost:43121'},crypto:{randomUUID:()=>{throw new Error('Immutable retry minted a new ID');}}},
    persistence:{get:async()=>structuredClone(durable),put:async(key,value)=>{if(value?.annotation_id===newer.annotation_id&&failAdoption)throw new Error('Synthetic adoption storage unavailable');durable=structuredClone(value);}},
    pdfReader:{getInkDraft:()=>buffer.snapshot(),isInking:()=>buffer.isDrawing(),setInkEnabled:value=>{enabled=value;},restoreInkDraft:value=>{const ok=buffer.restore(value);if(ok)c.inkDraftChanged();return ok;},clearInk:revision=>{const ok=buffer.clear(revision);if(ok)c.inkDraftChanged();return ok;}},
    linkedHandwritingUI:{session:()=>null,draftChanged(){},restore:async()=>{}},
    api:async(action,input)=>{assert.equal(action,'ink_queue_enqueue');requests.push(plain(input.batch));if(fail)throw new Error('Synthetic host acceptance unavailable');return {job:{...input.batch,batch:input.batch,status:'uncertain'}};},
  });
  Object.assign(c.readingShell,{inkChanged(){},inkSaving(){}});
  vm.runInContext(await readFile(new URL('../web/ink-queue-client.js',import.meta.url),'utf8'),c);
  c.inkQueue=c.window.PaperInkQueueClient.create({api:c.api,persistence:c.persistence,onChange:()=>{c.pdfReader.setInkEnabled(!c.inkQueue.blocked());c.publishReaderState();},onAccepted:async()=>{await c.persistence.put('reader:ink-draft',null);const record=c.pendingInkHandoff;if(record){c.pendingInkHandoff=null;setTimeout(()=>void c.adoptInkHandoff(record),0);}}});
  vm.runInContext(inkSource+'\n'+publishSource,c);
  const settle=()=>new Promise(resolve=>setTimeout(resolve,15));
  await c.restoreInkDraft();await settle();await c.restoreReaderState();await settle();
  assert.equal(requests.length,1);assert.equal(requests[0].annotation_id,old.annotation_id);assert.deepEqual(requests[0].paths,old.draft.paths);
  assert.equal(buffer.snapshot(),null,'Frozen geometry leaves the editable buffer');assert.equal(enabled,false);
  assert.deepEqual(plain(c.pendingInkHandoff),newer);assert.equal(durable.annotation_id,old.annotation_id);
  assert.deepEqual(messages.at(-1).snapshot.inkDraftRecord,newer);
  fail=false;await c.inkQueue.retry(old.annotation_id);await settle();
  assert.deepEqual(requests[1],requests[0]);assert.equal(c.inkQueue.blocked(),false);
  assert.equal(c.inkQueue.records()[0].status,'uncertain','PDF uncertainty survives successful host staging');
  assert.deepEqual(plain(buffer.snapshot()),newer.draft);assert.equal(c.inkSaveIdentity.id,newer.annotation_id);assert.equal(enabled,true);assert.equal(c.pendingInkHandoff,null);
  assert.deepEqual(durable,failAdoption?null:newer);assert.deepEqual(messages.at(-1).snapshot.inkDraftRecord,newer);
  if(failAdoption)assert.ok(f.calls.some(call=>call[0]==='toast'&&call[1].includes('恢复未完成')));
  c.inkQueue.dispose();
});

test('a late saved-page restoration cannot attach paper A selection to newly opened paper B',async()=>{
  const f=environment({snapshot:{paperId:'paper-a',page:3,tab:'annotations',readerSelection:{page:3,text:'Paper A only',rects:[[1,2,3,4]]}}});
  f.context.requestPage=async()=>{f.context.state.active={id:'paper-b',pdf:true};};
  await f.context.restoreReaderState();
  assert.equal(f.context.state.active.id,'paper-b');assert.equal(f.context.state.selection,undefined);
  assert.equal(f.calls.some(value=>value[0]==='show'),false);
});

test('external reference navigation preserves an open annotation draft until the user finishes or closes it',async()=>{
  const f=environment();f.element('annotation-dialog').open=true;f.element('annotation-comment').value='Unsaved thought';
  f.context.state.annotationDraft={id:'paper-a',page:2,mode:'highlight'};
  await f.context.openReferencedPaper({paperId:'paper-b',page:3});
  assert.equal(f.context.state.active.id,'paper-a');assert.equal(f.element('annotation-comment').value,'Unsaved thought');assert.equal(f.element('annotation-dialog').open,true);
  assert.equal(f.calls.filter(value=>value[0]==='openPaper').length,0);assert.ok(f.calls.some(value=>value[0]==='toast'));
  f.element('annotation-dialog').open=false;await f.context.openReferencedPaper({paperId:'paper-b',page:3});
  assert.equal(f.context.state.active.id,'paper-b');assert.equal(f.context.state.page,3);
});

test('references received before reader initialization stay pending without opening a paper',async()=>{
  const f=environment(),reference={paperId:'paper-b',page:3};f.context.initializedReader=false;
  await f.context.openReferencedPaper(reference);assert.equal(f.context.pendingReferenceOpen,reference);assert.equal(f.calls.length,0);
});

test('language results remain available until the authoritative conversation draft has finished restoring',async()=>{
  const start=source.indexOf('prepareChat:async(text,source)=>{'),end=source.indexOf('\n  }});',start);
  assert.ok(start>=0&&end>start);
  const f=environment();let closed=0;
  f.context.languageUI={close:()=>{closed++;}};
  f.context.paperChatUI.draft=()=> 'Restored question';
  const callback=vm.runInContext(`(${source.slice(start+'prepareChat:'.length,end)}\n})`,f.context);
  f.element('paper-chat-input').disabled=true;
  await callback('Translated passage',{paperId:'paper-a',page:1});
  assert.equal(closed,0);assert.equal(f.calls.some(value=>value[0]==='draft'),false);
  assert.ok(f.calls.some(value=>value[0]==='toast'&&value[1].includes('尚未恢复')));
  f.element('paper-chat-input').disabled=false;
  await callback('Translated passage',{paperId:'paper-a',page:1});
  assert.deepEqual(f.calls.find(value=>value[0]==='draft'),['draft','Restored question\n\nTranslated passage']);assert.equal(closed,1);
});

test('a removed annotation restores as an unsaved note without replacing a separately persisted question',async()=>{
  const f=environment({snapshot:{paperId:'paper-a',page:2,tab:'reader',annotationDraft:{id:'paper-a',mode:'edit',comment:'Preserve this unsaved note',note:{id:'gone'}}}});
  f.context.paperChatUI.hasStoredDraft=()=>true;
  f.context.openAnnotation=mode=>{f.element('annotation-dialog').open=true;f.calls.push(['editor',mode]);};
  await f.context.restoreReaderState();
  assert.ok(f.calls.some(value=>value[0]==='editor'&&value[1]==='note'));
  assert.equal(f.element('annotation-comment').value,'Preserve this unsaved note');
  assert.equal(f.calls.some(value=>value[0]==='draft'),false);
});

test('global graph source navigation cannot apply a page to a later paper', async () => {
  const text=source.slice(source.indexOf('async function openGraphSource('),source.indexOf('const libraryGraphUI='));
  const requests=[],state={active:null,itemTicket:1};
  const context={state,closeLibraryGraph:async()=>true,openGraphPaper:async id=>{state.active={id};return ++state.itemTicket;},switchTab:async()=>{state.active={id:'another-paper'};state.itemTicket++;},requestPage:async page=>requests.push({id:state.active.id,page})};
  vm.createContext(context);vm.runInContext(text,context);await context.openGraphSource('source-paper',4);assert.deepEqual(requests,[]);
  context.switchTab=async()=>{};await context.openGraphSource('source-paper',4);assert.deepEqual(requests,[{id:'source-paper',page:4}]);
});

test('a superseded graph source open cannot reuse the newer ticket for the same paper', async () => {
  const text=source.slice(source.indexOf('async function openGraphSource('),source.indexOf('const libraryGraphUI='));
  const requests=[],state={active:null,itemTicket:1};
  const context={state,closeLibraryGraph:async()=>true,openGraphPaper:async id=>{state.active={id};state.itemTicket+=2;return undefined;},switchTab:async()=>{},requestPage:async page=>requests.push(page)};
  vm.createContext(context);vm.runInContext(text,context);await context.openGraphSource('source-paper',4);assert.deepEqual(requests,[]);
  context.openGraphPaper=async id=>{state.active={id};const oldTicket=++state.itemTicket;++state.itemTicket;return oldTicket;};
  await context.openGraphSource('source-paper',4);assert.deepEqual(requests,[]);
});

test('linking a paper from the library shelf preserves project and Slides associations', async () => {
  for (const on of [true, false]) {
    const original={id:'board-synthetic',nodes:[{id:'n1',text:'Synthetic content'}],links:{papers:on?[]:['paper-a'],projects:['project-a'],slides:['pd-'+'a'.repeat(32)]}},saved=[];
    const context={api:async(action,args)=>{if(action==='board_get')return{board:structuredClone(original),revision:'cas-current'};saved.push(args);return{revision:'next'};}};
    vm.createContext(context);vm.runInContext(snippet('linkBoardToPaper','async function syncPaperProjectCount('),context);
    await context.linkBoardToPaper('board-synthetic','paper-a',on);
    assert.equal(saved.length,1);assert.equal(saved[0].expected_revision,'cas-current');
    assert.deepEqual(JSON.parse(JSON.stringify(saved[0].board.nodes)),original.nodes);
    assert.deepEqual(Array.from(saved[0].board.links.projects),['project-a']);
    assert.deepEqual(Array.from(saved[0].board.links.slides),original.links.slides);
    assert.deepEqual(Array.from(saved[0].board.links.papers||[]),on?['paper-a']:[]);
  }
});
