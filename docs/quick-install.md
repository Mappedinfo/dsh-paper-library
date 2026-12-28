# 快速安装

> Paper Library 的最短安装路径。装好后请继续看[快速上手](quick-start.md)；源码安装、平台和工具链细节见[完整使用指南 · 安装与开发](guide.md#安装与开发)。

## 在 DSH 中安装

### 通过 DSH 界面

1. 打开侧栏的「插件」→「添加插件」。如果出现安装方式选择，点「安装第三方插件」。
2. 输入 npm 包名 `@mappedinfo/dsh-paper-library`，核对包名后确认安装。
3. 按界面提示启用插件或重启 DSH，然后打开右侧的「文献库 / Paper Library」。

### 通过命令行

适用于用 `dsh web` 启动的 DSH。在运行 DSH 的机器上确认 `dsh` 和 `pnpm` 可用，然后执行：

```sh
dsh plugin --profile web add @mappedinfo/dsh-paper-library
```

安装后重新启动原来的 Web 实例（`dsh web`）。如果平时用自定义 profile 启动，把命令里的 `web` 换成该 profile 的名称。

首次使用文献库时，插件会按需联网准备 Python 依赖。请在运行 DSH 的机器上准备 `uv` 或 Python 3.11 及以上版本。

## 安装 Chrome 剪藏扩展

1. 打开 `chrome://extensions`（Edge 为 `edge://extensions`），启用右上角的「开发者模式」。
2. 点击「加载已解压的扩展程序」，选择仓库里的 `chrome-extension/` 目录。
3. 建议把「Paper Library Clipper」固定到工具栏。

扩展默认通过已登录的本机 DSH 页面写入同一个资料库，不需要额外令牌；也可以运行 `npm run clip-server` 使用独立本地服务。详细连接方式和隐私边界见[扩展说明](../chrome-extension/README.md)。

## 从源码安装（开发）

适合要修改源码或试用当前 `main` 的情况。需要 Node `^22.19.0 || >=24`、Python `>=3.11`、`uv` 和本地已构建的 DeepSeek Harness。

```sh
git clone https://github.com/mappedinfo/dsh-paper-library.git
cd dsh-paper-library
npm ci --ignore-scripts --legacy-peer-deps
uv sync --locked
npm run build
node scripts/install-harness.mjs --harness /absolute/deepseek-harness --home /absolute/dsh-home --profile web
```

把示例中的路径替换为本地已构建的 Harness checkout 和目标 DSH 配置目录。源码更新与 npm 发版分别进行；升级时请核对 [CHANGELOG](../CHANGELOG.md)。

## 下一步

- [快速上手](quick-start.md)：导入第一篇论文、阅读批注并开始提问。
- [完整使用指南](guide.md)：按功能查阅所有细节。
- [文档首页](https://mappedinfo.github.io/dsh-paper-library/docs/)：可搜索的中英文文档站。
