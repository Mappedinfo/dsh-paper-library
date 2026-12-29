import { MODEL_NETWORK_DEFAULTS } from '../src/model-network.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { RESOURCE_DEFAULTS } from '../src/resource-policy.mjs';
import { createLocalStateStore } from '../src/local-state.mjs';
import { createPaperLibrarySettings, createPaperLibrarySettingsSchema, PAPER_LIBRARY_SETTINGS_DEFAULTS } from '../src/harness/settings.mjs';

const NS = 'paper-library', marker = 'settings.migration:paper-library', backup = 'settings.backup:paper-library';
const code = expected => error => error.code === expected;

for (const native of [true,false]) test(`annotation font size persists across service reload (${native?'DSH':'standalone'})`,async t=>{
  const f=await fixture(t,{native}),initial=await f.service.get();
  assert.equal(initial.value.annotation_font_size,14);
  const saved=await f.service.update({annotation_font_size:20},initial.revision);
  for(const invalid of [11,25,14.5,'18'])assert.throws(()=>f.service.update({annotation_font_size:invalid},saved.revision),code('SETTINGS_INVALID'));
  f.service.dispose();
  const reopened=createPaperLibrarySettings({store:f.store,settings:f.settings,schema:{},watch:f.settings&&(fn=>f.settings.watch(fn))});
  t.after(()=>reopened.dispose());await reopened.ready;
  assert.equal((await reopened.get()).value.annotation_font_size,20);
});
function host({ user = {}, writable = true } = {}) {
  let revision = 0;
  const observers = new Set(), updates = [];
  const settle = () => { for (const observer of observers) observer(structuredClone(user)); };
  return {
    writable, updates,
    // DSH ≥0.1.7 removed SettingsProvider.register: the running entry's volatile
    // Config fields are projected automatically, so the harness only watches the
    // entry through this loader/volatile-update shaped hook.
    watch: fn => { observers.add(fn); return () => observers.delete(fn); },
    describe(options) { assert.equal(options.redactSecrets, true); return [{ ns: NS, schema: {}, value: structuredClone(user), base: {}, user: structuredClone(user), revision, applies: 'live' }]; },
    async update(ns, patch, expected) {
      assert.equal(ns, NS); if (!this.writable) throw Error('read-only');
      if (expected !== revision) throw Object.assign(Error('conflict'), { code: 'SETTINGS_CONFLICT' });
      updates.push(structuredClone(patch)); user = { ...user, ...patch }; revision++; settle();
    },
    async mutate(ns, ops, expected) {
      assert.equal(ns, NS); if (expected !== revision) throw Object.assign(Error('conflict'), { code: 'SETTINGS_CONFLICT' });
      for (const op of ops) { assert.equal(op.op, 'unset'); delete user[op.path[0]]; } revision++; settle();
    },
    external(patch) { user = { ...user, ...patch }; revision++; settle(); },
    raw: () => structuredClone(user),
    observers: () => observers.size,
  };
}
async function fixture(t, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'paper-settings-')), library = join(directory, 'library'), home = join(directory, 'home');
  await mkdir(library); const store = createLocalStateStore({ library, home });
  t.after(() => rm(directory, { recursive: true, force: true }));
  if (options.legacy) await store.put('preferences', options.legacy, 0);
  const settings = options.native === false ? undefined : host(options);
  const service = createPaperLibrarySettings({ store, settings, schema: {}, base: options.base, watch: settings && (fn => settings.watch(fn)) });
  t.after(() => service.dispose()); await service.ready;
  return { directory, library, home, store, settings, service };
}

test('schema exposes exactly the live preference fields with safe defaults', () => {
  const field = type => ({ type, default(value) { this.value = value; return this; } });
  const schema = createPaperLibrarySettingsSchema({ object: value => value, boolean: () => field('boolean'), string: () => field('string'), number: () => field('number'), const: value => value, union: values => ({ ...field('union'), values }) });
  assert.deepEqual(Object.keys(schema), Object.keys(PAPER_LIBRARY_SETTINGS_DEFAULTS));
  assert.equal(schema.auto_analysis.value, true); assert.deepEqual(schema['reading-panel-side'].values, ['left', 'right']);
  // The data-sync adapter is optional: both of its fields default to empty text.
  assert.equal(schema.sync_config.value, ''); assert.equal(schema.external_sources.value, '');
  // The LaTeX workspace defaults: starter file and idle recompiling on, split in the middle.
  assert.equal(schema.latex_starter.value, true); assert.equal(schema.latex_auto_compile.value, true);
  assert.deepEqual(schema.latex_engine.values, ['xelatex', 'pdflatex', 'lualatex']); assert.equal(schema.latex_engine.value, 'xelatex');
  assert.deepEqual(schema.latex_theme.values, ['system','overleaf-light','overleaf-dark','vscode-light','vscode-dark','quiet-light','parchment','midnight']); assert.equal(schema.latex_theme.value, 'system');
  assert.equal(schema.latex_accent.type, 'string'); assert.equal(schema.latex_accent.value, 'system');
  assert.deepEqual(schema.latex_path_font.values, ['pixel', 'mono', 'system']); assert.equal(schema.latex_path_font.value, 'mono');
  assert.equal(schema.latex_split.value, 50); assert.equal(schema.latex_sync_folder.value, true);
});

test('migration respects explicit native false, normalizes legacy strings and retains unrelated data', async t => {
  const legacy = { auto_analysis: true, analysis_fill: 'true', 'auto-paper-conversation': 'false', 'reading-panel-side': 'right', model: 'legacy-route', unknown: { keep: true } };
  const f = await fixture(t, { legacy, user: { auto_analysis: false, future: 7 } });
  const view = await f.service.get();
  assert.equal(view.backend, 'dsh'); assert.equal(view.writable, true);
  assert.deepEqual(view.value, { ...MODEL_NETWORK_DEFAULTS, ...RESOURCE_DEFAULTS, auto_analysis: false, analysis_fill: true, auto_review: true, 'auto-paper-conversation': false, 'reading-panel-side': 'right', ui_palette: 'system', ui_language: 'system', annotation_font_size: 14, reading_distribution_enabled: false, reading_distribution_mode: 'density', reading_distribution_ai: true, reading_distribution_smoothing: 3, sync_config: '', external_sources: '', latex_starter: true, latex_auto_compile: true, latex_engine: 'xelatex', latex_theme: 'system', latex_editor_font: 'mono', latex_editor_font_size: 13, latex_editor_background: 'theme', latex_editor_line_height: 'normal', latex_accent: 'system', latex_path_font: 'mono', latex_split: 50, latex_sync_folder: true });
  assert.deepEqual((await f.store.get('preferences')).value, legacy);
  assert.deepEqual((await f.store.get(backup)).value, legacy);
  assert.equal(f.settings.raw().future, 7);
  assert.deepEqual((await f.service.localState.get('preferences')).value.unknown, { keep: true });
  assert.ok(!(await f.store.get(marker)).value.imported_fields.includes('auto_analysis'));
});

test('LaTeX theme persists independently and rejects unsupported theme names', async t => {
  const f = await fixture(t), initial = await f.service.get();
  const saved = await f.service.update({ latex_theme: 'midnight' }, initial.revision);
  assert.equal(saved.value.latex_theme, 'midnight');
  assert.equal((await f.service.get()).value.latex_theme, 'midnight');
  assert.throws(() => f.service.update({ latex_theme: 'unknown' }, saved.revision), code('SETTINGS_INVALID'));
});

test('LaTeX path font choices persist in shared settings and reject arbitrary CSS', async t => {
  const f = await fixture(t), initial = await f.service.get();
  const saved = await f.service.update({ latex_path_font: 'mono' }, initial.revision);
  assert.equal((await f.service.get()).value.latex_path_font, 'mono');
  assert.equal(f.settings.raw().latex_path_font, 'mono');
  assert.throws(() => f.service.update({ latex_path_font: 'url(unsafe)' }, saved.revision), code('SETTINGS_INVALID'));
});

for (const native of [true, false]) test(`LaTeX accent persists and resets without accepting arbitrary CSS (${native ? 'DSH' : 'standalone'})`, async t => {
  const f = await fixture(t, { native }), initial = await f.service.get();
  assert.equal(initial.value.latex_accent, 'system');
  const saved = await f.service.update({ latex_accent: '#3478D4' }, initial.revision);
  assert.equal((await f.service.get()).value.latex_accent, '#3478D4');
  if (native) assert.equal(f.settings.raw().latex_accent, '#3478D4');
  else assert.equal((await f.store.get('preferences')).value.latex_accent, '#3478D4');
  for (const value of ['red', '#123', '#12345678', 'url(unsafe)', ' system ', true, {}]) {
    assert.throws(() => f.service.update({ latex_accent: value }, saved.revision), code('SETTINGS_INVALID'));
  }
  const reset = await f.service.reset(saved.revision, ['latex_accent']);
  assert.equal(reset.value.latex_accent, 'system');
  assert.equal((await f.service.get()).value.latex_accent, 'system');
});

test('invalid legacy preference values stay backed up but never reach the native namespace', async t => {
  const f = await fixture(t, { legacy: { auto_analysis: 'yes', analysis_fill: 1, 'reading-panel-side': 'outside' } });
  assert.deepEqual((await f.service.get()).value, PAPER_LIBRARY_SETTINGS_DEFAULTS);
  assert.equal(f.settings.updates.length, 0);
  assert.deepEqual((await f.store.get(marker)).value.ignored_fields.sort(), ['analysis_fill', 'auto_analysis', 'reading-panel-side']);
});

test('native edits are immediately visible through old preference API and invalidate stale writes', async t => {
  const f = await fixture(t), first = await f.service.localState.get('preferences');
  f.settings.external({ auto_analysis: true });
  const next = await f.service.localState.get('preferences');
  assert.equal(next.value.auto_analysis, true); assert.notEqual(next.revision, first.revision);
  await assert.rejects(f.service.localState.put('preferences', { ...first.value, analysis_fill: true }, first.revision), code('STATE_CONFLICT'));
  assert.equal(f.settings.raw().analysis_fill, undefined);
});

test('inline preference writes use the native authority and preserve original legacy bytes', async t => {
  const f = await fixture(t, { legacy: { auto_analysis: false, extra: 'kept' } }), old = await f.store.get('preferences');
  const first = await f.service.localState.get('preferences');
  const next = await f.service.localState.put('preferences', { ...first.value, auto_analysis: true }, first.revision);
  assert.equal(f.settings.raw().auto_analysis, true); assert.equal(next.value.extra, 'kept');
  assert.deepEqual(await f.store.get('preferences'), old, 'managed writes must never refresh a second truth');
  assert.deepEqual(next.value, { ...first.value, auto_analysis: true });
});

test('revision fences serialize competing edits and translate native races to state conflicts', async t => {
  const f = await fixture(t), first = await f.service.get();
  const results = await Promise.allSettled([f.service.update({ auto_analysis: true }, first.revision), f.service.update({ analysis_fill: true }, first.revision)]);
  assert.equal(results.filter(item => item.status === 'fulfilled').length, 1);
  assert.equal(results.find(item => item.status === 'rejected').reason.code, 'STATE_CONFLICT');
  const latest = await f.service.get(), update = f.settings.update;
  f.settings.update = function(...args) { this.external({ analysis_fill: true }); return update.apply(this, args); };
  await assert.rejects(f.service.update({ auto_analysis: false }, latest.revision), code('STATE_CONFLICT'));
});

test('partial reset restores composition defaults, preserves other native keys, never reimports on restart', async t => {
  const f = await fixture(t, { legacy: { auto_analysis: true }, user: { future: 1 }, base: { 'reading-panel-side': 'right' } });
  let view = await f.service.get(); assert.equal(view.value.auto_analysis, true);
  view = await f.service.reset(view.revision, ['auto_analysis']); assert.equal(view.value.auto_analysis, true);
  assert.equal(view.value['reading-panel-side'], 'right'); assert.equal(f.settings.raw().future, 1);
  const restartedHost = host({ user: f.settings.raw() }), restarted = createPaperLibrarySettings({ store: f.store, settings: restartedHost, schema: {} });
  t.after(() => restarted.dispose()); await restarted.ready;
  assert.equal((await restarted.get()).value.auto_analysis, true); assert.equal(restartedHost.updates.length, 0);
});

test('standalone never migrated deployments use host disk with cross-instance conflicts', async t => {
  const f = await fixture(t, { native: false }), second = createPaperLibrarySettings({ store: createLocalStateStore({ library: f.library, home: f.home }) });
  t.after(() => second.dispose());
  const first = await f.service.get(); assert.equal(first.backend, 'local'); assert.equal(first.writable, true);
  await f.service.update({ analysis_fill: true }, first.revision);
  assert.equal((await second.get()).value.analysis_fill, true);
  await assert.rejects(second.update({ auto_analysis: true }, first.revision), code('STATE_CONFLICT'));
  const reset = await second.reset((await second.get()).revision); assert.equal(reset.value.analysis_fill, true);
});

test('compile engine persists across standalone and DSH clients and rejects unsupported engines', async t => {
  for (const native of [false, true]) {
    const f = await fixture(t, { native });
    const first = await f.service.get();
    const saved = await f.service.update({ latex_engine: 'lualatex' }, first.revision);
    assert.equal(saved.value.latex_engine, 'lualatex');
    assert.equal((await f.service.get()).value.latex_engine, 'lualatex');
    assert.throws(() => f.service.update({ latex_engine: 'unknown' }, saved.revision), code('SETTINGS_INVALID'));
    if (native) assert.equal(f.settings.raw().latex_engine, 'lualatex');
    else assert.equal((await f.store.get('preferences')).value.latex_engine, 'lualatex');
  }
});

test('a stranded migration record without a native descriptor falls back to the local store', async t => {
  // The released-DSH failure mode: a v1 marker written by the old provider remains
  // while the running DSH no longer mounts this namespace, so the library must
  // keep serving and saving its own preferences instead of failing closed.
  const f = await fixture(t, { native: false, legacy: { auto_analysis: true, model: 'kept' } });
  await f.store.put(marker, { version: 1, namespace: NS, source_revision: 3, imported_fields: ['auto_analysis'], ignored_fields: [] }, 0);
  const settings = host(); settings.describe = () => [];
  const service = createPaperLibrarySettings({ store: f.store, settings }); t.after(() => service.dispose());
  await service.ready;
  const view = await service.get();
  assert.equal(view.backend, 'local'); assert.equal(view.available, true); assert.equal(view.writable, true);
  assert.equal(view.value.auto_analysis, true); assert.equal(view.value['reading-panel-side'], 'left');
  const oldAPI = await service.localState.get('preferences'); assert.deepEqual(oldAPI.value, { auto_analysis: true, model: 'kept' });
  const next = await service.update({ analysis_fill: true }, view.revision);
  assert.equal(next.value.analysis_fill, true); assert.equal((await f.store.get('preferences')).value.analysis_fill, true);
  assert.equal((await f.store.get(marker)).value.version, 1, 'the stranded marker is preserved untouched');
});

test('legacy-only edits preserve managed recovery values and mixed-store writes are refused', async t => {
  const f = await fixture(t, { legacy: { auto_analysis: false, old: 1 }, user: { auto_analysis: true } });
  let current = await f.service.localState.get('preferences');
  current = await f.service.localState.put('preferences', { ...current.value, old: 2 }, current.revision);
  assert.deepEqual((await f.store.get('preferences')).value, { auto_analysis: false, old: 2 });
  await assert.rejects(f.service.localState.put('preferences', { ...current.value, old: 3, analysis_fill: false }, current.revision), code('SETTINGS_INVALID'));
  assert.equal(f.settings.raw().analysis_fill, undefined);
  assert.equal((await f.store.get('preferences')).value.old, 2);
});

test('invalid keys, values, revisions and omitted legacy fields reject before writes', async t => {
  const f = await fixture(t, { legacy: { old: 1 } }), first = await f.service.get();
  for (const patch of [{ library: '/tmp/a' }, { provider: 'x' }, { auto_analysis: 'true' }, { 'reading-panel-side': 'top' }, { latex_engine: 'tectonic' }]) {
    assert.throws(() => f.service.update(patch, first.revision), code('SETTINGS_INVALID'));
  }
  await assert.rejects(f.service.update({ auto_analysis: true }, undefined), code('SETTINGS_INVALID'));
  assert.throws(() => f.service.reset(first.revision, ['unknown']), code('SETTINGS_INVALID'));
  assert.throws(() => f.service.reset(first.revision, ['auto_analysis', 'auto_analysis']), code('SETTINGS_INVALID'));
  const prefs = await f.service.localState.get('preferences');
  await assert.rejects(f.service.localState.put('preferences', { auto_analysis: true }, prefs.revision), code('SETTINGS_INVALID'));
  assert.equal(f.settings.updates.length, 0);
});

test('non-settings drafts pass through exactly and migration reads no unrelated records', async t => {
  const f = await fixture(t), saved = await f.store.put('chat:one', { draft: 'private draft' }, 0);
  assert.deepEqual(await f.service.localState.get('chat:one'), saved);
  const next = await f.service.localState.put('chat:one', { draft: 'next' }, saved.revision);
  assert.deepEqual(await f.store.get('chat:one'), next);
  assert.equal((await f.service.localState.list({ prefix: 'chat:' })).records.length, 1);
  const records = await f.service.localState.list({ prefix: 'preferences', limit: 1 });
  assert.equal(records.total, 1); assert.equal(records.records[0].key, 'preferences');
  const reads = [], calls = { ...f.store, get(key) { reads.push(key); return f.store.get(key); }, list() { throw Error('migration must not enumerate state'); } };
  const another = createPaperLibrarySettings({ store: calls, settings: host(), schema: {} }); t.after(() => another.dispose());
  await another.ready; await another.get();
  assert.ok(reads.every(key => ['preferences', marker].includes(key)));
});

test('native subscriptions clean up and read-only provider refuses user writes', async t => {
  const f = await fixture(t), seen = [];
  const off = f.service.subscribe(() => seen.push('updated'));
  f.settings.external({ analysis_fill: true }); assert.equal(seen.length, 1);
  off(); f.settings.external({ analysis_fill: false }); assert.equal(seen.length, 1);
  f.settings.writable = false;
  const view = await f.service.get(); assert.equal(view.writable, false);
  await assert.rejects(f.service.update({ auto_analysis: true }, view.revision), code('SETTINGS_UNAVAILABLE'));
  await f.service.dispose(); assert.equal(f.settings.observers(), 0);
});

test('corrupt legacy or migration records are preserved and fail initialization', async t => {
  const f = await fixture(t, { native: false });
  await f.store.put('preferences', 'malformed', 0);
  const first = createPaperLibrarySettings({ store: f.store, settings: host(), schema: {} }); t.after(() => first.dispose());
  await assert.rejects(first.ready, code('STATE_CORRUPT')); assert.equal((await f.store.get('preferences')).value, 'malformed');
  await f.store.put(marker, { version: 99 }, 0);
  const second = createPaperLibrarySettings({ store: f.store, settings: host(), schema: {} }); t.after(() => second.dispose());
  await assert.rejects(second.ready, code('STATE_CORRUPT')); assert.equal((await f.store.get(marker)).value.version, 99);
});

test('actual DSH settings-file persists namespace edits, rejects stale clients and follows external disk changes', async t => {
  const project = dirname(dirname(fileURLToPath(import.meta.url)));
  const harness = resolve(process.env.DSH_CHECKOUT ?? join(project, '../../deepseek-ai/deepseek-harness'));
  const providerEntry = join(harness, 'packages/settings/settings-file/lib/index.js');
  try { await access(providerEntry); } catch { t.skip('Build DSH_CHECKOUT to run native settings-file integration'); return; }
  const hostRequire = createRequire(providerEntry);
  // Cordis and schemastery's CJS entry share cosmokit; Node's CJS→ESM bridge
  // cannot synchronously require it while a parallel dynamic import is pending.
  const { Context } = await import(pathToFileURL(hostRequire.resolve('@deepseek-ai/cordis')));
  const schemaModule = await import(pathToFileURL(hostRequire.resolve('@deepseek-ai/schemastery')));
  const { FileSettingsProvider } = await import(pathToFileURL(providerEntry));
  const Schema = schemaModule.default;
  const root = await mkdtemp(join(tmpdir(), 'paper-settings-native-')), library = join(root, 'library'), home = join(root, 'home'), path = join(home, 'settings.json');
  await mkdir(library); await mkdir(home);
  await writeFile(path, JSON.stringify({ 'unrelated-plugin': { keep: 'synthetic sentinel' }, [NS]: { analysis_fill: false } }));
  const store = createLocalStateStore({ library, home }); await store.put('preferences', { auto_analysis: true, legacy: 'untouched' }, 0);
  const ctx = new Context(), provider = ctx.plugin(FileSettingsProvider, { path, watch: true, debounceMs: 5 });
  let owner, service;
  t.after(async () => { await owner?.dispose(); await provider.dispose(); await rm(root, { recursive: true, force: true }); });
  await provider;
  owner = ctx.plugin({ inject: ['settings'], apply(scoped) {
    service = createPaperLibrarySettings({ store, settings: scoped.settings, schema: createPaperLibrarySettingsSchema(Schema) });
    scoped.effect(() => () => service.dispose());
  } });
  await owner; await service.ready;
  assert.equal((await service.get()).value.auto_analysis, true, 'real provider migrates only the absent native override');
  const old = await service.get(), prefs = await service.localState.get('preferences');
  await service.localState.put('preferences', { ...prefs.value, analysis_fill: true }, prefs.revision);
  let disk = JSON.parse(await readFile(path, 'utf8'));
  assert.equal(disk[NS].analysis_fill, true); assert.equal(disk['unrelated-plugin'].keep, 'synthetic sentinel');
  assert.deepEqual((await store.get('preferences')).value, { auto_analysis: true, legacy: 'untouched' });
  await assert.rejects(service.update({ auto_analysis: false }, old.revision), code('STATE_CONFLICT'));
  disk[NS]['reading-panel-side'] = 'right'; await writeFile(path, JSON.stringify(disk));
  const deadline = Date.now() + 3000;
  while ((await service.get()).value['reading-panel-side'] !== 'right' && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal((await service.localState.get('preferences')).value['reading-panel-side'], 'right');
  const reset = await service.reset((await service.get()).revision, ['auto_analysis']); assert.equal(reset.value.auto_analysis, true);
  disk = JSON.parse(await readFile(path, 'utf8')); assert.equal(Object.hasOwn(disk[NS], 'auto_analysis'), false); assert.equal(disk[NS].analysis_fill, true);
  await owner.dispose(); assert.equal(ctx.settings.describe().some(item => item.ns === NS), false, 'namespace registration follows the caller fiber');
});

test('dispose waits for an in-flight migration before returning', async t => {
  const f = await fixture(t, { native: false, legacy: { auto_analysis: true } });
  let release, entered; const gate = new Promise(resolve => { release = resolve; }), started = new Promise(resolve => { entered = resolve; });
  const settings = host(), update = settings.update;
  settings.update = async function(...args) { entered(); await gate; return update.apply(this, args); };
  const service = createPaperLibrarySettings({ store: f.store, settings, schema: {} });
  await started; let done = false;
  const disposal = service.dispose().then(() => { done = true; });
  await Promise.resolve(); assert.equal(done, false);
  release(); await disposal; assert.equal(done, true); assert.equal((await f.store.get(marker)).value.version, 2);
});

test('legacy SettingsProvider.register API still registers the namespace once and watches its scope', async t => {
  // DSH ≤0.1.6 hosts expose register(ns, schema) instead of Config projection;
  // the capability detection must keep supporting them.
  let registered = 0; const watchers = new Set();
  const legacyHost = {
    writable: true,
    register(ns, schema, options) {
      registered++; assert.equal(ns, NS); assert.ok(schema); assert.equal(options.base.auto_analysis, true);
      return { get: () => ({}), watch: fn => { watchers.add(fn); return () => watchers.delete(fn); } };
    },
    describe: () => [{ ns: NS, schema: {}, value: {}, base: {}, user: {}, revision: 0, applies: 'live' }],
    async update() {}, async mutate() {},
  };
  const f = await fixture(t, { native: false });
  const service = createPaperLibrarySettings({ store: f.store, settings: legacyHost, schema: { legacy: true } });
  t.after(() => service.dispose()); await service.ready;
  assert.equal(registered, 1); assert.equal(watchers.size, 1);
  await service.dispose(); assert.equal(watchers.size, 0);
});

test('plugin Config exports volatile preference fields with defaults and passes library keys through', async () => {
  const { Config } = await import('../src/harness/index.mjs');
  const out = Config({ LIBRARY: '/somewhere' });
  assert.equal(out.LIBRARY, '/somewhere', 'unrelated cordis config keys pass through');
  for (const [key, value] of Object.entries(PAPER_LIBRARY_SETTINGS_DEFAULTS)) {
    assert.equal(typeof out[key]?.get, 'function', `${key} resolves to a volatile ref`);
    assert.deepEqual(out[key].get(), value, `${key} keeps its documented default`);
  }
});

for (const native of [true, false]) test(`workspace palettes persist and reject arbitrary CSS (${native ? 'DSH' : 'standalone'})`, async t => {
  const f = await fixture(t, { native }), initial = await f.service.get();
  assert.equal(initial.value.ui_palette, 'system');
  let state = initial;
  for (const ui_palette of ['navy', 'neutral', 'rose', 'apricot', 'system', 'jade']) {
    state = await f.service.update({ ui_palette }, state.revision);
    assert.equal((await f.service.get()).value.ui_palette, ui_palette);
  }
  assert.throws(() => f.service.update({ ui_palette: 'url(https://example.com)' }, state.revision), code('SETTINGS_INVALID'));
});

for(const native of [true,false])test(`resource presets and atomic custom budgets persist (${native?'DSH':'local'})`,async t=>{
 const f=await fixture(t,{native}),initial=await f.service.get();assert.equal(initial.resource_policy.memory_target_mb,512);assert.equal(initial.value.resource_profile,'balanced');
 let saved=await f.service.update({resource_profile:'performance'},initial.revision);assert.equal(saved.resource_policy.preview_bytes,96*1048576);assert.equal(saved.resource_policy.batch_pages,4);
 saved=await f.service.update({resource_profile:'custom',resource_memory_mb:256,resource_preview_mb:64,resource_batch_pages:3,resource_batch_gap_ms:700,resource_paper_index_mb:128,resource_library_index_mb:512},saved.revision);
 assert.equal((await f.service.get()).resource_policy.preview_bytes,64*1048576);assert.equal(saved.resource_policy.batch_pages,3);assert.equal(saved.resource_policy.index_limit_bytes,128*1048576);assert.equal(saved.resource_policy.memory_hard_limit,false);
 await assert.rejects(f.service.update({resource_preview_mb:65},saved.revision),/四分之一/);await assert.rejects(f.service.update({resource_library_index_mb:64},saved.revision),/全库/);
 assert.throws(()=>f.service.update({resource_batch_pages:7},saved.revision),/1–6/);assert.throws(()=>f.service.update({resource_profile:'unlimited'},saved.revision),/档位/);
 saved=await f.service.reset(saved.revision,Object.keys(RESOURCE_DEFAULTS));assert.equal(saved.resource_policy.memory_target_mb,512);
});

test('invalid cross-field native resource settings remain editable with visible safe fallback',async t=>{const f=await fixture(t,{user:{resource_profile:'custom',resource_memory_mb:128,resource_preview_mb:96}});const value=await f.service.get();assert.match(value.resource_warning,/四分之一/);assert.equal(value.resource_policy.profile,'balanced');const saved=await f.service.update({resource_preview_mb:16},value.revision);assert.equal(saved.resource_warning,undefined);assert.equal(saved.resource_policy.memory_target_mb,128);});

const distributionDefaults = { reading_distribution_enabled: false, reading_distribution_mode: 'density', reading_distribution_ai: true, reading_distribution_smoothing: 3 };
for (const native of [true, false]) test(`reading distribution saves, reopens and resets without changing old settings (${native ? 'DSH' : 'standalone'})`, async t => {
  const legacy = { annotation_font_size: 18, ui_palette: 'rose', legacy_data: { keep: true } };
  const f = await fixture(t, { native, legacy }), initial = await f.service.get();
  for (const [key, value] of Object.entries(distributionDefaults)) assert.equal(initial.value[key], value);
  const patch = { reading_distribution_enabled: true, reading_distribution_mode: 'bands', reading_distribution_ai: false, reading_distribution_smoothing: 6 };
  const saved = await f.service.update(patch, initial.revision);
  for (const [key, value] of Object.entries(patch)) assert.equal(saved.value[key], value);
  const persisted = native ? f.settings.raw() : (await f.store.get('preferences')).value;
  for (const [key, value] of Object.entries(patch)) assert.equal(persisted[key], value);
  assert.equal(saved.value.annotation_font_size, 18); assert.equal(saved.value.ui_palette, 'rose');
  await f.service.dispose();
  const reopened = createPaperLibrarySettings({ store: f.store, settings: f.settings, schema: {} });
  t.after(() => reopened.dispose()); await reopened.ready;
  for (const [key, value] of Object.entries(patch)) assert.equal((await reopened.get()).value[key], value);
  await assert.rejects(reopened.update({ reading_distribution_smoothing: 1 }, initial.revision), code('STATE_CONFLICT'));
  const reset = await reopened.reset((await reopened.get()).revision, Object.keys(distributionDefaults));
  for (const [key, value] of Object.entries(distributionDefaults)) { assert.equal(reset.value[key], value); assert.equal(Object.hasOwn(reset.user, key), false); }
  assert.equal(reset.value.annotation_font_size, 18); assert.equal(reset.value.ui_palette, 'rose');
  assert.deepEqual((await reopened.localState.get('preferences')).value.legacy_data, { keep: true });
  for (const reading_distribution_smoothing of [1, 6]) {
    const current = await reopened.get();
    assert.equal((await reopened.update({ reading_distribution_smoothing }, current.revision)).value.reading_distribution_smoothing, reading_distribution_smoothing);
  }
});

for (const native of [true, false]) test(`reading distribution rejects malformed settings atomically (${native ? 'DSH' : 'standalone'})`, async t => {
  const f = await fixture(t, { native }), initial = await f.service.get();
  for (const [key, values] of Object.entries({
    reading_distribution_enabled: ['true', 1, null], reading_distribution_ai: ['false', 0, {}],
    reading_distribution_mode: ['human', '', true, 0, null], reading_distribution_smoothing: [0, 7, 2.5, '3', NaN, Infinity, null],
  })) for (const value of values) assert.throws(() => f.service.update({ annotation_font_size: 20, [key]: value }, initial.revision), code('SETTINGS_INVALID'));
  assert.deepEqual(await f.service.get(), initial);
});

test('reading distribution legacy choices migrate while invalid values remain recoverable', async t => {
  const legacy = { reading_distribution_enabled: 'false', reading_distribution_ai: 'false', reading_distribution_mode: 'bands', reading_distribution_smoothing: 2 };
  const f = await fixture(t, { legacy, user: { reading_distribution_ai: true } });
  const value = (await f.service.get()).value;
  assert.equal(value.reading_distribution_enabled, false); assert.equal(value.reading_distribution_ai, true);
  assert.equal(value.reading_distribution_mode, 'bands'); assert.equal(value.reading_distribution_smoothing, 2);
  assert.deepEqual((await f.store.get(backup)).value, legacy);
  const invalid = { reading_distribution_mode: 'unknown', reading_distribution_smoothing: 7 };
  const bad = await fixture(t, { legacy: invalid });
  assert.equal((await bad.service.get()).value.reading_distribution_mode, 'density');
  assert.equal((await bad.service.get()).value.reading_distribution_smoothing, 3);
  assert.deepEqual((await bad.store.get(backup)).value, invalid);
});

for(const native of [true,false])test(`model network routes persist independently and reject unsafe proxy URLs (${native?'DSH':'local'})`,async t=>{
 const f=await fixture(t,{native}),initial=await f.service.get();
 assert.equal(initial.value.network_deepseek,'direct');assert.equal(initial.value.network_opencode_go,'proxy');
 const saved=await f.service.update({network_opencode_go:'system',network_kimi:'proxy',network_proxy_url:'http://127.0.0.1:9999'},initial.revision);
 assert.equal((await f.service.get()).value.network_kimi,'proxy');assert.equal(saved.value.network_deepseek,'direct');
 for(const network_proxy_url of ['socks5://proxy.test','http://user:password@proxy.test','http://proxy.test/path'])assert.throws(()=>f.service.update({network_proxy_url},saved.revision),code('SETTINGS_INVALID'));
 assert.throws(()=>f.service.update({network_deepseek:'auto'},saved.revision),code('SETTINGS_INVALID'));
 const reset=await f.service.reset(saved.revision,Object.keys(MODEL_NETWORK_DEFAULTS));assert.equal(reset.value.network_proxy_url,'');assert.equal(reset.value.network_kimi,'direct');
});

for(const native of [true,false])test(`writing themes, typography and background persist with safe limits (${native?'DSH':'local'})`,async t=>{
 const f=await fixture(t,{native}),initial=await f.service.get();
 const fields=['latex_theme','latex_editor_font','latex_editor_font_size','latex_editor_background','latex_editor_line_height'];
 let saved=initial;
 for(const latex_theme of ['overleaf-light','overleaf-dark','vscode-light','vscode-dark','quiet-light','parchment','midnight'])saved=await f.service.update({latex_theme},saved.revision);
 saved=await f.service.update({latex_editor_font:'jetbrains-mono',latex_editor_font_size:19,latex_editor_background:'#13161b',latex_editor_line_height:'relaxed'},saved.revision);
 f.service.dispose();const reopened=createPaperLibrarySettings({store:f.store,settings:f.settings,schema:{},watch:f.settings&&(fn=>f.settings.watch(fn))});t.after(()=>reopened.dispose());await reopened.ready;
 const value=(await reopened.get()).value;assert.equal(value.latex_editor_font,'jetbrains-mono');assert.equal(value.latex_editor_font_size,19);assert.equal(value.latex_editor_background,'#13161b');assert.equal(value.latex_editor_line_height,'relaxed');
 for(const latex_editor_font_size of [9,29,13.5,'16',null])assert.throws(()=>reopened.update({latex_editor_font_size},saved.revision),code('SETTINGS_INVALID'));
 for(const patch of [{latex_editor_background:'url(https://evil.invalid)'},{latex_editor_background:'#123'},{latex_editor_font:'monospace; color: red'},{latex_editor_line_height:'2em'}])assert.throws(()=>reopened.update(patch,saved.revision),code('SETTINGS_INVALID'));
 const reset=await reopened.reset(saved.revision,fields);for(const field of fields)assert.equal(reset.value[field],PAPER_LIBRARY_SETTINGS_DEFAULTS[field]);
});

test('ui_language defaults to system, persists allowed choices and rejects arbitrary values', async t => {
  for (const native of [true, false]) {
    const f = await fixture(t, { native });
    let state = await f.service.get();
    assert.equal(state.value.ui_language, 'system');
    for (const value of ['zh', 'en', 'system']) {
      state = await f.service.update({ ui_language: value }, state.revision);
      assert.equal(state.value.ui_language, value);
    }
    assert.throws(() => f.service.update({ ui_language: 'fr' }, state.revision), code('SETTINGS_INVALID'));
    assert.throws(() => f.service.update({ ui_language: 42 }, state.revision), code('SETTINGS_INVALID'));
  }
});
