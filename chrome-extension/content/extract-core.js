/* Read-only page extraction for Paper Library Clipper. No network access. */
(function (root) {
  'use strict';

  const LIMIT = Object.freeze({
    text: 500000,
    markdown: 600000,
    html: 1000000,
  });
  const ARTICLE_TYPES = new Set([
    'article', 'scholarlyarticle', 'newsarticle', 'blogposting', 'report',
    'techarticle', 'medicalscholarlyarticle', 'socialmediaposting', 'liveblogposting',
  ]);
  const NOISE_TAGS = new Set([
    'script', 'style', 'noscript', 'template', 'svg', 'canvas', 'iframe', 'video',
    'audio', 'object', 'embed', 'form', 'button', 'input', 'select', 'textarea',
    'nav', 'aside', 'footer', 'header', 'dialog',
  ]);
  const NOISE_ROLES = new Set(['navigation', 'complementary', 'search', 'dialog', 'banner', 'contentinfo']);
  const NOISE_CLASS = /(?:^|\s)(?:advertisement|advert|ads?|social-share|share-buttons?|comments?|comment-list|newsletter|cookie-banner|cookie-consent|related-posts?|recommended-posts?)(?:\s|$)/i;
  const ARXIV_ID = /^(?:\d{2}(?:0[1-9]|1[0-2])\.\d{4,5}|[a-z]+(?:-[a-z]+)*(?:\.[A-Z]{2})?\/\d{2}(?:0[1-9]|1[0-2])\d{3})(?:v[1-9]\d*)?$/;

  const clean = value => String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  const unique = values => [...new Set(values.filter(Boolean))];

  function optionalUrl(value, base) {
    if (!value) return '';
    try {
      const url = new URL(String(value).trim(), base);
      return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
    } catch {
      return '';
    }
  }

  function dateString(value) {
    if (!value) return '';
    const match = String(value).match(/^\s*(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?/);
    if (!match) return '';
    const parts = match.slice(1).filter(part => part !== undefined).map(Number);
    const [year, month = 1, day = 1] = parts;
    const check = new Date(Date.UTC(year, month - 1, day));
    if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return '';
    return [String(year), ...parts.slice(1).map(part => String(part).padStart(2, '0'))].join('-');
  }

  function cleanDoi(value) {
    if (typeof value !== 'string') return '';
    const doi = value.trim().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '').toLowerCase();
    return /^10\.\d{4,9}\/\S+$/.test(doi) ? doi : '';
  }

  function cleanArxivId(value) {
    if (typeof value !== 'string') return '';
    const text = value.trim();
    const bare = text.replace(/^arxiv:\s*/i, '');
    if (ARXIV_ID.test(bare)) return bare;
    const link = text.match(/^(?:https?:\/\/)?((?:www\.|export\.)?arxiv\.org)(\/[^?#]*)(?:[?#].*)?$/i);
    if (!link || /[\s\\\u0000-\u001f\u007f]/.test(text)) return '';
    const path = link[2].match(/^\/(?:abs|pdf|html)\/(.+?)(?:\.pdf)?\/?$/);
    return path && ARXIV_ID.test(path[1]) ? path[1] : '';
  }

  function normalizeAuthors(value) {
    if (value == null || value === '') return [];
    const values = Array.isArray(value) ? value : [value];
    const authors = [];
    const seen = new Set();
    for (const item of values) {
      let person = null;
      if (typeof item === 'string') {
        const literal = clean(item);
        if (literal) person = { literal };
      } else if (item && typeof item === 'object') {
        const given = clean(item.givenName ?? item.given);
        const family = clean(item.familyName ?? item.family);
        const literal = clean(item.name ?? item.literal);
        if (given || family) person = { ...(given ? { given } : {}), ...(family ? { family } : {}) };
        else if (literal) person = { literal };
      }
      if (!person) continue;
      const key = JSON.stringify(person).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      authors.push(person);
      if (authors.length >= 100) break;
    }
    return authors;
  }

  function htmlToText(doc, value) {
    if (!value) return '';
    try {
      const parser = new doc.defaultView.DOMParser();
      const parsed = parser.parseFromString(String(value), 'text/html');
      return clean(parsed.body?.textContent || '');
    } catch {
      return clean(String(value).replace(/<[^>]*>/g, ' '));
    }
  }

  function metaMap(doc) {
    const map = new Map();
    for (const node of doc.querySelectorAll('meta')) {
      const key = clean(node.getAttribute('name') || node.getAttribute('property') || node.getAttribute('itemprop')).toLowerCase();
      const value = clean(node.getAttribute('content'));
      if (!key || !value) continue;
      const list = map.get(key) || [];
      if (list.length < 100) list.push(value.slice(0, 20000));
      map.set(key, list);
    }
    return map;
  }

  function walkJson(value, result = []) {
    if (Array.isArray(value)) {
      for (const item of value) walkJson(item, result);
    } else if (value && typeof value === 'object') {
      result.push(value);
      for (const nested of Object.values(value)) walkJson(nested, result);
    }
    return result;
  }

  function jsonTypes(node) {
    const value = node && node['@type'];
    return new Set((Array.isArray(value) ? value : [value]).filter(Boolean).map(item => String(item).toLowerCase()));
  }

  function jsonLdMetadata(doc) {
    const nodes = [];
    for (const script of doc.querySelectorAll('script[type*="ld+json" i]')) {
      const raw = script.textContent?.trim();
      if (!raw || raw.length > 512000 || nodes.length >= 64) continue;
      try { walkJson(JSON.parse(raw), nodes); } catch { /* Invalid JSON-LD is ignored. */ }
    }
    const articles = nodes.filter(node => [...jsonTypes(node)].some(type => ARTICLE_TYPES.has(type)));
    const pages = nodes.filter(node => [...jsonTypes(node)].some(type => ['webpage', 'website', 'creativework'].includes(type)));
    const node = articles[0] || pages[0];
    if (!node) return {};
    const metadata = { type: articles.length ? 'article' : 'webpage' };
    const title = clean(node.headline || node.name);
    if (title) metadata.title = title;
    const authors = normalizeAuthors(node.author);
    if (authors.length) metadata.authors = authors;
    const published = dateString(node.datePublished);
    const modified = dateString(node.dateModified);
    if (published) metadata.published = published;
    if (modified) metadata.modified = modified;
    const description = htmlToText(doc, node.description || node.abstract);
    if (description) metadata.excerpt = description;
    const language = clean(node.inLanguage);
    if (language) metadata.language = language;
    if (node.publisher && typeof node.publisher === 'object') {
      const publisher = clean(node.publisher.name);
      if (publisher) metadata.publisher = publisher;
    }
    if (node.isPartOf && typeof node.isPartOf === 'object') {
      const container = clean(node.isPartOf.name);
      if (container) metadata.containerTitle = container;
    }
    const identifiers = Array.isArray(node.identifier) ? node.identifier : [node.identifier];
    for (const identifier of identifiers) {
      const doi = cleanDoi(identifier && typeof identifier === 'object' ? identifier.value : identifier);
      if (doi) { metadata.doi = doi; break; }
    }
    for (const identifier of identifiers) {
      const arxiv = cleanArxivId(identifier && typeof identifier === 'object'
        ? (identifier.value || identifier['@id'] || identifier.url)
        : identifier);
      if (arxiv) { metadata.arxivId = arxiv; break; }
    }
    const url = optionalUrl(node.url || node.mainEntityOfPage?.['@id'] || node.mainEntityOfPage?.url || '', doc.location?.href);
    if (url) metadata.url = url;
    return metadata;
  }

  function extractMetadata(doc) {
    const meta = metaMap(doc);
    const first = key => meta.get(key)?.[0] || '';
    const json = jsonLdMetadata(doc);
    const base = doc.location?.href || doc.URL || '';
    const citationTitle = first('citation_title');
    const journal = first('citation_journal_title');
    const conference = first('citation_conference_title');
    const type = conference ? 'paper-conference' : journal ? 'article-journal' : citationTitle ? 'article' : (json.type || 'webpage');
    const title = clean(citationTitle || first('dc.title') || first('og:title') || first('twitter:title') || json.title || doc.title);
    const authors = normalizeAuthors(
      meta.get('citation_author')?.length ? meta.get('citation_author')
        : meta.get('dc.creator')?.length ? meta.get('dc.creator')
          : meta.get('author')?.length ? meta.get('author')
            : json.authors,
    );
    const doi = cleanDoi(first('citation_doi') || first('dc.identifier') || first('prism.doi')) || json.doi || '';
    const published = dateString(first('citation_publication_date') || first('citation_date') || first('article:published_time') || first('dc.date')) || json.published || '';
    const modified = dateString(first('article:modified_time') || first('og:updated_time')) || json.modified || '';
    const excerpt = clean(first('citation_abstract') || first('og:description') || first('description') || first('twitter:description')) || json.excerpt || '';
    const siteName = clean(first('og:site_name') || first('application-name')) || json.publisher || '';
    const containerTitle = clean(journal || conference) || json.containerTitle || '';
    const language = clean(doc.documentElement?.getAttribute('lang') || first('citation_language') || first('og:locale')) || json.language || '';
    const canonical = optionalUrl(doc.querySelector('link[rel~="canonical" i]')?.getAttribute('href') || first('og:url') || json.url || '', base);
    const arxivId = cleanArxivId(first('citation_arxiv_id') || json.arxivId || '');
    const pdfUrl = optionalUrl(first('citation_pdf_url') || json.pdfUrl || '', base);
    return {
      type, title, authors, doi, published, modified, excerpt, siteName, containerTitle, language,
      url: base, canonicalUrl: canonical, arxivId, pdfUrl,
    };
  }

  function isNoise(element) {
    if (!element || element.nodeType !== 1) return false;
    const tag = element.tagName.toLowerCase();
    if (NOISE_TAGS.has(tag)) return true;
    const role = clean(element.getAttribute('role')).toLowerCase();
    if (NOISE_ROLES.has(role)) return true;
    if (element.hasAttribute('hidden') || element.getAttribute('aria-hidden') === 'true') return true;
    const className = `${element.getAttribute('class') || ''} ${element.id || ''}`;
    return NOISE_CLASS.test(className);
  }

  function isBoilerplateAncestor(element) {
    for (let node = element; node && node.nodeType === 1; node = node.parentElement) {
      if (isNoise(node)) return true;
    }
    return false;
  }

  function selectRoot(doc) {
    const candidates = [...doc.querySelectorAll('article, main, [role="main"], section, div')]
      .filter(element => !isBoilerplateAncestor(element));
    let best = null;
    let bestScore = -Infinity;
    for (const element of candidates) {
      const total = clean(element.textContent).length;
      if (total < 60) continue;
      let content = 0;
      for (const block of element.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, blockquote, pre, table')) {
        if (isNoise(block)) continue;
        content += Math.min(clean(block.textContent).length, 20000);
      }
      let linkText = 0;
      for (const link of element.querySelectorAll('a')) linkText += clean(link.textContent).length;
      let score = content + Math.min(total, 200000) * 0.05;
      const tag = element.tagName.toLowerCase();
      if (tag === 'article') score += 1000;
      else if (tag === 'main' || clean(element.getAttribute('role')).toLowerCase() === 'main') score += 600;
      if (linkText > total * 0.4) score -= linkText * 1.5;
      else score -= linkText * 0.2;
      if (total < 200 && tag !== 'article') score -= 120;
      if (score > bestScore) { best = element; bestScore = score; }
    }
    return best || doc.querySelector('article') || doc.querySelector('main') || doc.body || doc.documentElement;
  }

  function stripUnsafeAttributes(clone) {
    for (const element of clone.querySelectorAll('*')) {
      for (const attribute of [...element.attributes]) {
        const name = attribute.name.toLowerCase();
        if (name.startsWith('on') || name === 'style' || name === 'srcdoc' || name === 'srcset') {
          element.removeAttribute(attribute.name);
        } else if ((name === 'href' || name === 'src' || name === 'xlink:href') && /^\s*(?:javascript|vbscript|data:text\/html):/i.test(attribute.value)) {
          element.setAttribute(attribute.name, '#');
        }
      }
    }
  }

  function contentBlocks(container) {
    const blocks = [];
    const push = (type, value, extra = {}) => {
      const text = String(value || '').trim();
      if (text) blocks.push({ type, text, ...extra });
    };
    const paragraphText = element => {
      const text = clean(element.textContent);
      if (text) return text;
      const images = [...element.querySelectorAll('img[alt]')].map(image => clean(image.getAttribute('alt'))).filter(Boolean);
      return images.length ? `[Image: ${images.join('; ')}]` : '';
    };
    const tableText = table => {
      const rows = [...table.querySelectorAll('tr')].map(row => [...row.querySelectorAll('th, td')].map(cell => clean(cell.textContent)));
      const useful = rows.filter(row => row.some(Boolean));
      if (!useful.length) return '';
      const width = Math.max(...useful.map(row => row.length));
      const padded = useful.map(row => [...row, ...Array(width - row.length).fill('')]);
      const escape = value => value.replace(/\|/g, '\\|');
      return [padded[0].map(escape).join(' | '), padded[0].map(() => '---').join(' | '), ...padded.slice(1).map(row => row.map(escape).join(' | '))].join('\n');
    };
    const walk = node => {
      if (node.nodeType === 3) {
        const text = clean(node.textContent);
        if (text) push('paragraph', text);
        return;
      }
      if (node.nodeType !== 1 || isNoise(node)) return;
      const tag = node.tagName.toLowerCase();
      if (/^h[1-6]$/.test(tag)) { push('heading', clean(node.textContent), { level: Number(tag[1]) }); return; }
      if (tag === 'p') { push('paragraph', paragraphText(node)); return; }
      if (tag === 'figcaption') { push('paragraph', paragraphText(node)); return; }
      if (tag === 'blockquote') { push('quote', clean(node.textContent)); return; }
      if (tag === 'pre') { const text = String(node.textContent || '').trim(); if (text) push('code', text); return; }
      if (tag === 'table') { const text = tableText(node); if (text) push('table', text); return; }
      if (tag === 'ul' || tag === 'ol') {
        for (const item of [...node.children].filter(child => child.tagName.toLowerCase() === 'li')) {
          push('list-item', clean(item.textContent), { ordered: tag === 'ol' });
        }
        return;
      }
      if (tag === 'img') {
        const alt = clean(node.getAttribute('alt'));
        if (alt) push('paragraph', `[Image: ${alt}]`);
        return;
      }
      for (const child of node.childNodes) walk(child);
    };
    walk(container);
    return blocks;
  }

  function markdownFor(blocks) {
    return blocks.map(block => {
      if (block.type === 'heading') return `${'#'.repeat(block.level || 1)} ${block.text}`;
      if (block.type === 'quote') return block.text.split('\n').map(line => `> ${line}`).join('\n');
      if (block.type === 'code') return `\`\`\`\n${block.text}\n\`\`\``;
      if (block.type === 'list-item') return `${block.ordered ? '1.' : '-'} ${block.text}`;
      return block.text;
    }).join('\n\n');
  }

  function limit(value, maximum, label) {
    if (value.length <= maximum) return { value, truncated: false };
    return { value: `${value.slice(0, maximum)}\n\n[${label} truncated by Paper Library Clipper]`, truncated: true };
  }

  function extractDocument(doc, options = {}) {
    const metadata = extractMetadata(doc);
    const selection = clean(options.selectionText ?? doc.getSelection?.().toString() ?? '');
    const selectionOnly = options.selectionOnly === true;
    let blocks = [];
    let html = '';
    let truncated = false;
    if (selectionOnly) {
      if (!selection) throw new Error('请先在页面上选中要剪藏的文本。');
      blocks = [{ type: 'paragraph', text: selection }];
    } else {
      const source = selectRoot(doc);
      const clone = source.cloneNode(true);
      for (const element of [...clone.querySelectorAll('*')]) {
        if (isNoise(element)) element.remove();
      }
      stripUnsafeAttributes(clone);
      blocks = contentBlocks(clone);
      const htmlResult = limit(clone.outerHTML || '', LIMIT.html, 'HTML snapshot');
      html = htmlResult.value;
      truncated = htmlResult.truncated;
    }
    const textResult = limit(selectionOnly ? selection : blocks.map(block => block.text).join('\n\n'), LIMIT.text, 'Text');
    const markdownResult = limit(selectionOnly ? selection : markdownFor(blocks), LIMIT.markdown, 'Markdown');
    truncated = truncated || textResult.truncated || markdownResult.truncated;
    const { type, title, authors, doi, published, modified, excerpt, siteName, containerTitle, language, url, canonicalUrl, arxivId, pdfUrl } = metadata;
    const meta = {
      type, title, author: authors, URL: canonicalUrl || url,
      ...(doi ? { DOI: doi } : {}), ...(excerpt ? { abstract: excerpt } : {}),
      ...(containerTitle ? { 'container-title': containerTitle } : {}),
      ...(siteName ? { publisher: siteName } : {}), ...(language ? { language } : {}),
      ...(published ? { issued: published } : {}),
      ...(arxivId ? { archive: 'arXiv', archive_location: arxivId } : {}),
    };
    return {
      url, canonical_url: canonicalUrl || url, title, authors, doi, published, modified,
      site_name: siteName, excerpt, language, text: textResult.value, markdown: markdownResult.value,
      html, blocks, selection, mode: selectionOnly ? 'selection' : 'page', metadata: meta,
      source: 'chrome-extension', captured_at: new Date().toISOString(), truncated,
      ...(arxivId ? { arxiv_id: arxivId } : {}), ...(pdfUrl ? { pdf_url: pdfUrl } : {}),
    };
  }

  root.PaperLibraryClipperExtract = Object.freeze({ extractDocument });
})(typeof globalThis !== 'undefined' ? globalThis : this);
