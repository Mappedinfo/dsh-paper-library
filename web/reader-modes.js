'use strict';

(function () {
  const MODES = new Set(['read', 'locked', 'lens']);
  const LENS_KINDS = new Set(['translate', 'explain', 'ask']);
  const TOOLS = new Set(['select', 'highlight', 'underline', 'strikeout', 'note', 'square', 'ink']);
  const QUICK_COLORS = Object.freeze([
    Object.freeze({ color: '#ffdb66', name: '金黄' }),
    Object.freeze({ color: '#569976', name: '绿色' }),
    Object.freeze({ color: '#447dc4', name: '蓝色' }),
    Object.freeze({ color: '#df718b', name: '玫瑰' }),
    Object.freeze({ color: '#ed9c51', name: '橙色' }),
    Object.freeze({ color: '#9274bd', name: '紫色' }),
  ]);
  const TOOL_LABELS = Object.freeze({
    select: '选择', highlight: '高亮', underline: '下划线', strikeout: '删除线', note: '便笺', square: '矩形框', ink: '自由笔画',
  });
  const COLOR_LABELS = Object.freeze({
    '#ffdb66': '黄色', '#ed9c51': '橙色', '#df718b': '玫瑰', '#c85454': '朱红', '#569976': '绿色',
    '#49a5ad': '青色', '#447dc4': '蓝色', '#9274bd': '紫色', '#687382': '灰色', '#a9dbbb': '绿色',
  });
  const colorName = color => COLOR_LABELS[String(color || '').toLowerCase()] || String(color || '#ffdb66');

  function createModeMachine({ onChange, initialColor = '#ffdb66' } = {}) {
    const state = { mode: 'read', lensKind: null, pinned: false, tool: 'select' };
    let color = initialColor;
    const snapshot = () => ({ ...state, color });
    const notify = prev => {
      if (prev.mode === state.mode && prev.lensKind === state.lensKind && prev.pinned === state.pinned && prev.tool === state.tool) return;
      onChange?.(snapshot());
    };
    function selectTool(tool, { lock } = {}) {
      const prev = snapshot();
      const nextTool = TOOLS.has(tool) ? tool : 'select';
      if (nextTool === 'select') {
        state.mode = 'read'; state.lensKind = null; state.pinned = false; state.tool = 'select';
      } else if (lock === false) {
        state.mode = 'read'; state.lensKind = null; state.pinned = false; state.tool = nextTool;
      } else {
        state.mode = 'locked'; state.lensKind = null; state.pinned = true; state.tool = nextTool;
      }
      notify(prev);
      return snapshot();
    }
    function unlock() {
      const prev = snapshot();
      state.mode = 'read'; state.lensKind = null; state.pinned = false; state.tool = 'select';
      notify(prev);
      return snapshot();
    }
    function togglePin() {
      if (state.pinned || state.mode === 'locked') return unlock();
      return selectTool(state.tool === 'select' ? 'highlight' : state.tool, { lock: true });
    }
    function enterLens(lensKind = 'translate') {
      const prev = snapshot();
      state.mode = 'lens'; state.lensKind = LENS_KINDS.has(lensKind) ? lensKind : 'translate';
      state.pinned = false; state.tool = 'select';
      notify(prev);
      return snapshot();
    }
    function lensResultDone() { return snapshot(); }
    function setColor(value) {
      if (typeof value !== 'string' || !value) return snapshot();
      color = value;
      onChange?.(snapshot());
      return snapshot();
    }
    function get() { return snapshot(); }
    return { selectTool, unlock, togglePin, enterLens, exitLens: unlock, lensResultDone, setColor, get, snapshot: get };
  }

  function pillText(snapshot) {
    if (!snapshot || snapshot.mode === 'read') return '';
    if (snapshot.mode === 'lens') {
      const label = snapshot.lensKind === 'translate' ? '翻译镜头' : snapshot.lensKind === 'explain' ? '解释镜头' : '问 DSH 镜头';
      return `🔍 ${label}（选文不写入批注 · Esc 退出）`;
    }
    const toolLabel = TOOL_LABELS[snapshot.tool] || '标注';
    return `🔒 ${toolLabel}已锁定 · ${colorName(snapshot.color)}（Esc 退出）`;
  }

  function isTypingTarget(target) {
    if (!target) return false;
    if (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName || '')) return true;
    return Boolean(target.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable=""], .cm-editor'));
  }

  function shortcutAllowed(event, doc = globalThis.document) {
    if (!event || event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.altKey || event.ctrlKey || event.metaKey) return false;
    if (isTypingTarget(event.target)) return false;
    const bodyClasses = doc?.body?.classList;
    if (bodyClasses?.contains?.('latex-focused') || bodyClasses?.contains?.('board-mode') || bodyClasses?.contains?.('board-focused')) return false;
    if (doc?.getElementById?.('latex-view')?.hidden === false || doc?.getElementById?.('board-view')?.hidden === false) return false;
    if (doc?.querySelector?.('dialog[open]')) return false;
    return true;
  }

  function resolveReaderShortcut(event, { doc = globalThis.document, mode = 'read', hasSelection = false, surfaceActive = false } = {}) {
    if (!shortcutAllowed(event, doc)) return null;
    const key = String(event.key || '');
    if (/^[1-6]$/.test(key) && (mode !== 'read' || surfaceActive)) {
      const index = Number(key) - 1;
      return { type: 'color', index, color: QUICK_COLORS[index].color };
    }
    if (!hasSelection) return null;
    const lower = key.toLowerCase();
    if (lower === 's') return { type: 'highlight' };
    if (lower === 'a') return { type: 'highlight-note' };
    if (lower === 'd') return { type: 'highlight-board' };
    return null;
  }

  function estimateInkMargins(data, width, height, threshold = 245) {
    if (!data || !Number.isInteger(width) || !Number.isInteger(height) || width < 8 || height < 8 || data.length < width * height * 4) return null;
    const rowStep = Math.max(1, Math.floor(height / 160)), rows = Math.ceil(height / rowStep);
    const counts = new Uint32Array(width);
    for (let y = 0; y < height; y += rowStep) {
      const row = y * width * 4;
      for (let x = 0; x < width; x++) {
        const i = row + x * 4;
        if (data[i + 3] >= 30 && data[i] < threshold && data[i + 1] < threshold && data[i + 2] < threshold) counts[x]++;
      }
    }
    const needed = Math.max(2, Math.round(rows * 0.015));
    let xMin = -1, xMax = -1;
    for (let x = 0; x < width; x++) if (counts[x] >= needed) { xMin = x; break; }
    for (let x = width - 1; x >= xMin; x--) if (counts[x] >= needed) { xMax = x; break; }
    if (xMin < 0 || xMax <= xMin || xMax - xMin < width * 0.15) return null;
    const left = Math.min(0.35, xMin / width), right = Math.min(0.35, (width - 1 - xMax) / width);
    const span = 1 - left - right;
    if (span < 0.45 || span >= 0.99) return null;
    return { left, right, scale: Math.min(1.6, Math.max(1, Math.round(1 / span * 100) / 100)) };
  }

  function fallbackSmartMargins() {
    const margin = 0.5 * (1 - 1 / 1.15);
    return { left: margin, right: margin, scale: 1.15, fallback: true };
  }

  window.PaperReaderModes = Object.freeze({
    createModeMachine, pillText, shortcutAllowed, resolveReaderShortcut, isTypingTarget, estimateInkMargins, fallbackSmartMargins,
    QUICK_COLORS, TOOL_LABELS, MODES, LENS_KINDS,
  });
})();
