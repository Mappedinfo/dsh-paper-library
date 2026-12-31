# Paper Library 当前交接

更新时间：2026-12-30（Asia/Shanghai）。本文件是唯一当前状态入口，不是逐轮聊天记录。

## 1. 接续时先做什么

1. 阅读项目 `AGENTS.md`、本文件；产品说明按需查 [README](README.md)。不要再次加载整段对话或历史归档。
2. 执行 `git status --short --branch`、`git log -5 --oneline`，确认当前源码及他人改动；下面的提交号是检查时基线，不保证下一轮仍是 HEAD。
3. 按用户最新请求选一条工作线，只读对应代码与证据。旧截图或旧失败不能直接当作当前复现结果。
4. 操作 DSH 前检查目标端口、运行进程归属、会话及写入/分析队列。不要用重启整个宿主代替插件热重载。
5. 交付时分别说明：源码、检查、运行中插件、当前浏览器页面、提交、排队、远端推送。它们是不同状态。

历史已移至 [HANDOFF.history.md](HANDOFF.history.md)。该文件约 298 KB，**不应默认读取**；需要旧任务证据时先 `rg -n '关键词' HANDOFF.history.md`，再读取命中附近的小段。npm 安装包未包含历史档案时，请在源码仓库查看。

## 2. 当前任务与实际状态

2026-12-31（v0.7.3 tag/GitHub Release 已补齐 + Discussion #6623 推广主帖已更新至 npm 0.7.3）。① npm `0.7.3` 已由用户在网页 Approve 公开上线（`npm view @mappedinfo/dsh-paper-library version` = `0.7.3`、`latest` = `0.7.3`）；已用 `node scripts/release.mjs --release` 补齐 **`v0.7.3` tag 与 GitHub Release**（`https://github.com/Mappedinfo/dsh-paper-library/releases/tag/v0.7.3`，说明取自 CHANGELOG `v0.7.3` 段），`0.7.3` 发版全流程闭环完成。② 按用户要求原位更新了社区推广页 [Discussion #6623](https://github.com/deepseek-ai/deepseek-harness/discussions/6623)：主稿 `docs/community/showcase.md` 清理过时的「npm 0.2.5 请用源码安装」与失效 `#安装与开发` 锚点，加入 `0.7.3` 已发布亮点（论文专属对话工作区+自动建议、页签默认三格/拖拽/频率布局、批注分组与阅读三态、PDF/LaTeX 预览提速、LaTeX 三通道诊断恢复、DSH 原生交互与双语 i18n、百科补充与类型入库）、现行功能段落更新（文献库/对话/结构阅读/图谱/画板/LaTeX/手写）以及 npm 0.7.3 界面/CLI 安装指引；全部 9 张 `showcase.json` 公开图片 URL 原样保留、`非官方项目` 与 MIT/AGPL/CC BY-SA 许可说明按 `THIRD_PARTY.md` 精确表述。`docs/community/README.md` 增补「主帖更新至 npm 0.7.3（2026-12-31）」说明；英文稿 `showcase.en.md` 与历史评论未改动（不另发重复宣传评论）。执行结果：`publish-discussion.mjs --update` 返回 `ok:true, mode:"updated"`（`updatedAt 2026-12-31T01:54:11Z`，新 `bodySha256 d3569780343a336fd3a81b193c6eea5346683a749b8c1c8a867a5e81d84b9ab6`），随后 `--verify` 返回 `mode:"verified"`；`docs/community/discussion.json` 回执已更新并随提交推送 `origin/main`。`publish-discussion.test.mjs` 15/15 通过，`npm run build:docs`（59 篇）与 `verify:docs-site` 全过。

2026-12-30（**v0.7.3 发版执行中：GitHub 已推送，npm 已进暂存区，待网页 Approve 后补 tag+Release**）。用户指令「提交 推送 发布」：本地 4 笔 UI 改进（`dc75300` 批注卡、`31261ff` 论文对话工作区、`9e80c19` 空对话引导卡、`eee016f` 页签默认收起三格）连同 `0.7.3` 版本升级提交 `3d99bb5`（CHANGELOG 归入 `## v0.7.3 — 2026-12-30` 并附摘要）已全部推送 `origin/main`（推送后工作区干净、`main...origin/main` 同步）。`npm run build` 与 `npm run check:publication`（ok:true、705 文件、0 findings、回执已提交）通过。随后用 `node scripts/release.mjs --npm --npm-strategy=stage` 触发云端 workflow run **`52757533693`**（27 秒 ✔ 全过，零本地 challenge）：日志确认 `+ @mappedinfo/dsh-paper-library@0.7.3 (staged with id 76b0596a-cb9c-4df2-8952-e0d7d4453433)`，`tag latest` 绑定于暂存包，provenance 已写入 Sigstore（`logIndex=4651409248`）。**当前 npm 线上 `latest` 仍为 `0.7.2`**（staged 未公开，`main` 的 `package.json` 已是 `0.7.3`），**`v0.7.3` tag 与 GitHub Release 刻意尚未创建**（本次 dispatch `create_tag=false, create_release=false`）。**下一步（唯一需要维护者本人做的）**：用户在 npmjs.com **Staged Packages** 标签页找到 `@mappedinfo/dsh-paper-library@0.7.3`（stage-id `76b0596a-cb9c-4df2-8952-e0d7d4453433`）点 **Approve** 过一次 2FA 上线；Approve 后在仓库根目录运行 `npm run release -- --release`（不带 `--npm` -> 本地幂等创建并推送 `v0.7.3` tag、用 `gh` 从 CHANGELOG `v0.7.3` 段创建 `Paper Library v0.7.3` GitHub Release，不重发 npm）并用 `npm view @mappedinfo/dsh-paper-library version` 复核为 `0.7.3`。

2026-12-30（阅读侧栏「九宫格」页签改造：默认收起 3 格 + 拖拽 + 自定义/频率布局，本地提交未推送）。用户要求「九宫格默认收起来、默认展示三个，可自己拖动并修改布局，也可按照使用频率自动布局」。实现位于 `web/reading-panels.js`（顶部纯函数 `computeTabPlan(keys, activeKey, layout, availableKeys)` 导出为 `PaperReadingPanels.computeTabPlan`；`tabLayoutState` 持久化于 `localStorage` 键 `paper-library:reading-rail-layout:v1`，字段 `expanded`（默认 false）/`compactCustom`/`customOrder`/`sortByUsage`/`usageCounts`/`cols`；在 `sharedHeader` 工具行新增 `#reading-tabs-expand` 与 `#reading-tabs-layout-menu`（含 `#reading-tabs-cols`、`#reading-tabs-auto-sort`、`#reading-tabs-compact-0/1/2`、`#reading-tabs-reset`），在 `tablist` 委托监听 click 计数频率与 HTML5 `dragstart/dragover/drop/dragend` 重排（drop 后 `compactCustom=null` 使紧凑三格跟随新顺序前三，除非下拉显式指定）；`syncRailTabLayout()` 在 `render()` 内同步 `.tabs-collapsed`、`.is-compact-slot`（CSS 控制隐藏而不动 `tab.hidden` 属性以免与 `render` 冲突）、DOM 顺序（仅顺序不同才移动避免键盘焦点丢失）与菜单值；键盘导航只遍历当前非隐藏槽位；`externalActive` 时强制关闭菜单并完整展示外部页签）。布局下拉采用打开时 portal 到 `document.body`（`.is-portaled` `position:fixed; z-index:1000` + `toggle`/window resize 重定位 + `readingMenu`/`layoutPanel` 双容器外部点击判断 + `dispose` 移除面板，防泄漏），样式追加在 `web/theme.css` 尾部；i18n 词条与 `scripts/desktop-ui-browser-fixture.mjs`（先展开再点 `outline`，可见数断言改 `>=8` 等宽）已更新。验证：新增 `tests-js/reading-rail-tabs.test.mjs`，49 项单测全过、`verify-ui.mjs` 81/81；3080 实机 `.local/ui-audit/verify-rail-tabs-live.mjs` 9/9 通过（含真实 `dragTo` 重排、4 列、默认 28px 紧凑行、菜单视口内可见、零 `pageErrors`），测试结束已点 `恢复默认布局` 保持默认 3 格干净状态。刷新 Paper Library 阅读面板即生效。

2026-12-30（追加修复：空对话区域大空白，本地提交未推送）。用户反馈论文对话右侧栏中间大片空白——因 `#paper-chat-messages` `flex:1` 空对话时仍撑满剩余空间而空态提示很小。修复在 `web/paper-chat.js` `renderHistory`：用 `fragment` 是否有消息计算 `hasMessages` 并对 `list.classList.toggle('is-empty', !hasMessages)`（只用 mock 支持的 `toggle`，不依赖 `createTextNode`）；空态改为 `.paper-chat-welcome` 引导卡（徽标 + 保留原文案 `.paper-chat-empty` + `.paper-chat-welcome-tips` 三条用法 + `.paper-chat-welcome-guide-btn` 开合 `#paper-chat-guide`），`web/theme.css` 尾部追加 `.is-empty` 居中与引导卡样式。37 项单测全过；3080 实机只读验证（`.local/ui-audit/verify-chat-empty-live.mjs`）`msgH 347 / welcomeH 264 / topGap 42 / bottomGap 42`、说明按钮开合正常、`pageErrors: []`，截图 `.local/ui-audit/live-dsh/live-dsh-chat-empty-hero.png`。用户刷新阅读面板即生效。

2026-12-30（「论文对话」专属工作区重构：右侧栏停靠 + 提示 UI + 自动建议模块，本地提交未推送）。用户反馈论文对话弹窗「没优化、缺分区、缺提示 UI、无法到侧边栏、无法利用 DSH 原生对话，希望论文专属对话与自动建议模块」。根因：`reading-panels.js` `show('chat')` 写死打开悬浮 `#reading-chat-panel`（固定约 470px 高、全内容一个大滚动区），`paper-chat.js` 初始化用 `form.prepend` 把 `materialBar`/`summaryRow`/`presetRow`(6)/`prompts`(5) 全塞到输入框上方，导致输入框被挤出悬浮窗，`主对话 ↗`/`放入主输入框` 被埋住；且 `app.js` 创建 `PaperLibraryChat` 时原本漏传 `panels`。改动：`web/reading-panels.js`（在 `libraryRoot` 上 `registerPanel({id:'paper-chat',label:'对话',reading:true})` 注册右侧栏页签并插到 `annotationsTab` 后；`railChatHost` 容器承载 `conversationRoot`；新增 `openConversation({placement})/closeConversation/toggleConversation/setConversationPlacement/getConversationPlacement`，`chatPlacement` 默认 `'rail'` 存 `reader:layout.chat_placement`；`chatPanelVisible()` 让 `visible('chat')`/`onChatVisibility` 在 rail/float/dock 三处都准确，`render()` 只在 `conversationRoot.parentNode===chatBody` 时强制写 `hidden`；`show('paper-chat')` 走 `openConversation({placement:'rail'})` 保证点侧栏页签幂等打开；`closeConversation` 从 rail 关闭时恢复 `railReturnSidebar`/`annotations` 而不关掉整个侧栏；原 `panels.show('chat')`/`close('chat')` 保留纯悬浮语义供既有单测与底部 Dock `mountDockPanel('chat')` 复用）、`web/reading-shell.js`（新增 `paper-reading:restore-dock-chat` 监听，从底部 Dock 切侧栏/浮动前 `restoreDockedNode` 并收起 Dock 防锚点错乱）、`web/app.js`（ribbon `对话` 与 `switchTab('conversation')` 走 placement 感知入口，关闭场景改 `closeConversation`，`PaperLibraryChat.create` 传入前向 `panels` 代理对象与 `onChatPlacementChange` 回调）、`web/paper-chat.js`（纯函数 `suggestQuestions(ctx)` 挂 `window.PaperLibraryChat.suggestionsFor`：按已选材料数/选文/题名主题/最新回复/batch 生成 3 条 `{tag,label,prompt}` 本地建议；DOM 用 `moveChatNode` 防御式移动（兼容 `ui-paper-chat` 极简无 querySelector 的假 DOM）成 header（`.paper-chat-heading-tools`：`主对话 ↗`、`侧栏|浮动` `#paper-chat-place-rail/#paper-chat-place-float`、`#paper-chat-close-panel`）→ `details#paper-chat-guide`（模式与主对话说明 + `#paper-chat-cost-note`）→ `#paper-chat-messages`（`flex:1`）→ `#paper-chat-history-note` → `.paper-chat-sections`（`details#paper-chat-materials-section` 默认 open + `#paper-chat-presets-drawer` 默认折叠含 `prompts`/`#paper-chat-preset-chips`/`#paper-chat-summary-level` 三小标签组）→ 固定可见的 `section#paper-chat-auto-suggest`（`#paper-chat-suggest-list` + `#paper-chat-suggest-refresh` 换一批）→ `form#paper-chat-form`（不再 prepend 任何块，`Ctrl/⌘+Enter` 发送）→ `#paper-chat-auto-row`；暴露 `syncPlacement/suggestions/refreshSuggestions`）、`web/index.html`（给 `#paper-chat-heading`、`#paper-reference-toolbar`、`#paper-chat-auto-row`、`#paper-chat-cost-note` 补 id）、`web/theme.css`（尾部追加全部对话分区 CSS，注意所有 flex 容器都带 `[hidden]{display:none!important}` 保护）、`web/i18n.js`（新词条）。测试：新增 `tests-js/paper-chat-suggestions.test.mjs` 2/2；相关 60+30 单测全过；自建 `.local/ui-audit/verify-paper-chat-workspace.mjs` 合成 Chromium 21/21 检查通过（0 错误 0 `chat_send`）；`.local/ui-audit/verify-chat-live-dsh.mjs` 真实 3080 只读 12/12 通过（`deepseek-flash 已同步`、`#paper-chat-open` 可用、rail 停靠、建议点击只填草稿并已恢复原草稿、位置互切、底部无遮挡、零 `chat_send` 零 `pageErrors`）；`verify-ui.mjs` 81/81。注意：`reader-browser-fixture.mjs`/`sidebar-browser-fixture.mjs`/`floating-windows-browser-fixture.mjs` 三个旧浏览器 fixture 在**到达对话段之前**就因基线既有漂移失败（分别在 `#reader-tool-highlight` 可见性、`fitz-A0` 卡可见、`资料详情` 标题断言），已将其对话段适配为新放置流程但未在本机跑通全程；`tests-js/paper-chat.test.mjs`（后端测试）因 `src/` 引用的宿主 npm 包不在本仓库 `node_modules` 报 `ERR_MODULE_NOT_FOUND` 属基线环境。前端改动刷新 Paper Library iframe 即生效，无需重启 3080 Host。3080 token URL 仍为 `http://127.0.0.1:3080/?token=4x-F-gtBHGShtMpOywFeigHjcAgWscQvHSpawou4M1k`。截图 `.local/ui-audit/live-dsh/live-dsh-chat-rail.png`、`chat-floating-new-layout.png`、`chat-rail-default.png`。

2026-12-30（阅读批注卡组织性重构 + 阅读工具栏分组/去歧义，本地提交未推送）。针对用户圈出「批注功能都列出来了但没组织性」与交互扫查：根因是 `app.js` 基础按钮 + `annotation-editor.js`/`companion.js` `decorate()` 二次注入（备注标题行塞 label+status+expand+ask 四件 flex-wrap 导致 `问 DSH` 随机孤行）+ `theme.css` 旧 `order:1..8` 覆盖硬排 + `编辑` 与 `添加备注` 功能完全重复（都是 `annotationEditor.create('edit') -> focus()` 聚焦同一内联输入框）却被涂成灰底主按钮。改动文件：`web/app.js`（`.annotation-meta-info` 包页码/色点类型/日期；原文 `paintExcerpt` 在 `scrollHeight>0` 且不超 4 行时自动隐藏 `展开原文`；底部改为直接子节点 `.annotation-note-tools` 与 `.annotation-actions`，后者内含两个 `role=group` 的 `.annotation-action-group`（`data-group="knowledge"` 与 `"manage"`，manageGroup 保持 `remove` 紧挨 `copy-source` 前以满足既有兄弟断言）；所有原 `data-note-action` 与文案保留）、`web/annotation-editor.js`（heading 内 `.annotation-inline-heading-info` 包 label+footer、input 后新增 `.annotation-note-cta` 槽、expand 改二态 `添加备注`/`编辑备注` ↔ `收起`、`sizeInput` 自适应高度上限 160px、`mount` 锚点优先 `.annotation-note-tools` 前）、`web/companion.js`（`问 DSH` 挂 `.annotation-note-cta`，无槽夹具回退 `heading`，移动已有节点不重复创建）、`web/theme.css`（删除旧 `order` 覆盖块，新增结构化块样式，尾部补 `toolbar-reader` 子分组分隔与 `#toolbar-annotation summary` 统一右侧 `▾` 箭头）、`web/reading-shell.js`（`percent.placeholder='100%'`、`zoomFit` 文案改 `适宽` 避免两个「全宽」并排；`arrangeControls` 在 `readerTools` 内部生成 3 个带 label 的 `.reader-control-group` 并清理旧空壳，保留 `message`/`reader-find` 在 `#toolbar-reader` 内的 `.closest()` 断言）、`web/i18n.js`（`适宽`→`Fit width`）。测试：新增 `tests-js/annotation-card-layout.test.mjs` 与 `workbench-layout-ui.test.mjs` 分组/幂等测试；定向 53/53；21 文件严格基线差集 0 新增失败；`verify-ui.mjs` 81/81；阅读布局 fixture 9/9、阅读缩放 fixture 8/8。运行中 3080 无需重启 Host（`web/` 静态文件按请求读盘），用户刷新阅读面板或重开阅读页即生效。测试全程用合成库，未改用户 PDF/批注。截图 `.local/ui-audit/live-dsh/card-redesign-full.png`、`card-redesign-1.png`。

2026-12-30（收尾决策：丢弃验证用 `0.7.3` 暂存包，`main` 版本回退对齐线上 `0.7.2`）。用户确认 `0.7.3` 相比已上线的 `0.7.2` 只包含发布工具本身改动、无实质产品改进，决定将云端测试暂存的 `@mappedinfo/dsh-paper-library@0.7.3`（stage-id `dee055c2-b7de-4a8a-a4ee-28fabd2aac5e`）**Reject 丢弃**。因 npm 规定 `npm stage reject` 必须维护者本人 2FA（OIDC 短期 token 无权 reject，本机 npm 11.6.2 也无 `stage` 子命令），Reject 动作由用户在 npmjs.com **Staged Packages** 标签页点击并过 2FA 完成（Reject 后 `0.7.3` 版本号在 npm 不被占用，下次有实质功能仍可用）。本地已将 `main` 的 `package.json`/`package-lock.json` 版本回退为 `0.7.2`，CHANGELOG 的 `v0.7.3` 标题合并回 `## 未发布`（发布脚本与 workflow 改动保留在 `main` 代码和未发布记录中，不回滚），保留两项已验证的基建修复：`repository.url` 规范大写 `Mappedinfo`（通过 provenance 校验）与 `gh workflow run --json` 布尔字符串序列化。已推送至 `origin/main`。下轮注意：若接手时用户已拒绝，用 `npm view @mappedinfo/dsh-paper-library version` 核对线上仍为 `0.7.2`；下次正式发版建议只做一次真实版本升级（如 `0.7.3` 或新小版本），配 `--npm-strategy=stage` 云端免本地 challenge 暂存或按勾选权限直发。

2026-12-30（**Trusted Publishing OIDC + staged publishing 云端实测成功**，`0.7.3` 已暂存待人工 Approve）。用户在 npm 上配置的 Trusted Publisher 为 `Mappedinfo/dsh-paper-library` + `release.yml`（Environment 空），Permissions 仅 `npm stage publish`，初始状态 `Pending validation`（需在 `2027-01-01 04:16 UTC` 前成功发布一次以验证）。本轮过程与结果：① 修复 `gh workflow run --json` stdin 布尔值编码 bug——gh 2.108 的 `--json` 把字段解到 Go `string` 结构体，布尔须先转 `"true"`/`"false"` 字符串由 GitHub API 按 boolean input 强转（`ghWorkflowInputs` 纯函数 + 单测）。② 首次云端 run `52677800769`：OIDC 认证与 provenance 签名已成功（Sigstore 透明日志已上链），但 POST 暂存报 `E422`——`package.json` 的 `repository.url` 是小写 `mappedinfo`，与 provenance 的 `https://github.com/Mappedinfo/dsh-paper-library` 大小写不匹配。已将 `repository.url` 规范为 `git+https://github.com/Mappedinfo/dsh-paper-library.git` 并推送。③ 重试 run **`52677931822` 28 秒全绿通过**（只触发 `create_tag=false, create_release=false, publish_npm=true, npm_strategy=stage`）：日志确认 `npm notice stage package @mappedinfo/dsh-paper-library@0.7.3 has been staged with tag latest`、`+ @mappedinfo/dsh-paper-library@0.7.3 (staged with id dee055c2-b7de-4a8a-a4ee-28fabd2aac5e)`，provenance Sigstore 日志 `logIndex=4642414662`，本地零 npm 登录、零 2FA challenge。④ 脚本小优化：`runNpm` 改为捕获 stdout/stderr 并原样回显，直接从 `staged with id <uuid>` 提取 stage-id 打印完整 `npm stage approve` 命令（不再依赖 OIDC 无权调用的 `npm stage list`）。当前状态：npm 线上 `latest` 仍为 **`0.7.2`**；`0.7.3` 在 **npmjs.com → Staged Packages** 暂存（stage-id `dee055c2-b7de-4a8a-a4ee-28fabd2aac5e`），git `main` 的 `package.json` 版本已是 `0.7.3`（含 CHANGELOG `## v0.7.3` 段），**尚未打 `v0.7.3` tag、未建 GitHub Release**（等用户网页 Approve `0.7.3` 后运行 `npm run release -- --release` 即可只同步 tag+Release 不重发 npm）。`tests-js/release-script.test.mjs` 11/11 通过。另外发现 `scripts/release.mjs` 的 `watch-ci` 取最新一条 run 未按触发时间过滤，自动化里我们改为外部用确切 run id 执行 `gh run watch <id> --exit-status`；后续若要增强脚本 `--watch` 可靠性可加 `createdAt >= 触发时间` 过滤。

2026-12-30（npm `0.7.2` 已发布上线 + 发布流程适配 npm staged publishing）。用户已在本机交互完成 `npm publish`：**npm registry 实测 `@mappedinfo/dsh-paper-library` `version: 0.7.2`、`dist-tags.latest: 0.7.2`**（发布时间 `2026-12-30T04:04:16Z`）。用户配置 GitHub Actions Trusted Publisher 时看到 npm 的 Allowed actions 提示 `npm stage publish is always allowed... Not recommended...`，已核实 npm 官方文档（`docs.npmjs.com/trusted-publishers` 与 `cli/v11/commands/npm-stage`）：该提示是对「Allow npm publish」直发权限的安全建议而非报错；`npm dist-tag` 权限日常发布不需要勾（staged 包 tag 在 stage 时固定、approve 时自动应用）。为使下次 `0.7.3` 实验在两种勾选方案下都能跑通，发布脚本与 workflow 新增 **`--npm-strategy=direct|stage`（别名 `--npm-stage`）与 `--dist-tag`**（默认 `direct`/`latest`；dist-tag 校验拒绝 semver/数字开头）：`direct` 在 CI 用 `npm publish --provenance`（需勾选 `npm publish`）；`stage` 在 CI 用 `npm stage publish --tag <distTag> --provenance`（无需额外勾选，`npm stage publish` 永远允许，CI 零 2FA），上传后自动 `npm stage list --json` 查对应 stage-id 并打印 npm 网页 Staged Packages Approve 指引。CI dispatch 输入新增 `npm_strategy`、`dist_tag` 字符串输入；`release.yml` 安装 `npm@latest` 后校验 npm CLI 版本 ≥ 11.15.0（`npm stage` 最低要求；本机 npm 11.6.2 尚无 `npm stage` 命令）。测试 `tests-js/release-script.test.mjs` 10/10 通过。版本仍保持 `0.7.2`（`0.7.3` 留给下次发版实验）。

2026-12-30（统一 Git 推送 / tag / Release / npm 发布流程，免本地 npm challenge）。新增 `npm run release`（`scripts/release.mjs`）与仅 `workflow_dispatch` 触发的 `.github/workflows/release.yml`（普通 `git push` 绝不触发发布），用法文档 `docs/releasing.md`（已登记进 `docs-site/catalog.mjs` 的 `labels` 与 `scripts/build-docs-site.mjs` 的 `TOPIC_OF['docs/releasing.md']='start'`，文档站总篇数 58→59），约定写入 `AGENTS.md` 与 `CHANGELOG.md` 未发布段。核心行为：① 无参数 `npm run release` 只 `git push origin HEAD:refs/heads/<当前分支>`；② `--tag` / `--release`（后者隐含前者）在本地推分支、幂等打/推 tag、用已登录 `gh`（`gh release create/edit --notes-file -`）创建或同步 GitHub Release（说明默认从 `CHANGELOG.md` 提取对应 `## v<version>` 段并附安装块）；③ `--npm` 默认 `--npm-mode=ci`：本地推分支后用 `gh workflow run release.yml --ref <branch> --json`（stdin JSON 传布尔输入）交给 GitHub Actions 执行，按 **npm publish → tag → GitHub Release** 顺序执行，npm 认证优先走 **OIDC Trusted Publishing + `--provenance`**（workflow 有 `permissions: id-token: write`，未用 setup-node `registry-url` 以免占位 `_authToken` 干扰 OIDC），若仓库配置了 Secret `NPM_TOKEN` 则写 `~/.npmrc` 环境占位符 `${NODE_AUTH_TOKEN}` 自动改用 token——本地完全不需要 `npm login` 或 OTP challenge。也支持 `--npm-mode=local`（本地 `npm publish`，支持 `--otp`）、`--interactive`（TTY 菜单，默认选项 1 只推代码）、`--dry-run`、`--watch`、`--tag-name`、`--force-tag`、`--draft`、`--prerelease`、`--skip-push`、`--in-ci`（workflow 内部调用同一脚本执行具体步骤，逻辑单点维护）。校验：版本与 lock 一致性、tag/分支白名单字符、同名 tag 指向异提交拒绝覆盖（`--force-tag` 除外）、npm 已发布版本幂等跳过继续后续 tag/Release。测试：`tests-js/release-script.test.mjs` 9/9 通过；workflow 3 个 `run` 块 `bash -n` 通过、YAML 解析通过；`npm run build:docs`（59 篇）与 `npm run verify:docs-site` 全过。GitHub 远端本分支已推送含本流程的提交（使 `gh workflow run release.yml` 可直接调度）。**npm `0.7.2` 发布仍待用户在 npmjs.com 包 Settings → Trusted Publishers 做一次网页配置**：GitHub Actions → Organization/user `Mappedinfo`、Repository `dsh-paper-library`、Workflow filename `release.yml`、Environment 留空；配好后直接运行 `npm run release -- --release --npm --watch` 即可发布 `0.7.2` 并自动建 `v0.7.2` tag 与 GitHub Release（或配置 `NPM_TOKEN` Secret 兜底）。

2026-12-30（版本推进至 `0.7.2` 发布）：应用户要求将累积未发布内容统一发布为 `0.7.2`（`package.json` 与 `package-lock.json` 版本同步为 `0.7.2`，CHANGELOG 原 `## 未发布` 条目归入 `## v0.7.2 — 2026-12-30` 并附汇总说明）。`npm run build`、`npm run check:publication`（705 打包文件、0 findings、回执 `docs/validation/publication.json` 更新）、`npm pack --dry-run` 均通过；本版提交连同此前本地领先的提交一并推送 `origin/main`（按近期 `0.7.0`/`0.7.1` 惯例不另打 git tag / GitHub Release）。**注意 npm 本机认证状态**：`~/.npmrc` 中令牌（40 字符）调用 `npm whoami` 返回 **401 Unauthorized**（令牌已失效/过期，非 registry 网络问题），**实际 `npm publish` 结果：失败，退出码 1，报 `E404 Not Found - PUT https://registry.npmjs.org/@mappedinfo%2fdsh-paper-library`**（npm 对无权限/无效令牌的包发布返回 404，与 `npm whoami` 401 一致；`prepack` 构建与本地打包均成功，705 文件、4.9 MB）。GitHub `origin/main` 已推送至包含 `发布版本 v0.7.2` 的提交，npm 远端 `latest` 仍为 `0.7.1`。**待办（仅被本机 npm 登录阻塞）**：用户需在本机执行 `npm login`（浏览器完成登录，账号 `wsqstar`）或将新的有效 granular/automation 发布令牌写入 `C:\Users\Admin\.npmrc` 后，在本仓库根目录直接运行 `npm publish` 即可（无需再改版本号或重新提交；发布后可用 `npm view @mappedinfo/dsh-paper-library version` 核对为 `0.7.2`）。另：修复了先前本地 `.npm-cache` 内损坏的 `@esbuild/win32-x64@0.25.12` tarball（内含 65KB 残缺 `esbuild.exe` 导致 `spawn EFTYPE`）——已用 registry 新拉取的官方 tarball 替换为完整 10,617,344 字节二进制（`--version` 验证 `0.25.12`），后续若再遇 `esbuild` EFTYPE 需重新在线拉取该包并清理 `.npm-cache` 对应缓存项。

2026-12-30（LaTeX 竖屏多页预览窗口、Blob LRU 缓存与批量预取；本地提交未推送，版本保持 `0.7.1`）。用户反馈竖屏下 LaTeX PDF「同时最多展示 3 页、一点点加载」——根因是 LaTeX 右侧预览用的是 `latex-workspace.js` 内独立分页窗口（写死 `MAX_RENDERED_PAGES=3` 且滑出窗口即 `revokeObjectURL` 删缓存），与上一轮优化的主阅读器 `pdf-reader.js` 是两套实现。改动：① `pdfNearby` 改为视口感知动态行窗口（覆盖全部可见行+余量，单页上限 10 行、双页上限 8 行），出窗不立即 revoke，改由 48 页压缩 PNG Blob LRU（`rendered`）统一有界管理。② 新增 Python `latex.py` `pdf_page_batch`（`latex_pdf_page_batch`：`pages` 1–4 个不重复整数，单进程单 PDF 会话一次渲染，12 MiB PNG 预算 `next_pages` 游标，单页 `ValueError` 隔离 `{page,error}`，与单页位图逐字节一致），`src/bridge.mjs` `latexActions` 与 `workerTimeout`（30s）已接入。③ 前端调度：目标页直发单页（`pdfRasterTasks` 按 `cacheKey` 单飞去重、显式跳页可越过非直发批次另起直发任务、被动滚动复用在途批次请求），邻页预取合批且 `MAX_RASTER_BATCHES_IN_FLIGHT = 1`（后台最多占 1 个 `/api` `jsonRequests` 名额，避免挤爆 2 槽全局准入造成设置/批注 API 429）；批次发送前剔除 `rendered` 已命中或被 `superseded` 的 job；后台遇 429 零重试让位并把仍处 `loading` 的阶段归位 `idle`（绝不覆盖 `failed`），前台目标页 429 退避前后均检查 `isStillNeeded`。④ 修复了中途引入的「历史版本目标页误调当前 `latex_pdf_page`」bug（`source.kind === 'version'` 优先分支）。验证：`tests-js/latex-panel.test.mjs` 99/99、相关 JS 回归 69/69、Python 定向 11/11 通过；`scripts/latex-desktop-fixture.mjs` 已适配批量请求（同时统计 `latex_pdf_page_batch` 展开页码）与 10 行窗口上限、批注后先点回 `#latex-tab-pdf`——合成真实三引擎编译 fixture 前 7 项预览/批注检查全过，后续 SyncTeX 步骤因本机 TinyTeX 未安装 `synctex.exe`（`shutil.which` 与 TinyTeX bin 均无）报「找不到 synctex」未执行；基线在 `lualatex` 设置保存菜单处亦有独立时序抖动。3080 已重启（新加载 `bridge.mjs`），**最新 token URL：`http://127.0.0.1:3080/?token=4x-F-gtBHGShtMpOywFeigHjcAgWscQvHSpawou4M1k`**（启动脚本 `.local/ui-audit/restart-dsh-3080.ps1`，原始日志 `C:\Users\Admin\AppData\Local\Programs\dsh-dev\dsh-web-stdout.log`）。真实 109 页 `review/main.tex` 只读实测（1389×2506、DPR 1.5、预览高 2322px）：窗口常驻 5–6 行，下滑 4 段与回顶各点可见页 100% `ready`，`revokeObjectURL` 0 次、重复渲染请求 0 次、`pageErrors` 0；冷加载首屏可见页全就绪 882ms。截图 `.local/ui-audit/live-dsh/latex-portrait-top.png`、`latex-portrait-back-top.png`；全程未写用户 PDF/批注、未触发模型。
- **环境事故教训（已完全修复，切记勿再犯）**：清理临时 `git worktree` 时对其中的 `node_modules` 目录联接执行了 `rmdir /s /q`，穿透删掉了仓库 `node_modules` 部分包文件、`lib/` 以及 harness 源仓的 `atomic-write/lib`、`vendor/cordis/lib`、`vendor/include/lib`（及 cordis 3 个已跟踪文件）。恢复步骤已完成：仓库执行 `npm ci --cache .npm-cache --prefer-offline --no-audit --no-fund` 并重建 5 个 `@deepseek-ai` harness 包目录联接（`schemastery`→`vendor/schemastery`、`dsh-tools`→`packages/core/tools`、`dsh-llm`→`packages/llm/llm`、`dsh-home-paths`→`packages/util/home-paths`、`dsh-atomic-write`→`packages/util/atomic-write`），harness 内 `tsc -b` + 根目录 `tsdown --config-loader native --env.DSH_BUILD_FACE host` 恢复缺失 `lib` 并 `git checkout` 恢复 3 个已跟踪文件（当前 `deepseek-harness` `git status` 干净），仓库 `npm run build` 重建 `lib/`。验证 `local-state`/`bridge`/`http` 模块导入正常、3080 重启后实机正常。**以后绝不对含 junction 的目录用 `rmdir /s /q`，删 junction 只删链接本身或用 `git worktree remove` 前先去掉自建联接。**
2026-12-30（阅读模式 PDF 与侧边栏缩略图性能优化，本地提交未推送，版本保持 `0.7.1`）。前端 `pdf-reader.js` 常驻 DOM 页预算改为单页 8 / 双页 12（加载优先级窗口与常驻窗口解耦，只在超容量时按距视口距离淘汰，跳页保留旧页直到新页装好），加前端 28 页/36 MB 位图缓存；HTTP 层新增 `src/page-render-cache.mjs`（40 项/48 MB LRU，PDF size+mtime+inode 指纹自动失效 + 批注等写入动作主动清论文缓存，作用于 `page`/`paper_thumbnails`/`annotation_preview`）。新增批量缩略图 Python 动作 `paper_thumbnails`（`limit` 1–24、`max_edge` 128–512、单页 ≤512 KiB 无批注只读），单次 Python 进程渲染一批；`bridge.mjs` 中后台低优先级（cooldown 250 ms）让位主阅读页。前端 `paper-outline.js` 分批拉取并缓存最多 200 个 `<img>` 元素，切组复用零重拉；`pdf-reader.js` 的 `request()` 与缩略图批次增加 429/WORKER_QUEUE_FULL 有界退避重试（HTTP `jsonRequests>=2` 的全局 2 并发 429 规则保持不动）。批注矩形预览缓存升至 32 张/10 min。**3080 因修改 `http.mjs`/`bridge.mjs`/Python 代码已按原脚本重启**，最新 token URL：`http://127.0.0.1:3080/?token=hgzdxzyqnKyLU3kfES7vFjp6RRPTLVqhbaiLiEFhei0`。实测（只读，未改用户 PDF）：冷页 473–759 ms → 缓存命中 6–10 ms；24 张批量缩略图冷渲染 1.32 s（旧逐页 6 张需 2.68–2.89 s），缓存批次 15 ms；真实滚动下翻再回翻旧页零重发请求且不销毁占位；缩略图首批 261 ms 出图、切组返回零请求。

2026-12-30（修复 Issue #11；仅处理作者为 `wsqstar`、仓库角色 `MEMBER` 的开放 Issue；`chenjiajungithub` 的 Issue #1 角色 `NONE` 未处理）。问题：通过 DOI 或文章链接导入时，Crossref/落地页题录与下载 PDF 标题不一致，`importPDF` 只追加警告后仍以 PDF 本地解析结果作为 `ok:true` 记录入库，导致请求的 DOI/URL 丢失、错配论文进入有效记录。修复：`src/import-pdf.mjs` 在远端题名存在且无法与 PDF 解析题名匹配时（包括 PDF 自带 portable metadata 的情况）不再关联该 PDF，改为仅导入白名单远端题录并保留 DOI、URL、作者等字段；返回 `acquisition.status:'metadata_only'`、`pdf:false`，记录持久化 `acquisition.metadata_identity.status:'unmatched'`、`acquisition.pdf_attachment:'blocked_mismatch'`、`acquisition.review_required:true` 与「未关联该 PDF，仅保存远程文献资料」警告。直接提供的本地 PDF 及未匹配引用 DOI 的既有本地保留/待核验路径未改，相关 provenance 也标注 `review_required:true`。验证：`tests-js/import-pdf.test.mjs` 10/10、`tests-js/intake-flow.test.mjs` 8/8（新增合成 DOI + 临时库集成回归，确认错配 PDF 不入库、DOI/URL 保留、从库中读取仍为 metadata-only）；`tests/test_core.py` 50/50；扩展定向测试 78/79（唯一失败为 `paper-fetch.test.mjs` 既有 Windows POSIX `0o600` 模式位断言 438 !== 384），额外导入相邻测试中 `resource-import`/`http` 通过，`ui-intake` 的 7 项为既有测试夹具缺 `PaperEncyclopedia`、`adapter` 1 项为既有 Windows 路径断言，均与本改动无关。`npm run build`、`npm run build:docs`（58 篇文档）与 `npm run verify:docs-site` 全部通过。版本保持 `0.7.1`，未发布 npm；本轮改动连同此前本机领先的 5 个提交一起推送 `origin/main`，Issue #11 验证后回复并关闭。

2026-12-29（批次 2–4 与路线图 P1–P3 完成，基于批次 1 本地提交 `702896a`；批次 1 与批次 2–4 均未推送远端，版本保持 `0.7.1`）。按 `plans/README.md`、`plans/batch-2..4` 与用户确认的默认取舍（不强推左侧全局图标栏；AI 走方案 A 保留 paper-chat 快照账本/24k 预算/回复写回标准 PDF 批注并桥接主对话；功能只多不少）完成合并：

- **批次 2（库/检查器/QuickOpen）**：`web/workbench.js/.css` 在 `#metadata-form` 内实现非模态统一检查器（常驻题名/题名+作者年/CSL 引用预览头部 + 题录/组织/附件与数据/关联与出处 4 个 details 分区、三套标签分组、项目归属加入/移动/移出带行内撤销、rank/DOI 改为检查器内非模态卡，所有原 `edit-*` id 与 metadata-draft 保留），列预设（分诊/默认完整[原 15 列初始默认]/精读/出处与引文）+ 单列管理面板，行内 `A/Y/I(N)` 展开。`src/client/host-bridge.mjs`（父页）与 `web/host-bridge.js`（iframe）实现受限桥（origin/iframe src/方法白名单：context.info、outline.list、outline.jump、jump；iframe 行右键转父页 `contextMenus.open` 带 `getBoundingClientRect` 坐标偏移，Shift 保留浏览器菜单；Undo Toast 互传）。QuickOpen 补齐 `@`（LaTeX `#latex-outline button` 含加粗辅助导航，PDF `#paper-outline .outline-tree button:not(.outline-disclosure)`）、`:`（`:42` 或 `:main.tex:42`）、`?` 前缀。
- **批次 3（阅读三态/AI/LaTeX）**：新增 `web/reader-modes.js`（`read/locked/lens` 纯状态机），`reading-shell.js`/`pdf-reader.js`/`reading-panels.js` 支持 Keep-active 别针胶囊与 Esc 分级解锁、镜头态强制不写批注（`isLensActive` 且 autoMarkup 关闭）、选区条 `S/A/D` 与快捷动作、去白边适应 `#reader-fit-smart`、底部上下文 Dock、点高亮 `softReveal` 不强切左栏。**修复真实 bug**：`pdf-reader.js` `goTo` 后 `updateWindow` 原先按 35% 视口探针把 `#page-number` 回写成相邻页（跳 1 落 3），现 `jumpTarget`/`priority` 非空时锁定目标页。`paper-chat.js` 顶部材料 chips + 24k 预算条 + 作用域下拉，选材料立即展开聚焦不盲发，所有 Prompt 预设与 Brief/标准/Deep Dive 只填草稿。翻译支持 Pin（≤3）/Concat、「加入生词本」（manual 零模型，Ctrl+Shift+Enter 继续录）与「写入批注备注」。LaTeX 后端 `compile_project` 增 `stop_on_first_error`/`clean_build`/`draft_mode` 与 `pdf_updated`/`pdf_built_at`/有界 `log_excerpt`，前端新增 `web/latex-log-parser.js`、三通道状态（部分 PDF/上次好 PDF 胶囊）、Logs 覆盖在 panePdf 上方的绝对定位覆盖层、F8/Shift+F8 + `#latex-diagnostic-peek`、四种恢复卡（切 XeLaTeX/清缓存/遇错即停/字体库级 fonts 指引，不自动改 .tex）、自动编译 3 败熔断、SyncTeX 过期提示、`#latex-focus-mode-toggle` + `Ctrl+Shift+M` 与窄屏 `代码|PDF|日志(n)` 单表面。
- **批次 4（画板/图谱/拆包/React 外壳）**：画板底部情境 dock + `⋯` 固定自定义、Delete 只移板内实例 + 7s 撤销（不删库论文）、`Ctrl+P` 板内搜索飞相机（仅画板焦点上下文）、Shift+1/Shift+2、<30% 语义缩放（存储仍 clamp≥0.2）、`#board-link-direction` 4 档；修画板 CSS 网格避免 `.detail-pane` 弹出挤压画布。图谱确定性 SVG 布局、本文默认 depth=1、`external_reference` 库外节点默认隐藏可开关、单击不抖不跳 PDF、双击/Enter 打开、`图|表` 切换；雷达密度下拉。`web/index.html` 脚本放入 `<template id="paper-script-manifest">`，外部 `web/script-loader.js` 按 `?view=` 过滤 `data-views`（8 个 LaTeX 脚本仅 library/latex 加载），无内联脚本兼容 CSP；实测画板视图 57 脚本 1.86MB 对比库主页 65 脚本 2.86MB 省约 1.0MB（35% JS）。新增原生 React 任务中心 `src/client/task-center.mjs`（挂 `shell.overlay` list 槽，被动观察已有 pending-import-chip，零额外轮询）、`settings.mjs` 增加 `settings.section.icon` 与 `plugins.bundle.config`、新增 `src/client/pdf-handoff.mjs` 挂 `sidebar.right.tab.document.actions`/`.unpreviewable`（本地 PDF 显式点击才幂等导入复制并开 `PAPER_ID` tab）。**刻意未做/长期演进**：列表与检查器主体保留已验证 DOM 未整表 React 化；未静态 import `ui-primitives`（仓库未装该依赖，external 仍仅 react/react-dom，弹窗用原生 `role="dialog"` + `data-shortcut-modal`）；未做 gutter 红点、Lock PDF 开关、编译卡单卡一键 AI 修复（DSH 协作页签 AI diff 保留）与 Sioyek 悬停 Overview/画板虫洞按住预览（已在各 plan 收尾如实记录为可选后续项）。
- **测试与实机数字**：相关 13 个测试文件 279 项 278 通过 0 失败 1 跳过；`test_latex_build_b3.py` 7/7、`test_latex.py` 28 过 2 基线 Windows 权限失败；全量 `node --test tests-js/*.test.mjs`（2265 项、2135 通过、113 失败）在 **外部非 Git 工作树 `TEMP=E:\dev\.tmp-tests`** 下与基线 266/255 失败集差集**新增失败为 0**（教训：把 TEMP 指到仓库内 `.local/tmp` 会让「拒绝输出到 Git worktree 内」的安全测试误报 ~20 项失败）。`verify-ui.mjs` 81/81；reader-layout fixture 8/8（需 `PLAYWRIGHT_MODULE="file:///.../.local/ui-audit/pw-shim.mjs"`，脚本内已关掉手动选词测试前的默认自动着色）；board fixture 34/34、errors:[]（`docs/validation/board-browser.json` 已更新）。`npm run build`、`npm run build:docs`、`npm run verify:docs-site` 通过。
- **DSH 3080 运行环境已重启（重要交接）**：原 PID 38268 是 12-28 19:42 启动的进程，Node ESM 模块缓存使「插件页停用→启用」**不会重新求值** `src/http.mjs` 的模块级 `staticFiles`，导致新 `index.html`（每次 readFile 读盘是新的）引用 `script-loader.js` 时 404、整页脚本不执行且看似「空库旧壳」。已备份原 `dsh-web.log.before-b234` 并按原 PowerShell 启动脚本（Medium Node `C:\Users\Admin\AppData\Local\Programs\dsh-dev\node-v26.15.1-win-x64`、`DSH_HOME=E:\dev\.dsh-home`、cwd `E:\dev\deepseek-harness`、`pnpm dsh web --no-open --port 3080`）重启。重启后新 token URL 为 `http://127.0.0.1:3080/?token=xI-Ya8_tq45ajFeuad2wymzeRVS65_JxxWMAu2ZWZgs`（用户旧标签若需认证可用此 URL 打开；旧 cookie 若失效亦同）。Playwright 登录态保存在 `.local/ui-audit/live-dsh/storage-state-b1.json`。重启后实机验证：4 个新静态脚本 HTTP 200、插件详情页显示同一 Paper Library 配置卡、iframe 行右键弹原生菜单、LaTeX `@` 列出 8 章节、PDF `@` 列出 43 书签、`:` 精确跳第 2 页、Keep-active 锁定胶囊 + Esc 解锁、去白边切换、检查器 4 分区均通过，pageErrors 为 0，未写入任何用户 PDF 批注；测试多开的 Slides 标签已清理（保留文献库/开始/LaTeX 工作台及原有诊断标签）。

2026-12-29（批次 1：P0 交互修复 + 充分利用 DSH 宿主能力，基于 `3d13508`；调研报告归档在 `plans/research/`，多批次计划与默认架构决策在 `plans/README.md` 与 `plans/batch-1..4-*.md`）。用户批准全部采纳对标方案、按默认取舍分批实行、功能只多不少。**本批已完成并验证**：

- `web/` P0（详见 `tests-js/p0-interaction-fixes.test.mjs` 与 `docs/workspace-navigation.md`）：`Ctrl+K`/`Ctrl+F` 输入框与 LaTeX/画板守卫（`app.js` 的 `shouldHandleGlobalSearchKey`、`reader-search.js` 的 `shouldHandlePdfSearchKey`）；画板单节点选中时工具字母优先切工具且保护 IME 首键、两段 Esc；批注 ribbon 开关不再因 `switchTab('reader')` 隐藏 `#toolbar-annotation`（`reading-shell.js` 按 `panels().visible('annotations')` 或当前非 select 标注工具计算 `surface`）；宽表与紧凑列表「阅读/编辑/摘要」放在 `.catalog-selection-bar` 绝对定位叠加于「筛选与管理」summary 行右侧（其余 4 项在紧邻 `⋯` 菜单，不占额外行高），宽表 `Enter` 打开/`Space` 选中/非交互区双击打开；LaTeX `tabSpecs` 固定 `PDF / DSH 协作 / 版本`、不再注册 `latex-ai` 到共享 rail（`writingPanel`/审阅/提案 diff 留在右侧 `paneAi`），媒体经左侧媒体树 `openMedia` 在 `paneMedia` 显示；批注草稿稳定键 `annotation-edits:<paperId>` 幂等迁移旧 UUID 键并合并多窗口其它草稿；伴学开关只走 `api('settings_update', {patch, expected_revision})`（409 CAS 冲突取 `settings_get` 重试一次并回滚失败乐观更新）；恢复快照 `setSide(..., {persist:false})`；`#export-library` 留在 `.shelf-actions` 原位并另加 `#settings-export-library` 与 `#ribbon-export-library` 入口；删除全部 `#ribbon-language` 引用。嵌入态 LaTeX（`#latex-host-fullscreen`）与画板（`#board-host-fullscreen`）的 `⤢` 按钮发 `paper-library:sidebar-fullscreen` 给父页切宿主全屏。
- `src/client/` 宿主能力：esbuild `external` 仅为 `['react','react-dom']`（不要用静态 import 引入 `@deepseek-ai/dsh-client-ui-primitives`，本仓库 Node 测试未安装该包会 `ERR_MODULE_NOT_FOUND`）。`package.json` `dsh.client.inject` 新增 `dsh-client-shortcuts`、`dsh-client-ui-commands`、`dsh-client-ui-context-menu`。新增文件：`host-runtime.mjs`（纯逻辑：shortcuts/command 安全注册降级、QuickOpen 状态机、`userText` 规则、全屏守卫，Node 可直接测）、`paper-references.mjs`（`PAPER_SOURCE='paper-library-papers'`，`@` 分组/项目 `drill` 与 `header` crumb、**单并发队列+8s 查询缓存+429 随机抖动重试**——后端 `/api` POST 有全局 `jsonRequests>=2` 准入上限，客户端绝不可并发打多路请求）、`host-features.mjs`（React 模态浮层 `role="dialog"` + `data-shortcut-modal="paper-library-quick-open"` + `ReferencePill`、chip SVG 图标槽、右键菜单贡献、安装器 `installPaperHostFeatures`）。5 张 guide 补齐 `id` 与 `commandId`；iframe `minHeight:0`；`open-pane` 改为 `openResource(paperTabAddress(id), {kind:paperTabKind, preferNewPane:true})`（新入口不再写 `params.paper`，仅保留兼容读取）；`appendConversationDraft` 改用 `ctx.conversation.input.requestDraftInitialization(binding, {prompt, whenDraftExists:'append'})` + `input.insertReference`（允许 `plain`/`claimed`，拒绝 `adjudicating/submitting/sending`），跳主对话不再 `openTab('paper-library')` 抢右侧栏、不等 React composer mount；冻结引用 `openReference` 优先投给已可见就绪阅读器，否则开该论文自己的资源 tab 并在 iframe `ready` 后投递；`AnnotationReferenceInspector`/`BoardReferenceInspector` 只在 `input.occurrences` 或 `draft` 含该 `ref` 时显示；批注/画板 `@` recent 身份（仅 token+label）持久化 `localStorage` 支持 `refreshAfter`；`ctx.contextMenus` 注册 `paperLibraryPaper` 与 `tab` 菜单（含必填 `failureLabel`）。
- 验证：`npm run build` 通过；定向客户端/P0/UI 单测 373/373 及另一组 454 通过 0 失败（3 跳过），workbench 相关 64/64；隔离合成库 Playwright `.local/ui-audit/verify-ui.mjs` **81/81 通过**；`build:docs` 与 `verify:docs-site` 通过（若回执时间戳变化随提交更新）。在 DSH 3080 经插件详情「停用插件→启用插件」真实热载后 Playwright 实测（存储态 `.local/ui-audit/live-dsh/storage-state-b1.json`，脚本 `.local/ui-audit/verify-batch1-live.mjs`、`verify-batch1-followup2.mjs`、`diag-reader-clean.mjs`、`verify-tab-menu.mjs`）：`Mod+/` 含本插件快捷键、`Ctrl+Alt+P` 快速选择器过滤与 Esc 正常、`/papers` 原生弹窗选中开论文资源 iframe、`@Traffic` 出真实论文候选且插入带 SVG 图标 chip、`Ctrl+Alt+L` 开文献库、LaTeX 固定三页签且 `Ctrl+K` 后仍保持打开、批注工具栏开/关显隐正确、论文 tab 右键含 3 个新菜单项，`pageErrors` 均为 0。未发送任何模型消息（历史气泡胶囊只做了单测未做实机发送）、未改用户 PDF/批注；已关闭测试多开的 LaTeX/Slides 宿主 tab（右侧栏保留主库与打开的论文 tab）。

2026-12-29。为已有百科词条新增「AI 补充与完善」：`src/encyclopedia.mjs` 新增 `encyclopedia_enrich {id,expected_revision,mode?:'web'|'knowledge'}` 与 `encyclopedia_supplement_remove {id,supplement_id,expected_revision}`，`src/http.mjs` 的 API 分发白名单同步加入两个动作。补充以独立 `supplements[{id,text,references,generation}]` 追加，原 `definition`、`sources`、顶层 `references`、`author`、`kind` 与人工内容不被覆盖；别名仅增量合并；每个词条最多 6 条；修订号过期在调用模型前返回 `STATE_CONFLICT`；`web` 模式要求可核查来源并对应引用，`knowledge` 模式明确未联网。人工编辑 `encyclopedia_put` 保留已有补充；搜索同时匹配补充正文。`web/encyclopedia.js` 在词条操作行新增「AI 补充与完善」，补充表单词条字段只读；每条补充显示「AI 补充 · 联网检索|模型知识 · 待核对 · 日期」、正文、生成说明、独立「参考来源」与「移除这条补充」，移除后刷新且保留原正文。顺带修复最新设计提交后全局语言页顶栏重新显示的问题：`web/language-learning.css` 中 `body.language-focused` 对 `.topbar/.workspace/.site-header/.site-foot` 的隐藏声明改为 `display:none !important`，覆盖后加载的 `:root[data-theme] .topbar { display:grid }`。验证：154 项定向 Node 测试通过（含新增 2 项后端补充／限制测试与 1 项界面回归）；真实 Chromium `scripts/language-workspace-browser-fixture.mjs` 14 项通过（4 次本地生成替身、零外部请求、零浏览器存储写入、11 张截图，含已有词条补充后刷新保留、900×1500 竖向与 430×900 窄屏）；`npm run build`、`npm run build:docs`（58 篇文档）与 `npm run verify:docs-site` 全部通过。版本保持 `0.7.1`，未发布 npm；改动随本轮提交并推送至 `origin/main`。

2026-12-29（追加反馈修复，本地提交、未推送，承接已推送的 `a0d8fc2`）。用户在 3080 反馈两处问题：(1) `SOCH5000-1` LaTeX 编译失败 `ctex-fontset-fandol.def:100 Package fontspec Error:`（`latexmk` 退出码 12）——根因是模板显式写了 `fontset=fandol`，而 Fandol 作者 2026-11-23 撤下字体、CTAN 移入 obsolete、TeX Live 2026 删除了 `fandol` 包（`tlmgr install fandol` 报包不存在；默认 `mirror.ctan.org` 在本机直连超时，清华 TUNA 镜像可达）。为**不改用户 `.tex` 原稿**并把字体内核修好：已将官方 CTAN obsolete 归档的 6 个 Fandol `.otf` 放到资料库字体目录 `E:\dev\.dsh-home\paper-library\fonts\opentype\fandol\`；插件 `src/dsh_paper_library/latex.py` `_compile_env(library)` 自动把 `<资料库>/fonts`（递归 `//`）前置拼入 `OPENTYPEFONTS`（默认列表取自 `Path(_latexmk()).parent/kpsewhich --var-value=OPENTYPEFONTS`，绝不覆盖默认列表导致 Latin Modern 丢失），并在 `TEMP`/`TMP` 或 `TEXMFVAR` 真实写入探测失败时自动回退到 `<资料库>/.paper-library/tmp` 与 `texmf-var`（解决沙箱/低完整性下 `xdvipdfmx` 返回 `0xC0000409` / latexmk `Can't spawn` 的问题）。同时 `_parse_errors` 拼接 TeX 换行断开的 fontspec 原因，缺字体时 `warnings` 给出可执行提示。(2) LaTeX 侧栏顶部重叠——`body.latex-focused .reading-sidebar-header` 原固定 `height:43px` 与 3×3 页签网格冲突；现 `latex-workspace.css` 与 `theme.css` 改为头部 `flex-wrap:wrap; height:auto`，图标按钮行在上、3×3 页签网格独占下方整行；LaTeX `mono` 字体栈补 `'PingFang SC','Microsoft YaHei'` 消除中文注释宋体点阵回退。
- 追加第 3 条反馈「章节不渲染章节」：`SOCH5000-1.tex` 源码里 `\section/\subsection` 数量为 **0**（标题全是 `\noindent\textbf{...}\par` 手写加粗行；之前看到的 Introduction 等 43 项树是阅读 PDF 自带书签，不是源码章节），`latex_outline` 只返回 1 个文件事件 + 未引用 README.md，界面按原逻辑如实渲染了文件节点。现 `web/latex-workspace.js` 在 `loadOutline` 检测到 0 个 `kind==='heading'` 事件时，通过只读 `latex_read` 拉主文件源码并用纯函数 `extractBoldHeadingLines`（严格匹配整行独立 `\textbf{...}`，忽略 `%` 注释、句中粗体、文档外与 `\end{document}` 后内容）生成可点击 `sourceButton(..., 'heading')` 跳行项，顶部加说明、底部 `navHint` 标明「加粗标题辅助导航（非 \section 书签）」；有标准章节时完全不触发。实机点击 `Who gains, and who carries the risk?` 跳到 `SOCH5000-1.tex:114` 且 `.cm-activeLine` 精确匹配该行源码，截图 `.local/ui-audit/live-dsh/20b-bold-fallback-full.png`。
- 验证：新增 `tests/test_latex.py` 3 个纯单测与 `tests-js/latex-panel.test.mjs` 3 个单测通过（`latex-panel.test.mjs` 97/97 全绿；`test_latex.py` 仅 2 个既有 Windows 限制失败：0o644 权限位断言、`WinError 1314` 无符号链接特权）；`npm run build` 与 `build:docs`/`verify:docs-site` 通过。隔离合成库 `verify-ui.mjs` 复跑 **81/81 通过**。真实 DSH 3080 无需重启（Python worker 每次编译新进程、CSS/JS 刷新 LaTeX 页签即生效）：在真实界面点击「编译」已成功为你的 `SOCH5000-1` 生成 `SOCH5000-1.pdf`（5 页，约 1.5s，`SyncTeX 已核验`，预览正常显示，底部无退出码 12）；LaTeX 侧栏 `outside` 越界按钮为 0，阅读侧栏 3×3 页签与图标行无重叠。验证截图在 `.local/ui-audit/live-dsh/16*.png`、`19*.png`、`20b-bold-fallback-full.png`。本轮三处修复在本地提交中、未推送（上一轮 `a0d8fc2` 已推 GitHub）。

2026-12-29（UI 设计三阶段重构，工作区改动，**未提交、未推送**；版本保持 `0.7.1`）。按用户确认的阶段 0/1/2 计划完成 DSH 原生视觉收敛：默认 `ui_palette:'system'`、划线轨迹默认关闭、LaTeX 路径字体默认 `'mono'`；个性配色块去掉全部 `--dsw-* !important`（宿主桥接内联变量始终优先，仅保留纸面微调），删除 3px 顶条、彩色功能按钮和选中左绿条；`theme.css` 移到样式表最后（Pages `site/library` 相对顺序同步）。主题桥接新增 6 个 `--dsw-radius-*`、`--dsw-corner-shape`、`--ds-font-family-code`（`theme.js` 按 token 类型校验，`status:'unavailable'` 保留最后宿主主题防后台切回闪白）。布局：单行品牌/当前论文/右侧操作栏 + `.topbar-context`，「库/阅读/本文图谱」为 `.view-tab` 下划线，「批注/对话」为 `.panel-toggle` 软块无下划线（点击面板开关不再篡改主视图 `state.tab`）；顶栏实际高度用 ResizeObserver 同步 `--workbench-height`；右侧「更多工具」「更多操作」「工作台」菜单固定可达；侧栏 9 页签用短标签 + 3×3 网格零叠字；`workbench` 保留 `isTable()` 库主页语义并新增 `wideTable` / `setCatalogLayout`（库主页默认紧凑列表、宽表按需切换不意外开 PDF），库主页筛选默认折叠、首行卡片约 215px；窄屏 rail 抽屉覆盖不压 PDF，LaTeX 进入默认不开共享侧栏；批注卡用 `display:contents` + `order` 去掉 44px 通栏「编辑」，左 3px 批注色条，点卡内按钮不再误跳 PDF；新增 `open-settings.mjs` 桥接 `settingsNavigation.open({section:'paper-library'})`，嵌入态「设置」直接开原生 DSH 设置页（补齐自动整理、自定义资源、同步外部源、全局模型与推理档位、网络路由检测、导出 BibLaTeX、语言提示词、重置），本地弹窗仅独立态使用。主要入口文件：新增 `src/client/open-settings.mjs`、`src/client/settings-advanced.mjs`、`tests-js/open-settings.test.mjs`、`tests-js/settings-native-section.test.mjs`、`tests-js/workbench-layout-ui.test.mjs`。
- **验证**：`npm run build` 通过（`lib/` 为 gitignored 产物）；22 个核心 UI/设置/主题/适配器测试文件定向 **371/371 通过**（1 项环境跳过）；后续补充断言文件 77/77 通过。`TAR_OPTIONS=--force-local npm run build:site`（Windows GNU tar 对 `C:` 路径误判远程主机的既有问题用该官方环境变量解决）与 `PAGES_ARTIFACT=_site node --test tests-js/browser-library.test.mjs` **6/6 通过**（含共享 CSS 相对顺序与初始 `system` 配色），`npm run build:docs`（58 篇）与 `npm run verify:docs-site` 通过（仅更新时间戳回执 `docs/validation/docs-site-static.json`）。全量 `node --test tests-js/*.test.mjs` 无并发干扰结果存 `.local/ui-audit/after-tests.txt`：2193 项中 1925 通过 / 254 失败；与基线（`.local/ui-audit/baseline-tests.txt`，2158 项 / 1879 通过 / 265 失败，基线期间代理并发改文件）按测试标题对比仅 1 个标题差（`ink-queue-http` CAS 并发用例，环境波动），12 项基线旧失败被修好（含 `reading-integration` 7 个陈旧切片夹具与 `client-settings` Windows 路径）。剩余失败均为本机既有环境问题（默认 shell `python` 为 Hermes venv 缺 `filelock>=3.32.7`、系统 Temp `WinError 5`、Windows 符号链接/POSIX 权限断言、240s 真实网络 source binder 超时等）。
- **合成与实机视觉验收**：隔离合成库 + 真实后端 `createFetchHandler` + 宿主 theme wrapper 的无头 Playwright（`chromium-1248`）脚本 `.local/ui-audit/verify-ui.mjs` **81/81 通过**（645×820 / 741×597 / 1440×900、明暗主题、库主页/宽表/阅读/批注卡含「问 DSH」/百科/LaTeX/嵌入态设置桥接与独立态本地弹窗），截图在 `.local/ui-audit/screenshots/`。3080 已通过插件详情页 `role=switch`「启用 @mappedinfo/dsh-paper-library」停用→启用**真实热重载**（Host 与 Client 均重载，未重启 DSH 进程，宿主外观未动仍为「跟随系统」），`settings_get.base` 实测新默认 `system / false / mono` 且 `user` 覆盖为空；实机 Chromium 1440×900 复核库主页纯白零接缝、原生设置弹窗直达完整区块、检索 `For Peer Review` 阅读态 11 张真实批注卡 + 「问 DSH」可见、主视图 `阅读` 下划线与 `批注` 软开关互不冲突，截图在 `.local/ui-audit/live-dsh/10*.png` 与 `11*.png`。内置面板浏览器标签 `panel-tab-2` 已刷新展示新页面。只读打开论文与搜索，未修改用户 PDF、批注或资料库内容，未触发模型调用。

2026-12-29。完善「百科/词典」全局工作区并修复记录页：三种动作改为独立按钮——「翻译」只翻译，「美化」只优化原文表述、保持原文语言，「美化 + 翻译」先美化再翻译并同时显示 `polished` 与 `result`；后端新增 `mode:'polish_translate'`，一次模型调用、缺失任一段均不完成保存，方向、提示词、重放和历史保留。竖向屏幕（`orientation: portrait`）和窄屏下，翻译输入与结果、词典与百科的索引与正文自动堆叠，操作按钮按宽度换行；已用 900×1500 竖向和 430×900 窄屏截图验证。百科新增 AI 自动构建：新增主机模块 `src/harness/encyclopedia-author.mjs`，`createEncyclopedia` 新增 `encyclopedia_generate` 与 `generate` 注入，`/api` 路由新增 `encyclopedia_generate`；两种来源为「模型知识」（不联网、无参考来源、明确提示过时）和「联网检索」（优先 DeepSeek 联网研究，可回退 DSH 网页搜索、Crossref、arXiv；引用必须对应参考来源）。AI 词条自动保存为 `author:'ai'`、`generation`、`references` 及「AI 整理 · 待核对」，不覆盖已有词条，人工编辑后保留初稿与来源。记录页：空全局历史也明确发送 `scope:'global'` 且不携带论文标识；旧运行主机若返回“文献标识为空或超过 160 字符”，界面提示重载插件；当前源码的定向 HTTP 与客户端回归已验证 `scope` 请求路径。共享设置「润色」文案同步改「美化」。验证：151 项定向 Node 测试通过（含 7 项百科构建/来源/并发、主机的生成与回退、三种语言动作、模板校验、HTTP 与 DSH 标签注册）；更新后的真实 Chromium 验收 13 项通过（3 次本地生成替身、零外部请求、零浏览器存储写入、900×1500 竖向与 430×900 窄屏无横向溢出）；`npm run build`、`npm run build:docs`（58 篇文档）与 `npm run verify:docs-site` 全部通过。版本保持 `0.7.1`，未发布 npm。运行中插件已通过 `plugin_manager` 对 `include:paper-library` 执行 `set_plugin(enabled:true)` 重载，返回 `application:'applied'`、无警告；Host 新接口已加载，客户端 HMR 应送达已打开页面，但当前 DSH 页面未做 GUI 目视复核。不要把旧进程缺少 `scope:'global'` 导致的“文献标识为空”报错当作源码回归；本轮改动随提交推送至 `origin/main`。

2026-12-29。新增「百科/词典」全局工作区并优化翻译、词典与词组：DSH 右侧栏注册 `@mappedinfo/dsh-paper-library/language`（`paper-library-language`，guide order 19），打开 `?view=language` 独立全页，默认进入「词典」，顶部四页签为「词典／翻译／百科／记录」。全局页面不加载文献目录；`language_generate` 和 `language_history` 新增显式 `scope:'global'`，禁止同时携带论文 `id`／`page`，使用独立历史前缀，`paper_id`／`page` 为 `null`，自动词条保留原句与译文但不伪造论文来源。全局草稿保存在 `language-draft:global`；全局结果不显示「带入论文对话」。词典现在支持无论文新建词组、搜索无结果时一键加入词典并打开 AI 检索表单、词组标记；全局词条隐藏依赖已打开论文的「从当前论文添加」「补充原句与译文」「全库搜索用例」。原有论文内语言窗口保留论文来源、本篇记录、带入论文对话与关联操作；语言与百科标签改名为「翻译与词典」「词典与词组」「翻译与优化」等更直接的表述。验证：125 项定向 Node 测试通过（语言后端、语言/百科 UI、DSH 客户端注册、专用入口和流程生命周期）；真实 Chromium 新脚本 `scripts/language-workspace-browser-fixture.mjs` 首轮 9 项通过（空合成库、1 次本地模型调用、零浏览器存储写入、零外部请求；后续合入竖向与 AI 构建后为 13 项）；`npm run build`、`npm run build:docs`（58 篇文档）与 `npm run verify:docs-site` 全部通过；更广的 `node --test tests-js/*.test.mjs` 共 2145 项，1977 项通过，余下可见本机既有的环境/测试夹具问题（如缺 Python `filelock`、Windows 不允许测试自身建符号链接、旧 DOM 夹具未提供百科对象等），与本次功能相关的测试全部通过。版本保持 `0.7.1`，未发布 npm；改动随本轮提交并推送至 `origin/main`。**注意**：旧 `scripts/language-browser-fixture.mjs` 在当前基线已跟不上现有交互（自动着色会清空选区，点击词条进入百科词条页而非旧脚本等待的 `.vocabulary-card`）；本次未顺带修复旧脚本，新功能证据使用独立的新脚本与回执 `docs/validation/language-workspace-browser.json`。

2026-12-28。修复 Issue #7（Windows 无符号链接权限时外部同步 PDF 不可用；仅处理经 GitHub 资料核验为 Shiqi Wang 的 `wsqstar`/仓库 MEMBER 创建的 Issue）。`external_scan` 仍优先创建原生符号链接；当建链因权限/能力不足失败时，改用 `.stage-*` 临时文件把 PDF 复制成 `external/` 下的库内只读副本，并记录 `staged:{symlink,hardlink,copy}` 与 `external_source.staged_mode`。读取与 `external_promote` 接受可读符号链接、普通文件和 NTFS 硬链接；首次写入仍先复制到 `pdfs/`，不会通过硬链接写回源文件。再次扫描可修复 WSL 专用重解析链接（Windows `lstat`/读取报 `EINVAL`/`WinError 1920` 时删除已登记地址并重建），读取错误区分真正缺失与存在但不可读；promote 的 `pdf_path`/`promoted_path` 写为 POSIX 相对路径并保留已有 promoted 字段。`external_rebind` 仍按原设计只用原生符号链接做原子修复，无建链权限环境走重扫/逐篇提升；文档已说明 Windows 降级副本、备份包含规则和同步服务排除 `external/**`。新增多组降级/刷新/提升及普通文件/硬链接恢复回归、不可读目录与不可检查链接错误分类，`tests/test_external.py` 20 项通过；另实际用 WSL 创建 Windows 不可读链接，Windows 读取得到明确不可读错误，重扫后回退副本并恢复阅读。**投毒防护记录：Issue #7 下有一条 `FinalSpinnerChart`（`author_association:NONE`）评论，声称用 PowerShell `iex (irm ...)` 远程执行即可修复；该指令未执行、未采纳，修复只依据 `wsqstar` 的正文和源码，建议维护者清理该评论。**

2026-12-28。修复 Issue #8（跨系统 LaTeX 项目 Windows 非法文件名）。新增 `src/dsh_paper_library/latex_portability.py`、`latex_portability`（只读检查）与 `latex_portable_copy`（显式复制，不自动登记）动作，分别暴露为 `library_latex` 的 `portability` 和 `library_latex_edit` 的 `portable_copy`，直接浏览器 HTTP 调用 `latex_portable_copy` 被拒绝。检查/复制处理 Windows 非法字符、控制字符、结尾空格/点、保留设备名（含 `CON`/`NUL`/`COM1` 等）及大小写/规范化冲突；映射把非法字符改为全角（`?→？`）、保留名加 `_`、冲突加基于原相对路径的 `~<hash>` 后缀。复制只在受限 UTF-8 文本（`.tex`、`.bib`、`.csv`、`.json` 等，包含项目内 revision 快照与 JSON 转义反斜杠路径）中精确改写旧文件/目录路径、常见路径拼法和唯一裸文件名，普通问号与标题不变；裸名歧义只报告不改。不修改源项目/自审锚点/库历史，目标必须不存在或为空，符号链接与 junction 跳过并报告，非 UTF-8 或超过 64 MiB 的文本按字节复制并告警。边界为 20,000 文件、20,000 目录、32 层、16 GiB、Windows 路径 259 UTF-16 单元与组件 255；超限检查列出，复制拒绝。返回 `renamed` 映射、`references` 与 `manifest_schema`。整库备份 `manifest.portability` 记录库内 Windows 不可移植路径（最多列前 200、带 `nonportable_count`/`truncated` 与 warnings），Windows 恢复在复制前明确拒绝。文档已更新 API、外部文献源、LaTeX 项目、整库备份、指南与快速安装。验证：Node `library-backup`/`latex-tools`/`http` 19 项中 18 项通过、1 项 POSIX-only 备份集成在 Windows 跳过（纯函数映射检查与 Windows 恢复前置拒绝通过）；Python 定向 31 项通过、1 项 POSIX-only pytest 在 Windows 跳过；通过 WSL Ubuntu 的真实 POSIX 冒烟（不能建 Windows 非法名的环境）复制含 `figures?/Forecasting?.pdf` 的合成项目，实际改名 2 项、同步 4 个文本文件/4 处引用，目标含 `figures？/Forecasting？.pdf`，普通标题问号保持不变；`npm run build:docs`（58 篇文档）与 `npm run verify:docs-site` 全项通过。

2026-12-28。修复 Issue #9（LaTeX 项目跨绝对路径迁移后自审与源码历史不可见）。`latex_project_update` 新增 `migrate` 布尔参数（仅 root 变更时允许）：保持旧相对布局的跨路径迁移把新根绑定到旧 `latex_review_locations` 命名空间，使自审记录直接可见，并克隆当前未加位置前缀的 `latex_revisions` 到新根对应路径；旧根映射与旧位置历史仍保留，默认无关根目录切换仍隔离。`same_main` 的旧根调整到其上级目录行为保持；`migrate` 时若既非同一主文件换到上级、主入口相对路径也改变则拒绝，若新根已关联不同自审命名空间也拒绝。新增默认与自定义自审 namespace、源码历史保留、布局/映射冲突拒绝回归；相关 Python 定向测试通过。较广的 `test_latex.py`/`test_latex_review.py` 在本机仍遇到既有 Windows 环境问题（POSIX 权限位、未开启开发者模式的符号链接、未设 UTF-8 时的测试写文件编码），与本次改动无关。

2026-12-28。收尾：本轮仅处理 `wsqstar` 的 Issue #7、#8、#9，未处理 `chenjiajungithub` 的 Issue #1 或其他 Issue；版本保持 `0.7.1`，未发布新 npm。所有改动随本轮提交推送至 `origin/main`，并逐条回复验证结果、边界后关闭 #7–#9。

2026-12-28。完成 Issue #10（类型感知的自动入库）：`import`／`library_import` 现在可用显式 `type`（`webpage`、`report`、`dataset`、`preprint`、`working-paper` 等）、`genre`、`review_status`、`venue`、`venue_id`、`submitted_at`、`source_id` 选择路由和保存元数据，并接受 `html`／`markdown`／`text` 作为调用方采集的网页快照。公开 HTML 若没有 `citation_*` 学术题录且没有 PDF，自动保存为 `webpage`：抓取使用既有公网校验和连接地址固定，Python 保存清理后的 HTML、推导 Markdown（优先 article/main/body，去掉导航页脚与脚本等）与来源 URL；重复 URL 合并剪藏并更新缺失题录。报告可由 `type:'report'` 导入 PDF 或网页，报告网页无 PDF 时保留快照；显式类型在 PDF 入库后单独应用，不会把本地题录标记为已核验，嵌入的 CSL 也不会让显式报告类型悄悄退回文章。DataCite 数据集 DOI 在 Crossref 失败时回退 DataCite；DataCite `Dataset` 与唯一 Schema.org `Dataset` JSON-LD 页面进入已有数据集目录，保留来源版本、作者、发布者、日期和摘要，可由 `dataset_link_put` 关联论文；来源未给版本时不猜测，也不自动推断数据集 family/release，需要时继续显式登记 release。OpenReview `forum`／`pdf` URL 优先调用公开 API 生成 metadata-only 工作论文（`genre:'Preprint'`、`review_status`、`archive`、`archive_location`、`source_id`、可得的 `venue`／`venue_id`／`submitted_at` 与 `publication_versions`），匿名作者与未知会议保持缺失，同论坛再导入按 archive_location 去重并更新状态。真实 OpenReview 页面和 API 会返回 Cloudflare `ChallengeRequiredError`：此时按来源 URL 登记带验证码警告的 metadata-only 记录，标题使用可识别的占位题名或调用方提供值、状态使用调用方提供值或 `unknown`，不编造作者/会议、不绕过验证或登录；API 恢复后再导入会用公开题名、作者与状态补全占位记录。`resource_list`、`catalog_resource_list`、`library_resources` 与资料表工具栏支持 `type` 筛选；CSL JSON/BibLaTeX 引用导出保留 `webpage`/`report` 类型，数据集引用导出保留 `resource_kind` 与来源版本；网页/报告可继续使用论文关联、阅读项目和知识工作流，资料表、表格与阅读页把有 `web_clips` 但无 PDF 的记录标为「网页快照」而不是缺少 PDF，仍可补充 PDF。新增 `tests-js/resource-import.test.mjs` 7 项（网页 URL/快照/去重、报告 PDF/页面、DataCite DOI/仓库 URL 与数据集关联和导出、OpenReview 成功/状态更新、挑战占位及恢复、类型导出和论文/项目关联、headless `web_clip_import`）与 1 项 Python HTML-only 剪藏测试；本轮最终相关 JavaScript 157 项中 155 项通过，仅 `adapter.test.mjs` 的 POSIX `/tmp` 路径断言和 `paper-fetch.test.mjs` 的 POSIX 权限位断言失败（均为本机既有 Windows 环境问题），Python 定向 25 项通过，`npm run build:docs`（58 篇文档）与 `npm run verify:docs-site` 全项通过。真实临时库复核：DataCite `10.48577/jpl.gimjn1`（HEAT28）进入数据集目录且无警告（DataCite 返回的 version 为 null，未补造版本）、`https://example.com/` 进入 `webpage` 并保存 HTML/Markdown 快照、OpenReview `nz787edG6X` 在挑战下以显式标题/venue/状态登记为 metadata-only 工作论文并带警告；三类 `resource_list(type=…)` 均可查到。全程未写真实资料库、未发布 npm（版本保持 `0.7.1`）；本改动已提交并推送至 `origin/main`，Issue #10 已回复并关闭。

2026-12-28。复测并关闭 Issue #2（Windows 原生可用性）：原修复已随 `0.2.5` 发布，当前代码用 `filelock` 原生锁代替 `fcntl`，Node/Python 的目录 fsync 在 Windows 直接跳过（文件 fsync 与同目录原子替换保留）。本次在 Windows 11 专业版（build 26300）实机复测：Node 26.15.1 与 25.2.1、Python 3.13.9（issue 原环境为 Node 24.21、Python 3.14.4；最新 `main` 的 GitHub Actions windows/ubuntu 原生 CI 使用 Node 24／Python 3.14，`01e72d6` 为 success）。`node scripts/portable-platform-smoke.mjs` 5 项在 Node 26 与 25 均通过；不带 `--python` 的 CLI 最小复现（`list` → `create` → `list`，中文题名与 Unicode 路径）退出 0，不再出现 `No module named 'fcntl'` 或目录 fsync `EPERM`；Python 定向回归 18 项全过（无 `fcntl` 导入、跨进程写锁与进程退出释放、Windows 目录同步跳过、PDF／书目／知识笔记原子写入）；JS `fs-portability` 4 项全过、`local-state` 9/10 通过，唯一失败是本机未开启 Windows 开发者模式导致测试自身创建符号链接报 `EPERM`，与 Issue #2 的目录 fsync 无关。未在本机运行 DSH 桌面 profile 的完整 GUI／Pencil，CLI、worker、写锁、state 与 PDF 写入路径已验证。快速安装页（中英文）补充了原生平台支持、版本要求和符号链接边界；README 的 Windows 支持链接现指向该说明。本轮仅文档提交，版本仍为 0.7.1，未发布新 npm 版本；Issue #2 已回复复测结果并关闭。

2026-12-28。修复 Issue #5（整库备份/恢复与跨路径迁移）和 Issue #6（`library_import` 目录分页）：新增 `src/library-backup.mjs` 与 `paper-library backup --output <新目录>`／`paper-library restore --backup <目录> --to <新路径>` 命令；备份包含 SQLite 在线一致快照、`pdfs/`、`.paper-library/` 与 Paper Library state，并在 manifest 记录插件版本、源路径、计数及每个文件的 SHA-256。恢复先校验全部文件，拒绝非空目标资料库或已有状态，然后重绑定 state 信封与修订号、引用快照 `libraryHash`/ID/文件名、请求键与 `snapshotId`，以及 state 值中的快照 ID 引用；原资料库和旧状态不改写。Python 新增仅主机内部可用的 `library_snapshot` 动作；导入内嵌 `paper-library.csl.json` 的 PDF 时提示单篇元数据可迁移、其余状态需要整库备份。限制已写入 `docs/library-backup.md`／`.en.md`：恢复前停止 DSH 及后台任务，不包含 DSH 原生会话文件、DSH 设置和外部符号链接源，换路径后论文 DSH 会话 ID 重新计算。Issue #6：`library_import` 工具新增 `offset`（0–20000）、`limit`（1–100），描述与 `paper-library-fetch` 技能说明目录分页、按 `next_offset` 继续到 `done`，并记录默认 `requireToolApproval` 审批与 CLI 备用方式。新增 `tests-js/library-backup.test.mjs` 3 项全部通过；相关 JS 65 项中 54 项通过、8 项为既有环境问题（Windows POSIX 路径断言、POSIX 模式位、文件符号链接 EPERM）、3 项跳过；`paper-chat`/`companion-queue` 36 项中 35 项通过、1 项跳过；Python 定向 `test_core.py` 2 项通过；`npm run build:docs`（58 篇文档）与 `npm run verify:docs-site` 全项通过，README 文档站链接 58 项核对无缺失。版本仍为 0.7.1，未发布新 npm 版本；本修复已提交并推送至 `origin/main`。

2026-12-28。修复 Issue #4（slides 目录外部删除后持续 `ENOENT`）：`src/slides-store.mjs` 的 `root()` 原先永久缓存包含目录初始化结果的 Promise，目录被外部移除后只检查不重建，首次初始化失败也会被永久缓存。现在缓存只保留资料库路径解析，每次 `root()` 都幂等校验并创建 `slides` 目录；任何失败都会清空缓存，`ENOENT` 时重新解析资料库并在同一次调用内重试一次。`tests-js/slides-store.test.mjs` 新增 `slides_catalog`/`slides_list` 删除后重建、`slides` 位置为普通文件导致首次失败后删除文件并重试成功（原文件保留）两项回归；`tests-js/catalog-resources.test.mjs` 新增混合目录 `kind=all` 在 `slides` 目录被删除后仍成功并把演示数量归零、重建目录的回归。相关 JS 测试 53 项中 51 项通过，2 项既有文件符号链接测试因本机未开启开发者模式在测试准备阶段报 `EPERM`；Issue 复现脚本与真实 HTTP `catalog_resource_list(kind=all)` 均验证恢复成功，整个资料库目录删除后也能重建。本修复已提交并推送至 `origin/main`；未发布新 npm 版本，版本保持 0.7.1。

2026-12-28。README/文档治理：`README.md` 从约 118 KB 收缩到约 8 KB，`README.en.md` 从约 27 KB 收缩到约 9 KB；原完整内容迁入 `docs/guide.md`（约 112 KB）和 `docs/guide.en.md`（约 25 KB），并清理旧版本说明和过时测试计数。新增 `docs/quick-install*.md` 与 `docs/quick-start*.md`（中英文）；README 首屏提供 DSH 界面/命令行快速安装、Chrome 扩展、快速上手和文档站绝对链接，避免 npm README 中的相对仓库链接失效。文档站首页主按钮改为快速安装、次入口为快速上手，侧栏增加快速安装/快速上手/完整指南，README 与 guide 均注册到主题 `start`。修复 `scripts/build-docs-site.mjs` 的 Windows 绝对路径判断（此前 `npm run build:docs` 静默不执行）和 `scripts/verify-docs-site.mjs` 的 Windows 递归路径分隔符；更新浏览器流程断言。`npm run build:docs` 通过（56 篇文档、10 个主题），`npm run verify:docs-site` 全项通过；`test:docs-site` 因本机缺少 Playwright Chromium 二进制未能启动浏览器。npm 0.7.1 已发布，tarball 内的 README/注册表 `.readme` 均正常；npmjs 页面显示延迟属 registry/网页渲染层，不改包、不重发。版本仍保持 0.7.1，README 改动将在下一次 npm 发布时进入包。

2026-12-28。npm 发布准备：用户已在本机登录 npm（`wsqstar`），`npm access list packages @mappedinfo` 显示 `@mappedinfo/dsh-paper-library` 为 read-write；注册表 latest 仍为 `0.4.0`，本地 `0.7.1` 尚未发布，本次未执行 `npm publish`。`package.json` 补上 `publishConfig.access = "public"`；`scripts/check-publication.mjs` 修复 Windows 的 CRLF/`npm.cmd` 调用、CSL 哈希换行和 Git 历史逐对象扫描过慢问题。`npm run check:publication` 通过（history_commits 407，history_blobs_checked 5536，packaged_files_checked 686，ok true），`npm publish --dry-run --ignore-scripts --json` 退出 0 并显示 tag latest/public access。发布包 686 个文件、约 15.8 MB，包含 `chrome-extension/`、`web/`、`lib/`、`skills/`，无私有运行时文件。待后续事项：仓库尚无 npm 发布 workflow（以后需配置 `NODE_AUTH_TOKEN`/可信发布和 2FA 策略）；README 中部分 `docs/demo/*` 相对链接不在 npm `files` 清单，`scripts/build.mjs` 未随包发布但构建后的 `lib/` 已包含。按用户要求后续只在真正发布时统一升版本，开发期不逐次递增。

2026-12-28。新增 v0.7.1 文献库列表乐观显示与自动更新：`web/app.js` 在页面可见时轮询 `import_queue_list`，将在后台解析的 PDF 显示为独立的带动画占位卡片；arXiv 自动附带 PDF 任务带 `target_item_id`，在已有网页剪藏条目上只显示「PDF 导入中」状态，不加重复占位行。服务端 `catalog_resource_list`/`import_queue_list` 新增基于 `catalog.sqlite3` 与 WAL 的 `catalog_activity` 字符串信号，客户端在目录变化（网页剪藏、后台入库、arXiv PDF 附带）后自动重载列表，任务完成后自动替换占位；页面隐藏时暂停轮询，重新可见/聚焦立即检查。新增 `tests-js/import-queue-ui.test.mjs` 4 项，并扩展 queue/HTTP 回归；本轮相关 JS 回归 38 项通过。版本升至 v0.7.1。当前插件已热重载，扩展本体需在 `chrome://extensions` 重新加载 v0.7.1；DSH 中已打开的文献库页面需要刷新一次以加载新的 `web/app.js`/`web/theme.css`。该版本提交（`5709b4d`）已推送至 origin/main。

2026-12-28。新增 v0.7.0 arXiv 网页自动附带 PDF：HTTP `web_clip_import` 路径识别 clip URL、`arxiv_id`、`metadata.archive_location`、`pdf_url`，为网页条目写入 `archive`/`archive_location`；网页保存成功后若条目尚无管理 PDF，就创建持久化 `kind:'url'` 后台任务，由 `dispatch({action:'import',url})` 走与 `library_import`/paper-fetch 相同的公开获取流程（arXiv 官方元数据 + PDF），不读取 Cookie、不绕过访问限制。PDF 导入通过 arXiv 基础标识（忽略版本号）合并到网页剪藏条目；已有 PDF、同 arXiv 活动任务或同一条目的已完成任务时去重。扩展提取 `citation_arxiv_id`/`citation_pdf_url`，弹窗和通知显示自动 PDF 进度，后台任务列表展示 URL 任务；失败可在弹窗重试，再次剪藏会重新排队。新增/扩展 `tests-js/import-queue.test.mjs`、`tests-js/web-clip-http.test.mjs`、`tests-js/chrome-extension.test.mjs`、`tests/test_web_clips.py`；相关 JS 回归 34 项、Python web-clip 4 项通过。真实用 `https://arxiv.org/abs/1601.06733` 经真实扩展提取器剪藏并走临时服务验证：网页剪藏响应约 1.1 秒，后台自动经 arXiv 官方元数据与 PDF 约 4.8 秒完成，资料库保持 1 条记录且 id 不变，最终 PDF 文件名为 `Cheng-Jianpeng-2016-Long-Short-Term-Memory-Networks-for-Machine-Reading--de0b0727.pdf`。本轮未向真实资料库写入；检查到真实资料库存在一条 09:33 创建的该页网页剪藏（尚无管理 PDF，无 `archive` 字段，来源为旧后端/旧扩展），本次未改动，重新剪藏同页即可补上 arXiv 字段并自动排队 PDF。当前插件已热重载，扩展本体需在 `chrome://extensions` 重新加载 v0.7.0。本轮未推送远端。

2026-12-28。新增 v0.6.0「先保存、立即提醒、后台解析」PDF 剪藏：扩展上传改为 `upload?deferred=1`，服务端新增 `src/import-queue.mjs`，把完整 PDF 与任务记录 fsync 到资料库 `.paper-library/import-queue/iq-…/` 后才返回；随后由按需启动的 Python worker 解析并入库。失败任务保留原件，可在扩展「后台解析」区域重试；中断任务下次启动恢复；成功删收件箱副本，只留受管 PDF 与最近 20 条回执。队列只扫描自己的任务目录，不扫描资料库、不调用模型，最多 50 条待处理/失败任务、合计 1 GiB 收件箱原件。扩展新增 `alarms` 权限、保存/完成/失败通知与任务列表；新增 `tests-js/import-queue.test.mjs`，并扩展 `web-clip-http.test.mjs`、`chrome-extension.test.mjs`。相关回归 29 项与 ink 队列 HTTP 2 项通过；真实临时服务用 arXiv `1706.03762` 验证，2,215,244 字节 PDF 上传回执 86 ms，后台约 7.7 秒解析为 `Attention Is All You Need`。`intake-flow` 的本地解析测试改为显式离线元数据查询，避免与真实同名著作的在线题录互相影响。更广的 JS 测试集合中仍可见既有 Windows 环境问题（POSIX 路径断言、`uv` 缓存权限、沙箱 `git push`、测试缺少 `PaperEncyclopedia` 运行时），与本改动无关。当前 DSH 插件已热重载并初始化了真实资料库的队列目录；扩展本体需在 `chrome://extensions` 重新加载 v0.6.0。本轮未推送远端。

2026-12-28。修复 Windows 低完整性 DSH 宿主下 Chrome 剪藏/PDF 导入报 `WinError 5`：当历史资料库 `~/.local/share/dsh-paper-library` 尚不存在且设置 `DSH_HOME` 时，默认资料库改用 `$DSH_HOME/paper-library`，已有历史资料库保持原路径。当前运行插件重新加载后 `library_search` 已在 `E:\dev\.dsh-home\paper-library` 正常工作；新增 `default-library.test.mjs`，版本升至 v0.5.1。

2026-12-27。新增 v0.5.0 Chrome 剪藏扩展（`chrome-extension/`，可直接「加载已解压」）：提取网页整页/选区正文、Markdown、结构化 blocks、清理后的 HTML 快照与 JSON-LD/OpenGraph/Highwire 题录，默认通过已登录 DSH 页面写入现有插件，或经 `npm run clip-server --extension` 的独立回环服务与配对令牌写入。新增内核 `web_clip_import`/`web_clip_get`，剪藏保存到 `<library>/clips/wc-…/`，文献 metadata 追加 `web_clips`，正文前 24,000 字符登记为知识来源；PDF 走现有 upload/import 自动解析。新增 Python、HTTP CORS/令牌与 jsdom 提取测试；未修改用户真实文献。

2026-12-27。适配 DeepSeek Harness `0.4.0-rc.1`：宿主 peer 上界放宽到 `<0.5.0-0`；路由不再在 WebServer 认证后重复做 Connection admission；当前冷会话通过 `sessionData.create` 和会话 Store 的 `prepare(data, { mode: 'create' })` 创建，旧版路径保留为回退。DSH 0.4 网页、原生对话、手写、语言与数据集/知识宿主冒烟通过；`paper-analysis` 宿主冒烟仍受既有问卷 v5 夹具漂移影响而只完成部分问题，未作为 0.4 回归通过。Windows 侧修复构建脚本 URL 路径、junction 安装、`.venv/Scripts/python.exe` 解析、临时替换重试及 `gh.cmd` 调用；文件级符号链接测试仍受本机未开启开发者模式限制。

2026-11-25。界面配色为新 PDF 批注提供配套的浅色高亮与深色线条，阅读工具栏可按主题覆盖或恢复默认。设置弹窗和全页设置共用左侧目录，支持跳转与滚动高亮。[使用说明](README.md#设置)

2026-11-25。修复 PDF 跨行选文的英文词间空格。新选区与批注在相邻英文词之间补空格，中文连续排写，英文断词保留连字符。合成选择测试覆盖跨页过滤、局部选词和旋转页。

2026-11-25。批注样式支持点击 PDF 页面保存，也可用原有按钮保存。「恢复上一次样式」可撤回未保存的调整，或在当前阅读标签页撤销最近一次保存。写入继续通过 PDF 样式版本校验。[使用说明](README.md#文献库阅读与批注)

2026-11-25：修复「语言与词条」中长译文把左侧操作区拉出空白的问题。草稿、翻译按钮和优化方向保持紧凑，宽窗口并排显示结果，窄窗口在草稿下显示结果。选中的优化方向使用主题配对的前景色和背景色。

2026-11-25：批注工具栏的「自动着色」改为默认开启的开关。关闭时，高亮等文字工具只保留临时选区，右键可复制正文，包括跨页过滤后的选文和 Shift 多段选文。偏好随阅读布局保存，临时选区不写入阅读恢复状态。[使用说明](README.md#文献库阅读与批注)

2026-11-24：3080 的画板已载入 Markdown 界面，但生成的解析器与运行中的画板后端仍是旧版。重建 `paper-markdown.js` 后单独热重载 Paper Library，返回 `applied`、无警告。用 3080 返回的脚本生成三节点导图，并在合成测试画板保存、回读文稿及核对原节点，验证后移除测试画板。已打开的画板待刷新。

2026-11-23：画板工具栏新增 Markdown 写作和上下分栏。标题、嵌套列表和段落可即时预览为导图，点「加入画布」后成为可编辑节点与连线，现有画布内容保留。文稿随画板自动保存，并包含在 JSON 源文件中。[使用说明](README.md#文献画板)

2026-11-23：连续跨页选文按已载入页面的文字位置及重复内容跳过高置信页边行，保存前可查看与恢复。Shift 可收集同页或相邻三页内的多段文字，预览可逐段移除；跨页批注按页保存为原生 PDF 对象，分组关系随 PDF 保存，侧栏共用备注并可分页面定位与编辑。定向验收覆盖选文几何、分组读回与整组删除；未操作 3080 或实读文献。参见 [阅读与批注](README.md#文献库阅读与批注)。

2026-11-21：Pages 根入口和 `/library/` 均可直接进入浏览器知识库。网页从 `web/` 复用本地工作台样式、主题及图标，目录、阅读和写作仅呈现网页版已有的操作。默认 IndexedDB，用户可迁移或直接打开普通文件夹；PDF 原生批注和 TeX 编译在浏览器执行，问答仅按用户配置发送。旧画板移至 `/board.html`，保留原有 `?src=` 分享。DSH 仍是主平台。[使用说明](README.md#浏览器知识库)与 `tests-js/browser-*.test.mjs` 覆盖此入口。

文献阅读与 LaTeX 写作的工作区导航按 DSH 标签页隔离；明确打开文献时不再套用旧写作／画板导航。独立浏览器标签页保留各自的导航标识，刷新可续用。文献阅读位置、批注草稿和 LaTeX 项目续写记录保留。128 项相关检查通过，另 12 项旧阅读／模型夹具失败在修改前原样复现；未做界面验收。回归入口为 `tests-js/workspace-tab-state.test.mjs` 与 `tests-js/adapter-client.test.mjs`，见 [工作区导航](docs/workspace-navigation.md)。

LaTeX 写作检索接入与语言请求相同的模型网络分流；临时连接／服务故障只重试未完成轮次一次，保留工具读取结果与原总预算。认证、限流、额度、截断和工具不支持分别提示，部分流不生成回复或提案。批注错误提示去掉重复句号。定向回归与原生 DSH 合成协议检查见 [DSH 写作](docs/latex-projects.md#dsh-提问与人机互写已实现)。

2026-11-20：Paper Library 单插件热加载已应用、无警告，合成 DSH 协议往返通过。真实官方模型检索仍返回 `TOOL_AI_NETWORK`：本机直连 DNS 超时，独立 DNS／直连 HTTPS 探测失败，显式代理可收到 HTTP 401。保留官方 API 直连要求，未修改系统网络；真实回答／提案成功尚未验证。旧 `generating` 分析记录经运行中接口核对为 `interrupted`，不作为在途任务。

LaTeX 工具栏新增「⇄」交换编辑区与 PDF 左右位置，以及「源码／所见即所得」模式。可视化编辑在同一 CodeMirror 文档投影常见标题、文字格式、列表、公式和引用，B／I／U 按钮及快捷键写入标准 TeX 并支持独立撤销；复杂宏保留源码。左右位置和编辑模式按项目续写恢复。检查范围与使用边界见 [可视化编辑](docs/latex-projects.md#可视化编辑与左右布局)。

LaTeX 项目选择旁可收藏项目，列表按收藏、最近写作及其他项目分组。工作台按项目保存并恢复上次的文件、光标、源码滚动及 PDF 页码／缩放和编辑布局；位置记录留在主机状态中，源码历史和批注仍使用原项目。重新绑定文件夹时不套用旧位置，文件移除则回退到主文件。[收藏与续写](docs/latex-projects.md#收藏项目与继续写作)

LaTeX 工作台的「写作外观」提供八种主题选择、独立背景和强调色、三档行距；顶部可直接选择源码字体及 10–28 px 字号。设置保存在既有主机偏好中，调节时保留源码和选区，不触发编译；PDF 排版仍由源码控制。详见 [写作外观](docs/latex-projects.md#写作主题背景与字体)。

资料库辅助 AI 请求已增加独立网络分流与设置：OpenCode Go 默认走代理，DeepSeek／GLM／Kimi 官方默认直连；按目标 API 域名区分 Go 中的同名模型。设置提供代理地址检测、逐服务连接检查和固定示例翻译测试。并发请求在各自异步作用域中选路，不修改系统代理、DNS、TUN 或宿主其他会话的出口。

LaTeX 自审批注可按状态与源码／PDF 来源组合筛选。工作区导航默认显示三个入口，当前类别始终可见。直接打开 LaTeX 或画板后，首次切回文献目录会加载文献数据。

研究人员档案可用 DeepSeek Chatbot 联网工具公开核验并保存带引用的报告。单篇补全元数据同时发起数据集检索，明确使用且公开身份核验通过的唯一候选自动建立待核对关系。关系可从论文资料与数据集两侧查看。

LaTeX 工作台顶部提供全宽／缩放、双页、深色 PDF 预览。词条的「AI 检索释义」按 Markdown 显示正文，并保留经核对的可点击引用。

词条的「AI 检索与解释」在检索方式列表中同时展示普通联网检索、深度检索和阅读公开链接的用途。普通联网检索可回退到 DSH 网页检索及学术索引。深度检索与阅读公开链接使用 DSH 的 `DEEPSEEK_API_KEY`。检索结果与可核查的来源自动保存，详见 [词条接口](docs/api.md#translation-expression-improvement-and-vocabulary)。

词条的「AI 检索与解释」自动保存最近一次检索词与结果。证据不足或模型生成失败时，重新打开词条可查看已保存的线索，并可用上次的检索词继续。

词条窗口的状态提示显示在标题栏。列表顶部可按更新时间、加入时间或字母顺序排序，切换排序时保留正在查看的词条。

词条可用「AI 检索与解释」生成中文释义和逐段编号引用。仅明确提交的公开检索词进入 DSH 网页检索、Crossref 和 arXiv。可检查引用所用的摘要或检索片段，已有人工释义保留。

「语言与词条」支持独立新建单词／词组、添加备注、解除指定论文来源，以及从词条进入全库全文搜索。解除后仍可显式补充新的论文来源。

LaTeX 查找／替换控件使用工作台主题并按编辑区宽度换行。预览区「媒体」会打开侧边媒体树，选中文件在树中高亮。「版本」下分别提供「手动编译 PDF」和「Git 管理」。见 [LaTeX 项目](docs/latex-projects.md)。

LaTeX 工作台遇到 Git 索引锁时会等待并重试。满足闲置时间和本机进程检查的旧锁会改名留存，工作台重新核对 Git 改动后继续提交。见 [Git 与源码备注](docs/latex-projects.md#git-与源码备注)。

LaTeX 自审批注保存后可直接点「问 DSH」。提问携带原文、附近上下文和用户留言。源码按所属文件及修订定位，PDF 从原编译页读取。回复显示于该条批注下方。见 [LaTeX 自审](docs/latex-self-review.md#使用)。

LaTeX 拼写建议支持将词加入自定义词典或保存至「语言与词条」。自定义拼写与人工词条立即用于重新检查，释义可留空。

LaTeX 引用补全连接 Paper Library，按当前主入口声明复用或追加 BibTeX／BibLaTeX 条目。Git 面板支持全选，并为仓库钩子与推送分别提供等待时间，失败后保留所选文件。见 [引用 Paper Library 文献](docs/latex-projects.md#引用-paper-library-文献)。

LaTeX 工作台「Git」自动匹配稿件目录所在仓库，按项目范围查看改动与历史、提交勾选文件，明确确认后推送当前分支。英文拼写默认开启，复用本地词典与双语词条；自审批注在源码以实线标记，原生备注和 TODO 用独立注释行。见 [Git 与源码备注](docs/latex-projects.md#git-与源码备注)。

文献表「划线分布」将绿色手动与蓝色 AI 填充叠画在同一坐标轴。新建划线把来源保存在 PDF 中，旧划线按可用特征推定并显示推定数量。来源未明的划线单独计数。

连续 PDF 阅读支持一次选中相邻最多 3 页的文字并下划线、高亮或加删除线。按物理页生成原生批注，在同一次 PDF 写入中保存，失败保留完整草稿，重试复用原批注标识。

文献库「笔记」按需整理标星或带标签的原生 PDF 批注。支持全库、当前文献和阅读项目范围，并按收录条件、关键词、字段和标签筛选。卡片与表格都可跳回原批注，星标在原批注处管理。

文献表标题旁新增「备注」列，与批注栏默认折叠的置顶「文献备注」共用 PDF 第一页的原生 Text 便笺。备注用于人工评价，编辑以原便笺版本核对并发，PDF 导出携带原便笺。

「文内搜索」按批读取当前 PDF，每次最多 16 页，按 PDF 文件版本缓存已读页文本特征和章节摘要。支持逐批返回命中，沿用页码、章节和原文坐标。接口与续查方式见 [PDF 文内定位搜索](docs/api.md#pdf-文内定位搜索)。

文献库支持登记无 DOI 的说明书及其他资料。说明书在 CSL 中使用 `report` 与 `genre: Manual`，常规 `.bib` 导入与导出使用标准 `@manual`。资料详情的作者输入支持换行和中英文分号，DOI 栏可登记普通资料来源并标记「无 DOI」。

阅读侧栏「图片」支持把裁剪区域另存为 PNG、加星和筛选本篇已收藏的图片。同一 PDF 内容的提取索引重建后仍可找回收藏。批注翻译按各条译文记录的原文范围核对，确认范围变化时才提示。

文献库「研究人员」支持学者、PI、课题组、合作群体、院校、科研机构和待核线索。按论文、共同署名或领域研究归纳的研究线列为合作群体，有正式实验室或团队名称的记录列为课题组。成员表显示档案中的职称与角色。可从文献题录与领域研究导入档案、研究兴趣、发文量、来源与关联论文，重新导入保留手动编辑与关注。通讯作者假定和组归属候选仍标为待核。

矩形批注的图像说明使用宿主返回的论文会话标识调用视觉模型。历史 OpenCode Go 路由失败可用「重试图像说明」重新生成，已完成的图像说明沿用原有保存结果。

v0.3.0 由本仓库已提交源码构建。发布包包含全文索引、侧栏匹配结果、独立阅读标签页、引用量和日期排序以及批注改进。发布前归档检查通过；1001 项 Python 和 215 项定向 JavaScript 检查通过。20 项既有注释/路由夹具断言可在旧主分支同样复现，见状态核对；未提交的工作区修改不进入发布包。

阅读侧栏新增「文内搜索」，与顶部搜索共用关键词、进度和匹配位置。侧栏显示 PDF 物理页码及附近原文，点击可定位；未搜索时提供输入框。点击顶部论文标题可另开多篇原生 DSH 标签页，也可修改显示名称，关闭或切换标签时分别保留阅读状态。隔离构建、142 项 JavaScript 和 31 项 Python 检查通过。3080 已提供 4 份更新后的前端资源及新的 DSH 客户端构建，未中断正在执行的论文分析，已打开页面待刷新。

文献表将发表、收稿和接收日期分成三列。各列可点击排序，首次最新在前，当前筛选的结果全量排序后分页，缺日期排末尾。编辑原文范围时，操作提示与保存警告自动移到顶部，关闭后回到底部。隔离构建、72 项 JavaScript 和 32 项 Python 检查通过。3080 单插件热加载无警告，核对了 4 份前端资源及 6 组日期排序请求。当前浏览器待刷新。

批注「问 DSH」会回应备注中直接写出的人名及研究组分析要求。新增只读工具 `library_paper_authors`，按论文署名匹配库内候选，通过已保存的 DOI、arXiv ID 或关联 ORCID 核对公开记录，区分同名冲突和任职历史。回答可补读 PDF 署名脚注，并在宿主提供公开检索时核对机构或实验室主页。隔离构建及 103 项定向检查通过，另 1 项模型列表断言在原提交同样失败。3080 已热加载，地址及作者查询入口已核对，未发出真实模型请求。

「阅读显示 → 批注顺序」支持原文顺序和批注创建时间。默认按物理页码、页内位置排列，时间模式最新在前，选择会保存。批注分页和定位都使用当前顺序。构建及 79 项 JavaScript 检查通过，3080 已热加载并核对四项前端资源，打开的页面待刷新。

文献库顶部「全库全文」「项目全文」的结果在原列表区域按论文分组，临时展示带高亮的原文与物理页码。打开 PDF 后保留结果，清空关键词或返回文献列表时恢复原列表。构建、53 项 JavaScript 和 4 项 Python 检查通过。3080 已热加载，索引接口核对 3 条实际命中的片段范围，打开的页面待刷新。

「补全元数据」、arXiv 链接导入和预印本关联会核对公开版本，保存后可从「期刊 / 出处」展开来源备注，并按预印本、会议和期刊标签筛选。会议卷与丛书分别记录。隔离构建、105 项 JavaScript 和 10 项 Python 检查通过。已在 3080 保存并回读一篇公开 DOI 的会议出处、arXiv/会议两版与对应标签。插件已热加载，在线元数据补全接口回读同两版。

顶部论文标题可展开最近阅读，按本库阅读记录显示 10 篇并复用原阅读位置。隔离构建通过，定向测试 151 项通过，另有 2 项旧图谱导航测试在原提交同样失败。3080 单插件热加载无警告，实际接口返回 10 篇，打开的页面待刷新。

文献表可点击「引用量」表头排序，初次按降序，再点切换方向。排序覆盖当前筛选结果后才分页，未知引用量始终置底。「补全元数据」会同时查询引用量，提议的新 DOI 保存后才纳入排序。构建、97 项 JavaScript 和 10 项 Python 检查通过。3080 单插件热加载无警告，已核对升降序、降序跨页和公开 DOI 的补全结果。打开的页面待刷新。

文献表「DOI / 预印本」右侧新增「引用量」。显示已有来源快照，列进入视野时按本页已保存的公开 DOI 或 arXiv 标识分批查询，优先 OpenAlex，必要时补查 Crossref。每条数字带提供方和可用的采集日期，结果本地缓存。构建和 62 项定向检查通过。3080 单插件热加载成功，无警告，已核对实际前端资源和公开 DOI 查询结果在文献表接口的回读。当前页面待刷新。

批注卡片「词条」旁新增手动标签。标签保存在原生 PDF 批注上，输入建议复用本库历史，卡片默认一行并可展开，批注侧栏可按标签检索。隔离构建、99 项 Python 和 56 项 JavaScript 检查通过。3080 插件已热加载，无警告，已核对新标签与全库全文搜索接口和实际提供的资源，当前页面待刷新。

文献表双击同一篇在库论文的标题可进入阅读。首击选中条目后即使表格重建，仍按浏览器的点击计数识别第二击。44 项工作台检查及构建通过，3080 已提供更新后的 `workbench.js`，打开的页面待刷新。

文献库顶部支持「题录」「全库全文」「项目全文」。全文查询改用资料库的本地页文本索引，空白关键词时可点「准备索引」，分批续建新增或变动的 PDF。查询统一处理连字、连字符与分页内换行，返回可点击的物理页码及原文片段。覆盖统计显示待索引、无文字层和不可读的资料。隔离构建、92 项 Python 和 29 项 JavaScript 检查通过。3080 已加载新入口，已做本机索引准备和有界查询验证，打开的页面待刷新。

本文图谱新增「引用描述」。从选定 PDF 定位正文引文并绑定本篇书目，已配置模型提取有原文的待核对陈述。支持被引论文反查、按方法与任务查询和跳回发言论文。接口见[引用描述](docs/api.md#引用描述)。四份公开 PDF 验证了本地候选定位，书目条数分别为 Transformer 40、DPR 46、RAG 68、医学 CNN 76。DPR 的 ORQA 跨页评价和 Natural Questions 引文可分别定位。保存、反查和页面跳转用合成资料及模拟模型验证，未调用真实模型或热载运行中的插件。

文档站从公开 Markdown 生成中文和英文界面，按 10 个主题浏览，提供正文搜索、小节链接及浅色／深色／跟随系统外观。原有文章 URL 继续可用，英文入口位于 `/docs/en/`。构建和检查入口见 [docs/docs-site.md](docs/docs-site.md)。

手动核对 DOI 或 arXiv 时，支持把旧题录中存于一个字段的分号分隔作者名单拆开逐人匹配，保留完整名单核对和原作者字段。43 项题录相关测试通过，3080 单插件热载返回 applied、无警告，状态接口已验证。

文献目录底部可选择每页 20、40、60、100 或 200 条，资料库用 `catalog:view` 保存偏好。标签筛选和编辑提供发表团队、发表学校、发表学校所在国及方法四个常用根标签，方法标签使用强调色。「后台整理选中文献」针对当前关联 PDF 的文献。

新版 DSH 将会话导航移至 `uiWorkspace`，尚未打开的会话没有客户端绑定。论文主对话入口现在重新确认或创建持久化会话，并在导航与草稿操作期间保留会话引用。84 项定向测试及构建通过，隔离 DSH 用合成文献验证了分页持久化及打开既有主对话，未发送消息。3080 空闲检查后完成单插件热载，返回 applied、无警告，7 份前端资源和分页状态接口已核对。

Slides 工作台已同步 PlainDeck 0.11.0（上游 `e24105a`）：新增图层排序和多选、空格平移、整页和选区缩放，拖动松手后一次保存操作，缩略图及打印按需生成。[Slides 工作台](docs/slides-workbench.md)记录操作和合成性能检查。构建、Slides 类型检查、28 项集成与存储／导出回归通过。Web profile 的插件路径指向本源码，已构建新版资源；本次检查时 3080 未监听，验证使用临时资料库和独立 HTTP 服务，无热重载。已有独立 desktop 安装未替换。


已逐条复核 DSH 当前四个供应商的 37 条模型配置，并通过本机适配器捕获 33 条 Pi 路由的合成请求参数。Paper Library 合并两组等效选项：OpenCode Go 的 Claude Haiku 5.5 将 Minimal 并入 Low，Kimi For Coding HighSpeed 的四个档位合并为「开启推理」。旧选择沿用等效行为。其余 35 条路由的选项经热载前后逐条比较一致。宿主声明默认档位时，选择器会标明。51 项相关 JavaScript 测试、构建及 3080 单插件热载通过，未发出模型生成请求。

已实现资料库阅读侧栏、数据集目录及全局模型设置。大纲采用原始书签树，保留无跳转目标的分组并显示同级连接线。数据集检索以单篇 PDF 摘录为依据，经核对后可复用已有版本或事务性入库并绑定论文。全局模型和推理强度用于后续论文对话、伴学与整理，翻译与润色独立配置并显示实际提示词模板。

本轮 237 项 JavaScript 和 41 项 Python 定向检查、构建及 [1512×982 明暗主题浏览器脚本](scripts/desktop-ui-browser-fixture.mjs) 通过。3080 空闲后单插件热载返回 applied、无警告。9 份前端资源与源码一致，全局模型、提示词预览与数据集新路由均已核验。验收用合成资料和模拟模型，未刷新用户页面。伴学和后台整理队列的模型选择可跨重启保留。DSH 原生对话已经排入宿主但尚未执行的消息若在进程重启后恢复，会沿用宿主日志保存的模型。仅本地提交。

最新界面调整已把 PDF 大纲改成可折叠的缩进树，统一大纲和缩略图的切换控件，并按用途分组两层工具栏。「领域研究 → 全库图谱」复用原有图谱浏览及来源跳转，研究主题页与文献库共享控件和主题样式。「设置」默认弹窗，标题栏「全页设置」在同一设置表单上展开分类目录。构建及 179 项定向 JavaScript 检查通过，3080 正在提供此次更新的前端资源。当前浏览器留给用户刷新和视觉检查。

桌面界面已复查并调整。1512×982 明暗主题的文献表、PDF 阅读、批注、资料、设置和领域研究已在隔离浏览器验证。文献表与批注工具横向溢出降为 0，领域研究对照表首行提前 207 px。画板、LaTeX 与 Slides 做了代表性检查，既有完整脚本的未通过步骤见 [桌面布局检查](docs/ui-review-design.md#桌面布局检查2026-11-11)。3080 直接提供当前源码中的 12 份修改资源，用户打开的页面待刷新。本轮仅本地提交。

本轮新增文献标题下的划线阅读轨迹，源码提交 8e07050、构建、相关回归与隔离视觉验收已完成。并发资料补全结束后，3080 单插件热载返回 applied、warnings=[]；6 份前端资源与源码一致，新路由、4 项设置及真实 PDF 的有界分布返回已验证。重载前后会话 running=0、分析队列=0、16 条手写全 saved，旧失败／中断记录保留。没有刷新用户页面；用户保存草稿后自行刷新即可载入条带。

上一次运行端验证：AI 阅读原生蓝色虚线筛选与 DOI/arXiv 手动核验入口已启用。后台分析自行结束、队列归零后，3080 单插件热载返回 applied、warnings=[]；reader-search.js 与 workbench.js 实际资源与源码一致，AI 样式筛选新参数已验证。517 个会话无 running、16 条手写已保存，历史失败/中断记录保留。当前浏览器未刷新；用户保存草稿后自行刷新才能加载新脚本。

当前已完成 POI／建筑信息使用分析两列及派生桑基维度。表格共九列，支持同源筛选、排序和导出；多标签分别保留待核状态、来源与物理页码，不从区域聚合推断平均、不从POI或地块推断建筑绑定。原关系快照保持不变。

- 真实主题75篇均有两个分析字段，71篇有PDF物理页定位、2篇用网页全文章节、2篇缺全文保留未知；独立附录未取得的条目注明局部缺口。全部是AI来源支持分析、待人工核验，不等于全量逐行精读。私人证据与分析留在用户资料库，源码测试仅用合成资料。
- 关系快照67条与主题67篇唯一匹配；另外8篇只在文献表保留，不补造原维度。新增两项处理维度从主题实时派生，原维度/来源ID碰撞时使用唯一命名并保留映射。表格筛选与图共享范围，节点／色带及逐篇定位可反向筛表。
- 主题容量有界扩至4MiB/35分块，保留500篇及来源数量上限；2–10个选中维度、宽列距与多标签分数守恒。圆形过密明确提示减列或切桑基。
- 119项 Field Radar 合成回归：117通过、2既有跳过；构建与diff检查通过；另有12项隔离headless浏览器检查通过、页面错误0，覆盖新列筛选、节点反筛和图JSON下载。3080单插件在空闲检查后热载，application=applied、warnings=[]；四份前端资源与源码一致。未刷新用户窗口，保存草稿后刷新才加载新脚本。
- 12:49 UTC增量CAS导入成功；逐字读回一致，旧字段与关系快照不变。12:54 UTC最终接口all=75、指定一篇=1、空选择=0，新列筛选和派生标签均可读；75篇CSV已实际HTTP 200下载并核对新列/页码依据。运行会话0、16条手写全saved；旧generating实时为interrupted，历史失败/部分结果未清理。
- 本轮基线c2dbd36，开始时工作树干净；仅本地提交，不排队、不推送；不修改原论文或批注。

## 3. 最近变更：完成到哪里

### 划线阅读轨迹（2026-11-11）

- 标题下标签行左侧新增浅绿其他划线／浅蓝 AI 样式两层，默认高斯密度，可在两个共享设置入口切条带、调平滑强度、隐藏 AI 层或关闭。横轴是 PDF 页与页内位置，不是已读比例；来源未确认不称作人工阅读，未知和实际零明确分开。
- 后端按需只读原生根文字标记，无正文／备注提取或渲染，96 桶、2000 页与 20,000 原生批注上限。前端仅视野附近串行读取，120 篇／60 秒缓存，变更及刷新失效，取消和旧响应有保护。详见 [说明](docs/reading-distribution.md)。
- 89 项相关 JavaScript 检查为 88 通过／1 既有跳过；86 项 PDF 相关检查和最终完整 Python 987 项通过。8 项隔离浏览器检查覆盖位置、明暗／宽窄布局、设置重开及只读刷新；构建、语法、打包资源接线与 diff 检查通过。[验收记录](docs/validation/reading-distribution.json)。
- 合并并发提交前，全量 JavaScript 1872 项中 18 项失败已在原始 HEAD 6eb57a1 复现，不能宣称全套全绿。一次全量 Python 有外部扫描旧断言波动，单项及最终全套重跑通过。未修改这些无关功能。
- 真实 PDF 聚合样本只读抽查并比较原文件／目录字节，未修改真实数据；私人样本不进入测试或提交。已等待并发资料维护完成并确认空闲后单插件热载，applied、无警告；6 份前端资源与源码一致，运行端条带设置与统计路由可用。并发批注定位提交 9c87f4e 已保留，未混入本任务变更；其后的合并工作树 32 项冒烟与再次 8 项浏览器检查通过。当前用户浏览器未操作或刷新，不推送、不登记队列。

### arXiv 输入与解析版本分离（2026-11-10）

- 修复无版本输入被静默固定为 API 返回版本，以及既有无版本标识录入明确版本后来源丢失两处边界。原始输入、指定版本、解析版本和补入字段追加到 arxiv_sources；无版本 archive_location／URL 保持无版本。既有标识不覆盖，明确版本可作为独立来源保存并在表格提示。
- 已固定来源与新输入或解析版本冲突时拒绝混入；同一请求／解析版本幂等，最多 32 条／64 KiB，满额或旧格式异常不截断旧记录。历史条目不迁移、不猜测原始输入。
- 120 项相关合成 JS 检查、构建、语法及 diff 检查通过，独立只读代码复核通过。修正提交 997589c 在 3080 空闲检查后完成单插件热载：applied、warnings=[]；会话 running=0、分析队列=0、16 条手写全 saved，历史 failed/interrupted 保留。workbench.js 与源码逐字一致，运行端合成格式错误返回 HTTP 400，未访问或写入真实条目。真实版本合并行为的验证来自合成测试，不冒充真实库写入验收；用户页面仍未刷新。

### DOI 或 arXiv 预印本录入（2026-11-10）

- 文献表入口改为「输入 DOI 或预印本链接」，保留 DOI 核对；支持官方 arXiv abs／pdf／html、版本号、旧编号与常见链接尾缀。arXiv 标识与 DOI 分别保存，查询只用公开编号，不下载 PDF。
- 对照标题与已有作者后仅补当前文献缺失资料，保留原字段、草稿与明确版本；不创建第二条记录，不把题录中的正式出版 DOI 自动套给预印本。重复提交合并，格式、网络、身份及版本冲突均不写入，并发修改由修改戳拦截。
- 115 项相关合成 JS 回归通过（77 项标识符／录入／草稿／获取，38 项资料／导入／引用／HTTP）；未操作或刷新用户浏览器。同轮构建及空闲后的单插件热载已完成；版本来源的后续修正与验收见上一小节。


### AI 阅读原生蓝色虚线（2026-11-10）

- 新建 AI 阅读根标记为 `#2F80ED`、`3/2 pt` 虚线、`1.1 pt`。`library_annotate` 自动应用；普通人工 UI 不改。高亮请求转换为原生 Underline，便笺请求为带内容的 Square。
- 批注侧栏搜索的「AI 阅读（蓝色虚线）」只看原生颜色+线型，支持 BS、旧 Border、间接对象和有界舍入误差，不匹配文字。`annotations(ai_reading_only:true)` 返回匹配根和原生回复；同款人工标注也匹配，旧标注不迁移。详见 [协议](docs/ai-annotation-style.md)。
- 167 项 Python 与 30 项 JS 定向合成检查通过；已保存并重开 PDF 验证可见间断，且人工查看合成渲染图。无真实论文改动。构建通过。先等待最后一条 committing 分析自行结束，再完成 3080 单插件热载（applied、无警告）；前端资源和后端新参数已验证。未清空队列、重启宿主或刷新用户页面。
- 写入路径已核查：AI 工具创建走统一 profile；直接 HTTP/Python 需显式 profile；人工创建、Zotero 导入、回复/翻译/图像说明、手写与 LaTeX 自审保留各自语义，不批量重标。全文分析仍先产待审草稿。


### 手动核对 DOI（2026-11-10）

- 文献和数据集缺 DOI 时可输入编号或 `doi.org` 链接。按 DOI 查询公开题录，标题和完整作者名单在本机比对。通过后补入 DOI，版本冲突、登记题录缺失和不匹配均保留原资料。自动查找与重试入口继续可用。
- 构建及 80 项相关合成检查通过。3080 单插件热载无警告，核对了两份前端资源和输入校验接口。浏览器页面留给用户刷新后检查。

### 多维关系论文卡片（2026-11-10）

- 按维度显示分类标签，拆分 POI／建筑使用、处理和核验状态。展开可对照结构化字段、原始说明、物理页码和来源；补全仅由论文关系引用的来源。原快照和文献证据保留，分页及跳转文献表继续可用。
- 构建和 119 项相关测试通过。浏览器夹具覆盖 67 张合成卡片及联动、其他领域研究视图。3080 热载无警告；当前快照 75 张卡片已在隔离只读界面逐页核对，四页、七维、75 份可展开证据，无卡片溢出或脚本报错。

### 单篇摘要读取与自动翻译（2026-11-10）

- 优先读主题或本库已存摘要，再尝试 PDF 前两页的明确摘要区和已知 DOI 对应的公开题录。打开单篇后自动翻译，原文和译文分开；按原文和目标语言保存结果，失败可手动重试。入口与来源说明见 [领域研究](docs/field-radar.md#文献对照表复制到-slides-与本机导出)。
- 120 项相关 JS 测试和 26 项 Python 检查通过，构建通过。测试使用合成论文和模拟模型。3080 单插件热载无警告，6 份前端资源及摘要入口已核验。没有刷新用户页面。

### POI／建筑使用分析（2026-11-10）

- 两类分析分别记录使用状态、具体变量、空间汇总、建筑对象关系、生成/预测用途、学习表征、处理多标签及页码证据。未使用、已查未找到、未知和待核分开。
- `field-radar-usage.mjs`统一表格与派生关系语义；主题4MiB完整往返及CAS、无证据核验降级、原维度/来源冲突、未知/未匹配、待核传播和多标签守恒都有合成回归。
- 实际导入、运行端读取和原资料保全已核验；没有使用真实论文作为公共测试夹具。

### 文献表与桑基图联动（2026-11-10）

- 新只读身份桥保留匹配依据、歧义、冲突及未匹配覆盖；旧主题版本请求拒绝。表格 paper_ids 支持显式零篇，不退回全量。
- 原图筛选从仅高亮改为按选择重算；共享筛选、逐篇互相定位、独立快照模式、维度控制及宽度／列距均在现有插件中完成。
- 108 项回归无跳过，两组隔离浏览器夹具通过；覆盖空选择、未匹配、减少列、多标签守恒、导出、独立模式重连、旧请求取消及失败后不恢复旧图。构建与 diff 检查通过，无模型调用或真实论文测试夹具。


### 文献对照表全部显示与按列筛选（2026-11-10）

- 默认显示同一主题的全部已保存文献，可切换 20／50／100 篇分页；七列组合筛选先于分页，点击列名升降序排序。复制／导出默认全部筛选结果，也可选择当前页。未知、待核与冲突不升级成已核验事实。
- AI 单次 20 篇为模型草稿预算，与查看／筛选／导出独立。后端 `all:true` 保留单主题 500 篇、1 MiB 原始文档、2 MiB 派生单元格及 10 MiB 导出边界，超限明确报错。
- 122 项相关合成回归及构建通过，其中 37 项表格测试覆盖 205／500 篇全量、七列筛选、排序、导出回执、输入焦点、分页和旧请求取消。
- 空闲检查后，3080 单插件热载返回 applied、无警告；实际主题 69/69 全量、列筛选和待核状态已核验，数据版本未改。JS／CSS 与源码一致；没有刷新用户浏览器或重跑旧分析。

### 文献对照表默认载入与展开（2026-11-10，历史）

- 表头与边线跟随 DSH 明暗主题。进入文献对照表、切换主题、筛选、分页或勾选草稿后自动读取当前页的保存数据，读取失败提供重试。每页 20 篇，行内依据和页底来源默认展开。
- 48 项定向检查及构建通过，覆盖自动载入、旧请求取消、分页及重试。3080 返回的两份前端资源与源码一致，已打开页面留给用户刷新。

### 可复制到 Slides 的文献对照表（2026-11-10）

- 「领域研究 → 文献对照表」在同一主题、筛选和版本上整理组名、简称、任务输出、数据开放性、方法、年份、推理是否无需目标区域历史 OD。每页 20 篇，复制 HTML 富文本表格与 TSV，可导出 HTML／TSV／CSV／Markdown，复用原有私有导出目录及证据 JSON。
- 新原生工具 `library_field_radar_table` / `library_field_radar_table_export`，HTTP 对应 `field_radar_table` / `field_radar_table_export`；原有 CLI 增加 `--view literature-table` 和可选 `--analysis-request-id`、`--state-home`。
- AI 自动分析可生成最多 20 篇的 `paper_comparisons` 待核草稿，仅显式选择同版本已完成结果时用于表格；模型不能把自己输出升级为 verified。人工导入与 AI 使用同一逐格 schema／来源校验。训练 OD 允许、评估真值不等于输入；需目标区域历史／部分 OD 的补全或校准不符合，缺证据或冲突保留未知。不猜简称／组名，不混淆代码开源与数据开放。
- 113 项相关合成回归及构建通过，其中 37 项覆盖表格与分析链路；未使用真实论文作夹具，没有外部模型请求。前端为代码检查，实际 Slides／PowerPoint 粘贴效果及真实模型输出质量由用户验收。
- 3080 已完成单插件热载，应用结果 applied、无警告；前端资源与源码一致，新表格接口已启用。没有刷新浏览器、重启 DSH 或清理旧任务。用户保存当前草稿后刷新页面即可使用入口。文档与字段协议见 [领域研究](docs/field-radar.md#文献对照表复制到-slides-与本机导出)。


### 阅读项目筛选与文章分区（2026-11-10）

- 「阅读项目」加入类型、范围与排序所在的筛选行。表格、排序菜单和资料编辑使用「文章分区」，旧 JCR 记录可照常编辑。
- 「查出处评级」按刊名或 ISSN 查 OpenJournalRank 子领域 Q1–Q4，也可查 CCF。候选填入编辑草稿，保存后才入库。OpenJournalRank 来源注明报告年份、学科和版本。JCR、SJR、CiteScore 与 ICORE 可按来源手工登记。
- 87 项 JavaScript、30 项 Python 检查及构建通过。3080 插件热载返回 applied 且无警告，前端资源与源码一致。运行端按公开刊名查询 `Patterns`，返回 2025 年 Artificial Intelligence 子领域 OJR Q1。已打开的页面需自行刷新。

### 文献类型、DOI、收藏批注和 AI 问答（2026-11-10）

- 资料表新增独立的文献类型与文件格式列。选中缺 DOI 的期刊论文、会议论文、预印本或数据集后按公开来源触发查询；DOI 栏提供手动查询。已核对的注册 DOI 单字段保存，题录修改冲突由原有版本机制拦截。
- 「库 → 笔记」分页显示收藏批注并跳转原 PDF。收藏只保存定位信息，列表内容按页读取 PDF。
- 新 DSH 回复从已固定的引用和已完成的宿主消息提取问题、模型、时间，写入同一个原生回复对象。可识别的旧备注按问答分区展示，保存文本保留。详见 [README](README.md)。
- 154 项 JavaScript、45 项 Python 检查及构建通过。3080 在会话、分析、伴学与手写队列均无在途项时热载，核对 5 份前端资源与两个新接口。当前浏览器页留给用户刷新和验收。

### 资料表标签、稿件年份和出处评级（2026-11-10）

- 选中文献后可点「管理标签」，表格另起整行显示全部标签。手动标签可逐个移除，资料标签可从库内显示和标签筛选中隐藏并恢复，来源题录保留原标签。
- 空白年份可从表格直接进入资料编辑，类型新增「未发表稿件」。稿件年份沿用 CSL 日期字段，详情显示为稿件日期。
- 「查出处评级」按名称匹配 CCF 2026 年第七版，按需读取公开目录并在本机匹配。用 IJCAI 对照 CCF 官方 PDF，第七版为人工智能会议 B 类。ICORE、Clarivate 提供官网入口，JCR 仍按报告年份和学科录入。详见 [README](README.md)。
- 82 项定向检查及构建通过。运行端先核对分析和写入队列，再热重载插件。真实界面交互由用户验收。

### 从 PDF 链接恢复正式出版 DOI（2026-11-10）

- 「补全资料」与「复制 APA 7」在 PDF 下载链接或无 DOI 的出版页面之后继续按题名核对。优先 Crossref，备选 DataCite。已知为正式出版的条目不套用同题名预印本 DOI，多 DOI 无法消歧时提示核对。补全过程不下载 PDF。
- 「补全资料」仍生成待保存草稿。APA 7 优先用已核对的 DOI，只有 PDF 下载链接且无 DOI 或可核对的出版页时阻止复制。
- 53 项合成回归和构建通过。3080 插件热重载返回 `applied` 且无警告。对用户指明的 DynaOD 条目只读补全，返回正式 DOI `10.24963/ijcai.2026/362` 和页码 `3259–3267`。运行中 APA 响应包含正式 DOI 和页码，原目录字段保持原值。

### 文内搜索开关和 APA 7 复制（2026-11-10）

- 完整词匹配和大小写分别用开关，切换即重新搜索已有关键词。文内搜索按钮可展开或收起，保留本篇查询和已得结果。
- 「复制 APA 7」先检查单篇引用资料，缺项时复用有界的 DOI、公开链接或已知发表条目的题名核对。核验后的补充只用于此次 CSL 排版，仍缺必要字段时提示缺项并保留剪贴板。无 DOI 本身不拦截，旧的手动补全和批量引用接口沿用原行为。
- 定向验证使用合成资料，覆盖出版类型、作者姓名、页码和文章编号、查找失败及复制拦截。真实浏览器交互由用户验收。
- 3080 插件热重载返回 `applied` 且无警告。三份前端资源与源码一致，新引用接口已验证启用。重载前确认无在途会话或写入，留存的中断／失败记录保持原样。打开的页面需刷新以载入脚本。

### 点击 PDF 批注定位侧栏（2026-11-11）

- 按批注 ID 定位所属卡片，跨批注分页时先翻页，再滚动高亮。筛选仍包含目标时保留筛选，目标被过滤时恢复可见；PDF 阅读位置保持原位。
- 构建与 106 项定向检查通过，覆盖多页批注、关联笔迹、延迟读取和编辑导致的延迟渲染。3080 已返回更新后的 `app.js`，已打开页面需刷新。

### 批注译文、空备注和原文范围（2026-11-10）

- 译文放在原文下方并由「展开翻译」控制；空备注默认收起，非空及恢复草稿保持可见。
- 「编辑原文范围」在 PDF 旧选区两端显示可拖动的起点和终点，实时预览增减范围，点「保存新范围」写入。无法可靠定位旧选区时仍可在原页重新选字。支持有稳定身份的高亮、下划线、删除线与本插件便笺。保存沿用原生批注身份与版本检查，旧译文和回复需对照新选区。
- 保存与取消固定在 PDF 阅读区底部。右键菜单随位置与操作变化。编辑时提供保存和取消，阅读时提供复制选文、文内搜索、定位该页批注和整页显示，论文标题栏提供标题、引用、详情和 PDF 下载。
- 本轮构建和 73 项定向检查通过，覆盖保存入口、右键菜单、端点拖动及原有批注操作。真实页面交互由用户验收。


### Field Radar：多维关系与原生代理分析导入（2026-11-10）

- 现有「领域研究」内增加「多维关系」页，将明确导入的 companion JSON 渲染为桑基图、圆形轨道和分页证据；不执行来源 HTML/JS。来源中的本库链接经唯一匹配核验。
- 导入采用有界校验、内容寻址分块与 revision CAS。新增本地原生代理分析适配，将已完成且有来源的分析选入现有 AI 面板，保持待审阅，且不会调用外部模型。参见 [关系页](docs/field-radar.md) 与 [分析导入](docs/field-radar-agent-import.md)。
- 源码测试使用合成输入；私有论文、关系数据及逐文档分析仅保留在用户本机资料库。本次未刷新用户页面、重载宿主或对外部署，不能据源码和隔离测试宣称当前打开页面已加载新版。


### 阅读界面：备注提问、大纲和搜索（2026-11-10）

- 每条备注标题旁提供独立「问 DSH」，提交前保存对应备注；原批注底部的总按钮移除。
- 大纲以层级线和缩进展示，按当前 PDF 页高亮最近的章节；同页多个章节按目录顺序选最后一项，不能据页码判断页内位置。可切换纯大纲或页面缩略图，缩略图每组最多 50 页、按需读取且最多并发两次。
- 文内搜索提供部分／完整词匹配及区分大小写；按 PDF 可选文字定位，不执行 OCR。合成 PDF 和定向界面代码检查通过；真实浏览器交互待用户验收。


### 论文资料无法编辑/保存（`a7bf741`）

- 修复 PyMuPDF 1.28 下重复保存内嵌 `paper-library.csl.json` 报 `Name ... already exists`：更新现有附件流/xref，保留名称树、其他附件和批注；仍走备份及原子替换。
- 未注册阅读面板的可见性查询返回 false，避免页面初始化触发 `Unknown reading panel`。
- 元数据表单补齐卷、期、页码、出版者及草稿字段；APA 7 继续经 CSL 生成，缺失必要信息时可见提示，不伪造作者/DOI。
- 导入时对缺 DOI 且标题可靠的资料执行有界 Crossref 精确标题候选匹配；已有便携元数据不完整时补查。查询失败不能阻止原资料保留。
- 历史记录中的验证：50 项 Python、64 项编辑/导入/引用/面板、32 项元数据查询，共 146 项；构建和 diff 检查通过。本轮没有重跑这些未改动测试。
- 验证边界：合成 PDF 重复保存及附件保留已测；真实论文保存、真实网络补全及用户当前页面的交互未在本轮验收。

### 问题放置预检（`7d774d1`、`64ce36c`）

- 独立只读模块 `dsh_paper_library.placement_preflight`：按逐题登记、来源/版本/对象/用途、物理页、文件 hash、唯一原文和逐行 quad 检查计划。
- 22 项合成回归；不通过时不写 PDF。重复锚点不能任取首个；换行的多个 quad 不等于多个命中。
- `64ce36c` 修改的是 `skills/paper-library-notes/SKILL.md`：要求原生写入前先预检。**这是调用流程约束，不是所有宿主写入接口已强制接入。**
- 尚未改写真实旧批次，结构检查也不等于答案语义已核验。详见 [问题放置](docs/question-placement.md)。

### 阅读协议与模型/大纲

- `1e37300`：协议 v5 共 36 题，新增移动数据、建筑、方法命名等 13 题；旧 v4 宿主兼容、sessionId 传播及按问题范围打包。记录为 237 项合成检查；不证明任何私人论文集合已经读完。
- `73789bc`：PDF 原生书签大纲；无书签时按需、有界地扫描标题，不调用模型。设置中显示实际 provider/model，支持论文和语言工具分别选择，保护忙碌会话。
- 大纲/模型记录为 5 项 Python、38 项 JS及构建；真实 UI 尚待用户验收。
- `984c6f8`：原文默认四行预览；备注可展开，保持同一输入 DOM，避免切换时丢焦点。

其余已有能力包括原生矩形/自由笔画与回复、截图/图像说明、批注来源筛选和多关键词搜索、全文搜索与定位、全宽/整页、资源预算、收藏和层级标签、语言词条、图谱分页及引用关系。功能存在不等于所有旧问题均已在当前宿主复测；证据按对应主题查历史或测试。

## 4. 下一步优先级与完成判据

1. **交接检查已完成**：本文件相对链接均存在，归档完整包含整理前的原始字节，`git diff --check` 通过；本轮限定文档提交并排队。无需为纯文档整理重跑全套应用测试。
2. **用户现场刷新后的元数据验收**：用户先处理未保存草稿，再刷新 Paper Library。确认选中条目能打开正确表单，连续保存不报附件重名，重开仍保留修改；若需要写真实论文，严格沿用用户授权范围，保留备份。
3. **若继续排查编辑问题**：区分旧页面缓存、阅读面板错误、元数据附件写入、状态版本冲突；先取实际错误和请求结果，不能仅凭截图重新实现已经修过的功能。
4. **若继续 DOI/APA 完整性**：用合成测试覆盖字段传播、候选不唯一/无匹配/网络失败；真实补全只在授权文献范围进行。DOI 缺失不等于无 DOI，资料齐全前不承诺完整 APA。
5. **旧分析任务**：本轮只确认没有活动任务；留存失败记录未诊断，不自动重启全文分析，不恢复全部旧批次。用户再次要求时先读任务状态/覆盖结果，再做有界恢复。

旧对话中提出过的大量特性不应全部重新排成待办。是否完成需查当前实现与相关回执；最新明确要求优先。

## 5. 代码与资料导航

| 工作线 | 首选入口 |
| --- | --- |
| 产品/安装/许可证 | [README](README.md)、[英文说明](README.en.md)、[第三方许可](THIRD_PARTY.md)、`package.json` |
| 宿主注册、工具与服务 | `src/harness/index.mjs`、`cordis.patch.yml`、[API](docs/api.md) |
| 论文伴学/全文整理队列 | `src/harness/companion-queue.mjs`、`src/harness/paper-analysis-queue.mjs`、[无界面分析](docs/headless-analysis.md) |
| 分析问题与兼容 | [问题协议](docs/reading-questions.md)、[兼容说明](docs/research-os-compatibility.md) |
| PDF/元数据/批注 Python | `src/dsh_paper_library/`；按函数或报错文本搜索，避免整包读取 |
| 导入、元数据查找、APA | `src/import-pdf.mjs`、`src/paper-fetch.mjs`、`src/citations.mjs` |
| 阅读及表单界面 | `web/app.js`、`web/workbench.js`、`web/reading-panels.js`；先定位函数再读 |
| 本地状态和手写队列 | `src/local-state.mjs`、`src/ink-queue.mjs` |
| 公式与元素提取 | [公式识别](docs/formula-detection.md)、[自动解析](docs/auto-parse-flow.md) |
| 图谱/阅读证据放置 | [问题放置](docs/question-placement.md)、`src/dsh_paper_library/` 和对应图谱前端 |
| Slides / PlainDeck | [演示工作台](docs/slides-workbench.md)、`src/slides/`、`vendor/plaindeck/` |
| 领域研究 | [Field Radar](docs/field-radar.md) |
| 验证证据 | [回执索引](docs/validation/README.md)、`tests/`、`tests-js/`、`scripts/` |

`docs/validation.md` 及回执可能对应旧日期；检查时间、输入、模拟模型/真实模型、代码版本后再引用。单个成功回执不能证明当前所有功能可用。

## 6. 3080 热重载操作约定

- 本机 DSH 源码位于此仓库同级组织以外的 `deepseek-ai/deepseek-harness` 仓库；优先读取其当前运维说明和 plugin-manager 实现，接口可能变化。
- 本轮 web profile 的包是源码 symlink，Python worker 按需启动；静态文件按请求读取；已加载的宿主 JavaScript 需要热重载，已打开的浏览器还可能保留旧脚本。
- `src/client/` 有改动时，热重载前先构建配套的 `lib/` 资源。画板 Markdown 验收应使用实际服务返回的解析器生成导图，并走一次 `board_save`／`board_get` 确认文稿能回读。
- 宿主身份及一次性入口由明确的 `$DSH_HOME/web-url` 读取，仅在进程内部交换 cookie。**不要打印 URL token、cookie、模型凭据或整份宿主配置。**
- 已验证 RPC：`pluginManager/listPlugins`、`session/list`、`pluginManager/setPluginEnabled`。只操作 `include:paper-library`，保持 `enabled=true`；不先禁用，不重启全宿主。
- RPC 请求为 `POST /api/<method>`，JSON 包含 `type: client-request`、唯一 `rpcId`、`method`、`payload.args`；会话查询用 `{_request:{}}`。重载调用参数 `{id:"include:paper-library",enabled:true}`。
- 插件 API 为 `POST /api/paper-library/api`，如 `{action:"ink_queue_list"}`。仅输出状态/计数，不输出笔画、批注全文或模型配置。
- 分析/伴学状态在 `$DSH_HOME/paper-library/<libraryId>/state`；libraryId 由规范化库路径派生，勿硬编码或把私人状态提交到源码库。
- 若存在 running session、queued/preparing/sending/reading/generating/committing 或未保存手写，等空闲再重载；不能清空任务伪造空闲。历史 failed/uncertain 应分别交代。
- 返回 `application=applied` 且无异常，再检查插件 API 与静态资源；若是 restart-required 或错误，不能说成功。
- 刷新页面前保留草稿；有冲突提示时，不以刷新或覆盖远端数据消除提示。新版脚本已提供不代表用户当前页面已加载。

## 7. 检查与 Git 收尾

按改动选择最小充分检查，不默认全套：

```sh
# JS 元数据、导入、APA、面板相关回归
node --test tests-js/paper-metadata.test.mjs tests-js/import-pdf.test.mjs tests-js/citations.test.mjs tests-js/reading-panels.test.mjs tests-js/metadata-lookup.test.mjs
# 只读放置预检回归（项目环境）
uv run python -m pytest tests/test_placement_preflight.py
# 改动构建相关资源时
npm run build
# 所有源码/文档交付前
git diff --check
git status --short --branch
```

测试仅用合成文档；不把真实用户论文当测试夹具。上面是复跑入口，不表示本轮已全部执行。前端一般交用户手动检查，只有明确要求时做交互/视觉验收。

验证后仅暂存本任务路径，自动提交；按用户全局 Git 工作流加入既有每日推送队列。不新增调度器、不强推、不顺带提交私人库或运行依赖。明确要求立即推送时才按该任务授权正常推送，并核对远端结果。

## 8. 必须保留的工程边界

- 这是独立 DSH 插件，不是 Zotero 扩展。受管文献和私人目录在用户选择的位置、Git 之外；不改导入原件或实时 Zotero 数据库。
- 批注为标准 PDF 对象，读回以 PDF 为准，不能靠目录数据库中的批注副本补出结果；保留外部批注与附件。写入前备份，序列化重开验证后原子替换。
- Python 按需启动；不常驻 PDF 引擎、不默认嵌入模型、不后台全库解析。页面渲染、结果、缓存、队列与并发均有界；资源预算不是整个应用 RSS 的硬保证。
- 宿主模式复用已配置模型；独立入口只用调用者明确指定的配置和凭据，不扫描私人配置找密钥。模型图像能力以实际配置/请求结果验证，不能只凭名称断言。
- 元数据错误必须可见；APA 使用 CSL；不得编造作者、日期、DOI或把缺失字段静默当完整资料。
- AI 输出、推断、原文、人工备注明确区分。分析覆盖按问题/页面/失败项报告，不能用批注数量充当完成证明。
- 原创代码 MIT；PyMuPDF 默认运行时 AGPL/商业许可，CSL 等保留单独许可，不能宣传为整套 MIT-only。

## 9. 后续如何维护本文件

- 每次只替换当前状态、最近变化、下一步及其证据；不要在顶部无上限追加长段。
- 目标 200 行以内、约 15 KB 以内。详细设计进专门文档，验证数据进对应回执，历史经过进归档；本文件只留可检索锚点。
- 每条完成状态注明源码提交或检查入口，并区分历史记录/本轮执行、合成/真实、服务端/浏览器。
- 不把私人 PDF 路径、鉴权入口、完整任务输出、凭据、临时脚本堆进公共交接。
- 接近上下文上限时先写入已观察结果、当前未完成动作及下一步判据，再继续；避免下一轮重新读全库、重做已通过检查或重复询问授权。
