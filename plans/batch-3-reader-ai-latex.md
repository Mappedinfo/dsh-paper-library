# 批次 3 实施计划：阅读三态、AI 三层统一与 LaTeX 编译诊断状态机

状态：待实施（前置：批次 1 完成；与批次 2 检查器样式类名协调）
依据：`plans/research/01-commercial-reference-managers.md` §4.4、§4.6，`plans/research/02-latex-canvas-keyboard-ux.md` §2、§4、§8，`docs/guide.md:534-560`（`paper-chat` 领域契约），`docs/latex-projects.md`

## 1. 不可逾越的业务边界

- **保留标准 PDF 批注写入规则**：AI 回复与人工批注明确区分，写回 PDF 前备份、成功后原子替换；伴学与批注问答继续走现有 `companion-queue` / `paper-chat` 主机模块（快照账本、24k 预算、日志+快照核对来源关联）。
- **不默认污染批注层**：AI/翻译镜头下的划词或框选只生成临时上下文 chip，不写 PDF 高亮，也不自动把译文写进批注 `comment`（译文写批注改为用户显式点击）。
- 所有键盘快捷键注册进 `ctx.shortcuts`（带 `resolve` 作用域守卫），不在 `document`/`window` 上用 capture 监听硬抢编辑器按键。

## 2. 阅读与批注（5.4）

1. **三态状态机（单一 `interactionMode` 派生，替代散落的 class/boolean 组合）**
   - `read`（Pointer 阅读态）：默认；工具按钮无锁定激活；划词显示选区胶囊。
   - `locked`（Locked 锁定标注态）：点击高亮/下划线/删除线/便笺/矩形/手写按钮或「锁定别针」开启 Keep-active（沿用并明确 Okular/Zotero 语义）；顶部显示高对比胶囊 `高亮已锁定 · 黄色（Esc 退出）`；色块胶囊点击或 `1–8` 键换色；按工具键/`Alt+数字`/`Esc` 退出回 `read`。
   - `lens`（AI / 翻译镜头态）：用户从选区胶囊点「解释/翻译/问 DSH」或在工具栏选镜头按钮进入；划词（或框选区域截图）只生成 `[p.4 · 片段]` chip 放进右侧/底部上下文 Dock 的 AI 或翻译卡，不生成永久高亮；`Esc` 退回 `read`。
2. **紧凑工具栏（`@container (width <= 760px)` 两行，宽屏合并）**
   - 第 1 行：`☰` 抽屉（大纲/缩略图/批注列表）| 页码输入 `4 / 18` | 裁剪白边适应宽度（Sioyek smart fit：在 PDF 文字层/渲染参数上计算页边距裁剪，不修改原 PDF，提供一键开关）| 查找 | 缩放 | 全屏。
   - 第 2 行：指针、高亮、下划线、批注、区域截图、手写（各自快捷键经 `ctx.shortcuts` 或 PDF 聚焦 scope 守卫）| 当前色块胶囊 | 锁定别针 | 翻译 | 问 DSH | `⋯`（深色/仿生、旋转、导出、快捷键说明）。
3. **选区浮动条收敛与快捷键**
   - 高频项收敛为色块高亮、翻译、解释、问 DSH + `更多`（存生词、复制带出处引用、取消）。
   - 选区存在且非输入焦点时支持 `S` 高亮、`A` 高亮+打开备注编辑、`D` 高亮并放上当前画板（画板未打开时弹出目标画板选择列表，不盲建）；`Esc` 先关胶囊再清选区再退锁定态（顺序明确）。
4. **翻译 Pin 卡与一键存词**
   - 翻译结果卡支持 Pin 常驻、`Concat` 追加多段选文（跨页选文或 Shift 多选按页序拼接原文与译文分隔展示）；一键「写入批注备注」或「加入生词本」（自动带原句+页码+文献出处，不弹表单）；连续录入词组支持 `Ctrl+Shift+Enter`（Create more）清空保留出处继续下一条。
5. **批注列表不变式与上下文 Dock**
   - 点击 PDF 上的高亮只闪烁对应卡/描边提示，不强切左栏页签（学 Zotero 7.0.9）；批注列表支持颜色/类型/标签筛选与多选（接入 `paper-chat` 选择器）。
   - 窄栏底部可折叠 Dock（`Notes | AI | Translate | Item`）与宽栏右侧 Dock 共用同一组面板 DOM（移动挂载点，不重复实例化模型/请求）；底部 Dock 高度可拖拽并在拖动时只改 CSS 变量（松手持久化到 `reader:layout`）。
6. **证据预览（Sioyek Overview + 虫洞按住预览）**
   - PDF 内悬停/右键 `[12]`、`Fig. 3`、`Eq. (4)`（含无超链接 PDF 的正则 SmartJump 兜底）弹非模态浮窗显示目标页区域/文献条目卡片（独立滚动、不遮当前锚点）；`Enter` 跳过去、`Alt+←` 或 `Backspace`（非输入态）返回上一位置（维护跨文档位置历史栈）。
   - 画板摘录卡带 `p.页码` 来源圆钮：按住（pointerdown→pointerup）在浮层临时显示原 PDF 页高亮区域，松开即关；点击则在侧边固定打开该页。加 `Escape` 兜底关闭。

## 3. AI 三层统一（5.5，方案 A 主线）

1. **单一论文 AI 主面板外壳收敛**
   - 把阅读器里重复的 AI 提问输入框入口收敛到一个 AI 面板（内部仍由现有 `paper-chat` 主机服务驱动）。
   - 顶部**作用域胶囊**：`[当前 PDF ▾]` 可切换当前页 / 选中批注 N 条 / 已 Pin 的多篇文献，下面跟**可见的提问材料 chips**（每条可 `×` 移除）与 **24,000 字符预算进度条**（复用 `paper-chat` 现有预算选择逻辑，不另写一套截断）。
   - **修「选作提问材料」假死感**：点击批注卡「选作提问材料」立即打开/聚焦 AI 面板（窄栏打开底部 Dock），顶部 chips 区即时显示已选 N 条（同时弹轻提示），不再只弹 toast 不开面板。
2. **Prompt 预设芯片改填草稿不盲发**
   - 贡献/方法/实验/局限/审稿/生成 Slides 大纲/提取对比表 等预设芯片点击后把可编辑 prompt 文本写入输入框（用 `inputActions.setDraft` 或输入框原生 `.value` + `input` 事件按当前编辑器形态适配）并聚焦光标到末尾，由用户按 Enter/点击发送才发请求。
3. **摘要粒度与来源回链**
   - Brief / Standard / Deep Dive 分段切换（`SegmentedTabs` 或样式一致的 `.paper-switch`），同题重跑保留上一版折叠可查；摘要卡无内容分区自动省略（Scholarcy Flashcard 原则）。
   - 回复中的页码/图表引用渲染为 chip（`Author · p.4`），悬停预览、点击滚到 PDF 对应位置并闪框，`Shift+Click` 在分栏打开；回复保留「存为笔记」「写回 PDF 批注」与「加入矩阵」入口（沿用现有写回引擎）。
4. **与 DSH 主对话双向无缝桥接**
   - 「继续到 DSH 主对话」使用批次 1 已改好的公开 `requestDraftInitialization` + `addReferences`（引用 chip 带论文/批注身份），不再切走右侧栏阅读 tab，允许 `claimed` 状态。
   - 接入 `sidebar.right.tab.document.actions` 与 `.unpreviewable`（若宿主版本声明这两个 slot；先用 `ctx.slots.inject` 探测注册——`slots.inject` 等声明存在再挂载）：在 DSH 原生 PDF 文档预览右上操作区提供「用 Paper Library 打开批注」，文件路径若在受管库中直接 `openResource(paperTabAddress(id))`，库外 PDF 提供「导入并批注」走标准导入预览确认。先实读宿主 slot 名和 props 再写代码。

## 4. LaTeX 编译与诊断（5.6）

1. **三通道编译状态机（前端独立状态模块 `web/latex-build-state.mjs` 或挂 `window.PaperLatexBuildState` 纯逻辑可测）**
   - `buildState`：`idle | compiling | stopping | timeout | terminated | done` + `exitCode`。
   - `problems`：`{ errors, warnings, typesetting }`（来自日志解析，跨 latexmk pass 按规范化 message hash 去重；`Overfull/Underfull` 归 `typesetting` 默认折叠）。
   - `pdfState`：`fresh-clean | built-with-errors | stale-previous-good | none`，附 `builtAt`/`sourceHash`/`pageCount`。
   - 编译失败有产出 PDF 时显示它并在 PDF 工具条加琥珀色胶囊「含 N 个错误构建 · 预览可能不完整」；无产出时保留上次成功 PDF 并标「上次成功编译 HH:MM（源码已修改）」，不白屏不无限转圈。后端 `latex_compile` 若需返回部分 PDF/失败时保留文件，检查 `src/dsh_paper_library/latex.py` 当前返回结构（保持接口向后兼容，仅增加可选字段）。
2. **Logs 覆盖层 + 三级解析 + `F8` 跳错**
   - Logs 面板改为覆盖在 PDF 预览区上方（`.latex-preview-pane` 内 `position:absolute; inset:0; top:...; z-index`），不加第 4 列；`SyncTeX` 浮条 `z-index` 高于日志层。
   - 日志解析纯函数 `parseLatexLog(raw)`（在 `web/` 实现并单测）：排除 `! ==> Fatal error occurred` 汇总行；支持 `! ...` + 后续行到 `l.<n>`、`path.tex:NN: msg`（`-file-line-error`）、多行 `Package/Class/LaTeX3 Warning:`（去掉 `(pkg)` 续行前缀）、`Overfull/Underfull \hbox`；处理 79 列硬换行与括号栈文件归属；错误/警告/排版蓝三色与计数徽章。
   - 日志卡片：消息标题 + 右侧位置（长路径 `direction:rtl` 左截断）点击跳源码行（若 `file` 是系统 `.sty`/`.def`，映射回用户 `.tex` 中 `\usepackage`/`\setCJKmainfont` 触发位置并标面包屑 `main.tex → ... (system file)`，绝不静默打开只读系统文件无提示）；`@container (width <= 250px)` 卡片按钮换行；删除任何 `min-width:400px` 横幅。
   - `F8` / `Shift+F8`（仅 LaTeX 聚焦、非模态弹窗内）：循环下一个/上一个 error（可切含 warning），跨 `\input` 文件切换源码 tab 并展开行内诊断条（含消息、「查看原始日志」折叠块、可用快速修复按钮）。另外编辑器 gutter 行号槽标红点。
3. **结构化恢复卡（针对 Fandol / fontspec / 引擎 / aux）**
   - `detectRecoveryActions(parsedLog, context)` 纯函数输出动作列表（显式点击才执行、执行前确认预览）：
     - `pdflatex` + 日志含 `fontspec`/`xeCJK` 字体引擎错误 -> 「切换 XeLaTeX 并重新编译」按钮（同时尊重源码 `% !TEX program = xelatex` 魔术注释展示当前来源）；编译器选择做成 Recompile ▾ 旁的内联胶囊下拉（pdfLaTeX / XeLaTeX / LuaLaTeX），不用开 modal 设置。
     - 含 `Fandol` 字体找不到 -> 提示已内置库级 `fonts/` 目录机制（上一轮已实现 `<library>/fonts` 自动进 `OPENTYPEFONTS`），提供「改用 Noto CJK 字体集重编译」或「上传 .otf 到项目 fonts/ 并生成路径说明」引导（不改系统目录、不静默改用户主 `.tex`；如需改模板字号说明先 diff 预览）。
     - 首错在 `output.aux`/`.bbl`/`.toc` 或 `File ended while scanning use of \@writefile` -> 置顶「清除辅助缓存并从头编译」（调现有 `latex_clean` + 编译，复用现有动作，确认缓存可重建）。
     - 级联次生错误折叠为「显示其余 N 个次生错误」+ 内联「开启遇错即停并重新编译」（映射 `latexmk` `-halt-on-error` / `-f` 参数由后端编译配置支持，核对现有 `latex_compile` 参数后接入）。
   - **自动编译熔断**：连续失败 3 次自动暂停自动编译并显示「恢复自动编译」chip；正常一次成功编译后重置失败计数。
   - Recompile 下拉菜单化（或分组菜单）：自动编译开关、遇错即停开关、跳过图片（draft）开关（仅在后端支持参数时显示）、清除缓存重编。顶栏常驻编译器胶囊 + `Recompile ▾`（`Ctrl+Enter` 编译、`Ctrl+Shift+Enter` 全文重编，经宿主 `shortcuts` 或 LaTeX scope 内不冲突监听且 `preventDefault` 仅限 LaTeX 编辑器/工具栏上下文）。
4. **AI 修复与 SyncTeX 保护**
   - 编译错误卡片上的「AI 修复建议」显式点击才调现有 LaTeX AI（发送该错误消息+相关源码行+文件列表），返回后复用现有 `latex-ai-proposal` 红绿 diff +「接受并写入」（自动触发重编译，可用编辑器撤销 `Ctrl+Z` 回退）——绝不自动把项目代码发给模型。
   - SyncTeX：后端编译固定 `-synctex=1`（先核对 `latex.py` 现有参数，已有则不重复加）；源码 mtime/hash 晚于最后一次成功 SyncTeX 构建时在 PDF 工具条显示小 chip「SyncTeX 映射可能过期 · 点击重编」；`synctex view/edit` 失败时弹带「重新编译刷新映射」动作的 Toast（用父页 `contextMenus.notify` 桥接或本地非模态提示条），绝不静默跳回第 1 页。
5. **Focus 模式与窄屏单表面**
   - LaTeX 容器断点（`@container`）：`<640px` 顶部显示分段切换 `代码 | PDF | 日志(n)` 单表面切换（保留源码光标与 PDF 页码滚动）；`640–960px` 文件树收成 36–40px 图标 rail/抽屉；`≥960px` 完整分栏。
   - 本地 Focus 模式 `Ctrl+Shift+M`（仅 LaTeX 非普通输入态注册）：隐藏导航器与排版工具条，只留精简编译/切换工具条；`Esc` 或同快捷键退出。提供「Lock PDF 预览」开关（学 VS Code Lock Group）：开启后点大纲/日志链接只跳源码，不替换当前 PDF 页预览（仅手动点「跳到 PDF」才同步）。

## 5. 测试与验收

- `tests-js/latex-log-parser.test.mjs`：覆盖真实断行/多 pass 重复/系统文件错误映射/Fandol `ctex-fontset-fandol.def:100` 案例（本机真实日志脱敏成合成样例，不放私人论文内容）、`@writefile` aux 错误、Overfull 分类与去重。
- `tests-js/latex-build-state.test.mjs`：三通道状态迁移（部分 PDF、stale 上次好 PDF、熔断计数与恢复、SyncTeX 过期 chip）。
- 阅读三态与 AI prompt 芯片单测；PDF 批注镜头态不写 PDF 的对象级集成验证（Python worker 对合成 PDF 跑前后批注计数不变）。
- 在 DSH 3080 用合成测试 LaTeX 项目（不拿用户真实论文做破坏性测试）验证 `F8`、切引擎恢复、Logs 覆盖层与「继续到主对话」。

## 6. 实施收尾记录（2026-12-29 已完成并提交）

### 实际改动文件

- 阅读三态与选区：`web/reader-modes.js`（新增纯状态机与纯函数）、`web/reading-shell.js` / `reading-shell.css`、`web/pdf-reader.js`、`web/reading-panels.js`、`web/app.js`。
- AI 与语言卡：`web/paper-chat.js`、`web/language-learning.js`（接线位于 `web/app.js`）。
- LaTeX：`src/dsh_paper_library/latex.py`、`web/latex-log-parser.js`（新增 `window.PaperLatexLogParser`）、`web/latex-workspace.js` / `web/latex-workspace.css`。
- 顺带修复真实连续阅读跳页漂移 bug：`web/pdf-reader.js` `updateWindow` 原先总按 `root.scrollTop + clientHeight * .35` 探针重算当前页并在 `goTo` 收尾覆盖 `active`，导致跳 N 页被回写成 N+1/N+2；现 `jumpTarget`/`priority` 非空时锁定目标页。
- 测试：`tests/test_latex_build_b3.py`、`tests-js/b3-latex-diagnostics.test.mjs`、`tests-js/b3-reader-ai.test.mjs` 新增；`tests-js/latex-panel.test.mjs`、`tests-js/annotation-actions-status.test.mjs`、`tests-js/pdf-reader.test.mjs` 等同步更新。

### 与计划有出入或刻意收敛的实现选择（诚实记录）

1. **镜头态零污染**：`pdfReader` 增加 `isLensActive` 注入与 `lensActive`/`setLensActive`，镜头模式下划词与 `autoMarkup()` 均强制不写 PDF 批注；Lens 投递翻译或解释卡。
2. **Esc 与 `softReveal`**：`reading-panels` 新增 `softReveal(name)` 与 `show(name,{fromPdfClick:true})`——点 PDF 高亮时批注面板已开则定位、未开只给 1.8s 圆点提示不强切左栏。Esc 分级为：菜单/选区条 → 解锁/退出镜头 → 全屏。
3. **Fandol / 字体恢复不改用户 `.tex`**：刻意不做「自动把 fontset 改成 Noto 并重写主文件」按钮（避免未经 diff 确认改写用户正文）。改为内联 `font-help` 指引：显示库 `<library>/fonts` 目录绝对路径与 `OPENTYPEFONTS` 自动包含说明、定位 ctex/fontset 行、一键复制环境参数，配合后端已落地的库级 `fonts/` 机制；`switch-engine-xelatex`（切 XeLaTeX 重编）、`clean-rebuild`（清辅助缓存重编）、`stop-on-first-error`（开启遇错即停）均在显式点击后执行。
4. **后端编译默认行为**：`stop_on_first_error` 默认 False（加 `-f` 尽量产出部分 PDF，保留原「尽量生成预览」习惯），勾选「遇错即停」才加 `-halt-on-error`；始终保留 `-synctex=1`；`log_excerpt` 做头 150k + 尾 140k 有界拼接避免大日志撑爆 IPC。
5. **未做的可选小项**（不影响既有功能与主流程，列入后续可选增强而非伪报已完成）：
   - 编辑器 gutter 行号槽红点（现有行内诊断条 + 日志行跳转 + F8 已覆盖定位）；
   - `Lock PDF 预览` 开关（`PDF | DSH 协作 | 版本` 与 Focus 已提供）；
   - 编译错误卡上的单卡一键「AI 修复建议」按钮（现有 `DSH 协作` 页签内 AI 提案红绿 diff + 接受写入保持完整且未删）；
   - Sioyek 文内引用悬停 Overview 小窗与画板摘录「按住临时预览松开返回」虫洞（记入批次 4 后续增强清单）。
6. **原生/全宽覆盖层**：`#latex-errors` 改为覆盖在 `panePdf` 上方的绝对定位覆盖层，未新增第 4 列；窄屏通过 ResizeObserver 切 `.latex-narrow` 类（不在顶层容器加 `container-type`），单表面切 `代码 | PDF | 日志(n)`。Focus 模式快捷键 `Ctrl+Shift+M` 只在 LaTeX 上下文生效。

### 验证证据

- Python：`tests/test_latex_build_b3.py` 7/7 通过；`tests/test_latex.py` + `test_latex_build_b3.py` 合计 28 通过、2 项为 HEAD 基线 Windows 权限项（`0o644` 权限位断言与 `os.symlink` WinError 1314）、3 项跳过，证明编译默认行为与原有测试兼容。
- Node：LaTeX 诊断与面板测试 106/106 通过；阅读三态/AI/语言 W3b 9 个文件 192/192 与相邻 12 个文件 177/177 通过；合并后相关 13 个测试文件 279 项 278 通过 0 失败 1 跳过。
- 浏览器 fixture：`scripts/reader-layout-browser-fixture.mjs` 最终 8/8 通过（含零浏览器错误、零外部请求、零模型调用；脚本内将默认开启的「自动着色」在手动拖拽选词测试前用 DOM click 关闭，并把已废弃的悬浮窗标题拖拽步骤改为断言内嵌语言面板可见并关闭——均已在基线验证说明）。
- DSH 3080 实机（未在用户 PDF 上做任何划词批注）：Keep-active 锁定别针点击后 `#reader-mode-pill` 出现且 `body.reader-tool-locked` 为真，iframe 内按 Esc 后胶囊隐藏且回 `read`；去白边 `aria-pressed` `true`/`false` 正确切换；ribbon `[data-tab="annotations"]` 点击使 `#toolbar-annotation` 显示/隐藏生效；QuickOpen `:2` 精确跳到 PDF 第 2 页；LaTeX 页 `viewLatexVisible`、`#latex-focus-mode-toggle`、`#latex-errors` 绝对定位覆盖层、`PaperLatexLogParser` 与 `PaperHostBridge` 均加载就绪，`pageErrors` 为 0。
