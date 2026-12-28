import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

// Exercise the production list/polling code. Network and DOM are doubles; the
// real browser surface is verified separately.
const source = await readFile(new URL('../web/app.js', import.meta.url), 'utf8');
assert.match(source, /\ninitialize\(\);\s*$/);
const testSource = source.replace(/\ninitialize\(\);\s*$/, '\n') + `
globalThis.testUI = { state, importWatch, loadList, renderList, pollImportWatch };
`;
const allText = node => [node.textContent || '', ...(node.children || []).map(allText)].join(' ');

function environment(responder) {
  const elements = new Map(), labels = new Map(), requests = [];
  class Element {
    constructor(tag = 'div') {
      this.tagName = tag.toUpperCase(); this.children = []; this.dataset = {}; this.style = {}; this.textContent = ''; this.hidden = false; this.disabled = false; this.open = false; this.listeners = new Map();
      const classes = new Set(); this.classList = { add: key => classes.add(key), remove: key => classes.delete(key), toggle: (key, value) => value ? classes.add(key) : classes.delete(key) };
    }
    set id(value) { this._id = value; elements.set(value, this); } get id() { return this._id; }
    set value(value) { this._value = String(value); } get value() { return this._value ?? ''; }
    append(...nodes) { for (const node of nodes) { if (node.tagName === 'FRAGMENT') this.append(...node.children); else { this.children.push(node); node.parentElement = this; } } }
    replaceChildren(...nodes) { this.children = []; this._value = undefined; this.append(...nodes); }
    closest(selector) {
      if (selector === 'label') { if (!labels.has(this)) labels.set(this, new Element('label')); return labels.get(this); }
      return selector.includes('input') && ['INPUT', 'TEXTAREA', 'SELECT'].includes(this.tagName) ? this : null;
    }
    addEventListener(type, listener) { this.listeners.set(type, listener); }
    before() {} after() {} setAttribute() {} removeAttribute() {} focus() {} select() {} close() { this.open = false; } showModal() { this.open = true; }
    insertBefore() {}
    querySelectorAll() { return []; }
  }
  function element(id) {
    if (!elements.has(id)) {
      const tag = id === 'feedback-model' ? 'select' : ['quick-import-source', 'import-source', 'search'].includes(id) ? 'input' : id === 'annotation-comment' ? 'textarea' : 'div';
      const node = new Element(tag); node.id = id;
    }
    return elements.get(id);
  }
  const document = {
    getElementById: element, createElement: tag => new Element(tag), createDocumentFragment: () => new Element('fragment'),
    querySelectorAll: () => [], querySelector: () => new Element(), addEventListener() {}, body: new Element('body'),
    visibilityState: 'visible',
  };
  const window = {
    location: { origin: 'http://localhost:3080', search: '', href: 'http://localhost:3080/' }, addEventListener() {}, getSelection: () => ({ removeAllRanges() {} }),
    PaperEncyclopedia: { create: () => ({ show() {}, openLanguage() {}, close() {}, attachLanguage() {} }) },
  };
  window.parent = window;
  const fetch = async (_url, options) => {
    const request = JSON.parse(options.body);
    requests.push(request);
    const result = await responder(request);
    return { ok: true, status: 200, json: async () => ({ ok: true, result }) };
  };
  const context = vm.createContext({
    document, window, location: window.location, fetch, URL, URLSearchParams, console,
    ResizeObserver: class { observe() {} }, localStorage: { getItem: () => null, setItem() {} },
    setTimeout: () => 1, clearTimeout() {}, structuredClone,
  });
  vm.runInContext(testSource, context, { filename: 'web/app.js' });
  return { ui: context.testUI, element, requests };
}

const paper = (id, overrides = {}) => ({
  id, title: id, resource_kind: 'paper', pdf: false, citekey: `key-${id}`,
  author: [{ literal: 'Ada Reader' }], issued: { 'date-parts': [[2026]] }, ...overrides,
});
const job = (id, status, overrides = {}) => ({
  id: `iq-${id.repeat(24)}`, kind: 'pdf', status, title: id, filename: `${id}.pdf`, bytes: 128,
  created_at: new Date().toISOString(), updated_at: new Date().toISOString(), attempts: 0, ...overrides,
});

test('the list renders an animated placeholder for an uploading PDF and suppresses the empty state', () => {
  const env = environment(async request => {
    assert.equal(request.action, 'catalog_resource_list');
    return { items: [], total: 0, active_count: 0, catalog_activity: 'a1' };
  });
  env.ui.state.pendingImports = [job('a', 'queued', { title: '1706.03762' })];
  env.ui.renderList();
  const list = env.element('paper-list');
  assert.equal(list.children.length, 1);
  assert.match(list.children[0].className, /pending-import/);
  assert.match(allText(list), /1706\.03762/);
  assert.match(allText(list), /等待后台解析/);
  assert.doesNotMatch(allText(list), /没有匹配的条目/);
});

test('an active queue job becomes a real catalog card after it succeeds', async () => {
  let jobs = [], items = [], activity = 'a1';
  const env = environment(async request => {
    if (request.action === 'import_queue_list') return { jobs, pending: 1, failed: 0, succeeded: 0, catalog_activity: activity };
    if (request.action === 'catalog_resource_list') return { items, total: items.length, active_count: items.length, catalog_activity: activity };
    throw new Error(`Unexpected request: ${request.action}`);
  });
  env.ui.state.importQueue = true;
  await env.ui.loadList();
  const active = job('b', 'queued', { title: '1706.03762' });
  jobs = [active];
  await env.ui.pollImportWatch();
  assert.equal(env.ui.state.pendingImports.length, 1);
  assert.match(allText(env.element('paper-list')), /等待后台解析/);
  const listed = paper('paper-new', { title: 'Attention Is All You Need', pdf: true });
  jobs = [{ ...active, status: 'succeeded', item_id: listed.id, pdf: true, title: listed.title }];
  items = [listed];
  activity = 'a2';
  await env.ui.pollImportWatch();
  assert.equal(env.ui.state.items.length, 1);
  assert.equal(env.ui.state.pendingImports.length, 0);
  const list = env.element('paper-list');
  assert.equal(list.children.length, 1);
  assert.doesNotMatch(list.children[0].className, /pending-import/);
  assert.match(allText(list), /Attention Is All You Need/);
  assert.ok(env.requests.filter(request => request.action === 'catalog_resource_list').length >= 2);
});

test('a catalog activity change refreshes the list without waiting for a queue job', async () => {
  let items = [], activity = 'a1';
  const env = environment(async request => {
    if (request.action === 'import_queue_list') return { jobs: [], pending: 0, failed: 0, succeeded: 0, catalog_activity: activity };
    if (request.action === 'catalog_resource_list') return { items, total: items.length, active_count: items.length, catalog_activity: activity };
    throw new Error(`Unexpected request: ${request.action}`);
  });
  env.ui.state.importQueue = true;
  await env.ui.loadList();
  const clipped = paper('clip-new', { title: 'Synthetic clipped page' });
  items = [clipped];
  activity = 'a2';
  await env.ui.pollImportWatch();
  assert.equal(env.ui.state.items.length, 1);
  assert.match(allText(env.element('paper-list')), /Synthetic clipped page/);
  assert.ok(env.requests.filter(request => request.action === 'catalog_resource_list').length >= 2);
});

test('an arXiv PDF job marks its existing card instead of creating a duplicate placeholder row', () => {
  const env = environment(async () => { throw new Error('renderList must not call the network'); });
  const target = paper('arxiv-paper', { title: 'Long Short-Term Memory-Networks for Machine Reading' });
  env.ui.state.items = [target];
  env.ui.state.pendingImports = [job('c', 'processing', {
    kind: 'url', title: target.title, target_item_id: target.id, bytes: 0,
    arxiv: '1601.06733', url: 'https://arxiv.org/abs/1601.06733',
  })];
  env.ui.renderList();
  const list = env.element('paper-list');
  assert.equal(list.children.length, 1);
  assert.doesNotMatch(list.children[0].className, /pending-import/);
  assert.match(allText(list), /PDF 导入中/);
  assert.match(allText(list), /Long Short-Term Memory-Networks for Machine Reading/);
});
