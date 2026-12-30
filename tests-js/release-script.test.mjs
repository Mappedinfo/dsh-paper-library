/** Release planner unit tests: offline pure functions and dry-run CLI (no remote writes). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import {
  parseReleaseArgs, validateReleaseOptions, buildReleasePlan, extractChangelogNotes, isValidTagName, ghWorkflowInputs,
} from '../scripts/release.mjs';

const pkg = { version: '1.2.3' };
const ctx = { pkg, lockVersion: '1.2.3', currentBranch: 'main', notes: '## Notes body\n\n- item' };

test('default release plan pushes branch only, with no tag, release or npm', () => {
  const opts = parseReleaseArgs([]);
  const plan = buildReleasePlan(opts, ctx);
  assert.equal(plan.mode, 'local');
  assert.deepEqual(plan.steps.map(s => s.kind), ['push-branch']);
  assert.equal(plan.steps[0].branch, 'main');
});

test('--tag and --release imply tag steps locally and sync release notes and flags', () => {
  const tagOnly = buildReleasePlan(parseReleaseArgs(['--tag']), ctx);
  assert.deepEqual(tagOnly.steps.map(s => s.kind), ['push-branch', 'ensure-tag']);
  assert.equal(tagOnly.tagName, 'v1.2.3');

  const releaseOnly = buildReleasePlan(parseReleaseArgs(['--release', '--draft']), ctx);
  assert.deepEqual(releaseOnly.steps.map(s => s.kind), ['push-branch', 'ensure-tag', 'sync-release']);
  const sync = releaseOnly.steps.at(-1);
  assert.equal(sync.draft, true);
  assert.match(sync.notes, /Notes body/);
  assert.match(sync.notes, /@mappedinfo\/dsh-paper-library@1\.2\.3/);
});

test('--npm defaults to CI dispatch so local machine never runs npm publish or auth challenge', () => {
  const npmOnly = buildReleasePlan(parseReleaseArgs(['--npm']), ctx);
  assert.equal(npmOnly.mode, 'ci-dispatch');
  const dispatch = npmOnly.steps.find(s => s.kind === 'dispatch-ci');
  assert.ok(dispatch);
  assert.deepEqual(dispatch.inputs, {
    version: '1.2.3', tag_name: '', create_tag: false, create_release: false, publish_npm: true,
    npm_strategy: 'direct', dist_tag: 'latest', force_tag: false, draft: false, prerelease: false,
  });

  const full = buildReleasePlan(parseReleaseArgs(['--release', '--npm', '--watch']), ctx);
  const fullDispatch = full.steps.find(s => s.kind === 'dispatch-ci');
  assert.equal(fullDispatch.inputs.create_tag, true);
  assert.equal(fullDispatch.inputs.create_release, true);
  assert.equal(fullDispatch.inputs.publish_npm, true);
  assert.ok(full.steps.some(s => s.kind === 'watch-ci'));
});

test('--npm-mode=local runs npm publish before tag and release and forwards otp/provenance', () => {
  const plan = buildReleasePlan(parseReleaseArgs(['--release', '--npm', '--npm-mode=local', '--otp', '123456', '--provenance']), ctx);
  assert.equal(plan.mode, 'local');
  assert.deepEqual(plan.steps.map(s => s.kind), ['push-branch', 'publish-npm', 'ensure-tag', 'sync-release']);
  const args = plan.steps[1].args;
  assert.ok(args.includes('--otp') && args.includes('123456'));
  assert.ok(args.includes('--provenance'));
});

test('--npm-strategy=stage runs npm stage publish with dist-tag and forwards inputs to CI dispatch', () => {
  const localStage = buildReleasePlan(parseReleaseArgs(['--npm', '--npm-mode=local', '--npm-strategy=stage', '--dist-tag', 'beta']), ctx);
  const step = localStage.steps.find(s => s.kind === 'publish-npm');
  assert.equal(step.strategy, 'stage');
  assert.deepEqual(step.args.slice(0, 2), ['stage', 'publish']);
  assert.ok(step.args.includes('--tag') && step.args.includes('beta'));

  const stageAlias = parseReleaseArgs(['--npm-stage']);
  assert.equal(stageAlias.npmStrategy, 'stage');
  const ciStage = buildReleasePlan(parseReleaseArgs(['--npm', '--npm-strategy=stage', '--dist-tag', 'beta']), ctx);
  const dispatch = ciStage.steps.find(s => s.kind === 'dispatch-ci');
  assert.equal(dispatch.inputs.npm_strategy, 'stage');
  assert.equal(dispatch.inputs.dist_tag, 'beta');
  assert.throws(() => parseReleaseArgs(['--dist-tag', '1.2.3']), /dist-tag/);
  assert.throws(() => parseReleaseArgs(['--npm-strategy', 'weird']), /direct 或 stage/);
});

test('--in-ci executes local steps inside runner without pushing branch or re-dispatching', () => {
  const plan = buildReleasePlan(parseReleaseArgs(['--in-ci', '--release', '--npm', '--npm-mode=ci']), ctx);
  assert.equal(plan.mode, 'ci-runner');
  assert.deepEqual(plan.steps.map(s => s.kind), ['publish-npm', 'ensure-tag', 'sync-release']);
  assert.ok(plan.steps[0].args.includes('--provenance'), 'CI npm publish attaches provenance');
});

test('validation rejects version mismatch, bad npm-mode and unsafe tag names', () => {
  assert.throws(() => buildReleasePlan(parseReleaseArgs(['--expect-version', '9.9.9']), ctx), /不一致/);
  assert.throws(() => buildReleasePlan(parseReleaseArgs(['--tag-name', 'v1.0.0 bad']), ctx), /非法 Git tag/);
  assert.throws(() => parseReleaseArgs(['--npm-mode', 'ftp']), /--npm-mode/);
  assert.throws(() => parseReleaseArgs(['--otp', '123456', '--npm']), /OTP/);
  assert.throws(() => buildReleasePlan(parseReleaseArgs([]), { ...ctx, lockVersion: '1.2.2' }), /不一致/);
  assert.equal(isValidTagName('v0.7.2'), true);
  assert.equal(isValidTagName('v1;push'), false);
});

test('extractChangelogNotes reads version section with or without v prefix and stops at next h2', () => {
  const md = '# Changelog\n\n## 未发布\n\n## v0.7.2 — 2026-12-30\n\n- A\n- B\n\n## v0.7.1 — 2026-12-28\n\n- old\n';
  assert.equal(extractChangelogNotes(md, '0.7.2'), '- A\n- B');
  assert.equal(extractChangelogNotes('## 0.7.2\n\n- bare', '0.7.2'), '- bare');
  assert.equal(extractChangelogNotes(md, '0.7.3'), null);
});

test('dry-run CLI prints plan and exits zero without remote writes', () => {
  const out = execFileSync(process.execPath, ['scripts/release.mjs', '--dry-run', '--release', '--npm'], { encoding: 'utf8' });
  assert.match(out, /mode=ci-dispatch/);
  assert.match(out, /未执行任何写远端命令/);
});

test('ghWorkflowInputs serializes booleans to strings for gh --json Go struct decoding', () => {
  assert.deepEqual(ghWorkflowInputs({ publish_npm: true, create_tag: false, version: '1.2.3' }), {
    publish_npm: 'true', create_tag: 'false', version: '1.2.3',
  });
});

test('release workflow is dispatch-only with OIDC permission and matching script inputs', () => {
  const yml = readFileSync('.github/workflows/release.yml', 'utf8');
  assert.match(yml, /workflow_dispatch:/);
  assert.doesNotMatch(yml, /\n\s*push:\s*\n\s*tags:/);
  assert.match(yml, /id-token: write/);
  assert.match(yml, /contents: write/);
  for (const key of ['version', 'tag_name', 'create_tag', 'create_release', 'publish_npm', 'force_tag']) {
    assert.match(yml, new RegExp(`\\b${key}:`), `workflow input ${key}`);
  }
  assert.match(yml, /node scripts\/release\.mjs/);
});
