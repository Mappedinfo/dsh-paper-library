const $ = id => document.getElementById(id);
let activeTab = null;
let settings = null;
let busy = false;
let jobsTimer = null;

function isLoopbackPdf(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'chrome-extension:' && parsed.pathname.includes('index.html') && parsed.searchParams.has('file')) return true;
    return /\.pdf$/i.test(parsed.pathname) || /(?:^|\/)pdf(?:\/|$)/i.test(parsed.pathname) || /[?&](?:format|type|output)=pdf(?:&|$)/i.test(parsed.search);
  } catch { return false; }
}

function isReadable(url) {
  return /^https?:/i.test(url) || url.startsWith('chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/');
}

async function send(message) {
  let response;
  try { response = await chrome.runtime.sendMessage(message); }
  catch (error) { throw new Error(`扩展后台不可用：${error.message || error}`); }
  if (!response) throw new Error('扩展后台没有返回结果。');
  if (!response.ok) throw new Error(response.error || '操作失败');
  return response;
}

function setStatus(text, kind = '') {
  const element = $('status');
  element.className = `status ${kind}`.trim();
  element.textContent = text;
}

function setBusy(value) {
  busy = value;
  const pdf = isLoopbackPdf(activeTab?.url || '');
  const readable = isReadable(activeTab?.url || '');
  $('clip-page').disabled = value || !readable;
  $('clip-selection').disabled = value || !readable || pdf;
  $('save-settings').disabled = value;
  $('test-connection').disabled = value;
}

function renderPage() {
  const url = activeTab?.url || '';
  const pdf = isLoopbackPdf(url);
  const readable = isReadable(url);
  let host = '';
  try { host = new URL(url).hostname; } catch { host = url ? url.split(':')[0] : ''; }
  $('page-title').textContent = activeTab?.title || (readable ? '未命名页面' : '无法读取此页面');
  $('page-url').textContent = url || '没有可用的标签页地址';
  $('page-host').textContent = host || '当前标签页';
  $('mode-badge').textContent = settings?.mode === 'local' ? '本地' : 'DSH';
  $('clip-page').textContent = pdf ? '导入 PDF 到文献库' : '剪藏整页';
  $('clip-selection').hidden = pdf;
  $('clip-selection').style.display = pdf ? 'none' : '';
  document.querySelector('.actions')?.classList.toggle('pdf-mode', pdf);
  $('clip-hint').textContent = pdf
    ? 'PDF 会先保存到资料库收件箱并立即提醒，再在后台解析题录；不会修改原文件。'
    : !readable
      ? '当前页面不是网页或 PDF，请切换到普通网页后重试。'
      : '整页会保存主要正文、Markdown、元数据与清理后的 HTML 快照；选区模式只保存你选中的文字。';
  setBusy(busy);
}

function renderSettings() {
  if (!settings) return;
  $('mode-select').value = settings.mode;
  $('dsh-origin').value = settings.dshOrigin;
  $('local-endpoint').value = settings.localEndpoint;
  $('local-token').value = settings.localToken;
  const local = settings.mode === 'local';
  $('dsh-fields').hidden = local;
  $('local-fields').hidden = !local;
  $('mode-badge').textContent = local ? '本地' : 'DSH';
}

function settingsFromForm() {
  return {
    mode: $('mode-select').value,
    dshOrigin: $('dsh-origin').value.trim(),
    localEndpoint: $('local-endpoint').value.trim(),
    localToken: $('local-token').value.trim(),
  };
}

async function saveSettings(showMessage = true) {
  const response = await send({ type: 'paper-library:settings-save', settings: settingsFromForm() });
  settings = response.settings;
  renderSettings();
  renderPage();
  if (showMessage) $('settings-status').textContent = '连接设置已保存。';
}

async function clip(mode) {
  if (busy || !activeTab?.id) return;
  if (!isReadable(activeTab.url || '')) { setStatus('当前页面不是可剪藏的网页或 PDF。', 'error'); return; }
  setBusy(true);
  $('result').hidden = true;
  setStatus(mode === 'selection' ? '正在提取选中文本…' : mode === 'pdf' ? '正在读取并保存 PDF…' : '正在提取正文与元数据…', 'busy');
  try {
    const response = await send({ type: 'paper-library:clip', tabId: activeTab.id, mode });
    showResult(response);
    const followup = response.result?.pdf_followup;
    setStatus(
      response.result?.queued ? 'PDF 已保存，后台解析中'
        : followup?.queued && followup.job ? '网页已剪藏，arXiv PDF 后台导入中'
          : '剪藏完成',
      'success',
    );
    void refreshJobs();
  } catch (error) {
    setStatus(error.message || String(error), 'error');
  } finally {
    setBusy(false);
  }
}

function showResult(response) {
  const result = response.result || {};
  const item = result.item || result.items?.[0] || null;
  const job = result.job || null;
  const followup = result.pdf_followup;
  const followupActive = Boolean(followup?.queued && followup.job);
  $('result-title').textContent = item?.title || job?.title || job?.filename || result?.clip?.title || response.title || '未命名条目';
  if (result.queued && job) {
    $('result-kicker').textContent = 'PDF 已保存，后台解析中';
    $('result-detail').textContent = '原始文件已安全保存到资料库收件箱；题录与全文解析会在后台继续，可以关闭此窗口。';
    $('result-warnings').hidden = true;
    $('result-warnings').textContent = '';
  } else if (response.kind === 'pdf') {
    $('result-kicker').textContent = 'PDF 已导入 Paper Library';
    $('result-detail').textContent = 'PDF 已复制到资料库并自动解析题录。';
    const warnings = Array.isArray(result.warnings) ? result.warnings : [];
    $('result-warnings').hidden = !warnings.length;
    $('result-warnings').textContent = warnings.join('；');
  } else {
    $('result-kicker').textContent = '网页已剪藏到 Paper Library';
    const clip = result.clip || {};
    const chars = clip.text_characters || 0;
    const detail = `已保存正文（${chars.toLocaleString()} 字符）、元数据${clip.files?.html ? '与 HTML 快照' : ''}${result.source_id ? '，并登记为知识来源' : ''}。`;
    $('result-detail').textContent = followupActive
      ? `${detail} 已自动开始导入对应 arXiv PDF，可在「后台解析」查看进度。`
      : detail;
    const warnings = Array.isArray(result.warnings) ? result.warnings : [];
    $('result-warnings').hidden = !warnings.length;
    $('result-warnings').textContent = warnings.join('；');
  }
  $('result').hidden = false;
}

function jobStatusLabel(status) {
  return status === 'processing' ? '解析中' : status === 'queued' ? '已保存，等待解析' : status === 'failed' ? '解析失败' : '已完成';
}

function renderJobs(jobs) {
  const panel = $('jobs-panel');
  const list = $('jobs-list');
  if (!jobs.length) {
    panel.hidden = true;
    list.replaceChildren();
    return;
  }
  panel.hidden = false;
  const entries = jobs.slice(0, 5).map(job => {
    const entry = document.createElement('li');
    entry.className = 'job';
    const top = document.createElement('div');
    top.className = 'job-top';
    const title = document.createElement('span');
    title.className = 'job-title';
    title.textContent = job.title || job.filename || 'PDF';
    const status = document.createElement('span');
    status.className = `job-status ${job.status}`;
    status.textContent = jobStatusLabel(job.status);
    top.append(title, status);
    entry.append(top);
    if (job.status === 'failed') {
      const error = document.createElement('p');
      error.className = 'job-error';
      error.textContent = job.error || (job.kind === 'url' ? '导入失败。请稍后重试。' : '解析失败。原始文件仍保存在资料库中。');
      entry.append(error);
      const actions = document.createElement('div');
      actions.className = 'job-actions';
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'link-button';
      retry.dataset.retry = job.id;
      retry.textContent = job.kind === 'url' ? '重新导入' : '重试解析';
      actions.append(retry);
      entry.append(actions);
    } else {
      const detail = document.createElement('p');
      detail.className = 'job-detail';
      if (job.status === 'processing') detail.textContent = job.kind === 'url' ? '正在按公开路径获取并解析 arXiv PDF…' : '正在解析题录与全文…';
      else if (job.status === 'queued') detail.textContent = job.kind === 'url' ? '已加入 arXiv PDF 后台导入队列…' : '原始文件已保存，等待后台解析…';
      else if (job.status === 'succeeded') {
        const warning = job.warnings?.[0] ? ` ${String(job.warnings[0]).slice(0, 160)}` : '';
        detail.textContent = `${job.duplicates ? '已在文献库中，已复用现有条目。' : '已加入文献库。'}${warning}`;
      }
      entry.append(detail);
    }
    return entry;
  });
  list.replaceChildren(...entries);
}

function scheduleJobsRefresh() {
  if (jobsTimer) return;
  jobsTimer = setTimeout(async () => {
    jobsTimer = null;
    await refreshJobs();
  }, 3000);
}

async function refreshJobs() {
  try {
    const response = await send({ type: 'paper-library:jobs-list', limit: 5 });
    const jobs = Array.isArray(response.jobs) ? response.jobs : [];
    renderJobs(jobs);
    if (jobs.some(job => job.status === 'queued' || job.status === 'processing')) scheduleJobsRefresh();
    else if (jobsTimer) { clearTimeout(jobsTimer); jobsTimer = null; }
  } catch {
    // The list is an auxiliary status view; keep the clip result visible.
  }
}

async function init() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    activeTab = tab || null;
    const response = await send({ type: 'paper-library:settings-get' });
    settings = response.settings;
    renderSettings();
    renderPage();
    $('footer-version').textContent = `v${chrome.runtime.getManifest().version}`;
    void refreshJobs();
  } catch (error) {
    setStatus(`初始化失败：${error.message || error}`, 'error');
  }
}

$('clip-page').addEventListener('click', () => clip(isLoopbackPdf(activeTab?.url || '') ? 'pdf' : 'page'));
$('clip-selection').addEventListener('click', () => clip('selection'));
$('settings-toggle').addEventListener('click', () => {
  const panel = $('settings-panel');
  const open = panel.hidden;
  panel.hidden = !open;
  $('settings-toggle').setAttribute('aria-expanded', String(open));
});
$('mode-select').addEventListener('change', () => {
  const local = $('mode-select').value === 'local';
  $('dsh-fields').hidden = local;
  $('local-fields').hidden = !local;
});
$('save-settings').addEventListener('click', async () => {
  $('settings-status').textContent = '正在保存…';
  try { await saveSettings(true); }
  catch (error) { $('settings-status').textContent = error.message || String(error); }
});
$('test-connection').addEventListener('click', async () => {
  $('settings-status').textContent = '正在测试连接…';
  try {
    await saveSettings(false);
    const response = await send({ type: 'paper-library:test' });
    const library = response.result?.library ? `，资料库：${response.result.library}` : '';
    $('settings-status').textContent = `连接成功${library}`;
  } catch (error) { $('settings-status').textContent = `连接失败：${error.message || error}`; }
});
$('open-library').addEventListener('click', async () => {
  try { await send({ type: 'paper-library:open-library' }); window.close(); }
  catch (error) { setStatus(error.message || String(error), 'error'); }
});
$('jobs-refresh').addEventListener('click', () => { void refreshJobs(); });
$('jobs-list').addEventListener('click', async event => {
  const button = event.target.closest?.('button[data-retry]');
  if (!button) return;
  button.disabled = true;
  setStatus('正在重新加入解析队列…', 'busy');
  try {
    await send({ type: 'paper-library:jobs-retry', id: button.dataset.retry });
    setStatus('已重新加入后台解析队列', 'success');
    await refreshJobs();
  } catch (error) {
    setStatus(error.message || String(error), 'error');
    void refreshJobs();
  }
});

void init();
