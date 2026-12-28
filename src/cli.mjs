#!/usr/bin/env node
import { defaultLibrary, dispatch } from './bridge.mjs';
import { createHeadlessAnalysis, loadModelConfig } from './headless-analysis.mjs';

function commandFlags(input, allowed) {
  const flags = new Map();
  for (let index = 0; index < input.length; index += 2) {
    if (!allowed.includes(input[index]) || flags.has(input[index]) || !input[index + 1] || input[index + 1].startsWith('--')) throw new Error('Invalid CLI option');
    flags.set(input[index], input[index + 1]);
  }
  return flags;
}
const backupUsage = '整库备份：paper-library backup --output <新备份目录> [--library <资料库>] [--state-home <DSH home>] [--python <python>]\n整库恢复：paper-library restore --backup <备份目录> --to <新资料库路径> [--state-home <DSH home>]\n备份与恢复前请停止 DSH、分析和导入任务；恢复只能写入不存在或为空的目标资料库。';

// JSON on stdin keeps paths/Unicode and batch requests shell-quoting independent.
const args=process.argv.slice(2);
if (args[0] === 'pages') {
  try {
    const { pagesUsage, startPages } = await import('./pages-server.mjs');
    if (args.includes('--help')) console.log(pagesUsage);
    else await startPages(args.slice(1));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
} else if (args[0] === 'backup' || args[0] === 'restore') {
  try {
    if (args.includes('--help')) console.log(backupUsage);
    else {
      const command = args[0];
      const flags = commandFlags(args.slice(1), command === 'backup' ? ['--library', '--state-home', '--output', '--python'] : ['--backup', '--to', '--state-home']);
      const { backupLibrary, restoreLibrary } = await import('./library-backup.mjs');
      let result;
      if (command === 'backup') {
        if (!flags.get('--output')) throw new Error('backup 需要 --output 指定新的备份目录。');
        result = await backupLibrary({ library: flags.get('--library') || defaultLibrary, home: flags.get('--state-home'), output: flags.get('--output'), python: flags.get('--python') });
      } else {
        if (!flags.get('--backup') || !flags.get('--to')) throw new Error('restore 需要 --backup 和 --to。');
        result = await restoreLibrary({ backup: flags.get('--backup'), library: flags.get('--to'), home: flags.get('--state-home') });
      }
      console.log(JSON.stringify({ ok: true, result }, null, 2));
    }
  } catch (error) {
    console.log(JSON.stringify({ ok: false, error: error.message, ...(error.code ? { code: error.code } : {}) }));
    process.exitCode = 1;
  }
} else if (args.includes('--help')) {
  console.log('本机网页工作台：paper-library pages --help');
  console.log(backupUsage);
  console.log('paper-library [--library /path] [--python /path] [--state-home /path] [--model-config /path/config.json] < request.json\nRequest: {"action":"list","query":"urban"}\nBatch: {"action":"paper_analysis_run","ids":["paper-id"],"request_id":"batch-id","mode":"metadata"}\nPPTX: {"action":"slides_export_pptx","id":"pd-…"}\nSee docs/api.md for actions.');
} else {
  let headless, isAnalysis = false, parsed = false;
  try {
    const flags = new Map();
    for (let index=0;index<args.length;index+=2) {
      if (!['--library','--python','--state-home','--model-config'].includes(args[index]) || flags.has(args[index]) || !args[index+1] || args[index+1].startsWith('--')) throw new Error('Invalid CLI option');
      flags.set(args[index],args[index+1]);
    }
    let input='';
    for await (const chunk of process.stdin) {
      input += chunk;
      if (input.length > 40*1024*1024) throw new Error('Request exceeds 40 MB');
    }
    const request=JSON.parse(input);
    parsed=true;
    const library=flags.get('--library'), python=flags.get('--python');
    isAnalysis=typeof request?.action==='string' && request.action.startsWith('paper_analysis_');
    let result;
    if (isAnalysis || request?.action === 'citation_claim_extract') {
      const modelConfig=flags.has('--model-config') ? await loadModelConfig(flags.get('--model-config')) : undefined;
      headless=await createHeadlessAnalysis({library,python,localStateHome:flags.get('--state-home'),modelConfig});
      result=await headless(request);
      // CLI 退出会结束内核进程；start 必须等待，而 HTTP start 仍可立即返回 queued。
      if (request.action==='paper_analysis_start' && request.reuse!==true) {
        await headless.wait(request.id,request.request_id);
        result=await headless({action:'paper_analysis_get',id:request.id,request_id:request.request_id});
      }
    } else if (typeof request?.action === 'string' && request.action.startsWith('slides_')) {
      const { createSlidesStore } = await import('./slides-store.mjs');
      const store = createSlidesStore({ library: library || defaultLibrary });
      result = request.action === 'slides_export_pptx' ? await store.exportPptx(request, { persist: true }) : await store.handle(request);
    } else result=await dispatch(request,{library,python});
    const generated=isAnalysis && ['paper_analysis_run','paper_analysis_start'].includes(request.action) && !(request.action==='paper_analysis_start' && request.reuse===true);
    const ok=request.action==='latex_lint' ? result.ok===true : !generated || result.status==='complete' && !(result.warnings?.length);
    console.log(JSON.stringify({ok,result}));
    if (!ok) process.exitCode=1;
  } catch(error) {
    console.log(JSON.stringify({ok:false,error:isAnalysis?'文献后台操作未完成。':!parsed?'请求或命令行参数无效。':error.message,...(error.code?{code:error.code}:{})}));
    process.exitCode=1;
  } finally { headless?.dispose(); }
}
