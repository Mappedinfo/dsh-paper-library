# 外部文献源：把数据同步服务同步来的论文纳入同一个地址

Paper Library 和数据同步服务**并列存在、可以各自独立安装**。没有任何一方依赖另一方：
论文仓库不安装、不调用、不读取同步服务的密钥，同步服务也只把文献库目录当成普通备份源之一。
两边通过一件事相连：论文仓库可以**按只读地址索引**同步服务已经维护好的 PDF 目录，
从而得到一个统一的论文访问地址。支持符号链接时使用链接；Windows 无法创建链接时可降级为
库内副本。插件不移动或删除同步目录里的原文件，首次写入前始终先提升为受管副本。

## 配置

两条路都可用，都不配置时插件行为与从前完全一致。

**部署配置**（`cordis.patch.yml`，可用环境变量）：

| 键 | 环境变量 | 说明 |
| --- | --- | --- |
| `externalSources` | `DSH_PAPER_LIBRARY_SOURCES` | 选择要索引的目录，最多 8 项（见下） |
| `syncConfig` | `DSH_PAPER_LIBRARY_SYNC_CONFIG` | 另一个同步服务自己的 JSON 配置文件的绝对路径；插件只读其中的目录列表 |

`externalSources` 的每一项是三种写法之一：

| 写法 | 含义 |
| --- | --- |
| `{"id":"archive","root":"/绝对/路径"}` | 直接索引这个目录 |
| `{"id":"sync-zotero-attachments"}` | 从同步服务配置里选中同 id 的目录（不必重复写路径） |
| `{"select":"all"}` | 索引同步服务维护的全部目录 |

**运行时设置**（插件设置卡 / DSH 设置 → 插件 → Paper Library）：

- `数据同步服务配置（可选）`：同步服务配置文件路径，填写后立即生效，留空表示不启用。
- `额外外部文献源`：JSON 数组文本，元素同上表，例如
  `[{"id":"sync-zotero-attachments"},{"id":"archive","root":"/Volumes/archive/papers"}]`。

设置里的值优先于部署配置，部署配置作为兜底，因此两条路可以同时存在。
`syncConfig` 指向的文件会按 mtime 缓存，改完不必重启；文件缺失、改格式或不可读时只报告原因，
不会让插件失效。

以 Vault Sync 为例，它自己的配置里已经列了每个同步源：

```jsonc
{ "sources": [ { "id": "zotero-attachments", "kind": "directory", "root": "/绝对/路径" } ] }
```

插件只把 `kind == "directory"` 的目录当成**候选**（跳过它自己的 `paper-library` 源），
候选按 `sync-<id>` 命名，并且**只有被选中才索引**——填 `{"select":"all"}` 或写具体的
`{"id":"sync-zotero-attachments"}`。工具 `library_sources` 会返回 `offered`：还有哪些候选
没被纳入，连同 id 一起给出，方便直接补一行。

位于 DSH home（`$DSH_HOME`，默认 `~/.dsh`）里的目录永远不会成为候选：那里是插件状态、
会话和缓存，不是论文。同一个目录只能有一个身份：已经按某个 id 索引过的根目录，再用
另一个 id 扫描会被拒绝并说明原因，避免把整批记录复制一份。

## 扫描与索引

工具 `library_sources` 只读状态；`library_sources_scan` 支持 `scan` 与 `prune`。
每次调用默认最多索引 200 个新文件（上限 2000），剩下的记为 `pending`，
再调一次即可续跑，因此几千篇文献可以分批完成，单次调用始终有界。

一次扫描只做三件事：

1. 遍历目录、读文件大小与 mtime；**不打开 PDF、不算哈希**，所以 4.6 GB 的目录也不会读满盘。
2. 对新增/变化的文件建一条目录记录（`papers`），元数据只来自**文件名**：
   `作者 - 年份 - 标题.pdf`、`年份 - 标题.pdf` 或纯标题，写进
   `parse.field_sources = synced-filename`、`parse.needs_review = true`，并打上「外部同步」标签。
   没有证据的字段（作者、年份、DOI、期刊）一律不猜、不填。
3. 在 `<书库>/external/<source>/<相对路径>` 建一个**只读访问地址**：优先原生符号链接；
   没有建链权限时自动把 PDF 复制到该位置。恢复快照里已有的普通文件或硬链接也可直接使用。
   每次扫描返回 `staged: {symlink, hardlink, copy}` 计数，并在条目
   `external_source.staged_mode` 记录该地址的类型。

未变化的文件由 `external_files` 里的 size/mtime 记录直接跳过（符号链接核对目标，
副本核对大小与修改时间，硬链接核对仍指向同一文件），所以第二次扫描是
「遍历 + 查表」而不是重新索引。没有建链权限时，未变化的库内副本同样跳过；源文件变化时
再重写副本。可复现的合成基准（2,000 个 PDF、17 个目录、
`scripts/benchmark-external.py`，回执 `docs/validation/external-scan.json`）：
首次索引 2,000 条约 0.7 秒，第二次扫描跳过 2,000 条约 0.05 秒，改名/消失/恢复各约
0.05 秒，目录 5.7 MB（约 2.8 KB/条）。真实同步目录的实测一致：425 个 PDF
（约 4.6 GB）首次分批索引每 200 条约 0.1–0.2 秒，增量重扫 425 条约 0.06 秒。
数字来自这两种本机运行，不是更大规模的估计。

索引开销与文件大小无关（不读内容），只与文件数量有关，因此 PDF 越大越划算。

## 单一访问地址

`<书库>/external/` 就是那个虚拟文件夹：

```
~/.local/share/dsh-paper-library/
├── catalog.sqlite3              目录：题录、图谱、草稿、FTS 索引
├── pdfs/                        受管副本（导入的、以及写过的同步论文）
├── external/
│   ├── README.md                自动生成的说明
│   ├── zotero-attachments/…     只读地址（通常为符号链接，Windows 可为库内副本）
│   └── cloudsync-academic/…     只读地址（通常为符号链接，Windows 可为库内副本）
└── backups/
```

阅读器、批注、自动整理和文件管理器读的都是同一个地址。
同步服务里的原文件仍然在原处，论文仓库只是多了一个入口。

## 写入策略：先复制，再修改

同步目录是**只读**的。第一次给同步论文写批注、改资料或写回 AI 回复时，插件先把该 PDF
复制到 `pdfs/`（原子替换、0755→0600 权限、校验 `%PDF-` 头），把目录记录的 `pdf_path`
改指向副本，然后才写入。因此：

- 同步服务「从不写入源目录」的承诺不被破坏，实测源文件字节不变；
- 论文仓库「不修改导入原件」的承诺同样成立；
- 能创建符号链接时，没有批注的论文不会复制到 `pdfs/`。Windows 无建链权限时，
  `external/` 中的只读副本会占用与源 PDF 相当的空间；首次写入仍会再生成 `pdfs/` 受管副本，
  之后一次扫描会为地址再补一份只读副本。需要控制体积时可以只保留受管副本并自行限制同步范围。

已复制（promoted）的记录在后续扫描中保持受管副本，不会被降级回符号链接或只读副本；
访问地址会在下次扫描时重新补上。

## Windows 与无符号链接权限

- `external_scan` 在 `os.symlink` 返回权限不足、不可用或不受支持时，改用
  `.stage-*` 临时文件把源 PDF 复制进 `external/`，再原子替换。扫描不会因此把文件标为失败，
  `staged.copy` 计数和条目的 `staged_mode:"copy"` 说明这次使用了降级路径。
- 从 macOS/Linux 快照迁移来的 `external/` 条目如果是普通文件或 NTFS 硬链接，读取器与
  `external_promote` 都接受；扫描会记录 `staged_mode` 为 `copy` 或 `hardlink`。硬链接只用于
  读取，批注、元数据写回和其他修改始终先复制到 `pdfs/`，不会通过硬链接改写同步源。
- 仅支持 WSL 的 reparse point 在 Windows 上可能显示为存在但无法读取。可读取源目录时，重新
  `external_scan` 会把这种地址替换为链接或库内副本。读取时，真正缺失的条目报
  `Synced PDF is missing...`；存在的目录或无法读取的平台专用链接报
  `Synced PDF is not a readable file...`，不再混称为文件丢失。
- 需要从外部地址转为受管副本时，`external_promote {id}` 是正式的逐篇入口；它复制源 PDF 并
  更新 `pdf_path` 与 `metadata.external_source.promoted_path`。`external_rebind` 的原子链接
  修复仍使用原生符号链接；无建链权限的环境应使用重新扫描或逐篇提升，而不是强行改写链接。
- 符号链接在整库备份时仍按原规则跳过；Windows 降级产生的库内普通副本是库内文件，会被
  整库备份包含。同步服务应排除 `external/**`，避免把库内副本再次当成源文件。

## 文件消失、改名与清理

- **消失**：记录与它的批注、图谱、笔记都保留，只删掉该受管地址（链接或库内副本），把
  `external_source.missing` 标为 `true`；文件回来后再次扫描即恢复。
- **改名**：同一目录、同一大小、唯一候选时按重命名处理，沿用原记录（不产生重复论文）。
- **`prune`**：只删除已经失效的受管地址，不删除任何目录记录。
- 库外路径永远无法进入索引：源根目录不能位于书库内部，符号链接目标也不会被跟随写入。

## 与备份/同步服务的边界

同步服务扫描目录时默认**不跟随符号链接**（Vault Sync 的
`tests/symlinks.test.mjs` 固定了这一点），所以 `external/` 里的链接不会被当成独立文件
重复上传；这些 PDF 在同步服务自己的目录源里已经有一份，各按各的路径备份一次。

需要在同步服务里排除 `external/**` 时也可以显式排除，但通常不必：
在支持符号链接的系统里 `external/` 只有链接；Windows 降级副本则确有内容，应排除。

## 显式修复旧索引链接（管理操作）

目录已经搬动时，不要直接把旧源的根目录换成另一层目录再扫描：相对路径改变会形成新记录，旧批注、笔记和阅读项目仍关联原来的论文 ID。

管理端的 `external_rebind` 接收明确映射，先预览，再以预览修订号执行。它只读索引元数据与目标文件 stat，不打开或计算 PDF 内容；保留 `paper_id`、引用键、私人笔记及其他关联。已经写过批注的 `pdfs/` 副本继续作为该记录的 PDF，不被源文件替代。未匹配的旧行原样保留，不把它们判为文件丢失。

使用现有索引选择唯一的「相对路径后缀 + 记录大小」候选：

```sh
uv run python scripts/rebind-external.py \
  --library /path/to/library \
  --index /path/to/paper-assets-index.json \
  --source legacy-source \
  --target-id paperassets \
  --target-root /path/to/PaperAssets
```

默认仅输出只读预览摘要。索引快照中已不存在、大小变化、路径不安全或不唯一的候选会单独计数，不进入修复。这个匹配依据不等于内容哈希核验；执行前仍需审阅目标目录和数量。确认预览后，在同一命令追加 `--apply-revision <预览的revision>`，才会执行写入。目录、索引行、论文元数据、目标 stat 或原链接身份变化时，旧修订号会拒绝执行。

底层 JSON 管理入口为：

```json
{
  "action": "external_rebind",
  "source": "legacy-source",
  "target_source": { "id": "paperassets", "root": "/path/to/PaperAssets" },
  "mappings": [
    { "paper_id": "existing-paper-id", "old_relative": "old/paper.pdf", "new_relative": "new/paper.pdf", "expected_size": 12345 }
  ],
  "apply": false
}
```

`apply: true` 另需 `expected_revision`。一次最多 2,000 条映射、2 MiB 请求；只用于 CLI／管理调用，浏览器不能提交该操作。新源 ID 必须与旧源不同，根目录及新路径不能被其他源或记录占用。执行不会新增论文 ID；之后扫描新源会复用已经迁入的记录。其他尚未匹配的历史记录，仍需保留待核查，不能据此承诺整个语料零重复。

执行持有库写锁和 SQLite 事务；新链接用 `symlink` 原子创建，任何后来出现的普通文件或链接都不会被覆盖。普通异常会回滚 SQL，并只撤销身份仍属于本次操作的链接；被他人替换的条目会保留并报告人工恢复。私有回执保存在 `<书库>/backups/external-rebind-<标识>.json`，权限为 `0600`，含旧源完整登记信息、原／目标路径、论文 ID、是否已有旧链接及是否保留受管副本。`--details` 会打印这些私人路径和 ID，只能在私人终端或受保护文件中使用，不要放入公开仓库。

### `prepared` 回执的人工恢复

文件系统链接与 SQLite 提交不构成断电级多文件事务。强杀、断电或回滚时发现他人替换的路径，可能留下 `prepared` 回执；这表示结果需要核对，不能单凭回执状态推断数据库是否提交。

1. 暂停本轮修复，不要先扫描、prune、重跑旧的 apply 或删除回执。保留当前草稿和已有受管 PDF。
2. 打开该私有回执，核对 `source_before`、`target_before` 及每条 `mappings` 的 `paper_id`、`old_staged`、`new_staged`、`old_target`、`new_target`、`old_link_present`。用 SQLite 的只读连接检查这些 ID 当前的 `external_files`、`papers.pdf_path` 与 `metadata.external_source`；不要读取 PDF 正文。
3. 若所有映射仍归旧源，SQL 已回滚：仅补建原先存在、目前确实缺少的旧链接，并人工确认哪些新链接确属此次操作后再处理。若全部已归目标源，按已提交状态补齐缺少的新链接。补建使用不会覆盖已有路径的 `os.symlink(target, path)`；普通文件、目标不同的链接或身份不明的条目一律保留，不能强制替换。
4. 若记录呈混合归属、受管副本路径变化或存在其他编辑，停止自动处理，结合回执和库备份逐条核对。不要重建论文 ID，不改 `pdfs/` 副本，不写源 PDF，也不要删除未匹配旧行。
5. 确认目录链接与当前数据库归属一致后，重新生成预览，审阅新的范围和修订号，再决定后续操作。

## 限制

- 索引不解析 PDF 内容，所以没有 DOI、摘要、期刊、页码；这些仍由既有的「补全资料」
  或自动整理按需补齐，补齐后的字段来源会单独记录。
- 文件名可能不含作者或年份（例如 `0112110v1.pdf`），这类记录的元数据就是文件名本身，
  保持 `needs_review`，不会被编造。
- 内容修改但大小与 mtime 都不变的文件不会被发现（没有哈希，这是性能上的取舍）。
- 源目录改名或移动会让旧记录标记为 `missing`；应先按上面的显式重绑定流程核对旧记录，再决定新源扫描范围，避免产生重复身份。
- Windows 回退副本额外占用磁盘，且同样不解析 PDF、不修改源文件。若源目录和库不在同一文件系统，
  跨系统快照还需保证目标平台能读取其中的链接；不能读取时，用源目录重新扫描回退为库内副本。
