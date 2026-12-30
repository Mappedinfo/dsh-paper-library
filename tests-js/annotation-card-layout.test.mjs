/** Grouped annotation card structure and companion CTA placement (synthetic DOM). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let JSDOM; try { ({ JSDOM } = require(process.env.JSDOM_MODULE || 'jsdom')); } catch {}
const appSource = await readFile(new URL('../web/app.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');

function fixture() {
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://synthetic.invalid/' }), { window } = dom, document = window.document;
  Object.assign(window, {
    state: { active: { id: 'paper-a', pdf: true, title: 'Synthetic' }, annotations: [], noteOffset: 0, annotationOrder: 'position' },
    $: id => document.getElementById(id),
    el: (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; },
    readerSearchUI: null, linkedHandwritingUI: null, handwritingUI: null, companionUI: null, annotationTranslationAvailable: false,
    displayDate: () => '2026/12/30', toast() {}, wikiUI: { show() {} },
    paperChatUI: { available: () => true, hasAnnotation: () => false },
  });
  window.annotationRangeEdit = null;
  window.eval(appSource.slice(appSource.indexOf('const annotationLoadJobs='), appSource.indexOf('/** 自动着色'))
    + appSource.slice(appSource.indexOf('let annotationLinkTimer ='), appSource.indexOf('function fileBase64(')));
  return { dom, window, document };
}

test('card actions are organized into labeled groups while keeping legacy action attributes', { skip: !JSDOM }, () => {
  const f = fixture();
  try {
    const { window: w, document: d } = f;
    w.state.annotations = [{ id: 'n1', page: 1, type: 'underline', text: 'Quoted text', comment: 'note', version: 'v1' }];
    w.renderAnnotations();
    const card = d.querySelector('.annotation-card');
    const noteTools = card.querySelector(':scope > .annotation-note-tools');
    const actions = card.querySelector(':scope > .annotation-actions');
    assert.ok(noteTools && actions);
    assert.equal(actions.previousElementSibling, noteTools, 'inline editor mounts right before noteTools and actions follow it');
    assert.equal(noteTools.getAttribute('aria-label'), '备注与标签整理');
    assert.deepEqual([...noteTools.querySelector('.annotation-primary-actions').children].map(b => b.dataset.noteAction), ['handwriting', 'edit']);
    assert.ok(noteTools.querySelector('[data-note-action="remark"]'));
    assert.ok(card.querySelector('.annotation-excerpt') && !card.querySelector('.annotation-excerpt [data-note-action="discuss"]'));

    const groups = [...actions.querySelectorAll(':scope > .annotation-action-group')];
    assert.deepEqual(groups.map(g => g.getAttribute('aria-label')), ['提问材料与词条', '复制原文与删除批注']);
    assert.ok(groups.every(g => g.getAttribute('role') === 'group'));
    const copy = actions.querySelector('[data-note-action="copy-source"]');
    assert.equal(copy.previousElementSibling.dataset.noteAction, 'delete');
    assert.equal(groups[0].querySelector('[data-note-action="discuss"]').textContent, '选作提问材料');

    // Metadata order: page, colored type label, date; locate stays in meta actions
    assert.equal(card.querySelector('.annotation-meta-info .page-link').textContent, '第 1 页');
    assert.equal(card.querySelector('.annotation-meta-info .note-type').textContent, '下划线');
    assert.ok(card.querySelector('.annotation-meta .annotation-meta-actions [aria-label^="定位原文"]'));
  } finally { f.dom.window.close(); }
});
