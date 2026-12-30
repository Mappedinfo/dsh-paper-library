# Paper Library User Guide

> The complete reference. If you are new, start with [Quick install](quick-install-en.md) and [Quickstart](quick-start-en.md).

> Unofficial DSH community plugin, independently developed and maintained by Mappedinfo. Original code is MIT-licensed; the PDF engine and other dependencies have separate licenses. See [Third-party licenses](../THIRD_PARTY.md).

Paper Library brings literature management, PDF annotations, AI conversations, knowledge graphs, boards, LaTeX, and slides into one workspace. It runs as a [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) plugin or as a standalone local service. It is an independent application, not a Zotero extension.

Papers and reading records stay in your chosen library on the machine running DSH. In DSH, the plugin uses the host's model services, sessions, and authentication. Model features send the relevant material to the configured provider; local storage does not mean that AI inference runs offline.

| Your task | What you can do |
| --- | --- |
| Collect and organize | Import PDFs and DOI records, review metadata, copy APA 7 citations, use favorites and hierarchical tags |
| Read and ask | Highlight, underline, draw rectangles or freehand strokes, and keep follow-up questions under the same annotation |
| Browse a paper's structure | Jump through formulas, figures, tables, and algorithms; preview crops and pseudocode flowcharts |
| Build knowledge | Translate passages, improve wording, collect bilingual vocabulary, and explore evidence and citation graphs |
| Write and present | Arrange papers on boards, edit and compile LaTeX, and export editable PowerPoint slides through PlainDeck |


![Paper Library with synthetic reading exercises](images/learning-library.jpg)

## Start with one PDF

> New here? Start with [Quick install](quick-install-en.md), then return here to import and annotate your first PDF.

### Chrome clipper extension

The repository ships a Manifest V3 extension in `chrome-extension/` ([installation and usage](../chrome-extension/README.md)). Load that directory from `chrome://extensions` with Developer Mode enabled. It clips the main article text, Markdown, selections, parsed bibliographic metadata and a cleaned HTML snapshot from any page; clipped text is also registered as a knowledge source. Direct PDF tabs and PDF links are saved to the library inbox first, notify immediately, and are then parsed in a durable background queue; failures keep the original PDF for retry and interrupted jobs resume after a restart. When clipping an arXiv page (or a page declaring `citation_arxiv_id` / `citation_pdf_url`), the saved webpage automatically queues its corresponding PDF through the same public fetch path as `library_import`, and the PDF is merged into the same paper record by arXiv identity; an existing managed PDF is not downloaded again. The library list shows uploading PDFs as animated placeholder cards (or a "PDF importing" state on an existing arXiv record) and refreshes automatically when a Chrome clip, background import, or arXiv follow-up changes the catalog. By default it writes through an already signed-in local DSH page; `npm run clip-server` enables a standalone loopback service with a pairing token instead. Clip files live under the library's `clips/wc-…/` directory and entries keep summaries in `web_clips` metadata.

### Import and annotate a PDF

1. Open Paper Library from DSH and import a PDF, DOI, or public paper URL.
2. Check its title, authors, year, and identifiers. Metadata suggestions remain reviewable; missing information is not invented.
3. Open the PDF and mark a passage. Write a note in the annotation sidebar, or ask DSH directly about the selected text.
4. Add another note or question under the same annotation to continue the discussion. Each note has its own question button.
5. Organize the paper with a reading project, favorite, or tag; take useful evidence to a graph, board, or writing project.

The standalone interface supports local library work. The integrated paper conversation requires DSH. Most detailed guides linked below are currently in Chinese; this page provides the English overview and setup instructions.

### Batch import a local PDF directory

- For a large local folder, call `library_import` with `{"path":"/path/to/pdfs","limit":100,"offset":0}`. The directory must be outside the managed library; it is enumerated recursively, up to 100 PDFs per page and 20,000 candidates per directory.
- The result returns `total_files`, `offset`, `limit`, `next_offset` and `done`. While `next_offset` is not null, pass it as the next `offset` and keep the same `limit` until `done:true`. Starting again at 0 only produces duplicates.
- `library_import` is a write tool. With the default `requireToolApproval:true`, the host approval flow still applies; if the host automatically rejects approval (for example in a never-ask mode), the call fails and must not be reported as imported. An alternative is `paper-library --library <library> < request.json` (or `node src/cli.mjs --library <library> < request.json` from a checkout), using the same request body with `{"action":"import","path":"...","limit":100,"offset":0}`, or an explicit deployment decision to change `requireToolApproval`.
- See the [import operation](api.md) and [paper-library-fetch](../skills/paper-library-fetch/SKILL.md).

### Webpages, reports, datasets and working papers

`import` routes public resources by type instead of treating every URL or PDF as a journal article:

- **News, blogs and announcements.** `{"action":"import","url":"https://example.org/news/story","type":"webpage"}`. Without an explicit type, a public HTML page with no `citation_*` academic metadata and no PDF is also saved as a `webpage`. The server stores a sanitized HTML snapshot, derived Markdown, source URL and web metadata; no PDF is normal, and the same URL deduplicates. Login-only, paywalled or non-HTML sources fail explicitly without bypassing access controls.
- **Reports and white papers.** Pass `"type":"report"` for a report PDF or report page. A report page without a PDF keeps its HTML/Markdown snapshot; missing authors and dates stay absent.
- **Datasets.** A DataCite dataset DOI or a repository page with Schema.org `Dataset` JSON-LD routes to the dataset catalog with its DOI, version, creators, publisher, date and abstract; link it to a paper with `dataset_link_put`. Use explicit release records when a concrete family/release relationship is known.
- **Under-review and working papers.** An OpenReview forum URL (or an explicit `type:'working-paper'`) creates a metadata-only article with `genre:'Preprint'`, `review_status`, `archive:'OpenReview'`, `archive_location`, `source_id`, available `venue`/`venue_id` and `submitted_at`, plus a `publication_versions` source record. Anonymous authors are omitted and unknown venues are not inferred; re-importing the forum after acceptance updates the same record. If the public OpenReview API/page requires a challenge or login, or is unavailable, the source URL is still registered with a transparent placeholder title, caller-supplied status or `unknown`, a warning, and no guessed authors or venue; no verification bypass is attempted. Add a formal version through `update` (`publication_versions`) or associate the formal paper with `library_link`.
- **Type filter.** The catalog table and `resource_list`/`catalog_resource_list` accept `type`: `webpage` (also `news`, `blog`, `website`), `report`, `dataset`, `preprint`, `working-paper`, or an exact CSL type. The catalog toolbar exposes the same filter as **Resource type**.

Entries with a saved webpage/report snapshot but no PDF are marked **网页快照** (webpage snapshot) in the catalog and reader, rather than presented as a missing full text awaiting a PDF. A PDF can still be attached later.

All of these paths work through the CLI without DSH or the Chrome extension; pass `--library` explicitly. Only public HTTP(S) pages and APIs are read: no browser cookies, login/paywall bypass or automatic model analysis of webpages/datasets.

## Collect, organize, and cite

- Import PDFs, public paper URLs, DOI and arXiv links, or metadata in JSON, RIS, and BibTeX. Zotero exports can be imported without turning the plugin into a Zotero extension.
- Search metadata and abstracts, edit records in the catalog, and organize papers into multiple reading projects. Search currently does **not** index the full PDF text.
- Favorite papers and add manual tags such as `#methods/deep-learning/transformers`. A parent tag includes its descendants. Favorites and manual tags are stored separately from imported tags so synchronization does not overwrite them.
- Request metadata suggestions from public sources such as Crossref and arXiv. Review the resulting fields before saving. Unknown authors, dates, affiliations, and identifiers remain unknown.
- Copy APA 7 citations as rich or plain text, export BibLaTeX, and check citation keys and DOI conflicts. APA formatting uses CSL and citeproc, rather than handwritten citation rules.

Optional external sources can expose an existing PDF directory for reading; a managed copy is created when needed for annotation. Live Zotero databases and imported originals are not edited.

## Read and annotate the PDF itself

The reader supports continuous scrolling, single- and double-page layouts, zoom, fullscreen, and adjustable sidebars. Existing PDF citation links can jump to reference entries; **Return to previous position** restores the earlier location, zoom, and layout. Missing internal links are not guessed. Continuous reading retains up to 8 rendered pages in single-page mode (up to 12 in spread mode) plus a bounded in-memory bitmap cache and a bounded host HTTP page cache keyed by the PDF file fingerprint, so scrolling back to pages you just read reuses them instead of re-rendering. Sidebar page thumbnails render in batches of at most 24 small pages per worker pass and cache generated images, so revisiting a thumbnail group does not re-fetch it.

Highlights, underlines, strikeouts, notes, rectangles, and freehand ink are stored as **standard PDF annotations in the managed copy**. They travel with the exported PDF and can be recovered from it without private catalog annotation rows. External annotations are preserved. Writes use a backup and atomic replacement after successful serialization.

Annotation notes are edited and saved in the sidebar. Add **Note / follow-up** to keep note 1, note 2, and their AI replies under the same marked passage. AI replies are labeled separately, show a short expanded preview, and can be copied or quoted in another question. Selecting several annotations sends one combined question; it does not duplicate the answer across every selected annotation.

Rectangle annotations help discuss a detail in an image. Drag and release to save the transparent rectangle, then add a note in the sidebar. A lazy-loaded crop shows the selected PDF region. Linked handwriting keeps ink near the original passage and retains its PDF position.

**Reading display** offers dark PDF rendering and English bionic reading. These affect the display, not the source file or copied text. Dark rendering also changes figure colors; switch it off to inspect the original colors. Bionic reading needs a usable text layer.

![Native PDF annotations on a synthetic reading exercise](images/learning-annotations.jpg)

Handwriting was developed for an Apple Pencil / Sidecar reading workflow, with browser checks primarily in Chrome. Physical Pencil / Sidecar, Safari, and Electron still need device validation. Pressure sensitivity and Pencil double-tap or squeeze controls are not implemented. [Detailed annotation guide (Chinese)](guide.md#pencil-文字标注与关联手写)

## Ask DSH while reading

When an annotation does not provide enough context, DSH can search the current PDF with `library_paper_search` and read relevant pages with `library_paper_read` before answering. The guidance requires checking the paper's own methods separately from background work and citing the physical PDF pages actually read. Existing replies are preserved; ask a follow-up to revisit them.

These read-only tools do not build an index or start full-paper analysis. Search scans at most 20 pages per call; reading returns at most three pages and 4,000 characters per page, with continuation for long pages. The prompt suggests a typical six-call / 24,000-character budget; this is guidance, while per-call limits are enforced. The integration makes retrieval available but does not guarantee a model's interpretation.

For figures, tables, equations, and scanned pages, `library_paper_view` returns a rendered page through native DSH image attachments; its normalized `region` argument can enlarge details. This includes raster images and vector tables. Each image call renders one page, with a default 1,600-pixel long edge (maximum 2,048) and a 2 MiB PNG cap. The prompt suggests at most three images per turn. The current model must declare image input support and the host must provide an attachment store; otherwise the tool reports an explicit error. Rendering excludes user annotation overlays and preserves source page/version metadata without modifying the PDF.

Each paper has its own DSH conversation, shared between the plugin and the DSH main view. You can ask about a marked passage without first writing a question, write a specific question in a note, or select several annotations as material for one request. The separate **Put into main input** action prepares a draft rather than sending it.

Optional live reading assistance queues responses to annotation events. Saving a sidebar note alone does not call a model. Relevant sources are captured before sending so later PDF edits do not silently change an earlier request. The main DSH conversation handles model selection, tool permissions, complete history, and stopping a response.

AI responses remain distinguishable from the reader's own notes. They are reading aids to review against the paper, not verified evidence merely because they have been saved.

## Formulas, figures, tables, and algorithms

The reading sidebar has separate **Formulas**, **Figures**, **Tables**, and **Algorithms** views. Open a view to scan the current PDF in small page batches, search the results, and jump back to the source page.

| View | Extracted material |
| --- | --- |
| Formulas | Formula regions, explicit equation numbers, and nearby definitions copied from the source |
| Figures | Embedded images and captioned vector figures, region previews, and flowchart candidates identified from captions |
| Tables | Detected table regions and cells, including orientation-aware crops for rotated tables |
| Algorithms | Captioned pseudocode and flowcharts built from explicit loops, branches, and return statements |

These extraction paths use the local PDF engine and deterministic rules, without an LLM. A completed scan means the pages were visited, not that every object was recognized correctly. Complex layouts, unnumbered formulas, scanned pages without a text layer, and incomplete pseudocode may need manual inspection. Full-document OCR is not included.

Formula detection excludes recognized bibliography sections and URL/DOI text, resumes at appendix headings, and combines nearby fraction and subscript fragments into crops. The v3 index rebuilds older cached results within the existing page budgets. Extracted text is not corrected LaTeX; inspect the source crop when PDF font mappings are garbled. See the [algorithm and synthetic performance comparison (Chinese)](formula-detection.md).

The index is derived data. Extracting it does not write PDF annotations; explicit region-marking actions do. Normal annotation edits do not invalidate the document's text identity and restart analysis. [Structure-reading API (Chinese)](api.md#pdf-结构阅读目录)

## Evidence graphs and real citation relationships

**Analyze full paper** reads the current paper in page batches using an editable question protocol. Saved judgments retain their source text, known page numbers, and review state. In **Full-text judgments**, browse by question, then judgment, then evidence and relationships. This progressively loads the complete saved result instead of treating a limited overview drawing as the full graph. Failed or unsupported judgments remain inspectable without becoming asserted facts.

Opening the library graph from a paper highlights that paper's nodes and relationships and dims the surrounding context. **Paper citations** shows directed citation relationships between paper nodes. Local reference extraction handles supported numbered and author–year bibliographies without an LLM, retaining the original entry and page. Exact DOI matches can connect to papers already in the library; unmatched references remain explicit reference nodes. Shared authors or tags do not become citation edges, and uncertain or truncated entries are not completed by guessing.

Headless analysis is also available for explicitly configured GLM, Kimi, or DeepSeek backends, with bounded requests and concurrency. It produces reviewable results in the same library. See the [headless guide](headless-analysis.md), [question protocol](reading-questions.md), and [Research Knowledge OS export scope](research-os-compatibility.md).

## Language and entries

**翻译与词典** (the in-reader language and dictionary workspace) combines translation, refinement, writing support, reading history, and bilingual vocabulary. Keep it in a large window or dock it beside the PDF while selecting text. The target control shows the effective translation language, including when it follows a saved preference or automatic detection.

The toolbar separates three actions: **翻译** translates only; **美化** refines wording without translating and keeps the source language; **美化 + 翻译** first refines the source, then translates the refined text and shows both stages. Refinement directions are **grammar**, **conciseness**, **academic wording**, **logical flow**, and **plain-language explanation** (plus the general option). The prompts preserve meaning, numbers, and the strength of the original claims. Translation and vocabulary records retain the source sentence, its translation, and the associated paper. AI definitions remain marked as such and can be edited.

The shared wiki-style browser supports encyclopedia entries, aliases, links between entries, and sorting by date or alphabet. Author background is recorded only when supported or explicitly supplied; it is not inferred from a name.

DSH's right sidebar **更多工具** (More tools) also offers a separate **百科/词典** entry, labelled **Dictionary & Encyclopedia** in English locales. It opens a global workspace without selecting or loading a paper, with top-level **词典**, **翻译**, **百科**, and **记录** views. Dictionary lookup accepts single words and multi-word phrases, supports independent entries with an optional meaning, and offers an AI lookup form for a missing query without inventing a paper source. Standalone translation and writing improvement use the same model and language settings, keep a separate draft and history, and never offer to insert a global result into a paper conversation. In-reader tools remain available with paper provenance and per-paper history.

In the encyclopedia view, **AI 自动构建** (AI build) accepts a topic and offers two explicit sources: **联网检索** uses DSH web research or public scholarly indexes and keeps verifiable references, while **模型知识** uses the host model's general knowledge, performs no network retrieval, and clearly marks the result as unverified. Built entries are saved as **AI 整理 · 待核对** with their generation metadata and references; an existing entry is never overwritten, and a later human edit preserves the AI-draft provenance. Open an existing entry and use **AI 补充与完善** to append an independent AI supplement with either source: the original definition, human edits, existing sources and references stay untouched, each supplement keeps its own references and **待核对** status, can be removed separately, and a word allows up to six supplements. On narrow or portrait-oriented screens, translation input and results and the dictionary/encyclopedia index and article stack vertically; landscape windows keep the two-column layout.

## Boards, datasets, and writing

### Literature boards

Arrange papers, notes, shapes, and relationships on a board, link several papers or reading projects, and return to a PDF from its paper node. Boards support layout tools, undo/redo, a supported Mermaid subset, draw.io interchange, and readable JSON. AI-proposed changes remain proposals until reviewed.

![Synthetic reading, thinking, and writing board](images/learning-board.jpg)

You can try the [standalone board](https://mappedinfo.github.io/dsh-paper-library/board.html) without installing DSH. It does not connect to a paper library or DSH model. Export JSON for a durable copy of your work. [Board and flow-workspace details (Chinese)](guide.md#文献画板)

### Datasets and knowledge records

Register datasets, versions, local files, and citation information; connect a dataset to papers that mention, use, or publish it. Bounded previews of local tabular data help inspect fields and samples. Knowledge notes and relationship drafts retain their source and review status.

### LaTeX workbench

Edit source beside the compiled PDF, inspect compilation errors and version differences, and navigate between PDF and source. Ask DSH about selected source or request an edit proposal; review the proposed replacements before applying them. Revision checks protect against overwriting another window's changes. Compilation requires a local TeX installation and `latexmk`.

![LaTeX source and compiled synthetic document](images/project-latex.jpg)

[LaTeX self-review guide (Chinese)](latex-self-review.md)

### PlainDeck slides

Build slides with text, images, native tables, cards, and themes. Present them and export editable PPTX, HTML, or a project ZIP, or print to PDF. DSH tools can locate and export saved projects.

The PPTX export includes editable objects, entrance animations, and camera-style zoom effects. Playback of a synthetic deck was confirmed in PowerPoint; WPS playback has not been accepted. PlainDeck ZIP projects can be reimported. **PPTX import is not supported.** [Slides workbench guide (Chinese)](slides-workbench.md)

## Settings, resources, and storage

Choose jade/copper, navy/slate, neutral graphite, soft pink, warm apricot, or the DSH theme. Function colors distinguish reading, knowledge, writing, and presentation actions. The interface follows the host's light/dark mode; PDF display has its own controls.

Reading preferences are shared with the Paper Library section of DSH settings and apply without restarting. Local state uses three-way merging for non-conflicting changes. Conflicting edits retain the draft and ask for review rather than silently concatenating or discarding text.

Background work yields to reading and saving. Structure scans wait for idle reading time, save progress by page, and stop scheduling the next batch when their view is no longer active. The Python PDF worker runs on demand. There is no always-on embedding model or automatic preprocessing of every PDF in an existing library.

| Resource preset | Processing memory target | Preview cache | Main pages per batch / minimum interval |
| --- | --- | --- | --- |
| Economy | 256 MiB | 16 MiB | 1 / 2 s |
| Balanced (default) | 512 MiB | 48 MiB | 2 / 1 s |
| Performance | 1024 MiB | 96 MiB | 4 / 0.5 s |

Custom settings also control disk index budgets and free-space reserves. These are workload and cache targets, **not a hard memory cap on all of DSH or the browser**. Budget or disk-space pauses display a reason and retain completed work so you can adjust settings and continue. Deleting a derived index does not delete the PDF or its annotations.

Managed PDFs, credentials, local settings, and private catalogs are not part of this public repository. See [API and configuration](api.md) and [validation scope](validation.md) for implementation details and measurement boundaries.

## Back up, restore, and migrate a library

Copying only `pdfs/` keeps PDFs and single-paper embedded metadata, but loses the catalog database, reference snapshots/request bindings and Paper Library state. Stop DSH and analysis/import jobs before a backup or restore. The official commands are:

```sh
paper-library backup --output /path/to/new-backup [--library /path/to/library] [--state-home /path/to/DSH-home]
paper-library restore --backup /path/to/new-backup --to /path/to/new-library [--state-home /path/to/DSH-home]
```

Backups contain a consistent SQLite snapshot, `pdfs/`, `.paper-library/` and Paper Library state with a checksum manifest. Restore verifies every file, requires an absent or empty target library and state directory, and automatically rebinds state envelopes/revisions, reference snapshots, request keys and snapshot IDs referenced in state. DSH-native conversation files and settings are not included; a different path produces new paper session IDs. Importing a PDF with `paper-library.csl.json` warns that single-paper metadata can move with the PDF, while projects, knowledge, analysis and reading state require a whole-library backup. Details: [Back up, restore, and migrate a library](library-backup.en.md).

## Try the demos

The usage guide itself is a practice document. Import it, annotate it, or open the slide project and export your own version.

| Download | Use |
| --- | --- |
| [PDF guide](demo/guide.pdf) | Eight-page practice manual |
| [Annotated PDF guide](demo/guide-annotated.pdf) | Inspect portable PDF annotations |
| [Editable animated PPTX](demo/slides.pptx) | Ten-slide PowerPoint demo |
| [PlainDeck project ZIP](demo/slides.zip) | Reopen and edit the slide project |
| [Static slide PDF](demo/slides.pdf) | Read the deck without presentation software |

The downloadable guide and slides are currently in Chinese. Screenshots use synthetic documents and generic learning exercises; their UI corresponds to the versions recorded in the [demo notes](demo/README.md) and [screenshot provenance](community/README.md), not necessarily every current control. Handwriting screenshots use scripted pen input, not a physical Pencil trial. They do not establish real-model answer quality.

## Browser library

[Open the web library](https://mappedinfo.github.io/dsh-paper-library/library/) to import a PDF or create a LaTeX manuscript. It shares the local Paper Library catalog, reader and writing workspace styles. Files start in IndexedDB and are restored on reload. Reading, native PDF annotations, source editing and TeX compilation run in the browser. DeepSeek Harness remains the primary platform for the full plugin.

Use the folder button in the top toolbar to copy the browser library into an ordinary folder or open an existing one. After you grant permission, edits go directly into that folder. Desktop Chrome and Edge support this workflow. Browsers without directory write access can import a folder and download a ZIP. Before clearing site data, migrate or export any files you want to keep. Optional excerpt Q&A uses the endpoint, model and key you enter in that tab. [Component and font licenses](https://mappedinfo.github.io/dsh-paper-library/library/licenses.html)

## Installation

To add the published package to an existing DSH installation, use [Quick install](quick-install-en.md). The steps below build and install from source.

Requirements: **Node `^22.19.0 || >=24`**, **Python `>=3.11`**, **uv**, and a locally built DeepSeek Harness checkout for the integrated plugin. LaTeX additionally requires `latexmk` and a TeX engine.

Install current `main` from source:

```sh
git clone https://github.com/mappedinfo/dsh-paper-library.git
cd dsh-paper-library
npm ci --ignore-scripts --legacy-peer-deps
uv sync --locked
npm run build
node scripts/install-harness.mjs --harness /absolute/deepseek-harness --home /absolute/dsh-home --profile web
```

Replace the example paths with your built Harness checkout and target DSH configuration directory. If `--home` is omitted, the installer uses an isolated project profile rather than silently changing global configuration. It links declared Harness runtime dependencies and registers the plugin through the official plugin command. After reinstalling dependencies, rerun the installer to restore local links if needed.

The published package is [@mappedinfo/dsh-paper-library on npm](https://www.npmjs.com/package/@mappedinfo/dsh-paper-library). Check its current version with:

```sh
npm view @mappedinfo/dsh-paper-library version
```

An npm installation does not bundle a Python virtual environment. On its first literature operation, the plugin bootstraps the required Python dependencies using `uv`, or Python 3.11+ and a virtual environment when available. This first setup needs network access. An explicitly configured Python environment must have the required dependencies installed separately.

For the standalone local interface and JSON CLI, after installing dependencies and building:

```sh
npm start -- --library /absolute/library --port 43121
node src/cli.mjs --library /absolute/library < request.json
```

The standalone server listens on `127.0.0.1` by default and rejects cross-origin writes. Integrated use relies on Harness authentication. For request schemas and model configuration, see the [API](api.md) and [headless analysis guide](headless-analysis.md).

Native Windows, macOS, and Linux are maintenance targets for core library operations, PDF annotations, and local state. Windows does not require WSL for these operations; use version 0.2.5 or later. [Windows/Linux regression checks](https://github.com/Mappedinfo/dsh-paper-library/actions/workflows/windows-compatibility.yml) do not establish full desktop UI, Pencil, or Windows TeX support. Windows symlinks may require Developer Mode or suitable privileges; external synced PDFs automatically fall back to a library-side read-only copy when links are unavailable. Before moving a LaTeX project across systems, run `latex_portability` on the source platform for Windows-invalid names/paths, then `latex_portable_copy` to produce a portable copy that preserves title punctuation and rewrites text references. Use `latex_project_update` with `migrate:true` when re-binding an existing project to its moved path so reviews and source history stay available. Filesystem durability and permissions differ between platforms.

## Development and validation

Read [HANDOFF](../HANDOFF.md) before continuing development, and consult the [changelog](../CHANGELOG.md). Tests use synthetic documents and isolated libraries. Keep private PDFs, runtime dependencies, credentials, and generated library data out of Git.

Core validation commands:

```sh
node scripts/validate.mjs
npm run test:harness
```

Optional synthetic capacity checks:

```sh
uv run python scripts/benchmark.py --output artifacts/capacity-new
node --expose-gc scripts/benchmark-node.mjs artifacts/capacity-new/library artifacts/capacity-new/node-report.json
```

Every public document in this repository is also published as a static site at
[https://mappedinfo.github.io/dsh-paper-library/docs/](https://mappedinfo.github.io/dsh-paper-library/docs/).
Open the [English documentation](https://mappedinfo.github.io/dsh-paper-library/docs/en/) for the quickstart, installation guide and topic index. Press `/` to search document text and section headings. The header switches the interface language and selects a light, dark or system theme. Articles identify the language of the original and link to a translated edition when available.

Build the site with `npm run build:docs`. See the [documentation site guide](docs-site.md) for checks and deployment.

See [validation records](validation.md) for what was tested. A passing synthetic test does not establish recognition quality on scanned papers or every real-world layout, and process-level measurements do not measure total browser-plus-host memory.

## License

Original project code and documentation are licensed under [MIT](../LICENSE). This does not relicense third-party components. The default installation includes **PyMuPDF/MuPDF under AGPL/commercial terms** and the **AGPL option of citeproc-js**; bundled CSL assets retain their **CC BY-SA** license. The complete dependency stack must not be described as MIT-only. See [THIRD_PARTY.md](../THIRD_PARTY.md) for notices and obligations.

See [validation records](validation.md) for the full verification scope and receipts.
