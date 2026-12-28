/* Paper Library Clipper service worker: extraction, PDF upload, and local delivery. */
const DEFAULT_SETTINGS = Object.freeze({
  mode: 'dsh',
  dshOrigin: 'http://127.0.0.1:3080',
  localEndpoint: 'http://127.0.0.1:43121',
  localToken: '',
});
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
const MAX_PDF_BYTES = 250 * 1024 * 1024;
const MAX_DSH_PDF_BYTES = 24 * 1024 * 1024;
const MAX_CLIP_BYTES = 12 * 1024 * 1024;
const PENDING_JOBS_KEY = 'pendingImportJobs';
const IMPORT_POLL_ALARM = 'paper-library:import-poll';
const MAX_PENDING_JOBS = 20;

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error || '操作失败');
}

function normalizeEndpoint(value, fallback, label) {
  let url;
  try { url = new URL(String(value || fallback).trim()); }
  catch { throw new Error(`${label} 不是有效的 URL。`); }
  if (!['http:', 'https:'].includes(url.protocol) || !LOOPBACK.has(url.hostname)) {
    throw new Error(`${label} 仅支持本机地址（127.0.0.1、localhost 或 [::1]）。`);
  }
  return url.origin;
}

function normalizeSettings(value = {}) {
  return {
    mode: value.mode === 'local' ? 'local' : 'dsh',
    dshOrigin: normalizeEndpoint(value.dshOrigin, DEFAULT_SETTINGS.dshOrigin, 'DSH 地址'),
    localEndpoint: normalizeEndpoint(value.localEndpoint, DEFAULT_SETTINGS.localEndpoint, '本地服务地址'),
    localToken: typeof value.localToken === 'string' ? value.localToken.trim().slice(0, 256) : '',
  };
}

async function getSettings() {
  const stored = await chrome.storage.local.get('settings');
  try { return normalizeSettings(stored.settings || {}); }
  catch { return { ...DEFAULT_SETTINGS }; }
}

async function saveSettings(value) {
  const normalized = normalizeSettings(value);
  await chrome.storage.local.set({ settings: normalized });
  return normalized;
}

function isPdfUrl(value) {
  try {
    const url = new URL(value);
    return /\.pdf$/i.test(url.pathname) || /(?:^|\/)pdf(?:\/|$)/i.test(url.pathname) || /[?&](?:format|type|output)=pdf(?:&|$)/i.test(url.search);
  } catch { return false; }
}

function pdfTargetUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'chrome-extension:' && url.pathname.includes('index.html')) {
      const file = url.searchParams.get('file');
      if (file) return file;
    }
  } catch { /* Keep the original URL when it cannot be parsed. */ }
  return value;
}

function hasPdfMagic(bytes) {
  return bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
}

function filenameFromDisposition(value) {
  if (!value) return '';
  const extended = value.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (extended) {
    try { return decodeURIComponent(extended[1].trim().replace(/^["']|["']$/g, '')); } catch { /* Fall through. */ }
  }
  const simple = value.match(/filename\s*=\s*(?:"([^"]+)"|([^;]+))/i);
  return simple ? (simple[1] || simple[2] || '').trim() : '';
}

function pdfFilename(url, disposition) {
  let name = filenameFromDisposition(disposition);
  if (!name) {
    try {
      const path = new URL(url).pathname.split('/').filter(Boolean).pop() || 'paper.pdf';
      name = decodeURIComponent(path);
    } catch { name = 'paper.pdf'; }
  }
  name = name.replace(/[\r\n\x00-\x1f"\\/:*?<>|]+/g, '_').trim().slice(0, 220) || 'paper.pdf';
  return /\.pdf$/i.test(name) ? name : `${name}.pdf`;
}

function arrayBufferToBase64(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(offset, Math.min(offset + chunk, bytes.length)));
  }
  return btoa(binary);
}

async function fetchPdfBytes(url) {
  const target = pdfTargetUrl(url);
  let response;
  try { response = await fetch(target, { credentials: 'include', redirect: 'follow' }); }
  catch (error) { throw new Error(`无法读取 PDF：${errorMessage(error)}`); }
  if (!response.ok) throw new Error(`无法下载 PDF（HTTP ${response.status}）。请确认当前页面已登录或该 PDF 可公开访问。`);
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const buffer = await response.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (bytes.byteLength > MAX_PDF_BYTES) throw new Error('PDF 超过 250 MiB 上限。');
  if (!contentType.includes('pdf') && !hasPdfMagic(bytes)) throw new Error('当前内容不是 PDF 文件。');
  return { bytes, buffer, filename: pdfFilename(target, response.headers.get('content-disposition')), contentType: 'application/pdf' };
}

function parseApiResponse(status, text) {
  let body;
  try { body = JSON.parse(text); }
  catch { throw new Error(`Paper Library 返回了非 JSON 响应（HTTP ${status}）。`); }
  if (!body || body.ok !== true) throw new Error(body?.error || `Paper Library 操作失败（HTTP ${status}）。`);
  return body.result;
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, options);
  const text = await response.text();
  return parseApiResponse(response.status, text);
}

async function sendLocalJson(settings, payload) {
  const endpoint = normalizeEndpoint(settings.localEndpoint, DEFAULT_SETTINGS.localEndpoint, '本地服务地址');
  const headers = { 'Content-Type': 'application/json' };
  if (settings.localToken) headers['X-Paper-Library-Token'] = settings.localToken;
  return fetchJson(`${endpoint}/api`, {
    method: 'POST', headers, body: JSON.stringify(payload), credentials: 'omit',
  });
}

async function sendLocalPdf(settings, pdf) {
  const endpoint = normalizeEndpoint(settings.localEndpoint, DEFAULT_SETTINGS.localEndpoint, '本地服务地址');
  const headers = { 'Content-Type': 'application/pdf' };
  if (settings.localToken) headers['X-Paper-Library-Token'] = settings.localToken;
  return fetchJson(`${endpoint}/upload?filename=${encodeURIComponent(pdf.filename)}&deferred=1`, {
    method: 'POST', headers, body: pdf.bytes, credentials: 'omit',
  });
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function waitForTabComplete(tabId, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const tab = await chrome.tabs.get(tabId);
    if (tab.status === 'complete') return tab;
    await sleep(200);
  }
  throw new Error('等待 DSH 页面加载超时，请先在浏览器中打开 DSH Web 并完成登录。');
}

async function ensureDshTab(origin) {
  const tabs = await chrome.tabs.query({ url: `${origin}/*` });
  let tab = tabs.find(item => item.status === 'complete') || tabs[0];
  if (!tab) {
    tab = await chrome.tabs.create({ url: `${origin}/`, active: false });
  }
  if (tab.status !== 'complete') tab = await waitForTabComplete(tab.id);
  return tab;
}

async function currentDshTab(origin) {
  const tabs = await chrome.tabs.query({ url: `${origin}/*` });
  return tabs.find(item => item.status === 'complete') || null;
}

async function executeInDsh(origin, func, args, { allowCreate = true } = {}) {
  const tab = allowCreate ? await ensureDshTab(origin) : await currentDshTab(origin);
  if (!tab) throw Object.assign(new Error('DSH 页面尚未打开。'), { code: 'DSH_TAB_MISSING' });
  let results;
  try {
    results = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', func, args });
  } catch (error) {
    throw new Error(`无法连接 DSH 页面：${errorMessage(error)}。请刷新 DSH 页面后重试。`);
  }
  if (!results?.[0] || results[0].result == null) throw new Error('DSH 页面没有返回操作结果。');
  return results[0].result;
}

async function postClipInPage(origin, payload) {
  const response = await fetch(`${origin}/api/paper-library/api`, {
    method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return { status: response.status, text: await response.text() };
}

async function uploadPdfInPage(origin, filename, base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  const response = await fetch(`${origin}/api/paper-library/upload?filename=${encodeURIComponent(filename)}&deferred=1`, {
    method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/pdf' }, body: bytes,
  });
  return { status: response.status, text: await response.text() };
}

async function sendDshJson(settings, payload) {
  const origin = normalizeEndpoint(settings.dshOrigin, DEFAULT_SETTINGS.dshOrigin, 'DSH 地址');
  const encoded = JSON.stringify(payload);
  if (new TextEncoder().encode(encoded).byteLength > MAX_CLIP_BYTES) throw new Error('剪藏内容超过 12 MiB，请改用选区剪藏或本地服务模式。');
  const result = await executeInDsh(origin, postClipInPage, [origin, payload]);
  return parseApiResponse(result.status, result.text);
}

async function sendDshPdf(settings, pdf) {
  const origin = normalizeEndpoint(settings.dshOrigin, DEFAULT_SETTINGS.dshOrigin, 'DSH 地址');
  if (pdf.bytes.byteLength > MAX_DSH_PDF_BYTES) {
    throw new Error('通过 DSH 页面直传的 PDF 超过 24 MiB。请切换到“本地服务”模式（npm run clip-server）后重试。');
  }
  const base64 = arrayBufferToBase64(pdf.bytes);
  const result = await executeInDsh(origin, uploadPdfInPage, [origin, pdf.filename, base64]);
  return parseApiResponse(result.status, result.text);
}

async function sendClip(settings, payload) {
  return settings.mode === 'local' ? sendLocalJson(settings, payload) : sendDshJson(settings, payload);
}

async function sendPdf(settings, pdf) {
  return settings.mode === 'local' ? sendLocalPdf(settings, pdf) : sendDshPdf(settings, pdf);
}

async function callLibraryApi(settings, payload, { allowCreate = true } = {}) {
  if (settings.mode === 'local') return sendLocalJson(settings, payload);
  const origin = normalizeEndpoint(settings.dshOrigin, DEFAULT_SETTINGS.dshOrigin, 'DSH 地址');
  const result = await executeInDsh(origin, postClipInPage, [origin, payload], { allowCreate });
  return parseApiResponse(result.status, result.text);
}

async function getPendingJobs() {
  try {
    const stored = await chrome.storage.local.get(PENDING_JOBS_KEY);
    const jobs = stored?.[PENDING_JOBS_KEY];
    if (!Array.isArray(jobs)) return [];
    return jobs.filter(item => item && typeof item.id === 'string' && /^iq-[a-f0-9]{24}$/.test(item.id))
      .slice(0, MAX_PENDING_JOBS)
      .map(item => ({ id: item.id, title: String(item.title || 'PDF').slice(0, 300), added_at: Number(item.added_at) || 0 }));
  } catch { return []; }
}

async function savePendingJobs(jobs) {
  await chrome.storage.local.set({ [PENDING_JOBS_KEY]: jobs.slice(0, MAX_PENDING_JOBS) });
}

async function scheduleImportPoll() {
  if (!chrome.alarms?.create) return;
  try { await chrome.alarms.create(IMPORT_POLL_ALARM, { delayInMinutes: 0.5, periodInMinutes: 0.5 }); }
  catch { /* Polling is best-effort; the save notification is already delivered. */ }
}

async function stopImportPoll() {
  if (!chrome.alarms?.clear) return;
  try { await chrome.alarms.clear(IMPORT_POLL_ALARM); } catch { /* Best-effort cleanup. */ }
}

async function restoreImportPoll() {
  if ((await getPendingJobs()).length) await scheduleImportPoll();
  else await stopImportPoll();
}

async function rememberQueuedJob(job) {
  if (!job?.id || !/^iq-[a-f0-9]{24}$/.test(job.id)) return;
  const pending = await getPendingJobs();
  if (!pending.some(item => item.id === job.id)) {
    pending.push({ id: job.id, title: String(job.title || job.filename || 'PDF').slice(0, 300), added_at: Date.now() });
  } else {
    const found = pending.find(item => item.id === job.id);
    if (found && (job.title || job.filename)) found.title = String(job.title || job.filename).slice(0, 300);
  }
  await savePendingJobs(pending);
  await scheduleImportPoll();
}

let pollingJobs = false;
async function pollPendingJobs() {
  if (pollingJobs) return;
  pollingJobs = true;
  try {
    const pending = await getPendingJobs();
    if (!pending.length) { await stopImportPoll(); return; }
    let settings;
    try { settings = await getSettings(); } catch { return; }
    let listing;
    try {
      listing = await callLibraryApi(settings, { action: 'import_queue_list', limit: 50 }, { allowCreate: false });
    } catch {
      const remaining = pending.filter(item => Date.now() - item.added_at < 24 * 60 * 60 * 1000);
      if (remaining.length !== pending.length) await savePendingJobs(remaining);
      if (remaining.length) await scheduleImportPoll();
      else await stopImportPoll();
      return;
    }
    const byId = new Map((listing?.jobs || []).map(job => [job.id, job]));
    const remaining = [];
    for (const item of pending) {
      const job = byId.get(item.id);
      if (!job) {
        if (Date.now() - item.added_at < 24 * 60 * 60 * 1000) remaining.push(item);
        continue;
      }
      const title = job.title || job.filename || item.title;
      if (job.status === 'succeeded') {
        const note = job.warnings?.length ? `（${String(job.warnings[0]).slice(0, 120)}）` : '';
        await notify(job.kind === 'url' ? 'arXiv PDF 导入完成' : 'PDF 解析完成', `${title} 已加入 Paper Library${note}`);
      } else if (job.status === 'failed') {
        const retryHint = job.kind === 'url' ? '可稍后重试或重新剪藏该页面。' : '原始文件已保留，可在扩展中重试。';
        await notify('PDF 解析失败', `${title}：${String(job.error || '解析失败').slice(0, 180)}。${retryHint}`);
      } else remaining.push(item);
    }
    await savePendingJobs(remaining);
    if (remaining.length) await scheduleImportPoll();
    else await stopImportPoll();
  } finally { pollingJobs = false; }
}

async function extractPage(tabId, selectionOnly, fallbackSelection) {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content/extract-core.js', 'content/extract.js'] });
  } catch (error) {
    throw new Error(`无法读取当前页面：${errorMessage(error)}`);
  }
  let response;
  try {
    response = await chrome.tabs.sendMessage(tabId, {
      type: 'paper-library:extract', selectionOnly: Boolean(selectionOnly), selectionText: fallbackSelection || '',
    });
  } catch (error) {
    throw new Error(`无法提取当前页面内容：${errorMessage(error)}`);
  }
  if (!response?.ok) throw new Error(response?.error || '无法提取当前页面内容。');
  return response.clip;
}

async function clipPage(tabId, mode, selectionText) {
  const clip = await extractPage(tabId, mode === 'selection', selectionText);
  return sendClip(await getSettings(), { action: 'web_clip_import', clip });
}

async function clipPdf(url) {
  const pdf = await fetchPdfBytes(url);
  const settings = await getSettings();
  const result = await sendPdf(settings, pdf);
  if (result?.queued && result.job) {
    try { await rememberQueuedJob(result.job); } catch { /* The job is already durable on the server. */ }
  }
  return result;
}

function resultItem(result) {
  return result?.item || result?.items?.[0] || null;
}

function resultTitle(result) {
  const item = resultItem(result);
  if (item?.title) return item.title;
  if (result?.job?.title) return result.job.title;
  if (result?.job?.filename) return result.job.filename;
  if (result?.clip?.title) return result.clip.title;
  return '未命名条目';
}

function followupJob(result) {
  const followup = result?.pdf_followup;
  return followup?.queued && followup.job ? followup.job : null;
}

function clipNotice(result) {
  if (result?.queued) return ['PDF 已保存，后台解析中', resultTitle(result)];
  if (followupJob(result)) return ['网页已剪藏，arXiv PDF 后台导入中', resultTitle(result)];
  return ['已剪藏到 Paper Library', resultTitle(result)];
}

async function runClipping({ tab, mode = 'page', selectionText = '', linkUrl = '' }) {
  const targetUrl = linkUrl || tab?.url || '';
  if (!targetUrl) throw new Error('没有可剪藏的当前页面。');
  const pdfLike = mode === 'pdf' || mode === 'pdf-link' || isPdfUrl(targetUrl);
  if (pdfLike) {
    const result = await clipPdf(targetUrl);
    return { kind: 'pdf', result };
  }
  if (!tab?.id) throw new Error('无法访问当前标签页。');
  const result = await clipPage(tab.id, mode, selectionText);
  if (followupJob(result)) {
    try { await rememberQueuedJob(followupJob(result)); } catch { /* The follow-up is already durable on the server. */ }
  }
  return { kind: 'page', result };
}

async function testConnection(settings) {
  const payload = { action: 'status' };
  if (settings.mode === 'local') return sendLocalJson(settings, payload);
  const origin = normalizeEndpoint(settings.dshOrigin, DEFAULT_SETTINGS.dshOrigin, 'DSH 地址');
  const result = await executeInDsh(origin, postClipInPage, [origin, payload]);
  return parseApiResponse(result.status, result.text);
}

async function openLibrary() {
  const settings = await getSettings();
  if (settings.mode === 'local') {
    const endpoint = normalizeEndpoint(settings.localEndpoint, DEFAULT_SETTINGS.localEndpoint, '本地服务地址');
    await chrome.tabs.create({ url: `${endpoint}/` });
    return;
  }
  const origin = normalizeEndpoint(settings.dshOrigin, DEFAULT_SETTINGS.dshOrigin, 'DSH 地址');
  const tab = await ensureDshTab(origin);
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
}

async function notify(title, message) {
  try {
    await chrome.notifications.create({
      type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon128.png'),
      title: String(title).slice(0, 200), message: String(message).slice(0, 500),
    });
  } catch { /* Notifications are best-effort; the popup reports failures directly. */ }
}

function installMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'pl-clip-page', title: '剪藏当前页面到 Paper Library', contexts: ['page'] });
    chrome.contextMenus.create({ id: 'pl-clip-selection', title: '剪藏选中文本到 Paper Library', contexts: ['selection'] });
    chrome.contextMenus.create({
      id: 'pl-clip-pdf-link', title: '剪藏链接 PDF 到 Paper Library', contexts: ['link'],
      targetUrlPatterns: ['*://*/*.pdf*', '*://*/*.PDF*', '*://*/pdf/*'],
    });
  });
}

chrome.runtime.onInstalled.addListener(async () => {
  const stored = await chrome.storage.local.get('settings');
  if (!stored.settings) await chrome.storage.local.set({ settings: { ...DEFAULT_SETTINGS } });
  installMenus();
  await restoreImportPoll();
});
chrome.runtime.onStartup.addListener(async () => {
  installMenus();
  await restoreImportPoll();
});
if (chrome.alarms?.onAlarm) {
  chrome.alarms.onAlarm.addListener(alarm => {
    if (alarm.name === IMPORT_POLL_ALARM) void pollPendingJobs();
  });
}

chrome.commands.onCommand.addListener(async command => {
  if (command !== 'clip-page') return;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const { result } = await runClipping({ tab, mode: 'page' });
    const [title, message] = clipNotice(result);
    await notify(title, message);
  } catch (error) {
    await notify('Paper Library 剪藏失败', errorMessage(error));
  }
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  try {
    const mode = info.menuItemId === 'pl-clip-selection' ? 'selection' : info.menuItemId === 'pl-clip-pdf-link' ? 'pdf-link' : 'page';
    const { result } = await runClipping({
      tab, mode, selectionText: info.selectionText || '', linkUrl: mode === 'pdf-link' ? info.linkUrl || '' : '',
    });
    const [title, message] = clipNotice(result);
    await notify(title, message);
  } catch (error) {
    await notify('Paper Library 剪藏失败', errorMessage(error));
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    if (message?.type === 'paper-library:settings-get') {
      return { ok: true, settings: await getSettings() };
    }
    if (message?.type === 'paper-library:settings-save') {
      return { ok: true, settings: await saveSettings(message.settings) };
    }
    if (message?.type === 'paper-library:test') {
      const result = await testConnection(await getSettings());
      return { ok: true, result };
    }
    if (message?.type === 'paper-library:clip') {
      const output = await runClipping({
        tab: message.tabId ? await chrome.tabs.get(message.tabId) : null,
        mode: message.mode || 'page', selectionText: message.selectionText || '', linkUrl: message.linkUrl || '',
      });
      if (output.result?.queued || followupJob(output.result)) {
        const [title, body] = clipNotice(output.result);
        await notify(title, body);
      }
      return { ok: true, ...output, title: resultTitle(output.result) };
    }
    if (message?.type === 'paper-library:jobs-list') {
      const settings = await getSettings();
      try {
        return { ok: true, ...await callLibraryApi(settings, { action: 'import_queue_list', limit: message.limit || 10 }, { allowCreate: false }) };
      } catch (error) {
        if (error.code === 'DSH_TAB_MISSING') return { ok: true, jobs: [], pending: 0, failed: 0, succeeded: 0, unavailable: true };
        throw error;
      }
    }
    if (message?.type === 'paper-library:jobs-retry') {
      const settings = await getSettings();
      const output = await callLibraryApi(settings, { action: 'import_queue_retry', id: message.id });
      if (output?.job?.status === 'queued') {
        try { await rememberQueuedJob(output.job); } catch { /* The retried job is already durable on the server. */ }
      }
      return { ok: true, ...output };
    }
    if (message?.type === 'paper-library:jobs-discard') {
      const settings = await getSettings();
      return { ok: true, ...await callLibraryApi(settings, { action: 'import_queue_discard', id: message.id }) };
    }
    if (message?.type === 'paper-library:open-library') {
      await openLibrary();
      return { ok: true };
    }
    return { ok: false, error: '未知的扩展请求。' };
  })().then(sendResponse).catch(error => sendResponse({ ok: false, error: errorMessage(error) }));
  return true;
});
