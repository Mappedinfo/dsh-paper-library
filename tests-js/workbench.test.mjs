import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

// Execute the shipped workbench without changing its implementation. This small
// DOM double checks state/data contracts; the browser fixture owns visual checks.
const source = await readFile(new URL('../web/workbench.js', import.meta.url), 'utf8');
const localStateSource = await readFile(new URL('../web/local-state.js', import.meta.url), 'utf8');
const appSource = await readFile(new URL('../web/app.js', import.meta.url), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const flush = () => new Promise(resolve => setImmediate(resolve));
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function environment({ respond, active = null, storage = new Map(), library = 'synthetic-library', panelHost, persistent=false, persistence:customPersistence, datasetSearch=false, datasets } = {}) {
  const ids = new Map(), selectors = new Map(), requests = [], datasetRequests = [], changes = [], toasts = [], loads = [], opens = [], selections = [];
  class Element {
    constructor(tag = 'div') {
      this.tagName = tag.toUpperCase(); this.children = []; this.dataset = {}; this.attributes = {}; this.listeners = new Map();
      this.textContent = ''; this.hidden = false; this.disabled = false; this.style = {}; this.open = false;
      const classes = new Set();
      this.classList = { add: name => classes.add(name), remove: name => classes.delete(name), contains: name => classes.has(name), toggle(name, on) { if (on === undefined) on = !classes.has(name); if (on) classes.add(name); else classes.delete(name); } };
    }
    set id(value) { this._id = value; ids.set(value, this); }
    get id() { return this._id; }
    set value(value) { this._value = String(value); }
    get value() { return this._value ?? (this.tagName === 'SELECT' ? this.children[0]?.value || '' : this.tagName === 'OPTION' ? this.textContent : ''); }
    get options() { return this.children; }
    get parentElement() { return this.parentNode; }
    append(...nodes) { for (const node of nodes) { node.remove?.(); node.parentNode = this; this.children.push(node); } }
    prepend(...nodes) { for (const node of [...nodes].reverse()) { node.remove?.(); node.parentNode = this; this.children.unshift(node); } }
    after(...nodes) { const parent = this.parentNode; if (!parent) return; const i = parent.children.indexOf(this); for (const node of nodes) node.remove?.(); parent.children.splice(i + 1, 0, ...nodes); for (const node of nodes) node.parentNode = parent; }
    before(...nodes) { const parent = this.parentNode; if (!parent) return; const i = parent.children.indexOf(this); parent.children.splice(i, 0, ...nodes); for (const node of nodes) node.parentNode = parent; }
    remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(n => n !== this); this.parentNode = null; }
    replaceWith(node) { this.before(node); this.remove(); }
    replaceChildren(...nodes) { for (const old of this.children) old.parentNode = null; this.children = []; this.append(...nodes); }
    setAttribute(key, value) { this.attributes[key] = String(value); }
    getAttribute(key) { return this.attributes[key] ?? null; }
    removeAttribute(key) { delete this.attributes[key]; }
    closest(selector) { if (selector === this.tagName.toLowerCase()) return this; return this.parentNode?.closest(selector) || null; }
    addEventListener(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, []); this.listeners.get(type).push(fn); }
    async dispatch(type, args = {}) { const event = { preventDefault() {}, stopImmediatePropagation() { this.stopped = true; }, ...args }; for (const fn of this.listeners.get(type) || []) { await fn(event); if (event.stopped) break; } }
    matches(selector) { if(selector.includes(','))return selector.split(',').some(value=>this.matches(value.trim()));if (selector === '[data-rank-field]') return Boolean(this.dataset.rankField); return selector === this.tagName.toLowerCase(); }
    querySelectorAll(selector) { return this.children.flatMap(child => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]); }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    showModal() { this.open = true; }
    close() { this.open = false; }
    focus() {}
  }
  const body = new Element('body');
  function element(id, tag = 'div') { if (!ids.has(id)) { const value = new Element(tag); value.id = id; body.append(value); } return ids.get(id); }
  function selector(value) { if (!selectors.has(value)) { const node = new Element(); selectors.set(value, node); body.append(node); } return selectors.get(value); }
  const form = element('metadata-form', 'form');
  const dialog = element('metadata-dialog', 'dialog'); dialog.append(new Element('h2'), form);
  for (const id of ['edit-title', 'edit-authors', 'edit-year', 'edit-citekey', 'edit-tags']) { const label = new Element('label'); label.append(element(id, id === 'edit-authors' ? 'textarea' : 'input')); form.append(label); }
  const submit = new Element('button'); submit.type = 'submit'; form.append(submit);
  for (const id of ['copy-apa','export-bib','download-pdf','open-in-pane','metadata-open','attach-open']) selector('.paper-actions').append(element(id, id === 'download-pdf' ? 'a' : 'button'));
  const exportLabel = new Element('label'); exportLabel.append(element('export-notes', 'select')); body.append(exportLabel);
  const document = { body, getElementById: element, createElement: tag => new Element(tag), querySelector: selector, querySelectorAll: value => body.querySelectorAll(value) };
  const window = new Element('window');window.localStorage={getItem(){throw new Error('Use server state');},setItem(){throw new Error('Browser writes are forbidden');}};
  const state = { active, library, items: active ? [active] : [], sort: 'modified', order: 'desc', archived: false, offset: 0, limit: 40, tab: 'reader', paperDatasetSearch: datasetSearch };
  vm.runInNewContext(localStateSource,{window,TextEncoder});
  vm.runInNewContext(source, { window, document, structuredClone, queueMicrotask, URL }, { filename: 'web/workbench.js' });
  const workbench = window.PaperWorkbench.create({ state,
    persistence:customPersistence||(persistent?{get:async key=>storage.has(`${library}:${key}`)?plain(storage.get(`${library}:${key}`)):null,put:async(key,value)=>{storage.set(`${library}:${key}`,plain(value));return value;}}:undefined),
    ...panelHost,
    api: async (action, data, options) => {
      if (action === 'paper_datasets_auto' || action === 'get' && data.include_dataset_links) {
        datasetRequests.push({ action, ...plain(data) });
        return datasets?.(action, data) || { dataset_links: { items: [], total: 0 } };
      }
      requests.push({ action, ...plain(data) }); return respond ? respond(action, data, options) : { id: data.id || 'created', ...data.metadata, pdf: false };
    },
    loadList: async () => { loads.push(plain(state)); }, openPaper: async id => opens.push(id),
    selectPaper: item => { selections.push(item.id); state.active = item; workbench.paperChanged(item); workbench.header(); }, changed: (...args) => changes.push(plain(args)),
    toast: (...args) => toasts.push(args),
  });
  return { workbench, state, element, selector, form, requests, datasetRequests, changes, toasts, loads, opens, selections, window, storage };
}

const original = () => ({ id: 'paper-a', title: 'Synthetic title', pdf: true, type: 'article-journal', citekey: 'Example2026',
  author: [{ family: 'Example', given: 'Alice', ORCID: 'synthetic-orcid', affiliation: [{ name: 'Synthetic University', ror: 'synthetic-ror', source: 'Synthetic title page' }] }],
  issued: { 'date-parts': [[2026, 9, 1]] }, publication_dates: { published: '2026-09-01', received: '2025-10', accepted: '2026-08-02' },
  journal_rankings: [{ system: 'JCR', year: 2025, category: 'Synthetic category', quartile: 'Q2', source: 'Synthetic fixture', verified_at: '2026-09-14' }],
});

test('catalog versions show the conference, source links, and previewed evidence survives saving', async () => {
  const paper = { ...original(), modified: 'saved-revision', type: 'paper-conference', 'event-title': 'SVC 2026',
    'container-title': 'Synthetic Vision – SVC 2026', 'collection-title': 'Lecture Notes in Computer Science',
    tags: ['#会议/SVC 2026'], publication_versions: [
      { kind: 'preprint', status: 'posted', venue: 'arXiv', arxiv: '2601.01234', source: 'arXiv', url: 'https://arxiv.org/abs/2601.01234' },
      { kind: 'conference', status: 'published', venue: 'SVC 2026', source: 'Crossref', url: 'https://doi.org/10.1234/synthetic' },
    ] };
  const f = environment({ active: paper });
  f.workbench.setTable(true);
  const cell = f.element('catalog-table').querySelector('tbody').children[0].children[4];
  assert.equal(cell.children[0].textContent, 'SVC 2026');
  assert.equal(cell.querySelector('summary').textContent, '版本 · 2');
  assert.deepEqual(cell.querySelectorAll('a').map(link => link.href), paper.publication_versions.map(version => version.url));
  await f.workbench.edit(paper, { lookup: true });
  await f.form.dispatch('submit');
  const save = f.requests.find(request => request.action === 'update');
  assert.deepEqual(save.metadata.publication_versions, paper.publication_versions);
  assert.equal(save.metadata['event-title'], 'SVC 2026');
  assert.equal(save.expected_modified, paper.modified);
});

test('the split-pane action survives removal of the old per-paper action container', () => {
  const f=environment({active:original()}),split=f.element('open-in-pane');
  assert.equal(split.parentElement,f.element('toolbar-actions'));
  assert.equal(f.selector('.paper-actions').parentElement,null);
  f.workbench.header();assert.equal(split.disabled,false);
});

test('single-paper enrichment starts dataset discovery and refreshes linked dataset metadata', async () => {
  const paper = original(), discovery = deferred();
  let linked = false;
  const f = environment({ active: paper, datasetSearch: true,
    respond: action => { assert.equal(action, 'metadata_lookup'); return { item: paper }; },
    datasets: (action) => action === 'paper_datasets_auto' ? discovery.promise : { dataset_links: { total: Number(linked), items: linked
      ? [{ dataset_title: 'Synthetic dataset', release_version: '2', relation: 'uses', review_status: 'needs-review' }] : [] } },
  });
  await f.element('metadata-enrich').dispatch('click'); await flush();
  assert.deepEqual(f.datasetRequests.map(request => request.action), ['paper_datasets_auto', 'get']);
  linked = true;
  discovery.resolve({ candidates: [], auto_linked: 1 }); await flush();
  const entries = f.element('metadata-datasets').querySelectorAll('li');
  assert.equal(entries[0].textContent, 'Synthetic dataset · 2 · 使用 · 待核对');
  assert.ok(f.toasts.some(([value]) => value.includes('1 条已关联')));
  assert.deepEqual(f.requests.map(request => request.action), ['metadata_lookup']);
});

test('metadata service loading disables fields and a late paper response cannot replace the current editor',async()=>{
  const first=deferred(),second=deferred(),paper=original(),next={...original(),id:'paper-b',title:'Paper B'};
  const f=environment({active:paper,persistence:{get:key=>key==='metadata:paper-a'?first.promise:second.promise,put:async()=>{}}});
  const loading=f.workbench.edit(paper);assert.equal(f.element('edit-title').disabled,true);assert.equal(f.form.inert,true);
  const switching=f.workbench.edit(next);second.resolve(null);await switching;
  assert.equal(f.element('edit-title').disabled,false);assert.equal(f.element('edit-title').value,'Paper B');
  first.resolve({fields:{'edit-title':'Late A'}});await loading;
  assert.equal(f.element('edit-title').value,'Paper B');assert.equal(f.state.active.id,'paper-b');
});

test('closing metadata during service loading cancels the late editor without creating a blank draft',async()=>{
  const load=deferred(),writes=[],paper=original();const f=environment({active:paper,persistence:{get:()=>load.promise,put:async(...args)=>writes.push(args)}});
  const loading=f.workbench.edit(paper);f.workbench.metadataVisibility(false);load.resolve(null);await loading;
  assert.equal(f.form.inert,false);assert.equal(f.element('edit-title').disabled,false);assert.deepEqual(writes,[]);
});

test('metadata title edit preserves supplied affiliations, their provenance, full issued date and JCR verification', async () => {
  const paper = {...original(),volume:'12',issue:'3',page:'10-19',publisher:'Example Press'}; const f = environment({ active: paper });
  f.workbench.edit(paper); f.element('edit-title').value = 'Revised title'; await f.form.dispatch('submit');
  const request = f.requests.find(r => r.action === 'update');
  assert.equal(request.id, paper.id);
  assert.deepEqual(request.metadata.author, paper.author);
  assert.deepEqual(request.metadata.issued, paper.issued);
  assert.deepEqual(request.metadata.journal_rankings, paper.journal_rankings);
  assert.deepEqual(request.metadata.publication_dates, paper.publication_dates);
  assert.equal(request.metadata.title, 'Revised title');
  for(const key of ['volume','issue','page','publisher'])assert.equal(request.metadata[key],paper[key]);
});

test('metadata editor saves corrected citation page range and publisher', async()=>{
  const paper=original(), f=environment({active:paper});f.workbench.edit(paper);
  f.element('edit-page').value='101-109';f.element('edit-publisher').value='Example Press';
  await f.form.dispatch('submit');const saved=f.requests.find(r=>r.action==='update').metadata;
  assert.equal(saved.page,'101-109');assert.equal(saved.publisher,'Example Press');
});

test('explicitly clearing an affiliation clears only that supplied affiliation', async () => {
  const paper = original(); const f = environment({ active: paper });
  f.workbench.edit(paper); f.element('edit-affiliations').value = ''; await f.form.dispatch('submit');
  const author = f.requests.find(r => r.action === 'update').metadata.author[0];
  assert.equal(author.ORCID, 'synthetic-orcid');
  assert.ok(!author.affiliation || author.affiliation.length === 0);
});

test('editing affiliations keeps same-name authors separate and preserves their own evidence', async () => {
  const paper = original();
  paper.author.push({ family: 'Example', given: 'Alice', ORCID: 'second-synthetic-orcid', affiliation: [{ name: 'Synthetic University', source: 'Different author evidence' }] });
  const f = environment({ active: paper }); f.workbench.edit(paper);
  f.element('edit-affiliations').value += '；Additional Synthetic Institute';
  await f.form.dispatch('submit');
  const author = f.requests.find(r => r.action === 'update').metadata.author;
  assert.equal(author[0].affiliation[0].source, 'Synthetic title page');
  assert.equal(author[1].affiliation[0].source, 'Different author evidence');
  assert.equal(author[1].ORCID, 'second-synthetic-orcid');
});

test('a pending metadata save cannot close or overwrite a newer editor draft', async () => {
  const done = deferred(); const paper = original(); const f = environment({ active: paper, respond: () => done.promise });
  f.workbench.edit(paper); f.element('edit-title').value = 'Saved A'; const saving = f.form.dispatch('submit');
  await flush(); const next = { ...original(), id: 'paper-b', title: 'Different paper' };
  f.workbench.edit(next); f.element('edit-title').value = 'Unsaved B';
  assert.equal(f.form.querySelectorAll('button').find(button => button.type === 'submit').disabled, false, 'B editor must have usable save controls');
  done.resolve({ ...paper, title: 'Saved A' }); await saving;
  assert.equal(f.element('metadata-dialog').open, true, 'A completion must not close B dialog');
  assert.equal(f.element('edit-title').value, 'Unsaved B');
  assert.equal(f.requests.length, 1); assert.equal(f.requests[0].id, 'paper-a');
});

test('a stale metadata lookup cannot reopen the editor after selecting a different paper', async () => {
  const lookup = deferred(); const paper = original(); const f = environment({ active: paper, respond: () => lookup.promise });
  const pending = f.element('metadata-enrich').dispatch('click'); await flush();
  f.state.active = { ...paper, id: 'paper-b', title: 'B' }; f.workbench.header();
  lookup.resolve({ item: { ...paper, title: 'Enriched A' } }); await pending;
  assert.equal(f.element('metadata-dialog').open, false);
  assert.equal(f.element('toolbar-paper').textContent, 'B · 2026');
  assert.equal(f.element('metadata-enrich').disabled, false);
});

test('metadata uses injected sidebar hooks and keeps each paper draft across close and paper switches', async () => {
  const calls=[];const a=original(),b={...original(),id:'paper-b',title:'Paper B'};
  const f=environment({active:a});
  f.workbench.setPanelHost({openMetadataPanel:()=>calls.push('open'),closeMetadataPanel:()=>calls.push('close')});
  f.workbench.edit(a);assert.equal(f.element('metadata-dialog').open,false,'The sidebar host owns visibility; no modal opens');
  f.element('edit-title').value='Unsaved A';await f.form.dispatch('input');
  f.workbench.metadataVisibility(false);f.workbench.edit(b);f.element('edit-title').value='Unsaved B';await f.form.dispatch('input');
  f.workbench.paperChanged(a);assert.equal(f.element('edit-title').value,'Unsaved A');
  f.workbench.paperChanged(b);assert.equal(f.element('edit-title').value,'Unsaved B');
  await f.form.dispatch('submit');assert.equal(calls.at(-1),'close');
  assert.equal(f.requests[0].id,'paper-b');assert.equal(f.requests[0].metadata.title,'Unsaved B');
});

test('editing a different table row aligns its summary and save target without opening a PDF or recursively replacing drafts', async () => {
  const a=original(),b={...original(),id:'paper-b',title:'Second record',author:[{literal:'B Author',affiliation:[{name:'B Institute'}]}]};
  const f=environment({active:a});f.state.items.push(b);f.workbench.edit(a);f.element('edit-title').value='Unsaved A';await f.form.dispatch('input');f.workbench.setTable(true);
  const row=f.element('catalog-table').querySelectorAll('tr').find(n=>n.dataset.paperId===b.id);
  await row.querySelector('button').dispatch('click');await f.element('catalog-edit').dispatch('click');
  assert.equal(f.state.active.id,b.id);assert.equal(f.element('toolbar-paper').textContent,`${b.title} · 2026`);assert.equal(f.element('edit-title').value,b.title);
  assert.equal(f.element('paper-metadata').querySelectorAll('dd')[0].textContent,'B Institute');
  assert.deepEqual(f.selections,[b.id],'Editor-triggered selection must not recurse through paperChanged');assert.deepEqual(f.opens,[]);assert.deepEqual(f.requests,[]);
  await f.form.dispatch('submit');assert.equal(f.requests[0].id,b.id);
  f.workbench.edit(a);assert.equal(f.element('edit-title').value,'Unsaved A');
});

test('new metadata entries hide the previously selected paper summary and restore it when editing a record',()=>{
  const paper=original(),f=environment({active:paper});f.workbench.edit(paper);
  assert.equal(f.selector('.paper-header').hidden,false);
  f.workbench.edit(null);assert.equal(f.selector('.paper-header').hidden,true);assert.equal(f.element('edit-title').value,'');
  assert.equal(f.state.active.id,paper.id,'New-entry drafts do not replace the selected catalogue record');
  f.workbench.edit(paper);assert.equal(f.selector('.paper-header').hidden,false);assert.equal(f.element('edit-title').value,paper.title);
});

test('metadata drafts survive reload with raw invalid fields and author evidence, isolated by library', async () => {
  const storage=new Map(),paper=original();const f=environment({active:paper,storage,persistent:true});
  await f.workbench.edit(paper);f.element('edit-title').value='Draft title';f.element('edit-received').value='2026-';
  await f.form.dispatch('input');
  const restored=environment({active:paper,storage,persistent:true});await restored.workbench.edit(paper);
  assert.equal(restored.element('edit-title').value,'Draft title');assert.equal(restored.element('edit-received').value,'2026-');
  restored.element('edit-received').value='2026-01';await restored.form.dispatch('submit');
  assert.deepEqual(restored.requests[0].metadata.author,paper.author);
  const other=environment({active:paper,storage,library:'another-library',persistent:true});await other.workbench.edit(paper);
  assert.equal(other.element('edit-title').value,paper.title);
});

test('metadata lookup fills untouched fields while preserving manual draft changes and explicit clears', async () => {
  const paper=original();const f=environment({active:paper,respond:action=>action==='metadata_lookup'?{item:{...paper,title:'Lookup title',DOI:'10.1000/synthetic','container-title':'Lookup journal',publication_dates:{...paper.publication_dates,accepted:'2026-08-04'}}}:{id:paper.id}});
  f.workbench.edit(paper);f.element('edit-title').value='My title';f.element('edit-accepted').value='';await f.form.dispatch('input');
  await f.element('metadata-enrich').dispatch('click');
  assert.equal(f.element('edit-title').value,'My title');assert.equal(f.element('edit-accepted').value,'');
  assert.equal(f.element('edit-doi').value,'10.1000/synthetic');assert.equal(f.element('edit-journal').value,'Lookup journal');
  assert.equal(f.requests.length,1,'A lookup never saves the merged draft');
});

test('typing or closing during metadata lookup prevents its late response from replacing a draft', async () => {
  const lookup=deferred(),paper=original();const f=environment({active:paper,respond:()=>lookup.promise});
  f.workbench.edit(paper);const pending=f.element('metadata-enrich').dispatch('click');await flush();
  f.element('edit-title').value='Typed after lookup';await f.form.dispatch('input');f.workbench.metadataVisibility(false);
  lookup.resolve({item:{...paper,title:'Late result'}});await pending;
  assert.equal(f.element('edit-title').value,'Typed after lookup');
  f.workbench.edit(paper);assert.equal(f.element('edit-title').value,'Typed after lookup');
});

test('metadata save completion retains new edits made while saving the same paper', async () => {
  const done=deferred(),paper=original(),calls=[];const f=environment({active:paper,persistent:true,respond:()=>done.promise,panelHost:{openMetadataPanel:()=>{},closeMetadataPanel:()=>calls.push('close')}});
  await f.workbench.edit(paper);f.element('edit-title').value='Submitted';const pending=f.form.dispatch('submit');await flush();
  f.element('edit-title').value='More editing';await f.form.dispatch('input');
  done.resolve({...paper,title:'Submitted'});await pending;
  assert.deepEqual(calls,[]);assert.equal(f.element('edit-title').value,'More editing');
  const reloaded=environment({active:paper,storage:f.storage,persistent:true});await reloaded.workbench.edit(paper);assert.equal(reloaded.element('edit-title').value,'More editing');
});

test('metadata draft memory eviction never removes durable papers and an oversized switch remains explicit', async () => {
  const f=environment({persistent:true});for(let i=0;i<15;i++){await f.workbench.edit({...original(),id:`synthetic-${i}`});f.element('edit-title').value=`Draft ${i}`;await f.form.dispatch('input');}
  assert.equal(f.storage.size,15);assert.ok([...f.storage.values()].every(value=>JSON.stringify(value).length*2<=256*1024));
  await f.workbench.edit({...original(),id:'synthetic-0'});assert.equal(f.element('edit-title').value,'Draft 0');
  f.element('edit-title').value='中'.repeat(90000);await f.form.dispatch('input');
  assert.equal(await f.workbench.edit({...original(),id:'must-not-overwrite'}),false);
  assert.equal(f.element('edit-title').value.length,90000);assert.match(f.toasts.at(-1)[0],/256 KiB/);
  assert.ok([...f.storage.values()].every(value=>JSON.stringify(value).length*2<=256*1024));
});

test('unsaved new entries and ranking removals are restored without inventing verified metadata', async () => {
  const f=environment();f.workbench.edit(null);f.element('edit-title').value='New local record';await f.element('ranking-add').dispatch('click');
  const inputs=f.element('ranking-rows').querySelectorAll('[data-rank-field]');inputs.find(i=>i.dataset.rankField==='year').value='2026';
  inputs.find(i=>i.dataset.rankField==='category').value='Synthetic category';inputs.find(i=>i.dataset.rankField==='source').value='Manual source';await f.form.dispatch('input');
  f.workbench.edit(original());f.workbench.edit(null);assert.equal(f.element('edit-title').value,'New local record');assert.equal(f.element('ranking-rows').children.length,1);
  await f.element('ranking-rows').querySelector('button').dispatch('click');f.workbench.edit(original());f.workbench.edit(null);
  assert.equal(f.element('ranking-rows').children.length,0);await f.form.dispatch('submit');assert.equal(f.requests[0].action,'create');
});

test('catalog title and row selection keep the table open for metadata enrichment', async () => {
  const f = environment({ active: original() });
  const b = { ...original(), id: 'paper-b', title: 'Second paper', pdf: false };
  f.state.items.push(b); f.workbench.setTable(true);
  const row = f.element('catalog-table').querySelectorAll('tr').find(n => n.dataset.paperId === b.id);
  // 单击题名只选择，阅读由独立操作触发。
  await row.querySelector('button').dispatch('click');
  assert.deepEqual(f.opens, []); assert.deepEqual(f.selections, ['paper-b']);assert.equal(f.workbench.isTable(),true);
  // The edit action still selects in place without opening the reader.
  f.opens.length = 0;
  await f.element('catalog-edit').dispatch('click');
  assert.deepEqual(f.opens, [], 'Edit selects without leaving the table'); assert.deepEqual(f.selections, ['paper-b']);
});

test('double-clicking a title opens its paper after selection rebuilds the table', async () => {
  const f = environment({ active: original() });
  const paper = { ...original(), id: 'paper-b', title: 'Second synthetic paper' };
  f.state.items.push(paper);
  f.workbench.setTable(true);
  const title = () => f.element('catalog-table').querySelectorAll('tr')
    .find(row => row.dataset.paperId === paper.id).querySelector('button');
  const firstTitle = title();
  await firstTitle.dispatch('click', { detail: 1 });
  assert.deepEqual(f.selections, [paper.id]);
  assert.equal(f.workbench.isTable(), true);
  assert.deepEqual(f.opens, []);

  f.workbench.render();
  assert.notEqual(title(), firstTitle);
  await title().dispatch('click', { detail: 2 });
  assert.deepEqual(f.opens, [paper.id]);
  assert.deepEqual(f.selections, [paper.id]);
  assert.equal(f.workbench.isTable(), false);
});

test('a double-click sequence cannot open a different title or a trashed paper', async () => {
  const f = environment({ active: original() });
  const paper = { ...original(), id: 'paper-b' }, trashed = { ...original(), id: 'paper-c', archived: true };
  f.state.items.push(paper, trashed);
  f.workbench.setTable(true);
  const clickTitle = (id, detail) => f.element('catalog-table').querySelectorAll('tr')
    .find(row => row.dataset.paperId === id).querySelector('button').dispatch('click', { detail });
  await clickTitle('paper-a', 1);
  await clickTitle(paper.id, 2);
  await clickTitle(trashed.id, 1);
  await clickTitle(trashed.id, 2);
  assert.deepEqual(f.opens, []);
  assert.equal(f.workbench.isTable(), true);
});

test('the citation heading starts at descending and resets pagination', async () => {
  const f=environment({active:original()});
  f.state.sort='title';f.state.order='asc';f.state.offset=80;
  f.workbench.setTable(true);
  const heading=()=>f.element('catalog-table').querySelectorAll('th')[8];
  await heading().querySelector('button').dispatch('click');
  assert.deepEqual([f.loads[0].sort,f.loads[0].order,f.loads[0].offset],['citations','desc',0]);
  f.workbench.render();
  assert.equal(heading().getAttribute('aria-sort'),'descending');
  await heading().querySelector('button').dispatch('click');
  assert.equal(f.loads[1].order,'asc');
});

test('publication, receipt and acceptance dates have separate cells and sort controls', async () => {
  const paper = { ...original(), publication_dates: { online: '2026-09', accepted: '2026-08-02' } };
  const f = environment({ active: paper });
  f.workbench.setTable(true);
  const table = f.element('catalog-table');
  const heading = index => table.querySelectorAll('th')[index];
  assert.deepEqual(table.querySelectorAll('td').slice(10, 13).map(cell => cell.querySelector('span').textContent),
    ['2026-09', '—', '2026-08-02']);
  const sort = f.element('catalog-sort');
  for (const [index, key, label] of [[10, 'published', '发表日期'], [11, 'received', '收稿日期'], [12, 'accepted', '接收日期']]) {
    assert.equal(heading(index).querySelector('button').textContent, label);
    assert.ok(sort.options.some(option => option.value === key));
    f.state.offset = 80;
    await heading(index).querySelector('button').dispatch('click');
    assert.deepEqual([f.state.sort, f.state.order, f.state.offset], [key, 'desc', 0]);
    f.workbench.render();
    assert.equal(heading(index).getAttribute('aria-sort'), 'descending');
    await heading(index).querySelector('button').dispatch('click');
    assert.equal(f.state.order, 'asc');
    f.workbench.render();
  }
  sort.value = 'received';
  await sort.dispatch('change');
  assert.deepEqual([f.state.sort, f.state.order], ['received', 'desc']);
  assert.equal(f.loads.length, 7);
});

test('metadata enrichment reports a verified zero without saving the draft', async () => {
  const paper=original();
  const f=environment({active:paper,respond:()=>({item:paper,citation_snapshot:{status:'found',count:0,source:'OpenAlex'}})});
  await f.element('metadata-enrich').dispatch('click');
  assert.deepEqual(f.requests,[{action:'metadata_lookup',id:paper.id}]);
  assert.match(f.toasts[0][0],/引用量 0（OpenAlex）/);
});

test('successful citation lookups from metadata enrichment schedule a catalog refresh', async () => {
  const start=appSource.indexOf('async function api('), end=appSource.indexOf('function errorAt(',start);
  let refreshes=0;
  let result={citation_snapshot:{status:'found',count:0}};
  const context={fetch:async()=>({ok:true,json:async()=>({ok:true,result})}),refreshCitationCatalog:()=>refreshes++};
  vm.runInNewContext(appSource.slice(start,end),context);
  await context.api('metadata_lookup',{id:'paper-a'});
  result={citation_snapshot:{status:'not_found'}};
  await context.api('metadata_lookup',{id:'paper-b'});
  assert.equal(refreshes,1);
});

test('selected paper exposes tag management and renders a separate full-width tag row', async () => {
  const item=original(), edits=[], options=[];
  let f;
  f=environment({active:item,panelHost:{organization:()=>({
    edit:value=>edits.push(value.id),
    actions:(value,mode)=>{options.push(mode);const actions=f.element('synthetic-tag-actions');actions.append(f.element('synthetic-tag'));return actions;},
  })}});
  f.workbench.setTable(true);
  const rows=f.element('catalog-table').querySelectorAll('tr');
  assert.equal(rows.at(-1).children[0].colSpan,rows.at(-2).children.length);
  assert.match(rows.at(-1).className,/catalog-tags-row selected/);
  assert.deepEqual(options,[undefined]);
  await f.element('catalog-manage-tags').dispatch('click');
  assert.deepEqual(edits,[item.id]);
});

test('an unpublished manuscript can fill a missing year without entering publication dates', async () => {
  const item={...original(),type:'manuscript',issued:{},publication_dates:{}};
  const f=environment({active:item});
  f.workbench.setTable(true);
  const row=f.element('catalog-table').querySelectorAll('tr').find(n=>n.dataset.paperId===item.id);
  await row.children[3].querySelector('button').dispatch('click');
  assert.equal(f.element('edit-type').value,'manuscript');
  f.element('edit-year').value='2026';
  await f.form.dispatch('submit');
  assert.deepEqual(f.requests.at(-1).metadata.issued,{'date-parts':[[2026]]});
  assert.deepEqual(f.requests.at(-1).metadata.publication_dates,{});
});

test('source markers and manual classification use bibliographic fields, and split mixed author separators', async () => {
  const paper={...original(),DOI:'',URL:'https://example.org/manual.pdf'};
  const f=environment({active:paper});
  f.workbench.setTable(true);
  const buttons=()=>f.element('catalog-table').querySelectorAll('button');
  const openDoi=()=>buttons().find(button=>button.textContent==='输入 DOI 或预印本链接');
  assert.equal(f.element('catalog-table').querySelector('a').href,paper.URL);
  await openDoi().dispatch('click');
  const marks=()=>f.element('catalog-doi-dialog').querySelectorAll('button');
  await marks().find(button=>button.textContent==='标记无 DOI').dispatch('click');
  assert.equal(f.requests.at(-1).metadata.doi_status,'not-applicable');
  assert.ok(buttons().some(button=>button.textContent==='无 DOI'));
  await f.workbench.edit(paper);
  f.element('edit-type').value='manual';
  f.element('edit-authors').value='Example, Alice; 北京市规划院；李明\nWriter, Bob;';
  await f.form.dispatch('submit');
  const saved=f.requests.at(-1).metadata;
  assert.equal(saved.type,'report');
  assert.equal(saved.genre,'Manual');
  assert.deepEqual(saved.author.map(({family,given,literal})=>family?[family,given]:literal),
    [['Example','Alice'],'北京市规划院','李明',['Writer','Bob']]);
});

test('file format and citation type have independent columns and only the selected record starts a DOI lookup', async () => {
  const paper={...original(),type:'paper-conference',DOI:'',pdf:true};
  const dataset={id:'ds-synthetic',title:'Synthetic data',resource_kind:'dataset',storage_formats:['csv','jsonl']};
  const webpage={id:'web-synthetic',title:'Synthetic news page',type:'webpage',pdf:false,web_clips:[{id:'wc-synthetic',files:{markdown:'content.md',html:'snapshot.html'}}]};
  const f=environment({active:paper,panelHost:{enableAutomaticDoi:()=>true},respond:async action=>{
    assert.equal(action,'catalog_doi_lookup');return {status:'not-found'};
  }});
  f.state.items.push(dataset,webpage);f.workbench.setTable(true);
  await flush();
  const grid=f.element('catalog-table');
  assert.deepEqual(grid.querySelectorAll('th').slice(-2).map(n=>n.textContent),['文献类型','文件格式']);
  const rows=grid.querySelectorAll('tr').slice(1);
  assert.deepEqual(rows[0].children.slice(-2).map(n=>n.children[0].textContent),['会议论文','PDF']);
  assert.deepEqual(rows[1].children.slice(-2).map(n=>n.children[0].textContent),['数据集','CSV / JSONL']);
  assert.deepEqual(rows[2].children.slice(-2).map(n=>n.children[0].textContent),['网页','网页快照']);
  assert.deepEqual(f.requests,[{action:'catalog_doi_lookup',id:paper.id,manual:false}]);
});

test('manual DOI entry targets its row, shows an author mismatch, and updates the row on retry', async () => {
  const selected=original(),paper={...original(),id:'paper-b',title:'Synthetic second paper',type:'article'};
  const f=environment({active:selected,respond:(action,input)=>{
    assert.equal(action,'catalog_doi_lookup');
    assert.equal(input.id,paper.id);
    if(input.identifier==='10.1234/wrong')return {status:'mismatch',titleMatches:true,authorsMatch:false,registered:{title:paper.title,author:[{given:'Other',family:'Author'}]}};
    return {status:'saved',DOI:'10.1234/right'};
  }});
  f.state.items.push(paper);f.workbench.setTable(true);
  const row=()=>f.element('catalog-table').querySelectorAll('tr').find(n=>n.dataset.paperId===paper.id);
  await row().querySelectorAll('button').find(n=>n.textContent==='输入 DOI 或预印本链接').dispatch('click');
  const dialog=f.element('catalog-doi-dialog'),input=f.element('catalog-doi-input'),status=f.element('catalog-doi-status');
  assert.equal(dialog.open,true);
  input.value='10.1234/wrong';await dialog.querySelector('form').dispatch('submit');
  assert.match(status.textContent,/登记作者与库内资料不一致/);
  assert.match(status.textContent,/Other Author/);
  assert.equal(input.value,'10.1234/wrong');assert.equal(paper.DOI,undefined);assert.equal(dialog.open,true);
  input.value='https://doi.org/10.1234/right';await dialog.querySelector('form').dispatch('submit');
  assert.equal(dialog.open,false);assert.equal(paper.DOI,'10.1234/right');assert.equal(selected.DOI,undefined);
  assert.equal(row().children[7].children[0].textContent,'10.1234/right');assert.equal(f.loads.length,1);
});

test('arXiv entry keeps editor drafts, suppresses double submit and preserves input after an offline failure',async()=>{
  const pending=deferred(),paper={...original(),type:'article'},selected={...original(),id:'paper-b'};
  let attempt=0;
  const f=environment({active:paper,respond:async(action,input)=>{
    assert.equal(action,'catalog_doi_lookup');assert.equal(input.identifier,'https://arxiv.org/pdf/2601.01234v2.pdf');
    if(++attempt===1)return pending.promise;
    return {status:'saved',arxiv:'2601.01234v2',metadata:{archive:'arXiv',archive_location:'2601.01234v2',URL:'https://arxiv.org/abs/2601.01234v2'}};
  }});
  f.workbench.edit(paper);f.element('edit-title').value='Unsaved manual draft';
  f.workbench.setTable(true);
  const enter=()=>f.element('catalog-table').querySelectorAll('button').find(n=>n.textContent==='输入 DOI 或预印本链接');
  await enter().dispatch('click');
  const dialog=f.element('catalog-doi-dialog'),input=f.element('catalog-doi-input'),form=dialog.querySelector('form');
  input.value='https://arxiv.org/pdf/2601.01234v2.pdf';
  const saving=form.dispatch('submit');await form.dispatch('submit');assert.equal(attempt,1);assert.equal(input.disabled,true);
  let prevented=false;await dialog.dispatch('cancel',{preventDefault(){prevented=true;}});assert.equal(prevented,true);
  pending.reject(Error('Network offline'));await saving;
  assert.equal(dialog.open,true);assert.equal(input.disabled,false);assert.match(f.element('catalog-doi-status').textContent,/offline/);
  assert.equal(input.value,'https://arxiv.org/pdf/2601.01234v2.pdf');assert.equal(paper.DOI,undefined);
  // Selection changes during the dialog do not redirect the row's pending save.
  f.state.active=selected;await form.dispatch('submit');
  assert.equal(dialog.open,false);assert.equal(paper.archive_location,'2601.01234v2');assert.equal(paper.DOI,undefined);assert.equal(selected.archive_location,undefined);
  assert.equal(f.element('edit-title').value,'Unsaved manual draft');
  assert.ok(f.element('catalog-table').querySelectorAll('span').some(n=>n.textContent==='arXiv: 2601.01234v2'));
  await enter().dispatch('click');assert.equal(input.value,'');assert.equal(f.element('catalog-doi-status').textContent.includes('offline'),false);
  await dialog.querySelector('button').dispatch('click');assert.equal(dialog.open,false);assert.equal(attempt,2);
});

test('arXiv UI distinguishes unversioned inputs from resolved versions and keeps prior source records',async()=>{
  for(const explicit of [false,true]){
    const originalSource={input:'Prior source',requested_id:'2601.01234',requested_version:null,resolved_id:'2601.01234v1'};
    const paper={...original(),archive:'arXiv',archive_location:'2601.01234',URL:'https://arxiv.org/abs/2601.01234',arxiv_sources:[originalSource]};
    const requested=explicit?'2601.01234v2':'2601.01234';
    const source={input:`https://arxiv.org/pdf/${requested}.pdf`,requested_id:requested,requested_version:explicit?'v2':null,resolved_id:'2601.01234v2'};
    const f=environment({active:paper,respond:async()=>({status:'saved',arxiv:requested,resolved_arxiv:'2601.01234v2',...(explicit?{preserved_arxiv:'2601.01234'}:{}),source,metadata:{arxiv_sources:[originalSource,source]}})});
    f.workbench.edit(paper);f.element('edit-title').value='Retained editor draft';f.workbench.setTable(true);
    await f.element('catalog-table').querySelectorAll('button').find(n=>n.textContent==='输入 DOI 或预印本链接').dispatch('click');
    f.element('catalog-doi-input').value=source.input;
    await f.element('catalog-doi-dialog').querySelector('form').dispatch('submit');
    assert.equal(paper.archive_location,'2601.01234');assert.equal(paper.URL,'https://arxiv.org/abs/2601.01234');
    assert.equal(paper.arxiv_sources.length,2);assert.deepEqual(paper.arxiv_sources[0],originalSource);
    assert.equal(f.element('edit-title').value,'Retained editor draft');
    const spans=f.element('catalog-table').querySelectorAll('span'),label=spans.find(n=>n.textContent==='arXiv: 2601.01234');
    assert.match(label.title,/本次解析：2601.01234v2/);
    if(explicit){
      assert.ok(spans.some(n=>n.textContent==='核对来源：2601.01234v2'));
      assert.match(f.toasts[0][0],/原有标识 2601.01234 保持不变/);
    }else{
      assert.match(label.title,/指定版本：未指定/);assert.match(f.toasts[0][0],/未指定版本；本次解析 2601.01234v2/);
      assert.ok(!spans.some(n=>n.textContent==='arXiv: 2601.01234v2'));
    }
  }
});

test('a dataset title still routes to the dataset view instead of the reader', async () => {
  const f = environment({ active: original() });
  const dataset = { id: 'dataset_synthetic', title: 'Synthetic dataset', resource_kind: 'dataset', citekey: 'syntheticData' };
  f.state.items.push(dataset); f.workbench.setTable(true);
  const row = f.element('catalog-table').querySelectorAll('tr').find(n => n.dataset.paperId === dataset.id);
  await row.querySelector('button').dispatch('click');
  assert.deepEqual(f.opens, [], 'Datasets never open the PDF reader');
  assert.deepEqual(f.selections, ['dataset_synthetic'], 'Dataset titles keep their own selection route');
});

test('slides rows open through their own route and offer no paper or archive actions', async () => {
  const f = environment({ active: original() });
  const slide = { id: 'pd-' + 'a'.repeat(32), title: 'Synthetic talk', resource_kind: 'slides', slide_count: 2 };
  f.state.items.push(slide); f.workbench.setTable(true);
  const row = f.element('catalog-table').querySelectorAll('tr').find(n => n.dataset.paperId === slide.id);
  assert.deepEqual(row.querySelectorAll('button').map(button => button.textContent), ['Synthetic talk']);
  await row.querySelector('button').dispatch('click');
  assert.deepEqual(f.opens, []); assert.deepEqual(f.selections, [slide.id]);
  f.state.catalogSlideId = slide.id; f.state.catalogSlideTitle = slide.title; f.workbench.header();
  assert.equal(f.element('metadata-open').disabled, true);
  assert.equal(f.element('toolbar-paper').textContent, slide.title);
});

test('a selected slide does not block archiving another paper row', async () => {
  const f = environment({ active: original() });
  f.state.catalogSlideId = 'pd-' + 'a'.repeat(32); f.workbench.setTable(true);
  const row = f.element('catalog-table').querySelectorAll('tr').find(n => n.dataset.paperId === 'paper-a');
  await row.querySelector('button').dispatch('click');f.state.catalogSlideId=null;await f.element('catalog-archive').dispatch('click');
  assert.deepEqual(f.requests, [{ action: 'archive', id: 'paper-a' }]);
  f.requests.length = 0;f.state.catalogSlideId='pd-'+ 'a'.repeat(32);
  await f.element('catalog-archive').dispatch('click');
  assert.deepEqual(f.requests, [], 'the toolbar cannot archive a stale paper selection');
});

test('editing a JCR year does not carry forward the previous ranking verification date', async () => {
  const paper = original(); const f = environment({ active: paper });
  f.workbench.edit(paper);
  const year = f.element('ranking-rows').querySelectorAll('[data-rank-field]').find(input => input.dataset.rankField === 'year');
  year.value = '2026'; await f.form.dispatch('submit');
  const ranking = f.requests.find(r => r.action === 'update').metadata.journal_rankings[0];
  assert.equal(ranking.year, 2026);
  assert.ok(!ranking.verified_at, 'A changed report is not verified by the previous report date');
});

test('scope, table sorting and restore preserve query and only request metadata operations', async () => {
  const archived = { ...original(), archived: true };
  const f = environment({ active: archived }); f.state.query = 'Synthetic'; f.state.offset = 80;
  f.element('catalog-scope').value = 'archived'; await f.element('catalog-scope').dispatch('change');
  assert.equal(f.state.archived, true); assert.equal(f.state.offset, 0); assert.equal(f.state.query, 'Synthetic');
  f.element('catalog-sort').value = 'title'; await f.element('catalog-sort').dispatch('change');
  assert.equal(f.state.sort, 'title'); assert.equal(f.state.query, 'Synthetic');
  f.workbench.setTable(true); assert.equal(f.element('metadata-open').disabled, true);
  const restore = f.element('catalog-archive');
  await restore.dispatch('click');
  assert.deepEqual(f.requests, [{ action: 'restore', id: archived.id }]);
  assert.deepEqual(f.changes.at(-1), [null, archived.id]);
  assert.equal(f.loads.length, 3);
});

test('failed archive preserves selection and displays the server error', async () => {
  const paper = original(); const f = environment({ active: paper, respond: () => { throw new Error('Synthetic archive failure'); } });
  await f.element('catalog-archive').dispatch('click');
  assert.equal(f.state.active.id, paper.id); assert.equal(f.changes.length, 0); assert.equal(f.loads.length, 0);
  assert.match(f.toasts.at(-1)[0], /Synthetic archive failure/);
});

test('table selection cannot publish the previous reader chat draft under the selected catalogue paper', () => {
  // Run the actual bridge function with a selected metadata row while the prior
  // reader still owns its private draft. The table has not opened the new paper.
  const start = appSource.indexOf('function publishReaderState(');
  const end = appSource.indexOf('async function restoreReaderState()', start);
  assert.ok(start >= 0 && end > start);
  const messages = [];
  const context = { initializedReader:false,workspaceSnapshot:()=>({section:'paper',current:null,table:false}),inkQueue:null,handwritingUI:null,linkedHandwritingUI:null,pdfReader:null,inkSaveIdentity:null,inkSaveUncertain:false,inkDraftUpdatedAt:0,pendingInkHandoff:null,persistence:null,readerStateReady:false,readingPanels:null, restoringReader: false, readerPaperId: 'reader-paper-a', state: { active: { id: 'selected-paper-b' }, page: 3, tab: 'conversation' },
    workbenchUI: { isTable: () => true }, paperChatUI: { draft: () => 'Private draft for previous paper A', context: () => ({ annotationRefs: [{ id: 'note-from-A' }] }) },
    window: { parent: { postMessage: message => messages.push(message) }, location: { origin: 'http://localhost:43121' } },
    $: () => ({ open: false }), Blob,
  };
  vm.runInNewContext(appSource.slice(start, end) + '\npublishReaderState();', context);
  assert.equal(messages.length, 0, 'Metadata-only selection must not relabel reader state');
  context.workbenchUI.isTable = () => false;
  vm.runInNewContext(appSource.slice(start, end) + '\npublishReaderState();', context);
  assert.equal(messages.length, 0, 'Hiding the table is not proof the new reader has initialized');
  context.readerPaperId = 'selected-paper-b';
  context.paperChatUI = { draft: () => 'Paper B draft', context: () => ({ annotationRefs: [] }) };
  vm.runInNewContext(appSource.slice(start, end) + '\npublishReaderState();', context);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].snapshot.paperId, 'selected-paper-b');
  assert.equal(messages[0].snapshot.chatDraft, 'Paper B draft');
});

test('author names retain full supplied names and flag filename-only surnames without guessing', () => {
  const context={window:{}};vm.runInNewContext(source,context);const names=context.window.PaperWorkbench;
  assert.equal(names.authorName({family:'王',given:'小明'}),'王小明');
  assert.equal(names.authorName({family:'欧阳',given:'明'}),'欧阳明');
  assert.equal(names.authorName({family:'Liu',given:'Rui'}),'Rui Liu');
  assert.equal(names.authorName({literal:'中国科学院',family:'Ignored'}),'中国科学院');
  assert.equal(names.authorName({family:'Beethoven',given:'Ludwig','non-dropping-particle':'van'}),'Ludwig van Beethoven');
  const item={author:[{family:'Liu'}],parse:{field_sources:{author:'synced-filename'}}};
  assert.equal(names.authorName(item.author[0]),'Liu');assert.equal(names.incompleteAuthor(item),true);
  assert.equal(names.incompleteAuthor({...item,author:[{family:'Liu',given:'Rui'}]}),false);
  assert.equal(names.incompleteAuthor({...item,parse:{}}),false);
});

test('plain catalog cells and keyboard select the row before metadata enrichment',async()=>{
 const a=original(),b={...original(),id:'paper-b',title:'Another synthetic paper'};
 const f=environment({active:a});f.state.items=[a,b];f.workbench.setTable(true);
 const row=f.element('catalog-table').querySelectorAll('tr').find(node=>node.dataset.paperId==='paper-b');
 await row.dispatch('click',{target:row.children[2]});
 assert.equal(f.state.active.id,b.id);assert.equal(f.element('metadata-enrich').disabled,false);assert.deepEqual(f.opens,[]);
 await row.dispatch('keydown',{target:row,key:'Enter'});assert.deepEqual(f.opens,[b.id]);assert.equal(f.workbench.isTable(),false);
 f.workbench.setTable(true);f.opens.length=0;
 const spaceRow=f.element('catalog-table').querySelectorAll('tr').find(node=>node.dataset.paperId==='paper-b');
 await spaceRow.dispatch('keydown',{target:spaceRow,key:' '});assert.equal(f.selections.at(-1),b.id);assert.deepEqual(f.opens,[]);assert.equal(f.workbench.isTable(),true);
});

test('metadata lookup adopts the complete author list in the review draft without another button',async()=>{
 const paper=original(),authors=[{given:'Alice',family:'Example'},{given:'Bob',family:'Writer',affiliation:[{name:'Synthetic Institute'}]}];
 const f=environment({active:paper,respond:action=>action==='metadata_lookup'?{item:paper,author_candidates:authors}:null});
 await f.element('metadata-enrich').dispatch('click');
 assert.equal(f.element('edit-authors').value,'Example, Alice\nWriter, Bob');assert.match(f.element('edit-affiliations').value,/2 \| Synthetic Institute/);assert.equal(f.requests.some(r=>r.action==='update'),false);
});

test('shared folder action follows selection, refuses missing files and never accepts a browser path',async()=>{
  const first={...original(),pdf:true};const second={...first,id:'paper-b'};const f=environment({active:first});f.state.items.push(second);f.workbench.setTable(true);
  const headers=f.element('catalog-table').querySelectorAll('th');
  assert.equal(headers.length,15);
  assert.equal(headers[7].textContent,'DOI / 预印本 / 来源');
  assert.equal(headers[8].querySelector('button').textContent,'引用量');
  assert.equal(headers[9].textContent,'单位');
  await f.element('catalog-reveal').dispatch('click');assert.deepEqual(f.requests,[{action:'paper_reveal',id:first.id}]);
  const row=f.element('catalog-table').querySelectorAll('tr').find(n=>n.dataset.paperId===second.id);await row.querySelector('button').dispatch('click');
  await f.element('catalog-reveal').dispatch('click');assert.equal(f.requests.at(-1).id,second.id);
  second.pdf=false;f.workbench.header();assert.equal(f.element('catalog-reveal').disabled,true);assert.equal(f.element('paper-reveal').disabled,true);
  await f.element('catalog-reveal').dispatch('click');assert.equal(f.requests.length,2);
  f.state.items=[];f.workbench.render();assert.equal(f.element('catalog-edit').disabled,true);await f.element('catalog-archive').dispatch('click');assert.equal(f.requests.length,2);
});
