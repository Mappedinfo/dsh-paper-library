import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { join, resolve } from 'node:path';
import { createFetchHandler } from './http.mjs';
import { defaultLibrary } from './bridge.mjs';
import { translationServerUrl } from './translation-server.mjs';
import { createHeadlessAnalysis, loadModelConfig } from './headless-analysis.mjs';

const args = process.argv.slice(2);
const option = (key,fallback) => args.includes(key) ? args[args.indexOf(key)+1] : fallback;
const port = Number(option('--port','43121'));
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid port');
const library = resolve(option('--library',defaultLibrary));
const python = option('--python', undefined);
const localStateHome = option('--state-home', undefined);
const configPath = option('--model-config', undefined);
const paperAnalysis = configPath ? await createHeadlessAnalysis({library,python,localStateHome,
  modelConfig:await loadModelConfig(configPath)}) : undefined;
const translationServer = translationServerUrl(option('--translation-server', undefined));
const citationClaims = paperAnalysis ? (input, options) => paperAnalysis(input, options) : undefined;
const extensionEnabled = args.includes('--extension');
let extensionToken;
if (extensionEnabled) {
  const supplied = option('--extension-token', process.env.PAPER_LIBRARY_EXTENSION_TOKEN);
  extensionToken = typeof supplied === 'string' ? supplied.trim() : '';
  if (!/^[a-f0-9]{16,128}$/i.test(extensionToken)) {
    const directory = join(library, '.paper-library');
    const tokenFile = join(directory, 'extension-token');
    await mkdir(directory, { recursive: true, mode: 0o700 });
    try { extensionToken = (await readFile(tokenFile, 'utf8')).trim(); } catch { extensionToken = ''; }
    if (!/^[a-f0-9]{16,128}$/i.test(extensionToken)) {
      extensionToken = randomBytes(24).toString('hex');
      await writeFile(tokenFile, extensionToken + '\n', { encoding: 'utf8', mode: 0o600 });
    }
    console.log(`Chrome extension pairing token: ${extensionToken}`);
    console.log(`Chrome extension token file: ${tokenFile}`);
  }
  console.log('Chrome extension bridge enabled for loopback and chrome-extension:// origins.');
}
const handle = createFetchHandler({library,python,localStateHome,paperAnalysis,citationClaims,loopbackOnly:true,allowExtensionOrigins:extensionEnabled,extensionToken,...(translationServer?{translationServer}:{})});
void handle.startInkQueue().catch(error=>console.error(`Ink queue recovery: ${error.message}`));
void handle.startImportQueue().catch(error=>console.error(`Import queue recovery: ${error.message}`));
const server = createServer(async(req,res) => {
  try {
    const controller = new AbortController();
    req.on('aborted',()=>controller.abort());
    res.on('close',()=> { if (!res.writableEnded) controller.abort(); });
    const request = new Request(`http://${req.headers.host}${req.url}`,{method:req.method,headers:req.headers,
      ...(!['GET','HEAD'].includes(req.method) ? {body:Readable.toWeb(req),duplex:'half'}:{}),signal:controller.signal});
    const response = await handle(request);
    res.writeHead(response.status,Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body).pipe(res); else res.end();
  } catch { if (!res.headersSent) res.writeHead(500); res.end('Request failed'); }
});
server.listen(port,'127.0.0.1',()=>console.log(`Paper Library: http://127.0.0.1:${server.address().port}/\nLibrary: ${library}`));
for (const signal of ['SIGINT','SIGTERM']) process.on(signal,()=>{
  paperAnalysis?.dispose();
  server.close(()=>process.exit(0));
});
