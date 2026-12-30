/** Paper-dedicated chat suggestions and rail/floating placement (synthetic JSDOM only). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let JSDOM; try { ({ JSDOM } = require(process.env.JSDOM_MODULE || 'jsdom')); } catch {}
const panelsSource = await readFile(new URL('../web/reading-panels.js', import.meta.url), 'utf8');
const chatSource = await readFile(new URL('../web/paper-chat.js', import.meta.url), 'utf8');
const localStateSource = await readFile(new URL('../web/local-state.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');

function bootChat() {
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://synthetic.invalid/' }), w = dom.window;
  w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder;
  w.eval(localStateSource); w.eval(chatSource); w.eval(panelsSource);
  const storage = new Map(), sent = [];
  const api = async (action, args) => {
    if (action === 'chat_ensure') return { sessionId: `s-${args.id}`, created: false };
    if (action === 'chat_catalog') return { annotations: [], total: 0, truncated: false, limits: { source_characters: 24000 } };
    if (action === 'chat_history') return { messages: [], running: false, hasMore: false };
    if (action === 'chat_context') return { snapshot_id: 'snap-1', text: 'ctx', draft_text: args.question, reference: { snapshot_id: 'snap-1' } };
    if (action === 'chat_send') { sent.push(args); return { accepted: true }; }
    throw new Error(`unexpected ${action}`);
  };
  const panels = w.PaperReadingPanels.create({
    root: w.document.getElementById('reading-workspace'), annotationsRoot: w.document.getElementById('annotations-tab'),
    conversationRoot: w.document.getElementById('conversation-tab'), metadataRoot: w.document.getElementById('metadata-dialog'),
    libraryRoot: w.document.getElementById('reading-sidebar'), sidebarToggle: w.document.getElementById('reading-sidebar-toggle'),
    persistence: { get: async k => storage.get(k) || null, put: async (k, v) => storage.set(k, v), patch: async (k, v) => storage.set(k, { ...(storage.get(k) || {}), ...v }) },
  });
  const chat = w.PaperLibraryChat.create({
    api, toast() {}, getPaper: () => ({ id: 'p1', pdf: true, title: 'Digital Twin Edge Computing: A Survey' }), getContext: () => ({}), getAnnotations: () => [],
    navigate() {}, navigateReference() {}, changed() {}, savedFeedback: async () => {}, panels,
    onShowPanel: () => panels.openConversation(),
    persistence: { get: async k => storage.get(k) || null, put: async (k, v) => storage.set(k, v), patch: async () => {} },
  });
  chat.setAvailable(true);
  panels.paperChanged({ id: 'p1', pdf: true, title: 'Digital Twin Edge Computing: A Survey' });
  panels.setReadingActive(true);
  return { dom, w, doc: w.document, panels, chat, storage, sent, close() { chat.dispose(); panels.dispose(); dom.window.close(); } };
}

test('local suggestion generator adapts to materials, title and latest reply and rotates batches without model calls', { skip: !JSDOM }, () => {
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://synthetic.invalid/' });
  dom.window.eval(chatSource);
  const fn = dom.window.PaperLibraryChat.suggestionsFor;
  assert.equal(typeof fn, 'function');

  const base = fn({ paperTitle: 'Digital Twin Edge Computing: A Survey', selectedCount: 0, hasReply: false, batch: 0 });
  assert.equal(base.length, 3);
  assert.equal(new Set(base.map(i => i.prompt)).size, 3);
  assert.ok(base.every(i => i.label && i.prompt && i.tag));
  assert.ok(base.some(i => i.prompt.includes('Digital Twin Edge Computing')), 'title topic grounds a starter prompt');

  const withNotes = fn({ paperTitle: 'Topic A: subtitle', selectedCount: 5, hasSelectionText: false, hasReply: true, batch: 0 });
  assert.equal(withNotes[0].tag, '材料整合');
  assert.ok(withNotes[0].prompt.includes('5 条'));
  assert.ok(withNotes.some(i => i.tag === '继续深挖' || i.tag === '事实核查' || i.tag === '整理要点'), 'reply follow-up suggestion included');

  const nextBatch = fn({ paperTitle: 'Topic A: subtitle', selectedCount: 5, hasReply: true, batch: 1 });
  assert.notDeepEqual(base.map(i => i.prompt), nextBatch.map(i => i.prompt), '换一批 rotates prompts');
  dom.window.close();
});

test('paper chat opens docked in right rail by default and switches cleanly to draggable floating window and back', { skip: !JSDOM }, async t => {
  const f = bootChat();
  t.after(() => f.close());
  await f.chat.paperOpened({ id: 'p1', pdf: true, title: 'Digital Twin Edge Computing: A Survey' });

  // Open via rail (placement-aware default)
  assert.equal(f.panels.getConversationPlacement(), 'rail');
  assert.equal(f.panels.openConversation(), true);
  assert.equal(f.panels.visible('chat'), true);
  const railHost = f.doc.getElementById('paper-chat-rail-host'), floatPanel = f.doc.getElementById('reading-chat-panel');
  assert.equal(f.doc.getElementById('conversation-tab').parentNode, railHost, 'conversation mounted inside right rail host');
  assert.equal(railHost.hidden, false);
  assert.equal(floatPanel.hidden, true, 'floating popup stays hidden when docked in rail');
  assert.equal(f.panels.visible('paper-chat'), true);
  assert.equal(f.doc.getElementById('paper-chat-place-rail').getAttribute('aria-pressed'), 'true');

  // Auto suggestions rendered and click fills draft without sending
  const cards = f.doc.querySelectorAll('#paper-chat-suggest-list .paper-chat-suggest-card');
  assert.equal(cards.length, 3);
  const firstText = cards[0].textContent;
  cards[0].click();
  assert.ok(f.doc.getElementById('paper-chat-input').value.length > 0);
  assert.equal(f.sent.length, 0, 'clicking a suggestion never sends');
  f.chat.refreshSuggestions();
  assert.notEqual(f.doc.querySelector('#paper-chat-suggest-list .paper-chat-suggest-card').textContent, firstText, 'refresh swaps suggestions');

  // Materials section open by default with controls visible; presets drawer closed by default
  assert.equal(f.doc.getElementById('paper-chat-materials-section').open, true);
  assert.equal(f.doc.getElementById('paper-chat-presets-drawer').open, false);
  assert.ok(f.doc.querySelector('#paper-chat-materials-section #paper-chat-all'), 'all-notes button inside material section');
  assert.ok(f.doc.querySelector('#paper-chat-guide #paper-chat-cost-note'), 'cost note organized inside guide details');

  // Switch to floating via header button
  f.doc.getElementById('paper-chat-place-float').click();
  assert.equal(f.panels.getConversationPlacement(), 'float');
  assert.equal(f.doc.getElementById('conversation-tab').parentNode.id, 'reading-chat-content', 'moved back into floating body');
  assert.equal(floatPanel.hidden, false, 'floating window visible');
  assert.equal(railHost.hidden, true, 'rail panel hidden after switching to float');
  assert.equal(f.panels.visible('chat'), true);
  assert.equal(f.doc.getElementById('paper-chat-place-float').getAttribute('aria-pressed'), 'true');
  assert.equal(f.doc.getElementById('paper-chat-place-rail').getAttribute('aria-pressed'), 'false');

  // Switch back to rail via inner placement button while in floating window
  f.doc.getElementById('paper-chat-place-rail').click();
  assert.equal(f.panels.getConversationPlacement(), 'rail');
  assert.equal(f.doc.getElementById('conversation-tab').parentNode, railHost);
  assert.equal(floatPanel.hidden, true);

  // Close via header close button -> rail stays open on annotations
  f.doc.getElementById('paper-chat-close-panel').click();
  assert.equal(f.panels.visible('chat'), false);
  assert.equal(f.panels.visible('annotations'), true, 'closing rail chat restores annotations tab in rail');
  await new Promise(r => setTimeout(r, 20));
  assert.equal((f.storage.get('reader:layout') || {}).chat_placement, 'rail', 'placement persisted to reader:layout');
});
