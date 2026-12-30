# GitHub 与 npm 发布流程

仓库提供统一的发布脚本 `scripts/release.mjs`（命令 `npm run release`）和仅手动触发的 GitHub Actions 工作流 `.github/workflows/release.yml`，把「直接推代码」「打 tag + 同步 GitHub Release」「发布 npm」拆成可独立组合的选择项。

## 1. 三种常用方式

| 场景 | 命令 | 行为 |
| --- | --- | --- |
| 默认：只推代码 | `npm run release` | 仅执行 `git push origin HEAD:refs/heads/<当前分支>`，不打 tag、不建 Release、不发 npm |
| 打 tag + 同步 Release（不发 npm） | `npm run release -- --release` | 本地推分支、打 `v<version>` tag 并推送，再用已登录的 `gh` 创建或同步 GitHub Release（已有则更新标题与说明） |
| 打 tag + Release + 发 npm（免本地 npm challenge） | `npm run release -- --release --npm` | 本地推分支后触发 GitHub Actions，云端依次完成 **发 npm → 打 tag → 同步 Release**；本地完全不需要 npm 登录、OTP 或浏览器验证 |

更多组合：

```sh
# 交互式菜单（TTY 下询问选择默认推送 / tag+Release / tag+Release+云端 npm 等）
npm run release -- --interactive

# 只打 tag，不建 GitHub Release
npm run release -- --tag

# 只云端发布 npm，不打 tag、不建 Release
npm run release -- --npm

# 触发云端发布后本地等待执行完并检查成败
npm run release -- --release --npm --watch

# 本地直接 npm publish（明确希望使用本机 npm 登录态时才用，支持 --otp）
npm run release -- --release --npm --npm-mode=local

# 安全暂存模式（stage）：CI 上传 Staged Packages，稍后在 npm 网页 Approve 过 2FA 上线
npm run release -- --release --npm --npm-strategy=stage

# 只看计划与参数，不做任何远端写操作
npm run release -- --release --npm --dry-run
```

常用可选参数：`--tag-name <tag>`（自定义 tag 名，隐含 `--tag`）、`--npm-strategy=direct|stage`（或简写 `--npm-stage`）、`--dist-tag <tag>`（默认 `latest`）、`--branch <name>`（目标分支）、`--title`、`--notes-file <path>`、`--draft`、`--prerelease`、`--force-tag`（允许移动已存在 tag，慎用）、`--skip-push`（不推分支）。完整列表见 `npm run release -- --help`。

## 2. 为什么 npm 发布不需要过本地 challenge

npm 本体对 2FA / WebAuthn / 浏览器 challenge 的要求只发生在**本地 CLI 登录或交互式发布**时。本流程把 npm 发布放到 GitHub Actions 里执行，支持两种云端免本地交互的认证方式（按优先级自动选择）：

1. **npm Trusted Publishing（推荐，OIDC 免 token）**：npm 官方信任 GitHub Actions 签发的短期 OIDC 身份令牌。每次发布由 GitHub 与 npm 交换临时凭证，**没有长期 token 过期问题，也不要求本地 `npm login`，也不会弹出本地 OTP challenge**。工作流同时开启 `--provenance`，发布页会带源码出处证明。
2. **`NPM_TOKEN` GitHub Secret 兜底**：如果在仓库 **Settings → Secrets and variables → Actions** 中配置了名为 `NPM_TOKEN` 的 Secret，工作流自动改用该 token 发布（建议用开启 **Bypass 2FA** 的 Granular Access Token / automation token）。Secret 值不会写进仓库文件，只以环境变量占位符传给 npm。

触发工作流的本地命令只依赖 `git` 和已登录的 `gh` CLI（本机已通过 GitHub 认证），不调用本地 npm 认证。

## 3. 一次性网页配置（约 1 分钟，之后永久免登录发 npm）

`release.yml` 推送到 GitHub 默认分支 `main` 后，在浏览器里配置一次 Trusted Publisher（用网页登录 npm 即可，不涉及本地 CLI challenge）：

1. 打开 `https://www.npmjs.com/package/@mappedinfo/dsh-paper-library` → **Settings**（包设置，不是个人设置）。
2. 找到 **Trusted Publishers**（或 **Publishing access → GitHub Actions** 区域）→ 选择 **GitHub Actions**。
3. 填入：
   - **Organization or user**：`Mappedinfo`
   - **Repository**：`dsh-paper-library`
   - **Workflow filename**：`release.yml`（只填文件名，不要带 `.github/workflows/` 路径）
   - **Environment**：**留空**（本工作流未声明 `environment`，填了反而会因环境名不匹配失败）
4. 保存即可。之后运行 `npm run release -- --release --npm`（或在 GitHub 网页 **Actions → 发布与版本同步 → Run workflow** 手动勾选参数）即可免 token 发 npm。

如果暂时不想配置 Trusted Publisher，也可以在 GitHub 仓库 **Settings → Secrets and variables → Actions → New repository secret** 添加名称 `NPM_TOKEN` 的自动化令牌，同样绕过本地 challenge（注意：若包级 Publishing access 设为「Disallow tokens」或账号令牌策略收紧，长期 token 直发可能受 npm 后续政策限制，Trusted Publishing OIDC 才是官方长期方向）。

### Allowed actions（允许的操作）怎么勾选？

在 npm Trusted Publisher 设置里，**`npm stage publish` 始终允许、无法关闭**，另外两个复选框相互独立（参考 [npm Trusted Publishers 官方说明](https://docs.npmjs.com/trusted-publishers/) 与 [npm stage 命令参考](https://docs.npmjs.com/cli/v11/commands/npm-stage/)）：

- **Allow `npm publish`（允许直接发布）**：勾选后该可信发布者可以在 CI 里直接 `npm publish` 上线。npm 在勾选时显示的 `Not recommended...` **不是错误**，而是 npm 安全团队的官方建议——提醒你把「2FA 人工把关」放到发布最后一步（staged publishing），避免无人值守脚本直接产出公开版本。
- **Allow `npm dist-tag`（允许管理分发标签）**：允许 OIDC 短期令牌额外执行 `npm dist-tag` 命令（需 npm CLI ≥ 11.21.0）。**日常发布两个模式都不需要勾它**：staged 包的分发标签在 `npm stage publish --tag` 时就已固定（不可变），approve 时自动打上该标签（默认 `latest`），无需 CI 再单独跑 `npm dist-tag`。

对应到我们脚本的两种上传策略（`--npm-strategy=direct|stage`）：

| 你想要的效果 | npm 网页 Allowed actions 勾选 | 发布命令 | 过程与把关点 |
| --- | --- | --- | --- |
| **直发上线（零人工步骤）**：一次命令后包直接可 `npm install`，无本地 challenge、无网页审批 | 勾 `npm publish`；`npm dist-tag` **不勾** | `npm run release -- --release --npm`（默认 `direct`） | CI 用 OIDC `npm publish --provenance` 直接发布并打 `latest`，随后打 tag 和同步 GitHub Release |
| **安全暂存上线（npm 官方推荐）**：CI 全自动打包上传但不直接公开，人审把关 | `npm publish` **不勾**（保持默认只允许 stage 即可）；`npm dist-tag` **不勾** | `npm run release -- --release --npm --npm-strategy=stage`（或简写 `--npm-stage`） | CI 用 OIDC `npm stage publish --tag latest --provenance` 上传到 **Staged Packages**（这一步 CI 全程零 2FA），随后打 tag 和同步 GitHub Release；你在 **npmjs.com → Staged Packages 标签页**点 **Approve** 过一次 2FA 后版本公开上线 |

补充细节：

- `npm stage approve`（或网页 Approve）**按 npm 官方设计必须过一次维护者 2FA**——它属于「人到场确认发布」的安全闸门，而不是本地配置问题。脚本上传暂存后会自动查询并打印对应的 `stage-id` 与审批入口，省去手动查找。
- staged 包的 dist-tag 在 stage 时固定，不能事后修改：如果需要换 tag（例如先发 `beta` 再改 `latest`），应使用 `--dist-tag beta` 单独 stage/发布预发布版本；semver 预发布号（如 `0.7.3-beta.1`）npm 强制要求显式指定非 `latest` 的 `--dist-tag`。
- `npm stage` 子命令要求 **npm CLI ≥ 11.15.0**（CI workflow 每次发布前都会安装 `npm@latest` 并做版本校验；本机若要执行 `npm stage approve` 也请确保本机 `npm --version` ≥ 11.15.0，否则直接用 npmjs.com 网页 Approve 最省事）。

## 4. 安全边界、顺序与幂等

- **不会误发**：`release.yml` 只有 `workflow_dispatch` 触发器，没有 `push` 触发器。普通 `git push`、`npm run release` 默认模式、合并 PR 都不会触发任何 tag / Release / npm 发布。脚本云端触发通过 `gh workflow run release.yml --ref <branch> --json` 传递布尔型输入（stdin JSON，避免字符串类型歧义）。
- **发布顺序**：先推分支并构建验证 → 若勾选 npm 先 `npm publish` → 再创建并推送 tag → 最后同步 GitHub Release。npm 发布失败时不会先留下「已公开 Release 但 npm 没包」的半成品状态。
- **版本一致性**：脚本核对 `package.json` 与 `package-lock.json` 根版本一致，并支持 `--expect-version` 断言；tag / 分支名只接受白名单字符，拒绝 shell 元字符与非法 ref 字符。
- **tag 防覆盖**：本地或远端同名 tag 已指向当前 `HEAD` 时自动跳过创建/推送（幂等）；指向不同提交时明确报错，除非显式传 `--force-tag`。
- **Release 说明**：默认从 `CHANGELOG.md` 提取 `## v<version>` 或 `## <version>` 段落正文并附安装命令；已有 Release 用 `gh release edit` 原地同步标题与说明，不重复创建。
- **npm 防覆盖**：发布前先查询 registry，若 `package.json` 的版本已存在于 npm，则打印提示并幂等跳过 `npm publish`，继续完成后续 tag / Release 同步（适合上次 npm 成功但后续步骤失败后的重跑）。
