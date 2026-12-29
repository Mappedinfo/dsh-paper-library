/** Shared preferences: the native DSH namespace is authoritative when mounted.
 * Reader drafts and legacy-only fields retain their existing per-library store.
 * No second process opens or writes the DSH settings document here.
 */
import { createHash } from 'node:crypto';
import { RESOURCE_DEFAULTS, RESOURCE_FIELDS, RESOURCE_PROFILES, resolveResourcePolicy, validateResourceSettings } from '../resource-policy.mjs';
import { LocalStateConflictError, LocalStateError } from '../local-state.mjs';
import { MODEL_NETWORK_DEFAULTS, validateNetworkSetting } from '../model-network.mjs';

export const PAPER_LIBRARY_SETTINGS_NAMESPACE = 'paper-library';
export const PAPER_LIBRARY_SETTINGS_DEFAULTS = Object.freeze({
  auto_analysis: true,
  analysis_fill: true,
  auto_review: true,
  'auto-paper-conversation': false,
  'reading-panel-side': 'left',
  ui_palette: 'system',
  ui_language: 'system',
  annotation_font_size: 14,
  reading_distribution_enabled: false,
  reading_distribution_mode: 'density',
  reading_distribution_ai: true,
  reading_distribution_smoothing: 3,
  ...RESOURCE_DEFAULTS,
  ...MODEL_NETWORK_DEFAULTS,
  // Optional adapter to a separate data-sync service: a config file it owns, or
  // extra absolute folders. Both default to empty, so the library never needs it.
  sync_config: '',
  external_sources: '',
  // LaTeX workspace: the starter file and idle recompiling are on by default so a
  // new folder behaves like Overleaf; the split is the source pane width in percent.
  latex_starter: true,
  latex_auto_compile: true,
  latex_engine: 'xelatex',
  latex_theme: 'system',
  latex_editor_font: 'mono',
  latex_editor_font_size: 13,
  latex_editor_background: 'theme',
  latex_editor_line_height: 'normal',
  latex_accent: 'system',
  latex_path_font: 'mono',
  latex_split: 50,
  latex_sync_folder: true,
});
export const TEXT_SETTINGS = Object.freeze(['sync_config', 'external_sources', 'latex_accent', 'network_proxy_url', 'latex_editor_background']);
export const NUMBER_SETTINGS = Object.freeze({ reading_distribution_smoothing: { minimum: 1, maximum: 6 }, annotation_font_size: { minimum: 12, maximum: 24 }, latex_split: { minimum: 25, maximum: 75 }, latex_editor_font_size: { minimum: 10, maximum: 28 }, ...RESOURCE_FIELDS });
const fields = Object.keys(PAPER_LIBRARY_SETTINGS_DEFAULTS);
const markerKey = 'settings.migration:paper-library';
const backupKey = 'settings.backup:paper-library';
const own = (value, key) => Object.hasOwn(value, key);
const clone = value => structuredClone(value);
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const stable = value => JSON.stringify(value, (_key, item) => plain(item)
  ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
const equal = (left, right) => stable(left) === stable(right);
const hash = value => createHash('sha256').update(stable(value)).digest('hex');
const conflict = record => new LocalStateConflictError(record);
const invalid = message => new LocalStateError(message, 'SETTINGS_INVALID', 400);
const unavailable = () => new LocalStateError('此库的设置由 DSH 管理。请在 DSH 文献库或设置 → 插件中修改。', 'SETTINGS_UNAVAILABLE', 503);

/** The caller supplies DSH's schemastery constructor; standalone has no dependency. */
export function createPaperLibrarySettingsSchema(Schema) {
  return Schema.object({
    auto_analysis: Schema.boolean().default(true),
    analysis_fill: Schema.boolean().default(true),
    auto_review: Schema.boolean().default(true),
    'auto-paper-conversation': Schema.boolean().default(false),
    'reading-panel-side': Schema.union([Schema.const('left'), Schema.const('right')]).default('left'),
    ui_palette: Schema.union([Schema.const('jade'), Schema.const('navy'), Schema.const('neutral'), Schema.const('rose'), Schema.const('apricot'), Schema.const('system')]).default('system'),
    ui_language: Schema.union([Schema.const('system'), Schema.const('zh'), Schema.const('en')]).default('system'),
    annotation_font_size: Schema.number().default(14),
    reading_distribution_enabled: Schema.boolean().default(false),
    reading_distribution_mode: Schema.union([Schema.const('density'), Schema.const('bands')]).default('density'),
    reading_distribution_ai: Schema.boolean().default(true),
    reading_distribution_smoothing: Schema.number().default(3),
    resource_profile: Schema.union(['eco','balanced','performance','custom'].map(value=>Schema.const(value))).default('balanced'),
    ...Object.fromEntries(Object.entries(RESOURCE_FIELDS).map(([key,rule])=>[key,Schema.number().default(rule.default)])),
    ...Object.fromEntries(Object.entries(MODEL_NETWORK_DEFAULTS).map(([key,value])=>[key,key==='network_proxy_url'?Schema.string().default(value):Schema.union(['direct','proxy','system'].map(mode=>Schema.const(mode))).default(value)])),
    sync_config: Schema.string().default(''),
    external_sources: Schema.string().default(''),
    latex_starter: Schema.boolean().default(true),
    latex_auto_compile: Schema.boolean().default(true),
    latex_engine: Schema.union([Schema.const('xelatex'), Schema.const('pdflatex'), Schema.const('lualatex')]).default('xelatex'),
    latex_theme: Schema.union(['system', 'overleaf-light', 'overleaf-dark', 'vscode-light', 'vscode-dark', 'quiet-light', 'parchment', 'midnight'].map(value=>Schema.const(value))).default('system'),
    latex_editor_font: Schema.union(['mono','menlo','monaco','source-code-pro','jetbrains-mono','serif','sans'].map(value=>Schema.const(value))).default('mono'),
    latex_editor_font_size: Schema.number().default(13),
    latex_editor_background: Schema.string().default('theme'),
    latex_editor_line_height: Schema.union(['compact','normal','relaxed'].map(value=>Schema.const(value))).default('normal'),
    latex_accent: Schema.string().default('system'),
    latex_path_font: Schema.union([Schema.const('pixel'), Schema.const('mono'), Schema.const('system')]).default('mono'),
    latex_split: Schema.number().default(50),
    latex_sync_folder: Schema.boolean().default(true),
  });
}

function validatePatch(patch) {
  if (!plain(patch)) throw invalid('设置必须是字段对象。');
  for (const [key, value] of Object.entries(patch)) {
    if (!fields.includes(key)) throw invalid(`此字段不属于可编辑设置：${key}`);
    if (Object.hasOwn(MODEL_NETWORK_DEFAULTS, key)) {
      try { validateNetworkSetting(key, value); } catch (error) { throw invalid(error.message); }
    } else if (key === 'reading-panel-side') {
      if (!['left', 'right'].includes(value)) throw invalid('设置值无效：reading-panel-side');
    } else if (key === 'ui_palette') {
      if (!['jade', 'navy', 'neutral', 'rose', 'apricot', 'system'].includes(value)) throw invalid('设置值无效：ui_palette');
    } else if (key === 'ui_language') {
      if (!['system', 'zh', 'en'].includes(value)) throw invalid('设置值无效：ui_language');
    } else if (key === 'reading_distribution_mode') {
      if (!['density', 'bands'].includes(value)) throw invalid('设置值无效：reading_distribution_mode');
    } else if (key === 'resource_profile') {
      if (!['eco','balanced','performance','custom'].includes(value)) throw invalid('请选择有效的资源档位。');
    } else if (key === 'latex_engine') {
      if (!['xelatex', 'pdflatex', 'lualatex'].includes(value)) throw invalid('设置值无效：latex_engine');
    } else if (key === 'latex_theme') {
      if (!['system', 'overleaf-light', 'overleaf-dark', 'vscode-light', 'vscode-dark', 'quiet-light', 'parchment', 'midnight'].includes(value)) throw invalid('设置值无效：latex_theme');
    } else if (key === 'latex_editor_font') {
      if (!['mono','menlo','monaco','source-code-pro','jetbrains-mono','serif','sans'].includes(value)) throw invalid('请选择可用的写作字体。');
    } else if (key === 'latex_editor_line_height') {
      if (!['compact','normal','relaxed'].includes(value)) throw invalid('请选择紧凑、标准或宽松行距。');
    } else if (key === 'latex_editor_background') {
      if (typeof value !== 'string' || value !== 'theme' && !/^#[0-9a-f]{6}$/i.test(value)) throw invalid('写作背景需要 theme（跟随主题）或 #RRGGBB 颜色。');
    } else if (key === 'latex_accent') {
      if (typeof value !== 'string' || value !== 'system' && !/^#[0-9a-f]{6}$/i.test(value)) throw invalid('LaTeX 界面强调色需要 system（跟随主题）或 #RRGGBB 颜色。');
    } else if (key === 'latex_path_font') {
      if (!['pixel', 'mono', 'system'].includes(value)) throw invalid('设置值无效：latex_path_font');
    } else if (key === 'sync_config') {
      if (typeof value !== 'string' || value.length > 500) throw invalid('设置值无效：sync_config');
      const path = value.trim();
      if (path && !(path.startsWith('/') && !/[\n\r]/.test(path))) throw invalid('数据同步服务配置需要绝对路径，留空表示不启用。');
    } else if (key === 'external_sources') {
      if (typeof value !== 'string' || value.length > 8000) throw invalid('设置值无效：external_sources');
      if (value.trim()) {
        let parsed;
        try { parsed = JSON.parse(value); } catch { throw invalid('外部文献源需要 JSON 数组文本，例如 [{"id":"extra","root":"/abs/path"}]。'); }
        if (!Array.isArray(parsed)) throw invalid('外部文献源需要 JSON 数组文本。');
      }
    } else if (NUMBER_SETTINGS[key]) {
      const { minimum, maximum } = NUMBER_SETTINGS[key];
      if (!Number.isSafeInteger(value) || value < minimum || value > maximum) throw invalid(`设置值无效：${key}（${minimum}–${maximum}）`);
    } else if (typeof value !== 'boolean') {
      throw invalid(`设置值无效：${key}`);
    }
  }
  return clone(patch);
}
function managed(value, { legacy = false } = {}) {
  const result = {};
  for (const key of fields) {
    if (!own(value, key)) continue;
    let candidate = value[key];
    if (legacy && key !== 'reading-panel-side' && !TEXT_SETTINGS.includes(key) && !NUMBER_SETTINGS[key] && ['true', 'false'].includes(candidate)) candidate = candidate === 'true';
    try { Object.assign(result, validatePatch({ [key]: candidate })); } catch { /* Invalid legacy values remain in their recovery record. */ }
  }
  return result;
}
function extras(value) { return Object.fromEntries(Object.entries(value).filter(([key]) => !fields.includes(key))); }
function preferencesOf(record) {
  if (record.value === null) return {};
  if (!plain(record.value)) throw new LocalStateError('现有偏好格式无效，原记录已保留。', 'STATE_CORRUPT', 409);
  return record.value;
}

/**
 * @param {object} options
 * @param {object} options.store - Existing LocalState store; only preferences and two migration keys are read.
 * @param {object} [options.settings] - Native ctx.settings, owned by the caller's injectable fiber.
 * @param {object} [options.schema] - createPaperLibrarySettingsSchema(Schema), required only for the legacy register API.
 * @param {object} [options.base] - Optional composition defaults for the four live preferences only.
 * @param {string} [options.namespace] - DSH plugin entry id; defaults to the plugin name.
 * @param {function} [options.watch] - Subscribe to native config changes (e.g. loader/volatile-update); returns a disposer.
 */
export function createPaperLibrarySettings({ store, settings, schema, base = {}, namespace = PAPER_LIBRARY_SETTINGS_NAMESPACE, watch }) {
  if (!store?.get || !store?.put || !store?.list) throw new TypeError('settings require the local state store');
  const defaults = { ...PAPER_LIBRARY_SETTINGS_DEFAULTS, ...validatePatch(base) };
  // DSH ≤ 0.1.6 exposed SettingsProvider.register; newer releases project the plugin
  // Config's volatile fields into the settings document instead. Support both shapes.
  const canRegister = typeof settings?.register === 'function';
  if (canRegister && !schema) throw new TypeError('legacy native settings require a schemastery schema');
  const scope = canRegister ? settings.register(namespace, schema, { base: defaults, applies: 'live' }) : undefined;
  let disposed = false, tail = Promise.resolve();
  const listeners = new Set();
  function notify() { if (!disposed) for (const listener of listeners) { try { listener(); } catch { /* A view cannot reject a committed preference. */ } } }
  const unwatch = scope?.watch?.(notify) ?? (typeof watch === 'function' ? watch(notify) : undefined);
  function native() {
    return settings?.describe?.({ redactSecrets: true }).find(item => item.ns === namespace);
  }
  async function putOnce(key, value) {
    const current = await store.get(key);
    if (current.revision !== 0) return current;
    try { return await store.put(key, value, 0); }
    catch (error) { if (error.code !== 'STATE_CONFLICT') throw error; return store.get(key); }
  }
  async function writeMarker(value, expected) {
    try { await store.put(markerKey, value, expected); }
    catch (error) { if (error.code !== 'STATE_CONFLICT') throw error; /* A concurrent migration already finished. */ }
  }
  const ready = (async () => {
    if (!settings) return;
    const marker = await store.get(markerKey);
    if (marker.revision !== 0) {
      const version = marker.value?.version;
      if (version === 2 && marker.value?.namespace === namespace) return;
      if (version !== 1 && version !== 2) throw new LocalStateError('设置迁移记录无效，已保留原文件。', 'STATE_CORRUPT', 409);
      // A version-1 record predates the Config-projection backend: the values it
      // imported were lost with the old settings store, so re-import below. A
      // version-2 record under a different entry id belongs to another profile.
    }
    if (!native()) return; // Native layer not mounted for this entry: the local store owns the settings.
    const legacy = await store.get('preferences'), value = preferencesOf(legacy);
    if (legacy.revision !== 0) await putOnce(backupKey, clone(value));
    const candidates = managed(value, { legacy: true });
    let imported = [];
    for (let attempt = 0; attempt < 3; attempt++) {
      const current = native();
      if (!current) return; // The native layer went away mid-migration; retry on the next boot.
      const patch = Object.fromEntries(Object.entries(candidates).filter(([key]) => !own(current.user ?? {}, key)));
      if (!Object.keys(patch).length) break;
      try { await settings.update(namespace, patch, current.revision); imported = Object.keys(patch); break; }
      catch (error) { if (error.code !== 'SETTINGS_CONFLICT' || attempt === 2) throw error; }
    }
    const record = {
      version: 2, namespace, source_revision: legacy.revision,
      imported_fields: imported, ignored_fields: fields.filter(key => own(value, key) && !own(candidates, key)),
    };
    if (marker.revision === 0) await putOnce(markerKey, record);
    else await writeMarker(record, marker.revision);
  })();
  // Expose the rejection on ready and every operation, without an unhandled boot promise.
  void ready.catch(() => {});

  async function snapshot() {
    await ready;
    if (disposed) throw unavailable();
    const legacy = await store.get('preferences'), value = preferencesOf(legacy), current = native();
    const backend = current ? 'dsh' : 'local';
    // Without a native descriptor (standalone, or a migration record stranded by a
    // settings-backend change) the per-library store keeps serving the settings.
    const resolved = current ? { ...defaults, ...managed(current.value ?? {}) }
      : { ...defaults, ...managed(value, { legacy: true }) };
    const revision = hash({ legacy: legacy.revision, backend, namespace: current
      ? { revision: current.revision, value: current.value, user: current.user ?? null, base: current.base ?? null }
      : null });
    let resourcePolicy, resourceWarning;
    try { resourcePolicy=resolveResourcePolicy(resolved); } catch(error) { resourcePolicy=resolveResourcePolicy();resourceWarning=error.message; }
    const descriptor = {
      namespace, backend, available: true,
      writable: current ? settings.writable === true : true, revision,
      value: resolved, base: current?.base ?? defaults, user: current?.user ?? managed(value, { legacy: true }),
      native_revision: current?.revision ?? null,
      resource_policy: resourcePolicy, ...(resourceWarning?{resource_warning:resourceWarning}:{}), resource_profiles: RESOURCE_PROFILES, resource_fields: RESOURCE_FIELDS,
    };
    return { legacy, current, descriptor, record: backend === 'local' ? clone(legacy) : {
      key: 'preferences', value: { ...extras(value), ...(resolved ?? {}) }, revision, updated_at: legacy.updated_at,
    } };
  }
  function enqueue(operation) {
    const task = tail.then(operation); tail = task.catch(() => {}); return task;
  }
  function assertRevision(expected, current, legacyAPI = false) {
    if (!(legacyAPI && current.descriptor.backend === 'local' && expected === 0)
      && (typeof expected !== 'string' || !/^[a-f0-9]{64}$/.test(expected))) throw invalid('保存设置需要当前版本号。');
    if (expected !== (legacyAPI ? current.record.revision : current.descriptor.revision)) throw conflict(current.record);
    if (!current.descriptor.writable) throw unavailable();
  }
  async function nativeWrite(current, patch, resetFields) {
    try {
      if (resetFields) await settings.mutate(namespace, resetFields.map(key => ({ op: 'unset', path: [key] })), current.current.revision);
      else await settings.update(namespace, patch, current.current.revision);
    } catch (error) {
      if (error.code === 'SETTINGS_CONFLICT') throw conflict((await snapshot()).record);
      throw error;
    }
  }
  async function write(patch, expected, resetFields) {
    const current = await snapshot(); assertRevision(expected, current);
    const nextResources={...current.descriptor.value,...patch};
    for(const field of resetFields??[])nextResources[field]=defaults[field];
    try { validateResourceSettings(nextResources); } catch(error) { throw invalid(error.message); }
    if (current.current) await nativeWrite(current, patch, resetFields);
    else {
      const value = { ...preferencesOf(current.legacy), ...patch };
      for (const key of resetFields ?? []) delete value[key];
      await store.put('preferences', value, current.legacy.revision);
    }
    notify(); return (await snapshot()).descriptor;
  }
  const localState = {
    recentReaderIds: () => store.recentReaderIds(),
    async get(key) { return key === 'preferences' ? (await snapshot()).record : store.get(key); },
    put(key, value, expected) {
      if (key !== 'preferences') return store.put(key, value, expected);
      return enqueue(async () => {
        if (!plain(value)) throw invalid('偏好必须是字段对象。');
        const current = await snapshot(); assertRevision(expected, current, true);
        if (current.descriptor.backend === 'local') {
          // Preserve the public LocalState contract, including absent records,
          // legacy field types and full replacement, until DSH takes ownership.
          const saved = await store.put('preferences', clone(value), current.legacy.revision);
          notify(); return saved;
        }
        // Existing browser writes are full-record snapshots, not patches: do not
        // allow a stale/older client to delete preferences it did not understand.
        const currentValue = current.record.value;
        for (const field of Object.keys(currentValue)) if (!own(value, field)) throw invalid('请保留未编辑的偏好字段。');
        const patch = validatePatch(Object.fromEntries(fields.filter(field => own(value, field) && !equal(value[field], currentValue[field])).map(field => [field, value[field]])));
        const nextExtras = extras(value), oldExtras = extras(currentValue), extrasChanged = !equal(nextExtras, oldExtras);
        if (current.current) {
          if (extrasChanged && Object.keys(patch).length) throw invalid('请分别保存 DSH 设置与旧版偏好，避免跨存储部分写入。');
          if (Object.keys(patch).length) await nativeWrite(current, patch);
          if (extrasChanged) await store.put('preferences', { ...preferencesOf(current.legacy), ...nextExtras }, current.legacy.revision);
        } else await store.put('preferences', clone(value), current.legacy.revision);
        notify(); return (await snapshot()).record;
      });
    },
    async list(options = {}) {
      if (options.prefix !== 'preferences') return store.list(options);
      const offset = options.offset ?? 0, limit = options.limit ?? 20;
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10000 || !Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw invalid('状态分页要求 offset 0–10000、limit 1–50。');
      const record = await this.get('preferences');
      const total = record.revision === 0 ? 0 : 1;
      return { records: offset === 0 && total ? [record] : [], total, offset, limit, next_offset: null, hasMore: false, truncated: false };
    },
  };
  return {
    ready, localState,
    async get() { return clone((await snapshot()).descriptor); },
    update(patch, expectedRevision) { const valid = validatePatch(patch); return enqueue(() => write(valid, expectedRevision)); },
    reset(expectedRevision, resetFields = fields) {
      if (!Array.isArray(resetFields) || !resetFields.length || new Set(resetFields).size !== resetFields.length || resetFields.some(key => !fields.includes(key))) throw invalid('请选择有效且不重复的设置字段。');
      return enqueue(() => write({}, expectedRevision, [...resetFields]));
    },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    async dispose() { disposed = true; unwatch?.(); listeners.clear(); await Promise.allSettled([ready, tail]); },
  };
}
