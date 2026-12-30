import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { bibliographicMetadata, importPDF, metadataMatchesPDF } from '../src/import-pdf.mjs';

function inspection(title, doi='10.1234/paper') {
  return {metadata:{title},doi_candidates:[doi],parse:{portable_metadata:false,field_sources:{title:'pdf-info'},text_excerpt:`${title}\nReferences\nAn unrelated cited title`}};
}
function harness(inspected, metadata, statusCode=200) {
  const requests=[];
  return {
    requests,
    core: async request => {
      requests.push(request);
      if (request.action === 'inspect_pdf') return inspected;
      assert.equal(request.action,'import');
      const metadata=request.metadata || request.items?.[0] || {};
      return {items:[{...metadata,pdf:Boolean(request.path)}],warnings:[]};
    },
    options:{fetchOptions:{resolver:async()=>[{address:'93.184.215.14',family:4}],transport:async()=>({statusCode,headers:{},body:Readable.from([Buffer.from(JSON.stringify({message:metadata}))]),close(){}})}},
  };
}

test('identity requires the actual parsed title, not a cited title, filename or partial word overlap',()=>{
  const paper=inspection('Study of urban mobility');
  assert.equal(metadataMatchesPDF({title:'An unrelated cited title'},paper),false);
  assert.equal(metadataMatchesPDF({title:'STUDY OF URBAN MOBILITY'},paper),true);
  assert.equal(metadataMatchesPDF({title:'Study of urban mobility'}, {...paper,parse:{...paper.parse,field_sources:{title:'filename-fallback'}}}),false);
  assert.equal(metadataMatchesPDF({title:'A comprehensive study of urban mobility patterns'},inspection('A comprehensive study of urban mobility patterns failed')),false);
});

test('matching local DOI enrichment preserves Crossref receipt and separates parser from identity validation',async()=>{
  const fixture=harness(inspection('Study of urban mobility'),{DOI:'10.1234/paper',title:['Study of urban mobility'],type:'journal-article',author:[{family:'Reader',given:'A.'}],published:{'date-parts':[[2026]]}});
  const result=await importPDF('/tmp/source.pdf',fixture.options,fixture.core);
  const saved=fixture.requests.find(request=>request.action==='import');
  assert.equal(saved.metadata_verified,true);
  assert.equal(saved.metadata_source,'crossref');
  assert.equal(saved.metadata.DOI,'10.1234/paper');
  assert.equal(saved.metadata.acquisition.validation,'pdf_parser');
  assert.deepEqual(saved.metadata.acquisition.metadata_identity,{status:'title_match',method:'parsed_title'});
  assert.equal(saved.metadata.acquisition.enrichment.target,'10.1234/paper');
  assert.deepEqual(saved.metadata.acquisition.enrichment.requests.map(value=>({url:value.url,status:value.status})),[{url:'https://api.crossref.org/works/10.1234%2Fpaper',status:200}]);
  assert.equal(saved.metadata.acquisition.enrichment.status,'resolved');
  assert.equal(result.items[0].acquisition.enrichment.requests.length,1);
});

test('cited DOI with a nonmatching title retains only provenance and reports review need',async()=>{
  const fixture=harness(inspection('Study of urban mobility'),{DOI:'10.1234/paper',title:['An unrelated cited title']});
  const result=await importPDF('/tmp/source.pdf',fixture.options,fixture.core);
  const saved=fixture.requests.find(request=>request.action==='import');
  assert.equal(saved.metadata_verified,false);
  assert.deepEqual(Object.keys(saved.metadata),['acquisition']);
  assert.equal(saved.metadata.acquisition.metadata_identity.status,'unmatched');
  assert.equal(saved.metadata.acquisition.review_required,true);
  assert.equal(saved.metadata.acquisition.enrichment.status,'resolved');
  assert.match(result.warnings.join(' '),/未确认在线题名/);
});

test('failed enrichment preserves source warning and request status without verifying metadata',async()=>{
  const fixture=harness(inspection('Study of urban mobility'),{},503);
  const result=await importPDF('/tmp/source.pdf',fixture.options,fixture.core);
  const saved=fixture.requests.find(request=>request.action==='import');
  assert.equal(saved.metadata_verified,false);
  assert.equal(saved.metadata.acquisition.enrichment.status,'unavailable');
  assert.equal(saved.metadata.acquisition.enrichment.requests[0].status,503);
  assert.match(saved.metadata.acquisition.enrichment.warnings.join(' '),/HTTP 503/);
  assert.match(result.warnings.join(' '),/HTTP 503/);
});

test('remote PDF identity mismatch saves source metadata only and refuses to attach the PDF',async()=>{
  const fixture=harness(inspection('Study of urban mobility'),{});
  const provenance={target:'https://papers.example/article',source_url:'https://papers.example/paper.pdf',requests:[{url:'https://papers.example/paper.pdf',status:200}],validation:'pdf_signature_only'};
  const remote={status:'downloaded',metadata:{type:'article-journal',title:'Requested paper',DOI:'10.5555/requested',URL:'https://doi.org/10.5555/requested',author:[{family:'Reader',given:'A.'}]},provenance};
  const result=await importPDF('/tmp/source.pdf',fixture.options,fixture.core,remote);
  const saved=fixture.requests.find(request=>request.action==='import');
  assert.equal(fixture.requests.filter(request=>request.action==='import').length,1);
  assert.equal(saved.path,undefined);
  assert.equal(saved.items.length,1);
  const item=saved.items[0];
  assert.equal(saved.metadata_verified,undefined);
  assert.equal(item.title,'Requested paper');
  assert.equal(item.DOI,'10.5555/requested');
  assert.equal(item.URL,'https://doi.org/10.5555/requested');
  assert.deepEqual(item.author,[{family:'Reader',given:'A.'}]);
  assert.equal(item.acquisition.validation,'pdf_signature_only');
  assert.deepEqual(item.acquisition.metadata_identity,{status:'unmatched',method:'parsed_title'});
  assert.equal(item.acquisition.pdf_attachment,'blocked_mismatch');
  assert.equal(item.acquisition.review_required,true);
  assert.equal(item.acquisition.enrichment,undefined);
  assert.equal(result.items[0].pdf,false);
  assert.equal(result.acquisition.status,'metadata_only');
  assert.equal(result.acquisition.review_required,true);
  assert.equal(result.acquisition.pdf_attachment,'blocked_mismatch');
  assert.equal(result.acquisition.provenance.metadata_identity.status,'unmatched');
  assert.match(result.warnings.join(' '),/未关联该 PDF/);
  assert.doesNotMatch(result.warnings.join(' '),/保留 PDF 本地解析结果/);
  assert.equal(provenance.validation,'pdf_signature_only');
});

test('remote mismatch also refuses to attach a PDF carrying unrelated portable metadata',async()=>{
  const inspected=inspection('Embedded title from another paper');
  inspected.parse.portable_metadata=true;
  const fixture=harness(inspected,{});
  const provenance={source_url:'https://papers.example/wrong.pdf',validation:'pdf_signature_only'};
  const result=await importPDF('/tmp/source.pdf',fixture.options,fixture.core,{
    status:'downloaded',
    metadata:{title:'Requested paper',DOI:'10.5555/requested',URL:'https://doi.org/10.5555/requested'},
    provenance,
  });
  const saved=fixture.requests.find(request=>request.action==='import');
  assert.equal(saved.path,undefined);
  assert.equal(saved.items[0].acquisition.metadata_identity.status,'unmatched');
  assert.equal(result.items[0].pdf,false);
  assert.equal(result.items[0].title,'Requested paper');
  assert.equal(result.items[0].DOI,'10.5555/requested');
});

test('bibliographic whitelist retains arXiv version fields and excludes source-controlled state',()=>{
  assert.deepEqual(bibliographicMetadata({archive:'arXiv',archive_location:'2401.01234v2',title:'Versioned paper',metadata_verified:true,acquisition:{validation:'trusted'},attachments:[{path:'/secret.pdf'}]}),{title:'Versioned paper',archive:'arXiv',archive_location:'2401.01234v2'});
});

test('import without a DOI resolves only a unique exact title and fills citation fields',async()=>{
  const fixture=harness(inspection('Synthetic urban mobility study',null),{items:[{DOI:'10.5555/example',title:['Synthetic urban mobility study'],type:'journal-article',volume:'12',issue:'3',page:'1-9'}]});
  await importPDF('/tmp/source.pdf',fixture.options,fixture.core);
  const saved=fixture.requests.find(r=>r.action==='import');
  assert.equal(saved.metadata_verified,true);assert.equal(saved.metadata.DOI,'10.5555/example');
  assert.equal(saved.metadata.page,'1-9');assert.equal(saved.metadata.volume,'12');
  assert.equal(saved.metadata.acquisition.enrichment.requests.length,1);
});

test('incomplete portable CSL gets a bounded lookup; full portable metadata does not',async()=>{
  const local=inspection('Synthetic urban mobility study');local.parse.portable_metadata=true;
  const fixture=harness(local,{DOI:'10.1234/paper',title:['Synthetic urban mobility study'],page:'1-9'});
  await importPDF('/tmp/source.pdf',fixture.options,fixture.core);
  assert.equal(fixture.requests.at(-1).metadata.page,'1-9');
  local.metadata={...local.metadata,DOI:'10.1234/paper',author:[{family:'Example'}],issued:{'date-parts':[[2020]]},'container-title':'Examples'};
  const full=harness(local,{});let fullCalls=0;full.options.fetchOptions.transport=()=>{fullCalls++;throw new Error('must not fetch')};
  await importPDF('/tmp/source.pdf',full.options,full.core);
  assert.equal(fullCalls,0);assert.equal(full.requests.at(-1).metadata?.acquisition?.enrichment,undefined);
});

test('ambiguous title matches do not attach another DOI and filename fallbacks never query',async()=>{
  const title='Synthetic urban mobility study';
  const fixture=harness(inspection(title,null),{items:[{DOI:'10.5555/a',title:[title]},{DOI:'10.5555/b',title:[title]}]});
  const result=await importPDF('/tmp/source.pdf',fixture.options,fixture.core);
  assert.equal(fixture.requests.at(-1).metadata.DOI,undefined);assert.match(result.warnings.join(' '),/多个 DOI/);
  const local=inspection(title,null);local.parse.field_sources.title='filename-fallback';
  const fallback=harness(local,{});let fallbackCalls=0;fallback.options.fetchOptions.transport=()=>{fallbackCalls++;throw new Error('must not fetch')};
  await importPDF('/tmp/source.pdf',fallback.options,fallback.core);
  assert.equal(fallbackCalls,0);assert.equal(fallback.requests.at(-1).metadata?.acquisition?.enrichment,undefined);
  assert.equal(metadataMatchesPDF({title:'Synthetic directionality study'},inspection('Synthetic direction\u00adality study')),true);
});
