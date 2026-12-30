'use strict';
/**
 * LaTeX workspace: edit a project folder's sources with the PDF beside them.
 *
 * The folder stays authoritative. This panel reads and writes through the same
 * revision-checked actions the agent uses, so a stale save is refused with the
 * current text and offered as a choice instead of silently overwriting a change
 * made in another editor. Compiling runs the reader's own latexmk in that folder
 * and shows the real exit code, errors and log tail.
 *
 * Layout follows the Overleaf habit: source left, PDF right, one draggable divider,
 * and everything else (project actions, settings, DSH collaboration, versions) behind
 * the ☰ menu or the right pane's tabs.
 */
window.PaperLatexWorkspace = (() => {
  const AUTOSAVE_MS = 900;
  const AUTOCOMPILE_MS = 2500;
  const MAX_WINDOW_ROWS_SINGLE = 10;
  const MAX_WINDOW_ROWS_SPREAD = 8;
  const RENDERED_BLOB_CACHE_PAGES = 48;
  const MAX_PREFETCH_DISPLAY_BYTES = 48 * 1024 * 1024;
  const PDF_PAGE_GAP = 16, PDF_PREVIEW_PADDING = 12;
  const MAX_PDF_SEARCH_HITS = 120;
  const SPLIT_MIN = 25, SPLIT_MAX = 75;
  const DEFAULT_SETTINGS = { latex_starter: true, latex_auto_compile: true, latex_engine: 'xelatex', latex_theme: 'system', latex_editor_font: 'mono', latex_editor_font_size: 13, latex_editor_background: 'theme', latex_editor_line_height: 'normal', latex_path_font: 'mono', latex_accent: 'system', latex_split: 50, latex_sync_folder: true };

  function extractBoldHeadingLines(text, limit = 100) {
    const pattern = /^\s*(?:\\(?:noindent|smallskip|medskip|bigskip)\s*)*\\textbf\{([^{}]{1,160})\}\s*(?:\\par)?\s*$/;
    const out = [], lines = String(text || '').split(/\r?\n/);
    let inDocument = false;
    for (let i = 0; i < lines.length && out.length < limit; i++) {
      const code = lines[i].replace(/(?<!\\)%.*/, '');
      if (/\\begin\{document\}/.test(code)) { inDocument = true; continue; }
      if (!inDocument) continue;
      if (/\\end\{document\}/.test(code)) break;
      const match = pattern.exec(code);
      if (!match) continue;
      const title = match[1].replace(/---/g, '—').replace(/\s+/g, ' ').trim();
      if (title) out.push({ title, line: i + 1 });
    }
    return out;
  }

  const EDITOR_FONTS = [
    ['mono', '系统等宽', "ui-monospace, SFMono-Regular, Menlo, Consolas, 'PingFang SC', 'Microsoft YaHei', monospace"],
    ['menlo', 'Menlo', 'Menlo, Consolas, ui-monospace, monospace'],
    ['monaco', 'Monaco', 'Monaco, Menlo, ui-monospace, monospace'],
    ['source-code-pro', 'Source Code Pro', '"Source Code Pro", Menlo, Consolas, monospace'],
    ['jetbrains-mono', 'JetBrains Mono', '"JetBrains Mono", Menlo, Consolas, monospace'],
    ['serif', '衬线写作', 'Georgia, "Songti SC", "Noto Serif CJK SC", serif'],
    ['sans', '界面字体', '-apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", sans-serif'],
  ];

  function create({api: transport, toast = () => {}, getLibrary = () => '', rail = null, onVersionSaved = () => {}, onContext = () => {}, onSettingsClose = () => {}}) {
    const make = (tag, cls, text) => { const node = document.createElement(tag); if (cls) node.className = cls; if (text !== undefined) node.textContent = text; return node; };
    let projects = [], project = null, tree = null, file = null, revision = null, pageCount = 0, page = 1, tab = 'pdf', versionMode = 'compiled';
    let userPreferredRail = false, navManualToggled = false, syncingNavigator = false;
    // Bind project actions to the location this window opened. A different
    // window may have changed it since this editor loaded its source.
    const api = (action, args = {}, options) => {
      const scoped = action.startsWith('latex_') && !action.startsWith('latex_ws_') && args.id && args.id === project?.id;
      if (!scoped) return transport(action, args, options);
      const expected = {};
      if (project.root && !Object.hasOwn(args, 'expected_root')) expected.expected_root = project.root;
      if (Number.isSafeInteger(project.binding_generation) && !Object.hasOwn(args, 'expected_binding_generation')) expected.expected_binding_generation = project.binding_generation;
      return transport(action, { ...expected, ...args }, options);
    };
    let pageGeometry = []; let syncFlash = null;
    let dirty = false, saving = false, compiling = false, disposed = false, timer = null, compileTimer = null, generation = 0, saveQueue = Promise.resolve();
    let lastBuildOk = null, autoPaused = false, pendingCompile = false;
    const buildState = { phase: 'idle', exitCode: null, timedOut: false, startedAt: null };
    const problems = { errors: [], warnings: [], typesetting: [], rawLog: '', parsedAt: null };
    const pdfState = { status: 'none', pageCount: 0, builtAt: null, stamp: null };
    let stopOnFirstError = false, draftMode = false, autoFailCount = 0, autoCircuitOpen = false;
    let recoveryBusy = false, fontHelpOpen = false, problemCursor = -1, problemScope = 'errors', logsFilter = 'all';
    let lastSuccessfulBuiltAt = null, sourceEditedSinceBuild = false, synctexFailed = false;
    let focusMode = false, isNarrow = false, narrowSurface = 'source';
    let lastCompileResult = null;
    const logParser = () => window.PaperLatexLogParser || null;
    const rendered = new Map();
    const pdfLoads = new Map();
    let pdfWindowKey = '', pdfStages = new Map(), pdfPriority = new Set(), pdfScrollTop = 0, pdfScrollDirection = 1, pdfRenderedWidth = 0;
    let pendingConflict = null;
    let settings = { ...DEFAULT_SETTINGS };
    let settingsRevision = null;
    let committedSettings = { ...DEFAULT_SETTINGS }, pendingSettings = [], settingsTail = Promise.resolve();
    let workspace = { root: null, sync: null };
    let chapterScope = null, navMode = 'outline', fileRequest = 0, navRequest = 0;
    let fileAbort = null, navAbort = null, mediaAbort = null, mediaRequest = 0;
    let pdfVersion = '', zoom = 1, mediaPath = null, mediaPage = 1, mediaZoom = 1, mediaCount = 0;
    let pdfPagesPerRow = 1;
    let mediaGeometry = null, resizeTimer = null, outlineTimer = null;
    let switching = false, entryRequest = 0, openRequest = 0;
    let pdfBuild = null, pdfTool = 'select', pdfSelection = null, pdfSelectionTimer = null;
    let pdfSource = { kind: 'current' }, pdfSourceEpoch = 0, pdfSourceIntent = 0;
    let projectSearch = null;
    let projectMemory={favorites:[],recent:[],last_project:null}, memoryLoaded=false, memoryTimer=null, memoryTail=Promise.resolve(), restoringMemory=false, favoriteBusy=false, memoryUnavailable=false;
    let activeSession=null, memoryFingerprint=null,projectChoiceRequest=0,memoryClient=null;
    // 编辑器包复用与主机相同的校验／合并逻辑；旧主机也能通过既有状态接口续写。
    function memoryRequest(action,input={}){
      if(!memoryClient&&window.PaperLatexEditor?.createProjectMemory)memoryClient=window.PaperLatexEditor.createProjectMemory({store:{
        get:key=>api('state_get',{key},{keepalive:true}),
        put:(key,value,expected_revision)=>api('state_put',{key,value,expected_revision},{keepalive:true}),
      }});
      return memoryClient?memoryClient({action,...input}):api(action,input,{keepalive:true});
    }

    // A standalone surface, like the whiteboard: the page itself becomes the workspace and
    // `?view=latex` opens it without the library, so a DSH tab can host it directly.
    const trigger = document.getElementById('latex-open') || (() => {
      const button = make('button', 'button subtle', 'LaTeX'); button.id = 'latex-open'; button.type = 'button';
      button.title = '打开 LaTeX 工作台：编辑项目文件夹里的 .tex 并查看它编译出的 PDF';
      (document.querySelector('.topbar-actions') || document.body).append(button);
      return button;
    })();
    const view = document.getElementById('latex-view') || (() => {
      const section = make('section', 'latex-view'); section.id = 'latex-view'; section.hidden = true;
      section.setAttribute('aria-label', 'LaTeX 工作台');
      (document.querySelector('.workspace') || document.body).append(section);
      return section;
    })();
    view.hidden = true;
    view.textContent = '';
    const currentContext = () => !view.hidden && project ? { kind: 'latex', id: project.id, title: project.title || '未命名 LaTeX 项目' } : null;
    const notifyContext = (closed = false) => { if (!disposed && (!view.hidden || closed)) onContext(currentContext()); };

    const title = make('strong', 'latex-title', 'LaTeX 工作台'); title.id = 'latex-workspace-title';
    const back = make('button', 'button subtle', '返回文献库'); back.id = 'latex-back'; back.type = 'button';
    back.title = '关闭工作台，回到文献库列表';

    // ---- toolbar: project, compile, and one menu for everything project-shaped ----
    const toolbar = make('header', 'latex-toolbar'); toolbar.setAttribute('aria-label', 'LaTeX 工作台工具栏');
    const projectSelect = make('select'); projectSelect.id = 'latex-project'; projectSelect.setAttribute('aria-label', '选择 LaTeX 项目');
    const favoriteProject=make('button','button subtle latex-project-favorite','☆');favoriteProject.id='latex-project-favorite';favoriteProject.type='button';favoriteProject.setAttribute('aria-label','收藏当前项目');favoriteProject.setAttribute('aria-pressed','false');favoriteProject.disabled=true;
    const memoryRetry=make('button','button subtle','重试保存位置');memoryRetry.id='latex-project-memory-retry';memoryRetry.type='button';memoryRetry.hidden=true;
    const engineSelect = make('select'); engineSelect.id = 'latex-engine-select'; engineSelect.title = '选择 LaTeX 编译引擎';
    engineSelect.setAttribute('aria-label', 'LaTeX 编译引擎');
    for (const [value, label] of [['xelatex', 'XeLaTeX'], ['pdflatex', 'pdfLaTeX'], ['lualatex', 'LuaLaTeX']]) { const option = make('option', '', label); option.value = value; engineSelect.append(option); }
    engineSelect.value = 'xelatex';
    const compile = make('button', 'button primary', '编译'); compile.id = 'latex-compile'; compile.type = 'button';
    const compileOptions = make('details', 'latex-compile-options'); compileOptions.id = 'latex-compile-options';
    const compileOptionsSummary = make('summary', 'button subtle', '编译选项'); compileOptionsSummary.title = '编译选项（遇错即停、草稿模式、清理缓存）';
    const compileOptionsMenu = make('div', 'latex-compile-options-menu');
    const optionStopLabel = make('label', 'latex-check'); const optionStop = make('input'); optionStop.type = 'checkbox'; optionStop.id = 'latex-opt-stop-on-error'; optionStopLabel.append(optionStop, make('span', '', '遇错即停（-halt-on-error）'));
    const optionDraftLabel = make('label', 'latex-check'); const optionDraft = make('input'); optionDraft.type = 'checkbox'; optionDraft.id = 'latex-opt-draft-mode'; optionDraftLabel.append(optionDraft, make('span', '', '草稿模式（不渲染图片）'));
    const optionAutoLabel = make('label', 'latex-check'); const optionAuto = make('input'); optionAuto.type = 'checkbox'; optionAuto.id = 'latex-opt-auto-compile'; optionAutoLabel.append(optionAuto, make('span', '', '自动编译'));
    const optionClean = make('button', 'button subtle', '清除缓存并从头编译'); optionClean.type = 'button'; optionClean.id = 'latex-opt-clean-build';
    compileOptionsMenu.append(optionStopLabel, optionDraftLabel, optionAutoLabel, optionClean);
    compileOptions.append(compileOptionsSummary, compileOptionsMenu);
    const stopModeChip = make('button', 'button subtle latex-stop-mode-chip', '遇错即停'); stopModeChip.id = 'latex-stop-mode-chip'; stopModeChip.type = 'button'; stopModeChip.hidden = true;
    stopModeChip.title = '当前为遇错即停模式；点击切回尽量继续编译（-f）';
    const diagnosticsToggle = make('button', 'button subtle latex-diagnostics-toggle', '编译状态'); diagnosticsToggle.id = 'latex-diagnostics-toggle'; diagnosticsToggle.type = 'button';
    diagnosticsToggle.setAttribute('aria-expanded', 'false'); diagnosticsToggle.setAttribute('aria-controls', 'latex-errors');
    diagnosticsToggle.hidden = true;
    const autoToggle = make('button', 'button subtle paper-switch', '自动编译');
    autoToggle.id = 'latex-auto-state'; autoToggle.type = 'button';
    autoToggle.setAttribute('role', 'switch'); autoToggle.setAttribute('aria-label', '自动编译');
    const autoResume = make('button', 'button subtle latex-auto-resume', '恢复自动编译'); autoResume.id = 'latex-auto-resume'; autoResume.type = 'button'; autoResume.hidden = true;
    const editorFontControls = make('div', 'latex-editor-font-controls'); editorFontControls.setAttribute('role','group'); editorFontControls.setAttribute('aria-label','写作字体与字号');
    const editorFont = make('select'); editorFont.id='latex-editor-font'; editorFont.setAttribute('aria-label','写作字体'); editorFont.title='源码编辑器字体';
    for (const [value,label] of EDITOR_FONTS) { const option=make('option','',label);option.value=value;editorFont.append(option); }
    const fontLabel=make('label','latex-check');fontLabel.append(make('span','','字体'),editorFont);
    const editorFontSize=make('input');editorFontSize.id='latex-editor-font-size';editorFontSize.type='number';editorFontSize.min='10';editorFontSize.max='28';editorFontSize.step='1';editorFontSize.setAttribute('aria-label','写作字号');editorFontSize.title='源码字号，10–28 px';
    const fontSmaller=make('button','button subtle','−'),fontLarger=make('button','button subtle','+');
    for (const [button,label,id] of [[fontSmaller,'减小写作字号','latex-editor-font-smaller'],[fontLarger,'增大写作字号','latex-editor-font-larger']]) {button.type='button';button.id=id;button.setAttribute('aria-label',label);button.title=label;}
    editorFontControls.append(fontLabel,fontSmaller,editorFontSize,make('span','latex-font-unit','px'),fontLarger);
    const mainLabel = make('span', 'latex-main'); mainLabel.id = 'latex-main';
    const mainSelect = make('select'); mainSelect.id = 'latex-entry'; mainSelect.setAttribute('aria-label', '编译主文件');
    const saveState = make('span', 'latex-save-state'); saveState.id = 'latex-save-state'; saveState.setAttribute('role', 'status');
    const aiToggle = make('button', 'button subtle paper-switch', '批注与写作'); aiToggle.id = 'latex-ai-open'; aiToggle.type = 'button';
    aiToggle.setAttribute('role', 'switch'); aiToggle.setAttribute('aria-checked', 'false'); aiToggle.setAttribute('aria-controls', 'latex-writing-panel');
    const reviewToggle = make('button', 'button subtle', '自审'); reviewToggle.id = 'latex-review-open'; reviewToggle.type = 'button';
    reviewToggle.hidden = true; // Keep the old action addressable without a second toolbar entry.
    const sidebarDivider = make('span', 'latex-toolbar-divider'); sidebarDivider.setAttribute('role', 'separator'); sidebarDivider.setAttribute('aria-orientation', 'vertical');
    const navToggle = make('button', 'button subtle paper-switch', '侧边导航'); navToggle.id = 'latex-nav-toggle'; navToggle.type = 'button';
    navToggle.setAttribute('aria-controls', 'latex-navigator'); navToggle.setAttribute('aria-expanded', 'true');
    const hostFullscreen = make('button', 'button subtle latex-host-fullscreen', '⤢'); hostFullscreen.id = 'latex-host-fullscreen'; hostFullscreen.type = 'button';
    hostFullscreen.title = '在 DSH 侧栏全屏展开 / 退出全屏'; hostFullscreen.setAttribute('aria-label', '在 DSH 侧栏全屏展开 / 退出全屏');
    hostFullscreen.style.flex = 'none';
    hostFullscreen.hidden = !(window.parent && window.parent !== window);
    hostFullscreen.addEventListener('click', () => {
      if (window.parent && window.parent !== window) window.parent.postMessage({ type: 'paper-library:sidebar-fullscreen', version: 1 }, window.location.origin);
    });
    const layoutControls = make('div', 'latex-layout-controls'); layoutControls.setAttribute('role', 'group'); layoutControls.setAttribute('aria-label', '工作区视图');
    const layoutButtons = new Map();
    for (const [mode, label] of [['split', '并排'], ['source', '仅源码'], ['pdf', '仅 PDF']]) {
      const button = make('button', 'button subtle latex-layout-button', label); button.type = 'button'; button.id = `latex-layout-${mode}`;
      button.setAttribute('aria-pressed', String(mode === 'split')); button.addEventListener('click', () => setLayout(mode));
      layoutButtons.set(mode, button); layoutControls.append(button);
    }
    const narrowSwitch = make('div', 'latex-narrow-switch'); narrowSwitch.id = 'latex-narrow-switch'; narrowSwitch.setAttribute('role', 'group'); narrowSwitch.setAttribute('aria-label', '窄屏显示区域');
    const narrowButtons = new Map(), narrowLogsCount = make('span', 'latex-narrow-badge');
    narrowLogsCount.hidden = true;
    for (const [mode, label] of [['source', '代码'], ['pdf', 'PDF'], ['logs', '日志']]) {
      const button = make('button', 'button subtle latex-narrow-button', label); button.type = 'button'; button.id = `latex-narrow-${mode}`;
      button.setAttribute('aria-pressed', String(mode === 'source'));
      if (mode === 'logs') { const text = make('span', '', label); button.textContent = ''; button.append(text, narrowLogsCount); }
      narrowButtons.set(mode, button); narrowSwitch.append(button);
    }
    const focusToggle = make('button', 'button subtle paper-switch latex-focus-toggle', '专注'); focusToggle.id = 'latex-focus-mode-toggle'; focusToggle.type = 'button';
    focusToggle.setAttribute('aria-pressed', 'false'); focusToggle.title = '专注模式：隐藏导航与排版工具 (Ctrl+Shift+M)';
    const editorModeSelect = make('select'); editorModeSelect.id = 'latex-editor-mode'; editorModeSelect.setAttribute('aria-label', '编辑模式');
    for (const [value, label] of [['source', '源码'], ['visual', '所见即所得']]) { const option = make('option', '', label); option.value = value; editorModeSelect.append(option); }
    editorModeSelect.value = 'source'; editorModeSelect.title = '切换编辑方式；共用同一份 LaTeX 源码和保存记录';
    const swapPanes = make('button', 'button subtle', '⇄'); swapPanes.id = 'latex-swap-panes'; swapPanes.type = 'button';
    swapPanes.setAttribute('aria-label', '交换编辑区与预览区左右位置'); swapPanes.setAttribute('aria-pressed', 'false'); swapPanes.title = '交换编辑区与预览区左右位置';
    aiToggle.title = '查看批注、向 DSH 提问或审阅修改提案';
    const menuButton = make('button', 'button subtle latex-menu-button', '⚙'); menuButton.id = 'latex-menu-open'; menuButton.type = 'button';
    menuButton.setAttribute('aria-expanded', 'false'); menuButton.setAttribute('aria-controls', 'latex-menu'); menuButton.setAttribute('aria-label', '设置'); menuButton.title = '设置';
    if (window.PaperIcons) { menuButton.textContent = ''; window.PaperIcons.decorate(menuButton, 'settings'); }
    const gitPanel = make('section', 'latex-git-panel');
    gitPanel.id = 'latex-version-git-panel'; gitPanel.setAttribute('role', 'tabpanel');
    gitPanel.setAttribute('aria-labelledby', 'latex-version-git');
    const gitRefresh = make('button', 'button subtle', '刷新'); gitRefresh.type = 'button';
    const gitStatus = make('p'); gitStatus.id = 'latex-git-status'; gitStatus.setAttribute('role', 'status');
    const gitContent = make('div');
    const gitMessage = make('input'); gitMessage.type = 'text'; gitMessage.placeholder = '例如：补充实验设置'; gitMessage.maxLength = 2000;
    const gitMessageLabel = make('label', '', '提交说明'); gitMessageLabel.append(gitMessage);
    const gitHead = make('header', 'latex-git-actions'); gitHead.append(gitStatus, gitRefresh);
    gitPanel.append(gitHead, gitContent);
    let gitSequence = 0, gitBusy = false, gitSelected = new Set(), gitNotice = '';
    gitRefresh.addEventListener('click', () => { gitNotice = ''; void refreshGit(); });

    function gitActions(disabled) {
      gitBusy = disabled; gitRefresh.disabled = disabled;
      for (const button of gitContent.querySelectorAll('button')) button.disabled = disabled || button.dataset.blocked === 'true';
      for (const input of gitContent.querySelectorAll('input')) input.disabled = disabled || input.dataset.blocked === 'true';
      gitPanel.setAttribute('aria-busy', String(disabled));
    }

    function renderGit(state, owner) {
      gitContent.textContent = '';
      if (!state.available) { gitStatus.textContent = state.message; return; }
      gitStatus.textContent = `${owner.title} · ${state.branch || '游离 HEAD'} · ${state.repository}${state.scope === '.' ? '' : `（项目 ${state.scope}）`}`;
      const filesBox = make('fieldset', 'latex-git-files');
      filesBox.append(make('legend', '', `项目改动 · ${state.change_count}`));
      const picks = [];
      const all = make('input'); all.type = 'checkbox'; all.id = 'latex-git-select-all';
      const allLabel = make('label', 'latex-git-file latex-git-select-all');
      filesBox.append(allLabel);
      for (const change of state.changes) {
        const box = make('input'); box.type = 'checkbox'; box.checked = gitSelected.has(change.path);
        const row = make('label', 'latex-git-file');
        const code = make('code', '', change.status.trim()); code.title = 'Git 改动状态';
        row.append(box, code, make('span', '', change.path)); filesBox.append(row);
        picks.push({ box, path: change.path });
      }
      if (!picks.length) filesBox.append(make('p', 'small muted', '当前项目没有可提交的改动。'));
      if (state.change_count > picks.length) filesBox.append(make('p', 'small muted', '列表仅显示可选的前 200 项。'));
      all.dataset.blocked = String(!picks.length); all.disabled = !picks.length; allLabel.hidden = !picks.length;
      allLabel.append(all, make('strong', '', state.change_count > picks.length ? '全选可见文件' : '全选'));
      const commit = make('button', 'button primary', '提交所选文件'); commit.type = 'button';
      const syncCommit = () => {
        gitSelected = new Set(picks.filter(({ box }) => box.checked).map(({ path }) => path));
        all.checked = picks.length > 0 && gitSelected.size === picks.length;
        all.indeterminate = gitSelected.size > 0 && gitSelected.size < picks.length;
        commit.dataset.blocked = String(!state.branch || !gitMessage.value.trim() || !gitSelected.size);
        commit.disabled = gitBusy || commit.dataset.blocked === 'true';
      };
      gitMessage.oninput = syncCommit;
      all.addEventListener('change', () => { for (const { box } of picks) box.checked = all.checked; syncCommit(); });
      for (const { box } of picks) box.addEventListener('change', syncCommit);
      syncCommit();
      commit.addEventListener('click', () => void applyGit(owner, 'commit', {
        paths: picks.filter(({ box }) => box.checked).map(({ path }) => path),
        message: gitMessage.value, expected_version: state.version,
      }));

      const commitControls = make('div', 'latex-git-actions'); commitControls.append(gitMessageLabel, commit);
      const history = make('details'); history.append(make('summary', '', '该项目的最近提交'), gitLog(state.history));
      const upstream = state.upstream;
      const pushSection = make('section', 'latex-git-push');
      pushSection.append(make('h3', '', '推送当前分支'));
      if (!upstream) pushSection.append(make('p', 'small muted', '当前分支未配置远端跟踪分支。'));
      else {
        pushSection.append(make('p', '', `${upstream.remote}/${upstream.branch} · ${upstream.destinations.join('、')}`), make('p', 'small muted', `推送会发送整个仓库在此分支上的提交，包括项目目录外的改动。${upstream.ahead == null ? ' 本机暂无远端分支基准。' : ` 与本机记录的远端分支相比，领先 ${upstream.ahead}，落后 ${upstream.behind}。`}`));
        if (upstream.outgoing.length) pushSection.append(gitLog(upstream.outgoing));
        if (!upstream.ready) pushSection.append(make('p', 'small muted', '当前分支没有提交，或远端配置不支持按分支推送。'));
        const choice = make('input'); choice.type = 'checkbox';
        const confirm = make('label', 'latex-git-file'); confirm.append(choice, make('span', '', '确认推送上述分支'));
        const push = make('button', 'button subtle', '推送'); push.type = 'button';
        const syncPush = () => {
          push.dataset.blocked = String(!upstream.ready || !choice.checked);
          push.disabled = gitBusy || push.dataset.blocked === 'true';
        };
        syncPush(); choice.addEventListener('change', syncPush);
        push.addEventListener('click', () => void applyGit(owner, 'push', { expected_version: state.push_version }));
        pushSection.append(confirm, push);
      }
      gitContent.append(filesBox, commitControls, history, pushSection);
    }

    function gitLog(records) {
      const list = make('ul', 'latex-git-log');
      for (const record of records) {
        const item = make('li'); item.append(make('code', '', record.id.slice(0, 8)), make('span', '', record.subject)); list.append(item);
      }
      if (!records.length) list.append(make('li', 'small muted', '暂无提交。'));
      return list;
    }

    async function refreshGit() {
      const owner = project, ticket = ++gitSequence;
      gitContent.textContent = '';
      if (!owner || owner.exists === false) {
        gitStatus.textContent = owner ? '项目文件夹不可用。' : '请先选择项目。';
        return;
      }
      gitStatus.textContent = '读取 Git 状态…';
      try {
        const result = await api('latex_git_status', { id: owner.id });
        if (ticket !== gitSequence || owner !== project || disposed) return;
        renderGit(result, owner);
        if (gitNotice) gitStatus.textContent = `${gitNotice} ${gitStatus.textContent}`;
      } catch (error) {
        if (ticket === gitSequence && owner === project) gitStatus.textContent = `${gitNotice ? `${gitNotice} ` : ''}无法读取 Git 状态：${error.message}`;
      }
    }

    async function applyGit(owner, operation, args) {
      if (gitBusy || switching || owner !== project || disposed) return;
      gitActions(true);
      gitNotice = '';
      try {
        if (operation === 'commit' && (dirty || saving)) {
          if (!await savedBeforeLeaving()) { gitStatus.textContent = '请先解决源码保存问题。'; return; }
          gitNotice = '源码已保存。请重新核对此次要提交的文件。';
        } else if (owner === project && !disposed) {
          gitStatus.textContent = operation === 'commit' ? '正在提交，等待 Git 索引及仓库检查…' : '正在推送，等待远端响应…';
          const response = await api(`latex_git_${operation}`, { id: owner.id, ...args });
          if (operation === 'commit') { gitMessage.value = ''; gitSelected.clear(); }
          gitNotice = operation === 'commit' ? `${response.index_lock_recovered ? '已移开失效的索引锁。' : ''}已提交 ${response.head.slice(0, 8)}。` : `已推送 ${response.head.slice(0, 8)} 到 ${response.remote}/${response.branch}。`;
        }
      } catch (error) { gitNotice = error.message; }
      finally {
        if (owner === project && !disposed && gitNotice) await refreshGit();
        gitActions(false);
      }
    }

    const menu = make('div', 'latex-menu'); menu.id = 'latex-menu'; menu.setAttribute('aria-label', '项目与设置'); menu.hidden = true;
    const navigationActions = make('div'); navigationActions.id = 'latex-navigation-actions'; menu.append(navigationActions);
    const entryRow = make('div', 'latex-menu-section'); entryRow.id = 'latex-entry-row';
    const entryLabel = make('label', 'latex-menu-label', '编译主文件'); entryLabel.htmlFor = 'latex-entry';
    const entryHint = make('p', 'latex-menu-hint', '路径相对上方项目文件夹；下拉选择后立即保存并打开该文件。日常切换主文件只需在这里选。');
    entryRow.append(entryLabel, mainSelect, entryHint);
    const locationRow = make('div', 'latex-menu-section'); locationRow.id = 'latex-location-row';
    locationRow.append(make('span', 'latex-menu-label', '项目位置（文件夹）'));
    const locationRoot = make('input'); locationRoot.id = 'latex-location-root'; locationRoot.type = 'text'; locationRoot.placeholder = '粘贴或输入项目文件夹绝对路径'; locationRoot.autocomplete = 'off'; locationRoot.spellcheck = false; locationRoot.setAttribute('aria-label', '当前项目文件夹路径（可直接粘贴）');
    const locationPick = make('button', 'button subtle', '选择文件夹…'); locationPick.id = 'latex-location-pick'; locationPick.type = 'button'; locationPick.title = '打开系统文件夹对话框选择项目文件夹';
    const locationSave = make('button', 'button primary', '保存项目位置'); locationSave.id = 'latex-location-save'; locationSave.type = 'button';
    const locationLine = make('div', 'latex-menu-row latex-location-line'); locationLine.append(locationRoot, locationPick, locationSave);
    const locationAdvanced = make('details', 'latex-location-advanced'); locationAdvanced.id = 'latex-location-advanced';
    const locationAdvancedSummary = make('summary', '', '新文件夹里主文件不同？展开指定（平时不用改）');
    locationAdvancedSummary.title = '默认沿用当前主文件的相对路径；只有搬目录后主文件换了位置或名字时才需要改';
    const locationMain = make('input'); locationMain.id = 'latex-location-main'; locationMain.type = 'text'; locationMain.placeholder = '主文件路径（相对项目文件夹或绝对路径），例如 review/main.tex'; locationMain.autocomplete = 'off'; locationMain.spellcheck = false; locationMain.setAttribute('aria-label', '新位置的主文件路径');
    const locationMainPick = make('button', 'button subtle', '选择 .tex…'); locationMainPick.id = 'latex-location-main-pick'; locationMainPick.type = 'button';
    const locationMainLine = make('div', 'latex-menu-row latex-location-main-line'); locationMainLine.append(locationMain, locationMainPick);
    locationAdvanced.append(locationAdvancedSummary, locationMainLine);
    locationRow.append(locationLine, locationAdvanced, make('p', 'latex-menu-hint', '可直接复制粘贴文件夹路径（Windows「复制为路径」带的引号或 file:// 链接会自动去掉），也可点「选择文件夹…」；点「保存项目位置」后才生效，只改登记位置，不移动或覆盖文件。'));
    const readingRow = make('div', 'latex-menu-section');
    const readingLabel = make('label', 'latex-menu-label', '版本所属的阅读项目'); readingLabel.htmlFor = 'latex-reading-project';
    const readingSelect = make('select'); readingSelect.id = 'latex-reading-project'; readingSelect.setAttribute('aria-label', '版本所属的阅读项目');
    const readingLink = make('button', 'button subtle', '关联项目'); readingLink.type = 'button'; readingLink.id = 'latex-reading-link';
    readingRow.append(readingLabel, readingSelect, readingLink);
    const createRow = make('div', 'latex-menu-section');
    createRow.append(make('span', 'latex-menu-label', '新建项目（放在插件的论文目录里）'));
    const createName = make('input'); createName.id = 'latex-create-name'; createName.type = 'text'; createName.placeholder = '项目名称，例如 邻域效应-论文'; createName.autocomplete = 'off';
    const createStarter = make('input'); createStarter.id = 'latex-create-starter'; createStarter.type = 'checkbox';
    const createStarterLabel = make('label', 'latex-check'); createStarterLabel.append(createStarter, make('span', '', '写入最小 main.tex'));
    const createRun = make('button', 'button primary', '新建'); createRun.id = 'latex-create-run'; createRun.type = 'button';
    const createLine = make('div', 'latex-menu-row'); createLine.append(createName, createStarterLabel, createRun);
    createRow.append(createLine);

    const registerRow = make('div', 'latex-menu-section');
    registerRow.append(make('span', 'latex-menu-label', '登记已有文件夹（绝对路径，文件留在原处）'));
    const newRoot = make('input'); newRoot.id = 'latex-new-root'; newRoot.type = 'text'; newRoot.placeholder = '/绝对/路径/到/你的/论文文件夹'; newRoot.autocomplete = 'off'; newRoot.spellcheck = false;
    const newTitle = make('input'); newTitle.id = 'latex-new-title'; newTitle.type = 'text'; newTitle.placeholder = '标题（可留空）'; newTitle.autocomplete = 'off';
    const newMain = make('input'); newMain.id = 'latex-new-main'; newMain.type = 'text'; newMain.placeholder = '主文件路径（可留空自动寻找）'; newMain.autocomplete = 'off'; newMain.spellcheck = false; newMain.setAttribute('aria-label', '登记项目主文件路径');
    const newMainPick = make('button', 'button subtle', '选择主文件…'); newMainPick.id = 'latex-new-main-pick'; newMainPick.type = 'button';
    const newStarter = make('input'); newStarter.id = 'latex-new-starter'; newStarter.type = 'checkbox';
    const starterLabel = make('label', 'latex-check'); starterLabel.append(newStarter, make('span', '', '没有 .tex 时写入最小 main.tex'));
    const newSubmit = make('button', 'button primary', '登记'); newSubmit.id = 'latex-new-submit'; newSubmit.type = 'button';
    // The browser cannot hand out absolute paths, so the host opens the OS dialog.
    const newPick = make('button', 'button subtle', '选择…'); newPick.id = 'latex-new-pick'; newPick.type = 'button'; newPick.title = '打开系统文件夹选择对话框';
    const registerLine = make('div', 'latex-menu-row'); registerLine.append(newRoot, newPick, newMain, newMainPick, newTitle, starterLabel, newSubmit);
    registerRow.append(registerLine);

    const compareRow = make('div', 'latex-menu-section');
    compareRow.append(make('span', 'latex-menu-label', '与其他项目对比同一相对路径'));
    const compareSelect = make('select'); compareSelect.id = 'latex-compare'; compareSelect.setAttribute('aria-label', '与其他项目对比'); compareSelect.disabled = true;
    const compareRun = make('button', 'button subtle', '对比'); compareRun.id = 'latex-compare-run'; compareRun.type = 'button';
    const compareLine = make('div', 'latex-menu-row'); compareLine.append(compareSelect, compareRun);
    compareRow.append(compareLine);

    const settingRow = make('div', 'latex-menu-section');
    settingRow.append(make('span', 'latex-menu-label', '写作设置'));
    const settingStarter = make('input'); settingStarter.id = 'latex-setting-starter'; settingStarter.type = 'checkbox';
    const settingStarterLabel = make('label', 'latex-check'); settingStarterLabel.append(settingStarter, make('span', '', '没有 .tex 时写入最小 main.tex'));
    const settingAuto = make('input'); settingAuto.id = 'latex-setting-auto'; settingAuto.type = 'checkbox';
    const settingAutoLabel = make('label', 'latex-check'); settingAutoLabel.append(settingAuto, make('span', '', '自动编译（停止输入后约 2.5 秒）'));
    const settingEngine = make('select'); settingEngine.id = 'latex-setting-engine'; settingEngine.setAttribute('aria-label', 'LaTeX 编译引擎（全部项目）');
    for (const [value, label] of [['xelatex', 'XeLaTeX'], ['pdflatex', 'pdfLaTeX'], ['lualatex', 'LuaLaTeX']]) { const option = make('option', '', label); option.value = value; settingEngine.append(option); }
    const engineLabel = make('label', 'latex-check'); engineLabel.append(make('span', '', '编译引擎（全部项目）'), settingEngine);
    const settingTheme = make('select'); settingTheme.id = 'latex-setting-theme'; settingTheme.setAttribute('aria-label', 'LaTeX 工作台配色');
    for (const [value, label] of [['system','跟随 DSH'],['overleaf-light','Overleaf 风格 · 纯净浅色'],['overleaf-dark','Overleaf 风格 · 柔和深色'],['vscode-light','VS Code · Light Modern'],['vscode-dark','VS Code · Dark Modern'],['quiet-light','Quiet Light · 低干扰'],['parchment','纸色'],['midnight','夜色']]) { const option = make('option', '', label); option.value = value; settingTheme.append(option); }
    const themeLabel = make('label', 'latex-check'); themeLabel.append(make('span', '', '工作台配色'), settingTheme);
    const settingPathFont = make('select'); settingPathFont.id = 'latex-setting-path-font'; settingPathFont.setAttribute('aria-label', '文件路径字体');
    for (const [value, label] of [['pixel', '像素'], ['mono', '等宽'], ['system', '跟随界面']]) { const option = make('option', '', label); option.value = value; settingPathFont.append(option); }
    const pathFontLabel = make('label', 'latex-check'); pathFontLabel.append(make('span', '', '文件路径字体'), settingPathFont);
    const accentPresets = [['system', '跟随主题'], ['#4176e6', '蓝色'], ['#27806b', '青绿'], ['#b7791f', '琥珀'], ['#8250c4', '紫色'], ['custom', '自定义…']];
    const settingAccent = make('select'); settingAccent.id = 'latex-setting-accent'; settingAccent.setAttribute('aria-label', '界面高亮配色');
    for (const [value, label] of accentPresets) { const option = make('option', '', label); option.value = value; settingAccent.append(option); }
    const settingAccentColor = make('input'); settingAccentColor.id = 'latex-setting-accent-color'; settingAccentColor.type = 'color'; settingAccentColor.value = '#4176e6'; settingAccentColor.setAttribute('aria-label', '自定义界面高亮颜色'); settingAccentColor.hidden = true;
    const accentLabel = make('label', 'latex-check'); accentLabel.append(make('span', '', '界面高亮'), settingAccent, settingAccentColor);
    const appearanceRow=make('section','latex-menu-section latex-appearance');appearanceRow.id='latex-appearance';appearanceRow.setAttribute('aria-label','写作外观');
    const appearanceGrid=make('div','latex-appearance-grid');
    const settingBackground=make('input');settingBackground.type='color';settingBackground.id='latex-setting-editor-background';settingBackground.value='#ffffff';settingBackground.setAttribute('aria-label','自定义写作背景');
    const backgroundReset=make('button','button subtle','跟随主题');backgroundReset.type='button';backgroundReset.id='latex-setting-background-reset';
    const backgroundMode=make('span','latex-menu-hint');backgroundMode.id='latex-setting-background-state';
    const backgroundLabel=make('div','latex-appearance-field');const backgroundLine=make('div','latex-menu-row');backgroundLine.append(settingBackground,backgroundReset,backgroundMode);backgroundLabel.append(make('span','','写作背景'),backgroundLine);
    const settingLineHeight=make('select');settingLineHeight.id='latex-setting-editor-line-height';settingLineHeight.setAttribute('aria-label','写作行距');
    for(const [value,label] of [['compact','紧凑'],['normal','标准'],['relaxed','宽松']]){const option=make('option','',label);option.value=value;settingLineHeight.append(option);}
    const lineHeightLabel=make('label','latex-check');lineHeightLabel.append(make('span','','写作行距'),settingLineHeight);
    appearanceGrid.append(themeLabel,backgroundLabel,accentLabel,lineHeightLabel,pathFontLabel);
    appearanceRow.append(make('strong','','写作外观'),appearanceGrid,make('p','latex-menu-hint','字体和字号在顶部工具栏调整；未安装的字体自动使用本机备用字体。外观仅影响编辑界面，PDF 排版由 LaTeX 源码决定。'));
    const settingsRetry = make('button', 'button subtle', '重试保存设置'); settingsRetry.id = 'latex-settings-retry'; settingsRetry.type = 'button'; settingsRetry.hidden = true;
    const settingsLine = make('div', 'latex-menu-row'); settingsLine.append(settingStarterLabel, settingAutoLabel, engineLabel);
    settingRow.append(settingsLine);
    appearanceRow.append(settingsRetry);

    const writingModelSettings = make('div', 'latex-menu-section'); writingModelSettings.id = 'latex-writing-model-settings';
    const retrievalSettings = make('section', 'latex-menu-section latex-retrieval-settings'); retrievalSettings.id = 'latex-retrieval-settings'; retrievalSettings.setAttribute('aria-label', '本次检索');
    const retrievalProject = make('input'); retrievalProject.id = 'latex-retrieval-project'; retrievalProject.type = 'checkbox'; retrievalProject.checked = true;
    const retrievalProjectLabel = make('label', 'latex-menu-check'); retrievalProjectLabel.append(retrievalProject, make('span', '', '只读检索当前项目'));
    const retrievalPublic = make('input'); retrievalPublic.id = 'latex-retrieval-public'; retrievalPublic.type = 'checkbox'; retrievalPublic.checked = false;
    retrievalPublic.setAttribute('aria-controls', 'latex-retrieval-public-options');
    const retrievalPublicLabel = make('label', 'latex-menu-check'); retrievalPublicLabel.append(retrievalPublic, make('span', '', '为下一次提问或提案启用公开学术检索'));
    const retrievalPublicOptions = make('div', 'latex-retrieval-public-options'); retrievalPublicOptions.id = 'latex-retrieval-public-options'; retrievalPublicOptions.hidden = true;
    const retrievalQueryLabel = make('label', 'latex-menu-label', '公开检索词'); retrievalQueryLabel.htmlFor = 'latex-retrieval-queries';
    const retrievalQueries = make('textarea'); retrievalQueries.id = 'latex-retrieval-queries'; retrievalQueries.rows = 3; retrievalQueries.spellcheck = false; retrievalQueries.autocomplete = 'off';
    retrievalQueries.placeholder = '一行一个公开检索词，最多 3 行'; retrievalQueries.setAttribute('aria-describedby', 'latex-retrieval-query-hint');
    const retrievalHint = make('p', 'latex-menu-hint', '每行最多 200 字。只有这里填写的词会发给 Crossref 和 arXiv，提问、批注和稿件原文不会作为公开检索词。'); retrievalHint.id = 'latex-retrieval-query-hint';
    retrievalPublicOptions.append(retrievalQueryLabel, retrievalQueries, retrievalHint);
    retrievalSettings.append(make('strong', 'latex-menu-label', '本次检索'), retrievalProjectLabel, retrievalPublicLabel, retrievalPublicOptions);
    const translateSettings = make('div', 'latex-menu-section'); translateSettings.append(make('span', 'latex-menu-label', '本项目选文翻译'));
    const translateModel = make('select'); translateModel.id = 'latex-translate-model'; translateModel.setAttribute('aria-label', '本项目翻译模型');
    const translateTarget = make('select'); translateTarget.id = 'latex-translate-target'; translateTarget.setAttribute('aria-label', '本项目翻译目标语言');
    for (const [value, label] of [['', '跟随语言设置'], ['auto', '自动识别 · 中英互译'], ['zh-CN', '译为中文'], ['en', '译为英文']]) { const option = make('option', '', label); option.value = value; translateTarget.append(option); }
    const translatePrompt = make('textarea'); translatePrompt.id = 'latex-translate-prompt'; translatePrompt.rows = 2; translatePrompt.maxLength = 2000; translatePrompt.placeholder = '本项目补充提示词；留空跟随语言设置'; translatePrompt.setAttribute('aria-label', '本项目翻译补充提示词');
    const translateSave = make('button', 'button subtle', '保存本项目翻译设置'); translateSave.id = 'latex-translate-settings-save'; translateSave.type = 'button';
    translateSettings.append(translateModel, translateTarget, translatePrompt, translateSave, make('p', 'latex-menu-hint', '模型默认跟随语言设置。标为轻量的名称仅供选择；实际价格与延迟未知。'));

    const rootRow = make('div', 'latex-menu-section');
    rootRow.append(make('span', 'latex-menu-label', '论文目录'));
    const rootPath = make('code', 'latex-root'); rootPath.id = 'latex-root'; rootPath.textContent = '读取中…';
    const syncState = make('span', 'latex-sync-state'); syncState.id = 'latex-sync-state';
    const syncAttach = make('button', 'button subtle', '纳入同步'); syncAttach.id = 'latex-sync-attach'; syncAttach.type = 'button';
    const rootLine = make('div', 'latex-menu-row'); rootLine.append(rootPath, syncState, syncAttach);
    rootRow.append(rootLine, make('p', 'latex-menu-hint', '论文目录由插件维护；数据同步服务会把它作为一个独立源备份（只新增，不删改其他源）。'));
    menu.append(locationRow, entryRow, readingRow, appearanceRow, createRow, registerRow, compareRow, settingRow, writingModelSettings, retrievalSettings, translateSettings, rootRow);

    // ---- body: source | divider | (pdf | dsh | versions) ----
    const content = make('div', 'latex-content');
    const navigator = make('aside', 'latex-navigator'); navigator.id = 'latex-navigator'; navigator.setAttribute('aria-label', '项目导航');
    const navTabs = make('div', 'latex-nav-tabs'); navTabs.setAttribute('role', 'tablist');
    const navButtons = new Map();
    for (const [name, label] of [['outline', '章节'], ['files', '文件'], ['media', '媒体']]) {
      const button = make('button', 'latex-nav-tab', label); button.id = `latex-nav-${name}`; button.type = 'button'; button.setAttribute('role', 'tab');
      button.setAttribute('aria-controls', name === 'files' ? 'latex-files' : `latex-${name}`);
      button.addEventListener('click', () => setNav(name)); navButtons.set(name, button); navTabs.append(button);
    }
    const navRefresh = make('button', 'latex-nav-tab', '↻'); navRefresh.id = 'latex-nav-refresh'; navRefresh.type = 'button'; navRefresh.setAttribute('aria-label', '刷新项目导航'); navTabs.append(navRefresh);
    const outlineList = make('div', 'latex-outline'); outlineList.id = 'latex-outline'; outlineList.setAttribute('role', 'tabpanel');
    const mediaList = make('div', 'latex-media'); mediaList.id = 'latex-media'; mediaList.setAttribute('role', 'tabpanel');
    const navHint = make('p', 'latex-nav-hint'); navHint.textContent = '按已保存源码顺序；宏与条件不展开。';
    const body = make('div', 'latex-body'); body.dataset.layout = 'split';
    const left = make('section', 'latex-editor-pane'); left.setAttribute('aria-label', '源文件');
    const fileList = make('ul', 'latex-files'); fileList.id = 'latex-files';
    fileList.setAttribute('role', 'tabpanel');
    navigator.append(navTabs, outlineList, fileList, mediaList, navHint);
    const breadcrumb = make('div', 'latex-breadcrumb'); breadcrumb.id = 'latex-current-file';
    const currentFile = make('span', '', '选择源文件');
    const sourceNote = make('button', 'button subtle', '批注'); sourceNote.id = 'latex-source-note'; sourceNote.type = 'button'; sourceNote.title = '给选段或当前行添加下划线批注';
    const sourceSearch = make('button', 'button subtle', '查找'); sourceSearch.id = 'latex-source-search'; sourceSearch.type = 'button'; sourceSearch.title = '当前文件查找／替换（⌘/Ctrl+F）';
    const sourceTools = make('button', 'button subtle', '插入'); sourceTools.id = 'latex-source-tools'; sourceTools.type = 'button'; sourceTools.setAttribute('aria-expanded', 'false'); sourceTools.setAttribute('aria-controls', 'latex-source-tools-menu');
    const sourceTranslate = make('button', 'button subtle', '翻译选文'); sourceTranslate.id = 'latex-translate-selection'; sourceTranslate.type = 'button';
    const sourceSpell = make('button', 'button subtle', '英文拼写'); sourceSpell.id = 'latex-spell-toggle'; sourceSpell.type = 'button'; sourceSpell.disabled = true; sourceSpell.setAttribute('aria-pressed', 'false');
    breadcrumb.append(currentFile, sourceSearch, sourceNote, sourceTranslate, sourceSpell, sourceTools);
    const sourceToolsMenu = make('div', 'latex-source-tools-menu'); sourceToolsMenu.id = 'latex-source-tools-menu'; sourceToolsMenu.hidden = true;
    const figureInsert = make('button', 'button subtle', '插入图片模板　⌘/Ctrl+Shift+I'); figureInsert.id = 'latex-insert-figure'; figureInsert.type = 'button';
    const tableInsert = make('button', 'button subtle', '编辑表格　⌘/Ctrl+Shift+T'); tableInsert.id = 'latex-insert-table'; tableInsert.type = 'button';
    const formulaCheck = make('button', 'button subtle', '提取并检查公式'); formulaCheck.id = 'latex-formula-check'; formulaCheck.type = 'button';
    const nativeNote = make('button', 'button subtle', '插入原生备注（%）'); nativeNote.id = 'latex-native-note'; nativeNote.type = 'button';
    const todoNote = make('button', 'button subtle', '插入 TODO　⌘/Ctrl+Shift+Enter'); todoNote.id = 'latex-todo-note'; todoNote.type = 'button';
    const sourceCitation = make('button', 'button subtle', '引用 Paper Library 文献'); sourceCitation.id = 'latex-insert-citation'; sourceCitation.type = 'button';
    sourceToolsMenu.append(sourceCitation, nativeNote, todoNote, figureInsert, tableInsert, formulaCheck, make('p', '', '图片拖到源码区或粘贴截图，保存到项目 figures/。表格支持 Markdown、Excel 选区和 .xlsx 文件。'));
    const formulaHost = make('section', 'latex-formula-panel'); formulaHost.id = 'latex-formula-panel'; formulaHost.hidden = true;
    const spellResults = make('div', 'latex-spelling-results'); spellResults.id = 'latex-spelling-results'; spellResults.hidden = true;
    const spellDetails = make('p', 'latex-spelling-detail'); spellDetails.setAttribute('role', 'status');
    const spellActions = make('div', 'latex-spelling-actions'); spellActions.hidden = true;
    const spellAddDictionary = make('button', 'button subtle', '加入词典'); spellAddDictionary.type = 'button'; spellAddDictionary.id = 'latex-spelling-add-dictionary';
    const spellAddTerm = make('button', 'button subtle', '加入术语'); spellAddTerm.type = 'button'; spellAddTerm.id = 'latex-spelling-add-term';
    spellActions.append(spellAddDictionary, spellAddTerm);
    const translateResults = make('section', 'latex-translation-results'); translateResults.id = 'latex-translation-results'; translateResults.hidden = true;
    const translateHeading = make('strong', '', '选文译文'); translateHeading.id = 'latex-translation-heading';
    translateResults.setAttribute('aria-labelledby', translateHeading.id);
    const translateClose = make('button', 'button subtle', '关闭'); translateClose.id = 'latex-translation-close'; translateClose.type = 'button';
    translateClose.setAttribute('aria-label', '关闭译文');
    const translateHeader = make('header', 'latex-translation-header'); translateHeader.append(translateHeading, translateClose);
    const translateBody = make('div');
    translateResults.append(translateHeader, translateBody);
    sourceTranslate.setAttribute('aria-controls', translateResults.id);
    const editorWrap = make('div', 'latex-editor-wrap');
    const gutter = make('div', 'latex-gutter'); gutter.id = 'latex-gutter'; gutter.setAttribute('aria-hidden', 'true');
    const editor = make('textarea'); editor.id = 'latex-editor'; editor.spellcheck = false; editor.autocomplete = 'off'; editor.setAttribute('aria-label', 'LaTeX 源文件内容');
    editorWrap.append(gutter, editor);
    const peekBar = make('div', 'latex-diagnostic-peek'); peekBar.id = 'latex-diagnostic-peek'; peekBar.hidden = true; peekBar.setAttribute('role', 'status');
    let sourceEditor = null;
    try { sourceEditor = window.PaperLatexEditor?.create?.(editor, editorWrap, {
      search: searchLibraryCitation,
      pick: (item, range) => void insertLibraryCitation(item, { ...writingContext(), range }),
      canFormat: () => /\.tex$/i.test(file || '') && !writingContext().blocked,
    }) || null; } catch { /* Keep the native textarea usable if the enhanced editor cannot mount. */ }
    if (sourceEditor) { editorWrap.classList.add('latex-codemirror'); gutter.hidden = true; }
    const formatBar = make('div', 'latex-format-bar'); formatBar.id = 'latex-format-bar'; formatBar.setAttribute('role', 'group'); formatBar.setAttribute('aria-label', '文字格式'); formatBar.hidden = true;
    for (const [kind, label, hint] of [['bold', 'B', '加粗 · ⌘/Ctrl+B'], ['italic', 'I', '斜体 · ⌘/Ctrl+I'], ['underline', 'U', '下划线 · ⌘/Ctrl+U'], ['code', '等宽', '等宽文字'], ['heading', '标题', '章节标题']]) {
      const button = make('button', `button subtle latex-format-${kind}`, label); button.type = 'button'; button.id = `latex-format-${kind}`; button.title = hint; button.setAttribute('aria-label', hint);
      button.addEventListener('mousedown', event => event.preventDefault()); // Keep the editor selection when using the toolbar.
      button.addEventListener('click', () => {
        if (writingContext().blocked || !sourceEditor?.format?.(kind)) say('请在正文中选择完整文字；公式、引用和文档设置请直接编辑源码。', true);
      });
      formatBar.append(button);
    }
    const visualHelp = make('span', 'latex-visual-help', '公式与引用点入编辑'); visualHelp.title = '常见标题、文字格式和列表直接呈现；复杂宏、表格及不支持的公式保留源码。PDF 为正式排版。'; formatBar.append(visualHelp);
    editorModeSelect.disabled = !sourceEditor?.setMode;
    editorModeSelect.addEventListener('change', () => setEditorMode(editorModeSelect.value));
    swapPanes.addEventListener('click', () => { setPaneOrder(paneOrder === 'source-first' ? 'pdf-first' : 'source-first'); if (layout !== 'split') setLayout('split'); });
    sourceSearch.hidden = !sourceEditor;
    sourceSearch.addEventListener('click', () => sourceEditor?.openSearch());
    left.append(breadcrumb, formatBar, sourceToolsMenu, formulaHost, spellResults, translateResults, editorWrap, peekBar);

    const splitter = make('div', 'latex-splitter'); splitter.id = 'latex-splitter'; splitter.setAttribute('role', 'separator');
    splitter.setAttribute('aria-orientation', 'vertical'); splitter.setAttribute('aria-label', '调整源码与预览宽度'); splitter.tabIndex = 0;
    splitter.setAttribute('aria-valuemin', String(SPLIT_MIN)); splitter.setAttribute('aria-valuemax', String(SPLIT_MAX));

    const right = make('section', 'latex-preview-pane'); right.setAttribute('aria-label', '预览与协作');
    const tabs = make('div', 'latex-tabs'); tabs.setAttribute('role', 'tablist');
    const tabSpecs = [['pdf', 'PDF'], ['ai', 'DSH 协作'], ['version', '版本']];
    const tabButtons = new Map();
    for (const [name, label] of tabSpecs) {
      const button = make('button', 'latex-tab', label); button.id = `latex-tab-${name}`; button.type = 'button';
      button.setAttribute('role', 'tab'); button.setAttribute('aria-controls', `latex-pane-${name}`);
      button.addEventListener('click', () => setTab(name));
      tabButtons.set(name, button); tabs.append(button);
    }
    const buildInfo = make('span', 'latex-build-info'); buildInfo.id = 'latex-build-info';
    tabs.append(buildInfo);

    const panePdf = make('div', 'latex-pane'); panePdf.id = 'latex-pane-pdf'; panePdf.setAttribute('role', 'tabpanel');
    const previewHead = make('div', 'latex-preview-head');
    const pagePrev = make('button', 'icon-button', '‹'); pagePrev.id = 'latex-page-prev'; pagePrev.type = 'button'; pagePrev.setAttribute('aria-label', '上一页');
    const pageNext = make('button', 'icon-button', '›'); pageNext.id = 'latex-page-next'; pageNext.type = 'button'; pageNext.setAttribute('aria-label', '下一页');
    const pageLabel = make('span', 'latex-page-label'); pageLabel.id = 'latex-page-label'; pageLabel.textContent = '—';
    const zoomSelect = make('select'); zoomSelect.id = 'latex-zoom'; zoomSelect.setAttribute('aria-label', 'PDF 缩放');
    for (const [value, label] of [['1', '全宽'], ['1.25', '125%'], ['1.5', '150%'], ['2', '200%'], ['3', '300%'], ['4', '400%']]) { const option = make('option', '', label); option.value = value; zoomSelect.append(option); }
    zoomSelect.value = String(zoom);
    zoomSelect.title = '全宽适应当前 PDF 预览区域；百分比在此基础上放大';
    const pdfDisplay = make('div', 'latex-layout-controls latex-pdf-display');
    pdfDisplay.setAttribute('role', 'group'); pdfDisplay.setAttribute('aria-label', 'PDF 显示');
    const spreadToggle = make('button', 'button subtle latex-layout-button', '双页'); spreadToggle.id = 'latex-pdf-spread'; spreadToggle.type = 'button';
    spreadToggle.setAttribute('aria-pressed', 'false'); spreadToggle.title = '切换单页或双页连续预览';
    const darkPdfToggle = make('button', 'button subtle latex-layout-button', '深色 PDF'); darkPdfToggle.id = 'latex-pdf-dark'; darkPdfToggle.type = 'button';
    darkPdfToggle.setAttribute('aria-pressed', 'false'); darkPdfToggle.title = '切换 PDF 页面配色';
    pdfDisplay.append(zoomSelect, spreadToggle, darkPdfToggle);
    toolbar.append(title, projectSelect, favoriteProject, memoryRetry, mainLabel, saveState, engineSelect, compile, compileOptions, stopModeChip, editorFontControls, autoToggle, autoResume, diagnosticsToggle, navToggle, hostFullscreen, aiToggle, reviewToggle, sidebarDivider, editorModeSelect, narrowSwitch, layoutControls, swapPanes, pdfDisplay, focusToggle);
    const renderState = make('span', 'latex-render-state'); renderState.id = 'latex-render-state'; renderState.setAttribute('role', 'status');
    const pdfStatusPill = make('span', 'latex-pdf-state-pill'); pdfStatusPill.id = 'latex-pdf-state-pill'; pdfStatusPill.setAttribute('role', 'status'); pdfStatusPill.hidden = true;
    const pdfTools = make('div', 'latex-pdf-tools');
    for (const [mode, label] of [['select', '选择'], ['highlight', '高亮'], ['underline', '下划线'], ['strikeout', '删除线'], ['comment', '批注'], ['note', '区域']]) {
      const button = make('button', 'button subtle', label); button.type = 'button'; button.id = `latex-tool-${mode}`;
      const description = { select: '选择文字／双击定位源码', highlight: '文字高亮', underline: '文字下划线', strikeout: '文字删除线', comment: '选中文字添加批注', note: '添加区域便笺' }[mode];
      button.title = description; button.setAttribute('aria-label', description);
      button.setAttribute('aria-pressed', String(mode === pdfTool));
      button.addEventListener('click', () => { if (pdfSource.kind === 'version' && mode !== 'select') return; clearPdfSelection(); pdfTool = mode; preview.dataset.tool = mode; for (const item of pdfTools.querySelectorAll('button')) item.setAttribute('aria-pressed', String(item === button)); });
      pdfTools.append(button);
    }
    const syncHint = make('p', 'latex-sync-hint'); syncHint.id = 'latex-sync-hint'; syncHint.setAttribute('role', 'status');
    const toPdf = make('button', 'button subtle', '跳到 PDF'); toPdf.id = 'latex-synctex-forward'; toPdf.type = 'button';
    toPdf.title = '把编辑器光标所在行定位到 PDF（SyncTeX）；双击 PDF 可反向跳到源码';
    toPdf.setAttribute('aria-label', '从光标行跳到 PDF 对应位置');
    previewHead.append(pagePrev, pageLabel, pageNext, toPdf, renderState, pdfStatusPill);
    const preview = make('div', 'latex-preview'); preview.id = 'latex-preview';
    const selectionHighlight = make('button', 'button latex-selection-highlight', '添加高亮');
    selectionHighlight.type = 'button'; selectionHighlight.hidden = true;
    selectionHighlight.addEventListener('pointerdown', event => event.preventDefault());
    selectionHighlight.addEventListener('click', () => {
      if (!pdfSelection) return;
      const { stage, anchor } = pdfSelection;
      if (pdfTool !== 'select' || !canAnnotateStage(stage, anchor.page) || anchor.pdf_version !== pdfBuild.pdf_version) { clearPdfSelection(); return; }
      if (reviewer.beginPdf(anchor, 'highlight', { instant: true })) {
        clearPdfSelection(); window.getSelection()?.removeAllRanges();
      }
    });
    const syncBar = make('div', 'latex-sync-bar');
    const synctexStaleChip = make('button', 'button subtle latex-synctex-stale', 'SyncTeX 映射可能已过期 · 点击重编');
    synctexStaleChip.id = 'latex-synctex-stale'; synctexStaleChip.type = 'button'; synctexStaleChip.hidden = true;
    synctexStaleChip.addEventListener('click', () => void compileOnce('manual'));
    syncBar.append(syncHint, synctexStaleChip);
    const errors = make('div', 'latex-errors latex-logs-overlay'); errors.id = 'latex-errors'; errors.hidden = true;
    errors.setAttribute('role', 'region'); errors.setAttribute('aria-label', '编译日志');
    panePdf.append(syncBar, preview, errors);
    const paneMedia = make('div', 'latex-pane'); paneMedia.id = 'latex-pane-media'; paneMedia.setAttribute('role', 'tabpanel');
    paneMedia.setAttribute('aria-label', '媒体预览');
    const mediaHead = make('div', 'latex-preview-head');
    const mediaPick = make('button', 'button subtle', '选择媒体'); mediaPick.id = 'latex-media-pick'; mediaPick.type = 'button';
    mediaPick.setAttribute('aria-controls', 'latex-media');
    mediaPick.addEventListener('click', () => { showMediaNavigator(); navButtons.get('media').focus(); });
    const mediaPrev = make('button', 'icon-button', '‹'); mediaPrev.id = 'latex-media-prev'; mediaPrev.type = 'button'; mediaPrev.setAttribute('aria-label', '媒体上一页');
    const mediaNext = make('button', 'icon-button', '›'); mediaNext.id = 'latex-media-next'; mediaNext.type = 'button'; mediaNext.setAttribute('aria-label', '媒体下一页');
    const mediaFit = make('button', 'button subtle', '适应'); mediaFit.id = 'latex-media-fit'; mediaFit.type = 'button';
    const mediaPlus = make('button', 'button subtle', '＋'); mediaPlus.id = 'latex-media-plus'; mediaPlus.type = 'button'; mediaPlus.setAttribute('aria-label', '放大媒体');
    const mediaMinus = make('button', 'button subtle', '−'); mediaMinus.id = 'latex-media-minus'; mediaMinus.type = 'button'; mediaMinus.setAttribute('aria-label', '缩小媒体');
    const mediaInfo = make('span', 'latex-page-label'); mediaInfo.id = 'latex-media-info'; mediaInfo.setAttribute('role', 'status');
    mediaHead.append(mediaPick, mediaPrev, mediaNext, mediaMinus, mediaFit, mediaPlus);
    const mediaCrumb = make('code', 'latex-breadcrumb'); mediaCrumb.id = 'latex-media-path';
    const mediaPreview = make('div', 'latex-preview'); mediaPreview.id = 'latex-media-preview';
    paneMedia.append(mediaCrumb, mediaInfo, mediaPreview);

    const paneAi = make('div', 'latex-pane'); paneAi.id = 'latex-pane-ai'; paneAi.setAttribute('role', 'tabpanel'); paneAi.hidden = true;
    const writingPanel = make('section', 'latex-writing-panel'); writingPanel.id = 'latex-writing-panel'; writingPanel.setAttribute('aria-label', '批注与写作');
    const aiModel = make('select'); aiModel.id = 'latex-ai-model'; aiModel.setAttribute('aria-label', 'DSH 写作模型');
    const writingModelLabel = make('label', 'latex-menu-label', 'DSH 写作模型'); writingModelLabel.htmlFor = aiModel.id;
    const aiStatusLine = make('p', 'latex-menu-hint'); aiStatusLine.id = 'latex-ai-route'; aiStatusLine.hidden = true;
    writingModelSettings.append(writingModelLabel, aiModel, make('p', 'latex-menu-hint', '用于批注提问与修改提案；翻译模型在下方单独设置。'), aiStatusLine);
    const detachedProposal = make('div', 'latex-menu-section'); detachedProposal.id = 'latex-detached-proposal'; detachedProposal.hidden = true;
    detachedProposal.append(make('strong', 'latex-menu-label', '待处理的旧提案'), make('p', 'latex-menu-hint', '原批注不可用，可在这里处理这份提案。'));
    menu.append(detachedProposal);
    const proposalBox = make('section', 'latex-review-pending-proposal');
    const aiProposal = make('div', 'latex-ai-proposal'); aiProposal.id = 'latex-ai-proposal';
    const aiAccept = make('button', 'button primary', '接受并写入'); aiAccept.id = 'latex-ai-accept'; aiAccept.type = 'button';
    const aiDiscard = make('button', 'button subtle', '放弃'); aiDiscard.id = 'latex-ai-discard'; aiDiscard.type = 'button';
    const aiActions = make('div', 'latex-ai-actions'); aiActions.append(aiAccept, aiDiscard);
    proposalBox.append(aiProposal, aiActions);
    paneAi.append(writingPanel);

    const paneVersion = make('div', 'latex-pane'); paneVersion.id = 'latex-pane-version'; paneVersion.setAttribute('role', 'tabpanel');
    paneVersion.setAttribute('aria-labelledby', 'latex-tab-version');
    const versionSwitch = make('div', 'latex-version-switch'); versionSwitch.setAttribute('role', 'tablist'); versionSwitch.setAttribute('aria-label', '版本管理方式');
    const compiledPanel = make('section', 'latex-pane'); compiledPanel.id = 'latex-version-compiled-panel';
    compiledPanel.setAttribute('role', 'tabpanel'); compiledPanel.setAttribute('aria-labelledby', 'latex-version-compiled');
    const versionButtons = new Map();
    for (const [name, label] of [['compiled', '手动编译 PDF'], ['git', 'Git 管理']]) {
      const button = make('button', 'latex-tab', label); button.id = `latex-version-${name}`; button.type = 'button';
      button.setAttribute('role', 'tab'); button.setAttribute('aria-controls', `latex-version-${name}-panel`);
      button.addEventListener('click', () => setVersionMode(name));
      button.addEventListener('keydown', event => {
        const next = event.key === 'ArrowLeft' || event.key === 'ArrowRight' ? (name === 'compiled' ? 'git' : 'compiled') :
          event.key === 'Home' ? 'compiled' : event.key === 'End' ? 'git' : null;
        if (!next) return;
        event.preventDefault(); setVersionMode(next); versionButtons.get(next).focus();
      });
      versionButtons.set(name, button); versionSwitch.append(button);
    }
    const versionRoot = make('section', 'latex-versions'); versionRoot.id = 'latex-versions';
    const returnCurrent = make('button', 'button subtle', '返回当前编译稿'); returnCurrent.id = 'latex-version-current'; returnCurrent.type = 'button'; returnCurrent.addEventListener('click', () => void showCurrentPdf());
    const versions = window.PaperLatexVersions?.create({ root: versionRoot, api, scope: () => project ? { id: project.id } : null,
      openVersion: (version, reviewPdfVersion) => showVersion(version.id, reviewPdfVersion) });
    const versionHead = make('div', 'latex-preview-head');
    const diffOpen = make('button', 'button subtle', '与上一版对比'); diffOpen.id = 'latex-diff-open'; diffOpen.type = 'button';
    const diffHint = make('span', 'latex-page-label', '当前源码与其上一个保存版本');
    versionHead.append(diffOpen, diffHint);
    const diff = make('pre', 'latex-diff'); diff.id = 'latex-diff';
    compiledPanel.append(returnCurrent, versionRoot, versionHead, diff);
    paneVersion.append(versionSwitch, compiledPanel, gitPanel);

    const previewToolbar = make('div', 'latex-preview-toolbar');
    previewToolbar.setAttribute('aria-label', '预览工具');
    previewToolbar.append(tabs, previewHead, pdfTools, mediaHead);
    right.append(previewToolbar, panePdf, paneMedia, paneAi, paneVersion);
    body.append(left, splitter, right);
    content.append(body);

    const status = make('p', 'latex-status'); status.id = 'latex-status'; status.setAttribute('role', 'status');
    const conflictBar = make('div', 'latex-conflict'); conflictBar.id = 'latex-conflict'; conflictBar.hidden = true;
    const conflictText = make('span', '', ''); conflictText.id = 'latex-conflict-text';
    const reload = make('button', 'button subtle', '载入最新'); reload.id = 'latex-conflict-reload'; reload.type = 'button';
    const overwrite = make('button', 'button subtle', '用我的版本覆盖'); overwrite.id = 'latex-conflict-overwrite'; overwrite.type = 'button';
    conflictBar.append(conflictText, reload, overwrite);
    const footer = make('footer', 'latex-footer');
    footer.append(conflictBar, status);
    const topbar = make('div', 'latex-topbar'); topbar.append(toolbar, menu);
    const editorSurface = make('div', 'latex-editor-surface');
    editorSurface.append(topbar, content, footer);
    view.append(navigator, editorSurface);
    let layout = 'split', paneOrder = 'source-first', editorMode = 'source';
    function setPaneOrder(order) {
      paneOrder = order === 'pdf-first' ? 'pdf-first' : 'source-first'; body.dataset.paneOrder = paneOrder;
      swapPanes.setAttribute('aria-pressed', String(paneOrder === 'pdf-first'));
      sourceEditor?.requestMeasure?.(); requestResize(); scheduleProjectMemory();
    }
    function setEditorMode(mode) {
      editorMode = mode === 'visual' && sourceEditor?.setMode ? 'visual' : 'source'; editorModeSelect.value = editorMode;
      const visual = editorMode === 'visual' && /\.tex$/i.test(file || '');
      sourceEditor?.setMode?.(visual ? 'visual' : 'source'); formatBar.hidden = !visual;
      layoutButtons.get('source').textContent = visual ? '仅编辑' : '仅源码';
      if (sourceEditor?.visualStatus?.().bounded && visual) say('当前文件较大或嵌套较深，部分内容保留源码显示。');
      scheduleProjectMemory();
    }
    function setLayout(mode) {
      if (!layoutButtons.has(mode)) return;
      if (mode === 'source') clearPdfSelection();
      layout = mode;
      body.dataset.layout = mode;
      left.hidden = mode === 'pdf';
      right.hidden = mode === 'source';
      splitter.hidden = mode !== 'split';
      for (const [candidate, button] of layoutButtons) button.setAttribute('aria-pressed', String(candidate === mode));
      syncPdfDisplay();
      if (mode === 'pdf') setTab('pdf');
      if (mode !== 'source') requestResize();
      sourceEditor?.requestMeasure?.();
      scheduleProjectMemory();
    }
    function setFocusMode(on) {
      focusMode = Boolean(on);
      view.classList.toggle('latex-focus-mode', focusMode);
      focusToggle.setAttribute('aria-pressed', String(focusMode));
      focusToggle.classList.toggle('active', focusMode);
      focusToggle.textContent = focusMode ? '退出专注' : '专注';
      if (focusMode) closeSourceTools();
    }
    function applyNarrowSurface() {
      view.dataset.narrowSurface = narrowSurface;
      for (const [name, button] of narrowButtons) {
        const active = name === narrowSurface;
        button.setAttribute('aria-pressed', String(active));
        button.classList.toggle('active', active);
      }
      const count = problems.errors.length || problems.warnings.length || 0;
      narrowLogsCount.textContent = count ? String(count) : '';
      narrowLogsCount.hidden = !count;
    }
    function setNarrowSurface(name) {
      if (!narrowButtons.has(name)) return;
      narrowSurface = name;
      if (name === 'logs') { setTab('pdf'); setDiagnosticsOpen(true); }
      else if (name === 'pdf') setTab('pdf');
      applyNarrowSurface();
    }
    function updateNarrowState() {
      const width = view.clientWidth || view.getBoundingClientRect?.().width || 0;
      const nextNarrow = Boolean(width && width < 640);
      if (nextNarrow !== isNarrow) {
        isNarrow = nextNarrow;
        view.classList.toggle('latex-narrow', isNarrow);
        if (!isNarrow) delete view.dataset.narrowSurface;
        if (isNarrow && logsFilter === 'all' && !problems.errors.length && narrowSurface === 'logs') narrowSurface = 'source';
      }
      if (isNarrow) applyNarrowSurface();
    }
    for (const [name, button] of narrowButtons) button.addEventListener('click', () => setNarrowSurface(name));
    focusToggle.addEventListener('click', () => setFocusMode(!focusMode));
    function setNavigatorVisible(visible) {
      if (navigator.hidden === !visible) return;
      navigator.hidden = !visible;
      view.classList.toggle('latex-nav-collapsed', navigator.hidden);
      navToggle.title = navigator.hidden ? '展开侧边导航' : '收起侧边导航';
      navToggle.setAttribute('aria-expanded', String(!navigator.hidden));
      if (layout !== 'source') requestResize();
    }
    function syncNarrowNavigator() {
      if (navManualToggled || syncingNavigator) return;
      const width = view.getBoundingClientRect?.().width || view.clientWidth || 0;
      if (!width || navigator.hidden === (width < 900)) return;
      syncingNavigator = true;
      try { setNavigatorVisible(width >= 900); } finally { syncingNavigator = false; }
    }
    navToggle.addEventListener('click', () => { navManualToggled = true; setNavigatorVisible(navigator.hidden); });
    const reviewPanel = make('section', 'latex-review-panel'); reviewPanel.id = 'latex-review-panel'; reviewPanel.setAttribute('aria-label', '批注');
    writingPanel.append(reviewPanel);
    const reviewer = window.PaperLatexReview?.create({ root: reviewPanel, api,
      context: () => ({ id: project?.id, main: project?.main_path, binding_generation: project?.binding_generation, file, revision, dirty, editor, build: pdfBuild }),
      show: () => showReview(),
      onAsk: note => aiRun('ask', note), onPropose: note => aiRun('propose', note), onStop: () => cancelAiRun(),
      onDetachedProposal(element) {
        detachedProposal.hidden = !element;
        if (element && element.parentElement !== detachedProposal) detachedProposal.append(element);
      },
      revealSource: async anchor => {
        if (!await openFile(anchor.path, { force: true })) return;
        if (revision !== anchor.revision) { say('源码已变化，原批注待重定位；未按旧偏移选择。', true); void reviewer.refresh(); return; }
        await gotoSource(anchor.path, anchor.line);
        if (file !== anchor.path || revision !== anchor.revision) { say('匹配后源码再次变化，请刷新批注定位。', true); return; }
        const chars = Array.from(editor.value);
        editor.setSelectionRange(chars.slice(0, anchor.start).join('').length, chars.slice(0, anchor.end).join('').length);
      },
      revealPdf: async anchor => {
        if (pdfSource.kind !== 'current' && !await showCurrentPdf()) return;
        if (anchor.pdf_version !== pdfBuild?.pdf_version) { say('批注属于旧编译，待重定位；未定位到当前 PDF。', true); return; }
        if (layout === 'source') setLayout('split');
        setTab('pdf'); await renderPage(anchor.page);
        if (pdfSource.kind !== 'current' || anchor.pdf_version !== pdfBuild?.pdf_version) { say('匹配后 PDF 再次变化，请刷新批注定位。', true); return; }
        const rect = anchor.rects[0]; if (rect) await highlightPdf({ page: anchor.page, h: rect[0], v: rect[3], W: rect[2] - rect[0], H: rect[3] - rect[1], displayCoordinates: true });
      },
      changed: ({ annotations }) => { paintSourceNotes(annotations); if (pdfSource.kind === 'current') patchPdfAnnotations(annotations); },
    });
    function showReview() {
      if (!reviewer) { say('自审组件尚未加载；请先刷新插件页面。', true); return; }
      showRail(true);
    }
    reviewToggle.addEventListener('click', () => showReview());
    function paintSourceNotes(annotations = reviewer?.annotations() || []) {
      if (!sourceEditor?.setReviewMarks || !file || dirty) return;
      const body = editor.value, offsets = /[\uD800-\uDBFF]/.test(body) ? [0] : null;
      if (offsets) for (const char of body) offsets.push(offsets[offsets.length - 1] + char.length);
      sourceEditor.setReviewMarks(annotations.flatMap(note => {
        const anchor = note.relocation?.status === 'matched' ? note.relocation.anchor : note.anchor;
        if (anchor?.kind !== 'source' || anchor.path !== file || anchor.revision !== revision || note.status === 'resolved') return [];
        const from = offsets ? offsets[anchor.start] : anchor.start, to = offsets ? offsets[anchor.end] : anchor.end;
        return body.slice(from, to) ? [{ from, to, title: note.comment || '源码批注' }] : [];
      }));
    }
    sourceNote.addEventListener('click', async () => {
      const target = writingContext();
      if (!reviewer || target.blocked) return;
      if (dirty || saving) {
        if (!await savedBeforeLeaving() || file !== target.path || project?.id !== target.id || editor.value !== target.content) return;
      }
      editor.setSelectionRange(target.selectionStart, target.selectionEnd);
      reviewer.beginSource();
    });
    function updateSynctexStaleChip() {
      const hasPdf = Boolean(pageCount || pdfState.builtAt || lastSuccessfulBuiltAt || project?.pdf_present);
      const show = pdfState.status === 'stale-previous-good' || synctexFailed || (hasPdf && (dirty || sourceEditedSinceBuild));
      synctexStaleChip.hidden = !show;
      synctexStaleChip.textContent = synctexFailed ? tLocal('重新编译刷新映射') : tLocal('SyncTeX 映射可能已过期 · 点击重编');
    }
    function updateSyncHint() {
      const position = pageCount ? `${pdfPageLabel()} · ` : '';
      syncHint.textContent = tLocal(position) + (pdfSource.kind === 'version' ? tLocal('历史版本只读预览；当前源码不能与此 PDF 同步定位或写入批注。') : (dirty ? tLocal('源码有未保存修改；PDF 仍属于上次编译，双击定位暂停。') : tLocal(pdfBuild?.reason || '编译后可双击正文定位源码；自审批注保存在审阅副本。')));
      updateSynctexStaleChip();
    }

    function tLocal(text, vars) { return window.PaperI18n ? window.PaperI18n.t(text, vars) : String(text ?? '').replace(/\{(\w+)\}/g, (m, k) => vars && k in vars ? String(vars[k]) : m) }
    function say(text, error = false) { status.textContent = window.PaperI18n ? window.PaperI18n.t(text) : text; status.classList.toggle('error', error); }
    let lastSaveStateText = ''
    function setSaveState(text, kind = '') { lastSaveStateText = text || ''; saveState.textContent = window.PaperI18n ? window.PaperI18n.t(lastSaveStateText) : lastSaveStateText; saveState.dataset.state = kind; }
    function setVersionMode(name) {
      versionMode = name;
      compiledPanel.hidden = name !== 'compiled'; gitPanel.hidden = name !== 'git';
      for (const [mode, button] of versionButtons) {
        const active = mode === name;
        button.classList.toggle('active', active); button.setAttribute('aria-selected', String(active)); button.tabIndex = active ? 0 : -1;
      }
      if (tab !== 'version') return;
      if (name === 'git') { if (!gitBusy) void refreshGit(); }
      else void versions?.refresh();
    }
    function resetProjectVersions() {
      ++gitSequence; gitSelected.clear(); gitMessage.value = ''; gitNotice = ''; gitContent.textContent = ''; gitStatus.textContent = '';
      versions?.clear();
      diff.textContent = '点「与上一版对比」查看这个文件的改动。';
      setVersionMode(versionMode);
    }

    function setTab(name, version = versionMode) {
      if (name !== 'pdf') clearPdfSelection();
      tab = name;
      syncPdfDisplay();
      syncRailToggle();
      previewHead.hidden = name !== 'pdf'; pdfTools.hidden = name !== 'pdf'; mediaHead.hidden = name !== 'media';
      for (const [candidate, button] of tabButtons) {
        const active = candidate === name;
        button.classList.toggle('active', active);
        button.setAttribute('aria-selected', String(active));
      }
      for (const [candidate, pane] of [['pdf', panePdf], ['media', paneMedia], ['ai', paneAi], ['version', paneVersion]]) pane.hidden = candidate !== name;
      if (name === 'ai' && project) { void aiStatus(); void reviewer?.refresh(); }
      if (name === 'version') setVersionMode(version);
      if (name === 'pdf' && pageCount) requestResize();
    }
    function syncPdfDisplay() {
      const disabled = tab !== 'pdf' || layout === 'source';
      zoomSelect.disabled = spreadToggle.disabled = darkPdfToggle.disabled = disabled;
    }
    function lineNumbers() {
      if (sourceEditor) return; // CodeMirror renders only the visible gutter lines.
      const lines = editor.value.split('\n').length;
      const buffer = [];
      for (let index = 1; index <= lines; index += 1) buffer.push(String(index));
      gutter.textContent = buffer.join('\n');
      gutter.scrollTop = editor.scrollTop;
    }
    preview.addEventListener('scroll',scheduleProjectMemory);
    editor.addEventListener('scroll', () => { gutter.scrollTop = editor.scrollTop; });
    editor.addEventListener('input', () => {
      sourceEditedSinceBuild = true;
      dirty = true; pendingConflict = null; conflictBar.hidden = true; lineNumbers(); setSaveState('未保存', 'dirty'); scheduleSave();
      projectSearch?.reset('source');
      updateSyncHint(); if (!sourceEditor) updateNavigatorActive(); scheduleSpelling();
    });
    editor.addEventListener('select', () => {updateNavigatorActive();scheduleProjectMemory();});
    for(const event of ['input','scroll','click','keyup'])editor.addEventListener(event,scheduleProjectMemory);
    if (!sourceEditor) for (const event of ['click', 'keyup']) editor.addEventListener(event, () => updateNavigatorActive());
    let spellEnabled = true, spellTimer = null, spellRevision = 0, spellLoaded = false, spellEpoch = 0, spellingLoading = null;
    const dictionaryKey = 'reader:latex-custom-dictionary';
    let glossaryJob = null, dictionaryJob = null, spellHits = new Map(), spellWord = '', dictionarySaving = false;
    const termDialog = make('dialog', 'latex-writing-dialog latex-term-dialog'); termDialog.id = 'latex-term-dialog';
    termDialog.setAttribute('aria-labelledby', 'latex-term-heading');
    const termForm = make('form'); termForm.id = 'latex-term-form';
    const termHeading = make('h2', '', '加入术语'); termHeading.id = 'latex-term-heading';
    const termLabel = make('label', '', '术语');
    const termInput = make('input'); termInput.id = 'latex-term-word'; termInput.required = true; termInput.maxLength = 80;
    termLabel.append(termInput);
    const meaningLabel = make('label', '', '释义或全称（选填）');
    const termMeaning = make('textarea'); termMeaning.id = 'latex-term-meaning'; termMeaning.rows = 3; termMeaning.maxLength = 2000;
    meaningLabel.append(termMeaning);
    const termStatus = make('p', 'small'); termStatus.setAttribute('role', 'status');
    const termControls = make('div', 'latex-git-actions');
    const termCancel = make('button', 'button subtle', '取消'); termCancel.type = 'button';
    const termSave = make('button', 'button primary', '保存术语'); termSave.type = 'submit';
    termControls.append(termCancel, termSave);
    termForm.append(termHeading, termLabel, meaningLabel, termStatus, termControls); termDialog.append(termForm); view.append(termDialog);
    let termSaving = false;

    function dictionaryWords(record) {
      const words = record.value?.words;
      return Array.isArray(words) ? words.filter(word => typeof word === 'string' && word.length <= 80) : [];
    }
    function loadDictionary() {
      dictionaryJob ||= api('state_get', { key: dictionaryKey }).then(record => ({
        dictionary: new Set(dictionaryWords(record).map(word => word.toLowerCase())),
      })).catch(() => ({ dictionaryUnavailable: true }));
      return dictionaryJob;
    }
    spellAddDictionary.addEventListener('click', async () => {
      if (!spellWord || dictionarySaving) return;
      const word = spellWord, key = word.toLowerCase();
      dictionarySaving = true; spellAddDictionary.disabled = true;
      try {
        for (let attempt = 0; attempt < 4; attempt++) {
          const record = await api('state_get', { key: dictionaryKey });
          const words = dictionaryWords(record);
          if (words.some(saved => saved.toLowerCase() === key)) break;
          try {
            await api('state_put', { key: dictionaryKey, expected_revision: record.revision, value: { words: [...words, word] } });
            break;
          } catch (error) {
            if (error.code !== 'STATE_CONFLICT' || attempt === 3) throw error;
          }
        }
        dictionaryJob = null;
        if (!disposed) { scheduleSpelling(); say(`「${word}」已加入词典。`); }
      } catch (error) {
        if (!disposed) say(`词典未保存：${error.message}`, true);
      } finally {
        dictionarySaving = false; spellAddDictionary.disabled = false;
      }
    });
    spellAddTerm.addEventListener('click', () => {
      if (!spellWord || termDialog.open) return;
      termInput.value = spellWord; termMeaning.value = ''; termStatus.textContent = '';
      termDialog.showModal(); termMeaning.focus();
    });
    termCancel.addEventListener('click', () => termDialog.close());
    termDialog.addEventListener('cancel', event => { if (termSaving) event.preventDefault(); });
    termForm.addEventListener('submit', async event => {
      event.preventDefault();
      const term = termInput.value.trim(), meaning = termMeaning.value.trim();
      if (!term || termSaving) return;
      termSaving = termSave.disabled = termCancel.disabled = termInput.disabled = termMeaning.disabled = true;
      try {
        const saved = await api('vocabulary_create', { mode: 'manual', term, meaning });
        glossaryJob = null;
        if (!disposed) {
          termDialog.close(); scheduleSpelling();
          say(`「${saved.term}」已保存到「翻译与词典」。`);
        }
      } catch (error) {
        if (!disposed) termStatus.textContent = error.message;
      } finally {
        termSaving = termSave.disabled = termCancel.disabled = termInput.disabled = termMeaning.disabled = false;
      }
    });
    function ensureSpelling() {
      if (window.PaperLatexSpelling?.checkSpelling) return Promise.resolve(window.PaperLatexSpelling);
      if (!spellingLoading) spellingLoading = new Promise((resolve, reject) => {
        const script = make('script'); script.src = './latex-spelling.js'; script.async = true;
        script.onload = () => window.PaperLatexSpelling?.checkSpelling ? resolve(window.PaperLatexSpelling) : reject(new Error('本地词典没有提供拼写检查'));
        script.onerror = () => { script.remove(); reject(new Error('本地词典加载失败，请刷新后重试')); };
        document.head.append(script);
      }).catch(error => { spellingLoading = null; throw error; });
      return spellingLoading;
    }
    function loadGlossary(checker) {
      if (!checker.buildGlossary) return Promise.resolve({});
      if (!glossaryJob) glossaryJob = api('vocabulary_list', { view: 'latex-glossary', limit: 50 }).then(result => ({
        glossary: checker.buildGlossary(result.items),
        partial: result.truncated || (result.view !== 'latex-glossary' && result.hasMore),
      })).catch(() => ({ unavailable: true }));
      return glossaryJob;
    }
    async function loadSpelling() {
      if (spellLoaded) { scheduleSpelling(); return; }
      spellLoaded = true;
      try {
        const record = await api('state_get', { key: 'reader:latex-spelling' });
        spellRevision = record.revision; spellEnabled = record.value?.enabled !== false;
      } catch { /* The local dictionary is enabled by default. */ }
      sourceSpell.setAttribute('aria-pressed', String(spellEnabled)); scheduleSpelling(); sourceSpell.disabled = false;
    }
    function showSpellingHit(from) {
      const hit = spellHits.get(from);
      if (!hit || editor.value.slice(from, hit.item.to) !== hit.item.word) return;
      const { item, checker, glossary } = hit;
      editor.setSelectionRange(item.from, item.to); editor.focus();
      const choices = checker.spellingSuggestions?.(item, glossary);
      const messages = [];
      if (choices?.terms?.length) messages.push(`已保存词条：${choices.terms.join('、')}`);
      if (choices?.suggestions?.length) messages.push(`拼写建议：${choices.suggestions.join('、')}`);
      spellDetails.textContent = `${item.word} · ${messages.join(' · ') || '暂无拼写建议'}`;
      spellWord = item.terminology ? '' : item.word; spellActions.hidden = !spellWord;
    }
    editorWrap.addEventListener('click', event => {
      const mark = event.target.closest?.('[data-latex-spell]');
      if (mark && editor.selectionStart === editor.selectionEnd) showSpellingHit(Number(mark.dataset.latexSpell));
    });
    function scheduleSpelling() {
      const epoch = ++spellEpoch; clearTimeout(spellTimer);
      spellHits = new Map(); spellDetails.textContent = ''; spellWord = ''; spellActions.hidden = true;
      if (!spellEnabled || !file) {
        spellResults.hidden = true; spellResults.textContent = '';
        sourceEditor?.setSpellingMarks?.([]); return;
      }
      spellTimer = setTimeout(async () => {
        try {
          const checker = await ensureSpelling();
          if (epoch !== spellEpoch || disposed) return;
          const [{ glossary, partial, unavailable }, { dictionary, dictionaryUnavailable }] = await Promise.all([loadGlossary(checker), loadDictionary()]);
          if (epoch !== spellEpoch || disposed) return;
          const result = checker.checkSpelling(editor.value, 100, glossary, dictionary);
          const marks = [...result.items, ...(result.terminology || [])];
          sourceEditor?.setSpellingMarks?.(marks.map(item => ({
            ...item, title: item.terminology ? item.terms.join('、') : '可能拼写有误，点击查看建议',
          })));
          spellResults.textContent = '';
          spellResults.hidden = !marks.length && !result.truncated && !partial && !unavailable && !dictionaryUnavailable;
          if (marks.length) spellResults.append(make('span', '', `拼写 ${result.items.length} · 术语 ${marks.length - result.items.length}`));
          for (const item of marks) spellHits.set(item.from, { item, checker, glossary });
          for (const item of marks.slice(0, 24)) {
            const button = make('button', 'button subtle', item.word); button.type = 'button';
            button.title = '定位并查看建议'; button.addEventListener('click', () => showSpellingHit(item.from)); spellResults.append(button);
          }
          if (marks.length > 24) spellResults.append(make('small', '', '其他提示可点击源码中的下划线。'));
          if (result.truncated) spellResults.append(make('small', '', `已检查至第 ${result.checkedCharacters} 字符。`));
          if (partial || unavailable) spellResults.append(make('small', '', unavailable ? '已保存词条暂不可用。' : '仅使用了部分已保存词条。'));
          if (dictionaryUnavailable) spellResults.append(make('small', '', '自定义词典暂不可用。'));
          spellResults.append(spellDetails, spellActions);
        } catch (error) {
          if (epoch !== spellEpoch || disposed) return;
          spellResults.hidden = false; spellResults.textContent = `本地拼写检查不可用：${error.message}`;
        }
      }, 450);
    }
    sourceSpell.addEventListener('click', async () => {
      sourceSpell.disabled = true;
      spellEnabled = !spellEnabled; if (spellEnabled) glossaryJob = dictionaryJob = null; sourceSpell.setAttribute('aria-pressed', String(spellEnabled)); scheduleSpelling();
      try { const record = await api('state_put', { key: 'reader:latex-spelling', value: { enabled: spellEnabled }, expected_revision: spellRevision }); spellRevision = record.revision; }
      catch (error) { say(`拼写开关未能保存：${error.message}`, true); }
      finally { sourceSpell.disabled = false; }
    });
    function writingContext() {
      return { id: project?.id, root: project?.root, binding_generation: project?.binding_generation, title: project?.title, path: file, revision, content: editor.value, selectionStart: editor.selectionStart || 0, selectionEnd: editor.selectionEnd || 0,
        blocked: !project || !file || editor.disabled || switching || Boolean(pendingConflict) };
    }
    function insertWriting(text, expected) {
      const current = writingContext();
      if (disposed || current.blocked || !expected || current.id !== expected.id || current.root !== expected.root || current.binding_generation !== expected.binding_generation || current.path !== expected.path || current.content !== expected.content) {
        say('源码已切换或发生改动；插入内容保留在工具中，请确认后再复制。', true); return false;
      }
      const start = Math.min(expected.selectionStart || 0, editor.value.length), end = Math.min(expected.selectionEnd || start, editor.value.length);
      if (sourceEditor) return sourceEditor.insert(text, start, end);
      editor.value = editor.value.slice(0, start) + text + editor.value.slice(end);
      editor.setSelectionRange(start + text.length, start + text.length);
      editor.dispatchEvent(new Event('input', { bubbles: true })); editor.focus(); return true;
    }
    const writingTools = window.PaperLatexWritingTools?.create({ root: view, api, toast, getContext: writingContext, insert: insertWriting,
      onAssetsChanged: () => { if (project) void loadTree(); } });
    const formulas = window.PaperLatexFormulas?.create({ host: formulaHost, api, getProject: () => project,
      beforeRefresh: async () => { if (!project || !file || switching) return false; await flush('manual'); await saveQueue; return !dirty && !pendingConflict; },
      onLocate: ({ path, line }) => gotoSource(path, line) });
    const citationDialog = make('dialog', 'latex-writing-dialog latex-citation-dialog');
    citationDialog.id = 'latex-citation-dialog'; citationDialog.setAttribute('aria-labelledby', 'latex-citation-heading');
    const citationHeading = make('h2', '', '引用 Paper Library 文献'); citationHeading.id = 'latex-citation-heading';
    const citationClose = make('button', 'button subtle', '关闭'); citationClose.type = 'button';
    const citationHead = make('header', 'latex-git-actions'); citationHead.append(citationHeading, citationClose);
    const citationQuery = make('input'); citationQuery.type = 'search'; citationQuery.maxLength = 160;
    citationQuery.placeholder = '引用键、题名、作者或 DOI'; citationQuery.setAttribute('aria-label', '检索 Paper Library 文献');
    const citationStatus = make('p', 'small'); citationStatus.setAttribute('role', 'status');
    const citationResults = make('div', 'latex-citation-results');
    citationDialog.append(citationHead, citationQuery, citationStatus, citationResults); view.append(citationDialog);
    let citationOwner = null, citationRequest = null, citationTimer, citationBusy = false;

    function canCite(context) {
      return !context.blocked && /\.(?:tex|ltx)$/i.test(context.path);
    }
    function citeHere(target) {
      const current = writingContext();
      return !disposed && canCite(current) && current.id === target.id && current.root === target.root
        && current.binding_generation === target.binding_generation && current.path === target.path && current.content === target.content;
    }
    async function searchLibraryCitation(query, signal) {
      if (!canCite(writingContext())) return [];
      return (await api('latex_citation_search', { query }, { signal })).items;
    }
    function resetCitationDialog() {
      citationOwner = null;
      citationRequest?.abort();
      clearTimeout(citationTimer);
      if (citationDialog.open) citationDialog.close();
    }
    citationClose.addEventListener('click', () => resetCitationDialog());
    citationDialog.addEventListener('cancel', event => {
      event.preventDefault();
      if (!citationBusy) resetCitationDialog();
    });
    function openCitationDialog() {
      if (!citationDialog.open) citationDialog.showModal();
    }
    sourceCitation.addEventListener('click', () => {
      const target = writingContext();
      if (!canCite(target)) { say('请先在 LaTeX 源文件中选择插入位置。', true); return; }
      citationOwner = { ...target, range: sourceEditor?.citationRange?.() };
      closeSourceTools();
      citationQuery.hidden = false; citationQuery.value = citationOwner.range?.query || '';
      openCitationDialog();
      citationQuery.focus();
      void fillCitationSearch();
    });
    citationQuery.addEventListener('input', () => {
      citationRequest?.abort();
      clearTimeout(citationTimer);
      citationTimer = setTimeout(() => void fillCitationSearch(), 220);
    });
    async function fillCitationSearch() {
      const target = citationOwner, request = new AbortController();
      if (!target || !citationDialog.open) return;
      citationRequest?.abort(); citationRequest = request;
      citationResults.textContent = ''; citationStatus.textContent = '检索文献…';
      try {
        const items = await searchLibraryCitation(citationQuery.value.trim(), request.signal);
        if (request.signal.aborted || !citeHere(target) || !citationDialog.open) return;
        citationStatus.textContent = items.length ? '选中文献即可插入引用。' : '没有匹配的文献。';
        for (const item of items) {
          const choice = make('button', 'button subtle latex-citation-choice');
          choice.type = 'button';
          choice.append(make('strong', '', item.title || item.citekey),
            make('small', '', [item.citekey, ...(item.authors || []), item.year].filter(Boolean).join(' · ')));
          choice.addEventListener('click', () => void insertLibraryCitation(item, target));
          citationResults.append(choice);
        }
      } catch (error) {
        if (!request.signal.aborted && citationDialog.open) citationStatus.textContent = error.message;
      }
    }
    function setCitationBusy(busy) {
      citationBusy = busy;
      citationClose.disabled = citationQuery.disabled = busy;
      citationDialog.setAttribute('aria-busy', String(busy));
      for (const button of citationResults.querySelectorAll('button')) button.disabled = busy;
    }
    async function insertLibraryCitation(item, target, bibliography) {
      if (citationBusy || !citeHere(target)) return;
      setCitationBusy(true);
      say('正在核对项目书目…');
      if (citationDialog.open) citationStatus.textContent = '正在核对项目书目…';
      try {
        // The bibliography declarations may be in the editor's current draft.
        if (!await savedBeforeLeaving() || !citeHere(target)) return;
        clearTimeout(compileTimer);
        const result = await api('latex_citation_insert', {
          id: target.id, paper_id: item.id, citekey: item.citekey, ...(bibliography ? { bibliography } : {}),
        });
        if (!citeHere(target)) {
          if (project?.id === target.id && result.added) say(`已补入 ${result.path}。源码已变化，请重新选择插入位置。`, true);
          return;
        }
        if (result.choices) {
          citationQuery.hidden = true; citationResults.textContent = '';
          citationStatus.textContent = `选择写入「${item.citekey}」的项目书目。`;
          for (const path of result.choices) {
            const option = make('button', 'button subtle latex-citation-choice', path); option.type = 'button';
            option.addEventListener('click', () => void insertLibraryCitation(item, target, path));
            citationResults.append(option);
          }
          openCitationDialog();
          citationResults.querySelector('button')?.focus();
          return;
        }
        resetCitationDialog();
        const range = target.range;
        const text = range ? result.citekey + (range.close ? '}' : '') : `\\cite{${result.citekey}}`;
        if (!insertWriting(text, { ...target, selectionStart: range?.from ?? target.selectionEnd, selectionEnd: range?.to ?? target.selectionEnd })) return;
        const receipt = result.added ? `已补入 ${result.path}` : `已复用 ${result.path}`;
        const link = result.linked ? '' : `。主文件尚未声明书目，请连接 ${result.resource || result.path} 后编译`;
        say(`已插入 ${result.citekey} · ${receipt}${link}。`);
        if (result.created) void loadTree().catch(() => {});
      } catch (error) {
        if (citeHere(target)) {
          if (citationDialog.open) citationStatus.textContent = error.message;
          say(`引用未插入：${error.message}`, true);
        }
      } finally {
        setCitationBusy(false);
      }
    }

    function insertNativeNote(prefix) {
      const target = writingContext();
      if (target.blocked || !/\.(?:tex|sty|cls|dtx|ltx)$/i.test(target.path)) {
        say('请选择可编辑的 LaTeX 源文件。', true); return;
      }
      const body = target.content, last = Math.max(target.selectionStart, target.selectionEnd - 1);
      const newline = body.indexOf('\n', last), position = newline < 0 ? body.length : newline + 1;
      const token = /\\(begin|end)\s*\{((?:[Vv]erbatim|[Bb]Verbatim|[Ll]Verbatim|[Vv]erbatimOut|lstlisting|minted|BVerbatim|comment)\*?)\}|(?:^|[^\\])%[^\n]*/g;
      let literal = '', match;
      while ((match = token.exec(body)) && match.index < position) {
        if (match[1] === 'begin') literal = match[2];
        else if (match[1] === 'end' && match[2] === literal) literal = '';
      }
      if (literal) { say('请在逐字输出环境之外插入 LaTeX 备注。', true); return; }
      const indent = body.slice(last ? body.lastIndexOf('\n', last - 1) + 1 : 0).match(/^[\t ]*/)[0];
      const line = `${newline < 0 && body.length ? '\n' : ''}${indent}${prefix}`;
      const text = line + (newline >= 0 ? '\n' : '');
      if (insertWriting(text, { ...target, selectionStart: position, selectionEnd: position })) {
        editor.setSelectionRange(position + line.length, position + line.length);
        closeSourceTools();
      }
    }
    nativeNote.addEventListener('click', () => insertNativeNote('% '));
    todoNote.addEventListener('click', () => insertNativeNote('% TODO: '));
    function closeSourceTools() { sourceToolsMenu.hidden = true; sourceTools.setAttribute('aria-expanded', 'false'); }
    sourceTools.addEventListener('click', event => { event.stopPropagation(); sourceToolsMenu.hidden = !sourceToolsMenu.hidden; sourceTools.setAttribute('aria-expanded', String(!sourceToolsMenu.hidden)); });
    sourceToolsMenu.addEventListener('click', event => event.stopPropagation());
    figureInsert.addEventListener('click', () => { closeSourceTools(); writingTools?.figure(); });
    tableInsert.addEventListener('click', () => { closeSourceTools(); writingTools?.table(); });
    formulaCheck.addEventListener('click', () => { closeSourceTools(); void formulas?.open(); });
    editorWrap.addEventListener('dragover', event => { if ([...(event.dataTransfer?.types || [])].includes('Files')) event.preventDefault(); });
    editorWrap.addEventListener('drop', event => { void writingTools?.handleTransfer(event); });
    editorWrap.addEventListener('paste', event => { void writingTools?.handleTransfer(event); });
    view.addEventListener('click', closeSourceTools);

    // ---- settings, root and sync -------------------------------------------------
    function applySettings(value, revision) {
      if (value && typeof value === 'object') settings = { ...DEFAULT_SETTINGS, ...value };
      if (revision !== undefined) settingsRevision = revision;
      settingStarter.checked = settings.latex_starter !== false;
      settingAuto.checked = settings.latex_auto_compile !== false;
      settingEngine.value = settings.latex_engine || 'xelatex';
      engineSelect.value = settingEngine.value;
      optionAuto.checked = settings.latex_auto_compile !== false;
      settingTheme.value = settings.latex_theme || 'system';
      view.dataset.latexTheme = settingTheme.value;
      const chosenFont=EDITOR_FONTS.find(([id])=>id===settings.latex_editor_font)||EDITOR_FONTS[0];
      editorFont.value=chosenFont[0];view.style.setProperty('--latex-editor-font',chosenFont[2]);
      const size=Number.isSafeInteger(settings.latex_editor_font_size)?Math.max(10,Math.min(28,settings.latex_editor_font_size)):13;
      editorFontSize.value=String(size);view.style.setProperty('--latex-editor-font-size',size+'px');fontSmaller.disabled=size<=10;fontLarger.disabled=size>=28;
      settingLineHeight.value=['compact','normal','relaxed'].includes(settings.latex_editor_line_height)?settings.latex_editor_line_height:'normal';
      view.style.setProperty('--latex-editor-line-height',({compact:'1.4',normal:'1.6',relaxed:'1.9'})[settingLineHeight.value]);
      const background=/^#[a-f0-9]{6}$/i.test(settings.latex_editor_background)?settings.latex_editor_background.toLowerCase():null;
      settingBackground.value=background||({'overleaf-dark':'#1e2724','vscode-dark':'#1f1f1f',midnight:'#1b222a',parchment:'#fffdf7','quiet-light':'#fdfdfb'})[settingTheme.value]||'#ffffff';
      backgroundMode.textContent=background?'自定义 · 高对比文字':'主题背景';backgroundReset.disabled=!background;
      view.style.setProperty('--latex-editor-background',background||'var(--panel)');
      if(background){
        const rgb=[1,3,5].map(start=>parseInt(background.slice(start,start+2),16)/255).map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4);
        view.dataset.latexEditorTone=rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722>.179?'light':'dark';
      }else view.dataset.latexEditorTone='theme';
      sourceEditor?.requestMeasure?.();
      settingPathFont.value = settings.latex_path_font || 'mono';
      view.dataset.latexPathFont = settingPathFont.value;
      const accent = /^#[a-f0-9]{6}$/i.test(settings.latex_accent) ? settings.latex_accent.toLowerCase() : 'system';
      settingAccent.value = accentPresets.some(([value]) => value === accent) ? accent : 'custom';
      settingAccentColor.hidden = settingAccent.value !== 'custom';
      settingAccentColor.value = accent === 'system' ? '#4176e6' : accent;
      view.dataset.latexAccent = accent === 'system' ? 'system' : 'custom';
      view.style.setProperty('--latex-accent-color', settingAccentColor.value);
      createStarter.checked = settings.latex_starter !== false;
      newStarter.checked = settings.latex_starter !== false;
      updateAutoToggle();
      setSplit(Number.isSafeInteger(settings.latex_split) ? settings.latex_split : 50, { persist: false });
    }
    function showPendingSettings() {
      const pending = Object.assign({}, ...pendingSettings.map(entry => entry.patch));
      applySettings({ ...committedSettings, ...pending }, settingsRevision);
      settingsRetry.hidden = !pendingSettings.some(entry => entry.failed);
    }
    function acceptSettings(snapshot) {
      committedSettings = { ...DEFAULT_SETTINGS, ...snapshot.value };
      settingsRevision = snapshot.revision;
      showPendingSettings();
    }
    async function loadSettings() {
      try { acceptSettings(await api('settings_get')); }
      catch { acceptSettings({ value: DEFAULT_SETTINGS, revision: null }); }
    }
    function saveSetting(patch) {
      // A newer choice supersedes a failed, unsaved choice of the same field.
      const keys = Object.keys(patch);
      pendingSettings = pendingSettings.filter(entry => !entry.failed || !keys.some(key => Object.hasOwn(entry.patch, key)));
      const entry = { patch, failed: false };
      pendingSettings.push(entry);
      showPendingSettings();
      const save = async () => {
        try {
          if (settingsRevision === null) acceptSettings(await api('settings_get'));
          if (settingsRevision === null) throw new Error('未连接设置服务');
          let snapshot;
          try { snapshot = await api('settings_update', { patch, expected_revision: settingsRevision }); }
          catch (error) {
            if (error.code !== 'STATE_CONFLICT') throw error;
            // Another client changed settings. Rebase this explicit choice on the
            // newest revision once; unrelated changes stay authoritative.
            acceptSettings(await api('settings_get'));
            snapshot = await api('settings_update', { patch, expected_revision: settingsRevision });
          }
          pendingSettings = pendingSettings.filter(item => item !== entry);
          acceptSettings(snapshot);
          if (!pendingSettings.some(item => item.failed)) say('设置已保存');
          return true;
        } catch (error) {
          entry.failed = true;
          showPendingSettings();
          say(`设置未保存：${error.message}。选择已保留，请在项目与设置中重试。`, true);
          return false;
        }
      };
      settingsTail = settingsTail.then(save, save);
      return settingsTail;
    }
    settingsRetry.addEventListener('click', () => {
      const failed = pendingSettings.filter(entry => entry.failed).map(entry => entry.patch);
      pendingSettings = pendingSettings.filter(entry => !entry.failed);
      for (const patch of failed) void saveSetting(patch);
    });

    function setSplit(percent, { persist = false } = {}) {
      const clamped = Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, Math.round(percent)));
      body.style.setProperty('--latex-split', `${clamped}%`);
      splitter.setAttribute('aria-valuenow', String(clamped));
      settings.latex_split = clamped;
      if (persist) void saveSetting({ latex_split: clamped });
      return clamped;
    }
    let dragging = false;
    function splitFromEvent(event) {
      const rect = body.getBoundingClientRect();
      if (!rect.width) return settings.latex_split;
      const vertical = window.matchMedia?.('(max-width: 900px)').matches;
      const fraction = vertical ? (event.clientY - rect.top) / rect.height : (event.clientX - rect.left) / rect.width;
      return (paneOrder === 'pdf-first' ? 1 - fraction : fraction) * 100;
    }
    splitter.addEventListener('pointerdown', event => {
      dragging = true; splitter.setPointerCapture(event.pointerId); splitter.classList.add('dragging'); event.preventDefault();
    });
    splitter.addEventListener('pointermove', event => { if (dragging) setSplit(splitFromEvent(event)); });
    splitter.addEventListener('pointerup', event => {
      if (!dragging) return;
      dragging = false; splitter.classList.remove('dragging');
      try { splitter.releasePointerCapture(event.pointerId); } catch { /* the capture may already be gone */ }
      void saveSetting({ latex_split: settings.latex_split });
    });
    splitter.addEventListener('keydown', event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      void saveSetting({ latex_split: setSplit(settings.latex_split + (event.key === 'ArrowRight' ? 2 : -2) * (paneOrder === 'pdf-first' ? -1 : 1)) });
    });

    async function refreshWorkspace() {
      try {
        const state = await api('latex_ws_status');
        workspace = state;
        rootPath.textContent = state.root;
        if (state.sync?.covered) { syncState.textContent = `已纳入同步（${state.sync.covering_source || '已有源'}）`; syncAttach.hidden = true; }
        else if (state.sync?.coverable) { syncState.textContent = '尚未纳入同步'; syncAttach.hidden = false; }
        else { syncState.textContent = state.sync?.reason || '数据同步服务不可用'; syncAttach.hidden = true; }
        return state;
      } catch (error) {
        workspace = { root: null, sync: null };
        rootPath.textContent = '不可用';
        syncState.textContent = error.message;
        syncAttach.hidden = true;
        return null;
      }
    }
    syncAttach.addEventListener('click', async () => {
      syncAttach.disabled = true;
      try {
        const result = await api('latex_ws_sync_attach');
        say(result.changed ? `已把论文目录加入数据同步服务（配置已备份：${result.backup}）` : '这个目录已经在同步范围内，未改动配置');
        await refreshWorkspace();
      } catch (error) {
        say(`未加入同步：${error.message}`, true);
      } finally { syncAttach.disabled = false; }
    });

    function closeMenu() {
      if (menu.hidden) return;
      menu.hidden = true; menuButton.setAttribute('aria-expanded', 'false'); onSettingsClose();
    }
    menuButton.addEventListener('click', event => {
      event.stopPropagation();
      if (!menu.hidden) { closeMenu(); return; }
      menu.hidden = false;
      menuButton.setAttribute('aria-expanded', 'true');
      void refreshWorkspace(); void loadReadingProjects(); void loadTranslationSettings(); void aiStatus();
    });
    let readingRequest = 0;
    async function loadReadingProjects() {
      const id = project?.id, request = ++readingRequest; if (!id) return;
      try {
        const result = await api('project_list', { limit: 200 });
        if (request !== readingRequest || project?.id !== id) return;
        readingSelect.textContent = ''; const empty = make('option', '', '首次手动保存版本时新建同名阅读项目'); empty.value = ''; readingSelect.append(empty);
        for (const item of result.projects || []) { const option = make('option', '', item.title); option.value = item.id; readingSelect.append(option); }
        if (project.reading_project_id && !(result.projects || []).some(item => item.id === project.reading_project_id)) { const option = make('option', '', `已关联项目 ${project.reading_project_id}`); option.value = project.reading_project_id; readingSelect.append(option); }
        readingSelect.value = project.reading_project_id || '';
      } catch (error) { say(`阅读项目读取失败：${error.message}`, true); }
    }
    readingLink.addEventListener('click', async () => {
      if (!project) return; const id = project.id; readingLink.disabled = true;
      try { const result = await api('latex_project_link_reading', { id, reading_project_id: readingSelect.value || null }); if (project?.id === id) { project.reading_project_id = result.reading_project_id; say('版本所属的阅读项目已更新'); void versions?.refresh(); } }
      catch (error) { say(`关联未保存：${error.message}`, true); }
      finally { readingLink.disabled = false; }
    });
    view.addEventListener('click', event => {
      if (!menu.hidden && !menu.contains(event.target) && !event.target.closest?.('#workspace-path-popup, #workspace-related')) closeMenu();
    });
    view.addEventListener('keydown', event => { if (event.key === 'Escape' && !menu.hidden) { closeMenu(); menuButton.focus(); } });

    // ---- saving ------------------------------------------------------------------
    function scheduleSave() {
      clearTimeout(timer);
      timer = setTimeout(() => { void flush('auto'); }, AUTOSAVE_MS);
    }

    /** Serialize saves so two keystrokes can never race the same revision. */
    function flush(reason = 'manual') {
      if (!file || !dirty || disposed) return Promise.resolve();
      const body = editor.value;
      const ticket = generation;
      const targetProject = project.id, targetFile = file;
      clearTimeout(timer);
      saveQueue = saveQueue.then(async () => {
        if (disposed || ticket !== generation || file !== targetFile) return;
        // The revision is read inside the queue: an earlier save in this queue has
        // already advanced it, so the next write is checked against what it wrote.
        const expected = revision;
        saving = true; setSaveState(reason === 'manual' ? '保存中…' : '自动保存…', 'saving');
        try {
          const result = await api('latex_write', { id: targetProject, path: targetFile, content: body, expected_revision: expected, origin: 'reader' });
          if (ticket !== generation) return;
          revision = result.revision;
          dirty = editor.value !== body;
          setSaveState(result.changed ? '已保存' : '没有改动', 'saved');
          void rememberProject(true);
          if (reason === 'manual') say(`已保存 ${file}（${result.bytes} 字节）`);
          if (result.changed) {
            scheduleCompile(); scheduleOutline();
            if (pdfBuild) pdfBuild = { ...pdfBuild, verified: false, reason: '源码已保存，当前 PDF 待重新编译；旧批注不会自动移动。' };
            updateSyncHint(); void reviewer?.refresh();
          }
        } catch (error) {
          if (error.code === 'STATE_CONFLICT' && error.current) {
            pendingConflict = { path: file, content: editor.value, current: error.current };
            conflictText.textContent = '这个文件在别处被改过：你的编辑没有写入。';
            conflictBar.hidden = false;
            setSaveState('冲突未保存', 'conflict');
            say('保存冲突：请选择载入最新版本，或用你的版本覆盖。', true);
            return;
          }
          setSaveState('保存失败', 'error');
          say(`保存失败：${error.message}`, true);
        } finally {
          saving = false;
        }
      }).catch(error => { say(String(error.message || error), true); });
      return saveQueue;
    }

    async function savedBeforeLeaving(checkReview = false) {
      if (checkReview && reviewer?.hasDraft()) { showReview(); say('自审批注尚未保存；请保存或取消后再切换、编译或关闭。', true); return false; }
      if (checkReview && writingTools?.hasDraft()) { say('写作工具还有未完成的草稿；请先插入、复制或放弃草稿。', true); return false; }
      if (dirty || saving) await flush('manual');
      await saveQueue;
      if (dirty || pendingConflict) {
        say('当前文件尚未保存；请先解决保存失败或冲突，再切换。', true);
        return false;
      }
      return true;
    }

    function cancelReads() {
      projectSearch?.reset();
      clearPdfSelection();
      fileRequest += 1; navRequest += 1; mediaRequest += 1;
      for (const controller of [fileAbort, navAbort, mediaAbort]) controller?.abort();
      pdfStages.clear(); cancelPdfLoads(); pdfWindowKey = '';
      preview.setAttribute('aria-busy', 'false');
      clearTimeout(outlineTimer); clearTimeout(resizeTimer); clearTimeout(compileTimer);
    }

    function syncLocationFields() {
      locationRoot.value = project?.root || '';
      locationMain.value = project?.main_path || '';
      locationRoot.title = locationRoot.value; locationMain.title = locationMain.value;
      locationRoot.disabled = locationMain.disabled = locationPick.disabled = locationMainPick.disabled = locationSave.disabled = !project || switching;
    }

    reload.addEventListener('click', () => {
      if (!pendingConflict) return;
      editor.value = pendingConflict.current.content || '';
      revision = pendingConflict.current.revision;
      dirty = false; pendingConflict = null; conflictBar.hidden = true; lineNumbers(); setSaveState('已载入最新', 'saved');
      say('已载入磁盘上的最新内容；你的未保存改动已丢弃。');
    });
    overwrite.addEventListener('click', async () => {
      if (!pendingConflict) return;
      const body = editor.value;
      try {
        const result = await api('latex_write', { id: project.id, path: pendingConflict.path, content: body, expected_revision: pendingConflict.current.revision, origin: 'reader' });
        revision = result.revision; dirty = false; pendingConflict = null; conflictBar.hidden = true; setSaveState('已覆盖保存', 'saved');void rememberProject(true);
        say('已用你的版本覆盖，并保留了一份写入前历史。');
        scheduleCompile();
      } catch (error) {
        say(`覆盖失败：${error.message}`, true);
      }
    });

    // 收藏与续写只存导航元数据；源码保存、版本与批注仍走原有项目路径。
    function acceptMemory(value){
      if(!value||disposed)return;
      memoryUnavailable=false;
      projectMemory={favorites:Array.isArray(value.favorites)?value.favorites:[],recent:Array.isArray(value.recent)?value.recent:[],last_project:value.last_project||null};
      memoryLoaded=true;renderProjectChoices();
    }
    async function loadMemory(){
      try{const result=await memoryRequest('latex_memory_get',{});memoryUnavailable=false;acceptMemory(result);}
      catch(error){memoryUnavailable=true;favoriteProject.title='收藏和续写记录暂不可用：'+error.message;}
    }
    function renderProjectChoices(){
      const current=project?.id||projectSelect.value, selected=new Set(), known=new Map(projects.map(item=>[item.id,item]));
      projectSelect.textContent='';
      const appendGroup=(label,items,star=false)=>{
        const group=make('optgroup');group.label=label;
        for(const cached of items){
          if(!cached?.id||selected.has(cached.id))continue;
          const item=known.get(cached.id)||cached;
          if(item.archived)continue;
          selected.add(item.id);
          const recent=projectMemory.recent.find(value=>value.id===item.id);
          const option=make('option','',(star?'★ ':'')+(item.title||item.id)+(recent?.file?' · '+recent.file:'')+(item.exists===false?'（文件夹不可用）':''));
          option.value=item.id;group.append(option);
        }
        if(group.children.length)projectSelect.append(group);
      };
      appendGroup('收藏项目',projectMemory.favorites,true);appendGroup('最近写作',projectMemory.recent);appendGroup('其他项目',projects);
      if(!projectSelect.children.length){const option=make('option','','还没有 LaTeX 项目');option.value='';projectSelect.append(option);}
      if(current&&selected.has(current))projectSelect.value=current;
      const starred=!!project&&projectMemory.favorites.some(item=>item.id===project.id);
      favoriteProject.textContent=starred?'★':'☆';favoriteProject.setAttribute('aria-pressed',String(starred));favoriteProject.setAttribute('aria-label',starred?'取消收藏当前项目':'收藏当前项目');
      favoriteProject.title=(starred?'取消收藏':'收藏当前项目')+(project?' · '+project.title:'');favoriteProject.disabled=!project||favoriteBusy||memoryUnavailable;
      const recent=projectMemory.recent.find(item=>item.id===project?.id);
      projectSelect.title=project?(project.title+(recent?.file?'\n最近文件：'+recent.file:'')+(recent?.saved_at?'\n上次保存：'+new Date(recent.saved_at).toLocaleString():'')):'选择 LaTeX 项目';
    }
    function captureProjectMemory(sourceSaved=false){
      if(restoringMemory||!project||!file||editor.disabled)return null;
      const start=Math.max(0,Number(editor.selectionStart)||0),end=Math.max(start,Number(editor.selectionEnd)||start),before=editor.value.slice(0,start).split('\n');
      return{id:project.id,title:project.title||project.id,root:project.root||'',binding_generation:project.binding_generation||0,path:file,revision:revision||'',selection_start:start,selection_end:end,line:before.length,column:before.at(-1).length,scroll_top:Math.max(0,Math.round(editor.scrollTop||0)),pdf_page:Math.max(1,page),zoom,layout,pane_order:paneOrder,editor_mode:editorMode,source_saved:sourceSaved};
    }
    function rememberProject(sourceSaved=false){
      clearTimeout(memoryTimer);memoryTimer=null;
      const snapshot=captureProjectMemory(sourceSaved);if(!snapshot)return memoryTail;
      const fingerprint=JSON.stringify(snapshot);if(fingerprint===memoryFingerprint)return memoryTail;memoryFingerprint=fingerprint;
      const save=async()=>{
        try{const result=await memoryRequest('latex_memory_save',snapshot);if(!disposed){acceptMemory(result);memoryRetry.hidden=true;}}
        catch(error){if(memoryFingerprint===fingerprint)memoryFingerprint=null;if(!disposed){memoryRetry.hidden=false;memoryRetry.title='续写位置尚未保存：'+error.message;}}
      };
      memoryTail=memoryTail.then(save,save);return memoryTail;
    }
    function scheduleProjectMemory(){
      if(disposed||view.hidden||restoringMemory||!file)return;
      clearTimeout(memoryTimer);memoryTimer=setTimeout(()=>{void rememberProject();},1200);
    }
    function restoreSourcePosition(session,read){
      if(!session||session.path!==read.path)return;
      let start=Number.isSafeInteger(session.selection_start)?session.selection_start:0,end=Number.isSafeInteger(session.selection_end)?session.selection_end:start;
      if(session.revision!==read.revision){
        const lines=read.content.split('\n'),line=Math.max(0,Math.min((session.line||1)-1,lines.length-1));
        start=lines.slice(0,line).reduce((sum,text)=>sum+text.length+1,0)+Math.min(Math.max(0,session.column||0),lines[line].length);end=start;
      }
      if(sourceEditor?.restorePosition)sourceEditor.restorePosition({start,end:Math.max(start,end),scrollTop:Math.max(0,Number(session.scroll_top)||0)});
      else editor.setSelectionRange(Math.min(start,editor.value.length),Math.min(Math.max(start,end),editor.value.length));
      editor.scrollTop=Math.max(0,Number(session.scroll_top)||0);gutter.scrollTop=editor.scrollTop;updateNavigatorActive();
    }
    favoriteProject.addEventListener('click',async()=>{
      if(!project||favoriteBusy)return;
      const owner={id:project.id,title:project.title},favorite=!projectMemory.favorites.some(item=>item.id===owner.id);favoriteBusy=true;renderProjectChoices();
      try{const save=async()=>{acceptMemory(await memoryRequest('latex_favorite_set',{...owner,favorite}));};const request=memoryTail.then(save,save);memoryTail=request.catch(()=>{});await request;say(favorite?'已收藏项目，项目列表会优先显示。':'已取消项目收藏。');}
      catch(error){say('收藏未保存：'+error.message,true);}
      finally{favoriteBusy=false;renderProjectChoices();}
    });
    memoryRetry.addEventListener('click',()=>void rememberProject());

    // ---- projects -----------------------------------------------------------------
    async function refreshProjects(preferred, valid = () => !disposed) {
      const result = await api('latex_project_list', { limit: 200, include_archived: false });
      const listed = (result.projects || []).filter(item => item && !item.archived);
      if (preferred && !listed.some(item => item.id === preferred)) {
        const fetched = await api('latex_project_get', { id: preferred, include_archived: false });
        if (!fetched?.project || fetched.project.id !== preferred || fetched.project.archived) throw new Error('指定的 LaTeX 项目不存在或已归档。');
        listed.push(fetched.project);
      }
      if(!preferred&&projectMemory.last_project&&!listed.some(item=>item.id===projectMemory.last_project)){
        try{const extra=await api('latex_project_get',{id:projectMemory.last_project,include_archived:false});if(extra.project&&!extra.project.archived)listed.push(extra.project);}catch{}
      }
      if (!valid()) return null;
      projects = listed;
      renderProjectChoices();
      compareSelect.textContent = '';
      const none = make('option', '', '选择另一个项目…'); none.value = ''; compareSelect.append(none);
      for (const item of projects) { const option = make('option', '', item.title); option.value = item.id; compareSelect.append(option); }
      compareSelect.disabled = projects.length < 2;
      const wanted = preferred && projects.some(item => item.id === preferred) ? preferred : project?.id;
      if (wanted && projects.some(item => item.id === wanted)) projectSelect.value = wanted;
      return projects;
    }

    async function selectProject(id) {
      if (switching || compiling || gitBusy) { projectSelect.value = project?.id || ''; return; }
      const choice=++projectChoiceRequest,validChoice=()=>choice===projectChoiceRequest&&!disposed;
      if (!await savedBeforeLeaving(true)) { projectSelect.value = project?.id || ''; return; }
      if(!validChoice())return;
      if(id&&!projects.some(item=>item.id===id)){
        try{await refreshProjects(id,validChoice);}catch(error){if(!validChoice())return;projectSelect.value=project?.id||'';say('无法打开项目：'+error.message,true);return;}
      }
      await rememberProject();
      if(!validChoice())return;
      cancelTranslation();
      resetAiState();
      if (!id) { project = null; await renderEmpty(); return; }
      cancelReads();
      chapterScope = null;
      generation += 1;
      const ticket = generation;
      clearRendered();
      formulas?.clear(); formulas?.close();
      project = projects.find(item => item.id === id) || null;
      renderProjectChoices();
      if (!project) { await renderEmpty(); return; }
      resetProjectVersions();
      syncLocationFields();
      resetPdfSource({ kind: 'current' });
      projectSelect.value = project.id;
      errors.textContent = ''; errors.hidden = true; diagnosticsToggle.hidden = true; diagnosticsToggle.setAttribute('aria-expanded', 'false');
      resetBuildChannels({ keepPdf: Boolean(project.pdf_present) });
      reviewer?.reset(); pdfBuild = null; updateSyncHint();
      file = null; revision = null; editor.value = ''; editor.disabled = true; lineNumbers();
      pageCount = 0; pageGeometry = []; pdfVersion = ''; resetMedia();
      tree = null; fileList.textContent = ''; outlineList.textContent = ''; mediaList.textContent = ''; currentFile.textContent = '选择源文件';
      compile.disabled = false; mainSelect.disabled = false;
      if (project.exists === false) {
        restoringMemory=false;
        mainLabel.textContent = tLocal('编译：{path}', { path: project.main_path || tLocal('未设置') });
        mainSelect.textContent = '';
        const option = make('option', '', project.main_path || '未设置'); option.value = project.main_path || ''; mainSelect.append(option);
        compile.disabled = true; mainSelect.disabled = true; lastBuildOk = null; autoPaused = false; updateAutoToggle();
        const hint = '项目文件夹已不可用；打开「项目与设置」，修改当前项目位置和主文件。';
        setPreviewMessage(hint); say(hint, true); notifyContext();
        return;
      }
      setPreviewMessage('读取项目…');
      restoringMemory=true;activeSession=null;
      try{const memory=await memoryRequest('latex_memory_get',{id});if(ticket!==generation||!validChoice())return;
        if(memory.session&&memory.session.root===(project.root||'')&&memory.session.binding_generation===(project.binding_generation||0))activeSession=memory.session;
      }catch{ /* 位置服务失败不阻止读取真实项目。 */ }
      if(ticket!==generation)return;
      try { await loadTree(); }
      catch (error) { if (ticket === generation) { say(`项目导航读取失败：${error.message}`, true); notifyContext(); restoringMemory=false; } return; }
      if (ticket !== generation || !validChoice()) return;
      const main = project.main_path || (tree?.files || []).find(item => item.kind === 'text')?.path;
      if(activeSession?.path){
        const resumed=await openFile(activeSession.path,{resume:activeSession});
        if(ticket!==generation)return;
        if(!resumed&&main)await openFile(main);
      }else if (main) await openFile(main);
      else { file = null; revision = null; editor.value = ''; lineNumbers(); say('这个项目里还没有可编辑的文本源文件。'); }
      if(ticket!==generation||!validChoice())return;
      page = Number.isSafeInteger(activeSession?.pdf_page)?Math.max(1,activeSession.pdf_page):1;
      if(activeSession&&[1,1.25,1.5,2,3,4].includes(activeSession.zoom)){zoom=activeSession.zoom;zoomSelect.value=String(zoom);}
      if(activeSession?.layout)setLayout(activeSession.layout);
      setPaneOrder(activeSession?.pane_order); setEditorMode(activeSession?.editor_mode);
      if (project.pdf_present) await loadLayout(); else setPreviewMessage('还没有 PDF；点「编译」生成。');
      if (ticket !== generation) return;
      restoringMemory=false;void rememberProject();
      void reviewer?.refresh();
      // An existing PDF means idle recompiling can start safely; a folder that has never
      // built needs one manual compile first, so a broken document cannot loop.
      lastBuildOk = project.pdf_present ? true : null;
      autoPaused = false; updateAutoToggle();
      // Whichever surface hosts the collaboration, a project switch re-reads its state.
      if (tab === 'ai') void aiStatus();
      notifyContext();
    }

    async function renderEmpty() {
      resetProjectVersions();
      resetMedia();
      activeSession=null;restoringMemory=false;renderProjectChoices();
      chapterScope = null;
      projectSearch?.reset();
      syncLocationFields();
      file = null; revision = null; editor.value = ''; lineNumbers(); tree = null;
      fileList.textContent = ''; errors.textContent = ''; renderEmptyState();
      outlineList.textContent = ''; mediaList.textContent = ''; mainSelect.textContent = ''; currentFile.textContent = '选择源文件';
      mainLabel.textContent = ''; setSaveState(''); buildInfo.textContent = '';
      errors.hidden = true; diagnosticsToggle.hidden = true; diagnosticsToggle.setAttribute('aria-expanded', 'false');
      resetBuildChannels();
      lastBuildOk = null; autoPaused = false; updateAutoToggle();
      if (!view.hidden) notifyContext();
    }

    /** No project yet: explain the folder model inline and offer both entry points. */
    function renderEmptyState() {
      clearRendered();
      preview.textContent = '';
      pageCount = 0; pageLabel.textContent = '—';
      const card = make('div', 'latex-preview-empty-card');
      card.append(make('p', 'latex-preview-empty', '还没有 LaTeX 项目。'));
      card.append(make('p', 'latex-preview-empty-hint',
        '项目就是一个装着 .tex 和对应 PDF 的文件夹：可以新建一个，也可以登记磁盘上已有的文件夹——文件留在原处，插件只登记、不改动也不删除；文件夹里还没有 .tex 时，可勾选写入最小 main.tex。'));
      const row = make('div', 'latex-preview-empty-actions');
      const createButton = make('button', 'button', '新建项目…'); createButton.type = 'button';
      const registerButton = make('button', 'button subtle', '登记已有文件夹…'); registerButton.type = 'button';
      row.append(createButton, registerButton);
      card.append(row);
      preview.append(card);
      const openMenuTo = target => {
        menu.hidden = false;
        menuButton.setAttribute('aria-expanded', 'true');
        void refreshWorkspace();
        target.focus();
      };
      createButton.addEventListener('click', event => { event.stopPropagation(); openMenuTo(createName); });
      registerButton.addEventListener('click', event => { event.stopPropagation(); openMenuTo(newRoot); });
    }

    function setPreviewMessage(text) {
      projectSearch?.reset('pdf');
      clearRendered();
      preview.textContent = '';
      const note = make('p', 'latex-preview-empty', text);
      preview.append(note); pageCount = 0; pageLabel.textContent = '—';
    }

    function setNav(name) {
      navMode = name;
      for (const [mode, button] of navButtons) button.setAttribute('aria-selected', String(mode === name));
      outlineList.hidden = name !== 'outline'; fileList.hidden = name !== 'files'; mediaList.hidden = name !== 'media';
      navHint.hidden = name !== 'outline';
    }
    function showMediaNavigator() {
      setNavigatorVisible(true);
      setNav('media');
    }
    function updateMediaSelection() {
      for (const button of mediaList.querySelectorAll('button')) {
        const current = button.dataset.media === mediaPath;
        button.classList.toggle('active', current);
        button.setAttribute('aria-current', current ? 'true' : 'false');
      }
    }
    function sourceButton(path, label = path, line = 1, kind = 'file') {
      const button = make('button', 'latex-file-open', label); button.type = 'button'; button.dataset.path = path; button.dataset.line = String(line);
      button.dataset.navKind = kind;
      button.title = `${path}:${line}`;
      button.addEventListener('click', () => void gotoSource(path, line));
      return button;
    }
    function updateNavigatorActive(line) {
      const cursorLine = Number.isSafeInteger(line) ? line : (sourceEditor?.cursorLine?.() || editor.value.slice(0, editor.selectionStart || 0).split('\n').length);
      const outlineButtons = outlineList.querySelectorAll('button[data-path]');
      let currentHeading = null, currentFileButton = null;
      for (const button of outlineButtons) {
        if (button.dataset.path !== file) continue;
        if (button.dataset.navKind === 'file' && !currentFileButton) currentFileButton = button;
        const candidate = Number(button.dataset.line);
        if (button.dataset.navKind === 'heading' && candidate <= cursorLine && (!currentHeading || candidate > Number(currentHeading.dataset.line))) currentHeading = button;
      }
      for (const button of outlineButtons) {
        const active = button === (currentHeading || currentFileButton);
        button.classList.toggle('current-file', Boolean(file) && button.dataset.path === file);
        button.classList.toggle('active', active);
        const current = active ? 'location' : 'false';
        if (button.getAttribute('aria-current') !== current) button.setAttribute('aria-current', current);
      }
      for (const button of fileList.querySelectorAll('button[data-path]')) {
        const active = Boolean(file) && button.dataset.path === file;
        button.classList.toggle('current-file', active); button.classList.toggle('active', active);
        const current = active ? 'location' : 'false';
        if (button.getAttribute('aria-current') !== current) button.setAttribute('aria-current', current);
      }
    }
    function directoryTree(container, items, media = false) {
      container.textContent = '';
      const folders = new Map([['', container]]);
      for (const item of items) {
        const parts = item.path.split('/'); let parent = container, prefix = '';
        for (const part of parts.slice(0, -1)) {
          prefix += `${part}/`;
          if (!folders.has(prefix)) {
            const details = make('details', 'latex-directory'); details.open = true;
            details.append(make('summary', '', part)); parent.append(details); folders.set(prefix, details);
          }
          parent = folders.get(prefix);
        }
        const row = make('li', 'latex-file');
        if (media) {
          const button = make('button', 'latex-file-open', parts.at(-1)); button.type = 'button'; button.dataset.media = item.path;
          button.title = `${item.path} · ${item.bytes} 字节`;
          button.addEventListener('click', () => void openMedia(item.path)); row.append(button);
        } else row.append(sourceButton(item.path, `${item.main ? '★ ' : ''}${parts.at(-1)}`));
        parent.append(row);
      }
      if (!items.length) container.append(make('p', 'latex-nav-hint', media ? '暂无媒体文件' : '暂无源文件'));
    }
    async function loadOutline() {
      if (!project) return;
      const id = project.id, ticket = ++navRequest;
      navAbort?.abort(); navAbort = new AbortController();
      try {
        const result = await api('latex_outline', { id }, { signal: navAbort.signal });
        if (ticket !== navRequest || id !== project?.id || disposed) return;
        const hasHeading = (result.events || []).some(item => item.kind === 'heading');
        let boldItems = [];
        if (!hasHeading && project.main_path) {
          try {
            const read = await api('latex_read', { id, path: project.main_path });
            if (ticket !== navRequest || id !== project?.id || disposed) return;
            boldItems = extractBoldHeadingLines(read?.content || '').map(item => ({ ...item, path: project.main_path }));
          } catch {
            if (ticket !== navRequest || id !== project?.id || disposed) return;
          }
        }
        const chapterPaths = new Set();
        outlineList.textContent = '';
        if (!hasHeading) {
          const note = make('p', 'latex-nav-hint latex-outline-fallback-note');
          note.textContent = boldItems.length
            ? '正文未使用 \\section 标题；以下为加粗标题行的辅助定位（点击跳行，不改源文件）：'
            : '正文未使用 \\section 标题命令，暂无标准章节树；可用「文件」页签或下方文件入口打开。';
          outlineList.append(note);
          for (const item of boldItems) {
            const row = make('div', 'latex-outline-heading');
            row.append(sourceButton(item.path, item.title, item.line, 'heading'));
            outlineList.append(row);
          }
        }
        for (const item of result.events || []) {
          if (['file', 'heading'].includes(item.kind) && /\.tex$/i.test(item.path)) chapterPaths.add(item.path);
          const row = make('div', `latex-outline-${item.kind}`);
          const label = item.kind === 'file' ? `${item.repeated ? '↳ ' : ''}${item.title}` : item.title;
          const button = sourceButton(item.path, label, item.line, item.kind);
          if (item.kind === 'warning') button.title += item.target ? ` · ${item.target}` : '';
          if (item.kind === 'heading') button.style.paddingLeft = `${8 + Math.max(0, item.level - 2) * 12}px`;
          row.append(button); outlineList.append(row);
        }
        if (result.unreferenced?.length) {
          const group = make('details', 'latex-directory'); group.append(make('summary', '', '其他文本文件'));
          for (const path of result.unreferenced) group.append(sourceButton(path));
          outlineList.append(group);
        }
        const paths = [...chapterPaths];
        const previousPaths = chapterScope?.paths;
        const truncated = Boolean(result.truncated);
        if (previousPaths && (truncated !== chapterScope.truncated || paths.length !== previousPaths.length
            || paths.some((path, index) => path !== previousPaths[index]))) {
          projectSearch?.reset('source');
        }
        chapterScope = { paths, truncated };
        const candidates = [...new Set([project.main_path, ...(result.entries || [])].filter(Boolean))];
        mainSelect.textContent = '';
        for (const path of candidates) { const option = make('option', '', path); option.value = path; mainSelect.append(option); }
        mainSelect.value = project.main_path;
        navHint.textContent = result.truncated || result.tree_truncated || !result.entry_scan_complete ? tLocal('导航达到读取预算，结果可能不完整；可用文件树打开。')
          : !hasHeading ? (boldItems.length ? tLocal('加粗标题辅助导航（非 \\section 书签）；宏与条件不展开。') : tLocal('未使用 \\section 命令，暂无标准章节树。')) : tLocal('按已保存源码顺序；宏与条件不展开。');
        updateNavigatorActive();
      } catch (error) {
        if (ticket !== navRequest || error.name === 'AbortError') return;
        chapterScope = null;
        projectSearch?.reset('source');
        outlineList.textContent = `章节读取失败：${error.message}。可用「文件」导航，或点 ↻ 重试。`;
      }
    }
    function scheduleOutline() { clearTimeout(outlineTimer); outlineTimer = setTimeout(() => void loadOutline(), 1200); }
    async function loadTree() {
      const id = project.id, ticket = generation;
      const result = await api('latex_tree', { id });
      if (id !== project?.id || ticket !== generation) return;
      tree = result;
      directoryTree(fileList, (tree.files || []).filter(item => item.kind === 'text'));
      directoryTree(mediaList, (tree.files || []).filter(item => item.kind === 'asset' || item.kind === 'other'), true);
      updateMediaSelection();
      mainLabel.textContent = `编译：${project.main_path || '未设置'}`;
      mainLabel.title = `编译主文件：${project.main_path || '未设置'}`;
      mainSelect.textContent = '';
      const option = make('option', '', project.main_path || '未设置'); option.value = project.main_path || ''; mainSelect.append(option);
      await loadOutline();
    }
    navRefresh.addEventListener('click', () => { if (project) void loadTree().catch(error => say(`导航读取失败：${error.message}`, true)); });
    mainSelect.addEventListener('change', async () => {
      const path = mainSelect.value;
      const intent = ++entryRequest, id = project?.id;
      if (!project || path === project.main_path || switching || compiling) { mainSelect.value = project?.main_path || ''; return; }
      if (!await savedBeforeLeaving(true)) { mainSelect.value = project.main_path; return; }
      if (intent !== entryRequest || id !== project?.id) return;
      switching = true; mainSelect.disabled = true; compile.disabled = true;
      cancelAiRun({ quiet: true });
      cancelReads(); generation += 1; clearRendered();
      try {
        const result = await api('latex_project_update', { id: project.id, main_path: path });
        project = result.project; projects = projects.map(item => item.id === project.id ? project : item);
        chapterScope = null; outlineList.textContent = '';
        resetAiState();
        syncLocationFields();
        resetPdfSource({ kind: 'current' });
        errors.textContent = ''; diagnosticsToggle.hidden = true; setDiagnosticsOpen(false);
        resetBuildChannels({ keepPdf: Boolean(project.pdf_present) });
        reviewer?.reset(); pdfBuild = null; updateSyncHint();
        file = null; revision = null; editor.value = ''; editor.disabled = true;
        page = 1; pageGeometry = []; setPreviewMessage('读取主入口…');
        await loadTree(); await openFile(path, { duringSwitch: true });
        if (project.pdf_present) await loadLayout(); else setPreviewMessage('这个主入口还没有 PDF；点「编译」生成。');
        say(`已切换主入口 ${path}`);
        void reviewer?.refresh();
        if (tab === 'ai') void aiStatus();
      } catch (error) { mainSelect.value = project.main_path; say(`切换入口失败：${error.message}`, true); }
      finally { switching = false; mainSelect.disabled = false; compile.disabled = false; }
    });

    async function openFile(path, options = {}) {
      const isCurrent = options.isCurrent || (() => true);
      if (!isCurrent() || (switching && !options.duringSwitch)) return false;
      if (path === file && !options.force && !editor.disabled) return true;
      if (!project || !await savedBeforeLeaving() || !isCurrent()) return false;
      const owner=project.id,ownerGeneration=generation;
      await rememberProject();
      if(!isCurrent()||disposed||owner!==project?.id||ownerGeneration!==generation)return false;
      const id = project.id, ticket = ++fileRequest, epoch = generation;
      fileAbort?.abort(); fileAbort = new AbortController(); editor.disabled = true;
      let read;
      try { read = await api('latex_read', { id, path }, { signal: fileAbort.signal }); }
      catch (error) {
        if (ticket === fileRequest && error.name !== 'AbortError') say(`文件读取失败：${error.message}`, true);
        return false;
      } finally { if (ticket === fileRequest) editor.disabled = !file; }
      if (ticket !== fileRequest || epoch !== generation || id !== project?.id || disposed || !isCurrent()) return false;
      if (file && file !== read.path) closeDiagnosticPeek();
      cancelTranslation(); file = read.path; revision = read.revision; dirty = false;
      editor.disabled = false; currentFile.textContent = file;
      editor.value = read.content; lineNumbers(); editor.scrollTop = 0; gutter.scrollTop = 0;
      const magicEngine = logParser()?.parseMagicProgram(editor.value);
      engineSelect.title = magicEngine && file === project?.main_path ? `编译引擎（源码魔术注释建议 ${magicEngine}）` : '选择 LaTeX 编译引擎';
      setEditorMode(editorMode);
      restoreSourcePosition(options.resume,read);
      patchSourceSearch();
      paintSourceNotes();
      scheduleSpelling();
      pendingConflict = null; conflictBar.hidden = true;
      setSaveState('已载入', 'saved');scheduleProjectMemory();
      updateNavigatorActive();
      say(`${file} · ${read.bytes} 字节 · ${read.lines} 行 · 修订 ${read.revision.slice(0, 8)}`);
      return true;
    }

    async function loadLayout() {
      const id = project?.id, ticket = generation, source = pdfSource, sourceEpoch = pdfSourceEpoch;
      try {
        const layout = source.kind === 'version'
          ? await api('latex_version_pdf_pages', { version_id: source.versionId, ...(source.reviewPdfVersion ? { review_pdf_version: source.reviewPdfVersion } : {}) })
          : await api('latex_pdf_pages', { id });
        if (ticket !== generation || id !== project?.id || sourceEpoch !== pdfSourceEpoch || disposed) return false;
        const version = layout.version || buildInfo.dataset.build || '';
        if (version !== pdfVersion) projectSearch?.reset('pdf');
        pdfVersion = version;
        pdfBuild = source.kind === 'current' ? (layout.build || null) : null; updateSyncHint();
        pageCount = layout.page_count; pageGeometry = layout.pages || []; page = Math.min(Math.max(1, page), Math.max(1, pageCount));
        await renderPage(page);
        return ticket === generation && id === project?.id && sourceEpoch === pdfSourceEpoch && !disposed;
      } catch (error) {
        if (ticket !== generation || sourceEpoch !== pdfSourceEpoch) return;
        setPreviewMessage(`无法预览：${error.message}`);
        return false;
      }
    }

    const rasterBatchQueue = [], rasterBatchesInFlight = new Set(), pdfRasterTasks = new Map();
    let rasterBatchFlushScheduled = false;
    const MAX_RASTER_BATCHES_IN_FLIGHT = 1, RASTER_BATCH_SIZE = 4;

    function storeRenderedBlob(key, image) {
      if (!key || !image) return image;
      const existing = rendered.get(key);
      if (existing) {
        if (image.url && image.url !== existing.url) URL.revokeObjectURL(image.url);
        rendered.delete(key); rendered.set(key, existing); return existing;
      }
      rendered.set(key, image);
      const mountedKeys = new Set([...pdfStages.values()].map(item => item.dataset.renderKey));
      while (rendered.size > RENDERED_BLOB_CACHE_PAGES) {
        const victim = [...rendered.keys()].find(candidate => !mountedKeys.has(candidate)) ?? [...rendered.keys()].find(candidate => candidate !== key);
        if (victim === undefined) break;
        const oldImage = rendered.get(victim);
        rendered.delete(victim);
        if (oldImage?.url) URL.revokeObjectURL(oldImage.url);
      }
      return image;
    }

    function abortError() { return Object.assign(new Error('请求已取消'), { name: 'AbortError' }); }
    function isBusyError(error) {
      const msg = String(error?.message || error || '');
      return error?.status === 429 || error?.code === 'WORKER_QUEUE_FULL' || /已有请求正在处理|文献处理队列已满|Too Many Requests/.test(msg);
    }
    async function apiRenderWithRetry(fn, signal, isStillNeeded, retryBusy = true) {
      const delays = retryBusy ? [300, 700, 1400, 2400] : [];
      for (let attempt = 0; ; attempt++) {
        if (signal?.aborted || (isStillNeeded && !isStillNeeded())) throw abortError();
        try { return await fn(); }
        catch (error) {
          if (!isBusyError(error) || attempt >= delays.length || signal?.aborted || (isStillNeeded && !isStillNeeded())) throw error;
          await new Promise(resolve => setTimeout(resolve, delays[attempt] + Math.floor(Math.random() * 200)));
          if (signal?.aborted || (isStillNeeded && !isStillNeeded())) throw abortError();
        }
      }
    }

    function requestCoalescedRaster(spec) {
      return new Promise((resolve, reject) => {
        rasterBatchQueue.push({ ...spec, resolve, reject, sourceKey: spec.source.kind === 'version' ? `version:${spec.source.versionId}:${spec.source.reviewPdfVersion || ''}` : 'current' });
        if (!rasterBatchFlushScheduled) { rasterBatchFlushScheduled = true; Promise.resolve().then(flushRasterBatches); }
      });
    }

    function flushRasterBatches() {
      rasterBatchFlushScheduled = false;
      while (rasterBatchesInFlight.size < MAX_RASTER_BATCHES_IN_FLIGHT && rasterBatchQueue.length) {
        const head = rasterBatchQueue[0], group = [], rest = [];
        for (const job of rasterBatchQueue) {
          const same = job.id === head.id && job.sourceKey === head.sourceKey && job.scale === head.scale && job.sourceEpoch === head.sourceEpoch;
          if (same && group.length < RASTER_BATCH_SIZE) group.push(job); else rest.push(job);
        }
        rasterBatchQueue.length = 0; rasterBatchQueue.push(...rest);
        const active = group.filter(job => job.valid() && !rendered.has(job.cacheKey));
        for (const job of group) if (!active.includes(job)) job.resolve(null);
        if (!active.length) continue;
        const record = { controller: new AbortController(), jobs: active };
        rasterBatchesInFlight.add(record);
        void runRasterBatch(record).finally(() => {
          rasterBatchesInFlight.delete(record);
          if (rasterBatchQueue.length) Promise.resolve().then(flushRasterBatches);
        });
      }
    }

    async function runRasterBatch(record) {
      const signal = record.controller.signal, results = new Map(), errors = new Map();
      try {
        const liveJobs = () => record.jobs.filter(job => job.valid() && !rendered.has(job.cacheKey));
        const first = record.jobs[0];
        if (first.source.kind === 'version') {
          for (const job of record.jobs) {
            if (signal.aborted) throw abortError();
            if (!job.valid() || rendered.has(job.cacheKey)) continue;
            const item = await apiRenderWithRetry(() => api('latex_version_pdf_page', { version_id: job.source.versionId, ...(job.source.reviewPdfVersion ? { review_pdf_version: job.source.reviewPdfVersion } : {}), page: job.number, scale: job.scale }, { signal }), signal, job.valid, false);
            results.set(job.number, item);
          }
        } else {
          let remaining = liveJobs().map(job => job.number), guard = 0;
          while (remaining.length && guard++ < 12) {
            if (signal.aborted) throw abortError();
            const freshNumbers = new Set(liveJobs().map(job => job.number));
            remaining = remaining.filter(n => freshNumbers.has(n) || !results.has(n));
            const stillWanted = remaining.filter(n => freshNumbers.has(n));
            if (!stillWanted.length) break;
            const requestPages = stillWanted.slice(0, RASTER_BATCH_SIZE);
            const result = await apiRenderWithRetry(() => api('latex_pdf_page_batch', { id: first.id, pages: requestPages, scale: first.scale }, { signal }), signal, () => liveJobs().length > 0, false);
            const rawItems = Array.isArray(result?.items) ? result.items : [];
            for (let index = 0; index < rawItems.length; index++) {
              const item = rawItems[index];
              if (!item || typeof item !== 'object') continue;
              const pageNum = Number.isInteger(item.page) ? item.page : requestPages[index];
              if (!Number.isInteger(pageNum)) continue;
              results.set(pageNum, item.page === pageNum ? item : { ...item, page: pageNum });
              if (item.error) errors.set(pageNum, String(item.error));
            }
            const next = Array.isArray(result?.next_pages) ? result.next_pages : [];
            remaining = next.filter(n => freshNumbers.has(n) && !results.has(n));
          }
        }
        for (const job of record.jobs) {
          if (results.has(job.number) && !errors.has(job.number)) job.resolve(results.get(job.number));
          else if (errors.has(job.number)) job.reject(new Error(errors.get(job.number)));
          else job.resolve(null);
        }
      } catch (error) {
        for (const job of record.jobs) job.reject(error);
      }
    }

    function cancelPdfLoads() {
      for (const [stage, job] of pdfLoads) {
        if (pdfStages.get(Number(stage.dataset.page)) === stage) continue;
        job.controller.abort(); pdfLoads.delete(stage);
      }
      for (const record of rasterBatchesInFlight) if (record.jobs.every(job => !job.valid())) record.controller.abort();
    }
    function clearRendered() {
      clearPdfSelection();
      for (const task of pdfRasterTasks.values()) task.controller.abort();
      pdfRasterTasks.clear();
      for (const job of rasterBatchQueue.splice(0)) job.resolve(null);
      for (const record of rasterBatchesInFlight) record.controller.abort();
      pdfStages.clear(); cancelPdfLoads(); pdfWindowKey = '';
      pdfPriority.clear();
      pdfScrollTop = 0; pdfScrollDirection = 1; pdfRenderedWidth = 0;
      preview.setAttribute('aria-busy', 'false');
      for (const item of rendered.values()) URL.revokeObjectURL(item.url);
      rendered.clear();
    }
    function resetPdfSource(source) {
      projectSearch?.reset('pdf');
      pdfSource = source; pdfSourceEpoch += 1; pdfSourceIntent += 1; clearRendered();
      pdfVersion = ''; pdfBuild = null; page = 1; pageCount = 0; pageGeometry = []; pdfTool = 'select';
      preview.dataset.tool = pdfTool;
      for (const button of pdfTools.querySelectorAll('button')) {
        button.disabled = source.kind === 'version' && button.id !== 'latex-tool-select';
        button.setAttribute('aria-pressed', String(button.id === 'latex-tool-select'));
      }
      toPdf.disabled = source.kind === 'version'; updateSyncHint();
    }
    async function showVersion(versionId, reviewPdfVersion = null) {
      const intent = ++pdfSourceIntent;
      if (!project || !versionId || switching || compiling || !await savedBeforeLeaving(true) || intent !== pdfSourceIntent) return false;
      const id = project.id, ticket = generation;
      try {
        const result = await api('latex_version_get', { version_id: versionId });
        if (ticket !== generation || id !== project?.id || intent !== pdfSourceIntent) return false;
        if (result.version?.project_id !== id) throw new Error('这个版本不属于当前 LaTeX 项目。');
        resetPdfSource({ kind: 'version', versionId, reviewPdfVersion });
        const sourceEpoch = pdfSourceEpoch;
        setPreviewMessage('读取历史版本…'); if (layout === 'source') setLayout('split'); setTab('pdf');
        await loadLayout();
        if (ticket !== generation || sourceEpoch !== pdfSourceEpoch || !pageCount) return false;
        say(`正在只读预览历史版本 ${versionId}。`); return true;
      } catch (error) { if (intent === pdfSourceIntent) say(`无法打开历史版本：${error.message}`, true); return false; }
    }
    async function showCurrentPdf() {
      const intent = ++pdfSourceIntent;
      if (!project || switching || compiling || !await savedBeforeLeaving(true) || intent !== pdfSourceIntent) return false;
      const id = project.id, ticket = generation;
      resetPdfSource({ kind: 'current' });
      const sourceEpoch = pdfSourceEpoch;
      setPreviewMessage('读取当前编译稿…'); if (layout === 'source') setLayout('split'); setTab('pdf');
      if (project.pdf_present || lastBuildOk) await loadLayout(); else { setPreviewMessage('还没有 PDF；点「编译」生成。'); return false; }
      return ticket === generation && id === project?.id && sourceEpoch === pdfSourceEpoch && pageCount > 0;
    }
    function imageUrl(result) {
      const bytes = Uint8Array.from(atob(result.image), char => char.charCodeAt(0));
      return { url: URL.createObjectURL(new Blob([bytes], { type: 'image/png' })), bytes: bytes.length + result.pixel_width * result.pixel_height * 4, width: result.pixel_width, height: result.pixel_height, words: result.words || [], annotations: result.annotations || [] };
    }
    function previewWidth(element, factor = 1) {
      const width = element.clientWidth || right.clientWidth || 600;
      return Math.max(80, width - PDF_PREVIEW_PADDING * 2) * factor;
    }
    function density(width, geometry) {
      // Round upwards into small buckets: repeated splitter movements reuse pages
      // without ever requesting fewer pixels than the display needs.
      return Math.ceil(width * (window.devicePixelRatio || 1) / geometry.width * 8) / 8;
    }
    const pdfRow = number => Math.ceil(number / pdfPagesPerRow);
    const firstPdfPage = row => (row - 1) * pdfPagesPerRow + 1;
    const pdfGutter = () => (pdfPagesPerRow - 1) * PDF_PAGE_GAP;
    const pdfWidth = () => Math.max(80, (previewWidth(preview) - pdfGutter()) / pdfPagesPerRow) * zoom;
    const pdfHeight = (width, number) => width * pageGeometry[number - 1].height / pageGeometry[number - 1].width;
    function pdfPageLabel() {
      const first = firstPdfPage(pdfRow(page));
      const last = Math.min(pageCount, first + pdfPagesPerRow - 1);
      return `第 ${first === last ? first : `${first}–${last}`} / ${pageCount} 页`;
    }
    function pdfRows(width) {
      let top = 0;
      const rows = [];
      for (let number = 1; number <= pageGeometry.length; number += pdfPagesPerRow) {
        const last = Math.min(number + pdfPagesPerRow - 1, pageGeometry.length);
        const height = Math.max(pdfHeight(width, number), pdfHeight(width, last));
        rows.push({ top, height }); top += height + PDF_PAGE_GAP;
      }
      return rows;
    }
    function pdfRowAt(rows, point) {
      let low = 0, high = rows.length - 1;
      while (low < high) { const mid = Math.floor((low + high + 1) / 2); if (rows[mid].top <= point) low = mid; else high = mid - 1; }
      return low + 1;
    }
    function pdfNearby(rows, wanted, scrollTop) {
      const capRows = pdfPagesPerRow === 1 ? MAX_WINDOW_ROWS_SINGLE : MAX_WINDOW_ROWS_SPREAD;
      const top = scrollTop - PDF_PREVIEW_PADDING;
      const first = pdfRowAt(rows, top), firstMetric = rows[first - 1];
      const visibleStart = firstMetric.top + firstMetric.height <= top && first < rows.length ? first + 1 : first;
      const bottom = top + Math.max(1, preview.clientHeight);
      const last = Math.min(rows.length, pdfRowAt(rows, bottom - .01));
      // The incoming page becomes urgent as soon as the gap reaches the viewport.
      const gapNeighbor = Math.min(rows.length, pdfRowAt(rows, bottom + PDF_PAGE_GAP));
      const priorityStart = pdfScrollDirection < 0 ? Math.min(first, wanted) : Math.min(visibleStart, wanted);
      // Every row visible in a tall portrait viewport must be inside the mounted window,
      // never clipped by a fixed 3-row window; add prefetch margin around required rows.
      const reqFirst = Math.max(1, Math.min(wanted, priorityStart, visibleStart));
      const reqLast = Math.min(rows.length, Math.max(wanted, last, gapNeighbor));
      const len = Math.max(1, reqLast - reqFirst + 1);
      const maxRows = Math.min(rows.length, Math.max(len, Math.min(capRows, len + 2), 4));
      const slack = Math.max(0, maxRows - len);
      const before = pdfScrollDirection < 0 ? Math.min(2, slack) : Math.min(1, slack);
      const start = Math.max(1, Math.min(reqFirst - before, rows.length - maxRows + 1));
      const end = Math.min(rows.length, start + maxRows - 1);
      const startPage = firstPdfPage(start), endPage = Math.min(firstPdfPage(end + 1) - 1, pageCount);
      const pages = Array.from({ length: endPage - startPage + 1 }, (_, index) => startPage + index);
      const priority = new Set(pages.filter(number => {
        const row = pdfRow(number);
        return row === wanted || (row >= priorityStart && row <= gapNeighbor) || (row >= visibleStart && row <= last);
      }));
      return { pages, priority, start, end };
    }
    async function renderPage(number, { scroll = true, retry = false } = {}) {
      if (!project || !pageCount) return;
      page = Math.min(Math.max(1, number), pageCount);
      scheduleProjectMemory();
      const wanted = page, id = project.id, epoch = generation, source = pdfSource, sourceEpoch = pdfSourceEpoch;
      const geometry = pageGeometry[wanted - 1];
      if (!geometry) return;
      const width = pdfWidth(), row = pdfRow(wanted);
      const rows = pdfRows(width), metric = rows[row - 1];
      let targetScroll = scroll ? metric.top : preview.scrollTop || 0;
      if (!scroll && pdfRenderedWidth && pdfRenderedWidth !== width) {
        const oldRow = pdfRows(pdfRenderedWidth)[row - 1];
        targetScroll = Math.max(0, metric.top + (targetScroll - oldRow.top) * width / pdfRenderedWidth);
      }
      const delta = targetScroll - pdfScrollTop;
      if (delta) pdfScrollDirection = Math.sign(delta);
      pageLabel.textContent = pdfPageLabel();
      updateSyncHint();
      pagePrev.disabled = row === 1; pageNext.disabled = row === rows.length;
      const { pages: nearby, priority, start, end } = pdfNearby(rows, row, targetScroll);
      pdfPriority = priority;
      const sourceKey = source.kind === 'version' ? `version:${source.versionId}:${source.reviewPdfVersion || ''}` : 'current';
      const keys = new Map(nearby.map(value => [value, `${id}:${sourceKey}:${value}:${pdfVersion}:${density(width, pageGeometry[value - 1])}`]));
      const windowKey = `${pdfPagesPerRow}:${width}:${[...keys.values()].join('|')}`;
      const changed = windowKey !== pdfWindowKey;
      if (changed) {
        clearPdfSelection();
        pdfWindowKey = windowKey;
        // Keep recently rendered compressed PNG Blob URLs in a bounded LRU cache instead of
        // revoking pages the moment they leave the current window (scrolling back = 0 fetches).
        const existing = pdfStages; pdfStages = new Map();
        preview.textContent = '';
        const before = make('div', 'latex-page-spacer'); before.style.height = `${rows[start - 1].top}px`; before.style.flex = '0 0 auto'; before.setAttribute('aria-hidden', 'true');
        const after = make('div', 'latex-page-spacer');
        const last = rows[rows.length - 1];
        const final = rows[end - 1];
        after.style.height = `${Math.max(0, last.top + last.height - final.top - final.height)}px`; after.style.flex = '0 0 auto'; after.setAttribute('aria-hidden', 'true');
        preview.append(before);
        let strip;
        for (const number of nearby) {
          const row = pdfRow(number);
          if (number === firstPdfPage(row)) {
            strip = make('div', 'latex-page-row');
            strip.style.width = `${width * pdfPagesPerRow + pdfGutter()}px`;
            if (row !== end) strip.style.marginBottom = `${PDF_PAGE_GAP}px`;
            preview.append(strip);
          }
          const old = existing.get(number);
          const stage = old?.dataset.renderKey === keys.get(number) && old.style.width === `${width}px` ? old : make('div', 'latex-page-stage');
          stage.style.width = `${width}px`; stage.style.height = `${pdfHeight(width, number)}px`;
          stage.dataset.page = String(number); stage.dataset.renderKey = keys.get(number); pdfStages.set(number, stage); strip.append(stage);
          patchPdfSearch(stage);
        }
        preview.append(after);
        cancelPdfLoads();
      }
      if (scroll || changed) preview.scrollTop = targetScroll;
      if (scroll && pdfPagesPerRow === 2) preview.scrollLeft = (wanted - firstPdfPage(row)) * (width + PDF_PAGE_GAP);
      pdfRenderedWidth = width;
      pdfScrollTop = preview.scrollTop || 0;
      const stages = pdfStages;
      const directRaster = (number, pageScale, source, signal) => source.kind === 'version'
        ? api('latex_version_pdf_page', { version_id: source.versionId, ...(source.reviewPdfVersion ? { review_pdf_version: source.reviewPdfVersion } : {}), page: number, scale: pageScale }, { signal })
        : api('latex_pdf_page', { id, page: number, scale: pageScale }, { signal });
      const load = async (number, stage, forceDirect = false, explicit = false) => {
        const key = keys.get(number), pageInfo = pageGeometry[number - 1], pageScale = density(width, pageInfo);
        const valid = () => pdfStages.get(number) === stage && epoch === generation && sourceEpoch === pdfSourceEpoch && !disposed;
        try {
          stage.dataset.renderState = 'loading';
          let image = rendered.get(key);
          if (image) { rendered.delete(key); rendered.set(key, image); }
          if (!image) {
            const direct = forceDirect || number === wanted || source.kind === 'version';
            let existing = pdfRasterTasks.get(key) || null;
            if (existing && !existing.direct && explicit && direct) { existing.superseded = true; existing = null; }
            if (!existing) {
              const controller = new AbortController();
              const created = { controller, direct, superseded: false, promise: null };
              const stillAlive = () => sourceEpoch === pdfSourceEpoch && !disposed && !controller.signal.aborted;
              const batchJobValid = () => stillAlive() && !created.superseded;
              const promise = (async () => {
                let result = null;
                if (direct) {
                  result = await apiRenderWithRetry(() => directRaster(number, pageScale, source, controller.signal), controller.signal, stillAlive);
                } else {
                  try {
                    result = await requestCoalescedRaster({ id, number, scale: pageScale, cacheKey: key, source, sourceEpoch, valid: batchJobValid });
                  } catch (batchError) {
                    if (!batchJobValid() || batchError?.name === 'AbortError' || isBusyError(batchError)) return null;
                  }
                  if (!result && batchJobValid()) {
                    try {
                      result = await apiRenderWithRetry(() => directRaster(number, pageScale, source, controller.signal), controller.signal, stillAlive, false);
                    } catch (fallbackError) {
                      if (isBusyError(fallbackError) || fallbackError?.name === 'AbortError') return null;
                      throw fallbackError;
                    }
                  }
                }
                if (!result || !stillAlive()) return rendered.get(key) || null;
                return storeRenderedBlob(key, imageUrl(result));
              })();
              created.promise = promise;
              existing = created;
              pdfRasterTasks.set(key, existing);
              const cleanup = () => { if (pdfRasterTasks.get(key) === existing) pdfRasterTasks.delete(key); };
              void promise.then(cleanup, cleanup);
            }
            image = await existing.promise;
            if (!image) image = rendered.get(key);
            if (!image) {
              if (valid() && stage.dataset.renderState === 'loading') stage.dataset.renderState = 'idle';
              return;
            }
          }
          if (!valid() || (stage.dataset.renderState === 'ready' && stage.querySelector('img'))) return;
          if (!pdfPriority.has(number)) {
            const mountedBytes = [...pdfStages.values()].reduce((sum, item) =>
              sum + (item.dataset.renderState === 'ready' ? rendered.get(item.dataset.renderKey)?.bytes || 0 : 0), 0);
            // Retain the compressed raster in the bounded window. A visible
            // seam can promote it without another request or blanking its neighbor.
            if (mountedBytes + image.bytes > MAX_PREFETCH_DISPLAY_BYTES) {
              stage.dataset.renderState = 'prefetched';
              return;
            }
          }
          const img = document.createElement('img'); img.className = 'latex-page'; img.alt = `第 ${number} 页`; img.src = image.url;
          img.dataset.scale = String(pageScale); img.dataset.page = String(number);
          img.title = '双击跳转到对应的源码位置（SyncTeX）';
          stage.append(img); stage.rasterAnnotationIds = new Set(image.annotations.map(annotation => annotation.id));
          patchPdfPageAnnotations(stage, reviewer?.annotations?.() || []);
          installReviewLayer(stage, img, image.words, pageInfo, number, width);
          stage.dataset.renderState = 'ready'; stage.rasterSize = `${image.width} × ${image.height}`;
          stage.addEventListener('dblclick', event => {
            if (pdfTool !== 'select' || event.target === selectionHighlight) return;
            clearPdfSelection(); void jumpToSource(event, img);
          });
        } catch (error) {
          if (!valid() || error.name === 'AbortError') return;
          stage.dataset.renderState = 'failed';
          stage.append(make('p', 'latex-preview-empty', `预览失败：${error.message}`));
          const retryButton = make('button', 'button subtle', '重试此页'); retryButton.type = 'button'; retryButton.addEventListener('click', () => void renderPage(number, { scroll: false, retry: true })); stage.append(retryButton);
        } finally {
          if (valid() && number === page) updatePdfRenderState(stage);
        }
      };
      function ensureLoad(number, allowRetry, explicit = false) {
        const stage = stages.get(number);
        if (!stage || pdfStages.get(number) !== stage) return;
        const wantsDirect = number === wanted || source.kind === 'version';
        if (stage.loadPromise && (stage.loadDirect || !wantsDirect || !explicit)) return stage.loadPromise;
        if (stage.dataset.renderState === 'ready') return stage.loadPromise;
        if (stage.dataset.renderState === 'failed') {
          if (!allowRetry) return;
          stage.textContent = ''; stage.searchMarks = null; stage.savedMarks = null;
          patchPdfSearch(stage);
        }
        stage.loadDirect = wantsDirect;
        const tracked = load(number, stage, wantsDirect, explicit).finally(() => { if (stage.loadPromise === tracked) stage.loadPromise = null; });
        stage.loadPromise = tracked;
        return tracked;
      }
      const currentLoad = ensureLoad(wanted, scroll || retry, scroll || retry);
      for (const number of priority) if (number !== wanted) void ensureLoad(number);
      if (changed) {
        const after = nearby.filter(number => number > wanted), before = nearby.filter(number => number < wanted).reverse();
        const prefetch = pdfScrollDirection < 0 ? [...before, ...after] : [...after, ...before];
        for (const number of prefetch) if (!priority.has(number)) void ensureLoad(number);
      }
      updatePdfRenderState(stages.get(wanted));
      await currentLoad;
    }

    function updatePdfRenderState(stage) {
      const state = stage.dataset.renderState;
      renderState.textContent = state === 'ready' ? stage.rasterSize : state === 'failed' ? '加载失败' : '高清页加载中…';
      preview.setAttribute('aria-busy', String(state === 'loading'));
    }

    function patchPdfPageAnnotations(stage, notes) {
      if (pdfSource.kind !== 'current') return;
      const number = Number(stage.dataset.page), geometry = pageGeometry[number - 1];
      if (!geometry) return;
      let overlay = stage.savedMarks;
      if (!overlay) {
        overlay = make('div', 'latex-saved-marks'); overlay.setAttribute('aria-hidden', 'true');
        Object.assign(overlay.style, { position: 'absolute', inset: '0', pointerEvents: 'none' });
        stage.savedMarks = overlay; stage.append(overlay);
      }
      overlay.textContent = '';
      for (const note of notes) {
        const relocated = note.relocation?.status === 'matched' && note.relocation.anchor?.kind === 'pdf';
        const targets = relocated && Array.isArray(note.relocation.anchors) ? note.relocation.anchors : [relocated ? note.relocation.anchor : note.anchor];
        const anchor = targets.find(value => value?.kind === 'pdf' && value.page === number && value.pdf_version === pdfBuild?.pdf_version);
        if (anchor?.kind !== 'pdf' || anchor.page !== number || anchor.pdf_version !== pdfBuild?.pdf_version || (!relocated && note.stale) || stage.rasterAnnotationIds?.has(note.id.split(':').at(-1))) continue;
        for (const rect of anchor.rects || []) {
          const [x0, y0, x1, y1] = rect;
          const mark = make('span', `latex-saved-mark latex-saved-${note.type}`); mark.dataset.note = note.id;
          Object.assign(mark.style, { position: 'absolute', left: `${x0 / geometry.width * 100}%`, top: `${y0 / geometry.height * 100}%`, width: `${(x1 - x0) / geometry.width * 100}%`, height: `${(y1 - y0) / geometry.height * 100}%`, boxSizing: 'border-box' });
          if (note.type === 'highlight') mark.style.background = 'rgba(255, 210, 64, .36)';
          else if (note.type === 'underline') mark.style.borderBottom = '2px solid #d59800';
          else if (note.type === 'strikeout') mark.style.background = 'linear-gradient(transparent 45%, #d59800 45%, #d59800 55%, transparent 55%)';
          else { mark.style.border = '1px solid #d59800'; mark.style.background = 'rgba(255, 210, 64, .12)'; }
          if (relocated) { mark.classList.add('latex-relocated-mark'); mark.style.outline = '1px dashed #967100'; mark.style.outlineOffset = '1px'; }
          overlay.append(mark);
        }
      }
    }
    function patchPdfAnnotations(notes) { for (const stage of preview.querySelectorAll('.latex-page-stage')) patchPdfPageAnnotations(stage, notes); }

    function canAnnotateStage(stage, page) {
      return !disposed && !view.hidden && tab === 'pdf' && layout !== 'source' && !!project && !switching && !compiling
        && pdfSource.kind === 'current' && !!pdfBuild?.pdf_version && pdfStages.get(page) === stage;
    }
    function clearPdfSelection() {
      clearTimeout(pdfSelectionTimer); pdfSelectionTimer = null;
      pdfSelection = null; selectionHighlight.hidden = true;
    }
    function pdfSelectionChanged() {
      if (!pdfSelection) return;
      const selection = window.getSelection(), previous = pdfSelection.range;
      const current = selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0) : null;
      if (!current || current.startContainer !== previous.startContainer || current.endContainer !== previous.endContainer
        || current.startOffset !== previous.startOffset || current.endOffset !== previous.endOffset) clearPdfSelection();
    }
    document.addEventListener('selectionchange', pdfSelectionChanged);
    function showPdfSelection(stage, range, anchor) {
      const bounds = range.getBoundingClientRect(), page = stage.getBoundingClientRect(), viewport = preview.getBoundingClientRect();
      stage.append(selectionHighlight); selectionHighlight.hidden = false;
      const { width, height } = selectionHighlight.getBoundingClientRect();
      const left = Math.max(viewport.left, page.left), right = Math.min(viewport.right, page.right);
      const top = Math.max(viewport.top, page.top), bottom = Math.min(viewport.bottom, page.bottom);
      const x = Math.max(left, Math.min(bounds.left, right - width));
      const y = bounds.bottom + height + 6 <= bottom ? bounds.bottom + 6 : Math.max(top, bounds.top - height - 6);
      selectionHighlight.style.left = `${x - page.left}px`;
      selectionHighlight.style.top = `${y - page.top}px`;
      pdfSelection = { stage, anchor, range: range.cloneRange() };
    }

    function installReviewLayer(stage, img, words, geometry, wanted, width) {
      if (!reviewer) return;
      const layer = make('div', 'latex-text-layer'); layer.setAttribute('aria-label', 'PDF 正文选区');
      for (const word of words) {
        if (!Array.isArray(word) || word.length < 5) continue;
        const [x0, y0, x1, y1, text] = word;
        const span = make('span', 'latex-pdf-word'); span.dataset.rect = JSON.stringify(word.slice(0, 4));
        const run = make('i', 'latex-word-text', text); span.append(run);
        Object.assign(span.style, { left: `${x0 / geometry.width * 100}%`, top: `${y0 / geometry.height * 100}%`, width: `${(x1 - x0) / geometry.width * 100}%`, height: `${(y1 - y0) / geometry.height * 100}%`, fontSize: `${(y1 - y0) * width / geometry.width}px` });
        layer.append(span);
      }
      stage.append(layer);
      for (const span of layer.querySelectorAll('.latex-pdf-word')) {
        try {
          const run = span.firstChild, range = document.createRange(); range.selectNodeContents(run);
          const measured = range.getBoundingClientRect().width;
          if (measured > 0) run.style.transform = `scaleX(${span.getBoundingClientRect().width / measured})`;
        } catch { /* Preserve selection if a font measurement is not available yet. */ }
      }
      let drag = null;
      const point = event => { const rect = img.getBoundingClientRect(); return [Math.max(0, Math.min(geometry.width, (event.clientX - rect.left) / rect.width * geometry.width)), Math.max(0, Math.min(geometry.height, (event.clientY - rect.top) / rect.height * geometry.height))]; };
      layer.addEventListener('pointerdown', event => {
        clearPdfSelection();
        if (pdfTool !== 'note' || event.button !== 0) return;
        event.preventDefault(); drag = point(event); layer.setPointerCapture(event.pointerId);
      });
      layer.addEventListener('pointerup', event => {
        if (event.button !== 0 || !canAnnotateStage(stage, wanted)) { drag = null; return; }
        if (pdfTool === 'note' && drag) {
          const end = point(event), start = drag; drag = null;
          const rect = [Math.min(start[0], end[0]), Math.min(start[1], end[1]), Math.max(start[0], end[0]), Math.max(start[1], end[1])];
          if (rect[2] - rect[0] < 2) rect[2] = Math.min(geometry.width, rect[0] + 16);
          if (rect[3] - rect[1] < 2) rect[3] = Math.min(geometry.height, rect[1] + 16);
          reviewer.beginPdf({ kind: 'pdf', page: wanted, pdf_version: pdfBuild?.pdf_version, rects: [rect], text: '' }, 'note'); return;
        }
        if (pdfTool === 'note') return;
        const tool = pdfTool, version = pdfBuild.pdf_version;
        clearTimeout(pdfSelectionTimer);
        pdfSelectionTimer = setTimeout(() => {
          pdfSelectionTimer = null;
          if (pdfTool !== tool || !canAnnotateStage(stage, wanted) || version !== pdfBuild.pdf_version) return;
          const selection = window.getSelection(); if (!selection?.rangeCount || selection.isCollapsed) return;
          const range = selection.getRangeAt(0), bounds = img.getBoundingClientRect(), pieces = [];
          try {
            if (!layer.contains(range.startContainer) || !layer.contains(range.endContainer)) {
              if (tool !== 'select') say('一次选文批注限于同一页，请在单页内重新选择。', true);
              return;
            }
            for (const span of layer.querySelectorAll('.latex-pdf-word')) {
              const run = span.firstChild; if (!range.intersectsNode(run)) continue;
              const part = document.createRange(); part.selectNodeContents(run);
              if (range.compareBoundaryPoints(Range.START_TO_START, part) > 0) part.setStart(range.startContainer, range.startOffset);
              if (range.compareBoundaryPoints(Range.END_TO_END, part) < 0) part.setEnd(range.endContainer, range.endOffset);
              const text = part.toString(); if (!text) continue;
              const rect = part.getBoundingClientRect(), box = JSON.parse(span.dataset.rect);
              pieces.push([Math.max(box[0], (rect.left - bounds.left) / bounds.width * geometry.width), box[1], Math.min(box[2], (rect.right - bounds.left) / bounds.width * geometry.width), box[3], text]);
            }
            const value = window.PaperPDFReader?.mergeSelection(pieces, wanted);
            if (!value?.rects.length) return;
            const anchor = { kind: 'pdf', page: wanted, pdf_version: version, rects: value.rects, text: value.text };
            if (tool === 'select') showPdfSelection(stage, range, anchor);
            else reviewer.beginPdf(anchor, tool === 'comment' ? 'note' : tool, { instant: tool !== 'comment' });
          } catch (error) { say(`选区无法批注：${error.message}`, true); }
        }, 0);
      });
      layer.addEventListener('pointercancel', () => { drag = null; clearPdfSelection(); });
    }

    function requestResize() {
      updateNarrowState();
      syncNarrowNavigator();
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (!view.hidden && layout !== 'source' && tab === 'pdf' && pageCount) void renderPage(page, { scroll: false });
        if (!view.hidden && tab === 'media' && mediaPath && mediaGeometry) void openMedia(mediaPath, { page: mediaPage, refresh: true });
      }, 180);
    }
    const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(requestResize) : null;
    resizeObserver?.observe(right);
    resizeObserver?.observe(view);
    window.addEventListener('resize', requestResize);
    zoomSelect.addEventListener('change', () => { zoom = Number(zoomSelect.value); scheduleProjectMemory();void renderPage(page); });
    spreadToggle.addEventListener('click', () => {
      pdfPagesPerRow = pdfPagesPerRow === 1 ? 2 : 1;
      spreadToggle.setAttribute('aria-pressed', String(pdfPagesPerRow === 2));
      preview.scrollLeft = 0;
      void renderPage(page);
    });
    darkPdfToggle.addEventListener('click', () => {
      const active = preview.classList.toggle('latex-dark-pdf');
      darkPdfToggle.setAttribute('aria-pressed', String(active));
    });
    preview.addEventListener('scroll', () => {
      clearPdfSelection();
      if (!pageCount || !project || tab !== 'pdf') return;
      const top = preview.scrollTop || 0;
      if (top === pdfScrollTop) return;
      const row = pdfRowAt(pdfRows(pdfRenderedWidth || pdfWidth()), top + preview.clientHeight * .35);
      const next = pdfRow(page) === row ? page : firstPdfPage(row);
      void renderPage(next, { scroll: false });
    }, { passive: true });

    let mediaUrl = null;
    function resetMedia() {
      mediaPath = null; mediaPage = 1; mediaZoom = 1; mediaCount = 0; mediaGeometry = null;
      if (mediaUrl) { URL.revokeObjectURL(mediaUrl); mediaUrl = null; }
      mediaCrumb.textContent = ''; mediaInfo.textContent = '';
      mediaPreview.textContent = '从项目侧边栏的「媒体」选择要预览的文件。'; mediaPreview.setAttribute('aria-busy', 'false');
      for (const button of [mediaPrev, mediaNext, mediaFit, mediaPlus, mediaMinus]) button.disabled = true;
    }
    async function openMedia(path, { page: wanted = 1, refresh = false } = {}) {
      if (!project) return;
      if (!refresh && layout === 'source') setLayout('split');
      if (path !== mediaPath) { mediaZoom = 1; mediaGeometry = null; mediaCount = 0; }
      if (wanted !== mediaPage) mediaGeometry = null;
      mediaPath = path; mediaPage = wanted; setTab('media');
      if (!refresh) { setNav('media'); updateMediaSelection(); }
      for (const button of [mediaPrev, mediaNext, mediaFit, mediaPlus, mediaMinus]) button.disabled = true;
      mediaAbort?.abort(); mediaAbort = new AbortController();
      const id = project.id, epoch = generation, ticket = ++mediaRequest;
      mediaCrumb.textContent = path; mediaInfo.textContent = '媒体加载中…'; mediaPreview.textContent = '';
      mediaPreview.setAttribute('aria-busy', 'true');
      if (mediaUrl) { URL.revokeObjectURL(mediaUrl); mediaUrl = null; }
      try {
        // First request discovers geometry at a modest density. Immediately
        // replace it at the exact display density when a larger render is needed.
        let scale = mediaGeometry ? density(Math.min(previewWidth(mediaPreview), mediaGeometry.width) * mediaZoom, mediaGeometry) : 1;
        let result = await api('latex_media_preview', { id, path, page: wanted, scale }, { signal: mediaAbort.signal });
        if (ticket !== mediaRequest || epoch !== generation || disposed) return;
        if (!result.supported) { mediaInfo.textContent = `${result.bytes} 字节`; mediaPreview.textContent = result.reason; return; }
        mediaGeometry = { width: result.width, height: result.height }; mediaCount = result.page_count;
        const width = Math.min(previewWidth(mediaPreview), result.width) * mediaZoom;
        const target = density(width, mediaGeometry);
        if (target > scale + 0.01) {
          result = await api('latex_media_preview', { id, path, page: wanted, scale: target }, { signal: mediaAbort.signal });
          if (ticket !== mediaRequest || epoch !== generation || disposed) return;
        }
        const image = imageUrl(result); mediaUrl = image.url;
        const img = make('img', 'latex-media-image'); img.alt = path; img.src = image.url; img.style.width = `${width}px`;
        mediaPreview.append(img);
        mediaInfo.textContent = `${Math.round(result.source_width || result.width)} × ${Math.round(result.source_height || result.height)} · ${Math.round(result.bytes / 1024)} KiB · 第 ${wanted}/${mediaCount} 页 · ${Math.round(mediaZoom * 100)}%`;
        mediaPrev.disabled = wanted <= 1; mediaNext.disabled = wanted >= mediaCount;
        mediaFit.disabled = mediaPlus.disabled = mediaMinus.disabled = false;
      } catch (error) {
        if (ticket !== mediaRequest || epoch !== generation || error.name === 'AbortError') return;
        mediaInfo.textContent = '媒体加载失败'; mediaPreview.textContent = error.message;
        const retry = make('button', 'button subtle', '重试媒体'); retry.type = 'button'; retry.addEventListener('click', () => void openMedia(path, { page: wanted, refresh: true })); mediaPreview.append(retry);
      } finally { if (ticket === mediaRequest) mediaPreview.setAttribute('aria-busy', 'false'); }
    }
    mediaPrev.addEventListener('click', () => { if (mediaPage > 1) void openMedia(mediaPath, { page: mediaPage - 1, refresh: true }); });
    mediaNext.addEventListener('click', () => { if (mediaPage < mediaCount) void openMedia(mediaPath, { page: mediaPage + 1, refresh: true }); });
    mediaFit.addEventListener('click', () => { mediaZoom = 1; if (mediaPath) void openMedia(mediaPath, { page: mediaPage, refresh: true }); });
    mediaPlus.addEventListener('click', () => { mediaZoom = Math.min(4, mediaZoom * 1.25); if (mediaPath) void openMedia(mediaPath, { page: mediaPage, refresh: true }); });
    mediaMinus.addEventListener('click', () => { mediaZoom = Math.max(0.25, mediaZoom / 1.25); if (mediaPath) void openMedia(mediaPath, { page: mediaPage, refresh: true }); });

    pagePrev.addEventListener('click', () => void renderPage(firstPdfPage(pdfRow(page) - 1)));
    pageNext.addEventListener('click', () => void renderPage(firstPdfPage(pdfRow(page) + 1)));

    async function searchProject(scope, query, { signal, cursor }) {
      if (!project || project.exists === false || switching) throw new Error('请先打开可用的 LaTeX 项目。');
      const id = project.id;
      if (scope === 'source') {
        const chapters = chapterScope;
        if (!chapters) throw new Error('章节列表尚未载入。请等待，或刷新章节后重试。');
        if (!chapters.paths.length) return { matches: [], summary: '章节列表暂无可搜索的源码。' };
        const result = await api('latex_source_search', { id, query, paths: chapters.paths }, { signal });
        const summary = [
          chapters.truncated ? '章节列表达到读取上限' : '',
          result.truncated ? '达到搜索上限，可细化关键词' : '',
        ].filter(Boolean).join(' · ');
        return {
          matches: result.matches.map(hit => ({ ...hit, label: `${hit.path}:${hit.line}:${hit.column} · ${hit.text}` })),
          summary,
        };
      }
      if (!pageCount || !pdfVersion) throw new Error('请先生成或打开一份 PDF。');
      if (compiling && pdfSource.kind === 'current') throw new Error('请等待编译完成后再搜索 PDF。');
      const source = pdfSource, version = pdfVersion, epoch = pdfSourceEpoch;
      const args = { id, query, expected_version: version };
      if (source.kind === 'version') {
        args.version_id = source.versionId;
        if (source.reviewPdfVersion) args.review_pdf_version = source.reviewPdfVersion;
      }
      let start = cursor ?? 1;
      let truncated = false;
      const hits = [];
      // Accumulate bounded results across the document, including late hits.
      while (true) {
        signal.throwIfAborted();
        const result = await api('latex_pdf_search', { ...args, start_page: start }, { signal });
        signal.throwIfAborted();
        if (project?.id !== id || epoch !== pdfSourceEpoch || version !== pdfVersion || result.version !== version) throw new Error('预览已变化，请重新搜索。');
        let next = Number.isSafeInteger(result.next_page) && result.next_page > start && result.next_page <= pageCount ? result.next_page : null;
        if (hits.length && hits.length + result.matches.length > MAX_PDF_SEARCH_HITS) {
          next = start;
        } else {
          hits.push(...result.matches);
          truncated ||= result.truncated;
          if (next !== null && hits.length < MAX_PDF_SEARCH_HITS) { start = next; continue; }
        }
        const summary = [truncated ? '部分页面或匹配超出搜索上限' : '', next ? '还有后续页' : ''].filter(Boolean).join(' · ');
        return {
          matches: hits.map(hit => ({ ...hit, label: `第 ${hit.page} 页${hit.text ? ` · ${hit.text}` : ''}` })),
          summary,
          next_cursor: next,
        };
      }
    }

    function sourceSearchRanges() {
      if (!projectSearch || !file || dirty) return [];
      const { matches, active } = projectSearch.results('source');
      const hits = matches.filter(hit => hit.path === file && hit.revision === revision && Number.isSafeInteger(hit.start) && Number.isSafeInteger(hit.end) && hit.start >= 0 && hit.end > hit.start);
      if (!hits.length) return [];
      const text = editor.value;
      const points = [...new Set(hits.flatMap(hit => [hit.start, hit.end]))].sort((a, b) => a - b);
      const offsets = new Map();
      let point = 0, offset = 0;
      for (const wanted of points) {
        while (point < wanted && offset < text.length) {
          offset += text.codePointAt(offset) > 0xffff ? 2 : 1;
          point++;
        }
        if (point === wanted) offsets.set(wanted, offset);
      }
      return hits.filter(hit => offsets.has(hit.end)).map(hit => ({ hit, from: offsets.get(hit.start), to: offsets.get(hit.end), active: hit === active }));
    }

    function patchSourceSearch() {
      if (!disposed) sourceEditor?.setProjectSearchMatches?.(sourceSearchRanges());
    }

    function patchPdfSearch(stage) {
      const number = Number(stage.dataset.page), geometry = pageGeometry[number - 1];
      const results = projectSearch?.results('pdf');
      const hits = results?.matches.filter(hit => hit.page === number) || [];
      if (stage.searchMarks) stage.searchMarks.textContent = '';
      if (!geometry || !hits.length) return;
      if (!stage.searchMarks) {
        stage.searchMarks = make('div', 'latex-search-pdf-marks');
        stage.searchMarks.setAttribute('aria-hidden', 'true');
        stage.append(stage.searchMarks);
      }
      for (const hit of hits) for (const [x0, y0, x1, y1] of hit.rects) {
        const mark = make('span', hit === results.active ? 'latex-search-pdf-hit active' : 'latex-search-pdf-hit');
        Object.assign(mark.style, {
          left: `${x0 / geometry.width * 100}%`, top: `${y0 / geometry.height * 100}%`,
          width: `${(x1 - x0) / geometry.width * 100}%`, height: `${(y1 - y0) / geometry.height * 100}%`,
        });
        stage.searchMarks.append(mark);
      }
    }

    async function revealSearchHit(scope, hit, isCurrent) {
      if (scope === 'source') {
        if (dirty || saving || pendingConflict) throw new Error('请保存当前源码后再定位已保存的搜索结果。');
        if (!await openFile(hit.path, { isCurrent, force: hit.path === file && revision !== hit.revision })) {
          if (isCurrent()) throw new Error('无法打开这条结果的源码。');
          return;
        }
        if (!isCurrent()) return;
        const range = sourceSearchRanges().find(item => item.hit === hit);
        if (!range) throw new Error('源码修订已变化，请重新搜索。');
        if (layout === 'pdf') setLayout('split');
        editor.setSelectionRange(range.from, range.to);
        if (!sourceEditor) {
          editor.focus();
          editor.scrollTop = Math.max(0, (hit.line - 1) * (parseFloat(getComputedStyle(editor).lineHeight) || 21) - editor.clientHeight / 3);
          gutter.scrollTop = editor.scrollTop;
        }
        updateNavigatorActive(hit.line);
        return;
      }
      if (layout === 'source') setLayout('split');
      setTab('pdf');
      await renderPage(hit.page);
      if (!isCurrent()) return;
      const geometry = pageGeometry[hit.page - 1], rect = hit.rects[0];
      const width = pdfWidth(), metric = pdfRows(width)[pdfRow(hit.page) - 1];
      if (geometry && metric && rect) {
        const center = (rect[1] + rect[3]) / (2 * geometry.height);
        preview.scrollTop = Math.max(0, metric.top + center * pdfHeight(width, hit.page) - preview.clientHeight / 2);
      }
    }

    projectSearch = window.PaperLatexSearch?.create({
      toolbar, topbar, search: searchProject, reveal: revealSearchHit,
      changed: () => {
        patchSourceSearch();
        for (const stage of preview.querySelectorAll('.latex-page-stage')) patchPdfSearch(stage);
      },
    });
    toolbar.append(menuButton, back);

    // ---- SyncTeX: source and PDF jump to each other ------------------------------
    // Coordinates are displayed PDF points with a top-left origin on both ends; the
    // img's bounding box converts between bitmap pixels and those points. Rotated
    // pages are refused because SyncTeX counts in the unrotated frame.
    async function gotoSource(path, line) {
      if ((path !== file || editor.disabled) && !await openFile(path)) return;
      if (layout === 'pdf') setLayout('split');
      if (isNarrow) setNarrowSurface('source');
      const lines = editor.value.split('\n');
      const target = Math.min(Math.max(1, line), lines.length);
      let offset = 0;
      for (let index = 0; index < target - 1; index += 1) offset += lines[index].length + 1;
      editor.focus();
      editor.setSelectionRange(offset, offset + lines[target - 1].length);
      updateNavigatorActive(target);
      if (!sourceEditor) {
        const lineHeight = parseFloat(getComputedStyle(editor).lineHeight) || 21;
        editor.scrollTop = Math.max(0, (target - 1) * lineHeight - editor.clientHeight / 3);
        gutter.scrollTop = editor.scrollTop;
      }
      say(`已跳到 ${path}:${target}`);
    }

    async function jumpToSource(event, img) {
      if (!project) return;
      if (pdfSource.kind !== 'current') { say('历史版本为只读预览，不能定位当前源码。', true); return; }
      if (dirty || saving) { say('源码有未保存修改；请先保存并编译，双击不会覆盖你的编辑。', true); return; }
      const targetPage = Number(img.dataset.page) || page;
      const geometry = pageGeometry[targetPage - 1];
      if (!geometry) return;
      if (geometry.rotation) { say('这一页带旋转，SyncTeX 坐标对不上，暂不支持跳转。', true); return; }
      const rect = img.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = ((event.clientX - rect.left) / rect.width) * geometry.width;
      const y = ((event.clientY - rect.top) / rect.height) * geometry.height;
      try {
        const ticket = generation;
        const result = await api('latex_synctex_edit', { id: project.id, page: targetPage, x, y, pdf_version: pdfBuild?.pdf_version });
        if (ticket !== generation || !await openFile(result.path, { force: true })) return;
        if (result.source_revision && revision !== result.source_revision) { say('目标源码已变化；定位暂停，请重新编译。', true); return; }
        await gotoSource(result.path, result.line);
      } catch (error) {
        synctexFailed = true; updateSynctexStaleChip();
        say(`未能定位源码（映射可能过期或文件路径含特殊字符），可点「重新编译刷新映射」。${error.message || ''}`, true);
      }
    }

    async function highlightPdf(result) {
      const geometry = pageGeometry[result.page - 1];
      const img = preview.querySelector(`img.latex-page[data-page="${result.page}"]`);
      if (!geometry || !img) return;
      if (!result.displayCoordinates && (geometry.rotation || result.rotation)) { say('目标页带旋转，无法标注位置。', true); return; }
      try { await img.decode(); } catch { /* a cached data URL is already decoded */ }
      const rect = img.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const stage = img.parentElement;
      const stale = stage.querySelector('.latex-sync-highlight');
      if (stale) stale.remove();
      const kx = rect.width / geometry.width, ky = rect.height / geometry.height;
      const marker = make('div', 'latex-sync-highlight');
      const left = (result.h ?? result.x ?? 0) * kx;
      const top = Math.max(0, ((result.v ?? result.y ?? 0) - (result.H ?? 0)) * ky);
      marker.style.left = `${left}px`;
      marker.style.top = `${top}px`;
      marker.style.width = `${Math.max(24, (result.W ?? 24) * kx)}px`;
      marker.style.height = `${Math.max(14, (result.H ?? 8) * ky + 6)}px`;
      stage.append(marker);
      marker.scrollIntoView({ block: 'center', behavior: 'smooth' });
      clearTimeout(syncFlash);
      syncFlash = setTimeout(() => marker.remove(), 2600);
    }

    async function jumpToPdf() {
      if (!project || !file) { say('先在左侧打开一个源文件。', true); return; }
      if (pdfSource.kind !== 'current') { say('历史版本为只读预览，请先返回当前编译稿。', true); return; }
      if (!pageCount) { say('还没有 PDF；先编译一次。', true); return; }
      if (dirty || saving) { say('请先保存并编译当前源码，再定位 PDF。', true); return; }
      const line = editor.value.slice(0, editor.selectionStart).split('\n').length;
      try {
        const result = await api('latex_synctex_view', { id: project.id, path: file, line });
        if (layout === 'source') setLayout('split');
        setTab('pdf');
        if (result.page !== page) await renderPage(result.page);
        await highlightPdf(result);
        synctexFailed = false; updateSynctexStaleChip();
        say(`${file}:${line} → 第 ${result.page} 页`);
      } catch (error) {
        synctexFailed = true; updateSynctexStaleChip();
        say(`未能定位 PDF（映射可能过期或文件路径含特殊字符），可点「重新编译刷新映射」。${error.message || ''}`, true);
      }
    }
    toPdf.addEventListener('click', () => void jumpToPdf());

    // ---- compiling ----------------------------------------------------------------
    function setDiagnosticsOpen(open) {
      errors.hidden = !open;
      diagnosticsToggle.setAttribute('aria-expanded', String(open));
      if (open) renderLogsOverlay();
    }
    diagnosticsToggle.addEventListener('click', () => setDiagnosticsOpen(errors.hidden));

    function currentEngine() { return engineSelect.value || settings.latex_engine || committedSettings.latex_engine || 'xelatex'; }
    function projectTexPaths() {
      const paths = (tree?.files || []).map(item => item?.path).filter(path => typeof path === 'string' && /\.tex$/i.test(path));
      if (project?.main_path && !paths.includes(project.main_path)) paths.push(project.main_path);
      return paths;
    }
    function basenameOf(path) { return String(path || '').split('/').filter(Boolean).pop() || ''; }
    function formatHHMM(value) {
      if (!value) return '--:--';
      const date = value instanceof Date ? value : new Date(value);
      if (Number.isNaN(date.getTime())) return '--:--';
      return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
    }
    function updateStopModeChip() {
      stopModeChip.hidden = !stopOnFirstError;
      optionStop.checked = stopOnFirstError;
      optionDraft.checked = draftMode;
      stopModeChip.textContent = tLocal('遇错即停 · 点击切回');
    }
    function updatePdfStatusPill() {
      const count = problems.errors.length || (lastCompileResult?.errors?.length || 0);
      pdfStatusPill.className = 'latex-pdf-state-pill';
      if (buildState.phase === 'compiling') {
        pdfStatusPill.hidden = false; pdfStatusPill.textContent = tLocal('编译中…'); pdfStatusPill.classList.add('compiling');
      } else if (pdfState.status === 'built-with-errors') {
        pdfStatusPill.hidden = false; pdfStatusPill.textContent = tLocal('含 {n} 个错误构建 · 预览可能不完整', { n: count }); pdfStatusPill.classList.add('warning');
      } else if (pdfState.status === 'stale-previous-good') {
        pdfStatusPill.hidden = false; pdfStatusPill.textContent = tLocal('上次成功编译 {time}（本次未生成新 PDF）', { time: formatHHMM(pdfState.builtAt || lastSuccessfulBuiltAt) }); pdfStatusPill.classList.add('stale');
      } else {
        pdfStatusPill.hidden = true; pdfStatusPill.textContent = '';
      }
      applyNarrowSurface();
    }

    function fallbackJumpTarget(entry, files, mainPath, source) {
      let raw = String(entry.file || '').replace(/\\/g, '/').replace(/^\.\//, '');
      const root = String(project?.root || tree?.root || '').replace(/\\/g, '/').replace(/\/$/, '');
      if (root && raw.toLowerCase().startsWith(`${root.toLowerCase()}/`)) raw = raw.slice(root.length + 1);
      const texFiles = files.filter(path => /\.tex$/i.test(path));
      if (raw && /\.tex$/i.test(raw) && !raw.split('/').includes('..')) {
        const lower = raw.toLowerCase();
        const match = texFiles.find(path => path.toLowerCase() === lower || lower.endsWith(`/${path.toLowerCase()}`));
        if (match) return { kind: 'source', path: match, line: entry.line || 1, isFallback: false };
      }
      let line = entry.line || 1;
      if (source) {
        const rows = source.split('\n');
        const pattern = entry.pkg ? new RegExp(`\\\\usepackage(?:\\[[^\\]]*\\])?\\{[^}]*${entry.pkg}[^}]*\\}`) : /\\(?:setCJKmainfont|usepackage|documentclass)/;
        const index = rows.findIndex(row => pattern.test(row));
        if (index >= 0) line = index + 1;
      }
      return { kind: 'source', path: mainPath, line, isFallback: true, systemFile: entry.file || null };
    }
    function jumpTargetFor(entry, sourceOverride) {
      const mainPath = project?.main_path || projectTexPaths()[0] || 'main.tex';
      const source = sourceOverride !== undefined ? sourceOverride : (file === mainPath ? editor.value : '');
      const parser = logParser();
      if (parser) return parser.resolveJumpTarget(entry, projectTexPaths(), mainPath, { rootDir: project?.root || tree?.root || '', source });
      return fallbackJumpTarget(entry, projectTexPaths(), mainPath, source);
    }

    function collectProblems(result) {
      const parser = logParser();
      const rawLog = result.log_excerpt || result.log_tail || '';
      const backendErrors = Array.isArray(result.errors) ? result.errors.map(String) : [];
      const backendWarnings = Array.isArray(result.warnings) ? result.warnings.map(String) : [];
      let errors = [], warnings = [], typesetting = [];
      if (parser) {
        const parsed = parser.parseLog(rawLog, { rootDir: project?.root || tree?.root || '' });
        errors = [...parsed.errors]; warnings = [...parsed.warnings]; typesetting = [...parsed.typesetting];
        const keyOf = item => `${item.file || ''}|${item.line || ''}|${item.message.toLowerCase().replace(/\s+/g, ' ')}`;
        const keys = new Set(errors.map(keyOf));
        for (const text of backendErrors) {
          const covered = errors.some(item => item.message.toLowerCase() === text.toLowerCase() || item.raw.includes(text) || text.includes(item.message));
          if (covered) continue;
          const single = parser.parseLog(text).errors[0] || parser.parseLog(text).warnings[0] || { level: 'error', message: text, line: null, file: null, raw: text };
          const key = keyOf(single);
          if (!keys.has(key)) { keys.add(key); errors.push({ ...single, level: 'error' }); }
        }
        const warningKeys = new Set(warnings.map(item => item.message.toLowerCase()));
        for (const text of backendWarnings) {
          if (warnings.some(item => text.includes(item.message) || item.raw.includes(text)) || warningKeys.has(text.toLowerCase())) continue;
          warningKeys.add(text.toLowerCase());
          warnings.push({ level: 'warning', message: text, line: null, file: null, raw: text });
        }
        errors.sort((a, b) => { const af = a.file || '', bf = b.file || ''; return af !== bf ? (af < bf ? -1 : 1) : (a.line || 0) - (b.line || 0); });
      } else {
        for (const text of backendErrors) {
          const match = /^(.+?):(\d+):\s*(.*)$/.exec(text);
          errors.push({ level: 'error', message: match ? match[3] : text, line: match ? Number(match[2]) : null, file: match ? match[1] : null, raw: text });
        }
        for (const text of backendWarnings) warnings.push({ level: 'warning', message: text, line: null, file: null, raw: text });
        if (!rawLog && result.log_excerpt) problems.rawLog = result.log_excerpt;
      }
      problems.errors = errors; problems.warnings = warnings; problems.typesetting = typesetting;
      problems.rawLog = rawLog; problems.parsedAt = Date.now();
      problemCursor = -1;
      updatePdfStatusPill();
    }

    function computeRecoveryActions() {
      const parser = logParser();
      const context = { engine: currentEngine(), projectFiles: projectTexPaths(), mainPath: project?.main_path || 'main.tex' };
      if (parser) return parser.detectRecoveryActions({ errors: problems.errors, warnings: problems.warnings }, context);
      return [];
    }

    function libraryFontDirText() {
      for (const warning of lastCompileResult?.warnings || []) {
        const match = /字体目录\s+([^\s，。]+)/.exec(String(warning));
        if (match) return match[1];
      }
      let lib = '';
      try { lib = String(getLibrary?.() || ''); } catch { lib = ''; }
      return lib ? `${lib.replace(/\\/g, '/').replace(/\/$/, '')}/fonts` : '<资料库目录>/fonts';
    }

    async function locateFontSetupLine() {
      if (!project) return;
      const mainPath = project.main_path || 'main.tex';
      if (file !== mainPath) await openFile(mainPath);
      if (file !== mainPath) return;
      const parser = logParser();
      const line = parser?.findTriggerLine ? (parser.findTriggerLine(editor.value, { pkg: 'ctex', message: 'fontspec ctex font' }) || 1) : 1;
      await gotoSource(mainPath, line);
    }

    async function copyFontsetHint() {
      const text = 'fontset=windows';
      try {
        if (window.navigator?.clipboard?.writeText) await window.navigator.clipboard.writeText(text);
        say('已复制 fontset=windows；可在主文件 \\usepackage[...]{ctex} 中把 fontset=fandol 改为它后重新编译。');
      } catch {
        say(`复制受限，请手动在 \\usepackage[...]{ctex} 中使用 ${text}。`);
      }
    }

    function makeProblemCard(entry) {
      const levelLabel = entry.level === 'error' ? '错误' : entry.level === 'warning' ? '警告' : '排版';
      const card = make('div', `latex-problem-card ${entry.level}`);
      card.dataset.level = entry.level;
      const head = make('div', 'latex-problem-head');
      head.append(make('span', `latex-problem-badge ${entry.level}`, levelLabel));
      const details = make('details', 'latex-problem-msg');
      const firstLine = String(entry.message || '').split('\n')[0] || '(无消息)';
      details.append(make('summary', 'latex-problem-msg-summary', firstLine.length > 180 ? `${firstLine.slice(0, 180)}…` : firstLine), make('div', 'latex-problem-full', entry.message || ''));
      head.append(details);
      const target = jumpTargetFor(entry);
      if (entry.line || entry.file) {
        const position = make('button', 'latex-diagnostic-position', `${target.path}:${target.line || 1}‎`); position.type = 'button';
        position.title = target.isFallback ? `跳转到项目文件 ${target.path}:${target.line || 1}` : `定位 ${target.path}:${target.line || 1}`;
        position.addEventListener('click', () => void openProblemEntry(entry));
        head.append(position);
      }
      card.append(head);
      if (target.isFallback && target.systemFile) card.append(make('div', 'latex-fallback-hint', `系统文件 ${target.systemFile} 中的错误已定位到项目源文件相关行`));
      const raw = make('details', 'latex-raw-log');
      raw.append(make('summary', '', '原始日志片段'), make('pre', '', entry.raw || entry.message || ''));
      card.append(raw);
      return card;
    }

    function renderLogsOverlay() {
      if (errors.hidden && problems.parsedAt === null) return;
      errors.textContent = '';
      const head = make('div', 'latex-logs-head');
      head.append(make('strong', 'latex-logs-title', '编译日志'));
      const filters = make('div', 'latex-logs-filters');
      const filterSpecs = [
        ['errors', `错误 ${problems.errors.length}`, 'error'],
        ['warnings', `警告 ${problems.warnings.length}`, 'warning'],
        ['typesetting', `排版 ${problems.typesetting.length}`, 'typesetting'],
        ['all', '全部', 'all'],
      ];
      for (const [key, label, tone] of filterSpecs) {
        const active = logsFilter === key;
        const button = make('button', `button subtle latex-log-filter ${tone}${active ? ' active' : ''}`, label);
        button.type = 'button'; button.dataset.filter = key; button.setAttribute('aria-pressed', String(active));
        button.addEventListener('click', () => { logsFilter = key !== 'all' && logsFilter === key ? 'all' : key; renderLogsOverlay(); });
        filters.append(button);
      }
      const scopeButton = make('button', 'button subtle latex-problem-scope', problemScope === 'all' ? 'F8：含警告' : 'F8：仅错误');
      scopeButton.id = 'latex-problem-scope'; scopeButton.type = 'button'; scopeButton.title = '切换 F8 循环遍历范围';
      scopeButton.addEventListener('click', () => { problemScope = problemScope === 'all' ? 'errors' : 'all'; problemCursor = -1; renderLogsOverlay(); });
      const closeButton = make('button', 'button subtle latex-logs-close', '×'); closeButton.id = 'latex-logs-close'; closeButton.type = 'button';
      closeButton.setAttribute('aria-label', '关闭编译日志'); closeButton.title = '关闭编译日志';
      closeButton.addEventListener('click', () => setDiagnosticsOpen(false));
      head.append(filters, scopeButton, closeButton);

      const bodyEl = make('div', 'latex-logs-body');
      if (pdfState.status === 'built-with-errors' || pdfState.status === 'stale-previous-good') {
        bodyEl.append(make('p', 'latex-logs-pdf-note', pdfStatusPill.textContent));
      }

      const recoveryBox = make('div', 'latex-recovery-list'); recoveryBox.id = 'latex-recovery-actions';
      if (autoCircuitOpen) {
        const resume = make('button', 'button latex-recovery-action latex-recovery-resume-auto', '恢复自动编译');
        resume.type = 'button'; resume.dataset.recoveryKind = 'resume-auto';
        resume.addEventListener('click', () => resumeAutoCompile());
        recoveryBox.append(resume);
      }
      const actions = computeRecoveryActions();
      actions.forEach((action, index) => {
        const item = make('div', 'latex-recovery-item');
        const cls = `button latex-recovery-action${index === 0 && action.kind !== 'font-help' ? ' primary' : ''}`;
        const button = make('button', cls, tLocal(action.label)); button.type = 'button';
        button.dataset.recoveryKind = action.kind; button.disabled = recoveryBusy;
        button.title = action.detail ? tLocal(action.detail) : '';
        button.addEventListener('click', () => void runRecoveryAction(action.kind));
        item.append(button, make('span', 'latex-recovery-detail', action.detail ? tLocal(action.detail) : ''));
        recoveryBox.append(item);
      });
      if (recoveryBusy) recoveryBox.append(make('p', 'latex-recovery-busy', '正在执行恢复操作，请稍候…'));
      bodyEl.append(recoveryBox);

      const fontHelp = make('div', 'latex-font-help'); fontHelp.id = 'latex-font-help'; fontHelp.hidden = !fontHelpOpen;
      fontHelp.append(
        make('p', 'latex-font-help-line', 'Fandol 字体可能已被当前 TeX Live 移除或缺失。Windows 可将 ctex 的 fontset=fandol 改为 fontset=windows（系统字体），或改用 Noto Serif/Sans CJK。'),
        make('p', 'latex-font-help-line', `资料库字体目录：${libraryFontDirText()} —— 放入 .otf 字体文件后插件会自动加入 OPENTYPEFONTS 搜索路径，无需改系统目录。`),
        make('p', 'latex-font-help-line', '为避免误改主文件，工作台不会自动替换源码；请用下方按钮定位设置行并预览后手动修改。'),
      );
      const fontActions = make('div', 'latex-font-help-actions');
      const locateBtn = make('button', 'button', '定位 ctex / 字体设置行'); locateBtn.type = 'button'; locateBtn.id = 'latex-font-help-locate';
      locateBtn.addEventListener('click', () => void locateFontSetupLine());
      const copyBtn = make('button', 'button subtle', '复制 fontset=windows 参数'); copyBtn.type = 'button'; copyBtn.id = 'latex-font-help-copy';
      copyBtn.addEventListener('click', () => void copyFontsetHint());
      fontActions.append(locateBtn, copyBtn);
      fontHelp.append(fontActions);
      bodyEl.append(fontHelp);

      const appendSection = (titleText, entries, sectionKey) => {
        const section = make('div', `latex-problem-section section-${sectionKey}`);
        section.dataset.section = sectionKey;
        if (titleText) section.append(make('h4', 'latex-problem-section-title', titleText));
        const list = make('div', 'latex-problem-cards');
        for (const entry of entries) list.append(makeProblemCard(entry));
        section.append(list);
        bodyEl.append(section);
      };

      if (logsFilter === 'all' || logsFilter === 'errors') {
        if (problems.errors.length) {
          const section = make('div', 'latex-problem-section section-errors'); section.dataset.section = 'errors';
          const list = make('div', 'latex-problem-cards');
          for (const entry of problems.errors.slice(0, 3)) list.append(makeProblemCard(entry));
          section.append(list);
          if (problems.errors.length > 3) {
            const cascade = make('details', 'latex-cascade-details');
            cascade.append(make('summary', '', `其余 ${problems.errors.length - 3} 条级联错误（建议从上往下修）`));
            const rest = make('div', 'latex-problem-cards');
            for (const entry of problems.errors.slice(3)) rest.append(makeProblemCard(entry));
            cascade.append(rest); section.append(cascade);
          }
          bodyEl.append(section);
        } else if (logsFilter === 'errors') bodyEl.append(make('p', 'latex-log-empty', '没有解析到错误。'));
      }
      if (logsFilter === 'all' || logsFilter === 'warnings') {
        if (problems.warnings.length) appendSection(`警告（${problems.warnings.length}）`, problems.warnings, 'warnings');
        else if (logsFilter === 'warnings') bodyEl.append(make('p', 'latex-log-empty', '没有解析到警告。'));
      }
      if ((logsFilter === 'all' || logsFilter === 'typesetting') && problems.typesetting.length) {
        const group = make('details', 'latex-typesetting-details');
        group.open = logsFilter === 'typesetting';
        group.append(make('summary', '', `排版提示 ${problems.typesetting.length}（Overfull / Underfull）`));
        const wrap = make('div', 'latex-problem-cards');
        for (const entry of problems.typesetting) wrap.append(makeProblemCard(entry));
        group.append(wrap); bodyEl.append(group);
      }
      if (!problems.errors.length && !problems.warnings.length && !problems.typesetting.length) {
        bodyEl.append(make('p', 'latex-log-empty', lastCompileResult?.ok ? '本次编译未识别到错误或警告。' : '未解析到结构化错误条目，请展开下方原始日志查看详情。'));
      }
      if (problems.rawLog) {
        const rawBox = make('details', 'latex-log latex-log-tail-box');
        rawBox.append(make('summary', '', '查看 latexmk 原始日志'), make('pre', '', problems.rawLog));
        bodyEl.append(rawBox);
      }
      errors.append(head, bodyEl);
    }

    function renderDiagnostics(result) {
      lastCompileResult = result;
      collectProblems(result);
      const lines = Array.isArray(result.errors) ? result.errors : [];
      diagnosticsToggle.hidden = false;
      diagnosticsToggle.textContent = result.ok ? `编译成功${result.syncUnverified ? ' · SyncTeX 待核验' : ''}${lines.length ? ` · ${lines.length} 条错误` : ''}` : `编译失败 · ${problems.errors.length} 条错误`;
      setDiagnosticsOpen(!result.ok);
    }

    function closeDiagnosticPeek(restoreFocus = false) {
      peekBar.hidden = true; peekBar.textContent = '';
      if (restoreFocus) editor.focus();
    }

    async function openProblemEntry(entry) {
      if (!project) return;
      const target = jumpTargetFor(entry);
      await gotoSource(target.path, target.line || 1);
      if (file !== target.path) return;
      if (target.isFallback) {
        const refined = jumpTargetFor(entry, editor.value);
        if (refined.line && refined.line !== target.line) await gotoSource(refined.path, refined.line);
      }
    }

    function openDiagnosticPeek(entry) {
      peekBar.textContent = ''; peekBar.hidden = false; peekBar.dataset.level = entry.level;
      const levelLabel = entry.level === 'error' ? '错误' : entry.level === 'warning' ? '警告' : '排版';
      const badge = make('span', `latex-problem-badge ${entry.level}`, levelLabel);
      const message = make('span', 'latex-peek-message', entry.message);
      const prelim = jumpTargetFor(entry);
      const target = prelim.path === file ? jumpTargetFor(entry, editor.value) : prelim;
      peekBar.append(badge, message);
      const posBtn = make('button', 'button subtle latex-peek-location', `${basenameOf(target.path)}:${target.line || 1}`); posBtn.type = 'button';
      posBtn.title = `${target.path}:${target.line || 1}`;
      posBtn.addEventListener('click', () => void openProblemEntry(entry));
      const raw = make('details', 'latex-peek-raw');
      raw.append(make('summary', 'button subtle', '原始日志'), make('pre', '', entry.raw || entry.message));
      const closeBtn = make('button', 'button subtle latex-peek-close', '×'); closeBtn.type = 'button'; closeBtn.setAttribute('aria-label', '关闭诊断提示');
      closeBtn.addEventListener('click', () => closeDiagnosticPeek(true));
      peekBar.append(posBtn, raw, closeBtn);
      const parser = logParser();
      const related = parser ? parser.detectRecoveryActions({ errors: entry.level === 'error' ? [entry] : [], warnings: entry.level === 'warning' ? [entry] : [] }, { engine: currentEngine() }) : [];
      if (related.length) {
        const fix = make('button', 'button subtle latex-peek-fix', related[0].label); fix.type = 'button'; fix.dataset.recoveryKind = related[0].kind;
        fix.addEventListener('click', () => void runRecoveryAction(related[0].kind));
        peekBar.insertBefore ? peekBar.insertBefore(fix, closeBtn) : peekBar.append(fix);
      }
    }

    function problemNavigationList() {
      if (problemScope === 'all') return [...problems.errors, ...problems.warnings];
      return problems.errors.length ? problems.errors : problems.warnings;
    }

    async function nextProblem(dir = 1) {
      if (!project || view.hidden) return;
      const list = problemNavigationList();
      if (!list.length) { say('当前没有可跳转的错误或警告。'); return; }
      if (problemCursor < 0 || problemCursor >= list.length) problemCursor = dir > 0 ? -1 : 0;
      problemCursor = (problemCursor + (dir > 0 ? 1 : -1) + list.length) % list.length;
      const entry = list[problemCursor];
      await openProblemEntry(entry);
      openDiagnosticPeek(entry);
    }

    async function runRecoveryAction(kind) {
      if (kind === 'font-help') {
        fontHelpOpen = !fontHelpOpen;
        if (errors.hidden) setDiagnosticsOpen(true); else renderLogsOverlay();
        return;
      }
      if (kind === 'resume-auto') { resumeAutoCompile(); return; }
      if (recoveryBusy || compiling) { say('编译或恢复操作正在进行，请稍候。'); return; }
      recoveryBusy = true;
      renderLogsOverlay();
      try {
        if (kind === 'switch-engine-xelatex') {
          await saveSetting({ latex_engine: 'xelatex' });
          engineSelect.value = 'xelatex';
          await compileOnce('manual', { engine: 'xelatex' });
        } else if (kind === 'clean-rebuild') {
          await compileOnce('manual', { cleanBuild: true });
        } else if (kind === 'stop-on-first-error') {
          stopOnFirstError = true; updateStopModeChip();
          await compileOnce('manual', { stopOnFirstError: true });
        }
      } finally {
        recoveryBusy = false;
        renderLogsOverlay();
      }
    }

    function resumeAutoCompile() {
      autoFailCount = 0; autoCircuitOpen = false; autoPaused = false;
      if (project?.pdf_present || lastBuildOk === true) lastBuildOk = true;
      void setAutoCompile(true);
      updateAutoToggle();
      if (!errors.hidden) renderLogsOverlay();
    }

    function updateAutoToggle() {
      const enabled = settings.latex_auto_compile !== false;
      autoToggle.setAttribute('aria-checked', String(enabled && !autoCircuitOpen));
      autoToggle.textContent = autoCircuitOpen ? tLocal('自动编译已暂停（连续失败）') : (enabled && autoPaused ? tLocal('自动编译已暂停') : tLocal('自动编译'));
      autoToggle.title = autoCircuitOpen ? tLocal('自动编译连续失败已熔断；点击「恢复自动编译」或手动编译成功后重试')
        : enabled && (autoPaused || lastBuildOk !== true) && project?.exists !== false
          ? tLocal('手动编译成功后，停止输入约 2.5 秒会自动编译') : tLocal('自动编译会在停止输入约 2.5 秒后运行');
      autoResume.hidden = !(autoCircuitOpen || autoPaused);
      optionAuto.checked = enabled;
    }
    function canAutoCompile() {
      return !!project && project.exists !== false && settings.latex_auto_compile !== false
        && !autoCircuitOpen && (lastBuildOk === true || autoPaused);
    }
    function scheduleCompile() {
      clearTimeout(compileTimer);
      if (!canAutoCompile()) return;
      compileTimer = setTimeout(() => { void compileOnce('auto'); }, AUTOCOMPILE_MS);
    }

    function resetBuildChannels({ keepPdf = false } = {}) {
      buildState.phase = 'idle'; buildState.exitCode = null; buildState.timedOut = false; buildState.startedAt = null;
      problems.errors = []; problems.warnings = []; problems.typesetting = []; problems.rawLog = ''; problems.parsedAt = null;
      pdfState.status = keepPdf ? 'fresh-clean' : 'none';
      if (!keepPdf) { pdfState.builtAt = null; pdfState.pageCount = 0; }
      lastSuccessfulBuiltAt = keepPdf ? lastSuccessfulBuiltAt : null;
      sourceEditedSinceBuild = false; synctexFailed = false;
      autoFailCount = 0; autoCircuitOpen = false; problemCursor = -1;
      lastCompileResult = null;
      pdfStatusPill.hidden = true; pdfStatusPill.textContent = '';
      closeDiagnosticPeek();
    }

    async function compileOnce(reason = 'manual', overrides = {}) {
      if (project?.exists === false) { say('项目文件夹已不可用；请先修改项目位置。', true); return; }
      if (!project || switching || compiling) { if (compiling) pendingCompile = true; return; }
      // A new setting may be queued while an earlier save is in flight.
      // Wait until the observed tail is still current before using the engine.
      let observedTail;
      do { observedTail = settingsTail; await observedTail; } while (observedTail !== settingsTail);
      if (reason === 'auto' && (!canAutoCompile() || committedSettings.latex_auto_compile === false)) return;
      if (!overrides.engine && pendingSettings.some(entry => entry.failed && Object.hasOwn(entry.patch, 'latex_engine'))) {
        say('编译引擎设置尚未保存；请先在写作设置中重试。', true); return;
      }
      const engine = overrides.engine || settings.latex_engine || committedSettings.latex_engine || 'xelatex';
      if (!project || switching || compiling) { if (compiling) pendingCompile = true; return; }
      if (!await savedBeforeLeaving(true)) return;
      if (reason === 'auto' && (!canAutoCompile() || committedSettings.latex_auto_compile === false)) return;
      if (!project || switching || compiling) { if (compiling) pendingCompile = true; return; }
      const stopFirst = overrides.stopOnFirstError ?? stopOnFirstError;
      const draft = overrides.draftMode ?? draftMode;
      const clean = overrides.cleanBuild ?? false;
      if (reason !== 'auto') { autoFailCount = 0; autoCircuitOpen = false; }
      buildState.phase = 'compiling'; buildState.exitCode = null; buildState.timedOut = false; buildState.startedAt = Date.now();
      updatePdfStatusPill();
      compiling = true; compile.disabled = true; compile.textContent = tLocal('编译中…');
      if (pdfSource.kind === 'current') projectSearch?.reset('pdf');
      errors.textContent = ''; diagnosticsToggle.hidden = true; setDiagnosticsOpen(false); buildInfo.textContent = reason === 'auto' ? tLocal('自动编译中…') : '';
      if (reason === 'manual') say(`正在用 latexmk 编译 ${project.main_path || '主文件'}…`);
      const target = { id: project.id, main: project.main_path, generation };
      try {
        const result = await api('latex_compile', {
          id: target.id, engine, timeout_seconds: 120,
          stop_on_first_error: Boolean(stopFirst), clean_build: Boolean(clean), draft_mode: Boolean(draft),
          ...(reason === 'manual' ? { save_version: true } : {}),
        });
        if (target.id !== project?.id || target.main !== project.main_path || target.generation !== generation) { if (result.version) void onVersionSaved(result.version); return; }
        buildState.exitCode = result.exit_code ?? null; buildState.timedOut = Boolean(result.timed_out);
        buildState.phase = result.timed_out ? 'timeout' : result.ok ? 'done' : 'stopped';
        buildInfo.dataset.build = String(Date.now());
        buildInfo.textContent = `${result.engine} · ${(result.duration_ms / 1000).toFixed(1)}s · ${result.pages ?? '—'} 页`;
        diagnosticsToggle.title = buildInfo.textContent;
        const pdfUpdated = typeof result.pdf_updated === 'boolean' ? result.pdf_updated : Boolean(result.ok && result.pdf_path);
        renderDiagnostics(result);
        lastBuildOk = result.ok;
        if (result.ok) {
          autoPaused = false; autoFailCount = 0; autoCircuitOpen = false;
          pdfState.status = 'fresh-clean'; pdfState.pageCount = result.pages ?? pageCount; pdfState.builtAt = result.pdf_built_at || new Date().toISOString();
          lastSuccessfulBuiltAt = pdfState.builtAt; sourceEditedSinceBuild = false; synctexFailed = false;
          say(`编译完成：${result.pdf_path}（${result.pages} 页，${result.duration_ms} 毫秒${reason === 'auto' ? '，自动' : ''}）`);
          let syncIssue = '';
          if (pdfSource.kind === 'current' || reason === 'manual') {
            if (pdfSource.kind !== 'current') resetPdfSource({ kind: 'current' });
            else clearRendered();
            if (await loadLayout() && pdfBuild?.verified === false) {
              syncIssue = pdfBuild.reason || '当前 PDF 的源码定位尚未核验。';
              renderDiagnostics({ ...result, syncUnverified: true, warnings: [...new Set([...(result.warnings || []), syncIssue])] });
            }
          }
          if (result.version) { project.reading_project_id = result.version.reading_project_id; void versions?.refresh(); void onVersionSaved(result.version); }
          if (syncIssue || result.version_error) say([syncIssue, result.version_error].filter(Boolean).join(' · '), true);
        } else {
          if (reason === 'auto') {
            autoFailCount += 1;
            autoPaused = true;
            if (autoFailCount >= 3) autoCircuitOpen = true;
          }
          if (pdfUpdated) {
            pdfState.status = 'built-with-errors';
            pdfState.builtAt = result.pdf_built_at || new Date().toISOString();
            pdfState.pageCount = result.pages || pageCount;
            try {
              if (pdfSource.kind === 'current' || reason === 'manual') {
                if (pdfSource.kind !== 'current') resetPdfSource({ kind: 'current' });
                else clearRendered();
                if (result.pdf_path || result.pages) await loadLayout();
                pdfState.pageCount = pageCount || pdfState.pageCount;
              }
            } catch (previewError) {
              warningsAppendPreviewFailure(result, previewError);
            }
          } else if (pageCount > 0 || rendered.size > 0 || project.pdf_present) {
            pdfState.status = 'stale-previous-good';
            pdfState.builtAt = lastSuccessfulBuiltAt || result.pdf_built_at || pdfState.builtAt;
            pdfState.pageCount = pdfState.pageCount || pageCount;
          } else {
            pdfState.status = 'none';
            setPreviewMessage('首次编译未生成 PDF。请根据下方编译诊断修正错误后重新编译。');
          }
          const failure = result.timed_out ? '编译超时，已停止。'
            : result.exit_code === 0 ? (result.warnings?.[0] || '编译未生成新的可读 PDF。')
            : `编译失败（退出码 ${result.exit_code}）。请看编译日志。`;
          const pdfNote = pdfState.status === 'built-with-errors' ? ' 已生成部分预览 PDF。' : pdfState.status === 'stale-previous-good' ? ' 保留上次成功编译的 PDF。' : '';
          const autoNote = autoCircuitOpen ? ' 自动编译连续失败 3 次，已暂停自动编译。' : autoPaused ? ' 自动编译已暂停，可点击「恢复自动编译」。' : '';
          say(failure + pdfNote + autoNote, true);
        }
      } catch (error) {
        buildState.phase = 'stopped'; buildState.exitCode = null;
        lastBuildOk = false;
        if (reason === 'auto') { autoFailCount += 1; autoPaused = true; if (autoFailCount >= 3) autoCircuitOpen = true; }
        if (pageCount > 0 || rendered.size > 0 || project?.pdf_present) {
          pdfState.status = 'stale-previous-good'; pdfState.builtAt = lastSuccessfulBuiltAt || resultTimeFallback();
        } else {
          pdfState.status = 'none';
        }
        renderDiagnostics({ ok: false, errors: [String(error.message || error)], warnings: [], log_tail: '' });
        say(`编译未完成：${error.message}${pdfState.status === 'stale-previous-good' ? '（保留上次预览 PDF）' : ''}`, true);
      } finally {
        compiling = false; compile.disabled = false; compile.textContent = tLocal('编译');
        updateAutoToggle(); updatePdfStatusPill(); updateSynctexStaleChip();
        if (pendingCompile) { pendingCompile = false; scheduleCompile(); }
      }
    }

    function resultTimeFallback() { return lastSuccessfulBuiltAt || pdfState.builtAt || new Date().toISOString(); }
    function warningsAppendPreviewFailure(result, error) {
      problems.warnings.push({ level: 'warning', message: `部分 PDF 预览载入失败：${error.message || error}`, line: null, file: null, raw: String(error) });
      if (result) renderLogsOverlay();
    }

    compile.addEventListener('click', () => { void compileOnce('manual'); });
    engineSelect.addEventListener('change', () => {
      if (!['xelatex', 'pdflatex', 'lualatex'].includes(engineSelect.value)) { engineSelect.value = settings.latex_engine || 'xelatex'; return; }
      void saveSetting({ latex_engine: engineSelect.value });
    });
    optionStop.addEventListener('change', () => { stopOnFirstError = optionStop.checked; updateStopModeChip(); });
    stopModeChip.addEventListener('click', () => { stopOnFirstError = false; updateStopModeChip(); say('已切回尽量继续编译模式（-f）。'); });
    optionDraft.addEventListener('change', () => { draftMode = optionDraft.checked; updateStopModeChip(); });
    optionAuto.addEventListener('change', () => { if (optionAuto.checked && autoCircuitOpen) resumeAutoCompile(); else void setAutoCompile(optionAuto.checked); });
    optionClean.addEventListener('click', () => { compileOptions.open = false; void compileOnce('manual', { cleanBuild: true }); });

    // Toolbar has overflow-x:auto (clips overflow-y). Portal the options menu to body while open.
    let optionsMenuFloating = false, optionsViewVisibilityObserver = null;
    const optionsMenuDoc = compileOptions.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const optionsMenuWin = optionsMenuDoc?.defaultView || (typeof window !== 'undefined' ? window : null);
    const positionCompileOptionsMenu = () => {
      if (!optionsMenuFloating || !compileOptionsSummary.getBoundingClientRect) return;
      const rect = compileOptionsSummary.getBoundingClientRect();
      const width = Math.max(236, compileOptionsMenu.offsetWidth || 236);
      const height = compileOptionsMenu.offsetHeight || 180;
      const vw = optionsMenuWin?.innerWidth || 1024, vh = optionsMenuWin?.innerHeight || 768;
      const left = Math.max(8, Math.min(vw - width - 8, rect.left));
      let top = rect.bottom + 6;
      if (top + height > vh - 8 && rect.top - height - 6 >= 8) top = rect.top - height - 6;
      compileOptionsMenu.style.left = `${Math.round(left)}px`;
      compileOptionsMenu.style.top = `${Math.round(Math.max(8, top))}px`;
    };
    const closeCompileOptionsMenu = () => { if (compileOptions.open) compileOptions.open = false; };
    const onOptionsOutsidePointer = event => {
      const target = event.target;
      if (!target || compileOptions.contains?.(target) || compileOptionsMenu.contains?.(target)) return;
      closeCompileOptionsMenu();
    };
    const onOptionsKeydown = event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      closeCompileOptionsMenu();
      compileOptionsSummary.focus?.();
    };
    const onToolbarScrollForOptions = () => { if (optionsMenuFloating) positionCompileOptionsMenu(); };
    const unfloatCompileOptionsMenu = () => {
      if (!optionsMenuFloating) return;
      optionsMenuFloating = false;
      optionsMenuDoc.removeEventListener('pointerdown', onOptionsOutsidePointer, true);
      optionsMenuDoc.removeEventListener('keydown', onOptionsKeydown, true);
      optionsMenuWin?.removeEventListener('resize', closeCompileOptionsMenu);
      toolbar.removeEventListener('scroll', onToolbarScrollForOptions);
      optionsViewVisibilityObserver?.disconnect();
      optionsViewVisibilityObserver = null;
      compileOptionsMenu.classList.remove('latex-compile-options-floating');
      compileOptionsMenu.style.removeProperty('left');
      compileOptionsMenu.style.removeProperty('top');
      compileOptions.appendChild(compileOptionsMenu);
    };
    compileOptions.addEventListener('toggle', () => {
      if (!optionsMenuDoc?.body || !optionsMenuWin || typeof compileOptionsSummary.getBoundingClientRect !== 'function') return;
      if (compileOptions.open && !optionsMenuFloating) {
        optionsMenuFloating = true;
        optionsMenuDoc.body.appendChild(compileOptionsMenu);
        compileOptionsMenu.classList.add('latex-compile-options-floating');
        positionCompileOptionsMenu();
        optionsMenuDoc.addEventListener('pointerdown', onOptionsOutsidePointer, true);
        optionsMenuDoc.addEventListener('keydown', onOptionsKeydown, true);
        optionsMenuWin.addEventListener('resize', closeCompileOptionsMenu);
        toolbar.addEventListener('scroll', onToolbarScrollForOptions, { passive: true });
        if (typeof optionsMenuWin.MutationObserver === 'function') {
          optionsViewVisibilityObserver = new optionsMenuWin.MutationObserver(() => { if (view.hidden || view.classList?.contains('latex-hidden')) closeCompileOptionsMenu(); });
          optionsViewVisibilityObserver.observe(view, { attributes: true, attributeFilter: ['hidden', 'class'] });
        }
      } else if (!compileOptions.open && optionsMenuFloating) unfloatCompileOptionsMenu();
    });
    autoResume.addEventListener('click', () => resumeAutoCompile());

    // ---- versions -----------------------------------------------------------------
    async function showDiff() {
      if (!project) return;
      if (dirty) await flush('manual');
      setTab('version', 'compiled');
      try {
        const result = await api('latex_diff', { id: project.id, path: file || project.main_path, from_revision: 'previous', to_revision: 'current' });
        diff.textContent = result.changed ? result.diff : '与上一版没有差异。';
        say(result.changed ? `与上一版对比：+${result.added} / -${result.removed}${result.truncated ? '（已截断）' : ''}` : '与上一版没有差异。');
      } catch (error) {
        diff.textContent = `无法对比：${error.message}`;
        say(`无法对比：${error.message}`, true);
      }
    }
    diffOpen.addEventListener('click', () => void showDiff());
    compareRun.addEventListener('click', async () => {
      const other = compareSelect.value;
      if (!project || !other) { say('请选择另一个项目再对比。', true); return; }
      closeMenu(); setTab('version', 'compiled');
      try {
        const result = await api('latex_compare', { a: project.id, b: other, path: file || undefined });
        diff.textContent = result.changed ? result.diff : '两个项目在这一文件上没有差异。';
        say(result.changed ? `与其他项目对比：+${result.added} / -${result.removed}` : '两个项目在这一文件上没有差异。');
      } catch (error) {
        diff.textContent = `无法对比：${error.message}`;
        say(`无法对比：${error.message}`, true);
      }
    });

    projectSelect.addEventListener('change', () => void selectProject(projectSelect.value));
    locationPick.addEventListener('click', async () => {
      const id = project?.id, epoch = generation;
      if (!id || switching || compiling || gitBusy) return;
      locationPick.disabled = true;
      try {
        const picked = await api('latex_ws_pick_folder', {});
        if (id !== project?.id || epoch !== generation || disposed) return;
        if (picked.cancelled) say('没有选择文件夹。');
        else { locationRoot.value = cleanPastedPath(picked.path); locationRoot.title = locationRoot.value; locationRoot.focus(); }
      } catch (error) { if (id === project?.id && epoch === generation) say(`无法打开文件夹选择对话框：${error.message}`, true); }
      finally { locationPick.disabled = !project; }
    });
    async function pickMainFile(input, button, boundProject = false) {
      const id = project?.id, epoch = generation;
      if (boundProject && (!id || switching || compiling)) return;
      button.disabled = true;
      try {
        const picked = await api('latex_ws_pick_tex', {});
        if (disposed || (boundProject && (id !== project?.id || epoch !== generation))) return;
        if (picked.cancelled) say('没有选择主文件。');
        else { input.value = cleanPastedPath(picked.path); input.title = input.value; input.focus(); }
      } catch (error) { if (!disposed && (!boundProject || id === project?.id && epoch === generation)) say(`无法打开主文件选择对话框：${error.message}`, true); }
      finally { button.disabled = boundProject && !project; }
    }
    locationMainPick.addEventListener('click', () => void pickMainFile(locationMain, locationMainPick, true));
    newMainPick.addEventListener('click', () => void pickMainFile(newMain, newMainPick));
    locationRoot.addEventListener('input', () => { locationRoot.title = locationRoot.value; });
    locationRoot.addEventListener('change', () => { locationRoot.value = cleanPastedPath(locationRoot.value); locationRoot.title = locationRoot.value; });
    locationMain.addEventListener('input', () => { locationMain.title = locationMain.value; });
    locationMain.addEventListener('change', () => { locationMain.value = cleanPastedPath(locationMain.value); locationMain.title = locationMain.value; });
    locationSave.addEventListener('click', async () => {
      const root = cleanPastedPath(locationRoot.value), main = cleanPastedPath(locationMain.value) || cleanPastedPath(project?.main_path || ''), id = project?.id;
      locationRoot.value = root; locationMain.value = main; locationRoot.title = root; locationMain.title = main;
      if (!id || switching || compiling || gitBusy) return;
      if (!root || !main) { say('请填写项目文件夹和主文件路径。', true); return; }
      if (ai.busy || ai.proposal) { say('DSH 写作正在运行或有待处理的修改提案；请先完成或放弃。', true); return; }
      const previousDisabled = editor.disabled;
      switching = true; editor.disabled = true; locationRoot.disabled = locationMain.disabled = locationPick.disabled = locationMainPick.disabled = locationSave.disabled = true; mainSelect.disabled = true; compile.disabled = true;
      let changed = false;
      try {
        if (!await savedBeforeLeaving(true) || id !== project?.id || disposed) return;
        cancelTranslation(); cancelReads(); generation += 1;
        const result = await api('latex_project_update', { id, root, main_path: main });
        if (disposed || id !== project?.id) return;
        project = result.project; projects = projects.map(item => item.id === id ? project : item);
        chapterScope = null; outlineList.textContent = '';
        changed = true; syncLocationFields(); resetProjectVersions(); resetMedia(); mediaList.textContent = '';
        resetPdfSource({ kind: 'current' });
        errors.textContent = ''; diagnosticsToggle.hidden = true; setDiagnosticsOpen(false);
        resetBuildChannels({ keepPdf: Boolean(project.pdf_present) });
        reviewer?.reset(); formulas?.clear(); formulas?.close(); pdfBuild = null; updateSyncHint();
        file = null; revision = null; editor.value = ''; editor.disabled = true;
        page = 1; pageGeometry = []; setPreviewMessage('读取项目…');
        await loadTree();
        if (!await openFile(project.main_path, { duringSwitch: true })) throw new Error('主文件未能载入');
        if (project.pdf_present) await loadLayout(); else setPreviewMessage('这个主入口还没有 PDF；点「编译」生成。');
        lastBuildOk = project.pdf_present ? true : null; autoPaused = false; updateAutoToggle();
        say(`已更新项目位置：${project.main_path}`); void reviewer?.refresh();
      } catch (error) {
        if (!disposed) say(changed ? `项目位置已更新，但读取失败：${error.message}。可刷新项目导航。` : `项目位置未修改：${error.message}`, true);
      } finally {
        switching = false; locationRoot.disabled = locationMain.disabled = locationPick.disabled = locationMainPick.disabled = locationSave.disabled = !project; mainSelect.disabled = compile.disabled = project?.exists === false;
        if (!changed) editor.disabled = previousDisabled;
      }
    });
    createRun.addEventListener('click', async () => {
      const name = createName.value.trim();
      if (!name) { say('请填写项目名称。', true); return; }
      createRun.disabled = true;
      try {
        const created = await api('latex_ws_create', { name, starter: createStarter.checked });
        createName.value = '';
        closeMenu();
        await refreshProjects(created.project.id);
        await selectProject(created.project.id);
        say(created.existing ? `这个项目已经在库里：${created.project.root}` : `已新建 ${created.dir}${created.sync?.changed ? '，并加入数据同步服务' : ''}`);
        if (created.sync && created.sync.changed === false && created.sync.reason) say(`项目已创建；未加入同步：${created.sync.reason}`, true);
      } catch (error) {
        say(`新建失败：${error.message}`, true);
      } finally { createRun.disabled = false; }
    });
    newPick.addEventListener('click', async () => {
      newPick.disabled = true;
      try {
        const picked = await api('latex_ws_pick_folder', {});
        if (picked.cancelled) say('没有选择文件夹。');
        else { newRoot.value = picked.path; newRoot.focus(); }
      } catch (error) {
        say(`无法打开文件夹选择对话框：${error.message}`, true);
      } finally { newPick.disabled = false; }
    });
    newSubmit.addEventListener('click', async () => {
      const root = newRoot.value.trim();
      if (!root) { say('请填写项目文件夹的绝对路径。', true); return; }
      try {
        const created = await api('latex_project_create', { root, ...(newMain.value.trim() ? { main_path: newMain.value.trim() } : {}), ...(newTitle.value.trim() ? { title: newTitle.value.trim() } : {}), create_missing: newStarter.checked });
        newRoot.value = ''; newMain.value = ''; newTitle.value = ''; closeMenu();
        await refreshProjects(created.project.id);
        await selectProject(created.project.id);
        say(`已登记 ${created.project.root}`);
      } catch (error) {
        say(`登记失败：${error.message}`, true);
      }
    });
    settingStarter.addEventListener('change', () => void saveSetting({ latex_starter: settingStarter.checked }));
    settingEngine.addEventListener('change', () => void saveSetting({ latex_engine: settingEngine.value }));
    editorFont.addEventListener('change',()=>void saveSetting({latex_editor_font:editorFont.value}));
    editorFontSize.addEventListener('change',()=>{
      const value=Number(editorFontSize.value);
      if(!Number.isSafeInteger(value)||value<10||value>28){editorFontSize.value=String(settings.latex_editor_font_size);say('写作字号请输入 10–28 的整数。',true);return;}
      void saveSetting({latex_editor_font_size:value});
    });
    fontSmaller.addEventListener('click',()=>void saveSetting({latex_editor_font_size:Math.max(10,settings.latex_editor_font_size-1)}));
    fontLarger.addEventListener('click',()=>void saveSetting({latex_editor_font_size:Math.min(28,settings.latex_editor_font_size+1)}));
    settingBackground.addEventListener('change',()=>void saveSetting({latex_editor_background:settingBackground.value}));
    backgroundReset.addEventListener('click',()=>void saveSetting({latex_editor_background:'theme'}));
    settingLineHeight.addEventListener('change',()=>void saveSetting({latex_editor_line_height:settingLineHeight.value}));
    settingTheme.addEventListener('change', () => void saveSetting({ latex_theme: settingTheme.value }));
    settingPathFont.addEventListener('change', () => void saveSetting({ latex_path_font: settingPathFont.value }));
    settingAccent.addEventListener('change', () => {
      if (settingAccent.value === 'custom') { settingAccentColor.hidden = false; settingAccentColor.focus(); }
      else void saveSetting({ latex_accent: settingAccent.value });
    });
    settingAccentColor.addEventListener('change', () => void saveSetting({ latex_accent: settingAccentColor.value }));
    function setAutoCompile(enabled) {
      if (!enabled) autoCircuitOpen = false;
      void saveSetting({ latex_auto_compile: enabled });
      scheduleCompile();
      updateAutoToggle();
    }
    settingAuto.addEventListener('change', () => { void setAutoCompile(settingAuto.checked); });
    autoToggle.addEventListener('click', () => {
      if (autoCircuitOpen || (autoPaused && settings.latex_auto_compile !== false)) resumeAutoCompile();
      else void setAutoCompile(settings.latex_auto_compile === false);
    });

    // ---- DSH questions and co-writing ----------------------------------------------
    const ai = { available: false, busy: false, models: [], proposal: null, checked: false, lastRoute: null, entries: [] };
    let aiRequest = 0, aiAbort = null;
    function aiOwner(path = file) { return { id: project?.id, main: project?.main_path, root: project?.root, binding_generation: project?.binding_generation, epoch: generation, path }; }
    function ownsAi(owner) { return !disposed && !view.hidden && owner.id === project?.id && owner.main === project?.main_path && owner.root === project?.root && owner.binding_generation === project?.binding_generation && owner.epoch === generation; }
    function showCollaboration(owner = aiOwner()) {
      if (!ownsAi(owner)) return;
      const proposal = ai.proposal;
      reviewer?.setCollaboration(ai.entries, owner, proposal ? { noteId: proposal.review_note?.id, created: proposal.created, element: proposalBox } : null);
    }
    function rememberCollaboration(entry, owner) {
      if (!entry || !ownsAi(owner)) return;
      const identity = value => JSON.stringify([value.kind, value.created, value.review_note?.id, value.review_note?.version, value.question, value.summary]);
      ai.entries = [entry, ...ai.entries.filter(value => identity(value) !== identity(entry))].slice(0, 4); showCollaboration(owner);
    }

    function updateRetrievalScope() {
      retrievalPublicOptions.hidden = !retrievalPublic.checked;
      retrievalQueries.disabled = !retrievalPublic.checked;
    }
    function clearPublicRetrieval() { retrievalPublic.checked = false; retrievalQueries.value = ''; updateRetrievalScope(); }
    function requestRetrieval() {
      const queries = retrievalPublic.checked ? retrievalQueries.value.split(/\r\n|\r|\n/).map(line => line.trim()).filter(Boolean) : [];
      if (retrievalPublic.checked && !queries.length) throw new Error('请在检索设置中填写本次公开检索词，或关闭公开学术检索。');
      if (queries.length > 3 || queries.some(query => query.length > 200 || /[\x00-\x1f\x7f]/.test(query) || !/[\p{L}\p{N}]/u.test(query))) throw new Error('公开检索词最多 3 行，每行 200 字，须包含文字或数字。');
      return { project: retrievalProject.checked, public_queries: queries };
    }
    retrievalPublic.addEventListener('change', () => {
      if (!retrievalPublic.checked) { clearPublicRetrieval(); return; }
      updateRetrievalScope(); retrievalQueries.focus();
    });
    updateRetrievalScope();

    function aiSelection() {
      const start = editor.selectionStart, end = editor.selectionEnd;
      if (typeof start !== 'number' || typeof end !== 'number' || end <= start) return undefined;
      const value = editor.value.slice(start, end);
      return value.trim() ? value : undefined;
    }
    let translationConfig = null, translationProject = null, translationRevision = null, translationLoad = 0, translationBusy = false, translationRequest = 0, translationAbort = null;
    function cancelTranslation() { ++translationRequest; translationAbort?.abort(); translationAbort = null; translationBusy = false; sourceTranslate.disabled = false; translateResults.hidden = true; translateBody.textContent = ''; }
    translateClose.addEventListener('click', () => { cancelTranslation(); sourceTranslate.focus(); });
    const translationKey = id => `reader:latex-translation-${id}`;
    async function loadTranslationSettings() {
      const id = project?.id, ticket = ++translationLoad; if (!id) { translateSave.disabled = true; return false; }
      translateSave.disabled = true;
      try {
        const [global, record] = await Promise.all([api('language_settings_get', {}), api('state_get', { key: translationKey(id) })]);
        if (ticket !== translationLoad || project?.id !== id || disposed) return false;
        translationConfig = record.value || { model: null, prompt: '' }; translationProject = id; translationRevision = record.revision;
        translateModel.textContent = ''; const automatic = make('option', '', '跟随语言工具设置'); automatic.value = ''; translateModel.append(automatic);
        const options = Array.isArray(global.models) ? global.models : [];
        const groups = new Map();
        for (const model of options) {
          if (!groups.has(model.provider)) { const group = make('optgroup'); group.label = model.provider; groups.set(model.provider, group); translateModel.append(group); }
          const candidate = /(?:flash|mini|nano|small|lite|haiku)/i.test(`${model.id} ${model.name || ''}`);
          const option = make('option', '', `${model.name || model.id}${candidate ? ' · 轻量候选' : ''}`);
          option.value = JSON.stringify({ provider: model.provider, model: model.id }); groups.get(model.provider).append(option);
        }
        const selected = translationConfig.model ? JSON.stringify(translationConfig.model) : '';
        if (selected && !options.some(model => JSON.stringify({ provider: model.provider, model: model.id }) === selected)) {
          const missing = make('option', '', `${translationConfig.model.provider} / ${translationConfig.model.model}（当前不可用）`); missing.value = selected; translateModel.append(missing);
        }
        translateModel.value = selected; translateTarget.value = ['auto', 'zh-CN', 'en'].includes(translationConfig.target_language) ? translationConfig.target_language : ''; translatePrompt.value = translationConfig.prompt || ''; translateSave.disabled = false; return true;
      } catch (error) { if (ticket === translationLoad) say(`翻译设置读取失败：${error.message}`, true); return false; }
    }
    translateSave.addEventListener('click', async () => {
      const id = project?.id; if (!id || translationProject !== id) return;
      let model = null; try { if (translateModel.value) model = JSON.parse(translateModel.value); } catch { say('请选择可用模型。', true); return; }
      const value = { model, target_language: ['auto', 'zh-CN', 'en'].includes(translateTarget.value) ? translateTarget.value : null, prompt: translatePrompt.value }; translateSave.disabled = true;
      try { const record = await api('state_put', { key: translationKey(id), value, expected_revision: translationRevision }); if (id !== project?.id) return; translationConfig = value; translationRevision = record.revision; say('本项目翻译设置已保存。'); }
      catch (error) { say(`翻译设置未保存；输入仍保留：${error.message}`, true); }
      finally { translateSave.disabled = false; }
    });
    sourceTranslate.addEventListener('click', async () => {
      if (translationBusy || !project || !file) return;
      const id = project.id, path = file, epoch = generation, sourceTicket = fileRequest, start = editor.selectionStart, end = editor.selectionEnd, selection = aiSelection();
      if (!selection) { say('请先在源码中选择要翻译的文字。', true); return; }
      if (selection.length > 8000) { say('选文超过 8000 字符，请缩小范围。', true); return; }
      const ticket = ++translationRequest; translationAbort = new AbortController();
      translationBusy = true; sourceTranslate.disabled = true; translateResults.hidden = false;
      translateHeading.textContent = '选文译文'; translateBody.textContent = '正在翻译所选源码草稿…';
      try {
        if (translationProject !== id && !await loadTranslationSettings()) throw new Error('无法读取翻译设置。');
        if (ticket !== translationRequest || project?.id !== id || file !== path || generation !== epoch || fileRequest !== sourceTicket) return;
        const result = await api('latex_ai_translate', { id, path, selection, ...(['auto', 'zh-CN', 'en'].includes(translationConfig?.target_language) ? { target_language: translationConfig.target_language } : {}), ...(translationConfig?.model ? { model_override: translationConfig.model } : {}), ...(translationConfig?.prompt ? { prompt: translationConfig.prompt } : {}) }, { signal: translationAbort.signal });
        if (ticket !== translationRequest || project?.id !== id || file !== path || generation !== epoch || fileRequest !== sourceTicket || disposed) return;
        translateHeading.textContent = `选文译文 · 来源为编辑草稿${editor.value.slice(start, end) !== selection ? '（源码已变化）' : ''}`;
        translateBody.textContent = ''; translateBody.append(make('p', '', result.answer), make('small', '', `${result.model.provider} / ${result.model.model} · ${result.prompt_version}`));
        const original = make('details'); original.append(make('summary', '', '查看送译原文'), make('p', '', selection)); translateBody.append(original);
        const copy = make('button', 'button subtle', '复制译文'); copy.type = 'button'; copy.addEventListener('click', () => { if (!window.navigator?.clipboard) { say('复制不可用，请选择译文复制。', true); return; } void window.navigator.clipboard.writeText(result.answer).then(() => say('译文已复制。'), error => say(`复制失败：${error.message}`, true)); }); translateBody.append(copy);
      } catch (error) { if (ticket === translationRequest && project?.id === id && file === path && error.name !== 'AbortError') translateBody.textContent = `翻译失败：${error.message}`; }
      finally { if (ticket === translationRequest) { translationAbort = null; translationBusy = false; sourceTranslate.disabled = false; } }
    });
    function aiRoute() {
      const choice = ai.models[Number(aiModel.value)];
      if (!choice) return {};
      return { provider: choice.provider, model: choice.id, ...(choice.reasoningEffort ? { reasoningEffort: choice.reasoningEffort } : {}) };
    }
    function aiBusy(on) {
      ai.busy = on;
      aiModel.disabled = on; aiAccept.disabled = on; aiDiscard.disabled = on;
    }
    function cancelAiRun({ quiet = false } = {}) {
      if (!aiAbort) return false;
      const active = aiAbort; aiAbort = null; ++aiRequest; active.abort(); aiBusy(false);
      reviewer?.cancelCollaboration?.(quiet ? '' : '已停止这条批注的 DSH 操作。');
      return true;
    }
    function resetAiState() {
      cancelAiRun({ quiet: true }); ++aiRequest; aiBusy(false);
      ai.entries = []; ai.proposal = null; ai.checked = false;
      renderProposal(); aiStatusLine.hidden = true; clearPublicRetrieval();
    }
    function appendRetrieval(container, retrieval) {
      const details = window.PaperLatexReview?.retrievalDetails?.(retrieval);
      if (details) container.append(details);
    }

    async function loadModels() {
      try {
        const result = await api('models');
        ai.models = (Array.isArray(result) ? result : result.models || []).filter(model => model && (model.id || model.model) && model.provider);
        aiModel.textContent = '';
        if (!ai.models.length) { const option = make('option', '', '没有可用模型'); option.value = ''; aiModel.append(option); return; }
        const providers = new Map();
        ai.models.forEach((model, index) => {
          if (!providers.has(model.provider)) { const group = make('optgroup'); group.label = model.provider; providers.set(model.provider, group); aiModel.append(group); }
          const option = make('option', '', model.name || model.id);
          option.value = String(index); providers.get(model.provider).append(option);
        });
        const preferred = ai.models.findIndex(model => `${model.provider}/${model.id}` === ai.lastRoute);
        aiModel.value = String(preferred >= 0 ? preferred : 0);
      } catch {
        ai.models = [];
        const option = make('option', '', '模型列表不可用'); option.value = ''; aiModel.textContent = ''; aiModel.append(option);
      }
    }

    async function aiStatus() {
      if (!project || ai.checked) return;
      const owner = aiOwner(), request = aiRequest;
      const active = () => ownsAi(owner) && request === aiRequest && !ai.busy;
      try {
        const snapshot = await api('latex_ai_status', { id: owner.id });
        if (!active()) return;
        if (!ai.models.length) await loadModels();
        if (!active()) return;
        ai.checked = true; ai.available = true;
        aiStatusLine.hidden = true;
        ai.proposal = snapshot.proposal || null;
        ai.entries = Array.isArray(snapshot.entries) ? snapshot.entries : [];
        renderProposal();
      } catch (error) {
        if (!active()) return;
        ai.available = false;
        aiStatusLine.textContent = error.code === 'LATEX_AI_INVALID' ? '当前主机未连接 DSH 模型服务' : error.message;
        aiStatusLine.hidden = false;
      }
    }

    function renderProposal() {
      const proposal = ai.proposal;
      aiProposal.textContent = '';
      proposalBox.hidden = !proposal;
      if (!proposal) { detachedProposal.hidden = true; showCollaboration(); return; }
      aiProposal.append(make('strong', 'latex-review-author', `${proposal.model.provider}/${proposal.model.model} · 修改提案（待确认）`), make('p', 'latex-ai-summary', `${proposal.summary} · 目标源码 ${proposal.path} · ${proposal.replacements.length} 处改动`));
      const list = make('ul', 'latex-ai-replacements');
      for (const { find, replace } of proposal.replacements.slice(0, 20)) {
        const item = make('li');
        item.append(make('del', '', find), make('ins', '', replace));
        list.append(item);
      }
      aiProposal.append(list);
      if (proposal.notes) aiProposal.append(make('p', 'latex-ai-notes', proposal.notes));
      appendRetrieval(aiProposal, proposal.retrieval);
      showCollaboration();
    }

    async function aiRun(kind, note) {
      if (ai.busy || !project || switching || view.hidden || disposed || (kind === 'propose' && !file)) return false;
      if (kind === 'propose' && ai.proposal) {
        throw new Error(detachedProposal.hidden ? '请在对应批注下接受或放弃当前提案。' : '请在「设置」中接受或放弃待处理的旧提案。');
      }
      if (kind === 'propose' && (dirty || saving || pendingConflict)) throw new Error('请先保存当前源码。');
      const value = kind === 'ask' ? '请根据这条已保存批注与原引用，回答其中的问题并解释相关内容。' : '请依据这条已保存批注，为指定的当前源码提出必要修改；保留原意、引文与证据强度，不猜测旧 PDF 的源码位置。';
      const retrieval = requestRetrieval();
      const owner = aiOwner(note.anchor.kind === 'source' ? note.anchor.path : file), request = ++aiRequest;
      const args = { id: owner.id, ...(kind === 'propose' || note.anchor.kind === 'source' ? { path: owner.path } : {}), review_note: { id: note.id, version: note.version }, ...aiRoute(), retrieval };
      const controller = new AbortController(); aiAbort = controller;
      if (retrieval.public_queries.length) clearPublicRetrieval();
      aiBusy(true);
      try {
        if (kind === 'ask') {
          const result = await api('latex_ai_ask', { ...args, question: value }, { signal: controller.signal });
          if (!ownsAi(owner) || request !== aiRequest) return false;
          rememberCollaboration(result.entry, owner);
        } else {
          const result = await api('latex_ai_propose', { ...args, instruction: value }, { signal: controller.signal });
          if (!ownsAi(owner) || request !== aiRequest) return false;
          rememberCollaboration(result.entry, owner);
          if (!result.changed) {
            ai.proposal = null; renderProposal(); say('模型认为不需要改动。');
          } else {
            ai.proposal = { ...result.proposal, retrieval: result.proposal.retrieval ?? result.entry?.retrieval }; renderProposal();
          }
        }
        return true;
      } catch (error) {
        if (!ownsAi(owner) || request !== aiRequest) return false;
        throw error;
      } finally {
        if (ownsAi(owner) && request === aiRequest) { aiAbort = null; aiBusy(false); }
      }
    }

    async function aiAcceptProposal() {
      if (ai.busy || !ai.proposal) return;
      if (dirty || saving || pendingConflict || reviewer?.hasDraft()) { say('请先保存或取消当前源码和批注草稿，再接受提案。', true); return; }
      const owner = aiOwner(ai.proposal.path), pending = ai.proposal, request = ++aiRequest;
      aiBusy(true); say('正在写入…');
      try {
        const result = await api('latex_ai_accept', { id: owner.id, proposal_id: pending.id });
        if (!ownsAi(owner)) return;
        rememberCollaboration(result.entry, owner);
        ai.proposal = null; renderProposal();
        if (!await openFile(owner.path, { force: true })) { if(ownsAi(owner))say('提案已写入；本窗口还有未保存内容，请保留草稿并处理保存冲突。', true);return; }
        if (!ownsAi(owner)) return;
        setSaveState('已接受 AI 建议', 'saved');void rememberProject(true);
        say(`已写入（${result.origin}）：${result.written.bytes} 字节`);
        scheduleCompile();
      } catch (error) {
        if (!ownsAi(owner)) return;
        if (error.code === 'STATE_CONFLICT' && error.current) {
          pendingConflict = { path: error.current.path, content: editor.value, current: error.current };
          conflictText.textContent = '提案基于的版本已经变了：请载入最新内容后重新生成提案。';
          conflictBar.hidden = false;
          say('文件已被改动，提案没有写入。', true);
        } else say(`接受提案失败：${error.message}`, true);
      } finally { if (ownsAi(owner) && request === aiRequest) aiBusy(false); }
    }

    aiAccept.addEventListener('click', () => void aiAcceptProposal());
    aiDiscard.addEventListener('click', async () => {
      if (ai.busy || !ai.proposal) return;
      const owner = aiOwner(), pending = ai.proposal, request = ++aiRequest; aiBusy(true);
      try { const result = await api('latex_ai_discard', { id: owner.id, proposal_id: pending.id }); if (!ownsAi(owner)) return; rememberCollaboration(result.entry, owner); }
      catch(error) { if(ownsAi(owner))say(`提案未能放弃：${error.message}`,true);return; }
      finally { if(ownsAi(owner) && request === aiRequest)aiBusy(false); }
      ai.proposal = null; renderProposal(); say('已放弃这份提案');
    });

    const onWorkspaceShortcut = event => {
      if (event.__paperLatexShortcut || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      if (view.hidden || !document.body.classList.contains('latex-focused')) return;
      const target = event.target;
      if (document.querySelector?.('dialog[open]') || target?.closest?.('dialog[open]')) return;
      if (event.key === 'F8') {
        event.preventDefault(); event.__paperLatexShortcut = true;
        void nextProblem(event.shiftKey ? -1 : 1);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && String(event.key || '').toLowerCase() === 'm') {
        if ((target && target.tagName === 'INPUT') || target?.tagName === 'SELECT') return;
        event.preventDefault(); event.__paperLatexShortcut = true;
        setFocusMode(!focusMode);
        return;
      }
      if (event.key === 'Escape') {
        if (!peekBar.hidden) { closeDiagnosticPeek(true); return; }
        if (focusMode && errors.hidden && menu.hidden && sourceToolsMenu.hidden) setFocusMode(false);
      }
    };
    view.addEventListener('keydown', onWorkspaceShortcut);
    document.addEventListener('keydown', onWorkspaceShortcut);

    view.addEventListener('keydown', event => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') { event.preventDefault(); void flush('manual'); }
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey && ['i', 't'].includes(event.key.toLowerCase()) && !writingContext().blocked) {
        event.preventDefault(); event.key.toLowerCase() === 'i' ? writingTools?.figure({ templateOnly: true }) : writingTools?.table();
      }
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey && event.key === 'Enter' && editorWrap.contains(event.target)) {
        event.preventDefault(); insertNativeNote('% TODO: ');
      }
      if (event.key === 'Escape') { closeSourceTools(); clearPdfSelection(); }
    });

    /** Enter the workspace: the page becomes the surface, library hidden like the board's focus. */
    async function open(preferred) {
      const intent = ++openRequest, valid = () => intent === openRequest && !disposed;
      if (switching || compiling || gitBusy) return false;
      try {
        if (settingsRevision === null) await loadSettings();
        if(!memoryLoaded)await loadMemory();
        if (!valid()) return false;
        if (!await refreshProjects(preferred, valid) || !valid()) return false;
        const wanted = preferred || (project?.id && projects.some(item => item.id === project.id) ? project.id : null) || (projects.some(item=>item.id===projectMemory.last_project)?projectMemory.last_project:null) || projectMemory.favorites.find(item=>projects.some(p=>p.id===item.id))?.id || projects[0]?.id;
        if ((project || !view.hidden) && !await savedBeforeLeaving(true)) { projectSelect.value = project?.id || ''; return false; }
        if (!valid()) return false;
        glossaryJob = dictionaryJob = null; void loadSpelling();
        view.hidden = false;
        document.body.classList.add('latex-focused');
        setTab('pdf');
        syncNarrowNavigator();
        if (userPreferredRail) showRail(true);
        else showRail(false);
        void refreshWorkspace();
        if (wanted) await selectProject(wanted);
        else { project = null; await renderEmpty(); }
        return valid() && (!wanted || currentContext()?.id === wanted);
      } catch (error) {
        if (valid()) { say(`无法打开 LaTeX 项目：${error.message}`, true); if (view.hidden) toast(`无法打开 LaTeX 项目：${error.message}`, true); }
        return false;
      }
    }

    async function close() {
      if (termDialog.open) termDialog.close();
      if (switching || gitBusy) { say('正在更新项目，请稍候再关闭。', true); return; }
      ++openRequest;++projectChoiceRequest;
      clearTimeout(timer); clearTimeout(compileTimer); closeMenu(); resetCitationDialog();
      cancelAiRun();
      if (!await savedBeforeLeaving(true)) return;
      await rememberProject();
      clearPublicRetrieval();
      cancelTranslation();
      projectSearch?.close();
      cancelReads();
      showRail(false, { release: true });
      view.hidden = true;
      document.body.classList.remove('latex-focused');
      notifyContext(true);
    }

    /** Manual annotations and DSH collaboration live in the built-in AI tab. */
    function showRail(open) {
      if (!open) cancelAiRun();
      if (open) { if (layout === 'source') setLayout('split'); setTab('ai'); void reviewer?.refresh(); }
      else if (tab === 'ai') setTab('pdf');
      syncRailToggle();
    }
    function syncRailToggle() { aiToggle.setAttribute('aria-checked', String(tab === 'ai')); }
    aiToggle.addEventListener('click', () => {
      const open = tab !== 'ai';
      userPreferredRail = open;
      showRail(open);
      if (open) void aiStatus();
    });

    back.addEventListener('click', () => void close());
    trigger.addEventListener('click', () => void open());
    const protectDraft = event => { if (dirty || saving || pendingConflict || reviewer?.hasDraft() || writingTools?.hasDraft()) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', protectDraft);
    const saveHiddenPosition=()=>{if(document.hidden)void rememberProject();};
    const saveLeavingPosition=()=>{void rememberProject();};
    document.addEventListener('visibilitychange',saveHiddenPosition);window.addEventListener('pagehide',saveLeavingPosition);
    applySettings(DEFAULT_SETTINGS, null);
    setNav('outline');
    setTab('pdf');
    lineNumbers();
    void renderEmpty();

    const unsubscribeI18n = window.PaperI18n?.onChange?.(() => {
      if (disposed) return
      updateStopModeChip(); updateAutoToggle(); updatePdfStatusPill()
      compile.textContent = compiling ? tLocal('编译中…') : tLocal('编译')
      if (project) mainLabel.textContent = tLocal('编译：{path}', { path: project.main_path || tLocal('未设置') })
      if (lastSaveStateText) setSaveState(lastSaveStateText, saveState.dataset.state || '')
      updateSyncHint()
    }) || null
    return {
      open, close, showVersion, showCurrentPdf,
      isOpen: () => !view.hidden,
      current: currentContext,
      refresh: () => open(project?.id),
      /** Used by the acceptance fixture to drive the surface without a real keyboard. */
      testHooks: {
        setProject: id => selectProject(id),
        type: text => { sourceEditedSinceBuild = true; editor.value = text; dirty = true; lineNumbers(); setSaveState('未保存', 'dirty'); updateSyncHint(); return flush('manual'); },
        flush: () => flush('manual'),
        openFile,
        gotoSource,
        openMedia,
        renderPage,
        loadOutline,
        reviewer: () => reviewer,
        compile: (reason, overrides) => compileOnce(reason || 'manual', overrides || {}),
        nextProblem,
        setFocusMode,
        setNarrowSurface,
        syncNarrow: updateNarrowState,
        runRecoveryAction,
        recoveryActions: computeRecoveryActions,
        setTab,
        setEditorMode, setPaneOrder, setLayout,
        showRail,
        railVisible: () => tab === 'ai',
        setSplit: (percent, persist) => setSplit(percent, { persist: persist === true }),
        create: (name, starter) => api('latex_ws_create', { name, starter }),
        attachSync: () => api('latex_ws_sync_attach'),
        status: () => refreshWorkspace(),
        state: () => ({
          project: project?.id || null, file, revision, dirty, pageCount, page, tab, pdfSource: { ...pdfSource }, split: settings.latex_split, editorMode, paneOrder, layout, rail: Boolean(rail), railOpen: tab === 'ai',
          auto: settings.latex_auto_compile !== false, autoPaused, lastBuildOk, root: workspace.root,
          build: { ...buildState }, pdfState: { ...pdfState }, problems: { errors: problems.errors, warnings: problems.warnings, typesetting: problems.typesetting },
          autoFailCount, autoCircuitOpen, stopOnFirstError, draftMode, focusMode, narrow: isNarrow, narrowSurface, problemCursor,
          syncCovered: Boolean(workspace.sync?.covered), conflict: Boolean(pendingConflict),
          ai: { available: ai.available, proposal: ai.proposal?.id || null },
        }),
      },
    dispose() { unsubscribeI18n?.();unfloatCompileOptionsMenu();void rememberProject();clearTimeout(memoryTimer);disposed = true; view.removeEventListener('keydown', onWorkspaceShortcut); document.removeEventListener('keydown', onWorkspaceShortcut); if (termDialog.open) termDialog.close(); resetCitationDialog(); cancelAiRun({ quiet: true }); clearPublicRetrieval(); cancelTranslation(); reviewer?.dispose(); writingTools?.dispose(); formulas?.destroy(); sourceEditor?.destroy(); cancelReads(); clearRendered(); if (mediaUrl) URL.revokeObjectURL(mediaUrl); resizeObserver?.disconnect(); window.removeEventListener('resize', requestResize); window.removeEventListener('beforeunload', protectDraft);document.removeEventListener('visibilitychange',saveHiddenPosition);window.removeEventListener('pagehide',saveLeavingPosition); document.removeEventListener('selectionchange', pdfSelectionChanged); clearTimeout(timer); clearTimeout(compileTimer); clearTimeout(spellTimer); view.hidden = true; document.body.classList.remove('latex-focused'); },
    };
  }

  function cleanPastedPath(value) {
    let text = String(value ?? '').trim()
    while (text.length >= 2 && ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'")))) text = text.slice(1, -1).trim()
    if (/^file:\/\//i.test(text)) {
      let rest = text.replace(/^file:\/\//i, '')
      try { rest = decodeURIComponent(rest) } catch { /* keep undecoded path */ }
      if (/^\/[A-Za-z]:/.test(rest)) rest = rest.slice(1)
      else if (!rest.startsWith('/')) rest = '//' + rest
      text = rest
    }
    return text
  }

  return { create, extractBoldHeadingLines, cleanPastedPath };
})();
