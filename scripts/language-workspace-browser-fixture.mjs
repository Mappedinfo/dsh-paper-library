/** Real Chromium acceptance for the standalone 百科/词典 workspace; synthetic state and local model double only. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {Readable} from 'node:stream';
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import {dirname,join,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createFetchHandler} from '../src/http.mjs';
import {createLocalStateStore} from '../src/local-state.mjs';
import {createLanguageLearning} from '../src/harness/language-learning.mjs';

const project=dirname(dirname(fileURLToPath(import.meta.url)));
const run=await mkdtemp(join(project,'.local/language-workspace-')),library=join(run,'library'),home=join(run,'dsh-home');
await mkdir(library,{recursive:true});
const store=createLocalStateStore({library,home});
const errors=[],external=[],checks=[],screenshots=[];let calls=0,browser,server;
const record=name=>{checks.push(name);console.log(`PASS ${name}`);};
const ai=async request=>{
  calls++;
  if(request.prompt.includes('Transcribe the English entry'))throw Error('The workspace fixture did not request IPA.');
  if(request.prompt.includes('ORIGINAL LANGUAGE'))return JSON.stringify({result:'这是优化后的合成表达。',explanation:'合成语言说明。',vocabulary:[]});
  const marker='SOURCE_JSON:\n',position=request.prompt.lastIndexOf(marker);assert.ok(position>=0,'the source is explicitly delimited');
  const quoted=JSON.parse(request.prompt.slice(position+marker.length)),text=typeof quoted==='string'?quoted:quoted.text;
  const term=text.includes('Epistemic')?'Epistemic':text.split(/\s+/)[0];
  const sourceSentence=text.includes('Epistemic')?'Epistemic uncertainty remains in this estimate.':text;
  return JSON.stringify({result:'这是全局合成译文。',explanation:'合成语言说明。',vocabulary:[{term,meaning:'合成释义',source_sentence:sourceSentence}]});
};
const defaultModel={provider:'synthetic-provider',model:'global-host-default'};
const languageLearning=createLanguageLearning({store,ai,getDefaultModel:()=>defaultModel,models:async()=>({models:[{provider:defaultModel.provider,id:defaultModel.model,name:'Synthetic host default'}]}),dispatch:async()=>{throw Error('Global mode must not read a paper');},library,python:''});
const handler=createFetchHandler({library,python:'',localState:store,languageLearning,loopbackOnly:true});
async function start(){
  server=createServer(async(req,res)=>{try{const request=new Request(`http://${req.headers.host}${req.url}`,{method:req.method,headers:req.headers,...(!['GET','HEAD'].includes(req.method)?{body:Readable.toWeb(req),duplex:'half'}:{})});const reply=await handler(request);res.writeHead(reply.status,Object.fromEntries(reply.headers));if(reply.body)Readable.fromWeb(reply.body).pipe(res);else res.end();}catch(error){res.writeHead(500);res.end(error.message);}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));return `http://127.0.0.1:${server.address().port}`;
}
const origin=await start();
try{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
  browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{})});
  const context=await browser.newContext({viewport:{width:1512,height:982}}),page=await context.newPage();
  page.setDefaultTimeout(20000);page.on('pageerror',error=>errors.push(error.message));
  page.on('request',request=>{if(/^https?:/.test(request.url())&&new URL(request.url()).origin!==origin)external.push(request.url());});
  await page.addInitScript(()=>{Storage.prototype.setItem=function(){throw new Error('Browser storage writes are forbidden in this fixture');};});
  const api=(action,args={})=>page.evaluate(async({action,args})=>{const response=await fetch('./api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...args})});return (await response.json()).result;},{action,args});
  const tab=label=>page.locator('.wiki-workspace-tabs').getByRole('button',{name:label,exact:true});
  const search=async query=>{await page.locator('.wiki-search input[type="search"]').fill(query);await page.locator('.wiki-search').getByRole('button',{name:'检索',exact:true}).click();};
  const screenshot=async name=>{const path=join(run,`${name}.png`);await page.screenshot({path});screenshots.push(relative(project,path));};

  await page.goto(`${origin}/?view=language&workspace=language-workspace-browser`);await page.waitForLoadState('networkidle');
  await page.locator('.wiki-dialog.wiki-standalone[open]').waitFor();await page.locator('.wiki-search').waitFor();
  assert.equal(await page.evaluate(()=>document.body.classList.contains('language-focused')),true);
  assert.equal(await page.locator('.topbar').isVisible(),false,'the global workspace hides the library chrome');
  assert.equal(await page.locator('.workspace').isVisible(),false,'no library pane or reader is shown');
  assert.equal(await page.locator('.pdr-page-image').count(),0);
  assert.deepEqual(await page.locator('.wiki-workspace-tabs button').allInnerTexts(),['词典','翻译','百科','记录']);
  assert.equal(await page.locator('.wiki-tabs').isVisible(),false,'the standalone view has one top-level navigation');
  assert.equal(await page.locator('.wiki-language-tabs').isVisible(),false);
  assert.equal(await page.locator('#language-dock, #wiki-dock').evaluateAll(nodes=>nodes.every(node=>node.hidden)),true);
  assert.equal(await tab('词典').getAttribute('aria-pressed'),'true','the 百科/词典 entry lands on dictionary lookup');
  assert.equal(await page.locator('#language-panel').isVisible(),false);
  record('dedicated-entry-opens-global-workspace-without-paper-or-library-chrome');

  await tab('翻译').click();await page.locator('#language-panel').waitFor();await page.locator('#language-source:not([disabled])').waitFor();
  assert.match(await page.locator('#language-paper').innerText(),/全局模式/);assert.equal(await tab('翻译').getAttribute('aria-pressed'),'true');
  const source='Epistemic uncertainty remains in this estimate.';
  await page.locator('#language-source').fill(source);await page.locator('#language-translate').click();
  await page.locator('#language-result .language-answer').first().waitFor();
  assert.match(await page.locator('#language-result').innerText(),/全局合成译文/);
  assert.equal(await page.locator('#language-discuss').count(),0,'a global result cannot be sent to a paper conversation');
  assert.equal(calls,1);assert.equal(await page.locator('.wiki-workspace-tabs button').count(),4);assert.equal(await tab('翻译').getAttribute('aria-pressed'),'true');
  const history=await api('language_history',{scope:'global'}),words=await api('vocabulary_list',{query:'Epistemic'});
  assert.equal(history.total,1);assert.equal(history.items[0].paper_id,null);assert.equal(history.items[0].page,null);
  assert.equal(words.total,1);assert.equal(words.items[0].encounters[0].paper_id,null);assert.equal(words.items[0].encounters[0].page,null);
  await page.evaluate(()=>persistence.flush());await screenshot('global-translation-wide');
  record('global-translation-calls-host-model-saves-paper-free-result-history-and-word');

  await tab('记录').click();await page.locator('.language-history-row').first().waitFor();
  assert.equal(await page.locator('.language-history-row').count(),1);assert.match(await page.locator('#language-history').innerText(),/全局合成译文/);
  assert.equal(calls,1,'opening global history never calls the model');await screenshot('global-history-wide');
  record('global-history-view-lists-the-standalone-result-without-regeneration');

  await tab('词典').click();await page.locator('#wiki-search, .wiki-search').first().waitFor();
  await page.locator('.wiki-search').getByRole('button',{name:'新建单词／词组',exact:true}).click();
  await page.getByLabel('单词或词组',{exact:true}).fill('synthetic phrase');
  await page.getByLabel('释义（选填）',{exact:true}).fill('合成词组释义');
  await page.locator('.wiki-word-form').getByRole('button',{name:'保存',exact:true}).click();
  await page.locator('.wiki-article h2').filter({hasText:'synthetic phrase'}).waitFor();
  assert.match(await page.locator('.wiki-article').innerText(),/合成词组释义/);
  assert.equal(await page.locator('.wiki-article').getByRole('button',{name:'补充原句与译文',exact:true}).count(),0,'standalone words do not pretend to have a paper source');
  await search('synthetic');await page.locator('.wiki-index-item').filter({hasText:'synthetic phrase'}).waitFor();await screenshot('global-dictionary-wide');
  assert.equal(await page.locator('.wiki-index-item').filter({hasText:'synthetic phrase'}).count(),1);
  record('dictionary-creates-searches-and-displays-a-phrase-without-paper-provenance');

  await search('another synthetic phrase');await page.getByRole('button',{name:'将「another synthetic phrase」加入词典并 AI 查询',exact:true}).click();
  await page.locator('.wiki-article h2').filter({hasText:'another synthetic phrase'}).waitFor();await page.locator('.wiki-article h3').filter({hasText:'AI 检索与解释'}).waitFor();
  assert.equal(calls,1,'opening the AI lookup form does not spend a model call before submission');assert.match(await page.locator('.wiki-article').innerText(),/公开检索词/);
  record('missing-dictionary-query-offers-one-click-add-and-opens-ai-lookup-form');

  await tab('百科').click();await page.locator('.wiki-search').waitFor();
  await page.locator('.wiki-search').getByRole('button',{name:'新建词条',exact:true}).click();
  await page.getByLabel('词条',{exact:true}).fill('Synthetic Concept');
  await page.getByLabel(/^内容（可用/).fill('合成百科内容，链接 [[synthetic phrase]]。');
  await page.locator('.wiki-article').getByRole('button',{name:'保存',exact:true}).click();
  await page.locator('.wiki-article h2').filter({hasText:'Synthetic Concept'}).waitFor();
  assert.match(await page.locator('.wiki-article').innerText(),/合成百科内容/);await search('Synthetic Concept');await page.locator('.wiki-index-item').filter({hasText:'Synthetic Concept'}).waitFor();await screenshot('global-encyclopedia-wide');
  const encyclopedia=await api('encyclopedia_list',{query:'Synthetic Concept'});assert.equal(encyclopedia.total,1);assert.match(encyclopedia.items[0].definition,/合成百科内容/);
  record('encyclopedia-creates-searches-and-saves-global-entries');

  await tab('翻译').click();await page.locator('#language-source').fill('A global draft kept for reload.');
  await page.waitForTimeout(350);await page.evaluate(()=>persistence.flush());
  await page.reload({waitUntil:'networkidle'});await page.locator('.wiki-dialog.wiki-standalone[open]').waitFor();
  await page.waitForFunction(()=>document.getElementById('language-source')?.value==='A global draft kept for reload.');
  const historyAfter=await api('language_history',{scope:'global'}),wordsAfter=await api('vocabulary_list',{query:'synthetic phrase'}),conceptsAfter=await api('encyclopedia_list',{query:'Synthetic Concept'});
  assert.equal(historyAfter.total,1);assert.equal(wordsAfter.total,2);assert.equal(conceptsAfter.total,1);
  assert.equal(calls,1,'reload and persistence reads do not regenerate or add model calls');assert.equal(await page.evaluate(()=>Object.keys(localStorage).length),0);
  record('reload-restores-global-draft-history-phrases-and-encyclopedia-without-browser-storage');

  await tab('翻译').click();await page.locator('#language-panel').waitFor();
  await page.setViewportSize({width:430,height:900});
  const layoutAt=async()=>page.evaluate(()=>({document:document.documentElement.scrollWidth<=innerWidth+1,dialog:document.querySelector('.wiki-dialog').scrollWidth<=document.querySelector('.wiki-dialog').clientWidth+1,tabs:[...document.querySelectorAll('.wiki-workspace-tabs button')].every(button=>button.getBoundingClientRect().width>0)}));
  assert.deepEqual(await layoutAt(),{document:true,dialog:true,tabs:true});await screenshot('global-translation-narrow');
  await tab('词典').click();await page.locator('.wiki-search').waitFor();await page.locator('.wiki-index-item').first().waitFor();await page.locator('.wiki-article h2').first().waitFor();
  assert.deepEqual(await layoutAt(),{document:true,dialog:true,tabs:true});await screenshot('global-dictionary-narrow');
  assert.equal(await page.locator('.wiki-layout').evaluate(node=>getComputedStyle(node).gridTemplateColumns.split(' ').length),1,'a narrow 百科/词典 pane stacks the index above the article');
  record('global-workspace-fits-430px-pane-without-horizontal-overflow');

  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  record('zero-browser-errors-and-zero-external-requests');
  const report={verified_at:new Date().toISOString(),checks,model_requests:calls,external_requests:external.length,browser_errors:errors,local_storage_writes:0,screenshots,scope:'Actual Chromium UI and host file storage with a deterministic local model double and empty synthetic library; not real provider quality or formal usability validation'};
  await writeFile(process.env.LANGUAGE_WORKSPACE_FIXTURE_REPORT||join(project,'docs/validation/language-workspace-browser.json'),JSON.stringify(report,null,2)+'\n');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
