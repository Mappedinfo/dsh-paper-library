# Paper Library Clipper（Chrome / Edge）

把当前网页、选中文本、网页中的 PDF 链接或直接打开的 PDF，连同自动解析出的题录信息保存到 **Paper Library 文献库**。剪藏会进入插件使用的同一个本地资料库；网页正文同时登记为该文献的待审阅知识来源。PDF 采用“先保存、立即提醒、后台解析”的流程，解析较慢或网络波动不会阻碍原始文件的保存。剪藏 arXiv 页面时还会自动附带对应 PDF，并合并到同一条文献记录中。

## 安装

1. 打开 `chrome://extensions`（Edge 为 `edge://extensions`），启用右上角「开发者模式」。
2. 点击「加载已解压的扩展程序」，选择本仓库的 `chrome-extension/` 目录。
3. 建议把「Paper Library Clipper」固定到工具栏。

扩展要求 Chrome 102 或更高版本。它不加载远程代码，不需要构建步骤。

## 连接方式

### 方式 A：DSH 插件（默认）

1. 在浏览器中打开并登录本机 DSH Web，默认地址 `http://127.0.0.1:3080`。
2. 在 DSH 中启用 `@mappedinfo/dsh-paper-library`，并在右侧打开过「文献库 / Paper Library」。
3. 扩展会查找该地址下已打开的 DSH 页面，在页面自己的登录上下文中调用 `/api/paper-library/api`；没有页面时会自动在后台打开一个。

这种方式不需要额外启动服务，也不需要复制令牌。若 DSH 使用其他端口或地址，在扩展「设置 → DSH Web 地址」中修改即可。扩展只允许 `127.0.0.1`、`localhost` 或 `[::1]` 的本机地址。

### 方式 B：本地 Paper Library 服务

适合没有打开 DSH 页面、需要导入超过 24 MiB 的 PDF，或希望独立运行剪藏入口的情况。

在 Paper Library 仓库目录运行：

```sh
npm run clip-server
```

默认监听 `http://127.0.0.1:43121`，使用默认资料库；如需指定与 DSH 插件相同的自定义资料库：

```sh
npm run clip-server -- --library "D:\path\to\library" --port 43121
```

终端会打印一次配对令牌（保存在资料库的 `.paper-library/extension-token`）。在扩展「设置 → 连接方式」中选择「本地 Paper Library 服务」，填入服务地址和令牌后保存、测试连接。

本地服务只监听回环地址，只接受 `chrome-extension://...` 来源的跨域请求；令牌通过 `X-Paper-Library-Token` 发送。也可以显式传入令牌：

```sh
npm run clip-server -- --extension-token "your-long-hex-token"
```

在 Windows 上，如果历史资料库 `%USERPROFILE%\.local\share\dsh-paper-library` 尚不存在且已设置 `DSH_HOME`，默认资料库会放在 `%DSH_HOME%\paper-library`，避免低完整性宿主无法在用户目录下创建文件夹；已有历史资料库时继续沿用旧路径。本地服务和 DSH 插件使用同一默认解析规则。

## 使用

- **剪藏整页**：点击工具栏图标 →「剪藏整页」，或右键页面 →「剪藏当前页面到 Paper Library」，或按 `Ctrl/Cmd + Shift + Y`。提取主要文章正文、Markdown、清理后的 HTML 快照、JSON-LD/OpenGraph/Highwire meta 题录。
- **剪藏选区**：先在网页上选中文字，再点「剪藏选区」或右键选择「剪藏选中文本到 Paper Library」。只保存选区，不夹带整页正文。
- **网页 PDF 链接**：右键 PDF 链接 →「剪藏链接 PDF 到 Paper Library」。
- **直接打开的 PDF**：在 PDF 标签页点击扩展 →「导入 PDF 到文献库」。扩展下载 PDF 后先写入资料库收件箱并立即提示“已保存”，随后在后台解析题录和全文；原始来源不修改。
- **arXiv 页面自动附带 PDF**：在 arXiv 的 `abs`、`/pdf` 或 `/html` 页面点击「剪藏整页」/「剪藏选区」后，网页保存成功会自动探测 arXiv 标识，并调用与 `paper-library-fetch` 的 `library_import` 相同的公开获取流程下载对应 PDF。PDF 会合并到同一条文献记录，而不会再建一条重复条目；如果该记录已有管理 PDF，则不会重复下载。
- **在已打开的页面里使用**：先选中文字再点击工具栏；扩展会按你的选择执行。

右键菜单和快捷键在后台执行，完成后用系统通知报告结果。PDF 保存成功会立即通知；后台解析期间可继续浏览或关闭弹窗，解析完成或失败后会再发系统通知。弹窗的「后台解析」区域显示最近任务，失败任务保留原始 PDF 并提供「重试解析」。

文献库列表本身也会即时反馈：PDF 仍在后台解析时先显示带动画的占位条目；arXiv 网页对应的记录已经存在时，会在该条目上显示「PDF 导入中」状态；网页剪藏保存、后台解析完成或 arXiv PDF 入库后，列表会自动刷新并替换为正式内容，不需要手动点刷新。占位条目仅在未筛选的第一页显示，异常或失败任务会消失并给出提示。

## 自动解析与保存内容

网页剪藏会：

1. 解析 JSON-LD（Article / ScholarlyArticle / NewsArticle 等）、`citation_*`、`og:*`、`dc.*` 与 `description` 元数据；只保留输入中实际存在的信息，不猜测缺失作者、日期或 DOI。
2. 从 `article`、`main`、`[role=main]` 或按段落密度选择正文，排除导航、侧栏、页脚、广告、脚本、表单等噪声，生成文本、Markdown、结构化块和清理后的 HTML 快照。
3. 以标题、作者、DOI、发表日期、站名、语言等创建或合并文献条目，并在条目 metadata 中追加 `web_clips` 摘要。
4. 把正文（前 24,000 字符）登记为 `source-note` 知识来源，可在插件知识面板中查看、引用和审阅；原始剪藏文件保留完整的有界内容。
5. 写入资料库：

```text
<library>/clips/wc-<24 hex>/
  clip.json      # 结构化元数据、正文、选区、blocks、内容哈希
  content.md     # 可读 Markdown（无 Markdown 时为文本）
  snapshot.html  # 可选，已移除脚本/事件属性的本地快照
```

PDF 剪藏不经过网页正文解析，而是调用现有 `importPDF` 流程，但拆成两个阶段：

1. 上传请求使用延迟模式，扩展先把完整 PDF 以原子方式保存到资料库的 `.paper-library/import-queue/iq-…/` 收件箱；文件内容与任务记录都写入磁盘后才返回“已保存”并弹出通知。此时不等待题录查询、全文索引或自动整理。
2. 资料库进程中的后台队列按单条任务解析 PDF、复制为受管副本、补全题录并完成全文索引。成功后删除收件箱副本，只保留受管 PDF 与最近 20 条完成回执。

若解析失败（或网络不可用），收件箱中的原始 PDF 仍会保留，并可在扩展中重试。若服务重启或插件重新加载，未完成任务会在下次启动时恢复；已开始但中断的任务会重新排队。队列只处理自己名下的待解析文件，不会扫描整个资料库，也不会启动模型。默认最多保留 50 条待处理/失败任务、合计 1 GiB 的收件箱原件；成功入库后的受管 PDF 不计入这个上限。

### arXiv 网页的自动 PDF 附带

1. 扩展从页面 URL、`citation_arxiv_id` 和 `citation_pdf_url` 中识别 arXiv 标识，并在网页剪藏中记录 `archive` 与 `archive_location`。
2. 网页剪藏先完成并返回；服务端若发现对应文献还没有管理 PDF，会立即创建一个 **arXiv PDF 任务**（后台解析区域会显示它），随后通过现有公开获取链路（arXiv 官方元数据 + 官方 PDF 地址）下载和解析。
3. PDF 入库时按 arXiv 基础标识匹配文献，版本号不同（例如 `1601.06733` 与 `1601.06733v7`）仍合并到同一条记录。已有管理 PDF、或同一 arXiv 的任务已在排队时，不会重复创建任务。
4. 失败任务可在扩展中点击「重试解析」；再次剪藏同一页面也会重新排队失败的自动任务。不会使用浏览器 Cookie、登录绕过或模型，只走公开 HTTP(S) 路径。

## 权限与隐私

- `<all_urls>`：读取任意网页 DOM，以及从任意站点下载 PDF 后送入本机资料库；没有外部上传。
- `scripting` / `tabs`：在 DSH 页面上下文中调用同一来源的插件 API；在普通页面提取正文。
- `storage`：保存连接模式、地址和本地服务令牌（仅在本机 Chrome 配置中）。
- `alarms`：任务仍在后台解析时定期检查一次状态，用于发送解析完成或失败通知。
- `contextMenus` / `notifications`：右键菜单与后台剪藏结果通知。
- `activeTab`：用户点击扩展时访问当前标签页。

扩展只向用户配置的本机回环地址发送数据；不会读取 DSH 的 Cookie，也不会访问其他浏览器的 Cookie、历史记录或密码。剪藏内容不会调用模型。页面图片只保留在本地 HTML 快照/Markdown 链接中；不会把整页 PNG 上传到第三方。

## 限制

- 网页剪藏 JSON 请求上限 12 MiB；正文/Markdown/HTML 超出时由扩展截断并注明，超长页面建议使用选区模式。
- DSH 页面直传的 PDF 上限 24 MiB（受浏览器脚本消息与页面内注入限制）；本地服务模式上限 250 MiB。
- 后台解析队列默认最多保留 50 条待处理/失败任务和 1 GiB 收件箱原件；失败任务可重试或通过 API 移除，成功任务的回执最多保留 20 条。
- 本地服务知识来源只收录前 24,000 字符；完整的有界内容在 `clips/` 文件中。
- 扫描图片型 PDF 不做 OCR；需要已有文字层才能自动全文索引。
- 复杂网页可能包含动态渲染、付费墙或跨域框架；剪藏以浏览器当时能读取到的 DOM 为准。清理 HTML 只移除已知主动内容，打开本地 `snapshot.html` 时仍应把它当作不可信来源。

## 验证

仓库中已有：

```sh
node --test tests-js/import-queue.test.mjs tests-js/chrome-extension.test.mjs tests-js/web-clip-http.test.mjs
uv run pytest -q tests/test_web_clips.py
```

覆盖元数据提取、arXiv 标识识别、正文噪声过滤、选区模式、本地服务 CORS/配对令牌、先保存后解析的队列回执、中断恢复、失败保留与重试、端到端剪藏写入、arXiv 网页自动附带 PDF 并合并同一记录，以及重复 URL 合并。
