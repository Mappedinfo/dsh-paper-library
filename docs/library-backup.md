# 整库备份、恢复与跨路径迁移

> 换机器、把资料库搬到新路径、恢复误删或替换文献库快照时，请使用整库备份，而不是只复制 `pdfs/`。引用导出（BibLaTeX、CSL JSON、知识 JSON、RKOS）只覆盖各自的元数据或已审核内容，不是整库备份。

## 哪些数据只在整库里

| 位置 | 内容 | 只复制 `pdfs/` 时 |
| --- | --- | --- |
| `pdfs/` 中的受管 PDF | PDF 文件、PDF 内的标准批注，以及可能内嵌的 `paper-library.csl.json` 单篇题录 | 保留 |
| `catalog.sqlite3` | 文献、数据集、阅读项目、标签与收藏、知识图谱/草稿记录、分析记录等目录数据 | 丢失 |
| `<library>/.paper-library/` | 不可变引用快照 `snapshots/`、请求绑定 `requests/`，以及其他资料库侧文件 | 丢失 |
| `$DSH_HOME/paper-library/<文献库哈希>/state/` | 阅读位置、草稿、引用选择、语言记录、词典与词组、全局草稿、伴学/分析检查点等 Paper Library 私有状态 | 丢失 |

因此，复制 PDF 只能带走 PDF 和随 PDF 保存的单篇信息。导入带内嵌题录的 PDF 时，结果会提示：**单篇元数据可随 PDF 迁移；项目/知识/分析/阅读状态需要整库备份。**

## 备份

先停止 DSH，以及论文分析、导入队列、语言/伴学等后台任务。SQLite 通过在线备份 API 取得一致快照，目录中的其他文件按顺序复制；如果任务仍在写文件，备份可能不是同一时点的整库快照。

```sh
paper-library backup --output /path/to/new-backup \
  [--library /path/to/library] [--state-home /path/to/DSH-home]
```

- `--output` 必须是不存在的新目录，避免覆盖已有备份。备份先写入同级的临时目录，完成后整体改名。
- `--library` 省略时使用插件配置的默认资料库。`--state-home` 应指向运行 DSH 使用的 home；省略时沿用 `DSH_HOME`／`~/.dsh` 规则。自定义 profile 应显式传入。
- 源码检出可直接运行 `node src/cli.mjs backup --output ...`。
- 需要 `uv` 或 Python 3.11+，因为 SQLite 快照由按需启动的 Python worker 写入。

备份目录结构：

```text
backup/
  manifest.json
  library/
    catalog.sqlite3          # 一致快照，不包含 -wal/-shm
    pdfs/ ...
    .paper-library/ ...
  state/
    <key>.json ...
```

`manifest.json` 记录备份格式版本、插件版本、创建时间、源资料库路径、源 state 标识与快照哈希、文件数/字节数和 PDF/状态等计数，以及每个文件的相对路径、字节数和 SHA-256。临时锁文件（`*.lock`）、临时写入文件（`*.tmp`、`.pending-*`）和 SQLite 的 `-wal`/`-shm` 不进入备份。符号链接（例如外部同步源目录）会被跳过并写入 warnings；这些外部源不属于整库备份，恢复后需要重新扫描外部源。Windows 上无法创建链接时生成的 `external/` 库内只读副本属于普通库文件，会随备份复制。`manifest.portability` 还核对并记录库内路径的 Windows 非法字符、保留名、组件长度与结尾空格/点（最多列出前 200 条，`truncated` 标明截断）；有此类路径时 warnings 给出数量和示例，Windows 上的恢复会在复制前明确拒绝，不自动改名。

## 恢复

**恢复前继续停止 DSH、分析和导入任务。** 目标资料库路径以及该路径对应的 Paper Library state 目录必须不存在或为空；恢复不会覆盖已有资料库或已有状态。

```sh
paper-library restore --backup /path/to/backup \
  --to /path/to/new-library [--state-home /path/to/DSH-home]
```

恢复按以下顺序执行：

1. 读取并校验 `manifest.json`，逐个核对文件大小和 SHA-256；备份目录中出现清单外文件、符号链接、缺失或内容变化的文件时停止，不写入目标。
2. 把 `library/` 复制到新路径，再把 `state/` 复制到新路径对应的 state 目录。
3. 自动重绑定 Paper Library 自己拥有的路径相关身份：
   - state 信封的 `library` 与每条记录的 `revision`；state 值内引用的引用快照 ID（例如伴学/对话检查点中的 `snapshot_id`、`source_snapshot_ids`）同步替换为新 ID；
   - `.paper-library/snapshots/` 中的 `libraryHash`、内容哈希 ID 和文件名；
   - `.paper-library/requests/` 中的请求身份键、文件名和 `snapshotId`。

恢复不会改写原资料库或旧路径下的 state；只在新目标路径建立一份已重绑定的副本。完成后把 DSH 配置里的资料库路径（或插件配置的 `library`）指向 `--to`，再启动 DSH。命令以 JSON 输出恢复文件数、state 记录数、快照/请求重绑定数和旧/新标识，便于核对。

## 必须知道的边界

- **DSH 原生会话不在此备份内。** 论文对话历史、模型选择等仍由 DSH 的原生会话文件保存。`paper-chat` 的论文会话 ID 由“规范化后的资料库路径 + 论文 ID”派生；恢复到不同路径后会产生新的会话 ID，不会自动接上旧路径下的 DSH 原生会话。旧会话文件不会删除。
- **DSH 设置、外部源目录不在备份内。** 插件原生设置保存在 DSH 配置中，不由文献库 state 保存。外部同步源通常通过符号链接索引，备份会跳过链接；Windows 降级产生的库内普通副本则会被包含。恢复后请重新配置并扫描外部源。
- **库外 LaTeX 项目不由整库备份复制。** 项目文件夹留在用户自己的路径，备份只保存登记、库内状态和已保存版本的受限快照，且不会自动规范化库内已有文件名。跨系统移动 LaTeX 项目请先在源平台使用 `latex_portable_copy`（先 `latex_portability` 检查）；恢复项目登记后用 `latex_project_update` 的 `migrate:true` 保留自审与源码历史。
- **不是运行中系统的在线热备。** 请先停止写入任务。已上线的备份/恢复命令不会修改运行中的 DSH 配置，也不会自动刷新已打开的页面。
- 手工复制后只修改 state 目录名、只改信封 `library` 而不重算 `revision`，或只改 `libraryHash` 而不更新快照 ID/请求键，都会让记录校验失败。请使用上面的备份后恢复到新路径，不要手工改这些字段。

## 恢复后的最小检查

1. 启动 DSH，打开新资料库，确认文献数与受管 PDF 可读。
2. 打开有批注/阅读位置的论文，确认批注随 PDF 保留，阅读位置、草稿和语言记录可读。
3. 打开曾使用“放进主输入框/引用批注”的论文，确认旧引用快照可显示；不同路径下新建的论文会话使用新的 DSH 会话 ID。
4. 确认外部源目录已重新登记并扫描，外部索引状态符合预期。
