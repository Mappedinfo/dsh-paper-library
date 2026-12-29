import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { isLocalPdfPath, extractImportedPaper, createPdfHandoffOpener, PdfPreviewHandoffAction } from '../src/client/pdf-handoff.mjs'

test('PDF handoff only targets local .pdf files without a non-local hostId', () => {
  assert.equal(isLocalPdfPath('/home/a/paper.PDF', undefined), true)
  assert.equal(isLocalPdfPath('C:\\papers\\a.pdf', undefined), true)
  assert.equal(isLocalPdfPath('C:\\papers\\a.tex', undefined), false)
  assert.equal(isLocalPdfPath('/a/paper.pdf', 'remote-ssh'), false)
  assert.equal(isLocalPdfPath('', undefined), false)
  assert.equal(isLocalPdfPath(null, undefined), false)
})

test('extractImportedPaper validates ids and dedupes flag', () => {
  const ok = extractImportedPaper({ imported: 0, duplicates: 1, items: [{ id: 'abc-123_X', title: 'Title' }] })
  assert.deepEqual(ok, { paperId: 'abc-123_X', title: 'Title', duplicate: true })
  assert.throws(() => extractImportedPaper({ items: [{ id: '../bad' }] }), /论文标识/)
  assert.throws(() => extractImportedPaper({ items: [] }), /论文标识/)
})

test('createPdfHandoffOpener retries 429, imports explicitly and opens resource tab', async () => {
  const calls = []
  const responses = [
    { status: 429, body: JSON.stringify({ ok: false, error: 'busy' }) },
    { status: 200, body: JSON.stringify({ ok: true, result: { imported: 1, duplicates: 0, items: [{ id: 'p-1', title: 'Synthetic' }] } }) },
  ]
  const opened = [], notices = []
  const opener = createPdfHandoffOpener({
    fetchImpl: async (url, init) => {
      calls.push({ url, body: JSON.parse(init.body) })
      const next = responses.shift()
      return new Response(next.body, { status: next.status })
    },
    openResource: (address, options) => opened.push({ address, options }),
    notify: (text, ok) => notices.push({ text, ok }),
  })
  const out = await opener('C:\\papers\\a.pdf')
  assert.deepEqual(out, { paperId: 'p-1', duplicate: false })
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[0].body, { action: 'import', path: 'C:\\papers\\a.pdf' })
  assert.equal(opened[0].address, 'dsh-resource://paper-library/paper/p-1')
  assert.equal(opened[0].options.kind, 'paper-library-paper')
  assert.equal(opened[0].options.params.title, 'Synthetic')
  assert.equal(notices.length, 1)
})

test('PdfPreviewHandoffAction renders a button for PDFs and nothing for other files', () => {
  const noop = async () => {}
  const labels = { label: '用 Paper Library 打开批注', hint: 'hint' }
  const html = renderToStaticMarkup(createElement(PdfPreviewHandoffAction, { absolutePath: '/a/b.pdf', openPdfPath: noop, labels }))
  assert.match(html, /data-paper-library-pdf-handoff="true"/)
  assert.match(html, /用 Paper Library 打开批注/)
  const other = renderToStaticMarkup(createElement(PdfPreviewHandoffAction, { absolutePath: '/a/b.md', openPdfPath: noop, labels }))
  assert.equal(other, '')
})
