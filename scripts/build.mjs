import { mkdir } from 'node:fs/promises'
import { build } from 'esbuild'
import { buildSlides } from './build-slides.mjs'
import { buildPaperFlow } from './build-paper-flow.mjs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const packageId = '@mappedinfo/dsh-paper-library'
const local = path => fileURLToPath(new URL(`../${path}`, import.meta.url))
await mkdir(new URL('../lib/', import.meta.url), { recursive: true })
await build({
  entryPoints: [local('src/client/index.mjs')],
  outfile: local('lib/client.js'),
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  external: ['react', 'react-dom'],
  banner: { js: `window.__ModuleLoader__.load({ id: ${JSON.stringify(packageId)}, factory: (require) => { var module = { exports: {} }; var exports = module.exports;` },
  footer: { js: 'return module.exports; } });' },
})
await build({
  entryPoints: [local('src/client/latex-editor.mjs')],
  outfile: local('lib/latex-editor.js'),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  legalComments: 'inline',
})
await build({
  entryPoints: [local('src/client/latex-spelling-entry.mjs')],
  outfile: local('lib/latex-spelling.js'),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  legalComments: 'inline',
  loader: { '.aff': 'text', '.dic': 'text' },
  alias: Object.fromEntries(['aff', 'dic'].map(extension => [`dictionary-en/index.${extension}`, join(dirname(fileURLToPath(import.meta.resolve('dictionary-en'))), `index.${extension}`)])),
})
await build({ entryPoints: [local('src/client/markdown.mjs')], outfile: local('lib/paper-markdown.js'), bundle: true, format: 'iife', platform: 'browser', target: 'es2022', minify: true, legalComments: 'inline' })
await buildSlides()
await buildPaperFlow()
console.log('Built Paper Library client, LaTeX editor and PlainDeck slides, plus the paper flow workbench. Host entry remains native ESM.')
