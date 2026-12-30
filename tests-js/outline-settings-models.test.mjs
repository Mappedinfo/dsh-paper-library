import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';

class Element {
  constructor(tag){this.tagName=tag;this.children=[];this.listeners={};this.style={};this.attributes={};this.value='';this.textContent='';this.classList={toggle(){}};this.dataset={};}
  append(...nodes){this.children.push(...nodes);}
  prepend(...nodes){this.children.unshift(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(k,v){this.attributes[k]=v;}
  removeAttribute(k){delete this.attributes[k];}
  get childElementCount(){return this.children.length;}
  addEventListener(k,fn){this.listeners[k]=fn;}
  get options(){return this.children.flatMap(child=>child.tagName==='optgroup'?child.children:[child]);}
  get selectedOptions(){return this.options.filter(option=>option.value===this.value);}
  click(){return this.listeners.click?.();}
}
const flush=async()=>{await new Promise(setImmediate);await new Promise(setImmediate);};
async function load(file){const window={},document={createElement:tag=>new Element(tag)};const timers=[];vm.runInNewContext(await readFile(new URL(`../web/${file}`,import.meta.url),'utf8'),{window,document,setTimeout:fn=>timers.push(fn)});return{window,timers};}
const json=value=>JSON.parse(JSON.stringify(value));

test('outline bookmarks navigate without starting extraction; paused inference stops between pages',async()=>{
  const {window,timers}=await load('paper-outline.js');let panel,visible=true;const calls=[],jumps=[];let paper={id:'synthetic',pdf:true};
  const api=async(action,args)=>{calls.push(args);return args.page?{items:[{title:'1 Introduction',level:1,page:1}],page_count:3}:{items:paper.id==='synthetic'?[{title:'Methods',level:2,page:2}]:[],page_count:3};};
  const ui=window.PaperOutline.create({api,getPaper:()=>paper,panels:{registerPanel:p=>panel=p,visible:()=>visible},navigate:v=>jumps.push(v)});
  panel.onShow();await flush();assert.equal(calls.length,1);assert.equal(panel.element.children[2].hidden,true);
  panel.element.children[3].children[0].children[0].children[0].children[0].click();assert.equal(jumps[0].page,2);
  paper={id:'no-bookmarks',pdf:true};ui.sync();await flush();assert.equal(calls.length,2,'no automatic full PDF extraction');
  const scan=panel.element.children[2];scan.click();await flush();assert.equal(calls.length,3);scan.click();
  timers.shift()();await flush();assert.equal(calls.length,3,'pause retains progress without reading another page');
  visible=false;ui.sync();ui.dispose();
});

test('model settings show effective defaults and save explicit choices with revision and existing prompts',async()=>{
  const {window}=await load('settings-models.js');const container=new Element('div'),calls=[];
  const record={revision:1,value:{model:null,target_language:'en',translate_prompt:'keep',polish_prompt:'keep polish'},models:[{provider:'host',provider_name:'Test Host',id:'general'},{provider:'host',provider_name:'Test Host',id:'fast'}],default_model:{provider:'host',model:'general'},translation_default_model:{provider:'host',model:'fast'}};
  const paper={writable:true,revision:0,value:{model:null},models:record.models,effective_model:record.default_model};
  const api=async(action,args)=>{
    calls.push({action,args});
    if(action==='language_settings_get')return record;
    if(action==='paper_model_get')return paper;
    if(action==='paper_model_efforts')return {efforts:[{id:'high',name:'高'}],defaultEffort:'high'};
    if(action==='paper_model_update')return {...paper,revision:1,effective_model:args.model};
    if(action==='language_settings_update')return{value:args.value,revision:2};
    throw Error(action);
  };
  const ui=window.PaperSettingsModels.create({api,container});await ui.refresh();
  const nodes=container.children[0].children;
  assert.match(nodes[3].textContent,/general · host/);
  assert.deepEqual(nodes[6].children.map(n=>n.textContent),['翻译：fast · host','美化：general · host']);
  const picker=nodes[0].children[1];
  assert.equal(picker.children[1].label,'Test Host');
  assert.equal(picker.children[1].children[1].textContent,'fast');
  picker.value=JSON.stringify({provider:'host',model:'fast'});picker.listeners.change();await flush();
  assert.equal(nodes[1].children[1].options[0].textContent,'模型默认（高）');
  nodes[1].children[1].value='high';await nodes[4].click();
  assert.equal(calls.at(-1).action,'paper_model_update');
  assert.deepEqual(json(calls.at(-1).args),{expected_revision:0,model:{provider:'host',model:'fast',reasoningEffort:'high'}});
  nodes[5].children[1].value=JSON.stringify({provider:'host',model:'general'});await nodes[7].click();
  assert.deepEqual(json(calls.at(-1).args),{expected_revision:1,value:{...record.value,model:{provider:'host',model:'general'}}});
  assert.deepEqual(nodes[6].children.map(n=>n.textContent),['翻译：general · host','美化：general · host']);
  assert.ok(calls.every(call=>!call.action.startsWith('chat_')));
});

test('outline groups chapters, keeps current page visible when collapsed and offers bounded thumbnail groups',async()=>{
 const {window}=await load('paper-outline.js');let panel;const jumps=[];
 const api=async action=>action==='paper_outline'?{items:[{title:'One',level:1,page:1},{title:'Two',level:2,page:3},{title:'Another bookmark to page one',level:3,page:1}],page_count:60}:{image:'synthetic'};
 const ui=window.PaperOutline.create({api,getPaper:()=>({id:'synthetic',pdf:true}),getPage:()=>3,panels:{registerPanel:p=>panel=p,visible:()=>true},navigate:v=>jumps.push(v)});
 panel.onShow();await flush();
 const root=panel.element,tree=root.children[3].children[0];
 const [row,branch]=tree.children[0].children;
 const [toggle,parent]=row.children;
 const child=branch.children[0].children[0].children.at(-1);
 assert.equal(child.children[0].textContent,'Two');
 assert.equal(child.attributes['aria-current'],'location');
 toggle.click();assert.equal(branch.hidden,true);assert.equal(toggle.attributes['aria-expanded'],'false');
 assert.equal(parent.attributes['aria-current'],'location');
 toggle.click();assert.equal(child.attributes['aria-current'],'location');
 ui.setPage(1);assert.equal(parent.attributes['aria-current'],'location');
 root.children[0].children[1].click();assert.equal(root.children[5].children.length,50);root.children[4].children[2].click();assert.equal(root.children[5].children.length,10);root.children[5].children[0].click();assert.equal(jumps[0].page,51);ui.dispose();
});

test('network settings save separate routes with a revision and probe only confirmed choices',async()=>{
 const{window}=await load('settings-models.js'),container=new Element('div'),calls=[];
 let record={revision:'first',writable:true,value:{network_deepseek:'direct',network_opencode_go:'proxy',network_glm:'direct',network_kimi:'direct',network_proxy_url:''}};
 const api=async(action,args)=>{
   calls.push({action,args});
   if(action==='settings_get')return record;
   if(action==='model_network_get')return {available:true,proxy_url:'http://127.0.0.1:9999',proxy_source:'macOS 系统代理',providers:[{id:'deepseek',name:'DeepSeek 官方',mode:'direct'},{id:'opencode_go',name:'OpenCode Go',mode:'proxy'}]};
   if(action==='settings_update'){record={...record,revision:'second',value:{...record.value,...args.patch}};return record;}
   if(action==='model_network_probe')return {mode:record.value['network_'+args.provider],message:'连接超时，请检查当前网络、DNS 与代理。'};
   if(action==='model_translation_probe')return {model:{provider:'synthetic',model:'test'},text:'本研究比较两种方法。'};
   if(action==='paper_model_get')return {writable:false,models:[],value:{model:null}};
   if(action==='language_settings_get')return {models:[],value:{model:null}};
   throw Error(action);
 };
 const ui=window.PaperSettingsModels.create({api,container});await ui.refresh();
 const network=container.children[0].children.at(-1),[heading,hint,grid,addressRow,detected,save,translation,,status]=network.children;
 assert.equal(heading.textContent,'模型网络');assert.match(detected.textContent,/9999/);
 const row=grid.children[0],select=row.children[0].children[1];
 assert.equal(select.value,'direct');assert.equal(grid.children[1].children[0].children[1].value,'proxy');
 select.value='proxy';select.listeners.change();assert.match(status.textContent,/尚未保存/);
 await row.children[1].click();assert.match(row.children[2].textContent,/直连：连接超时/);
 assert.equal(calls.at(-1).action,'model_network_probe');
 addressRow.children[1].value='http://127.0.0.1:8888';await save.click();
 const saved=calls.find(call=>call.action==='settings_update');assert.equal(saved.args.expected_revision,'first');assert.equal(saved.args.patch.network_deepseek,'proxy');assert.equal(saved.args.patch.network_opencode_go,'proxy');assert.equal(saved.args.patch.network_proxy_url,'http://127.0.0.1:8888');
 assert.match(status.textContent,/网络方式已保存/);
 await translation.click();assert.match(status.textContent,/翻译测试成功/);assert.equal(calls.at(-1).action,'model_translation_probe');assert.deepEqual(json(calls.at(-1).args),{});
});

test('thumbnails use bounded batch requests and revisit earlier groups from memory without refetching',async()=>{
 const {window}=await load('paper-outline.js');let panel;const batchCalls=[];const baseImage=Buffer.from('synthetic-png-bytes').toString('base64');
 const api=async(action,args)=>{
   if(action==='paper_outline')return{items:[],page_count:60};
   if(action==='paper_thumbnails'){
     batchCalls.push({...args});
     const items=[];for(let p=args.start_page;p<Math.min(60,args.start_page+args.limit);p++)items.push({page:p,image:baseImage,width:170,height:240});
     return{items,start_page:args.start_page};
   }
   throw new Error('unexpected action '+action);
 };
 const ui=window.PaperOutline.create({api,getPaper:()=>({id:'synthetic',pdf:true}),getPage:()=>1,panels:{registerPanel:p=>panel=p,visible:()=>true},navigate:()=>{}});
 panel.onShow();await flush();await new Promise(r=>setTimeout(r,10));await flush();
 const root=panel.element,thumbs=root.children[5],nextBtn=root.children[4].children[2],prevBtn=root.children[4].children[0];
 root.children[0].children[1].click();
 await flush();await new Promise(r=>setTimeout(r,20));await flush();
 assert.ok(batchCalls.length>=3&&batchCalls.length<=4,`50 pages fetched in 3 batches of <=24, got ${batchCalls.length}`);
 assert.ok(batchCalls.every(c=>c.limit<=24&&c.max_edge===256),'every batch respects limit<=24 and small max_edge');
 assert.equal(thumbs.children.length,50);
 assert.equal(thumbs.children[0].children[0]?.tagName,'img','thumbnail images attached to boxes');

 batchCalls.length=0;
 nextBtn.click(); // group 51..60 (10 pages)
 await flush();await new Promise(r=>setTimeout(r,20));await flush();
 assert.equal(batchCalls.length,1,'next group issues one batch for its 10 pages');
 assert.equal(thumbs.children.length,10);

 batchCalls.length=0;
 prevBtn.click(); // back to group 1 — fully served from cache synchronously
 assert.equal(batchCalls.length,0,'returning to cached group issues zero requests');
 await flush();
 assert.equal(batchCalls.length,0,'still zero background requests after settling');
 assert.equal(thumbs.children.length,50);
 assert.equal(thumbs.children[0].children[0]?.tagName,'img','cached thumbnail img reused synchronously');
 ui.dispose();
});
