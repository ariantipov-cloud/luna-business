import test from 'node:test';
import {strict as assert} from 'node:assert';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {runCheck,inspectPR} from './luna-contract.mjs';
const bytes = path => readFileSync(new URL('../'+path,import.meta.url));
const contractBytes = bytes('PRODUCT_CONTRACT.md');
const repo = {full_name:'ariantipov-cloud/luna-business'};
const sha = '1'.repeat(40), base = '2'.repeat(40), build = 'a'.repeat(64), digest = 'b'.repeat(64);
const description = data => '\x60\x60\x60luna-evidence\n'+JSON.stringify(data,null,2)+'\n\x60\x60\x60';
function fixture() {
  const evidence = {url:'https://github.com/'+repo.full_name+'/actions/runs/77/artifacts/99',digest};
  const meta = {requirements:['AI-001','UX-004'],head:sha,base,build,defects:[],evidence};
  const pr = {number:52,state:'open',draft:false,changed_files:1,head:{repo,sha},base:{repo,sha:base},updated_at:'A'};
  const job = {id:77,repository:repo,head_repository:repo,head_sha:sha,status:'completed',conclusion:'success',
    path:'.github/workflows/ci.yml',event:'pull_request',pull_requests:[{number:52,head:{sha},base:{sha:base}}]};
  const blob = {id:99,name:'luna-evidence-'+build,digest:'sha256:'+digest,expired:false,size_in_bytes:987,
    workflow_run:{id:77,head_sha:sha}};
  return {meta,job,blob,pr,sha,base,files:[{filename:'apps/example',status:'modified'}],
    run:async()=>job,artifact:async()=>blob,contractBytes};
}
test('approved source hash and verifier are pinned, no PR checkout or write scopes',()=>{
  const y = bytes('.github/workflows/luna-contract.yml').toString();
  assert.ok(y.includes(createHash('sha256').update(bytes('.github/luna-contract.mjs')).digest('hex')));
  assert.doesNotMatch(y,/checkout|: write|secrets\.|pull_request_target/);
  assert.match(bytes('.github/CODEOWNERS').toString(),/^\/\.github\/ @ariantipov-cloud$/m);
});
test('synthetic complete PR supplies metadata only',async()=>{
  const v=fixture();
  assert.deepEqual(await inspectPR({...v,body:description(v.meta)}),{metadata:true,authority:false});
});
for(const [label,edit,why] of [
  ['no evidence',v=>delete v.meta.evidence,/FIELDS/],
  ['unknown requirement',v=>v.meta.requirements=['X'],/REQUIREMENTS/],
  ['duplicate requirement',v=>v.meta.requirements.push('AI-001'),/REQUIREMENTS/],
  ['wrong head',v=>v.meta.head=base,/BUILD/],
  ['wrong base',v=>v.meta.base=sha,/BUILD/],
  ['refused build',v=>v.meta.build='481423207ef0498e962eca0e5a6cca0f3b1e9e7d439978f16b86501370f30bc9',/BUILD/],
  ['open critical defect',v=>v.meta.defects.push({critical:true}),/OPEN_DEFECT/],
  ['self approval',v=>v.meta.approved=true,/FIELDS/],
  ['modified contract bytes',v=>v.contractBytes=Buffer.from('other'),/CONTRACT_CHANGED/],
  ['contract change',v=>v.files[0].filename='PRODUCT_CONTRACT.md',/OWNER_CHANGE_REQUIRED/],
  ['verify change',v=>v.files[0].filename='.github/luna-contract.mjs',/OWNER_CHANGE_REQUIRED/],
  ['workflow substitution',v=>v.files[0].filename='.github/workflows/ci.yml',/OWNER_CHANGE_REQUIRED/],
  ['rename away CODEOWNERS',v=>Object.assign(v.files[0],{status:'renamed',previous_filename:'.github/CODEOWNERS'}),/OWNER_CHANGE_REQUIRED/],
  ['truncated changes',v=>v.pr.changed_files=2,/FILE_LIST/],
  ['foreign link',v=>v.meta.evidence.url='https://example.org/77',/EVIDENCE/],
  ['query injection',v=>v.meta.evidence.url+='?other',/BAD_LINK/],
  ['unrelated run',v=>v.job.head_sha=base,/UNRELATED_CI/],
  ['other PR',v=>v.job.pull_requests[0].number=41,/UNRELATED_CI/],
  ['no CI success',v=>v.job.conclusion='failure',/UNRELATED_CI/],
  ['other evidence',v=>v.blob.digest='sha256:'+build,/MISSING_OR_STALE/],
  ['wrong build',v=>v.blob.name='luna-evidence-'+digest,/MISSING_OR_STALE/],
  ['expired',v=>v.blob.expired=true,/MISSING_OR_STALE/],
  ['API denied',v=>v.run=async()=>{throw Error('denied')},/denied/]
]) test(label,async()=>{
  const v=fixture(); edit(v);
  await assert.rejects(inspectPR({...v,body:description(v.meta)}),why);
});
test('duplicate JSON key cannot conceal critical failure',async()=>{
  const v=fixture(),body=description(v.meta).replace('"defects":','"defects":["critical"],"defects":');
  await assert.rejects(inspectPR({...v,body}),/AMBIGUOUS_JSON/);
});
for(const stale of [true,false]) test('event re-check '+(stale?'refuses intervening edit':'unchanged'),async()=>{
  const v=fixture(); v.pr.body=description(v.meta);
  const event = {number:52,pull_request:structuredClone(v.pr)};
  let reads=0;
  const get=async path=>{
    if(path==='pulls/52') return (++reads===2 && stale)?{...v.pr,updated_at:'B'}:v.pr;
    if(path==='pulls/52/files?per_page=100&page=1') return v.files;
    if(path==='contents/PRODUCT_CONTRACT.md?ref='+base) return {content:v.contractBytes.toString('base64')};
    if(path==='actions/runs/77') return v.job;
    if(path==='actions/artifacts/99') return v.blob;
    throw Error('unexpected read');
  };
  if(stale) await assert.rejects(runCheck(event,get),/STALE_EVENT/);
  else assert.deepEqual(await runCheck(event,get),{metadata:true,authority:false});
  assert.equal(reads,2);
});

function installation() {
  const v=fixture();
  v.base=v.meta.base=v.pr.base.sha=v.job.pull_requests[0].base.sha='46e3af5f7e866dca37bd13487ac5b1b6a893c5bc';
  v.pr.number=v.job.pull_requests[0].number=33;
  v.pr.user={login:'luna-business-pr-worker[bot]'};
  v.pr.base.ref='main';
  v.pr.head.ref='control/product-contract-v1';
  v.files=[".github/CODEOWNERS",".github/luna-contract.mjs",".github/luna-contract.test.mjs",".github/workflows/ci.yml",".github/workflows/luna-contract.yml","PRODUCT_CONTRACT.md"].map(filename=>({filename,status:'added'}));
  v.pr.changed_files=v.files.length;
  v.installHead=v.sha;
  return v;
}
test('pinned installation reads the contract from its exact head and verifies evidence',async()=>{
  const v=installation();
  v.pr.body=description(v.meta);
  const data=new Map([['pulls/33',v.pr],['pulls/33/files?per_page=100&page=1',v.files],
    ['contents/PRODUCT_CONTRACT.md?ref='+v.sha,{content:contractBytes.toString('base64')}],
    ['actions/runs/77',v.job],['actions/artifacts/99',v.blob]]);
  const event={number:33,pull_request:structuredClone(v.pr)};
  const get=async key=>{assert.ok(data.has(key),key);return data.get(key)};
  await assert.rejects(runCheck(event,get),/INSTALL_PIN/);
  assert.deepEqual(await runCheck(event,get,v.sha),{metadata:true,authority:false});
});
for(const [label,edit,why] of [
  ['missing pin',v=>delete v.installHead,/INSTALL_PIN/],
  ['wrong pin',v=>v.installHead='3'.repeat(40),/INSTALL_PIN/],
  ['product file',v=>v.files[0].filename='src/app.ts',/INSTALL_SCOPE/],
  ['extra file',v=>v.files.push({filename:'x',status:'added'}),/INSTALL_SCOPE/],
  ['renamed file',v=>v.files[1].status='renamed',/INSTALL_SCOPE/],
  ['wrong author',v=>v.pr.user.login='other',/INSTALL_SCOPE/],
  ['wrong branch',v=>v.pr.base.ref='other',/INSTALL_SCOPE/],
  ['other PR',v=>v.pr.number=34,/OWNER_CHANGE_REQUIRED/],
  ['wrong contract',v=>v.contractBytes=Buffer.from('tampered'),/CONTRACT_CHANGED/],
  ['critical defect',v=>v.meta.defects.push('CRITICAL'),/OPEN_DEFECT/],
  ['other evidence',v=>v.blob.workflow_run.head_sha=base,/MISSING_OR_STALE/],
  ['failed CI',v=>v.job.conclusion='failure',/UNRELATED_CI/]
]) test('installation rejects '+label,async()=>{
  const v=installation(); edit(v);
  await assert.rejects(inspectPR({...v,body:description(v.meta)}),why);
});
