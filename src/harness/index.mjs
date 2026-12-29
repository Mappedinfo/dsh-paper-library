import { createPaperModel } from './paper-model.mjs'
import { createFieldRadarExporter } from './field-radar-export.mjs'
import { createFieldRadarStore } from './field-radar.mjs'
import { createFieldRadarAnalysis } from './field-radar-analysis.mjs'
import * as dshTools from '@deepseek-ai/dsh-tools'
import * as dshLlm from '@deepseek-ai/dsh-llm'
import { core, dispatch } from '../bridge.mjs'
import { RESOURCE_FIELDS } from '../resource-policy.mjs'
import { createFetchHandler } from '../http.mjs'
import { resolveConfig } from './config.mjs'
import { createExternalSources } from './external-sources.mjs'
import { createHarnessAI, discoverModels, selectCaptionModel } from './ai.mjs'
import { createModelNetwork, MODEL_NETWORK_DEFAULTS } from '../model-network.mjs'
import { createNodeHandler } from './http.mjs'
import { registerLibraryTools } from './tools.mjs'
import { registerBundledSkills } from './skills.mjs'
import { createPaperChat } from './paper-chat.mjs'
import { createLocalStateStore } from '../local-state.mjs'
import { createInkQueue } from '../ink-queue.mjs'
import { createLanguageLearning } from './language-learning.mjs'
import { createEncyclopediaAuthor } from './encyclopedia-author.mjs'
import { createHandwriting } from './handwriting.mjs'
import { createAnnotationCaption } from './annotation-caption.mjs'
import { createLibraryKnowledge } from './library-knowledge.mjs'
import { createPaperAnalysis } from './paper-analysis.mjs'
import { createPaperAnalysisAgent } from './paper-analysis-agent.mjs'
import { createCitationClaims } from '../citation-claims.mjs'
import { createQueuedPaperAnalysis } from './paper-analysis-queue.mjs'
import { createChallengeMining } from './challenge-mining.mjs'
import { createLatexAI } from './latex-ai.mjs'
import { createLatexResearch } from './latex-research.mjs'
import { createScholarlySearch } from './scholarly-search.mjs'
import { createDeepSeekPublicResearch } from './deepseek-public-research.mjs'
import { createDeepSeekSpeech } from './deepseek-speech.mjs'
import { createHarnessToolAI } from './tool-ai.mjs'
import { createLatexWorkspace } from './latex-workspace.mjs'
import { createBoardStore } from './board-store.mjs'
import { createCompanionQueue } from './companion-queue.mjs'
import Schema from '@deepseek-ai/schemastery'
import { createPaperLibrarySettings, createPaperLibrarySettingsSchema } from './settings.mjs'

const { defineTool, assertSupportedJsonSchema, validateJsonSchemaValue } = dshTools
const { createUserMessage, createAssistantMessage, createToolResultMessage, BlockAssembler } = dshLlm

export const name = 'paper-library'
export const inject = ['tools', 'llm']

/** Preferences projected into 设置 → 插件: volatile fields resolve live from the
 * profile config, hot-reload in place and back the auto-generated settings form.
 * Keep constraints out of here (the loader validates on boot); range checks belong
 * to the settings adapter in ./settings.mjs. Unknown config keys pass through. */
export const Config = Schema.object({
  auto_analysis: Schema.boolean().default(true).description('新增或选中文献后自动整理（按全文分批排队，使用资料库全局模型额度）。').volatile(),
  analysis_fill: Schema.boolean().default(true).description('整理完成后补齐空缺资料（有原文依据才补缺，保留已有资料）。').volatile(),
  auto_review: Schema.boolean().default(true).description('整理完成后生成证据图谱评审草稿（待审）。').volatile(),
  'auto-paper-conversation': Schema.boolean().default(false).description('实时伴学：保存批注后自动回复。').volatile(),
  'reading-panel-side': Schema.union([Schema.const('left'), Schema.const('right')]).default('left').description('阅读侧栏位置（left 左侧 / right 右侧）。').volatile(),
  annotation_font_size: Schema.number().min(12).max(24).step(1).default(14).description('批注内容字号（12–24 px），用于原文、备注与 AI 回复。').volatile(),
  reading_distribution_enabled: Schema.boolean().default(false).description('划线阅读轨迹：默认关闭，开启后按 PDF 位置显示原生标记分布，不表示读完或理解程度。').volatile(),
  reading_distribution_mode: Schema.union([Schema.const('density'), Schema.const('bands')]).default('density').description('划线阅读轨迹：density 平滑密度 / bands 划线条带。').volatile(),
  reading_distribution_ai: Schema.boolean().default(true).description('显示 AI 划线分布，与手动划线共用坐标轴。').volatile(),
  reading_distribution_smoothing: Schema.number().min(1).max(6).step(1).default(3).description('划线阅读轨迹平滑范围（1–6），值越大密度越平滑；不改变原始标记。').volatile(),
  ui_palette: Schema.union([Schema.const('jade'), Schema.const('navy'), Schema.const('neutral'), Schema.const('rose'), Schema.const('apricot'), Schema.const('system')]).default('system').description('Paper Library 配色：默认 system 跟随 DSH；jade/navy/neutral/rose/apricot 仅微调工作台纸面底色，文字、边框与按钮沿用宿主配色；明暗模式始终跟随宿主。').volatile(),
  ui_language: Schema.union([Schema.const('system'), Schema.const('zh'), Schema.const('en')]).default('system').description('Paper Library 界面语言：默认 system 跟随 DSH，也可固定为 zh 中文或 en English。').volatile(),
  resource_profile: Schema.union(['eco','balanced','performance','custom'].map(value=>Schema.const(value))).default('balanced').description('资源档位：节能256 / 均衡512 / 高性能1024 MiB处理目标，custom自定义；不是整个DSH内存硬上限。').volatile(),
  ...Object.fromEntries(Object.entries(RESOURCE_FIELDS).map(([key,rule])=>[key,Schema.number().default(rule.default).description(`${rule.label}：${rule.minimum}–${rule.maximum}，自定义档生效。`).volatile()])),
  ...Object.fromEntries(Object.entries(MODEL_NETWORK_DEFAULTS).map(([key,value])=>[key,(key==='network_proxy_url'?Schema.string().default(value):Schema.union(['direct','proxy','system'].map(mode=>Schema.const(mode))).default(value)).description('资料库辅助模型网络：direct 直连 / proxy 使用指定或检测到的 HTTP 代理 / system 跟随 DSH；代理地址留空时检测环境及 macOS 系统代理。').volatile()])),
  sync_config: Schema.string().default('').description('数据同步服务配置文件（绝对路径，留空不启用）。').volatile(),
  external_sources: Schema.string().default('').description('额外外部文献源（JSON 数组文本，留空不启用）。').volatile(),
  latex_starter: Schema.boolean().default(true).description('新建 LaTeX 文件夹时生成 starter 文件。').volatile(),
  latex_auto_compile: Schema.boolean().default(true).description('LaTeX 保存后自动编译。').volatile(),
  latex_engine: Schema.union([Schema.const('xelatex'), Schema.const('pdflatex'), Schema.const('lualatex')]).default('xelatex').description('LaTeX 编译引擎（xelatex / pdflatex / lualatex）。').volatile(),
  latex_theme: Schema.union(['system', 'overleaf-light', 'overleaf-dark', 'vscode-light', 'vscode-dark', 'quiet-light', 'parchment', 'midnight'].map(value=>Schema.const(value))).default('system').description('LaTeX 工作台主题：跟随宿主、Overleaf 风格明暗、VS Code 明暗、Quiet Light、纸色或夜色。').volatile(),
  latex_editor_font: Schema.union(['mono','menlo','monaco','source-code-pro','jetbrains-mono','serif','sans'].map(value=>Schema.const(value))).default('mono').description('源码编辑器字体；未安装的字体使用本机备用字体。').volatile(),
  latex_editor_font_size: Schema.number().min(10).max(28).step(1).default(13).description('源码编辑器字号（10–28 px），不改变编译 PDF。').volatile(),
  latex_editor_background: Schema.string().default('theme').description('源码背景：theme 跟随主题，或 #RRGGBB 自选颜色。').volatile(),
  latex_editor_line_height: Schema.union(['compact','normal','relaxed'].map(value=>Schema.const(value))).default('normal').description('源码行距：紧凑、标准或宽松。').volatile(),
  latex_accent: Schema.string().default('system').description('LaTeX 界面强调色：system 跟随主题，或输入 #RRGGBB 自选颜色；不改变 PDF 批注颜色。').volatile(),
  latex_path_font: Schema.union([Schema.const('pixel'), Schema.const('mono'), Schema.const('system')]).default('mono').description('LaTeX 文件路径字体（mono 等宽，默认 / system 跟随界面 / pixel 像素复古）。').volatile(),
  latex_split: Schema.number().default(50).description('LaTeX 源码窗格宽度百分比（25–75）。').volatile(),
  latex_sync_folder: Schema.boolean().default(true).description('LaTeX 工作区同步到同步服务文件夹。').volatile(),
})

/** Mount tools in every profile and the library surface when a Web carrier exists. */
export function apply(ctx, rawConfig = {}) {
  const config = resolveConfig(rawConfig)
  const store = createLocalStateStore({ library: config.library, home: config.localStateHome })
  const localSettings = createPaperLibrarySettings({ store })
  const settingsListeners=new Set()
  const notifySettings=()=>{for(const fn of settingsListeners)fn()}
  localSettings.subscribe(notifySettings)
  let sharedSettings = localSettings
  let automaticAnalysis
  ctx.effect(() => () => localSettings.dispose(), 'paper-library: local preferences')
  ctx.inject(['settings'], settingsCtx => {
    // The settings document is keyed by the profile entry id, which can differ
    // from the package name when the plugin is installed under an alias.
    const namespace = ctx.fiber?.entry?.options?.id ?? name
    const nativeSettings = createPaperLibrarySettings({
      store, settings: settingsCtx.settings, namespace,
      schema: createPaperLibrarySettingsSchema(Schema),
      // Config volatile commits hot-reload in place; relay them to open readers.
      watch: listener => ctx.on('loader/volatile-update', listener),
    })
    sharedSettings = nativeSettings
    nativeSettings.subscribe(notifySettings)
    settingsCtx.effect(() => () => { sharedSettings = localSettings; return nativeSettings.dispose() }, 'paper-library: native settings')
  })
  // Delegation stays live when the optional settings provider mounts/unmounts.
  const settings = { get: () => sharedSettings.get(), update: (...args) => sharedSettings.update(...args), reset: (...args) => sharedSettings.reset(...args),subscribe:fn=>{settingsListeners.add(fn);return()=>settingsListeners.delete(fn)} }
  const modelNetwork = createModelNetwork({ settings })
  ctx.effect(() => () => modelNetwork.dispose(), 'paper-library: scoped model network')
  // Synced corpora stay optional: with no configured roots the list is empty and
  // every other path behaves exactly as before.
  const sources = createExternalSources({ config })
  const localState = Object.fromEntries(['get','put','list','recentReaderIds'].map(method => [method, (...args) => sharedSettings.localState[method](...args)]))
  // Boards reuse the private state store, so no second persistence path exists.
  const boards = createBoardStore({ localState })
  const inkQueue = createInkQueue({store:localState,dispatch,library:config.library,python:config.python})
  ctx.effect(() => () => inkQueue.dispose(), 'paper-library: durable ink queue')
  const options = {
    library: config.library,
    python: config.python,
    boards,
    inkQueue,
    provider: config.provider,
    model: config.model,
    ...(config.translationServer ? { translationServer: config.translationServer } : {}),
    ai: createHarnessAI(ctx.llm, createUserMessage, config, { network: modelNetwork }),
    modelNetwork,
    models: signal => discoverModels(ctx.llm, signal),
    localState,
    settings,
    sources,
    latexRoot: config.latexRoot,
    onImported:items=>automaticAnalysis?.imported(items),
  }
  options.fieldRadar = createFieldRadarStore({ store: localState, library: config.library, request: (payload, signal) => dispatch(payload, { library: config.library, python: config.python, signal }) })
  options.fieldRadarExport = createFieldRadarExporter({ library: config.library, radar: options.fieldRadar, getAnalysis: input=>options.fieldRadarAnalysis.handle(input) })
  options.fieldRadarAnalysis = createFieldRadarAnalysis({ store: localState, radar: options.fieldRadar,
    ai: createHarnessAI(ctx.llm, createUserMessage, { ...config, maxOutputTokens: Math.min(config.maxLanguageOutputTokens || 8192, 8192) }, { network: modelNetwork }),
    getModel: async () => {
      let service
      try { service = ctx.get('agentDefaultModel') } catch { /* Optional in command-line profiles. */ }
      return (await service?.currentSelection?.()) || { provider: config.provider, model: config.model }
    },
  })
  const toolOptions = { ...options }
  ctx.effect(() => registerLibraryTools(ctx, defineTool, dispatch, toolOptions, config), 'paper-library: tools')
  ctx.inject(['skills'], scoped => {
    scoped.effect(() => registerBundledSkills(scoped), 'paper-library: bundled paper-fetch skill')
  })
  ctx.inject(['connection', 'webServer', 'sessionController', 'workspaceRegistry', 'sessionPersistence', 'sessionProjections', 'sessions', 'agents', 'agentDefaultModel'], web => {
    const paperModel = createPaperModel({ store: options.localState, library: config.library, models: options.models, llm: ctx.llm,
      getDefault: () => web.agentDefaultModel.currentSelection() })
    const paperChat = createPaperChat(web, { library: config.library, python: config.python, dispatch, core, store:options.localState, boards, paperModel, maxAnnotationCharacters: config.maxAnnotationCharacters,
      validateModel: async (selection, signal) => {
        const available = await options.models(signal)
        if (!available.models.some(item => item.provider === selection.provider && item.id === selection.model)) throw new Error('所选模型不在 DSH 当前可用列表中，请重新读取。')
        await ctx.llm.resolveCallConfig(selection)
        signal?.throwIfAborted()
      },
    })
    paperChat.install()
    const companion = createCompanionQueue({store:options.localState,settings,paperChat,dispatch,library:config.library,python:config.python,getModel:async()=>{await paperModel.ready.catch(()=>{});return paperModel.current()}})
    paperChat.onFeedback(companion.feedback)
    paperChat.onTurnFailure(companion.turnFailed)
    web.effect(()=>()=>{companion.dispose();paperChat.onFeedback(undefined);paperChat.onTurnFailure(undefined)},'paper-library: companion lifecycle')
    const languageAI = createHarnessAI(ctx.llm, createUserMessage, { ...config, maxOutputTokens: config.maxLanguageOutputTokens }, { network: modelNetwork })
    const citationClaims = createCitationClaims({
      worker: (request, signal) => core(request, { ...options, signal }),
      agent: createPaperAnalysisAgent(web, { cwd: config.library, maxOutputTokens: config.maxLanguageOutputTokens, generate: languageAI }),
      resolveModel: signal => paperModel.resolve(signal),
    })
    toolOptions.citationClaims = citationClaims
    web.effect(() => () => { if (toolOptions.citationClaims === citationClaims) delete toolOptions.citationClaims }, 'paper-library: citation descriptions')
    const scholarlySearch = createScholarlySearch()
    const searchWeb = async (query, { provider, signal }) => {
      let service
      try { service = web.get('web') } catch { /* Standalone DSH profiles may omit the service. */ }
      if (!service || !await service.searchReady(provider)) return null
      signal.throwIfAborted()
      return service.search({ query, maxResults: 5 }, signal)
    }
    const deepSeekTransport = { fetch: (...args) => modelNetwork.run(() => fetch(...args)), resolveKey: async () => {
      let credentials
      try { credentials = web.get('credentials') } catch { /* This host may omit the credential service. */ }
      return (await credentials?.resolve('DEEPSEEK_API_KEY'))?.value || process.env.DEEPSEEK_API_KEY
    } }
    const nativeResearch = createDeepSeekPublicResearch(deepSeekTransport)
    const languageLearning = createLanguageLearning({ store: options.localState, ai: languageAI, paperChat, getDefaultModel: () => web.agentDefaultModel.currentSelection(), models: options.models, dispatch, library: config.library, python: config.python, scholarlySearch, searchWeb, nativeResearch })
    const encyclopediaAI = createEncyclopediaAuthor({ ai: languageAI, getDefaultModel: () => web.agentDefaultModel.currentSelection(), scholarlySearch, searchWeb, nativeResearch })
    const languageSpeech = createDeepSeekSpeech({ ...deepSeekTransport, resolveVoice: languageLearning.speechVoice })
    const handwritingAI = createHarnessAI(ctx.llm, createUserMessage, { ...config, maxOutputTokens: config.maxLanguageOutputTokens }, { network: modelNetwork, attachments: () => ctx.get('attachments') })
    const handwriting = createHandwriting({ store: options.localState, ai: handwritingAI, paperChat, dispatch, library: config.library, python: config.python })
    const annotationCaption = createAnnotationCaption({ selectModel: (current, signal) => selectCaptionModel(ctx.llm, current, signal), store: options.localState, ai: handwritingAI, paperChat, dispatch, library: config.library, python: config.python })
    const libraryKnowledge = createLibraryKnowledge({ store: options.localState, ai: languageAI, paperChat, dispatch, library: config.library, python: config.python,
      getModel: async (entity, { signal } = {}) => {
        if (entity.kind === 'release') {
          const release = await dispatch({action:'dataset_release_get',release_id:entity.id},{library:config.library,python:config.python,signal})
          return (await paperChat({action:'chat_ensure',id:release.dataset_id},{signal})).model
        }
        return (await paperChat({action:'chat_ensure',id:entity.id},{signal})).model
      },
    })
    const paperAnalysis = createQueuedPaperAnalysis({store:options.localState,settings,getModel:()=>paperModel.resolve(),analysis:createPaperAnalysis({store:options.localState,dispatch,paperChat,library:config.library,python:config.python,maxConcurrency:config.analysisConcurrency,reviewProfile:config.reviewProfile,
      agent:createPaperAnalysisAgent(web,{cwd:config.library,maxOutputTokens:config.maxLanguageOutputTokens,generate:languageAI})})})
    automaticAnalysis=paperAnalysis
    web.effect(()=>()=>{automaticAnalysis=undefined;paperAnalysis.dispose()},'paper-library: background analysis lifecycle')
    const challengeMining = createChallengeMining({store:options.localState,dispatch,paperChat,library:config.library,python:config.python,
      agent:createPaperAnalysisAgent(web,{cwd:config.library,maxOutputTokens:config.maxLanguageOutputTokens,generate:languageAI})})
    // LaTeX questions and co-writing reuse the language route and the local state
    // store; proposals hold replacements, never a second copy of the manuscript.
    const research = createLatexResearch({
      run: createHarnessToolAI(ctx.llm, { createUserMessage, createAssistantMessage, createToolResultMessage, BlockAssembler, assertSupportedJsonSchema, validateJsonSchemaValue }, { ...config, maxOutputTokens: config.maxLanguageOutputTokens }, { network: modelNetwork }),
      search: scholarlySearch, dispatch, library: config.library, python: config.python,
    })
    const latexAI = createLatexAI({ store: options.localState, ai: languageAI, research, config, getDefaultModel: () => web.agentDefaultModel.currentSelection(), models: options.models, dispatch, library: config.library, python: config.python })
    // The workspace owns the manuscript folder under the DSH home and keeps it in the
    // sync service's own config; both are host-side jobs, so neither enters the worker.
    const latexWorkspace = createLatexWorkspace({ config, dispatch, settings, library: config.library, python: config.python })
    const fetchHandler = createFetchHandler({ ...options, citationClaims, paperModel, paperDatasetAI: languageAI, paperDatasetModel: signal => paperModel.resolve(signal), paperChat, companion, languageLearning, languageSpeech, encyclopediaAI, nativeResearch, handwriting, annotationCaption, libraryKnowledge, paperAnalysis, challengeMining, latexAI, latexWorkspace, basePath: '/api/paper-library' })
    web.effect(() => {
      void fetchHandler.startImportQueue?.().catch(error => console.error(`Paper Library import queue recovery: ${error.message}`))
      return () => { void fetchHandler.disposeImportQueue?.().catch(() => {}) }
    }, 'paper-library: durable import queue')
    web.effect(() => web.webServer.register({
      kind: 'prefix',
      path: '/api/paper-library',
      handler: createNodeHandler(web.connection, fetchHandler),
    }), 'paper-library: authenticated reading surface')
  })
}
