/* Bridge between a Paper Library iframe and its DSH host shell: native context menus,
 * Undo toasts, allowlisted quick-open RPC and passive task observation. Pure DOM helpers
 * are exposed on window.PaperHostBridgeUtils for unit tests. */
(function () {
  'use strict';
  const VERSION = 1;

  function isEditableTarget(target) {
    if (!target || !target.closest) return false;
    return Boolean(target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]'));
  }

  function rowPaperInfo(node) {
    if (!node || !node.closest) return null;
    const el = node.closest('#paper-list [data-id], #catalog-table tr[data-paper-id]');
    if (!el) return null;
    const paperId = el.dataset.id || el.dataset.paperId || '';
    if (!/^[A-Za-z0-9_-]{1,160}$/.test(paperId)) return null;
    const titleEl = el.querySelector('h3, .table-title') || el.querySelector('td');
    const title = (titleEl ? titleEl.textContent : el.textContent || '').trim().slice(0, 200);
    return { paperId, title };
  }

  function contextKindOf(doc, bodyClass) {
    const latex = doc.getElementById('latex-view');
    if (latex && !latex.hidden && (bodyClass || '').includes('latex-focused')) return 'latex';
    if (latex && !latex.hidden) return 'latex';
    if ((bodyClass || '').includes('board-focused')) return 'board';
    const page = doc.getElementById('page-number');
    const readerHidden = doc.getElementById('paper-detail') && doc.getElementById('paper-detail').hidden;
    if (page && !readerHidden && !(doc.getElementById('catalog-table') && !doc.getElementById('catalog-table').hidden)) return 'pdf';
    return 'library';
  }

  function collectOutlineButtons(doc, contextKind) {
    let nodes = [];
    if (contextKind === 'latex') {
      const root = doc.getElementById('latex-outline');
      if (root) nodes = Array.from(root.querySelectorAll('button'));
    }
    if (!nodes.length) {
      const selectors = ['#paper-outline .outline-tree button:not(.outline-disclosure)', '#outline-list button', '#outline-root button', '#reader-outline button', '.outline-list button', '[data-outline-item] button', 'button.outline-item'];
      for (const sel of selectors) {
        const found = doc.querySelectorAll(sel);
        if (found.length) { nodes = Array.from(found); break; }
      }
    }
    return nodes.filter(el => (el.textContent || '').trim().length > 0).slice(0, 250);
  }

  function parseLineQuery(query) {
    const raw = String(query || '').trim().replace(/^:/, '');
    const withFile = /^(.+?):(\d+)$/.exec(raw);
    if (withFile) return { path: withFile[1].trim(), line: parseInt(withFile[2], 10) };
    const n = /^(\d+)$/.exec(raw);
    return n ? { path: null, line: parseInt(n[1], 10) } : null;
  }

  function setInputValueAndChange(doc, selector, value) {
    const input = doc.querySelector(selector);
    if (!input) return false;
    const proto = Object.getPrototypeOf(input);
    const setter = proto && Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(input, String(value)); else input.value = String(value);
    input.dispatchEvent(new (input.ownerDocument.defaultView.Event || Event)('change', { bubbles: true }));
    return true;
  }

  window.PaperHostBridgeUtils = { isEditableTarget, rowPaperInfo, contextKindOf, collectOutlineButtons, parseLineQuery };

  if (typeof document === 'undefined') return;
  const win = window;
  const origin = win.location.origin;
  const embedded = win.parent !== win;
  const undoCallbacks = new Map();
  let undoSeq = 0, outlineMap = new Map(), outlineSeq = 0, lastActivitySent = 0;

  const postToParent = data => {
    if (!embedded) return;
    try { win.parent.postMessage({ version: VERSION, ...data }, origin); } catch { /* Parent gone. */ }
  };

  function showLocalUndoToast(text, onUndo) {
    const existing = document.getElementById('paper-host-local-undo');
    existing?.remove();
    const bar = document.createElement('div');
    bar.id = 'paper-host-local-undo';
    bar.setAttribute('role', 'status');
    bar.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:9000;display:flex;align-items:center;gap:10px;padding:8px 12px;border:1px solid var(--dsw-alias-border-l1,#d9dde2);border-radius:8px;background:var(--dsw-alias-bg-base,#fff);color:inherit;font:12px/1.4 system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.16)';
    const label = document.createElement('span');
    label.textContent = text;
    const btn = document.createElement('button');
    btn.type = 'button'; btn.textContent = '撤销';
    btn.style.cssText = 'border:1px solid var(--dsw-alias-border-l1,#d9dde2);border-radius:6px;background:transparent;color:inherit;padding:2px 8px;cursor:pointer;font:inherit';
    let closed = false;
    const timer = setTimeout(() => bar.remove(), 6500);
    const close = () => { if (closed) return; closed = true; clearTimeout(timer); bar.remove(); };
    btn.addEventListener('click', () => { close(); void Promise.resolve().then(onUndo).catch(() => {}); });
    bar.append(label, btn);
    document.body.append(bar);
  }

  function toastUndo(text, onUndo, label = '撤销') {
    if (typeof onUndo !== 'function' || !text) return false;
    const id = 'u' + (++undoSeq).toString(36) + Date.now().toString(36);
    undoCallbacks.set(id, onUndo);
    while (undoCallbacks.size > 50) undoCallbacks.delete(undoCallbacks.keys().next().value);
    if (embedded) { postToParent({ type: 'paper-library:notify-undo', undoId: id, text: String(text).slice(0, 300), label }); return true; }
    showLocalUndoToast(String(text).slice(0, 300), onUndo);
    return true;
  }

  function runUndoCallback(id) {
    const fn = undoCallbacks.get(id);
    if (!fn) return false;
    undoCallbacks.delete(id);
    void Promise.resolve().then(fn).catch(err => { showLocalUndoToast('撤销失败：' + (err?.message || String(err)), () => runUndoCallback(id)); });
    return true;
  }

  // Allow UI modules to emit a DOM CustomEvent without importing this bridge.
  win.addEventListener('paper-library:toast-undo', event => {
    const detail = event.detail || {};
    toastUndo(detail.text, detail.undo, detail.label || '撤销');
  });

  win.PaperHostBridge = Object.assign(win.PaperHostBridge || {}, {
    toastUndo,
    notifyTaskSummary(count, labels) { postToParent({ type: 'paper-library:task-summary', count, labels: (labels || []).slice(0, 12).map(s => String(s).slice(0, 160)) }); },
  });

  // 1. Right-click on paper rows -> native DSH context menu (Shift+right-click keeps browser menu).
  document.addEventListener('contextmenu', event => {
    if (!embedded || event.defaultPrevented || event.shiftKey) return;
    const info = rowPaperInfo(event.target);
    if (!info) return;
    event.preventDefault();
    event.stopPropagation();
    postToParent({ type: 'paper-library:host-contextmenu', targetKind: 'paperLibraryPaper', value: info, x: event.clientX, y: event.clientY });
  }, { capture: true });

  // 2. Activity marker so host quick-open targets the workbench the user actually touched.
  const markActivity = () => {
    const now = Date.now();
    if (now - lastActivitySent < 600) return;
    lastActivitySent = now;
    postToParent({ type: 'paper-library:activity' });
  };
  document.addEventListener('pointerdown', markActivity, { passive: true });
  document.addEventListener('focusin', markActivity);

  // 3. Allowlisted workbench RPC responder.
  async function handleRpc(method, params) {
    const kind = contextKindOf(document, document.body.className);
    if (method === 'context.info') {
      return { kind, latex: kind === 'latex', pdf: kind === 'pdf' };
    }
    if (method === 'outline.list') {
      const buttons = collectOutlineButtons(document, kind);
      outlineMap = new Map();
      const query = String(params?.query || '').trim().toLocaleLowerCase();
      const items = [];
      for (const el of buttons) {
        const label = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (query && !label.toLocaleLowerCase().includes(query)) continue;
        const id = 'ol' + (++outlineSeq);
        outlineMap.set(id, el);
        items.push({ id, label: label.slice(0, 140), detail: label.length > 140 ? '' : undefined, kind: kind === 'latex' ? '章节' : '页' });
        if (items.length >= 60) break;
      }
      return { items };
    }
    if (method === 'outline.jump') {
      const el = outlineMap.get(String(params?.id || ''));
      if (!el || !el.isConnected) return { ok: false, message: '该大纲项已更新，请重新打开快速选择器' };
      el.click();
      return { ok: true };
    }
    if (method === 'jump') {
      const parsed = parseLineQuery(params?.query);
      if (!parsed || !Number.isSafeInteger(parsed.line)) return { ok: false, message: '请输入行号或页码，例如 :42' };
      if (kind === 'latex') {
        const api = win.PaperHostBridgeTargets?.latex?.();
        const st = api?.state?.();
        if (!api?.gotoSource || !st?.file) return { ok: false, message: '请先打开一个 LaTeX 项目源码文件' };
        if (parsed.line < 1 || parsed.line > 50000) return { ok: false, message: '行号超出范围（1–50000）' };
        await api.gotoSource(parsed.path || st.file, parsed.line);
        return { ok: true };
      }
      if (parsed.line < 1 || parsed.line > 2000) return { ok: false, message: '页码超出范围（1–2000）' };
      if (!setInputValueAndChange(document, '#page-number', parsed.line)) return { ok: false, message: '当前没有打开的 PDF 页码输入框' };
      return { ok: true };
    }
    return { ok: false, message: '不支持的操作' };
  }

  win.addEventListener('message', event => {
    if (event.origin !== origin || !embedded || event.source !== win.parent) return;
    const data = event.data;
    if (!data || data.version !== VERSION) return;
    if (data.type === 'paper-library:undo-action') { runUndoCallback(String(data.undoId || '')); return; }
    if (data.type !== 'paper-library:rpc-request' || typeof data.requestId !== 'string') return;
    const requestId = data.requestId;
    Promise.resolve().then(() => handleRpc(String(data.method || ''), data.params || {}))
      .then(result => postToParent({ type: 'paper-library:rpc-response', requestId, ok: true, result }), error => postToParent({ type: 'paper-library:rpc-response', requestId, ok: false, error: error?.message || String(error) }));
  });

  // 4. Passive observation of existing pending-import chips (zero extra HTTP requests).
  if (embedded && typeof MutationObserver === 'function') {
    let lastSig = '', timer = null;
    const report = () => {
      timer = null;
      const chips = Array.from(document.querySelectorAll('#paper-list .pending-import-chip'));
      const count = chips.length;
      const sig = chips.map(c => c.parentElement?.querySelector?.('h3')?.textContent || c.textContent).join('|').slice(0, 2000);
      if (sig === lastSig) return;
      lastSig = sig;
      win.PaperHostBridge.notifyTaskSummary(count, chips.map(c => c.parentElement?.querySelector?.('h3')?.textContent || 'PDF'));
    };
    const start = () => {
      const target = document.getElementById('paper-list') || document.body;
      new MutationObserver(() => { if (timer === null) timer = setTimeout(report, 900); }).observe(target, { childList: true, subtree: true });
      report();
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
    else start();
  }
})();
