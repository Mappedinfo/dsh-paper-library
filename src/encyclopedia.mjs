import { entryOrder } from './entry-order.mjs'
import { createHash } from 'node:crypto'
import { publicResearchURL } from './harness/deepseek-public-research.mjs'
const normalize = value => value.normalize('NFKC').toLocaleLowerCase('und').replace(/\s+/g,' ').trim()
const text = (value,max,required=false) => {if(typeof value!=='string'||value.length>max||(required&&!value.trim()))throw Error('词条字段为空或超过长度限制。');return value.trim()}
const kinds = ['term','organization','abbreviation','person','concept']
const MAX_SUPPLEMENTS = 6
const cleaning = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : ''
const fail = (message, code, status) => Object.assign(Error(message), { code, status })
function referencesOf(value) {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > 12) throw fail('词条参考来源无效。', 'ENCYCLOPEDIA_SOURCES_INVALID', 400)
  const rows = [], ids = new Set(), urls = new Set()
  for (const [index, source] of value.entries()) {
    const url = publicResearchURL(source?.url)
    if (!url) throw fail('词条参考来源无效。', 'ENCYCLOPEDIA_SOURCES_INVALID', 400)
    const identity = url.replace(/#.*$/, ''), id = Number.isSafeInteger(source.id) && source.id > 0 && source.id <= 30 ? source.id : index + 1
    if (ids.has(id) || urls.has(identity)) throw fail('词条参考来源重复。', 'ENCYCLOPEDIA_SOURCES_INVALID', 400)
    ids.add(id); urls.add(identity)
    const authors = Array.isArray(source.authors) ? source.authors.slice(0, 8).map(name => cleaning(name, 120)).filter(Boolean) : []
    const year = Number.isInteger(source.year) && source.year > 0 && source.year <= 9999 ? source.year : null
    rows.push({ id, title: cleaning(source.title, 500) || new URL(url).hostname, url, provider: cleaning(source.provider, 80) || 'public-web',
      excerpt: cleaning(source.excerpt, 1600), evidence: ['abstract','snippet','metadata','webpage'].includes(source.evidence) ? source.evidence : 'metadata',
      authors, year })
  }
  return rows.sort((a, b) => a.id - b.id)
}
function generationOf(value, mode, now, term) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw fail('AI 词条生成信息无效。', 'ENCYCLOPEDIA_INCOMPLETE', 502)
  const model = value.model && typeof value.model === 'object' && typeof value.model.provider === 'string' && typeof value.model.model === 'string'
    ? { provider: cleaning(value.model.provider, 200), model: cleaning(value.model.model, 200), ...(typeof value.model.reasoningEffort === 'string' ? { reasoningEffort: cleaning(value.model.reasoningEffort, 80) } : {}) }
    : null
  if (mode === 'web' && !['deepseek-native', 'public-web'].includes(value.engine)) throw fail('AI 词条检索来源无效。', 'ENCYCLOPEDIA_INCOMPLETE', 502)
  if (mode === 'knowledge' && value.engine !== 'model') throw fail('AI 词条生成方式无效。', 'ENCYCLOPEDIA_INCOMPLETE', 502)
  return { mode, engine: mode === 'knowledge' ? 'model' : value.engine, generated_at: now, ...(model ? { model } : {}),
    ...(cleaning(value.note, 2000) ? { note: cleaning(value.note, 2000) } : {}), ...(mode === 'web' ? { query: term, research_mode: 'standard' } : {}) }
}
/** 资料库内的百科词条；AI 初稿由宿主回调生成并标记待核对，所有更新使用修订校验。 */
export function createEncyclopedia({store,dispatch,library,python,generate}) {
  async function scan(query='') {
    const variants=[query];const phrase=query.match(/^(.*?)\s*[(（]([^()（）]+)[)）]$/);if(phrase)variants.push(...phrase.slice(1).map(normalize).filter(Boolean));
    const rows=[];let offset=0,truncated=false;
    while(offset<5000){const page=await store.list({prefix:'encyclopedia:',offset,limit:50});for(const record of page.records){const v=record.value,supplements=Array.isArray(v?.supplements)?v.supplements.map(supplement=>supplement?.text||''):[];if(v&&!v.deleted&&(!query||variants.some(part=>normalize([v.term,...v.aliases,v.definition,...supplements].join(' ')).includes(part))))rows.push({key:record.key,term:v.term,aliases:v.aliases,created_at:v.created_at,updated_at:v.updated_at});}if(!page.hasMore)break;if(!Number.isSafeInteger(page.next_offset)||page.next_offset<=offset)throw Error('词条分页异常。');offset=page.next_offset;truncated=offset>=5000;}
    return {rows,truncated};
  }
  return async (input,{signal}={})=>{
    if(input.action==='encyclopedia_list'){
      const query=normalize(text(input.query??'',200)),offset=input.offset??0,limit=input.limit??30;
      if(!Number.isSafeInteger(offset)||offset<0||offset>5000||!Number.isSafeInteger(limit)||limit<1||limit>50)throw Error('词条分页无效。');
      const {rows,truncated}=await scan(query);rows.sort(entryOrder(input.sort));
      const items=[];for(const row of rows.slice(offset,offset+limit)){const record=await store.get(row.key);if(record.value&&!record.value.deleted)items.push({...record.value,revision:record.revision});}
      return {items,total:rows.length,offset,hasMore:offset+limit<rows.length,truncated};
    }
    if(input.action==='encyclopedia_generate'){
      if(typeof generate!=='function')throw fail('AI 自动构建百科需要连接 DSH 宿主模型或联网检索。','ENCYCLOPEDIA_UNAVAILABLE',409);
      const requested=text(input.term,200,true),mode=input.mode??'web';
      if(!['knowledge','web'].includes(mode))throw fail('百科构建方式无效。','ENCYCLOPEDIA_INVALID',400);
      const requestedKey=`encyclopedia:${createHash('sha256').update(normalize(requested)).digest('hex')}`,existing=await store.get(requestedKey);
      if(existing.value&&!existing.value.deleted)throw fail('这个词条已存在，打开后可使用「AI 补充与完善」，或直接编辑；AI 自动构建不会覆盖已有词条。','ENCYCLOPEDIA_EXISTS',409);
      const result=await generate({term:requested,mode,signal});
      const term=text(result?.term||requested,200,true),id=createHash('sha256').update(normalize(term)).digest('hex'),key=`encyclopedia:${id}`,current=await store.get(key);
      if(current.value&&!current.value.deleted)throw fail('生成的词条已存在，未覆盖已有词条；可打开后使用「AI 补充与完善」。','ENCYCLOPEDIA_EXISTS',409);
      const definition=text(result?.definition,12000,true),references=referencesOf(result?.references);
      if(mode==='web'&&!references.length)throw fail('联网检索未返回可核查的参考来源，未保存词条。','ENCYCLOPEDIA_SOURCES_REQUIRED',502);
      if(result?.aliases!==undefined&&!Array.isArray(result.aliases))throw fail('AI 词条别名格式无效。','ENCYCLOPEDIA_INCOMPLETE',502);
      const aliases=[...new Set((result.aliases||[]).slice(0,20).map(alias=>text(alias,200,true)))].filter(alias=>alias!==term);
      if(requested!==term&&!aliases.includes(requested)&&aliases.length<20)aliases.push(requested);
      const now=new Date().toISOString(),generation=generationOf(result?.generation,mode,now,term);
      const value={id,term,kind:kinds.includes(result?.kind)?result.kind:'term',aliases,definition,sources:[],references,author:'ai',generation,created_at:now,updated_at:now};
      const saved=await store.put(key,value,current.revision);return {...value,revision:saved.revision};
    }
    if(input.action==='encyclopedia_enrich'){
      if(typeof generate!=='function')throw fail('AI 补充百科需要连接 DSH 宿主模型或联网检索。','ENCYCLOPEDIA_UNAVAILABLE',409);
      const id=text(input.id,64,true);if(!/^[a-f0-9]{64}$/.test(id))throw fail('词条标识无效。','ENCYCLOPEDIA_INVALID',400);
      const mode=input.mode??'web';if(!['knowledge','web'].includes(mode))throw fail('百科补充方式无效。','ENCYCLOPEDIA_INVALID',400);
      const key=`encyclopedia:${id}`,current=await store.get(key);
      if(!current.value||current.value.deleted)throw fail('词条不存在或已删除。','ENCYCLOPEDIA_MISSING',404);
      if(current.revision!==input.expected_revision)throw Object.assign(Error('词条已更新，请重新打开后再补充。'),{code:'STATE_CONFLICT',status:409});
      const supplements=Array.isArray(current.value.supplements)?current.value.supplements:[];
      if(supplements.length>=MAX_SUPPLEMENTS)throw fail(`这个词条已有 ${MAX_SUPPLEMENTS} 条 AI 补充，请先移除后再补充。`,'ENCYCLOPEDIA_SUPPLEMENT_LIMIT',409);
      const result=await generate({term:current.value.term,mode,signal});
      const definition=text(result?.definition,12000,true),references=referencesOf(result?.references);
      if(mode==='web'&&!references.length)throw fail('联网检索未返回可核查的参考来源，未保存补充。','ENCYCLOPEDIA_SOURCES_REQUIRED',502);
      if(result?.aliases!==undefined&&!Array.isArray(result.aliases))throw fail('AI 词条别名格式无效。','ENCYCLOPEDIA_INCOMPLETE',502);
      const now=new Date().toISOString(),generation=generationOf(result?.generation,mode,now,current.value.term);
      const supplementId=createHash('sha256').update(`${id}:${now}:${supplements.length}:${definition}`).digest('hex').slice(0,24);
      const aliases=Array.isArray(current.value.aliases)?[...current.value.aliases]:[];
      for(const alias of (result.aliases||[]).slice(0,20).map(value=>text(value,200,true))){
        if(alias!==current.value.term&&!aliases.includes(alias)&&aliases.length<20)aliases.push(alias);
      }
      const value={...current.value,aliases,supplements:[...supplements,{id:supplementId,text:definition,references,generation}],updated_at:now};
      const saved=await store.put(key,value,current.revision);return {...value,revision:saved.revision};
    }
    if(input.action==='encyclopedia_supplement_remove'){
      const id=text(input.id,64,true);if(!/^[a-f0-9]{64}$/.test(id))throw fail('词条标识无效。','ENCYCLOPEDIA_INVALID',400);
      const supplementId=text(input.supplement_id,80,true),key=`encyclopedia:${id}`,current=await store.get(key);
      if(!current.value||current.value.deleted)throw fail('词条不存在或已删除。','ENCYCLOPEDIA_MISSING',404);
      if(current.revision!==input.expected_revision)throw Object.assign(Error('词条已更新，请重新打开后再移除。'),{code:'STATE_CONFLICT',status:409});
      const supplements=Array.isArray(current.value.supplements)?current.value.supplements:[],remaining=supplements.filter(supplement=>supplement.id!==supplementId);
      if(remaining.length===supplements.length)throw fail('未找到这条 AI 补充，可能已被移除。','ENCYCLOPEDIA_SUPPLEMENT_MISSING',404);
      const saved=await store.put(key,{...current.value,supplements:remaining,updated_at:new Date().toISOString()},current.revision);
      return {...saved.value,revision:saved.revision};
    }
    if(input.action!=='encyclopedia_put')throw fail('未知词条操作。','ENCYCLOPEDIA_INVALID',400);
    const term=text(input.term,200,true),id=createHash('sha256').update(normalize(term)).digest('hex'),key=`encyclopedia:${id}`,current=await store.get(key);
    if(current.revision!==input.expected_revision)throw Object.assign(Error('词条已更新，请重新打开后保存。'),{code:'STATE_CONFLICT',status:409});
    const kind=input.kind??'term';if(!kinds.includes(kind))throw Error('词条类型无效。');
    if(!Array.isArray(input.aliases)||input.aliases.length>20)throw Error('别名最多 20 条。');
    const aliases=[...new Set(input.aliases.map(value=>text(value,200,true)))],definition=text(input.definition??'',12000);
    const sources=[...(current.value?.sources||[])];
    if(input.source){const source=input.source;if(typeof source.paper_id!=='string'||!/^[A-Za-z0-9_-]{1,160}$/.test(source.paper_id)||!Number.isSafeInteger(source.page)||source.page<1||source.page>2000)throw Error('词条来源无效。');
      const item=await dispatch({action:'get',id:source.paper_id},{library,python});
      const quote=text(source.quote,2000,true),annotation_id=source.annotation_id?text(source.annotation_id,160):null;
      if(!sources.some(s=>s.paper_id===item.id&&s.page===source.page&&s.quote===quote)){if(sources.length>=60)throw Error('词条来源已达到 60 条上限。');sources.push({paper_id:item.id,title:item.title,page:source.page,annotation_id,quote});}
    }
    const references=referencesOf(current.value?.references),generation=current.value?.generation&&typeof current.value.generation==='object'?current.value.generation:undefined;
    const supplements=Array.isArray(current.value?.supplements)?current.value.supplements:[];
    const value={id,term,kind,aliases,definition,sources,...(generation?{generation}:{}),...(references.length?{references}:{}),...(supplements.length?{supplements}:{}),author:'user',created_at:current.value?.created_at||new Date().toISOString(),updated_at:new Date().toISOString()};
    const saved=await store.put(key,value,current.revision);return {...value,revision:saved.revision};
  }
}
