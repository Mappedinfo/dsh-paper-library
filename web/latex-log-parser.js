(function (root) {
  'use strict';

  const ENGINES = ['xelatex', 'pdflatex', 'lualatex'];
  const FILE_LINE = /^(.+?\.(?:tex|sty|cls|def|bib|aux|toc|bbl|ltx|cfg|dtx|ins)):(\d+):\s*(.*)$/i;
  const FILE_LINE_GENERIC = /^((?:[A-Za-z]:[\\/])?[^\s:][^:\n]*):(\d+):\s+(.*)$/;
  const WARNING_HEAD = /^(?:LaTeX(?: Font|3)? Warning:|Package\s+\S+\s+Warning:|Class\s+\S+\s+Warning:)/i;
  const TYPESETTING_HEAD = /^(?:Overfull|Underfull)\s+\\[hv]box/;
  const SUMMARY_RE = /^!\s*==>\s*Fatal error occurred, no output PDF file produced!/i;
  const BOILERPLATE_RE = /^(?:For immediate help.*|See the LaTeX manual.*|Type\s*<return>\s*to\s+proceed.*|Type\s+H\s*<return>\s*for\s+immediate\s+help\.?|\.\.\.)$/i;

  function normalizeSlashes(value) {
    return String(value || '').replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');
  }

  function stripPkgPrefix(text) {
    const match = /^\s*\(([^)\s][^)]{0,40})\)\s*(.*)$/.exec(String(text || ''));
    if (match) return { pkg: match[1], text: match[2] };
    return { pkg: null, text: String(text || '').trim() };
  }

  function isNewDiagnostic(line) {
    const trimmed = String(line || '').trim();
    return line.startsWith('!') || FILE_LINE.test(line) || WARNING_HEAD.test(trimmed)
      || TYPESETTING_HEAD.test(trimmed) || /^Runaway argument\?/.test(trimmed);
  }

  function extractPackage(text) {
    const head = /(?:Package|Class)\s+([^\s]+)\s+(?:Error|Warning):/i.exec(text);
    if (head) return head[1];
    const tagged = /\((fontspec|ctex|xeCJK|amsmath|hyperref|biblatex|natbib)\)/i.exec(text);
    if (tagged) return tagged[1];
    if (/fontspec/i.test(text)) return 'fontspec';
    if (/\bctex\b/i.test(text)) return 'ctex';
    return undefined;
  }

  function extractLineNumber(text) {
    const match = /(?:on\s+input\s+)?lines?\s+(\d+)/i.exec(text || '');
    return match ? Number(match[1]) : null;
  }

  function extractBangLine(text) {
    const match = /\bl\.(\d+)/.exec(text || '');
    return match ? Number(match[1]) : null;
  }

  function joinWrappedLines(lines) {
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      let current = lines[i];
      while (current.length >= 78 && i + 1 < lines.length) {
        const next = lines[i + 1];
        const trimmed = current.trimEnd();
        if (next.startsWith('!') || trimmed.endsWith('...') || isNewDiagnostic(next) || /^\s*\([^)]{1,40}\)\s/.test(next)) break;
        if (/^l\.\d+/.test(next.trim())) break;
        current += next;
        i += 1;
      }
      out.push(current);
    }
    return out;
  }

  function collectBlock(lines, startIndex, { maxFollow = 10, allowPlain = true, allowBang = false } = {}) {
    const rawLines = [lines[startIndex]];
    const parts = [];
    let lineNo = null, pkg = null;
    let j = startIndex + 1;
    let plainCount = 0;
    while (j < lines.length && rawLines.length <= maxFollow) {
      const next = lines[j];
      const trimmed = next.trim();
      const seenBang = allowBang && rawLines.some(item => item.startsWith('!'));
      if (next.startsWith('!') && (!allowBang || seenBang)) break;
      if ((isNewDiagnostic(next) && !next.startsWith('!')) || SUMMARY_RE.test(trimmed)) break;
      if (!trimmed) {
        const ahead = lines[j + 1] ? lines[j + 1].trim() : '';
        if (/^l\.\d+/.test(ahead) || /^\([^)]{1,40}\)/.test(ahead) || /^\s+/.test(lines[j + 1] || '')) {
          rawLines.push(next); j += 1; continue;
        }
        break;
      }
      const lMatch = /^l\.(\d+)/.exec(trimmed);
      if (lMatch) {
        rawLines.push(next); lineNo = Number(lMatch[1]); j += 1;
        break;
      }
      const prefixed = stripPkgPrefix(next);
      const isPkgLine = /^\s*\([^)]{1,40}\)/.test(next);
      const isIndented = /^\s+\S/.test(next);
      const isBangContext = /^</.test(trimmed) || /^\s*\.\.\./.test(next);
      if (BOILERPLATE_RE.test(trimmed)) { rawLines.push(next); j += 1; continue; }
      if (isPkgLine) {
        pkg = pkg || prefixed.pkg;
        if (prefixed.text) parts.push(prefixed.text);
        rawLines.push(next); j += 1; continue;
      }
      if (isBangContext || /^\[\d/.test(trimmed)) { rawLines.push(next); j += 1; continue; }
      const headEndedOpen = parts.length > 0 || /[:?]\s*$/.test(lines[startIndex].trim());
      if (isIndented || (allowPlain && headEndedOpen && plainCount < 2 && !/^\(/.test(next) && !/^Package\s+\S+\s+Info:/.test(trimmed))) {
        parts.push(trimmed); plainCount += 1; rawLines.push(next); j += 1; continue;
      }
      break;
    }
    return { rawLines, parts, lineNo, pkg, nextIndex: j };
  }

  function makeEntry(level, message, line, file, raw, pkg) {
    const entry = { level, message: String(message || '').trim(), line: Number.isInteger(line) && line > 0 ? line : null, file: file || null, raw: String(raw || '') };
    if (pkg) entry.pkg = pkg;
    return entry;
  }

  function normalizeMessageKey(message, rootDir) {
    let text = String(message || '').replace(/\\/g, '/');
    if (rootDir) text = text.split(rootDir.replace(/\\/g, '/')).join('');
    return text.replace(/(?:[A-Za-z]:)?\/(?:[^\s/]+\/)+(?=[^\s/]+\.(?:tex|sty|cls|def|aux))/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  }

  function parseLog(rawLog, { rootDir } = {}) {
    const lines = joinWrappedLines(String(rawLog || '').replace(/\r\n?/g, '\n').split('\n'));
    const buckets = { error: [], warning: [], typesetting: [] };
    let summary = null;

    const push = (entry) => { buckets[entry.level].push(entry); };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i], trimmed = line.trim();
      if (!trimmed) continue;
      if (SUMMARY_RE.test(trimmed)) { summary = summary || trimmed; continue; }

      if (/^Runaway argument\?/.test(trimmed)) {
        const block = collectBlock(lines, i, { maxFollow: 12, allowBang: true });
        i = block.nextIndex - 1;
        const bang = block.rawLines.map(item => /^\s*!\s*(.+)$/.exec(item)).find(Boolean);
        const body = block.rawLines.slice(1).filter(item => !/^\s*!/.test(item) && !/^\s*l\.\d+/.test(item) && !/^\s*</.test(item)).map(item => item.trim()).filter(Boolean).slice(0, 2).join(' ');
        const message = `Runaway argument? ${bang ? bang[1] : body}`.trim();
        push(makeEntry('error', message, block.lineNo, null, block.rawLines.join('\n'), block.pkg));
        continue;
      }

      const flMatch = FILE_LINE.exec(line) || (!line.startsWith('!') ? FILE_LINE_GENERIC.exec(line) : null);
      if (flMatch) {
        const rawFile = flMatch[1].replace(/\\/g, '/');
        const lineNo = Number(flMatch[2]);
        const head = flMatch[3];
        const block = collectBlock(lines, i, { maxFollow: 10 });
        i = block.nextIndex - 1;
        const cleanParts = block.parts.filter(part => !BOILERPLATE_RE.test(part));
        const fullMessage = [head, ...cleanParts].map(part => part.trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
        const level = WARNING_HEAD.test(fullMessage) ? 'warning' : 'error';
        const finalLine = lineNo || block.lineNo || extractLineNumber(fullMessage);
        push(makeEntry(level, fullMessage || '(未命名错误)', finalLine, normalizeSlashes(rawFile), block.rawLines.join('\n'), block.pkg || extractPackage(fullMessage)));
        continue;
      }

      if (line.startsWith('!')) {
        const head = trimmed.replace(/^!\s*/, '');
        const block = collectBlock(lines, i, { maxFollow: 12 });
        i = block.nextIndex - 1;
        const cleanParts = block.parts.filter(part => !BOILERPLATE_RE.test(part) && !part.startsWith('<'));
        const fullMessage = [head, ...cleanParts].map(part => part.trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
        const level = WARNING_HEAD.test(fullMessage) ? 'warning' : 'error';
        const finalLine = block.lineNo || extractLineNumber(fullMessage);
        push(makeEntry(level, fullMessage || head, finalLine, null, block.rawLines.join('\n'), block.pkg || extractPackage(fullMessage)));
        continue;
      }

      if (TYPESETTING_HEAD.test(trimmed)) {
        push(makeEntry('typesetting', trimmed, extractLineNumber(trimmed), null, line, extractPackage(trimmed)));
        continue;
      }

      if (WARNING_HEAD.test(trimmed)) {
        const block = collectBlock(lines, i, { maxFollow: 6, allowPlain: false });
        i = block.nextIndex - 1;
        const cleanParts = block.parts.filter(part => !BOILERPLATE_RE.test(part));
        const fullMessage = [trimmed, ...cleanParts].join(' ').replace(/\s+/g, ' ').trim();
        push(makeEntry('warning', fullMessage, extractLineNumber(fullMessage), null, block.rawLines.join('\n'), block.pkg || extractPackage(fullMessage)));
      }
    }

    function dedupeAndSort(list) {
      const seen = new Map();
      for (const item of list) {
        const key = `${item.level}|${String(item.file || '').toLowerCase()}|${item.line ?? ''}|${normalizeMessageKey(item.message, rootDir)}`;
        if (!seen.has(key)) seen.set(key, item);
      }
      return [...seen.values()].sort((a, b) => {
        const af = a.file || '', bf = b.file || '';
        if (af !== bf) return af < bf ? -1 : 1;
        const al = a.line ?? Number.MAX_SAFE_INTEGER, bl = b.line ?? Number.MAX_SAFE_INTEGER;
        return al - bl;
      });
    }

    const errors = dedupeAndSort(buckets.error);
    const warnings = dedupeAndSort(buckets.warning);
    const typesetting = dedupeAndSort(buckets.typesetting);
    return { entries: [...errors, ...warnings, ...typesetting], errors, warnings, typesetting, summary };
  }

  function severityCounts(parsed) {
    const errors = (parsed && parsed.errors ? parsed.errors : []).length;
    const warnings = (parsed && parsed.warnings ? parsed.warnings : []).length;
    const typesetting = (parsed && parsed.typesetting ? parsed.typesetting : []).length;
    return { errors, warnings, typesetting, total: errors + warnings + typesetting };
  }

  function parseMagicProgram(source) {
    const head = String(source || '').split(/\r?\n/).slice(0, 2);
    for (const line of head) {
      const match = /^\s*%\s*!\s*tex\s+(?:ts-)?program\s*=\s*([^\s%]+)/i.exec(line);
      if (match) {
        const engine = match[1].toLowerCase();
        if (ENGINES.includes(engine)) return engine;
      }
    }
    return null;
  }

  function detectRecoveryActions(parsed, context = {}) {
    if (typeof parsed === 'string') parsed = parseLog(parsed);
    const errors = (parsed && parsed.errors) || [];
    const warnings = (parsed && parsed.warnings) || [];
    const textOf = item => `${item.message || ''} ${item.raw || ''}`;
    const allText = [...errors, ...warnings].map(textOf).join('\n');
    const actions = [];

    const first = errors[0];
    const firstText = first ? textOf(first) : '';
    const auxFileHit = errors.slice(0, 3).some(item => /\.(?:aux|toc|bbl)$/i.test(String(item.file || '').split('/').pop() || ''));
    const auxScanHit = errors.slice(0, 5).some(item => /file ended while scanning|@writefile/i.test(textOf(item)));
    if (auxFileHit || auxScanHit || (first && /file ended while scanning/i.test(firstText))) {
      actions.push({
        kind: 'clean-rebuild',
        label: '清除辅助缓存并从头编译',
        severityHint: 'error',
        detail: '辅助文件（.aux/.toc/.bbl）可能在上次中断时损坏；只清理可重建的编译缓存，不会改动 .tex 或 .bib 源文件。',
      });
    }

    const engine = context && context.engine;
    const fontspecEngineHit = /cannot use pdftex/i.test(allText) || errors.some(item => /fontspec|xeCJK/i.test(textOf(item)) || (item.pkg && /^(fontspec|xeCJK)$/i.test(item.pkg)));
    if (engine === 'pdflatex' && fontspecEngineHit) {
      actions.push({
        kind: 'switch-engine-xelatex',
        label: '切换 XeLaTeX 并重新编译',
        severityHint: 'error',
        detail: 'fontspec / xeCJK 依赖 XeLaTeX（或 LuaLaTeX）引擎；pdfLaTeX 不支持系统字体接口。',
      });
    }

    const fontMissingHit = errors.some(item => {
      const text = textOf(item);
      return (/fontspec/i.test(text) && /cannot be found|not found|cannot find/i.test(text))
        || (/Fandol/i.test(text) && /fontspec|not found|cannot be found/i.test(text));
    });
    if (fontMissingHit) {
      actions.push({
        kind: 'font-help',
        label: '字体集与 Fandol 字体说明/选项',
        severityHint: 'warning',
        detail: 'Fandol 字体缺失或已从 TeX Live 移除时可改用系统字体集（Windows 可用 fontset=windows）或资料库 fonts/ 目录中的 .otf 字体。',
      });
    }

    if (errors.length > 3) {
      actions.push({
        kind: 'stop-on-first-error',
        label: '开启遇错即停并重新编译',
        severityHint: 'warning',
        detail: `检测到 ${errors.length} 条错误，后面的报错多为首个错误的级联反应；遇错即停后先修第一条根因。`,
      });
    }
    return actions;
  }

  function findTriggerLine(source, entry = {}) {
    const text = String(source || '');
    if (!text) return null;
    const lines = text.split(/\r?\n/);
    const message = `${entry.message || ''} ${entry.raw || ''}`;
    const pkg = entry.pkg || (extractPackage(message) || null);
    const isFontIssue = /fontspec|Fandol|font/i.test(message) || pkg === 'fontspec';
    const cleanLines = lines.map(row => row.replace(/(?<!\\)%.*/, ''));
    const hasExactPackage = (row, name) => {
      if (!name) return false;
      for (const match of row.matchAll(/\\usepackage(?:\[[^\]]*\])?\{([^}]*)\}/g)) {
        if (match[1].split(',').some(part => part.trim().toLowerCase() === name.toLowerCase())) return true;
      }
      return false;
    };
    for (let i = 0; i < cleanLines.length; i++) if (hasExactPackage(cleanLines[i], pkg)) return i + 1;
    if (isFontIssue) {
      const fontCmd = /\\(?:setCJKmainfont|setmainfont|setsansfont|setCJKsansfont)/;
      for (let i = 0; i < cleanLines.length; i++) if (fontCmd.test(cleanLines[i])) return i + 1;
    }
    if (/ctex/i.test(message)) {
      const ctexPkg = /\\usepackage(?:\[[^\]]*\])?\{[^}]*ctex[^}]*\}/;
      for (let i = 0; i < cleanLines.length; i++) if (ctexPkg.test(cleanLines[i])) return i + 1;
    }
    const docClass = pkg
      ? new RegExp(`\\\\documentclass(?:\\[[^\\]]*\\])?\\{[^}]*${pkg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^}]*\\}`)
      : /\\documentclass(?:\[[^\]]*\])?\{[^}]*\}/;
    for (let i = 0; i < cleanLines.length; i++) if (docClass.test(cleanLines[i])) return i + 1;
    for (let i = 0; i < cleanLines.length; i++) if (/\\documentclass/.test(cleanLines[i])) return i + 1;
    return null;
  }

  function resolveJumpTarget(entry = {}, files = [], mainPath = 'main.tex', context = {}) {
    const main = mainPath || 'main.tex';
    const filePaths = (Array.isArray(files) ? files : [])
      .map(item => (typeof item === 'string' ? item : (item && item.path) || ''))
      .filter(path => path && /\.tex$/i.test(path))
      .map(path => normalizeSlashes(path));
    const rootDir = context.rootDir || context.projectRoot || '';
    let rawFile = normalizeSlashes(entry.file || '');
    if (rootDir) {
      const normRoot = normalizeSlashes(rootDir).replace(/\/+$/, '');
      if (rawFile.toLowerCase().startsWith(`${normRoot.toLowerCase()}/`)) rawFile = rawFile.slice(normRoot.length + 1);
    }
    const segments = rawFile.split('/');
    const escapes = segments.includes('..');

    let matched = null;
    if (rawFile && !escapes && /\.tex$/i.test(rawFile)) {
      const lower = rawFile.toLowerCase();
      for (const candidate of filePaths) {
        const candidateLower = candidate.toLowerCase();
        if (lower === candidateLower || lower.endsWith(`/${candidateLower}`)) {
          if (!matched || candidate.length > matched.length) matched = candidate;
        }
      }
    }

    if (matched) {
      return { kind: 'source', path: matched, line: entry.line || context.lineHint || 1, isFallback: false };
    }

    const source = context.source || context.mainSource || '';
    const triggerLine = context.lineHint || findTriggerLine(source, entry);
    return {
      kind: 'source',
      path: main,
      line: triggerLine || entry.line || 1,
      isFallback: true,
      systemFile: entry.file || null,
    };
  }

  const api = { parseLog, severityCounts, detectRecoveryActions, resolveJumpTarget, parseMagicProgram, findTriggerLine };
  root.PaperLatexLogParser = api;
})(typeof window !== 'undefined' ? window : globalThis);
