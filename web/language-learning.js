'use strict';

// 与服务端规则保持一致；合成中英/数学样例做对照检查。
function previewTranslationTarget(text, target = 'auto') {
  if (!['auto', 'zh-CN', 'en'].includes(target)) throw new Error('翻译目标语言无效。')
  if (target !== 'auto') return target
  const prose = String(text)
    .replace(/(?<!\\)%[^\n]*/gu, ' ')
    .replace(/\\begin\{(?:equation\*?|align\*?|math|displaymath)\}[\s\S]*?\\end\{(?:equation\*?|align\*?|math|displaymath)\}/gu, ' ')
    .replace(/(?<!\\)\$\$[\s\S]*?(?<!\\)\$\$|(?<!\\)\$[^\n$]*?(?<!\\)\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)/gu, ' ')
    .replace(/\\(?:cite\w*|ref|eqref|autoref|label|url|href|begin|end)\*?(?:\[[^\]]*\])*\s*\{[^{}]*\}/giu, ' ')
    .replace(/\\(?:[A-Za-z@]+|.)/gu, ' ')
  const han = (prose.match(/\p{Script=Han}/gu) || []).length
  const latin = (prose.match(/\p{Script=Latin}+/gu) || []).length
  // Significant kana or Hangul signals a Japanese/Korean passage, even when
  // its Han characters outnumber Latin words. Very short incidental mentions
  // do not by themselves override the surrounding passage.
  const kanaHangul = (prose.match(/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu) || []).length
  if (kanaHangul >= Math.max(2, Math.ceil(han / 4), Math.ceil(latin / 2))) return 'zh-CN'
  return han > latin ? 'en' : 'zh-CN'
}

/** Reading language tools. Results and vocabulary live on the host; this view holds one page. */
window.PaperLanguageLearning = {
  previewTranslationTarget,
  create({ api, persistence, getPaper, getSelection, toast, openReference, prepareChat, beforeOpen, openVocabulary, embedded = false, onOpen, onClose, global: globalMode = false, getAnnotations = () => [], getTargetAnnotation, onAnnotationWritten }) {
    const $ = id => document.getElementById(id);
    const make = (tag, text, cls) => { const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n; };
    const button = (id,text,fn) => {const b=make('button',text,'button subtle');b.id=id;b.type='button';b.addEventListener('click',fn);return b;};
    const panel=make('section',undefined,embedded?'language-panel language-panel-embedded':'language-panel');panel.id='language-panel';panel.hidden=true;panel.setAttribute('aria-label','翻译、优化、词典与词组');
    panel.innerHTML=`<header class="language-heading"><div><strong>读懂，也学会表达</strong><p id="language-paper" class="small muted"></p></div><div class="language-heading-actions"><button id="language-drag" class="icon-button" type="button" title="拖动窗口；方向键移动" aria-label="移动语言窗口">⠿</button><button id="language-settings-open" class="icon-button" type="button" title="语言设置" aria-label="语言设置">⚙</button><button id="language-close" class="icon-button" type="button" aria-label="关闭语言工具">×</button></div></header>
      <nav class="language-tabs" aria-label="语言工具"><button id="language-tab-work" class="button subtle" type="button">翻译与优化</button><button id="language-tab-history" class="button subtle" type="button">本篇记录</button><button id="language-tab-words" class="button subtle" type="button">词典与词组</button></nav>
      <p id="language-status" class="language-status" role="status"></p>
      <div id="language-work">
        <div class="language-draft">
          <label class="field">原文或草稿<textarea id="language-source" rows="4" maxlength="8000" placeholder="拖选论文中的文字，或在这里输入要翻译、优化的表达。"></textarea></label>
          <div class="language-actions language-target-row"><label>译成 <select id="language-target"><option value="">跟随语言设置</option><option value="auto">自动识别 · 中英互译</option><option value="zh-CN">中文</option><option value="en">英文</option></select></label><span id="language-target-current" class="small" role="status"></span></div>
          <div class="language-action-grid" role="group" aria-label="处理方式">
            <button id="language-translate" class="button primary language-action" type="button"><strong>翻译</strong><span>直接译为目标语言</span></button>
            <button id="language-polish" class="button language-action" type="button"><strong>美化</strong><span>优化表述，保持原文语言</span></button>
            <button id="language-polish-translate" class="button language-action language-action-combined" type="button"><strong>美化 + 翻译</strong><span>先美化，再译为目标语言</span></button>
          </div>
          <div class="language-direction-heading"><strong>美化方向</strong><span>用于「美化」和「美化 + 翻译」</span></div>
          <div id="language-polish-directions" class="language-polish-directions" role="group" aria-label="美化方向"></div>
          <p class="small muted">译文与词条保存在本机；模型可在右上角设置，生成会使用模型额度。</p>
        </div>
        <div id="language-result"></div>
      </div>
      <div id="language-settings" hidden><p class="small muted">语言工具使用独立设置；不会改变宿主或论文对话的模型。</p><label class="field">模型<select id="language-settings-model"></select></label><p id="language-effective-models" class="settings-model-effective"></p><label class="field">默认翻译方向<select id="language-settings-target"><option value="auto">自动识别 · 中文译英文，其他译中文</option><option value="zh-CN">始终译为中文</option><option value="en">始终译为英文</option></select></label><label class="field">朗读音色<select id="language-settings-speech-voice"><option value="stella">Stella · 女声（默认）</option><option value="tide">Tide · 男声</option></select></label><label class="field">翻译补充提示词<textarea id="language-settings-translate" maxlength="2000" rows="3" placeholder="例如：保留常见缩写"></textarea></label><label class="field">美化补充提示词<textarea id="language-settings-polish" maxlength="2000" rows="3" placeholder="例如：优先使用简洁句子"></textarea></label><details id="language-prompt-preview"><summary>查看当前提示词</summary><label class="field">预览美化方式<select id="language-preview-polish"></select></label><div id="language-prompt-output"></div></details><p class="small muted">补充要求不能覆盖忠于原文和结果结构的基本规则。</p><div class="language-actions"><button id="language-settings-save" class="button primary" type="button">保存设置</button><button id="language-settings-reload" class="button subtle" type="button">重新读取</button></div></div>
      <div id="language-history" hidden><div id="language-history-list"></div><div class="language-pagination"><button id="language-history-prev" class="button subtle" type="button">上一页</button><span id="language-history-range"></span><button id="language-history-next" class="button subtle" type="button">下一页</button></div></div>
      <div id="language-words" hidden><div class="language-word-filters"><input id="vocabulary-query" type="search" placeholder="检索单词、词组、释义" aria-label="检索词典与词组"><select id="vocabulary-status" aria-label="学习状态"><option value="">全部</option><option value="learning">待学习</option><option value="mastered">已掌握</option></select><button id="vocabulary-refresh" class="button subtle" type="button">刷新</button></div><p class="small muted">从翻译与优化中自动积累单词与词组。AI 释义待核对；掌握程度由你标记。</p><div id="vocabulary-list"></div><div class="language-pagination"><button id="vocabulary-prev" class="button subtle" type="button">上一页</button><span id="vocabulary-range"></span><button id="vocabulary-next" class="button subtle" type="button">下一页</button></div><div class="language-actions"><button id="vocabulary-export-json" class="button subtle" type="button">导出 JSON</button><button id="vocabulary-export-csv" class="button subtle" type="button">导出 CSV</button></div></div>`;
    document.body.append(panel);
    $('language-target').value='';
    let available=false,paperId=null,loadTicket=0,viewTicket=0,view='work',busy=false,draftReady=false,sourcePage=null,lastResult=null,historyOffset=0,wordOffset=0,failedRequest=null,loadPromise=null,draftRevision=0,disposed=false;
    let pinnedResults=[],concatEnabled=false,concatSegments=[],wordSaving=false,commentSaving=false,writeCommentBtn=null,mainPinBtn=null,commentHintNode=null;
    let settingsRevision=null, previewTicket=0, previewTimer, knownTarget=null, targetTicket=0, polishDirection='general';
    if(globalMode){
      $('language-paper').textContent='全局模式 · 无需打开论文';
      $('language-source').placeholder='输入单词、短语或段落，翻译、优化或积累词条。';
      $('language-tab-history').textContent='使用记录';
      panel.dataset.scope='global';
    }
    const directions={general:'通用',grammar:'语法纠错',concise:'精简表达',academic:'学术表达',cohesion:'逻辑衔接',plain:'通俗解释'},directionButtons=new Map();
    for(const [value,label]of Object.entries(directions)){const b=button('language-direction-'+value,label,()=>{polishDirection=value;failedRequest=null;++draftRevision;controls();remember();});b.setAttribute('aria-pressed',String(value===polishDirection));directionButtons.set(value,b);$('language-polish-directions').append(b);}
    for(const [value,label]of Object.entries(directions)){const option=make('option',label);option.value=value;$('language-preview-polish').append(option);}
    function schedulePreview(){
      clearTimeout(previewTimer);
      const ticket=++previewTicket, owner=viewTicket;
      if(!$('language-prompt-preview').open||view!=='settings'||panel.hidden)return;
      previewTimer=setTimeout(async()=>{
        const output=$('language-prompt-output');
        try{
          const result=await api('language_prompt_preview',{
            target_language:$('language-target').value||$('language-settings-target').value,
            polish_direction:$('language-preview-polish').value,
            translate_prompt:$('language-settings-translate').value,
            polish_prompt:$('language-settings-polish').value,
          });
          if(ticket!==previewTicket||owner!==viewTicket||panel.hidden)return;
          output.replaceChildren();
          for(const value of result.translation)output.append(make('strong',value.target_language==='en'?'翻译为英文':'翻译为简体中文'),make('pre',value.prompt));
          output.append(make('strong','美化（不翻译）'),make('pre',result.polish));
          for(const value of result.polish_translate||[])output.append(make('strong',`美化 + 翻译（译为${value.target_language==='en'?'英文':'简体中文'}）`),make('pre',value.prompt));
        }catch(error){if(ticket===previewTicket&&owner===viewTicket&&!panel.hidden)output.textContent=error.message;}
      },180);
    }
    function updateTarget(){const chosen=$('language-target').value;const target=chosen||knownTarget;
      $('language-target-current').textContent=!target?' · 目标设置待读取':target==='auto'&&!$('language-source').value.trim()?' · 输入后识别目标':' · '+(target==='auto'?'检测目标：':'当前目标：')+(previewTranslationTarget($('language-source').value,target)==='en'?'英文':'中文');
    }
    async function refreshTarget(){const seq=++targetTicket;try{const r=await api('language_settings_get',{});if(disposed||seq!==targetTicket)return;knownTarget=['auto','zh-CN','en'].includes(r.value?.target_language)?r.value.target_language:'auto';updateTarget();}catch{if(!disposed&&seq===targetTicket){knownTarget=null;updateTarget();}}}

    const floating=embedded?null:window.PaperFloatingWindows?.attach(panel,{key:'reader:language-window',persistence});
    const saveGeometry=()=>floating?.save();
    const restoreGeometry=()=>floating?.restore();
    const status=(text,error=false)=>{$('language-status').textContent=text||'';$('language-status').classList.toggle('error',error);};
    const scopeId = ()=>globalMode ? 'global' : paperId;
    const selected = ()=>{if(globalMode)return null;const s=getSelection();return s?.id===getPaper()?.id&&s.text ? s : null;};
    const draftValue=()=>({text:$('language-source').value,target_language:$('language-target').value,page:sourcePage,polish_direction:polishDirection,failed_request:failedRequest});
    function remember(){if(persistence&&scopeId()&&draftReady)return persistence.put(`language-draft:${scopeId()}`,draftValue()).catch(()=>{});return Promise.resolve();}
    function controls(){const bound=globalMode||(Boolean(paperId)&&paperId===getPaper()?.id);updateTarget();for(const [key,b]of directionButtons){b.disabled=busy||!draftReady;b.setAttribute('aria-pressed',String(key===polishDirection));}for(const id of ['language-translate','language-polish','language-polish-translate'])$(id).disabled=busy||!available||!draftReady||!bound;$('language-target').disabled=busy||!draftReady;$('language-source').disabled=!draftReady||!bound;if(writeCommentBtn)syncWriteCommentButton(lastResult);}
    function show(next='work'){if(next==='words'&&openVocabulary){openVocabulary();return;}if(onOpen?.(next)===false)return false;beforeOpen?.();++viewTicket;panel.hidden=false;void restoreGeometry();view=next;for(const name of ['work','history','words','settings']){$(`language-${name}`).hidden=name!==next;if(name!=='settings')$(`language-tab-${name}`).setAttribute('aria-pressed',String(name===next));}if(next==='work')void refreshTarget();if(next==='history')void history();if(next==='words')void words();if(next==='settings')void loadSettings();controls();}
    function paperChanged(item){
      const next=globalMode?'global':item?.id||null,label=globalMode?'全局模式 · 无需打开论文':item?.title||'先打开一篇论文';
      if(paperId===next){$('language-paper').textContent=label;if(loadPromise)return loadPromise;if(draftReady)return Promise.resolve();}
      remember();paperId=next;const ticket=++loadTicket;++viewTicket;++draftRevision;draftReady=false;sourcePage=null;failedRequest=null;lastResult=null;historyOffset=0;polishDirection='general';
      concatSegments=[];
      $('language-paper').textContent=label;$('language-source').value='';$('language-target').value='';mountResultShell(null);$('language-history-list').replaceChildren();status('');controls();
      if(!paperId){loadPromise=null;return Promise.resolve();}
      loadPromise=(async()=>{
        try{const saved=await persistence?.get(`language-draft:${paperId}`);if(ticket!==loadTicket)return;if(saved&&typeof saved.text==='string'&&saved.text.length<=8000){$('language-source').value=saved.text;$('language-target').value=['auto','zh-CN','en'].includes(saved.target_language)?saved.target_language:'';polishDirection=Object.hasOwn(directions,saved.polish_direction)?saved.polish_direction:'general';sourcePage=Number.isInteger(saved.page)&&saved.page>0&&saved.page<=2000?saved.page:null;failedRequest=saved.failed_request||null;}draftReady=true;}
        catch(error){if(ticket===loadTicket){status(`草稿读取失败：${error.message}`,true);$('language-status').append(button('language-retry-draft','重新读取草稿',()=>void paperChanged(getPaper())));}}
        finally{if(ticket===loadTicket){loadPromise=null;controls();}}
        if(ticket===loadTicket&&!panel.hidden&&view==='history')void history();
      })();return loadPromise;
    }
    async function useSelection(mode){
      if(globalMode){if(show()===false)return;status('全局模式不读取论文选区，请在输入框中填写要处理的文字。');$('language-source').focus();return;}
      const item=getPaper();await paperChanged(item);if(item?.id!==paperId||item?.id!==getPaper()?.id)return;if(show()===false)return;const s=selected();
      if(s&&draftReady){$('language-source').value=s.text;sourcePage=s.segments?null:s.page;failedRequest=null;++draftRevision;remember();await generate(mode);}
      else{status('先在 PDF 中选择文字，或在下方输入内容。');$('language-source').focus();}
    }
    async function generate(mode){
      if(busy)return;const text=$('language-source').value.trim();if(!text||(!globalMode&&(!paperId||paperId!==getPaper()?.id))){status(globalMode?'请输入要处理的文字。':'请先打开对应论文并输入或选择要处理的文字。',true);return;}
      if(!available){status(globalMode?'请从 DSH 连接宿主模型。':'请从 DSH 文献库面板打开并连接宿主模型。',true);return;}
      if(!draftReady){status('草稿尚未读取完成，请稍后重试。',true);return;}
      const id=paperId,target=$('language-target').value,direction=polishDirection,ticket=loadTicket,revision=draftRevision;
      const needsTarget=mode==='translate'||mode==='polish_translate';
      busy=true;controls();status(mode==='translate'?'正在翻译并整理词条…':mode==='polish'?'正在美化并整理词条…':'正在美化并翻译并整理词条…');
      try{
        const preferences=needsTarget&&!target?await api('language_settings_get',{}):null;
        if(disposed||id!==paperId||ticket!==loadTicket||revision!==draftRevision)return;
        if(preferences){++targetTicket;knownTarget=['auto','zh-CN','en'].includes(preferences.value?.target_language)?preferences.value.target_language:'auto';updateTarget();}
        const target_language=target||(['auto','zh-CN','en'].includes(preferences?.value?.target_language)?preferences.value.target_language:'auto');
        const payload=globalMode?{scope:'global',mode,text,target_language,...(['polish','polish_translate'].includes(mode)&&direction!=='general'?{polish_direction:direction}:{})}:{id,mode,text,target_language,...(['polish','polish_translate'].includes(mode)&&direction!=='general'?{polish_direction:direction}:{}),...(sourcePage?{page:sourcePage}:{})};
        const fingerprint=JSON.stringify(payload);const request_id=failedRequest?.fingerprint===fingerprint?failedRequest.request_id:window.crypto.randomUUID();
        failedRequest={fingerprint,request_id};await remember();await persistence?.flush();
        const result=await api('language_generate',{...payload,request_id});
        if(disposed||id!==paperId||ticket!==loadTicket||revision!==draftRevision){toast(globalMode?'语言处理已完成，结果已保存在使用记录中。':'语言处理已完成，结果已保存在原论文的记录中。');return;}
        failedRequest=null;remember();renderResult(result);status('结果与词条已保存在本机。');
      }catch(error){if(!disposed&&id===paperId&&ticket===loadTicket&&revision===draftRevision){if(error.code==='LANGUAGE_FAILED'||error.retry_with_new_request===true){failedRequest=null;remember();}status(`${error.message} 可点击对应操作重试。`,true);if(error.code==='LANGUAGE_PENDING'){$('language-status').append(button('language-new-attempt','重新发起（将再次调用模型）',()=>{failedRequest=null;remember();status('已准备新请求，选择翻译、美化或美化+翻译后再次调用模型。');}));}}}
      finally{busy=false;controls();}
    }
    const recordKey = record => String(record?.id || `${record?.source_text}::${record?.result}`);
    const isPinned = record => pinnedResults.some(item => recordKey(item) === recordKey(record));
    function togglePin(record) {
      if (!record) return false;
      const key = recordKey(record), index = pinnedResults.findIndex(item => recordKey(item) === key);
      if (index >= 0) { pinnedResults.splice(index, 1); status('已取消 Pin。'); }
      else { pinnedResults.unshift(record); pinnedResults = pinnedResults.slice(0, 3); status('已 Pin 常驻到结果区上方（最多 3 条，切换论文仍保留）。'); }
      renderPinnedList();
      if (mainPinBtn) { const pressed = isPinned(record); mainPinBtn.textContent = pressed ? '取消 Pin' : 'Pin'; mainPinBtn.setAttribute('aria-pressed', String(pressed)); mainPinBtn.classList.toggle('active', pressed); }
      return index < 0;
    }
    function renderPinnedList() {
      pinnedBlock.hidden = pinnedResults.length === 0;
      pinnedList.replaceChildren();
      pinnedResults.forEach((item, index) => {
        const card = make('article', undefined, 'language-pinned-card');
        const head = make('header', undefined, 'language-pinned-card-head');
        const unpin = button('', '取消 Pin', () => togglePin(item)); unpin.className = 'button subtle language-unpin'; unpin.setAttribute('aria-pressed', 'true');
        head.append(make('strong', `${index + 1}. ${item.page ? `第 ${item.page} 页` : '常驻'}`, 'small'), unpin);
        card.append(head, make('p', item.result || '', 'language-answer'));
        if (item.source_text) card.append(make('p', `原文：${item.source_text.slice(0, 120)}`, 'small muted'));
        pinnedList.append(card);
      });
    }
    function renderConcatList() {
      concatToggle.setAttribute('aria-checked', String(concatEnabled)); concatToggle.textContent = concatEnabled ? '追加拼接：开' : '追加拼接：关'; concatToggle.classList.toggle('active', concatEnabled);
      concatList.hidden = !concatEnabled;
      concatList.replaceChildren();
      if (!concatEnabled) return;
      concatSegments.forEach((seg, index) => {
        if (index > 0) concatList.append(make('hr', undefined, 'language-concat-divider'));
        const block = make('div', undefined, 'language-concat-segment');
        block.append(make('p', `第 ${index + 1} 段${seg.page ? ` · 第 ${seg.page} 页` : ''}`, 'small muted language-concat-label'));
        block.append(make('blockquote', seg.source_text || '', 'language-concat-source'));
        if (seg.mode === 'polish_translate' && seg.polished) block.append(make('p', seg.polished, 'language-answer language-answer-polished'));
        block.append(make('p', seg.result || '', 'language-answer language-concat-answer'));
        const pin = button('', isPinned(seg) ? '取消 Pin' : 'Pin', () => { togglePin(seg); renderConcatList(); });
        pin.className = 'button subtle language-segment-pin'; pin.setAttribute('aria-pressed', String(isPinned(seg))); block.append(pin);
        concatList.append(block);
      });
    }
    function mountResultShell(currentNodes) {
      const root = $('language-result');
      root.replaceChildren(pinnedBlock, resultTools);
      if (concatEnabled) root.append(concatList);
      if (currentNodes) root.append(...currentNodes);
    }
    function resolveTargetAnnotation(record) {
      if (!record || globalMode) return null;
      try { if (getTargetAnnotation) return getTargetAnnotation(record) || null; } catch { return null; }
      const source = String(record.source_text || '').replace(/\s+/gu, ' ').trim();
      if (!source) return null;
      const list = Array.isArray(getAnnotations?.()) ? getAnnotations() : [];
      let best = null, bestScore = 0;
      for (const note of list) {
        if (!note?.id || note.ai_generated || note.kind === 'ai-feedback') continue;
        if (record.page && note.page && note.page !== record.page) continue;
        const text = String(note.text || '').replace(/\s+/gu, ' ').trim(); if (!text) continue;
        const score = text === source ? 3 : text.includes(source) || source.includes(text) ? 2 : source.slice(0, 30) === text.slice(0, 30) ? 1 : 0;
        if (score > bestScore) { best = note; bestScore = score; }
      }
      return best;
    }
    function syncWriteCommentButton(record) {
      if (!writeCommentBtn) return;
      const target = record ? resolveTargetAnnotation(record) : null;
      writeCommentBtn.disabled = !target || commentSaving;
      writeCommentBtn.title = target ? `把译文追加到第 ${target.page || record.page || '?'} 页批注备注（需显式点击，绝不自动写入）` : '没有对应的目标批注：先在 PDF 中保存一条包含该选文的批注后再使用';
      const hint = commentHintNode; if (hint) hint.textContent = target ? `目标：第 ${target.page || '?'} 页批注` : '无对应批注';
    }
    async function writeResultToComment(record) {
      if (commentSaving || !record) return false;
      const target = resolveTargetAnnotation(record);
      if (!target) { status('未找到对应的目标批注，译文未写入任何批注。', true); syncWriteCommentButton(record); return false; }
      const id = record.paper_id || paperId; if (!id || id !== getPaper()?.id) { status('请先回到这条结果对应的论文再写入批注。', true); return false; }
      commentSaving = true; syncWriteCommentButton(record);
      try {
        const base = String(target.comment || '').trim(), addition = `译文：${record.result || ''}`.trim();
        const comment = (base.includes(addition) ? base : [base, addition].filter(Boolean).join('\n\n')).slice(0, 30000);
        await api('annotation_update', { id, annotation_id: target.id, comment, companion_skip: true });
        toast('译文已写入批注备注'); status('译文已显式写入目标批注备注。');
        onAnnotationWritten?.(id, target.id);
        return true;
      } catch (error) { status(`写入批注备注失败：${error.message}`, true); return false; }
      finally { commentSaving = false; syncWriteCommentButton(record); }
    }
    function wordCandidate(record) {
      if (!record) return null;
      const source = String(record.source_text || '').trim();
      if (source && source.length <= 80 && /[\p{L}\p{N}]/u.test(source)) return { term: source, meaning: '' };
      const first = record.vocabulary?.[0];
      const term = typeof first === 'string' ? first : first?.term;
      const meaning = typeof first === 'object' ? first?.meaning || '' : '';
      return term ? { term, meaning } : null;
    }
    async function saveTermToVocabulary({ term, meaning = '', sourceText = '', page = null, paperId: pid = null } = {}) {
      if (wordSaving) return false;
      term = String(term || '').trim();
      if (term.length > 80) { status('词条超过 80 字，请选中单词或短词组后再存词。', true); toast('词条太长，请选 80 字以内的词或短词组', true); return false; }
      if (!term || !/[\p{L}\p{N}]/u.test(term)) { status('请输入要存入词典的单词或词组。', true); return false; }
      const origin = String(sourceText || '').slice(0, 1500);
      const note = [`原句：${origin || term}`, pid ? `文献：${pid}` : '', page ? `第 ${page} 页` : ''].filter(Boolean).join(' · ');
      wordSaving = true;
      try {
        await api('vocabulary_create', { mode: 'manual', term, meaning: String(meaning || '').slice(0, 2000), note });
        toast('已加入词典'); status(`已加入词典：${term}（已附原句与出处）`); return true;
      } catch (error) { status(`加入词典失败：${error.message}`, true); toast(error.message, true); return false; }
      finally { wordSaving = false; }
    }
    function buildCurrentNodes(record) {
      const direction=directions[record.polish_direction]||'通用',combined=record.mode==='polish_translate',nodes=[];
      const head=make('header',undefined,'language-result-heading'),headRight=make('div',undefined,'language-result-head-right');
      mainPinBtn=button('language-pin-result',isPinned(record)?'取消 Pin':'Pin',()=>{togglePin(record);renderConcatList();});
      mainPinBtn.className='button subtle language-pin-btn';mainPinBtn.setAttribute('aria-pressed',String(isPinned(record)));mainPinBtn.classList.toggle('active',isPinned(record));
      headRight.append(make('span','AI 生成 · 已保存','small muted'),mainPinBtn);head.append(make('strong',combined?`美化 + 翻译 · ${direction}`:record.mode==='polish'?`美化后的表述 · ${direction}`:'译文'),headRight);nodes.push(head);
      if(combined){nodes.push(make('h3','美化后的原文','language-result-part'),make('p',record.polished||'','language-answer language-answer-polished'),make('h3','美化后的译文','language-result-part'),make('p',record.result||'','language-answer'));}
      else nodes.push(make('p',record.result||'','language-answer'));
      if(record.explanation){const notes=make('details');notes.append(make('summary','表达说明'),make('p',record.explanation,'language-answer'));nodes.push(notes);}
      const source=make('details');source.append(make('summary','对应原文'),make('p',record.source_text||'','language-answer'));nodes.push(source);
      const model=record.model;const fallback=record.fallback_from;
      nodes.push(make('p',`${record.page?`第 ${record.page} 页 · `:''}${model?`${model.provider} / ${model.model||model.id}`:''}${fallback?` · 已从 ${fallback.provider} / ${fallback.model} 切换`:''}${record.prompt_version?` · ${record.prompt_version}`:''}`,'small muted'));
      if(record.vocabulary?.length){
        const vocab=make('div',undefined,'language-found-words');for(const word of record.vocabulary)vocab.append(make('span',typeof word==='string'?word:word.term,'chip'));nodes.push(vocab);
        const saveRow=make('div',undefined,'language-quick-words');
        record.vocabulary.slice(0,6).forEach(word=>{const term=typeof word==='string'?word:word.term,meaning=typeof word==='object'?word.meaning||'':'';const b=button('',`＋${term}`,()=>void saveTermToVocabulary({term,meaning,sourceText:record.source_text,page:record.page||sourcePage,paperId:record.paper_id||paperId}));b.title=`将「${term}」一键加入生词本（不弹表单）`;saveRow.append(b);});nodes.push(saveRow);
      }
      const actions=make('div',undefined,'language-actions');
      writeCommentBtn=button('language-write-comment','写入批注备注',()=>void writeResultToComment(record));
      writeCommentBtn.className='button subtle';writeCommentBtn.setAttribute('aria-describedby','language-comment-hint');
      const commentHint=make('span','无对应批注','small muted language-comment-hint');commentHint.id='language-comment-hint';commentHintNode=commentHint;
      const saveWordBtn=button('language-save-word','加入生词本',()=>{const candidate=wordCandidate(record);if(!candidate){status('请选中 80 字以内的单词或词组后再存词。',true);return;}void saveTermToVocabulary({term:candidate.term,meaning:candidate.meaning,sourceText:record.source_text,page:record.page||sourcePage,paperId:record.paper_id||paperId});});
      saveWordBtn.title=wordCandidate(record)?`一键加入生词本：${wordCandidate(record).term}`:'保存词或短词组到词典';
      actions.append(button('language-copy','复制结果',()=>void copy(record.result||'')),saveWordBtn,writeCommentBtn,commentHint);
      if(combined&&record.polished)actions.append(button('language-copy-polished','复制美化后的原文',()=>void copy(record.polished)));
      if(!globalMode)actions.append(button('language-discuss','带入论文对话',()=>{if(record.paper_id!==getPaper()?.id||record.paper_id!==paperId){status('请先回到这条结果对应的论文。',true);return;}const text=[record.mode==='polish'?'请根据下面的表述优化结果继续讨论。':record.mode==='polish_translate'?'请根据下面的美化与翻译结果继续讨论。':'请根据下面的翻译结果继续讨论。',`原文：${record.source_text}`,...(record.polished?[`美化后的原文：${record.polished}`]:[]),`AI 结果：${record.result}`].join('\n\n');if(text.length>4000){status('内容超过对话草稿长度，请复制所需片段后放入论文对话。',true);return;}void Promise.resolve(prepareChat?.(text,{paperId:record.paper_id,page:record.page})).catch(error=>status(error.message,true));}));
      actions.append(button('language-result-words','查看词典与词组',()=>show('words')));nodes.push(actions);
      return nodes;
    }
    function renderResult(record){
      if(record.status!=='complete'){status('该记录尚未完整保存，请从本篇记录恢复。',true);return;}lastResult=record;
      if(concatEnabled&&!concatSegments.some(item=>recordKey(item)===recordKey(record)))concatSegments.push(record);
      renderPinnedList();renderConcatList();mountResultShell(concatEnabled?null:buildCurrentNodes(record));
      if(!concatEnabled)syncWriteCommentButton(record);
    }
    // Stable result tools container is built once and re-mounted above each current card.
    let concatToggle, concatList;
    const resultTools=make('div',undefined,'language-result-tools');
    const pinnedBlock=make('section',undefined,'language-pinned-block');pinnedBlock.id='language-pinned-block';pinnedBlock.hidden=true;
    const pinnedList=make('div',undefined,'language-pinned-list');pinnedList.id='language-pinned-list';pinnedBlock.append(make('strong','已 Pin 结果（最多 3 条）','small'),pinnedList);
    resultTools.id='language-result-tools';
    const setConcatEnabled=value=>{const next=Boolean(value);if(next===concatEnabled)return concatEnabled;concatEnabled=next;if(concatEnabled&&lastResult&&!concatSegments.some(item=>recordKey(item)===recordKey(lastResult)))concatSegments.push(lastResult);renderConcatList();mountResultShell(concatEnabled?null:(lastResult?buildCurrentNodes(lastResult):null));return concatEnabled;};
    concatToggle=button('language-concat-toggle','追加拼接：关',()=>setConcatEnabled(!concatEnabled));concatToggle.setAttribute('role','switch');concatToggle.setAttribute('aria-checked','false');concatToggle.className='button subtle paper-switch';
    const concatClear=button('language-concat-clear','清空拼接',()=>{concatSegments=[];renderConcatList();mountResultShell(concatEnabled?null:(lastResult?buildCurrentNodes(lastResult):null));status('已清空拼接。');});concatClear.className='button subtle';
    resultTools.append(concatToggle,concatClear);
    concatList=make('div',undefined,'language-concat-list');concatList.id='language-concat-list';concatList.hidden=true;
    mountResultShell(null);renderConcatList();
    async function saveAndNext(){
      const raw=$('language-source').value.trim();if(!raw)return;
      const candidate=raw.length<=80?{term:raw,meaning:''}:wordCandidate(lastResult);
      if(!candidate){status('词条超过 80 字且暂无词条建议，请选中单词或短词组后再保存。',true);return;}
      const ok=await saveTermToVocabulary({term:candidate.term,meaning:candidate.meaning,sourceText:raw,page:sourcePage||lastResult?.page||null,paperId:paperId||getPaper()?.id});
      if(ok){$('language-source').value='';failedRequest=null;++draftRevision;remember();updateTarget();$('language-source').focus();}
    }
    $('language-source').addEventListener('keydown',event=>{if(event.key==='Enter'&&event.ctrlKey&&event.shiftKey){event.preventDefault?.();void saveAndNext();}});
    const onSaveWordEvent=event=>{const detail=event?.detail||{};void saveTermToVocabulary({term:detail.term,sourceText:detail.sourceText||detail.term,page:detail.page??null,paperId:detail.paperId||paperId});};
    const onLensTranslateEvent=async event=>{
      const detail=event?.detail||{},text=String(detail.text||detail.selection?.text||'').trim(),page=detail.page??detail.selection?.page??null;
      if(!text||globalMode)return;
      const item=getPaper();await paperChanged(item);if(!item||item.id!==paperId||item.id!==getPaper()?.id)return;
      if(show('work')===false)return;
      $('language-source').value=text;sourcePage=Number.isInteger(page)&&page>0?page:null;failedRequest=null;++draftRevision;remember();controls();
      if(available)await generate('translate');else status('镜头选文已放入翻译框；连接 DSH 模型后点击「翻译」。');
    };
    window.addEventListener?.('paper-language:save-word',onSaveWordEvent);
    window.addEventListener?.('paper-reader:lens-translate',onLensTranslateEvent);
    async function copy(value){try{await navigator.clipboard.writeText(value);toast('已复制');}catch{status('复制不可用，请直接选择结果文字复制。',true);}}
    async function loadSettings(){
      const ticket=++viewTicket;settingsRevision=null;$('language-settings-save').disabled=true;status('正在读取语言设置…');
      try{
        const result=await api('language_settings_get',{});if(ticket!==viewTicket||view!=='settings'||panel.hidden)return;
        const value=result.value||{},select=$('language-settings-model'),picker=window.PaperSettingsModels;
        settingsRevision=result.revision;
        picker.fillModels(select,result.models||[],value.model,'自动选择');
        $('language-effective-models').replaceChildren(
          make('span',`翻译：${picker.name(value.model||result.translation_default_model)}`),
          make('span',`美化：${picker.name(value.model||result.default_model)}`));
        $('language-settings-target').value=['auto','zh-CN','en'].includes(value.target_language)?value.target_language:'auto';++targetTicket;knownTarget=$('language-settings-target').value;updateTarget();
        $('language-settings-speech-voice').value=value.speech_voice==='tide'?'tide':'stella';
        $('language-settings-translate').value=value.translate_prompt||'';$('language-settings-polish').value=value.polish_prompt||'';
        $('language-preview-polish').value=polishDirection;$('language-settings-save').disabled=false;status('');schedulePreview();
      }catch(error){if(ticket===viewTicket&&view==='settings')status(`读取设置失败：${error.message}`,true);}
    }
    async function saveSettings(){
      if(settingsRevision===null)return;
      const select=$('language-settings-model');
      if(select.selectedOptions[0]?.disabled){status('所选模型当前不可用，请重新选择。',true);return;}
      const value={model:window.PaperSettingsModels.chosen(select),target_language:$('language-settings-target').value,speech_voice:$('language-settings-speech-voice').value,translate_prompt:$('language-settings-translate').value,polish_prompt:$('language-settings-polish').value};
      $('language-settings-save').disabled=true;
      try{const result=await api('language_settings_update',{value,expected_revision:settingsRevision});settingsRevision=result.revision;++targetTicket;knownTarget=value.target_language;updateTarget();await loadSettings();status('语言设置已保存。');}
      catch(error){status(error.code==='STATE_CONFLICT'?`设置已在其他窗口更改；本窗口内容仍保留，请复制后重新读取。${error.message}`:error.message,true);}
      finally{$('language-settings-save').disabled=false;}
    }
    function pagination(kind,result,offset){const rows=result.items||result.records||[];const hasNext=result.hasMore??result.has_more??((result.next_offset!=null)||(rows.length===20&&result.total>offset+rows.length));$(`${kind}-prev`).disabled=offset===0;$(`${kind}-next`).disabled=!hasNext;$(`${kind}-range`).textContent=rows.length?`${offset+1}–${offset+rows.length}${Number.isInteger(result.total)?` / ${result.total}`:''}`:'0';return rows;}
    async function history(){
      const ticket=++viewTicket,id=scopeId();if(!id||(!globalMode&&!paperId)){status('先打开一篇论文。');return;}
      try{
        const result=await api('language_history',globalMode?{scope:'global',offset:historyOffset,limit:20}:{id,offset:historyOffset,limit:20});if(ticket!==viewTicket||id!==scopeId()||view!=='history'||panel.hidden)return;
        const rows=pagination('language-history',result,historyOffset),root=$('language-history-list');root.replaceChildren();
        if(!rows.length)root.append(make('p',globalMode?'还没有全局翻译或美化记录。输入一段文字开始。':'还没有语言处理记录。选择一段文字开始。','language-empty'));
        for(const row of rows){
          const value=row.value||row,complete=value.status==='complete';
          const b=button('',`${value.mode==='polish'?'美化':value.mode==='polish_translate'?'美化 + 翻译':'翻译'} · ${complete?'已完成':value.status==='committing'?'待完成保存':value.status==='failed'?'生成未完成':'生成状态待确认'} · ${value.page?`第 ${value.page} 页 · `:''}${new Date(value.created_at).toLocaleDateString('zh-CN')}`,()=>{
            if(show('work')===false)return;
            if(complete){renderResult(value);return;}
            if($('language-source').value.trim()&&$('language-source').value.trim()!==value.source_text){status('当前仍有其他文字草稿，请先完成或清空后再恢复这条记录。',true);return;}
            $('language-source').value=value.source_text;sourcePage=value.page||null;++draftRevision;$('language-target').value=value.requested_target_language==='auto'?'auto':value.target_language==='en'?'en':'zh-CN';
            polishDirection=Object.hasOwn(directions,value.polish_direction)?value.polish_direction:'general';controls();
            const payload=globalMode?{scope:'global',mode:value.mode,text:value.source_text,target_language:$('language-target').value,...(['polish','polish_translate'].includes(value.mode)&&polishDirection!=='general'?{polish_direction:polishDirection}:{})}:{id:paperId,mode:value.mode,text:value.source_text,target_language:$('language-target').value,...(['polish','polish_translate'].includes(value.mode)&&polishDirection!=='general'?{polish_direction:polishDirection}:{}),...(sourcePage?{page:sourcePage}:{})};
            failedRequest=value.status!=='failed'&&value.request_id?{request_id:value.request_id,fingerprint:JSON.stringify(payload)}:null;remember();
            mountResultShell(null);status(value.status==='committing'?'点击同一操作继续保存，复用已有模型结果。':'原文已恢复。再次点击操作会核对请求状态或发起新请求。');
          });b.className='language-history-row';b.append(make('span',(value.source_text||'').slice(0,170)),make('p',(complete?value.result:value.error||'点击恢复原文与处理状态').slice(0,190)));root.append(b);
        }
        status(result.truncated?'记录达到本次读取上限。':globalMode?'全局记录保存在运行 DSH 的本机。':'记录保存在运行 DSH 的本机。');
      }catch(error){if(ticket===viewTicket)status(globalMode&&/文献标识为空|超过 160/.test(error.message)?'当前运行中的 Paper Library 主机尚未更新，无法读取全局记录。请重载插件或重启 DSH 后重试。':error.message,true);}
    }
    const filter=()=>({query:$('vocabulary-query').value.trim(),...($('vocabulary-status').value?{status:$('vocabulary-status').value}:{})});
    async function words(){if(panel.hidden||view!=='words')return;const ticket=++viewTicket;try{const result=await api('vocabulary_list',{...filter(),offset:wordOffset,limit:20});if(ticket!==viewTicket)return;const rows=pagination('vocabulary',result,wordOffset);const root=$('vocabulary-list');root.replaceChildren();if(!rows.length)root.append(make('p','这里会积累翻译与优化中遇到的单词和词组。处理一段文字后再来查看。','language-empty'));for(const raw of rows){const word=raw.value?{...raw.value,revision:raw.revision}:raw;root.append(wordCard(word));}status(result.truncated?'词条记录达到本次读取上限，请缩小检索范围。':'');}catch(error){if(ticket===viewTicket)status(error.message,true);}}
    function wordCard(word){
      const card=make('article',undefined,'vocabulary-card');card.dataset.wordId=word.id;const head=make('header');head.append(make('strong',word.term),make('span',word.status==='mastered'?'已掌握':'待学习','chip'));card.append(head,make('p',word.meaning||''));
      const occurrences=word.encounters||word.occurrences||word.sources||[];const source=occurrences.at(-1)||word;const sentence=source.source_sentence||source.sentence||word.source_sentence;
      if(sentence)card.append(make('blockquote',sentence));
      const actions=make('div',undefined,'language-actions');
      const update=async patch=>{try{await api('vocabulary_update',{id:word.id,expected_revision:word.revision,...patch});await words();}catch(error){status(error.message,true);}};
      actions.append(button('',word.status==='mastered'?'重新学习':'标记已掌握',()=>void update({status:word.status==='mastered'?'learning':'mastered'})));
      if(source.paper_id&&source.page)actions.append(button('','回到原文 ↗',()=>void openReference({paperId:source.paper_id,page:source.page})));
      const details=make('details');details.append(make('summary','编辑释义'));const input=make('textarea');input.value=word.meaning||'';input.maxLength=2000;input.rows=3;input.setAttribute('aria-label',`${word.term} 的释义`);details.append(input,button('','保存释义',()=>void update({meaning:input.value})));card.append(actions,details);
      const remove=button('','删除',()=>{const confirm=button('','确认删除此词',async()=>{try{await api('vocabulary_delete',{id:word.id,expected_revision:word.revision});await words();}catch(error){status(error.message,true);}});remove.replaceWith(confirm);});actions.append(remove);return card;
    }
    async function exportWords(format){try{const result=await api('vocabulary_export',{...filter(),format});const content=result.content??result.text??JSON.stringify(result.items??result,null,2);const url=URL.createObjectURL(new Blob([typeof content==='string'?content:JSON.stringify(content,null,2)],{type:format==='csv'?'text/csv;charset=utf-8':'application/json'}));const a=make('a');a.href=url;a.download=`paper-library-vocabulary.${format}`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);if(result.truncated)status('导出达到本次上限，请缩小检索范围后继续。');}catch(error){status(error.message,true);}}
    function hide(){remember();++viewTicket;panel.hidden=true;}
    function close(){hide();onClose?.();}
    $('language-close').addEventListener('click',close);
    $('language-settings-open').addEventListener('click',()=>show('settings'));$('language-settings-reload').addEventListener('click',()=>void loadSettings());$('language-settings-save').addEventListener('click',()=>void saveSettings());
    $('language-prompt-preview').addEventListener('toggle',schedulePreview);
    for(const id of ['language-settings-translate','language-settings-polish'])$(id).addEventListener('input',schedulePreview);
    for(const id of ['language-settings-target','language-preview-polish'])$(id).addEventListener('change',schedulePreview);
    for(const next of ['work','history','words'])$(`language-tab-${next}`).addEventListener('click',()=>show(next));
    $('language-translate').addEventListener('click',()=>void generate('translate'));$('language-polish').addEventListener('click',()=>void generate('polish'));$('language-polish-translate').addEventListener('click',()=>void generate('polish_translate'));
    $('language-source').addEventListener('input',()=>{sourcePage=null;failedRequest=null;++draftRevision;updateTarget();remember();});$('language-target').addEventListener('change',()=>{failedRequest=null;++draftRevision;updateTarget();if(!$('language-target').value)void refreshTarget();remember();});
    for(const [kind,load]of [['language-history',history],['vocabulary',words]])for(const [direction,delta]of [['prev',-20],['next',20]])$(`${kind}-${direction}`).addEventListener('click',()=>{if(kind==='language-history')historyOffset=Math.max(0,historyOffset+delta);else wordOffset=Math.max(0,wordOffset+delta);void load();});
    let searchTimer;$('vocabulary-query').addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{wordOffset=0;void words();},250);});$('vocabulary-status').addEventListener('change',()=>{wordOffset=0;void words();});$('vocabulary-refresh').addEventListener('click',()=>void words());for(const format of ['json','csv'])$(`vocabulary-export-${format}`).addEventListener('click',()=>void exportWords(format));
    return {element:panel,navigation:panel.querySelector?.('.language-tabs'),settingsButton:$('language-settings-open'),paperChanged,useSelection,show,showSettings(){show('settings');},hide,close,setAvailable(value){available=Boolean(value);controls();},sync(){controls();for(const id of ['language-selection-translate','language-selection-polish'])if($(id))$(id).disabled=globalMode?false:!getPaper();},saveWord:saveTermToVocabulary,pinResult:togglePin,setConcat:setConcatEnabled,useText(text,{page,mode='translate',autoGenerate=false}={}){if(!text)return Promise.resolve(false);return (async()=>{const item=getPaper();await paperChanged(item);if(item?.id!==paperId)return false;if(show('work')===false)return false;$('language-source').value=text;sourcePage=page||null;failedRequest=null;++draftRevision;remember();controls();if(autoGenerate&&available)await generate(mode);return true;})();},dispose(){remember();saveGeometry();disposed=true;clearTimeout(searchTimer);clearTimeout(previewTimer);window.removeEventListener?.('paper-language:save-word',onSaveWordEvent);window.removeEventListener?.('paper-reader:lens-translate',onLensTranslateEvent);floating?.dispose();++loadTicket;++viewTicket;},snapshot:()=>({paperId,scope:globalMode?'global':'paper',view,busy,lastResultId:lastResult?.id,pinnedCount:pinnedResults.length,concatEnabled,concatCount:concatSegments.length})};
  },
};
