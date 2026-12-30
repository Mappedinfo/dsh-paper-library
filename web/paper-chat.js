'use strict';

// This view projects one native Harness conversation. It never calls a model
// directly and retains only a bounded recent transcript while the tab is visible.

/** Local, source-grounded suggestion generator (zero model calls, never auto-sends). */
function suggestQuestions(ctx = {}) {
  const title = typeof ctx.paperTitle === 'string' ? ctx.paperTitle.trim() : '';
  const topic = (title.split(':')[0].split('：')[0].split('—')[0].split('（')[0].replace(/\s+/gu, ' ').trim().slice(0, 18) || '本文主题');
  const selectedCount = Math.max(0, Number(ctx.selectedCount) || 0), hasSelectionText = Boolean(ctx.hasSelectionText), hasReply = Boolean(ctx.hasReply);
  const batch = Math.max(0, Number(ctx.batch) || 0);
  const selectionPool = [
    { tag: '材料整合', label: selectedCount ? `综合这 ${selectedCount} 条材料的主线与分歧` : '综合当前材料的共同论点与依据', prompt: selectedCount ? `请综合我选出的 ${selectedCount} 条提问材料：提炼共同主线、各自证据与分歧点，逐条标注对应 PDF 页码，不要臆造材料之外的结论。` : '请综合当前选出的材料：提炼核心论点、证据与潜在分歧，标注对应 PDF 页码。' },
    { tag: '证据核验', label: '哪些论据最扎实、哪些偏弱？', prompt: '请审视我选出的提问材料：区分作者实证数据、合理推断与主观主张，指出最需要补充证据支撑的部分并标注页码。' },
    { tag: '综述成稿', label: '改写成带页码的综述段落', prompt: '请把我选出的提问材料整理成一段 200–350 字的连贯文献综述，引用处标注 PDF 页码，可直接用于论文相关工作章节。' },
    { tag: '追问设计', label: '围绕选中材料设计 3 个追问', prompt: '请围绕我当前选出的材料提出 3 个层层递进的学术追问，并说明每个问题应回到原文哪一页寻找答案。' },
  ];
  const followPool = [
    { tag: '继续深挖', label: '展开刚才回答的关键一环', prompt: '请接着上一条回复，把其中最关键的一个机制或结论展开讲透：给出原文推导或实验依据、对应 PDF 页码，以及它成立的前提条件。' },
    { tag: '事实核查', label: '区分刚才回答里的证据与推断', prompt: '请把上一条回答拆分为「原文明确依据（附页码）」与「模型推断或概括」两部分，帮我核验是否有过度延伸。' },
    { tag: '整理要点', label: '压缩成可存入批注的 5 条要点', prompt: '请把上一条回答压缩为 5 条精炼、适合写入 PDF 批注备注的结构化要点，每条附对应原文页码。' },
  ];
  const generalPool = [
    { tag: '选题拆解', label: '研究问题与技术路线对应关系', prompt: `结合《${title ? title.slice(0, 70) : topic}》的选题，梳理论文的核心研究问题、技术路线与最终给出的答案如何一一对应，标注原文页码。` },
    { tag: '核心贡献', label: '核心贡献与证据边界', prompt: '这篇论文的核心贡献是什么？请区分作者明确主张的创新点与实验真正支撑的结论，标注对应 PDF 页码。' },
    { tag: '方法假设', label: '拆解方法流程与隐含假设', prompt: '请严谨地拆解本文方法的核心流程、模块分工与隐含假设，说明每个假设在原文何处被验证或讨论（标注页码）。' },
    { tag: '实验设计', label: '数据集与基线对比是否公平', prompt: '本文用了哪些数据集、基线方法与评价指标？实验对比是否公平（规模、预算、调参程度）？请给出页码依据。' },
    { tag: '审稿视角', label: '审稿人最可能提的 3 个质疑', prompt: '请以顶会审稿人视角提出本文最可能被质疑的 3 个问题，分别指向创新性、实验充分性与结论外推，并说明原文是否已有回应（标页码）。' },
    { tag: '局限边界', label: '作者承认的局限与潜在边界', prompt: '请区分本文作者明确承认的局限与从方法、实验中能推断出的潜在适用边界，标注对应章节或页码。' },
    { tag: '图表速读', label: '带我看核心框架图与主结果表', prompt: '请找出本文最关键的方法框架图和主结果对比表，说明分别在第几页、按什么顺序看、关键数字说明了什么。' },
    { tag: '方法对比', label: '与最接近方法的对比表', prompt: '请把本文与文中最接近的两类基线/代表方法整理成 Markdown 对比表：核心机制、优势来源、代价与局限、关键实验结论与原文页码。' },
    { tag: '术语速查', label: '高频术语与符号速查表', prompt: '请整理本文反复出现的 10 个专业术语或数学符号，给出一句话定义和首次出现页码，方便快速查阅。' },
    { tag: '复现清单', label: '复现实验还缺哪些细节', prompt: '如果要复现本文实验，原文给出了哪些关键超参、数据划分与实现细节，又省略了哪些？请列出页码与缺口清单。' },
    { tag: '写作借鉴', label: '拆解摘要与引言叙事结构', prompt: '请拆解本文摘要与引言的叙事结构（问题—缺口—思路—贡献—结果），分析哪些写法值得我在写作时借鉴（标页码）。' },
    { tag: '组会汇报', label: '生成 10 页组会汇报大纲', prompt: '请为这篇论文生成一份 10 页组会汇报 Slides 大纲：每页标题、3 个核心要点与对应原文页码，并注明建议展示的图表。' },
  ];
  const primary = (selectedCount > 0 || hasSelectionText) ? selectionPool : generalPool;
  const out = [], seen = new Set();
  const push = item => { if (item && !seen.has(item.prompt) && out.length < 3) { seen.add(item.prompt); out.push(item); } };
  const start = (batch * 2) % primary.length;
  push(primary[start]);
  if (hasReply) push(followPool[batch % followPool.length]);
  push(primary[(start + 1) % primary.length]);
  for (let i = 0; i < primary.length && out.length < 3; i++) push(primary[(start + i) % primary.length]);
  for (let i = 0; out.length < 3 && i < followPool.length; i++) push(followPool[i]);
  return out.slice(0, 3);
}

function moveChatNode(node, target) {
  if (!node || !target || typeof target.append !== 'function') return;
  if (node.parentElement && node.parentElement !== target && Array.isArray(node.parentElement.children)) {
    node.parentElement.children = node.parentElement.children.filter(child => child !== node);
  }
  target.append(node);
}

window.PaperLibraryChat = {
  suggestionsFor: suggestQuestions,
  create({ api, toast, getPaper, getContext, getAnnotations, navigate, navigateReference, changed, savedFeedback, getLibrary, persistence, beforeSendAnnotations, onShowPanel, panels }) {
    const $ = id => document.getElementById(id);
    const chat = { available: false, paperId: null, sessionId: null, visible: false, ticket: 0, notes: [], catalog: [], catalogReady: false, catalogTotal: 0, catalogTruncated: false, catalogPromise: null, offset: 0, selection: null, busy: false, timer: null, historyLoading: false, failed: null, ensure: null, suggestions: new Set(), draftLoading:false, storedDraft:false };
    const drafts = new Map();
    let bulkSelecting=false,bulkBusy=false;
    let materialBar=null,materialChips=null,budgetBar=null,budgetFill=null,budgetLabel=null,budgetWarning=null,scopeSelect=null,summaryRow=null;
    let sourceBudget=24000,summaryLevel='standard',materialFlashTimer=null;
    let suggestList=null,suggestBatch=0,suggestSig='',lastAssistantId=null,materialsCountEl=null,placeRailBtn=null,placeFloatBtn=null;
    const PRESET_PROMPTS=[
      ['贡献','这篇论文的核心贡献是什么？请区分作者主张、创新点与原文证据，并标注对应页码。'],
      ['方法与实验','请解释这篇论文的方法、关键假设与实验设计，包括数据集、基线比较和评价指标（标注页码）。'],
      ['主要局限','这篇论文有哪些局限、未解决的问题和潜在失败场景？请区分作者承认的局限与审稿视角的质疑。'],
      ['审稿式提问','请以严格审稿人视角提出 5 个关键审稿问题，分别指向方法合理性、实验充分性、对比公平性、结论外推与可复现性，并给出对应页码。'],
      ['生成 Slides 大纲','请根据这篇论文生成一份 10–12 页的组会 Slides 大纲，每页给出标题、3–5 个要点和对应原文页码，并建议适合的图表。'],
      ['提取对比表','请把本文与文中对比基线方法整理成 Markdown 对比表：方法/模型、核心机制、数据集、关键指标、优缺点与原文页码。'],
    ];
    const SUMMARY_PRESETS={
      brief:{label:'Brief',text:'请用 Brief 简要粒度总结这篇论文：用 3–5 个要点概括研究问题、核心方法和主要结论，标注对应 PDF 页码，不展开细节。'},
      standard:{label:'标准',text:'请用标准粒度总结这篇论文：研究问题与背景、方法与创新点、关键实验结果、局限性与适用边界，并给出对应页码依据。'},
      deep:{label:'Deep Dive',text:'请用 Deep Dive 深入精读粒度总结这篇论文：按研究动机、方法推导与关键假设、实验设计与基线对比、消融与证据强度、局限与可复现风险分节分析，关键结论标注 PDF 页码并区分作者主张与证据。'},
    };
    let settingsWritable=true,autoPreferenceSaving=false,preferenceRevision=0,hostCompanion=false,settingsRevision=null,autoEnabled=false;
    async function writeAutoSetting(requested){
      for(let attempt=0;attempt<2;attempt++){
        try{
          return await api('settings_update',{patch:{'auto-paper-conversation':requested},...(settingsRevision!==null?{expected_revision:settingsRevision}:{})});
        }catch(error){
          const conflict=error?.status===409||error?.code==='STATE_CONFLICT'||/revision|expected_revision|conflict|已更新|冲突/i.test(String(error?.message||''));
          if(attempt===0&&conflict){try{const fresh=await api('settings_get');if(fresh?.revision!==undefined)settingsRevision=fresh.revision;}catch{}continue;}
          throw error;
        }
      }
    }
    const pending = new Map();
    const element = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };
    const nonce = () => window.crypto.randomUUID();
    const MAX_REFS = 1000, DRAFT_BYTES = 262144, PAGE_SIZE = 20;
    const isUserNote = note => !note.ai_generated && note.kind !== 'ai-feedback' && note.type !== 'ai_feedback';
    const status = (text, error = false) => { $('paper-chat-status').textContent = text; $('paper-chat-status').classList.toggle('error', error); };
    const isCurrent = (id, ticket) => id === chat.paperId && ticket === chat.ticket;
    function sourceCharacterCount() {
      const selected = new Set(chat.notes.map(ref => ref.id));
      return chat.catalog.filter(note => selected.has(note.id)).reduce((sum, note) => sum + (Number(note.source_characters) || ((note.text?.length || 0) + (note.comment?.length || 0))), 0) + (chat.selection?.text?.length || 0);
    }
    function budgetInfo() {
      const characters = sourceCharacterCount(), limit = sourceBudget;
      return { characters, limit, ratio: limit > 0 ? characters / limit : 0, over: characters > limit };
    }
    function emitInput(input) {
      if (typeof input.dispatchEvent === 'function' && typeof Event === 'function') input.dispatchEvent(new Event('input', { bubbles: true }));
      else if (typeof input.dispatch === 'function') input.dispatch('input');
      else remember();
    }
    function fillDraft(text) {
      const input = $('paper-chat-input'), current = input.value || '';
      input.value = current.trim() ? `${current.replace(/\s+$/u, '')}\n${text}` : text;
      emitInput(input);
      input.focus();
      input.setSelectionRange?.(input.value.length, input.value.length);
      return input.value;
    }
    function revealPanel() {
      try {
        if (typeof onShowPanel === 'function') onShowPanel();
        else if (panels && typeof panels.show === 'function') panels.show('chat');
        else navigate('conversation');
      } catch { navigate('conversation'); }
    }
    function flashMaterialBar() {
      if (!materialBar) return;
      materialBar.classList.toggle('is-flash', true);
      if (materialFlashTimer !== null) clearTimeout(materialFlashTimer);
      materialFlashTimer = setTimeout(() => { materialFlashTimer = null; materialBar?.classList.toggle('is-flash', false); }, 950);
    }
    function makeViewNode(id, tag, cls) {
      let node = $(id);
      if (!node) node = element(tag, cls);
      if (!node.id) node.id = id;
      if (cls) node.className = cls;
      return node;
    }
    function renderMaterialBar() {
      if (!materialBar) return;
      if (scopeSelect?.children) {
        for (const option of scopeSelect.children) if (option.value === 'selected') option.textContent = `选中批注 ${chat.notes.length} 条`;
      }
      const fragment = document.createDocumentFragment();
      chat.notes.forEach((ref, index) => {
        const note = chat.catalog.find(item => item.id === ref.id);
        const page = note?.page, raw = note?.text || note?.comment || '', summary = raw.replace(/\s+/gu, ' ').trim().slice(0, 20);
        const chip = element('span', 'paper-chat-material-chip'), label = element('span', 'paper-chat-material-chip-label', `${index + 1}. p.${page || '?'} ${summary || ref.id.slice(0, 8)}`);
        chip.setAttribute('data-ref-id', ref.id);
        if (raw) chip.setAttribute('title', raw);
        const remove = element('button', 'button subtle paper-chat-chip-remove', '×');
        remove.type = 'button'; remove.setAttribute('aria-label', `移除提问材料 ${index + 1}（第 ${page || '?'} 页）`);
        remove.addEventListener('click', () => removeReference(ref.id));
        chip.append(label, remove); fragment.append(chip);
      });
      if (chat.selection) {
        const chip = element('span', 'paper-chat-material-chip paper-chat-material-selection-chip'), summary = chat.selection.text.replace(/\s+/gu, ' ').trim().slice(0, 20);
        chip.setAttribute('data-ref-id', 'selection');
        const label = element('span', 'paper-chat-material-chip-label', `选文 p.${chat.selection.page} ${summary}`);
        const remove = element('button', 'button subtle paper-chat-chip-remove', '×');
        remove.type = 'button'; remove.setAttribute('aria-label', '移除选文提问材料');
        remove.addEventListener('click', () => { chat.selection = null; contextLabel(); remember(); });
        chip.append(label, remove); fragment.append(chip);
      }
      materialChips.replaceChildren(fragment);
      materialBar.setAttribute('data-count', String(chat.notes.length));
      if (materialsCountEl) materialsCountEl.textContent = `${chat.notes.length + (chat.selection ? 1 : 0)}`;
      const { characters, limit, over } = budgetInfo();
      const pct = limit > 0 ? Math.min(100, Math.round(characters / limit * 1000) / 10) : 0;
      materialBar.setAttribute('data-budget-chars', String(characters));
      materialBar.setAttribute('data-budget-limit', String(limit));
      if (budgetLabel) budgetLabel.textContent = `${characters.toLocaleString()} / ${limit.toLocaleString()} 字符`;
      if (budgetBar) {
        budgetBar.setAttribute('aria-valuemax', String(limit)); budgetBar.setAttribute('aria-valuenow', String(Math.min(characters, limit)));
        budgetBar.setAttribute('aria-valuetext', `${characters} / ${limit} 字符`); budgetBar.classList.toggle('over-budget', over);
      }
      if (budgetFill) {
        if (budgetFill.style) budgetFill.style.width = `${pct}%`;
        budgetFill.setAttribute('data-percent', String(pct)); budgetFill.classList.toggle('over-budget', over);
      }
      if (budgetWarning) {
        budgetWarning.hidden = !over; budgetWarning.classList.toggle('error', over);
        budgetWarning.textContent = over ? `超出 ${limit.toLocaleString()} 字符预算（24k 预算限制）：不会自动截断，超预算发送将被后端拒绝，请减少选择或分次提问。` : '';
      }
    }
    function controls() {
      const unavailable = !chat.available || !chat.sessionId || chat.draftLoading;
      $('paper-chat-input').disabled=chat.draftLoading;
      for (const id of ['paper-chat-open', 'paper-chat-draft', 'paper-chat-send', 'paper-chat-auto']) $(id).disabled = unavailable || chat.busy;
      $('paper-chat-auto').disabled ||= !settingsWritable || autoPreferenceSaving;
      for (const id of ['paper-chat-new', 'paper-chat-choose', 'paper-chat-all']) $(id).disabled = unavailable || !getPaper()?.pdf;
      if (chat.catalogTruncated || chat.catalog.some(note => note.identity_reliable === false && note.identity_source === 'duplicate-pdf-nm')) $('paper-chat-all').disabled = true;
      $('annotation-chat-actions').hidden = !chat.available;
      $('legacy-feedback-controls').hidden = chat.available;
      $('legacy-feedback').hidden = chat.available;
      decorateAnnotations();
    }
    function remember(publish = true) {
      if (!chat.paperId || chat.draftLoading) return;
      const value={ draft: $('paper-chat-input').value, annotationRefs: chat.notes.map(ref => ({ ...ref })), selection: chat.selection, failed: chat.failed };
      if(window.PaperLibraryLocalState.byteLength(value)>DRAFT_BYTES){status('本篇草稿超过保存上限，内容仍保留在当前页面。请缩小选择后再切换论文。',true);return false;}
      drafts.delete(chat.paperId);
      drafts.set(chat.paperId,value);
      const paperId=chat.paperId,ticket=chat.ticket;
      if(persistence)void persistence.put(`chat:${paperId}`,value).then(()=>{if(isCurrent(paperId,ticket))chat.storedDraft=true;}).catch(error=>{if(isCurrent(paperId,ticket))status(`对话草稿尚未保存到本地服务：${error.message}`,true);});
      while (drafts.size > 12) drafts.delete(drafts.keys().next().value);
      while(window.PaperLibraryLocalState.byteLength([...drafts])>DRAFT_BYTES&&drafts.size>1)drafts.delete(drafts.keys().next().value);
      if (publish) return changed();
    }
    function contextLabel() {
      const text = [chat.notes.length ? `批注 ${chat.notes.length} 条` : '', chat.selection ? `第 ${chat.selection.page} 页选文` : ''].filter(Boolean).join(' ＋ ');
      $('paper-chat-context-label').textContent = `${text} · 查看/调整`;
      $('paper-chat-context').hidden = !text;
      const selected = new Map(chat.notes.map(ref => [ref.id, ref.version]));
      const changedRefs = chat.catalogReady ? chat.notes.filter(ref => !chat.catalog.some(note => note.id === ref.id && note.version === ref.version)) : [];
      const sourceCharacters = sourceCharacterCount();
      $('paper-chat-coverage').textContent = changedRefs.length ? `${changedRefs.length} 条已选批注已更新或删除。请在「本次已选」中核对后发送。` : text ? `已选 ${chat.notes.length} / ${chat.catalogReady ? `${chat.catalogTotal}${chat.catalogTruncated ? '+' : ''}` : '…'} 条用户批注${sourceCharacters ? ` · 原文与评论 ${sourceCharacters.toLocaleString()} 字符` : ''}。发送前核对完整引用长度。` : '可直接追问，也可添加批注；保存与选择不会发送消息。';
      const pendingCount = chat.catalog.filter(note => note.status !== 'sent').length;
      $('paper-chat-new').textContent = `新增与更新 ${pendingCount}${chat.catalogTruncated ? '+' : ''}`;
      $('paper-chat-all').textContent = `全部 ${chat.catalogReady ? chat.catalogTotal : '…'}`;
      const suggestions = chat.catalog.filter(note => chat.suggestions.has(note.id) && selected.get(note.id) !== note.version);
      $('paper-chat-new-suggestion').hidden = suggestions.length === 0;
      $('paper-chat-new-suggestion-label').textContent = `又新增或更新 ${suggestions.length} 条，当前选择保持不变。`;
      if (!$('paper-reference-drawer').hidden) renderCatalog();
      renderMaterialBar();
      renderAutoSuggestions();
      decorateAnnotations();
    }
    function renderAutoSuggestions(force = false) {
      if (!suggestList) return;
      const paper = getPaper?.(), page = Number($('page-number')?.value) || 1;
      const items = suggestQuestions({ paperTitle: paper?.title || '', selectedCount: chat.notes.length, hasSelectionText: Boolean(chat.selection), currentPage: page, catalogCount: chat.catalogReady ? chat.catalog.length : 0, hasReply: Boolean(lastAssistantId), batch: suggestBatch });
      const sig = JSON.stringify([chat.paperId, suggestBatch, items.map(item => item.prompt)]);
      if (!force && sig === suggestSig) return;
      suggestSig = sig;
      const fragment = document.createDocumentFragment();
      for (const item of items) {
        const card = element('button', 'paper-chat-suggest-card'); card.type = 'button'; card.title = `${item.prompt}\n（点击填入输入框，编辑后再发送）`;
        card.setAttribute('data-suggest-tag', item.tag);
        card.append(element('span', 'paper-chat-suggest-tag', item.tag), element('span', 'paper-chat-suggest-label', item.label));
        card.addEventListener('click', () => { fillDraft(item.prompt); });
        fragment.append(card);
      }
      suggestList.replaceChildren(fragment);
    }
    function syncPlacement(value) {
      const placement = value || panels?.getConversationPlacement?.() || 'rail';
      placeRailBtn?.setAttribute?.('aria-pressed', String(placement === 'rail'));
      placeFloatBtn?.setAttribute?.('aria-pressed', String(placement === 'float'));
      if ($('conversation-tab')?.dataset) $('conversation-tab').dataset.chatPlacement = placement;
    }
    const cardAnnotationIds = card => card.dataset.annotationParts ?
      JSON.parse(card.dataset.annotationParts) : [card.dataset.annotationId];
    function decorateAnnotations() {
      const toggle=$('discuss-all-notes'),cancel=$('annotation-bulk-cancel'),all=$('annotation-bulk-page');
      $('draft-all-notes').hidden=bulkSelecting;
      toggle.textContent=bulkSelecting?`提问（${chat.notes.length}）`:'开始选取提问批注';
      toggle.setAttribute('aria-pressed',String(bulkSelecting));
      toggle.title=bulkSelecting?'一次提问所有已勾选批注；使用论文对话中已有的问题，未填写时解读所选批注。':'开启侧栏批量勾选，选好后直接提问。';
      toggle.disabled=!chat.available||chat.draftLoading||chat.busy||bulkBusy||(bulkSelecting&&!chat.notes.length);
      if(cancel){cancel.hidden=!bulkSelecting;cancel.disabled=bulkBusy||chat.busy;}
      if(all){all.hidden=!bulkSelecting;all.disabled=bulkBusy||chat.busy;}
      const list=$('annotation-list');
      for(const card of list?.querySelectorAll?.(':scope > .annotation-card')||[]) {
        const ids=cardAnnotationIds(card),isCurrentPaper=card.dataset.paperId===chat.paperId;
        let label=card.querySelector(':scope > .annotation-bulk-check');
        if(!bulkSelecting||!isCurrentPaper){label?.remove();card.classList.remove('annotation-bulk-selected');continue;}
        if(!label){
          label=element('label','annotation-bulk-check');const box=element('input');box.type='checkbox';box.setAttribute('aria-label','选取这条批注提问');
          label.append(box,element('span','','选取提问'));card.prepend(label);
          box.addEventListener('change',()=>{
            if(bulkBusy||chat.busy||card.dataset.paperId!==chat.paperId)return;
            if(!box.checked){ids.forEach(removeReference);return;}
            const notes=ids.map(id=>chat.catalog.find(value=>value.id===id));
            if(notes.every(Boolean))setReferences(notes);else void useNotes(ids.map(id=>({id})));
            decorateAnnotations();
          });
        }
        const box=label.querySelector('input');box.checked=ids.every(id=>chat.notes.some(ref=>ref.id===id));box.disabled=bulkBusy||chat.busy;
        card.classList.toggle('annotation-bulk-selected',box.checked);
      }
    }
    async function selectVisibleAnnotations() {
      if(!bulkSelecting||bulkBusy||chat.busy)return;
      const id=chat.paperId,ticket=chat.ticket;
      const ids=[...($('annotation-list')?.querySelectorAll?.(':scope > .annotation-card')||[])].filter(card=>card.dataset.paperId===id).flatMap(cardAnnotationIds);
      try{const notes=await catalog(true);if(isCurrent(id,ticket))setReferences(notes.filter(note=>ids.includes(note.id)));}catch(error){toast(error.message,true);}
    }
    async function submitBulk() {
      if(bulkBusy||chat.busy||!chat.notes.length)return;
      const id=chat.paperId,ticket=chat.ticket,ids=chat.notes.map(ref=>ref.id);
      bulkBusy=true;decorateAnnotations();
      try{
        await beforeSendAnnotations?.(id,ids);
        if(!isCurrent(id,ticket))return;
        const latest=await catalog(true);if(!isCurrent(id,ticket))return;
        const notes=ids.map(id=>latest.find(note=>note.id===id));
        if(notes.some(note=>!note?.version))throw new Error('部分已选批注已删除或尚未保存，请取消对应勾选后重试。');
        if(!setReferences(notes))return;
        const draft=$('paper-chat-input').value,question=draft.trim()||'请结合引用内容回应我的阅读批注，并指出值得核验的问题。';
        const refs=notes.map(note=>({id:note.id,version:note.version}));
        navigate('conversation');
        if(await send(false,{id,question,annotation_refs:refs})&&isCurrent(id,ticket)){
          chat.notes=chat.notes.filter(ref=>!refs.some(sent=>sent.id===ref.id&&sent.version===ref.version));
          if($('paper-chat-input').value===draft)$('paper-chat-input').value='';
          bulkSelecting=false;contextLabel();remember();
        }
      }catch(error){if(isCurrent(id,ticket))toast(error.message,true);}
      finally{if(isCurrent(id,ticket)){bulkBusy=false;decorateAnnotations();}}
    }
    function validRefs(value) {
      if (!Array.isArray(value) || value.length > MAX_REFS) return [];
      return value.filter(ref => ref && typeof ref.id === 'string' && ref.id.length <= 160 && typeof ref.version === 'string' && ref.version.length <= 160).map(ref => ({ id: ref.id, version: ref.version }));
    }
    async function catalog(force = false) {
      if (!chat.available || !chat.paperId || !getPaper()?.pdf) return [];
      if (chat.catalogReady && !force) return chat.catalog;
      const id = chat.paperId, ticket = chat.ticket;
      if (chat.catalogPromise) {
        if (!force) return chat.catalogPromise;
        // A save may finish while an earlier read still represents the old PDF.
        // Wait for that read, then explicitly request the post-save catalog.
        try { await chat.catalogPromise; } catch { /* The requested refresh can recover. */ }
        return isCurrent(id, ticket) ? catalog(true) : [];
      }
      const promise = (async () => {
        $('paper-reference-read-status').textContent = '正在读取这篇论文的批注…';
        const result = await api('chat_catalog', { id });
        if (!isCurrent(id, ticket)) return [];
        const annotations = (result.annotations || []).filter(isUserNote);
        if (annotations.length > MAX_REFS) throw new Error('批注目录超过界面读取上限，请缩小文献范围。');
        chat.catalog = annotations; chat.catalogReady = true;
        chat.catalogTotal = result.total ?? chat.catalog.length; chat.catalogTruncated = Boolean(result.truncated);
        const configuredLimit = Number(result.limits?.source_characters);
        if (Number.isInteger(configuredLimit) && configuredLimit >= 1000 && configuredLimit <= 96000) sourceBudget = configuredLimit;
        contextLabel(); controls();
        return chat.catalog;
      })();
      chat.catalogPromise = promise;
      try { return await promise; }
      catch (error) { if (isCurrent(id, ticket)) { $('paper-reference-read-status').textContent = error.message; status(error.message, true); } throw error; }
      finally { if (chat.catalogPromise === promise) chat.catalogPromise = null; }
    }
    function setReferences(notes) {
      if (notes.some(note => note.identity_reliable === false && note.identity_source === 'duplicate-pdf-nm')) { toast('存在重复批注标识，无法可靠确定引用内容。请先修复 PDF 中的重复标识，或选择其他批注。', true); return false; }
      const merged = new Map(chat.notes.map(ref => [ref.id, ref]));
      for (const note of notes) if (note?.id && note.version && isUserNote(note)) merged.set(note.id, { id: note.id, version: note.version });
      if (merged.size > MAX_REFS) { toast(`本次最多暂存 ${MAX_REFS} 条引用，请缩小选择。`, true); return false; }
      chat.notes = [...merged.values()]; contextLabel(); remember(); return true;
    }
    function removeReference(id) { chat.notes = chat.notes.filter(ref => ref.id !== id); contextLabel(); remember(); }
    function renderCatalog() {
      const focusedId = document.activeElement?.dataset?.referenceId, renderedBoxes = new Map();
      const selected = new Map(chat.notes.map(ref => [ref.id, ref]));
      const query = $('paper-reference-search').value.trim().toLocaleLowerCase(), page = Number($('paper-reference-page').value), scope = $('paper-reference-scope').value;
      const rows = [...chat.catalog];
      if (scope === 'selected') for (const ref of chat.notes) if (!rows.some(note => note.id === ref.id)) rows.push({ ...ref, missing: true });
      const filtered = rows.filter(note => (scope !== 'pending' || note.status !== 'sent') && (scope !== 'selected' || selected.has(note.id)) && (!page || note.page === page) && (!query || `${note.id} ${note.text || ''} ${note.comment || ''}`.toLocaleLowerCase().includes(query)));
      chat.offset = Math.min(chat.offset, Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1) * PAGE_SIZE);
      const fragment = document.createDocumentFragment();
      for (const note of filtered.slice(chat.offset, chat.offset + PAGE_SIZE)) {
        const card = element('article', 'paper-reference-row'), label = element('label', 'paper-reference-check'), box = element('input'); box.type = 'checkbox'; box.checked = selected.has(note.id);
        if (box.dataset) box.dataset.referenceId = note.id;
        renderedBoxes.set(note.id, box);
        box.disabled = note.identity_reliable === false && note.identity_source === 'duplicate-pdf-nm' && !box.checked;
        box.addEventListener('change', () => box.checked ? setReferences([note]) : removeReference(note.id));
        const details = element('span', 'paper-reference-detail');
        const outdated = selected.has(note.id) && selected.get(note.id).version !== note.version;
        details.append(element('strong', '', `${note.missing ? '原批注已删除或当前目录未包含' : `第 ${note.page} 页`} · ${note.missing ? '请移除引用' : outdated ? '内容已更新' : note.status === 'sent' ? '已发送' : note.status === 'updated' ? '发送后已更新' : '未发送'}`));
        details.append(element('small', 'muted', note.id));
        if (note.identity_source === 'duplicate-pdf-nm') details.append(element('p', 'error', '重复批注标识 · 不能可靠引用，请先修复 PDF。'));
        else if (note.identity_reliable === false) details.append(element('p', 'muted', '此批注使用位置标识；外部阅读器重写 PDF 后可能需要重新选择。'));
        if (note.text) details.append(element('blockquote', '', note.text));
        if (note.comment) details.append(element('p', '', note.comment));
        label.append(box, details); card.append(label);
        if (outdated) {
          const adopt = element('button', 'button subtle', '采用当前版本'); adopt.type = 'button'; adopt.addEventListener('click', () => setReferences([note])); card.append(adopt);
        }
        fragment.append(card);
      }
      if (!filtered.length) fragment.append(element('p', 'paper-chat-empty', chat.catalogReady ? '没有符合条件的批注。选择其他范围或清除筛选。' : '正在读取批注…'));
      $('paper-reference-list').replaceChildren(fragment);
      if (focusedId) renderedBoxes.get(focusedId)?.focus();
      $('paper-reference-page-label').textContent = filtered.length ? `${chat.offset + 1}–${Math.min(chat.offset + PAGE_SIZE, filtered.length)} / ${filtered.length}` : '0 条';
      $('paper-reference-prev').disabled = chat.offset === 0; $('paper-reference-next').disabled = chat.offset + PAGE_SIZE >= filtered.length;
      const ambiguous = chat.catalog.filter(note => note.identity_source === 'duplicate-pdf-nm').length;
      $('paper-reference-read-status').textContent = (chat.catalogTruncated ? `当前目录仅包含 ${chat.catalog.length} 条，尚未完整读取；「全部」不可用。可选择已显示条目。` : `共 ${chat.catalogTotal} 条用户批注。列表显示摘要，发送时读取完整内容。`) + (ambiguous ? ` ${ambiguous} 条使用重复标识，无法选择。` : '');
      $('paper-reference-selection').hidden = !chat.selection;
      $('paper-reference-selection-label').textContent = chat.selection ? `临时选文 · 第 ${chat.selection.page} 页\n${chat.selection.text}` : '';
    }
    async function openDrawer(scope = 'all') {
      $('paper-reference-drawer').hidden = false; $('paper-chat-context-label').setAttribute?.('aria-expanded', 'true');
      $('paper-reference-scope').value = scope; chat.offset = 0; renderCatalog();
      try { await catalog(); renderCatalog(); } catch { /* Visible status provides recovery. */ }
    }
    function closeDrawer() { $('paper-reference-drawer').hidden = true; $('paper-chat-context-label').setAttribute?.('aria-expanded', 'false'); }
    async function addAll() {
      const id = chat.paperId, ticket = chat.ticket;
      try { const notes = await catalog(); if (!isCurrent(id, ticket)) return false; if (chat.catalogTruncated) throw new Error('批注目录尚未完整读取，不能把其中一部分称为全部。请手动选择已显示条目。'); return setReferences(notes); }
      catch (error) { status(error.message, true); return false; }
    }
    function stopTimer() { clearTimeout(chat.timer); chat.timer = null; }
    function schedule() {
      stopTimer();
      if (chat.visible && chat.available && document.visibilityState !== 'hidden') chat.timer = setTimeout(() => history(), 4000);
    }
    function bridge(action, payload = {}) {
      if (window.parent === window) return Promise.reject(new Error('请从 DSH 的文献库面板打开主对话。'));
      const requestId = nonce();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { pending.delete(requestId); reject(new Error('主对话暂未响应，草稿已保留。请刷新 DSH 后重试。')); }, 20000);
        pending.set(requestId, { resolve, reject, timer });
        window.parent.postMessage({ type: 'paper-library:conversation-action', version: 1, requestId, action, ...payload }, window.location.origin);
      });
    }
    window.addEventListener('message', event => {
      if (event.source !== window.parent || event.origin !== window.location.origin || event.data?.type !== 'paper-library:conversation-result' || event.data.version !== 1) return;
      const request = pending.get(event.data.requestId);
      if (!request) { if (event.data.relay && !event.data.ok) toast(event.data.error || '主对话操作未完成，阅读草稿已保留。', true); return; }
      pending.delete(event.data.requestId); clearTimeout(request.timer);
      if (event.data.ok) request.resolve(event.data); else request.reject(new Error(event.data.error || '主对话操作未完成。'));
    });
    async function ensure(id = chat.paperId, { verify = false } = {}) {
      if (!chat.available || !id) return null;
      const ticket = chat.ticket;
      if (chat.ensure?.id === id && chat.ensure.ticket === ticket) return chat.ensure.promise;
      if (!verify && chat.sessionId && id === chat.paperId) return chat.sessionId;
      const promise = (async () => {
        const context = getContext();
        const result = await api('chat_ensure', { id, ...(context?.sessionId ? { source_session_id: context.sessionId } : {}) });
        if (!isCurrent(id, ticket)) return null;
        chat.sessionId = result.sessionId; controls();
        status(result.created ? '已建立这篇论文的 DSH 对话，尚未调用模型。' : '继续这篇论文已有的 DSH 对话。');
        if (result.created && window.parent !== window) bridge('refresh').catch(() => {});
        return result.sessionId;
      })();
      chat.ensure = { id, ticket, promise };
      try { return await promise; } finally { if (chat.ensure?.promise === promise) chat.ensure = null; }
    }
    function renderHistory(result) {
      if (result.annotation_usage && result.usage_revision !== chat.usageRevision) {
        for (const note of chat.catalog) {
          const used = Object.hasOwn(result.annotation_usage, note.id) ? result.annotation_usage[note.id] : undefined;
          note.status = used === note.version ? 'sent' : used ? 'updated' : 'new';
        }
        chat.usageRevision = result.usage_revision; contextLabel();
      }
      const historyKey = JSON.stringify([result.messages || [],result.feedback||[]]);
      if (historyKey !== chat.historyKey) {
      const list = $('paper-chat-messages');
      const previousTop = list.scrollTop || 0;
      const followLatest = chat.historyKey === undefined || (list.scrollHeight || 0) - previousTop - (list.clientHeight || 0) < 80;
      const fragment = document.createDocumentFragment();
      let remaining = 48000;
      for (const message of (result.messages || []).slice(-20)) {
        if (!['user', 'assistant'].includes(message.role) || typeof message.text !== 'string' || remaining <= 0) continue;
        const text = message.text.slice(0, Math.min(6000, remaining)); remaining -= text.length;
        const card = element('article', `paper-chat-message ${message.role}`);
        const body = element('div', 'paper-markdown');
        if(window.PaperMarkdown)window.PaperMarkdown.render(body,text);else body.textContent=text;
        card.append(element('header', '', message.role === 'user' ? '你' : 'DSH · AI 回复'), body);
        for (const reference of (message.references || []).slice(0, 8)) {
          if (!reference.snapshot_id) continue;
          const referencePaper = reference.paperId || chat.paperId;
          const wrapper = element('div', 'paper-chat-history-reference'), button = element('button', 'button subtle', `查看当次引用 · ${reference.count || 0} 条批注`), body = element('div', 'paper-chat-reference-preview');
          button.type = 'button'; body.hidden = true; let loading = false;
          button.addEventListener('click', async () => {
            if (loading) return;
            if (!body.hidden) { body.hidden = true; body.replaceChildren(); button.textContent = `查看当次引用 · ${reference.count || 0} 条批注`; return; }
            loading = true; button.disabled = true;
            try {
              const result = await api('chat_reference', { id: referencePaper, snapshot_id: reference.snapshot_id });
              body.replaceChildren(element('p', '', result.text));
              const pages = [...new Set((result.annotation_refs || []).map(ref => ref.page).filter(page => Number.isInteger(page) && page > 0))];
              for (const page of (pages.length ? pages : reference.pages || []).slice(0, 30)) {
                const link = element('button', 'button subtle', `返回第 ${page} 页`); link.type = 'button';
                link.addEventListener('click', () => navigateReference?.(referencePaper, page)); body.append(link);
              }
              body.hidden = false; button.textContent = '收起当次引用';
            } catch (error) { toast(error.message, true); }
            finally { loading = false; button.disabled = false; }
          });
          wrapper.append(button, body); card.append(wrapper);
        }
        if (message.truncated || text.length < message.text.length) card.append(element('small', 'muted', '较长消息可在主对话中完整阅读。'));
        if (message.role === 'assistant' && message.id && getPaper()?.pdf && !message.partial && !message.interrupted) {
          const saved=(result.feedback||[]).find(value=>value.message_id===message.id);
          const button = element('button', 'button subtle', saved?.status==='saved'?'已保存到批注回复':saved?'重试保存回复':'保存这条回复到 PDF'); button.type = 'button';button.disabled=saved?.status==='saved';
          if(saved?.status==='failed'||saved?.status==='pending')card.append(element('p','small error',saved.error||'回复保存结果尚未确认，可重试；DSH 对话中的原回复仍保留。'));
          button.addEventListener('click', async () => {
            const id = chat.paperId; button.disabled = true;
            try { await api('chat_save_feedback', { id, message_id: message.id }); toast('AI 回复已保存到 PDF'); await savedFeedback(id); }
            catch (error) { toast(error.message, true); } finally { button.disabled = false; }
          });
          card.append(button);
        }
        fragment.append(card);
      }
      const lastAssistant = (result.messages || []).filter(m => m.role === 'assistant').at(-1);
      const nextAssistantId = lastAssistant?.id || (lastAssistant ? `text:${lastAssistant.text?.length || 0}` : null);
      if (nextAssistantId !== lastAssistantId) { lastAssistantId = nextAssistantId; renderAutoSuggestions(); }
      const hasMessages = Boolean(fragment.childNodes.length);
      if (!hasMessages) {
        const welcome = element('div', 'paper-chat-welcome');
        welcome.append(element('span', 'paper-chat-welcome-badge', '论文专属对话'),
          element('p', 'paper-chat-empty', '对话已经准备好。引用一条批注，或直接写下关于这篇论文的问题。'));
        const tips = element('div', 'paper-chat-welcome-tips');
        for (const [lead, text] of [['直接提问', '从下方「建议提问」挑一条填入输入框改一改，或直接输入后按 Ctrl/⌘+Enter 发送。'], ['带材料追问', '把批注「选作提问材料」或在 PDF 上划词点「问 DSH」，选中内容会进入上方提问材料区。'], ['原生主对话', '想用 DSH 工具与模型审批可点「主对话 ↗」，右侧阅读器会继续留在侧栏。']]) {
          const row = element('p', 'paper-chat-welcome-tip'), strong = element('strong', '', `${lead}：`);
          row.append(strong, element('span','',text)); tips.append(row);
        }
        welcome.append(tips);
        const guideToggle = element('button', 'button subtle paper-chat-welcome-guide-btn', '展开模式与写回说明'); guideToggle.type = 'button';
        guideToggle.addEventListener('click', () => { const g = $('paper-chat-guide'); if (g) { g.open = !g.open; guideToggle.textContent = g.open ? '收起模式与写回说明' : '展开模式与写回说明'; } });
        welcome.append(guideToggle); fragment.append(welcome);
      }
      list.replaceChildren(fragment);
      list.classList.toggle('is-empty', !hasMessages);
      list.scrollTop = followLatest ? list.scrollHeight : previousTop;
      chat.historyKey = historyKey;
      }
      $('paper-chat-history-note').textContent = result.hasMore ? '这里只显示最近的消息，完整历史保留在 DSH 主对话。' : '';
      const model = result.model;
      $('paper-chat-model').textContent = model?.model || model?.id || '宿主模型';$('paper-chat-model').title=[model?.provider,model?.model||model?.id,model?.reasoningEffort].filter(Boolean).join(' / ');
      if (result.running) status('回复中…');
      else if (result.error) status(result.error, true);
      else if (result.outcome && !['completed', 'complete', 'success', 'stop'].includes(result.outcome)) status('这轮回复已停止或未完成，请打开主对话查看原因并继续。', true);
      else if (!chat.busy && !chat.failed) status('已同步');
    }
    async function history() {
      if (!chat.available || !chat.paperId || chat.historyLoading) return;
      const id = chat.paperId, ticket = chat.ticket; chat.historyLoading = true;
      try {
        if (!await ensure(id) || !isCurrent(id, ticket)) return;
        const result = await api('chat_history', { id });
        if (isCurrent(id, ticket)) {
          renderHistory(result);
          const key=JSON.stringify((result.feedback||[]).filter(value=>value.status==='saved'));
          if(key!==chat.feedbackKey){chat.feedbackKey=key;if(key!=='[]')await savedFeedback(id);}
        }
      } catch (error) { if (isCurrent(id, ticket)) status(error.message, true); }
      finally { chat.historyLoading = false; schedule(); }
    }
    function requestArgs(question) {
      return { id: chat.paperId, question, annotation_refs: chat.notes.map(ref => ({ ...ref })), ...(chat.selection ? { selection: { ...chat.selection } } : {}) };
    }
    async function send(automatic = false, explicitArgs = null) {
      if (chat.busy) {
        if (automatic) toast('批注已保存，尚未发送。上一条消息正在提交；请稍后点击「选作提问材料」后发送。', true);
        return;
      }
      if (!chat.available || !chat.paperId) return;
      const question = $('paper-chat-input').value.trim();
      if (!explicitArgs && !question && !chat.notes.length && !chat.selection) { toast('先写下问题，或引用一条批注。'); return; }
      const args = explicitArgs || requestArgs(question || '请结合引用内容回应我的阅读批注，并指出值得核验的问题。');
      const fingerprint = JSON.stringify(args);
      let submission = chat.failed?.fingerprint === fingerprint ? chat.failed : { fingerprint, requestId: nonce(), snapshotId: null };
      const id = chat.paperId, ticket = chat.ticket, draft = $('paper-chat-input').value;
      chat.busy = true; controls(); status(automatic ? '批注已保存，正在发送到论文对话…' : '正在发送到论文对话…');
      try {
        if (!await ensure(id) || !isCurrent(id, ticket)) return;
        if (!submission.snapshotId) {
          const snapshot = await api('chat_context', args);
          if (!isCurrent(id, ticket)) return;
          submission = { ...submission, snapshotId: snapshot.snapshot_id };
          chat.failed = submission.snapshotId ? submission : null; remember();
        }
        await api('chat_send', { id, snapshot_id: submission.snapshotId, request_id: submission.requestId });
        if (!isCurrent(id, ticket)) return;
        chat.failed = null;
        if (!automatic && $('paper-chat-input').value === draft && JSON.stringify(requestArgs(question || '请结合引用内容回应我的阅读批注，并指出值得核验的问题。')) === fingerprint) { $('paper-chat-input').value = ''; chat.notes = []; chat.selection = null; contextLabel(); }
        remember(); status('消息已交给 DSH；引用状态将在会话日志确认后更新。'); await history();return true;
      } catch (error) {
        if (isCurrent(id, ticket)) {
          chat.failed = submission.snapshotId ? submission : null; remember();
          status(`${error.message}${submission.snapshotId ? ' 再次发送相同内容会沿用本次快照和请求标识。' : ' 问题与引用已保留，请调整引用或刷新后重试。'}`, true);
        }
      } finally { if (isCurrent(id, ticket)) { chat.busy = false; controls(); schedule(); } }
    }
    async function openMain(draft = false) {
      const id = chat.paperId, ticket = chat.ticket;
      try {
        const sessionId = await ensure(id, { verify: true }); if (!sessionId || !isCurrent(id, ticket)) return;
        let prepared;
        if (draft) {
          const result = await api('chat_context', requestArgs($('paper-chat-input').value.trim() || '请结合引用内容回应我的阅读问题。'));
          if (!isCurrent(id, ticket)) return;
          prepared = result;
        }
        if (remember() === false) throw new Error('阅读草稿超过暂存上限，请先保存批注或缩短文字，再打开主对话。');
        await bridge(draft ? 'draft' : 'open', { sessionId, ...(prepared ? { text: prepared.text, draft_text: prepared.draft_text, reference: prepared.reference, snapshot_id: prepared.snapshot_id } : {}) });
        if (draft) toast('已追加到论文主对话的输入框，尚未发送。');
      } catch (error) { status(error.message, true); }
    }
    async function paperOpened(item) {
      // The outer reader has already selected the new paper. Keep the previous
      // draft locally without publishing it under the new paper's identity.
      remember(false); stopTimer();
      bulkSelecting=false;bulkBusy=false;chat.paperId = item.id; chat.sessionId = null; ++chat.ticket; chat.catalog = []; chat.catalogReady = false; chat.catalogTotal = 0; chat.catalogTruncated = false; chat.catalogPromise = null; chat.offset = 0; chat.usageRevision = null; chat.suggestions = new Set(); chat.busy = false;
      suggestBatch=0;lastAssistantId=null;suggestSig='';renderAutoSuggestions(true);
      const ticket=chat.ticket,preferenceTicket=preferenceRevision;let previous=drafts.get(item.id);
      chat.storedDraft=false;chat.draftLoading=Boolean(persistence);controls();
      if(persistence){
        chat.notes=[];chat.selection=null;chat.failed=null;$('paper-chat-input').value='';$('paper-chat-messages').replaceChildren();contextLabel();status('正在读取这篇论文的对话草稿…');
        try{previous=await persistence.get(`chat:${item.id}`);if(!isCurrent(item.id,ticket))return;chat.storedDraft=previous!==null;}
        catch(error){if(isCurrent(item.id,ticket)){chat.storedDraft=true;status(`暂时无法读取对话草稿：${error.message}。请点击刷新重试。`,true);}return;}
      }
      if(previous&&(!Array.isArray(previous.annotationRefs)||typeof previous.draft!=='string'||previous.draft.length>12000)){status('保存的对话草稿格式无效，请先导出并检查本地状态。',true);return;}
      chat.draftLoading=false;
      chat.notes = validRefs(previous?.annotationRefs); chat.selection = previous?.selection || null; chat.failed = previous?.failed || null;
      chat.historyKey = undefined;
      chat.feedbackKey = undefined;
      $('paper-chat-input').value = previous?.draft || ''; $('paper-chat-messages').replaceChildren(); closeDrawer(); contextLabel(); controls();
      if(preferenceTicket===preferenceRevision)$('paper-chat-auto').checked = settingsWritable&&autoEnabled;
      if (!chat.available) { status('请从 DSH 右侧的文献库打开，便可为每篇论文建立对话。'); return; }
      status('正在准备这篇论文的 DSH 对话…');
      try { await ensure(item.id); if (chat.paperId !== item.id) return; await catalog(); if (chat.visible) await history(); } catch (error) { if (chat.paperId === item.id) status(error.message, true); }
    }
    async function useNotes(selection) {
      if (!selection.length || !selection.every(isUserNote)) return;
      const ids = selection.map(note => note.id);
      if (ids.every(id => chat.notes.some(ref => ref.id === id))) {
        ids.forEach(removeReference);
        toast('已移出提问材料');
        return;
      }
      const id = chat.paperId, ticket = chat.ticket;
      try {
        const notes = await catalog(true); const current = ids.map(id => notes.find(value => value.id === id));
        if (!isCurrent(id, ticket)) return;
        if (current.some(note => !note)) throw new Error('当前引用目录缺少选段，请刷新批注后重试。');
        if (setReferences(current)) {
          revealPanel(); flashMaterialBar();
          $('paper-chat-input').focus();
          toast(`已选作提问材料 · 共 ${chat.notes.length} 条，尚未发送`);
        }
      } catch (error) { toast(error.message, true); }
    }
    const prompts=document.createElement('div');prompts.className='paper-chat-suggestions';prompts.setAttribute('aria-label','常见论文问题');
    for(const [label,question] of [['主要贡献','这篇论文的主要贡献是什么？请区分作者主张和原文证据。'],['数据集','这篇论文使用了哪些数据集？规模、来源和获取方式是什么？'],['方法','请解释这篇论文的方法和关键假设。'],['实验结果','主要实验结果是什么？与哪些基线比较？'],['局限','这篇论文有哪些局限和尚未解决的问题？']]){const b=document.createElement('button');b.type='button';b.className='button subtle';b.textContent=label;b.addEventListener('click',()=>fillDraft(question));prompts.append(b);}

    materialBar=makeViewNode('paper-chat-material-bar','div','paper-chat-material-bar');
    const scopeRow=element('div','paper-chat-scope-row');
    const scopeLabel=element('label','small','作用域 ');scopeSelect=makeViewNode('paper-chat-scope-select','select');scopeSelect.setAttribute('aria-label','提问材料作用域');
    for(const [value,label] of [['default','当前 PDF · 当前材料'],['page','当前页批注（筛选本页）'],['selected','选中批注 0 条']]){const option=element('option','',label);option.value=value;scopeSelect.append(option);}
    scopeSelect.value='default';scopeLabel.append(scopeSelect);
    const snapshotBadge=element('span','paper-chat-snapshot-badge small muted','快照发送 · 回复可写回 PDF');snapshotBadge.title='发送时冻结当次材料快照（可复现）；AI 回复可一键写回为 PDF 批注';
    scopeRow.append(scopeLabel,snapshotBadge);
    materialChips=makeViewNode('paper-chat-material-chips','div','paper-chat-material-chips');materialChips.setAttribute('aria-label','已选提问材料');
    const budgetRow=element('div','paper-chat-budget-row');
    budgetLabel=makeViewNode('paper-chat-budget-label','span','small');budgetLabel.classList.toggle('small',true);
    budgetBar=makeViewNode('paper-chat-budget-bar','div','paper-chat-budget-track');budgetBar.setAttribute('role','progressbar');budgetBar.setAttribute('aria-label','提问材料字符预算');
    budgetFill=element('div','paper-chat-budget-fill');budgetBar.append(budgetFill);
    budgetWarning=makeViewNode('paper-chat-budget-warning','p','small paper-chat-budget-warning');budgetWarning.hidden=true;
    budgetRow.append(budgetLabel,budgetBar);materialBar.append(scopeRow,materialChips,budgetRow,budgetWarning);
    scopeSelect.addEventListener('change',()=>{
      const value=scopeSelect.value,pageFilter=$('paper-reference-page'),scopeFilter=$('paper-reference-scope');
      if(value==='selected'){scopeFilter.value='selected';pageFilter.value='';}
      else if(value==='page'){const currentPage=Number($('page-number')?.value)||1;pageFilter.value=String(currentPage);scopeFilter.value='all';}
      else{pageFilter.value='';scopeFilter.value='all';}
      if(chat.catalogReady){try{renderCatalog();}catch{}}
    });

    summaryRow=element('div','paper-chat-summary-row');summaryRow.id='paper-chat-summary-level';summaryRow.setAttribute('role','group');summaryRow.setAttribute('aria-label','摘要粒度预设');
    summaryRow.append(element('span','small muted','摘要重跑（填草稿，不自动发送）'));
    const summaryButtons=new Map();
    for(const [key,preset] of Object.entries(SUMMARY_PRESETS)){
      const b=element('button','button subtle',preset.label);b.type='button';b.setAttribute('data-level',key);b.title='选择摘要档位并填入可编辑草稿（追加而不发送，历史回复保留）';
      b.setAttribute('aria-pressed',String(key===summaryLevel));summaryButtons.set(key,b);summaryRow.append(b);
      b.addEventListener('click',()=>{summaryLevel=key;for(const [k,btn] of summaryButtons)btn.setAttribute('aria-pressed',String(k===summaryLevel));fillDraft(preset.text);});
    }
    const presetRow=makeViewNode('paper-chat-preset-chips','div','paper-chat-preset-chips');presetRow.setAttribute('aria-label','Prompt 预设（点击填草稿，不发送）');
    for(const [label,text] of PRESET_PROMPTS){const b=element('button','button subtle paper-chat-preset-chip',label);b.type='button';b.addEventListener('click',()=>fillDraft(text));presetRow.append(b);}
    const form=$('paper-chat-form'),rootTab=$('conversation-tab'),headerBar=$('paper-chat-heading');
    // Header tools: placement switcher + native main-conversation handoff + close.
    const headingTools=element('div','paper-chat-heading-tools'),placeGroup=element('div','paper-chat-placement');
    placeGroup.setAttribute('role','group');placeGroup.setAttribute('aria-label','对话显示位置');
    placeRailBtn=element('button','button subtle','侧栏');placeRailBtn.type='button';placeRailBtn.id='paper-chat-place-rail';placeRailBtn.title='停靠到右侧栏「对话」页签（可拖动宽度、切换左右侧）';
    placeFloatBtn=element('button','button subtle','浮动');placeFloatBtn.type='button';placeFloatBtn.id='paper-chat-place-float';placeFloatBtn.title='以可拖拽、可缩放的悬浮小窗显示（不挤占阅读宽度）';
    placeRailBtn.addEventListener('click',()=>{if(panels?.setConversationPlacement)panels.setConversationPlacement('rail');else panels?.show?.('chat');syncPlacement('rail');});
    placeFloatBtn.addEventListener('click',()=>{if(panels?.setConversationPlacement)panels.setConversationPlacement('float');else panels?.show?.('chat');syncPlacement('float');});
    placeGroup.append(placeRailBtn,placeFloatBtn);
    const closeChatBtn=element('button','button subtle paper-chat-close-panel','×');closeChatBtn.type='button';closeChatBtn.id='paper-chat-close-panel';closeChatBtn.setAttribute('aria-label','关闭论文对话');closeChatBtn.title='关闭论文对话面板（草稿与已选材料保留）';
    closeChatBtn.addEventListener('click',()=>{if(panels?.closeConversation)panels.closeConversation();else panels?.close?.('chat');});
    moveChatNode($('paper-chat-open'),headingTools);headingTools.append(placeGroup,closeChatBtn);moveChatNode(headingTools,headerBar);
    // Mode & guidance bar: explains paper-dedicated session vs native main DSH conversation.
    const guideBar=element('details','paper-chat-guide');guideBar.id='paper-chat-guide';
    const guideSummary=element('summary','paper-chat-guide-summary','模式与提示：本篇 DSH 会话 · 快照写回 · 原生主对话');
    const guideBody=element('div','paper-chat-guide-body');
    guideBody.append(element('p','','在这里发送：冻结当次材料快照（默认 24,000 字符预算），AI 回复可一键保存为 PDF 批注，适合围绕原文证据精读与追问。'),
      element('p','','利用 DSH 原生对话：点「主对话 ↗」在 DSH 主区域打开这篇论文的原生会话（可用宿主原生工具、审批与模型选择，右侧阅读器保留）；点下方「放入主输入框 ↗」只把草稿与冻结引用追加到主输入框，不自动发送。'));
    moveChatNode($('paper-chat-cost-note'),guideBody);guideBar.append(guideSummary,guideBody);
    // Materials section: collapsible, open by default; all batch/drawer/coverage controls live together.
    const materialsSection=element('details','paper-chat-materials-section');materialsSection.id='paper-chat-materials-section';materialsSection.open=true;
    const materialsSummary=element('summary','paper-chat-section-summary'),materialsTitle=element('span','','提问材料');
    materialsCountEl=element('span','paper-chat-materials-count small muted','0');materialsSummary.append(materialsTitle,materialsCountEl);
    const materialsBody=element('div','paper-chat-materials-body');
    for(const node of [$('paper-reference-toolbar'),materialBar,$('paper-chat-context'),$('paper-chat-coverage'),$('paper-chat-new-suggestion'),$('paper-reference-drawer')])moveChatNode(node,materialsBody);
    materialsSection.append(materialsSummary,materialsBody);
    // Automatic suggestions module: context-reactive local suggestions, click fills draft only.
    const autoSection=element('section','paper-chat-auto-suggest');autoSection.id='paper-chat-auto-suggest';autoSection.setAttribute('aria-label','自动建议提问');
    const suggestHead=element('div','paper-chat-suggest-head'),suggestHeadText=element('div','paper-chat-suggest-head-text');
    suggestHeadText.append(element('strong','paper-chat-suggest-title','建议提问'),element('span','small muted paper-chat-suggest-hint','点击填入草稿'));
    const suggestRefresh=element('button','button subtle paper-chat-suggest-refresh','换一批');suggestRefresh.type='button';suggestRefresh.id='paper-chat-suggest-refresh';suggestRefresh.title='换一组建议（本地根据当前材料与论文内容生成，不消耗模型额度）';
    suggestRefresh.addEventListener('click',()=>{suggestBatch+=1;renderAutoSuggestions(true);});
    suggestHead.append(suggestHeadText,suggestRefresh);
    suggestList=element('div','paper-chat-suggest-list');suggestList.id='paper-chat-suggest-list';
    autoSection.append(suggestHead,suggestList);
    // Prompt preset & summary-level library: one collapsible drawer with labeled sub-groups.
    const presetDrawer=element('details','paper-chat-presets-drawer');presetDrawer.id='paper-chat-presets-drawer';
    const presetSummary=element('summary','paper-chat-section-summary','提示词库与摘要粒度（点选填草稿）');
    const presetBody=element('div','paper-chat-presets-body');
    for(const [label,node] of [['常用问题',prompts],['分析模板',presetRow],['摘要粒度',summaryRow]]){
      const group=element('div','paper-chat-preset-group');group.append(element('span','small muted paper-chat-preset-group-label',label));moveChatNode(node,group);presetBody.append(group);
    }
    presetDrawer.append(presetSummary,presetBody);
    const sectionsWrap=element('div','paper-chat-sections');sectionsWrap.append(materialsSection,presetDrawer);
    $('paper-chat-input').rows=3;
    $('paper-chat-input').addEventListener('keydown',event=>{if((event.ctrlKey||event.metaKey)&&event.key==='Enter'&&!event.isComposing){event.preventDefault?.();if(!$('paper-chat-send').disabled)void send();}});
    const shortcutHint=element('span','small muted paper-chat-shortcut-hint','⌘/Ctrl+Enter 发送');
    const shortcutRow=$('paper-chat-send')?.parentElement;moveChatNode(shortcutHint,shortcutRow);
    // Final vertical order: header, guide, messages (flex:1), history note, collapsible sections, fixed composer, auto-companion foot.
    for(const node of [headerBar,guideBar,$('paper-chat-messages'),$('paper-chat-history-note'),sectionsWrap,autoSection,form,$('paper-chat-auto-row')])moveChatNode(node,rootTab);
    syncPlacement();renderMaterialBar();renderAutoSuggestions(true);
    $('paper-chat-form').addEventListener('submit', event => { event.preventDefault(); void send(); });
    $('paper-chat-input').addEventListener('input', remember);
    $('paper-chat-open').addEventListener('click', () => openMain());
    $('paper-chat-draft').addEventListener('click', () => openMain(true));
    $('paper-chat-refresh').addEventListener('click', async () => { try { if(chat.draftLoading){await paperOpened(getPaper());return;}await catalog(true); await history(); } catch { /* status shown */ } });
    $('paper-chat-clear-context').addEventListener('click', () => { chat.notes = []; chat.selection = null; contextLabel(); remember(); });
    const bulkCancel=element('button','button subtle','取消选取');bulkCancel.id='annotation-bulk-cancel';bulkCancel.type='button';bulkCancel.hidden=true;bulkCancel.addEventListener('click',()=>{bulkSelecting=false;decorateAnnotations();});
    const bulkPage=element('button','button subtle','本页全选');bulkPage.id='annotation-bulk-page';bulkPage.type='button';bulkPage.hidden=true;bulkPage.addEventListener('click',()=>void selectVisibleAnnotations());
    $('annotation-chat-actions').append(bulkPage,bulkCancel);
    $('discuss-all-notes').addEventListener('click', async () => {
      if(bulkBusy||chat.busy||chat.draftLoading)return;
      if(bulkSelecting){await submitBulk();return;}
      bulkSelecting=true;decorateAnnotations();const id=chat.paperId,ticket=chat.ticket;
      try{await catalog(true);if(isCurrent(id,ticket))decorateAnnotations();}catch(error){toast(error.message,true);}
    });
    $('draft-all-notes').addEventListener('click', async () => { if (await addAll()) await openMain(true); });
    $('paper-chat-all').addEventListener('click', addAll);
    $('paper-chat-new').addEventListener('click', async () => { const id = chat.paperId, ticket = chat.ticket; try { const notes = await catalog(); if (!isCurrent(id, ticket)) return; setReferences(notes.filter(note => note.status !== 'sent')); await openDrawer('pending'); } catch { /* status shown */ } });
    $('paper-chat-add-new').addEventListener('click', () => { setReferences(chat.catalog.filter(note => chat.suggestions.has(note.id))); chat.suggestions.clear(); contextLabel(); });
    $('paper-chat-choose').addEventListener('click', () => openDrawer());
    $('paper-chat-context-label').addEventListener('click', () => openDrawer('selected'));
    $('paper-reference-close').addEventListener('click', closeDrawer);
    $('paper-reference-clear-selection').addEventListener('click', () => { chat.selection = null; contextLabel(); remember(); });
    for (const id of ['paper-reference-search', 'paper-reference-page', 'paper-reference-scope']) $(id).addEventListener(id === 'paper-reference-scope' ? 'change' : 'input', () => { chat.offset = 0; renderCatalog(); });
    $('paper-reference-prev').addEventListener('click', () => { chat.offset = Math.max(0, chat.offset - PAGE_SIZE); renderCatalog(); });
    $('paper-reference-next').addEventListener('click', () => { chat.offset += PAGE_SIZE; renderCatalog(); });
    $('paper-chat-auto').addEventListener('change', async () => {
      if(!settingsWritable||autoPreferenceSaving){controls();return;}
      const requested=$('paper-chat-auto').checked,previous=autoEnabled,preferenceTicket=++preferenceRevision;
      autoEnabled=requested;autoPreferenceSaving=true;controls();
      try{const result=await writeAutoSetting(requested);if(preferenceTicket===preferenceRevision){if(result?.revision!==undefined)settingsRevision=result.revision;autoEnabled=result?.value?result.value['auto-paper-conversation']===true:requested;$('paper-chat-auto').checked=settingsWritable&&autoEnabled;}if(requested&&$('paper-chat-auto').checked)toast('已开启。新保存的批注会发送到这篇论文的 DSH 对话并使用模型额度。');}
      catch(error){if(preferenceTicket===preferenceRevision){autoEnabled=previous;$('paper-chat-auto').checked=settingsWritable&&previous;}toast(`自动发送偏好尚未保存：${error.message}`,true);}
      finally{autoPreferenceSaving=false;controls();}
    });
    const onLensSelection = event => {
      const selection = event?.detail?.selection, kind = event?.detail?.lensKind || 'ask';
      if (!selection?.text) return;
      if (selection.text.length > 8000) { toast('选文超过 8,000 字符，请缩小选择；尚未添加引用。', true); return; }
      chat.selection = { page: selection.page, text: selection.text }; contextLabel(); remember();
      revealPanel();
      if (kind !== 'ask') navigate('conversation');
      if (kind === 'explain') fillDraft(`请解释第 ${selection.page} 页选文中的关键概念、公式与上下文逻辑。`);
      else $('paper-chat-input').focus();
      flashMaterialBar();
    };
    window.addEventListener('paper-reader:lens-ask', onLensSelection);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') stopTimer(); else if (chat.visible) void history(); });
    controls();
    return {
      applyPreferences(value,writable=true,descriptor){preferenceRevision++;if(descriptor?.revision!==undefined)settingsRevision=descriptor.revision;settingsWritable=writable;autoEnabled=value['auto-paper-conversation']===true;$('paper-chat-auto').checked=writable&&autoEnabled;controls();},
      setAvailable(value) { chat.available = Boolean(value); controls(); },
      setHostCompanion(value) {hostCompanion=Boolean(value);},
      available: () => chat.available,
      refreshSessions: () => bridge('refresh'),
      openSavedQa: sessionId => bridge('open', { sessionId }),
      paperOpened,
      hasStoredDraft:()=>chat.storedDraft,
      visible(value) { chat.visible = value; if (value) void history(); else stopTimer(); },
      useAnnotation: note => useNotes([note]), useAnnotations: useNotes,
      decorateAnnotations,
      hasAnnotation: id => chat.notes.some(ref => ref.id === id),
      async annotationsChanged(id) { if (id === chat.paperId && chat.available) { try { await catalog(true); } catch { /* status shown */ } } },
      useSelection(selection) { if (!selection) return; if (selection.text.length > 8000) { toast('选文超过 8,000 字符，请缩小选择；尚未添加引用。', true); return; } chat.selection = { page: selection.page, text: selection.text }; contextLabel(); remember(); navigate('conversation'); $('paper-chat-input').focus(); },
      async savedAnnotation(id, annotationId, draftToMain = false) {
        if (id !== chat.paperId || !chat.available || !annotationId) return;
        chat.suggestions.add(annotationId);
        try {
          const notes = await catalog(true); if (id !== chat.paperId) return;
          const note = notes.find(value => value.id === annotationId);
          if (!note) throw new Error('批注已保存，引用目录暂未找到该条目。请刷新后重试。');
          contextLabel();
          if (draftToMain) { setReferences([note]); await openMain(true); }
          else if (!hostCompanion && $('paper-chat-auto').checked) await send(true, { id, question: '请回应我刚保存的这条阅读批注，并指出需要核验的内容。', annotation_refs: [{ id: note.id, version: note.version }] });
        } catch (error) { status(error.message, true); }
      },
      draft: () => $('paper-chat-input').value.slice(0, 12000),
      context: () => ({ annotationRefs: chat.notes.map(ref => ({ ...ref })), ...(chat.selection ? { selection: { ...chat.selection } } : {}) }),
      budget: () => budgetInfo(),
      summaryLevel: () => summaryLevel,
      fillDraft,
      syncPlacement,
      suggestions: () => suggestQuestions({ paperTitle: getPaper?.()?.title || '', selectedCount: chat.notes.length, hasSelectionText: Boolean(chat.selection), currentPage: Number($('page-number')?.value) || 1, hasReply: Boolean(lastAssistantId), batch: suggestBatch }),
      refreshSuggestions: () => { suggestBatch += 1; renderAutoSuggestions(true); return suggestQuestions({ paperTitle: getPaper?.()?.title || '', selectedCount: chat.notes.length, hasSelectionText: Boolean(chat.selection), hasReply: Boolean(lastAssistantId), batch: suggestBatch }); },
      showPanel: revealPanel,
      restoreContext(value) {
        chat.notes = validRefs(value?.annotationRefs);
        chat.selection = value?.selection && Number.isInteger(value.selection.page) && value.selection.page > 0 && typeof value.selection.text === 'string' ? { page: value.selection.page, text: value.selection.text.slice(0, 8000) } : null;
        contextLabel(); remember();
      },
      restoreDraft(text) { $('paper-chat-input').value = typeof text === 'string' ? text.slice(0, 12000) : ''; remember(); },
      async saveDraft() {
        if (!chat.paperId || chat.draftLoading) throw new Error('论文对话草稿尚未恢复。');
        if (persistence) await persistence.put(`chat:${chat.paperId}`, { draft:$('paper-chat-input').value, annotationRefs:chat.notes.map(ref=>({...ref})), selection:chat.selection, failed:chat.failed });
      },
      dispose() { remember(false);stopTimer(); if(materialFlashTimer!==null)clearTimeout(materialFlashTimer); window.removeEventListener?.('paper-reader:lens-ask', onLensSelection); for (const request of pending.values()) { clearTimeout(request.timer); request.reject(new Error('阅读面板已关闭。')); } pending.clear(); },
    };
  },
};
