# Paper Library UI / 布局 / 操作逻辑演进总计划

> 2026-12-29 用户确认：**P0 第一批全部修复、DSH 宿主能力充分利用、5.1–5.8 建议全部采纳，功能只多不少**。按多个 plan 文件分批实施。当初调研分析报告全文归档在 [`research/`](research/README.md)。
>
> 实施代码前必读 [`research/05-host-api-verified-signatures.md`](research/05-host-api-verified-signatures.md)（宿主 API 真实签名勘误）与根目录 `AGENTS.md`（测试只用合成文档、保留标准 PDF 批注对象、不臆造元数据、通过检查后再提交）。

## 1. 用户确认的默认架构取舍（不再悬置）

1. **容器分工以右侧栏资源对象为主，不额外强推左侧全局图标栏**：
   - 右侧栏文献库主 tab（`paper-library`）保留库列表、集合树、筛选与批量管理。
   - 单篇论文阅读统一走资源 tab `PAPER_ID`（地址 `dsh-resource://paper-library/paper/<id>`，`paperTabAddress`），身份写进地址，**新入口不再使用 `params.paper`**（`LibraryPane` 仅保留对已挂载旧 tab 的兼容读取）。
   - 重型工作台（LaTeX、画板、领域星图/雷达、Slides）采用**原位打开 + DSH 全屏展开双态**（工具栏常驻「全宽/沉浸」按钮，父页调 `ctx.sidebarRight.enterFullscreen()/exitFullscreen()`，非 `main` 强抢左导航）。全局 `sidebar.panellist + main` 全宽面板只作为后续可选增强，不在本批强推。
   - `Library ▾` 切换器 + 对象 tab 保持导航克制。
2. **AI 统一走方案 A（主线），方案 B 留作后续可选验证**：
   - **绝不删除内部 `paper-chat` 或实时伴学引擎**。完整保留快照账本（发送冻结、可复现）、24,000 字符预算选择器、AI 回复自动写成标准 PDF 批注/回复并按日志+快照核对来源批注、补读工具 `library_paper_search`/`read`/`view`、人名机构核对。
   - 主线用「Paper Library 领域引擎 + 统一外壳」收敛重复输入框/消息气泡 DOM，并用宿主公开 `SessionInput`（`ctx.conversation.input.for` / `requestDraftInitialization` / `addReferences` / `insertReference`）做「继续到 DSH 主对话」交接，不手写 `<span>` 拼 draft。
   - 内嵌 `conversation.content`（`variant:'embedded'`）属于方案 B，只有在不破坏 PDF 写回与快照账本的前提下才替换外壳。
3. **伴学开关单一权威源**：宿主 settings 的 `auto-paper-conversation` 是唯一存储与唯一写通道（`settings_update`）；阅读页 UI 只作为同一设置的不同视图或状态徽章，不再写浏览器 `preferences` 里的同名键。
4. **命令与快捷键不自造全局 DOM 劫持**：优先 `ctx.shortcuts`（自动进宿主 `Mod+/` 查阅弹窗、用户可改绑、`resolve` 支持 `pass/blocked/handled` 上下文守卫）与 `ctx.commandUi`（`/papers`、`/citepaper` 原生 `popupSelect`）；工作台内的快速选择器使用 `ui-primitives` 的 `<Modal>` 挂在 `shell.overlay`，不使用 `window` capture keydown 全局劫持（避开 `dsh-spotlight` 反模式）。
5. **功能只多不少**：所有既有能力、底层数据字段（`tags`、`manual_tags`、批注标签、`preferences` 其它项）、PDF 标准批注对象和快照 token 格式全部保留；收敛的是**重复入口、容器嵌套和模态弹窗**，不是功能本身。

## 2. 批次计划索引与状态

| 批次 | 计划文件 | 范围 | 状态 |
|---|---|---|---|
| 批次 1 | [`batch-1-p0-and-host-capabilities.md`](batch-1-p0-and-host-capabilities.md) | P0 全部逻辑修复 + 充分利用 DSH 宿主能力（shortcuts、commandUi、inputTriggers 增强、chip 图标与历史气泡 pill、contextMenus/Undo Toast、会话交接公开 API、论文身份地址化、guide `id`/`commandId`、iframe `minHeight`、快速选择器基础、全宽双态按钮） | **已完成（2026-12-29，测试与 3080 实机验证通过）** |
| 批次 2 | [`batch-2-library-inspector-palette.md`](batch-2-library-inspector-palette.md) | 容器自适应 `@container`（Stacked / 详情互换）、Zotero 7 式可折叠检查器（合并 6 类元数据/标签弹窗、CSL 实时引用预览、三套标签分组、Move To/Copy To）、列预设单弹窗、行内 `A/Y/I` 展开、原生右键菜单与 `<Modal>` 替代常规 modal、快速选择器补齐 `@`/`:` 前缀与 iframe RPC | **已完成（2026-12-29，合并集成、定向单测/浏览器 fixture/81 项 UI 验收与 3080 实机验证通过，详见文件末尾收尾记录）** |
| 批次 3 | [`batch-3-reader-ai-latex.md`](batch-3-reader-ai-latex.md) | 阅读三态（Pointer / Locked 锁定别针 / AI 翻译镜头不污染批注层）、选区胶囊与 `S/A/D` 快捷键、底部/右侧上下文 Dock、AI 单一主面板（作用域胶囊 + 24k 材料 chips 可见化 + Prompt 芯片填草稿 + Brief/Standard/Deep Dive）、paper-chat 壳统一、LaTeX 三通道编译状态机 / Logs 覆盖层 / 三级日志解析 / `F8` 跳错 / 字体引擎缓存恢复卡 / 自动编译熔断 / SyncTeX 过期保护 / Focus 模式 | **已完成（2026-12-29，阅读三态、AI 材料预算、LaTeX 诊断状态机与 3080 实机验证通过）** |
| 批次 4 | [`batch-4-canvas-graph-performance.md`](batch-4-canvas-graph-performance.md) | 画板情境工具 dock 与 `⋯` 自定义、摆放实例与库对象分离（`Delete` 只移除板内实例 + Undo）、`Ctrl+P` 板内搜索飞相机、语义缩放；图谱局部 depth=1 默认、隐藏未入库外部引用开关、单击不抖动、`图\|表` 切换、联动方向 4 档、Sioyek Overview / 虫洞按住预览；按 `?view=` 拆包懒加载与 React 外壳渐进迁移 | **已完成（2026-12-29，按视图拆包、原生 React 任务中心试点、画板/图谱收敛与 34 项画板浏览器 fixture 通过；Sioyek 悬停 Overview/虫洞预览列为可选后续项）** |

## 3. 功能保留映射表（全程有效，功能只多不少）

| 现有能力 | 目标位置 / 入口 | 窄侧栏表现 | 所在批次 |
|---|---|---|---|
| 题录导入、Chrome/Zotero 导入、批量导入、整库备份/恢复 | 库顶栏导入/管理菜单 + `/paper-library` 命令 + 原生设置；备份恢复保留确认 | 抽屉或菜单，确认弹窗只给不可逆操作 | 批次 1 补嵌入导出，批次 2 收口 |
| 元数据编辑/补全、DOI 核验、分区/出处评级、三套标签、重复合并 | 统一非模态检查器（题录/组织/附件数据/关联出处四分区，三套标签分组同屏） | 列表↔详情互换（保留滚动位置） | 批次 2（批次 1 先让选中操作与编辑可达） |
| PDF 高亮/下划线/删除线/便笺/矩形/手写/关联手写、导出批注 PDF | 阅读工具条 Pointer/Locked 别针态 + `Alt+1..6`、色块键 + 选区胶囊 | 紧凑两行工具栏 + 底部上下文 Dock | 批次 1 修批注工具栏开关，批次 3 三态化 |
| 批注提问、`paper-chat` 快照账本/24k 预算/冻结复现、AI 回复写回标准 PDF 批注并核对来源、补读工具 | 单一论文 AI 主面板（领域引擎保留）+ 选区「问 DSH」+ 主对话交接 chip | 底部 AI Dock（PDF 保持可见） | 批次 1 先修主对话交接，批次 3 统一壳 |
| 实时伴学（批注保存后自动回复队列） | 设置唯一开关 + AI 面板状态徽章/队列 | AI Dock 内队列与写回状态 | 批次 1 单一写源 |
| 翻译（翻译/美化/美化+翻译）、词典、词组、百科词条、AI 构建与 AI 补充 | 选区翻译卡（Pin/Concat）→ 可写批注或一键存词；阅读器上下文 tab + 全局「百科/词典」工作区 | 底部上下文 Dock | 批次 3（批次 1 保留独立语言 tab） |
| 阅读项目/集合、Tag Selector、筛选与排序 | 集合树 + 筛选 token 胶囊 + 右键 Move To/Copy To + 拖拽归属 Undo | 筛选抽屉 + token 条 | 批次 2 |
| 数据集、文献矩阵、挑战挖掘 | 库视图切换 `文献 \| 矩阵 \| 数据集` + AI「提取对比表」产出矩阵列 | 论文卡片 key-value 视图 | 批次 2/3 |
| 知识图谱（本文/库级）、领域雷达/学者雷达 | 图谱默认局部 depth=1、`图\|表` 切换、联动 4 档、全宽展开 | 局部紧凑图 + 全宽按钮 | 批次 4 |
| 画板、论文流程图、Mermaid、draw.io | 画板资源/对象 tab + 情境工具 dock + `⋯`；摆放实例与库对象分离 | 紧凑画布 + 全宽按钮 | 批次 1 修快捷键/全宽，批次 4 收口 |
| LaTeX 写作（多文件、章节与加粗标题辅助导航、媒体树、拼写、插入符号/公式、编译、Git/版本、自审批注、AI 修改 diff 接受写入、SyncTeX） | 单一 `.latex-navigator` + 源码 + 固定右侧 `PDF \| DSH 协作 \| 版本`（媒体由左侧媒体树触发右侧预览）+ Logs 覆盖层 | `代码\|PDF\|日志` 单表面切换 + 全宽/Focus | 批次 1 消灭双左栏/双媒体页签，批次 3 诊断状态机 |
| Slides 制作、编辑与演示、引用导出（BibLaTeX/CSL/APA） | Slides 对象 tab（保留 `keepMounted` 保护草稿）+ 检查器常驻引用复制 + 可见「导出文献库」 | 独立编辑器布局，全屏演示 | 批次 1 导出可达 |

## 4. 通用验收门槛（每个批次提交前必过）

- `npm run build` 成功（`lib/` 为构建产物）。
- 本批次相关定向 `node --test tests-js/...` 全绿；对全量 `node --test tests-js/*.test.mjs` 与基线差集对比，不新增与改动相关的失败（本机既有 Windows POSIX 权限/符号链接/`filelock` 等环境失败单独说明）。
- 涉及 PDF 写入的改动在临时合成资料库与合成 PDF 上跑 Python / HTTP 集成测试，验证标准 PDF 批注对象读回与备份。
- 文档站若新增/修改 `docs/` 文档则跑 `npm run build:docs && npm run verify:docs-site`；`plans/` 目录不进入文档站也不进 npm `files`。
- 能热重载的客户端改动在 DSH 开发实例（`http://127.0.0.1:3080`）通过停用→启用插件真实热载并做只读/低风险实机复核（不修改用户真实批注内容）。**注意**：若改动涉及 `src/http.mjs` 的模块级 `staticFiles` 或后端模块顶层常量，停用→启用不会清除 Node ESM 模块缓存，必须按原启动环境重启 3080 进程（备份原日志、从 `dsh-web.log` 读取新 token）后再验证。
