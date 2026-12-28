---
name: paper-library-fetch
description: "将已确定论文的 DOI、arXiv 或公开链接下载到 Paper Library，校验 PDF、解析资料并自动重命名；也可导入本地 PDF。"
---

# 论文获取与入库

本技能随 Paper Library 插件提供，入库使用插件配置的独立资料库。无需运行 Zotero，也不另建文献目录或模型配置。

## 获取指定论文

- 对 DOI、arXiv ID、PDF 直链或论文页面调用 `library_import`：`{"url":"论文链接或 arXiv ID"}`，DOI 也可用 `{"doi":"10.…/…"}`。
- 对已存在的 PDF 调用 `library_import`：`{"path":"本地 PDF 的路径"}`。相对路径以当前 DSH 会话工作区为基准。
- 本地目录批量导入：`{"path":"本地 PDF 目录的路径","offset":0,"limit":100}`。目录需在资料库之外，每页最多 100 个 PDF；相对路径同样以当前会话工作区为基准。返回 `total_files`、`offset`、`limit`、`next_offset`、`done`；`next_offset` 非空时把它作为下一次的 `offset`（保持相同 `limit`）继续，直到 `done:true`。不要每页都从 0 重新开始，否则已导入的文件只会成为 duplicates。单篇 PDF、CSL/Zotero JSON、RIS、BibTeX 仍用 `path`，在线获取用 `doi` 或 `url`。
- Chrome 扩展剪藏 arXiv 页面（或声明 arXiv 标识的论文页面）时，会在网页剪藏成功后自动使用同一套公开获取流程追加对应 PDF，并按 arXiv 标识复用已有文献条目；无需另行调用 `library_import`。
- 只有标题时，先用当前可用的检索工具结合作者、年份定位 DOI 或官方页面；多义标题不要随意取第一个结果。本技能不承诺未安装的 MCP 或浏览器 provider 可用。
- 用户已经指定下载或导入的论文就直接处理；多个已下载的本地 PDF 优先用目录分页批量导入，不要逐篇调用；在线获取按顺序执行并逐篇报告结果。已有管理副本会去重或复用。

默认部署的 `requireToolApproval` 会让写工具按宿主审批流程请求确认。若用户无法完成批量导入审批，可请用户改用 `paper-library` CLI（源码检出版本为 `node src/cli.mjs --library <资料库> < request.json`，请求体如上），或由部署方明确调整审批配置；不要把被拒绝的导入误报为成功。

导入工具负责公开链接解析、流式下载、PDF 可读性校验、最多前三页的本地资料提取、经题名匹配的 DOI 资料补全，以及管理副本命名。格式是 `作者-年份-标题--稳定标识.pdf`；缺失作者或年份保留明确占位，原件不改动。题名匹配失败、扫描件或识别不完整时使用 `parse.needs_review` 和 warnings 表示待核验，不能编造缺失信息。

## 判断实际结果

1. 检查返回的 `items`、`warnings` 和 `acquisition`。只有 `item.pdf === true` 才有已保存的管理 PDF；`metadata_only` 表示只获得了文献资料，不能说“论文已下载”。
2. 需要核对信息时用 `library_get` 读取条目；`pdf_filename` 是实际管理文件名，`parse` 说明解析来源与待核验状态。用阅读面板或 `library_annotations` 查看已有批注。
3. 没有 PDF 时报告具体原因。可使用用户已有、合法获得的 PDF 继续导入；不能把摘要、网页、登录页或 HTML 错误页当作论文 PDF。
4. 用户要求引用时用 `library_cite` 输出 APA 或 BibLaTeX；不手写 DOI、作者或引用键。用户要求批注反馈时使用 `library_feedback`，默认继承当前 Harness 模型。

## 已入库论文的按需补读

目录检索 `library_search` 不搜索 PDF 正文。问及已入库论文的方法、训练目标或实验而当前材料不足时，用 `library_paper_search`（`id,query,start_page?,page_limit?`）找正文，再用 `library_paper_read`（`id,pages`）读命中页及必要邻页。检索默认 12 页／最多 20 页，按 `next_page` 继续；读取最多 3 页／每页 4,000 字符，按 `next_offset` 用单页及 `text_offset` 续读。后续请求带 `expected_version` 核对来源版本。

区分背景工作与本文方法，不以未附章节、部分页未命中或扫描件无文字作为全文不存在的证据；按实际读到的物理页码回答。只补读当前问题所需内容，通常最多 6 次调用／约 24,000 字符，不启动全库解析或额外模型。论文对话已自动关联回复时不要另调用批注写入工具。`library_feedback` 是兼容的单次反馈接口，不具备上述原生 Agent 工具循环。

## 访问与资源边界

仅使用公开的 HTTP(S) 下载路径。每次请求与重定向校验目标地址，不访问回环、内网、链路本地地址或携带凭据的 URL。不提取浏览器 cookie，不启动后台浏览器，不绕过验证码、登录或付费限制。失败会保留明确状态和来源记录；受限论文需要用户已有的合法文件或另外授权的访问渠道。

文件按流落盘，下载和 PDF 处理按需运行；不启动全库 OCR、向量索引或常驻模型。PDF 当前上限为 250 MiB / 2,000 页；网页和元数据有独立小容量上限。原生 PDF 批注及已有内嵌书目信息随副本保留。
