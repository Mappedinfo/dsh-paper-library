<div align="center">

# Paper Library

**Collect papers, annotate PDFs, organize evidence, and write in DeepSeek Harness.**

[![npm version](https://img.shields.io/npm/v/%40mappedinfo%2Fdsh-paper-library?logo=npm&color=235e4f)](https://www.npmjs.com/package/@mappedinfo/dsh-paper-library)
[![npm downloads](https://img.shields.io/npm/dm/%40mappedinfo%2Fdsh-paper-library?logo=npm&color=467bb5)](https://www.npmjs.com/package/@mappedinfo/dsh-paper-library)
[![GitHub release downloads](https://img.shields.io/github/downloads/Mappedinfo/dsh-paper-library/total?logo=github&label=GitHub%20release%20downloads&color=57606a)](https://github.com/Mappedinfo/dsh-paper-library/releases)
[![DSH community plugin](https://img.shields.io/badge/DSH-Community_Plugin-467bb5)](https://github.com/deepseek-ai/deepseek-harness)
[![DSH discussion](https://img.shields.io/badge/DSH-Discussion_%236623-8c6bb1?logo=github)](https://github.com/deepseek-ai/deepseek-harness/discussions/6623)
[![Original code MIT](https://img.shields.io/badge/Original_Code-MIT-b38a52)](https://github.com/Mappedinfo/dsh-paper-library/blob/main/LICENSE)

[简体中文](https://github.com/Mappedinfo/dsh-paper-library/blob/main/README.md) · **English**

[Quick install](#quick-install) · [Quickstart](#quickstart) · [Full guide](https://mappedinfo.github.io/dsh-paper-library/docs/en/guide-en.html) · [Documentation](https://mappedinfo.github.io/dsh-paper-library/docs/en/) · [Browser library](https://mappedinfo.github.io/dsh-paper-library/library/) · [Issues](https://github.com/Mappedinfo/dsh-paper-library/issues)

</div>

> Unofficial DSH community plugin, independently developed and maintained by Mappedinfo. Original code is MIT-licensed; the PDF engine and other dependencies have separate licenses. See [Third-party licenses](https://github.com/Mappedinfo/dsh-paper-library/blob/main/THIRD_PARTY.md).

Paper Library brings paper collection, PDF reading and annotation, knowledge organization, literature boards and LaTeX writing into one workspace. It runs as a [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) plugin or as a standalone local service; papers and annotations stay in your own library.

## Quick install

### From the DSH interface

1. Open **Plugins → Add plugin** in the sidebar. If asked to choose an installation method, select **Install a third-party plugin**.
2. Enter the npm package name `@mappedinfo/dsh-paper-library`, check it and confirm the installation.
3. Follow the prompt to enable the plugin or restart DSH, then open **Paper Library** in the right sidebar.

### From the command line

For a DSH instance started with `dsh web`, make sure `dsh` and `pnpm` are on your PATH:

```sh
dsh plugin --profile web add @mappedinfo/dsh-paper-library
```

Restart `dsh web` afterwards. If you use a custom profile, replace `web` with its name. On first use, Paper Library downloads its Python dependencies as needed; have `uv` or Python 3.11 or later available.

For source installation, standalone serving, Windows notes and the complete toolchain guide, see [Quick install](https://mappedinfo.github.io/dsh-paper-library/docs/en/quick-install-en.html).

### Chrome clipper extension

Open `chrome://extensions` (or `edge://extensions`), enable Developer Mode, choose **Load unpacked** and select the repository's `chrome-extension/` directory. It writes through an already signed-in DSH page by default. See the [extension guide](https://github.com/Mappedinfo/dsh-paper-library/blob/main/chrome-extension/README.md) for connection and privacy details.

## Quickstart

1. Open **Paper Library** in the DSH right sidebar.
2. Drag in a PDF, or paste a paper URL or DOI. Imported PDFs are copied into the managed library; originals are not modified.
3. Click a title to open the PDF, select text and add highlights, underlines, strikeouts, notes, rectangles or freehand strokes.
4. Click **Ask DSH** on an annotation, or place a set of annotations into the paper composer and add your question before sending.

To look up a word, manage phrases, or translate without a paper, open the new **百科/词典** (Dictionary & Encyclopedia) entry under **更多工具** in the DSH right sidebar. It lands on the global dictionary and has 词典, 翻译, 百科, and 记录 tabs; no paper needs to be selected first. Translation separates 翻译, 美化, and 美化 + 翻译; encyclopedia entries can be built by AI from web research or model knowledge as drafts pending review, and existing entries can receive separable AI supplements without replacing the original text; portrait and narrow screens switch to a vertical layout.

You can also clip web pages, selections and PDFs from Chrome into the same library; arXiv pages queue their corresponding PDF automatically. Uploading PDFs appear as placeholder rows while background parsing updates the library list.

For the full reference — import details, annotations, language tools, graphs, boards, LaTeX, Slides and datasets — see the [Full user guide](https://mappedinfo.github.io/dsh-paper-library/docs/en/guide-en.html). For a guided first run, see [Quickstart](https://mappedinfo.github.io/dsh-paper-library/docs/en/quick-start-en.html).

## What you can do

| Task | Start here |
| --- | --- |
| Import, organize, cite and check metadata | [Library and reading](https://mappedinfo.github.io/dsh-paper-library/docs/en/guide-en.html#collect-organize-and-cite) |
| Webpages, reports, datasets and under-review papers | [Type-aware imports](https://mappedinfo.github.io/dsh-paper-library/docs/en/guide-en.html) |
| Native PDF annotations, handwriting and questions | [Read and annotate](https://mappedinfo.github.io/dsh-paper-library/docs/en/guide-en.html#read-and-annotate-the-pdf-itself) · [Annotation styles](https://mappedinfo.github.io/dsh-paper-library/docs/pdf-annotation-variants.html) |
| Paper conversations, companion and vocabulary | [Ask DSH while reading](https://mappedinfo.github.io/dsh-paper-library/docs/en/guide-en.html#ask-dsh-while-reading) · [Language and entries](https://mappedinfo.github.io/dsh-paper-library/docs/en/guide-en.html#language-and-entries) |
| Reading projects, boards and workflows | [Literature boards](https://mappedinfo.github.io/dsh-paper-library/docs/en/guide-en.html#literature-boards) · [Paper workflows](https://mappedinfo.github.io/dsh-paper-library/docs/paper-flow.html) |
| Analysis, evidence graphs and field radar | [Evidence graphs](https://mappedinfo.github.io/dsh-paper-library/docs/en/guide-en.html#evidence-graphs-and-real-citation-relationships) · [Field radar](https://mappedinfo.github.io/dsh-paper-library/docs/field-radar.html) |
| LaTeX writing and Slides | [LaTeX workbench](https://mappedinfo.github.io/dsh-paper-library/docs/en/guide-en.html#latex-workbench) · [Slides workbench](https://mappedinfo.github.io/dsh-paper-library/docs/slides-workbench.html) |
| Datasets, knowledge records and headless analysis | [Datasets and knowledge records](https://mappedinfo.github.io/dsh-paper-library/docs/en/guide-en.html#datasets-and-knowledge-records) · [Headless analysis](https://mappedinfo.github.io/dsh-paper-library/docs/headless-analysis.html) |
| Whole-library backup, restore and migration | [Back up, restore, and migrate a library](https://mappedinfo.github.io/dsh-paper-library/docs/en/library-backup-en.html) |

## Open directly

- [Browser library](https://mappedinfo.github.io/dsh-paper-library/library/): no plugin or local service required; data stays in the current browser's IndexedDB, with PDF reading and LaTeX editing.
- [PDF and Slides demos](https://mappedinfo.github.io/dsh-paper-library/docs/demo/): use the guides themselves as practice material.
- [Documentation](https://mappedinfo.github.io/dsh-paper-library/docs/en/): browse by topic, switch languages or search the text.

## Documentation

- [Quick install](https://mappedinfo.github.io/dsh-paper-library/docs/en/quick-install-en.html) · [Quickstart](https://mappedinfo.github.io/dsh-paper-library/docs/en/quick-start-en.html) · [Full user guide](https://mappedinfo.github.io/dsh-paper-library/docs/en/guide-en.html)
- [Chrome clipper](https://github.com/Mappedinfo/dsh-paper-library/blob/main/chrome-extension/README.md) · [Documentation site guide](https://mappedinfo.github.io/dsh-paper-library/docs/docs-site.html) · [Changelog](https://github.com/Mappedinfo/dsh-paper-library/blob/main/CHANGELOG.md)
- [API](https://mappedinfo.github.io/dsh-paper-library/docs/api.html) · [Headless analysis](https://mappedinfo.github.io/dsh-paper-library/docs/headless-analysis.html) · [Validation records](https://mappedinfo.github.io/dsh-paper-library/docs/validation.html) · [Third-party licenses](https://github.com/Mappedinfo/dsh-paper-library/blob/main/THIRD_PARTY.md)

## Development and validation

Source installation, environment variables, model-network proxies and validation commands are in [Full guide · Installation](https://mappedinfo.github.io/dsh-paper-library/docs/en/guide-en.html#installation). Read [HANDOFF](https://github.com/Mappedinfo/dsh-paper-library/blob/main/HANDOFF.md) before continuing development; historical evidence is in [validation records](https://mappedinfo.github.io/dsh-paper-library/docs/validation.html).

## License

Original project code and documentation are licensed under [MIT](https://github.com/Mappedinfo/dsh-paper-library/blob/main/LICENSE). This does not relicense third-party components. The default installation includes **PyMuPDF/MuPDF under AGPL/commercial terms** and the **AGPL option of citeproc-js**; bundled CSL assets retain their **CC BY-SA** license. The complete dependency stack must not be described as MIT-only. See [THIRD_PARTY.md](https://github.com/Mappedinfo/dsh-paper-library/blob/main/THIRD_PARTY.md) for notices and obligations.
