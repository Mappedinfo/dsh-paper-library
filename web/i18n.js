/* Paper Library workbench i18n runtime.
 * Design: Chinese source strings are the canonical keys. In 'zh' mode every function
 * returns its input verbatim (so default Chinese UI and tests never drift). In 'en'
 * mode lookups hit EN dictionary, then bounded template patterns, else fall back to
 * the source text (never a raw key). Live language changes flip marked DOM nodes in
 * place and notify module refreshers without re-fetching data or touching editor text. */
(function (rootScope) {
  'use strict'
  const win = typeof window !== 'undefined' ? window : rootScope
  const doc = win?.document || (typeof document !== 'undefined' ? document : null)

  const EN_DICTIONARY = {
    "保存": "Save", "取消": "Cancel", "关闭": "Close", "确定": "OK",
    "应用": "Apply", "重置": "Reset", "删除": "Delete", "编辑": "Edit",
    "重命名": "Rename", "复制": "Copy", "导出": "Export", "导入": "Import",
    "搜索": "Search", "查找": "Find", "刷新": "Refresh", "重试": "Retry",
    "打开": "Open", "返回": "Back", "新建": "New", "创建": "Create",
    "添加": "Add", "移除": "Remove", "加入": "Add", "移出": "Remove",
    "全部": "All", "全选": "Select all", "清空": "Clear", "撤销": "Undo",
    "重做": "Redo", "展开": "Expand", "收起": "Collapse", "收起提示": "Collapse notice",
    "关闭页面": "Close page", "确认": "Confirm", "提交": "Submit", "下载": "Download",
    "上传": "Upload", "预览": "Preview", "详情": "Details", "设置": "Settings",
    "更多": "More", "返回文献库": "Back to library", "返回 DSH": "Back to DSH", "返回文献列表": "Back to results",
    "未设置": "Not set", "未命名": "Untitled", "无": "None", "是": "Yes",
    "否": "No", "开启": "On", "已完成": "Completed", "进行中": "In progress",
    "已暂停": "Paused", "已保存": "Saved", "未保存": "Unsaved", "正在读取…": "Loading…",
    "加载中…": "Loading…", "处理中…": "Working…", "保存中…": "Saving…", "已保存。": "Saved.",
    "跟随主题": "Follow theme", "跟随 DSH": "Follow DSH", "主题背景": "Theme background", "标准": "Standard",
    "紧凑": "Compact", "宽松": "Relaxed", "LaTeX 工作台": "LaTeX Workbench", "LaTeX 工作台工具栏": "LaTeX workbench toolbar",
    "选择 LaTeX 项目": "Select LaTeX project", "收藏当前项目": "Star this project", "取消收藏当前项目": "Unstar this project", "重试保存位置": "Retry saving position",
    "编译": "Compile", "正在编译…": "Compiling…", "编译主文件": "Main file", "LaTeX 编译引擎": "LaTeX compiler",
    "编译选项": "Compile options", "遇错即停（-halt-on-error）": "Stop on first error (-halt-on-error)", "草稿模式（不渲染图片）": "Draft mode (do not render images)", "自动编译": "Auto-compile",
    "自动编译（停止输入后约 2.5 秒）": "Auto-compile (about 2.5s after typing stops)", "恢复自动编译": "Resume auto-compile", "清除缓存并从头编译": "Clear cache and rebuild from scratch", "遇错即停": "Stop on first error",
    "编译状态": "Build status", "编译日志": "Compile log", "关闭编译日志": "Close compile log", "查看日志": "View log",
    "日志": "Log", "写作字体与字号": "Writing font & size", "写作字体": "Writing font", "写作字号": "Writing font size",
    "字体": "Font", "系统等宽": "System monospace", "等宽": "Monospace", "像素": "Pixel",
    "跟随界面": "Follow UI", "衬线": "Serif", "无衬线": "Sans serif", "在 DSH 侧栏全屏展开 / 退出全屏": "Toggle DSH sidebar fullscreen",
    "工作区视图": "Workspace layout", "窄屏显示区域": "Narrow-screen surface", "编辑模式": "Editing mode", "源码": "Source",
    "所见即所得": "Visual", "并排": "Split", "仅源码": "Source only", "仅 PDF": "PDF only",
    "交换编辑区与预览区左右位置": "Swap source and preview panes", "专注": "Focus", "退出专注": "Exit focus", "侧边导航": "Side navigation",
    "批注与写作": "Notes & AI writing", "自审": "Self-review", "项目与设置": "Project & settings", "项目导航": "Project navigation",
    "刷新项目导航": "Refresh project navigation", "章节": "Outline", "文件": "Files", "媒体": "Media",
    "代码": "Code", "路径": "Paths", "关联": "Related", "编译版本": "Build versions",
    "LaTeX 编译版本": "LaTeX versions", "资料库": "Library", "阅读": "Read", "对话": "Chat",
    "AI": "AI", "翻译": "Translate", "资料": "Info", "检索 Paper Library 文献": "Search Paper Library papers",
    "预览工具": "Preview tools", "PDF 缩放": "PDF zoom", "PDF 显示": "PDF display", "全宽": "Full width", "适宽": "Fit width", "展开 ▾": "Expand ▾", "收起 ▴": "Collapse ▴", "按使用频率自动布局": "Auto-sort by frequency", "紧凑默认显示 3 个": "Default 3 compact tabs", "恢复默认布局": "Reset tab layout", "展开每行": "Columns when expanded", "布局": "Layout", "侧栏": "Sidebar", "浮动": "Float", "建议提问": "Suggested prompts", "换一批": "More ideas", "点击填入草稿": "Click to fill draft", "提示词库与摘要粒度（点选填草稿）": "Prompt library & summary levels (fill draft only)", "模式与提示：本篇 DSH 会话 · 快照写回 · 原生主对话": "Modes & tips: paper DSH session · snapshot write-back · native main chat", "快照发送 · 回复可写回 PDF": "Snapshot send · reply can write back to PDF", "常用问题": "Common questions", "分析模板": "Analysis templates",
    "整页": "Fit page", "单页": "Single page", "双页": "Spread", "双栏": "Two columns",
    "深色 PDF": "Dark PDF", "深色": "Dark", "选择": "Pointer", "指针": "Pointer",
    "高亮": "Highlight", "下划线": "Underline", "删除线": "Strikethrough", "矩形": "Rectangle",
    "框选": "Region", "区域截图": "Capture region", "便笺": "Note", "页便笺": "Page note",
    "高亮已锁定": "Highlight locked", "锁定工具": "Lock tool", "去白边适应": "Smart fit (trim margins)", "从光标行跳到 PDF 对应位置": "Jump from cursor line to PDF (SyncTeX)",
    "上一页": "Previous page", "下一页": "Next page", "上一项": "Previous", "下一项": "Next",
    "翻译选文": "Translate selection", "英文拼写": "English spelling", "插入": "Insert", "文字格式": "Text formatting",
    "调整源码与预览宽度": "Resize source and preview", "媒体预览": "Media preview", "媒体上一页": "Previous media page", "媒体下一页": "Next media page",
    "放大媒体": "Zoom in media", "缩小媒体": "Zoom out media", "源文件": "Source file", "关闭译文": "Close translation",
    "LaTeX 源文件内容": "LaTeX source content", "跳到 PDF": "Go to PDF", "跳到 PDF ↗": "Go to PDF ↗", "关闭诊断提示": "Close diagnostics",
    "代码 | PDF | 日志": "Code | PDF | Log", "项目位置（文件夹）": "Project location (folder)", "选择文件夹…": "Choose folder…", "保存项目位置": "Save project location",
    "新文件夹里主文件不同？展开指定（平时不用改）": "Different main file in the new folder? Expand to specify (usually leave as-is)", "选择 .tex…": "Choose .tex…", "选择主文件…": "Choose main file…", "选择…": "Browse…",
    "路径相对上方项目文件夹；下拉选择后立即保存并打开该文件。日常切换主文件只需在这里选。": "Relative to the project folder above. Picking an entry saves and opens it immediately — use this dropdown for everyday main-file switching.", "可直接复制粘贴文件夹路径（Windows「复制为路径」带的引号或 file:// 链接会自动去掉），也可点「选择文件夹…」；点「保存项目位置」后才生效，只改登记位置，不移动或覆盖文件。": "Paste a folder path directly (quotes from Windows \"Copy as path\" and file:// URLs are cleaned automatically), or click \"Choose folder…\". Changes apply only after \"Save project location\". Registration only — no files are moved or overwritten.", "新位置的主文件路径": "Main file path in the new location", "当前项目文件夹路径（可直接粘贴）": "Current project folder path (paste supported)",
    "版本所属的阅读项目": "Reading project for versions", "关联项目": "Link project", "解除关联": "Unlink", "新建项目（放在插件的论文目录里）": "New project (in the plugin manuscripts folder)",
    "项目名称": "Project name", "写入最小 main.tex": "Write minimal main.tex", "登记已有文件夹（绝对路径，文件留在原处）": "Register existing folder (absolute path, files stay in place)", "主文件路径（可留空自动寻找）": "Main file path (optional, auto-detected)",
    "标题（可留空）": "Title (optional)", "没有 .tex 时写入最小 main.tex": "Write minimal main.tex when missing", "登记": "Register", "提交所选文件": "Commit selected files",
    "提交说明": "Commit message", "当前项目没有可提交的改动。": "No uncommitted changes in this project.", "列表仅显示可选的前 200 项。": "Showing at most the first 200 selectable items.", "全选可见文件": "Select all visible files",
    "该项目的最近提交": "Recent commits for this project", "推送当前分支": "Push current branch", "当前分支未配置远端跟踪分支。": "Current branch has no upstream tracking branch configured.", "当前分支没有提交，或远端配置不支持按分支推送。": "Current branch has no commits, or the remote does not support branch push.",
    "确认推送上述分支": "Confirm pushing the branch above", "推送": "Push", "与其他项目对比同一相对路径": "Compare same relative path with another project", "与其他项目对比": "Compare with project",
    "对比": "Compare", "写作设置": "Writing settings", "编译引擎（全部项目）": "Compiler (all projects)", "LaTeX 编译引擎（全部项目）": "LaTeX compiler (all projects)",
    "工作台配色": "Workbench theme", "LaTeX 工作台配色": "LaTeX workbench theme", "文件路径字体": "File path font", "界面高亮": "Accent color",
    "界面高亮配色": "Accent color", "自定义界面高亮颜色": "Custom accent color", "自定义写作背景": "Custom writing background", "写作背景": "Writing background",
    "写作行距": "Line spacing", "写作外观": "Appearance", "字体和字号在顶部工具栏调整；未安装的字体自动使用本机备用字体。外观仅影响编辑界面，PDF 排版由 LaTeX 源码决定。": "Font family and size are adjusted in the top toolbar; missing fonts fall back to local fonts. Appearance only affects the editor UI — PDF layout is determined by LaTeX source.", "本次检索": "This query scope",
    "只读检索当前项目": "Search current project (read-only)", "为下一次提问或提案启用公开学术检索": "Enable public scholarly search for the next question or proposal", "公开检索词": "Public search query", "一行一个公开检索词，最多 3 行": "One query per line, up to 3 lines",
    "每行最多 200 字。只有这里填写的词会发给 Crossref 和 arXiv，提问、批注和稿件原文不会作为公开检索词。": "Up to 200 characters per line. Only queries typed here are sent to Crossref and arXiv; your question, notes and manuscript text are never used as public queries.", "本项目选文翻译": "Selection translation for this project", "本项目翻译模型": "Project translation model", "本项目翻译目标语言": "Project translation target",
    "本项目翻译补充提示词": "Project translation extra prompt", "保存本项目翻译设置": "Save project translation settings", "本项目补充提示词；留空跟随语言设置": "Extra prompt for this project; leave blank to follow language settings", "模型默认跟随语言设置。标为轻量的名称仅供选择；实际价格与延迟未知。": "Model follows language settings by default. \"Lightweight\" labels are for selection only; actual cost and latency vary.",
    "跟随语言设置": "Follow language settings", "自动识别 · 中英互译": "Auto (Chinese ↔ English)", "译为中文": "Translate to Chinese", "译为英文": "Translate to English",
    "Overleaf 风格 · 纯净浅色": "Overleaf · Pure Light", "Overleaf 风格 · 柔和深色": "Overleaf · Soft Dark", "VS Code · Light Modern": "VS Code · Light Modern", "VS Code · Dark Modern": "VS Code · Dark Modern",
    "Quiet Light · 低干扰": "Quiet Light · Low contrast", "纸色": "Parchment", "夜色": "Midnight", "蓝色": "Blue",
    "青绿": "Teal", "琥珀": "Amber", "紫色": "Purple", "自定义…": "Custom…",
    "编译失败": "Build failed", "编译成功": "Build succeeded", "编译中": "Compiling", "错误": "Errors",
    "错误 (errors)": "Errors", "警告": "Warnings", "警告 (warnings)": "Warnings", "排版": "Typesetting",
    "排版盒": "Box warnings", "含错误构建 · 预览可能不完整": "Built with errors · preview may be incomplete", "上次成功编译": "Last successful build", "上次成功编译的 PDF": "Last good PDF build",
    "预览可能不完整": "Preview may be incomplete", "切换 XeLaTeX 并重新编译": "Switch to XeLaTeX and recompile", "清除辅助缓存并重编": "Clean aux cache and rebuild", "开启遇错即停并重新编译": "Enable stop-on-first-error and recompile",
    "开启遇错即停": "Enable stop on first error", "恢复自动编译（连续 3 次失败后已暂停）": "Resume auto-compile (paused after 3 consecutive failures)", "自动编译已暂停（连续失败）": "Auto-compile paused (3 consecutive failures)", "重试编译": "Retry build",
    "重编": "Rebuild", "重编并刷新": "Rebuild & refresh", "重新编译": "Recompile", "跳到下一个问题": "Next problem",
    "跳到上一个问题": "Previous problem", "定位源码": "Go to source", "跳转到源码行": "Jump to source line", "查看原始日志": "View raw log",
    "展开原始日志尾部": "Show raw log tail", "日志尾部": "Log tail", "显示其余次生错误": "Show remaining cascading errors", "折叠次生错误": "Collapse cascading errors",
    "类型设置": "Typesetting", "问题": "Problems", "问题列表": "Problems list", "筛选": "Filter",
    "该 PDF 没有可点击的批注或链接。": "This PDF has no clickable notes or links.", "请点击编译或等待自动编译生成 PDF。": "Compile or wait for auto-compile to generate a PDF.", "编译后可双击正文定位源码；自审批注保存在审阅副本。": "After compiling, double-click body text to jump to source; self-review notes live in the review copy.", "还没有 PDF；点「编译」生成。": "No PDF yet — click \"Compile\" to build one.",
    "这个主入口还没有 PDF；点「编译」生成。": "This main file has no PDF yet — click \"Compile\" to build it.", "源码已修改，SyncTeX 映射可能过期 · 点击重编": "Source changed — SyncTeX map may be stale · click to rebuild", "SyncTeX 映射可能过期 · 点击重编": "SyncTeX map may be stale · rebuild now", "导入文献库": "Import papers",
    "＋ 导入文献": "+ Import papers", "导入文献": "Import papers", "导入第一篇文献": "Import your first paper", "导出文献库": "Export library",
    "生成 references.bib": "Generate references.bib", "工作台": "Workbench", "文献": "Papers", "数据集": "Datasets",
    "画板": "Boards", "LaTeX 写作": "LaTeX Writing", "百科/词典": "Dictionary & Wiki", "百科／词典": "Dictionary & Wiki",
    "文献库": "Paper Library", "阅读项目": "Reading projects", "阅读项目：": "Reading project:", "资料详情": "Item details",
    "复制 APA 7": "Copy APA 7", "导出 BibLaTeX": "Export BibLaTeX", "⇱ 在新分栏打开": "⇱ Open in split pane", "在新分栏打开": "Open in split pane",
    "题录": "Bibliography", "组织": "Organization", "附件与数据": "Attachments & data", "关联与出处": "Related & provenance",
    "题名": "Title", "题名+作者年": "Title + Author-Year", "引用预览": "Citation preview", "引用预览格式": "Citation preview format",
    "复制引用": "Copy citation", "导出 BibTeX": "Export BibTeX", "DOI 链接": "Open DOI link", "重新生成": "Regenerate",
    "书目关键词（tags）": "Bibliographic keywords (tags)", "我的整理标签（manual_tags）": "My tags (manual_tags)", "批注标签（只读）": "Annotation tags (read-only)", "书目关键词": "Bibliographic keywords",
    "我的整理标签": "My tags", "批注标签": "Annotation tags", "所属阅读项目": "Reading projects", "加入归属（Copy To）": "Add to (Copy To)",
    "移动到（Move To）": "Move to (Move To)", "移出项目": "Remove from project", "展开表格": "Expand table", "收起表格": "Collapse table",
    "列设置": "Columns", "列管理": "Manage columns", "分诊": "Triage", "默认完整": "Default full",
    "精读": "Close reading", "出处与引文": "Venue & citations", "筛选与管理": "Filter & manage", "摘要": "Abstract",
    "添加标签": "Add tags", "管理标签": "Manage tags", "移入回收站": "Move to trash", "移入收藏": "Add to favorites",
    "取消收藏": "Unfavorite", "选择一篇文献": "Select a paper", "让阅读留下线索。": "Leave a trail of your reading.", "添加 PDF，开始精读": "Add a PDF to start reading closely",
    "关联 PDF": "Attach PDF", "复制并关联": "Copy & attach", "手动登记资料": "Register metadata manually", "编辑文献资料": "Edit paper metadata",
    "保存资料": "Save metadata", "仅保存批注": "Save note only", "保存并问 DSH": "Save & ask DSH", "高亮并批注": "Highlight & annotate",
    "记录文献联系": "Link papers", "保存联系": "Save relation", "引用文本": "Citation text", "新建阅读项目": "New reading project",
    "保存项目": "Save project", "这篇文献属于哪些项目": "Reading projects containing this paper", "把文献加入画板": "Add papers to board", "加入当前画板": "Add to board",
    "用勾选的文献新建画板": "Create board with selected papers", "文献备注": "Paper note", "原文": "Quote", "样式": "Style",
    "定位": "Locate", "标签": "Labels", "复制原文": "Copy quote", "问 DSH": "Ask DSH",
    "展开原文": "Expand quote", "编辑原文范围": "Edit quote range", "大纲": "Outline", "页面缩略图": "Thumbnails",
    "批注": "Annotations", "注释": "Annotations", "自由笔画": "Freehand", "手写": "Handwriting",
    "笔输入": "Pen input", "常用配色": "Swatches", "自动着色": "Auto-color", "颜色": "Color",
    "更多操作": "More actions", "引用与导出": "Citations & export", "阅读显示": "Reader display", "全屏阅读": "Fullscreen reader",
    "全屏阅读 ↗": "Fullscreen reader ↗", "定位本页批注": "Locate notes on this page", "锁定当前颜色高亮工具": "Lock current highlight tool", "取消锁定": "Unlock",
    "当前指针/阅读态": "Pointer / reading mode", "镜头模式（不写入批注）": "Lens mode (no PDF notes written)", "翻译镜头": "Translation lens", "解释镜头": "Explanation lens",
    "问 DSH 镜头": "Ask DSH lens", "解释": "Explain", "存词": "Save word", "加入上下文": "Add to context",
    "放入对话": "Add to chat", "批注栏": "Notes panel", "全收起": "Collapse all", "展开侧栏": "Expand sidebar",
    "收起侧栏": "Collapse sidebar", "译文": "Translation", "润色": "Polish", "美化": "Polish",
    "词典": "Dictionary", "词组": "Phrases", "百科": "Encyclopedia", "记录": "History",
    "加入生词本": "Save to vocabulary", "写入批注备注": "Write to PDF note", "拼接多段": "Concatenate segments", "固定": "Pin",
    "存词并继续": "Save & continue", "下一词": "Next word", "查词典": "Look up", "AI 解释": "AI explanation",
    "PDF 中已保存的 AI 反馈": "AI responses saved in PDF", "根据批注获取反馈 ↗": "Get feedback on notes ↗", "主对话 ↗": "Main chat ↗", "＋ 页批注": "+ Page note",
    "放入论文对话": "Send to paper chat", "阅读留下的线索": "Your reading trail", "开始选取提问批注": "Select notes to ask about", "全部批注放入主输入框 ↗": "Put all notes into main composer ↗",
    "新增与更新": "Added & updated", "移除选文": "Remove selection", "发送到论文对话": "Send to paper chat", "放入主输入框 ↗": "Put into main composer ↗",
    "刷新对话": "Refresh chat", "提问材料": "Question context", "当前论文": "Current paper", "当前页": "Current page",
    "选中批注": "Selected annotations", "Pin 的论文": "Pinned papers", "按页筛选": "Filter by page", "批注范围": "Annotation scope",
    "预算": "Budget", "字符预算": "Character budget", "发送": "Send", "停止": "Stop",
    "清空对话": "Clear chat", "继续到主对话": "Continue in main chat", "贡献与创新点": "Contributions", "方法与方法细节": "Method details",
    "实验与结果": "Experiments & results", "局限与威胁": "Limitations", "审稿人视角": "Reviewer perspective", "生成 Slides 大纲": "Slides outline",
    "提取对比表": "Comparison table", "总结贡献": "Summarize contributions", "总结方法": "Summarize method", "总结实验": "Summarize experiments",
    "总结局限": "Summarize limitations", "审稿意见": "Review comments", "Brief": "Brief", "Deep Dive": "Deep dive",
    "摘要粒度": "Summary depth", "写作上下文": "Writing context", "发送材料快照": "Material snapshot", "条批注": "notes",
    "选择 V": "Select (V)", "卡片 N": "Card (N)", "文字 T": "Text (T)", "连线 C": "Connect (C)",
    "思维导图 M": "Mind map (M)", "分组 G": "Group (G)", "钉住选中": "Pin selected", "取消钉住": "Unpin selected",
    "整理成树": "Arrange as tree", "应用排版": "Apply layout", "排版 ▾": "Layout ▾", "关联 ▾": "Relations ▾",
    "＋ 新建画板": "+ New board", "画板批注": "Board notes", "论文流程": "Paper flow", "上下分栏": "Split top/bottom",
    "全屏 ⤢": "Fullscreen ⤢", "适应": "Fit", "平移": "Pan", "文本": "Text",
    "椭圆": "Ellipse", "菱形": "Diamond", "连线": "Connect", "论文": "Papers",
    "关联所选": "Link selected", "解除所选": "Unlink selected", "＋ 文献": "+ Papers", "关联本篇": "Link paper",
    "解除本篇": "Unlink paper", "接受 AI 改动": "Accept AI changes", "删除画板": "Delete board", "载入已保存版本": "Load saved version",
    "另存为新画板": "Save as new board", "导图预览": "Mind map preview", "加入画布": "Add to canvas", "画板源文件": "Board source",
    "解析为源文件": "Parse as source", "画板导为 Mermaid": "Export board as Mermaid", "画板导为 draw.io": "Export board as draw.io", "下载 .drawio": "Download .drawio",
    "打开 .drawio": "Open .drawio", "从画布生成": "Generate from canvas", "下载两个文件": "Download both files", "导入 JSON": "Import JSON",
    "校验并应用": "Validate & apply", "图层": "Layers", "对齐": "Align", "分布": "Distribute",
    "深度": "Depth", "库外引用": "External references", "库外引用（未入库）": "External references (not in library)", "箭头": "Arrows",
    "图": "Graph", "表": "Table", "全部标签": "All labels", "智能标签": "Smart labels",
    "精简标签": "Minimal labels", "冻结位置": "Freeze positions", "重新整理布局": "Re-layout", "重新布局": "Re-layout",
    "全局图谱（节点密集）": "Global graph (dense)", "联动方向": "Sync direction", "关": "Off", "文档→板": "Doc → Board",
    "板→文档": "Board → Doc", "双向": "Both ways", "翻译与词典": "Translate & Dictionary", "AI 补充与完善": "AI supplement",
    "词条": "Entry", "释义": "Definition", "来源": "Sources", "添加词条": "Add entry",
    "本地路径不存在或不是文件夹": "Local path does not exist or is not a folder", "路径必须位于项目文件夹内": "Path must stay inside the project folder", "操作已取消": "Action cancelled", "请求超时": "Request timed out",
    "连接失败": "Connection failed", "设置已保存": "Settings saved", "设置已保存。": "Settings saved.",
  }

  const TEMPLATE_PATTERNS = [
    [/^编译：(.+)$/, p => `Entry: ${p}`],
    [/^检测到 (\d+) 条错误，后面的报错多为首个错误的级联反应；遇错即停后先修第一条根因。$/, n => `${n} errors detected; later errors are mostly cascading from the first one. Fix the root cause first with stop-on-first-error.`],
    [/^编译：(.+) 已载入$/, p => `Entry: ${p} loaded`],
    [/^已切换到 (.+)$/, p => `Switched to ${p}`],
    [/^已切换主入口 (.+)$/, p => `Main file switched to ${p}`],
    [/^已更新项目位置：(.+)$/, p => `Project location updated: ${p}`],
    [/^已打开 (.+)$/, p => `Opened ${p}`],
    [/^已选中 (\d+) 项$/, n => `${n} selected`],
    [/^共 (\d+) 篇$/, n => `${n} paper${n === '1' ? '' : 's'}`],
    [/^共 (\d+) (?:项|条)$/, n => `${n} item${n === '1' ? '' : 's'}`],
    [/^(\d+) 条批注$/, n => `${n} annotation${n === '1' ? '' : 's'}`],
    [/^第 (\d+) \/ (\d+) 页$/, (a, b) => `Page ${a} / ${b}`],
    [/^第 (\d+) \/ (\d+) 页 · (.*)$/, (a, b, rest) => `Page ${a} / ${b} · ${rest}`],
    [/^第 (\d+) \/ (\d+) 页$/, (a, b) => `Page ${a} of ${b}`],
    [/^编译失败（退出码 (\d+)）。?(.*)$/, (code, rest) => `Build failed (exit code ${code}). ${rest || 'See log and problems list.'}`],
    [/^含 (\d+) 个错误构建（预览可能不完整）$/, n => `Built with ${n} error${n === '1' ? '' : 's'} (preview may be incomplete)`],
    [/^含 (\d+) 个错误构建 · 预览可能不完整$/, n => `Built with ${n} error${n === '1' ? '' : 's'} · preview may be incomplete`],
    [/^上次成功编译 (\d{2}:\d{2}(?::\d{2})?)$/, t => `Last good build ${t}`],
    [/^预算 (\d+) \/ (\d+) 字符$/, (a, b) => `Budget ${a} / ${b} chars`],
    [/^已选 (\d+) 条批注$/, n => `${n} note${n === '1' ? '' : 's'} selected`],
    [/^显示其余 (\d+) 个次生错误$/, n => `Show ${n} more cascading error${n === '1' ? '' : 's'}`],
    [/^库外引用 (\d+) 个（已隐藏）$/, n => `${n} external reference${n === '1' ? '' : 's'} (hidden)`],
    [/^跳到 PDF 第 (\d+) 页$/, n => `Go to PDF page ${n}`],
    [/^跳到源码第 (\d+) 行$/, n => `Go to source line ${n}`],
    [/^已复制 (.+)$/, p => `Copied ${p}`],
    [/^已加入「(.+)」$/, p => `Added to "${p}"`],
    [/^无法打开 (.+)$/, p => `Could not open ${p}`],
    [/^打开失败：(.+)$/, e => `Open failed: ${e}`],
    [/^保存失败：(.+)$/, e => `Save failed: ${e}`],
  ]


  const STORAGE_HOST_KEY = 'paper-library:host-ui-locale'
  const STORAGE_SETTING_KEY = 'paper-library:ui-language'
  const readStorage = key => { try { return win?.localStorage?.getItem(key) || '' } catch { return '' } }
  const writeStorage = (key, value) => { try { win?.localStorage?.setItem(key, value) } catch { /* storage unavailable in sandbox */ } }

  let hostLocale = normalizeLocale(readStorage(STORAGE_HOST_KEY)) || 'zh'
  let settingOverride = normalizeOverride(readStorage(STORAGE_SETTING_KEY)) || 'system'
  let current = resolveEffective()

  const listeners = new Set()
  const markedDomAvailable = () => Boolean(doc && typeof doc.querySelectorAll === 'function')

  function normalizeLocale(value) {
    const text = String(value || '').trim().toLowerCase()
    if (text.startsWith('zh')) return 'zh'
    if (text.startsWith('en')) return 'en'
    return ''
  }
  function normalizeOverride(value) {
    return value === 'system' || value === 'zh' || value === 'en' ? value : ''
  }
  function resolveEffective() {
    return settingOverride === 'zh' || settingOverride === 'en' ? settingOverride : hostLocale
  }

  function interpolate(template, vars) {
    if (!vars) return template
    return String(template).replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (match, name) => Object.prototype.hasOwnProperty.call(vars, name) && vars[name] !== undefined ? String(vars[name]) : match)
  }

  const EN = { ...EN_DICTIONARY, ...{
    'DSH 协作': 'DSH Assistant', '版本': 'Versions', '当前 PDF 的旧编译记录未核验；请保存源码后在工作台重新编译一次': 'Current PDF has an unverified older build record; save source and recompile once in the workbench',
    '已载入': 'Loaded', '未保存': 'Unsaved', '自动保存…': 'Auto-saving…', '没有改动': 'No changes', '冲突未保存': 'Unsaved conflict',
    '保存失败': 'Save failed', '已载入最新': 'Reloaded latest', '已覆盖保存': 'Saved (overwritten)', '已接受 AI 建议': 'AI change applied',
    '第 {page} / {pages} 页': 'Page {page} / {pages}',
    '历史版本只读预览；当前源码不能与此 PDF 同步定位或写入批注。': 'Historical version preview (read-only); current source cannot SyncTeX or annotate this PDF.',
    '源码有未保存修改；PDF 仍属于上次编译，双击定位暂停。': 'Unsaved source changes; PDF belongs to the last build and double-click jump is paused.',
    '当前 PDF 的源码定位尚未核验。': 'Source mapping for the current PDF is not yet verified.',
    '当前 PDF 没有已核验的编译记录；请保存源码后在工作台重新编译一次': 'Current PDF has no verified build record; save source and recompile in the workbench',
    '重新编译刷新映射': 'Rebuild to refresh SyncTeX map', 'SyncTeX 映射可能已过期 · 点击重编': 'SyncTeX map may be stale · click to rebuild',
    '导航达到读取预算，结果可能不完整；可用文件树打开。': 'Navigation reached read budget; results may be partial — open files from the file tree.',
    '加粗标题辅助导航（非 \\section 书签）；宏与条件不展开。': 'Bold-heading navigation (not \\section bookmarks); macros and conditionals not expanded.',
    '未使用 \\section 命令，暂无标准章节树。': 'No \\section headings found — no standard section tree.',
    '按已保存源码顺序；宏与条件不展开。': 'In saved source order; macros and conditionals not expanded.',
    '章节读取失败': 'Outline read failed', '在右侧栏打开这篇论文': 'Open this paper in the right sidebar', '编译：{path}': 'Entry: {path}', '共 {n} 条': '{n} items', '第 {a} / {b} 页': 'Page {a} / {b}', '预算 {used} / {max} 字符': 'Budget {used} / {max} chars',
    '含 {n} 个错误构建 · 预览可能不完整': 'Built with {n} errors · preview may be incomplete',
    '上次成功编译 {time}（本次未生成新 PDF）': 'Last good build {time} (no new PDF produced)',
    '自动编译已暂停': 'Auto-compile paused', '遇错即停 · 点击切回': 'Stop on first error · click to switch back',
    '自动编译连续失败已熔断；点击「恢复自动编译」或手动编译成功后重试': 'Auto-compile circuit breaker tripped after repeated failures; click "Resume auto-compile" or run a manual build',
    '手动编译成功后，停止输入约 2.5 秒会自动编译': 'After a successful manual build, typing stops trigger auto-compile in ~2.5s',
    '自动编译会在停止输入约 2.5 秒后运行': 'Auto-compile runs about 2.5s after you stop typing',
    '正在用 latexmk 编译 {file}…': 'Compiling {file} with latexmk…', '自动编译中…': 'Auto-compiling…',
    '主文件': 'main file', '编译选项（遇错即停、草稿模式、清理缓存）': 'Compile options (stop on first error, draft mode, clean build)',
    '字体集与 Fandol 字体说明/选项': 'Fontset & Fandol font options',
    '清除辅助缓存并从头编译': 'Clean aux cache and rebuild from scratch',
    '辅助文件（.aux/.toc/.bbl）可能在上次中断时损坏；只清理可重建的编译缓存，不会改动 .tex 或 .bib 源文件。':
      'Auxiliary files (.aux/.toc/.bbl) may be corrupted by an interrupted run. Only rebuildable build caches are cleared; .tex and .bib sources are untouched.',
    'fontspec / xeCJK 依赖 XeLaTeX（或 LuaLaTeX）引擎；pdfLaTeX 不支持系统字体接口。':
      'fontspec / xeCJK require XeLaTeX (or LuaLaTeX); pdfLaTeX does not support the system font interface.',
    'Fandol 字体缺失或已从 TeX Live 移除时可改用系统字体集（Windows 可用 fontset=windows）或资料库 fonts/ 目录中的 .otf 字体。':
      'When Fandol fonts are missing or removed from TeX Live, use a system fontset (e.g. fontset=windows on Windows) or place .otf fonts in the library fonts/ folder.',
    '界面语言': 'Interface language', '界面语言（本机或主机设置）': 'Interface language',
    '中文': 'Chinese', 'English': 'English',
    '仅影响本界面语言，不改变模型翻译目标语言。': 'Changes UI language only; model translation target is unaffected.',
  } }
  const PATTERNS = TEMPLATE_PATTERNS


  function hasEnglish(key) { return Object.prototype.hasOwnProperty.call(EN, key) }

  function lookupEn(source) {
    if (Object.prototype.hasOwnProperty.call(EN, source)) return EN[source]
    const trimmed = source.trim()
    if (trimmed !== source && Object.prototype.hasOwnProperty.call(EN, trimmed)) {
      const lead = source.slice(0, source.indexOf(trimmed))
      return lead + EN[trimmed] + (source.slice(source.indexOf(trimmed) + trimmed.length))
    }
    for (const rule of PATTERNS) {
      const match = trimmed.match(rule[0])
      if (match) {
        const lead = source.slice(0, source.length - source.trimStart().length)
        const trail = source.slice(source.trimEnd().length)
        return lead + rule[1](...match.slice(1)) + trail
      }
    }
    return null
  }

  function t(text, vars) {
    if (text === undefined || text === null) return ''
    const source = String(text)
    const template = current === 'en' ? (lookupEn(source) ?? source) : source
    return interpolate(template, vars)
  }

  function replaceLabel(el, next) {
    if (!el || next === undefined || next === null) return
    const value = String(next)
    if (String(el.tagName || '').toUpperCase() === 'OPTION') {
      if (typeof el.hasAttribute === 'function' && !el.hasAttribute('value')) { try { el.setAttribute('value', el.value || el.textContent || '') } catch { /* ignore */ } }
      if (el.textContent !== value) el.textContent = value
      return
    }
    if (String(el.tagName || '').toUpperCase() === 'INPUT' || String(el.tagName || '').toUpperCase() === 'TEXTAREA') return
    const children = el.children
    if (!children || children.length === 0) {
      if (el.textContent !== value) el.textContent = value
      return
    }
    // Preserve child elements (icons, badges, switches): update only the primary direct text node.
    const nodes = el.childNodes
    if (!nodes || !nodes.length) return
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i]
      if (n.nodeType === 3 && (n.nodeValue || '').trim()) {
        const leading = /^\s*/.exec(n.nodeValue)[0], trailing = /\s*$/.exec(n.nodeValue)[0]
        const updated = leading + value + trailing
        if (n.nodeValue !== updated) n.nodeValue = updated
        return
      }
    }
  }

  const lastWrittenText = typeof WeakMap === 'function' ? new WeakMap() : null
  function syncI18nElement(el) {
    if (!el || !el.getAttribute) return
    const zh = el.getAttribute('data-i18n')
    if (!zh) return
    const cur = el.textContent || ''
    const prev = lastWrittenText ? lastWrittenText.get(el) : undefined
    if (prev === undefined) {
      // Only adopt an element on first sight if it still shows its declared label (not a paper title etc.).
      if (cur !== zh && cur.trim() !== zh) { try { el.removeAttribute('data-i18n') } catch { /* ignore */ } return }
    } else if (cur !== prev) {
      // Module code updated this label dynamically; release binding so we never overwrite live state.
      try { el.removeAttribute('data-i18n') } catch { /* ignore */ }
      lastWrittenText?.delete(el)
      return
    }
    const next = t(zh)
    replaceLabel(el, next)
    lastWrittenText?.set(el, el.textContent || '')
  }

  function applyDom(root) {
    if (!root || typeof root.querySelectorAll !== 'function') return
    const groups = [
      ['[data-i18n]', syncI18nElement],
      ['[data-i18n-title]', el => setAttrIfDiff(el, 'title', t(el.getAttribute('data-i18n-title')))],
      ['[data-i18n-placeholder]', el => setAttrIfDiff(el, 'placeholder', t(el.getAttribute('data-i18n-placeholder')))],
      ['[data-i18n-aria]', el => setAttrIfDiff(el, 'aria-label', t(el.getAttribute('data-i18n-aria')))],
    ]
    for (const [selector, fn] of groups) {
      if (elMatchesRoot(root, selector)) fn(root)
      const found = root.querySelectorAll(selector)
      for (let i = 0; i < found.length; i++) fn(found[i])
    }
  }

  function elMatchesRoot(el, selector) {
    try { return typeof el.matches === 'function' && el.matches(selector) } catch { return false }
  }

  function setAttrIfDiff(el, name, value) {
    try { if (el.getAttribute(name) !== value) el.setAttribute(name, value) } catch { /* detached */ }
  }

  const AUTO_SELECTORS = [
    '#latex-menu button', '#latex-menu summary', '#latex-menu .latex-menu-label', '#latex-menu .latex-menu-hint', '#latex-menu .latex-check > span',
    '.latex-toolbar button', '.latex-toolbar select option', '.latex-preview-toolbar button', '.latex-preview-toolbar option', '.latex-preview-toolbar .latex-tab',
    '.latex-nav-tabs button', '.latex-nav-hint', '.latex-breadcrumb button', '.latex-narrow-switch button',
    '#inspector-header button', '.inspector-section > summary',
    'nav.reader-ribbon .button', 'nav.reader-ribbon .tab', 'nav.reader-ribbon summary',
    '#toolbar-annotation button', '#toolbar-annotation .button', '#paper-tools button', '#paper-tools summary',
    '.catalog-selection-bar button', '.topbar-actions button',
    '#paper-chat-material-bar button', '#paper-chat-preset-chips button', '#board-context-dock button',
    '#latex-menu select option', '#paper-chat-material-bar option', '#reader-context-dock button',
    '#latex-appearance .latex-appearance-field > span', '#latex-appearance .latex-menu-check > span',
    '#latex-errors button', '#latex-errors summary', '#latex-diagnostic-peek button', '#selection-quick-actions button',
    '#latex-compile-options .latex-check', '.latex-pdf-tools button', '.latex-source-tools button', '#paper-chat-box button',
    '.latex-toolbar summary', '.latex-toolbar .latex-title', '.latex-editor-font-controls > span', '.latex-editor-font-controls label.latex-check > span',
    '.workspace-navigation-roots .workspace-root-button', '#latex-outline .latex-outline-fallback-note', '.latex-nav-hint',
  ]
  const SKIP_AUTO_IDS = new Set(['latex-auto-state', 'latex-stop-mode-chip', 'latex-diagnostics-toggle', 'latex-auto-resume', 'latex-compile-options-summary'])

  function shouldSkipAuto(el) {
    if (!el || !el.tagName) return true
    if (el.id && SKIP_AUTO_IDS.has(el.id)) return true
    if (el.hasAttribute?.('data-i18n')) return false
    if (String(el.getAttribute?.('contenteditable')) === 'true') return true
    const children = el.children
    if (children && children.length > 0) {
      // Only allow options/badges structure when a direct text node is present and no nested buttons.
      const tag = String(el.tagName).toUpperCase()
      if (tag !== 'BUTTON' && tag !== 'SUMMARY') return true
      for (let i = 0; i < children.length; i++) if (children[i].tagName === 'BUTTON') return true
    }
    return false
  }

  function autoMarkWithin(root) {
    if (!root || typeof root.querySelectorAll !== 'function') return
    for (const selector of AUTO_SELECTORS) {
      let found
      try { found = root.querySelectorAll(selector) } catch { continue }
      for (let i = 0; i < found.length; i++) {
        const el = found[i]
        if (shouldSkipAuto(el)) continue
        const raw = el.textContent || ''
        const trimmed = raw.trim()
        if (!trimmed || !hasEnglish(trimmed)) continue
        // Never auto-translate a paragraph that looks like a live status/progress sentence with numbers.
        if (/^\d+\s*\/\s*\d+$/.test(trimmed)) continue
        try { mark(el, trimmed) } catch { continue }
      }
    }
  }

  let observer = null, observerTimer = null
  function stopObserver() {
    if (observer) { try { observer.disconnect() } catch { /* ignore */ } observer = null }
    if (observerTimer !== null) { clearTimeout(observerTimer); observerTimer = null }
  }
  function scheduleAutoMark() {
    if (observerTimer !== null) return
    observerTimer = setTimeout(() => {
      observerTimer = null
      if (current !== 'en' || !markedDomAvailable()) return
      autoMarkWithin(doc)
      applyDom(doc)
    }, 250)
  }
  function startObserver() {
    if (observer || !markedDomAvailable() || typeof win?.MutationObserver !== 'function' || !doc.body) return
    try {
      observer = new win.MutationObserver(mutations => {
        for (let i = 0; i < mutations.length; i++) if (mutations[i].addedNodes && mutations[i].addedNodes.length) { scheduleAutoMark(); return }
      })
      observer.observe(doc.body, { childList: true, subtree: true })
    } catch { observer = null }
  }

  let applying = false
  function refresh() {
    if (!doc) return
    applyDom(doc)
    if (current === 'en') { autoMarkWithin(doc); startObserver() } else stopObserver()
    applying = true
    try { for (const fn of [...listeners]) { try { fn(current) } catch { /* isolate subscriber errors */ } } }
    finally { applying = false }
  }

  function recompute() {
    const next = resolveEffective()
    hostLocale = normalizeLocale(hostLocale) || 'zh'
    if (next !== current) {
      current = next
      if (doc?.documentElement) doc.documentElement.lang = current === 'zh' ? 'zh-CN' : 'en'
      refresh()
    } else if (doc?.documentElement && doc.documentElement.lang !== (current === 'zh' ? 'zh-CN' : 'en')) {
      doc.documentElement.lang = current === 'zh' ? 'zh-CN' : 'en'
    }
  }

  function applySettings(settingsValue) {
    const raw = settingsValue && typeof settingsValue === 'object' ? settingsValue.ui_language : undefined
    const nextOverride = normalizeOverride(raw) || 'system'
    settingOverride = nextOverride
    writeStorage(STORAGE_SETTING_KEY, settingOverride)
    recompute()
  }

  function setLocalePreference(value) {
    settingOverride = normalizeOverride(value) || 'system'
    writeStorage(STORAGE_SETTING_KEY, settingOverride)
    recompute()
  }

  function mark(el, zhText) {
    if (!el || typeof el.setAttribute !== 'function') return el
    const zh = String(zhText ?? el.textContent ?? '')
    el.setAttribute('data-i18n', zh)
    replaceLabel(el, current === 'en' ? (lookupEn(zh) ?? zh) : zh)
    lastWrittenText?.set(el, el.textContent || '')
    return el
  }
  function attrNameFor(attr) {
    if (attr === 'title') return 'data-i18n-title'
    if (attr === 'placeholder') return 'data-i18n-placeholder'
    if (attr === 'aria-label' || attr === 'aria') return 'data-i18n-aria'
    return null
  }
  function markAttr(el, attr, zhText) {
    const da = attrNameFor(attr)
    if (!el || !da) return el
    const zh = String(zhText ?? el.getAttribute?.(attr) ?? '')
    el.setAttribute(da, zh)
    el.setAttribute(attr, t(zh))
    return el
  }

  function onChange(fn) {
    if (typeof fn !== 'function') return () => {}
    listeners.add(fn)
    return () => listeners.delete(fn)
  }

  if (win && typeof win.addEventListener === 'function') {
    win.addEventListener('message', event => {
      const data = event.data
      if (!data || data.type !== 'paper-library:locale' || data.version !== 1) return
      if (event.origin !== win.location?.origin) return
      if (win.parent !== win && event.source !== win.parent) return
      const nextHost = normalizeLocale(data.locale) || normalizeLocale(data.active)
      if (!nextHost) return
      hostLocale = nextHost
      writeStorage(STORAGE_HOST_KEY, nextHost)
      recompute()
    })
    if (win.parent !== win) {
      try { win.parent.postMessage({ type: 'paper-library:request-locale', version: 1 }, win.location.origin) } catch { /* parent unavailable */ }
    }
  }

  if (doc?.documentElement) doc.documentElement.lang = current === 'zh' ? 'zh-CN' : 'en'

  if (doc) {
    if (doc.readyState === 'loading' && typeof doc.addEventListener === 'function') doc.addEventListener('DOMContentLoaded', () => { if (current === 'en') refresh() }, { once: true })
    else if (current === 'en') refresh()
  }

  const api = {
    version: 1,
    getLocale: () => current,
    getHostLocale: () => hostLocale,
    getOverride: () => settingOverride,
    t, mark, markAttr, applyDom, applySettings, setLocale: setLocalePreference, onChange,
    applyDomNow: refresh,
  }
  win.PaperI18n = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof globalThis !== 'undefined' ? globalThis : window)
