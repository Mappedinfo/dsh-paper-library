# 批次 1 实施计划：P0 逻辑修复 + 充分利用 DSH 宿主能力

状态：已完成（2026-12-29 启动并验证通过）
基线：`3d13508`（`origin/main`）
前置阅读：`AGENTS.md`、`plans/README.md`、`plans/research/05-host-api-verified-signatures.md`

## 1. 目标

- 清除 7 组已被用户在日常使用中撞见或由代码追踪证实的 P0 操作逻辑 bug。
- 把插件接入 DSH 原生快捷键、命令菜单、`@` 触发器增强、引用 chip 图标与历史气泡 pill、原生右键菜单与 Undo Toast、公开会话输入 API。
- 不打乱底层数据与 PDF 批注契约；`paper-chat` 快照账本与伴学领域引擎完整保留。

## 2. 工作项清单

### A. `web/` P0 交互修复（与 `src/client` 并行开发）

1. 快捷键守卫：
   - `web/app.js` `Ctrl/Cmd+K`：`defaultPrevented` / `isComposing` / `keyCode===229` / `altKey` 跳过；输入框、textarea、select、`contenteditable`、CodeMirror 内不拦截；LaTeX 工作台打开时不劫持（绝不退出 LaTeX）；画板画布打开时不强切库检索。抽可测守卫函数。
   - `web/reader-search.js` `Ctrl/Cmd+F`：LaTeX 打开或 PDF 阅读工具不可用时不拦截，补 `[contenteditable=""]` 等选择器。
   - `web/board.js`：单节点选中且非文字输入时，工具键 `V/H/T/N/R/O/D/C` 优先切工具（输入法 `isComposing`/`Process`/`keyCode===229` 仍进入文字编辑；非工具字母保留直接键入改文字）；保留两段 Esc。
2. 批注工具栏自毁：`web/reading-shell.js` `sync()` 用实际 `panels().visible('annotations')` 推导批注工具面，不再因点击 ribbon「批注」后调 `switchTab('reader')` 而隐藏 `#toolbar-annotation`。
3. 宽表主行动与键盘：`web/workbench.js` 把「阅读/编辑/摘要/标签/出处/文件夹/回收站」选中操作条移出折叠的 `<details>`；宽表行 `Enter` 打开条目（PDF/资源），`Space` 只选中；非交互单元格双击打开。
4. LaTeX 单左栏与预览页签统一：
   - `tabSpecs` 固定 `PDF | DSH 协作 | 版本`；顶部移除重复「媒体」页签按钮，左侧媒体树点文件仍在右侧 `paneMedia` 预览（`openMedia` 功能保留）。
   - 不再 `rail.registerPanel({id:'latex-ai'})`，不再把 `writingPanel` 移进共享阅读 rail；`aiToggle`、`reviewToggle`、`showReview` 统一切到内置 `ai` 页签；保留提案红绿 diff 与「接受并写入」。
5. 草稿跨窗口恢复与设置单一写源：
   - `web/annotation-editor.js` 草稿 key 改为按论文稳定 key `annotation-edits:<paperId>`，兼容读取旧 `:<client UUID>` key 幂等迁移，写前合并同论文其它窗口的其它批注草稿。
   - `web/companion.js` 与 `web/paper-chat.js` 的伴学开关改用 `settings_update`（CAS revision + 冲突重取重试一次）写宿主设置，不再写 `preferences['auto-paper-conversation']`。
   - 恢复阅读快照时 `readingPanels.setSide(side, { persist:false })`，不反向覆盖全局侧栏左右偏好。
6. 导出可达与幽灵按钮：
   - `web/settings.js` 不搬走原位 `#export-library`，改为本地设置弹窗内放独立副本按钮触发导出；`web/reading-shell.js`「更多工具」菜单加「导出文献库」入口。
   - 清理从不存在的 `#ribbon-language` 引用（保留 `#ribbon-vocabulary` 翻译与词典、`#ribbon-encyclopedia` 百科入口）。

### B. `src/client/` 宿主能力接入（全部使用 `05` 核实过的签名）

1. **打包与依赖图**：
   - `scripts/build.mjs` esbuild `external` 增加 `'@deepseek-ai/dsh-client-ui-primitives/client'`（宿主 loader `stripClientSuffix` 解析到 baseline 模块 `@deepseek-ai/dsh-client-ui-primitives`，不内联第二份 React 组件库）。
   - `package.json` `dsh.client.inject` 增加 `@deepseek-ai/dsh-client-shortcuts`、`@deepseek-ai/dsh-client-ui-commands`、`@deepseek-ai/dsh-client-ui-context-menu`（均在 `web-app` 默认组合中）；`dsh.client.external` 声明 `@deepseek-ai/dsh-client-ui-primitives/client`。
2. **论文身份地址化与 tab 清理**：
   - 所有新打开论文处统一 `ctx.sidebarRight.openResource(paperTabAddress(id), { kind: paperTabKind, ... })`：包括 `open-tab`、分栏打开 `open-pane`（`preferNewPane:true`，替代原先 `openTab('paper-library', { params:{ paper } })` 导致刷新丢身份）、`/papers`、快速选择器、历史 pill、`@` 引用 chip 预览。
   - 5 张 guide 卡补齐必填 `id` 与 `commandId`（对应下方 `ctx.shortcuts` 命令 id）。
   - iframe 样式去掉 `minHeight:'480px'` 改 `minHeight: 0`。
   - `LibraryPane` 保留对存量 `params.paper` 的会话内兼容，不主动产生新的 `params.paper` tab。
3. **会话交接改用公开 API，修跳主对话切走右侧栏**：
   - `appendConversationDraft` 不再使用私有 `slash/input-insert-text` bail 或手写 `<span>`，改为：
     - 纯文本：`ctx.conversation.input.requestDraftInitialization(binding, { prompt: text, whenDraftExists:'append' })`（内部 `appendDraft` 走 Lexical 事务，保留已有 chip 与附件，不等待 React mount；`frozen` 仅 `adjudicating/submitting/sending`，故 `claimed` chip 状态合法可用）。
     - 带引用 token：先从 `text` 精确拆出唯一 `insert.ref`，先 `requestDraftInitialization` 追加前段文本，再用公开 `input.insertReference(insert, { start, end, draftRev })` 在 detect 坐标末尾插入结构化 chip（`start = draft.length - Σ(occurrence.length - 1)`），若 `after` 非空再追加后段；chip 插入被拒时降级把 canonical token 作为纯文本追加并 `input.notify('info', ...)`，不丢身份。`adjudicating/submitting/sending` 与 `composerBlock` 仍然拒绝并保留原草稿。
   - `openSession` / `performBound` 在已 retained 的 `binding` 上立即写草稿并导航主对话（`uiWorkspace.openSession`），**不再调用 `ctx.sidebarRight.openTab('paper-library')` 把右侧栏切回库主页**。
   - `openReference`（预览冻结引用）：优先投递给已就绪且可见的阅读器 iframe（`relayReference`）；没有可用可见阅读器时打开该论文自己的资源 tab `openResource(paperTabAddress(paperId))`，iframe `ready` 时再投递；保留超时清理与 `isMainSession` 守卫。
4. **批注与画板 `@` 引用源刷新不丢、composer 预览卡随 chip 生命周期消失**：
   - `annotation-references.mjs` / `board-references.mjs`：把最近记住的引用身份（`sessionId` + 规范 token `ref` + 短 `label`，不含 PDF 正文/批注正文，上限 24 条）持久化到 `localStorage`（`try/catch` 防配额异常），刷新后可恢复进内存 `recent`；`candidates` 调 `req.refreshAfter?.(5000)` 保持菜单热更新；提供 `labelFor(ref)` 供历史气泡 pill 显示可读标题。
   - `AnnotationReferenceInspector` 与 `BoardReferenceInspector` 只在当前 `input.occurrences` 或 `input.draft` 仍包含对应 `ref` 时展示（用户删掉 chip，卡片立即消失）；`BoardReferenceInspector` 补传 `useInput`。
5. **新增论文 `@` 引用源 `paper-library-papers`（支持真实全库搜索、分组、项目钻取与 codec）**：
   - `trigger:'@'`，`name:'paper-library-papers'`，`order:10`；候选调后端 `catalog_resource_list`（`kind:'paper'`, `archived:false`, `limit` 有界）与 `project_list` 并行（`Promise.allSettled` 容错）；`section` 分「论文」「阅读项目（Tab 钻取）」；项目候选 `drill:true`，`onPick` 处理 `action==='drill'` 返回 `{ text:'@'+query, continue:true }` 并维护 session 级钻取栈，`header` 同步返回面包屑 crumbs。
   - `insert`：`{ source: PAPER_SOURCE, ref: '[[paper-library-paper:v1:<id>]]', label, clipboardText: label }`。
   - `codec.serialize(ref, signal)`：规范校验 ref 后，按需 `api('get', {id})` 取题名/作者/年份格式化为模型可读引用文本（如 `《Title》（作者，Year；Paper Library 文献 ID: <id>）`，模型可据此调用阅读工具），拉取失败时回退缓存标题与 ID，**不返回对模型无意义的裸 hash**。`openReference` 点击 chip 直接在右侧栏打开对应论文资源 tab（不要求当前主对话必须等于某 session）。
6. **宿主快捷键 `ctx.shortcuts`**：
   - id 全部带点（符合持久化 `commandPattern`），`label: () => string` 函数，`aliases` 中英双语，`regions:['page','editable']`，`modals:[]`，`resolve` 中 `if (context.modal !== null) return { status:'pass' }` 且自身 try/catch 不抛异常；`run` 内异步 Promise 自行 `.catch` 弹 `notify`。
   - 默认键位用 `primary+alt` 组合（Web Win/macOS 合法；`web:linux` 因白名单限制不声明默认，用户可在设置中自绑；desktop 三平台同步声明）：
     - `paperLibrary.openLibrary`（`KeyL`）
     - `paperLibrary.openWhiteboard`（`KeyB`）
     - `paperLibrary.openLatex`（`KeyT`）
     - `paperLibrary.openSlides`（`KeyS`）
     - `paperLibrary.openLanguage`（`KeyD`）
     - `paperLibrary.quickOpen`（`KeyP`，打开下方快速选择器）
   - 每个命令注册单独 `try/catch`：若默认组合与宿主已注册命令重叠抛错，自动回退以 `defaults:{}` 注册（命令仍在、可在宿主快捷键设置中绑定，不影响插件加载）。
7. **原生命令菜单 `ctx.commandUi`**：
   - `/papers`（`label: () => '文献检索'`）：`ui.kind='popupSelect'`，`options` 拉取最近有界文献（含题名、作者年份进 `label`/`detail`、`badge:'PDF'`）+ 「打开文献库主面板」操作项（`group` 分组）；`onSelect(option, session)` 成功返回后由宿主自动关闭弹窗并消费 `/papers` token，失败时 throw 让弹窗内显示错误供重试。
   - `/citepaper`（`label: () => '引用文献到对话'`）：同一选项源，`onSelect` 通过 `input.canInsertReferences()` / `input.addReferences([...])` 把论文引用 chip 插入当前会话草稿（插不进则 throw 中文原因让弹窗显示并保留输入）。
   - `/paper-library`（`label: () => '打开文献库'`）：`ui.kind='action'`，`run` 为同步函数内 `void Promise.resolve(...).catch(...)` 打开文献库 tab。
8. **引用 chip 图标与历史消息可点胶囊**：
   - `ctx.slots.inject('conversation.input.reference.icon', ...)` 分别为 `paper-library-papers`、`paper-library-annotations`、`paper-library-boards` 注册自定义 SVG 图标（props `{ reference, size, className }`，`key` 严格等于 source `name`）。
   - `ctx.uiConversation.userText.register` 注册 3 条纯同步 `UserTextRule`（`id` 各自唯一、`order` 有限数、`data` 纯 JSON）匹配正文里的 canonical token；`ctx.slots.inject('conversation.user.text.node', ...)` 按 `key=rule.id` 渲染 `ui-primitives` 的 `<ReferenceChip>`（`onActivate` 仅 `interactive` 时挂上，点击行为经 slot `inject` 闭包注入）：
     - 论文 token -> 右侧打开论文资源 tab；
     - 批注 token -> `annotationReferences.preview(sessionId, ref)`（读取冻结快照并跳 PDF 原页）；
     - 画板 token -> `boardReferences.preview(sessionId, ref)` 并打开画板 tab。
9. **原生右键菜单与 Undo Toast 基础设施（`ctx.contextMenus`）**：
   - 自定义 target family `'paperLibraryPaper'`（组件 `getTriggerProps({ kind:'paperLibraryPaper', value })` 或直接 `ctx.contextMenus.open` 可用），注册 `open`（右侧打开论文）、`open-pane`（分栏并排打开）、`cite`（引用到当前对话）、`copy-citation`（复制纯文本引用并 `notify`）菜单项（含 `commandId`、`failureLabel`）。
   - 注册 `target:'tab'` 菜单贡献：当右键胶囊属于本插件 `paper-library-paper` 类型时追加「引用这篇论文到对话」「在分栏中并排打开」「全屏展开右侧栏」原生菜单项（宿主自动画行、关菜单、处理异常提示）。
   - 暴露 `notifyUndo(text, onUndo)` 工具函数，内部调 `ctx.contextMenus.notify(text, true, { label:'撤销', run: onUndo, failureLabel:'撤销失败' })`（严格遵守必填 `failureLabel`）。
10. **快速选择器基础（模态浮层（`role="dialog"` + `data-shortcut-modal`，实现说明见收尾记录） 挂在 `shell.overlay`）与全宽双态消息桥**：
    - `QuickOpenOverlay`：`<Modal open onClose title shortcutModal="paper-library-quick-open">`，前缀 `>` 过滤命令（显示中英名称与右侧快捷键提示，键盘 ↑↓ 选择、Enter 执行），无前缀同时检索文献与命令；选中文献右侧打开资源 tab，选中命令立即执行；支持 `window` 消息 `'paper-library:open-quick-open'` 与宿主快捷键唤起。
    - `LibraryPane` 监听来自本 pane iframe 的 `{ type:'paper-library:sidebar-fullscreen', version:1 }` 消息（校验 `event.origin===origin && event.source===frame.contentWindow`），调 `ctx.sidebarRight.isFullscreen()` 决定 `exitFullscreen()` 或 `enterFullscreen()`（先查 `sidebarRight.mounted?.getSnapshot() !== undefined` 防宿主无挂载会话时同步抛错，try/catch 兜底提示）。
    - iframe 内普通按键桥（可选无侵入）：不劫持编辑器按键；通过宿主快捷键或菜单打开快速选择器。

## 3. 测试与验收

- 新增 `tests-js/host-features.test.mjs`（纯 Node 单测，mock `ctx` 精确按 `05` 接口写）：
  - shortcuts 注册字段合法、`resolve` 在 modal 非空时 `pass`、`run` 不抛未捕获 rejection、默认冲突时回退 `defaults:{}` 注册成功；
  - `/papers` `/citepaper` `commandUi` descriptor 有 `available` 函数、无 `aliases` 字段，`popupSelect` 的 `onSelect` 打开正确资源地址或插入正确 `ReferenceInsert`；
  - `@` 论文源 `candidates(session, req)` 调 `refreshAfter`、`section` 分组、项目 `drill` 与 `header` crumb 回跳、`onPick` 同步返回、`codec.serialize` 输出含题名与文献 ID 的文本；
  - `userText` 规则 `match(text, from)` 同步纯函数返回正确 UTF-16 `start/end` 与 JSON `data`；
  - QuickOpen `parseQuickQuery` 前缀解析与键盘索引边界。
- 更新 `tests-js/adapter-client.test.mjs`：`require` stub 支持 `'@deepseek-ai/dsh-client-ui-primitives/client'`，slots `inject` 白名单加入新增 slot 名，验证 5 个 guide 的 `id`/`commandId`、iframe `minHeight:0`、3 个 `@` source。
- 更新 `tests-js/adapter-conversation-context.test.mjs` 与 `tests-js/annotation-references.test.mjs`：改用 `requestDraftInitialization` + `insertReference` mock 断言 `claimed` 可写、不丢旧 chip、不写 `openTab('paper-library')`、`open-pane` 使用资源地址。
- 跑定向测试与 `npm run build`，在 DSH 3080 热载后检查 `/papers`、`/citepaper`、`Mod+/` 快捷键目录、`@` 搜索文献与历史胶囊渲染。

---

## 实施收尾记录（2026-12-29 实际执行结果）

1. **外部组件依赖取舍调整**：原计划直接 import `ui-primitives/client` 的 `<Modal>` 与 `<ReferenceChip>`。实施时发现该包未安装在本仓库 `node_modules`（仅宿主运行时提供），任何静态 import 都会让直接 import `src/client/index.mjs` 的 Node 测试（如 `open-settings.test.mjs`）报 `ERR_MODULE_NOT_FOUND`。为保持「客户端 external 只有 baseline 模块、Node 测试零宿主包依赖」：
   - 最终 esbuild `external` 仅为 `['react', 'react-dom']`（两者都在宿主 baseline `PLATFORM_MODULES` 与 `ui-react` `provides` 中），`package.json` `dsh.client` 仅增补 `shortcuts` / `ui-commands` / `ui-context-menu` 三个已在 web-app 组合中的包进 `inject`，不设 `external`。
   - 模态浮层改为 `createPortal` 渲染 `role="dialog" aria-modal="true" data-shortcut-modal="paper-library-quick-open"` 原生结构（与宿主 `useModalLayer` 检测模态作用域的 DOM 契约一致），自带 Esc 关闭、输入法组合态守卫、背景点击关闭与关闭后焦点还原。历史引用胶囊为同风格 `ReferencePill`（带 `onActivate` 时渲染为 `<button>`）。
2. **代码分层**：
   - `src/client/host-runtime.mjs`：零 React / 零宿主组件依赖的纯逻辑（快捷键描述构造与安全注册、`registerCommandSafely` 命令名冲突降级、QuickOpen 状态机与 `parseQuickQuery`、`userText` 纯函数匹配规则、全屏切换守卫）——Node 单测直接 import。
   - `src/client/paper-references.mjs`：论文引用源、popup 选项源、题录格式化、串行请求队列（并发恒 1）+ 8s 查询缓存（60s 项目缓存）+ 429 带随机抖动有限重试。实测解决了首版 `Promise.all` 并发打 `catalog_resource_list` + `project_list` 撞上后端 `jsonRequests >= 2` 准入上限导致 `@Traffic` 空结果的问题。
   - `src/client/host-features.mjs`：React 视图与 `installPaperHostFeatures` 安装器。
3. **关于 `ui-primitives` / `openContent` / `sidebar.right.tab.document.actions` 边界**：
   - `sidebar.right.tab.document.actions`、`ui-primitives` 弹窗替换常规 modal、`openContent` 浮动预览属于 P1/批次 2–3 范畴，本批未引入半成品挂载。内嵌 `conversation.content`（方案 B）按用户确认的默认取舍留作后续可选验证，主线采用方案 A（保留 `paper-chat` 领域引擎与自有外壳 + 公开 `SessionInput` 主对话桥接）。
   - 历史消息引用胶囊的渲染逻辑与点击回调已在 bundle 级单元测试中验证；为不消耗用户真实模型额度，3080 实机未发送真实包含引用 token 的消息（因此未做实机「已发送气泡胶囊」截图，其余能力均已实机验证）。
4. **验证结果汇总**：
   - 单测：客户端/适配器/P0/设置/LaTeX/画板相关批次 373/373、另一组 454 通过 / 0 失败（3 项可选环境跳过），workbench 相关 64/64，新增 `host-features.test.mjs`（含串行队列与 429 恢复）、`adapter-host-features.test.mjs`（真实打包 bundle 在 vm 中模拟宿主服务验证全链路注册与清理）、`p0-interaction-fixes.test.mjs`。
   - 隔离合成资料库 Playwright（`.local/ui-audit/verify-ui.mjs`）：**81/81 通过**。选中操作条最终采用绝对定位叠加在「筛选与管理」`<summary>` 行右侧的方案（主按钮「阅读/编辑/摘要」+ 其余 4 项收进紧邻 `⋯` 菜单），首卡位置保持 `<= 230px`。
   - DSH 3080 真实热载（插件停用→启用）实测：`Mod+/` 原生快捷键弹窗包含本插件命令；`Ctrl+Alt+P` 打开快速选择器且 `>LaTeX` 过滤与 Esc 关闭正常；`/papers` 弹出原生 `popupSelect`（「快捷操作」+「文献库论文」分组、PDF 徽章），选中后右侧栏打开 `?paper=<id>` 资源 iframe；`@Traffic` 检索出真实论文候选（题名·年份 + 作者描述），点击插入带自定义 SVG 图标的结构化 chip；`Ctrl+Alt+L` 打开文献库；LaTeX 顶部固定为 `PDF | DSH 协作 | 版本`、无共享左 rail 双栏，按 `Ctrl+K` 后 LaTeX 保持打开；点 ribbon「批注」开时 `#toolbar-annotation` 显示（高 34px、「自动着色」可见），再点关闭隐藏；论文资源 tab 右键出现「引用这篇论文到当前对话 / 在分栏中并排打开 / 全屏展开退出全屏右侧栏」且 `pageErrors` 为 0。全程只读与新建独立空白会话测试，未发送消息、未修改用户 PDF/批注。
