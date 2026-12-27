/* Content-script bridge; the pure extractor lives in extract-core.js. */
(function () {
  'use strict';
  if (globalThis.__paperLibraryClipperContentLoaded) return;
  globalThis.__paperLibraryClipperContentLoaded = true;
  const api = globalThis.PaperLibraryClipperExtract;
  if (!api) return;
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== 'paper-library:extract') return undefined;
    try {
      const selectionText = message.selectionText || window.getSelection?.().toString() || '';
      const clip = api.extractDocument(document, {
        selectionOnly: Boolean(message.selectionOnly), selectionText,
      });
      sendResponse({ ok: true, clip });
    } catch (error) {
      sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) });
    }
    return undefined;
  });
})();
