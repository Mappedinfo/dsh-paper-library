# Compact literature workbench

## DSH 原生工作台收敛（2026-12-29）

内嵌到 DSH 的 Paper Library 以宿主视觉语言为唯一基准，不再维护独立的绿/米皮肤外壳：

- **配色与主题归属**：`ui_palette` 默认 `system`（跟随 DSH）。主题桥接传递宿主颜色、正文字号、字体之外，还传递 `--dsw-radius-*`、`--dsw-corner-shape` 与 `--ds-font-family-code`。非 `system` 配色的样式声明不再使用 `!important`，宿主桥接写入的内联变量始终优先；移除了 3px 顶栏色条、彩色功能按钮与选中左绿条。隐藏 iframe 收到 `unavailable` 时保留最后已知宿主主题，切回不再退回系统明暗闪白。
- **顶栏与导航层级**：顶栏第一行固定为品牌、当前文献上下文与右侧紧凑操作，不让长论文标题与右侧按钮叠字；右侧工作台入口收进「工作台」菜单。第二行 ribbon 中「库／阅读／本文图谱」为主视图下划线页签，「批注／对话」是侧栏面板开关（柔和背景块、无下划线），即使阅读与批注面板同时打开也不会出现两个主页签下划线。`--workbench-height` 由实际顶栏高度同步，不再靠固定高度估算溢出。
- **侧栏页签与阅读宽度**：侧栏 9 个内容页签使用短显示标签（「文内搜索」显示为「搜索」，完整名称保留在 `aria-label`/`title`），按钮内裁剪不向外溢字；rail 宽度按窗口宽度钳制，窄侧栏（≤820px）下侧栏以覆盖抽屉形式打开，PDF 布局宽度不被压缩。进入 LaTeX 工作台默认关闭共享阅读侧栏，路径字体默认 `mono`（像素字体仍可显式选择）。
- **文献库目录**：保留 `isTable()` 表示「库主页」的语义，新增 `wideTable` 子状态区分紧凑列表（默认）与宽表格（点「展开表格」切换，切换不再意外打开 PDF）。库主页筛选默认折叠为「筛选与管理」，展开根分类收成一行、搜索框全宽，首行文献尽量落在视口前 220px 内；宽表保留行与标签辅助行结构，但压缩辅助行高度并隐藏表内划线分布条。划线阅读轨迹默认关闭，无数据时不再渲染虚线空框。
- **批注卡层级**：保留原 DOM 结构、`:scope >` 关系与事件委托；用 `display:contents` 消除独占一行的 44px 通栏「编辑」按钮，卡片左侧 3px 批注色条代替粗顶条，操作按钮统一为 26px 中性控件并用 `order` 排列主次，删除仅确认态用错误色。点击卡片内任意按钮不再误触 PDF 定位跳转。
- **图标、尺寸与浮层**：补齐 Lucide 图标字典（`maximize-2`、`minimize-2`、`corner-down-left`、`chevron-left/right`、`more-horizontal`），去掉 `⤢`/`⤡` 双图标、`▾` 文本伪元素并统一 chevron 图形；工具条控件统一 28px 高、12px 字号、4px 圆角，输入与普通按钮 8px 圆角，弹窗 12px 圆角并应用宿主 superellipse（胶囊/正圆显式 `round`）。顶层下拉/浮层/模态层使用命名层级 token，浮层阴影与遮罩统一宿主变量。
- **设置归一**：嵌入 DSH 时点插件顶栏「设置」通过宿主公开服务 `settingsNavigation.open({section:'paper-library'})` 直接打开 DSH 原生设置的 Paper Library 区块；该区块补齐自动化、配色与阅读轨迹、自定义资源参数、同步与外部源、全局模型与推理强度、模型网络路由与检测、导出 BibLaTeX、语言模型与提示词以及恢复默认，采用宿主行式列表布局、去掉卡中卡。独立运行（本地服务/顶层页面）仍使用原插件内设置弹窗。
## 桌面布局检查（2026-11-11）

以 1512×982 的桌面视口为基准。先量测文献表、PDF 阅读、批注、资料、设置和领域研究，再修复首屏拥挤与控件裁切。用合成资料复查明暗主题、键盘操作和窄窗侧栏换边，并检查画板、LaTeX 与 Slides 的代表性界面。

| 界面 | 调整及实测 |
| --- | --- |
| 文献表 | 同一视口的横向溢出从 179 px 降为 0，表头与表身文字从 12 px 调到 13 px。 |
| 阅读侧栏 | 「筛选与管理」默认折叠，首篇文献提前约 310 px。切回完整文献表时直接显示筛选和管理操作。 |
| 批注 | 阅读侧栏默认宽度从 235 px 调到 336 px，允许用户拖动。合成批注卡片的 19 px 溢出降为 0。批注工具使用独立的 36 px 行，笔输入和页便笺都可直接点击。 |
| 资料与设置 | 资料面板宽度从 258 px 调到 338 px，示例长标题完整显示。设置宽度从 460 px 调到 620 px，六套配色改为两列，二态选项可用空格键切换。 |
| 领域研究 | 图表工具与按列筛选默认折叠，图表页直接显示图表操作。文献对照表首行从距窗口顶部 1026 px 提前到 819 px。切入领域研究会收起资料面板。 |

运行 `npm run build` 后，可用 `PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node scripts/desktop-ui-browser-fixture.mjs` 重做桌面检查。截图和量测保存在本机 `.local/ui-desktop-audit/`。147 项定向 JavaScript 检查、33 项领域研究浏览器检查和 5 项 LaTeX 浏览器检查通过。

画板拖入文献、关联手写、语言浮窗拖动和窄窗从批注定位 PDF 页码的既有完整脚本在基线及本轮均有未通过步骤。旧的独立 DSH 设置夹具预期的默认值与实际配置文档有差异，桌面夹具另行验证了设置开关的键盘操作。

## Annotation replies and export tools

Accepted 2026-09-15: AI responses to explicitly referenced annotations belong under those annotations. Source-note counts exclude AI responses. Each reply has a collapsed heading, model/date, readable body and its own delete action. A shared response is labelled under every associated note while the PDF retains one body; unresolved historical responses remain accessible in a collapsed “未关联回复” group. Association uses actual DSH turn references and immutable snapshots; no content-based guessing or implicit inheritance from an earlier turn.

“引用与导出” is a tool menu within library and reading modes. It retains the APA, BibLaTeX, PDF and annotation-export controls without becoming a workspace tab. Opening it preserves mode and PDF position. Escape closes it and restores trigger focus; clicking outside also closes it. The [reply browser fixture](validation/annotation-replies-browser.json) verifies 511/681 px light/dark rendering, counts, shared/unlinked responses, fresh-browser recovery, APA and menu behavior. Native automatic completion has its own [DSH receipt](validation/paper-chat-harness.json).

## Shared reading rail and compact cards

Accepted 2026-09-15: the reading rail contains “文献库” and “批注” tabs, using the original library and annotation nodes. The rail can sit on either side; changing its tab preserves search, list scroll, annotation state and PDF position. Ctrl/Cmd + K opens library search. Catalog mode restores the full library controls and returning to reading restores the tab. Narrow/fullscreen close returns space to the PDF. Metadata keeps its quick-edit surface and chat keeps its floating panel.

Cards have a 12 px title capped at two lines, an 11 px author/year row and a shared journal/PDF/citekey row, with 7 × 8 px padding. Full metadata remains inspectable; tags and rankings remain available in table/detail views. DSH theme behavior and host-owned state/side preferences retain their existing contracts.

Acceptance: the [13-flow browser fixture](validation/sidebar-browser.json) checks light/dark layouts, card height below 90 px, stable reading across repeated tab switches, PDF note editing, catalog controls and narrow/fullscreen recovery. The observed synthetic maximum is 84.06 px; 12 switches produce zero PDF scroll offset. This supersedes the earlier separate annotation overlay in the reading workspace.

## DSH appearance and theme ownership

Accepted 2026-09-15: Paper Library should feel like part of DSH while retaining its reading workflow. The interface uses neutral layered surfaces, system sans-serif typography, compact controls, restrained borders and familiar sidebar selection states. Annotation, language, metadata, graph and import surfaces share those tokens. PDF document pixels and the reader's chosen annotation colors retain their original appearance.

The DSH theme service owns the embedded palette and content font size. The visible iframe follows its resolved light/dark mode, CSS palette values and 12–17 px content setting without reloading, changing the current paper or replacing unsaved input. The plugin reads the official theme snapshot and change event; it does not write appearance settings. A standalone page follows `prefers-color-scheme` with a DSH-based fallback palette. No theme preference is stored in browser storage or another plugin record.

Acceptance: verify both modes at 430, 741 and 1400 px; retain usable catalog, sidebars, language, graph and dialogs; check visible keyboard focus, recoverable errors and representative text contrast; preserve reading and drafts across live changes. The 12-check browser receipt uses actual DSH CSS and the real plugin bridge with an isolated theme event source. Authenticated assets on the restarted local host are checked separately. These checks do not establish a full native-settings walkthrough or formal accessibility certification.

## Language learning and host-owned data

Accepted 2026-09-15: a reader can translate a selected passage directly, improve an expression without changing its meaning or evidence strength, and revisit difficult words encountered while reading. The selected paper's DSH model is authoritative. Opening the language panel, reading history, or reviewing vocabulary does not call a model; a translation or polish action does. Results remain AI-generated commentary and retain the source text, known PDF page, paper, model and request identity. Difficult terms must occur in the original selection; AI-suggested meanings start as “待学习”, and only the reader marks mastery.

The language panel floats above the reading surface, with processing, per-paper history and shared vocabulary views. Selection actions offer “直接翻译” and “优化表述”; the top ribbon offers “语言” and “难词本”. A result can be copied or added to the correct paper's existing conversation draft. Preparing that draft does not send it.

Durable content belongs to the host running DSH. UI drafts, references, preferences, reading positions, language history and vocabulary use private files under `$DSH_HOME/paper-library/<library-hash>/state`; standalone mode follows the same home resolution. PDFs/catalogs stay in the configured library, and conversation history stays in native Session persistence. Browser memory holds a bounded working set only. Browser caches, localStorage and sessionStorage are not authoritative stores.

Each disk record uses atomic replacement and version-checked writes. A cross-browser conflict keeps the saved host version and the current unsaved input visible, with an export recovery action. Reads and edits are paginated/bounded; durable records are not evicted after twelve papers. Old browser data is migrated once, verified on disk before removal, with conflicting versions retained as separate local backups. Invalid or oversized legacy data remains explicitly unresolved rather than deleted.

Acceptance: two independent browser contexts recover the same data with browser storage writes disabled; translation and polish use the paper model; source-grounded words accumulate and retain edits/mastery; retries avoid duplicate completed generations; stale async results do not overwrite a different paper or new draft. Existing reading and native-reference flows remain covered by regression checks. This supersedes browser-local draft storage in the preceding reading milestone.

## Current reading workspace revision

Accepted 2026-09-14 from the owner's next nine browser comments; implemented and verified separately from the earlier workbench milestone. Reading is the primary work surface. The library table remains for catalog management and the graph remains for exploring evidence relationships.

- A single import entry belongs to the library context. Dragging PDFs and pasting links continue to work. Scope and sort controls perform real server queries; decorative scope/sort captions are removed.
- A compact contextual ribbon follows reading, annotation, citation/export and catalog actions. The current paper title remains in its first row. Metadata edit is a top-ribbon control.
- PDF pages scroll continuously. Page geometry is inexpensive and bounded to 2,000 pages; at most three page images/text layers are retained, with one page/layout request in flight. Far pages are evicted, scroll positions remain, and failures have local retry controls. No full-document rasterization or resident worker is added.
- Highlighter, underline, strikeout and note modes and annotation color are chosen in the ribbon. PDF-native annotations keep page coordinates and persist with the managed PDF. Existing source files are unchanged.
- Annotation lists use the shared library/annotation rail described above. Metadata retains quick editing; drafts survive closing and switching papers in host-owned storage. Catalog titles open the reader directly (metadata-only records show their no-PDF surface without fetching pages); row action buttons keep edit/select semantics.
- The per-paper DSH conversation is a floating, resizable reading panel, with its existing reference collection, drafts, model routing and native main-conversation bridge. Closing the panel stops its history polling; preparing references never sends them.
- Fullscreen keeps the toolbar available and expands the PDF workspace. Escape or the fullscreen button restores the normal view; a reading-focus fallback is visible if the host denies native fullscreen.
- Tool instructions and loading/errors occupy a compact toolbar status line. The old static paragraph below a page is removed.

Acceptance requires rendered narrow/wide reading checks, free scrolling and bounded residency, all four portable annotation types, left/right sidebars, metadata draft recovery, floating conversation/reference regression checks, fullscreen recovery and preserved catalog/graph flows. Synthetic documents only; no user annotations or provider requests are used in UI tests.

The initial workbench was accepted 2026-09-14 from seven owner browser comments. The target collection is about 2,000 records / 1,000 PDFs, including use in a 741 × 597 pane. Its original contract follows; single-page reading and separate annotation/conversation pages are superseded by the revision above.

## Acceptance contract

1. A compact top toolbar follows the selected paper. Citation copy, export, metadata, attachment and reader controls live there; selection-specific highlighter controls remain beside the selection.
2. APA 7, BibLaTeX and annotated PDF download no longer occupy the detail header.
3. Compact library cards show title, author/year, journal, citekey, PDF and available tags/ranking.
4. Expand the library into a searchable, server-sorted and paginated table. Support manual creation, editing and reversible removal/restoration. Row selection reads metadata only; reading explicitly opens one PDF page.
5. Reduce the paper title and header footprint so the reading surface remains useful in a narrow pane.
6. Display author affiliations, publication/received/accepted dates and sourced JCR year/category/quartile. Missing values remain missing. Public metadata lookup prepares an editable draft; it does not silently overwrite the catalog or manufacture journal rankings. Registration/deposit dates are not receipt dates; arXiv submission is not journal publication.
7. Persist methods, datasets, claims, evidence, concepts, authors and institutions with typed directed relationships, evidence and known page locations. Metadata-derived nodes remain distinguishable from reader assertions. Preserve existing paper/tag links; bound projections and rendering, with explicit truncation.

## Storage and validation

Catalog operations do not parse PDFs. Archive state is separate from paper identity and leaves managed files, annotations and relationships intact. The short-lived worker handles bounded queries; there is no background full-text index or resident graph engine. Metadata edits continue to use existing portable PDF backup/atomic-write behavior.

Synthetic fixtures must cover CRUD/recovery, sort/search/pagination, metadata preservation, graph node/edge operations and persistence, current-paper toolbar routing, page navigation, and narrow/wide overflow. Preserve native conversation reference regression coverage. Actual user library data is excluded from fixtures, screenshots and published receipts. Formal usability, JCR subscription access, WPS roundtrip and real-provider answer quality remain outside these checks.

Official metadata semantics: [Crossref fields](https://github.com/CrossRef/rest-api-doc/blob/master/api_format.md), [JCR glossary](https://journalcitationreports.zendesk.com/hc/en-gb/articles/28351666061457-Glossary), [arXiv API](https://info.arxiv.org/help/api/user-manual.html).
