/* Loads the script manifest filtered by ?view= without parser-order ambiguity:
 * all selected scripts are inserted synchronously with async=false (parallel fetch,
 * strict insertion-order execution per HTML spec) inside a deferred loader. */
(function () {
  'use strict';
  function parseViews(raw) {
    if (!raw || !String(raw).trim()) return null;
    return new Set(String(raw).trim().split(/\s+/));
  }
  function selectScriptNames(entries, view) {
    const mode = view || 'library';
    return entries.filter(entry => {
      const views = parseViews(entry.views);
      return !views || views.has(mode);
    }).map(entry => entry.name);
  }
  function selectScripts(manifest, view) {
    const search = typeof location !== 'undefined' ? location.search : '';
    let mode = view;
    if (!mode) { try { mode = new URLSearchParams(search).get('view') || 'library'; } catch { mode = 'library'; } }
    const items = Array.from(manifest.querySelectorAll('script[src]')).map(el => ({
      name: el.getAttribute('src'),
      views: el.getAttribute('data-views'),
    }));
    const keep = new Set(selectScriptNames(items, mode));
    return items.filter(entry => keep.has(entry.name)).map(entry => entry.name);
  }
  window.PaperScriptLoader = { selectScriptNames, selectScripts };

  if (typeof document === 'undefined') return;
  const manifest = document.getElementById('paper-script-manifest');
  if (!manifest || !manifest.content) return;
  const selected = selectScripts(manifest.content);
  const fragment = document.createDocumentFragment();
  for (const src of selected) {
    const s = document.createElement('script');
    s.src = src;
    s.async = false;
    fragment.appendChild(s);
  }
  (document.head || document.body || document.documentElement).appendChild(fragment);
})();
