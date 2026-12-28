/** Reproducible pre-publication checks; reports locations, never secret values. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const git = (...args) => execFileSync('git',args,{encoding:'utf8',maxBuffer:16*1024*1024});
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const readText = async path => (await readFile(path,'utf8')).replaceAll('\r\n','\n');
await writeFile('docs/validation/publication.json',JSON.stringify({verified_at:new Date().toISOString(),ok:false,status:'Checks started; no passing receipt yet.'},null,2)+'\n');
const manifest = JSON.parse(await readFile('package.json','utf8'));
const lock = JSON.parse(await readFile('package-lock.json','utf8'));
assert.equal(manifest.license,'MIT');
assert.equal(lock.packages[''].license,'MIT');
assert.match(await readText('pyproject.toml'),/^license = "MIT"$/m);
assert.match(await readText('LICENSE'),/^MIT License\n/);
assert.match(await readText('THIRD_PARTY.md'),/Citation Style Language project/);
assert.match(await readText('licenses/AGPL-3.0.txt'),/GNU AFFERO GENERAL PUBLIC LICENSE/);

const excluded = /(?:^|\/)(?:node_modules|\.venv|\.local|artifacts|data|\.data)(?:\/|$)|(?:^|\/)(?:\.env(?:\..*)?|id_rsa|id_ed25519)$|\.(?:pdf|sqlite\d?(?:-wal|-shm)?|db|pem|p12)$/i;
// These generated examples are documented public fixtures in docs/demo/README.md.
const publicDemos = new Set(['docs/demo/guide.pdf', 'docs/demo/guide-annotated.pdf', 'docs/demo/slides.pdf']);
const privateFileType = path => excluded.test(path) && !publicDemos.has(path);
const secret = /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\b(?:gh[pousr]_[a-zA-Z0-9]{30,}|github_pat_[a-zA-Z0-9_]{50,}|AKIA[A-Z0-9]{16}|sk-[a-zA-Z0-9]{32,})\b/;
const findings = [];
const trackedFiles = git('ls-files','-z').split('\0').filter(Boolean);
const files = [...new Set(git('ls-files','--cached','--others','--exclude-standard','-z').split('\0').filter(Boolean))];
for (const path of files) {
  if (privateFileType(path)) findings.push({scope:'current-tree',path,reason:'runtime or private file type'});
  const text = await readFile(path,'utf8');
  if (secret.test(text)) findings.push({scope:'current-tree',path,reason:'credential signature'});
}
let blobCount = 0;
// Only the ancestry of the version being published can leave this checkout.
// Batch object reads: spawning two git processes per history blob took many
// minutes on Windows, so keep one batch-check plus a few bounded batch reads.
const historyEntries = git('rev-list','--objects','HEAD').trim().split('\n').map(line => {
  const separator = line.indexOf(' ');
  return separator > 0 ? { oid: line.slice(0,separator), path: line.slice(separator+1) } : null;
}).filter(entry => entry?.path);
const objectInfo = new Map();
if (historyEntries.length) {
  const oids = [...new Set(historyEntries.map(entry => entry.oid))];
  const checked = execFileSync('git',['cat-file','--batch-check=%(objectname) %(objecttype) %(objectsize)'],{
    input: oids.join('\n')+'\n', encoding:'utf8', maxBuffer:64*1024*1024,
  });
  for (const line of checked.trim().split('\n')) {
    const [oid,type,size] = line.split(' ');
    if (oid && type) objectInfo.set(oid,{ type, size:Number(size) });
  }
}
const blobPaths = new Map();
for (const entry of historyEntries) {
  if (objectInfo.get(entry.oid)?.type !== 'blob') continue;
  blobCount++;
  if (privateFileType(entry.path)) findings.push({scope:'history',oid:entry.oid,path:entry.path,reason:'runtime or private file type'});
  if (!blobPaths.has(entry.oid)) blobPaths.set(entry.oid,[]);
  blobPaths.get(entry.oid).push(entry.path);
}
const inspectBlobs = batch => {
  if (!batch.length) return;
  const output = execFileSync('git',['cat-file','--batch'],{
    input: batch.map(entry => entry.oid).join('\n')+'\n', encoding:null, maxBuffer:192*1024*1024,
  });
  let offset = 0;
  for (const entry of batch) {
    const headerEnd = output.indexOf(0x0a,offset);
    if (headerEnd < 0) throw new Error('git cat-file --batch returned an incomplete header');
    const [oid,type,sizeText] = output.subarray(offset,headerEnd).toString('utf8').split(' ');
    if (oid !== entry.oid || type !== 'blob') throw new Error(`git cat-file --batch returned an unexpected object for ${entry.oid}`);
    const size = Number(sizeText);
    offset = headerEnd + 1;
    if (!Number.isSafeInteger(size) || size < 0 || offset + size > output.length) throw new Error(`git cat-file --batch returned an invalid size for ${entry.oid}`);
    if (secret.test(output.subarray(offset,offset+size).toString('utf8'))) {
      for (const path of entry.paths) findings.push({scope:'history',oid:entry.oid,path,reason:'credential signature'});
    }
    offset += size + 1;
  }
  if (offset !== output.length) throw new Error('git cat-file --batch returned unexpected trailing bytes');
};
let batch = [], batchBytes = 0;
for (const [oid,paths] of blobPaths) {
  const size = objectInfo.get(oid)?.size || 0;
  if (batch.length && (batch.length >= 128 || batchBytes + size > 64*1024*1024)) {
    inspectBlobs(batch); batch = []; batchBytes = 0;
  }
  batch.push({oid,paths}); batchBytes += size;
}
inspectBlobs(batch);
const cache = process.env.DSH_NPM_CACHE || join(tmpdir(),'dsh-paper-library-npm-cache');
// npm may mix lifecycle stdout into --json. Build once, then inspect a clean manifest.
const runNpm = args => {
  const options = {encoding:'utf8',maxBuffer:4*1024*1024,env:{...process.env,npm_config_cache:cache}};
  // npm.cmd cannot be passed directly to execFileSync on current Windows Node
  // releases without a shell; arguments here are fixed internal constants.
  return process.platform === 'win32'
    ? execFileSync(process.env.ComSpec || 'cmd.exe',['/d','/s','/c',`${npm} ${args.join(' ')}`],options)
    : execFileSync(npm,args,options);
};
runNpm(['run','build']);
const packed = JSON.parse(runNpm(['pack','--dry-run','--json','--ignore-scripts']))[0];
const paths = new Set(packed.files.map(file=>file.path));
for (const path of ['LICENSE','THIRD_PARTY.md','licenses/AGPL-3.0.txt','licenses/citeproc-NOTICE.txt','skills/paper-library-fetch/SKILL.md','skills/paper-library-knowledge/SKILL.md','skills/paper-library-notes/SKILL.md','docs/annotation-reference-design.md','docs/library-datasets-knowledge-design.md']) assert.ok(paths.has(path),`Missing packaged notice/skill/design: ${path}`);
for (const path of paths) if (privateFileType(path)) findings.push({scope:'package',path,reason:'runtime or private file type'});
const csl = JSON.parse(await readFile('vendor/csl/manifest.json','utf8'));
for (const resource of csl.resources) {
  // The manifest records the canonical upstream LF content. Windows checkouts
  // may rewrite these text assets to CRLF without changing their content.
  const content = (await readFile(`vendor/csl/${resource.name}`,'utf8')).replaceAll('\r\n','\n');
  assert.equal(createHash('sha256').update(content).digest('hex'),resource.sha256);
}
const report = {
  verified_at:new Date().toISOString(),
  scope:'Pre-publication source, history, manifest and package checks; not remote publication or a legal opinion',
  ok:findings.length===0,
  source_license:'MIT',
  third_party_notices_preserved:true,
  history_commits:git('rev-list','--count','HEAD').trim(),
  history_blobs_checked:blobCount,
  tracked_files_checked:trackedFiles.length,
  source_files_checked:files.length,
  packaged_files_checked:paths.size,
  findings,
  limits:['Credential signatures are bounded checks, not proof that every possible secret is absent.','Default PDF/citation dependencies retain AGPL terms.'],
};
await writeFile('docs/validation/publication.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report));
if (!report.ok) process.exitCode=1;
