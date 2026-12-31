> **非官方项目，由社区成员独立开发和维护。**

项目地址 [Mappedinfo/dsh-paper-library](https://github.com/Mappedinfo/dsh-paper-library) · [快速安装](https://github.com/Mappedinfo/dsh-paper-library#快速安装) · [npm 包](https://www.npmjs.com/package/@mappedinfo/dsh-paper-library) · [完整文档站](https://mappedinfo.github.io/dsh-paper-library/docs/) · [v0.7.3 Release](https://github.com/Mappedinfo/dsh-paper-library/releases/tag/v0.7.3) · [独立画板](https://mappedinfo.github.io/dsh-paper-library/)

**Paper Library 是 DeepSeek Harness 里的本地文献与研究工作台。** 它把文献收集、PDF 阅读与批注、论文专属 DSH 对话、图表与结构阅读、语言学习与词典、知识整理、文献画板、LaTeX 写作和 Slides 放在同一个插件里。

日常使用可以从一篇 PDF 开始。把论文导入文献库，阅读时留下批注，把需要追问的段落带进这篇论文的 DSH 对话；读过的文献按项目组织，把概念和证据放到图谱或画板，最后在 LaTeX 工作台里继续写作。论文、数据集、引用和阅读记录都可以在这个过程中反复使用。

插件独立于 Zotero 运行，也支持导入 Zotero 导出的资料；复用 DSH 的模型服务、原生会话、快捷键、右键菜单、命令面板和 Web 认证，无需修改 Harness 源码。

### 近期亮点（npm `0.7.3` 已发布，2026-12）

当前 **npm 正式版 `0.7.3`** 已包含下列最新工作区与功能更新，可直接通过 npm 安装或升级：

- **论文专属对话工作区**：「对话」直接停靠在右侧栏页签里（与批注并列，PDF 不被悬浮窗遮挡），也可一键切到可拖拽缩放的悬浮小窗或底部上下文 Dock。对话内分区清晰：模型与同步状态、「模式与提示」说明卡、提问材料与 24k 预算条、固定在底部的输入框；新增**自动建议模块**——根据已选批注材料、论文主题与最新回复本地生成 3 条建议卡，支持「换一批」，点击只填草稿绝不盲发、零额外模型调用。支持一键带冻结引用去 **DSH 原生主对话**继续使用宿主原生工具、审批与模型选择。
- **默认收起、可拖拽的侧栏页签**：右侧栏页签默认只展示一行 3 个常用页签（资料库 / 批注 / 对话），不再一进来摊开一整块九宫格；支持**拖拽排序**、手动指定紧凑默认三格、展开时切换 3 列 / 4 列，并可开启**按使用频率自动布局**。
- **重新分组的批注卡与阅读三态**：批注卡按头部信息、同色原文块、独立备注块和分组操作胶囊组织，「问 DSH」独立为主按钮；支持**阅读指针 / 锁定标注（Keep-active）/ AI 翻译镜头**三态——镜头态划词只做翻译与解释、不污染批注层；缩放百分比与「适宽」按钮不再撞名，工具栏按缩放显示、锁定与 AI 镜头、定位分组排列。
- **PDF 与 LaTeX 预览提速**：主阅读器解耦加载窗口与常驻 DOM（单页常驻上限提升并配前端位图缓存）、服务端有界 LRU 页缓存、批量缩略图一次进程渲染一批（切组回看零重拉）；LaTeX 预览改为视口感知窗口（竖屏一屏多页全部挂载，不再固定三页），邻页合批渲染并配 48 页压缩图像缓存，回看零重复渲染。
- **LaTeX 编译诊断与恢复**：区分进程状态、错误问题与 PDF 产物三通道状态，编译失败保留上次好 PDF 或显示部分构建胶囊；Logs 以覆盖层呈现（三级筛选、F8 / Shift+F8 跳问题、级联错误折叠）、缺字体 / 引擎错配 / 缓存损坏给结构化恢复卡（一键切 XeLaTeX、库级 `fonts/` 指引、清缓存、遇错即停），自动编译连续失败熔断与 SyncTeX 过期提醒、专注模式 `Ctrl+Shift+M`。
- **融入 DSH 原生交互与双语界面**：快捷键注册进 DSH 原生快捷键目录（`Mod+/` 可查阅改绑），`@` 支持论文/批注/画板引用 chip 与历史消息可点胶囊、`/papers` `/citepaper` 命令面板、原生右键菜单、带「撤销」的轻提示 Toast、原生 PDF 预览一键「用 Paper Library 打开并批注」。新增 `ui_language` 设置支持界面**中文 / English / 跟随宿主**切换。
- **百科词条 AI 补充与类型感知入库**：百科词条支持「AI 补充与完善」（联网检索或模型知识两种来源，补充单独标注来源、不覆盖人工原文）；导入支持网页快照、报告、DataCite 数据集与 OpenReview 类型自动路由；远端题录与下载 PDF 标题不匹配时不再强行错配关联，保留原 DOI 与 URL 待核对；另有跨平台兼容的整库备份/恢复 CLI 与 Chrome 剪藏扩展。

### 可下载的使用说明与 Slides 示例

把 [8 页 PDF 手册](https://github.com/Mappedinfo/dsh-paper-library/blob/main/docs/demo/guide.pdf)导入文献库阅读批注；把 [PlainDeck ZIP](https://github.com/Mappedinfo/dsh-paper-library/raw/refs/heads/main/docs/demo/slides.zip)导入 Slides，修改内容再导出。另提供 [10 页动态可编辑 PPTX](https://github.com/Mappedinfo/dsh-paper-library/raw/refs/heads/main/docs/demo/slides.pptx)、[静态 PDF](https://github.com/Mappedinfo/dsh-paper-library/blob/main/docs/demo/slides.pdf) 和[带批注的手册副本](https://github.com/Mappedinfo/dsh-paper-library/blob/main/docs/demo/guide-annotated.pdf)。说明本身就是演示材料，不含私人资料。[主稿与复现方法](https://github.com/Mappedinfo/dsh-paper-library/blob/main/docs/demo/README.md)

Slides 集成 PlainDeck，支持主题、原生表格、制作指导、放映以及 PPTX／HTML／ZIP 导出。DSH 原生工具可查找并导出已保存项目。PPTX 保留可编辑对象、入场动画与镜头缩放；独立合成稿已由用户在 PowerPoint 放映确认，WPS 尚未验收。ZIP 可以重新导入，PPTX 导入目前不支持。

界面配色默认跟随 DSH 宿主，并引入 Overleaf / Office 风格的灰白工具铬面与纸面层次，避免浅色下层级糊成一片；设置中也保留墨绿铜金、深海蓝灰、石墨中性、樱粉柔光、杏橙暖光等配色可选。PDF 可单独开启深色显示、去白边适应宽度与仿生阅读，显示切换不改原文件。

![墨绿铜金主题](https://raw.githubusercontent.com/Mappedinfo/dsh-paper-library/main/docs/demo/theme-jade.png)

![深海蓝灰主题](https://raw.githubusercontent.com/Mappedinfo/dsh-paper-library/main/docs/demo/theme-navy.png)

### 文献收集、管理与引用

把 PDF 拖进窗口，或粘贴公开论文链接、DOI、arXiv 地址，就能开始整理文献。支持多 PDF 顺序导入、后台「先保存、立即提醒、后台解析」队列与占位卡，以及 JSON、RIS、BibTeX 等元数据导入；已有 Zotero 导出资料也可以带进来。通过配套 Chrome 剪藏扩展可直接保存网页剪藏与 PDF（arXiv 网页自动附带 PDF），或把公开网页、报告、数据集链接按类型入库。

文献库可以按标题、作者、年份、DOI、引用键、标签和摘要检索，支持命名列预设、行内展开摘要/附件/详情、批量操作与行内撤销，以及非模态统一检查器（题录、组织归属、附件数据、关联出处与三套标签分组、CSL 实时引用预览）。阅读项目用于管理不同主题，一篇论文可以属于多个项目。已有 PDF 目录也可以通过可选的外部文献源接入（Windows 无符号链接权限时自动降级为库内只读副本），首次批注时才生成管理副本，不改外部原文件。

引用方面支持 APA 7（走 CSL）富文本与纯文本、BibLaTeX 导出，也能生成 `references.bib`，检查引用键和 DOI 冲突。缺失的作者、日期等信息保留为待核对项，绝不臆造；补全公开元数据走显式确认，DOI 导入与 PDF 题名不一致时保留原题录并提示核对。提供整库一致性备份与跨路径恢复 CLI，方便迁移资料库。

![当前文献库，使用阅读、思考与写作三篇合成练习](https://raw.githubusercontent.com/Mappedinfo/dsh-paper-library/main/docs/images/learning-library.jpg)

### PDF 阅读、批注与论文对话

阅读器支持单页/双页连续滚动、缩放与百分比输入、适宽/整页适应、去白边适应窄栏、全屏和可调整宽度/左右互换的侧栏。高亮、下划线、删除线、便笺、矩形框、自由笔画与评论写入管理副本 PDF；文中批注与侧栏条目可以互相定位，点击高亮不会强行打断当前侧栏页签。批注随 PDF 导出，写入前先备份并原子替换，导入的原文件保持不变。PDF 页与侧边缩略图带多级缓存，翻页与回看更顺畅。

每篇论文有自己的 **DSH 原生会话与论文专属对话工作区**。可以对一条选文直接提问，也可先写备注，或批量选择几条批注一次提问；提问材料以 chips 展示并配 24k 字符预算进度条，超出预算由后端明确拒绝而不静默截断。在右侧栏对话里发送时冻结当次材料快照（便于复现），AI 回复可一键保存为对应 PDF 批注并标为 AI 内容；点「主对话 ↗」或「放入主输入框 ↗」即可把当前对话或带冻结引用的草稿交给 DSH 主页面继续使用。

可选的 **实时伴学** 可按批注事件排队回应（开关统一由宿主设置管理）；侧栏备注自动保存本身不触发模型。选区支持快捷高亮、加备注、加入当前画板，以及翻译、美化或先美化再翻译；翻译结果可 Pin、拼接、一键加入生词本（保留原句与页码出处）或写入批注备注。

![在阅读练习中高亮、划线，并记录自己的复述和问题](https://raw.githubusercontent.com/Mappedinfo/dsh-paper-library/main/docs/images/learning-annotations.jpg)

### 按结构读论文：公式、图片、表格与算法

侧栏直接浏览公式、图片、表格和算法，点击回到原页。支持旋转表格转正预览、流程图候选裁剪，以及从明确循环／分支伪代码构建流程图。提取依赖版面与文本规则，不依赖 LLM；复杂表格、扫描页及未识别结构仍需核对原页。全文检索与页内查找互不抢占快捷键。

### 从阅读记录到知识、证据与数据集

有文字层的 PDF 可以交给 DSH 分批阅读全文，生成带出处的知识图谱、精读笔记和评审草稿。读者可以查看原文与已知页码，核对主张、方法、数据和证据之间的关系，再选择材料加入论文对话。AI 产出始终是待核对内容。

知识图谱默认聚焦当前论文 1 跳关系、库外引用节点可显隐，单击节点在侧栏看详情而不强跳 PDF，支持图 / 表切换与确定性布局。针对明确选中的文献，也提供研究难点候选提取、跨篇主题复核与导出。

数据集有独立条目、版本、文件登记和引用信息，可与论文建立提及、使用、发布等关系并附上证据。本地 CSV、TSV、JSONL 提供有界样本预览，适合先核对字段和内容，再决定如何使用数据。

### 用文献画板组织多篇论文

画板支持文本、便签、形状、连线、撤销重做与自动排版。可以把文献作为节点加入，同一张画板关联多篇论文或多个阅读项目，双击文献节点回到阅读器。

画板底部情境 dock 可自定义固定常用工具；`Delete` 只把卡片移出当前画板并给撤销机会（绝不删库里的论文或笔记）；支持文档 ↔ 画板 4 档联动方向、画板内搜索飞相机与低缩放语义视图。画板可以导入导出 Mermaid 子集和 draw.io 文件，也有可读的 JSON 源文件。把画板放进 DSH 对话时，会固定当时的内容供模型引用；AI 新增或修改的节点标为提议，由读者审阅接受。

下图只展示通用学习方法：阅读一段材料、想清楚、写下来，再带着问题返回阅读。前三步各关联一篇合成练习文档。

![阅读、思考、写作与返回阅读的学习循环画板](https://raw.githubusercontent.com/Mappedinfo/dsh-paper-library/main/docs/images/learning-board.jpg)

同一套画布也提供[独立网页版本](https://mappedinfo.github.io/dsh-paper-library/)，可以先体验画图和排版。独立版不连接文献库或 DSH 模型，长期保留内容请导出 JSON。

### 在 LaTeX 工作台继续写作

工作台把源码、编译与 PDF 预览放在一起，支持登记已有论文项目、跨路径迁移（保留自审位置与源码历史）、检查 Windows 跨平台文件名映射与复制、创建新项目、自动保存与修订保护。布局支持代码 / PDF / 并排三态与专注模式，窄栏自动单表面切换，宽栏可展开为全宽画布。

- **顶部导航与预览**：左侧文件树与章节大纲合一（源码没有 `\section` 时提供加粗标题辅助导航），媒体分组预览；右侧固定 `PDF | DSH 协作 | 版本` 三页签——全宽与嵌入态都有一致的 AI 提案红绿 diff 审阅与「接受并写入」、历史版本 PDF 只读预览与版本对比。支持双页、缩放、深色 PDF 以及直接在预览 PDF 上做文字与区域批注、经核验的 SyncTeX 正反向定位。
- **编译器与编译选项**：编译器下拉可选 XeLaTeX / pdfLaTeX / LuaLaTeX（尊重 `% !TEX program` 魔术注释与上次选择），`编译 ▾` 下拉集中放自动编译、遇错即停、跳过图片草稿与清缓存重编；提供退出专注、正反向跳转与全宽展开按钮。
- **字体与临时目录兼容**：资料库 `fonts/` 自动递归前置到 `OPENTYPEFONTS`（保留 TeX 默认字体路径），已收录官方归档 Fandol 字体用于兼容旧模板的 `fontset=fandol`；系统临时目录或 `TEXMFVAR` 写入受完整性策略限制时自动回退到资料库专用临时目录。

编译需要本机安装 `latexmk` 和相应 TeX 引擎。

![当前 LaTeX 工作台，展示合成稿件源码与实际编译的 PDF 预览](https://raw.githubusercontent.com/Mappedinfo/dsh-paper-library/main/docs/images/project-latex.jpg)

### 用笔把想法留在原文旁

在这些阅读与批注功能之上，插件还支持 **关联手写**。先高亮一句话，再点侧栏这条批注的「手写」，直接在原 PDF 上写字、圈图和画箭头；顶部也保留自由手写。笔迹与批注一起保存，保留它们在页面上的位置关系。

关联手写时，停笔约 1.5 秒后自动暂存；点「完成手写」立即回到之前的标注工具，保存继续在后台进行。状态和操作合并在固定的一行中，落笔或自动保存不会再把页面往下推。

![在当前 PDF 阅读器中，高亮后直接圈画并写下问题](https://raw.githubusercontent.com/Mappedinfo/dsh-paper-library/main/docs/images/handwriting-inline.jpg)

<details>
<summary>查看手写预览、跳回原页与转文字</summary>

批注卡片显示原笔迹预览。点摘录回到原文，点预览回到手写位置，目标短暂描亮；看完可以返回刚才的阅读位置。页面笔迹保存为标准 PDF Ink，并保留与高亮的关联。

![批注卡片中的原文与已保存手写预览](https://raw.githubusercontent.com/Mappedinfo/dsh-paper-library/main/docs/images/handwriting-preview.jpg)

![点击笔迹预览后定位原页上的手写区域](https://raw.githubusercontent.com/Mappedinfo/dsh-paper-library/main/docs/images/handwriting-locate.jpg)

接入 DSH 视觉模型后，可以在结束手写后自动转文字并校对，原笔迹继续保留。识别会把笔迹图片发送给当前配置的 DSH 视觉模型。

手写按 Apple Pencil 随航阅读场景开发，目前以 Chrome 验证。笔与手指能否分开识别取决于系统和浏览器事件；物理 Pencil／随航、Safari 和 Electron 仍需设备验证，当前没有压感、双击或挤压切换工具。详见[完整使用指南](https://mappedinfo.github.io/dsh-paper-library/docs/guide.html)。

</details>

### 安装、存储与适用范围

**推荐直接安装 npm 正式版 `0.7.3`**（源码安装同样支持，最新改动与发布记录见 [GitHub Releases](https://github.com/Mappedinfo/dsh-paper-library/releases) 与 [CHANGELOG](https://github.com/Mappedinfo/dsh-paper-library/blob/main/CHANGELOG.md)）：

- **DSH 界面安装**：在 DSH 里打开「插件」→「添加插件」→「安装第三方插件」，输入 `@mappedinfo/dsh-paper-library` 并确认，按提示启用或重启 DSH，然后打开右侧「文献库 / Paper Library」。
- **命令行安装**：确保 `dsh` 与 `pnpm` 在 `PATH` 中，运行 `dsh plugin --profile web add @mappedinfo/dsh-paper-library`（自定义 profile 请替换名称），再重启 `dsh web`。

首次解析依赖时插件会按需准备 Python 环境，请准备 `uv` 或 Python 3.11 及以上版本；LaTeX 编译另需本机 TeX 发行版的 `latexmk` 与所选引擎。完整步骤见[快速安装文档](https://mappedinfo.github.io/dsh-paper-library/docs/quick-install.html)与[快速上手](https://mappedinfo.github.io/dsh-paper-library/docs/quick-start.html)。

资料和状态保存在运行 DSH 的本机资料库目录；PDF 批注写标准 PDF 对象、先备份后原子替换，导入原件不被修改。使用模型功能时，相应原文、批注或稿件会提交给已配置的 DSH 模型服务（独立后端只读取调用者显式指定的模型配置，不扫描私人密钥）。PDF 处理按需启动 Python worker，阅读只渲染视口与邻页，没有常驻向量模型，不会在后台自动全库解析 PDF；结构扫描等后台任务有资源预算与进度保留，扫描页尚无全文 OCR。元数据错误保持可见，AI 产出与人工/来源批注明确区分。验证范围见[验证记录](https://github.com/Mappedinfo/dsh-paper-library/blob/main/docs/validation.md)。

本文截图使用合成文献、图示与稿件。当前公开演示仅采用通用阅读、思考与写作方法；手写截图使用程序输入的演示笔画，截图不代表真实模型输出质量或物理 Pencil 测试。部分界面布局与功能已迭代，最新界面以安装版为准。[截图来源与复现](https://github.com/Mappedinfo/dsh-paper-library/blob/main/docs/community/README.md)

原创代码采用 **MIT**；默认 PyMuPDF/MuPDF 与 citeproc-js 采用其 AGPL 许可选项（PyMuPDF 另有 Artifex 商业许可、citeproc-js 另有 CPAL 选项），CSL 样式与语言资源保留 CC BY-SA 3.0，详见[第三方许可](https://github.com/Mappedinfo/dsh-paper-library/blob/main/THIRD_PARTY.md)。

欢迎把 Paper Library 用到日常收集、阅读、整理和写作中，也欢迎在本帖或 [GitHub Issues](https://github.com/Mappedinfo/dsh-paper-library/issues) 反馈哪个环节还不顺手。
