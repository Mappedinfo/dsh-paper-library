# Changelog

本项目采用语义化版本。每个发布版本在 GitHub Releases 与 Git 标签中同时提供。

## 未发布

- 「论文对话」专属工作区重构：右侧栏停靠、位置切换、提示 UI 与自动建议模块（未发布，保留全部原有会话/快照/写回/引用功能与 DOM id）：① 右侧栏新增「对话」页签（`reading-sidebar-paper-chat`，位于 `资料库 | 批注 | 对话` 位置），点击顶部工具栏 `对话` 或批注的「选作提问材料」时默认停靠在右侧栏（不再默认弹一个遮住 PDF 的小悬浮窗），与批注一样支持左右互换、拖宽和收起；对话头部提供 `侧栏 | 浮动` 分段位置开关，可随时切回可拖拽/可缩放的悬浮小窗（也支持窄屏底部上下文 Dock 的 `AI` 页签，三处切换自动恢复 DOM 锚点互不抢占）；放置偏好持久化在 `reader:layout.chat_placement`（默认 `rail`），`panels.show('chat')` 原有悬浮语义保留兼容。② 对话内部改为分区卡片布局（移动原节点不克隆）：顶部条整合模型胶囊 + 状态点（绿点已同步/红点错误）+ `侧栏|浮动` 切换 + `主对话 ↗` + 关闭（浮动窗下隐藏内层重复 `×` 只留外层窗口按钮）；新增可展开「模式与提示」说明卡（讲清「在这里发送＝冻结快照、回复可写回 PDF 批注」与「用 DSH 原生对话＝`主对话 ↗` 打开该篇论文的原生 DSH 会话可用宿主工具/审批/模型选择、阅读器保留；`放入主输入框 ↗` 只追加草稿与冻结引用不发送」的区别与成本说明，`.paper-chat-cost` 移入该卡）；消息流 `#paper-chat-messages` 取消固定 240px 上限改为 `flex:1` 自动填满剩余空间；「提问材料」做成默认展开、可收起的分区卡（`新增与更新`/`选择`/`全部`、材料 chips、作用域与 24k 预算条、引用抽屉与覆盖状态都归在这一块）；原 5 个常用问题 chip + 6 个预设模板 chip + 3 个摘要档位按钮收进一个默认折叠的「提示词库与摘要粒度（点选填草稿）」抽屉并分三个小标签组（原按钮与 id 全部保留、点击仍只填草稿不发送）；输入框固定在底部不被挤走（默认 4 行高度，`Ctrl/⌘+Enter` 快捷发送）。③ 新增「自动建议」模块：固定在输入框正上方始终可见，纯本地根据当前已选材料数、临时选文、论文题名主题和最新 AI 回复自动计算 3 条建议卡片（带分类标签，如「材料整合/证据核验/综述成稿」或「选题拆解/方法假设/审稿视角」或回复跟进项），点击只填入输入框供用户修改绝不自动发送、零模型调用；「换一批」按钮轮换建议池，切换材料/新回复/切论文时自动更新。④ 修复 `app.js` 初始化 `PaperLibraryChat.create` 漏传 `panels` 导致放置切换按钮无法调用面板的潜在问题（以闭包前向对象传入解决创建顺序）；宽阅读模式下底部上下文 Dock 可见时为共享侧栏预留底部安全间距，避免伴学开关被 Dock 条遮挡。⑤ `i18n.js` 补新增界面词条（`侧栏`、`浮动`、`建议提问`、`换一批` 等英文映射）。验证：新增 `tests-js/paper-chat-suggestions.test.mjs`（纯建议生成器与双放置切换 DOM 迁移/持久化单测），相关 60+30 项单测全过；合成库真实 Chromium 21 项端到端检查全过（默认右侧栏停靠 PDF 不被遮挡、输入框发送键免滚动可见、建议点击只填草稿零 `chat_send`、`换一批` 轮换、提示展开、侧栏↔浮动互切、底部 Dock 双向切换、关闭恢复原批注页且草稿保留、桥接入口可见，`pageErrors` 为 0）；真实 DSH 3080 只读实机 12/12 检查通过（`deepseek-flash · 已同步`、`#paper-chat-open` 桥接就绪、停靠右侧栏、自动建议点击零模型调用且恢复原草稿、侧栏↔浮动互切正常、底部开关不被 Dock 遮挡）；`verify-ui.mjs` 81/81 通过。未向用户真实论文发送任何模型消息或改动 PDF/批注。

- 阅读侧栏批注卡分组重构与工具栏组织优化（未发布，功能与全部 `data-note-action` 保留）：批注卡从原先多层按钮堆叠 + CSS `order` 硬排改为清晰的语义块——① 头部信息条：`第 N 页` 胶囊链接 + 带批注色圆点的类型标签 + 日期组合（`.annotation-meta-info`），右侧 `样式/定位/☆/翻译` 整组不换行，字号从原 9–10px 提升到 11–11.5px。② 原文块：批注色左边线 + 柔和同色底纹，`原文` 与 `编辑原文范围/展开原文` 同排右对齐；原文未超出 4 行截断时自动隐藏无意义的「展开原文」。③ 备注块：独立浅灰底圆角容器，标题行左侧 `备注 N + 已保存` 合并信息组、右侧展开按钮，消除原先 `问 DSH` 随机孤行与「展开/添加备注」字数不同导致的行高跳动；内联输入框按内容自适应高度（上限 160px，超出才内部滚动，不再固定 78px 小滚动框）；展开按钮改为直观二态（`添加备注`/`编辑备注` ↔ `收起`，替代原来含义模糊的 `添加备注→展开→收起` 三态）；`问 DSH` 放入专属 `.annotation-note-cta` 槽成为全宽浅强调色主行动按钮（`companion.js` 优先挂载该槽，无槽测试夹具回退原 heading 完全兼容）。④ 底部操作区：新增 `.annotation-note-tools`（`手写/编辑`、独立 `＋ 备注/追问`、`标签`；说明 `title` 明确 `编辑` 只是聚焦上方备注输入框，不再伪装成灰底主按钮）与 `.annotation-actions` 内两个带 `role=group`/`aria-label` 的分组胶囊（`提问材料与词条`、`复制原文与删除批注`），彻底去掉 `order` 覆盖；所有原有 `data-note-action`、选择器与事件委托保持不变。⑤ 阅读工具栏 `#toolbar-reader` 内拆成 3 个带分隔线的有序子分组：`PDF 缩放与页面显示`（缩放步进器、`100%` 占位输入框、`适宽/整页/单页/双页`、`去白边适应`）、`标注锁定与 AI 镜头`（锁定/翻译/问 DSH）、`返回与批注定位`（返回刚才位置、文内搜索、定位本页批注）——消除原来缩放占位符 `全宽` 与按钮 `全宽` 并排撞名、`翻译/问 DSH` 插在缩放与适应宽度中间的顺序混乱（重复执行 `arrangeControls` 自动清理空分组壳、幂等不堆积）。⑥ 批注工具行下拉箭头统一：`常用配色` 原先使用浏览器默认左三角而「笔输入/阅读显示」为右侧 `▾`，现统一为右侧 `▾` 并补展开态高亮；`i18n.js` 补 `适宽` 英文映射。验证：新增 `tests-js/annotation-card-layout.test.mjs` 与工具栏分组单测，定向 53/53 通过；21 个批注/阅读测试文件与 HEAD 基线做严格失败标题差集新增失败 0；`verify-ui.mjs` 81/81 通过；阅读布局浏览器 fixture 9/9 通过（零浏览器错误/零外部请求/零模型调用）；隔离合成库在 1266×1301 及 226px 窄卡片实测备注标题恒为单行 22px、整理行单行 25px、零横向溢出。本次验证未修改任何用户 PDF 或批注。

- 统一推送与发布流程（`npm run release` / `scripts/release.mjs` + `.github/workflows/release.yml`，文档见 `docs/releasing.md`）：默认只推当前分支；`--release` 打 tag 并幂等同步 GitHub Release（自动取 CHANGELOG 版本段作说明，支持 `--title`/`--draft`/`--prerelease`/`--tag-name`）；`--npm` 默认走 CI 模式触发仅 `workflow_dispatch` 的 `release.yml` 在云端发布 npm（优先 npm Trusted Publishing OIDC + `--provenance` 免 token 免本地 challenge，兼容 `NPM_TOKEN` secret 兜底），本地仅依赖 `git` 与 `gh`，不再要求本机 `npm login`。也可 `--npm-mode=local` 显式本地发布（支持 `--otp`）；支持 `--npm-strategy=direct|stage`（或 `--npm-stage`）与 `--dist-tag`：direct 走 `npm publish` 直发（需 Trusted Publisher Allowed actions 勾选 `npm publish`），stage 走 `npm stage publish` 上传 Staged Packages（无需额外勾选权限，CI 零 2FA），上传后自动打印 stage-id 与 npm 网页 Approve 审批指引。流程按 npm → tag → Release 顺序执行、支持 `--dry-run`、`--watch`、`--force-tag` 守卫与中断后幂等重跑；新增离线单测 `tests-js/release-script.test.mjs`。

## v0.7.2 — 2026-12-30

本版汇总下列此前积累在 `0.7.1` 之后的未发布改动并统一发布为 `0.7.2`（各条目内「版本保持 `0.7.1`／未发布」字样为开发期状态记录）。重点包括：Paper Library 中英文界面国际化（`ui_language` 跟随宿主或手动切换）；库、阅读、LaTeX 与工作台四批 UI/交互重构（P0 快捷键与工具守卫、宿主原生快捷键/右键/`@` 引用/命令面板接入、@container 容器自适应与非模态统一检查器与列预设、阅读三态与 AI 镜头零批注污染、AI 材料 chips 与 24k 预算条、LaTeX 三通道编译诊断与 F8 跳转与恢复卡、画板 Delete 仅移除板内实例与撤销、按 `?view=` 懒加载脚本清单）；Overleaf × Office 层次配色与「编译选项」下拉修复、LaTeX 项目设置菜单顺序与路径粘贴清洗、百科/词典词条「AI 补充与完善」；DOI 远端题录与 PDF 错配拦截（Issue #11）、阅读模式 PDF 常驻窗口/缩略图批量渲染与有界缓存提速、LaTeX 竖屏多页预览窗口与批量预取回看零重载。

- LaTeX 工作台竖屏与 PDF 预览加载/回看优化（未发布，版本保持 `0.7.1`）：解决竖屏「同时最多展示 3 页、页缝一点点加载、滑下后上面页被销毁、回看又重渲染」的问题——① `web/latex-workspace.js` 原写死单页 3 行／双页 2 组的 `pdfNearby` 窗口改为视口感知的动态行窗口：完整覆盖当前 `preview.clientHeight` 内全部可见行并加相邻余量（单页上限 10 行、双页上限 8 行），竖屏高视口下一屏所有可见行都挂载。② 窗口滑动时不再立即 `revokeObjectURL` 并删除出窗页，改为最多 48 页压缩 PNG Blob LRU 缓存（LRU 去重时多余 Blob URL 也显式回收，无 URL 泄漏），回翻已渲染页直接命中缓存。③ 新增只读后端动作 `latex_pdf_page_batch`（`latex.py` 单进程一次打开 PDF 渲染 1–4 个不重复整数页，返回与单页完全一致的像素图/words/批注几何，`12 MiB` PNG 预算游标 `next_pages`，单页 `ValueError` 隔离为 `{page,error}`，原件不变；`src/bridge.mjs` 接入 `latexActions` 与 30 s 超时白名单）：前端当前目标页走专属单页 `latex_pdf_page` 直发（按缓存键 `pdfRasterTasks` 单飞去重；显式跳页不被慢页批次卡住，被动滚动进入在途预取页复用原请求不重复发），邻页后台预取按 ≤4 页合批且全局最多 1 个后台批量 HTTP 请求在飞（不挤满 `/api` 的 `jsonRequests >= 2` 429 准入槽）。批次 flush 与每次发送前剔除已命中缓存或已被取代的任务；后台预取遇 429 零退避重试立即让位（阶段归位 `idle`，进入优先级再加载），前台目标页 429 退避在循环与醒来后均复查任务有效性。④ 顺带修复改动过程中引入的「历史版本主目标页误调当前 PDF `latex_pdf_page`」bug（按 `source.kind === 'version'` 优先分支调 `latex_version_pdf_page`）。验证：`tests-js/latex-panel.test.mjs` 99/99 通过（新增竖屏多页窗口与回看零重渲染/零吊销断言）；`latex-tools`/`b3-latex-diagnostics`/`pdf-reader`/`page-render-cache` 69/69、Python 批量/编译/缩略图测试 11/11 通过；桌面浏览器合成 fixture（真实 `latexmk` 三引擎）前 7 项含批量并发预取、动态窗口滚动与原生批注补丁稳定性全部通过（后续 SyncTeX 步骤因本机 TinyTeX 未安装 `synctex.exe` 环境缺工具未执行，基线 lualatex 设置保存菜单亦存在独立时序抖动）。DSH 3080 重启后在真实 109 页 `review/main.tex` 只读实测（1389×2506、DPR 1.5、预览视口高 2322px）：窗口常驻 5–6 行、4 段下滑与返回顶部各位置可见页 100% `ready`，全程 `revokeObjectURL` 0 次、重复页渲染请求 0 次、`pageErrors` 为 0；冷加载首屏全部可见页就绪约 882 ms（自首个占位行出现起约 1.78 s）。测试与浏览器验收全程只读、未改用户 PDF 与批注。
- 阅读模式 PDF 与侧边栏缩略图加载/驻留优化（未发布，版本保持 `0.7.1`）：针对「每次都要重新加载、刚滑下去上面的页就被销毁、回看又重渲染」与缩略图加载慢的问题做四层有界提速：① 前端 `createPageWindow` 解耦加载优先级窗口与 DOM 常驻窗口——单页常驻上限从 3 页提至 8 页、双页从 4 页提至 12 页，不再因滑出当前 `wanted` 列表立即销毁 DOM，而是只在超出常驻预算时按距当前视口远近淘汰，且跳页时旧页保留到新页就绪，消除白屏闪烁；同时加入 ±6 页邻域内完成即装守卫与视口下方预取（单页加载列表最多 5 页、双页 6 页），加载请求保持严格串行。② 前端 `pdf-reader.js` 新增有界内存位图 LRU 缓存（最多 28 页／约 36 MB，键含页码、缩放、revision），命中时不显示加载转圈、不发网络请求；HTTP 层（`src/http.mjs` + 新模块 `src/page-render-cache.mjs`）新增有界 LRU 页面/缩略图/`annotation_preview` 缓存（40 项／48 MB），键绑定 PDF 文件大小+mtime+inode 指纹并在批注等写入 HTTP 动作时同步清理对应论文缓存——回看页直接内存返回，不冷启动 Python。③ 新增有界批量缩略图动作 `paper_thumbnails`（`paper_retrieval.py` `thumbnails_page` + `core.py`/`bridge.mjs` 路由与参数白名单，`start_page`、`limit` 1–24、`max_edge` 128–512，每页 PNG ≤512 KiB、不含批注、只读不改原文件，以 `file_version` 前后校验文件未变）：一次 Python 进程打开一次 PDF 渲染一批，替代原来每页一个 Python 冷启动；在 `bridge.mjs` 中标为低优先级 `background`（250 ms 冷却）让位前台阅读请求，超时 15 s、输出上限 8 MB。前端 `paper-outline.js` 改为按 ≤24 页连续分批请求并优先视口附近批次，实例内缓存最多 200 个已解码 `<img>` 元素，切换缩略图分组时同步复用已缓存图片、返回旧分组零请求；对批量请求与主阅读页请求统一加 429/`WORKER_QUEUE_FULL` 有界抖动退避（重试前校验任务仍有效），修复了启动并发挤满 HTTP 2 槽导致首屏 PDF 429 后卡死「已有请求正在处理」不重试的问题。④ 批注栏矩形截图预览前端缓存由 16 张/60 s 提升为 32 张/10 min（key 带批注版本）并接入 HTTP 缓存。验证：新增缓存单测与真实后端 HTTP 集成测试（二次命中缓存、写入高亮批注后缓存自动失效且新光栅变化）、Python 批量缩略图测试（30 页合成 PDF 分批、预算边界拒绝非法参数、原件 SHA-256 不变）全过；所有 `*reader*`/ `*pdf*` 单测 121/121 通过；HTTP 测试与基线差集新增失败 0；`verify-ui.mjs` 81/81 通过；阅读布局 fixture 9/9、缩放 fixture 8/8 通过（驻留断言同步更新为单页 ≤8/双页 ≤12）。3080 真实 32 页 PDF 实测：冷页渲染 473–759 ms → 缓存命中 6–10 ms；旧逐页缩略图 6 张耗时 2.68–2.89 s，新批量 24 张冷渲染仅 1.32 s（单张均摊快约 8.5 倍），缓存批次 15 ms；侧栏首批缩略图 261 ms 出图；滚动离开再回看时第 1、2 页全程保持已加载未销毁，整趟往返只对 6/7/9 三个新页发出 `page` 请求，对回看旧页零请求；缩略图切组返回零新增批次请求。
- 修复 Issue #11（DOI/文章链接导入时远端题录与下载 PDF 不匹配）：`src/import-pdf.mjs` 在判定远端标题与 PDF 不一致时不再继续关联 PDF、以本地解析结果入库，而是仅保存白名单远端题录，保留请求的 DOI、URL、作者等字段；结果状态为 `metadata_only`、`pdf:false`，记录写入 `acquisition.metadata_identity.status:'unmatched'`、`acquisition.pdf_attachment:'blocked_mismatch'` 与 `acquisition.review_required:true`，并返回「未关联该 PDF，仅保存远程文献资料」警告。带内嵌 portable metadata 的错配 PDF 同样被拒绝；用户直接提供的本地 PDF 及其未匹配引用 DOI 的既有待核验行为保持不变。扩展 `tests-js/import-pdf.test.mjs`（含 portable metadata 错配用例），并在 `tests-js/intake-flow.test.mjs` 新增合成 DOI + 临时库集成回归；相关定向测试、`tests/test_core.py` 与文档构建通过，版本保持 `0.7.1`，未发布 npm。
- Paper Library 中英文界面国际化（i18n，未发布，版本保持 `0.7.1`）：新增设置项 `ui_language`（`'system' | 'zh' | 'en'`，默认 `'system'` 跟随 DSH 宿主语言），在 `src/harness/settings.mjs` 与 `src/harness/index.mjs` 的 `Config` 中注册校验、写入校验拒绝非白名单值；DSH 原生设置卡（界面分组）、插件详情页配置卡和独立模式本地设置弹窗均提供「界面语言」下拉（三端同一设置源），保存后所有已打开的 Paper Library 页面无需刷新即时切换。新增 `web/i18n.js`（在脚本清单第一个加载、白名单可服务）：以中文原文为键的英汉词典（约 560 个词条 + 模板占位符插值 + 有界正则动态句模板，未知词条回退原文而非裸键），`ui_language` 显式选择优先于宿主语言桥（`src/client/locale-context.mjs` 订阅 `ctx.locale.subscribe` 下发语言并响应 iframe 的 `paper-library:request-locale` 请求，严格校验 origin 与 iframe source；宿主非中英文语言包按 en 词典回退），并通过 `localStorage` 缓存避免下次首屏闪语言。中文模式下所有 `t()` 原样返回、不挂 MutationObserver（现有中文文案与测试零漂移）；英文模式下对 `data-i18n`（113 个静态 HTML 标签自动标记）与 chrome 容器内已收录静态标签做无损标记翻译，`<option>` 翻译只改显示文本不改 `value`；带外部动态改写保护（一旦被模块 JS 改写或首见时不是声明原文立即解除绑定，绝不覆盖论文标题或动态状态），语言切回中文后精确还原。LaTeX 的 `say()`/`setSaveState()` 单点状态漏斗接入查表翻译并在语言切换时只重绘标签（不重新拉取数据、不动编辑器内容）。宿主原生部分通过 `ctx.locale.register('paperLibrary', {zh,en})` 扩展 98 对对称词条：6 个快捷键标签（函数 getter 动态取值）、`/papers`、`/citepaper`、`/paper-library` 的 label/description/searchLabels、原生右键菜单（每次打开 resolve 时取值）、QuickOpen 命令/前缀帮助/`:` 跳页标签（切换宿主语言时若弹窗打开即时刷新）以及 PDF 预览「用 Paper Library 打开批注」按钮与原生任务中心（挂 `locale: 'paperLibrary'` 槽位随宿主语言自动重渲染）。验证：i18n 与宿主键位词典对称单测（新增 `tests-js/i18n.test.mjs` 及 `ui_language` 持久化测试）通过，核心相关单测 182+ 项零失败；`verify-ui.mjs` 81/81 通过；阅读浏览器 fixture 9/9 通过；DSH 3080 重启加载新脚本后实测：`i18n.js` HTTP 200，宿主语言桥消息把 LaTeX 菜单/工具栏/导航/预览页签切为英文（`Project location (folder)`、`Main file`、`Compile`、`PDF | DSH Assistant | Versions` 等，引擎 select 值保持 `xelatex`）再切回中文完全还原；本地设置 `ui_language` 选择 `en` 后持久化并即时生效、恢复原值 `system` 后落盘与界面均还原中文，全程 pageErrors 为 0。
- LaTeX「项目与设置」菜单理顺项目位置与主文件顺序并去掉重复输入（未发布）：菜单顺序改为「项目位置（文件夹）→ 编译主文件 → 版本所属的阅读项目 → 写作外观」（原先被写作外观隔开且主文件下拉排在项目位置上方）；「项目位置」行只保留宽路径框、「选择文件夹…」与「保存项目位置」三控件，主文件路径与「选择 .tex…」收进默认折叠的「新文件夹里主文件不同？」高级项（默认沿用当前 `main_path`），日常切换主文件只在上方的 `#latex-entry` 下拉（选后立即保存并打开）一处操作；菜单改为等宽分区卡片与清晰小标题。路径支持直接复制粘贴，自动去掉首尾引号（Windows「复制为路径」格式）与 `file://` 前缀（含 Windows 盘符与百分号转义），输入框提供完整路径 `title` 悬停提示，点击保存时也会先清洗再提交。新增单测断言菜单顺序与路径清洗；`tests-js/latex-panel.test.mjs` 98/98 通过。
- LaTeX「编译选项」下拉修复与 Overleaf × Office 层次感配色（未发布，版本保持 `0.7.1`）：修复 `.latex-toolbar` 的 `overflow-x:auto; overflow-y:hidden` 将 `position:absolute` 下拉菜单整体裁剪在 43px 工具栏内（点击看似无反应）的问题——`#latex-compile-options` 展开时将菜单临时 portal 到 `document.body` 按 `position:fixed` 锚定摘要按钮并做视口边界收敛/向上翻转，点外部、Esc（焦点回摘要）、窗口缩放或工作台隐藏自动关闭并归还 `<details>` 原位，菜单内勾选不会误触发关闭；摘要补下拉箭头，菜单勾选与分隔线对齐层级色。新增独立层级色阶 `--pl-*`（不依赖宿主浅色下全为 `#fff` 的 `bg-layer-1/2/3`，不改 `--paper` 与 body 底色）：顶栏工具铬面用 Overleaf `#f4f5f6` 冷石板灰，激活主视图页签为白色抬升卡 + 底部 2px 强调线，面板开关为柔和强调色胶囊（两者视觉区分且不叠下划线）；文献库白色卡片置于浅灰底架，选中卡片带左侧强调条 + 淡强调底；检查器分区标题改为色带分组；阅读与 LaTeX PDF 预览底色改为 Overleaf 式凹陷画布（配白页投影浮起效果）；LaTeX「编译」主按钮采用 Overleaf 官方绿（浅色 `#098842`/白字 4.55:1、hover `#1e6b41` 6.49:1；深色 `#26b072`/深色字 5.93:1），工具栏下拉/字体框统一为带细边的白色控件面。LaTeX 工作台因支持独立于宿主的 8 套 `data-latex-theme` 编辑器主题（自带局部 `--paper`/`--ink`/`color-scheme`），其 `--pl-*` 铬面/凹陷/悬停/控件色改由 `#latex-view` 上 `color-mix(in srgb, var(--ink) …, var(--paper))` 派生，保证浅色编辑器配暗色宿主或反向组合绝不串色，且 9 套明暗组合下辅助文字对比度均 ≥4.5:1。验证：相关单测 148/148 通过；`verify-ui.mjs` 81/81 通过；阅读布局浏览器 fixture 新增编译选项展开/勾选不误关/Esc 归还断言后 9/9 通过（零浏览器错误、零外部请求、零模型调用）；3080 实机点击验证菜单可见、选项切换与 Esc 恢复 DOM 均通过，pageErrors 为 0。

- 批次 2–4 与路线图 P1–P3：统一检查器、阅读三态、LaTeX 三通道诊断、画板图谱收敛与按视图拆包（未发布，版本保持 `0.7.1`，未发布 npm）：
  - 库与统一检查器（`web/workbench.js` / `workbench.css`）：在 `#metadata-form` 内改为常驻头部（题名 / 题名+作者年 / CSL 实时引用预览三档，支持 APA 7 与 BibLaTeX 切换、复制引用、导出 BibTeX、DOI 链接，防抖+缓存+ticket 防迟到）+ 题录/组织/附件与数据/关联与出处 4 个可折叠 `<details>` 分区；所有原 `edit-*` 输入 id 与 `metadata-draft` 草稿/离开确认逻辑保留；三套标签明确分组（书目关键词 `tags`、我的整理标签 `manual_tags` chips、批注标签只读聚合）；阅读项目归属提供显式「移入/移入（移动）与复制/加入归属、移出」并带行内撤销；原分区/DOI 弹窗改为检查器内非模态展开卡（`rankDialog`/`doiDialog` 不再 `showModal`）。宽表列按 key 重构为 `cellRenderers` 并新增命名预设（`分诊`/`默认完整`/`精读`/`出处与引文`）与单一非模态列管理面板（显隐/排序/另存预设、持久化 preferences，标题列不可隐藏，默认仍为原 15 列 `默认完整`）。行内 `A`（摘要）/`Y`（附件与数据）/`I`（详情，`N` 为别名）展开非输入态生效并带可 Tab 的展开小按钮；列表/卡片右键桥接父页宿主原生 `contextMenus`（`Shift+右键` 保留浏览器菜单）。容器自适应复用 `.library-pane` 既有 `@container library-rail`。
  - 阅读三态与镜头零污染（`web/reader-modes.js` 新增、`reading-shell.js`、`pdf-reader.js`、`reading-panels.js`、`web/app.js`）：纯状态机 `read`（指针）/`locked`（Keep-active 锁定别针 `#reader-tool-lock`）/`lens`（AI/翻译镜头），顶部 `#reader-mode-pill` 胶囊显示当前锁定/镜头态；`Esc` 严格分级先退镜头/解锁再关全屏；锁定/镜头态显示当前 6 色色块胶囊；新增去白边适应宽度 `#reader-fit-smart`（抽样页图墨迹边距，失败回退不空白，不改 PDF 文件）与 `<760px` 紧凑两行工具栏；底部上下文 Dock `#reader-context-dock`（DOM 移动带注释锚点精确还原，`panels` `visible` 不动）；点 PDF 上的高亮经 `softReveal` 只打轻提示圆点、不强切左栏页签。选区条新增 `#selection-quick-actions` 色块/翻译/解释/存词/问 DSH/`⋯` 与 `S`（高亮）/`A`（高亮+便笺）/`D`（加入当前已开画板）快捷键；**镜头态绝不写入任何 PDF 批注**（`pdf-reader` 的 `autoMarkup` 在镜头态强制关闭），划词/框选只投递翻译或解释卡。修复连续阅读 `goTo` 跳页后 `updateWindow` 35% 视口探针把 `#page-number` 回写成相邻页的问题（跳转收尾锁定目标页）。
  - AI 主面板与语言卡收敛（`web/paper-chat.js`、`language-learning.js`）：保留 `paper-chat` 快照账本、24,000 字符预算与回复写回标准 PDF 批注的领域引擎，顶部新增 `#paper-chat-material-bar`（作用域下拉映射原筛选、已选批注 chips 带 `×` 移除、预算进度条 `#paper-chat-budget-bar` 与标签，上限读 `chat_catalog` `limits.source_characters` 默认 24000，如实提示超预算由后端拒绝、不静默截断）；`useNotes` 选材料立即展开面板并聚焦输入框、绝不自动发送；全部 Prompt 预设统一为**只填可编辑草稿不盲发**；新增 `#paper-chat-summary-level`（Brief/标准/Deep Dive 三档填自然语言指令到草稿，不清历史不调模型）。翻译结果支持 Pin（最多 3 条会话内保留）与 Concat 拼接开关/清空，拆开显式「加入生词本」（`vocabulary_create` manual 一键存原句+出处+页码，零模型调用）与「写入批注备注」（无目标批注禁用提示，点击才写），支持 `Ctrl+Shift+Enter` 存词后继续录下一条。
  - LaTeX 三通道编译与诊断（`src/dsh_paper_library/latex.py`、`web/latex-log-parser.js` 新增、`latex-workspace.js/.css`）：`compile_project` 新增 `stop_on_first_error`（`-halt-on-error` / `-f`）、`clean_build`（只清辅助文件不动 `.tex/.bib/.pdf`）、`draft_mode`（`-draft`）可选参数并始终保留 `-synctex=1`；响应新增 `pdf_updated`、`pdf_built_at`、有界 `log_excerpt`（头 150k + 尾 140k，总长 <300k）与 `log_truncated`。前端分离 `buildState`/`problems`/`pdfState`：失败产部分 PDF 显示琥珀胶囊「含 N 个错误构建」，未产新 PDF 保留上次成功预览并标注「上次成功编译 HH:MM」。Logs 改为覆盖在 `panePdf` 上方的绝对定位覆盖层（`#latex-errors` 改为 div 覆盖层，不加第 4 列），三级筛选（错误红/警告橙/排版盒蓝默认折叠）+ 跨 pass raw hash 去重 + 排除 fatal 汇总行 + 系统 `.def/.sty` 错误映射回用户源文件行并标 `isFallback` + 级联错误折叠。`F8`/`Shift+F8` 循环问题并弹底部行内诊断条 `#latex-diagnostic-peek`（Esc 关闭回编辑器）。结构化恢复卡四动作：清缓存重编（`clean-rebuild`）、切 XeLaTeX 重编（`switch-engine-xelatex`）、字体内联指引（`font-help`，给出库 `<library>/fonts` 目录路径与 `OPENTYPEFONTS` 说明、定位 ctex 行与复制环境参数，不自动改用户 `.tex`）和遇错即停重编（`stop-on-first-error`）；另有内联 `#latex-engine-select` 编译器下拉、`编译选项` 菜单、自动编译连续 3 败熔断与恢复按钮、SyncTeX 过期 chip 与失败可点重编提示、`#latex-focus-mode-toggle` 与 `Ctrl+Shift+M` Focus 模式、窄屏 `.latex-narrow` 单表面 `代码 | PDF | 日志(n)`。
  - 画板、图谱与雷达（`web/board.js/.css`、`knowledge-graph.js/.css`、`field-radar.js`）：画板底部情境 dock `#board-context-dock`（移动原按钮不克隆 id）+ `⋯` 自定义面板（「固定」回工具栏持久化 localStorage+preferences）；`Delete` 只移画板内实例进 undo 栈、绝不删库论文/笔记（不再弹 confirm）+ 7s 撤销条；`Ctrl/⌘+P` 板内搜索飞相机（严格画板焦点上下文）、`Shift+1`/`Shift+2` 适应全图/选中、视觉缩放 <0.3 进入 `.board-semantic-zoom` 只显标题（保存时仍 clamp ≥0.2 满足宿主 schema）；`#board-link-direction` 联动方向 4 档（关/文档→板/板→文档/双向，默认双向保持习惯）。画板网格修正窄栏/宽屏画布被弹出的 `.detail-pane` 挤压问题。图谱自绘 SVG 确定性布局（冻结/重新整理按钮，不抖动）：本文模式默认 `depth=1` 局部图（下拉 1/2/3/all 标注全局密集）、`node.external_reference===true` 库外引用默认隐藏并附开关与数量徽标、单击只选中显示 Side Peek（不跳 PDF）、双击或选中后 Enter 才打开、悬停邻居高亮其余降至 15% 透明度、箭头默认隐藏可开关、标签 `smart/all/minimal`、`图 | 表` 同集合一键切换。领域雷达关系图新增密度下拉（默认 `compact` 前 6 列，`all` 最多 10 列）与重置按钮。
  - 按 `?view=` 拆包与原生 React 外壳演进：`web/index.html` 将 65 个脚本清单放入 `<template id="paper-script-manifest">`，由外部 `web/script-loader.js`（符合 `script-src 'self'` CSP，无内联脚本）按 `?view=` 过滤 `data-views` 后一次性以 `async=false` 并行下载、严格按插入顺序执行；其中 8 个 LaTeX 专属脚本仅 `library latex` 加载——实测 `?view=board` 从 65 个脚本（2,855,368 字节）降为 57 个（1,857,660 字节），单视图减少约 1.0 MB（约 35%）JS。`scripts/validate.mjs` 的 `<script src="./...">` 正则核对保持兼容（`notServed`/`notCopied` 为空；`theme.js`/`icons.js`/`app.js` 的 `notLoadedBySite` 提示为 HEAD 基线既有现象）。新增原生 React 底部任务中心 `src/client/task-center.mjs`（挂 `shell.overlay` list 增量槽，被动观察已有 `.pending-import-chip` 汇报导入任务、不额外轮询）；原生设置侧栏 Paper Library 项补齐 `settings.section.icon` 图标与插件详情页 `plugins.bundle.config` 同一配置卡。非画布整表/检查器暂保留已验证的 DOM 实现，React 化作为长期演进；`ui-primitives` 未静态引入（宿主 external 仍仅 `react`/`react-dom`），弹窗统一用原生 `role="dialog"`+`data-shortcut-modal`。
  - 原生 PDF 预览交接与 DSH 插件索引：新增 `src/client/pdf-handoff.mjs` 挂载 `sidebar.right.tab.document.actions` 与 `.unpreviewable`（仅本地 `.pdf` 且无 `hostId` 显示「用 Paper Library 打开批注」；显式点击才调幂等去重的 `import` 复制入库、不改原文件，再打开 `dsh-resource://paper-library/paper/<id>` 资源 tab 并弹原生 Toast）。顺带修复计划里指出的文档预览互通项。
  - 验证与实机说明：所有新增/改动相关定向单测 279 项 278 通过 0 失败 1 跳过（`pdf-handoff` 4/4 新增）；全量 `tests-js`（外部非 Git 工作树 `TEMP=E:\dev\.tmp-tests` 下 2265 项、2135 通过、113 失败）与旧基线 266/255 失败集做差集新增失败为 0（基线失败为 `filelock` 默认 Python 缺失、`TextEncoder` vm 上下文、Windows `os.symlink`/POSIX 权限位、esbuild 及既有 `validate.mjs` 项）；Python `test_latex_build_b3.py` 7/7 与 `test_latex.py` 编译测试通过（仅基线 `0o644` 与 `WinError 1314` 符号链接 2 项环境失败）；`verify-ui.mjs` 81/81 通过；画板浏览器 fixture 34/34、阅读布局浏览器 fixture 8/8 全过且零运行时错误。DSH 3080 因旧进程 Node ESM 缓存复用旧 `http.mjs` 模块级 `staticFiles`（停用→启用热载不会刷新模块级缓存），已用原启动环境原样重启开发实例并更新 token URL；实测 4 个新脚本 200、QuickOpen `?`/`@`（LaTeX 8 章加粗辅助大纲与 PDF 43 条书签均列出）/`:`（`:2` 精确跳 PDF 第 2 页）全通、iframe 右键原生菜单开闭正常、Keep-active 锁定胶囊与 Esc 解锁、去白边开关、ribbon 批注工具栏显示、检查器 4 分区与引用预览挂载均通过，`pageErrors` 与相关 `consoleErrors` 为空。调研报告与分批实施收尾记录保留在 `plans/`。

- 批次 1：P0 交互修复与 DSH 宿主能力深度接入（未发布，版本保持 `0.7.1`，未发布 npm）：
  - 快捷键与工具守卫：`Ctrl/Cmd+K` 在输入框、CodeMirror、LaTeX 或画板打开时不劫持、不再退出 LaTeX；`Ctrl/Cmd+F` 在 LaTeX／画板打开时不聚焦隐藏 PDF 搜索框；画板单节点选中时 `V/H/T` 等工具字母优先切工具（中文输入法组合首键仍进文字编辑），保留两段 Esc 与非工具字母直接键入改字。
  - 阅读与列表：批注 ribbon 开关打开批注面板后同步显示 `#toolbar-annotation`（高亮、自动着色、页便笺），关闭即隐藏；宽表／紧凑列表的「阅读/编辑/摘要」常显在「筛选与管理」行右侧（其余 4 项收进紧邻 `⋯` 菜单，不新增垂直行高），宽表行 `Enter` 打开、`Space` 选中、非交互区双击打开；`#export-library` 保留原处并在设置与「更多工具」双可达，清理从不存在的 `#ribbon-language` 引用。
  - LaTeX 布局：顶部页签固定 `PDF | DSH 协作 | 版本`，不再把 AI 面板注册进共享阅读 rail（消除并排双左栏），媒体仍由左侧媒体树选择并在右侧 `paneMedia` 预览；嵌入态 LaTeX 与画板新增宿主全宽 `⤢` 切换按钮（`sidebarRight.enterFullscreen/exitFullscreen`）。
  - 草稿、状态与设置一致性：批注未保存草稿改用按论文稳定 key 并幂等迁移旧 `sessionStorage` UUID key、合并多窗口其它批注草稿；伴学 `auto-paper-conversation` 统一写宿主 `settings_update`（CAS 冲突重取重试一次），不再双写本地 `preferences`；恢复单篇阅读快照的侧栏位置不再覆盖全局侧栏偏好；批注与画板 `@` 近期引用身份（只含 token 与短标签）持久化到 `localStorage` 使刷新后仍可搜；输入框上方引用预览卡改为随草稿 chip/token 是否存在而显示。
  - DSH 原生集成：通过 `ctx.shortcuts` 注册 6 个带上下文守卫的快捷键（进入宿主 `Mod+/` 查阅弹窗，guide 卡补齐 `id`/`commandId`）；通过 `ctx.commandUi` 注册 `/papers`（原生 `popupSelect` 检索并打开论文）、`/citepaper`（插入论文引用 chip）与 `/paper-library`；新增论文 `@` 源 `paper-library-papers`（分组、阅读项目钻取与面包屑、`refreshAfter`、单并发队列+缓存+429 抖动退避、序列化为带题录和文献 ID 的文本），注册三类引用 chip 自定义 SVG 图标与历史消息可点引用胶囊（`uiConversation.userText` + `conversation.user.text.node`）；接入 `ctx.contextMenus` 原生右键菜单（论文资源标签与自定义 `paperLibraryPaper` 目标）与带 `failureLabel` 的 Undo Toast 封装；新增 `shell.overlay` 快速选择器（`Ctrl+Alt+P` 唤起、`>` 前缀过滤命令）；论文身份统一走 `dsh-resource://paper-library/paper/<id>` 地址（含分栏打开），跳主对话/写草稿改用公开 `requestDraftInitialization` + `insertReference`（支持 `claimed` chip 状态，不再切走右侧栏）；侧栏 iframe 去掉 `minHeight:480px`；客户端 external 仅为 `react` 与 `react-dom`（宿主 baseline 模块）。
  - 计划与调研归档：四路 UI/交互对标原始调研报告与宿主接口源码实读签名报告归档在 `plans/research/`，分四批的实施计划在 `plans/batch-1` 至 `batch-4` 及 `plans/README.md`（功能保留映射、默认架构决策与验收门槛）。验证：客户端/适配器/P0 定向单测全绿，隔离合成库 Playwright 81/81 通过，DSH 3080 真实热载后验证 `Mod+/` 快捷键目录、`Ctrl+Alt+P` 快速选择器、`/papers` 原生弹窗开论文 tab、`@` 检索并插入带图标 chip、LaTeX 固定三页签与 `Ctrl+K` 不退出、批注工具栏开关、论文 tab 原生右键菜单均通过且零页面异常。

- 已有百科词条支持「AI 补充与完善」（未发布）：新增 `encyclopedia_enrich {id,expected_revision,mode?:'web'|'knowledge'}` 与 `encyclopedia_supplement_remove {id,supplement_id,expected_revision}`，为已有词条追加独立的 `supplements[{id,text,references,generation}]`，不改写原 `definition`、`sources`、顶层 `references`、`author`、`kind` 与人工编辑内容。每条补充带自己的参考来源与引用编号、来源方式（联网检索／模型知识）、「待核对」标记与日期，并可单独移除；别名只做增量合并，每个词条最多保留 6 条补充。修订号过期在调用模型前返回 `STATE_CONFLICT`；`web` 模式必须提供可核查来源并对应引用，`knowledge` 模式标注未联网。人工编辑词条保留已有补充，搜索同时命中补充正文。百科页在已有词条上新增「AI 补充与完善」入口，补充表单词条字段只读；同时修复最新设计提交后全局语言页顶栏重新出现的问题（隐藏规则改为 `display:none !important`）。新增 2 项后端补充／限制测试与 1 项界面回归；最终 154 项定向 Node 测试通过，真实 Chromium 验收 14 项通过（4 次本地生成替身、零外部请求、零浏览器存储写入、11 张截图），58 篇文档与 `verify:docs-site` 全部通过。版本保持 `0.7.1`，未发布 npm。
- 修复 LaTeX 编译与侧栏页签重叠反馈（未发布）：编译环境自动把资料库内 `fonts/` 目录递归加入 `OPENTYPEFONTS`（保留 kpathsea 默认路径，缺失时不覆盖默认列表），用于放置 TeX Live 移除的旧字体（如 Fandol）；`TEMP`/`TMP` 与 `TEXMFVAR` 在真实写入探测失败时自动回退到资料库 `.paper-library/` 下的可写目录，避免沙箱/低完整性环境下 `xdvipdfmx` 子进程崩溃（`0xC0000409`）。`fontspec Error` 跨行换行的具体原因（如缺失字体文件名）完整拼入错误列表，缺字体时给出可执行提示。LaTeX 态及全局阅读侧栏头部改为自适应高度：工具图标独占一行、3×3 页签网格在下方整行，消除固定 43px 头部导致的页签与「大纲/页面缩略图」内容重叠；LaTeX 默认等宽字体栈补 `'PingFang SC', 'Microsoft YaHei'` 回退避免 Windows 中文注释回退宋体点阵发虚。「章节」面板在 `latex_outline` 返回 0 个标准 `\section` 标题时，新增只读回退：从主文件源码提取整行独立加粗标题（`\noindent\textbf{...}\par` 形式）作为可点击跳行的辅助章节项，并在顶部说明与底部提示中标明非 `\section` 书签、不改源文件；有标准章节时保持原章节树不变。新增 3 项 Python 单元测试与 3 项 `latex-panel` 单元测试。
- DSH 原生界面与主题收敛（未发布）：默认界面配色改为 `system` 跟随 DSH，个性配色不再以 `!important` 覆盖宿主 `--dsw-*` token，移除 3px 顶栏色条与彩色功能按钮；主题桥接新增圆角、superellipse 曲率与代码字体 token，隐藏 iframe 切回保留最后宿主主题不再闪白。重排单行顶栏与上下文工具区消除标题叠字，主视图页签与批注/对话面板开关采用不同激活视觉；侧栏页签短标签加盒内裁剪解决「文内搜索/公式」叠字；目录库主页默认紧凑列表、宽表按需展开且筛选默认折叠；批注卡去除 44px 通栏「编辑」按钮并收敛操作层级；修复 `#catalog-expand` 双图标、`var(--border)` 未定义、`⌘ K` 在 Windows 硬编码。LaTeX 打开时默认不展开共享侧栏、路径字体默认 `mono`，阅读轨迹默认关闭且未知状态不再画虚线空框。嵌入态「设置」跳转 DSH 原生 `Paper Library` 设置页（补齐完整设置字段、去除卡中卡），独立运行保留本地设置弹窗。版本保持 `0.7.1`，未发布 npm。

- 完善「百科/词典」全局工作区（继续上一项，未发布）：语言工具拆成「翻译」「美化」「美化 + 翻译」三个动作；新增 `mode:'polish_translate'`，一次模型调用返回完整 `polished` 原文与 `result` 译文，两条结果分别显示，缺失任一段不保存；美化方向同时适用于后两个动作并进入请求身份，历史与重放保留 `polished`。竖向屏幕和窄屏下翻译输入与结果、词典与百科索引和正文自动上下排列；900×1500 竖向与 430×900 窄屏实测无横向溢出。百科新增 AI 自动构建：主机注入 `createEncyclopediaAuthor`，支持仅模型知识（不联网、明确提示）和联网检索（优先 DeepSeek 联网研究，可回退 DSH 网页搜索与 Crossref／arXiv），引用必须对应保存的 `references`；结果标记 `author:'ai'`、`generation` 与「AI 整理 · 待核对」，自动保存但不覆盖已有词条，人工编辑保留 AI 初稿与来源。记录页在空全局历史时发送 `scope:'global'`、不包含论文标识；如旧主机返回“文献标识为空或超过 160 字符”，界面改为提示重载插件。共享设置中「润色」文案同步为「美化」。新增 7 项百科构建／来源／并发测试及多动作、记录页、构建表单测试；最终 151 项定向 Node 测试通过，真实 Chromium 验收 13 项通过（3 次本地生成替身、零外部请求、零浏览器存储写入），58 篇文档与 `verify:docs-site` 全部通过。版本保持 `0.7.1`，未发布 npm。
- 新增「百科/词典」全局工作区并优化翻译、词典和词组操作（DSH 右侧栏入口）：客户端注册独立的 `@mappedinfo/dsh-paper-library/language` 标签类型（`guide.order = 19`），打开 `?view=language` 专用页面，顶部直接切换「词典」「翻译」「百科」「记录」，默认进入词典。全局模式无需选择或加载论文，也不加载文献目录；窄侧栏下词典索引与正文自动上下排列。`language_generate` 与 `language_history` 支持显式 `scope:'global'`，不得同时携带论文 `id` 或页码；全局结果使用独立的历史前缀，`paper_id`／`page` 为 `null`，自动积累的词条保留原句和译文但不伪造论文来源。翻译草稿使用独立的 `language-draft:global`；全局结果不显示「带入论文对话」，词典也隐藏「从当前论文添加」「补充原句与译文」「全库搜索用例」等依赖已打开论文的操作。词典搜索无结果时，可一键将查询词加入词典并打开 AI 检索表单；词组会明确标记为词组。新增全局转录/历史/词条回归、DSH 标签注册与专用入口测试，以及真实 Chromium 的全局工作区验收（后续完善为 13 项，空合成库、零外部请求、零浏览器存储写入）。版本保持 `0.7.1`，未发布新 npm 版本。
- 修复 Issue #7（Windows 无符号链接权限时外部同步 PDF 不可用）：`external_scan` 在原生符号链接创建因权限或能力不足失败时，自动把 PDF 复制为 `external/` 下的库内只读副本，并在扫描结果 `staged:{symlink,hardlink,copy}` 与条目 `external_source.staged_mode` 记录地址类型。读取与 `external_promote` 接受可读符号链接、普通文件和 NTFS 硬链接；首次写入仍先复制到 `pdfs/`，不会通过硬链接改写源文件；再次扫描可修复 WSL 专用重解析链接（含 Windows `lstat`/读取报 `EINVAL`/`WinError 1920` 的情况），并把“文件缺失”与“存在但不可读”明确区分。提升路径改为跨平台的 POSIX 相对路径并保留 `promoted` 信息。文档补充 Windows 降级、备份/同步排除和 `external_rebind` 仍依赖符号链接的边界。新增或扩展外部 PDF 降级、刷新、提升、普通文件/硬链接恢复、不可读目录/不可检查链接错误测试，`tests/test_external.py` 20 项通过；另用 WSL 实际创建 Windows 不可读的链接，Windows 读取得到明确的不可读错误，重扫后回退副本并恢复阅读。
- 修复 Issue #8（跨系统 LaTeX 项目 Windows 非法文件名）：新增只读 `latex_portability` 与显式 `latex_portable_copy`，并暴露为 `library_latex` 的 `portability` 和 `library_latex_edit` 的 `portable_copy`，浏览器不能直接提交复制操作。检查 Windows 非法字符、结尾空格/点、保留设备名、大小写/规范化冲突、目标绝对路径长度与组件长度；复制生成确定性的全角替换、保留名 `_` 前缀和 `~<相对路径哈希>` 冲突后缀，并只改写 UTF-8 文本文件（`.tex`、`.bib`、`.csv`、`.json` 等，包含项目内 revision 快照和 JSON 转义反斜杠路径）中精确的旧路径、常见路径拼法和唯一裸文件名，保留正文和论文标题中的普通问号。复制不修改源项目、不登记新项目、不覆盖非空目标，跳过并报告符号链接/junction，返回 `renamed` 原名→规范名清单与 `references`；单文本 64 MiB、总计 16 GiB、文件/目录各 20,000、32 层、Windows 路径 259/组件 255 限制明确拒绝或告警。整库备份 manifest 新增 `portability` 清单与 warnings，Windows 恢复在复制前拒绝声明含不可移植路径的备份。更新外部文献源、LaTeX 项目、快速安装、整库备份和 API 文档。新增真实 POSIX 问号文件名的 pytest（Windows 跳过）、映射与引用精确改写单元测试、工具/HTTP 映射测试及备份端口性测试；WSL 实际复制验证通过。
- 修复 Issue #9（LaTeX 项目跨路径迁移后自审与源码历史不可见）：`latex_project_update` 新增显式 `migrate` 布尔参数，只允许在修改 `root` 时使用。迁移保留旧根相对布局时，把新根绑定到旧自审命名空间，并把当前源码历史复制到新根对应路径；旧命名空间映射与历史保留，无关目录默认仍隔离；如果新根既不是同一主文件换到其上级目录、主入口相对路径也发生变化，则拒绝迁移以免混合无关稿件。补充默认及自定义自审命名空间、历史、迁移拒绝与冲突映射回归测试；定向测试通过。版本保持 `0.7.1`，未发布新 npm 版本。
- 类型感知的自动入库（Issue #10）：`import`／`library_import` 新增 `type`、`genre`、`review_status`、`venue`、`venue_id`、`submitted_at`、`source_id` 与可选网页快照内容。没有 `citation_*` 学术题录且没有 PDF 的公开 HTML 页面会自动入库为 `webpage`，保存清理后的 HTML、提取的 Markdown 与来源 URL，并按 URL 去重；`type:'report'` 支持报告 PDF 或网页，报告页没有 PDF 时保留快照。DataCite 数据集 DOI 及带 Schema.org `Dataset` JSON-LD 的数据仓库页面进入数据集目录，保留来源提供的版本并支持与论文关联；OpenReview 论坛 URL 走公开 API 生成 metadata-only 工作论文，匿名作者与未知会议不编造；API 不可用或要求验证码时按来源 URL 登记带警告的占位记录，后续已知信息更新同一记录，不绕过访问限制。`resource_list`、`catalog_resource_list`、`library_resources` 与资料表新增类型筛选（网页/新闻/博客、报告、数据集、预印本、工作论文）；CSL JSON 与 BibLaTeX 导出保留网页/报告等 CSL 类型，数据集引用导出保留资源身份与来源版本。资料表、阅读页与表格以「网页快照」标记有 HTML/Markdown 工件但无 PDF 的记录，不再提示缺少 PDF，之后仍可补充 PDF、引用、加入阅读项目或知识工作流。新增 7 项 JavaScript 类型导入与关联测试及 1 项 Python headless 快照测试；相关 JavaScript 157 项中 155 项通过，2 项为本机既有的 Windows POSIX 路径/权限位断言失败；Python 25 项通过，文档站 58 篇及结构校验通过。版本保持 `0.7.1`，未发布 npm。
- 文档：快速安装页补充原生 Windows／macOS／Linux 平台支持、`0.2.5` 版本要求、Windows 目录同步与符号链接边界，以及 Windows／Linux 原生回归覆盖范围；Issue #2 在当前 Windows 11 环境复测通过并关闭。
- 新增整库备份、恢复与跨路径迁移（Issue #5）：`paper-library backup` 生成带 manifest（SHA-256、字节数、源路径与身份、计数）的备份目录，包含 SQLite 在线一致快照、`pdfs/`、`.paper-library/` 与 Paper Library state；`paper-library restore` 在目标资料库路径上校验全部文件并自动重绑定 state 信封与修订号、引用快照 ID/文件名、请求键以及 state 内的快照 ID 引用。恢复不覆盖非空目标，不迁移 DSH 原生会话文件、DSH 设置和外部符号链接源；导入内嵌 `paper-library.csl.json` 的 PDF 时提示单篇元数据可迁移、其余状态需要整库备份。文档补充完整命令、限制和恢复检查清单。
- 批量导入改进（Issue #6）：`library_import` 工具现暴露 `offset`、`limit` 并说明 `path` 可为 PDF 目录；`paper-library-fetch` 技能和文档说明目录每页最多 100 个、按 `next_offset` 继续到 `done`，以及默认 `requireToolApproval` 审批与 CLI 备用路径。
- 修复 Issue #4：`slides` 目录被外部删除后不再持续报 `ENOENT`。`createSlidesStore().root()` 只缓存资料库路径解析，每次调用都会幂等校验并重建 `slides` 目录；初始化的任何失败都会清空缓存以允许重试，资料库根目录缺失时会重新解析并在同一次调用内重建。`slides_catalog`、`slides_list` 与混合目录 `catalog_resource_list(kind=all)` 均自动恢复，无需重启插件或手工建目录。
- README 与文档治理：顶层中英文 README 收缩为项目概览、快速安装和快速上手入口；完整内容迁入 `docs/guide.md` 与 `docs/guide.en.md`。新增中英文 `quick-install`、`quick-start` 页面，文档站首页、侧栏和主题目录突出快速安装与快速上手，并修复文档构建/校验脚本的 Windows 路径判断。
- 发布准备：为作用域包显式声明 `publishConfig.access = "public"`；修复 `scripts/check-publication.mjs` 在 Windows 下因 CRLF、`npm.cmd` 调用和 CSL 哈希换行而失败的问题，并将 Git 历史检查改为批量读取；更新发布预检回执。

## v0.7.1 — 2026-12-28

- 文献库列表支持乐观显示与自动更新：Chrome 上传的 PDF 在后台解析期间先显示带动画的占位条目；arXiv 自动附带 PDF 时在已有网页剪藏条目上显示「PDF 导入中」状态，不重复插入占位行。
- 服务端为 `catalog_resource_list` 与 `import_queue_list` 增加基于目录数据库/WAL 元数据的轻量 `catalog_activity` 信号；客户端在页面可见时轮询队列与活动，网页剪藏、PDF 入库或 arXiv PDF 附带完成后自动刷新列表，后台任务切换为正式条目，失败时给出提示。
- 新增 `tests-js/import-queue-ui.test.mjs` 覆盖占位卡片、队列完成替换、无任务的目录变化刷新和 arXiv 已有条目的内联状态；补充 HTTP 活动信号回归。

## v0.7.0 — 2026-12-28

- 剪藏 arXiv 页面（以及声明 `citation_arxiv_id` / `citation_pdf_url` 的论文页面）时自动附带对应 PDF：网页剪藏先保存并立即返回，随后由现有后台队列按 `library_import`/paper-fetch 的公开获取流程解析 PDF。
- arXiv 文献按基础标识匹配，自动合并网页剪藏与版本号不同的 PDF 导入，不新建重复条目；已有管理 PDF、或同 arXiv 任务已在排队时去重，失败任务可在扩展中重试，再次剪藏会重新排队。
- 背景队列支持 arXiv URL 任务；扩展新增提取 `citation_arxiv_id`/`citation_pdf_url`、自动 PDF 状态提示和后台任务展示，并补充 Python、队列单元与端到端 HTTP 回归测试。

## v0.6.0 — 2026-12-28

- PDF 剪藏改为“先保存、立即提醒、后台解析”：扩展上传把完整 PDF 原子写入资料库收件箱后立即返回，不再等待题录查询、全文索引和自动整理；弹出通知并可关闭弹窗。
- 新增持久化后台 PDF 解析队列：单条任务按需启动 Python worker，成功后再写入受管副本与题录；失败保留收件箱原件并可在扩展中重试，服务重启或任务中断后自动恢复，不扫描整个资料库、不调用模型。
- 扩展新增后台任务区域、保存/解析完成/失败通知与完成轮询；补充队列持久化、门控保存先返回、失败重试、中断恢复和延迟上传端到端测试。

## v0.5.1 — 2026-12-28

- 修复 Windows 低完整性 DSH 宿主下剪藏导入失败（`[WinError 5] 拒绝访问: ...\.local\share`）：当历史资料库 `~/.local/share/dsh-paper-library` 尚不存在且设置了 `DSH_HOME` 时，默认资料库改用 `$DSH_HOME/paper-library`；已有历史资料库继续沿用原位置。
- 新增默认资料库路径回归测试，并同步剪藏扩展版本与文档。

## v0.5.0 — 2026-12-27

- 新增 Manifest V3 Chrome 剪藏扩展：一键剪藏网页整页正文、Markdown、选区、自动解析的 JSON-LD/OpenGraph/Highwire 题录与清理后的 HTML 快照；支持右键菜单、快捷键、网页 PDF 链接和直接打开的 PDF。
- 网页剪藏写入资料库 `clips/wc-…/`，文献 metadata 追加 `web_clips` 摘要，并把正文登记为待审阅知识来源；重复访问同一页面追加剪藏而不覆盖人工题录。
- 扩展默认通过已登录的本机 DSH 页面写入插件（复用现有 Cookie，无额外令牌）；也可运行 `npm run clip-server` 使用独立本地服务、回环令牌与受限 CORS。
- 新增 `web_clip_import` / `web_clip_get` 内核操作、扩展资源、端到端 HTTP/Python/提取测试和使用文档；npm 发布内容包含 `chrome-extension/`。

## v0.4.1 — 2026-12-27

- 适配 DeepSeek Harness 0.4：WebServer 已认证路由不再重复调用 Connection admission；论文冷会话改由 `sessionData` 创建并通过新版 Session Store 准备，保留 DSH 0.2–0.3 回退路径。
- 宿主版本 peer 上界放宽到 `<0.5.0-0`；原生工具测试改用 `NativeToolRegistry` 与 `ctx.tools.getAll()`，冷会话测试改用 `dsh-session-store` 和 `sessionData` 插件。
- Windows 源码安装与验证：构建脚本使用 `fileURLToPath`；安装脚本使用目录 junction 并按真实路径幂等判断；脚本与测试解析 `.venv/Scripts/python.exe`；临时文件替换对 Windows 瞬态 `EACCES`/`EBUSY`/`EPERM` 做有界重试；讨论稿发布脚本支持 `gh.cmd`。
- 更新 DSH 0.4 宿主冒烟回执；语言测试提示版本对齐 `language-v3`，分析脚本移除写死的 POSIX `uv` 缓存路径。

## v0.4.0 — 2026-11-25

- 词条和原句支持 DeepSeek 朗读，可在语言设置中选择 Stella 或 Tide。英文词条可生成、编辑并保存英式和美式 IPA。
- PDF 跨页选文过滤高置信页眉页脚，Shift 可把多段选文收进同一批注。关闭自动着色后可临时选中并复制文字。英文跨行选文会补足词间空格。
- 批注样式可点 PDF 自动保存并撤销上一次调整。界面主题为新批注提供配套颜色，设置新增章节目录。
- PDF 定位后可回到最近一次跳转前的页码、页内位置、缩放和单双页布局。
- 文献画板支持 Markdown 导图和上下分栏。LaTeX 工作台支持可视编辑、源码与 PDF 交换左右位置，并按项目恢复上次写作位置。
- 浏览器知识库可在 GitHub Pages 中打开，并在浏览器内管理 PDF 和 LaTeX 项目。

## v0.3.0 — 2026-11-15

- 资料库支持全库与阅读项目范围的 PDF 全文搜索。可预先准备本地文字索引，结果在文献列表中显示命中片段和物理页码。

- 阅读侧栏新增文内搜索结果。顶部工具条与侧栏共用查询和命中位置，可点击片段定位。阅读多篇论文时可另开独立的 DSH 标签页、重命名并恢复阅读位置。

- 文献表双击标题进入阅读。发表、收稿与接收日期分列排序，引用量支持按当前筛选范围排序并随元数据补全查询。

- arXiv、会议与期刊版本保留来源备注和标签。文献图谱增加带原文依据的引用描述。

- 批注支持手动标签、历史标签建议、侧栏搜索和按原文或创建时间排序。「问 DSH」可核对作者署名、研究组及库内相关论文。

- 编辑原文范围时，通知与保存警告给操作按钮让位。

- 仓库公开文档新增 GitHub Pages 文档网站：首屏是按固定种子散布的书海，向下滚动时同一批书转正、沿连续轨迹归入按文档主题排好的十个书架；悬停抽出显示预览，点击翻开的阅读面板逐句引用该文档的真实段落，书架承担导航，文档页提供搜索、目录与小节直达链接。手机简化动效并支持「减少动态效果」。`npm run build:docs` 生成 `_site/docs/`，由 `.github/workflows/pages.yml` 与独立画板一并部署；`npm run verify:docs-site`（7 项离线核对）、`npm run test:docs-site`（真实 Chromium，桌面与手机 18 项）和 `npm run verify:docs-pages`（发布后直接读线上 URL，7 项）留下可复现回执。站点不请求本站之外的任何资源（README 徽章渲染为文字徽章），不调用模型、不读取本地资料库；场景中的高亮、页边批注与便签在页面内标注为本站演示排版。见 [docs/docs-site.md](docs/docs-site.md)。

- 文献标题下方新增只读划线分布：浅绿其他样式与浅蓝 AI 虚线样式分层，可切平滑密度／离散条带、调平滑度及关闭；按 PDF 页与位置归一，未知和实际无划线分开，不冒充阅读完成度。仅视野附近有界串行读取，无正文解析或 PDF 写入。

- 文献对照表新增 POI／建筑信息处理两列，区分汇总、均值、建筑绑定、条件输入和学习表征并保留页码与待核状态；同源派生桑基维度、多标签联动和导出，主题容量有界扩至4MiB，原来源及快照不覆盖。

- 文献表与桑基图通过唯一论文身份共享筛选，保留独立证据及未匹配条目；支持逐篇互相定位、图节点筛表、增减维度列、拓宽列距及当前 SVG／数据依据导出。

- 文献对照表默认显示主题全部文献，新增七列组合筛选、升降序排序、20／50／100 篇分页及全部筛选结果复制／导出；保留 AI 单次 20 篇预算、未知项和逐格核验状态。

- 领域研究新增七列文献对照表、Slides 富文本复制及 HTML／TSV／CSV／Markdown 导出；复用同版本 AI 待核草稿，逐格保留来源和未知项，明确区分 OD 训练、推理输入与评估真值。

- Field Radar 内置多维关系页，安全导入结构化关系快照并提供来源回查；新增已完成原生代理分析的有界、可审阅、幂等导入适配。

- 对话与 AI 批注支持安全 Markdown 渲染；一次回答只展示一次，自动保存到来源附近的单条原生 PDF 批注，选文与普通插件提问同样支持。
- 本文图谱新增全文分析建图入口，投影带来源与审阅状态的已保存分析草稿；进入全库时高亮本文关联、淡化其他节点。
- 新增论文引用模式；原「查看全部关系」改为有明确状态的取消聚焦，清除节点选择与类型过滤。

- 修复工作区状态键未获准、长模型调用阻塞草稿及失败读取无法重试的问题；草稿使用独立、有界保存入口。
- 百科／难词本切换移入标题栏，新增时间与名称排序；论文对话的模型与同步状态合并一行。
- 翻译默认优先已配置的 Flash 非思考轻量模型；完整作者表默认进入补全草稿，保存后写入。

- 兼容 DSH 当前会话初始化与 format v4 消息来源，修复论文提问、伴学追加失败。恢复宿主标签切换前的画板／写作工作区。
- 整合阅读布局与批注入口，固定批注操作栏，归位设置与返回 DSH；文献表格整行选择、标题年份与 APA 7 复制、常见问题和翻译标记去重。
- 单篇资料补全增加本地标识符检查、Crossref／arXiv 精确题名匹配、缺名作者补齐和完整作者候选；兼容题录服务的本地代理 Fake-IP。
- 新增 Wiki 式阅读百科，与难词本共用浏览页面；支持批注短语匹配、别名、内部链接、跨文献来源和修订保护。

- Slides 工作台可导出当前草稿为可编辑 PPTX。DSH 对话可用 `library_slides_export_pptx` 导出已保存的 PlainDeck 项目并取得文件路径。

- 写作批注在原锚点变化后自动查找唯一原文或高相似文本，恢复当前源码／PDF定位，并显示匹配方式、分数和原位置；PDF跨页及旋转页显示坐标可用，预览虚线投影保留原批注对象。重复、短引用、无文字区域及预算不足时继续待重定位，不修改原稿或历史批注。

- 写作批注卡增加「问 DSH／生成修改提案」，服务端核对已保存批注及版本，回复和提案关联原卡片；底部输入可保存为源码选段／当前行批注。保留旧锚点说明、明确目标文件及提案确认，不自动改稿或解决批注。
- DSH 写作模型选择移至右上齿轮「设置」，批注导出按钮增加主题轮廓。

- 导航中的关联路径、关联内容和编译版本改为同排按钮按需展开，搜索栏限制宽度，避免占用写作区高度。
- 隔离迟到的论文加载与资料选择，进入画板或 LaTeX 后不再被后台阅读状态改回文献导航。
- LaTeX 的人工源码／PDF 批注与 DSH 协作整合到「批注与写作」侧栏，保留原有记录、定位、导出及提案确认。

- 导航加入独立的阅读项目目录与明确关联内容，项目成员按20篇分页；分类与搜索同排，库操作下移，阅读项目和文献筛选合并，明确区分阅读项目与LaTeX写作项目。
- 引用导出、笔输入、笔迹进度及项目小菜单跟随各自按钮下方；提示与手写状态合并，完成手写移到左侧，修正导入图标方向及原生下拉项深浅主题配色。
- 点击批注窗外自动保存非空输入，空白不新增；写入失败保留草稿，保存中防误关闭和重复提交。本插件新建及编辑的下划线标准外观加粗，保留外部批注样式。

- 内容导航分为文献／画板／LaTeX写作／阅读项目，统一目录与面包屑，明确关联以可互相跳转的子内容展示；通过阅读项目的联系注明依据，不移动文件或推断同名关系。
- 编译版本归入当前写作项目，切换时清除旧分页与迟到响应；明确指定的画板／写作项目缺失时不再回退打开其他条目。

- 流程 JSON 使用统一导入按钮、文件状态与拖入面板，保存备份按钮增加浅绿提示；「完整细节」改为当前状态开关并提供问号说明。
- 整张流程或选中节点及其明确上下游可作为固定引用放入 DSH 输入框；比较视图保留 A、B 来源，保存修订与迟到结果保护，不自动发送或调用模型。
- 画板和流程新增整图／节点批注，复用阅读侧栏，支持编辑、删除、定位与失效目标摘录；独立存储、冲突与未保存保护，静态站同样支持并包含在全部 JSON 备份。

- 流程默认布局联合尝试下游节点横移、两端连接点和水平走廊，减少不必要绕线；保留显式禁止移动、固定端点及手工路线，并修复拖拽预览中的固定端点漂移和布局缓存遗漏几何约束的问题。
- 流程工作区的图例、比较报告与人工对应移至顶部按钮打开的非阻断浮窗；画布填满剩余高度，长摘要单独滚动，SVG 移除底部图例。
- 清除流程比较和展示中的领域预设：比较仅按输入已声明的字段，列出依据、未比较字段和差异；缺失／未知值不充当一致证据，同名阶段定义冲突分别保留，布局和悬停使用显式提示。
- 画板接入通用论文流程工作区：单图／并排／合并比较、布局、节点与连线编辑及 JSON 导入导出与 SVG 导出；独立保存与冲突恢复，保留原自由画板和关联。
- 增加流程导入与图复杂度预算，修复动态 SVG 属性转义；活跃流程在 DSH 标签切换时保留，独立画板 JSON 备份包含流程，第三方许可随包与静态站保留。

- 压低 LaTeX 写作模型选择框，语言模型列表按供应商分组；语言设置支持自动中英翻译方向，常用窗口和 LaTeX 可跟随共享设置或明确覆盖。
- 画板新增论文／阅读项目／Slides 关联侧栏，支持目录检索、分页、点选关联与解除；保留失效关系、内容及修订保护，保存失败和迟到加载不再覆盖当前草稿。

- 「详情」改为「资料详情」；插件浮窗与对话窗口共用标题拖拽、键盘移动、前置、位置恢复与视口钳位，资料和对话拖离后仍可编辑关闭。
- 论文关联数据集改为非阻断窗口，固定绑定对象并保护异步结果、草稿与保存冲突，切换论文不误关联或跳回旧条目。
- 文献库、画板、LaTeX 与 Slides 增加「返回 DSH」，兼容嵌入和 DSH 挂载路径的顶层页面，全屏时保留并先检查保存状态。
- 在 DSH 设置左侧注册 Paper Library，直接提供共享阅读偏好与语言模型、翻译／润色提示词；当前宿主不再依赖已移除的 settingsScope 客户端服务，旧宿主兼容入口保留。

- 修复阅读图像被 2 倍／400 万像素上限限制而在 Retina 和放大时发虚的问题：按屏幕密度渲染，保留单页像素与编码预算，放大后合并刷新清晰图像。
- 阅读器支持触控板捏合与触屏双指缩放，保持手势中心、同步缩放数值；普通滚动、双页定位与正在书写的笔迹继续受保护。

- 统一阅读顶栏、目录筛选和展开表格控件的尺寸与图标，笔迹保存状态移至右侧；中文作者优先显示完整姓名，只有文件名推断姓氏时标明姓名待补全。
- 全库图谱增加全屏、缩放、平移和节点选中；年份与带来源的引用量统计整个有效文献目录，缺失单列，不把未知当作零。
- LaTeX 导航改为「侧边导航」开关，自审前增加菜单分隔线，放宽预览工具；新增按需加载的本地英语拼写检查和选文翻译，可按项目选择宿主模型与补充提示词，译文先供查看复制。

- PDF 首屏几何和页面渲染合并请求，复用单页文字提取结果；增加加载动画与重试，保留按需 worker 和渲染预算。
- 新增连续双页阅读与布局恢复，正确处理奇数尾页、右页选文及批注坐标；单页最多保留 3 页，双页最多 4 页。
- 区分本文与全库图谱：顶栏全库入口无需先选论文，按批次浏览并定位来源；「资料」改为「详情」，画板入口改为「打开本文画板」。
- 语言窗口可拖动、键盘移动并恢复位置尺寸；默认跟随 DSH 默认模型，可独立指定已配置模型及翻译／润色补充提示词。
- 重整 Slides 新建和项目选择页，返回文献库使用箭头按钮；文献库与 Slides 共用本地 Lucide 图标与 DSH 主题按钮交互。

- 修复文献列表点击后 PDF 无法打开：工具栏迁移保留「在新分栏打开」按钮，避免访问已删除控件时中断阅读流程。

- 文献库目录支持 PlainDeck 演示文稿，与文献、数据集统一筛选、排序和分页；点击进入对应 Slides 项目，保留手写草稿处理和演示项目保存冲突保护。
- 将阅读项目、画板和 LaTeX 编译版本入口合并到同一行；整库引用导出移入设置，明确 references.bib 生成用途，以状态样式显示笔迹进度，右侧红色标出回收站操作。
- 区分画板窗口内专注与浏览器全屏；全屏包含专注布局，退出或失败时恢复之前的状态。
- 新增管理端显式外链重绑定：先只读预览，按修订号应用已核对路径，保留条目身份和已批注的管理副本，不读取或移动原 PDF；未匹配条目保持原样，私有回执留在资料库中。
- 补齐 Slides 原生标签的保留挂载声明；属性栏输入、元素列表、尺寸、主题控件和状态栏随 DSH 明暗配色，修复浅色模式对比度，并移除失效的样例链接。
- 将 PlainDeck 作为固定源码子项目接入 Slides 工作台：DSH 独立标签与文献库入口、模板和项目列表、画布编辑及制作指导，支持图片、表格、卡片、放映、HTML／ZIP 和打印 PDF。
- 演示稿采用资料库内的 PlainDeck 文件布局，主机自动保存和冲突校验保留草稿；编辑器与 core 固定到同一上游提交，替换浏览器持久化并保留许可，不启动额外后台服务。
- 修复 LaTeX 章节导航把同一文件的所有标题同时强高亮的问题：仅光标所在标题强高亮，同文件其他项淡显；点击、键盘移动和跨文件定位保持同步，保存冲突时保留原选择。
- 界面高亮默认跟随 DSH；写作设置可选择预设色或自定义颜色，与原生插件设置共用 `latex_accent` 偏好，不改变 PDF 批注颜色。

## v0.2.5 — 2026-10-29

- 修复 [#2](https://github.com/Mappedinfo/dsh-paper-library/issues/2) 的原生 Windows 启动与保存阻断：跨进程写锁使用 filelock 原生后端；Windows 跳过目录 fsync，保留文件同步、原子替换与事务回滚，POSIX 同步错误继续上报。
- 补齐 Windows 文件标志兼容和文件身份检查，Python 子进程协议固定 UTF-8，安装器支持 Windows `python` 命令并补齐旧环境的锁依赖。
- 修复原生 Windows 回归进一步发现的 PDF 保存问题：临时文件使用可写句柄同步，验证完成后关闭源文档再原子替换，避免只读同步失败和文件占用；原稿与外部批注继续保留。
- 增加 Windows／Linux 原生存储回归及平台说明，验证合成 CLI、跨进程冲突、PDF 批注与恢复、书目导出、知识笔记和数据预览。

## v0.2.4 — 2026-10-29

- 批注保存局部更新标记层，保留当前滚动、图像与选文层；连续预览提前准备下一页，状态行显示当前页／总页数。
- 配平源码、导航、PDF 与阅读侧栏标题高度；文件路径字体可选像素／等宽／跟随界面，模型按 provider 分组；SyncTeX 按钮明确标为「跳到 PDF」。
- 新增「插入」工具：图片模板快捷键、拖入或粘贴图片保存到项目 `figures/`，可视化表格支持 Markdown、Excel 选区和 XLSX；生成内容经草稿保护插入源码，可撤销。
- 新增按需公式提取与静态检查，定位分隔符、花括号和公式标签问题；不展开宏或判定数学正确性。

- LaTeX PDF 改为连续滚动，按当前位置保留有界邻页；直接保存高亮／下划线／删除线，支持选文文字批注和区域便笺。
- 成功手动编译保存不可变版本，工作台和文献库阅读项目共用同一记录，可查看历史源码、自审内容和原生批注 PDF；自动编译不创建版本，失败保存单独提示。
- 合并预览页签、页码缩放与批注工具栏，统一项目控件高度；文件路径使用本地 Silkscreen 像素字体，新增纸色和夜色工作台主题。
- LaTeX 工作台接入本地 CodeMirror，支持语法高亮、行号、撤销／重做、当前文件查找替换与常用命令建议；继续使用原有保存、冲突、自审和 SyncTeX 校验。
- 合并标题与工具栏，加入导航收合及源码／PDF 专注模式；编译主文件切换移入项目设置，减少常驻控件。
- 新增 XeLaTeX／pdfLaTeX／LuaLaTeX 全局偏好与可展开的编译诊断；项目内可确认的文件行号可直接定位。设置写入串行化，失败保留用户选择并可重试。
- 新增本地科研写作的竞品对照与设计审查，保留 Overleaf 托管版和开源社区版的区别。

## v0.2.3 — 2026-10-19

### DSH 0.2.x 兼容

- 放宽 DSH 运行时 peer 依赖上界：`>=0.1.5-rc.2 <0.2.0` → `>=0.1.5-rc.2 <0.3.0-0`，覆盖当前 DSH 0.2.1-rc.2，同时保留 0.1.5 起的旧版路径；`<0.3.0-0` 不接受任何 0.3.0 预发布版。此前发布的 0.2.1／0.2.2 因该上界被 DSH 判定不兼容，安装或启动被阻止。
- 在 DSH 0.2.1-rc.2 的源码 checkout 与隔离 profile 中重新验证插件安装、加载和宿主接口；验证仅用合成资料，不调用真实模型。

### 阅读问题逐题识别与关系核对

- 方法、数据集、指标、任务及五种要素关系分别提问；主张、结果、读者解释，正文、图、表、公式，支持、限定、反驳，以及研究问题、局限、既有研究缺口、读者核对问题也各自独立。新版题库共 23 题，默认每次只问一题，各题保留选码定义、边界与合成例子。
- 新作业冻结 `reading-questions-v4` 的题目清单、默认模式和哈希；旧 v1/v2/v3 结果仍按原题、原分组读取，同一请求不自动重放。读者解释与待核对问题每题最多一条，保留 inferred 归属；同题中性与肯定内容不能混用。
- 证据关系单独定位原文目标主张与依据，理由不再替代图谱中的被评价主张。界面分别展示目标和依据；笔记目标丢失时省略所属关系、图谱与摘要，明确报告缺口。
- 拆题后调用次数增加，模型总额度和并发上限保持显式配置；已成功答案在单题失败或预算耗尽时保留。
- 修复密集笔记在最终统计更新后越过 24,000 字节预算的问题；超限先压缩题组详情，保留各批引用与未完成问题，并标明部分覆盖。

### 固定单行手写栏

- 合并关联手写说明、待存状态和操作按钮，整个手写期间使用同一条固定高度工具栏；首笔和自动保存不再反复推移 PDF。
- 自由手写也从进入模式起保留工具栏。空草稿仍可完成退出，按钮保持大点击区域，长状态文字省略而不换行。

### 手写中断保护与诊断

- 修复输入被浏览器取消或丢失捕获时整笔消失：保留已采集部分；忽略子元素冒泡的无关捕获丢失，活动笔画撤销不再连带删除上一笔。
- 修复主机写入循环退出瞬间加入的新批次可能滞留队列的问题。
- 「笔输入」新增本机诊断导出；有界记录输入、保存与页面重绘事件，不记录文献正文或笔迹坐标。提供只读脚本核对队列与 PDF 原生 Ink 的笔数及几何。

### 完成手写、预览与定位

- 「完成手写」立即恢复常规标注；保存进入主机持久队列，阅读窗口销毁后仍继续处理。暂存、PDF 确认、失败重试分别显示，原身份重试避免重复 Ink。
- 父批注内显示原笔迹预览和空间分区；摘录与笔迹可分别定位，提供 1.8 秒临时轮廓及返回原阅读位置。
- 页面刷新合并并避开活动笔画或选文；只有新页面确认含对应 Ink ID 后才移除临时覆盖层。
- 迁移旧完成笔画、保留冻结修订号与父窗口交接；有界队列和 CAS 冲突保护原稿。识别在保存稳定后独立运行，结束时留下的识别意图可跨论文恢复。

### Pencil 文字标注与关联手写

- 放大侧栏手写开关为整行按钮，开始和结束手写均提供至少 44 px 点击高度；保留 PDF 阅读空间，兼容窄窗口。
- 手写和文字标注模式支持手指纵横拖动阅读，书写中的额外触控不打断笔画。「笔输入」显示浏览器实际识别类型，并提供可记忆的「仅用笔标注」选项；默认保留随航的鼠标兼容路径。Chrome 自动化覆盖，物理随航与 Electron 待实测。
- Pencil 拖选正文保存标准高亮、下划线与删除线；保留跨行、中文及部分词语选择。
- 高亮旁的「手写」开启原页写画，笔迹自动绑定当前批注；停笔自动保存，同按钮结束后恢复原标注工具，不要求独立画板。
- 笔迹以原生 `/Ink`、`/IRT` 存入 PDF；结束后可用论文的 DSH 视觉模型自动转文字，保留原稿与独立、可校对的识别回复。旧 SVG 便签继续可读可编辑。
- 完成笔画与重试身份支持主机暂存和父窗口交接；冻结批次保持不可变，暂存确认后允许接纳新笔迹。校对草稿保留，版本冲突不覆盖原稿。

### Pencil 手写批注

- PDF 阅读器新增「手写」、颜色与粗细选择、逐笔撤销和整组保存；兼容笔事件及随航可能转发的鼠标事件，触摸不会写成笔迹。
- 笔迹保存为标准 PDF `/Ink`，支持旋转／裁剪页面坐标、PDF 复制后恢复、JSON 与 XFDF 导出。继续使用备份及原子写入，保留外部批注。
- 未保存的完成笔画暂存到本机；切换文献保留来源，重新打开可恢复。保存失败可重试，同一保存标识不会生成重复批注。
- 使用固定笔宽；压感、Pencil 双击和真机随航手感尚未验证。

### 内核依赖自动安装

- npm 安装的插件不再要求用户手动执行 `uv sync`：首次调用文献内核时自动创建虚拟环境并安装 PyMuPDF（优先 `uv sync`，回退 `uv venv` + `uv pip`，再回退系统 `python3` + `pip`）；并发调用共享同一次安装，失败在下一次调用重试而非永久缓存。原「请先完成 npm install 和 uv sync」报错改为提示自动安装状态。

### 论文自动解析与评审技能

- **内置通用评审技能 `paper-library-review`**：把严苛评审与证据图谱方法论（案例拆分 + 八维编码、归因三态、结构化缺失、联合覆盖反拼接、形容词操作化、逐项状态机与自检反例）作为随插件发布的技能，含量表、报告模板与自动解析契约。
- **通用与个人分离**：插件仓库只保留通用方法；个人阶段标准、目标期刊与侧重放在使用方自己的私有仓库，由插件配置 `reviewProfile`（绝对路径、≤8,000 字符、仅在显式配置后读取）注入，仓库里没有任何个人标识（有测试守卫）。
- **自动生成「证据图谱评审」待审草稿**：后台整理 PDF 时在精读笔记之后多一次受限模型调用，复用同一份批次投影（≤24,000 字符），产出含 9 个必需小节的 Markdown 评审草稿（案例、状态矩阵、归因、联合覆盖、形容词操作化、能/不能声称、修改清单），一律 `needs-review`；缺小节或超预算只留作业警告，不影响图谱与笔记。可用 `review:false` 或实时偏好 `auto_review` 关闭。
- 验证：**513 JavaScript / 222 Python** 测试；[后台整理浏览器回执](docs/validation/paper-analysis-browser.json) 9 项（含开关默认值与草稿展示）、[原生宿主回执](docs/validation/paper-analysis-harness.json) 10 项（确定性夹具下评审草稿小节齐全、零外部模型请求）。

### 与数据同步服务互相容纳

- **按符号链接纳入同步目录**：新增可选的 `externalSources` / `syncConfig`（部署配置或插件设置里的「数据同步服务配置」「额外外部文献源」），把同步服务已维护的 PDF 目录索引成 `<书库>/external/<source>/…` 的虚拟文件夹，得到一个统一的论文访问地址；两份插件互不依赖，任一可单独安装，也可同时缺省。
- **候选与选择分离**：同步服务配置只提供**候选**目录（`kind: directory`），要索引必须选中——写 `{"select":"all"}` 或具体的 `{"id":"sync-…"}`；`library_sources` 会列出还没纳入的候选。DSH home 内的目录（插件状态、会话）永不作为候选；同一个根目录只允许一个身份，换 id 重扫会被拒绝而不是复制一批记录。
- **只建链接、不复制**：扫描只读目录项与 size/mtime，不打开 PDF、不算哈希，未变化文件直接跳过；未写过的论文不产生副本。合成基准（2,000 个 PDF，[回执](docs/validation/external-scan.json)，`scripts/benchmark-external.py`）首次索引约 0.7 秒、重扫约 0.05 秒、目录约 2.8 KB/条；真实同步目录（425 个 PDF / 约 4.6 GB）首次分批每 200 条约 0.1–0.2 秒、增量重扫 0.06 秒。每次调用默认最多索引 200 个新文件（上限 2000）并返回剩余量，几千篇文献分批完成。
- **写入前先复制**：第一次写批注/改资料时把同步 PDF 原子复制进 `pdfs/` 再写，源目录字节不变；已复制记录不会被降级。文件名推断的作者/年份只作为证据写入 `parse.field_sources`，其余一律不猜，一律 `needs-review`，并打上「外部同步」标签。
- **非破坏性**：文件消失只删链接、保留记录与批注图谱并标记 `missing`；同目录同大小的唯一改名沿用原记录；`prune` 只清失效链接。Vault Sync 侧的 `tests/symlinks.test.mjs` 固定「不跟随符号链接」，因此不会重复上传。
- 验证：**528 JavaScript / 237 Python** 测试，含 `tests-js/external-sources.test.mjs`（配置校验、同步配置读取与缓存、设置合并）与 `tests/test_external.py`（索引、增量、改名、缺失恢复、复制写入、越界拒绝）。

### LaTeX 项目

- **以文件夹为单位**：新增 `latex_projects` / `latex_archive` / `latex_revisions` 三张表，把一个装着 `.tex` 和 PDF 的目录登记为项目；自动识别主文件（`main.tex` → 含 `\documentclass` → 字典序第一个）与同名 PDF，不动文件夹里的任何文件。
- **读取与写入分离**：原生工具 `library_latex`（list/get/tree/read/pdf_pages/pdf_page/history/diff/compare）与 `library_latex_edit`（create/update/archive/restore/write/compile/clean），共 16 个动作进入 bridge 白名单；`input_json` 只解析一次，部署字段不可由请求传入。
- **带修订号的原子写入**：单文件上限 2 MiB、历史正文上限 512 KiB、每文件保留 40 版；过期写入返回 `STATE_CONFLICT` 与当前正文；路径经 `realpath` 校验，`../`、绝对路径与指向外部的符号链接一律拒绝。
- **本地编译与预览**：`latex_compile` 调用本机 `latexmk`（默认 xelatex，可 pdflatex/lualatex），工作目录即项目文件夹，默认超时 120 秒、上限 600 秒；返回退出码、提取的错误行、日志尾部（32,000 字符）与页数，失败不伪造成功；`latex_pdf_pages` / `latex_pdf_page` 复用既有 PDF 管线渲染页面；`latex_clean` 只删构建副产物。实测含中文单页稿从登记到编译完成约 0.3 秒。
- **对比研究**：`latex_history` + `latex_diff`（`previous`/`current`/历史 id 的 unified diff）以及 `latex_compare`（两个项目间同一相对路径对照）。
- **编辑器与预览面板**：顶栏「LaTeX」工作台（`web/latex-workspace.js/.css`，原生 JS、零外部请求）——左侧项目/文件与带行号编辑器（900 ms 自动保存、⌘S、串行保存队列），右侧 `latex_pdf_page` 页面预览与翻页、引擎/耗时/页数；「编译」调用本机 latexmk 并列出错误行（可展开日志尾部）；过期保存给出「载入最新／用我的版本覆盖」而不会覆盖别人的改动；「与上一版对比」与「项目对照」显示 unified diff；面板内可登记新文件夹并写入最小 starter。截图 `docs/images/latex-workspace.jpg`。
- **DSH 提问与人机互写**：面板底部协作区（`src/harness/latex-ai.mjs`，`latex_ai_*` 动作）——「问 DSH」把选中片段或整篇文件作为有界上下文提问，回答就地显示、不写文件；「生成修改提案」要求模型返回逐字替换的 JSON，服务端校验每个锚点恰好出现一次（≤20 处、≤64 KiB）、只保存替换项（不存第二份正文），面板按 `-原文/+新文` 审阅；「接受并写入」重新读取并比对修订号后用同一套 CAS 写入（来源 `ai:<provider>/<model>`），文件改动过则返回 `STATE_CONFLICT` 并保留提案，绝不覆盖；材料一律标注为不可信数据，模型路由来自面板选择或插件配置。
- **工作台改为独立页面（像画板一样）**：不再是弹窗——顶栏「LaTeX」把整页切成工作台（隐藏顶栏与文献库），工具栏「返回文献库」不刷新页面即可回到列表；新增 `?view=latex` 入口，与 `?view=board` 对称，可作为独立 DSH 标签页；布局只有编辑器与预览两个滚动区，AI 区 38vh / diff 22vh / 错误 18vh 有上限，长回答不会把工具栏顶出屏幕。
- **深浅色适配**：所有颜色改走插件主题桥（`--paper/--surface/--panel/--ink/--muted/--line/--teal/--error` 与 `--dsw-alias-*`），语义色用 `light-dark()`；回执新增一条把 `prefers-color-scheme` 切到 dark 后比较计算样式与亮度的检查，并提交深色截图。
- 验证：**543 JavaScript / 250 Python** 测试（含 `tests-js/latex-ai.test.mjs` 6 项：提问边界、选文与过期选文、提案锚点校验、接受走 CAS、冲突保留提案、模型路由），另有 [外壳集成回执](docs/validation/latex-shell-browser.json) 7 项（真实 `src/server.mjs` 主机 + 真实页面加载面板、进入整页工作台、返回文献库、`?view=latex` 独立入口、无 DSH 时如实提示、零外部请求）与 [LaTeX 工作台浏览器回执](docs/validation/latex-workspace-browser.json) **19 项**（真实 Chromium + 真实 worker + 真实 latexmk + 真实协作模块（模型桩），含冲突、对照与提案审阅流程）。，含 `tests/test_latex.py`（13 项：登记与主文件识别、越界与符号链接拒绝、CAS 与历史、项目对照、归档不改文件夹、真实 xelatex 编译与页面渲染、失败报告、clean 只删副产物）与 `tests-js/latex-tools.test.mjs`（读写工具分离、请求映射、白名单一致）。

### LaTeX 工作台：默认论文目录、☰ 菜单与 Overleaf 式分栏

- **插件维护自己的论文目录**：默认 `<DSH home>/manuscripts`（部署配置 `latexRoot` / `DSH_PAPER_LIBRARY_LATEX_ROOT` 可覆盖）。☰ 菜单「新建项目」在该目录下建文件夹、按设置写入最小 `main.tex` 并登记；同名再建直接选中已有项目。目录默认作为独立源写入数据同步服务的 `config.json`：先备份、幂等、只新增一个 `paper-library-latex` 源，已被任何源覆盖时不重复添加，配置不可读时只报告原因；vault-sync 的默认模板也加入了同一个源（排除 latexmk 构建副产物）。
- **布局改成 Overleaf 习惯**：源码左 / PDF 右，中间可拖拽（或 ←/→）的分隔条，比例存进设置 `latex_split`（25–75）；右侧改为 `PDF / DSH 协作 / 版本` 三个页签，AI 提问与提案、版本对比都不再占用底部高度。
- **自动编译默认开**：保存成功后空闲约 2.5 秒自动重编译，同一时刻只跑一个；已有 PDF 的项目才会自动编译，从未编译过的项目先手动编译一次；连续失败暂停自动编译，手动成功一次后恢复。可在 ☰ 菜单关闭。
- **项目动作进 ☰ 菜单**：工具栏不再有显眼的「＋ 登记文件夹」；新建项目、登记已有文件夹、与其他项目对比（原「项目对照」改名）、写作设置（写入最小 `main.tex`）与论文目录/同步状态都在菜单里。
- 新增设置：`latex_starter`、`latex_auto_compile`、`latex_split`、`latex_sync_folder`；新主机动作 `latex_ws_status` / `latex_ws_create` / `latex_ws_sync_attach`。
- 验证：**566 JavaScript / 250 Python** 测试（新增 `tests-js/latex-workspace.test.mjs` 8 项：状态、目录创建与幂等、starter 开关、只增不删的同步写入与备份、非法配置、名称清洗、条目与同步服务校验一致），[外壳集成回执](docs/validation/latex-shell-browser.json) **8 项**、[LaTeX 工作台回执](docs/validation/latex-workspace-browser.json) **22 项**（含分隔条落库、空闲自动重编译、插件目录建项目并只新增一个同步源）。

### LaTeX 工作台：DSH 写作进阅读侧栏、修掉空白侧栏

- **DSH 提问与合写改挂到阅读侧栏**：不再占用工作台内的页签，而是登记进文献库那套共享 rail（`PaperReadingPanels` 新增 `registerPanel`/`setExternal`，与「批注」同一种实现）：同样的左右切换（⇄，跟随 `reading-panel-side`）、同样的宽度拖拽与保存、同样的标题栏与 ×。打开工作台自动展开且只显示「DSH 写作」，文献库/批注页签让位并在返回时原样恢复；工具栏新增「DSH 写作」开关。没有侧栏实例时（单独嵌入）退化为工作台内页签，功能不变。
- **修掉一条空白侧栏**：`.workspace[data-sidebar-side]` 的栅格在侧栏关闭后仍保留 `var(--rail-width)` 列，而列内容被隐藏，于是页面右侧留下一条侧栏宽的空白带；现在关闭侧栏时工作台占满整页（单列），打开时才是「内容 + 侧栏」两列，列位置只在侧栏打开时生效（避免内容被推进隐式空轨道）。侧栏的 × 在聚焦视图下重新可见。
- 验证：**566 JavaScript / 250 Python** 测试；[阅读侧栏回执](docs/validation/sidebar-browser.json) 13 项（批注侧栏行为未回归）、[外壳集成回执](docs/validation/latex-shell-browser.json) 12 项（新增：协作面板共用阅读 rail、关闭侧栏不留空白列、工具栏开关可复原、侧栏在右侧时同样不残留空列）。

### 文档

- **[LaTeX 项目](docs/latex-projects.md)**：项目模型、读写与编译边界、对比方式，以及编辑器／DSH 提问／人机互写的下一步。
- **[外部文献源](docs/external-sources.md)**：同步目录的配置方式、扫描预算、单一访问地址、写入前复制、改名与缺失规则，以及两个插件之间的边界。
- **[落库后的自动解析流程](docs/auto-parse-flow.md)**：用 Mermaid 画出导入 → 自动队列 → 分批读取 → 图谱／资料／笔记／评审草稿 → 人工审核的链路与存储分布，并给出数据产出对照表、分批预算和「什么时候不会自动发生」。上限标注为代码预算，样例体量标注为确定性夹具，不冒充真实规模的实测值。

## v0.2.0 — 2026-09-20

第二个公开版本：阅读端加入「选文后」两种模式与颜色一致化、精确选文与换行拼接修复、多条批注的逐条 AI 回复写回；新增阅读项目（多对多范围）、文献画板（自由画布、成树/思维导图、AI 读写与独立侧栏入口），以及研究难点挖掘 P1–P4。

### 批注模式与颜色一致

- **两种模式**：阅读工具栏新增「选文后」切换 —— **勾选后提问**（默认，保持原有“选文→写问题”流程）与 **自动着色**（拖选即按当前颜色写成自然批注，不弹对话框，符合“先勾画、再阅读/提问”的习惯）。模式、颜色与着色类型写入 `reader:layout`，刷新后保留。
- **取色与渲染一致**：选区高亮此前固定蓝/黄、与取色器无关；现在跟随所选颜色（`--pdr-selection`），批注回看闪示使用批注自身颜色，颜色与模式经同一写入队列持久化，不再因并发读改写产生保存冲突。

### 工程：回执可复现与接线守卫

- **回执索引**：新增 `docs/validation/README.md`，为 `docs/validation/` 下 57 份回执逐条记录**复现命令**与范围（30 份无参 fixture、5 份需要参数的压测脚本、22 份没有脚本的一次性记录）。起因是审计发现 `board-browser.json` 在 `main` 上其实已经是红的却没人知道，另有 6 个产出已提交回执的 fixture **在任何地方都没有被引用**；其中 5 个（bibliography / challenge-panel / feedback / markup-mode / selection）重跑通过并接成 `npm run test:*`，1 个（`reference-browser-fixture.mjs`）属于 native host，需要 `DSH_CHECKOUT`/`DSH_TEST_HOME`/`DSH_TEST_PROFILE`，本次在本机高负载下无法重跑，已在索引与验证文档中如实标注（它的回执仍是旧日期）。
- **接线守卫**：`.github/workflows/pages.yml` 原先只监听 4 个 `web/` 文件，改 `board-source.js` 或 `board-mermaid.js` 不会重新部署；现改为 `web/**`。另外 `site/index.html` **从未加载** `board-mermaid.js`（`build-site.mjs` 复制了、线上也返回 200，但独立站的 Mermaid 入口是死的），现已补上脚本标签并新增独立站检查（standalone 14 → 15 项）。`scripts/validate.mjs` 新增 `web_asset_wiring`：脚本标签、插件静态白名单、站点拷贝资源三者不一致即失败（已用"删掉标签"验证它会失败）；`scripts/verify-pages.mjs` 从"断言资源 200"升级为"在部署页真正粘贴并解析 Mermaid"（7 → 8 项）。
- 验证：**497 JavaScript / 220 Python 测试**、`validate.mjs` 24 项（含新守卫）、board 31 / standalone 15 / project 9 项回执全绿。

### 工程：画板几何与词汇表的单一归属

- **一份几何实现**：`web/board.js` 曾自带一套边几何（`distanceToSegment`／`anchorAtAngle`／`incidenceAt`／`slideToAngle`／`anchorPair`／局部 `edgeGeometry`），而两个宿主实际绘制与导出 PNG 用的是 `web/board-source.js` 的那一套——两份实现各自演化。现在面板只保留 `geometryFor`（组合调用、给出 `points`/`userPoints`/`path`/`mid`），其余几何全部直接取自源模块；`board.geometry.edgeGeometry` 等**就是**源模块的函数本身（面板测试按函数 identity 断言，而非只比结果）。用 3600 组排布／类型对做实测：改动前有 **1208 组**折线路径或中点不一致，而旧测试断言的正是面板那份副本；`tests-js/board-panel.test.mjs` 现断言 `M 100 30 H 50`（单一实现的折线路径）。
- **一份词汇表**：`board-source.js` 是节点类型、连线类型、关系、箭头端、排版模式与方向、限制与默认尺寸的唯一出处；面板通过 `sourceApi()` 读取（缺模块时**直接报错**，而不是悄悄退回第二份实现），宿主 `board-store.mjs` 在写入时校验同一套值。两者一个是经典脚本、一个是 ES module，无法互相 import，所以新增 `tests-js/board-vocabulary.test.mjs`：直接从宿主源码里读出它私有的 `new Set([...])` 常量与 `BOARD_LIMITS` 逐字段比对（含"每种类型都有正的默认尺寸""面板不得再出现字面量列表"），一侧加类型而另一侧没加会立刻失败。本轮补回一次误删的大段代码（`hitEdge`/`tidyTree`/`model`/`outline` 等），并让 `sizeFor`、`LIMITS`、`edgeDefaults` 都从源模块取值。
- **启动竞态修复（真实缺陷）**：宿主同时只受理 2 个 JSON 请求、其余返回 429，`api()` 会退避重试（最多约 7.5 秒），而画布在 `?view=board` 打开时就已经可交互——在这段窗口里画的形状落在**尚未保存的内存画板**上，随后到达的 `board_get` 会用记录内容整体替换它，读者的改动**无声消失**。浏览器回执因此真实变红（连续 3 次都停在同一条断言，`board_list` 迟迟不返回，随后 `board-select` 从空变成另一张画板、状态显示「已载入」）。现在：记录未载入前绘制工具是**禁用**的（`setTool` 如果被程序化调用会给出原因「画板还在读取，请稍候再绘制。」）、画布显示进度光标、没有 `boardId` 时的写入改为明确报告「画板尚未读取完成，这次改动没有保存。」而不是假装保存；列表读取失败也不再放行绘制。新增 2 个面板用例（载入前拒绝绘制／载入后可正常绘制；列表失败不放行且不创建画板）。
### 工程：画板模块拆分（board.js → render + bridge）

- **`web/board-render.js`（新，208 行）**：形状／连线／视口的绘制从 `web/board.js` 移出（后者 1962 → 1828 行，即约 175 行净减）。渲染器是工厂：`board`、`view`、`selection`、`live`、`connectFrom` **以回调形式注入**，因为面板是"整体重新赋值"这些变量（约 12 处，含滚轮缩放与平移），而渲染器一直活着——若在构造时捕获副本就会画出旧画板。元素映射（`nodeEls`/`edgeEls`）与 SVG 元素工厂 `createElements` 也归它所有，面板与渲染器共用同一个建元素入口；撤销/重做/删除控件的可用状态仍由面板在 `onRendered` 里决定（那是外壳的事，不是渲染器的事）。
- **`web/board-bridge.js`（新，~130 行）**：与 DSH 客户端插件的 postMessage 握手（`board_draft`、父窗口/同源/版本/请求号四重校验、20 秒超时、关闭时清理）独立成模块。写测试时抓到拆分本身引入的真实缺陷：面板原先**懒创建** bridge 而监听器写成 `bridge?.onResult`，于是**第一次发送之前**到达的答复（或第二次发送）落在 null 上被静默丢弃——现在 bridge 在绑定监听器之前只创建一次。
- **接线**：两个新模块都按既有规矩登记在 6 处——`web/index.html`、`site/index.html` 的脚本标签，`src/http.mjs` 静态白名单，`scripts/build-site.mjs` 拷贝与日志清单，面板测试沙箱，以及 `validate.mjs` 的语法检查；`web_asset_wiring` 守卫会兜住漏登记。
- **测试**：面板测试 30 → 33 例。新增 2 例桥接（身份载荷不含画板内容、五类应被忽略的答复、主对话拒绝时如实提示、`dispose()` 后不再监听、无父窗口／无会话／存在冲突时**放弃之前**就返回）与 1 例渲染器契约（后续渲染替换整棵树而非追加、元素映射跟随当前画板、`applyView` 的变换与网格间距按当前 `view` 计算、拖拽快路径复用元素并就地改写几何）。沙箱现在给"帧"真实的 message 通道，并让 `window === document.defaultView`（真实浏览器语义），这也是上述潜在缺陷能被测出来的前提。
### 工程：`core.py` 拆成三个 mixin

- **1705 行 → 574 行**：`Library` 现由三个兄弟模块的 mixin 组装——`papers.py`（目录本身：SQLite 模式、修订号校验的读写、citekey／DOI 唯一性、导入与更新路径，457 行）、`pdf_write.py`（受管 PDF 的读写：打开／检查／原子保存／更新日志／恢复／附件，348 行）、`annotations.py`（批注：原生 PDF 对象模型到读者与 agent 所用的形状，473 行）。`core.py` 保留三者共用的东西：有界元数据辅助函数、宿主同样校验的 caps 常量、跨簇动作（链接、图谱、反馈）以及 `dispatch()`——仍是进入这个类的唯一路由。对调用方没有任何变化，`Library` 仍是一个对象。
- **为什么不直接 import**：三个 mixin 都**不能**在模块级 `import core`（core 为避免循环导入要先 import 它们），而 mixin 里的裸名字解析的是**自身模块的全局**，不是 class 命名空间。因此 core 在导入后通过 `install_helpers()` 把共享辅助函数交给它们；被测试 monkeypatch 的 caps（`MAX_ANNOTATIONS` 与各项 reference 预算）**故意不绑定**，而是在方法运行时通过 `_constants()` 读 `core` 模块——否则 `monkeypatch.setattr("dsh_paper_library.core.MAX_ANNOTATIONS", 1)` 会在拆分后失效。同理，`_reference_limits` 与 `annotation_context_exact` 的预算默认值从签名里挪进函数体：默认值在导入时求值，会把预算提前冻结。
- **既有行为不变**：`core.py` 仍按原样再导出 `csl_item`／`parse_ris`／`PaperConflictError`／`MAX_ANNOTATIONS`／`REFERENCE_MAX_CHARACTERS`（`datasets.py`、`paper_analysis.py` 与测试继续照旧 import）。新增两项结构测试：mixins 的继承与方法归属（同一名字被两个 mixin 定义会让 MRO 静默取第一个，故直接断言不存在重复），以及共享辅助函数的绑定与"caps 必须活读"这两件事本身。
- 验证：**507 JavaScript / 222 Python 测试**、`validate.mjs` 28 项全绿、`check-publication` 通过（`files` 已含 `src`，三个新模块自动随包发布）。

### 工程：原生批注引用回执重新可跑（四处与新版客户端的脱节）

- `scripts/reference-browser-fixture.mjs` 在本机永远跑不完，根因是**四处夹具与新客户端脱节**，逐一查出后修复：
  1. **`waitForLoadState('networkidle')` 永远不会满足**：DSH Web 客户端持有 `/plugins/events` 长连接，页面 68 ms 就已可交互，但 networkidle 会一路等到 Playwright 30 秒超时。改为等待**真实就绪信号**。
  2. **「Internal Testing Notice」对话框每次加载都出现**（不只是首次），它带模态遮罩，会拦掉后续点击；原来用一次 `isVisible()` 竞态判断。现在显式等待对话框出现→点 Continue→等待其消失。
  3. **模型调用计数对不上**：默认开启的自动整理（auto-analysis）会让每篇打开的文献各自产生模型调用。夹具在自己的隔离 home 里写入偏好关闭它（与 `settings-browser-fixture.mjs` 同一套做法），并把"每次显式发送必须真正到达模型"的断言改为发送计数（一次发送可能合法地产生多次运行——实测一次带三条引用的发送产生了 4 次——但一次发送**产生 0 次**运行意味着读者的问题没送出去，必须失败）。
  4. **宿主只受理 2 个并发 JSON 请求**，其余返回 429（「已有请求正在处理，请稍后重试。」）；该夹具一边驱动 UI 一边轮询 API，必然撞上，现在按 `project-ui-fixture.mjs` 的做法退避重试。
- 结果：[11 项回执](docs/validation/annotation-reference-browser.json) 在真实隔离 DSH profile 下**重新跑通并连续两次稳定通过**（此前已提交的回执是失败运行写下的 `ok:false`）。副产品：夹具现在把"本次自己的发送"与"宿主后台工作"分开报告（`explicitSends` / `modelRunsForExplicitSends` / `deterministicModelGenerations`）。

### 修复：点选后直接打字即可编辑；点空白处失焦并取消选择

- **报告**：「新建形状后点击并输入文字，旧占位符还在这里」＋「点空白页面应该默认失焦，不用每次去点『选择』」。实测确认了两件事：双击编辑**是**正常的（DOM 与宿主记录都会更新，状态「已保存」），但**单击后打字完全没有反应**——此前只有双击才会打开行内编辑器；同时编辑器是半透明浮层，打开时画布仍在绘制该节点自己的文字（空节点就是「（空）」），所以看起来"旧文字还在"。
- **点选即可打字**：选中单个节点后，可打印字符会打开行内编辑器并以该字符开头（`Enter` / `F2` 也可）；**输入法**因此也能工作——`isComposing` / `Process` 时同样打开编辑器，把后续组合输入交给 textarea。工具字母快捷键（便签 N、矩形 R 等）在**未选中任何节点**时照旧生效；选中节点时优先输入，因为否则「便签」这类词永远打不出来。
- **编辑中的节点隐藏自身文字**：节点被标记 `is-editing`（由面板的编辑器状态派生，因此中途重绘也不会丢），CSS 隐藏该节点的文字与元信息，占位符与旧文字不会再透过浮层显示。
- **点空白画布＝失焦＋取消选择**：空白处按下会先提交正在进行的编辑、清空选择（Shift 保留选择；框选仍会在松手时替换选择），并立即写出待保存改动——不再需要每次去点「选择」按钮。
- **测试基建修正**：面板测试的假 DOM 里 `setAttribute('class', …)` 与 `className`/`classList` 是三套互不相通的状态（真实 DOM 是同一份），这导致渲染器的文字更新此前**从未被面板测试覆盖**。现已按真实 DOM 语义打通，并补上 `setSelectionRange`；一处因此暴露出"用 `className` 做全等比较"的旧断言，已改为 `classList.contains`。
- 验证：**534 JavaScript / 237 Python 测试**（新增 2 项：点选后打字进入编辑并替换占位符、点空白提交编辑并取消选择）、board **33** 项（新增"点选打字→点空白提交并取消选择"的真实浏览器检查）与 standalone 15 项回执、`validate.mjs` 28 项全绿。

### 变更：保存时机——离散时刻立即写，连续操作仍合并

- **点击空白画布即保存**：空白处按下意味着"这件事做完了"，因此当场写出待保存改动，而不是继续挂着「有未保存的改动」。
- **创建要素即保存**：新建形状（命名提交那一刻）、连线（连线工具两次点击、从连接点拖出）、拖入文献、图节点加入、复制（Ctrl/⌘+D）、批量加文献——这些离散动作都立即写出，不再等 700ms 去抖。**拖动结束后同样立即写出**（移位/改尺寸/拖拐点）。
- **去抖保留给连续操作**：持续输入、按住方向键微调这类重复动作仍走 700ms 合并——否则一次按住就会逐次写入，而宿主同时只受理两个 JSON 请求。
- **写入串行化（本轮的隐藏 bug）**：急切保存让"上一个还没回来就开始下一个"成为常态，而两次写入会带**同一个 `expected_revision`**，第二次会被宿主判成冲突——读者莫名其妙看到冲突提示。现在同一时刻只允许一个写入在飞；期间到达的改动留在 pending，由**写完后自动补写**（且补写发生在"在飞"标记清除之后，否则会自我跳过）。
- **在飞写入不再覆盖更新的本地改动**：响应回来时若读者已改动画板，只采纳宿主元数据（状态/时间戳/修订号），保留本地更新的节点与连线——否则"画一个、紧接着画下一个"会丢掉第二个。
- **关板时等待在飞写入**：`settle()` 现在先 `await` 在飞的写入，再写出期间新到的改动；否则关板会在有写入在飞时直接返回并丢掉新改动。
- **顺带修掉一个真实的多余写入**：`updateNodeElement` 里节点 `transform` 仍是**无条件**写入——一次选择/保存状态变化的重绘会为每个节点各写一次 transform（60 节点 = 60 次），这也纠正了我上一轮"剩余写入都是 class"的错误说法。现在改为"变了才写"：在 60 节点画板上点选一个节点，总写入从 60+ 降到 **6**。回执守卫相应加强：现在真的触发一次选择重绘并断言写入 ≤20（旧的守卫用 focus 事件，可能根本没触发渲染，属空断言）。
- 验证：**532 JavaScript / 237 Python 测试**（新增 4 项：空白点击立刻落盘、创建连线/文献节点/副本立刻落盘、在飞写入不覆盖更新改动、在飞写入期间关板不丢改动）、board **32** 项（含加强后的绘制代价守卫）与 standalone 15 项浏览器回执全绿；浏览器回执在本轮抓到了我引入的真实回归——拖动结束改用 `saveNow()` 而拖动路径**从不 arm 待保存标记**，导致拖动根本不再保存，已改为 `scheduleSave(); saveNow()`。

### 修复：空形状是内容（推翻 P14 的一半）

- **报告**：新建文本／标签后不输入文字、切到 DSH 对话页面，形状就被自动删除。原因是切换面板让行内输入框失焦，而 P14 的提交逻辑把"空且非文献"的节点直接丢弃——为了让宿主能保存，却让"先画个框占位"变成不可能。
- **改法**：宿主不再要求每个节点必须有文字或文献（`board-store.mjs` 只校验几何、类型与标识），一个空形状再也不会拖垮整张画板；面板不再丢弃，`discardEmptyNode`、`pruneEmptyNodes` 与「忽略了 N 个没有内容的节点」一并删除；画布在形状里显示「（空）」，大纲按类型命名——`（空矩形）` 而不是不透明的 `n-…`。**编辑器打开期间仍然推迟保存**、关画板仍先提交编辑，这部分原设计是对的。
- **顺带纠正一处不实提示**：宿主按位置报节点问题时，面板过去一律说「这个节点还没有内容」，现在改为**原样重复宿主的理由**并仍然选中该节点——空节点已不再是拒绝理由，若继续这么提示，遇到"类型不受支持"之类就会说错。

### 修复：行内输入框随视口移动（"两个文本框"）

- **报告**：新建文本后用触控板平移画布，出现两个都能输入的文本框；点一下只剩最新那个，之后再平移正常。
- **原因**：行内编辑器是 `.board-editor-layer` 里的 DOM `textarea`，按**屏幕坐标**（`node.x * zoom + view.x`）定位且只在打开时算一次。平移／缩放移动的是 SVG 场景，浮层留在原处——于是节点在新位置、输入框在旧位置，看起来就是第二个框；点一下会提交旧编辑器并新建一个，所以只剩一个。
- **改法**：渲染器新增 `onViewApplied` 钩子（仅在视口变换真正写入时触发），面板据此重排打开中的编辑器；定位规则收敛为 `placeTextEditor` 一处，打开与跟随共用。面板用例断言平移量恰好等于平移距离、缩放会改变尺寸、层里永远只有一个编辑器；浏览器回执用真实几何复核（与节点的相对偏移不变、缩放用完后复位到 100%）。
- 验证：**520 JavaScript / 222 Python 测试**、board **32** 项与 standalone 15 项浏览器回执、`validate.mjs` 28 项全绿。

### 工程：画板绘制参考 Excalidraw 做的两项优化

对照 Excalidraw 的渲染实现（`renderer/staticScene.ts`、`interactiveScene.ts`、`components/canvases/StaticCanvas.tsx`、`element/src/renderElement.ts`、`collision.ts`）逐条比较后，只取真正适用 SVG 且有可测收益的两项，完整对照表见 [docs/whiteboard-design.md](docs/whiteboard-design.md)。

- **连线手势不再每次指针移动泄漏一个 DOM 节点**：从节点连接点拖出连线时，原实现在每个 `pointermove` 上 `append` 一条新的虚线预览路径，且从不移除上一条——40 步拖拽留下 40 条一模一样的路径让浏览器逐条重绘。现在整个手势只用一个元素（改写 `d`），指针离开所有节点时移除，并统一由 `cancelDrag()` 收尾（关画板、销毁面板、手势异常都覆盖）。真实 Chromium 实测：40 步拖拽期间 11 条 → 1 条。
- **场景改为按键复用，属性改为"变了才写"**：`render()` 原先整体丢弃并重建整棵节点/连线树；现在以画板 id 为键复用元素，只新建新增项、就地更新已有项、移除已删除项——即 Excalidraw 的持久场景思路在 SVG 上的等价物。在此之上，`attr()`/`textOf()` 先比较再写，因为把同样的字符串再写一次仍会让该元素失效。
- **实测（150 节点/149 连线，Chromium，加载后一次 `render()`）**：元素创建 **1,197 → 0**，`setAttribute` 调用 **3,743 → 151**，`render()` 1.9 ms → 1.4 ms。剩下的 151 次是各节点的 class（选中态变了）；完全无变化的一次 render 现在什么都不写。真正的开销从来不是 JS 那 2 毫秒，而是这些 DOM 变更所引发的样式/布局/重绘。
- **明确不采纳**：静态+交互双 Canvas（本画板上限 400 节点，且单棵 SVG 树才让文字选择、CSS 主题、回执里的 `getComputedStyle` 与 PNG 导出保持简单）、逐元素位图缓存（SVG 无位图可缓存，等价收益已由元素复用提供）、视口裁剪（回执按 `document.querySelectorAll('.board-node')` 断言，裁剪会拿看不见的收益换真实页面代价）、RAF 合并渲染（`redrawGeometry` 已是廉价路径，合并会改变 DOM 何时可读，须与帧计时回执一起做）。
- **拖拽快路径同样按"动了谁"收窄**：`redrawGeometry` 是廉价路径，但它每个指针事件都重写全部节点与连线。现在它接收手势真正触碰的 id（移动传被拖集合、缩放传自身、拐点拖拽传两个端点、连线手势不动画板故不再调用）。150 节点/149 连线拖一个节点：每次指针移动的属性写入 **1,504 → 9.3**，中位 8.1 → 7.9 ms，p95 11.1 → 9.8 ms。帧时间主要由浏览器对 150 节点 SVG 的布局与绘制决定，这次改掉的是每帧约 300 个元素的失效——这也正是换台慢机器或更大画板时才显现的部分；整板重绘仍是一次无参调用（排版、框选需要）。
- **视口裁剪：实测后不采纳**。把 200 节点画板里所有屏幕外节点全部 `display:none`，拖拽帧中位数 8.1 ms 前后完全不变（p95 8.8 → 8.4 ms）——浏览器本来就不绘制被裁掉的部分。回执又按 `document.querySelectorAll('.board-node')` 断言绘制树，裁剪只会拿看不见的收益换真实页面代价。这条与「双 Canvas」「逐元素位图缓存」「RAF 合并」一起记录为明确不采纳。
- **在页面内测得的真实开销**（Playwright 每次鼠标移动自身就有毫秒级往返，所以改为在页内测量）：200 节点画板拖一个节点，面板整个同步 `pointermove` 处理（改画板、按范围重写几何、更新视口变换）p90 仅 **0.1 ms**，帧间隔就是显示器的 8.3 ms。也就是说在记录格式允许的规模内，绘制路径已不再是瓶颈——这也是就此收手、不再叠加 RAF 合并的原因：合并会改变 DOM 何时可读，而多项回执依赖动作后立即读取。
- **把优化变成不会退化的守卫**：新增的浏览器检查不测耗时（机器负载下必然抖动），而是注入 `createElementNS` 与 `Element.prototype.setAttribute` 计数：无变化地重绘 60 节点画板必须**零**元素创建、**零**属性写入；拖拽其中一个节点六步必须少于 200 次属性写入。计数是确定性的，时间预算不是。
- **视口变换不再每帧重写**：`applyView` 原先在每个拖拽帧重写"包住整个场景"的那个 `<g>` 的 `transform`——移动节点并不移动视口。现在只在视口真正变化时才写，于是这些帧里整棵场景树都不再进入样式／绘制失效。面板用例把它钉住：拖节点与重绘对视口组零写入，一次缩放恰好写一次并带上新比例，两次视口变化写两次。
- 验证：**518 JavaScript / 222 Python 测试**（新增 5 项：连线预览只留一条且手势结束/关板即清除、渲染器按键复用并就地更新、关板中断手势不留预览、拖拽只重写被移动元素的几何、视口不变则不重写变换）、board **32** 项（连续四次通过）与 standalone 15 项浏览器回执全绿。

### 工程：原生画板回执的失败是断言写错，不是产品缺陷

- `scripts/board-harness-smoke.mjs` 此前一直报「the missing snapshot never reaches the model as material」。**实际值是 0，而不是期望的 1**：适配器在每次模型调用时**整体替换** `boardReferences`，所以"被拒绝的引用没有把任何画板材料送进模型"就该是 0 条。诊断依据是读出来的值（`actual: 0, expected: 1`）与现场状态：被拒的这一轮 `outcome=error`、没有提交第二条用户消息、模型**确实被调用**（`generations` 递增）且其请求不含任何 plugin-source 画板消息（缺失快照由 `snapshotLoad` 以 `BOARD_SNAPSHOT_MISSING` 拒绝）。
- 断言文本自该检查引入（`abab18e`）以来从未改动，因此回执上 2026-09-18 的日期来自一次观测值如今已无法复原的运行——也就是说这条断言当时究竟怎么通过的已不可考；能确定的是它**现在**与代码行为一致。
- 修正后的检查更强：断言为 0 条、额外断言其中不含该 `boardId` 的引用，并要求这一轮**真的调用过模型**（`generations` 增加），使"空列表"不可能因为"模型根本没跑"而侥幸通过。回执已在真实隔离 DSH profile 下重新生成（[7 项](docs/validation/board-harness.json)，2026-09-20）。

### 工程：`web/style.css` 恢复可读排版

- **29 行压缩样式表恢复为 2275 行**（每条声明一行、选择器与 `@media` 各占一行、两级缩进）。过程可核对：字符流在**去掉全部空白后逐字节比较**，唯一差异是 **378 处**压缩源省略的块尾分号被补上（合法 CSS，解析后的规则集完全相同）；此外再跑一次独立验证——用 189 个选择器各建一个元素，在 1400/900/511/360 px × 明暗两色共 8 种状态下，把 `getComputedStyle` 的**全部属性**与原压缩表逐一比对，**1760 组元素零差异**（含高度）。改动前 `git show HEAD:web/style.css` 与改动后 `web/style.css` 的 token 流（忽略空白）除那 378 个分号外完全一致。
- 回归：`catalog-layout`（9 项，含像素量测）、`sidebar`（13 项）回执在展开后的样式表下重跑通过；board 31 项与 standalone 15 项同样重跑通过。`settings-browser` 与 `theme-browser` 两项 native-host 回执在本机高负载下超时（`theme` 在 HEAD 的样式表下**同样失败**，属既有环境问题，已排除），未改写它们的旧回执。

### 文献画板：形状与工具栏收纳

- **形状终于各有其形**：矩形此前是圆角（`rx:10`），现在**直角**；便签加了**便签质感**（方角、右下折角、轻微投影、原来的暖色纸面）；概念／文献仍是圆角容器。导出 PNG 用同一份圆角表。
- **菱形不再"先变成矩形"**：给新形状起名时用的是行内输入框，而它是**不透明圆角白框**，正好盖住下面的菱形——看起来就像"先是矩形，点一下才变菱形"。现在输入框是**半透明虚线框**，形状始终看得见（实测：输入时 DOM 里本来就是 `polygon`）。
- **工具栏：只留常用的，其余进菜单**（截图里 5 行工具栏的直接回应）。
  - 「箭头／形状」等样式设置**改为选中后才出现**：选中一个节点出现「节点样式（形状 · 描边）」，选中一条连线出现「连线样式（关系 · 标签 · 线型 · 箭头 · 夹角 · 虚线）」，未选中时画布上没有任何样式控件。
  - 「项目」收进 **项目 ▾** 下拉（下拉框展开）。
  - 「排版」收进 **排版 ▾** 独立可展开面板，并把「整理成树」一并移入。
  - **绑定文献（＋文献／关联本篇／解除本篇）、源文件、Mermaid、接受 AI 改动、返回文献库、删除画板**全部收进 **☰ 汉堡菜单**，分组标题为「绑定文献／源文件与来源／对话与内容／危险操作」。
  - **视图控件归为一组**：适应 · 全屏 · 专注（缩放同排），不再散落三行。
  - 菜单都是**浮层**（打开不回流画布、Esc 或点空白关闭、一次只开一个），窄栏下工具栏 117px、画布拿到其余高度（修复前 420px 宽时工具栏 298px、画布只剩 280px）。
- **画板有自己的文件列表**：不再是一个孤零零的下拉。点「画板 ▾」展开**文件列表**：每行显示标题与「N 节点 · M 连线」，可「打开」或「删除」，底部是改名输入框与「＋ 新建画板」；当前画板在列表里高亮且不可重复打开。原来的 `<select>` 作为读取当前画板 id 的隐藏值保留（回执与测试用它，UI 不再暴露）。
- 验证：**497 JavaScript / 220 Python 测试**（面板用例重写为"一次只开一个菜单 + 检查器跟随选中"），[31 项插件内 Chromium 回执]（窄栏检查改为断言菜单浮层、画布占满，并在真实浏览器里跑通全部新位置），独立站 15 项与项目 9 项回执一并更新。

### 文献画板：Mermaid 进出

- **粘贴 Mermaid 流程图直接成图**：工具栏新增「Mermaid」，在源文件对话框里粘贴 `flowchart`／`graph`（可带 `TD/TB/BT/LR/RL`）后点「解析为源文件」，即解析成**画板自己的源文件**（`board.json` + 方向写进 `.style.json`），再走既有的「校验并应用」写入画板——因此解析结果可先审阅、可手改，也不会有第二条写入路径。识别：`[]`／`()`／`[[]]`／`[()]`／`[[/…/]]` 等矩形、`(())` 椭圆、`{}` 菱形、`>…]` 便签、`-->`／`---`／`-.->`／`-.-`／`==>`／`<-->`／`o--o` 等连线（映射到我们的箭头／直线、虚线、双向）、`-- 文字 -->` 与 `-->|文字|` 两种边标签、`A & B --> C` 分组、链式 `A --> B --> C`、`<br/>` 换行与 `&amp;` 类实体、带引号的 id 与标签、`%%` 注释、`direction` 覆盖。**不引入 mermaid 依赖**（它是渲染器 + dagre，而我们只需要解析）：看不懂的语句按**行号**报告，`classDef`／`style`／`linkStyle`／`click` 明确忽略，`subgraph` 展开、`~~~` 跳过、粗线与圆端点按近似导入并说明；重复的同一连线合并；解析后按图示方向自动排版。
- **画板导回 Mermaid**：同对话框的「画板导为 Mermaid」把当前画布写成 `flowchart` 文本（节点形状、边标签、虚线／双向／直线都保留），可直接粘进 README；导出→再解析回到同一张图（单元测试覆盖往返稳定性）。
- 验证：**495 JavaScript / 220 Python 测试**（新增 7 项 Mermaid 单元测试与面板用例），[30 项插件内 Chromium 回执]（新增"粘贴 Mermaid → 写入画板 → 再导出"的真实浏览器检查）。

### 修复

- **一个空节点会让整块画板存不下来**：用形状工具点一下画布会立即建立节点并打开行内编辑器；如果你没输入就离开（Esc、点空白处），那个节点就**空着**留在画板里。宿主要求"节点必须有文本或文献"，于是**整块画板**的每一次保存都被拒绝，界面只显示一行红字「第 N 个节点既没有文本也没有文献。」，而其它改动（写好的节点、连线）一起卡在"未保存"里——截图里的 `（空）` 菱形就是这么来的。现在：
  - **空形状不算内容**：行内编辑器提交时若没有文字（且不是文献节点），该形状连同它的连线一起被丢弃（可 Ctrl/⌘+Z 撤销），所以根本不会留在画板里；
  - **编辑期间不写盘、写完立刻写**：正在输入的那个节点在提交前是空的，过去会被 debounce 保存撞上并触发拒绝；现在编辑器打开时暂停保存，提交后（有文字→写入，没文字→丢弃）立即继续；关闭画板/切换画板/离开页面前会**先提交**当前编辑，不再丢字；
  - **兜底裁剪**：万一仍有空节点（旧草稿、别的客户端），保存前会被裁掉并在状态栏说明「忽略了 N 个没有内容的节点」，而不是让整块画板失败；
  - **报错可操作**：宿主若仍按位置报节点问题，面板会**选中那个节点**并提示「写入文字或删除后即可保存」，而不是只丢一行红字。
  - 如果你现在就卡在这一页：给那几个 `（空）` 节点写几个字（或删掉它们）再等一次自动保存即可；本页仍是旧代码，改完保存成功后再刷新。
- **连线贴着终点节点**：连线以前一律按"两端中心连线"裁剪到边界，于是当两个节点几乎平行时（例如宽而扁的文献节点 + 右侧略低的来源），箭头会以约 10° 的夹角**贴着节点上/下边**扎进去，看起来像压在节点边框上。现在连线与所连接的那条边有一个**夹角**：拖动后的增量重绘会把它校正到设定值，默认**垂直于边**，可在连线（选中一条线后）的「夹角」里调到 75°/60°/45°/30°，**下限 30°**（更小的请求会被夹到 30°）。校正只在需要时滑动端点，端点仍留在边上（到角就停在角上），因此不改变连线的基本走向。实测 17,448 组不重叠的节点组合 × 5 档角度，最差夹角 29.99°（坐标舍入误差 0.01px 量级）。`angle` 存进画板记录与可读源文件（等于 90 时不写，保持默认），宿主校验只接受 30–90 的整数。
- **拖动节点时文字掉队**：节点此前把形状、文字与手柄都画在绝对坐标上，而拖动过程中的增量重绘（`redrawGeometry`）只更新了形状的位置，于是文字（以及缩放手柄）留在原地，直到下一次点击画布触发整块重绘才归位。现在每个节点的子元素都按**自身原点**绘制、整个节点由一个 `transform` 定位：拖动只改这一个位移，形状、文字与手柄一起走；缩放时也只改写局部尺寸与手柄位置。真实 Chromium 回执新增断言：拖动过程中文字必须与节点同步位移（在旧代码上实测「移动了 0,0」），松手后不再跳一次。

### 阅读项目

- **项目是目录里的一个范围，不是文献的容器**：目录数据库新增 `projects`、`project_papers`（多对多，`PRIMARY KEY(project_id,paper_id)`）与 `project_archive` 三张表（`user_version` 3），因此项目与文献一起备份、检索、导出，AI 会话也可用 `library_projects` 工具读写。项目**归档而不删除**，与文献一致。
- **多对多关联，绝不复制文献**：一篇文献可以同时属于多个项目，一个项目可以有很多文献；`project_link`／`project_unlink` 只增删这条边，移出项目不删除也不归档文献，归档项目同样不动文献，恢复后原成员关系仍在（`project_for_paper` 只报告活动项目）。
- **项目视图**：文献库顶部新增项目栏，可新建／编辑（标题、说明、标签）／归档；选中项目后文献库只列该项目成员，并与搜索、排序、分页组合（`resource_list` 新增可选 `project` 过滤；未知项目显式报错而不是静默返回整库）。论文工具栏新增「项目 N」按钮，勾选即加入、取消勾选即移出，并可直接「新建项目并加入」。
- **画板关联项目**：画板既有的 `links.projects`（多对多，上限 20）现在有了 UI：画板工具栏的「项目」选择器 + 「关联项目／解除」。面板构建早于目录首次报告能力，因此项目控件改为在 `setProjects` 时**显式显示**，而不是只在绑定时决定隐藏。
- **修复「按钮点了没反应」（同一处竞态的第三处）**：`openPaper` 在等待目录返回期间会清空 `state.active`，而界面控件按渲染那一刻的 `state.active` 决定可用与动作。于是打开文献的同一瞬间按下工具栏「项目」、或画板列表里的「关联本篇／解除」，都会被守卫静默忽略（看起来像坏按钮）；实测中画板列表那一处甚至不发任何请求。现在这些控件都回退到视图已经拿到的文献 id（`state.openedId`），确实没有打开文献时才提示；「＋ 画板」「这张论文的画板」与两个角标同样处理。真实 Chromium 的 25 项画板回执因此在改动后重新跑通。
- 验证：**484 JavaScript / 220 Python 测试**，新增 [9 项阅读项目 Chromium 回执](docs/validation/project-ui.json)（真实浏览器：项目创建与作用域列表、一篇文献属于多个项目、勾选加入／移出、新建并加入、改名、归档不动文献、画板关联项目、加载中点击按钮可用、零页面错误与零外部请求）。

### 修复

- **换行拼接**：取文此前在每个词之间插入空格，跨行选择会多出一个空格（中文 PDF 一行常被抽取成一个“词”，每处换行都会凭空多一个空格）。现在同一行内的拉丁词保留空格，**换行处不加分隔符**（`measure-`+`ment` 仍是 `measure-ment`），中日韩字符相邻一律不加空格。
- **选文精度**：隐形文字层字形宽度与 PDF 词框不一致，导致拖选命中相邻词（“后面几个也被选了”）、按词框裁剪又丢掉浏览器已高亮的文字（“有些文字被跳过去了”）。现在每个词按 `scaleX` 精确贴合自己的词框，词间与行尾补上空格命中区，松开在词间/行尾时选区停在前一个词而不再折叠；取文改为按选区切片，绝不丢弃已选中的文字，预览改为换行可滚动以完整显示多行选文。
- **AI 反馈写回**：一次为多条批注请求反馈时，此前会把整段回答写成一条便笺并显示在**每一条**批注下（完全重复）。现在模型按批注逐条回复，每条答案只写回它自己的批注（PDF 原生 `/IRT` 关联），未回答的批注会被标出而不是拿别人的答案填充；若模型仍返回合并答案，则只保存一条并提示，不再复制。界面不再把一条合并回答重复渲染到多条批注。
- **精确选文**：连续阅读此前把拖选吸附到整词框，从词中开始选择会得到整个词（紧排版面下像“从行首开始”）。现在按浏览器选区矩形逐词裁剪并取词内真实选中文字，保存的批注与引用就是实际拖选的那一段；跨行覆盖不会误剪，退化布局数据仍回退到整词，避免选中词被静默丢弃。库级「研究难点」入口同时从书架按钮行移到目录控制行，避免在窄宽度下把搜索框挤成 0 宽。

### 文献画板

- **自由画布 + 吸附成树**：文献库 web 界面新增「画板」视图。SVG 自由画布支持平移缩放、文本/便签/矩形/椭圆/菱形节点、拖拽移动与改尺寸、拖手柄连线、多选、撤销重做、删除与复制；「整理成树」按连线做确定性整齐树布局（父节点居中于首末子节点之间，列宽按该层最宽节点计算，二次整理不漂移），无连线节点成为下方独立根。真实 Fullscreen API 提供大画布。
- **文献即节点**：把文献库中的论文拖到画布上即成为文献节点（绑定 `paper.id`，写入当时题名/年份/引用键的快照，缺失年份不臆造），双击节点回到该论文阅读器；也可用键盘可达的文献选择器批量加入。
- **从勾选文献生成思维导图**：选择器勾选多篇并填写主题，即生成一张新画板（主题根节点 + 每篇一个文献节点 + 关系连线），并已按树布局排好；原画板不受影响。
- **主机持久化与冲突恢复**：画板是私有状态记录（`board:<id>`，256 KiB 上限、修订号校验、原子替换，删除只置墓碑）。保存去抖；关闭画板、切换画板或离开页面会先落盘（离开时 keepalive），删除取消待写以免复活。跨窗口冲突显示横幅，可载入已保存版本或另存为新画板，两侧都不丢。
- **画板进对话（引用 chip）**：「放入对话」先冻结一张不可变快照（内容寻址；编辑或删除画板都不会改写它），再把 `[[paper-library-board:v1:…]]` chip 放进 DSH 主输入框；发送时宿主在 `agent/pre-step` 展开为 `〔引用画板 …〕` 标记 + 独立来源消息（`paperLibraryBoard`，含 body hash），预算与批注引用共享（最多 4 组 / 24,000 字符）。格式损坏、快照缺失或身份不一致会让该回合失败，而不是改发别的内容。画板快照不绑定某一篇论文对话。
- **图谱节点进画板**：在「知识图谱」里选中一个节点后点「加入画板」，即可把它加入当前画板（文献类型节点保留论文绑定，其余按节点名称成为概念节点，不臆造元数据）。画板与图谱共用同一栏，无法同时可见，因此这是一条显式动作而不是拖拽。
- **画板与库解耦 + 多对多关联**：画板记录新增 `links:{papers:[…],projects:[…]}`（多对多、纯关联，不复制内容；上限 50 篇论文 / 20 个项目）。文献库左侧新增「画板」列表，可打开、对当前论文一键关联/解除；论文工具栏新增「＋ 画板」（新建并关联）与「这张论文的画板 N」。源文件 `board.json` 也携带 `papers`/`projects`，因此一个文件就能表达"它属于谁"。
- **纯画板专注模式**：新增「专注 ⤢」隐藏顶栏、文献库、阅读与批注，只留画布（Esc 退出），不依赖浏览器全屏权限；独立站同时隐藏站点页眉页脚。
- **连线加深**：新增点-点「连线」工具；选中连线可切换箭头／直线／折线、单向／无／双向箭头与虚线；拖动线段插入**拐点**、拖动拐点调整、Alt 点击或双击删除。折线路径与命中判定共用同一份正交几何，刚画好的线自动成为选中项并把线型记为后续默认。
- **自动排版（确定性）**：**分层树**（保留读者的上下顺序，支持 lr／tb／rl／bt 四方向与间距）、**放射思维导图**、**分层图 DAG**（最长路径分层 + 重心排序）。三种模式都把局部坐标锚定在结构上并归一化，因此重复应用不漂移；「钉住选中」的节点永不参与排版，用于特殊位置。
- **可读源文件与样式辅助文件**：内容文件 `board.json`（短标识、稳定键序、无像素坐标）与 `board.style.json`（配色／尺寸／字号／按关系连线样式／排版参数／固定坐标）可生成、编辑、校验、应用、下载与导入；独立站支持 `?src=boards/example.json` 直接渲染仓库中的源文件（重复访问复用本地副本，不重复导入）。
- **AI 读写画板**：新增 `library_board` 工具可列、读、建、改、删画板；模型新增/修改的节点与连线标记为 `origin:'llm'` 待评审，未改动内容保留读者署名，只有读者能「接受 AI 改动」；面板对 AI 提议显示虚线边框。
- **DSH 侧栏的独立入口**：同一个插件现在注册**两个**右栏标签类型 —— 「文献库」与「画板」。「开始页面」会列出两张入口卡片（画板附带一行说明），选画板即开一个自己的标签页，可与文献库标签并排；该标签加载同一页面的 `?view=board` 视图，直接以**纯画布**打开（不显示库、阅读与批注，Esc 仍可退出专注），因此画板在 DSH 里是与库平级、又互不干扰的入口。画布代码仍是同一份 `web/board.js`，没有第二份拷贝。
- **画板工具栏的收纳**：工具栏原本是两行自由换行的控件（约 35 个），在侧栏宽度下会折成约 11 行、吃掉四成高度。现在拆成「工具行 + 快捷行 + 更多面板」：工具行与快捷行各自单行横向可滚动，次要控件（画板管理、选中与样式、关联、自动排版、源文件与视图）收进「更多 ⋯」面板，面板**覆盖**在画布上而不是把画布挤走（打开/收起不产生跳动）。宽屏下同一份 markup 用 `display:contents` 摊平，所有控件照旧内联显示（工具栏 133px，原来 180px），窄屏下工具栏只有 121px、画布拿到其余全部高度（原来画布只剩 280px）。
- **窄侧栏里画板独占整栏**：≤640px 时应用本来会切成单栏，从库里打开画板会把画板堆到文献列表下面、同时隐藏阅读与批注栏（看起来像"把批注栏遮挡了"，画板还只露出半截）。现在只要画板打开，窄栏就隐藏文献库并让画布占满整栏，点「返回文献库」或 Esc 退出即可。
- **画板入口不再跳两下**：`?view=board` 以前在 `initialize()` 末尾才切到画板，因此会先画出文献库再跳走。现在入口在模块顶层就判定（首帧前隐藏其余区域），并在 `loadStatus()` 之后**直接**打开画板——画板入口不再读取文献列表、不恢复阅读位置，实测启动全程文献库从未出现。
- **独立画板站（GitHub Pages）**：同一份 `web/board.js` 另有一个无需 DSH 的静态宿主（`site/`），由 `scripts/build-site.mjs` 组装：画板 markup 从插件页面**抽取**而不是复制，两端不会漂移；`site/standalone.js` 实现同一套动作契约，落在 `localStorage`（上限 40 张画板 / 4 MiB，界面报告用量），并支持 JSON 全量导出/导入（同标识另存为新画板，绝不覆盖）与 PNG 导出（按模型绘制，不依赖页面样式）。独立模式下文献库与对话引用控件隐藏而不假装可用。`.github/workflows/pages.yml` 在 main 上自动构建并部署（Pages 源设为 GitHub Actions）。线上地址 <https://mappedinfo.github.io/dsh-paper-library/> 已用真实浏览器复核（6 项检查：资源投递、绘制与保存、刷新恢复、整理成树、PNG 导出、零第三方请求），回执见 `docs/validation/board-pages-live.json`，可用 `node scripts/verify-pages.mjs` 重跑。
- 验证：**495 JavaScript / 220 Python 测试**（含阅读项目；工具共 31 个），[30 项插件内 Chromium 回执](docs/validation/board-browser.json)、[14 项独立站 Chromium 回执](docs/validation/board-standalone.json)、[7 项原生 DSH 回执](docs/validation/board-harness.json) 与 [线上回执](docs/validation/board-pages-live.json)。设计记录见 [docs/whiteboard-design.md](docs/whiteboard-design.md) 与 [docs/board-pages.md](docs/board-pages.md)。

### 研究难点挖掘（P1–P4）

- **P1 候选扫描（无模型）**：显式选择 1–50 篇，按小节边界做触发词/句式扫描，输出带真实页码与命中规则（`en-limitation`/`zh-open` 等 10 条）的候选段落；全程不发网络、不调用模型。
- **P2 单篇受限抽取（模型）**：把候选冻结为不可变来源，经隔离 DSH 子代理产出难点记录（`gap`/`question` + `source_status` + 逐字证据），保存为待核对草稿；引用校验失败不落盘，重复请求不重放。
- **P3 跨篇主题聚合（确定性优先）**：按归一化标签聚合成语料级主题草稿，给出覆盖篇数、年份分布、来源状态计数与代表引用；相似标签只产出待审合并建议，主题接受/否决/合并均需用户显式复核。可选模型合并建议有界且同样待审。
- **P4 复核、对照与评审包**：结构检查按稳定代码报告缺证据/单篇/仅推断/待复核/已合并/已修订；可与自有清单（粘贴文本或本地 .md/.txt/.json/.csv/.bib，记录来源与日期）做确定性词面覆盖对照并列出缺口；评审包写出 `exports/challenges-review-packet.md` 与 `.json`，含发现、主题、对照与复核动作载荷。κ 一类一致性结论留给人工。
- **「研究难点」面板与导出**：库级面板显示 P1 回执、P2 状态、P3 主题与 P4 复核入口；导出 `exports/challenges.csv`、`challenges.md`、`challenges.bib`（默认只含已接受主题，缺失元数据字段省略）。

## v0.1.0 — 2026-09-16

首个公开发布：独立的 DeepSeek Harness 资料库插件（不依赖 Zotero 运行时）。

### 文献库与阅读

- 拖入 PDF、粘贴 DOI/arXiv/公开链接自动下载、解析、命名并保存管理副本；支持 CSL JSON、Zotero/Better BibTeX JSON、RIS、BibTeX 导入与去重。
- SQLite + FTS5 磁盘目录：按标题、作者、年份、DOI、引用键、标签、摘要检索；表格排序、分页、回收站与恢复。
- 连续 PDF 阅读：最多常驻三页图像与文字层，页码跳转、全屏阅读；**阅读区与批注栏之间的分隔条可无级调整宽度（160–720 px，方向键可微调）**，**PDF 支持全宽自适应与 25–400% 任意缩放**（放大后横向滚动，渲染密度随缩放提高）；宽度与缩放保存在主机并在刷新后恢复。
- 批注写成标准 PDF 对象（`/Highlight`、`/Underline`、`/StrikeOut`、`/Text`），PDF 是权威数据源；写入前备份、校验后原子替换。
- **文中批注与批注栏双向联动**：点击标记定位并高亮条目，点击条目滚动到文中并闪示；拖选文字优先，不干扰批注流程。

### 对话、知识与自动化

- 每篇论文复用一个 DSH 原生会话；批注以不可变快照作为引用材料（默认 24,000 字符预算），AI 回复可自动写回 PDF 源批注下并保留会话/消息溯源。
- 后台自动整理：有界并行（`analysisConcurrency`，默认 2），每批最多 8 页 / 24,000 字符，逐批落盘；完成后生成结构化**精读笔记草稿**（待核对）。
- 实时伴学（可选，默认关闭）：保存带评论的批注后按连续阅读方式回应，回复写回 PDF；单任务串行、1.8 秒合并、不自动重放不确定结果。
- 数据集与知识工作流：独立数据集/版本/关联、受界文件预览（100 行 × 50 列 × 512 KiB）、可审阅的知识图谱草稿与只读结构检查（`knowledge_draft_lint`）。
- 「构建引用库」：在文献库 `exports/` 原子写入 `references.bib` 与身份审计；缺 DOI 条目区分"有链接可补全/只能手工"；可选逐字段 DOI 核验（题名/年份/期刊/第一作者，只比较不回写）。
- 可选回环 `translation-server` 供应层：主路径取不到元数据时经 Zotero translators 重试，仍须通过精确 DOI/题名门禁；该服务不打包、不启动，只接收标识符与公开链接。

### 边界与不宣称

- 无全库扫描、无后台 OCR、无向量检索；扫描件与图像不计入结论。
- AI 生成内容始终标记待审阅；不编造作者、日期或 DOI。
- 网页抓取、翻译与整理使用模型额度；隐私文档默认不外发。
- 容量按约 2,000 条记录 / 1,000 个 PDF 设计验证；未验证 WPS 往返、真实大库容量与提供商输出质量。

### 许可

- 本项目原创代码为 [MIT](LICENSE)。默认 PDF 引擎 PyMuPDF 为 AGPL/商业双许可，CSL 处理使用 citeproc-js 的 AGPL 选项，内置 CSL 资产为 CC BY-SA 3.0，可选的 Zotero translation-server 为 AGPL-3.0（由部署方单独运行）。完整安装并非仅受 MIT 约束，详见 [THIRD_PARTY.md](THIRD_PARTY.md)。

### 验证

- 405 项 JavaScript 与 193 项 Python 测试，加上真实 Chromium 流程与原生 DSH 集成回执；全部使用合成文档，无真实提供商请求。范围与复现方式见 [docs/validation.md](docs/validation.md)。
