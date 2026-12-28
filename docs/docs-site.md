# 文档站构建与发布

[中文文档首页](https://mappedinfo.github.io/dsh-paper-library/docs/)与[英文文档首页](https://mappedinfo.github.io/dsh-paper-library/docs/en/)都提供快速安装、快速上手和主题目录。文章保留仓库 Markdown 的原文和小节地址。右上角可切换界面语言，已有对应译本的快速安装、快速上手、完整指南和社区介绍会打开相应译本。每篇文章顶部注明正文语言。

## 浏览与搜索

- 首页目录按主题展开。在文章页用左侧导航切换文档，用「本文目录」定位小节。
- 点击搜索框或按 `/`、`⌘K`、`Ctrl+K`，可按文档名、小节标题与正文搜索。结果里的小节链接可直接打开原文位置。
- 主题默认跟随系统，也可在右上角选浅色或深色。选择保存在当前浏览器并用于两种界面语言。

## 更新内容

`scripts/build-docs-site.mjs` 渲染根目录的两份 README 以及 `docs/` 下的 Markdown。新增文档时，在 `TOPIC_OF` 登记仓库路径与主题，在 `docs-site/catalog.mjs` 登记双语导航短标题与原文语言。已有中英文译本的文章可在 `counterparts` 中关联。正文图片与示例下载共用 `_assets/`，搜索索引在第一次搜索时从本站读取。

`docs-site/layout.mjs` 生成两种语言的静态 HTML。读者可直接打开文章网址；首页入口、侧栏和主题目录均为普通链接或原生展开控件。站点使用系统字体，图标在构建时渲染，许可随静态资源发布。

## 构建与检查

```sh
npm run build:site         # 按 Pages 工作流生成完整的 _site/
npm run verify:docs-site   # 核对双语目录、正文、索引、小节和资源链接
npm run build:docs         # 单独更新 _site/docs/
```

`npm run test:docs-site` 是可选的本地 Chromium 交互检查，通过 `PLAYWRIGHT_MODULE` 指定已安装的 Playwright。`npm run verify:docs-pages` 通过 HTTP 检查已部署的两个首页、文章和同源资源。验证回执中的时间与范围仅适用于对应运行。

## 发布

推送文档源码到 `main` 后，`.github/workflows/pages.yml` 执行 `node scripts/build-site.mjs`，将文档、浏览器知识库和独立画板一起发布到 GitHub Pages。文章之间使用相对链接，可以从项目子路径及嵌套的社区、演示页面访问。
