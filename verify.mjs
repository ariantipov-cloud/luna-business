// Read-only input: never import, execute or check out the candidate PR.
import {createHash} from 'node:crypto';
import {appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {inspectPR} from './policy.mjs';
export const project='ariantipov-cloud/luna-business';
const id=1488394368, owner=365076035, reviewApp=1144995, reviewBot=199175422;
const roles={
  evidence:{name:'LUNA / independent-evidence', app:6359564, installation:196470873, bot:372677570},
  owner:{name:'LUNA / owner-authorized', app:6359556, installation:196470659, bot:372677326}
};
const root='https://github.com/'+project;
const sha256=s=>createHash('sha256').update(s).digest('hex');
function must(ok,msg){if(!ok)throw Error(msg)}
function cleanReview(rows,p){
  const marker='<!-- codex-pull-request-review-summary -->';
  const candidates=rows.filter(c=>c.user.id===reviewBot && c.performed_via_github_app?.id===reviewApp &&
    c.issue_url==='https://api.github.com/repos/'+project+'/issues/'+p.number && c.body.startsWith(marker));
  must(candidates.length===1,'AMBIGUOUS_REVIEW');
  const c=candidates[0], lines=c.body.replaceAll('\r\n','\n').split('\n');
  const state=lines[1]?.match(/^<!-- codex-review-state:v1 (\{.*\}) -->$/);
  must(state && lines.filter(l=>l.includes('codex-review-state:')).length===1,'BAD_REVIEW');
  const {code_review:r,security_review:s}=JSON.parse(state[1]);
  must(r.commit_sha===p.head.sha && r.status==='completed' && r.has_any_findings===false &&
    r.has_unresolved_findings===false,'REVIEW_NOT_CLEAN');
  if(s?.status!=null)must(s.status==='completed' && s.commit_sha===p.head.sha &&
    s.has_any_findings===false && s.has_unresolved_findings===false,'SECURITY_REVIEW');
  return c;
}
export async function verify(get,number,role,expected,origin){
  must(Number.isSafeInteger(number)&&number>0&&Object.hasOwn(roles,role),'INVALID_INPUT');
  const path='pulls/'+number, p=await get(path), head=p.head.sha, base=p.base.sha;
  must(p.number===number && p.state==='open' && !p.draft && !p.merged && !p.auto_merge &&
    p.head.repo?.id===id && p.base.repo.id===id && p.user.id!==owner && p.base.ref==='main' &&
    p.changed_files>=1 && p.changed_files<=100 && /^[0-9a-f]{40}$/.test(head) && /^[0-9a-f]{40}$/.test(base),'SCOPE');
  const list=async path=>{const rows=await get(path+'?per_page=100');must(rows.length<100,'INCOMPLETE_HISTORY');return rows};
  const [files,contract,comments,reviews,checks,statuses,rules,tree,baseTree]=await Promise.all([
    get(path+'/files?per_page=100'),get('contents/PRODUCT_CONTRACT.md?ref='+base),
    list('issues/'+number+'/comments'),list(path+'/reviews'),
    get('commits/'+head+'/check-runs?per_page=100'),list('commits/'+head+'/statuses'),
    get('rules/branches/main'),get('git/trees/'+head+'?recursive=1'),get('git/trees/'+base+'?recursive=1')]);
  must(!tree.truncated && !baseTree.truncated && files.length===p.changed_files,'FILE_SCOPE');
  // A code review cannot attest device, provider, financial or release criteria.
  for(const f of files){
    for(const name of [f.filename,f.previous_filename].filter(Boolean)){
      must(/^(?:README\.md|docs\/[a-zA-Z0-9_./-]+\.md)$/.test(name),'PRODUCT_EVIDENCE_REQUIRED');
      const entries=[tree,baseTree].map(t=>t.tree.find(e=>e.path===name)).filter(Boolean);
      must(entries.length && entries.every(e=>e.mode==='100644'&&e.type==='blob'),'UNSAFE_PATH');
    }
  }
  for(const [name,sha] of Object.entries({
    'PRODUCT_CONTRACT.md':'ebf91ada37ce6c610f88872fba79b864aa133823',
    '.github/CODEOWNERS':'6208438e9026317e6f4af4604e38c48a4013dd73',
    '.github/luna-contract.mjs':'551f01a0630db39af1fd03731533abd5c4ddd1dd',
    '.github/workflows/ci.yml':'341d2825d963c4edd2a59c34af652939d7cdc95d',
    '.github/workflows/luna-contract.yml':'778dcdaaefcb61b2180b80351fe84f9a020eac47'
  }))must([tree,baseTree].every(t=>t.tree.some(f=>f.path===name&&f.sha===sha&&f.mode==='100644')),'POLICY_CHANGED');
  const required=rules.find(x=>x.ruleset_id===30300008&&x.type==='required_status_checks')?.parameters;
  const pr=rules.find(x=>x.ruleset_id===30300008&&x.type==='pull_request')?.parameters;
  must(pr?.require_code_owner_review && pr.dismiss_stale_reviews_on_push && pr.require_last_push_approval &&
    pr.required_approving_review_count>=1 && pr.required_review_thread_resolution &&
    required?.strict_required_status_checks_policy && [...Object.values(roles),{name:'checks',app:15368},{name:'LUNA / contract',app:15368}]
    .every(({name,app})=>required.required_status_checks.some(x=>x.context===name&&x.integration_id===app)),'RULES');
  must(checks.check_runs.length===checks.total_count,'TRUNCATED_CHECKS');
  const latest=name=>{const row=checks.check_runs.filter(c=>c.name===name&&c.app.id===15368&&c.head_sha===head)
    .sort((a,b)=>b.id-a.id)[0];must(row?.status==='completed'&&row.conclusion==='success','CHECK_REQUIRED');return row};
  const ci=latest('checks'), validation=latest('LUNA / contract');
  let runId;
  await inspectPR({pr:p,sha:head,base,files,body:p.body,contractBytes:Buffer.from(contract.content,'base64'),
    run:i=>{runId=i;return get('actions/runs/'+i)},artifact:i=>get('actions/artifacts/'+i)});
  must(ci.html_url===root+'/actions/runs/'+runId+'/job/'+ci.id,'DIFFERENT_RUN');
  const c=cleanReview(comments,p);
  must(!reviews.some(r=>r.state==='CHANGES_REQUESTED'),'OBJECTION');
  const digest=sha256(JSON.stringify([p.id,number,base,head,p.body,c.id,c.updated_at,c.body,ci.id,validation.id]));
  const rid=sha256(origin+' '+digest);
  if(expected!==undefined)must(expected===digest,'STALE_REQUEST');
  if(role==='owner'){
    const s=statuses.find(x=>x.context===roles.evidence.name);
    must(s?.creator?.id===roles.evidence.bot&&s.state==='success'&&s.target_url===origin+'#'+rid,'EVIDENCE_NOT_CURRENT');
    const decision=reviews.filter(r=>r.user.id===owner&&r.commit_id===head&&r.state!=='COMMENTED').at(-1);
    must(decision?.state==='APPROVED' && Date.parse(decision.submitted_at)>Date.parse(s.created_at),'OWNER_REQUIRED');
  }
  const again=await get(path);
  must(again.state==='open'&&!again.draft&&!again.merged&&!again.auto_merge&&again.updated_at===p.updated_at&&
    again.head.sha===head&&again.base.sha===base&&again.body===p.body,'CHANGED_DURING_CHECK');
  return {digest,head,number,review:c.id,context:roles[role].name,target_url:origin+'#'+rid};
}
async function main(){
  const e=process.env,role=process.argv[2],publish=process.argv[3]==='publish';
  must(e.GITHUB_REPOSITORY===project && e.GITHUB_REF==='refs/heads/control/luna-pr-gates-v1' &&
    e.GITHUB_EVENT_NAME==='push' && e.GITHUB_ACTOR==='luna-business-pr-worker[bot]','UNTRUSTED_EVENT');
  const number=Number(e.PR_NUMBER),origin=root+'/actions/runs/'+e.GITHUB_RUN_ID+'/attempts/'+e.GITHUB_RUN_ATTEMPT;
  const api=async(path,data)=>{
    const token=data?e.ISSUER_TOKEN:e.GITHUB_TOKEN;must(token,'AUTH');
    for(let attempt=0;attempt<3;attempt++){
      try{
        const res=await fetch('https://api.github.com/repos/'+project+'/'+path,{method:data?'POST':'GET',
          headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},redirect:'error',
          body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(12000)});
        must(res.ok,'GITHUB_'+res.status);return await res.json();
      }catch(err){if(data||attempt===2||err.message.startsWith('GITHUB_'))throw err}
    }
  };
  if(publish)must(e.EXPECT_DIGEST && String(roles[role]?.installation)===e.INSTALLATION_ID,'PUBLISHER');
  const out=await verify(path=>api(path),number,role,e.EXPECT_DIGEST||undefined,origin);
  console.log('Verified documentation only:',out);
  if(!publish){
    appendFileSync(e.GITHUB_OUTPUT,'digest='+out.digest+'\nnumber='+number+'\n');
    appendFileSync(e.GITHUB_STEP_SUMMARY,'Documentation PR [#'+number+']('+root+'/pull/'+number+') at '+out.head+'; [Codex review]('+root+'/pull/'+number+'#issuecomment-'+out.review+'). Digest: '+out.digest+'. No product or release approval.\n');return;
  }
  const status=await api('statuses/'+out.head,{state:'success',context:out.context,target_url:out.target_url,
    description:'Documentation only: PR #'+number+' / '+out.digest.slice(0,16)+' / no product acceptance'});
  must(status.creator.id===roles[role].bot&&status.state==='success'&&status.context===out.context,'ISSUER');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
