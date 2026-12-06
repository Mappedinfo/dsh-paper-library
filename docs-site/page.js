(() => {
  const { assets, root, locale } = document.body.dataset;
  const t = (zh, en) => locale === 'en' ? en : zh;
  const byId = id => document.getElementById(id);
  const theme = byId('theme');
  theme.value = document.documentElement.dataset.theme || 'system';
  theme.addEventListener('change', () => {
    document.documentElement.dataset.theme = theme.value;
    try { localStorage.setItem('paper-library.docs.theme', theme.value); } catch { /* 本页仍可切换。 */ }
  });

  const menu = byId('menu');
  const rail = byId('navigation');
  function setMenu(open) {
    menu.setAttribute('aria-expanded', String(open));
    rail.classList.toggle('is-open', open);
  }
  menu.addEventListener('click', () => setMenu(menu.getAttribute('aria-expanded') !== 'true'));
  document.addEventListener('click', event => {
    if (!menu.contains(event.target) && (!rail.contains(event.target) || event.target.closest('a'))) setMenu(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
      setMenu(false);
      menu.focus();
    }
  });

  function showTopic() {
    const target = byId(location.hash.slice(1));
    if (target?.matches('details.topic')) target.open = true;
  }
  showTopic();
  window.addEventListener('hashchange', showTopic);
  rail.addEventListener('click', event => {
    const link = event.target.closest('a[href^="#shelf-"]');
    if (link) byId(link.hash.slice(1)).open = true;
  });
  // 同一篇原文的两个界面使用相同的小节 ID；原文译本各自采用自己的标题。
  const localeLink = document.querySelector('.locale');
  localeLink.addEventListener('click', () => {
    if (location.hash && (byId('library') || new URL(localeLink.href).pathname.split('/').pop() === location.pathname.split('/').pop())) {
      localeLink.hash = location.hash;
    } else {
      localeLink.hash = '';
    }
  });

  const dialog = byId('search-dialog');
  const input = byId('q');
  const results = byId('results');
  const status = byId('search-status');
  const prompt = t('输入关键词搜索全部文档。', 'Type a keyword to search all documents.');
  let indexRequest;
  let generation = 0;

  function loadIndex() {
    if (!indexRequest) {
      indexRequest = fetch(assets + 'search.json').then(async response => {
        if (!response.ok) throw new Error('Failed to load search index');
        const { entries } = await response.json();
        return entries.map(entry => ({
          ...entry, titleText: [entry.title, entry.nav.zh, entry.nav.en].join(' ').toLowerCase(),
          headingText: entry.headings.map(h => h.text.toLowerCase()).join(' '),
          topicText: Object.values(entry.topicName).join(' ').toLowerCase(), bodyText: entry.body.toLowerCase(),
        }));
      }).catch(error => { indexRequest = undefined; throw error; });
    }
    return indexRequest;
  }

  function rank(entry, terms) {
    let score = 0;
    for (const term of terms) {
      if (entry.titleText.includes(term)) score += 60;
      else if (entry.headingText.includes(term)) score += 25;
      else if (entry.topicText.includes(term)) score += 20;
      else if (entry.bodyText.includes(term)) score += 4;
      else return 0;
    }
    return score;
  }

  function highlight(node, value, terms) {
    const pattern = terms.map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    const hits = value.matchAll(new RegExp(pattern, 'giu'));
    let start = 0;
    for (const match of hits) {
      const mark = document.createElement('mark');
      mark.textContent = match[0];
      node.append(value.slice(start, match.index), mark);
      start = match.index + match[0].length;
    }
    node.append(value.slice(start));
  }

  function renderHit(entry, terms) {
    const row = document.createElement('div');
    row.className = 'result';
    const link = document.createElement('a');
    link.href = root + entry.href;
    link.className = 'hit';
    const title = document.createElement('strong');
    highlight(title, entry.nav[locale], terms);
    const meta = document.createElement('small');
    meta.textContent = entry.topicName[locale];
    const excerpt = document.createElement('p');
    const positions = terms.map(term => entry.bodyText.indexOf(term)).filter(n => n >= 0);
    const start = positions.length ? Math.max(0, Math.min(...positions) - 28) : 0;
    const part = entry.body.slice(start, start + 110);
    highlight(excerpt, (start ? '…' : '') + part + (start + part.length < entry.body.length ? '…' : ''), terms);
    link.append(title, meta, excerpt);
    row.append(link);
    const more = document.createElement('div');
    more.className = 'more';
    for (const heading of entry.headings.filter(h => terms.some(term => h.text.toLowerCase().includes(term))).slice(0, 3)) {
      const anchor = document.createElement('a');
      anchor.href = link.href + '#' + heading.id;
      anchor.textContent = heading.text;
      more.append(anchor);
    }
    if (more.childNodes.length) row.append(more);
    return row;
  }

  async function updateSearch() {
    const current = ++generation;
    const terms = input.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    results.replaceChildren();
    status.textContent = terms.length ? t('正在搜索…', 'Searching…') : prompt;
    if (!terms.length) return;
    try {
      const entries = await loadIndex();
      if (current !== generation || !dialog.open) return;
      const matches = entries.map(entry => ({ entry, score: rank(entry, terms) }))
        .filter(hit => hit.score > 0).sort((a, b) => b.score - a.score || a.entry.words - b.entry.words);
      const visible = matches.slice(0, 12);
      status.textContent = matches.length ? t(`显示 ${visible.length} / ${matches.length} 篇文档`, `Showing ${visible.length} of ${matches.length} documents`)
        : t('没有匹配的文档。请尝试其他关键词。', 'No matching documents. Try a different keyword.');
      results.replaceChildren(...visible.map(({ entry }) => renderHit(entry, terms)));
    } catch {
      if (current === generation) status.textContent = t('搜索索引加载失败。请按回车重试。', 'Could not load the index. Press Enter to retry.');
    }
  }

  function openSearch() {
    if (!dialog.open) dialog.showModal();
    input.focus();
    updateSearch();
  }
  byId('search-open').addEventListener('click', openSearch);
  byId('search-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => {
    if (event.target === dialog) {
      const rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
    }
    if (event.target.closest('a')) dialog.close();
  });
  input.addEventListener('input', updateSearch);
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) {
      const first = results.querySelector('a');
      if (first) first.click();
      else updateSearch();
    }
  });
  document.addEventListener('keydown', event => {
    if (event.isComposing || dialog.open || event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (event.key === '/' || ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k')) {
      event.preventDefault();
      openSearch();
    }
  });

  const toc = Array.from(document.querySelectorAll('.toc a'), link => ({
    link, heading: byId(decodeURIComponent(link.hash.slice(1))),
  })).filter(item => item.heading);
  if (toc.length) {
    let active;
    function markSection() {
      const next = toc.findLast(item => item.heading.getBoundingClientRect().top <= 110) || toc[0];
      if (next === active) return;
      active?.link.classList.remove('is-active');
      next.link.classList.add('is-active');
      active = next;
    }
    markSection();
    window.addEventListener('scroll', markSection, { passive: true });
  }
  let toastTimer;
  document.querySelector('.reading')?.addEventListener('click', async event => {
    const link = event.target.closest('.dl');
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.href);
      const toast = byId('link-status') || document.createElement('div');
      toast.id = 'link-status';
      toast.className = 'toast';
      toast.setAttribute('role', 'status');
      toast.textContent = t('已复制小节链接', 'Section link copied');
      document.body.append(toast);
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toast.remove(), 1800);
    } catch { /* 原生锚点仍可使用。 */ }
  });
})();
