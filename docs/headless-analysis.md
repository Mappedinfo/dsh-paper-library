# 无界面的元数据提取与全文分析

Paper Library 的后台可以直接运行，不需要浏览器或 DSH。独立脚本负责检索与分析，Paper Library 共用同一份文献、来源快照、分析记录和待审阅草稿；DSH 是可选的对话入口。本功能已在源码实现，安装旧发布版本时应先核对是否包含 `--model-config`。

## 先复用已有资料，再决定是否调用模型

1. 用既有 `list`、`get` 或[元数据清点脚本](pdf-metadata-audit.md)确定需要处理的条目，保存明确的 ID 清单。
2. 有 DOI／公开论文页时，可通过独立 CLI 的 `metadata_lookup` 获取登记资料草稿。此操作不下载 PDF、不调用模型，也不写回；缺少标识符或身份不匹配会报告错误。审阅后使用 `update` 保存。
3. 登记资料仍不足时，使用 `mode:"metadata"` 从选定 PDF 页提取缺失字段；需要深入阅读时再使用 `mode:"full"`。

已有本地 PDF 才能进行文本分析。分析入口不会下载 OSS 对象，不会扫描整库或发现私人凭据。将文本提交给模型发生在明确提交的分析请求中；单纯列出文献或读取已有结果不会启动模型。

## 无界面入库

入库与后续分析分开：`import` 只下载/解析并写入资料，不调用模型。独立 CLI 和 DSH 共用同一条类型路由：

- 新闻/博客：`{"action":"import","url":"公开页面","type":"webpage"}`，保存 Markdown 与 HTML 快照；没有 `citation_*` 题录且没有 PDF 的公开 HTML 页面也会自动归为网页。
- 报告：`{"action":"import","path":"报告.pdf","type":"report"}` 或对报告页面传 `url` 与 `type:"report"`；无 PDF 页面保留 HTML 快照。
- 数据集：DataCite 数据集 DOI 或数据仓库 URL 自动进入数据集目录，保留 DOI/版本；用 `dataset_link_put` 关联论文。
- 工作论文/审稿中：OpenReview 论坛 URL 或 `type:"working-paper"` 生成 metadata-only 工作论文，保存 `review_status`、来源标识和 `publication_versions`；匿名作者不会猜测。

用 `resource_list`（`kind` + `type`）或 CLI 的 `{"action":"resource_list","type":"webpage"}` 核对结果。完整字段、类型筛选与限制见[操作接口](api.md)和[使用指南](guide.md#网页报告数据集与工作论文)。所有路径都要求显式 `--library`，不依赖 Chrome 扩展或 DSH。

## 显式模型配置

将配置保存在公开源码仓库之外，例如 `/absolute/private/model.json`。配置只写凭据变量名，不写密钥值：

```json
{
  "provider": "glm",
  "model": "glm-5.3-flash",
  "thinking": "enabled",
  "reasoningEffort": "low",
  "keyEnv": "GLM_API_KEY",
  "envFile": "/absolute/private/credentials.env",
  "maxCalls": 100,
  "maxConcurrency": 1,
  "maxOutputTokens": 8192,
  "timeoutMs": 120000
}
```

GLM 使用官方 OpenAI Chat Completions 接口。Kimi Code 使用官方 Anthropic Messages 接口；使用上面的配置改为 Kimi 时，同时设置 `provider:"kimi"`、`model:"k3-256k"`、`keyEnv:"KIMI_TOKEN_PLAN_KEY"`、`thinking:"default"`、`reasoningEffort:"high"`、`maxOutputTokens:32768`。模型名称是可修改的示例，不代表价格、套餐适用或分析质量保证；先确认自己的服务支持所选用途。

DeepSeek 官方 API 可配置 `provider:"deepseek"`、`model:"deepseek-flash"`、`keyEnv:"DEEPSEEK_PAPER_ANALYSIS_KEY"`、`thinking:"enabled"`、`reasoningEffort:"low"`、`maxOutputTokens:32768`。`keyEnv` 是调用者自定义的环境变量名，内容为普通 DeepSeek API key，通过标准 Bearer 认证；接口固定为 `https://api.deepseek.com/chat/completions`。官方说明 `deepseek-flash` 对应 V4.1 Flash，支持文字及图片；项目沿用每批最多两张图片的限制。[模型说明](https://api-docs.deepseek.com/news/news260910/)、[Chat Completions](https://api-docs.deepseek.com/api/create-chat-completion/)、[图像输入](https://api-docs.deepseek.com/guides/vision/)。思考启用／默认时，未指定输出预算的 low 默认 16384，其余档位默认 32768；项目上限仍为 32768，未采用官方更大的上限。只处理最终正文，`reasoning_content` 不进入笔记或审计正文，不自动发现或轮换 key。

`thinking` 接受 `disabled`／`enabled`／`default`；为兼容旧配置，省略时仍为 `disabled`。`default` 不发送思考开关，沿用模型服务默认设置。`reasoningEffort` 可选 `low`／`high`／`max`，不能与 `disabled` 同用。思考与最终输出共用服务的输出预算；截断仍报失败，不拼接思考内容充当答案。改变思考设置需要新的批次请求 ID。

Kimi 启用或沿用默认思考时，总输出预算最低为 16384 tokens；未填写 `maxOutputTokens` 时，`low` 默认 16384，其他档位默认 32768。显式填写较小值会在读取凭据和发送请求前报 `DIRECT_MODEL_OUTPUT_BUDGET_TOO_SMALL`，不会静默增加调用费用。GLM 及关闭思考的旧配置仍默认 8192；所有配置上限仍为 32768。这是本项目针对已观察到的截断设置的预算策略，并非服务端保证的正文保留量。接口用一个 `max_tokens` 控制输出，官方的对应配置见 [Kimi 输出上限说明](https://www.kimi.com/code/docs/kimi-code-cli/configuration/config-files.html#models)。

服务仍返回 `max_tokens`／`length` 时，记录 `DIRECT_MODEL_OUTPUT_TRUNCATED` 及安全的总上限、输出用量、思考用量和停止原因，停止这篇的后续问题组，保留已保存结果；不会自动重问或把未闭合 JSON 当作答案。`timeoutMs`（1–600000）同样用于独立分析的模型阶段，本地提取仍保留单独的读取时限。提高上限降低截断风险，也可能增加用量与耗时。

截至 2026-10-06，[GLM 官方文档](https://docs.z.ai/guides/vlm/glm-5.3-flash)列出的 Flash 型号是 `glm-5.3-flash`／`glm-5.3-flashx`，只能启用思考。[Kimi 官方文档](https://www.kimi.com/code/docs/kimi-code/models.html)将 `kimi-for-coding` 映射到 K2.8 Preview，并说明 K3 关闭思考后会路由到 K2.8 Preview 无思考版。独立后端因此拒绝 K3 或 GLM-5.3-Flash 系列搭配 `disabled`，避免误把别名当作目标模型测试。服务可能更新别名和权限，切换前仍需核对。仅处理最终文字答案，Kimi 的思考块不作为资料内容保存；连接测试说明见[直连测试文档](direct-model-probe.md)。

`envFile` 是可选项；省略时只读取当前进程的指定环境变量。明确指定文件时，该文件中的指定变量优先；相对路径相对模型配置文件解析。仅解析普通赋值或 `export NAME='value'`，不执行 shell、不展开变量，不尝试第二个 key，不自动换模型或重试请求。支持的三个官方 API 地址固定，拒绝重定向。

`maxCalls` 是单个后台实例的实际调用尝试上限（1–10000，默认 100），含失败尝试、精读笔记和评审；`maxConcurrency` 限制同时处理的文献数（1–4，默认 1）。额度按当前进程计算，不是账号费用上限，也不跨不同进程共享。服务返回的 token 用量会汇总；未知值保持 `null`。同一个服务承接多个批次时，`usage_scope:"headless_instance"` 表示实例累计用量，不冒充单批费用。

明确的服务端额度耗尽与认证拒绝分别记录为 `DIRECT_MODEL_QUOTA_EXHAUSTED`／`DIRECT_MODEL_AUTH_ERROR`。独立入口停止该实例后续请求，未启动文献记录为 `skipped` 并保存原因；已完成草稿与已保存题组继续可读，同一批次 ID 不自动重放。私有批次编排器按实际凭据熔断，多个变量名使用同一个 key 也会共同停止，包括已排队但尚未发送的请求；其他凭据继续运行。收到拒绝时已经发送的最多两个请求可能仍返回。普通瞬时限流和 HTTP 500 保留失败，不触发凭据熔断，也不会自动重试。

## 命令行批量调用

以下命令在源码根目录执行。`--library` 必须指向已导入文献的管理库，ID 来自该库的 `list`。示例 ID 是占位符，需要替换。普通请求也通过同一 CLI 输入：

```bash
node src/cli.mjs --library /absolute/private/library <<'JSON'
{"action":"list","limit":20}
JSON
```

只提取首页资料，保存为待核对的资料笔记：

```bash
node src/cli.mjs --library /absolute/private/library \
  --model-config /absolute/private/model.json <<'JSON'
{"action":"paper_analysis_run","ids":["paper-id-a","paper-id-b"],"request_id":"metadata-pass-1","mode":"metadata"}
JSON
```

分析指定文献的全文，并生成精读笔记：

```bash
node src/cli.mjs --library /absolute/private/library \
  --model-config /absolute/private/model.json <<'JSON'
{"action":"paper_analysis_run","ids":["paper-id-a","paper-id-b"],"request_id":"full-reading-1","mode":"full","notes":true,"review":false,"apply_metadata":false}
JSON
```

每批最多 2000 个不重复的文献 ID；不接受目录通配或隐式全库选择。`paper_analysis_run` 等待整批结束，返回每篇结果、覆盖范围、草稿 ID 和状态统计。部分失败返回 `partial` 或 `failed`，CLI 保留 JSON 并返回非零退出码；已完成材料仍保留。单篇也可用 `id` 代替 `ids`，或调用 `paper_analysis_start`；CLI 的 `start` 同样等待结束。

| 选项 | `metadata` | `full` |
| --- | --- | --- |
| 默认读取范围 | 第 1 页，可用 `pages` 指定其他页 | 全部页，可用 `pages` 限定 |
| 保存结果 | 缺失资料建议及引用，待审阅笔记 | 每题判断、定位原文及程序编译的图谱草稿 |
| `notes` | 必须为 `false` | 默认 `true`，追加一次精读笔记调用 |
| `review` | 必须为 `false` | 默认 `false`，启用后追加一次评审调用 |
| `apply_metadata` | 默认 `false` | 不提取、不写回书目资料，旧 `true` 设置不生效 |
| `question_ids` | 不适用 | 默认完整 23 题，可选非空子集；ID 见[题库](reading-questions.md) |
| `question_mode` | 不适用 | 默认 `separate` 每题一次；`grouped` 按冻结题库分组（v4 也为单题） |

这里的默认值属于独立入口；DSH 仍沿用笔记／评审偏好，但全文阅读也不再补全元数据。仅需问题回答、证据与图谱时，设置 `notes:false` 可省去总结调用。每个文本批次默认 36 次问题调用；同一批文字及可选图片会重复发送，计入提供方用量。新题库不自动上调 `maxCalls`，应按“所选题数 × 有文字批次数 + 笔记／评审次数”规划额度，耗尽后保留已保存结果。问题与选项、人工编辑步骤及“精确引文”的含义见[可审阅的论文阅读问题](reading-questions.md)。旧 v1/v2/v3/v4 作业按原快照读取和分组，不自动重跑。默认仍为 `input_format:"text"`、`include_images:false`。

需要先整理栏序并配图时，在分析请求或编排计划中加入：

```json
{"input_format":"markdown","include_images":true}
```

- **文字**：固定版本 `pymupdf4llm==0.2.9` 按页生成 Markdown，再连接明确的软连字符断行。原始提取文本和规范化 Markdown 都保存在资料库私有 `derived` 缓存。缓存键绑定 PDF 文件版本、页码与提取器版本，内容另以 SHA-256 核对，不改 PDF。没有启动布局模型或 OCR。Markdown 引文逐字对应已保存的 Markdown 来源，不代表 PDF 原文逐字转录；特殊字形、公式和复杂表格仍需对照页面。
- **图片**：独立 GLM／Kimi／DeepSeek 后端每批最多附加 2 页 PNG，每张 ≤1 MiB、长边 ≤1600 像素，保留页码。每页单独传输，不拼成整篇长图；精细图表可能需要回到 PDF 放大检查。新 Markdown 与配图模式都排除 PDF 批注。`visual_coverage.rendered_pages` 与 `sent_pages` 分开记录；发送过页面也不代表模型读懂了所有细节。审计保留图片哈希及尺寸，不保存上传图片的 base64。
- **入口和覆盖**：原生 DSH 目前支持 Markdown 文本，图片请求会在读取和模型调用前拒绝，避免宿主静默丢图。纯扫描页没有文字证据时不启动模型，记录无可提取文字；混合文档及转换为空的页面不会计为完整文本覆盖。本次能力不包含扫描件 OCR 或独立视觉全文阅读。

纯文字每批最多读取 8 页／8 个文本块／24000 字符，启用图片后每批最多 2 页；密集页继续按位置分段。图片增加输入用量及批次数，`maxCalls` 仍按显式模型配置限制。

精读笔记／评审在本地把已保存材料压缩到 24000 字节，均衡保留各批的判断、短引文及缺题统计；首批过大不会挡住后续批次。短引文绑定可追溯的不可变摘录快照，仍限制 40 个来源／24000 字符，不将整页文本全部塞进笔记。每篇仍只追加一次笔记调用，启用评审时再追加一次评审调用，没有分批模型摘要或自动重问。

`note_coverage.packing`／`review_coverage.packing` 记录参与批次、实际材料大小、引用与来源数量、压缩及省略原因。批次全部参与不等于所有详情完整保留；内容压缩、缺题、来源失配或文字空缺均保留部分覆盖说明。原始回答和逐批草稿继续可读，生成摘要与原文证据分开标记；图像观察仍标记为待核实。连最小材料都无法放入预算时，在调用模型前明确报告 `NOTE_MATERIAL_BUDGET_EXCEEDED`。

只在本地预览预处理结果、暂不调用模型：

```bash
node scripts/prepare-paper-reading-pack.mjs \
  --library /absolute/private/library --id paper-id-a --pages 1,2 \
  --out /absolute/private/new-pack --images
```

输出 `source.md`、逐页 `page-N.md`、`raw-page-N.txt`、可选 `page-N.png` 与带哈希的 `manifest.json`。最多选择 8 个明确页码；输出须为 Git 工作树及资料库之外的新目录。去掉 `--images` 就不渲染图片。工具只读取本地 PDF，不调用模型、不下载文件；`--help` 显示完整参数。已有虚拟环境缺少转换器时，先执行项目的 `uv sync` 更新依赖。

## 查看、审阅与写回

从批量结果取出某篇的 `id` 和派生 `request_id`，即可不带模型配置读取：

```bash
node src/cli.mjs --library /absolute/private/library <<'JSON'
{"action":"paper_analysis_get","id":"paper-id-a","request_id":"batch-request-id-from-result"}
JSON
```

仅独立 `metadata` 模式及旧作业的 `field_sources` 保留资料字段来源标识和原文引用；新 `full` 模式返回空资料建议。模型草稿标为 `origin:llm`、`needs-review`，不自动变成人工核验的事实。读取 `batch_index` 可查看某一批结果；默认返回最后一批。审阅后明确提交 `paper_analysis_apply`（相同 `id`、`request_id`）才把有来源支持的缺失字段写回。使用原目录版本进行冲突检查，保留备份并原子替换管理副本；已有值、DOI、引用键和 JCR 不由模型改写，导入原件不改动。后续编辑改变了目录版本时应重新审阅，不覆盖冲突。

引文校验只接受对应来源中的原文。模型仅改变换行或连续空白时，允许在同一来源内唯一匹配后恢复真实原文，并在批次与作业的 `quote_normalization` 中记录次数；改字、省略、跨来源和歧义匹配仍被拒绝。分析提示与校验统一为最多 12 个节点、20 条关系合计，不自动截断超限输出。

使用相同资料库和状态根目录启动 Paper Library，即可打开已保存结果。默认状态位置沿用本机 DSH 路径解析，但不要求安装或运行 DSH；如使用 `--state-home /absolute/private/state`，CLI 和服务端应传入同一个路径。

独立服务也能配置相同模型，沿用现有审阅界面：

```bash
node src/server.mjs --library /absolute/private/library \
  --model-config /absolute/private/model.json --port 43121
```

服务只监听本机。HTTP `paper_analysis_start` 立即返回排队状态，客户端使用 `get` 读取进度；无模型配置的服务仍可读取分析记录。图谱接受／否决沿用知识草稿审阅；RKOS 导出只包含符合条件的已接受图记录，见[兼容性说明](research-os-compatibility.md)。

独立后台不启动 DSH 的导入／选中自动整理队列。现有界面发来的 `reuse:true` 自动打开请求只读取已有结果，未分析的文献保持 `idle`；需要明确点「立即整理」或提交后台批次才会使用模型。界面手动运行时，补齐资料和评审复选框仍按用户当前设置传入。

## 重复请求与中断

同一批次 ID 和相同选项复用既有结果，不再次调用模型；阅读题库以首次启动保存的版本及哈希为准，改题后需新请求 ID；修改条目集合、模式、页码、模型或预算需使用新的批次 ID。已失败记录也不自动重试。跨进程查看仍在运行的作业时显示 `unconfirmed`，表示当前进程不能判断原执行器是否仍在工作；不会自动接管或重放，尚未开始的条目也不自动续跑。先检查原执行器，再为确需重跑的条目创建新请求。当前不是自动断点续跑系统。

单篇取消只影响持有执行任务的同一后台实例；从另一个 CLI 进程读取或取消无法终止原服务中的任务。长批次宜用 CLI 执行、从同一服务提交并取消，或由程序保留句柄。新请求意味着新授权范围与新调用预算，不能把新 ID 当作无需计费的“继续”。

## 程序调用

多模型的首批运行可以使用 `scripts/run-paper-analysis-batch.mjs`。准备一个仓库外的计划文件，明确分配文献 ID；同一篇不能同时分给两个入口：

```json
{
  "library": "/absolute/private/library",
  "request_id": "first-reading-batch",
  "mode": "full",
  "notes": true,
  "review": false,
  "routes": [
    {"name": "glm", "config": "/absolute/private/glm-model.json", "ids": ["paper-id-a"]},
    {"name": "kimi", "config": "/absolute/private/kimi-model.json", "ids": ["paper-id-b"]}
  ]
}
```

每份模型配置明确设置 `maxCalls` 和不超过 2 的 `maxConcurrency`。`maxCalls` 按入口分别计数，同一 key 配置多个入口时应合计各入口预算。编排器共用按实际凭据区分的并发限制，同一 key 的不同别名也最多 2 个在途请求；此保护涵盖本次编排，不控制其他应用独立发起的请求。

```bash
node scripts/run-paper-analysis-batch.mjs \
  --plan /absolute/private/plan.json --out /absolute/private/new-run
```

输出目录必须新建并位于源码仓库与资料库之外，保存私有运行清单、进度、结果和脱敏的模型响应。审计副本移除 GLM／DeepSeek 思考正文及 Kimi 思考块内容，保留最终答案、用量和思考设置；无法解析的响应正文只保存省略标记。响应可能包含论文内容，不能提交到公开仓库。编排器不修改 PDF 资料，不自动重试失败生成或轮换 key。

调用回执包含后端生成的论文 ID、请求 ID、阶段、批次序号、来源 ID 和页码，以及实际提示词的 SHA-256、字节数和服务返回的模型名。提示词正文不另外保存；用户传入的同名上下文不能替代后端关联。回执中的 `succeeded` 只表示模型接口和答案解析通过，图谱、资料引用、整篇阅读和笔记是否成功仍需检查作业结果。

从既有元数据清点挑选首批时，可使用 `scripts/prepare-paper-analysis-run.py --library … --audit … --out … --model-config … --model-config … --count 12`。它只选已有目录中有 DOI／基础来源元数据、6–24 页、当前字节与审计哈希一致的驻留 PDF，按哈希去重；这是便于初次检查的选择规则，不代表随机样本或整库覆盖。实际选中条目与依据只写入私有目录。

运行结束后，使用 `scripts/inspect-paper-analysis-batch.mjs --plan … --run … --selection …` 检查每篇状态、全文覆盖、必需笔记的待审状态、本地 PDF 哈希和最后一批证据引文。报告保存在运行目录，不调用模型或下载文件；引文抽查只覆盖最后一批，不能代替全文内容审阅。上述三个脚本是源码仓库工具，npm 安装包仍使用 CLI 或下面的程序入口。

## 诊断既有运行与比较提示拆分

`scripts/diagnose-paper-analysis-run.mjs` 读取已有计划、运行回执、分析记录和选定来源，检查模型答案封装、JSON 结构、逐项引文及作业状态；不会调用模型或写入文献库。它会新建诊断输出目录，因此该目录须在源码仓库、资料库和既有运行目录之外：

```bash
node scripts/diagnose-paper-analysis-run.mjs \
  --plan /absolute/private/plan.json \
  --run /absolute/private/existing-run \
  --out /absolute/private/new-diagnosis
```

以下工具保留历史 `legacy-monolithic-v1` 协议，用于复核旧运行，**不是当前逐题阅读协议的质量评测**。若要比较旧流程的“每批一次同时返回图谱、摘要和元数据”与“图谱加摘要、元数据分两次返回”，可运行 `scripts/probe-paper-analysis-decomposition.mjs`。计划必须只含一个模型路由、最多 3 个明确条目，并设置 `mode:"full"`、`notes:false`、`review:false`、`input_format:"markdown"`、`include_images:true`；模型配置的 `maxCalls` 至少为条目数的 3 倍。示例只含占位 ID：

```json
{
  "library": "/absolute/private/library",
  "request_id": "synthetic-decomposition-check",
  "mode": "full",
  "notes": false,
  "review": false,
  "input_format": "markdown",
  "include_images": true,
  "routes": [
    {"name": "glm", "config": "/absolute/private/model.json", "ids": ["paper-id-a", "paper-id-b"]}
  ]
}
```

```bash
node scripts/probe-paper-analysis-decomposition.mjs \
  --plan /absolute/private/probe-plan.json \
  --out /absolute/private/new-decomposition-probe
```

探针每篇只读取首个最多 2 页的批次，并按顺序发出 1 次历史控制调用和 2 次拆分调用；图谱与摘要为第一阶段，缺失元数据及其来源引文为第二阶段。三次调用使用同一批保存来源及同一组页面图片，随后把两阶段结果合并并经过固定的历史 JavaScript 答案结构／引文检查和现有 Python typed-graph 校验函数。探针不调用持久化草稿入口的外层请求检查，也不写图谱、精读笔记或评审草稿。读取批次时会按现行后端规则在资料库保存来源快照，也不应用元数据。新建输出目录会保存逐篇阶段响应，可能含论文引文，应作为私有材料保管。

输出中的 `protocol_execution:"complete"` 只表示探针执行结束。控制与拆分通过数分别列在 `control_passed` 和 `split_passed`；任一阶段失败、缺少响应或合并校验失败都不能计为拆分通过。该探针不代表全文阅读完成或整体成功。每篇拆分方案有两次输出预算，合计上限是控制调用的两倍；输入提示也会重复所选来源和图片。因此结果可以用于观察任务拆分下的表现与实际成本，不能据此声称同成本模型性能提升。

比较两个模型时，为同一组论文分别建立计划和输出目录，并设置不同的 `localStateHome`，避免同篇论文的最新作业指针相互覆盖。两个独立进程不共享并发限制；只有确认使用不同凭据时才可各并发 2，否则应串行运行。保持 PDF 字节、阅读范围、提示词、输出预算和超时一致，保留失败项；不要在比较中途改提示或只重跑失败的一侧。

长批次启动前先做不带凭据的接口连接检查。macOS 的系统代理不一定被 Node 命令行继承；若本机依赖代理，应给本次进程显式配置已有代理，并在支持该选项的 Node 中启用 `NODE_USE_ENV_PROXY=1`，不要通过修改模型或重复付费调用诊断连通性。两侧均连续连接失败时先停下并检查网络；恢复运行保留原回执，使用新的请求标识，单独说明恢复原因。

两组结束后，可检查全部已保存批次并导出逐篇配对结果：

```bash
node scripts/compare-paper-analysis-runs.mjs \
  --left-plan /absolute/private/left-plan.json --left-run /absolute/private/left-run \
  --right-plan /absolute/private/right-plan.json --right-run /absolute/private/right-run \
  --selection /absolute/private/selection.json --out /absolute/private/new-comparison
```

比较器按论文 ID 与完整请求 ID 关联调用，分别读取两份计划的状态目录，核对当前驻留 PDF 哈希，并保存每批草稿、引文检查、笔记范围、实际返回模型、用量和耗时。输出目录不得位于任何 Git 工作树或资料库内。无用量的调用保留未知；原始资料建议、回答和笔记只写入私有报告。精确引文匹配不等于语义正确，全文读取完成也不等于笔记覆盖全部批次；内容比较还需结合相同来源审阅，不能用通过率或输出长度代替质量判断。

问题协议作业额外导出每批校验答案、题组状态、图谱编译限制及候选选项；按题汇总应答／已答／失败／未读批次、无效原因与肯定／中性／其他选项分布。`question_coverage_complete` 只统计问题覆盖；`analysis_complete` 另计整体交付。旧字段 `question_analysis_complete` 保留同时要求整体完成与全部问题通过的语义。未完成的 `active_questions` 单列，不混入已保存批次。相同请求错误不会因同时出现在两个状态字段中而重复计数。

包导出 `@mappedinfo/dsh-paper-library/analysis`，源码可直接导入 `src/headless-analysis.mjs`：

```js
import { createHeadlessAnalysis, loadModelConfig } from '@mappedinfo/dsh-paper-library/analysis'
const analysis = await createHeadlessAnalysis({
  library: '/absolute/private/library',
  modelConfig: await loadModelConfig('/absolute/private/model.json'),
})
try {
  const result = await analysis({
    action: 'paper_analysis_run', ids: ['paper-id-a'],
    request_id: 'reading-1', mode: 'full', notes: false,
  })
  // result.results 中的状态和覆盖范围需逐项处理。
} finally {
  analysis.dispose()
}
```

未引入模型 SDK 或常驻 PDF 引擎。测试使用合成学习练习、真实 Python PDF 读取与确定性模型替身，覆盖 CLI／HTTP 共用草稿、元数据明确写回、全文分批、并发预算和重复请求；不代表真实模型提取准确率已经通过批量评估。
