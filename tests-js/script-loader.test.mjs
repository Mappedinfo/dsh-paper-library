import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Script } from 'node:vm'

function loadLoader() {
  const appended = []
  const manifestEl = { querySelectorAll: () => [] }
  const document = {
    getElementById: id => id === 'paper-script-manifest' ? { content: manifestEl } : null,
    createDocumentFragment: () => ({ nodes: [], appendChild(n) { this.nodes.push(n) } }),
    createElement: () => ({ set src(v) { this._src = v } , get src() { return this._src } }),
    head: { appendChild(frag) { appended.push(...frag.nodes.map(n => ({ src: n.src, async: n.async }))) } },
  }
  const window = {}
  new Script(readFileSync(new URL('../web/script-loader.js', import.meta.url), 'utf8')).runInNewContext({
    window, document, location: { search: '' }, URLSearchParams,
  })
  return { api: window.PaperScriptLoader, appended }
}

test('script loader keeps global scripts on all views and skips LaTeX-only modules on board and language views', () => {
  const { api, appended } = loadLoader()
  const entries = [
    { name: './board.js', views: null },
    { name: './latex-editor.js', views: 'library latex' },
    { name: './latex-workspace.js', views: 'library latex' },
    { name: './app.js', views: null },
  ]
  assert.deepEqual(Array.from(api.selectScriptNames(entries, 'library')), ['./board.js', './latex-editor.js', './latex-workspace.js', './app.js'])
  assert.deepEqual(Array.from(api.selectScriptNames(entries, 'latex')), ['./board.js', './latex-editor.js', './latex-workspace.js', './app.js'])
  assert.deepEqual(Array.from(api.selectScriptNames(entries, 'board')), ['./board.js', './app.js'])
  assert.deepEqual(Array.from(api.selectScriptNames(entries, 'language')), ['./board.js', './app.js'])
  // Manifest template retains every static script tag for validator while loader injects ordered async=false scripts.
  const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8')
  const tags = [...html.matchAll(/<script src="\.\/([\w.-]+\.js)"/g)].map(m => m[1])
  assert.ok(tags.length >= 62, 'manifest retains all scripts plus external loader')
  assert.ok(html.includes('id="paper-script-manifest"'))
})
