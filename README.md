<div align="center">

# Paper Library

**在 DeepSeek Harness 中收集文献、阅读批注、整理证据与写作。**

[![npm version](https://img.shields.io/npm/v/%40mappedinfo%2Fdsh-paper-library?logo=npm&color=235e4f)](https://www.npmjs.com/package/@mappedinfo/dsh-paper-library)
[![npm downloads](https://img.shields.io/npm/dm/%40mappedinfo%2Fdsh-paper-library?logo=npm&color=467bb5)](https://www.npmjs.com/package/@mappedinfo/dsh-paper-library)
[![GitHub release downloads](https://img.shields.io/github/downloads/Mappedinfo/dsh-paper-library/total?logo=github&label=GitHub%20release%20downloads&color=57606a)](https://github.com/Mappedinfo/dsh-paper-library/releases)
[![DSH community plugin](https://img.shields.io/badge/DSH-Community_Plugin-467bb5)](https://github.com/deepseek-ai/deepseek-harness)
[![DSH discussion](https://img.shields.io/badge/DSH-Discussion_%236623-8c6bb1?logo=github)](https://github.com/deepseek-ai/deepseek-harness/discussions/6623)
[![Original code MIT](https://img.shields.io/badge/Original_Code-MIT-b38a52)](https://github.com/Mappedinfo/dsh-paper-library/blob/main/LICENSE)

**简体中文** · [English](https://github.com/Mappedinfo/dsh-paper-library/blob/main/README.en.md)

[快速安装](#快速安装) · [快速上手](#快速上手) · [完整指南](https://mappedinfo.github.io/dsh-paper-library/docs/guide.html) · [文档网站](https://mappedinfo.github.io/dsh-paper-library/docs/) · [网页版](https://mappedinfo.github.io/dsh-paper-library/library/) · [问题反馈](https://github.com/Mappedinfo/dsh-paper-library/issues)

</div>

> 非官方 DSH 社区插件，由 Mappedinfo 独立开发和维护。原创代码为 MIT；PDF 引擎等依赖另有许可，见[第三方许可](https://github.com/Mappedinfo/dsh-paper-library/blob/main/THIRD_PARTY.md)。

Paper Library 把文献收集、PDF 阅读与批注、知识整理、文献画板和 LaTeX 写作放在同一个工作环境中。它既是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 插件，也可以作为独立本地服务运行；文献和批注保存在自己的资料库中。

## 快速安装

### 在 DSH 界面中

1. 打开侧栏的「插件」→「添加插件」。如果出现安装方式选择，点「安装第三方插件」。
2. 输入 npm 包名 `@mappedinfo/dsh-paper-library`，核对后确认安装。
3. 按提示启用插件或重启 DSH，然后打开右侧的「文献库 / Paper Library」。

### 命令行安装

适用于用 `dsh web` 启动的 DSH；确认 `dsh` 和 `pnpm` 在 `PATH` 中：

```sh
dsh plugin --profile web add @mappedinfo/dsh-paper-library
```

安装完成后重启 `dsh web`。如果使用自定义 profile，把 `web` 换成该 profile 名称。首次打开文献库时，插件会按需联网准备 Python 依赖；请准备 `uv` 或 Python 3.11 及以上版本。

源码安装、独立本地服务、Windows 支持和工具链说明见[快速安装文档](https://mappedinfo.github.io/dsh-paper-library/docs/quick-install.html)。

### Chrome 剪藏扩展

在 `chrome://extensions`（Edge 为 `edge://extensions`）启用开发者模式，点「加载已解压的扩展程序」，选择仓库里的 `chrome-extension/` 目录。默认通过已登录的 DSH 页面写入资料库；完整连接方式和隐私边界见[扩展说明](https://github.com/Mappedinfo/dsh-paper-library/blob/main/chrome-extension/README.md)。

## 快速上手

1. 在 DSH 右侧打开「文献库 / Paper Library」。
2. 把 PDF 拖入窗口，或粘贴论文链接、DOI。导入的 PDF 会复制到资料库，原件不修改。
3. 点击题名打开 PDF，选中文字后添加高亮、下划线、删除线、便笺、矩形框或自由笔画。
4. 在批注上点「问 DSH」，或把一组批注放入论文主输入框，由你补充问题后发送。

需要脱离论文单独查词、管理词组或翻译时，在 DSH 右侧栏的「更多工具」中打开新增的「百科/词典」入口；它默认进入全局词典，并提供词典、翻译、百科和使用记录四个页签，无需先打开论文。翻译区区分「翻译」「美化」「美化 + 翻译」；百科可用「AI 自动构建」选择联网检索或模型知识生成待核对词条，已有词条可用「AI 补充与完善」追加带独立来源的补充而不覆盖原文；竖向和窄屏会自动改为上下布局。

也可以从 Chrome 剪藏网页、选区和 PDF；arXiv 页面会自动附带对应 PDF。文献先显示占位条目，后台解析完成后自动更新列表。

完整的导入、批注、语言、图谱、画板、LaTeX、Slides 和数据集说明见[完整使用指南](https://mappedinfo.github.io/dsh-paper-library/docs/guide.html)，按步骤入门见[快速上手文档](https://mappedinfo.github.io/dsh-paper-library/docs/quick-start.html)。

## 能做什么

| 工作 | 从这里开始 |
| --- | --- |
| 文献入库、检索、元数据与引用 | [文献库与阅读](https://mappedinfo.github.io/dsh-paper-library/docs/guide.html#文献库-阅读与批注) |
| 网页、报告、数据集与审稿中投稿 | [按类型自动入库](https://mappedinfo.github.io/dsh-paper-library/docs/guide.html) |
| 原生 PDF 批注、手写与批注提问 | [Pencil 与手写](https://mappedinfo.github.io/dsh-paper-library/docs/guide.html#pencil-文字标注与关联手写) · [批注样式](https://mappedinfo.github.io/dsh-paper-library/docs/pdf-annotation-variants.html) |
| 论文对话、伴学与语言词条 | [论文对话](https://mappedinfo.github.io/dsh-paper-library/docs/guide.html#论文对话) · [实时伴学](https://mappedinfo.github.io/dsh-paper-library/docs/guide.html#实时伴学) |
| 阅读项目、文献画板与研究流程 | [文献画板](https://mappedinfo.github.io/dsh-paper-library/docs/guide.html#文献画板) · [论文流程](https://mappedinfo.github.io/dsh-paper-library/docs/paper-flow.html) |
| 全文分析、证据图谱与领域雷达 | [全文分析与图谱](https://mappedinfo.github.io/dsh-paper-library/docs/guide.html#全文分析与图谱浏览) · [领域与学者雷达](https://mappedinfo.github.io/dsh-paper-library/docs/field-radar.html) |
| LaTeX 写作与 Slides | [文献工作台](https://mappedinfo.github.io/dsh-paper-library/docs/guide.html#文献工作台) · [Slides 工作台](https://mappedinfo.github.io/dsh-paper-library/docs/slides-workbench.html) |
| 数据集、知识记录与无界面分析 | [数据集与知识工作流](https://mappedinfo.github.io/dsh-paper-library/docs/guide.html#数据集与知识工作流) · [无界面分析](https://mappedinfo.github.io/dsh-paper-library/docs/headless-analysis.html) |
| 整库备份、恢复与迁移 | [整库备份、恢复与跨路径迁移](https://mappedinfo.github.io/dsh-paper-library/docs/library-backup.html) |

## 直接打开

- [浏览器知识库](https://mappedinfo.github.io/dsh-paper-library/library/)：无需安装插件或启动服务，资料保存在当前浏览器的 IndexedDB；可导入 PDF、阅读批注和编辑 LaTeX。
- [PDF 与 Slides 演示](https://mappedinfo.github.io/dsh-paper-library/docs/demo/)：使用说明本身也可以作为练习资料。
- [文档网站](https://mappedinfo.github.io/dsh-paper-library/docs/)：按主题浏览、切换中英文或搜索全文。

## 文档

- [快速安装](https://mappedinfo.github.io/dsh-paper-library/docs/quick-install.html) · [快速上手](https://mappedinfo.github.io/dsh-paper-library/docs/quick-start.html) · [完整使用指南](https://mappedinfo.github.io/dsh-paper-library/docs/guide.html)
- [Chrome 剪藏扩展](https://github.com/Mappedinfo/dsh-paper-library/blob/main/chrome-extension/README.md) · [文档站说明](https://mappedinfo.github.io/dsh-paper-library/docs/docs-site.html) · [变更记录](https://github.com/Mappedinfo/dsh-paper-library/blob/main/CHANGELOG.md)
- [API](https://mappedinfo.github.io/dsh-paper-library/docs/api.html) · [无界面分析](https://mappedinfo.github.io/dsh-paper-library/docs/headless-analysis.html) · [验证记录](https://mappedinfo.github.io/dsh-paper-library/docs/validation.html) · [第三方许可](https://github.com/Mappedinfo/dsh-paper-library/blob/main/THIRD_PARTY.md)

## 开发与验证

源码安装、环境变量、模型网络代理和验证命令见[完整指南 · 安装与开发](https://mappedinfo.github.io/dsh-paper-library/docs/guide.html#安装与开发)。开发前请先读[项目交接](https://github.com/Mappedinfo/dsh-paper-library/blob/main/HANDOFF.md)；历史验证证据见[验证记录](https://mappedinfo.github.io/dsh-paper-library/docs/validation.html)。

## 许可

项目原创代码采用 [MIT](https://github.com/Mappedinfo/dsh-paper-library/blob/main/LICENSE)。默认 PDF 引擎 PyMuPDF 采用 AGPL／商业许可，CSL 等第三方组件保留原许可；完整依赖栈并非仅受 MIT 约束。详见[第三方许可](https://github.com/Mappedinfo/dsh-paper-library/blob/main/THIRD_PARTY.md)。
