# Quick install

> The shortest path to a working Paper Library. After installing, continue with [Quickstart](quick-start-en.md). For source installs, platforms and toolchain details, see the [full guide · Installation](guide-en.md#installation).

## Install in DSH

### From the DSH interface

1. Open **Plugins → Add plugin** in the sidebar. If asked to choose an installation method, select **Install a third-party plugin**.
2. Enter the npm package name `@mappedinfo/dsh-paper-library`, check it and confirm the installation.
3. Follow the prompt to enable the plugin or restart DSH, then open **Paper Library** in the right sidebar.

### From the command line

For a DSH instance started with `dsh web`, make sure `dsh` and `pnpm` are on your PATH, then run:

```sh
dsh plugin --profile web add @mappedinfo/dsh-paper-library
```

Restart your Web instance with `dsh web`. If you use a custom profile, replace `web` with its name.

On first use, Paper Library downloads its Python dependencies as needed. Have `uv` or Python 3.11 or later available on the machine running DSH.

## Chrome clipper extension

1. Open `chrome://extensions` (or `edge://extensions`), enable **Developer mode** and choose **Load unpacked**.
2. Select the repository's `chrome-extension/` directory.
3. Pin **Paper Library Clipper** to the toolbar.

By default the extension writes through an already signed-in local DSH page, so no extra token is needed. `npm run clip-server` starts a standalone loopback service instead. See the [extension guide](../chrome-extension/README.md) for connection and privacy details.

## Install from source (development)

Use this when changing the source or testing current `main`. Requirements: **Node `^22.19.0 || >=24`**, **Python `>=3.11`**, **uv**, and a locally built DeepSeek Harness checkout.

```sh
git clone https://github.com/mappedinfo/dsh-paper-library.git
cd dsh-paper-library
npm ci --ignore-scripts --legacy-peer-deps
uv sync --locked
npm run build
node scripts/install-harness.mjs --harness /absolute/deepseek-harness --home /absolute/dsh-home --profile web
```

Replace the example paths with your built Harness checkout and target DSH configuration directory. Source updates and npm releases are separate; check the [changelog](../CHANGELOG.md) when upgrading.

## Next steps

- [Quickstart](quick-start-en.md): import your first paper, annotate it and start asking questions.
- [Full user guide](guide-en.md): the complete feature reference.
- [English documentation home](https://mappedinfo.github.io/dsh-paper-library/docs/en/): searchable bilingual documentation.
