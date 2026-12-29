# 批次 2 实施计划：容器自适应、统一检查器、列预设与原生菜单/弹窗收口

状态：待实施（前置：批次 1 完成并验证）
依据：`plans/research/01-commercial-reference-managers.md` §4.1–4.5、`04-repo-audit-and-quantitative.md`、`05-host-api-verified-signatures.md`

## 1. 目标

把「库列表 + 元数据 + 标签 + 集合 + 弹窗表单」收敛成符合 Zotero 7 / Paperpile / Notion / Linear 心智的非模态工作台，所有功能保留但不再散落在 6 个 `<dialog>` 与 4 块重叠筛选区里。

## 2. 工作项

1. **`@container` 根容器响应（测 Paper Library 容器宽度，不测 `window.innerWidth`）**
   - 根容器加 `container-type: inline-size`（注意不要把根容器变成会破坏绝对定位子元素/固定定位菜单的布局容器，`contain` 只用 `inline-size` 不用 `layout`）。
   - `<560px`：库视图全宽列表 ↔ 详情整页互换（顶部 `← 返回结果`，保留列表 `scrollTop` 与搜索条件）；筛选进临时覆盖抽屉（不常驻挤压列表）。
   - `560–759px`：Stacked 布局（上列表 ~44% + 下检查器 ~56%，一键上下交换按钮），或用户切纯列表。
   - `760–1099px`：左列表 + 右检查器两栏；集合树收为可开关的 240–260px 覆盖抽屉。
   - `≥1100px`：完整三栏（集合/Tag Selector + 虚拟/分页表格 + 检查器）。检查器上下停靠/交换状态记忆在 `reader:layout`（单一来源，不新增冲突键）。
2. **统一非模态检查器（Inspector）**
   - 常驻头部（折叠所有分区仍在）：题名（点击切 `题名 / 题名+作者年 / CSL 实时引用预览` 三种显示，CSL 走现有 citeproc/CSL 工具不手写字符串）+ 快捷行（读 PDF、复制 APA/CSL 引用、复制 BibLaTeX、DOI 链接）。
   - 纵向折叠分区 + 窄右侧图标锚点轨（锚点点击平滑滚动到对应分区；每分区状态记忆）：
     - **题录**：把现有 `$('metadata-form')` 行内字段迁入或原位挂载（**保留原有 input id 与表单事件监听**，避免破坏 `workbench.js` 的草稿/自动保存/补全链路）；行内失焦保存显示 `已保存 / 保存中…`，空的可选字段折叠进 `+ 添加字段`（字段清单 Pin 记忆），作者单位/分区编辑器折叠子面板完整保留。
     - **组织**：所属阅读项目/集合（下拉 + 明确的 `Move To` / `Copy To` 按钮，不只靠修饰键拖拽）+ 标签面板按三组清晰呈现：`书目关键词 (tags)`、`我的整理标签 (manual_tags)`（含 `hidden_source_tags` 隐藏规则入口）、`批注标签`（聚合当前论文 PDF 批注上的标签，只读标签 + 点击筛选批注列表）。底层字段名完全不改。接入 `organizationUI` 现有标签管理弹窗的**非模态内联版本**，原弹窗仍可打开。
     - **附件与数据**：PDF 主附件、`attach-open` 补充材料、关联数据集（复用现有 `resource-library` / `paper-datasets` 入口按钮，迁移进分区而非复制两套数据请求）。
     - **关联与出处**：`paper-board-open` / `paper-board-new`、相关论文/引用关系（`workspace_related` 只读列表）、出处评级（`catalog-venue-rank` 内联展开卡替代 `showModal`，或原位调用后嵌入容器）。
   - 高级表单非模态化：
     - DOI 输入与 DOI 在线核验候选（现 `#catalog-doi-dialog`）改为检查器/选中条上方的内联展开卡（保留查找 DOI、输入预印本链接、不覆盖已有 PDF 的确认规则）；只有覆盖已有字段值时显示内联对比确认，不弹 modal。
     - 重复条目合并如已有后端能力则接入逐字段 master 选择卡；没有现成后端合并 API 时不新造破坏性合并逻辑（放入后续增强）。
     - 批量元数据修改放入底部批量操作条展开的内联面板（显示「将影响已选 N 条中的 M 条」+ 完成后 Undo Toast）。
   - 弹窗收口：新弹窗用 `ui-primitives` `<Modal>` / `<RiskConfirmation>`（含 `commandId` 提示与默认焦点）；`<details>` 下拉菜单统一点击外部/Esc 关闭（已有 `bindMenu` 复用），「新建阅读项目」从两层嵌套 `<details>` 提升为 `组织` 分区或左树的明确按钮 + 内联输入框（Enter 创建、Esc 取消草稿保留）。
3. **列表增强**
   - 命名列预设 + **单个列管理弹窗/面板**：列显隐勾选、上下移动/拖拽排序、冻结标题列开关；内置 `分诊 Triage`、`精读`、`证据与批注`、`引文与出处`、`默认全列`，用户可另存命名预设。阅读进度用细底线呈现（学 Ethereal Style 但避免整行染色压暗标题）。
   - 行内展开（紧凑列表与宽表均可用）：选中行按 `A`（非输入焦点）展开/收起摘要（3 行截断可展开全文，复用 `paper_abstract_read`）、`Y` 展开文件/附件/数据集、`N` 展开最新笔记摘要。同时提供行悬停与 `:focus-within` 小按钮（不依赖 hover 才能用，键盘 Tab 可达）。
   - 阅读状态/重要度显示为胶囊样式（复用现有状态字段，不改 schema；没有独立 status 字段的按现有 `tags`/收藏/已读数据派生显示，**不虚构不存在的后端字段**——先核对后端字段再映射）。
   - 筛选栏活动条件渲染为可移除 token 胶囊（`标签: x ×`、`项目: y ×`、`有 PDF ×`），多标签 AND/ANY 切换显式可见（先核对 `catalog_resource_list` 支持的筛选参数，后端不支持 ANY 的不伪造切换）。
   - 拖拽到集合/项目默认=添加归属，完成后调 `contextMenus.notify` 带「撤销」按钮执行 `project_unlink`（Undo Toast 用批次 1 的 `notifyUndo` 封装）。
   - 底部勾选批量操作条：勾选复选框后浮现（参考 Mendeley/Linear），切 tab/刷新策略明确（当前已勾选状态不被后台自动刷新清空——修掉 Mendeley 式丢勾选），批量动作支持撤销。
4. **原生右键菜单扩展与 iframe 桥**
   - iframe 内列表行右键：通过 `postMessage`（带 `requestId`、校验 origin 与 source）转发到父页，父页调 `ctx.contextMenus.open({ kind:'paperLibraryPaper', value:{ paperId, title } }, { x, y })`——注意 iframe 的 `clientX/clientY` 是 iframe 内坐标，父页需用 `iframe.getBoundingClientRect()` 偏移换算成视口坐标再调用。
   - 父页菜单贡献增加 `commandId` 关联批次 1 快捷键；右键「隐藏工具栏按钮」按 VS Code 模型把次要图标收进 `⋯` 菜单可勾选恢复（仅调整显隐，不删除 DOM 与事件）。
5. **快速选择器补齐前缀与 iframe RPC**
   - `>` 命令（已有）+ 无前缀论文/命令（已有）+ 新增：
     - `@`：当前聚焦工作台的符号/章节大纲。新增父页↔iframe 请求消息 `paper-library:rpc`（白名单 method：`outline.list`、`search.local`），iframe 侧 LaTeX 返回章节/公式/图片 label（含加粗标题辅助导航项），阅读器返回 PDF 大纲；选择后调用对应跳转。严禁无 method 白名单的任意代码执行 RPC。
     - `:`：跳页码或源码行（`:42` 在 PDF 上下文跳第 42 页，在 LaTeX 上下文跳源码第 42 行；显示当前上下文占位提示）。
     - `?`：列出全部前缀说明 + 快捷键表入口（`ctx.shortcuts` 已进宿主 `Mod+/`）。

## 3. 功能保留核对（本批重点防丢）

- 现有 6 个元数据/DOI/分区弹窗里的**每一个字段**（`edit-title`、`edit-authors`、`edit-year`、`edit-citekey`、`edit-tags`、`edit-journal`、卷期页码出版方、DOI 状态、URL、四个发表/收稿日期、作者单位、`ranking-rows` 文章分区、`edit-type`）在检查器 `题录` 分区必须仍可通过原 id 找到并编辑保存。
- `metadata-draft` 自动草稿与未保存离开确认逻辑不被破坏（跑 `tests-js/workbench.test.mjs`、元数据草稿相关测试）。
- 三套标签字段 `tags` / `manual_tags` / `hidden_source_tags` 写入格式与后端完全一致。

## 4. 验收

- 新增检查器 DOM/状态单测与 `@container` 断点类名单测；扩展 `.local/ui-audit/verify-ui.mjs`（或新增合成库 Playwright 脚本）在 380px、640px、960px、1280px 四档宽度断言无横向溢出、检查器分区可达、`A/Y/I` 行内展开可用、`Move To`/`Copy To` 等价右键存在。
- 定向 `tests-js`（workbench、ui-settings、organization、metadata、annotation-*、reading-panels）全绿。

## 5. 实施收尾记录（2026-12-29 已完成并提交）

### 实际改动文件

- `web/workbench.js` / `web/workbench.css`：非模态统一检查器、命名列预设 + 单个列管理面板、行内 `A/Y/I(N)` 展开、右键项目菜单、容器自适应断点补充（复用 `.library-pane` 的 `@container library-rail`）。
- `src/client/host-bridge.mjs`（新增）、`web/host-bridge.js`（新增）、`src/client/host-runtime.mjs`、`src/client/host-features.mjs`、`src/client/index.mjs`：iframe↔父页受限桥（校验 origin、`src` 含 `/api/paper-library/`、RPC method 白名单 `context.info`/`outline.list`/`outline.jump`/`jump`、响应绑定请求源 window、超时与 signal 取消）；iframe 行右键捕获阶段桥接父页原生 `contextMenus`（坐标换算 `iframe.getBoundingClientRect()`，Shift 放行浏览器菜单）；Undo Toast 父子双向回传；QuickOpen `@`/`:`/`?` 前缀。
- `src/http.mjs`：静态白名单补 `script-loader.js`、`host-bridge.js`、`reader-modes.js`、`latex-log-parser.js`（经 3080 重启后实测 HTTP 200）。
- 测试：`tests-js/b2-inspector.test.mjs`、`tests-js/task-center-bridge.test.mjs`、`tests-js/pdf-handoff.test.mjs` 新增，另更新 `tests-js/script-loader.test.mjs` 等相关测试。

### 实现要点与和原计划的取舍差异

- **检查器不新建独立文件**：直接重构 `#metadata-form` 内部结构，使全部原 `edit-*` 控件 id、`metadata-draft` 自动草稿与未保存离开确认逻辑零迁移保留；所有原字段（作者、年份、citekey、tags、journal、卷期页、出版方、DOI、URL、日期、单位、`ranking-rows`、类型等）均在「题录」等四分区原 id 可达。
- **CSL 实时引用预览**：通过 `api('cite', { ids, format, prepare_metadata:false })` 拉取真实 CSL 服务格式化（不手写字符串，遵守契约），支持 APA 7 与 BibLaTeX 切换、复制与导出 BibTeX；防抖 + 缓存 + ticket 丢弃迟到响应。
- **弹窗策略**：按批次 1 确定的约束，客户端不静态引入 `@deepseek-ai/dsh-client-ui-primitives`（仓库 `node_modules` 未安装该包，静态 import 会让直接 import `index.mjs` 的 Node 测试报 `ERR_MODULE_NOT_FOUND`；`scripts/build.mjs` external 仅保留 `react` 与 `react-dom`）。因此弹窗使用原生 `role="dialog"` + `data-shortcut-modal`（宿主能识别为模态作用域、避免快捷键劫持）；`rankDialog` 与 `doiDialog` 改为检查器内 `.show()` 非模态展开卡而非 `showModal()`。
- **容器查询避免破坏 `position:fixed`**：不给顶层容器新增 `container-type`（避免创建固定定位包含块改变菜单定位），而是复用并扩展 `.library-pane` 已有的 `@container library-rail`。
- **QuickOpen `@` 大纲真实选择器**：LaTeX 取 `#latex-outline button`（含加粗标题辅助导航按钮）；PDF 取 `#paper-outline .outline-tree button:not(.outline-disclosure)`（排除模式按钮与折叠三角）。桥接桥 iframe 按 `lastActiveWin`（最近 `pointerdown`/`focusin` 活动且矩形可见的插件 iframe）优先路由，避免串到后台隐藏的 keepMounted iframe。
- **同时补齐 `sidebar.right.tab.document.actions` 与 `.unpreviewable`**：见 `src/client/pdf-handoff.mjs`（独立会话提前完成，显式点击才导入并打开论文资源 tab）。

### 验证证据

- `tests-js/b2-inspector.test.mjs` 等检查器相关单测通过；合并后与本批全部相关单测合计 279 项中 278 通过、0 失败、1 跳过。
- 自建合成库 Chromium 在 380 / 640 / 960 / 1280px 四档宽度 38/38 断言通过（子代理阶段）+ 合并后 `.local/ui-audit/verify-ui.mjs` **81/81 通过**。
- 3080 实机（重启宿主加载新 `staticFiles` 后）：iframe 行右键弹出宿主原生菜单（含「在右侧栏打开这篇论文」）且 Esc 正常关闭；检查器 4 分区 `inspector-section-bib/org/files/rel`、常驻头部、`#edit-title` 在 `#metadata-form` 内均确认存在；QuickOpen `?` 帮助项显示正常；LaTeX `@` 列出 8 条真实章节/加粗辅助标题，PDF `@` 列出 43 条 PDF 书签大纲。
