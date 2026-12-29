import { createElement as h, useEffect, useState } from 'react'
import { RESOURCE_DEFAULTS, RESOURCE_FIELDS } from '../resource-policy.mjs'
import { apiRequest, DraftInput, PaperLibraryModelAndNetworkSettings, settingsStyles as styles } from './settings-advanced.mjs'

export const SETTINGS_NAMESPACE = 'paper-library'
const LOCALE = 'paperLibrarySettings'
export const SETTINGS_DEFAULTS = Object.freeze({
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
  // Literal mirror of MODEL_NETWORK_DEFAULTS in src/model-network.mjs (node-only module, never import in browser code).
  network_opencode_go: 'proxy',
  network_deepseek: 'direct',
  network_glm: 'direct',
  network_kimi: 'direct',
  network_proxy_url: '',
  sync_config: '',
  external_sources: '',
})
const fields = Object.keys(SETTINGS_DEFAULTS)
const booleanFields = ['auto_analysis', 'analysis_fill', 'auto_review', 'auto-paper-conversation', 'reading_distribution_enabled', 'reading_distribution_ai']
const stringFields = ['sync_config', 'external_sources', 'network_proxy_url']
const dynamicNetworkKey = key => /^network_[a-z0-9_]+$/.test(key)
const own = (value, key) => Object.prototype.hasOwnProperty.call(value ?? {}, key)
export const valid = (key, value) => booleanFields.includes(key) ? typeof value === 'boolean'
  : key === 'reading_distribution_mode' ? ['density', 'bands'].includes(value)
  : key === 'reading_distribution_smoothing' ? Number.isSafeInteger(value) && value >= 1 && value <= 6
  : key === 'annotation_font_size' ? Number.isInteger(value) && value >= 12 && value <= 24
  : key === 'resource_profile' ? ['eco', 'balanced', 'performance', 'custom'].includes(value)
  : key === 'ui_palette' ? ['jade', 'navy', 'neutral', 'rose', 'apricot', 'system'].includes(value)
  : key === 'ui_language' ? ['system', 'zh', 'en'].includes(value)
  : key === 'reading-panel-side' ? value === 'left' || value === 'right'
  : stringFields.includes(key) ? typeof value === 'string' && value.length <= 4096
  : key in RESOURCE_FIELDS ? Number.isSafeInteger(value) && value >= RESOURCE_FIELDS[key].minimum && value <= RESOURCE_FIELDS[key].maximum
  : dynamicNetworkKey(key) ? ['direct', 'proxy', 'system'].includes(value) : false
const writable = snapshot => snapshot.status === 'ready' && snapshot.mode === 'host'
  && snapshot.writable && Number.isSafeInteger(snapshot.revision)

const locales = {
  zh: {
    reading_distribution: '划线阅读轨迹', 'reading_distribution.hint': '按 PDF 位置展示原生标记分布，帮助回看划线集中处；不代表阅读完成率或理解程度。',
    reading_distribution_enabled: '显示阅读轨迹条带', 'reading_distribution_enabled.hint': '手动与 AI 划线共用一个坐标轴，旧批注会标明推定来源。',
    reading_distribution_mode: '展示方式', 'reading_distribution_mode.hint': '平滑密度概括划线集中处，条带保留位置分布。', density: '平滑密度', bands: '划线条带',
    reading_distribution_ai: '显示 AI 划线分布', 'reading_distribution_ai.hint': '蓝色填充与绿色手动划线叠画。',
    reading_distribution_smoothing: '平滑范围', 'reading_distribution_smoothing.hint': '1–6，值越大越平滑；仅影响密度展示，不改变原始标记。',
    annotation_font_size: '批注字号', 'annotation_font_size.hint': '批注原文、备注和 AI 回复的字号，修改后自动保存。',
    title: 'Paper Library', description: '与资料库内的设置共用主机文件，修改后同步到已打开的阅读页。',
    auto_analysis: '新增或选中文献后自动整理', 'auto_analysis.hint': '新导入或选中且尚无整理记录的 PDF 会按全文分批排队。使用论文对应的 DSH 模型，会消耗模型额度。',
    analysis_fill: '后台整理后补齐空缺资料', 'analysis_fill.hint': '按有原文依据的 AI 建议补缺，保留已有值；新增资料仍需核对。',
    auto_review: '整理完成后生成证据图谱评审草稿', 'auto_review.hint': '在精读笔记之后多一次受限模型调用，产出案例拆解、归因与联合覆盖审计的待审草稿；本地评审覆盖层由 reviewProfile 配置。',
    'auto-paper-conversation': '实时伴学：保存批注后自动回复', 'auto-paper-conversation.hint': '有文字评论的新批注和修改会在主机排队，回复跟随原批注，使用本篇 DSH 模型额度。历史批注不批量重发。',
    'reading-panel-side': '阅读侧栏位置', 'reading-panel-side.hint': '文献库与批注共用的侧栏。', left: '左侧', right: '右侧',
    ui_language: '界面语言', 'ui_language.hint': '默认「跟随 DSH」沿用宿主界面语言；也可固定为中文或 English。切换后已打开的页面立即更新。', 'ui_language.system': '跟随 DSH', 'ui_language.zh': '中文', 'ui_language.en': 'English',
    ui_palette: '界面配色', 'ui_palette.hint': '默认「跟随 DSH」沿用宿主配色；选择其他配色时仅微调纸面底色，文字、边框与按钮继续由 DSH 管理。', jade: '墨绿铜金', navy: '深海蓝灰', neutral: '石墨中性', rose: '樱粉柔光', apricot: '杏橙暖光', system: '跟随 DSH',
    resource_profile: '资源档位', 'resource_profile.hint': '处理内存目标用于分配预览缓存与 PDF 处理预算，不是整个 DSH 的内存硬限制。选择自定义后可调整下方详细预算。', eco: '节能 · 256 MiB', balanced: '均衡 · 512 MiB', performance: '高性能 · 1024 MiB', custom: '自定义',
    'group.automation': '阅读与自动化', 'group.interface': '界面与阅读轨迹', 'group.resources': '资源与性能', 'group.external': '外部来源与数据',
    sync_config: '数据同步服务配置（可选）', 'sync_config.hint': '指向另一个同步/备份插件自己的 JSON 配置；只读其中的目录列表作为外部文献源纳入，留空表示不启用。', 'sync_config.placeholder': '/absolute/path/to/sync-service/config.json',
    external_sources: '额外外部文献源', 'external_sources.hint': 'JSON 数组，每项 {id, root}，根目录写绝对路径。扫描只建符号链接，不改动源目录。', 'external_sources.placeholder': '[{"id":"archive","root":"/Volumes/archive/papers"}]',
    'export.biblatex': '导出文献库 BibLaTeX', 'export.exporting': '正在导出…', 'export.done': '已导出', 'export.unit': '条文献与数据集引用资料',
    'export.hint': '导出文献与数据集的 BibLaTeX 引用资料。演示文稿请在 Slides 工作台中导出。',
    loading: '正在读取主机设置…', unavailable: '当前连接不提供持久化插件设置。可在 Paper Library 内打开设置，使用主机保存。',
    readonly: '主机设置当前只读。', saving: '正在保存到主机…', saved: '已同步到主机',
    conflict: '设置未保存，已显示主机的当前值。请核对后重试。', failed: '无法确认设置已保存。请检查连接后重试。',
    reset: '恢复默认设置', 'reset.hint': '清除这些用户覆盖，恢复 DSH 配置中的默认值。',
    model: '明暗模式与凭据由 DSH 管理；下方可设置资料库全局模型与辅助模型网络。',
    'model.group': '全局模型与推理', 'model.hint': '用于资料库伴学对话、后台整理与批注 AI 回复；未指定时跟随 DSH 默认模型。',
    'model.label': '全局对话与整理模型', 'model.label.hint': '选择资料库任务优先使用的模型，可单独指定推理强度。',
    'model.default': '跟随 DSH 默认模型', 'model.unavailable': '当前不可用', 'model.effective': '当前生效',
    'model.effort': '推理强度', 'model.effort.hint': '留空使用模型默认推理档位。', 'model.effort.default': '模型默认',
    'model.effort.none': '未选择模型或该模型未提供可选推理档位。', 'model.effort.unavailableHint': '已保存的推理强度当前不可用，请选择模型默认或其他档位。',
    'model.save': '保存全局模型', 'model.saving': '正在保存模型…', 'model.saved': '全局模型已保存，后续任务使用新设置。', 'model.failed': '模型设置读取或保存失败，请检查连接后重试。',
    'model.reload': '重新读取模型',
    'network.title': '模型网络', 'network.hint': '翻译、美化等资料库辅助 AI 请求分别选路；直连绕过应用代理，VPN 全局隧道仍由 VPN 规则控制。',
    network_proxy_url: 'HTTP／HTTPS 代理地址', 'network_proxy_url.hint': '留空自动检测系统代理；或填写 http://127.0.0.1:7890 形式的监听地址。', 'network_proxy_url.placeholder': 'http://127.0.0.1:7890',
    'network.direct': '直连', 'network.proxy': '代理', 'network.detected': '当前代理',
    'network.probe': '检查连接', 'network.probing': '正在检查…', 'network.testTranslation': '测试翻译', 'network.testing': '正在测试翻译…',
    'network.unavailable': '模型网络分流当前不可用。', 'network.failed': '网络设置请求失败，请检查连接后重试。', 'network.translationOk': '翻译测试成功',
    language: '语言模型与提示词', 'language.model': '模型', 'language.hint': '翻译优先使用已配置的轻量模型，美化跟随 DSH；也可指定语言模型与补充提示词。',
    'language.default': '自动：轻量翻译／DSH 美化', 'language.missing': '当前不可用', 'language.translate': '翻译补充提示词', 'language.polish': '美化补充提示词',
    'language.target': '默认翻译目标', 'language.target.auto': '自动：中文译为英文，其他译为中文', 'language.target.zh-CN': '中文', 'language.target.en': '英文',
    'language.save': '保存语言设置', 'language.reload': '重新读取（放弃本窗口未保存修改）', 'language.saved': '语言设置已保存。', 'language.conflict': '设置已在其他窗口更改，本窗口的输入仍保留。复制所需内容后可重新读取。',
    'language.failed': '语言设置读取或保存失败，请检查连接后重试。', 'language.loading': '正在读取语言设置…', 'language.saving': '正在保存语言设置…',
  },
  en: {
    reading_distribution: 'Reading mark distribution', 'reading_distribution.hint': 'Shows native marks by PDF position to revisit marked areas, not reading completion or understanding.',
    reading_distribution_enabled: 'Show reading distribution strip', 'reading_distribution_enabled.hint': 'Manual and AI marks share the same axes. Inferred origins are identified in the summary.',
    reading_distribution_mode: 'Display mode', 'reading_distribution_mode.hint': 'Smooth density summarizes clusters; bands retain the position distribution.', density: 'Smooth density', bands: 'Mark bands',
    reading_distribution_ai: 'Show AI marks', 'reading_distribution_ai.hint': 'Blue fill overlays the green manual marks on the same axes.',
    reading_distribution_smoothing: 'Smoothing range', 'reading_distribution_smoothing.hint': '1–6, higher is smoother. Affects density display only, not native marks.',
    annotation_font_size: 'Annotation font size', 'annotation_font_size.hint': 'Text size for excerpts, notes and AI replies. Changes save automatically.',
    ui_language: 'Interface language', 'ui_language.hint': 'Follow DSH by default, or pin Paper Library to Chinese or English. Open views update immediately.', 'ui_language.system': 'Follow DSH', 'ui_language.zh': '中文 (Chinese)', 'ui_language.en': 'English',
    ui_palette: 'Workspace palette', 'ui_palette.hint': 'Follow DSH by default. Other palettes only tint paper surfaces; text, borders and buttons stay owned by DSH.', jade: 'Jade & brass', navy: 'Navy & slate', neutral: 'Graphite neutral', rose: 'Soft rose', apricot: 'Warm apricot', system: 'Follow DSH',
    title: 'Paper Library', description: 'Shared with the library settings on the host. Open readers update when these choices change.',
    auto_analysis: 'Organize imported or selected papers', 'auto_analysis.hint': 'Newly imported or selected PDFs without a prior analysis enter a serial full-text queue. Uses the paper’s DSH model and model quota.',
    analysis_fill: 'Fill missing metadata after analysis', 'analysis_fill.hint': 'Uses source-backed AI suggestions and preserves existing values. Added metadata still needs review.',
    auto_review: 'Draft evidence review after analysis', 'auto_review.hint': 'Runs one bounded review after the close-reading note to draft claims, attribution and coverage audit; local review overlay comes from reviewProfile.',
    'auto-paper-conversation': 'Live companion: reply after saving a comment', 'auto-paper-conversation.hint': 'New or edited comments queue on the host and use this paper’s DSH model. Replies attach to their source annotations. Existing notes are not resent in bulk.',
    'reading-panel-side': 'Reading sidebar position', 'reading-panel-side.hint': 'The shared library and annotations sidebar.', left: 'Left', right: 'Right',
    resource_profile: 'Resource profile', 'resource_profile.hint': 'Memory target for preview cache and PDF processing budgets, not a hard memory cap for DSH. Choose Custom to edit the budgets below.', eco: 'Eco · 256 MiB', balanced: 'Balanced · 512 MiB', performance: 'Performance · 1024 MiB', custom: 'Custom',
    'group.automation': 'Reading and automation', 'group.interface': 'Interface and reading trail', 'group.resources': 'Resources and performance', 'group.external': 'External sources and data',
    sync_config: 'Data sync service config (optional)', 'sync_config.hint': 'Points to a separate sync plugin JSON config; only its folder list is read as external sources. Leave empty to disable.', 'sync_config.placeholder': '/absolute/path/to/sync-service/config.json',
    external_sources: 'Additional external sources', 'external_sources.hint': 'JSON array of {id, root} items with absolute roots. Scanning creates symlinks only and never modifies source folders.', 'external_sources.placeholder': '[{"id":"archive","root":"/Volumes/archive/papers"}]',
    'export.biblatex': 'Export library BibLaTeX', 'export.exporting': 'Exporting…', 'export.done': 'Exported', 'export.unit': 'reference entries',
    'export.hint': 'Exports citation metadata for papers and datasets as BibLaTeX. Export presentations from the Slides workbench.',
    loading: 'Loading host settings…', unavailable: 'This connection does not expose durable plugin settings. Open settings inside Paper Library to save on the host.',
    readonly: 'Host settings are read-only.', saving: 'Saving to the host…', saved: 'Synced to the host',
    conflict: 'Settings were not saved. Current host values are shown; review them and retry.', failed: 'Could not confirm the save. Check the connection and retry.',
    reset: 'Restore defaults', 'reset.hint': 'Clears these user overrides and restores the DSH configuration defaults.',
    model: 'Light/dark mode and credentials are managed by DSH. Choose the library model and auxiliary network below.',
    'model.group': 'Global model and reasoning', 'model.hint': 'Used by companion chat, background analysis and annotation replies. Falls back to the DSH default model when unset.',
    'model.label': 'Global conversation and analysis model', 'model.label.hint': 'Preferred model for library tasks, with an optional reasoning effort override.',
    'model.default': 'Follow DSH default model', 'model.unavailable': 'Unavailable', 'model.effective': 'Effective now',
    'model.effort': 'Reasoning effort', 'model.effort.hint': 'Leave empty to use the model default effort.', 'model.effort.default': 'Model default',
    'model.effort.none': 'No model selected or this model offers no reasoning effort options.', 'model.effort.unavailableHint': 'The saved reasoning effort is currently unavailable. Choose model default or another level.',
    'model.save': 'Save global model', 'model.saving': 'Saving model…', 'model.saved': 'Global model saved. Future tasks will use it.', 'model.failed': 'Could not load or save model settings. Check the connection and retry.',
    'model.reload': 'Reload models',
    'network.title': 'Model network', 'network.hint': 'Routes auxiliary library AI requests separately. Direct bypasses the app proxy; VPN tunnels still follow VPN rules.',
    network_proxy_url: 'HTTP／HTTPS proxy URL', 'network_proxy_url.hint': 'Leave empty to auto-detect system proxy, or enter an address such as http://127.0.0.1:7890.', 'network_proxy_url.placeholder': 'http://127.0.0.1:7890',
    'network.direct': 'Direct', 'network.proxy': 'Proxy', 'network.detected': 'Current proxy',
    'network.probe': 'Check connection', 'network.probing': 'Checking…', 'network.testTranslation': 'Test translation', 'network.testing': 'Testing translation…',
    'network.unavailable': 'Model network routing is currently unavailable.', 'network.failed': 'Network settings request failed. Check the connection and retry.', 'network.translationOk': 'Translation test succeeded',
    language: 'Language model and prompts', 'language.model': 'Model', 'language.hint': 'Translation prefers a configured lightweight model; polishing follows DSH. An explicit language model overrides both.',
    'language.default': 'Auto: fast translation / DSH polishing', 'language.missing': 'Unavailable', 'language.translate': 'Additional translation instructions', 'language.polish': 'Additional polishing instructions',
    'language.target': 'Default translation target', 'language.target.auto': 'Automatic: Chinese to English, otherwise Chinese', 'language.target.zh-CN': 'Chinese', 'language.target.en': 'English',
    'language.save': 'Save language settings', 'language.reload': 'Reload (discard unsaved changes here)', 'language.saved': 'Language settings saved.', 'language.conflict': 'Settings changed in another window. Your input remains here; copy it before reloading.',
    'language.failed': 'Could not load or save language settings. Check the connection and retry.', 'language.loading': 'Loading language settings…', 'language.saving': 'Saving language settings…',
  },
}

/** The native scope may resolve after a rejected write; acknowledge only its accepted readback. */
export function createSettingsCardModel(scope) {
  let state = 'idle'
  let pending
  let disposed = false
  let unsubscribe
  const listeners = new Set()
  const notify = () => { if (!disposed) for (const listener of listeners) listener() }
  const getSnapshot = () => ({ scope: scope.getSnapshot(), state, pending })
  const mutate = async ops => {
    const before = scope.getSnapshot()
    if (disposed || state === 'saving' || !writable(before)) return false
    pending = Object.fromEntries(ops.map(op => [op.path[0], op.op === 'set' ? op.value : before.base?.[op.path[0]] ?? SETTINGS_DEFAULTS[op.path[0]]]))
    state = 'saving'; notify()
    try {
      await scope.mutate(ops, before.revision)
      if (disposed) return false
      const after = scope.getSnapshot()
      const accepted = writable(after) && ops.every(op => op.op === 'set'
        ? own(after.user, op.path[0]) && after.user[op.path[0]] === op.value && after.value?.[op.path[0]] === op.value
        : !own(after.user, op.path[0]) && after.value?.[op.path[0]] === (after.base?.[op.path[0]] ?? SETTINGS_DEFAULTS[op.path[0]]))
      pending = undefined; state = accepted ? 'saved' : 'conflict'; notify()
      return accepted
    } catch {
      if (!disposed) { pending = undefined; state = 'failed'; notify() }
      return false
    }
  }
  const resetWithScope = async () => {
    const before = scope.getSnapshot()
    if (disposed || state === 'saving' || !writable(before)) return false
    pending = Object.fromEntries(fields.map(key => [key, before.base?.[key] ?? SETTINGS_DEFAULTS[key]]))
    state = 'saving'; notify()
    try {
      await scope.reset()
      if (disposed) return false
      const after = scope.getSnapshot()
      const accepted = writable(after) && fields.every(key => !own(after.user, key))
      pending = undefined; state = accepted ? 'saved' : 'conflict'; notify()
      return accepted
    } catch {
      if (!disposed) { pending = undefined; state = 'failed'; notify() }
      return false
    }
  }
  return {
    getSnapshot,
    subscribe(listener) {
      if (disposed) return () => {}
      listeners.add(listener)
      if (!unsubscribe) unsubscribe = scope.subscribe(notify)
      return () => { listeners.delete(listener); if (!listeners.size) { unsubscribe?.(); unsubscribe = undefined } }
    },
    set(key, value) {
      if ((!fields.includes(key) && !dynamicNetworkKey(key)) || !valid(key, value)) return Promise.resolve(false)
      return mutate([{ op: 'set', path: [key], value }])
    },
    reset: () => typeof scope.reset === 'function' ? resetWithScope() : mutate(fields.map(key => ({ op: 'unset', path: [key] }))),
    dispose() { disposed = true; unsubscribe?.(); unsubscribe = undefined; listeners.clear() },
  }
}

const muted = styles.muted
const control = styles.control

/** Language settings have their own revision; failed or concurrent saves retain the draft. */
export function createLanguageSettingsModel(request) {
  let snapshot = { status: 'idle', value: null, revision: null, models: [], defaultModel: null, dirty: false }
  let disposed = false, editVersion = 0
  const listeners = new Set()
  const update = patch => { if (!disposed) { snapshot = { ...snapshot, ...patch }; for (const listener of listeners) listener() } }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    async load() {
      if (disposed || ['loading', 'saving'].includes(snapshot.status)) return false
      update({ status: 'loading' })
      try {
        const result = await request('language_settings_get', {})
        if (disposed) return false
        editVersion++
        update({ status: 'ready', value: result.value, revision: result.revision, models: result.models || [], defaultModel: result.default_model, dirty: false })
        return true
      } catch { update({ status: 'failed' }); return false }
    },
    set(key, value) {
      if (disposed || !snapshot.value || !['model', 'translate_prompt', 'polish_prompt', 'target_language'].includes(key)) return
      editVersion++
      update({ value: { ...snapshot.value, [key]: value }, dirty: true, status: ['saving', 'conflict'].includes(snapshot.status) ? snapshot.status : 'ready' })
    },
    async save() {
      if (disposed || !snapshot.value || snapshot.revision == null || ['loading', 'saving', 'conflict'].includes(snapshot.status)) return false
      const value = snapshot.value, revision = snapshot.revision, version = editVersion
      update({ status: 'saving' })
      try {
        const result = await request('language_settings_update', { value, expected_revision: revision })
        if (disposed) return false
        const changed = editVersion !== version
        update({ revision: result.revision, value: changed ? snapshot.value : result.value, dirty: changed, status: changed ? 'ready' : 'saved' })
        return true
      } catch (error) { update({ status: error?.code === 'STATE_CONFLICT' ? 'conflict' : 'failed' }); return false }
    },
    dispose() { disposed = true; listeners.clear() },
  }
}

/** Adapt the existing HTTP settings API to the card's revision-aware scope. */
export function createHttpSettingsScope(request) {
  let snapshot = { status: 'loading', mode: 'host', writable: false, revision: 0 }
  let remoteRevision, disposed = false, busy = false
  const listeners = new Set()
  const publish = next => { if (!disposed) { snapshot = next; for (const listener of listeners) listener() } }
  const accept = result => {
    remoteRevision = result.revision
    publish({ status: 'ready', mode: result.backend === 'dsh' && result.available ? 'host' : 'unavailable', writable: !!result.writable,
      revision: snapshot.revision + 1, value: result.value || {}, user: result.user || {}, base: result.base || {},
      resourceFields: result.resource_fields || snapshot.resourceFields || {}, resourceProfiles: result.resource_profiles || null, resourceWarning: result.resource_warning || '' })
  }
  const recover = async error => {
    try { accept(await request('settings_get', {})) } catch { publish({ ...snapshot, status: 'unavailable', writable: false }) }
    throw error
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    async refresh() {
      if (busy || disposed) return
      busy = true
      try { accept(await request('settings_get', {})) } catch { publish({ ...snapshot, status: 'unavailable', writable: false }) } finally { busy = false }
    },
    async mutate(ops, revision) {
      if (busy || disposed || revision !== snapshot.revision || ops.some(op => op.op !== 'set')) throw new Error('Settings changed')
      busy = true
      try {
        const patch = Object.fromEntries(ops.map(op => [op.path[0], op.value]))
        accept(await request('settings_update', { patch, expected_revision: remoteRevision }))
      } catch (error) { await recover(error) } finally { busy = false }
    },
    async reset() {
      if (busy || disposed) return
      busy = true
      try { accept(await request('settings_reset', { expected_revision: remoteRevision })) } catch (error) { await recover(error) } finally { busy = false }
    },
    dispose() { disposed = true; listeners.clear() },
  }
}

const languageRequest = apiRequest

export function PaperLibraryLanguageSettings({ model, t }) {
  const [snapshot, setSnapshot] = useState(model.getSnapshot())
  useEffect(() => {
    const refresh = () => setSnapshot(model.getSnapshot())
    const unsubscribe = model.subscribe(refresh)
    refresh()
    if (!model.getSnapshot().dirty) void model.load()
    return unsubscribe
  }, [model])
  const { value, models, status } = snapshot
  const busy = status === 'loading' || status === 'saving'
  const selected = value?.model ? JSON.stringify([value.model.provider, value.model.model]) : ''
  const choices = models.map(item => ({ key: JSON.stringify([item.provider, item.id]), name: item.name || item.id, model: { provider: item.provider, model: item.id } }))
  const groups = new Map()
  for (const item of choices) {
    const group = groups.get(item.model.provider) || []
    group.push(item); groups.set(item.model.provider, group)
  }
  const missing = selected && !choices.some(item => item.key === selected)
  const statusKey = ['loading', 'saving', 'saved', 'failed', 'conflict'].includes(status) ? `language.${status}` : null
  return h('section', { 'aria-label': t('language'), style: { marginTop: '20px', minWidth: 0 } },
    h('h3', { style: styles.groupTitle }, t('language')),
    h('p', { style: { ...muted, margin: '0 0 4px' } }, t('language.hint')),
    value ? h('label', { style: { display: 'grid', gap: '5px', padding: '10px 0', borderTop: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))' } }, t('language.model'),
      h('select', { value: selected, disabled: busy, style: styles.select, onChange: event => model.set('model', choices.find(item => item.key === event.currentTarget.value)?.model || null) },
        h('option', { value: '' }, t('language.default')),
        missing ? h('option', { value: selected }, `${value.model.provider} / ${value.model.model} (${t('language.missing')})`) : null,
        ...[...groups].map(([provider, items]) => h('optgroup', { key: provider, label: provider },
          ...items.map(item => h('option', { key: item.key, value: item.key }, item.name)))))) : null,
    value ? h('label', { style: { display: 'grid', gap: '5px', padding: '10px 0', borderTop: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))' } }, t('language.target'),
      h('select', { value: value.target_language || 'auto', disabled: busy, style: styles.select, onChange: event => model.set('target_language', event.currentTarget.value) },
        ...['auto', 'zh-CN', 'en'].map(target => h('option', { key: target, value: target }, t(`language.target.${target}`))))) : null,
    ...['translate', 'polish'].map(kind => value ? h('label', { key: kind, style: { display: 'grid', gap: '5px', padding: '10px 0', borderTop: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))' } }, t(`language.${kind}`),
      h('textarea', { value: value[`${kind}_prompt`] || '', maxLength: 2000, rows: 3, disabled: busy, style: { ...control, width: '100%', resize: 'vertical' }, onChange: event => model.set(`${kind}_prompt`, event.currentTarget.value) })) : null),
    h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', padding: '10px 0' } },
      h('button', { type: 'button', style: styles.button, disabled: !value || busy || !!missing || status === 'conflict', onClick: () => void model.save() }, t('language.save')),
      h('button', { type: 'button', style: styles.button, disabled: busy, onClick: () => void model.load() }, t('language.reload')),
      statusKey ? h('span', { role: ['failed', 'conflict'].includes(status) ? 'alert' : 'status', style: { ...muted, color: ['failed', 'conflict'].includes(status) ? 'var(--dsw-alias-state-error-primary, #b33939)' : muted.color } }, t(statusKey)) : null))
}

/** Flat DSH-native settings body; the host section already provides the surrounding card chrome. */
export function PaperLibrarySettingsCard({ model, t, onMount, canReset = true, request = languageRequest }) {
  const [snapshot, setSnapshot] = useState(model.getSnapshot())
  const [exportState, setExportState] = useState({ busy: false, text: '', error: false })
  useEffect(() => {
    const refresh = () => setSnapshot(model.getSnapshot())
    const dispose = model.subscribe(refresh)
    refresh()
    onMount?.()
    return dispose
  }, [model, onMount])
  const { scope, state, pending } = snapshot
  const disabled = !writable(scope) || state === 'saving'
  const status = scope.status === 'loading' ? 'loading' : scope.status !== 'ready' || scope.mode !== 'host'
    ? 'unavailable' : !scope.writable ? 'readonly' : state === 'idle' ? null : state
  const valueOf = key => own(pending, key) ? pending[key] : valid(key, scope.value?.[key]) ? scope.value[key] : SETTINGS_DEFAULTS[key]
  const profile = valueOf('resource_profile')
  const renderControl = key => {
    const id = `paper-library-setting-${key}`
    const value = valueOf(key)
    const aria = `${id}-hint`
    if (key === 'reading_distribution_mode') return h('select', { id, value, disabled, 'aria-describedby': aria, style: styles.select, onChange: event => { void model.set(key, event.currentTarget.value) } }, ...['density', 'bands'].map(option => h('option', { key: option, value: option }, t(option))))
    if (key === 'reading_distribution_smoothing') return h('select', { id, value, disabled, 'aria-describedby': aria, style: styles.select, onChange: event => { void model.set(key, Number(event.currentTarget.value)) } }, ...Array.from({ length: 6 }, (_, index) => index + 1).map(option => h('option', { key: option, value: option }, String(option))))
    if (key === 'annotation_font_size') return h('select', { id, value, disabled, 'aria-describedby': aria, style: styles.select, onChange: event => { void model.set(key, Number(event.currentTarget.value)) } }, ...Array.from({ length: 13 }, (_, index) => index + 12).map(option => h('option', { key: option, value: option }, `${option} px`)))
    if (key === 'resource_profile') return h('select', { id, value, disabled, 'aria-describedby': aria, style: styles.select, onChange: event => { void model.set(key, event.currentTarget.value) } }, ...['eco', 'balanced', 'performance', 'custom'].map(option => h('option', { key: option, value: option }, t(option))))
    if (key === 'ui_language') return h('select', { id, value, disabled, 'aria-describedby': aria, style: styles.select, onChange: event => { void model.set(key, event.currentTarget.value) } }, ...['system', 'zh', 'en'].map(option => h('option', { key: option, value: option }, t(`ui_language.${option}`))))
    if (key === 'ui_palette') return h('select', { id, value, disabled, 'aria-describedby': aria, style: styles.select, onChange: event => { void model.set(key, event.currentTarget.value) } }, ...['jade', 'navy', 'neutral', 'rose', 'apricot', 'system'].map(option => h('option', { key: option, value: option }, t(option))))
    if (key === 'reading-panel-side') return h('select', { id, value, disabled, 'aria-describedby': aria, style: styles.select, onChange: event => { void model.set(key, event.currentTarget.value) } },
      h('option', { value: 'left' }, t('left')), h('option', { value: 'right' }, t('right')))
    if (stringFields.includes(key)) return h(DraftInput, { id, type: 'text', value, disabled, placeholder: t(`${key}.placeholder`), style: styles.textInput, 'aria-describedby': aria, onCommit: next => model.set(key, next) })
    if (key in RESOURCE_FIELDS) {
      const rule = scope.resourceFields?.[key] || RESOURCE_FIELDS[key]
      return h(DraftInput, { id, type: 'number', value: scope.value?.[key] ?? value, min: rule.minimum, max: rule.maximum, disabled: disabled || profile !== 'custom', style: styles.textInput, 'aria-describedby': aria, onCommit: next => model.set(key, next) })
    }
    return h('input', { id, type: 'checkbox', checked: value === true, disabled, 'aria-describedby': aria, style: styles.checkbox, onChange: event => { void model.set(key, event.currentTarget.checked) } })
  }
  const renderRow = (key, first = false) => {
    const id = `paper-library-setting-${key}`
    const rule = scope.resourceFields?.[key] || RESOURCE_FIELDS[key]
    const labelText = key in RESOURCE_FIELDS ? rule.label : t(key)
    const hintText = key in RESOURCE_FIELDS ? `${rule.minimum}–${rule.maximum}` : t(`${key}.hint`)
    return h('div', { key, 'data-setting-key': key, style: first ? styles.rowFirst : styles.row },
      h('div', { style: { minWidth: 0 } },
        h('label', { htmlFor: id, style: { ...styles.label, cursor: disabled ? 'default' : 'pointer' } }, labelText),
        h('p', { id: `${id}-hint`, style: { ...muted, margin: '3px 0 0' } }, hintText)),
      renderControl(key))
  }
  const exportLibrary = async () => {
    if (exportState.busy) return
    setExportState({ busy: true, text: t('export.exporting'), error: false })
    try {
      const result = await request('export_library', { format: 'biblatex' })
      const blob = new Blob([result.text || ''], { type: result.mime || 'text/plain;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      try {
        const link = document.createElement('a')
        link.href = url
        link.download = result.filename || 'references.bib'
        document.body?.append(link)
        link.click()
        link.remove?.()
      } finally { URL.revokeObjectURL(url) }
      setExportState({ busy: false, text: `${t('export.done')} ${result.count ?? 0} ${t('export.unit')}`, error: false })
    } catch (error) {
      setExportState({ busy: false, text: error?.message || t('failed'), error: true })
    }
  }
  const group = (title, children, first = false, hint = null) => h('section', { key: title, style: { ...styles.group, marginTop: first ? 0 : '20px' } },
    h('h3', { style: styles.groupTitle }, title),
    hint ? h('p', { style: { ...muted, margin: '0 0 4px' } }, hint) : null,
    ...children)
  return h('section', { 'data-paper-library-settings': true, 'aria-label': t('title'), style: {
    padding: 0, font: 'inherit', fontSize: '13px', color: 'var(--dsw-alias-label-primary, inherit)', minWidth: 0, overflowWrap: 'anywhere',
  } },
  group(t('group.automation'), ['auto_analysis', 'analysis_fill', 'auto_review', 'auto-paper-conversation', 'reading-panel-side', 'annotation_font_size'].map((key, index) => renderRow(key, index === 0)), true),
  group(t('group.interface'), ['ui_palette', 'ui_language', 'reading_distribution_enabled', 'reading_distribution_mode', 'reading_distribution_ai', 'reading_distribution_smoothing'].map((key, index) => renderRow(key, index === 0)), false, t('reading_distribution.hint')),
  group(t('group.resources'), [
    renderRow('resource_profile', true),
    ...Object.keys(RESOURCE_FIELDS).map(key => renderRow(key)),
    scope.resourceWarning ? h('p', { key: 'resource-warning', role: 'status', style: { ...muted, color: 'var(--dsw-alias-state-error-primary, #b33939)' } }, scope.resourceWarning) : null,
  ]),
  group(t('group.external'), [
    renderRow('sync_config', true),
    renderRow('external_sources'),
    h('div', { key: 'export', style: styles.row },
      h('div', { style: { minWidth: 0 } },
        h('label', { htmlFor: 'paper-library-export-library', style: styles.label }, t('export.biblatex')),
        h('p', { id: 'paper-library-export-library-hint', style: { ...muted, margin: '3px 0 0' } }, t('export.hint'))),
      h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', justifyContent: 'flex-end' } },
        h('button', { id: 'paper-library-export-library', type: 'button', 'data-export-library': true, 'aria-describedby': 'paper-library-export-library-hint', style: styles.button, disabled: exportState.busy, onClick: () => { void exportLibrary() } }, exportState.busy ? t('export.exporting') : t('export.biblatex')),
        exportState.text ? h('span', { role: exportState.error ? 'alert' : 'status', style: { ...muted, color: exportState.error ? 'var(--dsw-alias-state-error-primary, #b33939)' : muted.color } }, exportState.text) : null)),
  ]),
  h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center', marginTop: '12px', paddingTop: '10px', borderTop: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))' } },
    canReset ? h('button', { type: 'button', disabled, title: t('reset.hint'), style: { ...styles.button, cursor: disabled ? 'default' : 'pointer' }, onClick: () => { void model.reset() } }, t('reset')) : null,
    status ? h('span', { role: ['conflict', 'failed'].includes(status) ? 'alert' : 'status', style: { ...muted, color: ['conflict', 'failed'].includes(status) ? 'var(--dsw-alias-state-error-primary, #b33939)' : muted.color } }, t(status)) : null),
  h('p', { style: { ...muted, margin: '12px 0 0' } }, t('model')))
}

/** Only namespace invalidations cross to a same-origin reader; values and credentials stay on the host. */
export function bindSettingsInvalidation({ window, target, scope }) {
  const origin = window.location.origin
  let previous
  let active = true
  const publish = (force = false) => {
    if (!active) return
    const snapshot = scope.getSnapshot()
    if (snapshot.status !== 'ready' || snapshot.mode !== 'host' || !Number.isSafeInteger(snapshot.revision)) return
    if (!force && snapshot.revision === previous) return
    previous = snapshot.revision
    target.postMessage({ type: 'paper-library:settings-changed', version: 1, namespace: SETTINGS_NAMESPACE, revision: snapshot.revision }, origin)
  }
  const request = event => {
    if (event.origin !== origin || event.source !== target || event.data?.version !== 1
      || !['paper-library:settings-ready', 'paper-library:ready'].includes(event.data?.type)) return
    publish(true)
  }
  window.addEventListener('message', request)
  const unsubscribe = scope.subscribe(() => publish())
  publish()
  return () => { active = false; unsubscribe(); window.removeEventListener('message', request) }
}

/** The optional service and keyed slot do not gate the library tab on older/minimal deployments. */
export function registerPaperLibrarySettings(ctx, window) {
  const httpScope = createHttpSettingsScope(languageRequest)
  const httpModel = createSettingsCardModel(httpScope)
  const language = createLanguageSettingsModel(languageRequest)
  let scope = httpScope
  const frames = new Set()
  const bind = target => {
    const binding = { target, dispose: scope ? bindSettingsInvalidation({ window, target, scope }) : undefined }
    frames.add(binding)
    return () => { binding.dispose?.(); frames.delete(binding) }
  }
  const setScope = next => {
    scope = next
    for (const binding of frames) {
      binding.dispose?.()
      binding.dispose = bindSettingsInvalidation({ window, target: binding.target, scope })
    }
  }
  if (ctx.effect && ctx.locale && ctx.slots) {
    ctx.effect(() => ctx.locale.register(LOCALE, locales), 'paper-library: settings locale')
    const t = ctx.locale.bind(LOCALE)
    const refresh = () => { void httpScope.refresh() }
    const settingsGlyph = ({ size = 16, className, active } = {}) => h('svg', { width: size, height: size, viewBox: '0 0 24 24', className, 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor', strokeWidth: active ? 1.9 : 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }, h('path', { d: 'M4 4.5A2.5 2.5 0 0 1 6.5 2H19v20H6.5A2.5 2.5 0 0 1 4 19.5z' }), h('path', { d: 'M4 17.5h15' }))
    const renderFullBody = model => h('div', { style: { maxWidth: '760px', font: 'inherit', minWidth: 0 } },
      h('h2', { style: { margin: '0 0 6px', fontSize: '18px', lineHeight: 1.35, fontWeight: 600, color: 'var(--dsw-alias-label-primary, inherit)' } }, t('title')),
      h('p', { style: { margin: '0 0 14px', fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-label-secondary, #61666b)' } }, t('description')),
      h(PaperLibrarySettingsCard, { model, t, onMount: refresh, canReset: true, request: languageRequest }),
      h(PaperLibraryModelAndNetworkSettings, { model, request: languageRequest, t }),
      h(PaperLibraryLanguageSettings, { model: language, t }))
    ctx.effect(() => ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
      name: 'settings.section.icon', id: SETTINGS_NAMESPACE,
    }, props => settingsGlyph(props))), 'paper-library: settings section icon')
    ctx.effect(() => ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
      name: 'plugins.bundle.config', key: '@mappedinfo/dsh-paper-library', locale: LOCALE,
      inject: () => ({ model: httpModel }),
    }, props => props.view === 'page' ? h('div', { style: { padding: '8px 0', maxWidth: '780px' } }, renderFullBody(props.model)) : null)), 'paper-library: plugin bundle config')
    ctx.effect(() => ctx.slots.inject('settings.section', () => ctx.slots.register({
      name: 'settings.section', id: SETTINGS_NAMESPACE, order: 35, label: () => t('title'), locale: LOCALE,
      inject: () => ({ model: httpModel, language }),
    }, props => h('div', { 'data-paper-library-settings-section': true, style: { maxWidth: '760px', padding: '4px 0', font: 'inherit', minWidth: 0 } },
      h('h2', { style: { margin: '0 0 6px', fontSize: '18px', lineHeight: 1.35, fontWeight: 600, color: 'var(--dsw-alias-label-primary, inherit)' } }, t('title')),
      h('p', { style: { margin: '0 0 14px', fontSize: '12px', lineHeight: 1.5, color: 'var(--dsw-alias-label-secondary, #61666b)' } }, t('description')),
      h(PaperLibrarySettingsCard, { model: props.model, t, onMount: refresh, canReset: true, request: languageRequest }),
      h(PaperLibraryModelAndNetworkSettings, { model: props.model, request: languageRequest, t }),
      h(PaperLibraryLanguageSettings, { model: props.language, t })))), 'paper-library: settings section')
    ctx.effect(() => () => {
      for (const binding of frames) { binding.dispose?.(); binding.dispose = undefined }
      httpModel.dispose(); httpScope.dispose(); language.dispose()
    }, 'paper-library: settings section cleanup')
  }
  ctx.inject?.(['settingsScope'], settingsCtx => {
    const nativeScope = settingsCtx.settingsScope.bind({ namespace: SETTINGS_NAMESPACE })
    const model = createSettingsCardModel(nativeScope)
    const t = settingsCtx.locale.bind(LOCALE)
    settingsCtx.effect(() => settingsCtx.slots.inject('settings.plugin.item', () => settingsCtx.slots.register({
      name: 'settings.plugin.item', key: SETTINGS_NAMESPACE, locale: LOCALE,
      inject: () => ({ model }),
    }, props => h(PaperLibrarySettingsCard, { ...props, t }))), 'paper-library: settings card')
    settingsCtx.effect(() => {
      setScope(nativeScope)
      return () => {
        model.dispose(); setScope(httpScope)
      }
    }, 'paper-library: settings bridge')
  })
  return { bind }
}
