import { createElement, useState } from 'react'
import { paperTabAddress, paperTabKind } from './paper-tabs.mjs'

export function isLocalPdfPath(absolutePath, hostId) {
  if (hostId) return false
  return typeof absolutePath === 'string' && /\.pdf$/i.test(absolutePath.trim()) && absolutePath.length < 2048
}

export function extractImportedPaper(result) {
  const items = Array.isArray(result?.items) ? result.items : []
  for (const item of items) {
    const id = item?.id || item?.paper_id
    try {
      paperTabAddress(id)
      return { paperId: id, title: typeof item.title === 'string' ? item.title : '', duplicate: Number(result?.duplicates || 0) > 0 && Number(result?.imported || 0) === 0 }
    } catch { /* try next item */ }
  }
  throw new Error('导入结果中没有可打开的论文标识')
}

async function postImport(fetchImpl, path, signal) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await fetchImpl('/api/paper-library/api', {
      method: 'POST', credentials: 'same-origin', signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'import', path }),
    })
    const raw = await response.text()
    if (response.status === 429 && attempt < 3) {
      await new Promise(resolve => setTimeout(resolve, 350 + attempt * 300))
      continue
    }
    let envelope
    try { envelope = JSON.parse(raw) } catch { throw new Error('文献库响应格式无效') }
    if (!response.ok || !envelope.ok) {
      const detail = typeof envelope?.error === 'string' ? envelope.error : envelope?.error?.message
      throw new Error(detail || 'PDF 导入失败')
    }
    return envelope.result
  }
  throw new Error('文献库正忙，请稍后重试')
}

export function createPdfHandoffOpener({ fetchImpl, openResource, notify, t }) {
  const tr = (key, zh) => { const v = typeof t === "function" ? t(key) : undefined; return !v || v === key ? zh : v }
  const doFetch = fetchImpl || ((...args) => window.fetch(...args))
  return async function openPdfPath(absolutePath, signal) {
    const result = await postImport(doFetch, absolutePath, signal)
    const { paperId, title, duplicate } = extractImportedPaper(result)
    openResource(paperTabAddress(paperId), { kind: paperTabKind, ...(title ? { params: { title: String(title).slice(0, 200) } } : {}) })
    notify?.(duplicate ? tr('pdfOpen.openedExisting', '该 PDF 已在文献库中，已打开并批注') : tr('pdfOpen.imported', '已复制到文献库（原文件保持不变）并打开批注'), true)
    return { paperId, duplicate }
  }
}

const handoffButtonStyle = {
  display: 'inline-flex', alignItems: 'center', gap: '6px', maxWidth: '100%',
  padding: '4px 10px', border: '1px solid var(--dsw-alias-border-l1, #d9dde2)', borderRadius: '6px',
  background: 'var(--dsw-alias-bg-base, transparent)', color: 'inherit', font: 'inherit',
  fontSize: '12px', lineHeight: 1.4, cursor: 'pointer', whiteSpace: 'nowrap',
}

export function PdfPreviewHandoffAction({ absolutePath, hostId, openPdfPath, labels, t }) {
  const tr = (key, zh) => { const v = typeof t === 'function' ? t(key) : undefined; return !v || v === key ? zh : v }
  const [busy, setBusy] = useState(false)
  if (!isLocalPdfPath(absolutePath, hostId) || typeof openPdfPath !== 'function') return null
  const label = tr('pdfOpen.label', labels?.label || '用 Paper Library 打开批注')
  const onClick = async () => {
    if (busy) return
    setBusy(true)
    try { await openPdfPath(absolutePath) } catch { /* reported by opener */ } finally { setBusy(false) }
  }
  return createElement('button', {
    type: 'button', 'data-paper-library-pdf-handoff': 'true', style: handoffButtonStyle,
    disabled: busy, title: tr('pdfOpen.hint', labels?.hint || label), onClick,
  }, busy ? tr('pdfOpen.busy', labels?.busy || '正在打开…') : label)
}

export function installPdfPreviewHandoff(ctx, { window } = {}) {
  const t = ctx.locale?.bind ? ctx.locale.bind('paperLibrary') : undefined
  const labels = {
    label: '用 Paper Library 打开批注',
    busy: '正在打开…',
    hint: '若未入库会先复制进文献库（幂等去重、不改原文件），再在论文资源页打开',
  }
  let menus
  try { menus = (typeof ctx.get === 'function' ? ctx.get('contextMenus') : undefined) ?? ctx.contextMenus } catch { menus = ctx.contextMenus }
  const opener = createPdfHandoffOpener({
    fetchImpl: (...args) => (window || globalThis).fetch(...args),
    t,
    openResource: (address, options) => ctx.sidebarRight.openResource(address, options),
    notify: (text, ok) => {
      try { menus?.notify?.(text, ok !== false) } catch { /* notification seat optional */ }
    },
  })
  const injectProps = () => ({ openPdfPath: opener, labels, t })
  ctx.effect(() => ctx.slots.inject('sidebar.right.tab.document.actions', () => ctx.slots.register({
    name: 'sidebar.right.tab.document.actions', id: 'paper-library-pdf-handoff', order: 30, locale: 'paperLibrary',
    inject: injectProps,
  }, PdfPreviewHandoffAction)), 'paper-library: document preview PDF handoff')
  ctx.effect(() => ctx.slots.inject('sidebar.right.tab.document.unpreviewable', () => ctx.slots.register({
    name: 'sidebar.right.tab.document.unpreviewable', id: 'paper-library-pdf-handoff', order: 30, locale: 'paperLibrary',
    inject: injectProps,
  }, PdfPreviewHandoffAction)), 'paper-library: unpreviewable PDF handoff')
}
