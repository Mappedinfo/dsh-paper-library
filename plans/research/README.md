# UI 与交互对标调研原始报告归档（2026-12-29）

本目录完整保留 Paper Library 启动交互与 UI 大改版前的四路并行调研报告全文，以及一份从 DSH 宿主源码逐行核实接口签名的实施勘误报告。供后续批次实施、复核取舍理由时随时查阅，不作为逐轮聊天记录使用。

| 文件 | 内容 | 主要用途 |
|---|---|---|
| `01-commercial-reference-managers.md` | Zotero 7、Ethereal Style / Better Notes / Attanger / Actions & Tags / Translate / Awesome GPT、ReadCube Papers、Paperpile、Mendeley / EndNote / Citavi、SciSpace / Scholarcy、MarginNote 4 / LiquidText / PDF Expert 的布局、检查器、阅读状态机、AI 分层与非模态合并方案 | 库视图、属性检查器、阅读批注与 AI 三层交互对标 |
| `02-latex-canvas-keyboard-ux.md` | Overleaf 2026 新版编辑器（布局模式、编译流程、失败退出码与部分 PDF、日志解析三级严重度、SyncTeX、Review/History/Git/Visual）、VS Code 工作台、Sioyek（Overview/SmartJump/Portal/书签历史）、Zathura/MuPDF/Okular、Obsidian/Logseq/AFFiNE/Heptabase/Muse、Notion/Linear 与统一键鼠语法 | LaTeX 工作台三通道编译状态机、画板/图谱交互、快捷键语法 |
| `03-dsh-native-and-plugins.md` | DSH 右侧栏宿主几何（38px 标签条、无面板标题栏、76px 接缝）、`tab.navigation.params` 刷新丢失、`keepMounted`、guide 契约、公开服务清单与社区插件样本（`Vncntvx/dsh-zotero`、`peijiping/dsh-plugin-zotero`、`literaf/dsh-ai4scholar`、`dsh-cite`、`dsh-reading-inbox`、`dsh-paste-dock`、`dsh-spotlight` 反例等） | DSH 原生集成路线、与社区插件对齐的容器分层 |
| `04-repo-audit-and-quantitative.md` | 本仓库源码静态审计与操作链路追踪：59 个 JS / 23,273 行、24 个 CSS / 6,269 行、每个 iframe 加载 61 script + 22 CSS、6 类侧栏 tab、9–10 侧栏页签、26 个 `<dialog>`、79 处 `<details>`、12 个 AI 控件、4 处伴学开关、5 套图谱、3 套标签、6 套状态持久化前缀、键盘劫持与按钮隐藏链路 | 收敛改造的基线数字与回归核对 |
| `05-host-api-verified-signatures.md` | **源码实读核实的宿主 API 精确签名**（shortcuts、commandUi、inputTriggers、userText、SessionInput、contextMenus、sidebarRight、ui-primitives external 解析） | **实施 `src/client` 时唯一可信的签名依据** |

## 阅读顺序与勘误提示

1. 先看仓库根目录 `plans/README.md`（总体目标、用户确认的默认架构取舍、功能保留映射与分批计划）。
2. 再看对应批次计划文件（`batch-1-*.md` 到 `batch-4-*.md`）。
3. 需要查某个对标产品的官方文档链接或原始论证时，查本目录 `01`–`04`。
4. **重要勘误**：`01`–`04` 调研报告中对个别 DSH 服务签名的转述（如 `shortcuts` 的 `label` 写成字符串、`commandUi` 的 `aliases`/`hint`、`inputTriggers.register` / 候选 `id` / 数据 `badge` / `onPick` 双参数 / `refreshAfter` 数值字段、`SessionInput.requestDraftInitialization`、`input.occurrences`、`contextMenus.notify` 缺少 `failureLabel`、自行 import `useContextMenu` 等）**均已在 `05` 中根据宿主源码纠正**。早期报告描述的交互理念依然成立，但写代码时必须使用 `05` 中的真实字段与类型。

## 硬数据与外部事实的边界说明

- 本仓库的行数、弹窗数、`<details>` 数、脚本加载数来自源码静态统计；文件:行号引用以 2026-12-29 提交 `3d13508` 为基线（后续改动后行号可能漂移）。
- 外部商业软件的栏宽比例（如 38–42%）属于设计建议区间；官方文档未给出像素级断点处已在 `02` 中明确标注「未公开/为设计建议」。
- Overleaf 日志分级、编译失败后保留输出文件、Recompile 下拉结构等结论有官方 SCSS / TypeScript 源码链接支撑（见 `02` §2）。
