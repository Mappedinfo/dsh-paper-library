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
  return fetchJson(`${endpoint}/upload?filename=${encodeURIComponent(pdf.filename)}`, {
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

async function executeInDsh(origin, func, args) {
  const tab = await ensureDshTab(origin);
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
  const response = await fetch(`${origin}/api/paper-library/upload?filename=${encodeURIComponent(filename)}`, {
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
  return sendPdf(await getSettings(), pdf);
}

function resultItem(result) {
  return result?.item || result?.items?.[0] || null;
}

function resultTitle(result) {
  const item = resultItem(result);
  if (item?.title) return item.title;
  if (result?.clip?.title) return result.clip.title;
  return '未命名条目';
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
      type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon128.png'), title, message,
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
});
chrome.runtime.onStartup.addListener(installMenus);

chrome.commands.onCommand.addListener(async command => {
  if (command !== 'clip-page') return;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const { result } = await runClipping({ tab, mode: 'page' });
    await notify('已剪藏到 Paper Library', resultTitle(result));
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
    await notify('已剪藏到 Paper Library', resultTitle(result));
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
      return { ok: true, ...output, title: resultTitle(output.result) };
    }
    if (message?.type === 'paper-library:open-library') {
      await openLibrary();
      return { ok: true };
    }
    return { ok: false, error: '未知的扩展请求。' };
  })().then(sendResponse).catch(error => sendResponse({ ok: false, error: errorMessage(error) }));
  return true;
});
