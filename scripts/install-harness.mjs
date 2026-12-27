import { spawnSync } from 'node:child_process'
import { access, lstat, mkdir, readFile, realpath, symlink } from 'node:fs/promises'
import { constants } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { profileSnapshot, verifyProfileInstall } from '../src/harness/profile-audit.mjs'

const project = dirname(dirname(fileURLToPath(import.meta.url)))
const samePath = (left, right) => process.platform === 'win32'
  ? left.toLowerCase() === right.toLowerCase()
  : left === right
const parsed = {}
for (let i = 2; i < process.argv.length; i += 2) {
  const option = process.argv[i]
  const value = process.argv[i + 1]
  if (!['--harness', '--home', '--profile'].includes(option) || !value) throw new Error('Usage: node scripts/install-harness.mjs [--harness ABSOLUTE_CHECKOUT] [--home ISOLATED_DSH_HOME] [--profile NAME]')
  parsed[option.slice(2)] = value
}
const harness = resolve(parsed.harness ?? process.env.DSH_CHECKOUT ?? join(project, '../../deepseek-ai/deepseek-harness'))
const home = resolve(parsed.home ?? join(project, '.local/harness'))
const profile = parsed.profile ?? 'paper-library'
if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(profile)) throw new Error('Invalid profile name')
if (!isAbsolute(home) || !isAbsolute(harness)) throw new Error('Use absolute installation paths')
const cli = join(harness, 'apps/cli/lib/bin.js')
await access(cli, constants.R_OK)

// DSH 0.2.x ships some peers with .mjs/.cjs entries instead of lib/index.js,
// so read each manifest and resolve the root export rather than guessing a path.
const packageEntry = async directory => {
  const manifest = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8'))
  const paths = []
  const collect = value => {
    if (typeof value === 'string') paths.push(value)
    else if (value && typeof value === 'object') for (const nested of Object.values(value)) collect(nested)
  }
  for (const candidate of [manifest.exports?.['.'], manifest.main, manifest.module]) collect(candidate)
  for (const candidate of paths) {
    if (!/\.(?:mjs|cjs|js)$/.test(candidate)) continue
    try { await access(join(directory, candidate), constants.R_OK); return candidate }
    catch (error) { if (error.code !== 'ENOENT') throw error }
  }
  throw new Error(`No readable runtime entry declared by ${join(directory, 'package.json')}`)
}

// A link: package resolves ESM imports beside its source. Link only declared
// runtime peers to the exact checkout, without installing stale registry peers.
for (const [name, relative] of [
  ['@deepseek-ai/schemastery', 'vendor/schemastery'],
  ['@deepseek-ai/dsh-tools', 'packages/core/tools'],
  ['@deepseek-ai/dsh-llm', 'packages/llm/llm'],
  ['@deepseek-ai/dsh-home-paths', 'packages/util/home-paths'],
  ['@deepseek-ai/dsh-atomic-write', 'packages/util/atomic-write'],
]) {
  const target = join(harness, relative)
  const link = join(project, 'node_modules', name)
  await packageEntry(target)
  await mkdir(dirname(link), { recursive: true })
  try {
    const existing = await lstat(link)
    if (!samePath(await realpath(link), await realpath(target))) throw new Error(`Existing peer ${name} differs; preserve it and choose a clean plugin checkout`)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    // Windows junctions link local directories without the symlink privilege
    // (Developer Mode or elevation) that `symlink(..., process.platform === 'win32' ? 'junction' : 'dir')` requires.
    await symlink(target, link, process.platform === 'win32' ? 'junction' : 'dir')
  }
}

const environment = { ...process.env, DSH_HOME: home }
const run = (args, quiet = false) => {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: project, env: environment, stdio: quiet ? 'pipe' : 'inherit', encoding: 'utf8' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`Harness command failed with status ${result.status}${quiet ? `: ${result.stderr}` : ''}`)
}
try { await access(join(home, 'profiles', profile, 'package.json')) }
catch (error) {
  if (error.code !== 'ENOENT') throw error
  run(['--profile', profile, '--from-default-profile', 'web', '--dump-config'], true)
}
const before = await profileSnapshot(join(home, 'profiles', profile))
run(['plugin', '--profile', profile, 'add', `link:${project}`, '--ignore-scripts', '--config.autoInstallPeers=false'])
const manifest = JSON.parse(await readFile(join(home, 'profiles', profile, 'package.json'), 'utf8'))
if (!manifest.dsh?.profile?.bundles?.includes('@mappedinfo/dsh-paper-library')) throw new Error('Profile did not register the Paper Library bundle')
console.log(JSON.stringify(verifyProfileInstall(before, await profileSnapshot(join(home, 'profiles', profile)))))
const quote = value => `'${value.replaceAll("'", "'\\''")}'`
console.log(`Installed Paper Library in ${home}, profile ${profile}.`)
console.log(`Launch: DSH_HOME=${quote(home)} ${quote(process.execPath)} ${quote(cli)} --profile ${quote(profile)} --port 3091 --no-open`)
