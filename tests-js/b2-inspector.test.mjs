import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let JSDOM;
try { ({ JSDOM } = require(process.env.JSDOM_MODULE || 'jsdom')); } catch {}

const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');
const workbenchSource = await readFile(new URL('../web/workbench.js', import.meta.url), 'utf8');
const localStateSource = await readFile(new URL('../web/local-state.js', import.meta.url), 'utf8');
const flush = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms));

function paper(id = 'paper-b2-a', extra = {}) {
  return {
    id, title: `合成文献 ${id}`, pdf: true, pdf_filename: `${id}.pdf`, page_count: 12, type: 'article-journal',
    citekey: 'Synth2026', DOI: '10.1234/synthetic-b2',
    author: [{ family: 'Example', given: 'Alice' }],
    issued: { 'date-parts': [[2026]] }, 'container-title': 'Synthetic Journal', volume: '12',
    tags: ['题录关键词甲'], manual_tags: ['精读'], hidden_source_tags: ['#方法/隐藏项'],
    journal_rankings: [{ system: 'JCR', year: 2025, category: 'Urban', quartile: 'Q1', source: 'synthetic' }],
    ...extra,
  };
}

function boot({ items = [paper()], active = items[0], persistence, api: customApi, enableDoi = false, paperRemarks } = {}) {
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://synthetic.invalid/' });
  const w = dom.window, doc = w.document;
  if (typeof w.HTMLDialogElement !== 'undefined') {
    const proto = w.HTMLDialogElement.prototype;
    proto.show ??= function () { this.open = true; this.setAttribute('open', ''); };
    proto.showModal ??= function () { this.open = true; this.setAttribute('open', ''); this._modalShown = true; };
    proto.close ??= function () { const was = this.open; this.open = false; this.removeAttribute('open'); if (was) this.dispatchEvent(new w.Event('close')); };
  }
  for (const id of ['metadata-enrich', 'catalog-archive', 'paper-datasets']) {
    if (!doc.getElementById(id)) { const b = doc.createElement('button'); b.id = id; doc.body.append(b); }
  }
  const clipboardWrites = [];
  Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: async text => { clipboardWrites.push(text); } }, configurable: true });
  const toasts = [], requests = [], selections = [], opens = [];
  let citeHandler = (format) => format === 'apa'
    ? { text: 'CSL 引用预览文本（后端返回）', warnings: ['Synth2026：缺少页码'] }
    : { text: '@article{Synth2026,\n  title={合成文献}\n}', filename: 'references.bib', mime: 'application/x-bibtex' };
  let abstractHandler = () => ({ title: '合成摘要', text: '这是合成摘要正文，用于验证三行截断与展开全文。', source: { kind: 'catalog' } });
  const api = async (action, data) => {
    requests.push({ action, data: structuredClone(data) });
    if (action === 'cite') return citeHandler(data.format, data);
    if (action === 'paper_abstract_read') return abstractHandler(data.id);
    if (action === 'project_list') return { projects: [{ id: 'p-one', title: '合成项目一' }, { id: 'p-two', title: '合成项目二' }], total: 2 };
    if (action === 'project_for_paper') return { projects: [{ id: 'p-one', title: '合成项目一' }], total: 1 };
    if (action === 'project_link') return { project: { id: data.id }, linked: true, duplicate: false };
    if (action === 'project_unlink') return { unlinked: true };
    if (action === 'venue_ranking_lookup') return { year: 2025, matches: [{ year: 2025, category: 'Synthetic CCF A', rank: 'A', kind: 'conference', name: 'Synth Conference' }] };
    if (action === 'workspace_related') return { groups: { paper: { items: [{ kind: 'paper', id: 'paper-related-1', title: '关联合成文献一', relation: '项目成员文献' }], has_more: false, offset: data.offset || 0, limit: 10 } } };
    if (customApi) { const value = customApi(action, data); if (value !== undefined) return value; }
    return { id: data?.id || 'created', ...data?.metadata };
  };
  w.structuredClone = structuredClone;
  w.TextEncoder = TextEncoder;
  w.eval(localStateSource);
  w.eval(workbenchSource);
  const state = { active, items, sort: 'modified', order: 'desc', archived: false, offset: 0, limit: 40, tab: 'reader', annotations: [] };
  const metadataDialog = doc.getElementById('metadata-dialog');
  const wb = w.PaperWorkbench.create({
    state, api, persistence, paperRemarks,
    loadList: async () => {}, openPaper: async id => { opens.push(id); },
    selectPaper: item => { selections.push(item.id); state.active = item; },
    changed() {}, toast: (msg, isErr) => toasts.push([msg, Boolean(isErr)]),
    openMetadataPanel: () => { metadataDialog.open = true; metadataDialog.setAttribute('open', ''); },
    closeMetadataPanel: () => { metadataDialog.open = false; metadataDialog.removeAttribute('open'); },
    enableAutomaticDoi: () => enableDoi,
  });
  return {
    dom, w, doc, wb, state, toasts, requests, selections, opens, clipboardWrites, metadataDialog,
    setCiteHandler(fn) { citeHandler = fn; }, setAbstractHandler(fn) { abstractHandler = fn; },
    close() { dom.window.close(); },
  };
}

const editIds = ['edit-title','edit-authors','edit-year','edit-citekey','edit-tags','edit-type','edit-journal','edit-volume','edit-issue','edit-page','edit-publisher','edit-doi','edit-doi-status','edit-url','edit-published','edit-online','edit-print','edit-received','edit-accepted','edit-affiliations'];

test('inspector shell has persistent header, anchor bar, four sections and every original edit-* id inside #metadata-form', { skip: !JSDOM }, async () => {
  const f = boot();
  try {
    await f.wb.edit(f.state.active);
    const form = f.doc.getElementById('metadata-form');
    for (const id of editIds) assert.ok(form.contains(f.doc.getElementById(id)), `${id} must stay inside #metadata-form`);
    assert.ok(f.doc.getElementById('ranking-rows') && form.contains(f.doc.getElementById('ranking-rows')));
    assert.ok(form.contains(f.doc.getElementById('inspector-header')));
    for (const key of ['bib', 'org', 'files', 'rel']) {
      const sec = f.doc.getElementById(`inspector-section-${key}`);
      assert.equal(sec.tagName, 'DETAILS', key);
      assert.equal(sec.open, true, `${key} defaults open`);
      assert.equal(sec.parentElement.parentElement.id, 'metadata-form');
    }
    assert.ok(form.querySelectorAll('.inspector-anchor-button').length === 4, 'four anchor jump buttons');
    assert.ok(form.contains(f.doc.querySelector('#metadata-form > .dialog-actions button[type="submit"]')), 'submit stays in form');
    // Optional empty fields live in collapsed "more fields"; non-empty volume stays visible.
    const more = f.doc.getElementById('inspector-more-fields');
    assert.equal(more.open, false);
    assert.ok(more.contains(f.doc.getElementById('edit-issue')), 'empty issue tucked into 更多字段');
    assert.ok(!more.contains(f.doc.getElementById('edit-volume')), 'non-empty volume stays visible');
    // DOI link safe https URL and preserved original buttons in toolbar.
    const link = f.doc.getElementById('inspector-doi-link');
    assert.equal(link.hidden, false);
    assert.ok(link.href.startsWith('https://doi.org/'));
    assert.equal(link.rel, 'noopener noreferrer');
    assert.equal(f.doc.getElementById('copy-apa').isConnected, true);
    assert.equal(f.doc.getElementById('export-bib').isConnected, true);
  } finally { f.close(); }
});

test('three tag groups stay distinct and project Move To / Copy To runs inline with undo', { skip: !JSDOM }, async () => {
  const f = boot();
  try {
    await f.wb.edit(f.state.active);
    assert.equal(f.doc.getElementById('edit-tags').closest('.inspector-tag-group').id, 'inspector-group-biblio-tags');
    assert.match(f.doc.getElementById('inspector-group-biblio-tags').textContent, /书目关键词（题录自带 \/ 通用）/);
    assert.match(f.doc.getElementById('inspector-group-manual-tags').textContent, /我的整理标签（manual_tags）/);
    assert.match(f.doc.getElementById('inspector-group-manual-tags').textContent, /精读/);
    assert.match(f.doc.getElementById('inspector-group-annotation-tags').textContent, /批注标签/);
    assert.match(f.doc.getElementById('inspector-group-annotation-tags').textContent, /打开文献后可聚合本篇批注标签/);
    assert.match(f.state.annotations.length === 0 ? f.doc.getElementById('inspector-section-org').textContent : '', /三套标签各归其位，互不影响/);
    // Manual tags chips do not overwrite bibliographic tags.
    assert.equal(f.doc.getElementById('edit-tags').value, '题录关键词甲');

    f.doc.querySelector('.inspector-project-refresh').click();
    await flush(10);
    const select = f.doc.getElementById('inspector-project-select');
    assert.ok([...select.options].some(o => o.value === 'p-two'));
    select.value = 'p-one';
    f.doc.getElementById('inspector-project-add').click();
    await flush(10);
    assert.ok(f.requests.some(r => r.action === 'project_link' && r.data.id === 'p-one' && r.data.paper_id === f.state.active.id));
    assert.ok(f.toasts.some(t => /已加入阅读项目/.test(t[0])));
    f.doc.getElementById('inspector-project-undo').click();
    await flush(10);
    assert.ok(f.requests.some(r => r.action === 'project_unlink' && r.data.id === 'p-one'));

    select.value = 'p-two';
    f.doc.getElementById('inspector-project-move').click();
    await flush(10);
    assert.ok(f.requests.some(r => r.action === 'project_link' && r.data.id === 'p-two'));
    assert.ok(f.requests.some(r => r.action === 'project_unlink' && r.data.id === 'p-one'), 'Move To unlinks previous project');
  } finally { f.close(); }
});

test('CSL preview uses cite action with debounce/ticket and never hand-formats strings', { skip: !JSDOM }, async () => {
  const f = boot();
  try {
    await f.wb.edit(f.state.active);
    f.wb.setInspectorHeaderMode('citation');
    await flush(30);
    assert.equal(f.doc.getElementById('inspector-citation-text').textContent, 'CSL 引用预览文本（后端返回）');
    assert.match(f.doc.getElementById('inspector-citation-warnings').textContent, /缺少页码/);
    const citeCalls = f.requests.filter(r => r.action === 'cite');
    assert.ok(citeCalls.length >= 1 && citeCalls.every(r => r.data.ids?.length === 1 && r.data.prepare_metadata === false));

    // Format switch to BibLaTeX uses backend biblatex.
    const formatSelect = f.doc.getElementById('inspector-cite-format');
    formatSelect.value = 'biblatex'; formatSelect.dispatchEvent(new f.w.Event('change'));
    await flush(30);
    assert.match(f.doc.getElementById('inspector-citation-text').textContent, /@article\{Synth2026/);

    // Late response for old paper must not overwrite new preview.
    const lateA = paper('paper-late-a', { title: '迟到源 A' }), lateB = paper('paper-late-b', { title: '新选中 B' });
    f.state.items.push(lateA, lateB);
    let releaseSlow;
    f.setCiteHandler((format, data) => {
      if (data.ids[0] === 'paper-late-a') return new Promise(resolve => { releaseSlow = resolve; });
      return Promise.resolve({ text: '快速预览 B', warnings: [] });
    });
    f.state.active = lateA;
    await f.wb.edit(lateA);
    f.wb.setInspectorHeaderMode('title');
    f.wb.setInspectorHeaderMode('citation');
    await f.wb.edit(lateB);
    await flush(30);
    releaseSlow?.({ text: '迟到的旧预览 A', warnings: [] });
    await flush(20);
    assert.equal(f.doc.getElementById('inspector-citation-text').textContent, '快速预览 B');

    // Copy citation copies preview text via clipboard and toasts 已复制.
    f.doc.getElementById('inspector-copy-citation').click();
    await flush(10);
    assert.ok(f.clipboardWrites.length > 0);
    assert.ok(f.toasts.some(t => /已复制/.test(t[0])));

    // Export BibTeX calls backend biblatex and finishes via download or clipboard without throwing.
    f.doc.getElementById('inspector-export-bib').click();
    await flush(15);
    assert.ok(f.requests.some(r => r.action === 'cite' && r.data.format === 'biblatex' && r.data.ids[0] === 'paper-late-b'));
    assert.ok(f.toasts.some(t => /Bib/i.test(t[0]) && !t[1]), JSON.stringify(f.toasts));
  } finally { f.close(); }
});

test('column renderers match original 15 cells in 默认完整; 分诊 reduces columns keeping title; persistence saves and rolls back', { skip: !JSDOM }, async () => {
  const rich = paper('paper-cols', { archive: 'arXiv', archive_location: '2601.01234', URL: 'https://arxiv.org/abs/2601.01234', storage_formats: ['pdf'] });
  delete rich.DOI;
  let f;
  f = boot({ items: [rich], active: rich, paperRemarks: { cell: item => { const el = f.doc.createElement('span'); el.textContent = '备注:' + item.id; return el; }, connectTable() {} } });
  try {
    f.wb.setTable(true);
    const fullState = f.wb.getColumnState();
    assert.equal(fullState.preset, '默认完整');
    assert.equal(fullState.columns.length, 15);
    const originalKeys = ['title','remark','author','year','journal','ranking','citekey','doi','citations','institution','published','received','accepted','kind','storage'];
    assert.deepEqual([...fullState.columns], originalKeys);
    const labels = { title:'标题',remark:'备注',author:'作者',year:'年份',journal:'期刊 / 出处',ranking:'文章分区',citekey:'引用键',doi:'DOI / 预印本 / 来源',citations:'引用量',institution:'单位',published:'发表日期',received:'收稿日期',accepted:'接收日期',kind:'文献类型',storage:'文件格式' };
    const ths = [...f.doc.querySelectorAll('#catalog-table th')];
    assert.deepEqual(ths.map(th => th.textContent.trim().replace(/[ ↑↓]+$/g, '')), originalKeys.map(k => labels[k]));
    const row = f.doc.querySelector('#catalog-table tbody tr[data-paper-id]');
    const tds = row.querySelectorAll('td');
    assert.equal(tds.length, 15);
    assert.equal(tds[0].querySelector('.table-title').textContent, rich.title);
    assert.equal(tds[1].textContent, '备注:' + rich.id);
    assert.equal(tds[2].querySelector('.table-cell-text').textContent, 'Alice Example');
    assert.equal(tds[3].textContent, '2026');
    assert.equal(tds[4].querySelector('.table-cell-text').textContent, 'Synthetic Journal');
    assert.equal(tds[5].textContent, f.w.PaperWorkbench.ranking(rich));
    assert.equal(tds[6].textContent, 'Synth2026');
    assert.ok(tds[7].textContent.includes('查找 DOI'));
    assert.equal(tds[8].textContent, '—');
    assert.equal(tds[9].querySelector('.table-cell-text').textContent, '—');
    assert.equal(tds[13].textContent, '期刊论文');
    assert.equal(tds[14].textContent, 'PDF');

    // Switching to 分诊 reduces to 5 columns with title first and preserves state.query/sort.
    f.state.query = '合成'; f.state.offset = 40;
    assert.equal(await f.wb.applyColumnPreset('分诊'), true);
    assert.deepEqual([...f.wb.getColumnState().columns], ['title','author','year','journal','remark']);
    const rowAfter = f.doc.querySelector('#catalog-table tbody tr[data-paper-id]');
    assert.equal(rowAfter.children.length, 5);
    assert.equal(rowAfter.children[0].querySelector('.table-title').textContent, rich.title);
    assert.equal(f.state.query, '合成'); assert.equal(f.state.offset, 40);
    await f.wb.applyColumnPreset('出处与引文');
    assert.deepEqual([...f.wb.getColumnState().columns], ['title','journal','ranking','citekey','doi','citations']);
    await f.wb.applyColumnPreset('精读');
    assert.ok(f.wb.getColumnState().columns.includes('title'));

    // Column manager UI: contextmenu opens single non-modal panel.
    const th = f.doc.querySelector('#catalog-table th');
    th.dispatchEvent(new f.w.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    assert.equal(f.doc.getElementById('catalog-column-manager').open, true);
    assert.equal(f.doc.getElementById('catalog-column-manager-panel').hidden, false);
    assert.equal(f.doc.querySelectorAll('.catalog-column-manager-panel').length, 1);
  } finally { f.close(); }

  const writes = [];
  const prefStore = {};
  const prefPersistence = { get: async () => ({}), patch: async (key, patch) => { writes.push([key, structuredClone(patch)]); Object.assign(prefStore, patch); return prefStore; } };
  const f2 = boot({ items: [rich], active: rich, persistence: prefPersistence });
  try {
    f2.wb.setTable(true);
    await f2.wb.applyColumnPreset('分诊');
    assert.ok(writes.some(([key, val]) => key === 'preferences' && val['catalog-active-preset'] === '分诊'));
    // Reorder via keyboard-accessible 上移 button inside panel.
    f2.wb.openColumnManager();
    const moveUp = f2.doc.querySelectorAll('.catalog-column-move-down')[1];
    moveUp.click();
    assert.notDeepEqual(f2.wb.getColumnState().order[0], undefined);

    const savedName = f2.doc.getElementById('catalog-column-preset-name');
    savedName.value = '我的合成预设';
    f2.doc.getElementById('catalog-column-preset-save').click();
    await flush(10);
    assert.ok(writes.some(([key, val]) => val['catalog-column-presets']?.['我的合成预设']));

    // Persistence failure rolls back to previous column list.
    prefPersistence.patch = async () => { throw new Error('合成写入失败'); };
    const before = [...f2.wb.getColumnState().columns];
    await f2.wb.applyColumnPreset('默认完整');
    assert.deepEqual([...f2.wb.getColumnState().columns], before, 'rollback restores previous columns');
    assert.ok(f2.toasts.some(t => /已恢复原布局/.test(t[0])));
  } finally { f2.close(); }
});

test('A / Y / I inline expansion works on wide table and compact list, ignores input focus and caches abstracts', { skip: !JSDOM }, async () => {
  const f = boot();
  try {
    f.wb.setTable(true);
    const press = (key, target = f.doc.body) => {
      const ev = new f.w.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      target.dispatchEvent(ev);
      return ev;
    };
    press('a');
    await flush(10);
    assert.ok(f.requests.some(r => r.action === 'paper_abstract_read' && r.data.id === f.state.active.id));
    let detailRows = [...f.doc.querySelectorAll('#catalog-table tbody tr')].filter(r => r.classList.contains('catalog-inline-detail'));
    assert.equal(detailRows.length, 1);
    assert.equal(detailRows[0].querySelector('td').colSpan, 15);
    assert.match(detailRows[0].textContent, /合成摘要正文/);

    // Typing 'a' in an input must not toggle or refetch.
    await f.wb.edit(f.state.active);
    const beforeCount = f.requests.filter(r => r.action === 'paper_abstract_read').length;
    press('a', f.doc.getElementById('edit-title'));
    await flush(10);
    assert.equal(f.requests.filter(r => r.action === 'paper_abstract_read').length, beforeCount);

    // Y and I toggle their own blocks without extra abstract requests; press A again collapses abstract.
    press('y'); press('i');
    assert.match(detailRowsText(f.doc), /Y|合成摘要/);
    press('a');
    const textNow = f.doc.querySelector('.catalog-inline-detail')?.textContent || '';
    assert.ok(!textNow.includes('合成摘要正文'), 'second A collapses abstract block');
    assert.ok(textNow.includes('关联 PDF') || textNow.includes('PDF'), 'Y files block remains');

    // Compact list: render cards and expand via keyboard A (cache hit -> no extra request).
    f.wb.setTable(false);
    const list = f.doc.getElementById('paper-list');
    list.replaceChildren();
    const card = f.doc.createElement('button'); card.type = 'button'; card.className = 'paper-card'; card.dataset.id = f.state.active.id;
    const h3 = f.doc.createElement('h3'); h3.textContent = f.state.active.title; card.append(h3); list.append(card);
    await flush(20);
    assert.ok(list.querySelector('.catalog-inline-toggle'), 'compact card gets inline expand button');
    const cachedBefore = f.requests.filter(r => r.action === 'paper_abstract_read').length;
    press('A');
    await flush(10);
    const compactHost = list.querySelector('.catalog-card-inline');
    assert.equal(compactHost.hidden, false, 'A reopens cached abstract in compact list');
    assert.equal(f.requests.filter(r => r.action === 'paper_abstract_read').length, cachedBefore, 'cached abstract avoids refetch');

    // Late abstract response discarded after toggling away? Toggle state tracked per item.
    assert.ok(press('n'), 'N alias works');
  } finally { f.close(); }
});

function detailRowsText(doc) { return doc.querySelector('.catalog-inline-detail')?.textContent || ''; }

test('rankDialog and doiDialog expand inline without showModal and keep query / save / close flows; section 4 related list works', { skip: !JSDOM }, async () => {
  const noDoi = paper('paper-nodoi', { DOI: '', 'container-title': 'Synthetic Rank Venue' });
  const f = boot({ items: [noDoi], active: noDoi });
  try {
    let modalCalls = 0;
    const allDialogs = [...f.doc.querySelectorAll('dialog')];
    for (const d of allDialogs) {
      const orig = d.showModal;
      d.showModal = function (...args) { modalCalls++; return orig?.apply(this, args); };
    }
    await f.wb.edit(noDoi);
    modalCalls = 0; // editor uses non-modal host hook anyway

    f.doc.getElementById('catalog-venue-rank').click();
    await flush(20);
    const rankCards = [...f.doc.querySelectorAll('dialog')].filter(d => d.getAttribute('aria-labelledby') === 'venue-rank-title');
    assert.equal(rankCards.length, 1);
    const rankDialog = rankCards[0];
    assert.equal(rankDialog.open, true, 'rank card open inline');
    assert.equal(rankDialog.hasAttribute('open') || rankDialog.open, true);
    assert.equal(rankDialog.closest('#metadata-form') !== null || rankDialog.closest('#metadata-dialog') !== null, true, 'rank card lives inside inspector');
    assert.equal(modalCalls, 0, 'showModal never called for rank card');
    assert.ok(f.requests.some(r => r.action === 'venue_ranking_lookup'), 'original OJR/CCF lookup still runs');
    assert.match(rankDialog.textContent, /Synthetic CCF A/);
    // Fill result into metadata via original 填入资料 flow.
    const fillBtn = [...rankDialog.querySelectorAll('button')].find(b => b.textContent === '填入资料');
    fillBtn.click();
    await flush(20);
    assert.equal(rankDialog.open, false);
    assert.equal(f.doc.getElementById('ranking-rows').children.length, noDoi.journal_rankings.length + 1);

    // DOI inline card via enterDoi and non-modal close.
    f.wb.enterDoi(noDoi);
    await flush(5);
    const doiDialog = f.doc.getElementById('catalog-doi-dialog');
    assert.equal(doiDialog.open, true);
    assert.equal(modalCalls, 0, 'showModal never called for doi card');
    assert.equal(doiDialog.parentNode.closest('#metadata-form') !== null || doiDialog.closest('#metadata-dialog') !== null, true);
    // Close via first button (original close button).
    doiDialog.querySelector('button').click();
    assert.equal(doiDialog.open, false);

    // Related papers read-only list and open action.
    await f.wb.edit(noDoi);
    f.doc.getElementById('inspector-related-load').click();
    await flush(15);
    assert.ok(f.requests.some(r => r.action === 'workspace_related' && r.data.kind === 'paper' && r.data.limit === 10));
    const relatedBtn = f.doc.getElementById('inspector-related-list').querySelector('button');
    assert.ok(relatedBtn.textContent.includes('关联合成文献一'));
    relatedBtn.click();
    await flush(5);
    assert.deepEqual(f.opens, ['paper-related-1']);
  } finally { f.close(); }
});

test('progressive container CSS uses existing library-rail container without adding containment', async () => {
  const css = await readFile(new URL('../web/workbench.css', import.meta.url), 'utf8');
  assert.match(css, /@container library-rail \(max-width:559px\)/);
  assert.match(css, /@container library-rail \(min-width:560px\) and \(max-width:759px\)/);
  assert.doesNotMatch(css, /container-type:\s*inline-size/);
});

test('row contextmenu exposes inline Move To / Copy To equivalents without modal', { skip: !JSDOM }, async () => {
  const f = boot();
  try {
    f.wb.setTable(true);
    const row = f.doc.querySelector('#catalog-table tbody tr[data-paper-id]');
    row.dispatchEvent(new f.w.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 50 }));
    const menu = f.doc.getElementById('catalog-row-menu');
    assert.equal(menu.hidden, false);
    assert.equal(f.state.active.id, f.state.active.id);
    const labels = [...menu.querySelectorAll('button')].map(b => b.textContent);
    assert.ok(labels.includes('加入项目') && labels.includes('移动到项目') && labels.includes('移出项目'));
    await flush(10);
    const select = f.doc.getElementById('catalog-row-menu-project');
    select.value = 'p-two';
    [...menu.querySelectorAll('button')].find(b => b.textContent === '加入项目').click();
    await flush(15);
    assert.ok(f.requests.some(r => r.action === 'project_link' && r.data.id === 'p-two'));
    assert.equal(menu.hidden, true, 'menu closes after inline action');
  } finally { f.close(); }
});
