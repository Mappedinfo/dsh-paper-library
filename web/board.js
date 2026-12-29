  const NS = 'http://www.w3.org/2000/svg';
  /** The source module owns the format vocabulary, the layout and the edge geometry. The panel
   *  is meaningless without it, so a missing module is a loud error rather than a second
   *  implementation kept in step by hand. */
  const sourceApi = () => {
    const api = window.PaperBoardSource;
    if (!api) throw new Error('画板需要 board-source.js：几何与源文件格式由它提供。');
    return api;
  };
  const source = () => window.PaperBoardSource ?? null;
  const LIMITS = Object.freeze({
    ...sourceApi().LIMITS,
    // Local overview zoom can reach 10%; persisted view.zoom is clamped to the host store's 0.2–4.
    undo: 50, zoomMin: 0.1, zoomMax: 4, saveDelay: 700, handle: 9, hit: 10,
  });
  // Vocabulary: types, limits, sizes and the edge angle come from the source module (the single
  // owner); everything below is presentation the panel alone cares about.
  const NODE_KINDS = Object.freeze([...sourceApi().NODE_KINDS]);
/* Literature whiteboard.
 *
 * A self-contained SVG canvas: no drawing library, no new dependency. Geometry and
 * model edits are pure functions over the plain board object the host stores, so
 * they are testable without a browser and the persisted shape stays identical to
 * what `board-store.mjs` validates. The panel only exists while its view is open.
 */
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const SHAPE_TOOLS = Object.freeze(['text', 'note', 'rect', 'ellipse', 'diamond']);
  const KIND_LABEL = Object.freeze({ text: '文本', note: '便签', concept: '概念', paper: '文献', rect: '矩形', ellipse: '椭圆', diamond: '菱形' });
  /** A rectangle or a sticky note has square corners; only the container kinds are rounded. */
  const DEFAULT_SIZE = Object.freeze({ ...sourceApi().DEFAULT_SIZE });
  const NODE_RADIUS = Object.freeze({ text: 4, note: 0, rect: 0, concept: 10, paper: 10 });
  const RELATIONS = Object.freeze({ related: '相关', supports: '支持', contradicts: '矛盾', cites: '引用', explains: '解释', extends: '扩展' });
  const RELATION_ORDER = Object.freeze([...sourceApi().RELATIONS]);
  const EDGE_KINDS = Object.freeze({ arrow: '箭头', line: '直线', elbow: '折线' });
  const COLORS = Object.freeze(['#4176e6', '#22864a', '#88520f', '#b0306a', '#6b4fd8', '#0f1115']);
  const TOOL_IDS = Object.freeze({ select: 'board-tool-select', pan: 'board-tool-pan', text: 'board-tool-text', note: 'board-tool-note', rect: 'board-tool-rect', ellipse: 'board-tool-ellipse', diamond: 'board-tool-diamond', connect: 'board-tool-connect' });
  const TOOL_KEYS = Object.freeze({ v: 'select', h: 'pan', t: 'text', n: 'note', r: 'rect', o: 'ellipse', d: 'diamond', c: 'connect' });

  const round = value => Math.round(value * 100) / 100;
  const round3 = value => Math.round(value * 1000) / 1000;
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const nonEmpty = (value, maximum, name) => {
    if (typeof value !== 'string' || !value.trim() || value.length > maximum) throw new Error(`${name}为空或超过 ${maximum} 个字符。`);
    return value;
  };
  let idSeed = 0;
  /** Ids stay within the host's [A-Za-z0-9_-]{1,60} identifier grammar. */
  function makeId(prefix) {
    idSeed = (idSeed + 1) % 100000;
    const random = Math.random().toString(36).slice(2, 10);
    return `${prefix}-${Date.now().toString(36)}${idSeed.toString(36)}${random}`.slice(0, 60);
  }
  const nodeBounds = node => ({ x: node.x, y: node.y, w: node.w, h: node.h, right: node.x + node.w, bottom: node.y + node.h, cx: node.x + node.w / 2, cy: node.y + node.h / 2 });
  const toScene = (point, view) => ({ x: (point.x - view.x) / view.zoom, y: (point.y - view.y) / view.zoom });
  const toScreen = (point, view) => ({ x: point.x * view.zoom + view.x, y: point.y * view.zoom + view.y });
  function applyZoom(view, factor, anchor) {
    const zoom = clamp(view.zoom * factor, LIMITS.zoomMin, LIMITS.zoomMax);
    if (zoom === view.zoom) return { ...view };
    const scale = zoom / view.zoom;
    return { zoom: round3(zoom), x: round(anchor.x - (anchor.x - view.x) * scale), y: round(anchor.y - (anchor.y - view.y) * scale) };
  }
  function boundsOf(nodes) {
    if (!nodes.length) return null;
    const xs = nodes.map(node => node.x), ys = nodes.map(node => node.y);
    const right = Math.max(...nodes.map(node => node.x + node.w)), bottom = Math.max(...nodes.map(node => node.y + node.h));
    const x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, w: right - x, h: bottom - y };
  }
  /** Fit content into a viewport; an empty board keeps the origin centred. */
  function viewportFor(nodes, size, padding = 48) {
    const bounds = boundsOf(nodes);
    if (!bounds) return { x: round(size.width / 2), y: round(size.height / 2), zoom: 1 };
    const zoom = round3(clamp(Math.min((size.width - padding * 2) / Math.max(bounds.w, 1), (size.height - padding * 2) / Math.max(bounds.h, 1)), LIMITS.zoomMin, 1.4));
    return { x: round(size.width / 2 - (bounds.x + bounds.w / 2) * zoom), y: round(size.height / 2 - (bounds.y + bounds.h / 2) * zoom), zoom };
  }
  const insideBounds = (point, bounds) => point.x >= bounds.x && point.x <= bounds.right && point.y >= bounds.y && point.y <= bounds.bottom;
  /** Topmost node wins, matching the painting order. */
  function hitNode(nodes, point) {
    for (let index = nodes.length - 1; index >= 0; index--) if (insideBounds(point, nodeBounds(nodes[index]))) return nodes[index].id;
    return null;
  }
  // Geometry is delegated: `board-source.js` owns the one implementation, and the keys the
  // tests and the PNG export use stay the same.
  const EDGE_ANGLE = sourceApi().EDGE_ANGLE;
  const { edgeAngle, anchorPoint, anchorAtAngle, incidenceAt, distanceToSegment, edgeGeometry } = sourceApi();

  function hitEdge(nodes, edges, point, tolerance = LIMITS.hit) {
    const byId = new Map(nodes.map(node => [node.id, node]));
    for (let index = edges.length - 1; index >= 0; index--) {
      const edge = edges[index], from = byId.get(edge.from), to = byId.get(edge.to);
      if (!from || !to) continue;
      if (edgeHitDistance(edge, from, to, point) <= tolerance) return edge.id;
    }
    return null;
  }
  function rectsIntersect(a, b) { return a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h; }
  const normalizeRect = (start, end) => ({ x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), w: Math.abs(end.x - start.x), h: Math.abs(end.y - start.y) });
  function idsInRect(nodes, rect) { return nodes.filter(node => rectsIntersect(rect, nodeBounds(node))).map(node => node.id); }
  const verticalOrder = (byId, a, b) => (byId.get(a).y - byId.get(b).y) || (byId.get(a).x - byId.get(b).x) || (a < b ? -1 : a > b ? 1 : 0);

  /**
   * Deterministic tidy tree ("整理成树"): a leftmost root whose children grow rightwards,
   * one column per depth. Children keep their current top-to-bottom order, so the layout
   * respects the arrangement the reader made, and the same board always maps to the same
   * coordinates. Disconnected groups become further roots stacked below the first tree,
   * and a cycle can never recurse forever.
   */
  function tidyTree(nodes, edges, options = {}) {
    if (nodes.length < 2) return nodes.map(node => ({ ...node }));
    const gapX = options.gapX ?? 80, gapY = options.gapY ?? 36;
    const byId = new Map(nodes.map(node => [node.id, node]));
    const children = new Map(), hasParent = new Set();
    for (const edge of edges) {
      if (edge.from === edge.to || !byId.has(edge.from) || !byId.has(edge.to)) continue;
      // One parent per node keeps the result a tree; the extra relation is left untouched.
      if (hasParent.has(edge.to)) continue;
      if (!children.has(edge.from)) children.set(edge.from, []);
      children.get(edge.from).push(edge.to);
      hasParent.add(edge.to);
    }
    for (const list of children.values()) list.sort((a, b) => verticalOrder(byId, a, b));
    const ordered = nodes.map(node => node.id).sort((a, b) => verticalOrder(byId, a, b));
    const explicit = options.rootId && byId.has(options.rootId) ? options.rootId : null;
    const depth = new Map(), rows = new Map(), seen = new Set();
    let nextRow = 0;
    const assign = (id, level) => {
      seen.add(id);
      depth.set(id, level);
      const kids = (children.get(id) ?? []).filter(child => !seen.has(child));
      if (!kids.length) { rows.set(id, nextRow); return nextRow++; }
      const placed = kids.map(child => assign(child, level + 1));
      const row = (placed[0] + placed[placed.length - 1]) / 2;
      rows.set(id, row);
      return row;
    };
    const roots = [explicit ?? ordered.find(id => !hasParent.has(id)) ?? ordered[0]];
    for (const id of ordered) if (!seen.has(id) && !roots.includes(id)) roots.push(id);
    for (const root of roots) if (!seen.has(root)) assign(root, 0);
    const columnWidth = [];
    for (const [id, level] of depth) columnWidth[level] = Math.max(columnWidth[level] ?? 0, byId.get(id).w);
    const columnX = [];
    let cursor = 0;
    for (let level = 0; level < columnWidth.length; level++) { columnX[level] = cursor; cursor += columnWidth[level] + gapX; }
    const bounds = boundsOf(nodes), rowHeight = Math.max(...nodes.map(node => node.h)) + gapY;
    const originX = bounds ? bounds.x : 0, originY = bounds ? bounds.y : 0;
    return nodes.map(node => ({
      ...node,
      x: round(originX + columnX[depth.get(node.id)]),
      y: round(originY + rows.get(node.id) * rowHeight),
    }));
  }

  /** Stack additions under the existing content without disturbing it. */
  function placeInColumn(existing, additions, options = {}) {
    const gap = options.gap ?? 40;
    const bounds = boundsOf(existing);
    const x = bounds ? bounds.x : 0;
    let y = bounds ? bounds.y + bounds.h + gap : 0;
    return additions.map(node => {
      const placed = { ...node, x: round(x), y: round(y) };
      y += node.h + gap;
      return placed;
    });
  }

  /** A new mind map from catalog papers: one root question/theme with a node per paper. */
  function boardFromPapers(papers, title, { maxCharacters = 120 } = {}) {
    const trimmed = String(title ?? '').trim().slice(0, maxCharacters);
    if (!trimmed) throw new Error('请先写下这张画板的主题。');
    if (!papers.length) throw new Error('请先勾选至少一篇文献。');
    const root = createNode('concept', { x: 0, y: 0 }, trimmed);
    root.text = trimmed;
    const nodes = [root], edges = [];
    for (const paper of papers) {
      const node = paperNode(paper, { x: 0, y: 0 });
      nodes.push(node);
      edges.push({ id: makeId('e'), from: root.id, to: node.id, kind: 'arrow', relation: 'related', origin: 'user' });
    }
    return { schema: 1, title: trimmed, origin: 'user', status: 'saved', nodes: tidyTree(nodes, edges), edges };
  }

  /** New edges follow the panel's current line style, so a preference sticks while drawing. */
  const edgeDefaults = () => ({ kind: pendingEdgeKind, angle: pendingEdgeAngle });
  let pendingEdgeKind = 'arrow';
  let pendingEdgeAngle = EDGE_ANGLE.default;
  /** Sizes come from the source module; an unknown kind falls back to the text box. */
  const sizeFor = kind => sourceApi().DEFAULT_SIZE[kind] ?? sourceApi().DEFAULT_SIZE.text;
  function createNode(kind, point, text) {
    if (!NODE_KINDS.includes(kind)) throw new Error('不受支持的节点类型。');
    const size = sizeFor(kind);
    return { id: makeId('n'), kind, x: round(point.x - size.w / 2), y: round(point.y - size.h / 2), w: size.w, h: size.h, text: text ?? '', origin: 'user' };
  }
  const requireNode = (board, id) => {
    const node = board.nodes.find(value => value.id === id);
    if (!node) throw new Error('这个节点已不在画板中。');
    return node;
  };
  const replaceNode = (board, id, update) => ({ ...board, nodes: board.nodes.map(node => (node.id === id ? { ...node, ...update } : node)) });

  /** Pure model edits over the persisted board shape. */
  const model = {
    createNode,
    addNode(board, node) {
      if (!node || typeof node !== 'object' || !NODE_KINDS.includes(node.kind)) throw new Error('不受支持的节点类型。');
      if (typeof node.id !== 'string' || !node.id) throw new Error('节点缺少标识。');
      if (![node.x, node.y, node.w, node.h].every(Number.isFinite)) throw new Error('节点坐标无效。');
      if (board.nodes.length >= LIMITS.nodes) throw new Error(`画板最多 ${LIMITS.nodes} 个节点。`);
      return { ...board, nodes: [...board.nodes, node] };
    },
    addEdge(board, from, to, options = {}) {
      if (from === to) throw new Error('连线不能连接同一个节点。');
      requireNode(board, from); requireNode(board, to);
      if (board.edges.length >= LIMITS.edges) throw new Error(`画板最多 ${LIMITS.edges} 条连线。`);
      const existing = board.edges.find(edge => edge.from === from && edge.to === to);
      if (existing) return { board, edge: existing };
      const edge = { id: options.id ?? makeId('e'), from, to, kind: options.kind ?? 'arrow', origin: 'user' };
      if (options.relation) edge.relation = options.relation;
      if (options.label) edge.label = options.label;
      if (options.angle !== undefined && edgeAngle(options.angle) !== EDGE_ANGLE.default) edge.angle = edgeAngle(options.angle);
      return { board: { ...board, edges: [...board.edges, edge] }, edge };
    },
    removeItems(board, ids) {
      const removed = new Set(ids);
      return {
        ...board,
        nodes: board.nodes.filter(node => !removed.has(node.id)),
        edges: board.edges.filter(edge => !removed.has(edge.id) && !removed.has(edge.from) && !removed.has(edge.to)),
      };
    },
    setNodeText(board, id, text) {
      if (typeof text !== 'string' || text.length > LIMITS.text) throw new Error(`节点文本超过 ${LIMITS.text} 个字符。`);
      return replaceNode(board, id, { text });
    },
    setNodeColor(board, id, color) { return replaceNode(board, id, { color }); },
    setNodeKind(board, id, kind) {
      if (!NODE_KINDS.includes(kind)) throw new Error('不受支持的节点类型。');
      const node = requireNode(board, id);
      if (kind !== 'paper' && node.paper) throw new Error('只有文献节点可以绑定文献。');
      if (kind === 'paper' && !node.paper) throw new Error('文献节点需要通过文献库添加。');
      return replaceNode(board, id, { kind });
    },
    resizeNode(board, id, w, h) {
      const node = requireNode(board, id);
      return replaceNode(board, id, { w: clamp(round(w), 40, LIMITS.coordinate - Math.abs(node.x)), h: clamp(round(h), 32, LIMITS.coordinate - Math.abs(node.y)) });
    },
    moveNodes(board, ids, dx, dy) {
      const moving = new Set(ids);
      return {
        ...board,
        nodes: board.nodes.map(node => (moving.has(node.id)
          ? { ...node, x: round(clamp(node.x + dx, -LIMITS.coordinate, LIMITS.coordinate)), y: round(clamp(node.y + dy, -LIMITS.coordinate, LIMITS.coordinate)) }
          : node)),
      };
    },
    setEdge(board, id, update) {
      if (!board.edges.some(edge => edge.id === id)) throw new Error('这条连线已不在画板中。');
      return { ...board, edges: board.edges.map(edge => (edge.id === id ? { ...edge, ...update } : edge)) };
    },
    /** Copy ids and their internal edges, offset so the copy is visible. */
    duplicate(board, ids, offset = 32) {
      const copied = new Set(ids.filter(id => board.nodes.some(node => node.id === id)));
      const mapping = new Map();
      const nodes = [];
      for (const node of board.nodes) {
        if (!copied.has(node.id)) continue;
        if (board.nodes.length + nodes.length >= LIMITS.nodes) throw new Error(`画板最多 ${LIMITS.nodes} 个节点。`);
        const id = makeId('n');
        mapping.set(node.id, id);
        nodes.push({ ...node, id, x: round(node.x + offset), y: round(node.y + offset), origin: 'user' });
      }
      if (!nodes.length) throw new Error('请先选中要复制的节点。');
      const edges = [];
      for (const edge of board.edges) {
        if (!mapping.has(edge.from) || !mapping.has(edge.to)) continue;
        if (board.edges.length + edges.length >= LIMITS.edges) break;
        edges.push({ ...edge, id: makeId('e'), from: mapping.get(edge.from), to: mapping.get(edge.to), origin: 'user' });
      }
      return { board: { ...board, nodes: [...board.nodes, ...nodes], edges: [...board.edges, ...edges] }, nodes, edges };
    },
  };

  function paperNode(paper, point) {
    const title = typeof paper.title === 'string' && paper.title.trim() ? paper.title.trim() : '（未命名文献）';
    const node = createNode('paper', point, title.slice(0, LIMITS.text));
    node.w = DEFAULT_SIZE.paper.w; node.h = DEFAULT_SIZE.paper.h;
    node.x = round(point.x - node.w / 2); node.y = round(point.y - node.h / 2);
    node.paper = { id: String(paper.id) };
    if (paper.title) node.paper.title = String(paper.title).slice(0, 500);
    const year = Number(paper.year);
    if (Number.isInteger(year) && year > 0 && year < 10000) node.paper.year = year;
    if (paper.citekey) node.paper.citekey = String(paper.citekey).slice(0, 200);
    return node;
  }

  /** The panel's own outline preview; the host freezes the authoritative copy. */
  function outline(board, maxCharacters = 24000) {
    const label = node => (node.text?.trim() || node.paper?.title?.trim() || node.paper?.id || `（空${KIND_LABEL[node.kind] ?? '形状'}）`).replace(/\s+/gu, ' ');
    const byId = new Map(board.nodes.map(node => [node.id, label(node)]));
    const lines = [`# 画板：${board.title}`, `节点 ${board.nodes.length} · 连线 ${board.edges.length}`];
    for (const node of board.nodes) {
      let line = `- [${node.kind}] ${label(node)}`;
      if (node.paper) {
        const meta = [node.paper.year, node.paper.citekey].filter(Boolean).join(' · ');
        line += ` — 文献 ${node.paper.id}${meta ? `（${meta}）` : ''}`;
      }
      lines.push(line);
    }
    for (const edge of board.edges) lines.push(`- ${byId.get(edge.from)} --${edge.relation ?? edge.kind}--> ${byId.get(edge.to)}`);
    const text = lines.join('\n');
    if (text.length <= maxCharacters) return { text, truncated: false };
    return { text: `${text.slice(0, maxCharacters - 40)}\n（预览已截断，实际引用由宿主按预算生成）`, truncated: true };
  }

  const emptyBoard = () => ({ schema: 1, title: '未命名画板', origin: 'user', status: 'saved', view: { x: 0, y: 0, zoom: 1 }, nodes: [], edges: [] });

  // ── Pure toolbar, link-direction and navigation helpers (also unit-tested in Node) ──
  const TOOL_PIN_LABELS = Object.freeze({
    select: '选择', pan: '平移', text: '文字', note: '便签', rect: '矩形', ellipse: '椭圆', diamond: '菱形', connect: '连线',
  });
  const DEFAULT_PINNED_TOOLS = Object.freeze(['select', 'note', 'text', 'connect', 'rect', 'ellipse']);
  const TOOL_KEY_HINTS = Object.freeze({ select: 'V', pan: 'H', text: 'T', note: 'N', rect: 'R', ellipse: 'O', diamond: 'D', connect: 'C' });
  const LINK_DIRECTIONS = Object.freeze(['off', 'doc-to-board', 'board-to-doc', 'both']);
  const PINNED_STORAGE_KEY = 'paper-library:board-pinned-tools:v1';
  const LINK_DIRECTION_STORAGE_KEY = 'paper-library:board-link-direction:v1';

  function normalizePinnedTools(value, allowed = Object.values(TOOL_KEYS), fallback = DEFAULT_PINNED_TOOLS) {
    const allowedSet = new Set(allowed);
    if (!Array.isArray(value)) return [...fallback].filter(id => allowedSet.has(id));
    const seen = new Set(), result = [];
    for (const id of value) {
      if (typeof id !== 'string' || !allowedSet.has(id) || seen.has(id)) continue;
      seen.add(id); result.push(id);
    }
    return result;
  }
  function togglePinnedTool(pinned, tool, allowed = Object.values(TOOL_KEYS)) {
    const current = normalizePinnedTools(pinned, allowed, []);
    if (typeof tool !== 'string' || !allowed.includes(tool)) return current;
    if (current.includes(tool)) return current.filter(id => id !== tool);
    return allowed.filter(id => id === tool || current.includes(id));
  }
  function normalizeLinkDirection(value) {
    let raw = value;
    if (typeof raw === 'string' && raw.startsWith('"')) { try { raw = JSON.parse(raw); } catch { /* keep raw */ } }
    return LINK_DIRECTIONS.includes(raw) ? raw : 'both';
  }
  /** direction is 'doc-to-board' or 'board-to-doc'; 'both' allows both and 'off' allows neither. */
  function linkDirectionAllows(mode, direction) {
    const normalized = normalizeLinkDirection(mode);
    return direction === 'both' ? normalized !== 'off' : normalized === 'both' || normalized === direction;
  }
  const isSemanticZoomScale = zoom => Number.isFinite(zoom) && zoom < 0.3;

  function boardNodeSearchText(node) {
    const tags = Array.isArray(node?.tags) ? node.tags.join(' ') : (node?.tags || '');
    return [node?.text, node?.paper?.title, node?.paper?.citekey, node?.label, tags].filter(Boolean).join('\n').toLocaleLowerCase();
  }
  function searchBoardNodes(nodes, query) {
    const needle = String(query ?? '').trim().toLocaleLowerCase();
    if (!needle) return [];
    return (nodes || []).filter(node => boardNodeSearchText(node).includes(needle));
  }
  /** Ctrl+P belongs to the board only while the board is open and focus/pointer context is inside it. */
  function boardKeyContextActive({ open, target, root, stage, svg, activeElement, pointerInside = false }) {
    if (!open) return false;
    const contains = (parent, child) => Boolean(parent && child && (parent === child || (typeof parent.contains === 'function' && parent.contains(child))));
    if (contains(root, target) || contains(stage, target) || contains(svg, target)) return true;
    if (contains(root, activeElement) || contains(stage, activeElement) || (svg && activeElement === svg)) return true;
    const doc = root?.ownerDocument || null;
    const isDocTarget = !target || target === doc || target === doc?.body || target.tagName === 'BODY';
    return Boolean(pointerInside && isDocTarget);
  }

  /** One place decides how an edge is shaped, styled and hit-tested. It is the source module's
   *  implementation, so the drawn output and the exported PNG can never disagree. */
  function geometryFor(edge, from, to) {
    const api = sourceApi();
    // `points` is the drawn shape (elbow corners included); `userPoints` is what the reader
    // placed, which is what a bend-point drag must edit.
    const userPoints = api.edgePoints(from, to, edge.waypoints ?? [], edge.angle);
    const points = api.edgeRenderPoints(from, to, edge.kind ?? 'arrow', edge.waypoints ?? [], edge.angle);
    return { start: points[0], end: points[points.length - 1], points, userPoints, path: api.edgePath(points, edge.kind ?? 'arrow'), mid: api.edgeMidpoint(points) };
  }

  function edgeHitDistance(edge, from, to, point) {
    const geometry = geometryFor(edge, from, to);
    return sourceApi().distanceToPoints(geometry.points, point);
  }

  const EDGE_STROKE = { arrow: '#6b7268' };


  /**
   * Draw a board onto a 2D canvas for a still export. This deliberately paints from the
   * model instead of serializing the live SVG: the page's stylesheet, theme variables and
   * fonts never leak into the file, and the result is identical wherever it runs.
   */
  function renderToCanvas(board, canvas, options = {}) {
    const scale = options.scale ?? 2, padding = options.padding ?? 40;
    const palette = { background: '#ffffff', nodeFill: '#ffffff', nodeStroke: '#b9c3b6', paperFill: '#edf3fe', paperStroke: '#4176e6', noteFill: '#fdf6e8', ink: '#0f1115', muted: '#61666b', edge: '#6b7268', ...(options.palette ?? {}) };
    const bounds = boundsOf(board.nodes) ?? { x: 0, y: 0, w: 640, h: 360 };
    const width = Math.round((bounds.w + padding * 2) * scale), height = Math.round((bounds.h + padding * 2) * scale);
    canvas.width = Math.max(1, width);
    canvas.height = Math.max(1, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('当前环境不支持画布导出。');
    ctx.save();
    ctx.scale(scale, scale);
    ctx.fillStyle = palette.background;
    ctx.fillRect(0, 0, width / scale, height / scale);
    ctx.translate(padding - bounds.x, padding - bounds.y);
    const byId = new Map(board.nodes.map(node => [node.id, node]));
    const wrap = (text, perLine, lines) => {
      const value = String(text ?? '');
      const rows = [];
      let row = '';
      for (const character of value) {
        row += character;
        if (row.length >= perLine || character === '\n') { rows.push(row.replace(/\n$/, '')); row = ''; }
        if (rows.length >= lines) break;
      }
      if (row && rows.length < lines) rows.push(row);
      if (rows.join('').length < value.replace(/\n/g, '').length && rows.length) rows[rows.length - 1] = `${rows[rows.length - 1].slice(0, Math.max(0, perLine - 1))}…`;
      return rows;
    };
    // Edges first so nodes cover their ends.
    for (const edge of board.edges) {
      const from = byId.get(edge.from), to = byId.get(edge.to);
      if (!from || !to) continue;
      const geometry = edgeGeometry(from, to, edge.kind, edge.angle);
      ctx.strokeStyle = edge.origin === 'llm' ? palette.muted : palette.edge;
      ctx.lineWidth = 1.6;
      if (edge.origin === 'llm') ctx.setLineDash([6, 4]); else ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(geometry.start.x, geometry.start.y);
      ctx.lineTo(geometry.end.x, geometry.end.y);
      ctx.stroke();
      ctx.setLineDash([]);
      if (edge.kind === 'arrow') {
        const angle = Math.atan2(geometry.end.y - geometry.start.y, geometry.end.x - geometry.start.x), size = 9;
        ctx.fillStyle = palette.edge;
        ctx.beginPath();
        ctx.moveTo(geometry.end.x, geometry.end.y);
        ctx.lineTo(geometry.end.x - size * Math.cos(angle - Math.PI / 7), geometry.end.y - size * Math.sin(angle - Math.PI / 7));
        ctx.lineTo(geometry.end.x - size * Math.cos(angle + Math.PI / 7), geometry.end.y - size * Math.sin(angle + Math.PI / 7));
        ctx.closePath();
        ctx.fill();
      }
      if (edge.label) {
        ctx.fillStyle = palette.muted;
        ctx.font = '11px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(String(edge.label).slice(0, 40), geometry.mid.x, geometry.mid.y - 5);
        ctx.textAlign = 'left';
      }
    }
    for (const node of board.nodes) {
      const b = nodeBounds(node);
      const isPaper = node.kind === 'paper';
      ctx.fillStyle = isPaper ? palette.paperFill : node.kind === 'note' ? palette.noteFill : palette.nodeFill;
      ctx.strokeStyle = node.color ?? (isPaper ? palette.paperStroke : palette.nodeStroke);
      ctx.lineWidth = node.origin === 'llm' ? 1.2 : 1.5;
      if (node.origin === 'llm') ctx.setLineDash([5, 3]); else ctx.setLineDash([]);
      ctx.beginPath();
      if (node.kind === 'ellipse') ctx.ellipse(b.cx, b.cy, b.w / 2, b.h / 2, 0, 0, Math.PI * 2);
      else if (node.kind === 'diamond') { ctx.moveTo(b.cx, b.y); ctx.lineTo(b.right, b.cy); ctx.lineTo(b.cx, b.bottom); ctx.lineTo(b.x, b.cy); ctx.closePath(); }
      else if (node.kind === 'text') ctx.rect(b.x, b.y, b.w, b.h);
      else { const radius = NODE_RADIUS[node.kind] ?? 10; ctx.moveTo(b.x + radius, b.y); ctx.arcTo(b.right, b.y, b.right, b.bottom, radius); ctx.arcTo(b.right, b.bottom, b.x, b.bottom, radius); ctx.arcTo(b.x, b.bottom, b.x, b.y, radius); ctx.arcTo(b.x, b.y, b.right, b.y, radius); ctx.closePath(); }
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = palette.ink;
      ctx.font = '13px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
      const inner = Math.max(4, b.w - 20), perLine = Math.max(4, Math.floor(inner / 13));
      if (isPaper && node.paper) {
        ctx.fillStyle = palette.muted;
        ctx.font = '11px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
        ctx.fillText(String([node.paper.year, node.paper.citekey].filter(Boolean).join(' · ') || '文献').slice(0, 60), b.x + 10, b.y + 18);
        ctx.fillStyle = palette.ink;
        ctx.font = '13px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
        wrap(node.text || node.paper.title || node.paper.id, perLine, 4).forEach((line, index) => ctx.fillText(line, b.x + 10, b.y + 42 + index * 17));
      } else {
        wrap(node.text, perLine, 6).forEach((line, index) => ctx.fillText(line, b.x + 10, b.y + 24 + index * 17));
      }
    }
    ctx.restore();
    return canvas;
  }

  /**
   * One knowledge-graph node becomes one board node. A paper-typed graph node keeps its
   * paper binding; anything else becomes a concept/text node carrying only the label the
   * graph already showed, so the board never invents metadata the graph did not have.
   */
  function nodeFromGraphPayload(payload) {
    if (!payload || typeof payload !== 'object') throw new Error('这个图节点没有可加入画板的内容。');
    const label = String(payload.label ?? '').trim().slice(0, LIMITS.text);
    if (!label) throw new Error('这个图节点没有可加入画板的名称。');
    if (payload.paper?.id) return paperNode({ id: payload.paper.id, title: payload.paper.title ?? label, year: payload.paper.year, citekey: payload.paper.citekey }, { x: 0, y: 0 });
    const kind = ['note', 'concept', 'text'].includes(payload.kind) ? payload.kind : 'concept';
    return createNode(kind, { x: 0, y: 0 }, label);
  }

  function create(options = {}) {
    const root = options.root;
    const api = options.api;
    const toast = options.toast || (() => {});
    const onClose = options.onClose || (() => {});
    const onOpenPaper = options.onOpenPaper || null;
    // A static host has no library and no composer; those controls are hidden rather than faked.
    const capabilities = { libraryPapers: true, conversation: true, projects: false, ...(options.capabilities ?? {}) };
    const doc = root.ownerDocument || document;
    const $ = id => doc.getElementById(id);
    const stage = $('board-stage');
    const markdownPane = $('board-markdown');
    const markdownInput = $('board-markdown-input');
    const markdownPreview = $('board-markdown-preview');
    const markdownMap = $('board-markdown-map');
    let markdownTimer;
    let markdownLayout = 'side';
    let board = emptyBoard();
    let boardId = null;
    let boardLoadTicket = 0;
    let flowUI = null, flowOpening = null;
    const publishFlowWindow = active => { if (window.parent && window.parent !== window && window.location?.origin) window.parent.postMessage({type:'paper-library:flow-window',version:1,active:active||Boolean(options.hasPendingAnnotations?.())}, window.location.origin); };
    let revision = 0;
    let view = { x: 0, y: 0, zoom: 1 };
    let tool = 'select';
    let selection = new Set();
    let open = false;
    let fullscreenTask = null, fullscreenFocusBefore = null, ownsFullscreen = false;
    /** False until a board record has actually loaded. The canvas is interactive as soon as the
     *  view opens, and the first listing may still be waiting out the server's admission retry, so
     *  without this guard a shape drawn in that window lands on an unsaved board that the load
     *  then replaces — the reader's work would disappear with no warning. */
    let ready = false;
    let history = [];
    let historyIndex = -1;
    let saveTimer = null;
    let pendingSave = false;
    /** The board write currently in flight, so one save never overlaps another. */
    let saving = null;
    let conflict = null;
    let drag = null;
    let connectFrom = null;
    let editor = null;
    let spaceDown = false;
    let live = true;
    const boardList = $('board-select');
    let boardSummaries = [];
    const allowedToolNames = Object.values(TOOL_KEYS);
    const readLocalPref = key => { try { const raw = window.localStorage?.getItem(key); return raw == null ? null : JSON.parse(raw); } catch { return null; } };
    const writeLocalPref = (key, value) => { try { window.localStorage?.setItem(key, JSON.stringify(value)); } catch { /* private mode or static host without storage */ } };
    let pinnedTools = normalizePinnedTools(readLocalPref(PINNED_STORAGE_KEY), allowedToolNames);
    let linkDirection = normalizeLinkDirection(readLocalPref(LINK_DIRECTION_STORAGE_KEY) ?? 'both');
    let linkDirectionSelect = null, dockEl = null, dockToolsEl = null, morePanelEl = null, moreButtonEl = null, moreListEl = null;
    const movedButtonRefs = new Map();
    let findBarEl = null, findInputEl = null, findCountEl = null, deleteUndoEl = null, deleteUndoLabelEl = null, originalToolsGroup = null;
    let findMatches = [], findIndex = -1, findLastQuery = '', findOpen = false, findPositioned = false, findFlight = null;
    let deleteUndoTimer = null, flashNodeId = null, flashTimer = null, boardPointerInside = false, narrowObserver = null;

    /** One element factory for the whole board surface: the panel and board-render.js draw the
     *  same DOM, so they build it the same way. */
    const renderApi = () => {
      const api = window.PaperBoardRender;
      if (!api) throw new Error('画板需要 board-render.js：绘制由它负责。');
      return api;
    };
    const { svgEl, el } = renderApi().createElements(doc);
    const status = (message, kind = '') => { const node = $('board-status'); if (!node) return; node.textContent = message; node.classList.toggle('is-error', kind === 'error'); node.classList.toggle('is-saved', kind === 'saved'); };

    const defs = svgEl('defs');
    const marker = svgEl('marker', { id: 'board-arrowhead', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' });
    marker.append(svgEl('path', { d: 'M 0 0 L 10 5 L 0 10 z', fill: 'context-stroke' }));
    defs.append(marker);
    const viewport = svgEl('g');
    const edgeLayer = svgEl('g', { 'aria-label': '连线' });
    const nodeLayer = svgEl('g', { 'aria-label': '节点' });
    const marquee = svgEl('rect', { class: 'board-marquee', hidden: 'hidden', rx: 3 });
    viewport.append(edgeLayer, nodeLayer, marquee);
    const svg = svgEl('svg', { id: 'board-canvas', tabindex: '0', role: 'application', 'aria-label': '文献画板画布，使用方向键移动选中节点，Delete 删除' });
    svg.append(defs, viewport);
    const editorLayer = el('div', 'board-editor-layer');
    const empty = el('div', 'board-empty');
    empty.append(el('strong', null, '空白画板'), el('span', null, '选择形状后点击画布，或把文献拖进来。'));
    stage.replaceChildren(svg, editorLayer, empty);

    const hostFullscreen = el('button', 'button subtle board-host-fullscreen', '⤢');
    hostFullscreen.type = 'button'; hostFullscreen.id = 'board-host-fullscreen';
    hostFullscreen.title = '在 DSH 侧栏全屏展开 / 退出全屏';
    hostFullscreen.setAttribute('aria-label', '在 DSH 侧栏全屏展开 / 退出全屏');
    hostFullscreen.style.flex = 'none';
    hostFullscreen.hidden = !(window.parent && window.parent !== window);
    hostFullscreen.addEventListener('click', () => {
      if (window.parent && window.parent !== window) window.parent.postMessage({ type: 'paper-library:sidebar-fullscreen', version: 1 }, window.location.origin);
    });
    $('board-fullscreen')?.parentNode?.append(hostFullscreen);

    const byId = id => board.nodes.find(node => node.id === id);
    const selectedNodes = () => board.nodes.filter(node => selection.has(node.id));
    const currentContext = () => open && ready && boardId ? { kind: 'board', id: boardId, title: board.title || '未命名画板' } : null;
    const notifyContext = (closed = false) => { if (live && (open || closed)) options.onContext?.(currentContext()); };
    const surfaceSize = () => { const rect = stage.getBoundingClientRect?.(); return { width: Math.max(1, rect?.width || 800), height: Math.max(1, rect?.height || 520) }; };

    // ── Conversation bridge ────────────────────────────────────────────────────────
    // The iframe asks the host client plugin to place a reference chip in the composer.
    // It sends identity only; the frozen material stays in the host's snapshot store.
    const bridgeApi = () => {
      const api = window.PaperBoardBridge;
      if (!api) throw new Error('画板需要 board-bridge.js：放入对话由它和主对话通信。');
      return api;
    };
    /** Created before the message listener is bound and only once: a listener that looks up a
     *  later-created instance would drop every answer that arrives before the first send. */
    function createBridge() {
      return bridgeApi().create({
        doc,
        api: () => api,
        capabilities: () => capabilities,
        boardId: () => boardId,
        live: () => live,
        board: () => board,
        conflict: () => Boolean(conflict),
        flush: () => flush(),
        sessionId: () => options.getSessionId?.() ?? null,
        toast: (message, error = false) => toast(message, error),
      });
    }
    const bridge = createBridge();
    const onBridgeResult = event => bridge.onResult(event);

    /** Freeze what the reader sees, then ask the host to place its chip in the draft. */
    const sendToConversation = () => bridge.send();

    /** The drawing surface itself: shape, edge and viewport painting lives in board-render.js,
     *  which reads the panel's state through accessors so it always draws the current board. */
    const painter = renderApi().create({
      doc,
      dom: { stage, viewport, edgeLayer, nodeLayer, empty },
      board: () => board,
      view: () => view,
      selection: () => selection,
      live: () => live,
      connectFrom: () => connectFrom,
      editing: () => editor?.node ?? null,
      sourceApi,
      nodeBounds,
      geometryFor,
      round,
      nodeRadius: NODE_RADIUS,
      // Panel chrome that follows a full render: the undo/redo and delete controls and the
      // empty-state hint are the shell's business, not the renderer's.
      // The inline editor is a DOM overlay, so it follows the scene explicitly.
      onViewApplied: () => { syncTextEditor(); syncSemanticZoom(); },
      onRendered: () => {
        const undo = $('board-undo'), redo = $('board-redo');
        if (undo) undo.disabled = historyIndex <= 0;
        if (redo) redo.disabled = historyIndex >= history.length - 1;
        const del = $('board-delete');
        if (del) del.disabled = !boardId;
        syncSemanticZoom();
        applyFlashClass();
      },
    });
    const { applyView, renderNode, renderEdge, render, redrawGeometry, noteFoldPath } = painter;

    function pushHistory() {
      const snapshot = JSON.stringify({ nodes: board.nodes, edges: board.edges });
      if (history[historyIndex] === snapshot) return;
      history = history.slice(0, historyIndex + 1);
      history.push(snapshot);
      if (history.length > LIMITS.undo) history.shift();
      historyIndex = history.length - 1;
    }
    function restoreHistory(index) {
      if (index < 0 || index >= history.length) return;
      const snapshot = JSON.parse(history[index]);
      board = { ...board, nodes: snapshot.nodes, edges: snapshot.edges };
      historyIndex = index;
      const valid = new Set([...board.nodes.map(node => node.id), ...board.edges.map(edge => edge.id)]);
      selection = new Set([...selection].filter(id => valid.has(id)));
      render(); scheduleSave();
    }
    const undo = () => { hideDeleteUndo(); if (historyIndex > 0) restoreHistory(historyIndex - 1); };
    const redo = () => { if (historyIndex < history.length - 1) restoreHistory(historyIndex + 1); };

    function mutate(apply) {
      const previous = board;
      try { board = apply(board); } catch (error) { toast(error.message, true); return false; }
      if (board !== previous) { pushHistory(); render(); scheduleSave(); }
      return true;
    }

    function showMarkdownPreview(show) {
      if (!markdownPane) return;
      markdownPreview.hidden = !show;
      stage.hidden = show;
      $('board-markdown-preview-toggle').setAttribute('aria-pressed', String(show));
      if (!show) markdownMap.width = markdownMap.height = 0;
    }

    function refreshMarkdown() {
      clearTimeout(markdownTimer);
      if (!markdownPane || markdownPane.hidden || !ready) return;
      const output = $('board-markdown-status'), emptyMap = $('board-markdown-empty');
      const insert = $('board-markdown-insert');
      insert.disabled = markdownMap.hidden = emptyMap.hidden = true;
      output.textContent = '';
      output.classList.remove('is-error');
      try {
        const graph = board.markdown?.trim() && sourceApi().fromMarkdown(board.markdown, { title: board.title });
        if (graph) {
          const bounds = boundsOf(graph.nodes);
          const colors = doc.defaultView.getComputedStyle(markdownPreview);
          const palette = {
            background: colors.getPropertyValue('--paper').trim() || '#fff',
            nodeFill: colors.getPropertyValue('--surface').trim() || '#fff',
            noteFill: colors.getPropertyValue('--surface').trim() || '#fdf6e8',
            nodeStroke: colors.getPropertyValue('--line').trim() || '#b9c3b6',
            ink: colors.getPropertyValue('--ink').trim() || '#0f1115',
            edge: colors.getPropertyValue('--muted').trim() || '#6b7268',
          };
          renderToCanvas(graph, markdownMap, { padding: 24, scale: Math.min(1, 4096 / (Math.max(bounds.w, bounds.h) + 48)), palette });
          markdownMap.hidden = insert.disabled = false;
          output.textContent = `${graph.nodes.length} 个节点`;
          return;
        }
        emptyMap.textContent = board.markdown?.trim() ? '文稿里还没有可生成导图的标题、列表或段落。' : '添加标题、列表或段落，查看导图。';
      } catch (error) {
        output.textContent = error.message;
        output.classList.add('is-error');
        emptyMap.textContent = '导图预览暂不可用。';
      }
      emptyMap.hidden = false;
    }

    function toggleMarkdown(show, focus = true) {
      if (!markdownPane || show && !ready) return;
      commitTextEdit();
      closeMenus(null);
      markdownPane.hidden = !show;
      $('board-markdown-open').setAttribute('aria-expanded', String(show));
      showMarkdownPreview(show);
      clearTimeout(markdownTimer);
      if (show) {
        markdownInput.value = board.markdown || '';
        refreshMarkdown();
        if (focus) markdownInput.focus();
      }
      resize();
    }

    function insertMarkdown() {
      if (!ready || !board.markdown?.trim()) return;
      let additions;
      try {
        const graph = sourceApi().fromMarkdown(board.markdown, { title: board.title });
        if (!graph) return;
        if (board.nodes.length + graph.nodes.length > LIMITS.nodes || board.edges.length + graph.edges.length > LIMITS.edges) {
          throw new Error('加入后将超过画板容量，请把导图加入空白画板。');
        }
        const bounds = boundsOf(board.nodes), diagram = boundsOf(graph.nodes);
        const dx = (bounds ? bounds.x + bounds.w + 96 : 0) - diagram.x;
        const dy = (bounds?.y ?? 0) - diagram.y;
        const ids = new Map(graph.nodes.map(node => [node.id, makeId('n')]));
        const nodes = graph.nodes.map(node => ({ ...node, x: round(node.x + dx), y: round(node.y + dy), id: ids.get(node.id) }));
        const edges = graph.edges.map(edge => ({ ...edge, from: ids.get(edge.from), to: ids.get(edge.to), id: makeId('e') }));
        if (nodes.some(({ x, y }) => Math.max(Math.abs(x), Math.abs(y)) > sourceApi().LIMITS.coordinate)) throw new Error('导图放不进当前画板的坐标范围。');
        additions = { nodes, edges };
      } catch (error) { toast(error.message, true); return; }
      showMarkdownPreview(false);
      view = viewportFor(additions.nodes, surfaceSize());
      selection = new Set(additions.nodes.map(node => node.id));
      mutate(current => ({ ...current, nodes: [...current.nodes, ...additions.nodes], edges: [...current.edges, ...additions.edges] }));
      $('board-markdown-insert').disabled = true;
      renderInspector();
      saveNow();
      svg.focus();
    }

    function scheduleSave() {
      if (!live || !boardId) return;
      pendingSave = true;
      status('有未保存的改动');
      // A node being typed into is empty until the edit commits; writing it now would be
      // rejected (or would drop the node under the reader's cursor). The commit re-arms this.
      if (editor) { if (saveTimer !== null) { clearTimeout(saveTimer); saveTimer = null; } return; }
      if (saveTimer !== null) clearTimeout(saveTimer);
      saveTimer = setTimeout(() => { saveTimer = null; void flush(); }, LIMITS.saveDelay);
    }

    /**
     * Save now instead of waiting out the debounce.
     *
     * The debounce exists to fold what a reader does *continuously* — typing, dragging — into one
     * write. The moments where they expect their work to be durable are discrete instead: dropping a
     * new shape, finishing a connection, clicking off everything onto empty canvas. Those come here.
     * An open editor still holds the write back (the node has no text yet), and its commit calls this
     * too, so naming a shape saves it as soon as the name is committed.
     */
    function saveNow() {
      if (saveTimer !== null) { clearTimeout(saveTimer); saveTimer = null; }
      if (!pendingSave) return;
      void flush();
    }

    /** `scheduleSave()` followed by `saveNow()`, for edits that do not go through `mutate()` — the
     *  drag fast path writes the board directly, so it has to arm the change before flushing it. */
    function settleNow() {
      scheduleSave();
      saveNow();
    }

    /** The parts of a board a local edit can change while a write is in flight. */
    const localContent = value => JSON.stringify({ title: value.title, nodes: value.nodes, edges: value.edges, style: value.style ?? null, links: value.links ?? null, markdown: value.markdown ?? '' });

    /**
     * Saving is debounced, so anything that takes the board away — closing the view,
     * switching boards, unloading the page — must settle first. Otherwise an edit made
     * in the last debounce window would silently disappear.
     */
    async function settle({ keepalive = false } = {}) {
      if (saveTimer !== null) { clearTimeout(saveTimer); saveTimer = null; }
      // A write already in flight has to finish before the board goes away, and whatever it left
      // pending is written here — with keepalive when the page is unloading. Without this, closing
      // the view during an in-flight save would drop the edit that arrived after it started.
      if (saving) { try { await saving; } catch { /* flush has already reported it */ } }
      if (!pendingSave) return;
      await flush({ keepalive });
    }

    async function flush({ keepalive = false } = {}) {
      // `boardId` is absent until the first record loads, so an edit made during that window has
      // nowhere to go; saying so beats pretending it was stored.
      if (!live || !boardId) { pendingSave = false; if (live) status('画板尚未读取完成，这次改动没有保存。', 'error'); return; }
      if (!pendingSave) return;
      // Held back until the open edit commits: the node being typed into is empty right now.
      if (editor) return;
      // A write is already in flight. Leave this change pending — its follow-up writes it — instead
      // of sending a second request with the same `expected_revision`, which the host would answer
      // as a conflict the reader never caused.
      if (saving) return;
      const payload = { ...board, view: { x: view.x, y: view.y, zoom: clamp(view.zoom, 0.2, LIMITS.zoomMax) } };
      const sent = localContent(payload);
      pendingSave = false;
      status('正在保存…');
      // One write at a time. Saving eagerly makes two writes easy to overlap — name one shape while
      // the previous one is still unanswered — and both would carry the same `expected_revision`,
      // so the second would come back as a conflict the reader never caused. Anything that arrived
      // meanwhile is left pending and written by the follow-up below.
      const request = api('board_save', { id: boardId, board: payload, expected_revision: revision }, keepalive ? { keepalive: true } : {});
      saving = request;
      let wrote = false;
      try {
        const result = await request;
        wrote = true;
        if (!live) return;
        revision = result.revision;
        // Adopt the host's copy only when the reader has not changed the board while this write was
        // in flight. Saving eagerly makes that window easy to hit — drop a shape, start the next one
        // — and blindly assigning would discard the newer local edit and then save the old version
        // over it. The host's metadata (status, timestamps, revision) is adopted either way.
        board = localContent(board) === sent
          ? result.board
          : { ...result.board, title: board.title, nodes: board.nodes, edges: board.edges, style: board.style, links: board.links, markdown: board.markdown };
        conflict = null;
        renderConflict();
        status('已保存', 'saved');
        notifyContext();
        if (result.board.status !== board.status) render();
      } catch (error) {
        if (!live) return;
        if (error.code === 'STATE_CONFLICT') {
          conflict = { current: error.current ?? null };
          status('画板已在别处修改', 'error');
          renderConflict();
          return;
        }
        pendingSave = true;
        // The host reports node problems by position; select that node so the reader can fix it —
        // but repeat the host's own reason rather than assuming what it is. The only node-level
        // rejection there used to be was an empty node, and that is no longer a rejection at all.
        const named = /第 (\d+) 个节点/.exec(error.message ?? '');
        const target = named ? board.nodes[Number(named[1]) - 1] : null;
        if (target) {
          select([target.id]);
          render(); renderInspector();
          const reason = error.message || '这个节点无法保存。';
          status(reason, 'error');
          toast(`已选中出错的那个节点：${reason}`, true);
          return;
        }
        status(error.message || '保存失败', 'error');
        toast(error.message || '画板保存失败', true);
      } finally {
        // Whether it succeeded or failed, the write is no longer in flight. A failure keeps
        // `pendingSave` true on purpose, so a retry happens at the next settle or explicit moment
        // rather than in a tight loop.
        if (saving === request) saving = null;
      }
      // Edits that arrived while this write was in flight were left pending on purpose: write them
      // now rather than leaving 「有未保存的改动」 on screen until the reader touches something else.
      // This has to run after the marker is released — otherwise the follow-up would see a write
      // still "in flight" and no-op.
      if (wrote && pendingSave && live) saveNow();
    }

    function renderConflict() {
      const banner = $('board-conflict');
      if (!banner) return;
      banner.hidden = !conflict;
      if (conflict) {
        const note = $('board-conflict-note');
        if (note) note.textContent = '这个画板已在另一个窗口修改。你的改动仍在这里，没有被覆盖。';
      }
    }

    /** Conflict recovery keeps both sides: reload the stored board, or keep editing and save as new. */
    async function resolveConflict(choice) {
      if (!conflict) return;
      if (choice === 'reload') {
        conflict = null; renderConflict();
        await load(boardId, { discard: true });
        toast('已载入另一窗口保存的版本');
        return;
      }
      // Save the local board as a new record; nothing is discarded and nothing is overwritten.
      try {
        const result = await api('board_create', { board: { ...board, title: `${board.title}（本地副本）`.slice(0, LIMITS.title) } });
        if (!live) return;
        boardId = result.board.id; revision = result.revision; board = result.board;
        conflict = null; pendingSave = false; renderConflict(); render();
        await refreshList();
        status('已另存为新画板', 'saved');
      } catch (error) { toast(error.message || '另存失败', true); }
    }

    function select(ids, additive = false) {
      const next = additive ? new Set(selection) : new Set();
      for (const id of ids) { if (additive && next.has(id)) next.delete(id); else next.add(id); }
      selection = next;
      render();
      renderInspector();
    }

    function renderInspector() {
      if (open && boardId && !flowUI?.isOpen()) options.onCanvasContext?.({ id: boardId, target: { kind: 'board', node_ids: selectedNodes().map(node => node.id) } });
      renderLinks();
      syncInspector();
      const relation = $('board-relation');
      const label = $('board-edge-label-input');
      const color = $('board-color');
      const edgeKind = $('board-edge-kind');
      const edgeArrow = $('board-edge-arrow');
      const edgeDashed = $('board-edge-dashed');
      const nodes = selectedNodes();
      const edges = board.edges.filter(edge => selection.has(edge.id));
      const single = nodes.length === 1 ? nodes[0] : null;
      if (relation) {
        relation.disabled = edges.length !== 1;
        if (edges.length === 1) relation.value = edges[0].relation ?? 'related';
        else if (!edges.length) relation.value = '';
      }
      if (label) {
        label.disabled = edges.length !== 1;
        label.value = edges.length === 1 ? (edges[0].label ?? '') : '';
      }
      if (color) {
        color.disabled = !single;
        color.value = single?.color ?? '';
      }
      if (edgeKind) { edgeKind.disabled = edges.length !== 1; if (edges.length === 1) edgeKind.value = edges[0].kind ?? 'arrow'; }
      if (edgeArrow) { edgeArrow.disabled = edges.length !== 1; if (edges.length === 1) edgeArrow.value = edges[0].arrow ?? 'forward'; }
      if (edgeDashed) { edgeDashed.disabled = edges.length !== 1; edgeDashed.checked = edges.length === 1 && edges[0].dashed === true; }
      const edgeAngleSelect = $('board-edge-angle');
      if (edgeAngleSelect) { edgeAngleSelect.disabled = edges.length !== 1; if (edges.length === 1) edgeAngleSelect.value = String(edgeAngle(edges[0].angle)); }
      const kind = $('board-kind');
      if (kind) { kind.disabled = !single; if (single) kind.value = single.kind; }
      const count = $('board-selection');
      if (count) count.textContent = nodes.length + edges.length ? `已选 ${nodes.length} 个节点 · ${edges.length} 条连线` : '未选择';
    }

    function deleteSelection() {
      if (!selection.size) return false;
      let removedCount = 0, removedPaperCount = 0;
      const changed = mutate(current => {
        const next = model.removeItems(current, [...selection]);
        removedCount = (current.nodes.length - next.nodes.length) + (current.edges.length - next.edges.length);
        removedPaperCount = current.nodes.filter(node => selection.has(node.id) && (node.kind === 'paper' || node.paper?.id)).length;
        return next;
      });
      if (!changed || !removedCount) return false;
      selection = new Set();
      render(); renderInspector(); saveNow();
      showDeleteUndo(removedCount, removedPaperCount);
      return true;
    }

    function scenePointFromEvent(event) {
      const rect = stage.getBoundingClientRect();
      return toScene({ x: event.clientX - rect.left, y: event.clientY - rect.top }, view);
    }

    /** Place the inline editor over its node at the current zoom and pan. */
    function placeTextEditor(area, node) {
      const screen = toScreen({ x: node.x, y: node.y }, view);
      area.style.left = `${screen.x}px`; area.style.top = `${screen.y}px`;
      area.style.width = `${Math.max(60, node.w * view.zoom)}px`; area.style.height = `${Math.max(40, node.h * view.zoom)}px`;
    }
    /** Keep an open editor over its node; panning and zooming move the scene, not the DOM layer. */
    function syncTextEditor() {
      if (!editor) return;
      const node = byId(editor.node);
      if (!node) { closeTextEdit(); return; }
      placeTextEditor(editor.area, node);
    }

    function startTextEdit(node, seed = '') {
      closeTextEdit();
      const area = el('textarea', 'board-text-editor');
      // Typing with a node selected opens the editor seeded with that character, the way a whiteboard
      // does it; with no seed the whole existing text is selected, which is the double-click flow.
      area.value = seed || String(node.text || '');
      area.maxLength = LIMITS.text;
      area.setAttribute('aria-label', `编辑${KIND_LABEL[node.kind] || '节点'}文本`);
      placeTextEditor(area, node);
      // An unnamed shape is content: a reader who draws a rectangle to hold a place should keep it,
      // so leaving the editor empty stores the shape instead of discarding it. The canvas shows
      // 「（空）」 in it and the outline names it by kind, so nothing is pretending to have text.
      const commit = () => {
        const value = area.value;
        closeTextEdit();
        if (!byId(node.id)) return;
        mutate(current => model.setNodeText(current, node.id, value));
        // Naming a shape is the end of creating it, so the new element is written now.
        saveNow();
      };
      area.addEventListener('blur', commit);
      area.addEventListener('keydown', event => {
        if (event.key === 'Escape') { event.preventDefault(); commit(); }
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); commit(); }
      });
      editor = { node: node.id, area, commit };
      editorLayer.append(area);
      // The canvas hides this node's own text while the editor is open.
      painter.nodeElement(node.id)?.classList.add('is-editing');
      area.focus();
      if (seed) area.setSelectionRange(area.value.length, area.value.length);
      else area.select();
    }
    function closeTextEdit() {
      if (!editor) return;
      const { node, area } = editor;
      editor = null;
      area.remove();
      painter.nodeElement(node)?.classList.remove('is-editing');
    }
    /** The toolbar's menus: one open at a time, closed by Escape or a click outside. */
    const MENU_IDS = Object.freeze([['board-files-open', 'board-files'], ['board-layout-open', 'board-layout-panel'], ['board-project-open', 'board-project-panel'], ['board-menu-open', 'board-menu']]);
    const menuEntries = () => MENU_IDS.map(([trigger, panel]) => ({ trigger: $(trigger), panel: $(panel) })).filter(entry => entry.trigger && entry.panel);
    function positionMenus() {
      for (const { trigger, panel } of menuEntries()) if (panel.classList.contains('is-open')) window.PaperFloatingWindows?.placeBelow(trigger, panel);
      const inspector = $('board-inspector');
      if (inspector?.classList.contains('is-open') && stage) {
        const sr = stage.getBoundingClientRect(), iw = Math.min(300, Math.max(140, sr.width - 20));
        inspector.style.position = 'fixed';
        inspector.style.top = Math.round(Math.max(8, sr.top + 8)) + 'px';
        inspector.style.left = Math.round(Math.max(8, sr.right - iw - 8)) + 'px';
        inspector.style.right = 'auto';
        inspector.style.maxHeight = Math.max(120, Math.round(sr.height - 20)) + 'px';
        inspector.style.zIndex = '64';
      }
    }
    function syncMenus() {
      for (const { trigger, panel } of menuEntries()) { const next = String(panel.classList.contains('is-open')); if (trigger.getAttribute('aria-expanded') !== next) trigger.setAttribute('aria-expanded', next); }
      positionMenus();
    }
    function closeMenus(keep) {
      for (const { panel } of menuEntries()) if (panel !== keep) panel.classList.remove('is-open');
      syncMenus();
    }
    /** Node and link settings only exist while something is selected. */
    function syncInspector() {
      const inspector = $('board-inspector');
      if (!inspector) return;
      const nodes = selectedNodes().length, edges = board.edges.filter(edge => selection.has(edge.id)).length;
      const nodeRow = $('board-inspector-node'), edgeRow = $('board-inspector-edge');
      if (nodeRow) nodeRow.hidden = nodes !== 1;
      if (edgeRow) edgeRow.hidden = edges !== 1;
      inspector.classList.toggle('is-open', nodes === 1 || edges === 1);
      positionMenus();
    }

    /** Finish an open edit before the board is written or closed; nothing is left half-typed. */
    function commitTextEdit() {
      if (editor) editor.commit();
    }

    function beginDrag(event) {
      const point = scenePointFromEvent(event);
      const mode = tool;
      if (mode === 'pan' || event.button === 1 || spaceDown) {
        drag = { kind: 'pan', startClient: { x: event.clientX, y: event.clientY }, startView: { ...view } };
        svg.classList.add('is-panning');
        return;
      }
      if (mode === 'connect') {
        const target = hitNode(board.nodes, point);
        if (!target) { connectFrom = null; render(); return; }
        if (!connectFrom) { connectFrom = target; select([target]); render(); return; }
        if (connectFrom === target) { toast('连线需要两个不同的节点。', true); connectFrom = null; render(); return; }
        const from = connectFrom;
        connectFrom = null;
        let created = null;
        if (mutate(current => { const result = model.addEdge(current, from, target, { kind: edgeDefaults(current).kind, angle: edgeDefaults(current).angle }); created = result.edge; return result.board; })) {
          // The new edge becomes the selection, and the tool returns to selection so the
          // reader can immediately style it or drag a bend point into it.
          if (created) select([created.id]);
          setTool('select');
        }
        render();
        if (created) saveNow();
        return;
      }
      if (SHAPE_TOOLS.includes(mode)) {
        const node = createNode(mode, point, mode === 'text' ? '' : '');
        if (!mutate(current => model.addNode(current, node))) return;
        select([node.id]);
        startTextEdit(byId(node.id));
        setTool('select');
        return;
      }
      // Selection handles belong to the single selected node, checked geometrically.
      const single = selectedNodes().length === 1 ? selectedNodes()[0] : null;
      if (single) {
        const bounds = nodeBounds(single), tolerance = LIMITS.handle / view.zoom;
        if (Math.abs(point.x - bounds.right) <= tolerance && Math.abs(point.y - bounds.bottom) <= tolerance) {
          drag = { kind: 'resize', id: single.id, start: point, node: { ...single } };
          return;
        }
        if (Math.abs(point.x - (bounds.right + 4)) <= tolerance && Math.abs(point.y - bounds.cy) <= tolerance) {
          drag = { kind: 'connect', id: single.id, start: point };
          return;
        }
      }
      // A selected edge owns its bend points: a handle drags it, Alt+click removes it, and
      // dragging anywhere else on the line inserts a new one at that leg.
      const selectedEdge = board.edges.find(edge => selection.has(edge.id));
      if (selectedEdge) {
        const from = byId(selectedEdge.from), to = byId(selectedEdge.to);
        if (from && to) {
          const geometry = geometryFor(selectedEdge, from, to);
          const near = Math.max(LIMITS.handle, (source()?.LIMITS ? LIMITS.hit : LIMITS.hit) ) / view.zoom;
          const handleIndex = (selectedEdge.waypoints ?? []).findIndex(entry => Math.hypot(point.x - entry[0], point.y - entry[1]) <= near);
          if (handleIndex >= 0 && event.altKey) {
            const next = (selectedEdge.waypoints ?? []).filter((_, index) => index !== handleIndex);
            mutate(current => model.setEdge(current, selectedEdge.id, { waypoints: next.length ? next : undefined }));
            return;
          }
          if (handleIndex >= 0) { drag = { kind: 'waypoint', edgeId: selectedEdge.id, index: handleIndex, points: geometry.userPoints }; return; }
          const api = source();
          const distance = api ? api.distanceToPoints(geometry.points, point) : distanceToSegment(point, geometry.start, geometry.end);
          if (distance <= LIMITS.hit / view.zoom && (selectedEdge.waypoints ?? []).length < (api?.LIMITS.waypoints ?? LIMITS.waypoints)) {
            drag = { kind: 'waypoint', edgeId: selectedEdge.id, index: -1, points: geometry.userPoints };
            return;
          }
        }
      }
      const nodeId = hitNode(board.nodes, point);
      if (nodeId) {
        if (event.shiftKey) { select([nodeId], true); return; }
        if (!selection.has(nodeId)) select([nodeId]);
        drag = { kind: 'move', start: point, ids: [...selection].filter(id => byId(id)), moved: false };
        return;
      }
      const edgeId = hitEdge(board.nodes, board.edges, point, LIMITS.hit / view.zoom);
      if (edgeId) { select([edgeId], event.shiftKey); return; }
      // Empty canvas: the reader is done with what they were doing, so the click ends any open edit,
      // clears the selection (no need to reach for the select tool) and writes the pending change.
      // Shift keeps the selection, and a marquee drag replaces it on release.
      commitTextEdit();
      if (!event.shiftKey) select([]);
      saveNow();
      drag = { kind: 'marquee', start: point, additive: event.shiftKey };
      marquee.removeAttribute('hidden');
    }

    function continueDrag(event) {
      if (!drag) return;
      if (drag.kind === 'pan') {
        view = { ...view, x: round(drag.startView.x + (event.clientX - drag.startClient.x)), y: round(drag.startView.y + (event.clientY - drag.startClient.y)) };
        applyView();
        return;
      }
      const point = scenePointFromEvent(event);
      if (drag.kind === 'move') {
        const dx = point.x - drag.start.x, dy = point.y - drag.start.y;
        if (!dx && !dy) return;
        board = model.moveNodes(board, drag.ids, dx, dy);
        drag.start = point;
        drag.moved = true;
        redrawGeometry(drag.ids);
        return;
      }
      if (drag.kind === 'resize') {
        const node = byId(drag.id);
        if (!node) return;
        board = model.resizeNode(board, drag.id, drag.node.w + (point.x - drag.start.x), drag.node.h + (point.y - drag.start.y));
        redrawGeometry([drag.id]);
        return;
      }
      if (drag.kind === 'connect') {
        const target = hitNode(board.nodes, point);
        drag.target = target && target !== drag.id ? target : null;
        // Nothing on the board has moved yet — this gesture only draws its own preview below — so
        // there is no geometry to redraw here.
        // One preview element per gesture, moved by rewriting its `d`. Appending a fresh path on
        // every pointer move left one orphaned node per event for the whole drag: the layer held
        // dozens of identical dashed paths, all of them repainted by the browser.
        const from = byId(drag.id), to = drag.target ? byId(drag.target) : null;
        if (!to) { drag.preview?.remove(); drag.preview = null; return; }
        if (!drag.preview) {
          drag.preview = svgEl('path', { class: 'board-edge board-edge-preview', 'data-edge-preview': drag.id, 'stroke-dasharray': '4 4' });
          edgeLayer.append(drag.preview);
        }
        drag.preview.setAttribute('d', edgeGeometry(from, to, 'arrow').path);
        return;
      }
      if (drag.kind === 'waypoint') {
        const edge = board.edges.find(value => value.id === drag.edgeId);
        if (!edge) return;
        const from = byId(edge.from), to = byId(edge.to);
        if (!from || !to) return;
        const api = source();
        const geometry = geometryFor(edge, from, to);
        try {
          const moved = api ? api.dragWaypoint(edge, geometry.userPoints, point, drag.index) : { waypoints: [[point.x, point.y]], index: 0 };
          if (api) drag.index = moved.index;
          // A click without movement must not touch the board: re-rendering here would
          // replace the handle under the pointer and swallow a double-click on it.
          if (JSON.stringify(moved.waypoints) === JSON.stringify(edge.waypoints ?? [])) return;
          drag.moved = true;
          board = model.setEdge(board, edge.id, { waypoints: moved.waypoints });
          // Only this edge's path can change; its endpoints have not moved.
          redrawGeometry([edge.from, edge.to]);
        } catch (error) { toast(error.message, true); cancelDrag(); }
        return;
      }
      if (drag.kind === 'marquee') {
        const rect = normalizeRect(drag.start, point);
        marquee.setAttribute('x', rect.x); marquee.setAttribute('y', rect.y);
        marquee.setAttribute('width', rect.w); marquee.setAttribute('height', rect.h);
        drag.rect = rect;
      }
    }

    /** End the current gesture everywhere, so a transient preview can never outlive it. */
    function cancelDrag() {
      drag?.preview?.remove();
      drag = null;
      svg.classList.remove('is-panning');
      marquee.setAttribute('hidden', 'hidden');
    }

    function endDrag() {
      if (!drag) return;
      const finished = drag;
      cancelDrag();
      if (finished.kind === 'move') { if (finished.moved) { pushHistory(); scheduleSave(); settleNow(); } return; }
      if (finished.kind === 'resize') { pushHistory(); render(); scheduleSave(); settleNow(); return; }
      if (finished.kind === 'waypoint') { if (finished.moved) { pushHistory(); render(); scheduleSave(); settleNow(); } return; }
      if (finished.kind === 'connect') {
        let created = null;
        if (finished.target) {
          if (mutate(current => { const result = model.addEdge(current, finished.id, finished.target); created = result.edge; return result.board; })) {
            if (created) select([created.id]);
          }
        }
        render();
        if (created) saveNow();
        return;
      }
      if (finished.kind === 'marquee' && finished.rect) {
        const ids = idsInRect(board.nodes, finished.rect);
        select(ids, finished.additive);
      }
    }

    function onKeyDown(event) {
      if (!open || flowUI?.isOpen()) return;
      const target = event.target;
      if (event.key === 'Escape') {
        const menu = menuEntries().find(({ panel }) => panel.classList.contains('is-open'));
        if (menu) { event.preventDefault(); closeMenus(null); menu.trigger.focus(); return; }
        const morePanel = doc.getElementById?.('board-more-tools-panel');
        if (morePanel?.classList?.contains('is-open')) {
          event.preventDefault();
          if (typeof closeMoreTools === 'function') closeMoreTools(); else morePanel.classList.remove('is-open');
          return;
        }
        const findBar = doc.getElementById?.('board-find-bar');
        if (findBar && !findBar.hidden) {
          event.preventDefault();
          if (typeof closeBoardFind === 'function') closeBoardFind(); else findBar.hidden = true;
          return;
        }
      }
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (target === markdownInput && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault(); saveNow(); return;
      }
      // Scoped Ctrl/⌘+P: only inside the board's focus/pointer context, before typing & meta guards.
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.isComposing && event.key?.toLowerCase() === 'p') {
        const allowed = typeof boardKeyContextActive === 'function' && boardKeyContextActive({
          open, target, root, stage: doc.getElementById?.('board-stage') || null, svg: doc.getElementById?.('board-canvas') || null,
          activeElement: doc.activeElement || null, pointerInside: typeof boardPointerInside !== 'undefined' && boardPointerInside,
        });
        if (allowed) {
          event.preventDefault(); event.stopPropagation?.();
          if (typeof openBoardFind === 'function') openBoardFind();
          return;
        }
      }
      if (markdownPreview && !markdownPreview.hidden) return;
      if (event.key === ' ') spaceDown = true;
      if (typing) return;
      const meta = event.metaKey || event.ctrlKey;
      // Shift+1 fit all, Shift+2 fit selection (by physical Digit1/Digit2 code across keyboard layouts).
      if (!meta && !event.altKey && !event.isComposing && event.shiftKey && (event.code === 'Digit1' || event.code === 'Digit2' || (!event.code && (event.key === '!' || event.key === '@')))) {
        event.preventDefault();
        const fitAll = event.code === 'Digit1' || (!event.code && event.key === '!');
        if (fitAll && typeof fitBoardAll === 'function') fitBoardAll();
        else if (!fitAll && typeof fitBoardSelection === 'function') fitBoardSelection();
        return;
      }
      if (event.key === 'Escape') {
        if (doc.fullscreenElement === root) { void toggleFullscreen(); return; }
        if (doc.body.classList.contains('board-focused')) { setFocus(false); return; }
        closeTextEdit(); connectFrom = null; select([]); render();
        return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); deleteSelection(); return; }
      if (meta && event.key.toLowerCase() === 'z') { event.preventDefault(); if (event.shiftKey) redo(); else undo(); return; }
      if (meta && event.key.toLowerCase() === 'y') { event.preventDefault(); redo(); return; }
      if (meta && event.key.toLowerCase() === 'a') { event.preventDefault(); select(board.nodes.map(node => node.id)); return; }
      if (meta && event.key.toLowerCase() === 'd') { event.preventDefault(); duplicateSelection(); return; }
      if (meta && event.key.toLowerCase() === 's') { event.preventDefault(); void flush(); return; }
      if (event.key.startsWith('Arrow')) {
        event.preventDefault();
        const step = event.shiftKey ? 20 : 4;
        const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
        const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
        const ids = [...selection].filter(id => byId(id));
        if (!ids.length) return;
        board = model.moveNodes(board, ids, dx, dy);
        render(); scheduleSave();
        return;
      }
      if (meta) return;
      // With one node selected, tool letters switch tools first; IME composition or other
      // printable characters enter text editing without losing the first keystroke.
      const single = selectedNodes();
      if (single.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (event.key === 'Enter' || event.key === 'F2') { event.preventDefault(); startTextEdit(single[0]); return; }
        if (event.isComposing || event.key === 'Process' || event.keyCode === 229) { event.preventDefault(); startTextEdit(single[0]); return; }
        const toolKey = TOOL_KEYS[event.key.toLowerCase()];
        if (toolKey) { event.preventDefault(); setTool(toolKey); return; }
        if (event.key.length === 1) { event.preventDefault(); startTextEdit(single[0], event.key); return; }
      }
      const next = TOOL_KEYS[event.key.toLowerCase()];
      if (next) setTool(next);
    }
    const onKeyUp = event => { if (event.key === ' ') spaceDown = false; };

    function duplicateSelection() {
      const ids = [...selection].filter(id => byId(id));
      if (!ids.length) return;
      let created = [];
      if (!mutate(current => { const result = model.duplicate(current, ids); created = result.nodes.map(node => node.id); return result.board; })) return;
      select(created);
      saveNow();
    }

    /** The drawing tools are meaningless until a record has loaded, so they are plainly disabled
     *  rather than silently mutating a board that is about to be replaced. */
    function applyReady() {
      for (const id of Object.values(TOOL_IDS)) {
        const button = $(id);
        if (button) button.disabled = !ready;
      }
      if ($('board-flow-open')) $('board-flow-open').disabled = !ready;
      if (markdownPane) {
        $('board-markdown-open').disabled = !ready;
        $('board-markdown-split').disabled = !ready;
        markdownInput.disabled = !ready;
        if (!ready) $('board-markdown-insert').disabled = true;
      }
      stage.classList.toggle('is-loading', !ready);
    }

    function setTool(next) {
      // The click has already happened; refusing here means the reader gets a reason instead of
      // an edit that the pending load would discard.
      if (!ready && next !== 'select' && next !== 'pan') { status('画板还在读取，请稍候再绘制。'); return; }
      tool = next;
      for (const [name, id] of Object.entries(TOOL_IDS)) {
        const button = $(id);
        if (!button) continue;
        const active = name === next;
        button.setAttribute('aria-pressed', String(active));
        button.classList.toggle('is-active', active);
      }
      const drawing = SHAPE_TOOLS.includes(next);
      svg.classList.toggle('is-drawing', drawing);
      svg.classList.toggle('is-pan', next === 'pan');
    }

    async function refreshList() {
      if (!boardList) return { boards: [] };
      const result = await api('board_list', {});
      if (!live) return { boards: [] };
      boardList.replaceChildren();
      for (const summary of result.boards) {
        const option = el('option', null, summary.title);
        option.value = summary.id;
        boardList.append(option);
      }
      if (ready && boardId && !result.boards.some(summary => summary.id === boardId)) {
        const option = el('option', null, `${board.title || '未命名画板'}（当前）`); option.value = boardId; boardList.append(option);
      }
      boardSummaries = result.boards;
      if (boardId) boardList.value = boardId;
      renderFileList(boardSummaries);
      if (result.truncated) status(`画板较多，列表只显示部分（共 ${result.total}）`);
      return result;
    }

    /** The board's own file list: every record with its size, open or delete. */
    function renderFileList(boards) {
      const list = $('board-file-list'), label = $('board-files-label');
      const current = boards.find(summary => summary.id === boardId);
      if (label) label.textContent = current?.title || board?.title || '未命名画板';
      if (!list) return;
      list.replaceChildren();
      if (!boards.length) { list.append(el('p', 'small muted', '还没有画板。')); return; }
      for (const summary of boards) {
        const row = el('div', 'board-file-row');
        row.classList.toggle('is-current', summary.id === boardId);
        row.append(el('strong', null, summary.title || '未命名画板'), el('small', null, `${summary.node_count ?? 0} 节点 · ${summary.edge_count ?? 0} 连线`));
        const open = el('button', 'button subtle', summary.id === boardId ? '当前' : '打开');
        open.type = 'button';
        open.disabled = summary.id === boardId;
        open.addEventListener('click', () => { closeMenus(null); void load(summary.id); });
        const remove = el('button', 'button subtle', '删除');
        remove.type = 'button';
        remove.title = '删除这张画板；记录会保留在本地状态目录，可由人工恢复';
        remove.addEventListener('click', () => { pendingDelete = summary.id; void deleteBoard(summary.id); });
        row.append(open, remove);
        list.append(row);
      }
    }

    async function load(id, { discard = false } = {}) {
      if (options.prepareAnnotationsLeave && !await options.prepareAnnotationsLeave()) { if (boardList) boardList.value = boardId; return false; }
      const ticket = ++boardLoadTicket;
      if (flowUI?.isOpen() && !await flowUI.close()) { if (boardList) boardList.value = boardId; return false; }
      if (!live || ticket !== boardLoadTicket) return false;
      // Switching boards settles the outgoing board first; otherwise its last edit
      // would be written to the board being opened.
      if (boardId && !discard) {
        commitTextEdit();
        await settle();
        if (!live || ticket !== boardLoadTicket) return false;
        if (saving || pendingSave || conflict) {
          if (boardList) boardList.value = boardId;
          status('画板尚未保存，请先处理保存失败或冲突。', 'error');
          return false;
        }
      }
      ready = false;
      applyReady();
      resetAssociationSelection();
      let result;
      try {
        result = await api('board_get', { id });
        if (!result?.board || result.board.id !== id) throw new Error('读取的画板与指定目标不一致，原画板仍保留。');
      }
      catch (error) {
        if (live && ticket === boardLoadTicket) { ready = Boolean(boardId); applyReady(); renderAssociations(); }
        throw error;
      }
      if (!live || ticket !== boardLoadTicket) return false;
      board = result.board;
      boardId = board.id;
      revision = result.revision;
      if (boardList) boardList.value = boardId;
      // The file list marks the open board and the trigger shows its name.
      renderFileList(boardSummaries);
      selection = new Set();
      history = [JSON.stringify({ nodes: board.nodes, edges: board.edges })];
      historyIndex = 0;
      conflict = null; pendingSave = false;
      renderConflict();
      const title = $('board-title');
      if (title) title.value = board.title;
      if (board.view) view = { x: board.view.x, y: board.view.y, zoom: board.view.zoom };
      else view = viewportFor(board.nodes, surfaceSize());
      ready = true;
      render(); renderInspector(); writeLayoutControls(layoutBlock());
      if (markdownPane && !markdownPane.hidden) {
        markdownInput.value = board.markdown || '';
        refreshMarkdown();
      }
      if (boardList) boardList.value = boardId;
      applyReady();
      status('已载入');
      notifyContext();
      if ($('board-project-panel')?.classList.contains('is-open')) void refreshAssociations();
      return true;
    }

    async function openFlow() {
      if (!ready || !boardId) { toast('请先打开一张画板。', true); return false; }
      if (flowOpening) return flowOpening;
      const id = boardId, ticket = boardLoadTicket;
      flowOpening = (async () => {
        if (!await prepareLeave()) return false;
        const factory = options.flowFactory || await window.PaperBoardFlowLoader?.load();
        if (!factory || !live || id !== boardId || ticket !== boardLoadTicket) return false;
        const host = $('board-flow-view');
        if (!host) throw Error('流程工作区容器未就绪，请刷新页面。');
        flowUI ||= factory.create({ root: host, api, toast, canGenerateEqTrace: capabilities.eqTraceSource !== false, prepareReturnToDsh: options.prepareReturnToDsh,
          ...(capabilities.conversation ? { sendSnapshot: (snapshot, sessionId) => bridge.sendSnapshot(snapshot, sessionId), getSessionId: options.getSessionId } : {}),
          onCanvasContext: options.onCanvasContext, onAnnotations: options.onAnnotations,
          onClose() { publishFlowWindow(false); root.classList.remove('has-paper-flow'); host.hidden = true; renderInspector(); stage.focus?.(); } });
        closeMenus(null);
        const ok = await flowUI.open({ id, title: board.title });
        if (!live || id !== boardId || ticket !== boardLoadTicket) { await flowUI.close(); return false; }
        if (ok) { root.classList.add('has-paper-flow'); publishFlowWindow(true); }
        return ok;
      })().catch(error => { toast(error.message || '流程组件无法打开，请重试。', true); return false; })
        .finally(() => { flowOpening = null; });
      return flowOpening;
    }

    async function openView({ id: preferred } = {}) {
      if (preferred !== undefined) {
        if (typeof preferred !== 'string' || !/^[A-Za-z0-9_-]{1,60}$/.test(preferred)) { toast('指定的画板标识无效。', true); return false; }
        const wasOpen = open;
        try {
          if (!await load(preferred) || !live) return false;
          if (!wasOpen) {
            open = true; root.hidden = false; doc.body.classList.add('board-mode');
            applyReady(); notifyContext(); svg.focus?.();
          }
          try { await refreshList(); } catch { /* 已知目标可直接读取，目录失败不改为打开其他画板。 */ }
          return true;
        } catch (error) {
          if (live) { status(error.message || '无法打开指定画板', 'error'); toast(error.message || '无法打开指定画板', true); }
          return false;
        }
      }
      open = true;
      root.hidden = false;
      doc.body.classList.add('board-mode');
      // Painting is refused until a record has loaded, so the reader never draws on a board that
      // the pending listing is about to replace.
      ready = false;
      applyReady();
      status('正在读取画板…');
      svg.focus?.();
      let result;
      try { result = await refreshList(); }
      catch (error) {
        if (!live) return;
        // A failed listing must not create a board: an empty view with a readable
        // retry path is honest, a silently fabricated board is not.
        status(error.message || '无法读取画板列表，请重试或新建画板。', 'error');
        return;
      }
      if (!live) return;
      if (!result.boards.length) {
        try {
          const created = await api('board_create', { board: { title: '我的文献画板', nodes: [], edges: [] } });
          if (!live) return;
          await refreshList();
          await load(created.board.id);
        } catch (error) { if (live) status(error.message || '新建画板失败', 'error'); }
        return;
      }
      const wanted = boardId && result.boards.some(summary => summary.id === boardId) ? boardId : result.boards[0].id;
      try { await load(wanted); }
      catch (error) { if (live) status(error.message || '无法打开这个画板', 'error'); }
      // The record is on screen but the caller may have failed; the tools stay off until it is.
      applyReady();
    }

    async function prepareLeave({ annotations = true } = {}) {
      if (annotations && options.prepareAnnotationsLeave && !await options.prepareAnnotationsLeave()) return false;
      if (flowUI?.isOpen() && !await flowUI.prepareLeave()) return false;
      // A gesture in flight must not leave its preview behind in a view that is closing.
      cancelDrag();
      commitTextEdit();
      await settle({ keepalive: true });
      if (saving || pendingSave || conflict) {
        status('画板尚未保存，请先处理保存失败或冲突。', 'error');
        return false;
      }
      return true;
    }

    async function closeView({ focus = true } = {}) {
      if (!await prepareLeave()) return false;
      if (flowUI?.isOpen() && !await flowUI.close()) return false;
      if (fullscreenTask) await fullscreenTask;
      if (doc.fullscreenElement === root) await doc.exitFullscreen?.().catch(() => {});
      open = false;
      ++boardLoadTicket;
      resetAssociationSelection();
      closeTextEdit();
      closeMoreTools();
      if (findBarEl) { findOpen = false; findBarEl.hidden = true; }
      hideDeleteUndo();
      root.hidden = true;
      toggleMarkdown(false);
      setFocus(false);
      doc.body.classList.remove('board-mode');
      options.onCanvasContext?.(null);
      notifyContext(true);
      onClose({ focus });
      return true;
    }

    function resize() {
      if (!open) return;
      applyView();
      positionMenus();
    }

    async function createBoard() {
      if (options.prepareAnnotationsLeave && !await options.prepareAnnotationsLeave()) return;
      if (flowUI?.isOpen() && !await flowUI.close()) return;
      try {
        const result = await api('board_create', { board: { title: '未命名画板', nodes: [], edges: [] } });
        if (!live) return;
        await refreshList();
        await load(result.board.id);
        toast('已新建画板');
      } catch (error) { toast(error.message || '新建画板失败', true); }
    }

    async function deleteBoard(target = boardId) {
      if (!target) return;
      if (target === boardId && options.prepareAnnotationsLeave && !await options.prepareAnnotationsLeave()) return;
      if (target === boardId && flowUI?.isOpen() && !await flowUI.close()) return;
      const name = target === boardId ? board.title : (boardSummaries.find(summary => summary.id === target)?.title ?? target);
      if (typeof doc.defaultView?.confirm === 'function' && !doc.defaultView.confirm(`删除画板「${name}」？画板记录会保留在本地状态目录，可由人工恢复。`)) return;
      // Deleting another record leaves the open one alone.
      if (target !== boardId) {
        try {
          const got = await api('board_get', { id: target });
          await api('board_delete', { id: target, expected_revision: got.revision });
          if (!live) return;
          await refreshList();
          toast('画板已删除');
        } catch (error) { toast(error.message || '删除画板失败', true); }
        return;
      }
      // Deleting cancels the debounce instead of settling: a pending save would
      // otherwise write the board back and resurrect a record the reader removed.
      const deletingWasPending = pendingSave;
      pendingSave = false;
      if (saveTimer !== null) { clearTimeout(saveTimer); saveTimer = null; }
      try {
        await api('board_delete', { id: boardId, expected_revision: revision });
        if (!live) return;
        boardId = null; revision = 0; board = emptyBoard(); selection = new Set(); view = { x: 0, y: 0, zoom: 1 };
        render(); renderInspector();
        // openView re-lists and either loads the next board or creates a fresh one.
        await openView();
        toast('画板已删除');
      } catch (error) {
        pendingSave = deletingWasPending || pendingSave;
        status('删除未完成；当前改动仍保留，请保存后重试。', 'error');
        toast(error.message || '删除画板失败', true);
      }
    }

    function renameBoard(value) {
      const title = nonEmpty(value, LIMITS.title, '画板标题');
      board = { ...board, title };
      boardSummaries = boardSummaries.map(summary => (summary.id === boardId ? { ...summary, title } : summary));
      renderFileList(boardSummaries);
      scheduleSave();
    }

    /** 浏览器全屏包含页面专注，离开时恢复进入前的窗口布局。 */
    function toggleFullscreen() {
      if (fullscreenTask) return fullscreenTask;
      fullscreenTask = (async () => {
        if (doc.fullscreenElement === root) {
          try { await doc.exitFullscreen?.(); }
          catch { toast('未能退出全屏，请按 Esc 重试。', true); }
          return;
        }
        if (!root.requestFullscreen) { toast('当前环境不支持全屏，可使用「专注」隐藏其他区域。', true); return; }
        fullscreenFocusBefore = doc.body.classList.contains('board-focused');
        setFocus(true);
        try { await root.requestFullscreen({ navigationUI: 'hide' }); }
        catch {
          const before = fullscreenFocusBefore; fullscreenFocusBefore = null;
          if (before !== null) setFocus(before);
          toast('浏览器未允许全屏；已恢复原布局，可使用「专注」。', true);
        }
      })().finally(() => { fullscreenTask = null; syncFullscreen(); });
      return fullscreenTask;
    }

    /** Pure canvas: hide the app chrome so nothing but the board is on screen. */
    function setFocus(on) {
      doc.body.classList.toggle('board-focused', Boolean(on));
      const button = $('board-focus');
      if (button) {
        button.setAttribute('aria-pressed', String(Boolean(on)));
        button.textContent = on ? '退出专注' : '专注';
        button.title = on ? '恢复窗口内的其他区域；全屏中会同时退出全屏' : '只在当前窗口隐藏顶栏、文献库与阅读区，不进入浏览器全屏';
      }
      if (on) applyView();
    }

    function syncFullscreen() {
      const focused = doc.fullscreenElement === root;
      if (focused) { ownsFullscreen = true; setFocus(true); }
      else if (ownsFullscreen) {
        ownsFullscreen = false;
        const before = fullscreenFocusBefore; fullscreenFocusBefore = null;
        if (before !== null) setFocus(before);
      }
      const button = $('board-fullscreen');
      if (!button) return;
      button.setAttribute('aria-pressed', String(focused));
      button.textContent = focused ? '退出全屏 ⤡' : '全屏 ⤢';
      button.title = focused ? '退出浏览器全屏，恢复进入前的窗口布局' : '在专注布局中进入浏览器全屏；Esc 退出并恢复原布局';
      positionMenus();
    }

    // ── Presentation, automatic layout and the readable source ────────────────────
    const styleBlock = () => board.style ?? {};
    const layoutBlock = () => ({ mode: 'tree', direction: 'lr', gapX: 80, gapY: 36, ...(styleBlock().layout ?? {}) });
    const pinnedIds = () => new Set(Object.keys(styleBlock().layout?.pins ?? {}));
    const selectedNodeIds = () => [...selection].filter(id => byId(id));

    function readLayoutControls() {
      const mode = $('board-layout-mode')?.value ?? 'tree';
      const direction = $('board-layout-direction')?.value ?? 'lr';
      const gapX = Number($('board-layout-gap-x')?.value) || 80;
      const gapY = Number($('board-layout-gap-y')?.value) || 36;
      return { mode, direction, gapX, gapY };
    }

    function writeLayoutControls(layout) {
      if ($('board-layout-mode')) $('board-layout-mode').value = layout.mode ?? 'tree';
      if ($('board-layout-direction')) $('board-layout-direction').value = layout.direction ?? 'lr';
      if ($('board-layout-gap-x')) $('board-layout-gap-x').value = String(layout.gapX ?? 80);
      if ($('board-layout-gap-y')) $('board-layout-gap-y').value = String(layout.gapY ?? 36);
      layoutStatus();
    }

    function layoutStatus(extra = '') {
      const node = $('board-layout-status');
      if (!node) return;
      const pinned = pinnedIds().size;
      node.textContent = extra || `${pinned ? `已钉住 ${pinned} 个节点 · ` : ''}${board.nodes.length} 节点 / ${board.edges.length} 连线`;
    }

    /** Layout the scope, leaving pinned nodes exactly where the reader parked them. */
    function applyLayout() {
      const api = source();
      if (!api) { toast('这个页面没有加载排版模块。', true); return 0; }
      const ids = selectedNodeIds();
      const scoped = ids.length > 1;
      const pinned = pinnedIds();
      const scope = (scoped ? board.nodes.filter(node => ids.includes(node.id)) : board.nodes).filter(node => !pinned.has(node.id));
      if (scope.length < 2) {
        toast(pinned.size ? '可排版的节点不足两个：已钉住的节点不参与自动排版。' : '至少要有两个节点才能自动排版。', true);
        return 0;
      }
      const inScope = new Set(scope.map(node => node.id));
      const edges = board.edges.filter(edge => inScope.has(edge.from) && inScope.has(edge.to));
      const { mode, direction, gapX, gapY } = readLayoutControls();
      const arranged = new Map(api.layout(scope, edges, { mode, direction, gapX, gapY }).map(node => [node.id, node]));
      board = {
        ...board,
        nodes: board.nodes.map(node => arranged.get(node.id) ?? node),
        style: { ...styleBlock(), layout: { ...(styleBlock().layout ?? {}), mode, direction, gapX, gapY, ...(pinned.size ? { pins: styleBlock().layout.pins } : {}) } },
      };
      pushHistory(); render(); scheduleSave();
      layoutStatus(`已按${mode === 'radial' ? '放射思维导图' : mode === 'layered' ? '分层图' : '分层树'}（${direction}）排布 ${scope.length} 个节点`);
      return scope.length;
    }

    /** Pins are the escape hatch for deliberate placement: the layout never moves them. */
    function setPinned(ids, on) {
      if (!ids.length) { toast('请先选中要钉住（或取消钉住）的节点。', true); return 0; }
      const pins = { ...(styleBlock().layout?.pins ?? {}) };
      let changed = 0;
      for (const id of ids) {
        const node = byId(id);
        if (!node) continue;
        if (on && !pins[id]) { pins[id] = [node.x, node.y]; changed++; }
        else if (!on && pins[id]) { delete pins[id]; changed++; }
      }
      if (!changed) { toast(on ? '选中的节点已经钉住了。' : '选中的节点没有钉住。'); return 0; }
      const layout = { ...(styleBlock().layout ?? {}) };
      if (Object.keys(pins).length) layout.pins = pins; else delete layout.pins;
      board = { ...board, style: { ...styleBlock(), layout } };
      pushHistory(); scheduleSave(); layoutStatus();
      toast(on ? `已钉住 ${changed} 个节点：它们不再参与自动排版。` : `已取消钉住 ${changed} 个节点。`);
      return changed;
    }

    const sourceTexts = () => {
      const api = source();
      if (!api) return null;
      const layout = readLayoutControls();
      const { source: content, style } = api.toSource({ ...board, title: board.title }, layout);
      return { content: JSON.stringify(content, null, 2), style: JSON.stringify(style, null, 2) };
    };

    function applySourceTexts(contentText, styleText) {
      const api = source();
      if (!api) throw new Error('这个页面没有加载源文件模块。');
      if (!contentText.trim()) throw new Error('内容源文件是空的。');
      let content, style = {};
      try { content = JSON.parse(contentText); } catch (error) { throw new Error(`内容源文件不是合法 JSON：${error.message}`); }
      if (styleText.trim()) { try { style = JSON.parse(styleText); } catch (error) { throw new Error(`样式文件不是合法 JSON：${error.message}`); } }
      const converted = api.fromSource(content, style);
      board = {
        ...board,
        title: converted.board.title,
        ...(converted.board.markdown === undefined ? {} : { markdown: converted.board.markdown }),
        nodes: converted.board.nodes,
        edges: converted.board.edges,
        style: Object.keys(converted.style).length > 1 || Object.keys(converted.style).length ? converted.style : undefined,
      };
      selection = new Set();
      pushHistory(); render(); renderInspector();
      writeLayoutControls({ mode: converted.mode, direction: converted.direction, ...(converted.style.layout ?? {}) });
      if (markdownPane && !markdownPane.hidden) {
        markdownInput.value = board.markdown || '';
        refreshMarkdown();
      }
      scheduleSave();
      return { nodes: board.nodes.length, edges: board.edges.length };
    }

    /** Library integration: a dropped paper becomes a paper node at the drop point. */
    function addPaper(paper, clientPoint) {
      const point = clientPoint ? toScene(clientPoint, view) : { x: 0, y: 0 };
      const node = paperNode(paper, point);
      if (!mutate(current => model.addNode(current, node))) return null;
      select([node.id]);
      saveNow();
      return node.id;
    }

    /** Add several papers at once, stacked under the existing content. */
    function addPapers(papers) {
      if (!papers?.length) return 0;
      const room = Math.max(0, LIMITS.nodes - board.nodes.length);
      const additions = placeInColumn(board.nodes, papers.slice(0, room).map(paper => paperNode(paper, { x: 0, y: 0 })));
      if (!additions.length) { toast(`画板最多 ${LIMITS.nodes} 个节点。`, true); return 0; }
      board = { ...board, nodes: [...board.nodes, ...additions] };
      pushHistory(); render(); scheduleSave();
      select(additions.map(node => node.id));
      saveNow();
      return additions.length;
    }

    /**
     * Add one knowledge-graph node to the current board. The graph lives in the same
     * column as the board, so this is the reachable path rather than a drag; it works
     * with the board closed by reading and writing the record through the host.
     */
    async function addGraphNode(payload) {
      let node;
      try { node = nodeFromGraphPayload(payload); }
      catch (error) { toast(error.message, true); return false; }
      try {
        if (boardId) await settle();
        let target = boardId, current = boardId ? { board, revision } : null;
        if (!target) {
          const list = await api('board_list', {});
          if (list.boards.length) {
            const got = await api('board_get', { id: list.boards[0].id });
            target = got.board.id; current = { board: got.board, revision: got.revision };
          } else {
            const created = await api('board_create', { board: { title: '我的文献画板', nodes: [], edges: [] } });
            target = created.board.id; current = { board: created.board, revision: created.revision };
          }
        }
        if (current.board.nodes.length >= LIMITS.nodes) throw new Error(`画板最多 ${LIMITS.nodes} 个节点。`);
        const placed = placeInColumn(current.board.nodes, [node])[0];
        const saved = await api('board_save', { id: target, board: { ...current.board, nodes: [...current.board.nodes, placed] }, expected_revision: current.revision });
        if (!live) return false;
        if (open && target === boardId) { board = saved.board; revision = saved.revision; render(); }
        else if (open) await load(target);
        toast('已把这个节点加入画板');
        return true;
      } catch (error) { toast(error.message || '加入画板失败', true); return false; }
    }

    /**
     * Links are associative and many-to-many: a board may sit under several papers and
     * reading projects at once, and unlinking never touches the board's content.
     */
    const LINKS = { papers: 50, projects: 20, slides: 20 };
    const LINK_LABELS = { papers: '论文', projects: '阅读项目', slides: 'Slides' };
    const ASSOCIATION_PAGE = 20;
    const association = { kind: 'papers', query: '', offset: 0, total: 0, items: [], selected: null, busy: false, error: '', ticket: 0, linkedOnly: false };
    // Labels are a convenience only. A missing catalog item remains unlinkable by its saved ID.
    const associationLabels = new Map();
    function links() {
      return { papers: [...(board.links?.papers ?? [])], projects: [...(board.links?.projects ?? [])], slides: [...(board.links?.slides ?? [])] };
    }

    function setLink(kind, id, on) {
      if (!Object.hasOwn(LINKS, kind)) { toast('关联类型无效。', true); return false; }
      if (!ready) { toast('请等待画板读取完成。', true); return false; }
      if (id === undefined || id === null || id === '') { toast('先选择要关联的对象。', true); return false; }
      if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,60}$/.test(id)) { toast('关联标识无效。', true); return false; }
      const current = links();
      const list = current[kind] ?? [];
      const has = list.includes(id);
      if (on === has) { toast(on ? '已经关联过了。' : '没有关联这一项。'); return false; }
      const next = on ? [...list, id] : list.filter(value => value !== id);
      if (next.length > LINKS[kind]) { toast(`一张画板最多关联 ${LINKS[kind]} 个${LINK_LABELS[kind]}。`, true); return false; }
      const merged = { ...links(), [kind]: next };
      const linksValue = {};
      for (const key of Object.keys(LINKS)) if (merged[key].length) linksValue[key] = merged[key];
      mutate(currentBoard => ({ ...currentBoard, links: Object.keys(linksValue).length ? linksValue : undefined }));
      renderLinks();
      if (association.linkedOnly) void refreshAssociations();
      return true;
    }

    function associationSupported(kind) {
      return kind === 'projects' ? capabilities.projects : capabilities.libraryPapers;
    }

    function resetAssociationSelection() {
      ++association.ticket;
      association.selected = null;
      association.items = [];
      association.busy = false;
      association.error = '';
      association.offset = 0;
      association.total = 0;
      renderAssociations();
    }

    function rememberAssociation(kind, item) {
      const key = `${kind}:${item.id}`;
      associationLabels.delete(key);
      associationLabels.set(key, item.title || item.id);
      if (associationLabels.size > 200) associationLabels.delete(associationLabels.keys().next().value);
    }

    function renderAssociations() {
      const list = $('board-association-list');
      if (!list) return;
      for (const key of Object.keys(LINKS)) {
        const tab = $(`board-association-${key}`);
        if (tab) { const v = String(key === association.kind); if (tab.getAttribute('aria-selected') !== v) tab.setAttribute('aria-selected', v); tab.disabled = !associationSupported(key); }
      }
      if (list.getAttribute('aria-busy') !== String(association.busy)) list.setAttribute('aria-busy', String(association.busy));
      list.replaceChildren();
      const linked = links()[association.kind];
      for (const item of association.items) {
        const rowTicket = association.ticket, rowOwner = boardId, rowKind = association.kind;
        const row = el('button', 'board-association-row');
        row.type = 'button';
        row.setAttribute('role', 'option');
        row.setAttribute('aria-selected', String(association.selected?.id === item.id));
        row.disabled = association.busy || !ready;
        row.title = `${item.title || item.id}\n${item.id}`;
        row.append(el('strong', null, item.title || item.id), el('small', null, `${linked.includes(item.id) ? '已关联 · ' : ''}${item.unresolved ? '未在当前页解析 · ' : ''}${item.id}`));
        row.addEventListener('click', () => {
          if (association.busy || !ready || rowTicket !== association.ticket || rowOwner !== boardId || rowKind !== association.kind) return;
          association.selected = { kind: association.kind, id: item.id, title: item.title || item.id, boardId };
          renderAssociations();
          [...list.children].find(child => child.getAttribute('aria-selected') === 'true')?.focus?.();
        });
        row.addEventListener('keydown', event => {
          const rows = [...list.children].filter(child => child.getAttribute('role') === 'option');
          const index = rows.indexOf(row);
          const target = event.key === 'ArrowDown' ? Math.min(rows.length - 1, index + 1) : event.key === 'ArrowUp' ? Math.max(0, index - 1) : event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 : -1;
          if (target >= 0) { event.preventDefault(); rows[target]?.focus?.(); }
        });
        list.append(row);
      }
      if (!association.items.length) list.append(el('p', 'small muted', association.busy ? '正在查找…' : association.error || '没有匹配条目。'));
      const label = $('board-association-status');
      if (label) label.textContent = association.error || (association.busy ? '正在读取目录…' : `${association.linkedOnly ? '已关联' : '目录'} ${association.total} 项 · ${LINK_LABELS[association.kind]}`);
      const page = $('board-association-page');
      if (page) page.textContent = `第 ${Math.floor(association.offset / ASSOCIATION_PAGE) + 1} / ${Math.max(1, Math.ceil(association.total / ASSOCIATION_PAGE))} 页`;
      const prev = $('board-association-prev'), next = $('board-association-next');
      if (prev) prev.disabled = association.busy || association.offset === 0;
      if (next) next.disabled = association.busy || association.offset + ASSOCIATION_PAGE >= association.total;
      const selected = association.selected;
      const valid = Boolean(ready && selected && selected.boardId === boardId && selected.kind === association.kind && !association.busy);
      const selectedLabel = $('board-association-selected');
      if (selectedLabel) selectedLabel.textContent = valid ? `已选：${selected.title}` : '先点选一项，再关联或解除。';
      const add = $('board-association-link'), remove = $('board-association-unlink');
      if (add) add.disabled = !valid || linked.includes(selected?.id);
      if (remove) remove.disabled = !valid || !linked.includes(selected?.id);
    }

    async function refreshAssociations() {
      const owner = boardId, kind = association.kind, query = association.query, offset = association.offset;
      const ticket = ++association.ticket;
      association.selected = null;
      association.items = [];
      association.error = '';
      association.busy = true;
      renderAssociations();
      const current = () => live && ticket === association.ticket && owner === boardId;
      try {
        let items, total;
        if (association.linkedOnly) {
          const needle = query.toLocaleLowerCase();
          const all = links()[kind].map(id => ({ id, title: associationLabels.get(`${kind}:${id}`) || id, unresolved: !associationLabels.has(`${kind}:${id}`) }))
            .filter(item => !needle || `${item.title} ${item.id}`.toLocaleLowerCase().includes(needle));
          total = all.length;
          items = all.slice(offset, offset + ASSOCIATION_PAGE);
        } else {
          if (!associationSupported(kind)) throw new Error('当前环境不支持这一类目录。');
          const result = kind === 'projects'
            ? await api('project_list', { query, limit: ASSOCIATION_PAGE, offset, include_archived: true })
            : await api(kind === 'slides' ? 'catalog_resource_list' : 'resource_list', { kind: kind === 'slides' ? 'slides' : 'paper', query, limit: ASSOCIATION_PAGE, offset, sort: 'title', order: 'asc' });
          if (!current()) return false;
          items = kind === 'projects' ? result.projects : result.items;
          if (!Array.isArray(items) || !Number.isSafeInteger(result.total) || result.total < 0) throw new Error('目录返回的数据无效，请重试。');
          items = items.slice(0, ASSOCIATION_PAGE).filter(item => typeof item?.id === 'string' && /^[A-Za-z0-9_-]{1,60}$/.test(item.id));
          total = result.total;
          for (const item of items) rememberAssociation(kind, item);
        }
        if (!current()) return false;
        association.items = items;
        association.total = total;
      } catch (error) {
        if (!current()) return false;
        association.error = error.message || '无法读取目录，请重试。';
        association.total = 0;
      }
      if (!current()) return false;
      association.busy = false;
      renderAssociations();
      return !association.error;
    }

    function searchAssociations({ kind = association.kind, query = $('board-association-query')?.value ?? association.query, offset = 0, linkedOnly = $('board-association-linked')?.checked ?? association.linkedOnly } = {}) {
      if (!Object.hasOwn(LINKS, kind)) return Promise.resolve(false);
      association.kind = kind;
      association.query = String(query).trim().slice(0, 200);
      association.offset = Number.isSafeInteger(offset) && offset >= 0 ? offset : 0;
      association.linkedOnly = Boolean(linkedOnly);
      return refreshAssociations();
    }

    /** The project list belongs to the catalog; the panel only offers what it is given.
     *  The panel is built before the catalog has said whether it has projects at all, so the
     *  controls are revealed here as well as hidden during the initial bind. */
    function syncProjectControls() {
      const hidden = !capabilities.projects;
      for (const id of ['board-project-select', 'board-link-project', 'board-unlink-project']) { const control = $(id); if (control) control.hidden = hidden; }
      renderAssociations();
    }

    function setProjects(list) {
      const select = $('board-project-select');
      capabilities.projects = Array.isArray(list);
      for (const item of list ?? []) rememberAssociation('projects', item);
      syncProjectControls();
      if (!select) return;
      select.replaceChildren();
      for (const entry of list ?? []) {
        const option = el('option', null, entry.title);
        option.value = entry.id;
        select.append(option);
      }
      const empty = !select.options?.length;
      const linkButton = $('board-link-project'), unlinkButton = $('board-unlink-project');
      if (linkButton) linkButton.disabled = empty;
      if (unlinkButton) unlinkButton.disabled = empty;
      if (!select.options?.length) {
        const placeholder = el('option', null, '还没有阅读项目');
        placeholder.value = '';
        select.append(placeholder);
      }
    }

    function renderLinks() {
      const node = $('board-links');
      if (!node) return;
      const { papers, projects, slides } = links();
      const parts = [];
      if (papers.length) parts.push(`关联论文 ${papers.length}`);
      if (projects.length) parts.push(`关联项目 ${projects.length}`);
      if (slides.length) parts.push(`关联 Slides ${slides.length}`);
      node.textContent = parts.length ? parts.join(' · ') : '未关联论文、阅读项目或 Slides';
      const active = options.getActivePaperId?.();
      const linkButton = $('board-link-paper');
      if (linkButton) linkButton.disabled = !active || papers.includes(active);
      const unlinkButton = $('board-unlink-paper');
      if (unlinkButton) unlinkButton.disabled = !active || !papers.includes(active);
      renderAssociations();
    }

    /** Build a new mind map from chosen papers; the host still owns validation and storage. */
    async function generateFromPapers(papers, title) {
      const draft = boardFromPapers(papers, title);
      const result = await api('board_create', { board: draft });
      if (!live) return null;
      await refreshList();
      await load(result.board.id);
      return result.board.id;
    }

    /**
     * Arrange the selection as a tidy tree, or the whole board when fewer than two
     * nodes are selected. Only the scope's own nodes move; unrelated content stays put.
     */
    function tidy() {
      const ids = new Set([...selection].filter(id => byId(id)));
      const scoped = ids.size > 1;
      const nodes = scoped ? board.nodes.filter(node => ids.has(node.id)) : board.nodes;
      if (nodes.length < 2) { toast('至少要有两个节点才能整理成树。', true); return 0; }
      const inScope = new Set(nodes.map(node => node.id));
      const edges = board.edges.filter(edge => inScope.has(edge.from) && inScope.has(edge.to));
      const arranged = new Map(tidyTree(nodes, edges).map(node => [node.id, node]));
      board = { ...board, nodes: board.nodes.map(node => arranged.get(node.id) ?? node) };
      pushHistory(); render(); scheduleSave();
      return nodes.length;
    }

    // ── Batch 4 interaction chrome: dock, ⋯ pin menu, undo toast, find bar, semantic zoom ──
    const PIN_ORDER = Object.freeze(['select', 'note', 'text', 'connect', 'rect', 'ellipse', 'pan', 'diamond']);
    const SECONDARY_MORE_IDS = Object.freeze(['board-flow-open', 'board-markdown-open', 'board-markdown-split', 'board-annotations-open']);
    const LINK_DIRECTION_LABELS = Object.freeze({ off: '关', 'doc-to-board': '文档→画板', 'board-to-doc': '画板→文档', both: '双向' });
    const nodeOrContains = (parent, child) => Boolean(parent && child && (parent === child || (typeof parent.contains === 'function' && parent.contains(child))));

    function syncSemanticZoom() {
      const semantic = isSemanticZoomScale(view.zoom);
      stage.classList?.toggle('board-semantic-zoom', semantic);
      root.classList?.toggle('board-semantic-zoom', semantic);
    }
    function applyFlashClass() {
      if (flashNodeId) painter.nodeElement(flashNodeId)?.classList?.add('is-find-flash');
    }
    function clearFlash() {
      flashNodeId = null;
      if (flashTimer !== null) { clearTimeout(flashTimer); flashTimer = null; }
      for (const group of painter.nodeEls?.values?.() ?? []) group.classList?.remove('is-find-flash');
    }

    function hideDeleteUndo() {
      if (deleteUndoTimer !== null) { clearTimeout(deleteUndoTimer); deleteUndoTimer = null; }
      if (deleteUndoEl) deleteUndoEl.hidden = true;
    }
    function showDeleteUndo(count, paperCount = 0) {
      if (!deleteUndoEl) return;
      if (deleteUndoTimer !== null) clearTimeout(deleteUndoTimer);
      if (deleteUndoLabelEl) deleteUndoLabelEl.textContent = `已从画板移除 ${count} 个元素${paperCount ? `（含 ${paperCount} 张文献卡引用，不会删除文献库中的论文）` : ''}`;
      deleteUndoEl.hidden = false;
      deleteUndoTimer = setTimeout(() => { deleteUndoTimer = null; if (deleteUndoEl) deleteUndoEl.hidden = true; }, 7000);
    }

    function fitBoardAll() {
      showMarkdownPreview(false);
      view = viewportFor(board.nodes, surfaceSize());
      applyView(); syncSemanticZoom(); scheduleSave();
      return view;
    }
    function fitBoardSelection() {
      const nodes = selectedNodes();
      if (!nodes.length) { fitBoardAll(); status('未选中节点，已适应全图'); return false; }
      showMarkdownPreview(false);
      view = viewportFor(nodes, surfaceSize());
      applyView(); syncSemanticZoom(); scheduleSave();
      return true;
    }

    function persistInteractionPrefs() {
      writeLocalPref(PINNED_STORAGE_KEY, pinnedTools);
      writeLocalPref(LINK_DIRECTION_STORAGE_KEY, linkDirection);
      const store = options.persistence;
      if (store?.patch) Promise.resolve(store.patch('preferences', { 'board:pinned-tools': [...pinnedTools], 'board:link_direction': linkDirection })).catch(() => {});
    }
    function setBoardLinkDirection(value, announce = true) {
      linkDirection = normalizeLinkDirection(value);
      if (linkDirectionSelect && linkDirectionSelect.value !== linkDirection) linkDirectionSelect.value = linkDirection;
      persistInteractionPrefs();
      if (announce) status(`画板联动：${LINK_DIRECTION_LABELS[linkDirection]}`);
      return linkDirection;
    }

    function setToolPinned(tool, on) {
      const current = pinnedTools;
      if (on && !current.includes(tool)) pinnedTools = togglePinnedTool(current, tool, allowedToolNames);
      else if (!on && current.includes(tool)) pinnedTools = togglePinnedTool(current, tool, allowedToolNames);
      persistInteractionPrefs();
      applyToolbarLayout();
      return pinnedTools;
    }

    function isMoreToolsOpen() { return Boolean(morePanelEl?.classList?.contains('is-open')); }
    function closeMoreTools() {
      morePanelEl?.classList?.remove('is-open');
      moreButtonEl?.setAttribute('aria-expanded', 'false');
    }
    function positionMorePanel() {
      if (!morePanelEl || !isMoreToolsOpen()) return;
      const rect = moreButtonEl?.getBoundingClientRect?.() || { left: 8, top: 80, bottom: 110, width: 36 };
      const view = doc.defaultView || window, vw = view?.innerWidth || 1024, vh = view?.innerHeight || 768;
      const width = Math.min(320, vw - 16);
      const left = Math.max(8, Math.min(Number(rect.left) || 8, vw - width - 8));
      const estimatedHeight = Math.min(520, morePanelEl.offsetHeight || 420);
      const above = Number(rect.top) > estimatedHeight + 16;
      const top = above ? Math.max(8, Number(rect.top) - estimatedHeight - 8) : Math.max(8, (Number(rect.bottom) || 110) + 6);
      morePanelEl.style.position = 'fixed';
      morePanelEl.style.left = `${left}px`;
      morePanelEl.style.top = `${top}px`;
      morePanelEl.style.right = 'auto';
      morePanelEl.style.bottom = 'auto';
      morePanelEl.style.maxHeight = `${Math.max(160, vh - top - 10)}px`;
      morePanelEl.style.overflowY = 'auto';
      morePanelEl.style.zIndex = '90';
    }
    function openMoreTools() {
      if (!morePanelEl) return false;
      closeMenus(null);
      applyToolbarLayout();
      morePanelEl.classList.add('is-open');
      moreButtonEl?.setAttribute('aria-expanded', 'true');
      positionMorePanel();
      return true;
    }
    function toggleMoreTools() { return isMoreToolsOpen() ? (closeMoreTools(), false) : openMoreTools(); }

    function applyToolbarLayout() {
      if (!dockEl || !dockToolsEl || !moreListEl) return;
      for (const tool of PIN_ORDER) {
        const button = movedButtonRefs.get(TOOL_IDS[tool]) || $(TOOL_IDS[tool]);
        if (button) button.title = toolKeyTitle(tool, button);
      }
      // Never look up detached rows via getElementById: hold strong node refs so buttons never drop out.
      moreListEl.replaceChildren();
      for (const tool of PIN_ORDER) {
        const button = movedButtonRefs.get(TOOL_IDS[tool]) || $(TOOL_IDS[tool]);
        if (!button) continue;
        const pinned = pinnedTools.includes(tool), label = TOOL_PIN_LABELS[tool] || tool;
        if (pinned) dockToolsEl.append(button);
        const row = el('div', 'board-more-item'); row.dataset.tool = tool;
        const slot = el('span', 'board-more-slot');
        if (pinned) slot.append(el('span', 'board-more-current-label', `${label}（${TOOL_KEY_HINTS[tool]}）`));
        else slot.append(button);
        const pinButton = el('button', 'button subtle board-pin-toggle', '固定');
        pinButton.type = 'button';
        pinButton.setAttribute('aria-pressed', String(pinned));
        pinButton.setAttribute('aria-label', `${pinned ? '取消固定' : '固定'}${label}到工具栏`);
        pinButton.title = pinned ? '从主工具条取消固定（功能仍在 ⋯ 菜单中）' : '固定到主工具条';
        pinButton.dataset.pinTool = tool;
        pinButton.addEventListener('click', event => { event.preventDefault?.(); event.stopPropagation?.(); setToolPinned(tool, !pinnedTools.includes(tool)); });
        row.append(slot, pinButton);
        moreListEl.append(row);
      }
      // Tools remain accessible from the original ids even while detached; keep the emptied top tools group hidden.
      if (originalToolsGroup && originalToolsGroup !== dockToolsEl && originalToolsGroup.classList?.contains('board-tools')) {
        const hasButtons = [...(originalToolsGroup.children ?? [])].some(child => child.tagName === 'BUTTON');
        originalToolsGroup.hidden = !hasButtons;
      }
    }
    function toolKeyTitle(tool, button) {
      const hint = TOOL_KEY_HINTS[tool];
      const base = (button.title || button.textContent || TOOL_PIN_LABELS[tool]).replace(/（[A-Z]）$/, '');
      return hint && !base.includes(`（${hint}`) ? `${base}（${hint}）` : button.title;
    }

    function openBoardFind() {
      if (!findBarEl) return false;
      findOpen = true;
      findPositioned = false;
      findBarEl.hidden = false;
      $('board-find-open')?.setAttribute('aria-expanded', 'true');
      updateBoardFindMatches(findIndex < 0);
      findInputEl?.focus?.();
      findInputEl?.select?.();
      return true;
    }
    function closeBoardFind() {
      findOpen = false;
      findPositioned = false;
      if (findBarEl) findBarEl.hidden = true;
      $('board-find-open')?.setAttribute('aria-expanded', 'false');
      cancelFindFlight();
      clearFlash();
      svg.focus?.();
      return true;
    }
    function updateBoardFindCount() {
      if (findCountEl) findCountEl.textContent = findMatches.length ? (findPositioned ? `${findIndex + 1}/${findMatches.length}` : `0/${findMatches.length}`) : '0/0';
    }
    function updateBoardFindMatches(resetIndex = true) {
      findMatches = searchBoardNodes(board.nodes, findInputEl?.value ?? '');
      if (!findMatches.length) findIndex = -1;
      else if (resetIndex || findIndex < 0 || findIndex >= findMatches.length) findIndex = 0;
      findLastQuery = findInputEl?.value ?? '';
      updateBoardFindCount();
      return findMatches;
    }
    function cancelFindFlight() {
      if (findFlight !== null) {
        try { window.cancelAnimationFrame?.(findFlight); } catch { /* ignore */ }
        findFlight = null;
      }
    }
    function flyBoardView(targetView, animate = true) {
      cancelFindFlight();
      const raf = window.requestAnimationFrame?.bind(window);
      if (!animate || !raf) { view = targetView; applyView(); syncSemanticZoom(); return; }
      const from = { ...view }, start = Date.now(), duration = 220;
      const step = () => {
        const t = Math.min(1, (Date.now() - start) / duration), ease = 1 - Math.pow(1 - t, 3);
        view = { x: round(from.x + (targetView.x - from.x) * ease), y: round(from.y + (targetView.y - from.y) * ease), zoom: round3(from.zoom + (targetView.zoom - from.zoom) * ease) };
        applyView(); syncSemanticZoom();
        findFlight = t < 1 ? raf(step) : null;
      };
      findFlight = raf(step);
    }
    function focusBoardNodeInView(node) {
      if (!node) return false;
      select([node.id]);
      const size = surfaceSize(), zoom = round3(clamp(Math.max(view.zoom, 0.8), LIMITS.zoomMin, 1.5));
      flyBoardView({ x: round(size.width / 2 - (node.x + node.w / 2) * zoom), y: round(size.height / 2 - (node.y + node.h / 2) * zoom), zoom });
      clearFlash();
      flashNodeId = node.id;
      applyFlashClass();
      flashTimer = setTimeout(() => { flashTimer = null; for (const group of painter.nodeEls?.values?.() ?? []) group.classList?.remove('is-find-flash'); }, 1400);
      return true;
    }
    function stepBoardFind(delta = 1) {
      const query = findInputEl?.value ?? '';
      findMatches = searchBoardNodes(board.nodes, query);
      if (!findMatches.length) { findIndex = -1; updateBoardFindCount(); return null; }
      if (delta === 0 || findIndex < 0) findIndex = 0;
      else findIndex = (findIndex + delta + findMatches.length) % findMatches.length;
      findLastQuery = query;
      findPositioned = true;
      updateBoardFindCount();
      focusBoardNodeInView(findMatches[findIndex]);
      return findMatches[findIndex];
    }
    function onFindInputKeyDown(event) {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation?.(); closeBoardFind(); return; }
      if (event.key === 'Enter') {
        event.preventDefault();
        const query = findInputEl.value;
        if (!findPositioned || query !== findLastQuery || findIndex < 0) {
          updateBoardFindMatches(true); findPositioned = true; updateBoardFindCount();
          if (findMatches.length) focusBoardNodeInView(findMatches[0]);
        } else stepBoardFind(event.shiftKey ? -1 : 1);
      }
    }

    function buildInteractionChrome() {
      for (const id of [...Object.values(TOOL_IDS), ...SECONDARY_MORE_IDS]) { const node = $(id); if (node) movedButtonRefs.set(id, node); }
      originalToolsGroup = $('board-tool-select')?.parentNode || null;
      // Bottom-center floating dock: pinned tool buttons + undo/redo + board search + ⋯.
      dockEl = el('div', 'board-context-dock'); dockEl.id = 'board-context-dock';
      dockEl.setAttribute('role', 'toolbar'); dockEl.setAttribute('aria-label', '画板情境工具条');
      dockToolsEl = el('div', 'board-dock-tools'); dockToolsEl.setAttribute('role', 'group'); dockToolsEl.setAttribute('aria-label', '主工具');
      const dockActions = el('div', 'board-dock-actions'); dockActions.setAttribute('role', 'group'); dockActions.setAttribute('aria-label', '工具条操作');
      const undoButton = $('board-undo'), redoButton = $('board-redo');
      if (undoButton) dockActions.append(undoButton);
      if (redoButton) dockActions.append(redoButton);
      const findButton = el('button', 'button subtle board-dock-find', '搜索');
      findButton.id = 'board-find-open'; findButton.type = 'button';
      findButton.title = '搜索画板卡片（画板专注时 Ctrl/⌘+P）'; findButton.setAttribute('aria-controls', 'board-find-bar'); findButton.setAttribute('aria-expanded', 'false');
      findButton.addEventListener('click', () => openBoardFind());
      moreButtonEl = el('button', 'button subtle board-more-tools-trigger', '⋯');
      moreButtonEl.id = 'board-more-tools-open'; moreButtonEl.type = 'button';
      moreButtonEl.title = '画板全部工具与菜单（自定义固定工具）'; moreButtonEl.setAttribute('aria-label', '画板全部工具与菜单');
      moreButtonEl.setAttribute('aria-controls', 'board-more-tools-panel'); moreButtonEl.setAttribute('aria-expanded', 'false');
      moreButtonEl.addEventListener('click', event => { event.stopPropagation?.(); toggleMoreTools(); });
      dockActions.append(findButton, moreButtonEl);
      dockEl.append(dockToolsEl, dockActions);
      root.append(dockEl);

      // ⋯ menu panel: every tool row has a「固定」toggle; unpinned buttons live right inside the row.
      morePanelEl = el('div', 'board-menu board-more-panel'); morePanelEl.id = 'board-more-tools-panel';
      morePanelEl.setAttribute('aria-label', '画板全部工具与菜单');
      const heading = el('div', 'board-more-heading');
      heading.append(el('strong', null, '画板全部工具'), el('span', 'small muted', '固定常用项到工具条，功能不会删除'));
      moreListEl = el('div', 'board-more-list');
      const secondary = el('div', 'board-more-secondary');
      for (const id of SECONDARY_MORE_IDS) { const control = $(id); if (control) secondary.append(control); }
      const linkLabel = el('label', 'board-field board-link-direction-field', '文档↔画板联动 ');
      linkDirectionSelect = el('select');
      linkDirectionSelect.id = 'board-link-direction';
      linkDirectionSelect.setAttribute('aria-label', '文档与画板联动');
      for (const [value, text] of Object.entries(LINK_DIRECTION_LABELS)) { const option = el('option', null, text); option.value = value; linkDirectionSelect.append(option); }
      linkDirectionSelect.value = linkDirection;
      linkDirectionSelect.addEventListener('change', () => setBoardLinkDirection(linkDirectionSelect.value));
      linkLabel.append(linkDirectionSelect);
      const note = el('p', 'small muted board-more-note', 'Delete 只从画板移除卡片摆放，不会删除文献库中的论文或来源笔记；可用撤销恢复。');
      morePanelEl.append(heading, moreListEl, secondary, linkLabel, note);
      morePanelEl.addEventListener('click', event => {
        const clicked = event.target?.closest?.('button');
        if (clicked && !clicked.classList.contains('board-pin-toggle')) closeMoreTools();
      });
      root.append(morePanelEl);

      // Board find bar (scoped Ctrl/⌘+P or the dock 搜索 button).
      findBarEl = el('div', 'board-find-bar'); findBarEl.id = 'board-find-bar'; findBarEl.hidden = true;
      findBarEl.setAttribute('role', 'search'); findBarEl.setAttribute('aria-label', '搜索画板卡片');
      findInputEl = el('input', 'board-find-input'); findInputEl.id = 'board-find-input'; findInputEl.type = 'search';
      findInputEl.placeholder = '搜索文字、标题、标签或文献…'; findInputEl.maxLength = 200;
      findInputEl.setAttribute('aria-label', '搜索画板卡片关键字');
      findInputEl.addEventListener('input', () => { findIndex = -1; findPositioned = false; updateBoardFindMatches(true); });
      findInputEl.addEventListener('keydown', onFindInputKeyDown);
      findCountEl = el('span', 'board-find-count', '0/0'); findCountEl.id = 'board-find-count'; findCountEl.setAttribute('aria-live', 'polite');
      const jumpBtn = el('button', 'button subtle', '定位'); jumpBtn.id = 'board-find-jump'; jumpBtn.type = 'button'; jumpBtn.title = '定位当前匹配卡片'; jumpBtn.addEventListener('click', () => stepBoardFind(0));
      const prevBtn = el('button', 'button subtle', '上一个'); prevBtn.id = 'board-find-prev'; prevBtn.type = 'button'; prevBtn.title = '上一个匹配（Shift+Enter）'; prevBtn.addEventListener('click', () => stepBoardFind(-1));
      const nextBtn = el('button', 'button subtle', '下一个'); nextBtn.id = 'board-find-next'; nextBtn.type = 'button'; nextBtn.title = '下一个匹配（Enter）'; nextBtn.addEventListener('click', () => stepBoardFind(1));
      const closeBtn = el('button', 'button subtle board-find-close', '×'); closeBtn.id = 'board-find-close'; closeBtn.type = 'button'; closeBtn.setAttribute('aria-label', '关闭画板搜索'); closeBtn.title = '关闭搜索（Esc）'; closeBtn.addEventListener('click', () => closeBoardFind());
      findBarEl.append(findInputEl, findCountEl, prevBtn, nextBtn, jumpBtn, closeBtn);
      stage.append(findBarEl);

      // Non-modal delete + undo toast.
      deleteUndoEl = el('div', 'board-delete-undo'); deleteUndoEl.id = 'board-delete-undo'; deleteUndoEl.hidden = true;
      deleteUndoEl.setAttribute('role', 'status'); deleteUndoEl.setAttribute('aria-live', 'polite');
      deleteUndoLabelEl = el('span', 'board-delete-undo-text');
      const undoBtn = el('button', 'button subtle board-delete-undo-btn', '撤销'); undoBtn.id = 'board-delete-undo-btn'; undoBtn.type = 'button';
      undoBtn.addEventListener('click', event => { event.preventDefault?.(); event.stopPropagation?.(); undo(); });
      deleteUndoEl.append(deleteUndoLabelEl, undoBtn);
      stage.append(deleteUndoEl);

      // Track pointer context so Ctrl+P never hijacks library-wide shortcuts.
      stage.addEventListener('pointerdown', () => { boardPointerInside = true; });
      root.addEventListener('pointerdown', () => { boardPointerInside = true; });
      doc.addEventListener('pointerdown', onDocPointerContext, true);
      doc.addEventListener('click', onDocClickMore);

      if (window.ResizeObserver || typeof ResizeObserver === 'function') {
        try {
          const Observer = window.ResizeObserver || ResizeObserver;
          narrowObserver = new Observer(entries => {
            const width = entries?.[0]?.contentRect?.width || root.getBoundingClientRect?.().width || 0;
            if (width > 0) root.classList.toggle('board-narrow', width < 560);
          });
          narrowObserver.observe(root);
        } catch { narrowObserver = null; }
      }
      const initialWidth = root.getBoundingClientRect?.().width || 0;
      if (initialWidth > 0 && initialWidth < 560) root.classList.add('board-narrow');

      // Optional host persistence mirror (localStorage already applied synchronously).
      const store = options.persistence;
      if (store?.get) {
        Promise.resolve(store.get('preferences')).then(prefs => {
          if (!live || !prefs) return;
          if (readLocalPref(PINNED_STORAGE_KEY) === null && Array.isArray(prefs['board:pinned-tools'])) {
            pinnedTools = normalizePinnedTools(prefs['board:pinned-tools'], allowedToolNames); applyToolbarLayout();
          }
          if (readLocalPref(LINK_DIRECTION_STORAGE_KEY) === null && prefs['board:link_direction'] !== undefined) {
            linkDirection = normalizeLinkDirection(prefs['board:link_direction']);
            if (linkDirectionSelect) linkDirectionSelect.value = linkDirection;
          }
        }).catch(() => {});
      }
      applyToolbarLayout();
      syncSemanticZoom();
    }

    function onDocPointerContext(event) {
      boardPointerInside = nodeOrContains(root, event.target) || nodeOrContains(stage, event.target);
    }
    function onDocClickMore(event) {
      if (!isMoreToolsOpen()) return;
      const target = event.target;
      if (!nodeOrContains(morePanelEl, target) && !nodeOrContains(dockEl, target)) closeMoreTools();
    }

    function bind() {
      svg.addEventListener('pointerdown', event => { event.preventDefault(); boardPointerInside = true; beginDrag(event); });
      svg.addEventListener('pointermove', continueDrag);
      svg.addEventListener('pointerup', endDrag);
      svg.addEventListener('pointercancel', endDrag);
      svg.addEventListener('dblclick', event => {
        const at = scenePointFromEvent(event);
        // Double-clicking a bend point removes it: Alt-click works too, but a canvas needs a
        // gesture a reader can discover without being told.
        const selectedEdge = board.edges.find(edge => selection.has(edge.id));
        if (selectedEdge && (selectedEdge.waypoints ?? []).length) {
          const reach = LIMITS.handle / view.zoom;
          const index = selectedEdge.waypoints.findIndex(point => Math.hypot(at.x - point[0], at.y - point[1]) <= reach);
          if (index >= 0) {
            const next = selectedEdge.waypoints.filter((_, position) => position !== index);
            mutate(current => model.setEdge(current, selectedEdge.id, { waypoints: next.length ? next : undefined }));
            render();
            return;
          }
        }
        const nodeId = hitNode(board.nodes, scenePointFromEvent(event));
        if (nodeId) {
          const node = byId(nodeId);
          if (node.kind === 'paper' && onOpenPaper && node.paper?.id) {
            if (linkDirectionAllows(linkDirection, 'board-to-doc')) { onOpenPaper(node.paper.id); return; }
            select([nodeId]); status('已选中（画板→文档联动已关）'); return;
          }
          select([nodeId]); startTextEdit(node);
        }
      });
      svg.addEventListener('wheel', event => {
        event.preventDefault();
        const rect = stage.getBoundingClientRect();
        const pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top };
        if (event.ctrlKey || event.metaKey) view = applyZoom(view, event.deltaY < 0 ? 1.1 : 1 / 1.1, pointer);
        else view = { ...view, x: round(view.x - event.deltaX), y: round(view.y - event.deltaY) };
        applyView();
      }, { passive: false });
      const title = $('board-title');
      if (title) title.addEventListener('change', () => { try { renameBoard(title.value); } catch (error) { toast(error.message, true); title.value = board.title; } });
      const undoButton = $('board-undo'), redoButton = $('board-redo');
      if (undoButton) undoButton.addEventListener('click', undo);
      if (redoButton) redoButton.addEventListener('click', redo);
      const tidyButton = $('board-tidy');
      if (tidyButton) tidyButton.addEventListener('click', () => { const count = tidy(); if (count) toast(`已把 ${count} 个节点整理成树`); });
      const sendButton = $('board-send');
      if (sendButton) sendButton.addEventListener('click', () => void sendToConversation());
      bridge.listen();
      const zoomIn = $('board-zoom-in'), zoomOut = $('board-zoom-out'), fit = $('board-fit');
      if (zoomIn) zoomIn.addEventListener('click', () => { showMarkdownPreview(false); const size = surfaceSize(); view = applyZoom(view, 1.2, { x: size.width / 2, y: size.height / 2 }); applyView(); });
      if (zoomOut) zoomOut.addEventListener('click', () => { showMarkdownPreview(false); const size = surfaceSize(); view = applyZoom(view, 1 / 1.2, { x: size.width / 2, y: size.height / 2 }); applyView(); });
      if (fit) fit.addEventListener('click', () => { fitBoardAll(); });
      for (const [name, id] of Object.entries(TOOL_IDS)) $(id)?.addEventListener('click', () => { showMarkdownPreview(false); setTool(name); });
      const addPaperButton = $('board-add-paper');
      if (addPaperButton) addPaperButton.addEventListener('click', () => { options.onRequestPapers?.(); });
      for (const button of doc.querySelectorAll?.('#board-source-dialog .dialog-close') ?? []) button.addEventListener('click', () => sourceDialog?.close?.());
      const newButton = $('board-new'), deleteButton = $('board-delete'), closeButton = $('board-close');
      if (newButton) newButton.addEventListener('click', () => void createBoard());
      if (deleteButton) deleteButton.addEventListener('click', () => void deleteBoard());
      if (closeButton) closeButton.addEventListener('click', () => closeView());
      const fullscreenButton = $('board-fullscreen');
      if (fullscreenButton) fullscreenButton.addEventListener('click', () => void toggleFullscreen());
      doc.addEventListener('fullscreenchange', syncFullscreen);
      syncFullscreen();
      if (boardList) boardList.addEventListener('change', () => { void load(boardList.value); });
      const reload = $('board-conflict-reload'), saveCopy = $('board-conflict-copy');
      if (reload) reload.addEventListener('click', () => void resolveConflict('reload'));
      if (saveCopy) saveCopy.addEventListener('click', () => void resolveConflict('copy'));
      const relation = $('board-relation'), edgeLabel = $('board-edge-label-input'), color = $('board-color'), kind = $('board-kind');
      if (relation) relation.addEventListener('change', () => { const edge = board.edges.find(value => selection.has(value.id)); if (edge) mutate(current => model.setEdge(current, edge.id, { relation: relation.value })); });
      if (edgeLabel) edgeLabel.addEventListener('change', () => { const edge = board.edges.find(value => selection.has(value.id)); if (edge) mutate(current => model.setEdge(current, edge.id, { label: edgeLabel.value.slice(0, LIMITS.label) })); });
      if (color) color.addEventListener('change', () => { const node = selectedNodes()[0]; if (node) mutate(current => model.setNodeColor(current, node.id, color.value || undefined)); });
      if (kind) kind.addEventListener('change', () => { const node = selectedNodes()[0]; if (node) mutate(current => model.setNodeKind(current, node.id, kind.value)); });
      const accept = $('board-accept-ai');
      if (accept) accept.addEventListener('click', async () => {
        try {
          const result = await api('board_accept', { id: boardId, expected_revision: revision });
          if (!live) return; board = result.board; revision = result.revision; render();
          toast(result.accepted ? `已接受 ${result.accepted} 处 AI 改动` : '没有待接受的 AI 改动');
        } catch (error) { toast(error.message || '接受失败', true); }
      });
      doc.addEventListener('keydown', onKeyDown);
      doc.addEventListener('keyup', onKeyUp);
      const dropTarget = stage;
      dropTarget.addEventListener('dragover', event => { if (!open) return; event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; });
      dropTarget.addEventListener('drop', event => {
        if (!open) return;
        event.preventDefault();
        const payload = event.dataTransfer?.getData('application/x-paper-library-paper');
        if (!payload) return;
        let paper = null;
        try { paper = JSON.parse(payload); } catch { paper = { id: payload }; }
        if (!paper?.id) return;
        const rect = stage.getBoundingClientRect();
        addPaper(paper, { x: event.clientX - rect.left, y: event.clientY - rect.top });
      });
      // Edge appearance, automatic layout, pins and the readable source file.
      const editSelectedEdge = update => { const edge = board.edges.find(value => selection.has(value.id)); if (edge) mutate(current => model.setEdge(current, edge.id, update)); };
      const edgeKind = $('board-edge-kind'), edgeArrow = $('board-edge-arrow'), edgeDashed = $('board-edge-dashed'), edgeAngleSelect = $('board-edge-angle');
      if (edgeKind) edgeKind.addEventListener('change', () => { pendingEdgeKind = edgeKind.value; editSelectedEdge({ kind: edgeKind.value }); });
      if (edgeAngleSelect) edgeAngleSelect.addEventListener('change', () => { const value = edgeAngle(edgeAngleSelect.value); pendingEdgeAngle = value; editSelectedEdge({ angle: value === EDGE_ANGLE.default ? undefined : value }); });
      if (edgeArrow) edgeArrow.addEventListener('change', () => editSelectedEdge({ arrow: edgeArrow.value === 'forward' ? undefined : edgeArrow.value }));
      if (edgeDashed) edgeDashed.addEventListener('change', () => editSelectedEdge({ dashed: edgeDashed.checked ? true : undefined }));
      const layoutApply = $('board-layout-apply');
      if (layoutApply) layoutApply.addEventListener('click', () => { applyLayout(); });
      const pinButton = $('board-layout-pin'), unpinButton = $('board-layout-unpin');
      if (pinButton) pinButton.addEventListener('click', () => setPinned(selectedNodeIds(), true));
      if (unpinButton) unpinButton.addEventListener('click', () => setPinned(selectedNodeIds(), false));
      const linkButton = $('board-link-paper'), unlinkButton = $('board-unlink-paper');
      if (linkButton) linkButton.addEventListener('click', () => { const id = options.getActivePaperId?.(); if (id) setLink('papers', id, true); else toast('先在文献库里打开一篇论文。', true); });
      if (unlinkButton) unlinkButton.addEventListener('click', () => { const id = options.getActivePaperId?.(); if (id) setLink('papers', id, false); });
      const focusButton = $('board-focus');
      if (focusButton) focusButton.addEventListener('click', () => {
        if (doc.fullscreenElement === root) void toggleFullscreen().then(() => { if (doc.fullscreenElement !== root) setFocus(false); });
        else setFocus(!doc.body.classList.contains('board-focused'));
      });
      const sourceDialog = $('board-source-dialog');
      const sourceStatus = (message, error = false) => {
        const node = $('board-source-status');
        if (!node) return;
        node.textContent = message;
        node.classList.toggle('is-error', Boolean(error));
      };
      const fillSourceFields = () => {
        const texts = sourceTexts();
        if (!texts) { sourceStatus('这个页面没有加载源文件模块。', true); return null; }
        if ($('board-source-content')) $('board-source-content').value = texts.content;
        if ($('board-source-style')) $('board-source-style').value = texts.style;
        return texts;
      };
      const mermaid = () => window.PaperBoardMermaid ?? null;
      const sourceOpen = $('board-source-open');
      if (sourceOpen) sourceOpen.addEventListener('click', () => {
        if (!$('board-source-content')?.value.trim()) fillSourceFields();
        sourceStatus('内容文件不含坐标：位置来自排版与固定位置。');
        sourceDialog?.showModal?.();
      });
      // Mermaid is a third way into the same source path: parse it into the two boxes, and let
      // the existing 「校验并应用」 be the only thing that touches the board.
      const mermaidStatus = (message, error = false) => {
        const node = $('board-mermaid-status');
        if (!node) return;
        node.textContent = message;
        node.classList.toggle('is-error', Boolean(error));
      };
      const mermaidOpen = $('board-mermaid-open');
      if (mermaidOpen) mermaidOpen.addEventListener('click', () => {
        if (!$('board-source-content')?.value.trim()) fillSourceFields();
        sourceDialog?.showModal?.();
        mermaidStatus('粘贴 Mermaid flowchart，点「解析为源文件」，再点「校验并应用」。');
        $('board-mermaid-text')?.focus?.();
      });
      const mermaidParse = $('board-mermaid-parse');
      if (mermaidParse) mermaidParse.addEventListener('click', () => {
        const api = mermaid();
        const text = $('board-mermaid-text')?.value ?? '';
        if (!api) { mermaidStatus('这个页面没有加载 Mermaid 模块。', true); return; }
        if (!text.trim()) { mermaidStatus('先粘贴一段 Mermaid flowchart。', true); return; }
        const parsed = api.parse(text, { title: board.title ? `${board.title} · Mermaid` : 'Mermaid 导入' });
        if (!parsed.source.nodes.length) {
          const first = parsed.warnings[0];
          mermaidStatus(first ? `第 ${first.line} 行：${first.message}` : '没有解析出节点。', true);
          return;
        }
        const style = { schema: source()?.STYLE_SCHEMA, layout: { mode: parsed.layout.mode, direction: parsed.layout.direction } };
        $('board-source-content').value = JSON.stringify(parsed.source, null, 2);
        $('board-source-style').value = JSON.stringify(style, null, 2);
        const notes = parsed.warnings.map(warning => `第 ${warning.line} 行：${warning.message}`);
        mermaidStatus(`解析出 ${parsed.counts.nodes} 个节点、${parsed.counts.edges} 条连线（${parsed.direction.toUpperCase()} 方向）。点「校验并应用」写入画板。${notes.length ? ` ⚠ ${notes.join('；')}` : ''}`, false);
      });
      const mermaidGenerate = $('board-mermaid-generate');
      if (mermaidGenerate) mermaidGenerate.addEventListener('click', () => {
        const api = mermaid();
        if (!api) { mermaidStatus('这个页面没有加载 Mermaid 模块。', true); return; }
        if (!board.nodes.length) { mermaidStatus('当前画板还没有节点。', true); return; }
        const written = api.format(board);
        if ($('board-mermaid-text')) $('board-mermaid-text').value = written.text;
        mermaidStatus(`已写出 ${board.nodes.length} 个节点、${board.edges.length} 条连线${written.warnings.length ? `（${written.warnings.join('；')}）` : ''}。`);
      });
      const sourceGenerate = $('board-source-generate');
      if (sourceGenerate) sourceGenerate.addEventListener('click', () => { if (fillSourceFields()) sourceStatus('已按当前画布重写两个文件。'); });
      const sourceApply = $('board-source-apply');
      if (sourceApply) sourceApply.addEventListener('click', () => {
        try {
          const result = applySourceTexts($('board-source-content')?.value ?? '', $('board-source-style')?.value ?? '');
          sourceStatus(`已应用：${result.nodes} 个节点、${result.edges} 条连线。`);
        } catch (error) { sourceStatus(error.message, true); }
      });
      const downloadText = (name, text, type = 'application/json') => {
        const view = doc.defaultView;
        if (!view?.Blob || !view.URL?.createObjectURL) { sourceStatus('这个环境不支持下载文件。', true); return; }
        const url = view.URL.createObjectURL(new view.Blob([text], { type }));
        const link = doc.createElement('a');
        link.href = url; link.download = name;
        doc.body.append(link); link.click(); link.remove();
        view.setTimeout?.(() => view.URL.revokeObjectURL(url), 1000);
      };
      const sourceDownload = $('board-source-download');
      if (sourceDownload) sourceDownload.addEventListener('click', () => {
        const texts = $('board-source-content')?.value.trim() ? { content: $('board-source-content').value, style: $('board-source-style')?.value ?? '{}' } : fillSourceFields();
        if (!texts) return;
        const slug = String(board.title ?? 'board').replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 60) || 'board';
        downloadText(`${slug}.json`, texts.content);
        downloadText(`${slug}.style.json`, texts.style);
        sourceStatus('已下载内容文件与样式文件；把它们放进仓库即可用 URL 直接加载。');
      });
      const sourceFile = $('board-source-file');
      const sourceUpload = $('board-source-upload');
      if (sourceUpload && sourceFile) sourceUpload.addEventListener('click', () => sourceFile.click());
      if (sourceFile) sourceFile.addEventListener('change', async () => {
        const files = [...(sourceFile.files ?? [])];
        sourceFile.value = '';
        if (!files.length) return;
        try {
          for (const file of files) {
            const body = await file.text();
            JSON.parse(body);
            if (/style/i.test(file.name)) { if ($('board-source-style')) $('board-source-style').value = body; }
            else if ($('board-source-content')) $('board-source-content').value = body;
          }
          sourceStatus('已读入文件；点「校验并应用」才会改动画布。');
        } catch (error) { sourceStatus(`文件不是合法 JSON：${error.message}`, true); }
      });
      // draw.io is the fourth way into the same source path: the XML is parsed into the two
      // boxes, and 「校验并应用」 stays the only thing that touches the board — exactly like
      // Mermaid. Nothing here writes to the board, so a bad file cannot damage one.
      const drawio = () => window.PaperBoardDrawio ?? null;
      const drawioStatus = (message, error = false) => {
        const node = $('board-drawio-status');
        if (!node) return;
        node.textContent = message;
        node.classList.toggle('is-error', Boolean(error));
      };
      const drawioParseText = async text => {
        const api = drawio();
        if (!api) { drawioStatus('这个页面没有加载 draw.io 模块。', true); return null; }
        if (!text.trim()) { drawioStatus('先粘贴 .drawio 内容，或用「打开 .drawio」选一个文件。', true); return null; }
        try {
          // The compressed page draw.io itself saves needs the host inflater; the uncompressed
          // page their MCP server writes does not.
          const parsed = await api.parse(text, { inflate: api.browserInflate });
          if ($('board-source-content')) $('board-source-content').value = JSON.stringify(parsed.source, null, 2);
          if ($('board-source-style')) $('board-source-style').value = JSON.stringify(parsed.style, null, 2);
          const named = parsed.pages?.[0]?.name;
          const warnings = parsed.warnings ?? [];
          const notes = warnings.length ? ` ⚠ ${warnings.slice(0, 3).join('；')}${warnings.length > 3 ? `（共 ${warnings.length} 条）` : ''}` : '';
          drawioStatus(`${named ? `页「${named}」` : '这一页'}解析出 ${parsed.counts.nodes} 个节点、${parsed.counts.edges} 条连线，已填进上面的两个编辑框。点「校验并应用」写入画板。${notes}`);
          return parsed;
        } catch (error) { drawioStatus(error.message, true); return null; }
      };
      const drawioWrite = () => {
        const api = drawio();
        if (!api) { drawioStatus('这个页面没有加载 draw.io 模块。', true); return null; }
        if (!board.nodes.length) { drawioStatus('当前画板还没有节点。', true); return null; }
        try {
          const written = api.toDrawio(board);
          if ($('board-drawio-text')) $('board-drawio-text').value = written.xml;
          drawioStatus(`已写出 ${written.counts.nodes} 个节点、${written.counts.edges} 条连线；这段 XML 可以直接在 draw.io 或官方 draw.io MCP 里打开。`);
          return written;
        } catch (error) { drawioStatus(error.message, true); return null; }
      };
      const drawioOpen = $('board-drawio-open');
      if (drawioOpen) drawioOpen.addEventListener('click', () => {
        if (!$('board-source-content')?.value.trim()) fillSourceFields();
        sourceDialog?.showModal?.();
        drawioStatus('粘贴 .drawio XML，或点「打开 .drawio」选文件，然后点「解析为源文件」。');
        $('board-drawio-text')?.focus?.();
      });
      const drawioParse = $('board-drawio-parse');
      if (drawioParse) drawioParse.addEventListener('click', () => void drawioParseText($('board-drawio-text')?.value ?? ''));
      const drawioGenerate = $('board-drawio-generate');
      if (drawioGenerate) drawioGenerate.addEventListener('click', () => { drawioWrite(); });
      const drawioDownload = $('board-drawio-download');
      if (drawioDownload) drawioDownload.addEventListener('click', () => {
        const box = $('board-drawio-text');
        const text = box?.value.trim() ? box.value : drawioWrite()?.xml;
        if (!text) return;
        const slug = String(board.title ?? 'board').replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 60) || 'board';
        downloadText(`${slug}.drawio`, text, 'application/xml');
      });
      const drawioFile = $('board-drawio-file');
      const drawioUpload = $('board-drawio-upload');
      if (drawioUpload && drawioFile) drawioUpload.addEventListener('click', () => drawioFile.click());
      if (drawioFile) drawioFile.addEventListener('change', async () => {
        const file = [...(drawioFile.files ?? [])][0];
        drawioFile.value = '';
        if (!file) return;
        try {
          const body = await file.text();
          if ($('board-drawio-text')) $('board-drawio-text').value = body;
          await drawioParseText(body);
        } catch (error) { drawioStatus(`读不到这个文件：${error.message}`, true); }
      });
      const emptyCreate = $('board-create-first');
      if (emptyCreate) emptyCreate.addEventListener('click', () => void createBoard());
      // Every secondary group is one menu: the trigger toggles a panel that drops over the
      // canvas, and only one is open at a time.
      for (const { trigger, panel } of menuEntries()) {
        trigger.addEventListener('click', event => {
          event.stopPropagation?.();
          const open = !panel.classList.contains('is-open');
          if (open && panel.style) panel.style.zIndex = '90';
          closeMoreTools();
          closeMenus(open ? panel : null);
          panel.classList.toggle('is-open', open);
          syncMenus();
          if (open && panel.id === 'board-project-panel') void refreshAssociations();
        });
      }
      doc.addEventListener('click', event => { if (!event.target?.closest?.('.board-bar')) closeMenus($('board-project-panel')); });
      doc.addEventListener('scroll', positionMenus, true);
      doc.defaultView?.addEventListener('resize', positionMenus);
      $('board-association-close')?.addEventListener('click', () => { closeMenus(null); $('board-project-open')?.focus?.(); });
      for (const kind of Object.keys(LINKS)) $('board-association-' + kind)?.addEventListener('click', () => void searchAssociations({ kind }));
      $('board-association-search')?.addEventListener('click', () => void searchAssociations());
      $('board-association-query')?.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); void searchAssociations(); } });
      $('board-association-linked')?.addEventListener('change', () => void searchAssociations());
      $('board-association-prev')?.addEventListener('click', () => { if (association.offset > 0 && !association.busy) void searchAssociations({ offset: Math.max(0, association.offset - ASSOCIATION_PAGE) }); });
      $('board-association-next')?.addEventListener('click', () => { if (association.offset + ASSOCIATION_PAGE < association.total && !association.busy) void searchAssociations({ offset: association.offset + ASSOCIATION_PAGE }); });
      for (const [button, on] of [['board-association-link', true], ['board-association-unlink', false]]) $(button)?.addEventListener('click', () => {
        const selected = association.selected;
        if (association.busy || !selected || selected.boardId !== boardId || selected.kind !== association.kind) return;
        setLink(selected.kind, selected.id, on);
      });
      // The inspector only offers a shape change for a single node; paper nodes keep their binding.
      if (!capabilities.libraryPapers) for (const id of ['board-add-paper']) { const control = $(id); if (control) control.hidden = true; }
      if (!capabilities.conversation) for (const id of ['board-send']) { const control = $(id); if (control) control.hidden = true; }
      if (!capabilities.projects) syncProjectControls();
      const linkProject = $('board-link-project'), unlinkProject = $('board-unlink-project');
      if (linkProject) linkProject.addEventListener('click', () => setLink('projects', $('board-project-select')?.value, true));
      if (unlinkProject) unlinkProject.addEventListener('click', () => setLink('projects', $('board-project-select')?.value, false));
    }

    /** Selects are filled from the exported constants so the UI cannot drift from the schema. */
    function fillSelects() {
      const kind = $('board-kind');
      if (kind) {
        kind.replaceChildren(el('option', null, '选择形状'));
        for (const value of NODE_KINDS) { if (value === 'paper') continue; const option = el('option', null, KIND_LABEL[value]); option.value = value; kind.append(option); }
        const paper = el('option', null, KIND_LABEL.paper); paper.value = 'paper'; kind.append(paper);
      }
      const color = $('board-color');
      if (color) {
        const none = el('option', null, '默认'); none.value = ''; color.append(none);
        for (const value of COLORS) { const option = el('option', null, value); option.value = value; color.append(option); }
      }
      const relation = $('board-relation');
      if (relation) {
        const none = el('option', null, '未指定'); none.value = ''; relation.append(none);
        for (const value of RELATION_ORDER) { const option = el('option', null, RELATIONS[value]); option.value = value; relation.append(option); }
      }
    }

    const flowButton = $('board-flow-open');
    if (markdownPane) {
      markdownInput.maxLength = sourceApi().LIMITS.markdown;
      $('board-markdown-open').addEventListener('click', () => toggleMarkdown(markdownPane.hidden));
      $('board-markdown-split').addEventListener('click', event => {
        if (!ready) return;
        markdownLayout = markdownLayout === 'side' ? 'stacked' : 'side';
        $('board-body').dataset.markdownLayout = markdownLayout;
        event.currentTarget.textContent = markdownLayout === 'stacked' ? '左右分栏' : '上下分栏';
        event.currentTarget.setAttribute('aria-pressed', String(markdownLayout === 'stacked'));
        if (markdownPane.hidden) toggleMarkdown(true);
        else resize();
      });
      $('board-markdown-preview-toggle').addEventListener('click', () => {
        showMarkdownPreview(markdownPreview.hidden);
        if (!markdownPreview.hidden) refreshMarkdown();
        resize();
      });
      $('board-markdown-insert').addEventListener('click', insertMarkdown);
      markdownInput.addEventListener('input', () => {
        if (!ready) return;
        board = { ...board, markdown: markdownInput.value };
        scheduleSave();
        showMarkdownPreview(true);
        $('board-markdown-insert').disabled = true;
        clearTimeout(markdownTimer);
        markdownTimer = setTimeout(refreshMarkdown, 160);
      });
      markdownInput.addEventListener('blur', () => { if (ready) saveNow(); });
    }
    $('board-annotations-open')?.addEventListener('click', () => {
      if (ready && boardId) options.onAnnotations?.({ id: boardId, target: { kind: 'board', node_ids: selectedNodes().map(node => node.id) } });
    });
    if (flowButton) {
      flowButton.hidden = capabilities.paperFlow === false || !(options.flowFactory || window.PaperBoardFlowLoader);
      flowButton.addEventListener('click', () => void openFlow());
    }
    bind();
    fillSelects();
    buildInteractionChrome();
    setTool('select');
    render();

    return {
      links, setLink, setFocus, setProjects, searchAssociations, openFlow, closeFlow: () => flowUI?.close() ?? true,
      syncFlowWindow: () => publishFlowWindow(flowUI?.isOpen() === true),
      focusAnnotation(target) {
        if (!open || !ready) return false;
        if (target.kind === 'flow') return flowUI?.focus?.(target) ?? false;
        if (!linkDirectionAllows(linkDirection, 'doc-to-board')) { status('已忽略批注定位（文档→画板联动已关）'); return false; }
        const nodes = board.nodes.filter(node => target.node_ids?.includes(node.id));
        selection.clear(); for (const node of nodes) selection.add(node.id);
        if (nodes.length) view = viewportFor(nodes, surfaceSize());
        render(); renderInspector(); return true;
      },
      open: openView, close: closeView, prepareLeave, resize, load, refreshList, render,
      isOpen: () => open,
      current: currentContext,
      isFlowOpen: () => flowUI?.isOpen() === true,
      board: () => board,
      selection: () => [...selection],
      flush,
      addPaper,
      addPapers,
      generateFromPapers,
      addGraphNode,
      tidy,
      applyLayout,
      setPinned,
      sourceTexts,
      applySourceTexts,
      layoutBlock,
      sendToConversation,
      // The conversation bridge is exposed for tests and for hosts that want to observe the
      // postMessage handshake; the panel itself only ever calls `send`.
      conversation: { send: sendToConversation, pending: () => bridge.pendingCount(), onResult: event => bridge.onResult(event) },
      outline: (maximum) => outline({ ...board, title: board.title }, maximum),
      setTool,
      undo, redo, fitAll: fitBoardAll, fitSelection: fitBoardSelection,
      openFind: openBoardFind, closeFind: closeBoardFind,
      linkDirection: () => linkDirection,
      setLinkDirection: value => setBoardLinkDirection(value),
      linkDirectionAllows: direction => linkDirectionAllows(linkDirection, direction),
      pinnedTools: () => [...pinnedTools],
      setToolPinned,
      viewState: () => ({ ...view }),
      dispose() {
        ++boardLoadTicket;
        clearTimeout(markdownTimer);
        clearTimeout(deleteUndoTimer);
        clearTimeout(flashTimer);
        cancelFindFlight();
        narrowObserver?.disconnect?.();
        doc.removeEventListener('pointerdown', onDocPointerContext, true);
        doc.removeEventListener('click', onDocClickMore);
        publishFlowWindow(false);
        flowUI?.dispose();
        cancelDrag();
        commitTextEdit();
        closeTextEdit();
        if (saveTimer !== null) { clearTimeout(saveTimer); saveTimer = null; }
        // The page may be unloading: start a keepalive write before disabling the panel.
        if (pendingSave) void flush({ keepalive: true });
        live = false;
        bridge.dispose();
        doc.removeEventListener('keydown', onKeyDown);
        doc.removeEventListener('keyup', onKeyUp);
        doc.removeEventListener('fullscreenchange', syncFullscreen);
        doc.removeEventListener('scroll', positionMenus, true);
        doc.defaultView?.removeEventListener('resize', positionMenus);
      },
    };
  }

  window.PaperBoard = Object.freeze({
    create, model, outline, renderToCanvas, createNode, paperNode, nodeFromGraphPayload, tidyTree, placeInColumn, boardFromPapers,
    normalizePinnedTools, togglePinnedTool, normalizeLinkDirection, linkDirectionAllows, isSemanticZoomScale,
    boardNodeSearchText, searchBoardNodes, boardKeyContextActive,
    DEFAULT_PINNED_TOOLS, LINK_DIRECTIONS, TOOL_KEY_HINTS, PINNED_STORAGE_KEY, LINK_DIRECTION_STORAGE_KEY,
    LIMITS, NODE_KINDS, KIND_LABEL, RELATIONS, RELATION_ORDER, EDGE_KINDS, EDGE_ANGLE, COLORS, DEFAULT_SIZE,
    geometry: { round, round3, clamp, EDGE_ANGLE, nodeBounds, toScene, toScreen, applyZoom, boundsOf, viewportFor, hitNode, hitEdge, edgeGeometry, anchorPoint, anchorAtAngle, incidenceAt, edgeAngle, distanceToSegment, normalizeRect, idsInRect },
  });
})();
