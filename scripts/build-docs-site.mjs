/** 将公开 Markdown 构建为中英文导航的静态文档站。 */
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, normalize, posix, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Marked } from 'marked';
import { renderShell, escapeHtml } from '../docs-site/layout.mjs';
import { topics, labels } from '../docs-site/catalog.mjs';

const project = dirname(dirname(fileURLToPath(import.meta.url)));

const TOPIC_OF = {
  'README.md': 'start',
  'README.en.md': 'start',
  'docs/quick-install.md': 'start',
  'docs/releasing.md': 'start',
  'docs/quick-install.en.md': 'start',
  'docs/quick-start.md': 'start',
  'docs/quick-start.en.md': 'start',
  'docs/guide.md': 'start',
  'docs/guide.en.md': 'start',
  'docs/community/README.md': 'start',
  'docs/community/release-v0.1.0.md': 'start',
  'docs/community/release-v0.2.0.md': 'start',
  'docs/community/update-2026-11-06.md': 'start',
  'docs/community/showcase.md': 'start',
  'docs/community/showcase.en.md': 'start',
  'docs/pdf-annotation-variants.md': 'reading',
  'docs/ai-annotation-style.md': 'reading',
  'docs/annotation-reference-design.md': 'reading',
  'docs/handwriting-interaction-design.md': 'reading',
  'docs/reading-distribution.md': 'reading',
  'docs/reading-questions.md': 'reading',
  'docs/question-placement.md': 'reading',
  'docs/formula-detection.md': 'reading',
  'docs/library-datasets-knowledge-design.md': 'library',
  'docs/bulk-import-design.md': 'library',
  'docs/external-sources.md': 'library',
  'docs/library-backup.md': 'library',
  'docs/library-backup.en.md': 'library',
  'docs/pdf-metadata-audit.md': 'library',
  'docs/auto-parse-flow.md': 'library',
  'docs/headless-analysis.md': 'analysis',
  'docs/direct-model-probe.md': 'analysis',
  'docs/field-radar.md': 'analysis',
  'docs/field-radar-agent-import.md': 'analysis',
  'docs/gap-finder-design-review.md': 'analysis',
  'docs/research-challenge-mining-design.md': 'analysis',
  'docs/paper-review-skill-design.md': 'analysis',
  'docs/whiteboard-design.md': 'board',
  'docs/paper-flow.md': 'board',
  'docs/board-pages.md': 'board',
  'docs/docs-site.md': 'board',
  'docs/a local overleaf.md': 'latex',
  'docs/latex-projects.md': 'latex',
  'docs/latex-self-review.md': 'latex',
  'docs/latex-workbench-design-review.md': 'latex',
  'docs/slides-workbench.md': 'latex',
  'docs/demo/README.md': 'demo',
  'docs/demo/guide.md': 'demo',
  'docs/community/learning-demo.md': 'demo',
  'docs/community/handwriting-demo.md': 'demo',
  'docs/community/latex-demo.md': 'demo',
  'docs/ui-review-design.md': 'ui',
  'docs/workspace-navigation.md': 'ui',
  'docs/api.md': 'api',
  'docs/mcp.md': 'api',
  'docs/research-os-compatibility.md': 'api',
  'docs/upstream-manifest.md': 'api',
  'docs/validation.md': 'quality',
  'docs/validation/README.md': 'quality',
};

const REPO = 'https://github.com/mappedinfo/dsh-paper-library';
const SOURCE_REF = process.env.SITE_SOURCE_REF ?? 'main';

/** Files with non-text payloads that the pages link to; they are copied, not rendered. */
const COPY_DIRS = ['docs/images', 'docs/demo'];
const SKIP_IN_COPY = new Set(['.md', '.gitignore', '.gitattributes', '.DS_Store']);

function joinHref(path, anchor) {
  return `${path}${anchor}`;
}

function slugify(text) {
  const base = String(text)
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return base || 'section';
}

async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function listMarkdown(dir) {
  const out = [];
  for (const entry of await readdir(join(project, dir), { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listMarkdown(path)));
    else if (entry.isFile() && extname(entry.name) === '.md') out.push(normalize(path).replace(/\\/g, '/'));
  }
  return out;
}

/** Site path of the rendered page, keeping the reader's URL short and predictable. */
function sitePathFor(repoPath) {
  if (repoPath === 'README.md') return 'readme.html';
  if (repoPath === 'README.en.md') return 'readme-en.html';
  const inDocs = repoPath.startsWith('docs/') ? repoPath.slice('docs/'.length) : repoPath;
  const dir = dirname(inDocs) === '.' ? '' : `${dirname(inDocs)}/`;
  const stem = basename(inDocs, '.md');
  const name = stem === 'README' ? 'index' : slugify(stem);
  return `${dir}${name}.html`;
}

/** Turn a markdown link into something a reader on GitHub Pages can actually follow. */
/**
 * A document may name a file of this very repository with an absolute URL. The site ships those
 * files itself, so follow them locally rather than sending the reader's browser across the network.
 */
const SELF_PREFIXES = [
  `${REPO}/blob/${SOURCE_REF}/`,
  `https://raw.githubusercontent.com/${REPO.slice(REPO.indexOf('/', 8) + 1)}/${SOURCE_REF}/`,
].map(prefix => prefix.toLowerCase());

function selfRepoPath(href) {
  const at = href.search(/[?#]/);
  const base = (at < 0 ? href : href.slice(0, at)).toLowerCase();
  for (const prefix of SELF_PREFIXES) {
    if (base.startsWith(prefix)) return href.slice(prefix.length);
  }
  return null;
}

function createLinkRewriter(pageRepoDir, targets, assets, lang) {
  // Relative to the page's own file, so a page in a subdirectory reaches its neighbours with
  // `name.html` and the docs root with `../name.html`.
  const own = posix.dirname(sitePathFor(join(pageRepoDir, 'x.md')));
  const rel = site => posix.relative(own, site);
  return (rawHref) => {
    const input = String(rawHref ?? '').trim();
    const self = selfRepoPath(input);
    if (!input || (self === null && (input.startsWith('#') || /^[a-z][a-z\d+\-.]*:/i.test(input) || input.startsWith('//')))) return input;
    const href = self ?? input;
    const cut = href.search(/[#?]/);
    const pathPart = cut < 0 ? href : href.slice(0, cut);
    const anchor = cut < 0 ? '' : href.slice(cut);
    let decoded = pathPart;
    try {
      decoded = decodeURIComponent(pathPart);
    } catch {
      /* keep the raw form when a path is not percent-encoded */
    }
    const target = posix.normalize(self === null ? posix.join(pageRepoDir, decoded) : decoded).replace(/^\.\//, '');
    if (targets.has(target)) return joinHref(rel(targets.get(target)), anchor);
    if (assets.has(target)) return joinHref(rel(posix.join(lang === 'en' ? '../_assets' : '_assets', posix.relative('docs', assets.get(target)))), anchor);
    if (/^docs\/.+/.test(target) && !target.endsWith('.md')) {
      // A file inside docs/ that we neither render nor copy (for example a JSON sidecar).
      return `${REPO}/blob/${SOURCE_REF}/${target}`;
    }
    // Everything else is repository content the site does not publish: send the reader to the source.
    return `${REPO}/blob/${SOURCE_REF}/${target}${/\.md$/i.test(target) ? '' : anchor}`;
  };
}

function stripHtml(html) {
  return String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/(p|div|li|h\d|tr|table|pre)>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Render one markdown file.
 *
 * The heading renderer both injects anchor ids (so a heading is a linkable address) and records
 * them, which is what the table of contents and the search index are built from.
 */
async function renderPage(repoPath, targets, assets, lang) {
  const source = await readFile(join(project, repoPath), 'utf8');
  const pageRepoDir = dirname(repoPath).replace(/\\/g, '/');
  const rewrite = createLinkRewriter(pageRepoDir === '.' ? '' : pageRepoDir, targets, assets, lang);
  const headings = [];
  const used = new Map();
  const marked = new Marked({ gfm: true, breaks: false });
  marked.use({
    renderer: {
      heading(token) {
        const inline = this.parser.parseInline(token.tokens);
        const text = stripHtml(inline);
        const stem = slugify(text);
        const count = used.get(stem) ?? 0;
        used.set(stem, count + 1);
        const id = count === 0 ? stem : `${stem}-${count}`;
        if (token.depth <= 3) headings.push({ id, text, depth: token.depth });
        return `<h${token.depth} id="${id}"><a class="dl" href="#${id}" aria-label="${lang === 'en' ? 'Copy section link' : '复制小节链接'}">#</a>${inline}</h${token.depth}>\n`;
      },
      link(token) {
        const label = this.parser.parseInline(token.tokens);
        const href = rewrite(token.href);
        const external = /^[a-z][a-z\d+\-.]*:/i.test(href);
        const title = token.title ? ` title="${String(token.title).replace(/"/g, '&quot;')}"` : '';
        return `<a href="${href}"${title}${external ? ' rel="noopener noreferrer" target="_blank"' : ''}>${label}</a>`;
      },
      image(token) {
        const href = rewrite(token.href);
        const alt = escapeHtml(stripHtml(String(token.text ?? '')));
        // A badge drawn by someone else's server would make the reader ask that server for help; the label says the same thing.
        if (/^https?:/i.test(href)) return `<span class="badge">${alt}</span>`;
        return `<img src="${href}" alt="${alt}" loading="lazy">`;
      },
    },
  });
  const parsedBody = await marked.parse(source);
  const first = headings[0];
  const trimmed = parsedBody.replace(/^\s+/, '');
  // A post that opens on its own heading would say the title twice if we also injected one, so that
  // heading is promoted to the page h1 and stops counting as a section.
  const openTag = first && first.depth > 1 ? `<h${first.depth} id="${first.id}">` : null;
  let body = parsedBody;
  let opensOnHeading = /^<h1[\s>]/.test(trimmed);
  if (openTag && trimmed.startsWith(openTag)) {
    const closeTag = `</h${first.depth}>`;
    const end = trimmed.indexOf(closeTag);
    if (end > -1) {
      body = `<h1 class="doc-title" id="${first.id}">${trimmed.slice(openTag.length, end)}</h1>${trimmed.slice(end + closeTag.length)}`;
      headings.shift();
      opensOnHeading = true;
    }
  }
  const plain = stripHtml(body);
  // A release note opens on a bold status line and then lists sections; that line names the page, its first section does not.
  const boldLead = opensOnHeading ? null : trimmed.match(/^<p><strong>([^<]{2,60})<\/strong>/)?.[1];
  const title = boldLead ?? first?.text ?? basename(repoPath, '.md');
  const words = plain.length;
  const toc = headings.filter(heading => heading.depth >= 2);
  return {
    repoPath,
    title,
    // The README carries its own title inside a centered block, so only pages with no h1 at all get one.
    titleBlock: /<h1[\s>]/.test(body) ? '' : `<h1 class="doc-title">${escapeHtml(title)}</h1>`,
    headings,
    toc,
    body,
    plain,
    words,
    sourceUrl: `${REPO}/blob/${SOURCE_REF}/${repoPath}`,
  };
}

async function copyAssets(siteDocs) {
  const assets = new Map();
  const copied = [];
  for (const dir of COPY_DIRS) {
    const abs = join(project, dir);
    if (!(await exists(abs))) continue;
    const walk = async (current, relBase) => {
      for (const entry of await readdir(current, { withFileTypes: true })) {
        const repoPath = posix.join(relBase, entry.name);
        if (entry.isDirectory()) {
          await walk(join(current, entry.name), repoPath);
          continue;
        }
        if (!entry.isFile() || extname(entry.name) === '.md' || SKIP_IN_COPY.has(entry.name)) continue;
        // `docs/images/x.jpg` and `docs/demo/x.pdf` are published under `_assets/`, keeping the
        // part below `docs/` so a page can still find a file by the name it used in markdown.
        const published = posix.relative('docs', repoPath);
        const dest = join(siteDocs, '_assets', published);
        await mkdir(dirname(dest), { recursive: true });
        await cp(join(current, entry.name), dest);
        assets.set(repoPath, repoPath);
        copied.push(posix.join('_assets', published));
      }
    };
    await walk(abs, dir);
  }
  return { assets, copied };
}

export async function buildDocsSite({ outDir } = {}) {
  const siteDocs = join(outDir ?? join(project, '_site'), 'docs');
  const all = ['README.md', 'README.en.md', ...await listMarkdown('docs')];
  const targets = new Map(all.map(path => [path, sitePathFor(path)]));
  const knownTopics = new Set(topics.map(topic => topic.id));
  for (const path of all) {
    if (!knownTopics.has(TOPIC_OF[path])) throw new Error(`Missing documentation topic: ${path}`);
  }

  await rm(siteDocs, { recursive: true, force: true });
  await mkdir(join(siteDocs, '_assets'), { recursive: true });
  const { assets, copied } = await copyAssets(siteDocs);
  for (const name of ['favicon.svg', 'page.css', 'theme.js', 'page.js']) {
    await cp(join(project, 'docs-site', name), join(siteDocs, '_assets', name));
  }
  await cp(join(project, 'licenses/slides/lucide-react-LICENSE.txt'), join(siteDocs, '_assets/lucide-LICENSE.txt'));

  for (const lang of ['zh', 'en']) {
    const pages = [];
    const prefix = lang === 'en' ? 'en/' : '';
    for (const path of all) {
      const page = await renderPage(path, targets, assets, lang);
      const href = targets.get(path);
      const label = labels[href.slice(0, -'.html'.length)];
      if (!label) throw new Error(`Missing bilingual navigation label: ${path}`);
      const [zh, en, sourceLanguage] = label;
      pages.push({ ...page, href, nav: { zh, en }, lang: sourceLanguage, topic: TOPIC_OF[path] });
    }
    const groups = topics.map(topic => ({ topic, docs: pages.filter(page => page.topic === topic.id) }));
    const writePage = async (path, page) => {
      const root = '../'.repeat(path.split('/').length - 1) || './';
      const shared = prefix ? root + '../' : root;
      const dest = join(siteDocs, prefix, path);
      await mkdir(dirname(dest), { recursive: true });
      await writeFile(dest, renderShell({ lang, groups, page, root, shared }));
    };
    await writePage('index.html', null);
    for (const page of pages) await writePage(page.href, page);

    if (lang === 'zh') {
      const entries = pages.map(page => ({
        title: page.title, nav: page.nav, lang: page.lang, href: page.href,
        topic: page.topic, topicName: topics.find(topic => topic.id === page.topic).title,
        headings: page.toc.map(({ text, id }) => ({ text, id })),
        body: page.plain, words: page.words,
      }));
      await writeFile(join(siteDocs, '_assets/search.json'), JSON.stringify({ count: entries.length, entries }));
    }
  }
  await writeFile(join(siteDocs, '.nojekyll'), '');
  return { output: relative(project, siteDocs), documents: all.length, locales: ['zh', 'en'],
    topics: topics.length, copied_assets: copied.length };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolveArg(process.argv[1])) {
  const summary = await buildDocsSite({});
  console.log(JSON.stringify(summary));
}

function resolveArg(arg) {
  const abs = isAbsolute(arg) ? arg : join(process.cwd(), arg);
  return normalize(abs);
}
