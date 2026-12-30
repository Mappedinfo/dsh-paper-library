(function () {
  'use strict';
  const MAX_PAGES = 2000, MAX_RESIDENT = 8, MAX_SPREAD_RESIDENT = 12, LOAD_WINDOW_PAGES = 3, LOAD_SPREAD_WINDOW = 4, GAP = 16, CAPTION = 24, PADDING = 12;
  const TOOLS = new Set(['select', 'highlight', 'underline', 'strikeout', 'note', 'ink', 'square']);
  const MARKUP_TOOLS = new Set(['highlight', 'underline', 'strikeout']);
  const MAX_SELECTION_PAGES = 3;
  const MAX_INK_PATHS = 64, MAX_INK_POINTS = 4096;
  let appearanceSequence = 0;
  /** 只强化英文词的前半段；标点、数字、混合公式及单字母不作为词重绘。 */
  function bionicPrefix(text) {
    if (typeof text !== 'string' || text.length > 160) return null;
    const match = /^([("'“‘\[]*)([A-Za-z]+(?:['’-][A-Za-z]+)*)([.,;:!?"'”’\])]*?)$/.exec(text);
    if (!match || /^(sin|cos|tan|cot|log|exp|lim|max|min)$/i.test(match[2])) return null;
    const letters = match[2].replace(/[^A-Za-z]/g, '').length;
    if (letters < 3) return null;
    let end = 0, count = 0;
    while (end < match[2].length && count < Math.ceil(letters / 2)) { if (/[A-Za-z]/.test(match[2][end])) count++; end++; }
    return [match[1].length, match[1].length + end];
  }
  const inkId = value => typeof value === 'string' && !!value.trim() && value.length <= 256 && !/[\u0000-\u001f]/.test(value);
  /** Diagnostic metadata is deliberately separate from PDF paths and text. */
  function createInkTrace(callback = () => {}) {
    const events = new Set(['stroke_start', 'stroke_end', 'stroke_cancel', 'input_blocked', 'draft_clear', 'draft_restore', 'overlay_update', 'overlay_retire', 'page_install', 'page_defer']);
    return (event, details = {}) => {
      if (!events.has(event)) return;
      const record = { event };
      for (const key of ['paperId', 'annotationId']) if (inkId(details[key])) record[key] = details[key];
      for (const key of ['page', 'strokes', 'points', 'revision', 'count']) if (Number.isSafeInteger(details[key]) && details[key] >= 0) record[key] = details[key];
      if (['pen', 'mouse', 'touch', 'unknown'].includes(details.pointerType)) record.pointerType = details.pointerType;
      if (typeof details.reason === 'string' && /^[a-z_]{1,64}$/.test(details.reason)) record.reason = details.reason;
      try { const pending = callback(record); if (pending && typeof pending.then === 'function') Promise.resolve(pending).catch(() => {}); } catch { /* Diagnostics can never interrupt input. */ }
    };
  }
  /** Pointer type comes from the browser, never pressure or a platform guess.
   * Compatibility stays opt-out because Sidecar can report a Pencil as mouse. */
  function createInputPolicy(onChange = () => {}) {
    let lastType = null, seenPen = false, penOnly = false;
    const info = () => ({ lastType, seenPen, penOnly });
    return {
      info,
      observe(event) {
        if (event.isTrusted === false) return;
        const type = ['pen', 'mouse', 'touch'].includes(event.pointerType) ? event.pointerType : 'unknown';
        if (type === lastType) return;
        lastType = type; if (type === 'pen') seenPen = true; onChange(info());
      },
      setPenOnly(value) { const next = !!value; if (next !== penOnly) { penOnly = next; onChange(info()); } return penOnly; },
      accepts(event) { return event.pointerType !== 'touch' && (!penOnly || event.pointerType === 'pen'); },
    };
  }
  /** Snap only to a real text box; the browser still determines the character
   * boundary inside its fitted text run. Useful when a pen is just below text. */
  function nearestTextPosition(boxes, x, y, limit = Infinity) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    let best = null, distance = limit * limit;
    boxes.forEach((box, index) => {
      if (!box || ![box.left, box.top, box.right, box.bottom].every(Number.isFinite) || box.right <= box.left || box.bottom <= box.top) return;
      const dx = Math.max(box.left - x, 0, x - box.right), dy = Math.max(box.top - y, 0, y - box.bottom), next = dx * dx + dy * dy;
      if (next > distance || (best && next === distance)) return;
      distance = next; best = { index, x: Math.max(box.left + .01, Math.min(box.right - .01, x)), y: Math.max(box.top + .01, Math.min(box.bottom - .01, y)) };
    });
    return best;
  }
  /** All annotation geometry uses the displayed (already rotated) PDF page.
   * Scaling from its live bounds also works after zoom or horizontal scrolling. */
  function inkPoint(event, box, geometry) {
    if (!box?.width || !box?.height || !geometry || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return null;
    return [(event.clientX - box.left) / box.width * geometry.width, (event.clientY - box.top) / box.height * geometry.height].map((value, axis) => Math.max(0, Math.min(axis ? geometry.height : geometry.width, Math.round(value * 1000) / 1000)));
  }
  function regionRects(rects, geometry, padding = 0) {
    if (!geometry || !Array.isArray(rects) || !rects.length || rects.length > 200) return [];
    if (rects.some(rect => !Array.isArray(rect) || rect.length !== 4 || !rect.every(Number.isFinite) || rect[2] < rect[0] || rect[3] < rect[1])) return [];
    return rects.map(rect => {
      const pad = Math.max(0, padding), [x0, y0, x1, y1] = rect;
      return [Math.max(0, x0 - pad), Math.max(0, y0 - pad), Math.min(geometry.width, Math.max(x1 + pad, x0 + 1)), Math.min(geometry.height, Math.max(y1 + pad, y0 + 1))];
    }).filter(rect => rect[2] > rect[0] && rect[3] > rect[1]);
  }
  /** Preserve position when already visible; move only the obscured edge. */
  function minimumScroll(start, end, viewStart, viewSize, margin = 20) {
    const inset = Math.min(margin, viewSize / 4), low = viewStart + inset, high = viewStart + viewSize - inset;
    if (start >= low && end <= high) return viewStart;
    if (end - start > viewSize - inset * 2) return Math.max(0, (start + end - viewSize) / 2);
    return Math.max(0, start < low ? start - inset : end - viewSize + inset);
  }
  /** Frozen queue snapshots outlive the active draft. A save acknowledgment is
   * insufficient to remove pixels: only a decoded raster with that ID is. */
  function createInkOverlays() {
    let values = new Map(); const rasters = new Map();
    const key = value => JSON.stringify([value.paperId, value.annotation_id]);
    const clone = value => ({ ...value, paths: value.paths.map(path => path.map(point => [...point])) });
    const present = value => rasters.get(JSON.stringify([value.paperId, value.page]))?.has(value.annotation_id);
    function replace(batches) {
      if (!Array.isArray(batches) || batches.length > 32) throw new Error('待显示笔迹超出单次上限');
      const next = new Map([...values].filter(([, value]) => value.status === 'saved' && !present(value)));
      for (const batch of batches) {
        if (!batch || !inkId(batch.annotation_id) || !['pending', 'staging', 'stage_failed', 'queued', 'writing', 'uncertain', 'saved'].includes(batch.status)) throw new Error('待显示笔迹格式无效');
        const buffer = createInkBuffer(); buffer.restore({ ...batch, revision: 0 });
        const { revision, ...draft } = buffer.snapshot(), value = { ...draft, annotation_id: batch.annotation_id, status: batch.status === 'saved' ? 'saved' : 'pending' };
        const old = values.get(key(value));
        if (old && JSON.stringify({ ...old, status: null }) !== JSON.stringify({ ...value, status: null })) throw new Error('同一保存身份不能替换笔迹');
        if (old?.status === 'saved') value.status = 'saved';
        if (present(value)) next.delete(key(value)); else next.set(key(value), value);
      }
      if (next.size > 64 || encodeURIComponent(JSON.stringify([...next.values()])).replace(/%[0-9a-f]{2}/gi, 'x').length > 4 * 1024 * 1024) throw new Error('待刷新笔迹过多，请先刷新已保存页面');
      values = next; return snapshot();
    }
    function confirm(paperId, page, ids) {
      rasters.set(JSON.stringify([paperId, page]), new Set(ids));
      for (const [id, value] of values) if (value.paperId === paperId && value.page === page && present(value)) values.delete(id);
    }
    function forget(paperId, page) { rasters.delete(JSON.stringify([paperId, page])); }
    function snapshot() { return [...values.values()].map(clone); }
    return { replace, confirm, forget, snapshot, forPage: (paperId, page) => [...values.values()].filter(value => value.paperId === paperId && value.page === page), clearRasters: () => rasters.clear(), clear: () => { values.clear(); rasters.clear(); } };
  }
  /** A bounded, single-page draft independent of page raster residency. A
   * cancelled pointer loses only its unfinished stroke; snapshots for saving
   * never include an in-progress stroke. */
  function createInkBuffer() {
    let draft = null, stroke = null, revision = 0, points = 0, context = null;
    const clone = paths => paths.map(path => path.map(point => [...point]));
    const getContext = () => context ? { ...context } : null;
    function setContext(value) {
      if (value !== null && (!value || typeof value !== 'object' || !inkId(value.paperId) || !inkId(value.parentId) || !Number.isInteger(value.page) || value.page < 1 || value.page > MAX_PAGES)) throw new Error('请先选择一条有效的 PDF 批注，再在其页面上手写。');
      const next = value === null ? null : { paperId: value.paperId, page: value.page, parentId: value.parentId };
      // Never relabel existing free ink or move a linked draft to another note.
      // A caller must explicitly finish or discard that draft before switching.
      if (draft && ((draft.parentId || null) !== (next?.parentId || null) || next && (draft.paperId !== next.paperId || draft.page !== next.page))) throw new Error('已有未保存的手写，请先保存或取消，再切换关联批注。');
      context = next; return getContext();
    }
    function start(origin, point, style) {
      if (stroke) return false;
      if (context && (context.paperId !== origin.paperId || context.page !== origin.page)) throw new Error(`这段手写关联原文第 ${context.page} 页的批注，请返回该文献的这一页继续书写。`);
      if (draft && (draft.paperId !== origin.paperId || draft.page !== origin.page)) throw new Error('请先保存或取消原页面上的手写，再在其他页面书写。');
      if (draft && (draft.paths.length >= MAX_INK_PATHS || points + 2 > MAX_INK_POINTS)) throw new Error('本次手写已达上限，请保存后继续。');
      if (!draft) draft = { paperId: origin.paperId, page: origin.page, ...(context ? { parentId: context.parentId } : {}), paths: [], width: style.width, color: style.color, revision };
      stroke = [[...point]]; return true;
    }
    function append(point, endpoint = false) {
      if (!stroke || !point) return false;
      const previous = stroke.at(-1), distance = Math.hypot(point[0] - previous[0], point[1] - previous[1]);
      if (distance === 0 || (!endpoint && distance < .25)) return false;
      if (points + stroke.length >= MAX_INK_POINTS) throw new Error('本次手写已达点数上限，已保留画出的部分；请保存后继续。');
      stroke.push([...point]); return true;
    }
    function end(cancelled = false) {
      if (!stroke) return false;
      if (!cancelled) {
        if (stroke.length === 1) stroke.push([...stroke[0]]);
        draft.paths.push(stroke); points += stroke.length; draft.revision = ++revision;
      }
      stroke = null; if (!draft.paths.length) draft = null; return !cancelled;
    }
    function snapshot() { return draft?.paths.length ? { ...draft, paths: clone(draft.paths) } : null; }
    function preview() { return draft ? { ...draft, paths: [...draft.paths, ...(stroke ? [stroke] : [])] } : null; }
    function undo() {
      end(true); if (!draft) return false;
      points -= draft.paths.pop().length; draft.revision = ++revision;
      if (!draft.paths.length) draft = null; return true;
    }
    function clear(expectedRevision) {
      if (expectedRevision !== undefined && expectedRevision !== draft?.revision) return false;
      draft = null; stroke = null; points = 0; ++revision; return true;
    }
    function restore(value) {
      if (draft || stroke) throw new Error('已有手写草稿，不能用另一份草稿覆盖。');
      if (value === null || value === undefined) return false;
      const invalid = () => { throw new Error('保存的手写草稿不完整或超出上限，请保留草稿并重试。'); };
      if (!value || typeof value !== 'object' || !inkId(value.paperId) || value.parentId !== undefined && !inkId(value.parentId)
        || !Number.isInteger(value.page) || value.page < 1 || value.page > MAX_PAGES || !Number.isFinite(value.width) || value.width < .5 || value.width > 8 || !/^#[0-9a-f]{6}$/i.test(value.color)
        || !Number.isSafeInteger(value.revision) || value.revision < 0 || !Array.isArray(value.paths) || !value.paths.length || value.paths.length > MAX_INK_PATHS) invalid();
      let count = 0;
      for (const path of value.paths) {
        if (!Array.isArray(path) || path.length < 2 || (count += path.length) > MAX_INK_POINTS) invalid();
        for (const point of path) if (!Array.isArray(point) || point.length !== 2 || !point.every(coordinate => Number.isFinite(coordinate) && coordinate >= 0 && coordinate <= 100000)) invalid();
      }
      const restored = { paperId: value.paperId, page: value.page, ...(value.parentId === undefined ? {} : { parentId: value.parentId }), paths: clone(value.paths), width: value.width, color: value.color, revision: Math.max(revision + 1, value.revision) };
      if (encodeURIComponent(JSON.stringify(restored)).replace(/%[0-9a-f]{2}/gi, 'x').length > 128 * 1024) invalid();
      draft = restored; revision = restored.revision; points = count;
      context = restored.parentId ? { paperId: restored.paperId, page: restored.page, parentId: restored.parentId } : null;
      return true;
    }
    return { start, append, end, snapshot, preview, undo, clear, restore, setContext, getContext, isDrawing: () => !!stroke };
  }
  function validateLayout(value) {
    if (!value || !Number.isInteger(value.page_count) || value.page_count < 1 || value.page_count > MAX_PAGES || !Array.isArray(value.pages) || value.pages.length !== value.page_count) throw new Error('PDF 页面尺寸列表不完整或超过 2,000 页。');
    return value.pages.map((page, index) => {
      if (page.page !== index + 1 || !Number.isFinite(page.width) || !Number.isFinite(page.height) || page.width <= 0 || page.height <= 0 || page.width > 100000 || page.height > 100000 || page.height / page.width > 100) throw new Error('PDF 页面尺寸不适合连续阅读，请检查文件。');
      return { page: page.page, width: page.width, height: page.height };
    });
  }
  function pageMetrics(pages, width, layout = 'single') {
    let top = PADDING;
    const metrics = [];
    for (let index = 0; index < pages.length; index += layout === 'spread' ? 2 : 1) {
      const row = pages.slice(index, index + (layout === 'spread' ? 2 : 1));
      let rowHeight = 0;
      for (const page of row) {
        const height = width * page.height / page.width + CAPTION;
        metrics.push({ ...page, top, height, ...(layout === 'spread' ? { rowStart: index + 1 } : {}) });
        rowHeight = Math.max(rowHeight, height);
      }
      top += rowHeight + GAP;
    }
    if (top > 20000000) throw new Error('连续页面高度超出浏览器显示范围，请使用外部 PDF 阅读器。');
    return metrics;
  }
  function pageAt(metrics, point) {
    if (!metrics.length) return 1;
    let low = 0, high = metrics.length - 1;
    while (low < high) { const middle = Math.ceil((low + high) / 2); if (metrics[middle].top <= point) low = middle; else high = middle - 1; }
    return metrics[low].rowStart || metrics[low].page;
  }
  function visibleWindow(metrics, top, height, priority, layout = 'single') {
    if (!metrics.length) return [];
    const center = priority || pageAt(metrics, top + Math.max(1, height) * .35);
    const rowSize = layout === 'spread' ? 2 : 1;
    const rowLimit = layout === 'spread' ? LOAD_SPREAD_WINDOW / rowSize : LOAD_WINDOW_PAGES;
    const start = Math.floor((center - 1) / rowSize) * rowSize + 1;
    const candidates = [];
    for (let offset = rowSize; offset < rowSize * rowLimit; offset += rowSize) {
      if (start + offset <= metrics.length) candidates.push(start + offset);
      if (start - offset > 0) candidates.push(start - offset);
    }
    const rowPages = page => metrics.slice(page - 1, page - 1 + rowSize);
    // A change in the active page number must not evict a row still on screen.
    // Fill spare slots ahead of the reader only after keeping the visible rows.
    const visible = candidates.filter(page => rowPages(page).some(metric => metric.top < top + height && metric.top + metric.height > top));
    const rows = [...new Set([start, ...visible, ...candidates])].slice(0, rowLimit);
    return [...new Set([center, ...rows.flatMap(page => rowPages(page).map(metric => metric.page))])];
  }
  /** Clip每个被选中的词框到真实选区：横向取该词被选中字符的矩形，纵向沿用词框
   * （与栅格文字一致）。只要这个词确实被选中且有文字，就绝不丢弃——否则界面
   * 高亮过的文字会从批注与预览中消失。缺少可测量矩形时回退到整个词框。 */
  function clipWords(entries) {
    const words = [];
    for (const entry of entries || []) {
      if (!entry || !Array.isArray(entry.box) || entry.box.length < 4 || !entry.box.every(Number.isFinite)) continue;
      const [left, top, right, bottom] = entry.box;
      if (right <= left || bottom <= top) continue;
      const text = typeof entry.text === 'string' ? entry.text.replace(/\s+/g, ' ').trim() : '';
      if (!text) continue;
      const parts = (Array.isArray(entry.parts) ? entry.parts : [])
        .filter(part => Array.isArray(part) && part.length >= 2 && part.every(Number.isFinite))
        .map(part => [Math.max(left, part[0]), Math.min(right, part[part.length >= 2 ? 1 : 1])])
        .filter(part => part[1] - part[0] > .5);
      const start = parts.length ? Math.min(...parts.map(part => part[0])) : left;
      const end = parts.length ? Math.max(...parts.map(part => part[1])) : right;
      words.push([start, top, end, bottom, text]);
    }
    return words;
  }
  const CJK = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/;
  /** Separate words across visual lines and preserve CJK spacing and hyphenated wraps. */
  function joinSelection(pieces) {
    let text = '', previous = null;
    for (const piece of pieces) {
      if (!piece.text) continue;
      if (!text) { text = piece.text; previous = piece; continue; }
      const sameLine = Math.abs(previous.top - piece.top) < 2 && Math.abs(previous.bottom - piece.bottom) < 2
        || Math.abs(previous.left - piece.left) < 2 && Math.abs(previous.right - piece.right) < 2;
      const cjk = CJK.test(previous.text.at(-1)) || CJK.test(piece.text[0]);
      const hyphenatedWrap = !sameLine && /\p{Script=Latin}[-\u00ad\u2010\u2011]$/u.test(previous.text) && /^\p{Script=Latin}/u.test(piece.text);
      text += cjk || hyphenatedWrap ? piece.text : ' ' + piece.text;
      previous = piece;
    }
    return text;
  }
  /** rgba() text for a hex colour; used for the live selection wash so the
   * highlight always shows the colour that will be saved. */
  function hexTint(value, alpha = .45) {
    const hex = typeof value === 'string' ? value.trim() : '';
    const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(hex);
    const full = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
    if (!short && !full) return '';
    const channels = (short ? [short[1] + short[1], short[2] + short[2], short[3] + short[3]] : full.slice(1)).map(part => Number.parseInt(part, 16));
    const level = Number.isFinite(alpha) ? Math.min(1, Math.max(0, alpha)) : .45;
    return `rgba(${channels.join(', ')}, ${level})`;
  }
  /** rgba() text for a saved PDF annotation colour ({stroke:[r,g,b]} in 0–1). */
  function annotationTint(annotation, alpha = .38) {
    const stroke = annotation?.color?.stroke;
    if (!Array.isArray(stroke) || stroke.length < 3 || !stroke.slice(0, 3).every(value => Number.isFinite(value))) return '';
    const channels = stroke.slice(0, 3).map(value => Math.round(Math.min(1, Math.max(0, value)) * 255));
    return `rgba(${channels.join(', ')}, ${Number.isFinite(alpha) ? Math.min(1, Math.max(0, alpha)) : .38})`;
  }
  function mergeSelection(words, page) {
    const rects = [], pieces = []; let characters = 0;
    for (const word of words) {
      if (!Array.isArray(word) || word.length < 5 || !word.slice(0, 4).every(Number.isFinite) || typeof word[4] !== 'string') continue;
      const rect = word.slice(0, 4), last = rects.at(-1), height = rect[3] - rect[1];
      if (height <= 0 || rect[2] <= rect[0]) continue;
      if (last && Math.abs(last[1] - rect[1]) < 2 && Math.abs(last[3] - rect[3]) < 2 && rect[0] >= last[2] - 2 && rect[0] - last[2] < height * 1.5) { last[2] = Math.max(last[2], rect[2]); last[1] = Math.min(last[1], rect[1]); last[3] = Math.max(last[3], rect[3]); }
      else rects.push(rect);
      const text = word[4].trim();
      pieces.push({ text, left: rect[0], top: rect[1], right: rect[2], bottom: rect[3] });
      characters += text.length + 1;
      if (rects.length > 200 || characters > 20000) throw new Error('选择范围超过单次批注上限，请缩小到较短的段落。');
    }
    const text = joinSelection(pieces);
    return { page, text, rects, wordCount: pieces.length };
  }
  function marginLines(words, height) {
    if (!Number.isFinite(height) || height <= 0) return [];
    const edge = height * .16;
    const positions = words.filter(word => Array.isArray(word) && word.length >= 5 &&
      word.slice(0, 4).every(Number.isFinite) && word[3] > word[1] && typeof word[4] === 'string')
      .sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    const rows = [];
    for (const word of positions) {
      const last = rows.at(-1);
      if (last && Math.abs(last.top - word[1]) <= 1) {
        last.words.push(word);
        last.bottom = Math.max(last.bottom, word[3]);
      } else {
        rows.push({ top: word[1], bottom: word[3], words: [word] });
      }
    }
    const margins = [];
    let imprint;
    for (const [index, row] of rows.entries()) {
      const edgeSide = row.bottom <= edge ? 'top' : row.top >= height - edge ? 'bottom' : null;
      if (!edgeSide) continue;
      const content = row.words.sort((a, b) => a[0] - b[0]);
      const size = row.bottom - row.top;
      // Separate columns at the same baseline so a copyright or running
      // header cannot classify a neighbouring block as part of itself.
      const blocks = [];
      for (const word of content) {
        if (!blocks.length || word[0] - blocks.at(-1).at(-1)[2] > Math.max(26, 3 * size)) blocks.push([]);
        blocks.at(-1).push(word);
      }
      const inward = edgeSide === 'top' ? rows[index + 1]?.top - row.bottom : row.top - rows[index - 1]?.bottom;
      const detached = inward >= Math.max(4, size * .45);
      const hasPageNumber = blocks.some(words => words.length === 1 && /^\d{1,5}$/.test(words[0][4]));
      for (const words of blocks) {
        const text = words.map(word => word[4]).join(' ').trim();
        const normalized = text.toLowerCase().replace(/\b\d+\b/g, '#').replace(/\s+/g, ' ');
        const copyright = /^(?:©|\(c\)|copyright\b)\s*(?:the authors?\b|\d{4}\b|.{1,60}\ball rights reserved\b)/i.test(text);
        const publication = /^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*10\.)|\((?:eds?\.|editors?)\).{0,110}\b(?:pp?\.|lncs|lnai|vol\.)/i.test(text);
        const left = words[0][0];
        if (edgeSide === 'bottom' && copyright) imprint = { bottom: row.bottom, left };
        const inImprint = imprint && row.top - imprint.bottom <= 2 * size && row.top >= imprint.bottom &&
          Math.abs(left - imprint.left) <= size * 1.5;
        if (inImprint && publication) imprint = { bottom: row.bottom, left };
        const strong = edgeSide === 'bottom' && (copyright || Boolean(inImprint && publication)) ||
          detached && (/^(?:(?:page\s+)?\d{1,5}|page\s+[ivxlcdm]{1,6})$/i.test(text) ||
            /^\d{1,5}\s+.{2,72}\bet\s+al\.?$|^.{2,72}\bet\s+al\.?(?:\s+\d{1,5})$/i.test(text) ||
            hasPageNumber && /^(?:[A-Z]\.\s*){1,3}.{2,60}\bet\s+al\.?$/i.test(text));
        margins.push({ ...row, words, text, signature: edgeSide + ':' + normalized, position: row.top / height, strong,
          repeatable: detached && text.length >= 4 && text.length <= 120 && !/[.!?。！？]$/.test(text) });
      }
    }
    return margins;
  }
  function skippableMargins(margins, neighbours, endpoints) {
    return margins.filter(line => !line.words.some(word => endpoints.has(word)) &&
      (line.strong || line.repeatable && neighbours.some(rows => rows.some(other =>
        other.repeatable && other.signature === line.signature && Math.abs(other.position - line.position) <= .025))));
  }
  function combineSelectionParts(parts) {
    const byPage = new Map();
    for (const part of parts.flat()) {
      const existing = byPage.get(part.page);
      if (!existing) {
        byPage.set(part.page, { ...part, rects: [...part.rects] });
        continue;
      }
      existing.text += '\n\n' + part.text;
      existing.rects.push(...part.rects);
      existing.wordCount += part.wordCount;
    }
    const pages = [...byPage.values()].sort((a, b) => a.page - b.page);
    if (!pages.length) return null;
    if (pages.at(-1).page - pages[0].page >= MAX_SELECTION_PAGES ||
      pages.some(part => part.rects.length > 200))
      throw Error('选段超过单次批注范围，请将选段控制在相邻三页内。');
    const text = pages.map(part => part.text).join('\n\n');
    if (text.length > 20000) throw Error('选择范围超过单次批注上限，请缩小选区。');
    return pages.length === 1 ? pages[0] : { ...pages[0], segments: pages, text,
      wordCount: pages.reduce((sum, part) => sum + part.wordCount, 0) };
  }
  const compactText = text => text.replace(/[\s\u00ad]/gu, '');
  function annotationEndpoints(words, { text, rects, type }) {
    const runs = [];
    let pageText = '';
    for (const [index, word] of words.entries()) {
      const compact = compactText(word.text);
      if (!compact) continue;
      runs.push({ index, start: pageText.length });
      pageText += compact;
    }
    function locate(position, end) {
      let low = 0, high = runs.length - 1;
      while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        if (runs[mid].start <= position) low = mid;
        else high = mid - 1;
      }
      const { index, start } = runs[low], source = words[index].text;
      let offset = 0;
      for (let count = position - start; offset < source.length; offset++) {
        if (!compactText(source[offset])) continue;
        if (!count--) break;
      }
      return { index, offset: offset + Number(end) };
    }
    const overlaps = ([x0, y0, x1, y1], [a, b, c, d]) =>
      Math.min(x1, c) > Math.max(x0, a) && Math.min(y1, d) - Math.max(y0, b) >= (y1 - y0) / 2;
    const quote = compactText(text || ''), firstRect = rects?.[0], lastRect = rects?.at(-1);
    if (!quote || !firstRect) return null;
    let first = null, anchored = null, matches = 0, anchoredCount = 0;
    for (let at = pageText.indexOf(quote); at >= 0; at = pageText.indexOf(quote, at + 1)) {
      const start = locate(at, false), end = locate(at + quote.length - 1, true);
      first ??= { start, end }; matches++;
      if (overlaps(words[start.index].rect, firstRect) && (type === 'note' || overlaps(words[end.index].rect, lastRect))) {
        anchored = { start, end }; anchoredCount++;
      }
    }
    if (anchoredCount === 1) return anchored;
    return matches === 1 ? first : null;
  }
  /** Serial scheduling owns page identities, never retains raster/word payloads. */
  /** Serial load queue with decoupled prefetch window and bounded DOM residency.
   * Pages that merely scroll out of the immediate load window are NOT destroyed;
   * they stay mounted (up to maxResident) and are evicted furthest-from-window only
   * when capacity requires it. In-flight renders still install if epoch/id/revision match. */
  function createPageWindow({ load, install, evict, onError = () => {}, onSettled = () => {}, maxResident = MAX_RESIDENT, maxWanted = null }) {
    let epoch = 0, id = null, wanted = [], running = null, inFlight = null, disposed = false;
    const residents = new Set(), failures = new Map(), revisions = new Map(), waiters = new Map(), dirty = new Set();
    const needs = page => (!residents.has(page) || dirty.has(page)) && !failures.has(page);
    const capacity = () => Math.max(1, Math.min(MAX_SPREAD_RESIDENT, typeof maxResident === 'function' ? maxResident() : maxResident));
    const wantedLimit = () => maxWanted === null ? capacity() : Math.max(1, typeof maxWanted === 'function' ? maxWanted() : maxWanted);
    const settle = (page, value, error) => { for (const waiter of waiters.get(page) || []) error ? waiter.reject(error) : waiter.resolve(value); waiters.delete(page); };
    function nearWanted(page) { return wanted.includes(page) || wanted.some(w => Math.abs(w - page) <= 6); }
    function drop(page) { if (residents.delete(page)) evict(page); }
    function prune() {
      const cap = capacity();
      while (residents.size > cap) {
        const list = [...residents], nonWanted = list.filter(page => !wanted.includes(page));
        const pool = nonWanted.length ? nonWanted : list, anchor = wanted[0] || 1;
        pool.sort((a, b) => {
          if (!nonWanted.length) return wanted.indexOf(b) - wanted.indexOf(a);
          return Math.abs(b - anchor) - Math.abs(a - anchor) || b - a;
        });
        drop(pool[0]);
      }
    }
    function makeRoomFor(page) {
      const cap = capacity();
      while (residents.size - (residents.has(page) ? 1 : 0) >= cap) {
        const list = [...residents].filter(item => item !== page), nonWanted = list.filter(item => !wanted.includes(item)), pool = nonWanted.length ? nonWanted : list, anchor = wanted[0] || 1;
        if (!pool.length) break;
        pool.sort((a, b) => (nonWanted.length ? (Math.abs(b - anchor) - Math.abs(a - anchor) || b - a) : wanted.indexOf(b) - wanted.indexOf(a)));
        drop(pool[0]);
      }
    }
    function pump() {
      if (running || disposed) return running;
      running = (async () => {
        while (!disposed) {
          prune();
          const page = wanted.find(needs);
          if (page === undefined || !id) break;
          const job = { id, page, epoch, revision: revisions.get(page) || 0, preserved: residents.has(page) }; job.current = () => job.epoch === epoch && job.id === id && job.revision === (revisions.get(page) || 0) && nearWanted(page); inFlight = job;
          try {
            const result = await load(job);
            if (job.epoch !== epoch || job.id !== id || job.revision !== (revisions.get(page) || 0) || !nearWanted(page)) continue;
            makeRoomFor(page);
            const installed = install(page, result, job); residents.add(page); prune(); await installed;
            if (job.current()) { dirty.delete(page); settle(page, true); }
          } catch (error) {
            if (job.current()) { if (!job.preserved) drop(page); failures.set(page, error); onError(page, error, { preserved: job.preserved }); settle(page, false, error); }
          } finally { if (inFlight === job) inFlight = null; onSettled(page, job); }
        }
      })().finally(() => { running = null; if (!disposed && id && wanted.some(needs)) void pump(); });
      return running;
    }
    function want(pages) {
      wanted = [...new Set(pages)].filter(page => Number.isInteger(page) && page > 0).slice(0, wantedLimit());
      prune();
      for (const page of [...failures.keys()]) if (!wanted.includes(page)) failures.delete(page);
      for (const page of [...waiters.keys()]) if (!wanted.includes(page)) settle(page, false);
      void pump();
    }
    function reset(nextId) { ++epoch; id = nextId; wanted = []; for (const page of [...residents]) drop(page); for (const page of [...waiters.keys()]) settle(page, false); failures.clear(); revisions.clear(); dirty.clear(); }
    function ready(page) { if (residents.has(page) && !dirty.has(page) && inFlight?.page !== page) return Promise.resolve(true); if (failures.has(page)) return Promise.reject(failures.get(page)); if (!wanted.includes(page)) return Promise.resolve(false); return new Promise((resolve, reject) => { const values = waiters.get(page) || []; values.push({ resolve, reject }); waiters.set(page, values); }); }
    function invalidate(page, { preserve = false } = {}) { revisions.set(page, (revisions.get(page) || 0) + 1); dirty.add(page); if (!preserve) drop(page); failures.delete(page); void pump(); }
    function dispose() { reset(null); disposed = true; }
    return { reset, want, ready, invalidate, dispose, idle: () => running || Promise.resolve(), revisionOf: page => revisions.get(page) || 0, snapshot: () => ({ id, residents: [...residents], wanted: [...wanted], inFlight: inFlight ? { id: inFlight.id, page: inFlight.page } : null }) };
  }
  /** Internal destinations only; no URL execution and no invented citation matching. */
  function normalizeInternalLinks(value, geometry, pages) {
    if (!Array.isArray(value) || !geometry) return [];
    return value.slice(0, 1000).flatMap(link => {
      const target = pages[link?.page - 1];
      if (!Number.isInteger(link?.page) || !target || !Array.isArray(link.rect) || link.rect.length !== 4 || !link.rect.every(Number.isFinite) || !Array.isArray(link.to) || link.to.length !== 2 || !link.to.every(Number.isFinite)) return [];
      const rect = [Math.max(0, link.rect[0]), Math.max(0, link.rect[1]), Math.min(geometry.width, link.rect[2]), Math.min(geometry.height, link.rect[3])];
      if (rect[2] <= rect[0] || rect[3] <= rect[1]) return [];
      return [{ rect, page: link.page, to: [Math.max(0, Math.min(target.width, link.to[0])), Math.max(0, Math.min(target.height, link.to[1]))] }];
    });
  }
  function internalLinkAt(links, x, y) {
    return (links || []).find(({ rect }) => x >= rect[0] && x <= rect[2] && y >= rect[1] && y <= rect[3]) || null;
  }
  function create({ root, api, getPaper, onActivePage = () => {}, onZoomChange = () => {}, onSelection = () => {}, onStatus: reportStatus = () => {}, onPageNote = () => {}, onRectangle = () => {}, onAnnotationActivate = () => {}, onInkChange = () => {}, onInputChange = () => {}, onFocusChange = () => {}, onInkTrace = () => {}, isLensActive }) {
    if (!root) throw new Error('PDF reader requires a scroll viewport');
    let paperId = null, pages = [], metrics = [], slots = [], active = 1, selection = null, tool = 'select', color = '#ffdb66', generation = 0, jumpTarget = null, frame = null, selectionTimer = null, resizeTimer = null, flashTimer = null, disposed = false, layoutPromise = null, layoutWidth = 0, lastSelection = '', pendingRange = null, transport = Promise.resolve(), zoom = 1, layout = 'single', initialPage = null;
    const renderedScales = new Map(), rasterCaps = new Map(), pageAnnotations = new Map(), pageLinks = new Map();
    const appearanceId = ++appearanceSequence;
    let readingAppearance = { darkPdf: false, bionic: false };
    const ink = createInkBuffer();
    const traceInk = createInkTrace(onInkTrace);
    const inkDetails = () => { const draft = ink.preview(); return draft ? { paperId: draft.paperId, page: draft.page, strokes: draft.paths.length, points: draft.paths.reduce((total, path) => total + path.length, 0), revision: draft.revision } : { paperId, strokes: 0, points: 0 }; };
    const input = createInputPolicy(onInputChange), handledTouches = new Set();
    const overlays = createInkOverlays(), inputWaiters = new Set(), dirtyPages = new Set(), refreshWaiters = new Map();
    let nativeGesture = null, nativeEndTimer = null, refreshTimer = null, focusSequence = 0, focusState = null, returnPosition = null, focusCancelled = null;
    let rangeEdit = null, rangeDrag = null, rangeEditRequest = 0;
    let reviewParts = [], collecting = false, includeMargins = false;
    const marginBySheet = new WeakMap();
    let inkWidth = 2, inkGesture = null, inkFrame = null, inkEnabled = true, markupGesture = null, rectangleGesture = null, touchPan = null, policyRejected = false;
    const touchPoints = new Map();
    let pinch = null, browserPinch = null, zoomFrame = null, pendingZoom = null, touchUsedPinch = false;
    const policyRejection = '仅用笔标注已开启；当前输入未被浏览器识别为笔。';
    function onStatus(message, error = false) { policyRejected = false; reportStatus(message, error); }
    function acceptedAnnotationInput() {
      if (!policyRejected) return;
      policyRejected = false;
      // The host may have shown a different error since this rejection.
      reportStatus('', false, { clearIf: policyRejection });
    }
    const dom = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };
    root.classList.add('paper-pdf-reader'); root.tabIndex = 0; root.setAttribute('aria-label', 'PDF 连续阅读区域');
    const strip = dom('div', 'pdr-pages'); root.replaceChildren(strip);
    function inputBusy(page, allowPan = false) {
      const editing = [inkGesture, markupGesture, rectangleGesture, nativeGesture, rangeDrag].some(gesture =>
        gesture && (!page || Number(gesture.sheet.dataset.pdfPage) === page ||
          gesture.pages?.includes(page) && slots[page - 1]?.sheet.dataset.loaded === 'true'));
      const touching = !!touchPan || touchPoints.size > 0;
      return editing || !!browserPinch || (touching && !(allowPan && touchPan));
    }
    function waitForInput(page, valid, allowPan = false) {
      if (!valid()) return Promise.resolve(false);
      if (!inputBusy(page, allowPan)) return Promise.resolve(true);
      return new Promise(resolve => inputWaiters.add({ page, valid, allowPan, resolve }));
    }
    function inputEnded() {
      for (const waiter of inputWaiters) if (!waiter.valid() || !inputBusy(waiter.page, waiter.allowPan)) { inputWaiters.delete(waiter); waiter.resolve(waiter.valid()); }
      scheduleRefresh();
    }
    function paintOverlays(onlyPage) {
      for (const layer of root.querySelectorAll('.pdr-ink-overlay')) if (!onlyPage || Number(layer.dataset.pdfPage) === onlyPage) layer.remove();
      for (const batch of overlays.snapshot()) {
        if (batch.paperId !== paperId || onlyPage && batch.page !== onlyPage) continue;
        const slot = slots[batch.page - 1], geometry = pages[batch.page - 1]; if (!slot || !geometry) continue;
        const layer = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); layer.classList.add('pdr-ink-overlay'); layer.dataset.annotationId = batch.annotation_id; layer.dataset.status = batch.status; layer.dataset.pdfPage = String(batch.page);
        layer.setAttribute('viewBox', `0 0 ${geometry.width} ${geometry.height}`); layer.setAttribute('preserveAspectRatio', 'none'); layer.setAttribute('aria-hidden', 'true'); layer.setAttribute('stroke', batch.color); layer.setAttribute('stroke-width', String(batch.width));
        for (const path of batch.paths) { const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline'); line.setAttribute('points', path.map(point => point.join(',')).join(' ')); layer.append(line); }
        slot.sheet.append(layer);
      }
    }
    function setInkOverlays(batches) { overlays.replace(batches); paintOverlays(); traceInk('overlay_update', { paperId, count: overlays.snapshot().length }); return true; }
    function paintInkContext() {
      const context = ink.getContext();
      root.dataset.inkContext = context ? 'linked' : 'free';
      slots.forEach((slot, index) => slot.sheet.classList.toggle('pdr-ink-target', context?.paperId === paperId && context.page === index + 1));
    }
    function paintInk() {
      const draft = ink.preview();
      for (const layer of root.querySelectorAll('.pdr-ink-draft')) if (!draft || draft.paperId !== paperId || Number(layer.dataset.pdfPage) !== draft.page) layer.remove();
      if (!draft || draft.paperId !== paperId) return;
      const sheet = slots[draft.page - 1]?.sheet, geometry = pages[draft.page - 1];
      if (!sheet || !geometry) return;
      let layer = sheet.querySelector('.pdr-ink-draft');
      if (!layer) {
        layer = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); layer.classList.add('pdr-ink-draft'); layer.dataset.pdfPage = String(draft.page);
        layer.setAttribute('viewBox', `0 0 ${geometry.width} ${geometry.height}`); layer.setAttribute('preserveAspectRatio', 'none'); layer.setAttribute('aria-hidden', 'true'); sheet.append(layer);
      }
      layer.setAttribute('stroke', draft.color); layer.setAttribute('stroke-width', String(draft.width));
      while (layer.children.length > draft.paths.length) layer.lastElementChild.remove();
      draft.paths.forEach((path, index) => {
        let line = layer.children[index];
        if (!line) { line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline'); layer.append(line); }
        const points = (path.length === 1 ? [path[0], path[0]] : path).map(point => point.join(',')).join(' ');
        if (line.getAttribute('points') !== points) line.setAttribute('points', points);
      });
    }
    function scheduleInk() {
      if (inkFrame !== null) return;
      inkFrame = window.requestAnimationFrame(() => { inkFrame = null; paintInk(); });
    }
    function inkChanged() { paintInk(); onInkChange(ink.snapshot()); }
    function endInk(cancelled = false, reason = 'pointerup') {
      if (!inkGesture) return false;
      const { pointerId, pointerType } = inkGesture, details = inkDetails(); inkGesture = null;
      const changed = ink.end(cancelled);
      try { if (root.hasPointerCapture?.(pointerId)) root.releasePointerCapture(pointerId); } catch { /* The platform may have released capture already. */ }
      if (inkFrame !== null) { window.cancelAnimationFrame(inkFrame); inkFrame = null; }
      if (changed) inkChanged(); else paintInk();
      traceInk(cancelled ? 'stroke_cancel' : 'stroke_end', { ...details, pointerType, reason, revision: ink.snapshot()?.revision ?? details.revision });
      if (changed && ['pointercancel', 'lostpointercapture', 'pointerleave', 'disabled', 'reader_clear', 'tool_change', 'pen_only'].includes(reason)) onStatus('笔输入中断，已保留刚才画出的部分；可继续书写。');
      inputEnded();
      return changed;
    }
    function appendInk(event) {
      const gesture = inkGesture;
      if (!gesture || gesture.pointerId !== event.pointerId || gesture.limited) return;
      const box = gesture.sheet.getBoundingClientRect();
      let samples = [];
      try { samples = event.getCoalescedEvents?.() || []; } catch { /* Mouse fallback has no coalesced events. */ }
      for (const sample of [...samples, event]) {
        const point = inkPoint(sample, box, gesture.geometry); if (!point) continue;
        try { ink.append(point, event.type === 'pointerup' && sample === event); }
        catch (error) { gesture.limited = true; onStatus(error.message, true); break; }
      }
      scheduleInk();
    }
    function endTouchPan() {
      if (!touchPan) return;
      const pointerId = touchPan.pointerId; touchPan = null;
      try { if (root.hasPointerCapture?.(pointerId)) root.releasePointerCapture(pointerId); } catch { /* Already released by the browser. */ }
      inputEnded();
    }
    function moveTouchPan(event) {
      if (touchPan?.pointerId !== event.pointerId || inkGesture || markupGesture || rectangleGesture) return;
      if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return;
      root.scrollLeft += touchPan.x - event.clientX; root.scrollTop += touchPan.y - event.clientY;
      if (Math.hypot(event.clientX - touchPan.startX, event.clientY - touchPan.startY) > 4) touchPan.moved = true;
      touchPan.x = event.clientX; touchPan.y = event.clientY;
    }
    function zoomAnchor(x, y) {
      const viewport = root.getBoundingClientRect();
      x = Number.isFinite(x) ? x : viewport.left + root.clientWidth / 2;
      y = Number.isFinite(y) ? y : viewport.top + root.clientHeight / 2;
      let page = pageAt(metrics, root.scrollTop + y - viewport.top);
      // In a spread, both pages have the same vertical interval.
      for (const candidate of [page, page + 1]) {
        const box = slots[candidate - 1]?.sheet.getBoundingClientRect();
        if (box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) { page = candidate; break; }
      }
      const box = slots[page - 1]?.sheet.getBoundingClientRect();
      return box?.width && box?.height ? { page, x: (x - box.left) / box.width, y: (y - box.top) / box.height } : null;
    }
    function queueZoom(value, anchor, point) {
      pendingZoom = { value: Math.max(.25, Math.min(4, value)), anchor, point };
      if (zoomFrame !== null) return;
      zoomFrame = window.requestAnimationFrame(() => { zoomFrame = null; flushZoom(); });
    }
    function flushZoom() {
      if (!pendingZoom) return;
      const next = pendingZoom; pendingZoom = null;
      setZoom(next.value, { anchor: next.anchor, point: next.point });
    }
    function beginTouch(event) {
      event.preventDefault(); if (handledTouches.size < 32) handledTouches.add(event.pointerId);
      if (inkGesture) traceInk('input_blocked', { paperId, pointerType: 'touch', reason: 'touch_during_stroke' });
      if (inkGesture || markupGesture || rectangleGesture || nativeGesture || !paperId || !pages.length || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return;
      if (touchPoints.size >= 2) return;
      touchPoints.set(event.pointerId, { x: event.clientX, y: event.clientY });
      try { root.setPointerCapture(event.pointerId); } catch { /* End on leave if capture is unavailable. */ }
      if (touchPoints.size === 1) { touchUsedPinch = false; touchPan = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, moved: false }; }
      else {
        const [a, b] = [...touchPoints.values()], point = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        touchPan = null; touchUsedPinch = true; nativeGesture = null; pendingRange = null; selection = null; lastSelection = ''; window.getSelection()?.removeAllRanges(); onSelection(null);
        pinch = { distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), zoom, anchor: zoomAnchor(point.x, point.y) };
      }
    }
    function moveTouch(event) {
      if (!touchPoints.has(event.pointerId) || inkGesture || markupGesture || rectangleGesture) return;
      if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return;
      touchPoints.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pinch && touchPoints.size === 2) {
        const [a, b] = [...touchPoints.values()], point = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        queueZoom(pinch.zoom * Math.hypot(a.x - b.x, a.y - b.y) / pinch.distance, pinch.anchor, point);
      } else moveTouchPan(event);
    }
    function endTouch(event, cancelled = false) {
      const wasTracked = touchPoints.has(event.pointerId);
      if (wasTracked) { if (!cancelled) moveTouch(event); flushZoom(); touchPoints.delete(event.pointerId); }
      const tap = !cancelled && wasTracked && !touchUsedPinch && !touchPan?.moved && tool === 'note';
      if (touchPan?.pointerId === event.pointerId) touchPan = null;
      if (wasTracked) pinch = null; handledTouches.delete(event.pointerId);
      try { if (root.hasPointerCapture?.(event.pointerId)) root.releasePointerCapture(event.pointerId); } catch { /* Already released. */ }
      if (wasTracked && touchPoints.size === 1) { const [id, p] = [...touchPoints][0]; touchPan = { pointerId: id, x: p.x, y: p.y, startX: p.x, startY: p.y, moved: true }; }
      if (!touchPoints.size) touchUsedPinch = false;
      inputEnded(); return tap;
    }
    function resetTouchZoom() {
      const ids = [...touchPoints.keys()]; touchPoints.clear(); pinch = null; browserPinch = null; touchPan = null; handledTouches.clear(); touchUsedPinch = false;
      if (zoomFrame !== null) window.cancelAnimationFrame(zoomFrame); zoomFrame = null; pendingZoom = null;
      for (const id of ids) try { if (root.hasPointerCapture?.(id)) root.releasePointerCapture(id); } catch { /* Already released. */ }
    }
    function wheel(event) {
      // Trackpad pinch is wheel+ctrl: https://developer.mozilla.org/en-US/docs/Web/API/MouseEvent/ctrlKey
      if (!event.ctrlKey || !pages.length) { userNavigate(event); return; }
      event.preventDefault(); if (inkGesture || markupGesture || rectangleGesture || nativeGesture || browserPinch) return;
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? root.clientHeight : 1);
      if (!Number.isFinite(delta) || !delta) return;
      const point = { x: event.clientX, y: event.clientY };
      queueZoom((pendingZoom?.value ?? zoom) * Math.exp(-Math.max(-100, Math.min(100, delta)) * .01), pendingZoom?.anchor || zoomAnchor(point.x, point.y), point);
    }
    function gestureStart(event) {
      if (!pages.length) return;
      event.preventDefault(); if (inkGesture || markupGesture || rectangleGesture || nativeGesture || touchPoints.size) return;
      flushZoom(); browserPinch = { zoom, scale: Number(event.scale) || 1, anchor: zoomAnchor(event.clientX, event.clientY) };
    }
    function gestureChange(event) {
      if (!pages.length) return;
      event.preventDefault(); if (!browserPinch || inkGesture || markupGesture || rectangleGesture) return;
      const scale = Number(event.scale), box = root.getBoundingClientRect(); if (!Number.isFinite(scale) || scale <= 0) return;
      queueZoom(browserPinch.zoom * scale / browserPinch.scale, browserPinch.anchor, { x: Number.isFinite(event.clientX) ? event.clientX : box.left + root.clientWidth / 2, y: Number.isFinite(event.clientY) ? event.clientY : box.top + root.clientHeight / 2 });
    }
    function gestureEnd(event) { if (pages.length) event.preventDefault(); flushZoom(); browserPinch = null; inputEnded(); }
    function textCaret(sheet, x, y, nearStart = false, wordsOnly = false) {
      const read = (left, top) => {
        let node, offset;
        try {
          const caret = document.caretPositionFromPoint?.(left, top);
          if (caret) { node = caret.offsetNode; offset = caret.offset; }
          else { const range = document.caretRangeFromPoint?.(left, top); node = range?.startContainer; offset = range?.startOffset; }
        } catch { return null; }
        const element = node?.nodeType === 3 ? node.parentElement : node;
        const selector = wordsOnly ? '.pdr-word' : '.pdr-word,.pdf-word-gap';
        return node?.nodeType === 3 && element?.closest?.(selector) && sheet.contains(node) ? { node, offset } : null;
      };
      const exact = read(x, y); if (exact) return exact;
      const words = [...sheet.querySelectorAll('.pdr-word')], boxes = words.map(word => word.getBoundingClientRect());
      const point = nearestTextPosition(boxes, x, y, nearStart ? 18 : Infinity); if (!point) return null;
      const word = words[point.index], measured = read(point.x, point.y);
      if (measured && word.contains(measured.node)) return measured;
      // Some engines resolve empty page space to the layer element. Snap to
      // the nearest measured word edge rather than estimate glyph advances.
      const node = word.querySelector('.pdf-word-text')?.firstChild;
      return node?.nodeType === 3 ? { node, offset: x <= boxes[point.index].left ? 0 : node.textContent.length } : null;
    }
    function startMarkup(event, sheet, append = false) {
      event.preventDefault();
      if (selectionTimer !== null) { window.clearTimeout(selectionTimer); selectionTimer = null; }
      const base = append ? selection : null;
      window.getSelection()?.removeAllRanges(); lastSelection = ''; pendingRange = null;
      markupGesture = { pointerId: event.pointerId, pointerType: event.pointerType, sheet, anchor: textCaret(sheet, event.clientX, event.clientY, true), x: event.clientX, y: event.clientY, dragged: false, append, base };
      try { root.setPointerCapture(event.pointerId); } catch { /* A missed capture is cancelled on leaving the reader. */ }
    }
    function moveMarkup(event) {
      const gesture = markupGesture; if (!gesture || gesture.pointerId !== event.pointerId) return;
      if (!gesture.sheet.isConnected || (gesture.anchor && !gesture.anchor.node.isConnected)) { endMarkup(true); return; }
      if (!gesture.dragged && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) < 3) return;
      gesture.dragged = true;
      const sheet = document.elementFromPoint?.(event.clientX, event.clientY)?.closest?.('.pdr-sheet');
      gesture.invalid = '请将选区终点拖到 PDF 正文。';
      if (!gesture.anchor || !sheet || !root.contains(sheet)) return;
      const selectedPages = pagesBetween(gesture.sheet.dataset.pdfPage, sheet.dataset.pdfPage);
      if (!selectedPages) { gesture.invalid = `一次最多划选 ${MAX_SELECTION_PAGES} 页，请缩小选区。`; return; }
      if (String(gesture.pages) !== String(selectedPages)) {
        gesture.pages = selectedPages;
        updateWindow();
      }
      if (selectedPages.some(page => slots[page - 1]?.sheet.dataset.loaded !== 'true')) {
        gesture.invalid = '选区中的页面仍在载入，请等正文显示后再划选。'; return;
      }
      const focus = textCaret(sheet, event.clientX, event.clientY); if (!focus) return;
      const value = window.getSelection(); if (!value) return;
      try {
        value.setBaseAndExtent(gesture.anchor.node, gesture.anchor.offset, focus.node, focus.offset);
        pendingRange = value.rangeCount ? value.getRangeAt(0).cloneRange() : null;
        gesture.invalid = null;
      } catch { endMarkup(true); }
    }
    function endMarkup(cancelled = false) {
      const gesture = markupGesture; if (!gesture) return null;
      markupGesture = null;
      try { if (root.hasPointerCapture?.(gesture.pointerId)) root.releasePointerCapture(gesture.pointerId); } catch { /* Already released by the platform. */ }
      if (cancelled) { pendingRange = null; lastSelection = ''; window.getSelection()?.removeAllRanges(); }
      inputEnded();
      return gesture;
    }
    // 矩形只圈定当前页的显示坐标；宿主负责保存并在批注栏编辑说明。
    function startRectangle(event, sheet) {
      const page = Number(sheet.dataset.pdfPage), geometry = pages[page - 1];
      const point = inkPoint(event, sheet.getBoundingClientRect(), geometry); if (!point) return;
      event.preventDefault(); window.getSelection()?.removeAllRanges(); selection = null; pendingRange = null; lastSelection = '';
      if (selectionTimer !== null) { window.clearTimeout(selectionTimer); selectionTimer = null; }
      const preview = dom('div', 'pdr-square-draft'); preview.setAttribute('aria-hidden', 'true'); sheet.append(preview);
      rectangleGesture = { pointerId: event.pointerId, pointerType: event.pointerType, sheet, page, geometry, start: point, end: point, color, width: inkWidth, preview };
      paintRectangle(); acceptedAnnotationInput();
      try { root.setPointerCapture(event.pointerId); } catch { /* 离开页面会取消未完成框选。 */ }
      root.focus({ preventScroll: true });
    }
    function paintRectangle() {
      const g = rectangleGesture; if (!g) return;
      const [x0, y0] = g.start, [x1, y1] = g.end, box = g.sheet.getBoundingClientRect();
      Object.assign(g.preview.style, { left: `${Math.min(x0, x1) / g.geometry.width * 100}%`, top: `${Math.min(y0, y1) / g.geometry.height * 100}%`,
        width: `${Math.abs(x1 - x0) / g.geometry.width * 100}%`, height: `${Math.abs(y1 - y0) / g.geometry.height * 100}%`,
        borderColor: g.color, borderWidth: `${Math.max(1, g.width * box.width / g.geometry.width)}px` });
    }
    function moveRectangle(event) {
      const g = rectangleGesture; if (!g || g.pointerId !== event.pointerId) return;
      if (!g.sheet.isConnected) { endRectangle(true); return; }
      const point = inkPoint(event, g.sheet.getBoundingClientRect(), g.geometry); if (!point) return;
      g.end = point; paintRectangle();
    }
    function endRectangle(cancelled = true, event) {
      const g = rectangleGesture; if (!g) return;
      rectangleGesture = null;
      try { if (root.hasPointerCapture?.(g.pointerId)) root.releasePointerCapture(g.pointerId); } catch { /* 已释放。 */ }
      inputEnded();
      if (cancelled || !g.sheet.isConnected || !event || g.pointerId !== event.pointerId) { g.preview.remove(); return; }
      const box = g.sheet.getBoundingClientRect();
      if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY) || event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) { g.preview.remove(); onStatus('请在同一 PDF 页内框选图片或细节。', true); return; }
      const [x0, y0] = g.start, [x1, y1] = g.end;
      if (Math.abs(x1 - x0) < 2 || Math.abs(y1 - y0) < 2 || Math.abs(x1 - x0) / g.geometry.width * box.width < 4 || Math.abs(y1 - y0) / g.geometry.height * box.height < 4) { g.preview.remove(); return; }
      // 松手后保留透明边框，直到宿主完成保存与页刷新，避免写入期间看似消失。
      // 失败由宿主批注栏保留草稿供重试；阅读器不自行重发写入。
      if (lensActive()) { g.preview.remove(); onStatus('镜头模式下不写入批注，请划选文字交给镜头面板。'); return; }
      try {
        const completion = onRectangle({ id: paperId, page: g.page, text: '', rects: [[Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)]] }, { intent: 'square', color: g.color, width: g.width });
        if (completion && typeof completion.then === 'function') void Promise.resolve(completion).catch(error => onStatus(`矩形框未保存：${error.message}`, true)).finally(() => g.preview.remove());
        else g.preview.remove();
      } catch (error) { g.preview.remove(); onStatus(`矩形框未保存：${error.message}`, true); }
    }
    function pointerDown(event) {
      if (event.button > 0 || (event.pointerType === 'mouse' && event.ctrlKey)) return;
      input.observe(event);
      if (!(event.pointerType === 'touch' && (inkGesture || markupGesture || rectangleGesture || nativeGesture))) cancelNavigation();
      const clickedPage = Number(event.target.closest?.('.pdr-sheet')?.dataset.pdfPage);
      if (pages[clickedPage - 1] && clickedPage !== active && !(event.pointerType === 'touch' && (inkGesture || markupGesture || rectangleGesture || nativeGesture))) { active = clickedPage; announce(); }
      if (event.pointerType === 'touch') { beginTouch(event); return; }
      if (['pen', 'mouse'].includes(event.pointerType) && (touchPoints.size || pendingZoom || browserPinch)) { flushZoom(); resetTouchZoom(); }
      const append = !rangeEdit && (event.shiftKey || collecting);
      if (tool === 'select' && append && event.button === 0 && event.isPrimary !== false) {
        const sheet = event.target.closest?.('.pdr-sheet');
        if (sheet && root.contains(sheet) && sheet.dataset.loaded === 'true') startMarkup(event, sheet, true);
        return;
      }
      if (tool === 'select' && event.button === 0 && event.isPrimary !== false) {
        const sheet = event.target.closest?.('.pdr-sheet'); if (sheet && root.contains(sheet)) nativeGesture = { pointerId: event.pointerId, sheet, x: event.clientX, y: event.clientY, dragged: false };
      }
      const annotating = tool === 'ink' || tool === 'square' || MARKUP_TOOLS.has(tool);
      if (annotating && !input.accepts(event)) { event.preventDefault(); onStatus(policyRejection, true); policyRejected = true; traceInk('input_blocked', { paperId, pointerType: event.pointerType, reason: 'pen_only' }); return; }
      if (annotating) endTouchPan();
      pendingRange = null;
      if (tool === 'square') {
        if (!paperId || rectangleGesture || inkGesture || markupGesture || event.isPrimary === false || event.button !== 0) return;
        const sheet = event.target.closest?.('.pdr-sheet');
        if (!sheet || !root.contains(sheet) || sheet.dataset.loaded !== 'true') return;
        startRectangle(event, sheet); return;
      }
      if (MARKUP_TOOLS.has(tool)) {
        if (!paperId || inkGesture || markupGesture || rectangleGesture) return;
        const sheet = event.target.closest?.('.pdr-sheet'); if (!sheet || !root.contains(sheet) || sheet.dataset.loaded !== 'true') return;
        if (event.isPrimary === false || event.button !== 0) return;
        startMarkup(event, sheet, append); acceptedAnnotationInput(); return;
      }
      if (tool !== 'ink') return;
      if (!inkEnabled || !paperId || event.pointerType === 'touch' || event.isPrimary === false || event.button !== 0 || inkGesture) { traceInk('input_blocked', { paperId, pointerType: event.pointerType, reason: !inkEnabled ? 'disabled' : inkGesture ? 'stroke_active' : 'pointer_ineligible' }); return; }
      const sheet = event.target.closest?.('.pdr-sheet'); if (!sheet || !root.contains(sheet) || sheet.dataset.loaded !== 'true') { traceInk('input_blocked', { paperId, pointerType: event.pointerType, reason: 'page_not_ready' }); return; }
      const page = Number(sheet.dataset.pdfPage), geometry = pages[page - 1], point = inkPoint(event, sheet.getBoundingClientRect(), geometry); if (!point) return;
      event.preventDefault(); window.getSelection()?.removeAllRanges(); selection = null; lastSelection = '';
      try {
        if (!ink.start({ paperId, page }, point, { color, width: inkWidth })) return;
        acceptedAnnotationInput();
        inkGesture = { pointerId: event.pointerId, pointerType: event.pointerType, sheet, geometry, limited: false };
        try { root.setPointerCapture(event.pointerId); } catch { /* Leaving the viewport preserves the captured part instead of leaving a stuck gesture. */ }
        traceInk('stroke_start', { ...inkDetails(), pointerType: event.pointerType });
        root.focus({ preventScroll: true }); scheduleInk();
      } catch (error) { traceInk('input_blocked', { ...inkDetails(), pointerType: event.pointerType, reason: 'draft_conflict_or_limit' }); onStatus(error.message, true); }
    }
    function pointerMove(event) {
      if (nativeGesture?.pointerId === event.pointerId && Math.hypot(event.clientX - nativeGesture.x, event.clientY - nativeGesture.y) > 3) nativeGesture.dragged = true;
      if (event.pointerType === 'touch' && handledTouches.has(event.pointerId)) { event.preventDefault(); moveTouch(event); return; }
      if (rectangleGesture?.pointerId === event.pointerId) { input.observe(event); event.preventDefault(); moveRectangle(event); return; }
      if (markupGesture?.pointerId === event.pointerId) { input.observe(event); event.preventDefault(); moveMarkup(event); } else if (inkGesture?.pointerId === event.pointerId) { input.observe(event); event.preventDefault(); appendInk(event); }
    }
    function nativePointerEnded(event) {
      if (nativeGesture?.pointerId !== event.pointerId) return;
      if (event.type !== 'pointerup') { nativeGesture = null; inputEnded(); return; }
      if (nativeEndTimer !== null) return;
      const gesture = nativeGesture;
      nativeEndTimer = window.setTimeout(() => { nativeEndTimer = null; if (nativeGesture === gesture) { captureSelection(); nativeGesture = null; inputEnded(); } }, 0);
    }
    function pointerCancel(event) {
      // A child's lost-capture event bubbles. It must not cancel a pointer that
      // this viewport has just captured (or recaptured) for the same stroke.
      if (event.type === 'lostpointercapture' && (event.target !== root || root.hasPointerCapture?.(event.pointerId))) return;
      nativePointerEnded(event); if (touchPan?.pointerId === event.pointerId) endTouchPan();
      if (event.pointerType === 'touch') { endTouch(event, true); return; }
      if (rectangleGesture?.pointerId === event.pointerId) endRectangle(true);
      if (markupGesture?.pointerId === event.pointerId) endMarkup(true);
      if (inkGesture?.pointerId === event.pointerId) endInk(false, event.type);
    }
    function pointerLeave(event) { if (root.hasPointerCapture?.(event.pointerId)) return; if (event.pointerType === 'touch') { endTouch(event, true); return; } if (touchPan?.pointerId === event.pointerId) endTouchPan(); if (rectangleGesture?.pointerId === event.pointerId) endRectangle(true); if (markupGesture?.pointerId === event.pointerId) endMarkup(true); if (inkGesture?.pointerId === event.pointerId) endInk(false, 'pointerleave'); }
    function undoInk() { if (!inkEnabled) return false; if (inkGesture) { endInk(true, 'undo'); return true; } const changed = ink.undo(); if (changed) inkChanged(); return changed; }
    function clearInk(expectedRevision) { if (expectedRevision !== undefined && expectedRevision !== ink.snapshot()?.revision) { traceInk('draft_clear', { ...inkDetails(), reason: 'revision_mismatch' }); return false; } const details = inkDetails(); endInk(true, 'clear'); const cleared = ink.clear(expectedRevision); if (cleared) inkChanged(); traceInk('draft_clear', { ...details, reason: cleared ? 'explicit_clear' : 'revision_mismatch' }); return cleared; }
    function restoreInkDraft(value) { const restored = ink.restore(value); if (restored) { paintInkContext(); inkChanged(); traceInk('draft_restore', inkDetails()); } return restored; }
    function setInkContext(value) { const context = ink.setContext(value); paintInkContext(); return context; }
    function setInkEnabled(value) { const next = !!value; inkEnabled = next; if (!next) { endInk(false, 'disabled'); inkEnabled = false; } }
    function setPenOnly(value) { if (value) { if (inkGesture && inkGesture.pointerType !== 'pen') endInk(false, 'pen_only'); if (markupGesture && markupGesture.pointerType !== 'pen') endMarkup(true); if (rectangleGesture && rectangleGesture.pointerType !== 'pen') endRectangle(true); } return input.setPenOnly(value); }
    const current = (id, ticket) => !disposed && id === paperId && id === getPaper()?.id && ticket === generation;
    function isTransientBusy(error) {
      const message = String(error?.message || error || '');
      return error?.status === 429 || error?.code === 'WORKER_QUEUE_FULL' || /已有请求正在处理，请稍后重试|文献处理队列已满|Too Many Requests/i.test(message);
    }
    const busyDelay = ms => new Promise(resolve => { const timerFn = typeof setTimeout === 'function' ? setTimeout : window.setTimeout; timerFn(resolve, ms); });
    function request(action, args, valid) {
      const task = transport.catch(() => {}).then(async () => {
        const delays = [250, 500, 850, 1300, 1900, 2600];
        for (let attempt = 0; ; attempt++) {
          if (!valid()) return null;
          try { return await api(action, args); }
          catch (error) {
            if (attempt >= delays.length || !isTransientBusy(error) || !valid()) throw error;
            await busyDelay(delays[attempt] + Math.floor(Math.random() * 220));
          }
        }
      });
      transport = task.catch(() => {}); return task;
    }
    // 显示尺寸跟随阅读区；像素／内存上限由 scaleFor 单独约束。
    const fitWidth = () => Math.max(1, ((root.clientWidth || 664) - PADDING * 2 - (layout === 'spread' ? GAP : 0)) / (layout === 'spread' ? 2 : 1));
    let lensLocal = null, smartFit = false, smartMargins = null, smartMarginTried = false;
    const fallbackMargins = () => window.PaperReaderModes?.fallbackSmartMargins?.() || { left: 0.0652, right: 0.0652, scale: 1.15, fallback: true };
    const smartFactor = () => smartFit ? (smartMargins?.scale || 1.15) : 1;
    const layoutTargetWidth = () => Math.max(1, fitWidth() * zoom * smartFactor());
    function lensActive() {
      if (lensLocal !== null) return lensLocal;
      try { return Boolean(isLensActive?.()); } catch { return false; }
    }
    function setLensActive(value) {
      lensLocal = value === null || value === undefined ? null : Boolean(value);
      root.classList.toggle('pdr-lens-mode', lensActive());
      if (lensActive() && tool !== 'select') setTool('select');
      return lensActive();
    }
    function positionSmartFit() {
      if (!smartFit || !pages.length) return;
      const slot = slots[active - 1]?.outer || slots[0]?.outer;
      if (!slot) return;
      const ratio = smartMargins || fallbackMargins();
      const centerInPage = (0.5 + (ratio.left - ratio.right) / 2) * layoutWidth;
      const slotRect = slot.getBoundingClientRect?.(), rootRect = root.getBoundingClientRect?.();
      const slotLeftInContent = slotRect && rootRect && slotRect.width ? slotRect.left - rootRect.left + root.scrollLeft : (active - 1) * (layoutWidth + GAP);
      root.scrollLeft = Math.max(0, Math.round(slotLeftInContent + centerInPage - (root.clientWidth || 664) / 2));
    }
    function tryEstimateSmartMargins() {
      if (!smartFit || smartMarginTried || typeof document === 'undefined' || typeof document.createElement !== 'function') return;
      smartMarginTried = true;
      for (const slot of slots) {
        const img = slot.sheet?.querySelector?.('.pdr-page-image');
        if (!img || !img.naturalWidth || !img.naturalHeight) continue;
        try {
          const sw = 120, sh = Math.max(8, Math.min(240, Math.round(sw * img.naturalHeight / img.naturalWidth)));
          const canvas = document.createElement('canvas'); canvas.width = sw; canvas.height = sh;
          const ctx = canvas.getContext('2d'); if (!ctx) break;
          ctx.drawImage(img, 0, 0, sw, sh);
          const pixels = ctx.getImageData(0, 0, sw, sh).data;
          const estimate = window.PaperReaderModes?.estimateInkMargins?.(pixels, sw, sh);
          smartMargins = estimate || fallbackMargins();
          smartMargins.estimated = Boolean(estimate);
          if (smartFit) { resize(); positionSmartFit(); }
          return;
        } catch { smartMargins = fallbackMargins(); return; }
      }
    }
    function setSmartFit(value) {
      const next = Boolean(value);
      if (next === smartFit) return smartFit;
      smartFit = next;
      root.classList.toggle('pdr-smart-fit', smartFit);
      root.setAttribute('data-smart-fit', String(smartFit));
      smartMarginTried = false;
      if (!smartFit) { smartMargins = null; resize(); root.scrollLeft = 0; }
      else {
        if (!smartMargins) smartMargins = fallbackMargins();
        tryEstimateSmartMargins();
        resize(); positionSmartFit();
      }
      onZoomChange(zoom);
      return smartFit;
    }
    const residentLimit = () => layout === 'spread' ? MAX_SPREAD_RESIDENT : MAX_RESIDENT;
    const loadWindowLimit = () => layout === 'spread' ? 6 : 5;
    const wantedPages = priority => {
      const base = visibleWindow(metrics, root.scrollTop, root.clientHeight, priority, layout);
      const anchor = priority || pageAt(metrics, root.scrollTop + Math.max(1, root.clientHeight) * .35), extra = [];
      const ahead = layout === 'spread' ? 3 : 3, behind = 1;
      for (let offset = 1; offset <= ahead; offset++) extra.push(anchor + offset * (layout === 'spread' ? 2 : 1));
      for (let offset = 1; offset <= behind; offset++) extra.push(anchor - offset * (layout === 'spread' ? 2 : 1));
      const merged = [...new Set([...base, ...extra.filter(page => page >= 1 && page <= metrics.length)])];
      return merged.slice(0, Math.max(base.length, loadWindowLimit()));
    };
    function scaleFor(page) { const geometry = pages[page - 1]; return Math.min(rasterCaps.get(page) || 8, 8, Math.sqrt(16000000 / (geometry.width * geometry.height)), 8192 / geometry.width, 8192 / geometry.height, Math.max(.2, layoutWidth / geometry.width * Math.min(3, window.devicePixelRatio || 1))); }
    function announce(loaded = queue.snapshot().residents.includes(active) && slots[active - 1]?.sheet.dataset.loaded === 'true') { const geometry = pages[active - 1]; if (geometry) onActivePage(active, { paperId, pageCount: pages.length, width: geometry.width, height: geometry.height, loaded }); }
    function placeholder(page, message = '滚动到这里时载入', error = false) {
      const slot = slots[page - 1]; if (!slot) return;
      if (markupGesture?.sheet === slot.sheet) endMarkup(true);
      if (rectangleGesture?.sheet === slot.sheet) endRectangle(true);
      if (rangeEdit?.page === page) {
        endRangeDrag();
        Object.assign(rangeEdit, { layer: null, spans: null, handles: null, previewLayer: null });
      }
      renderedScales.delete(page); pageAnnotations.delete(page); pageLinks.delete(page);
      marginBySheet.delete(slot.sheet);
      overlays.forget(paperId, page);
      for (const image of slot.sheet.querySelectorAll('img')) image.removeAttribute('src');
      const note = dom('div', `pdr-placeholder${error ? ' pdr-error' : ''}`); note.append(dom('span', '', message));
      if (error) { const retry = dom('button', 'button subtle', '重试此页'); retry.type = 'button'; retry.dataset.retryPage = String(page); note.append(retry); }
      slot.sheet.replaceChildren(note); slot.sheet.dataset.loaded = 'false'; slot.sheet.setAttribute('aria-busy', 'false'); slot.sheet.removeAttribute('data-loading');
      if (ink.preview()?.paperId === paperId && ink.preview()?.page === page) paintInk();
      paintOverlays(page);
    }
    function pageLoading(page, loading) {
      const sheet = slots[page - 1]?.sheet; if (!sheet) return;
      sheet.setAttribute('aria-busy', String(loading)); sheet.dataset.loading = String(loading);
      for (const previous of sheet.querySelectorAll('.pdr-loading-indicator')) previous.remove();
      if (!loading) return;
      const indicator = dom('div', 'pdr-loading-indicator'); indicator.setAttribute('role', 'status');
      indicator.append(dom('span', 'pdr-spinner'), dom('span', '', `正在载入第 ${page} 页…`));
      sheet.append(indicator);
    }
    function arrangeSlots() {
      root.dataset.layout = layout;
      if (layout !== 'spread') { strip.replaceChildren(...slots.map(slot => slot.outer)); return; }
      const rows = [];
      for (let index = 0; index < slots.length; index += 2) {
        const row = dom('div', 'pdr-spread'); row.append(...slots.slice(index, index + 2).map(slot => slot.outer)); rows.push(row);
      }
      strip.replaceChildren(...rows);
    }
    function sizeSlots(width) {
      layoutWidth = width; metrics = pageMetrics(pages, width, layout);
      for (const metric of metrics) { const slot = slots[metric.page - 1]; slot.outer.style.width = `${width}px`; slot.outer.style.height = `${metric.height}px`; slot.sheet.style.height = `${metric.height - CAPTION}px`; }
      for (const row of strip.querySelectorAll('.pdr-spread')) row.style.width = `${width * 2 + GAP}px`;
    }
    /** One invisible text run per raster word.
     *
     * The run's glyph advance is fitted to the word's own box afterwards
     * (fitWordLayer), so the selectable layer sits exactly over the raster:
     * dragging a visible word hits that word, and the highlight covers the same
     * glyphs. The separator space stays inside the run (it keeps cross-word
     * selection continuous) but outside the fitted inline box, so releasing the
     * pointer in a gap never reaches into the following word. */
    function renderWords(sheet, words, geometry) {
      const layer = dom('div', 'word-layer pdr-word-layer'); layer.dataset.pdfPage = String(geometry.page); layer.setAttribute('aria-label', `PDF 第 ${geometry.page} 页可选文字`);
      const fragment = document.createDocumentFragment(), factor = layoutWidth / geometry.width;
      const margins = marginLines(words, geometry.height), spans = new Map();
      const marginWords = new Set(margins.flatMap(line => line.words));
      marginBySheet.set(sheet, { margins, spans });
      let previous = null, lineLast = null;
      const mathLines = new Set(words.filter(word => Array.isArray(word) && Number.isFinite(word[1]) && typeof word[4] === 'string' && /[=+×÷∑∏√∫∂≤≥≠∞^_{}]/.test(word[4])).map(word => Math.round(word[1] * 2)));
      const flushTrailing = () => { if (!lineLast) return; const width = Math.max(6, (lineLast.y1 - lineLast.y0) * .6); fragment.append(gapRun(lineLast.x1, lineLast.x1 + width, lineLast.y0, lineLast.y1, geometry, factor)); lineLast = null; };
      for (const word of words) {
        if (!Array.isArray(word) || word.length < 5 || !word.slice(0, 4).every(Number.isFinite) || typeof word[4] !== 'string') continue;
        const [x0, y0, x1, y1, text] = word;
        if (x1 <= x0 || y1 <= y0 || x0 < -1 || y0 < -1 || x1 > geometry.width + 1 || y1 > geometry.height + 1) { previous = null; flushTrailing(); continue; }
        const span = dom('span', 'pdf-word pdr-word'); span.dataset.rect = JSON.stringify([x0, y0, x1, y1]); span.dataset.pdfPage = String(geometry.page); span.dataset.height = String(y1 - y0);
        if (marginWords.has(word)) spans.set(word, span);
        const run = dom('i', 'pdf-word-text', text);
        const prefix = !mathLines.has(Math.round(y0 * 2)) && bionicPrefix(text);
        if (prefix) span.dataset.bionicPrefix = JSON.stringify(prefix);
        span.append(run);
        Object.assign(span.style, { left: `${x0 / geometry.width * 100}%`, top: `${y0 / geometry.height * 100}%`, width: `${(x1 - x0) / geometry.width * 100}%`, height: `${(y1 - y0) / geometry.height * 100}%`, fontSize: `${(y1 - y0) * factor}px` });
        // The separator space gets its own run over the real gap. Without it a
        // pointer released between two words hits the bare layer, where the
        // browser resolves the caret to the layer instead of the previous word.
        if (previous && Math.abs(previous.y0 - y0) < .5) {
          if (x0 - previous.x1 > .5) fragment.append(gapRun(previous.x1, x0, y0, y1, geometry, factor));
        } else flushTrailing();
        fragment.append(span);
        previous = { x1, y0, y1 }; lineLast = { x1, y0, y1 };
      }
      flushTrailing();
      layer.append(fragment); sheet.append(layer); fitWordLayer(layer); paintBionicLayer(sheet, geometry);
    }
    /** 用原页像素作局部膨胀，避免估计字体覆盖、重复文字与光标节点变化。
     * 前缀宽度沿用可选文字层的逐词拟合；无法测量的词保留原样。 */
    function paintBionicLayer(sheet, geometry) {
      sheet.querySelector('.pdr-bionic-layer')?.remove();
      if (!readingAppearance.bionic || !geometry) return;
      const image = sheet.querySelector('.pdr-page-image');
      if (!image?.src) return;
      const paths = [];
      for (const span of sheet.querySelectorAll('.pdr-word[data-bionic-prefix]')) {
        const run = span.querySelector('.pdf-word-text'), node = run?.firstChild;
        if (node?.nodeType !== 3) continue;
        const [start, end] = JSON.parse(span.dataset.bionicPrefix), [x0, y0, x1, y1] = JSON.parse(span.dataset.rect);
        try {
          const range = document.createRange(); range.selectNodeContents(run);
          const full = range.getBoundingClientRect().width;
          if (!(full > 0)) continue;
          range.setStart(node, 0); range.setEnd(node, start); const leading = range.getBoundingClientRect().width;
          range.setEnd(node, end); const prefix = range.getBoundingClientRect().width;
          const left = x0 + (x1 - x0) * Math.max(0, Math.min(1, leading / full)), right = x0 + (x1 - x0) * Math.max(0, Math.min(1, prefix / full));
          if (right > left) paths.push(`M${left.toFixed(3)} ${y0}H${right.toFixed(3)}V${y1}H${left.toFixed(3)}Z`);
        } catch { /* 无文字测量能力时保留原页，不假造字形或区域。 */ }
      }
      if (!paths.length) return;
      const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), defs = document.createElementNS(ns, 'defs');
      const clip = document.createElementNS(ns, 'clipPath'), path = document.createElementNS(ns, 'path'), filter = document.createElementNS(ns, 'filter'), morphology = document.createElementNS(ns, 'feMorphology');
      const key = `pdr-bionic-${appearanceId}-${geometry.page}`, copy = document.createElementNS(ns, 'image'), group = document.createElementNS(ns, 'g');
      svg.classList.add('pdr-bionic-layer'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false'); svg.setAttribute('viewBox', `0 0 ${geometry.width} ${geometry.height}`); svg.setAttribute('preserveAspectRatio', 'none'); svg.dataset.bionicWords = String(paths.length);
      clip.id = `${key}-clip`; clip.setAttribute('clipPathUnits', 'userSpaceOnUse'); path.setAttribute('d', paths.join('')); clip.append(path);
      filter.id = `${key}-bold`; filter.setAttribute('color-interpolation-filters', 'sRGB'); filter.setAttribute('x', '0'); filter.setAttribute('y', '0'); filter.setAttribute('width', '100%'); filter.setAttribute('height', '100%');
      morphology.setAttribute('operator', 'erode'); morphology.setAttribute('radius', String(Math.max(.22, .6 / Math.max(.01, layoutWidth / geometry.width)))); filter.append(morphology); defs.append(clip, filter);
      copy.setAttribute('href', image.src); copy.setAttribute('width', String(geometry.width)); copy.setAttribute('height', String(geometry.height)); copy.setAttribute('preserveAspectRatio', 'none'); copy.setAttribute('filter', `url(#${key}-bold)`);
      group.setAttribute('clip-path', `url(#${key}-clip)`); group.append(copy); svg.append(defs, group); sheet.append(svg);
    }
    function setReadingAppearance(value = {}) {
      const next = { ...readingAppearance };
      for (const key of ['darkPdf', 'bionic']) if (typeof value[key] === 'boolean') next[key] = value[key];
      const changed = next.bionic !== readingAppearance.bionic;
      readingAppearance = next;
      root.classList.toggle('pdr-dark-pdf', next.darkPdf); root.classList.toggle('pdr-bionic', next.bionic);
      if (changed) for (const page of queue.snapshot().residents) paintBionicLayer(slots[page - 1].sheet, pages[page - 1]);
      return { ...readingAppearance };
    }
    function renderInternalLinks(sheet, page, values, geometry) {
      const links = normalizeInternalLinks(values, geometry, pages); pageLinks.set(page, links);
      links.forEach((link, index) => {
        // Pointer events pass through to the text layer so dragging still selects
        // words. Keyboard users get the same destination through a focusable link.
        const node = dom('button', 'pdr-internal-link'); node.type = 'button';
        node.dataset.internalLink = String(index); node.dataset.sourcePage = String(page);
        node.setAttribute('role', 'link'); node.setAttribute('aria-label', `跳转到 PDF 第 ${link.page} 页引用位置`);
        Object.assign(node.style, { left: `${link.rect[0] / geometry.width * 100}%`, top: `${link.rect[1] / geometry.height * 100}%`, width: `${(link.rect[2] - link.rect[0]) / geometry.width * 100}%`, height: `${(link.rect[3] - link.rect[1]) / geometry.height * 100}%` });
        sheet.append(node);
      });
    }
    /** Fit each text run to its word box so the invisible layer matches the raster.
     * A run that cannot be measured keeps its natural width. */
    function fitWordLayer(layer) {
      if (!layer) return;
      const fits = [];
      for (const span of layer.querySelectorAll('.pdr-word')) {
        const run = span.querySelector('.pdf-word-text');
        if (!run) continue;
        const fitted = Number(span.dataset.textScale), previousScale = Number.isFinite(fitted) && fitted > 0 ? fitted : 1;
        const box = span.getBoundingClientRect().width, natural = textWidth(run) / previousScale;
        const scale = box > 0 && natural > 0 ? Math.min(4, Math.max(.25, box / natural)) : 1;
        fits.push({ run, span, scale });
      }
      // Read all glyph geometry before applying transforms. Interleaving these
      // writes with thousands of Range reads forces repeated browser layout.
      for (const { run, span, scale } of fits) { run.style.transform = `scaleX(${scale})`; span.dataset.textScale = String(scale); }
    }
    /** A space run covering one real inter-word gap, positioned like its neighbours. */
    function gapRun(left, right, y0, y1, geometry, factor) {
      const gap = dom('span', 'pdf-word-gap', ' ');
      gap.style.left = `${left / geometry.width * 100}%`;
      gap.style.top = `${y0 / geometry.height * 100}%`;
      gap.style.width = `${(right - left) / geometry.width * 100}%`;
      gap.style.height = `${(y1 - y0) / geometry.height * 100}%`;
      gap.style.fontSize = `${(y1 - y0) * factor}px`;
      return gap;
    }
    function textWidth(run) {
      try { const range = document.createRange(); range.selectNodeContents(run); const rect = range.getBoundingClientRect(); return rect.width; } catch { return 0; }
    }
    const rasterCache = new Map();
    let rasterCacheChars = 0;
    const RASTER_CACHE_MAX_ENTRIES = 28, RASTER_CACHE_MAX_CHARS = 36_000_000;
    function clearRasterCache() { rasterCache.clear(); rasterCacheChars = 0; }
    function readRasterCache(key) {
      const entry = rasterCache.get(key);
      if (!entry) return null;
      rasterCache.delete(key); rasterCache.set(key, entry);
      return entry.result;
    }
    function writeRasterCache(key, result) {
      if (!result || typeof result.image !== 'string') return;
      const chars = result.image.length + (result.words?.length || 0) * 120 + 4096;
      if (chars > RASTER_CACHE_MAX_CHARS) return;
      const existing = rasterCache.get(key);
      if (existing) { rasterCacheChars -= existing.chars; rasterCache.delete(key); }
      rasterCache.set(key, { result, chars }); rasterCacheChars += chars;
      while (rasterCache.size > RASTER_CACHE_MAX_ENTRIES || rasterCacheChars > RASTER_CACHE_MAX_CHARS) {
        const oldest = rasterCache.keys().next().value;
        if (oldest === undefined) break;
        rasterCacheChars -= rasterCache.get(oldest).chars; rasterCache.delete(oldest);
      }
    }
    const queue = createPageWindow({
      maxResident: residentLimit,
      maxWanted: loadWindowLimit,
      load: job => {
        const ticket = generation, scale = scaleFor(job.page); job.requestedScale = scale; job.loadingTicket = ticket;
        const cached = readRasterCache(`${job.id}:${job.page}:${scale}:${job.revision}`);
        if (cached) return cached;
        pageLoading(job.page, true);
        if (initialPage?.page === job.page) { const result = initialPage; initialPage = null; job.requestedScale = result.scale; return result; }
        return request('page', { id: job.id, page: job.page, scale }, () => current(job.id, ticket));
      },
      async install(page, result, job) {
        const ticket = generation, id = paperId;
        const geometry = pages[page - 1];
        if (!result || result.page !== page || result.page_count !== pages.length || Math.abs(result.width - geometry.width) > .1 || Math.abs(result.height - geometry.height) > .1 || typeof result.image !== 'string' || result.image.length > 24 * 1024 * 1024 || !Array.isArray(result.words) || result.words.length > 20000 || (result.annotations !== undefined && (!Array.isArray(result.annotations) || result.annotations.length > 1000))) throw new Error('页面内容或尺寸已改变，请重新打开 PDF 后重试。');
        writeRasterCache(`${id}:${page}:${job.requestedScale}:${job.revision}`, result);
        const sheet = slots[page - 1].sheet, image = dom('img', 'pdr-page-image');
        image.alt = `PDF 第 ${page} 页`; image.draggable = false; image.decoding = 'async'; image.dataset.pdfPage = String(page); image.src = `data:image/png;base64,${result.image}`;
        if (image.decode) await image.decode();
        const valid = () => current(id, ticket) && job.current();
        // A first paint can arrive during a scroll gesture. Replacing an
        // existing raster and selection layer still waits for input to end.
        const allowPan = sheet.dataset.loaded !== 'true';
        if (valid() && inputBusy(page, allowPan)) traceInk('page_defer', { paperId: id, page, reason: 'active_input' });
        if (!await waitForInput(page, valid, allowPan) || !valid()) return;
        sheet.replaceChildren(image); renderWords(sheet, result.words, geometry); renderInternalLinks(sheet, page, result.internal_links, geometry); sheet.dataset.loaded = 'true'; pageLoading(page, false); paintInk();
        // Saved annotations travel with the page payload so clicks can link the
        // raster markup to its rail entry without a second catalogue read.
        pageAnnotations.set(page, (result.annotations || []).filter(annotation => annotation && typeof annotation.id === 'string' && Array.isArray(annotation.rects) && annotation.rects.some(rect => Array.isArray(rect) && rect.length >= 4)));
        const rasterIds = (result.annotations || []).map(annotation => annotation?.id).filter(value => typeof value === 'string'), retired = overlays.forPage(id, page).filter(batch => rasterIds.includes(batch.annotation_id));
        overlays.confirm(id, page, rasterIds); paintOverlays(page); paintFocus(); paintSelectionDraft(page);
        if (rangeEdit?.page === page) paintRangeEdit();
        if (smartFit && !smartMarginTried) tryEstimateSmartMargins();
        traceInk('page_install', { paperId: id, page, count: rasterIds.length });
        for (const batch of retired) traceInk('overlay_retire', { paperId: id, page, annotationId: batch.annotation_id, reason: 'raster_confirmed' });
        renderedScales.set(page, Number.isFinite(result.scale) && result.scale > 0 ? result.scale : job.requestedScale);
        if (result.byte_limited && Number.isFinite(result.scale) && result.scale > 0) rasterCaps.set(page, result.scale);
        if (!current(id, ticket) || !sheet.contains(image)) return;
        if (page === active) {
          announce(true);
          const limited = layoutWidth / geometry.width * Math.min(3, window.devicePixelRatio || 1) > scaleFor(page) * 1.02;
          const text = result.words_truncated ? '这一页的可选文字超过上限，仅显示部分文字层。' : result.words.length ? '' : '本页没有可选文字。';
          reportStatus([text, limited ? '当前放大已达单页清晰度上限。' : ''].filter(Boolean).join(' '), false, {scope:'page'});
        }
      },
      evict: page => placeholder(page),
      onError: (page, error, info) => { if (!info?.preserved) placeholder(page, `第 ${page} 页读取失败：${error.message}`, true); if (page === active) onStatus(error.message, true); },
      onSettled: (page, job) => { if (current(job.id, job.loadingTicket)) pageLoading(page, false); },
    });
    function updateWindow(priority) {
      if (!pages.length || disposed || root.clientHeight <= 0) return;
      const pinned = Number(priority || jumpTarget);
      const row = pinned >= 1 && pinned <= metrics.length ? Math.trunc(pinned) : pageAt(metrics, root.scrollTop + root.clientHeight * .35);
      const next = layout === 'spread' && metrics[active - 1]?.rowStart === row ? active : row;
      if (next !== active) { active = next; announce(); }
      const gesture = inkGesture || markupGesture || rectangleGesture || nativeGesture || rangeDrag;
      const busyPage = Number(gesture?.sheet.dataset.pdfPage);
      const wanted = wantedPages(priority || jumpTarget);
      queue.want(gesture?.pages ? [...gesture.pages, ...wanted] : busyPage ? [busyPage, ...wanted] : wanted);
      inputEnded();
    }
    function scroll() { if (frame !== null) return; frame = window.requestAnimationFrame(() => { frame = null; updateWindow(); }); }
    function resize(anchor) {
      if (!pages.length || root.clientWidth <= 0 || disposed) return;
      const width = layoutTargetWidth();
      if (Math.abs(width - layoutWidth) < 1) { updateWindow(); if (smartFit) positionSmartFit(); return; }
      if (rectangleGesture) endRectangle(true);
      const oldPage = anchor?.page || pageAt(metrics, root.scrollTop), previous = metrics[oldPage - 1], fraction = anchor?.fraction ?? (previous ? (root.scrollTop - previous.top) / previous.height : 0);
      sizeSlots(width);
      for (const page of queue.snapshot().residents) {
        const sheet = slots[page - 1].sheet, factor = width / pages[page - 1].width;
        for (const span of sheet.querySelectorAll('.pdr-word')) span.style.fontSize = `${Number(span.dataset.height) * factor}px`;
        fitWordLayer(sheet.querySelector('.pdr-word-layer'));
        paintBionicLayer(sheet, pages[page - 1]);
      }
      if (previous) root.scrollTop = metrics[oldPage - 1].top + fraction * metrics[oldPage - 1].height;
      if (smartFit) positionSmartFit();
      updateWindow();
      // Keep fit-width text sharp after expanding the pane, and release an
      // unnecessarily large raster after shrinking. Coalesce sidebar dragging.
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        resizeTimer = null;
        for (const page of queue.snapshot().residents) {
          const rendered = renderedScales.get(page), desired = scaleFor(page);
          if (rendered && (desired > rendered * 1.1 || desired < rendered * .65)) void refresh(page, { defer: true });
        }
      }, 120);
    }
    function clear() {
      // The draft belongs to its original paper/page, not to the disposable
      // raster window. The caller offers save/discard before leaving the page.
      endInk(false, 'reader_clear'); endMarkup(true); endRectangle(true); endRangeEdit(); clearSelectionDraft(); resetTouchZoom(); nativeGesture = null; returnPosition = null; cancelNavigation(); overlays.clearRasters();
      ++generation; paperId = null; jumpTarget = null; selection = null; lastSelection = ''; clearRasterCache(); queue.reset(null); renderedScales.clear(); rasterCaps.clear(); pageAnnotations.clear(); pageLinks.clear(); pages = []; metrics = []; slots = []; active = 1; layoutWidth = 0; layoutPromise = null; initialPage = null; strip.replaceChildren(); root.scrollTop = 0; root.setAttribute('aria-busy', 'false');
      if (frame !== null) { window.cancelAnimationFrame(frame); frame = null; } if (selectionTimer !== null) { window.clearTimeout(selectionTimer); selectionTimer = null; }
      if (resizeTimer !== null) { window.clearTimeout(resizeTimer); resizeTimer = null; }
      if (flashTimer !== null) { window.clearTimeout(flashTimer); flashTimer = null; }
      if (refreshTimer !== null) { window.clearTimeout(refreshTimer); refreshTimer = null; }
      if (nativeEndTimer !== null) { window.clearTimeout(nativeEndTimer); nativeEndTimer = null; }
      dirtyPages.clear(); for (const list of refreshWaiters.values()) for (const waiter of list) waiter.resolve(false); refreshWaiters.clear(); inputEnded(); emitFocus();
    }
    async function open(paper, { page = 1 } = {}) {
      clear(); if (!paper?.id || !paper.pdf || disposed) return false;
      paperId = paper.id; clearRasterCache(); queue.reset(paperId); const id = paperId, ticket = generation; reportStatus('正在载入 PDF 首屏…', false, {scope:'page'});
      root.setAttribute('aria-busy', 'true');
      const loading = dom('div', 'pdr-placeholder pdr-initial-loading'); loading.setAttribute('role', 'status'); loading.append(dom('span', 'pdr-spinner'), dom('span', '', '正在准备连续阅读…')); strip.append(loading);
      layoutPromise = (async () => {
        try {
          smartMargins = null; smartMarginTried = false;
        const first = await request('page', { id, page: Math.max(1, Math.trunc(Number(page)) || 1), include_layout: true, render_width: Math.max(1, layoutTargetWidth() * Math.min(3, window.devicePixelRatio || 1)) }, () => current(id, ticket)); if (!current(id, ticket)) return false;
          pages = validateLayout(first?.layout); initialPage = first;
          slots = pages.map(geometry => { const outer = dom('section', 'pdr-page-slot'); outer.dataset.pdfPage = String(geometry.page); outer.setAttribute('aria-label', `PDF 第 ${geometry.page} 页`); const caption = dom('div', 'pdr-page-caption', `${geometry.page} / ${pages.length}`), sheet = dom('div', 'pdr-sheet'); sheet.dataset.pdfPage = String(geometry.page); outer.append(caption, sheet); return { outer, sheet }; });
          arrangeSlots(); paintInkContext(); for (const geometry of pages) placeholder(geometry.page);
          sizeSlots(layoutTargetWidth());
          active = Math.max(1, Math.min(pages.length, Math.trunc(Number(page)) || 1)); root.setAttribute('aria-busy', 'false'); announce(false); return true;
        } catch (error) {
          if (current(id, ticket)) {
            root.setAttribute('aria-busy', 'false'); initialPage = null;
            const failure = dom('div', 'pdr-layout-error'); failure.setAttribute('role', 'alert'); failure.append(dom('p', '', `PDF 连续阅读暂不可用：${error.message}`));
            const retry = dom('button', 'button subtle', '重新载入 PDF'); retry.type = 'button'; retry.dataset.retryDocument = String(page); failure.append(retry); strip.replaceChildren(failure); onStatus(error.message, true);
          }
          throw error;
        }
      })();
      if (!await layoutPromise || !current(id, ticket)) return false;
      return goTo(page);
    }
    async function goTo(value) {
      cancelNavigation();
      const id = paperId, ticket = generation;
      if (layoutPromise && !pages.length) { if (!await layoutPromise || !current(id, ticket)) return false; }
      if (!pages.length) return false;
      const page = Math.max(1, Math.min(pages.length, Math.trunc(Number(value)) || 1));
      if (markupGesture && Number(markupGesture.sheet.dataset.pdfPage) !== page) endMarkup(true);
      if (rectangleGesture) endRectangle(true);
      jumpTarget = page; active = page; root.scrollTop = Math.max(0, metrics[page - 1].top - PADDING);
      if (layout === 'spread') {
        const sheet = slots[page - 1].sheet.getBoundingClientRect(), viewport = root.getBoundingClientRect();
        const left = root.scrollLeft + sheet.left - viewport.left - (root.clientLeft || 0);
        root.scrollLeft = minimumScroll(left, left + sheet.width, root.scrollLeft, root.clientWidth, 0);
      }
      announce(); queue.want(wantedPages(page));
      try { return await queue.ready(page); }
      finally { if (current(id, ticket) && jumpTarget === page) { jumpTarget = null; updateWindow(page); } }
    }
    function pageVisible(page) { const metric = metrics[page - 1]; return !!metric && metric.top + metric.height > root.scrollTop && metric.top < root.scrollTop + root.clientHeight; }
    function scheduleRefresh(delay = 240) { if (!dirtyPages.size || refreshTimer !== null || disposed) return; refreshTimer = window.setTimeout(() => { refreshTimer = null; flushRefresh(); }, delay); }
    function flushRefresh() {
      if (disposed) return;
      if (inputBusy()) { for (const page of dirtyPages) if (pageVisible(page)) traceInk('page_defer', { paperId, page, reason: 'active_input' }); return; }
      for (const page of dirtyPages) {
        if (!pageVisible(page) || !queue.snapshot().wanted.includes(page)) continue;
        dirtyPages.delete(page); queue.invalidate(page, { preserve: true });
        const list = refreshWaiters.get(page) || []; refreshWaiters.delete(page);
        void queue.ready(page).then(value => { for (const waiter of list) waiter.resolve(value); }, error => { for (const waiter of list) waiter.reject(error); });
      }
    }
    async function refresh(value = active, { defer = false } = {}) {
      if (!pages.length) return false;
      const page = Math.max(1, Math.min(pages.length, Math.trunc(Number(value)) || active)); dirtyPages.add(page);
      if (defer || !pageVisible(page)) { scheduleRefresh(); return true; }
      const pending = new Promise((resolve, reject) => { const list = refreshWaiters.get(page) || []; list.push({ resolve, reject }); refreshWaiters.set(page, list); });
      flushRefresh(); return pending;
    }
    function layerOf(node) { const element = node?.nodeType === 3 ? node.parentElement : node; return element?.closest?.('.pdr-word-layer'); }
    function pagesBetween(anchor, focus) {
      const first = Math.min(Number(anchor), Number(focus)), last = Math.max(Number(anchor), Number(focus));
      if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first < 1 || last > pages.length || last - first >= MAX_SELECTION_PAGES) return null;
      return Array.from({ length: last - first + 1 }, (_, index) => first + index);
    }
    /** The selection's slice inside one word span, or null when it cannot be built. */
    function sliceOf(range, span) {
      try {
        const bounds = document.createRange(); bounds.selectNodeContents(span);
        const slice = range.cloneRange();
        if (slice.compareBoundaryPoints(Range.START_TO_START, bounds) < 0) slice.setStart(bounds.startContainer, bounds.startOffset);
        if (slice.compareBoundaryPoints(Range.END_TO_END, bounds) > 0) slice.setEnd(bounds.endContainer, bounds.endOffset);
        return slice;
      } catch { return null; }
    }
    function readRange(range, sheet, spans, page) {
      const geometry = pages[page - 1], box = sheet?.getBoundingClientRect();
      if (!geometry || !box?.width || !box?.height) return null;
      const entries = [], scaleX = geometry.width / box.width, scaleY = geometry.height / box.height;
      for (const span of spans) {
        if (!range.intersectsNode(span)) continue;
        const slice = sliceOf(range, span), text = slice?.toString();
        if (!text?.trim()) continue;
        const word = span.getBoundingClientRect();
        const parts = typeof slice.getClientRects === 'function'
          ? [...slice.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0).map(rect => [rect.left, rect.right])
          : [];
        entries.push({ box: [word.left, word.top, word.right, word.bottom], parts, text });
      }
      const selected = clipWords(entries).map(([left, top, right, bottom, text]) => [(left - box.left) * scaleX, (top - box.top) * scaleY, (right - box.left) * scaleX, (bottom - box.top) * scaleY, text]);
      const result = mergeSelection(selected, page);
      return result.rects.length && result.text.trim() ? result : null;
    }
    const sameEndpoint = (a, b) => a.index === b.index && a.offset === b.offset;
    function rangePreview(sheet, spans, { start, end }, page) {
      if (start.index > end.index || start.index === end.index && start.offset >= end.offset) return null;
      const first = spans[start.index]?.firstChild?.firstChild, last = spans[end.index]?.firstChild?.firstChild;
      if (!first || !last || start.offset > first.length || end.offset > last.length) return null;
      const range = document.createRange();
      range.setStart(first, start.offset);
      range.setEnd(last, end.offset);
      return readRange(range, sheet, spans.slice(start.index, end.index + 1), page);
    }
    function endRangeDrag(cancelled = false) {
      if (!rangeDrag) return;
      const { handle, pointerId, edge, original } = rangeDrag;
      rangeDrag = null;
      delete handle.dataset.dragging;
      if (handle.hasPointerCapture?.(pointerId)) handle.releasePointerCapture(pointerId);
      if (cancelled && rangeEdit) moveRangeEndpoint(edge, original);
      inputEnded();
    }
    function endRangeEdit() {
      rangeEditRequest++;
      rangeEdit?.layer?.remove();
      rangeEdit = null;
      endRangeDrag();
    }
    function lockRangeEdit(locked) {
      if (!rangeEdit) return;
      if (locked) endRangeDrag();
      rangeEdit.locked = locked;
      for (const handle of Object.values(rangeEdit.handles || {})) handle.disabled = locked;
    }
    function moveRangeEndpoint(edge, point) {
      const edit = rangeEdit, sheet = slots[edit.page - 1].sheet;
      if (edit.locked || sameEndpoint(edit[edge], point)) return;
      const endpoints = { start: edit.start, end: edit.end, [edge]: point };
      try {
        const preview = rangePreview(sheet, edit.spans, endpoints, edit.page);
        if (!preview) return;
        Object.assign(edit, endpoints, { preview });
        paintRangeEdit();
        const changed = !sameEndpoint(edit.start, edit.initial.start) || !sameEndpoint(edit.end, edit.initial.end);
        edit.onChange(changed ? { ...preview, id: paperId } : null);
      } catch (error) { onStatus(error.message, true); }
    }
    function paintRangeEdit() {
      const edit = rangeEdit, sheet = slots[edit.page - 1]?.sheet, geometry = pages[edit.page - 1];
      if (!sheet || !geometry) return;
      if (!edit.layer || !sheet.contains(edit.layer)) {
        edit.spans = [...sheet.querySelectorAll('.pdr-word')];
        edit.layer = dom('div', 'pdr-range-edit');
        edit.previewLayer = dom('div', 'pdr-range-preview');
        edit.previewLayer.setAttribute('aria-hidden', 'true');
        edit.layer.append(edit.previewLayer);
        edit.handles = {};
        for (const [edge, label] of [['start', '拖动起点'], ['end', '拖动终点']]) {
          const handle = dom('button', `pdr-range-handle pdr-range-${edge}`);
          handle.type = 'button';
          handle.disabled = Boolean(edit.locked);
          handle.setAttribute('aria-label', label);
          handle.title = `${label}，也可用左右方向键调整`;
          handle.addEventListener('pointerdown', event => {
            if (event.button !== 0 || rangeDrag) return;
            event.preventDefault(); event.stopPropagation();
            const box = handle.getBoundingClientRect();
            try { handle.setPointerCapture(event.pointerId); } catch { return; }
            rangeDrag = { handle, sheet, edge, pointerId: event.pointerId, original: edit[edge],
              x: event.clientX, y: event.clientY, moved: false,
              dx: event.clientX - (edge === 'start' ? box.right : box.left), dy: event.clientY - box.top - box.height / 2 };
            handle.dataset.dragging = 'true';
          });
          const drag = event => {
            if (rangeDrag?.pointerId !== event.pointerId) return;
            event.stopPropagation();
            if (!rangeDrag.moved && Math.hypot(event.clientX - rangeDrag.x, event.clientY - rangeDrag.y) < 2) return;
            rangeDrag.moved = true;
            const x = event.clientX - rangeDrag.dx, y = event.clientY - rangeDrag.dy, box = sheet.getBoundingClientRect();
            if (x < box.left || x > box.right || y < box.top || y > box.bottom) return;
            const caret = textCaret(sheet, x, y, false, true);
            const index = edit.spans.indexOf(caret?.node.parentElement.closest('.pdr-word'));
            if (index >= 0) moveRangeEndpoint(edge, { index, offset: caret.offset });
          };
          handle.addEventListener('pointermove', drag);
          handle.addEventListener('pointerup', event => {
            if (rangeDrag?.pointerId !== event.pointerId) return;
            drag(event); endRangeDrag();
          });
          for (const name of ['pointercancel', 'lostpointercapture']) handle.addEventListener(name, event => {
            if (rangeDrag?.pointerId === event.pointerId) endRangeDrag(true);
          });
          handle.addEventListener('keydown', event => {
            const direction = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
            if (!direction) return;
            event.preventDefault(); event.stopPropagation();
            let { index, offset } = edit[edge];
            const length = edit.spans[index].textContent.length;
            if (direction < 0 && offset === 0 && index > 0) offset = edit.spans[--index].textContent.length;
            else if (direction > 0 && offset === length && index + 1 < edit.spans.length) { index++; offset = 0; }
            else offset = Math.max(0, Math.min(length, offset + direction));
            moveRangeEndpoint(edge, { index, offset });
          });
          edit.handles[edge] = handle;
          edit.layer.append(handle);
        }
        sheet.append(edit.layer);
      }
      const { rects } = edit.preview, percent = (n, size) => `${n / size * 100}%`;
      edit.previewLayer.replaceChildren(...rects.map(([x, y, right, bottom]) => {
        const mark = dom('div', 'pdr-range-mark');
        Object.assign(mark.style, { left: percent(x, geometry.width), top: percent(y, geometry.height),
          width: percent(right - x, geometry.width), height: percent(bottom - y, geometry.height) });
        return mark;
      }));
      for (const [edge, rect] of [['start', rects[0]], ['end', rects.at(-1)]]) {
        const handle = edit.handles[edge];
        handle.style.left = percent(rect[edge === 'start' ? 0 : 2], geometry.width);
        handle.style.top = percent((rect[1] + rect[3]) / 2, geometry.height);
      }
    }
    async function startRangeEdit(note, onChange) {
      endRangeEdit();
      const id = paperId, ticket = generation, page = note.page, request = rangeEditRequest;
      if (!await revealAnnotation(note.id, { page }) || !current(id, ticket) || request !== rangeEditRequest) return false;
      const sheet = slots[page - 1].sheet, spans = [...sheet.querySelectorAll('.pdr-word')];
      const endpoints = annotationEndpoints(spans.map(span => ({ text: span.textContent, rect: JSON.parse(span.dataset.rect) })), note);
      if (!endpoints) return false;
      const preview = rangePreview(sheet, spans, endpoints, page);
      if (!preview) return false;
      rangeEdit = { page, ...endpoints, initial: endpoints, onChange, preview };
      scrollRegionIntoView(page, preview.rects);
      paintRangeEdit();
      return true;
    }
    function paintSelectionDraft(onlyPage) {
      const parts = selection?.review ? selection.segments || [selection] : [];
      for (const layer of root.querySelectorAll('.pdr-selection-draft')) {
        if (!onlyPage || Number(layer.dataset.pdfPage) === onlyPage) layer.remove();
      }
      for (const part of parts) {
        const sheet = slots[part.page - 1]?.sheet, geometry = pages[part.page - 1];
        if (!sheet || sheet.dataset.loaded !== 'true' || onlyPage && onlyPage !== part.page) continue;
        const layer = dom('div', 'pdr-selection-draft');
        layer.dataset.pdfPage = part.page;
        layer.setAttribute('aria-hidden', 'true');
        for (const [x0, y0, x1, y1] of part.rects) {
          const rectangle = dom('span');
          Object.assign(rectangle.style, { left: (x0 / geometry.width * 100) + '%', top: (y0 / geometry.height * 100) + '%',
            width: ((x1 - x0) / geometry.width * 100) + '%', height: ((y1 - y0) / geometry.height * 100) + '%' });
          layer.append(rectangle);
        }
        sheet.append(layer);
      }
    }
    function clearSelectionDraft() {
      selection = null;
      reviewParts = [];
      collecting = includeMargins = false;
      pendingRange = null;
      lastSelection = '';
      window.getSelection()?.removeAllRanges();
      paintSelectionDraft();
    }
    function showSelectionReview(parts, append, restore) {
      const result = combineSelectionParts(parts.map(part => restore ? part.raw : part.cleaned));
      if (!result) { clearSelectionDraft(); onSelection(null); return; }
      reviewParts = parts;
      collecting = append;
      includeMargins = restore;
      const review = { collecting, includeMargins, parts: parts.map(part => {
        const pages = restore ? part.raw : part.cleaned;
        return { page: pages[0].page, text: pages.map(page => page.text).join('\n\n') };
      }), excluded: parts.flatMap(part => part.excluded) };
      selection = { id: paperId, ...result, review };
      pendingRange = null;
      window.getSelection()?.removeAllRanges();
      paintSelectionDraft();
      const inLens = typeof lensActive === 'function' && lensActive();
      onSelection(selection, { intent: inLens ? 'select' : tool, color, lens: inLens });
      if (typeof emitLensSelection === 'function') emitLensSelection(selection);
    }
    function emitLensSelection(value) {
      try {
        if (typeof lensActive !== 'function' || !lensActive() || !value?.text) return;
        const EventCtor = window.CustomEvent || (typeof CustomEvent === 'function' ? CustomEvent : null);
        if (EventCtor && typeof window.dispatchEvent === 'function') window.dispatchEvent(new EventCtor('paper-reader:lens-select', { detail: { selection: value } }));
      } catch { /* Lens notification never disturbs selection state. */ }
    }
    function editSelectionReview({ remove, restore }) {
      if (!reviewParts.length) return;
      try {
        const parts = Number.isInteger(remove) ? reviewParts.filter((_, index) => index !== remove) : reviewParts;
        showSelectionReview(parts, collecting, restore ?? includeMargins);
      } catch (error) { onStatus(error.message, true); }
    }
    function captureSelection(gesture) {
      if (rangeEdit || tool === 'note' || tool === 'ink' || tool === 'square' || markupGesture || !paperId) return;
      const live = window.getSelection();
      // In a page margin the browser may collapse the selection at pointerup.
      if (live && (!live.rangeCount || live.isCollapsed) && pendingRange?.startContainer?.isConnected && pendingRange?.endContainer?.isConnected) {
        try { live.removeAllRanges(); live.addRange(pendingRange); } catch { /* keep the collapsed selection */ }
      }
      const value = window.getSelection();
      if (!value?.rangeCount || value.isCollapsed) return;
      const anchor = layerOf(value.anchorNode), focus = layerOf(value.focusNode);
      if (!anchor || !focus || !root.contains(anchor) || !root.contains(focus)) {
        if (root.contains(value.anchorNode) || root.contains(value.focusNode)) onStatus('请从 PDF 正文开始并结束划选。', true);
        return;
      }
      try {
        const selectedPages = pagesBetween(anchor.dataset.pdfPage, focus.dataset.pdfPage);
        if (!selectedPages) throw Error('一次最多划选 ' + MAX_SELECTION_PAGES + ' 页，请缩小选区。');
        const range = value.getRangeAt(0), raw = [], cleaned = [], excluded = [];
        const endpointSpans = [value.anchorNode, value.focusNode].map(node =>
          (node.nodeType === 3 ? node.parentElement : node).closest('.pdr-word'));
        // Consult only the already rendered neighbours, and keep any line
        // the user explicitly used as an endpoint.
        const neighbours = new Map(queue.snapshot().residents.map(page =>
          [page, marginBySheet.get(slots[page - 1]?.sheet)?.margins || []]));
        for (const page of selectedPages) {
          const sheet = slots[page - 1]?.sheet, layer = sheet?.querySelector('.pdr-word-layer');
          if (sheet?.dataset.loaded !== 'true' || !layer) throw Error('选区中的页面仍在载入，请等正文显示后再划选。');
          const part = readRange(range, sheet, layer.children, page);
          if (!part) continue;
          raw.push(part);
          const margin = marginBySheet.get(sheet);
          if (!margin || selectedPages.length === 1) { cleaned.push(part); continue; }
          const endpoints = new Set([...margin.spans].filter(([, span]) => endpointSpans.includes(span)).map(([word]) => word));
          const lines = skippableMargins(margin.margins, [...neighbours].filter(([number]) =>
            number !== page && Math.abs(number - page) <= 2).map(([, rows]) => rows), endpoints);
          const skipped = new Set();
          for (const line of lines) {
            const spans = line.words.map(word => margin.spans.get(word)).filter(span => span && range.intersectsNode(span));
            if (!spans.length) continue;
            spans.forEach(span => skipped.add(span));
            excluded.push({ page, text: line.text });
          }
          const filtered = skipped.size ? readRange(range, sheet,
            [...layer.children].filter(span => span.classList.contains('pdr-word') && !skipped.has(span)), page) : part;
          if (filtered) cleaned.push(filtered);
        }
        if (!raw.length) return;
        if (!cleaned.length) { cleaned.push(...raw); excluded.length = 0; }
        const digest = JSON.stringify(raw); if (digest === lastSelection) return;
        if (gesture?.append || excluded.length) {
          const previous = gesture?.append ? [...reviewParts] : [];
          if (gesture?.append && !previous.length && gesture.base) {
            const base = (gesture.base.segments || [gesture.base]).map(({ page, text, rects, wordCount }) =>
              ({ page, text, rects, wordCount }));
            previous.push({ raw: base, cleaned: base, excluded: [] });
          }
          if (!previous.some(part => JSON.stringify(part.raw) === digest)) previous.push({ raw, cleaned, excluded });
          showSelectionReview(previous, Boolean(gesture?.append), Boolean(gesture?.append && includeMargins));
          return;
        }
        const result = combineSelectionParts([raw]);
        reviewParts = [];
        collecting = includeMargins = false;
        lastSelection = digest;
        selection = { id: paperId, ...result };
        paintSelectionDraft();
        const inLens = typeof lensActive === 'function' && lensActive();
        onSelection(selection, { intent: inLens ? 'select' : tool, color, lens: inLens });
        if (typeof emitLensSelection === 'function') emitLensSelection(selection);
      } catch (error) {
        if (reviewParts.length) {
          pendingRange = null;
          window.getSelection()?.removeAllRanges();
        } else {
          selection = null;
          lastSelection = '';
          onSelection(null, { intent: tool, color });
        }
        onStatus(error.message, true);
      }
    }
    /** Annotation hit-testing uses the same display-space rectangles as the word
     * layer, so a click that did not select text can link raster markup to its
     * rail entry. Text selection keeps priority: a non-collapsed selection never
     * activates an annotation. */
    function annotationAt(page, x, y) {
      for (const annotation of pageAnnotations.get(page) || []) for (const rect of annotation.rects) {
        if (x >= rect[0] - 2 && x <= rect[2] + 2 && y >= rect[1] - 2 && y <= rect[3] + 2) return annotation;
      }
      return null;
    }
    function emitFocus() { onFocusChange({ active: !!focusState && !focusState.loading, pending: !!focusState?.loading, focusId: focusState?.focusId || null, kind: focusState?.kind || null, canReturn: !!returnPosition, returnPage: returnPosition?.page }); }
    function clearFocus() {
      for (const node of root.querySelectorAll('.pdr-annotation-flash')) node.remove();
      if (flashTimer !== null) { window.clearTimeout(flashTimer); flashTimer = null; }
    }
    function cancelNavigation() {
      focusCancelled?.(); focusCancelled = null;
      ++focusSequence; jumpTarget = null; focusState = null; clearFocus(); emitFocus();
      for (const waiter of inputWaiters) if (!waiter.valid()) { inputWaiters.delete(waiter); waiter.resolve(false); }
    }
    function userNavigate(event) {
      if (event.type === 'keydown' && (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End', ' ', 'Escape'].includes(event.key) || event.target.closest?.('input,textarea,[contenteditable]'))) return;
      if (rectangleGesture) { endRectangle(true); if (event.key === 'Escape') event.preventDefault(); }
      cancelNavigation(); updateWindow();
    }
    function paintFocus() {
      for (const node of root.querySelectorAll('.pdr-annotation-flash')) node.remove();
      if (!focusState || focusState.loading || focusState.expires <= Date.now()) return;
      const { page, rects, tint, kind, focusId } = focusState, slot = slots[page - 1], geometry = pages[page - 1]; if (!slot || !geometry) return;
      for (const rect of rects) {
        const box = dom('div', 'pdr-annotation-flash'); box.dataset.focusId = focusId; box.dataset.focusKind = kind;
        Object.assign(box.style, { left: `${rect[0] / geometry.width * 100}%`, top: `${rect[1] / geometry.height * 100}%`, width: `${(rect[2] - rect[0]) / geometry.width * 100}%`, height: `${(rect[3] - rect[1]) / geometry.height * 100}%` });
        if (tint) box.style.borderColor = tint;
        slot.sheet.append(box);
      }
    }
    function flashAnnotation(page, rects, annotation) {
      cancelNavigation(); const clipped = regionRects(rects, pages[page - 1], 1); if (!clipped.length) return;
      const sequence = focusSequence;
      focusState = { page, rects: clipped, kind: annotation?.type === 'ink' ? 'ink' : 'quote', focusId: annotation?.id || '', tint: annotationTint(annotation, 1), loading: false, expires: Date.now() + 1800 };
      paintFocus(); emitFocus(); flashTimer = window.setTimeout(() => { if (sequence === focusSequence) { focusState = null; clearFocus(); emitFocus(); } }, 1800);
    }
    function viewportAnchor() {
      if (!root.clientWidth || !root.clientHeight) return null;
      const viewport = root.getBoundingClientRect();
      return {
        x: viewport.left + (root.clientLeft || 0) + root.clientWidth * .5,
        y: viewport.top + (root.clientTop || 0) + root.clientHeight * .35,
      };
    }
    function readingPosition() {
      const anchor = viewportAnchor();
      if (!anchor) return null;
      const row = pageAt(metrics, root.scrollTop + root.clientHeight * .35);
      const page = layout === 'spread' && metrics[active - 1]?.rowStart === row ? active : row;
      const sheet = slots[page - 1]?.sheet.getBoundingClientRect();
      if (!sheet?.width || !sheet.height) return null;
      return { paperId, page, x: (anchor.x - sheet.left) / sheet.width, y: (anchor.y - sheet.top) / sheet.height, zoom, layout };
    }
    function scrollRegionIntoView(page, rects) {
      const geometry = pages[page - 1], sheet = slots[page - 1].sheet.getBoundingClientRect(), viewport = root.getBoundingClientRect();
      const left = root.scrollLeft + sheet.left - viewport.left - (root.clientLeft || 0), top = root.scrollTop + sheet.top - viewport.top - (root.clientTop || 0);
      const x0 = left + Math.min(...rects.map(rect => rect[0])) / geometry.width * sheet.width, x1 = left + Math.max(...rects.map(rect => rect[2])) / geometry.width * sheet.width;
      const y0 = top + Math.min(...rects.map(rect => rect[1])) / geometry.height * sheet.height, y1 = top + Math.max(...rects.map(rect => rect[3])) / geometry.height * sheet.height;
      root.scrollLeft = minimumScroll(x0, x1, root.scrollLeft, root.clientWidth);
      root.scrollTop = minimumScroll(y0, y1, root.scrollTop, root.clientHeight);
    }
    async function focusRegion(value, annotationId) {
      if (disposed || value?.paperId !== paperId || !Number.isInteger(value.page) || !pages[value.page - 1]) return false;
      const { page } = value, id = paperId, ticket = generation;
      if (!annotationId && !regionRects(value.rects, pages[page - 1]).length) return false;
      cancelNavigation(); const sequence = focusSequence, valid = () => current(id, ticket) && sequence === focusSequence;
      const cancelled = new Promise(resolve => { focusCancelled = () => resolve(false); });
      focusState = { page, kind: value.kind === 'ink' ? 'ink' : 'quote', focusId: typeof value.focusId === 'string' ? value.focusId.slice(0, 256) : annotationId || '', loading: true }; emitFocus();
      try {
        if (!await waitForInput(null, valid)) return false;
        jumpTarget = page;
        const dirty = dirtyPages.delete(page);
        queue.want(wantedPages(page));
        if (dirty) {
          queue.invalidate(page, { preserve: true });
          const list = refreshWaiters.get(page) || []; refreshWaiters.delete(page);
          void queue.ready(page).then(value => { for (const waiter of list) waiter.resolve(value); }, error => { for (const waiter of list) waiter.reject(error); });
        }
        if (!await Promise.race([queue.ready(page), cancelled]) || !valid() || !await waitForInput(null, valid)) return false;
        const annotation = annotationId ? (pageAnnotations.get(page) || []).find(item => item.id === annotationId) : null;
        const geometry = pages[page - 1], rects = regionRects(annotationId ? annotation?.rects : value.rects, geometry, value.kind === 'ink' ? 3 : 1);
        if (!rects.length) return false;
        const from = readingPosition();
        if (!from) return false;
        const { scrollTop, scrollLeft } = root;
        scrollRegionIntoView(page, rects);
        if (root.scrollTop !== scrollTop || root.scrollLeft !== scrollLeft) returnPosition = from;
        active = page; announce();
        focusState = { ...focusState, rects, tint: annotationTint(annotation, 1), loading: false, expires: Date.now() + 1800 }; paintFocus(); emitFocus();
        flashTimer = window.setTimeout(() => { flashTimer = null; if (valid()) { focusState = null; clearFocus(); emitFocus(); } }, 1800);
        return true;
      } finally {
        if (valid()) { focusCancelled = null; jumpTarget = null; if (focusState?.loading) { focusState = null; emitFocus(); } updateWindow(); }
      }
    }
    function revealRegion(value) { return focusRegion(value); }
    function revealAnnotation(id, { page } = {}) {
      let target = Number.isInteger(page) ? page : null;
      if (target === null) for (const [number, list] of pageAnnotations) if (list.some(annotation => annotation.id === id)) { target = number; break; }
      return typeof id === 'string' ? focusRegion({ paperId, page: target, kind: 'quote', focusId: id }, id) : Promise.resolve(false);
    }
    async function returnToReadingPosition() {
      const position = returnPosition;
      if (!position || position.paperId !== paperId || !viewportAnchor()) return false;
      cancelNavigation(); const sequence = focusSequence, id = paperId, ticket = generation, valid = () => current(id, ticket) && focusSequence === sequence;
      if (!await waitForInput(null, valid) || !valid() || !viewportAnchor()) return false;
      if (position.layout && position.layout !== layout) { layout = position.layout; arrangeSlots(); layoutWidth = 0; }
      zoom = position.zoom;
      resize();
      const anchor = viewportAnchor(), page = position.page, sheet = slots[page - 1]?.sheet.getBoundingClientRect();
      if (!anchor || !sheet?.width || !sheet.height) return false;
      jumpTarget = active = page;
      root.scrollTop += sheet.top + position.y * sheet.height - anchor.y;
      root.scrollLeft += sheet.left + position.x * sheet.width - anchor.x;
      announce();
      onZoomChange(zoom);
      const cancelled = new Promise(resolve => { focusCancelled = () => resolve(false); });
      try {
        updateWindow(page);
        if (!await Promise.race([queue.ready(page), cancelled]) || !valid()) return false;
        returnPosition = null;
        emitFocus();
        return true;
      } finally {
        if (valid()) { focusCancelled = null; jumpTarget = null; updateWindow(); }
      }
    }
    function pointerUp(event) {
      if (event.button > 0 || (event.pointerType === 'mouse' && event.ctrlKey)) return;
      if (event.pointerType === 'touch' && handledTouches.has(event.pointerId)) { event.preventDefault(); if (!endTouch(event)) return; }
      nativePointerEnded(event);
      if (rectangleGesture?.pointerId === event.pointerId) { event.preventDefault(); moveRectangle(event); endRectangle(false, event); return; }
      if (tool === 'square') return;
      if (markupGesture?.pointerId === event.pointerId) {
        event.preventDefault(); moveMarkup(event);
        const gesture = markupGesture; if (!gesture) return;
        endMarkup(Boolean(gesture.invalid));
        if (gesture.invalid) { onStatus(gesture.invalid, true); return; }
        if (gesture.dragged) captureSelection(gesture);
        else if (!activateInternalLink(gesture.sheet, event)) activateAnnotation(gesture.sheet, event);
        return;
      }
      if (MARKUP_TOOLS.has(tool)) return;
      if (inkGesture?.pointerId === event.pointerId) { event.preventDefault(); appendInk(event); endInk(); return; }
      if (tool === 'ink') return;
      if (tool === 'note' && !lensActive()) {
        const sheet = event.target.closest?.('.pdr-sheet'); if (!sheet || !root.contains(sheet) || sheet.dataset.loaded !== 'true') return;
        const page = Number(sheet.dataset.pdfPage), geometry = pages[page - 1], box = sheet.getBoundingClientRect();
        if (!box.width || !box.height) return;
        const x = Math.max(0, Math.min(geometry.width - Math.min(20, geometry.width), (event.clientX - box.left) / box.width * geometry.width)), y = Math.max(0, Math.min(geometry.height - Math.min(20, geometry.height), (event.clientY - box.top) / box.height * geometry.height));
        onPageNote({ id: paperId, page, text: '', rects: [[x, y, Math.min(geometry.width, x + 20), Math.min(geometry.height, y + 20)]] }, { intent: 'note', color }); return;
      }
      // A plain click on saved markup links to the rail; a text selection keeps
      // its existing annotation flow instead.
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed) {
        const sheet = event.target.closest?.('.pdr-sheet');
        const plainClick = nativeGesture?.pointerId === event.pointerId && !nativeGesture.dragged && Math.hypot(event.clientX - nativeGesture.x, event.clientY - nativeGesture.y) <= 3;
        if (!plainClick || !activateInternalLink(sheet, event)) activateAnnotation(sheet, event);
      }
      if (selectionTimer !== null) window.clearTimeout(selectionTimer); selectionTimer = window.setTimeout(() => { selectionTimer = null; captureSelection(); }, 0);
    }
    function followInternalLink(link) {
      const geometry = pages[link.page - 1]; if (!geometry) return;
      const x = Math.min(link.to[0], geometry.width - 1), y = Math.min(link.to[1], geometry.height - 1);
      void revealRegion({ paperId, page: link.page, rects: [[x, y, Math.min(geometry.width, x + 120), Math.min(geometry.height, y + 20)]], focusId: `reference-${link.page}-${x}-${y}` }).catch(error => onStatus(`引用位置跳转失败：${error.message}`, true));
    }
    function activateInternalLink(sheet, event) {
      if (event.button !== 0 || event.isPrimary === false || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || !sheet || !root.contains(sheet) || sheet.dataset.loaded !== 'true') return false;
      const page = Number(sheet.dataset.pdfPage), geometry = pages[page - 1], box = sheet.getBoundingClientRect();
      if (!geometry || !box.width || !box.height) return false;
      const link = internalLinkAt(pageLinks.get(page), (event.clientX - box.left) / box.width * geometry.width, (event.clientY - box.top) / box.height * geometry.height);
      if (!link) return false;
      followInternalLink(link); return true;
    }
    function activateAnnotation(sheet, event) {
      if (!sheet || !root.contains(sheet) || sheet.dataset.loaded !== 'true') return;
      const page = Number(sheet.dataset.pdfPage), geometry = pages[page - 1], box = sheet.getBoundingClientRect();
      if (!geometry || !box.width || !box.height) return;
      const hit = annotationAt(page, (event.clientX - box.left) / box.width * geometry.width, (event.clientY - box.top) / box.height * geometry.height);
      if (hit) { flashAnnotation(page, hit.rects, hit); onAnnotationActivate(hit.id, { page }); }
    }
    function click(event) {
      const anchor = event.target.closest?.('[data-internal-link]');
      if (anchor && root.contains(anchor) && event.detail === 0) {
        event.preventDefault(); const link = pageLinks.get(Number(anchor.dataset.sourcePage))?.[Number(anchor.dataset.internalLink)];
        if (link) followInternalLink(link); return;
      }
      const documentRetry = event.target.closest?.('[data-retry-document]');
      if (documentRetry && root.contains(documentRetry)) { void open(getPaper(), { page: Number(documentRetry.dataset.retryDocument) }).catch(() => {}); return; }
      const retry = event.target.closest?.('[data-retry-page]'); if (retry && root.contains(retry)) void refresh(Number(retry.dataset.retryPage)).catch(() => {});
    }
    function setTool(value, nextColor) {
      if (!TOOLS.has(value)) throw new Error('Unsupported PDF annotation tool');
      const options = typeof nextColor === 'object' && nextColor !== null ? nextColor : { color: nextColor };
      if (options.color !== undefined && !/^#[0-9a-f]{6}$/i.test(options.color)) throw new Error('Annotation color must be #RRGGBB');
      if (options.width !== undefined && (!Number.isFinite(options.width) || options.width < .5 || options.width > 8)) throw new Error('手写笔宽必须在 0.5–8 之间');
      if (value !== tool) {
        endInk(false, 'tool_change'); endMarkup(true); endRectangle(true); resetTouchZoom(); nativeGesture = null; inputEnded();
        if (reviewParts.length) { clearSelectionDraft(); onSelection(null); }
      }
      tool = value;
      if (options.color !== undefined) color = options.color;
      if (options.width !== undefined) inkWidth = options.width;
      if (tool === 'ink' || tool === 'square') {
        window.getSelection()?.removeAllRanges(); selection = null; pendingRange = null;
        if (selectionTimer !== null) { window.clearTimeout(selectionTimer); selectionTimer = null; }
      }
      root.dataset.tool = tool;
      // Preview the chosen hue with a light multiply wash over the raster.
      // The saved annotation keeps its original colour and PDF appearance.
      const tint = hexTint(color, .32);
      if (tint) root.style.setProperty('--pdr-selection', tint);
      lastSelection = '';
    }
    function fitToWidth() {
      endRectangle(true); cancelNavigation();
      zoom = 1;
      // 即使缩放值未变，也重读当前容器尺寸并清除放大后的横向偏移。
      resize(); root.scrollLeft = 0;
      onZoomChange(zoom); return zoom;
    }
    function fitPage() {
      if(!pages.length||root.clientWidth<=0||root.clientHeight<=0)return;
      const page=active,start=layout==='spread'?Math.floor((page-1)/2)*2:page-1;
      const row=pages.slice(start,start+(layout==='spread'?2:1));
      const aspect=Math.max(...row.map(p=>p.height/p.width));
      endRectangle(true);cancelNavigation();
      zoom=Math.min(1,Math.max(1,root.clientHeight-PADDING*2-CAPTION)/(fitWidth()*aspect));
      resize({page,fraction:0});root.scrollLeft=0;
      root.scrollTop=Math.max(0,metrics[page-1].top-PADDING);
      active=page;updateWindow(page);announce();onZoomChange(zoom);return zoom;
    }
    function setZoom(value, { anchor, point } = {}) {
      const next = Number(value);
      if (!Number.isFinite(next)) throw new Error('缩放比例无效');
      const clamped = Math.round(Math.max(.25, Math.min(4, next)) * 100) / 100;
      if (Math.abs(clamped - zoom) < .001 && !anchor) return zoom;
      endRectangle(true); cancelNavigation();
      zoom = clamped; resize();
      const box = anchor && slots[anchor.page - 1]?.sheet.getBoundingClientRect();
      if (box && point) { root.scrollLeft += box.left + anchor.x * box.width - point.x; root.scrollTop += box.top + anchor.y * box.height - point.y; updateWindow(anchor.page); }
      onZoomChange(zoom); return zoom;
    }
    function setLayout(value) {
      if (value !== 'single' && value !== 'spread') throw new Error('阅读布局必须为单页或双页。');
      if (layout === value) return layout;
      // Finish sampled input before moving the sheets. The draft, saved-overlay
      // identities and all selections remain in displayed PDF-point space.
      endInk(false, 'layout_change'); endMarkup(true); endRectangle(true); resetTouchZoom(); nativeGesture = null; inputEnded(); cancelNavigation();
      const page = active, previous = metrics[page - 1], fraction = previous ? (root.scrollTop - previous.top) / previous.height : 0;
      layout = value; root.dataset.layout = layout;
      if (pages.length) {
        arrangeSlots();
        layoutWidth = 0; resize({ page, fraction }); active = page;
        root.scrollTop = Math.max(0, metrics[page - 1].top + fraction * metrics[page - 1].height);
        // A hidden viewport cannot resize/update its window yet. Its resident
        // budget still contracts immediately when switching back to single.
        queue.want(wantedPages(page));
        updateWindow(page); announce(); paintInk(); paintOverlays();
      }
      return layout;
    }
    function advance(direction) {
      const delta = Math.sign(Number(direction)); if (!delta || !pages.length) return Promise.resolve(false);
      const page = layout === 'spread' ? Math.floor((active - 1) / 2) * 2 + 1 + delta * 2 : active + delta;
      return goTo(page);
    }
    // Clearing a browser selection must permit choosing the same passage again.
    // Keep the frozen source available while toolbar/dialog focus collapses it.
    function selectionChanged() {
      if (tool === 'ink' || tool === 'square') return;
      const value = window.getSelection();
      if (!value?.rangeCount || value.isCollapsed) { lastSelection = ''; return; }
      const anchor = layerOf(value.anchorNode), focus = layerOf(value.focusNode);
      if (!anchor || !focus || !root.contains(anchor) || !root.contains(focus)) return;
      if (nativeGesture && !markupGesture) {
        const selectedPages = pagesBetween(anchor.dataset.pdfPage, focus.dataset.pdfPage);
        if (selectedPages && String(nativeGesture.pages) !== String(selectedPages)) {
          nativeGesture.pages = selectedPages;
          updateWindow();
        }
      }
      // Remember the last real selection of the current drag for pointerup.
      try { pendingRange = value.getRangeAt(0).cloneRange(); } catch { pendingRange = null; }
    }
    const resizeObserver = new ResizeObserver(() => { try { resize(); } catch (error) { onStatus(error.message, true); } }); resizeObserver.observe(root);
    root.addEventListener('pointerdown', pointerDown); root.addEventListener('pointermove', pointerMove); root.addEventListener('pointercancel', pointerCancel); root.addEventListener('lostpointercapture', pointerCancel); root.addEventListener('pointerleave', pointerLeave);
    root.addEventListener('scroll', scroll, { passive: true }); root.addEventListener('pointerup', pointerUp); root.addEventListener('keyup', captureSelection); root.addEventListener('click', click); setTool('select');
    root.addEventListener('wheel', wheel, { passive: false }); root.addEventListener('keydown', userNavigate);
    root.addEventListener('gesturestart', gestureStart, { passive: false }); root.addEventListener('gesturechange', gestureChange, { passive: false }); root.addEventListener('gestureend', gestureEnd, { passive: false });
    document.addEventListener('selectionchange', selectionChanged); document.addEventListener('pointerup', nativePointerEnded); document.addEventListener('pointercancel', nativePointerEnded);
    function dispose() { clear(); disposed = true; ink.clear(); overlays.clear(); queue.dispose(); resizeObserver.disconnect(); root.removeEventListener('pointerdown', pointerDown); root.removeEventListener('pointermove', pointerMove); root.removeEventListener('pointercancel', pointerCancel); root.removeEventListener('lostpointercapture', pointerCancel); root.removeEventListener('pointerleave', pointerLeave); root.removeEventListener('scroll', scroll); root.removeEventListener('pointerup', pointerUp); root.removeEventListener('keyup', captureSelection); root.removeEventListener('click', click); root.removeEventListener('wheel', wheel); root.removeEventListener('gesturestart', gestureStart); root.removeEventListener('gesturechange', gestureChange); root.removeEventListener('gestureend', gestureEnd); root.removeEventListener('keydown', userNavigate); document.removeEventListener('selectionchange', selectionChanged); document.removeEventListener('pointerup', nativePointerEnded); document.removeEventListener('pointercancel', nativePointerEnded); }
    return { open, goTo, advance, refresh, clear, dispose, setTool, setLensActive, lensActive, setSmartFit, smartFit: () => smartFit, setZoom, fitToWidth, fitPage, getZoom: () => zoom, setLayout, getLayout: () => layout, setReadingAppearance, getReadingAppearance: () => ({ ...readingAppearance }), resize, revealAnnotation, revealRegion, startRangeEdit, endRangeEdit, lockRangeEdit, editSelectionReview, clearSelectionDraft, returnToReadingPosition, getReadingReturnPosition: () => returnPosition ? { ...returnPosition } : null, setInkOverlays, getInkOverlays: () => overlays.snapshot(), getInkDraft: () => ink.snapshot(), undoInk, clearInk, restoreInkDraft, setInkContext, getInkContext: () => ink.getContext(), setInkEnabled, setPenOnly, getInputInfo: () => input.info(), isInking: () => ink.isDrawing(), getSnapshot: () => ({ paperId, page: active, pageCount: pages.length, zoom, layout, selection: selection ? { ...selection, rects: selection.rects.map(rect => [...rect]) } : null, residentPages: queue.snapshot().residents, inFlightPage: queue.snapshot().inFlight?.page || null }) };
  }
  window.PaperPDFReader = Object.freeze({ create, createPageWindow, validateLayout, pageMetrics, pageAt, visibleWindow, mergeSelection, clipWords, joinSelection, marginLines, skippableMargins, combineSelectionParts, annotationEndpoints, hexTint, annotationTint, inkPoint, createInkBuffer, createInputPolicy, createInkTrace, createInkOverlays, regionRects, minimumScroll, nearestTextPosition, normalizeInternalLinks, internalLinkAt, bionicPrefix });
})();
