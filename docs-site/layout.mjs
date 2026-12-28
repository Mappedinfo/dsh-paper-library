import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  ArrowRight, ArrowUpRight, BookOpen, CheckCheck, ChevronDown, ChevronRight,
  Code2, Compass, Database, Download, FileText, Github, Highlighter, Home, Languages,
  Menu, Monitor, Moon, PanelsTopLeft, PenLine, Play, Radar, Search, Sun, Workflow, X,
} from 'lucide-react';
import { topics, counterparts } from './catalog.mjs';

const icons = { arrow: ArrowRight, external: ArrowUpRight, book: BookOpen, check: CheckCheck,
  down: ChevronDown, right: ChevronRight, code: Code2, compass: Compass, database: Database, download: Download,
  file: FileText, github: Github, highlighter: Highlighter, home: Home, languages: Languages,
  menu: Menu, system: Monitor, dark: Moon, panels: PanelsTopLeft, pen: PenLine, play: Play,
  radar: Radar, search: Search, light: Sun, workflow: Workflow, close: X };
const iconMarkup = Object.fromEntries(Object.entries(icons).map(([name, component]) =>
  [name, renderToStaticMarkup(createElement(component, { size: 18, strokeWidth: 1.7, 'aria-hidden': true }))]));
const icon = name => iconMarkup[name];
const repo = 'https://github.com/Mappedinfo/dsh-paper-library';
export const escapeHtml = value => String(value).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const languageNames = { zh: '中文', en: 'English', mixed: '中文 / English' };

function hero(t, quickInstall, quickStart) {
  return `<section class="hero">
    <div class="hero-text"><p class="hero-product"><i aria-hidden="true"></i>DeepSeek Harness</p>
      <h1>Paper Library <span>${t('文档', 'Docs')}</span></h1>
      <p class="lead">${t('从第一篇 PDF 开始，阅读批注、整理文献，在 LaTeX 工作台完成写作。', 'Read and annotate your first PDF, organize the evidence, and take your manuscript into LaTeX.')}</p>
      <div class="actions"><a class="button" href="${quickInstall}">${t('快速安装', 'Quick install')} ${icon('arrow')}</a><a class="hero-link" href="${quickStart}">${t('快速上手', 'Quickstart')} ${icon('right')}</a></div>
    </div>
    <div class="diagram" aria-hidden="true"><div class="plane shadow-plane"></div><div class="plane mid-plane"></div>
      <div class="plane sheet"><i class="sheet-symbol"></i><i class="line l1"></i><i class="line l2"></i><i class="line l3"></i>
        <i class="ink"></i><i class="line l4"></i><i class="chart"></i><i class="line l5"></i></div>
      <i class="guide-line g1"></i><i class="guide-line g2"></i><i class="cross c1">+</i><i class="cross c2">+</i>
    </div>
  </section>`;
}

function landing(ctx) {
  const { t, lang, groups, quickInstall, quickStart, url } = ctx;
  const recommended = [
    ['highlighter', t('阅读与批注', 'Read and annotate'), t('选中原文、添加备注，回到证据所在的页码。', 'Highlight a passage and keep notes beside the original text.'), t('guide.html#文献库-阅读与批注', 'guide-en.html#read-and-annotate-the-pdf-itself')],
    ['database', t('收集与管理', 'Organize your library'), t('导入 PDF 与 DOI，用标签和项目组织文献。', 'Import PDFs and DOIs, then group papers by tag or project.'), t('guide.html#从收集文献到阅读-整理与写作', 'guide-en.html#collect-organize-and-cite')],
    ['pen', t('LaTeX 写作', 'Write in LaTeX'), t('编辑源码、预览编译结果，审阅稿件修改。', 'Edit source files, preview the PDF and review revisions.'), t('guide.html#文献工作台', 'guide-en.html#latex-workbench')],
  ];
  const catalog = groups.map(({ topic, docs }) => `<details class="topic" id="shelf-${topic.id}">
    <summary><span class="topic-icon">${icon(topic.icon)}</span><span class="topic-name"><b>${topic.title[lang]}</b>
      <small>${topic.summary[lang]}</small></span><span class="topic-count">${docs.length}</span>${icon('down')}</summary>
    <ul>${docs.map(doc => `<li><a href="${url(doc.href)}">${escapeHtml(doc.nav[lang])}<small>${languageNames[doc.lang]}</small></a></li>`).join('')}</ul>
  </details>`).join('');
  const count = groups.reduce((n, group) => n + group.docs.length, 0);
  return `<main class="overview" id="main">${hero(t, quickInstall, quickStart)}
    <section class="guides"><h2>${t('常用指南', 'Essential guides')}</h2><div class="guide-grid">${recommended.map(([glyph, title, desc, href]) =>
      `<a class="guide" href="${url(href)}"><span class="guide-top"><span class="guide-icon ${glyph}">${icon(glyph)}</span>${icon('arrow')}</span>
      <h3>${title}</h3><p>${desc}</p></a>`).join('')}</div></section>
    <section id="library"><div class="section-heading"><h2>${t('文档目录', 'Documentation index')}</h2>
      <small>${t(`${groups.length} 个主题 · ${count} 篇文档`, `${groups.length} topics · ${count} documents`)}</small></div><div class="topic-grid">${catalog}</div></section>
  </main>`;
}

function article(ctx, page) {
  const { t, lang, url } = ctx;
  const topic = topics.find(topic => topic.id === page.topic);
  const toc = page.toc.map(h => `<li class="depth-${h.depth}"><a href="#${h.id}">${escapeHtml(h.text)}</a></li>`).join('');
  return `<div class="reader-layout"><main class="reading" id="main">
    <nav class="crumb" aria-label="${t('文档位置', 'Breadcrumb')}"><a href="${url('index.html')}">${t('文档首页', 'Docs')}</a>${icon('right')}
    <a href="${url(`index.html#shelf-${topic.id}`)}">${topic.title[lang]}</a></nav>
    <div class="article-meta">${icon('file')} ${t('正文语言', 'Article language')} · ${languageNames[page.lang]}</div>
    <article lang="${page.lang === 'mixed' ? 'mul' : page.lang}">${page.titleBlock}${page.body}</article>
    <a class="source" href="${page.sourceUrl}">${icon('github')} ${t('查看 Markdown 原文', 'View Markdown source')} ${icon('external')}</a>
  </main>${toc ? `<aside class="toc"><h2>${t('本文目录', 'On this page')}</h2><nav aria-label="${t('本文目录', 'On this page')}"><ol>${toc}</ol></nav></aside>` : ''}</div>`;
}

function sidebar(ctx, current) {
  const { t, lang, groups, url, quickInstall, quickStart, guide, siteRoot } = ctx;
  const topicLinks = groups.map(({ topic, docs }) => {
    const label = `${icon(topic.icon)}<span>${topic.title[lang]}</span>`;
    if (!current) return `<a href="#shelf-${topic.id}">${label}</a>`;
    return `<details${topic.id === current.topic ? ' open' : ''}><summary>${label}${icon('down')}</summary>
      <ul>${docs.map(doc => `<li><a href="${url(doc.href)}"${doc.href === current.href ? ' aria-current="page"' : ''}>${escapeHtml(doc.nav[lang])}</a></li>`).join('')}</ul></details>`;
  }).join('');
  return `<nav class="sidebar" id="navigation" aria-label="${t('文档导航', 'Documentation navigation')}">
    <div class="side-group"><h2>${t('指南', 'Guide')}</h2><a href="${url('index.html')}"${current ? '' : ' aria-current="page"'}>${icon('home')}${t('文档首页', 'Overview')}</a>
    <a href="${quickInstall}">${icon('download')}${t('快速安装', 'Quick install')}</a>
    <a href="${quickStart}">${icon('play')}${t('快速上手', 'Quickstart')}</a>
    <a href="${guide}">${icon('book')}${t('完整使用指南', 'Full guide')}</a></div>
    <div class="side-group"><h2>${t('主题', 'Topics')}</h2>${topicLinks}</div>
    <div class="side-group resources"><h2>${t('资源', 'Resources')}</h2><a href="${siteRoot}library/">${icon('panels')}${t('浏览器知识库', 'Browser library')}${icon('external')}</a>
    <a href="${siteRoot}board.html">${icon('workflow')}${t('独立画板', 'Whiteboard')}${icon('external')}</a>
    <a href="${repo}">${icon('github')}GitHub${icon('external')}</a></div>
  </nav>`;
}

export function renderShell({ lang, page, groups, root, shared }) {
  const t = (zh, en) => lang === 'zh' ? zh : en;
  const url = path => root + path;
  const siteRoot = shared + '../';
  const quickInstall = url(t('quick-install.html', 'quick-install-en.html'));
  const quickStart = url(t('quick-start.html', 'quick-start-en.html'));
  const guide = url(t('guide.html', 'guide-en.html'));
  const ctx = { t, lang, groups, url, siteRoot, quickInstall, quickStart, guide };
  const other = t('en', 'zh');
  const currentPath = page?.href ?? 'index.html';
  const alternatePage = page?.lang === other ? currentPath : (counterparts[currentPath] ?? currentPath);
  const alternate = shared + t('en/', '') + alternatePage;
  const assets = shared + '_assets/';
  const title = page ? page.nav[lang] : t('使用文档', 'Documentation');
  const isHome = !page;
  return `<!doctype html>
<html lang="${t('zh-CN', 'en')}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)} · Paper Library</title>
<meta name="description" content="${escapeHtml(page?.nav[lang] || t('Paper Library 的文献管理、PDF 阅读批注与 LaTeX 写作指南。', 'Guides for managing papers, annotating PDFs and writing in LaTeX with Paper Library.'))}">
<meta name="color-scheme" content="light dark"><link rel="icon" href="${assets}favicon.svg">
<link rel="alternate" hreflang="${other}" href="${alternate}"><script src="${assets}theme.js"></script><link rel="stylesheet" href="${assets}page.css">
</head><body data-assets="${assets}" data-root="${root}" data-locale="${lang}">
<a class="skip" href="#main">${t('跳至正文', 'Skip to content')}</a>
<header><div class="bar">
  <button id="menu" class="icon-button" aria-controls="navigation" aria-expanded="false" aria-label="${t('文档导航', 'Documentation navigation')}">${icon('menu')}</button>
  <a class="brand" href="${url('index.html')}"><img src="${assets}favicon.svg" width="34" height="34" alt=""><strong>Paper Library</strong><i>/</i><span>Docs</span></a>
  <div class="tools"><button id="search-open" class="search-open" aria-label="${t('搜索文档', 'Search docs')}">${icon('search')}<span>${t('搜索文档', 'Search docs')}</span><kbd>/</kbd></button>
  <a class="locale" href="${alternate}" lang="${other}" hreflang="${other}">${icon('languages')}${t('English', '中文')}</a>
  <label class="theme-picker" title="${t('外观主题', 'Color theme')}"><span class="theme-icons">${icon('system')}${icon('light')}${icon('dark')}</span><select id="theme" aria-label="${t('外观主题', 'Color theme')}">
    <option value="system">${t('跟随系统', 'System')}</option><option value="light">${t('浅色', 'Light')}</option><option value="dark">${t('深色', 'Dark')}</option></select></label></div>
</div></header>
<div class="shell">${sidebar(ctx, page)}<div class="content">${isHome ? landing(ctx) : article(ctx, page)}
<footer><span>Paper Library <i>/</i> Mappedinfo</span><a href="${repo}/blob/main/THIRD_PARTY.md">${t('第三方许可', 'Third-party licenses')}</a><a href="${assets}lucide-LICENSE.txt">${t('图标许可', 'Icon license')}</a></footer></div></div>
<dialog id="search-dialog" aria-label="${t('搜索文档', 'Search documentation')}"><div class="search-line">${icon('search')}
<input type="search" id="q" aria-label="${t('搜索文档', 'Search documentation')}" placeholder="${t('搜索文档、标题或正文…', 'Search titles, sections or text…')}" autocomplete="off" spellcheck="false">
<button class="icon-button" id="search-close" aria-label="${t('关闭搜索', 'Close search')}">${icon('close')}</button></div>
<p id="search-status" role="status">${t('输入关键词搜索全部文档。', 'Type a keyword to search all documents.')}</p><div id="results"></div></dialog>
<script src="${assets}page.js" defer></script></body></html>`;
}
