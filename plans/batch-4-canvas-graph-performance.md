# 批次 4 实施计划：画板/图谱/雷达联动降噪、按视图拆包与原生 React 外壳演进

状态：待实施（前置：批次 1–3 的核心状态契约稳定）
依据：`plans/research/02-latex-canvas-keyboard-ux.md` §4–§8、`03-dsh-native-and-plugins.md`、`04-repo-audit-and-quantitative.md`

## 1. 画板（5.7）

1. **工具栏收敛与可自定义 `⋯`**
   - 画板顶栏约 20 个按钮收敛为：底部悬浮情境工具 dock（主工具：`选择 V`、`卡片 N`、`文字 T`、`连线 C`、`思维导图 M`、`分组 G` + 颜色胶囊）+ 顶部精简标题/撤销/保存状态 + `⋯` 菜单（容纳其余全部按钮）。
   - 学 VS Code：`⋯` 菜单内「自定义工具栏」子菜单可勾选把某项固定回工具栏或从工具栏隐藏（持久化在画板本地偏好 `preferences` 的独立 key，如 `board:pinned-tools`），**隐藏只改显隐，绝不移除命令与功能**。
   - 所有单字母工具键经过 `isEditingText`（textarea/input/contenteditable/`.cm-editor`）与 `!event.metaKey && !event.ctrlKey && !event.altKey && !event.isComposing` 严格守卫；两段 `Esc`（退编辑选节点 → 取消选中）。
2. **摆放实例与库对象分离（安全删除 + Undo）**
   - 梳理现有画板节点模型：论文卡、摘录卡、Markdown 笔记节点与库中真实对象的关系（只读引用 vs 内嵌节点）。确认现状后执行：
     - `Delete`/`Backspace` 在画板作用域只移除卡片在当前画板的摆放（对引用型节点只删引用/摆放实例，绝不删库里的论文或来源笔记）；完成后用父页桥或本地非模态 Undo 条提供「撤销」（6–8 秒 + `Ctrl+Z` 画板级撤销栈优先），替代确认 modal。
     - 真正删除库内笔记/画板文件或移入回收站只走显式菜单项 `移入回收站`（配 `<RiskConfirmation>` 或撤销宽限期），快捷键 `Ctrl+Delete` 只在用户确认语义清晰时使用（默认给显式菜单项，避免误触）。
   - 思维导图自动布局（tidyTree/导图整理）只作用于思维导图模式/分支子树，绝不动手动摆放的普通证据卡与便签（加边界测试）。
3. **画板导航与语义缩放**
   - `Ctrl+P`（画板内作用域、不劫持 DSH 主界面快捷键——通过宿主 `ctx.shortcuts` 自定义 `paperLibrary.boardSearch` 或画板内显式按钮+非冲突键）打开画板内对象搜索框，输入题名/标签回车**飞相机定位**并高亮该节点。
   - `Shift+1` 适应全图、`Shift+2` 适应选中对象；`Space`+drag 或中/右拖平移、`Ctrl/⌘+wheel` 以指针为中心缩放；支持缩放到 5–10%。
   - 语义缩放：缩放 <30% 时 CSS class 隐藏节点正文与标签列表，只保留标题、类型色条与文献年份（提升 200 卡大板可读性与渲染性能）。
   - 双击空白处新建便签卡；选中节点时上下文浮动条放颜色、对齐/分布（对齐、横向/纵向排列、网格）、成组 `Ctrl/⌘+G`、设为 Frame 加入幻灯片序列（与 Slides 联动）及 `⋯`。
4. **文档 ↔ 画板联动方向 4 档开关（MarginNote 4）**
   - 画板与 PDF/阅读器并排（或共享阅读上下文）时显示 4 档小选择器：`关` / `文档→板` / `板→文档` / `双向`（默认 `关` 或保持现有默认单值以兼容用户习惯——先记录现状默认，避免悄悄改变老用户预期）。
   - 分别控制「点击文档批注是否在画板上高亮对应摘录卡」和「点击画板卡是否滚动 PDF 跳页」，关掉相应方向就不抢相机/滚动位置。
5. **卡片与摘录增强（Heptabase + Muse）**
   - 画板上的文献卡显示紧凑属性胶囊（年份、阅读状态色、最多 2 个标签，可一键隐藏标签层）。
   - 拖入画板或在 `添加` 对话框中显式区分「移动到此画板 / 添加到此画板（保留在原画板）」（对应 Heptabase Enter vs `Ctrl+Enter`）。
   - 摘录卡保留 `paperId + page + bbox/selector + quote + color`，右下角来源虫洞按钮实现「按住预览原 PDF 区域、松开回到画板」（与批次 3 预览组件共用）。

## 2. 图谱 / 领域星图 / 雷达（5.7，收口到统一交互规范而非强行删掉现有 5 套实现）

- 不为了减代码文件数而砍掉已有图谱功能视图；统一它们的**交互规范与默认参数**（共享图控制条组件 `web/graph-toolbar.js` 或统一配置对象）：
  1. **默认局部图**：从论文详情打开图谱时默认以当前论文为中心、`depth = 1`（滑块 1/2/3 跳可切）；「全局图谱」按钮显式标注「全局图谱（节点密集）」再切。
  2. **默认隐藏未入库外部引用**：引用图中不在资料库里的参考文献节点默认显示为开关关闭（提供「显示库外引用」开关；开启后以空心虚线幽灵节点呈现），避免 500 节点毛球爆炸。孤儿节点、边类型（引用/共被引/支持反对/手动连线）各有独立开关与颜色/形状。
  3. **选中不抖动、不强滚 PDF**：单击节点只选中并在右侧/浮动 Side Peek 检查卡更新（摘要、标签、阅读状态、「打开 PDF」「加到画板」），不重跑力导向布局、不滚动 PDF；双击或 `Enter` 打开 PDF。悬停高亮 1 跳邻居、非邻居透明度降到 0.15（不重算位置）。
  4. **箭头默认隐藏**：只在悬停节点或选中边时显示方向箭头（边可加渐变方向色）；标签淡入阈值滑块 + 只给高中心度/选中/悬停邻居默认标签。
  5. **`图 | 表` 切换**：提供表格视图（节点标题、年份、关系数、是否已入库可排序筛选），适合精确查找与批量操作。
  6. **参数可调**：折叠「力学参数」面板（斥力、连线长度、引力 + 重新加热 / 冻结布局按钮）和「按出版年份时间轴」播放滑块（利用现有年份元数据）。

## 3. 性能：按视图动态拆包，消灭 61 脚本全量加载（5.8）

1. **现状目标**：`web/index.html` 目前对 6 类 tab 全部加载 61 个 `<script defer>` 与 22 个 CSS；`latex-workspace.js`（3270 行）、`app.js`（3112 行）、`board.js`（2462 行）、`pdf-reader.js`（1799 行）占 JS 总行数 45.7%。
2. **安全拆包原则（不改变脚本全局命名空间契约）**
   - 仓库很多脚本用 `window.PaperXxx = ...` 全局注册且依赖加载顺序与 `defer` 执行顺序。拆包**不能**把依赖顺序打乱：
     - 先绘制依赖关系图：把脚本分成「所有表面共享核心」（`theme.js`、icons、persistence/api、local-state、reader core、`app.js` 等，需核实 `app.js` 是否在纯画板/纯词典模式有硬依赖——在入口加最小 boot loader 而不是裸删 `<script>`）与「按 `?view=` 按需加载的特性模块」。
     - 编写一个极小的同步阻塞加载器（在 `<head>` 内联或 `web/boot.js` 同步 `document.write` 或按顺序动态 `script` 加载并 `await` 每个 script onload 后再启动 `app.js`）：根据 URL `?view=board|latex|language` 或主库/阅读模式列出有序 URL 数组，**严格串行加载**（保持与原 `defer` 一致的执行顺序与依赖拓扑），CSS 同理按视图注入 `<link rel=stylesheet>`。
   - 第一阶段保守拆法：先把**明确独立且无反向依赖**的大模块按视图拆开——例如纯画板 `?view=board` 不加载 `latex-workspace.js`、纯 LaTeX `?view=latex` 不加载画板编辑器（保留 `board-flow`/`paper-flow` 联动所需的明确依赖项），纯语言 `?view=language` 只加载语言与公共 UI。每次拆一批就跑完整冒烟，确认「放入对话」「问 DSH」、`board` 跨视图打开等功能不丢。
   - 检查 `web/` 里其它页面（`slides.html`、Pages `site/library` 构建脚本 `scripts/build-site.mjs` 复制列表）对 `web/index.html` 的引用，拆包后 Pages 静态版同步工作（`npm run build:site` + `tests-js/browser-library.test.mjs`）。

## 4. 原生 React 外壳中期演进（P3 渐进项，不强推一次性重写）

1. 参照 `Vncntvx/dsh-zotero` 与 `dsh-cost-meter`：
   - 非画布外壳（文献库列表、检查器、批量任务条、AI 外壳控件）可逐步在 `src/client` 以原生 React slot + `ui-primitives`（`Button`/`Tag`/`SegmentedTabs`/`Input`/`Modal`/`Toast` 全部 external 到宿主 baseline）重写，保持主题 token 与宿主同步。
   - 重画布/重引擎组件继续放在隔离 bundle 或 iframe 内通过有界消息桥通信：PDF.js 渲染与批注 canvas、手写 ink、画板 canvas、CodeMirror LaTeX 编辑器、Mermaid/draw.io。
   - `sidebar.panellist + main` 全宽工作台面板（若后续用户需要左侧全局入口）：作为可选新增 tab/面板（例如「研究画板与星图总览」），不删除既有右侧栏入口。
2. 每迁移一个外壳就保持其 DOM 测试/浏览器 fixture 与宿主快捷键/菜单集成同步更新。

## 5. 验收标准

- 画板：`Delete` 从画板移除卡片后原论文与库内笔记仍在、Undo 可恢复；开启/关闭「板→文档」联动后点击卡片不抢 PDF 位置符合档位；单字母工具在编辑节点时不触发切工具（批次 1 已防，回归覆盖）；`Ctrl+P` 画板搜索定位相机。
- 图谱：默认局部 depth=1、库外引用默认隐藏可一键开启、单击节点 PDF 滚动位置不变、双击才开 PDF；`图|表` 数据一致。
- 拆包：6 类 iframe 表面各自加载脚本数与传输字节显著下降（记录前后网络资源清单对比）；画板、LaTeX、语言全局页、库阅读、Slides 各自浏览器 fixture 与 Pages 测试通过。

## 6. 实施收尾记录（2026-12-29 已完成并提交）

### 实际改动文件

- 画板：`web/board.js` / `web/board.css`（另修宽/窄两档画板网格与 `.detail-pane` 挤压问题，以及菜单 z-index/定位避免盖住画布 ☰ 触发器，`syncMenus` 与 tab `aria-*` 仅值变化时写属性以消除 DOM 写放大）。
- 图谱与雷达：`web/knowledge-graph.js` / `knowledge-graph.css`、`web/field-radar.js`、`web/reading-panels.js`（tab `aria-*` 仅变化时写入守卫）。
- 拆包：`web/index.html`（65 个 `<script>` 放入 `<template id="paper-script-manifest">`，8 个 LaTeX 脚本标 `data-views="library latex"`）、`web/script-loader.js`（新增外部脚本，`defer` 阶段按 `?view=` 过滤并 `async=false` 一次性按序插入；无内联脚本，符合 `script-src 'self'` CSP）。
- 原生 React 与设置外壳：`src/client/task-center.mjs`（新增底部任务中心 store + 纯视图函数 + `shell.overlay` 挂载）、`src/client/settings.mjs`（`settings.section.icon` 与 `plugins.bundle.config`）、`src/client/index.mjs` 与 `src/client/host-features.mjs` 接线。
- 测试：`tests-js/b4-canvas-graph.test.mjs`、`tests-js/script-loader.test.mjs` 新增；`tests-js/knowledge-graph-dom.test.mjs` 更新（打开库外引用开关后断言）；`scripts/board-browser-fixture.mjs` 同步到现行真实交互。

### 与计划有出入或分阶段实施的说明（诚实记录）

1. **拆包第一阶段保守边界**：本批实现了 `?view=board` 不加载全部 8 个 LaTeX 脚本（`latex-editor.js` 643KB、`latex-workspace.js` 230KB、parser/review/versions/writing-tools/formulas/search）。库主页 `view=library` 与 `view=latex` 加载 LaTeX 模块是刻意保留——因为库主页内嵌「LaTeX 写作」切换入口，不能因拆包丢失库内切换写作功能。画板模块暂不从 LaTeX 视图剥离（画板联动与跨视图放入引用存在依赖）。合成库 Chromium 实测：
   - `?view=board`：57 个脚本、1,857,660 字节（对比库主页 65 个、2,855,368 字节，减少 8 个脚本 / 997,708 字节约 1.0 MB / 35% JS）；`PaperLatexWorkspace` 在画板未定义，在库/latex 正常加载。
   - `failedScripts: []`、`pageErrors: []`；保留了 `<script src="./...">` 文本形式使 `scripts/validate.mjs` 的 `web_asset_wiring` 脚本扫描正则兼容（实测 `notServed` 与 `notCopied` 均为空；`theme.js`/`icons.js`/`app.js` 的 `notLoadedBySite` 在 HEAD 基线同样报，属既有提示）。
2. **原生 React 外壳为「试点落地 + 长期演进」而非整表重写**：本批交付了原生 React 底部任务中心（挂在 `shell.overlay` list 增量槽，不抢 `shell.bottom` 的 single 宿主位；通过 `MutationObserver` 被动观察已有 `.pending-import-chip` 汇报任务摘要，零额外 HTTP 轮询），加上批次 1 的 `src/client` 原生 React QuickOpen 浮层、原生设置页/插件配置卡，以及本批补充的 `settings.section.icon` 与 `plugins.bundle.config` 和 `src/client/pdf-handoff.mjs` React 交接按钮。`app.js` 的文献列表与检查器刻意保留在已充分验证的 DOM 实现里（避免一次性重写破坏 81 项 UI 验收、34 项画板 fixture 与复杂草稿/菜单契约），整表 React 化仍是计划中的长期演进方向。
3. **`ui-primitives` 仍不静态引入**：原因同批次 1/2 记录（`node_modules` 未安装、测试直接 import 会 `ERR_MODULE_NOT_FOUND`；external 仅 `react`/`react-dom`）。样式全部使用宿主 `--dsw-*` token。
4. **图谱确定性布局**：知识图谱原有自绘 SVG 无力模拟（也不放假物理滑块），提供「冻结位置/重新整理布局」与客户端 BFS `depth=1` 默认；库外引用以真实后端字段 `node.external_reference === true` 判定，不臆造。
5. **视觉缩放与持久化分离**：画板视觉缩放下限放宽到 0.1（支持 <30% 语义缩放显示标题），但保存到宿主 schema 前仍 clamp ≥0.2，兼容既有存储校验。
6. **画板 shelf 与 fixture 基线说明**：`#board-shelf` `<details>` 自早期提交起在 `index.html` 带 `hidden`（行数据与按钮 handler 由 `refreshBoardShelf` 正常驱动），fixture 中改用库视图与真实行按钮 DOM 断言覆盖关联/解除/新建，不删改该容器以保功能只多不少。`scripts/validate.mjs` 的 `web_asset_wiring` 3 项 `notLoadedBySite` 为 HEAD 基线既有现象（`site/index.html` 是独立画板页），未伪造修改独立站模板。
7. **列为后续可选增强的条目**：Sioyek 文内引用悬停 Overview 小窗与画板摘录「按住预览松开返回」虫洞（batch-3 §2.6 / batch-4 清单中的非阻塞增强）未在本批实现；其余功能保留映射表项全部可用。

### 验证证据

- `tests-js/b4-canvas-graph.test.mjs` 与相关画板/阅读/桥接单测合并前 112/112 通过，合并后相关 13 文件 279 项 278 通过 0 失败 1 跳过。
- `scripts/board-browser-fixture.mjs` 连续多次运行 exit 0，**34/34 检查通过、errors: []**（包含 Delete 只移板内实例且撤销可恢复、联动方向档位、窄栏画布满宽不弹左栏、60 节点选中 DOM 写次数预算等）。测试回执 `docs/validation/board-browser.json` 已更新。
- `npm run build:docs && npm run verify:docs-site` 与 `npm run build` 在提交前复跑通过。
