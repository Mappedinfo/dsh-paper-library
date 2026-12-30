#!/usr/bin/env node
/**
 * Unified release helper for Paper Library.
 *
 * Default (`npm run release` or `node scripts/release.mjs`): push current branch only.
 * Explicit flags opt into tag creation, GitHub Release sync and npm publication.
 * `--npm` defaults to `--npm-mode=ci` (GitHub Actions via `gh workflow run`), so npm
 * publishing runs on GitHub-hosted OIDC (Trusted Publishing) or NPM_TOKEN and never
 * triggers a local npm login / OTP challenge on the caller's machine.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline/promises';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const WORKFLOW_FILE = 'release.yml';
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

export function parseReleaseArgs(argv = []) {
  const { values } = parseArgs({
    args: argv,
    allowNegative: true,
    options: {
      branch: { type: 'string' },
      'skip-push': { type: 'boolean', default: false },
      tag: { type: 'boolean', default: false },
      'tag-name': { type: 'string' },
      release: { type: 'boolean', default: false },
      title: { type: 'string' },
      'notes-file': { type: 'string' },
      draft: { type: 'boolean', default: false },
      prerelease: { type: 'boolean', default: false },
      npm: { type: 'boolean', default: false },
      'npm-mode': { type: 'string' },
      'npm-strategy': { type: 'string' },
      'npm-stage': { type: 'boolean', default: false },
      'dist-tag': { type: 'string' },
      otp: { type: 'string' },
      provenance: { type: 'boolean', default: false },
      watch: { type: 'boolean', default: false },
      'force-tag': { type: 'boolean', default: false },
      'expect-version': { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      interactive: { type: 'boolean', default: false },
      'in-ci': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  const npmMode = values['npm-mode'] || 'ci';
  if (!['ci', 'local'].includes(npmMode)) {
    throw new Error(`--npm-mode 必须是 ci 或 local，收到：${npmMode}`);
  }
  const release = Boolean(values.release);
  const tag = Boolean(values.tag || release || values['tag-name']);
  const npm = Boolean(values.npm);
  const otp = values.otp || '';
  if (otp && !npm) throw new Error('--otp 仅在同时指定 --npm 时有效。');
  if (otp && npmMode !== 'local') throw new Error('--otp 仅用于本地 npm 发布（--npm-mode=local）；CI 模式在云端使用 OIDC / NPM_TOKEN，无需 OTP。');
  const npmStrategy = values['npm-stage'] ? 'stage' : (values['npm-strategy'] || 'direct');
  if (!['direct', 'stage'].includes(npmStrategy)) {
    throw new Error(`--npm-strategy 必须是 direct 或 stage，收到：${npmStrategy}`);
  }
  const distTag = values['dist-tag'] || 'latest';
  if (!isValidDistTag(distTag)) throw new Error(`非法 npm dist-tag（不能是数字开头或 semver 版本号）：${distTag}`);
  const useCiDispatch = npm && npmMode === 'ci' && !values['in-ci'];
  return {
    branch: values.branch || '',
    skipPush: Boolean(values['skip-push']),
    tag,
    tagName: values['tag-name'] || '',
    release,
    title: values.title || '',
    notesFile: values['notes-file'] || '',
    draft: Boolean(values.draft),
    prerelease: Boolean(values.prerelease),
    npm,
    npmMode,
    npmStrategy,
    distTag,
    useCiDispatch,
    otp,
    provenance: Boolean(values.provenance || values['in-ci']),
    watch: Boolean(values.watch),
    forceTag: Boolean(values['force-tag']),
    expectVersion: values['expect-version'] || '',
    dryRun: Boolean(values['dry-run']),
    interactive: Boolean(values.interactive),
    inCi: Boolean(values['in-ci']),
    help: Boolean(values.help),
  };
}

export function isValidDistTag(tag) {
  return typeof tag === 'string' && /^[A-Za-z][A-Za-z0-9._-]{0,63}$/.test(tag)
    && !SEMVER_RE.test(tag) && !/^v?\d+\.\d+\.\d+/.test(tag);
}

export function isValidTagName(tag) {
  return typeof tag === 'string' && tag.length > 0 && tag.length <= 200
    && /^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(tag)
    && !tag.includes('..') && !tag.includes('//') && !tag.endsWith('/') && !tag.endsWith('.')
    && !tag.split('/').some(part => !part || part.endsWith('.lock'));
}

export function extractChangelogNotes(markdown, version) {
  if (typeof markdown !== 'string') return null;
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const headingRe = new RegExp(`^##\\s+v?${version.replaceAll('.', '\\.')}(?:\\s|$|—|-)`);
  const start = lines.findIndex(line => headingRe.test(line));
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^##\s+/.test(lines[i])) { end = i; break; }
  }
  const body = lines.slice(start + 1, end).join('\n').trim();
  return body || null;
}

export function defaultReleaseNotes(version, notesBody) {
  const body = notesBody?.trim() || '详见仓库提交记录与完整文档。';
  return `${body}\n\n---\n\n安装或升级：\n\n\`\`\`sh\nnpm install @mappedinfo/dsh-paper-library@${version}\n\`\`\`\n`;
}

export function validateReleaseOptions(opts, pkg, lockVersion) {
  const version = pkg.version;
  if (!SEMVER_RE.test(version)) throw new Error(`package.json 版本号不是合法语义化版本：${version}`);
  if (lockVersion && lockVersion !== version) {
    throw new Error(`package-lock.json 根版本（${lockVersion}）与 package.json（${version}）不一致，请先运行 npm version。`);
  }
  if (opts.expectVersion && opts.expectVersion !== version) {
    throw new Error(`期望发布版本 ${opts.expectVersion} 与 package.json 版本 ${version} 不一致。`);
  }
  const tagName = opts.tagName || `v${version}`;
  if (!isValidTagName(tagName)) throw new Error(`非法 Git tag 名称：${tagName}`);
  if (opts.branch && !isValidTagName(opts.branch)) throw new Error(`非法分支名称：${opts.branch}`);
  return { version, tagName };
}

export function buildReleasePlan(opts, context) {
  const { version, tagName } = validateReleaseOptions(opts, context.pkg, context.lockVersion);
  const branch = opts.branch || context.currentBranch || 'main';
  const title = opts.title || `Paper Library v${version}`;
  const notes = defaultReleaseNotes(version, context.notes);
  const tagTargetSteps = [];
  if (opts.npm && (opts.npmMode === 'local' || opts.inCi)) {
    const strategy = opts.npmStrategy || 'direct';
    const distTag = opts.distTag || 'latest';
    const publishArgs = strategy === 'stage'
      ? ['stage', 'publish', '--access', 'public', '--tag', distTag]
      : ['publish', '--access', 'public', ...(distTag !== 'latest' ? ['--tag', distTag] : [])];
    if (opts.provenance || opts.inCi) publishArgs.push('--provenance');
    if (opts.otp && strategy === 'direct') publishArgs.push('--otp', opts.otp);
    const modeLabel = opts.npmMode === 'local' && !opts.inCi ? '本地 npm 凭证' : 'CI 云端 OIDC / NPM_TOKEN';
    const strategyLabel = strategy === 'stage' ? `上传 Staged Packages（tag=${distTag}，稍后网页 Approve 过一次 2FA 上线）` : `直发上线（tag=${distTag}，免人工审批）`;
    tagTargetSteps.push({ kind: 'publish-npm', label: `npm ${version} ${strategyLabel}（${modeLabel}）`, args: publishArgs, version, strategy, distTag });
  }
  if (opts.tag || opts.release) {
    tagTargetSteps.push({ kind: 'ensure-tag', label: `创建并推送 tag ${tagName}`, tag: tagName, forceTag: opts.forceTag });
  }
  if (opts.release) {
    tagTargetSteps.push({
      kind: 'sync-release',
      label: `同步 GitHub Release ${tagName}（${opts.draft ? '草稿' : opts.prerelease ? '预发布' : '正式'}）`,
      tag: tagName, title, notes, draft: opts.draft, prerelease: opts.prerelease,
    });
  }

  if (opts.useCiDispatch) {
    const inputs = {
      version,
      tag_name: opts.tagName || '',
      create_tag: Boolean(opts.tag || opts.release),
      create_release: Boolean(opts.release),
      publish_npm: true,
      npm_strategy: opts.npmStrategy || 'direct',
      dist_tag: opts.distTag || 'latest',
      force_tag: Boolean(opts.forceTag),
      draft: Boolean(opts.draft),
      prerelease: Boolean(opts.prerelease),
    };
    const steps = [];
    if (!opts.skipPush) {
      steps.push({ kind: 'push-branch', label: `推送当前提交到远端分支 ${branch}`, branch });
    }
    steps.push({
      kind: 'dispatch-ci',
      label: `触发 GitHub Actions ${WORKFLOW_FILE}（create_tag=${inputs.create_tag}, create_release=${inputs.create_release}, publish_npm=true）——本地无需 npm 登录或 OTP`,
      branch, inputs,
    });
    if (opts.watch) steps.push({ kind: 'watch-ci', label: '等待 GitHub Actions 发布工作流完成', branch });
    return { mode: 'ci-dispatch', branch, version, tagName, title, steps };
  }

  const steps = [];
  if (!opts.skipPush && !opts.inCi) {
    steps.push({ kind: 'push-branch', label: `推送当前提交到远端分支 ${branch}`, branch });
  }
  steps.push(...tagTargetSteps);
  return { mode: opts.inCi ? 'ci-runner' : 'local', branch, version, tagName, title, steps };
}

function npmCommand(args) {
  const npmExec = process.env.npm_execpath;
  if (npmExec && existsSync(npmExec)) return { file: process.execPath, args: [npmExec, ...args] };
  if (process.platform === 'win32') {
    const safe = args.map(a => (/^[A-Za-z0-9@/._+=:-]+$/.test(a) ? a : `"${a.replaceAll('"', '')}"`));
    return { file: process.env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', `npm ${safe.join(' ')}`] };
  }
  return { file: 'npm', args };
}

function git(args, options = {}) {
  const out = execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: options.stdio || ['ignore', 'pipe', 'pipe'], input: options.input, maxBuffer: 16 * 1024 * 1024 });
  return typeof out === 'string' ? out.trim() : '';
}

export function ghWorkflowInputs(inputs) {
  // gh workflow run --json unmarshals stdin values into Go string fields;
  // GitHub's REST API then coerces "true"/"false" into boolean workflow inputs.
  return Object.fromEntries(Object.entries(inputs).map(([key, value]) => [key, typeof value === 'string' ? value : String(value)]));
}

function runVisible(cmd, args, options = {}) {
  const result = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', env: options.env || process.env, input: options.input });
  if (result.error) throw new Error(`${cmd} 启动失败：${result.error.message}`);
  if (result.status !== 0) throw new Error(`${cmd} ${args.join(' ')} 退出码 ${result.status}`);
}

function runNpm(args) {
  const { file, args: full } = npmCommand(args);
  const result = spawnSync(file, full, { cwd: root, stdio: ['inherit', 'pipe', 'pipe'], encoding: 'utf8', env: process.env, maxBuffer: 32 * 1024 * 1024 });
  const out = `${result.stdout || ''}${result.stderr || ''}`;
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw new Error(`npm 启动失败：${result.error.message}`);
  if (result.status !== 0) throw new Error(`npm ${args.join(' ')} 退出码 ${result.status}`);
  return out;
}

function tryGit(args) {
  try { return git(args); } catch { return null; }
}

function remoteTagCommit(tag) {
  const out = git(['ls-remote', '--tags', 'origin', `refs/tags/${tag}`, `refs/tags/${tag}^{}`]);
  if (!out) return null;
  let tagObj = null, commit = null;
  for (const line of out.split('\n')) {
    const [sha, ref] = line.split(/\s+/);
    if (ref.endsWith('^{}')) commit = sha; else tagObj = sha;
  }
  return commit || tagObj;
}

function runPlanSteps(plan, opts) {
  for (const step of plan.steps) {
    console.log(`\n▶ ${step.label}`);
    if (step.kind === 'push-branch') {
      git(['push', 'origin', `HEAD:refs/heads/${step.branch}`], { stdio: 'inherit' });
    } else if (step.kind === 'publish-npm') {
      const published = tryNpmPublishedVersion(opts, plan.version);
      if (published) {
        console.log(`npm 已存在 @mappedinfo/dsh-paper-library@${published}，幂等跳过重复发布（npm 不支持覆盖已发布版本）。`);
        continue;
      }
      if (opts.inCi && process.env.NODE_AUTH_TOKEN) {
        console.log('使用 GitHub Secret NPM_TOKEN 发布（automation token / 配置已跳过本地交互）。');
      } else if (opts.inCi) {
        console.log('未设置 NPM_TOKEN，使用 npm Trusted Publishing（OIDC + provenance）发布。');
      }
      const npmOut = runNpm(step.args);
      if (step.strategy === 'stage') {
        let stageId = (npmOut.match(/staged with id\s+([0-9a-f-]{36})/i) || [])[1] || '';
        if (!stageId) {
          try {
            const { file, args } = npmCommand(['stage', 'list', '@mappedinfo/dsh-paper-library', '--json']);
            const raw = execFileSync(file, args, { cwd: root, encoding: 'utf8', timeout: 30000 });
            const list = JSON.parse(raw.slice(raw.indexOf('[')));
            const hit = (Array.isArray(list) ? list : []).find(item => String(item.version || '') === plan.version);
            stageId = hit?.id || hit?.stageId || hit?.stage_id || '';
          } catch { /* OIDC short-lived tokens cannot call npm stage list; stage-id already parsed from publish output */ }
        }
        console.log('\n✔ npm 暂存包上传成功（CI 全程零 2FA / 零本地 challenge）。');
        console.log('下一步上线：打开 npmjs.com 包页面或账号设置的 Staged Packages 标签页，点击该版本的 Approve 并过一次 2FA 即可公开；');
        console.log(stageId
          ? `或在已登录本机（npm CLI ≥ 11.15.0）执行：npm stage approve ${stageId}`
          : '也可在 Staged Packages 列表查看 stage-id 后执行：npm stage approve <stage-id>（需 npm CLI ≥ 11.15.0）。');
      }
    } else if (step.kind === 'ensure-tag') {
      const headSha = git(['rev-parse', 'HEAD']);
      const localSha = tryGit(['rev-parse', `refs/tags/${step.tag}^{}`]) || tryGit(['rev-parse', `refs/tags/${step.tag}`]);
      if (!localSha || step.forceTag && localSha !== headSha) {
        if (localSha) git(['tag', '-d', step.tag], { stdio: 'ignore' });
        git(['tag', '-a', step.tag, '-m', `Paper Library ${plan.version}`], { stdio: 'inherit' });
      }
      const localCommit = git(['rev-parse', `refs/tags/${step.tag}^{}`]);
      if (localCommit !== headSha && !step.forceTag) {
        throw new Error(`本地 tag ${step.tag} 已存在并指向 ${localCommit.slice(0, 12)}，与当前 HEAD ${headSha.slice(0, 12)} 不同。如需移动 tag 请显式加 --force-tag。`);
      }
      const remoteCommit = remoteTagCommit(step.tag);
      if (remoteCommit && remoteCommit !== localCommit && !step.forceTag) {
        throw new Error(`远端 tag ${step.tag} 已存在且指向 ${remoteCommit.slice(0, 12)}，与当前 HEAD ${localCommit.slice(0, 12)} 不同。如需移动 tag 请显式加 --force-tag。`);
      }
      if (remoteCommit === localCommit) {
        console.log(`远端 tag ${step.tag} 已指向 ${localCommit.slice(0, 12)}，幂等跳过推送。`);
      } else {
        const pushArgs = step.forceTag ? ['push', '--force', 'origin', `refs/tags/${step.tag}`] : ['push', 'origin', `refs/tags/${step.tag}`];
        git(pushArgs, { stdio: 'inherit' });
      }
    } else if (step.kind === 'sync-release') {
      const existing = spawnSync('gh', ['release', 'view', step.tag, '--json', 'tagName'], { cwd: root, stdio: 'pipe', encoding: 'utf8' });
      if (existing.status === 0) {
        const editArgs = ['release', 'edit', step.tag, '--title', step.title, '--notes-file', '-', '--draft=' + String(step.draft), '--prerelease=' + String(step.prerelease)];
        if (!step.draft && !step.prerelease) editArgs.push('--latest');
        runVisibleWithInput('gh', editArgs, step.notes);
        console.log(`已更新现有 GitHub Release ${step.tag} 的标题与发布说明。`);
      } else {
        const createArgs = ['release', 'create', step.tag, '--title', step.title, '--notes-file', '-', '--target', git(['rev-parse', 'HEAD'])];
        if (step.draft) createArgs.push('--draft');
        if (step.prerelease) createArgs.push('--prerelease');
        runVisibleWithInput('gh', createArgs, step.notes);
        console.log(`已创建 GitHub Release ${step.tag}。`);
      }
    } else if (step.kind === 'dispatch-ci') {
      const output = execFileSync('gh', ['workflow', 'run', WORKFLOW_FILE, '--ref', step.branch, '--json'], {
        cwd: root, input: JSON.stringify(ghWorkflowInputs(step.inputs)), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 8 * 1024 * 1024,
      }).trim();
      console.log(output || `已触发 ${WORKFLOW_FILE}。`);
      try {
        const runs = JSON.parse(execFileSync('gh', ['run', 'list', '--workflow', WORKFLOW_FILE, '--event', 'workflow_dispatch', '--limit', '1', '--json', 'databaseId,url,createdAt'], { cwd: root, encoding: 'utf8' }));
        if (runs[0]?.url) console.log(`工作流运行：${runs[0].url}`);
      } catch { /* URL best-effort only */ }
    } else if (step.kind === 'watch-ci') {
      const deadline = Date.now() + 45000;
      let run = null;
      while (Date.now() < deadline && !run) {
        const list = JSON.parse(execFileSync('gh', ['run', 'list', '--workflow', WORKFLOW_FILE, '--event', 'workflow_dispatch', '--branch', step.branch, '--limit', '5', '--json', 'databaseId,url,createdAt'], { cwd: root, encoding: 'utf8' }));
        const sorted = list.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
        run = sorted[0] || null;
        if (!run) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000);
      }
      if (!run) throw new Error(`45 秒内未找到 ${WORKFLOW_FILE} 的新运行记录，请稍后在 GitHub Actions 页面查看。`);
      console.log(`关注运行：${run.url}`);
      runVisible('gh', ['run', 'watch', String(run.databaseId), '--exit-status']);
    }
  }
}

function runVisibleWithInput(cmd, args, input) {
  const result = spawnSync(cmd, args, { cwd: root, input, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error || result.status !== 0) throw new Error(`${cmd} ${args.join(' ')} 失败：${result.error?.message || result.status}`);
}

function tryNpmPublishedVersion(opts, version) {
  try {
    const { file, args } = npmCommand(['view', `@mappedinfo/dsh-paper-library@${version}`, 'version']);
    const out = execFileSync(file, args, {
      cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30000,
    });
    return (out || '').trim() || null;
  } catch { return null; }
}

async function interactiveChoose(opts) {
  if (!opts.interactive) return opts;
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('--interactive 需要交互式终端；非交互环境请直接传 --tag / --release / --npm 参数。');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    console.log('请选择本次发布方式：');
    console.log('  1) 默认：只推送当前分支到 GitHub（不打 tag / Release / npm）');
    console.log('  2) 打 tag + 同步 GitHub Release（本地 gh 完成，不发 npm）');
    console.log('  3) 打 tag + 同步 GitHub Release + 云端直发 npm（需 Trusted Publisher 勾选 npm publish；零人工审批）');
    console.log('  4) 打 tag + 同步 GitHub Release + 本地发布 npm（需要本机 npm 已登录）');
    console.log('  5) 打 tag + 同步 GitHub Release + 云端 stage npm（npm 官方推荐安全模式：暂存后网页 Approve 过 2FA 上线）');
    const answer = (await rl.question('输入选项 [1]: ')).trim();
    if (answer === '2') return { ...opts, tag: true, release: true };
    if (answer === '3') return { ...opts, tag: true, release: true, npm: true, npmMode: 'ci', useCiDispatch: true };
    if (answer === '4') return { ...opts, tag: true, release: true, npm: true, npmMode: 'local', useCiDispatch: false };
    if (answer === '5') return { ...opts, tag: true, release: true, npm: true, npmMode: 'ci', npmStrategy: 'stage', useCiDispatch: true };
    return opts;
  } finally { rl.close(); }
}

export function renderHelp() {
  return `Paper Library 统一推送与发布脚本

默认（无参数）只推送当前分支到 GitHub，不打 tag、不同步 Release、不发 npm：
  npm run release

常用组合：
  # 只打 tag（默认 v<package.json version>）并推送 tag
  npm run release -- --tag

  # 打 tag + 同步 GitHub Release（幂等；Release 已存在则更新标题与说明）
  npm run release -- --release

  # 打 tag + 同步 Release + 云端发布 npm（推荐：GitHub Actions 执行，本地不过 npm challenge）
  npm run release -- --release --npm

  # 只想云端发 npm，不打 tag / 不建 Release
  npm run release -- --npm

  # 安全 stage 模式：CI 只上传 Staged Packages（无需 npm publish 权限），稍后网页 Approve 过 2FA 上线
  npm run release -- --release --npm --npm-strategy=stage

  # 本地直接 npm publish（走本机 npm 登录，可带 --otp）
  npm run release -- --npm --npm-mode=local

  # 交互式菜单选择
  npm run release -- --interactive

选项：
  --branch <name>        目标分支（默认当前分支）
  --skip-push            不推送分支（要求远端分支已包含当前 HEAD 时才建议用于 tag）
  --tag                  打 tag 并推送（默认 v<version>）
  --tag-name <tag>       自定义 tag 名（隐含 --tag）
  --release              创建或同步 GitHub Release（隐含 --tag；说明默认取 CHANGELOG 对应版本段）
  --title <text>         Release 标题（默认 "Paper Library v<version>"）
  --notes-file <path>    自定义 Release 说明 Markdown 文件
  --draft / --prerelease Release 标记为草稿 / 预发布
  --npm                  同时发布 npm
  --npm-mode <ci|local>  npm 发布方式：ci（默认，GitHub Actions 云端执行）或 local（本机 npm publish）
  --npm-strategy <m>     npm 上传策略：direct（默认，npm publish 直发）或 stage（npm stage publish 暂存后人工 Approve）
  --npm-stage            等价于 --npm-strategy=stage
  --dist-tag <tag>       npm 分发标签（默认 latest；预发布可传 beta，非 semver 版本必填）
  --otp <code>           本地 npm 发布时附带的一次性验证码（--npm-mode=local）
  --provenance           本地发布也生成 provenance（CI 模式默认开启）
  --watch                --npm-mode=ci 触发后等待 GitHub Actions 完成并检查退出状态
  --force-tag            允许移动已存在但指向不同提交的 tag（慎用）
  --expect-version <v>   断言 package.json 版本等于 <v>（用于 CI 校验）
  --dry-run              只输出计划与将执行的命令，不做任何远端写操作
  --interactive          在 TTY 终端弹出选项菜单
  -h, --help             显示本帮助
`;
}

async function main() {
  let opts = parseReleaseArgs(process.argv.slice(2));
  if (opts.help) { console.log(renderHelp()); return; }
  opts = await interactiveChoose(opts);

  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
  const currentBranch = tryGit(['rev-parse', '--abbrev-ref', 'HEAD']) || 'main';
  const { version, tagName } = validateReleaseOptions(opts, pkg, lock.packages?.['']?.version || lock.version);
  const branch = opts.branch || currentBranch;

  let notesBody = null;
  if (opts.notesFile) notesBody = readFileSync(resolve(opts.notesFile), 'utf8');
  else notesBody = extractChangelogNotes(readFileSync(join(root, 'CHANGELOG.md'), 'utf8'), version);
  const notes = notesBody;

  if (opts.inCi && (opts.npm || opts.tag || opts.release)) {
    git(['fetch', 'origin', '--tags'], { stdio: 'ignore' });
  }

  const plan = buildReleasePlan(opts, { pkg, lockVersion: lock.packages?.['']?.version || lock.version, currentBranch, notes });

  console.log(`发布计划（mode=${plan.mode}，version=${plan.version}，tag=${plan.tagName}，branch=${branch}）`);
  if (!opts.notesFile && !notesBody) console.log('提示：CHANGELOG.md 未找到对应版本段落，将使用默认 Release 说明。');
  for (const [index, step] of plan.steps.entries()) console.log(`  ${index + 1}. ${step.label}`);

  if (opts.dryRun) {
    console.log('\n[dry-run] 未执行任何写远端命令。计划步骤详情：');
    console.log(JSON.stringify(plan.steps.map(({ notes: _notes, ...rest }) => rest), null, 2));
    return;
  }

  // Pre-check npm registry state before any tag/release is written so obvious conflicts fail fast.
  if (opts.npm && !opts.useCiDispatch) {
    const already = tryNpmPublishedVersion(opts, version);
    if (already) console.log(`预检：npm 已存在 ${version}，发布步骤将幂等跳过并继续同步 tag / Release（若需要）。`);
  }

  try {
    runPlanSteps(plan, opts);
  } catch (error) {
    console.error(`\n发布流程中断：${error.message}`);
    console.error('已完成的前序步骤均已落盘；本脚本幂等，可修复问题后重跑同一命令（重复 tag / Release / 已发 npm 会自动跳过或同步）。');
    process.exitCode = 1;
    return;
  }
  console.log('\n✔ 所选发布步骤全部完成。');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message || error); process.exitCode = 1; });
}
