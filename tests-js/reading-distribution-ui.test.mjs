/** Synthetic counts only. No PDF, model, user browser, or disk-state access. */
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
let JSDOM;try{({JSDOM}=require(process.env.JSDOM_MODULE||'jsdom'));}catch{}
const source=await readFile(new URL('../web/reading-distribution.js',import.meta.url),'utf8');
const sandbox={window:{}};vm.runInNewContext(source,sandbox);const math=sandbox.window.PaperReadingDistribution;
const bins=(i,n=1)=>Array.from({length:96},(_,j)=>i===j?n:0);
const group=(bin,count)=>({bins:bins(bin,count),annotation_count:count,marked_pages:count?1:0,inferred_count:0});
const result=(manual=10,ai=1)=>({status:'ready',bin_count:96,page_count:10,total_marks:manual+ai,marked_pages:2,manual:group(20,manual),ai:group(70,ai),unclassified_count:0,coverage:{scanned_pages:10}});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(api=async()=>result()){
 const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'http://synthetic.invalid/',pretendToBeVisual:true}),{window}=dom,observed=new Set();let observer;
 window.IntersectionObserver=class{constructor(fn){observer=fn;}observe(n){observed.add(n);}unobserve(n){observed.delete(n);}disconnect(){observed.clear();}};
 window.eval(source);const calls=[];const ui=window.PaperReadingDistribution.create({api:async(...args)=>{calls.push(args);return api(...args);}});
 const mount=(id='a',pdf=true)=>{const n=ui.mount({id,pdf:pdf?'synthetic.pdf':null});window.document.querySelector('main').append(n);return n;};
 return {dom,window,ui,calls,mount,visible:(...nodes)=>observer(nodes.map(target=>({target,isIntersecting:true}))),close(){ui.dispose();window.close();}};
}
test('Gaussian smoothing preserves annotation mass including both edges',()=>{for(const i of [0,20,95])for(const width of [1,3,6]){const out=math.smooth(bins(i,10),width);assert.ok(Math.abs(out.reduce((a,b)=>a+b,0)-10)<1e-9);assert.ok(out.every(n=>n>=0&&Number.isFinite(n)));}});
test('both layers share one peak so sparse AI does not look equally dense',()=>{const lanes=math.geometry(result(10,1));assert.equal(Math.max(...lanes[0].levels),1);assert.ok(Math.abs(Math.max(...lanes[1].levels)-.1)<1e-9);assert.equal(math.geometry(result(),{ai:false}).length,1);});
test('bands keep exact native positions and smoothing preserves peak location',()=>{const lanes=math.geometry(result(),{mode:'bands'});assert.equal(lanes[0].levels.filter(Boolean).length,1);assert.equal(lanes[1].levels.filter(Boolean).length,1);assert.equal(math.smooth(bins(40),3).indexOf(Math.max(...math.smooth(bins(40),3))),40);});
test('manual and AI overlap at the same x coordinate and share the bands baseline', {skip:!JSDOM},async()=>{
 const data={...result(1,3),ai:{...group(20,3),inferred_count:2},unclassified_count:5,total_marks:9,ai_reply_count:6};
 const f=fixture(async()=>data);
 try{
  f.ui.applyPreferences({reading_distribution_enabled:true,reading_distribution_mode:'bands'});const row=f.mount();f.visible(row);await tick();
  const manual=row.querySelector('svg g.is-manual rect'),ai=row.querySelector('svg g.is-ai rect');
  assert.equal(manual.ownerSVGElement,ai.ownerSVGElement);
  assert.equal(manual.getAttribute('x'),ai.getAttribute('x'));
  const baseline=rect=>Number(rect.getAttribute('y'))+Number(rect.getAttribute('height'));
  assert.equal(baseline(manual),baseline(ai));
  assert.ok(Number(ai.getAttribute('height'))>Number(manual.getAttribute('height')));
  assert.match(row.title,/推定 2 处.*来源未明 5 处/);
  assert.match(row.querySelector('.reading-distribution-legend').textContent,/AI 划线 3.*AI 回复 6/);
  assert.equal(row.querySelector('.reading-distribution-count').textContent,'9 处');
  const height=manual.getAttribute('height');
  f.ui.applyPreferences({reading_distribution_enabled:true,reading_distribution_mode:'bands',reading_distribution_ai:false});
  assert.equal(row.querySelector('svg g.is-manual rect').getAttribute('height'),height);
  assert.equal(row.querySelector('svg g.is-ai'),null);
 }finally{f.close();}
});
test('style-only responses do not label old unclassified marks as manual', {skip:!JSDOM},async()=>{
 const {manual,ai,...legacy}=result(),f=fixture(async()=>({...legacy,other:manual,ai_style:ai}));
 try{
  f.ui.applyPreferences({reading_distribution_enabled:true});const row=f.mount();f.visible(row);await tick();
  assert.match(row.title,/其他划线 10 处/);
  assert.doesNotMatch(row.title,/手动/);
 }finally{f.close();}
});
test('reject malformed or unbounded compact summaries',()=>{assert.throws(()=>math.validate({...result(),bin_count:999}));assert.throws(()=>math.validate({...result(),manual:{bins:[NaN]}}));assert.throws(()=>math.validate({...result(),status:'finished_reading'}));});
test('only visible enabled rows read, duplicates share a serial result', {skip:!JSDOM},async()=>{let release;const f=fixture(()=>new Promise(r=>release=r));const a=f.mount(),b=f.mount(),c=f.mount('c');f.visible(a,b);await tick();assert.equal(f.calls.length,0);f.ui.applyPreferences({reading_distribution_enabled:true});await tick();assert.equal(f.calls.length,1);assert.equal(f.calls[0][0],'reading_distribution');release(result());await tick();assert.equal(f.calls.length,1);assert.equal(a.querySelectorAll('svg').length,1);assert.equal(b.querySelectorAll('svg').length,1);assert.equal(a.querySelectorAll('svg > g').length,2);assert.equal(c.querySelectorAll('svg').length,0);assert.match(a.title,/不代表阅读完成度或理解程度/);assert.doesNotMatch(a.textContent,/%/);f.close();});
test('no PDF stays unknown without any worker request', {skip:!JSDOM},async()=>{const f=fixture();const a=f.mount('missing',false);f.ui.applyPreferences({reading_distribution_enabled:true});f.visible(a);await tick();assert.equal(f.calls.length,0);assert.match(a.textContent,/未知/);assert.match(a.title,/没有 PDF/);f.ui.invalidate();await tick();assert.equal(f.calls.length,0);f.close();});
test('unknown, partial and measured zero remain distinct', {skip:!JSDOM},async()=>{const f=fixture(async(_a,{id})=>id==='unknown'?{...result(),status:'unknown',reason:'unreadable_pdf'}:id==='partial'?{...result(),status:'partial',reasons:['annotation_limit']}:result(0,0));f.ui.applyPreferences({reading_distribution_enabled:true});const a=f.mount('unknown'),b=f.mount('partial'),c=f.mount('zero');f.visible(a,b,c);await tick();await tick();assert.match(a.textContent,/未知/);assert.equal(a.querySelectorAll('svg').length,0);assert.match(b.textContent,/≥11/);assert.match(b.title,/下限/);assert.match(c.textContent,/未发现划线/);assert.equal(c.querySelectorAll('path,rect').length,0,'empty distributions must not draw false marks');f.close();});
test('settings rerender cached lanes without extra reads and disabled late results cannot reappear', {skip:!JSDOM},async()=>{let release;const f=fixture(()=>new Promise(r=>release=r));const a=f.mount();f.ui.applyPreferences({reading_distribution_enabled:true});f.visible(a);await tick();f.ui.applyPreferences({reading_distribution_enabled:false});release(result());await tick();assert.equal(a.hidden,true);assert.equal(a.querySelectorAll('svg').length,0);f.ui.applyPreferences({reading_distribution_enabled:true,reading_distribution_mode:'bands',reading_distribution_ai:false});await tick();release(result());await tick();assert.equal(a.querySelectorAll('svg').length,1);assert.equal(a.querySelectorAll('rect').length,1);const count=f.calls.length;f.ui.applyPreferences({reading_distribution_enabled:true,reading_distribution_ai:true,reading_distribution_smoothing:6});assert.equal(a.querySelectorAll('svg > g').length,2);assert.equal(f.calls.length,count);f.close();});
test('removed pending rows are discarded and refresh replaces cache', {skip:!JSDOM},async()=>{let release;const f=fixture(()=>new Promise(r=>release=r));f.ui.applyPreferences({reading_distribution_enabled:true});const a=f.mount(),b=f.mount('b');f.visible(a,b);await tick();b.remove();release(result());await tick();assert.equal(f.calls.length,1);f.ui.invalidate('a');await tick();assert.equal(f.calls.length,2);release(result(2,0));await tick();assert.match(a.textContent,/2 处/);f.close();});
test('failed reads remain unknown and do not loop until explicit invalidation', {skip:!JSDOM},async()=>{const f=fixture(async()=>{throw Error('Synthetic unavailable');});f.ui.applyPreferences({reading_distribution_enabled:true});const a=f.mount();f.visible(a);await tick();assert.match(a.textContent,/未知/);assert.match(a.title,/刷新重试/);f.visible(a);await tick();assert.equal(f.calls.length,1);f.ui.invalidate('a');await tick();assert.equal(f.calls.length,2);f.close();});
test('invalidating another paper requeues the interrupted visible read', {skip:!JSDOM},async()=>{const releases=[];const f=fixture(()=>new Promise(r=>releases.push(r)));f.ui.applyPreferences({reading_distribution_enabled:true});const b=f.mount('b'),a=f.mount('a');f.visible(b,a);await tick();assert.equal(f.calls[0][1].id,'b');f.ui.invalidate('a');releases.shift()(result());await tick();releases.shift()(result());await tick();releases.shift()(result());await tick();assert.equal(b.querySelectorAll('svg > g').length,2);assert.equal(a.querySelectorAll('svg > g').length,2);f.close();});
test('empty preferences object keeps distribution disabled by default',{skip:!JSDOM},()=>{const f=fixture();try{const a=f.mount();f.ui.applyPreferences({});assert.equal(a.hidden,true);assert.equal(f.calls.length,0);}finally{f.close();}});
test('settings failure does not re-enable a previously disabled distribution',async()=>{const app=await readFile(new URL('../web/app.js',import.meta.url),'utf8');assert.match(app,/if\(descriptor\.available!==false\)organizationUI\?\.applyPreferences\(value\)/);});
