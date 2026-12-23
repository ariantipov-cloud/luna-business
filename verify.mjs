// One installation only. Never authorizes a product PR or a deployment.
import {createHash} from 'node:crypto';
import {readFileSync,appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
export const repo = 'ariantipov-cloud/luna-business', head = 'c1d754390439feeb6a5b70a101955a983a1bbf6a';
const base = '46e3af5f7e866dca37bd13487ac5b1b6a893c5bc';
const actors = {
  evidence: [6359564, 196470873, 372677570, 'LUNA / independent-evidence'],
  owner: [6359556, 196470659, 372677326, 'LUNA / owner-authorized']
};
const url = 'https://github.com/'+repo;
const ci = 51300062826;
const pendingBody = '94fecbfba6b0d436b4462de6bc227f544a2c7297fb400397d1919b80e162723f';
const readyBody = '91361b506c8bd2d38d2c388e89d415eb6ff3deb34d121a3cb10149cce84b2c0b';
function check(ok, code){if (!ok) throw Error(code)}
function hash(s){return createHash('sha256').update(s.replaceAll('\r\n','\n')).digest('hex')}
function scope(p){
  check(p.number===33 && p.id===5998642904 && p.state==='open' && p.draft===false && !p.merged &&
    !p.auto_merge && p.changed_files===6 && p.user.id===372668316 &&
    p.head.repo.id===1488394368 && p.base.repo.id===1488394368 &&
    p.base.ref==='main' && p.base.sha===base && p.head.ref==='control/product-contract-v1' &&
    p.head.sha===head, 'PR_SCOPE');
  const digest=hash(p.body);
  check(digest===pendingBody || digest===readyBody,'UNRECOGNISED_REPORT');
  return digest===readyBody;
}
function verifyComment(c,id,digest){
  check(c.id===id && c.issue_url==='https://api.github.com/repos/'+repo+'/issues/33' &&
    c.user.id===199175422 && c.user.login==='chatgpt-codex-connector[bot]' &&
    c.performed_via_github_app?.id===1144995 && hash(c.body)===digest, 'CODEX_ORIGIN_OR_CONTENT');
}
export async function inspect(get,role) {
  check(Object.hasOwn(actors,role),'ROLE');
  const p=await get('pulls/33'), ready=scope(p);
  const [summary,receipt,r,a,rules,checks,reviews,statuses]=await Promise.all([
    'issues/comments/7988236693','issues/comments/7988277584','actions/runs/'+ci,
    'actions/artifacts/17648716508','rules/branches/main','commits/'+head+'/check-runs?per_page=100',
    'pulls/33/reviews?per_page=100','commits/'+head+'/statuses?per_page=100'
  ].map(get));
  verifyComment(summary,7988236693,'bbfd9c8fed7126a7e6339ded45ca069d207884b0cc6d4c74c15c6df73f9f7276');
  verifyComment(receipt,7988277584,'7d80bf1452a97a8f576e8b2c75d99c0c460f46abcf0ecfe6298aba516580128e');
  const review=JSON.parse(summary.body.match(/<!-- codex-review-state:v1 (.+) -->/)[1]).code_review;
  check(review.commit_sha===head && review.status==='completed' &&
    review.has_any_findings===false && review.has_unresolved_findings===false,'CODEX_RESULT');
  check(r.id===ci && r.run_attempt===1 && r.event==='pull_request' && r.head_sha===head &&
    r.repository.id===1488394368 && r.head_repository.id===1488394368 &&
    r.path==='.github/workflows/ci.yml' && r.conclusion==='success' &&
    r.pull_requests.some(x=>x.number===33 && x.base.sha===base && x.head.sha===head),'CI');
  check(a.id===17648716508 && !a.expired && Date.parse(a.expires_at)>Date.now() &&
    a.workflow_run.id===ci && a.workflow_run.head_sha===head && a.size_in_bytes>0 &&
    a.digest==='sha256:6c736c392557581bfd259b616c58feef159bb1a47a680f699855ccf90f48dcf1' &&
    a.name==='luna-evidence-e96d92e0704d5f5570759e2207c0c65330d87e06be4094f591f08783a25072de','ARTIFACT');
  const required=rules.find(x=>x.ruleset_id===30300008 && x.type==='required_status_checks')?.parameters;
  check(required?.strict_required_status_checks_policy && rules.some(x=>x.type==='update' && x.ruleset_id===30299978) &&
    [...Object.values(actors),[15368,0,0,'checks'],[15368,0,0,'LUNA / contract']].every(([id,,,name])=>
    required.required_status_checks.some(x=>x.context===name && x.integration_id===id)), 'RULES');
  check(reviews.length<100 && statuses.length<100 && checks.total_count===checks.check_runs.length,'TRUNCATED');
  check(!reviews.some(x=>x.state==='CHANGES_REQUESTED'),'OBJECTION');
  const previous=k=>statuses.find(x=>x.context===actors[k][3] && x.creator.id===actors[k][2]);
  if(ready){
    for(const name of ['checks','LUNA / contract']){
      const latest=checks.check_runs.filter(x=>x.name===name && x.app.id===15368 && x.head_sha===head).sort((a,b)=>b.id-a.id)[0];
      check(latest?.conclusion==='success' && latest.status==='completed','REQUIRED_CHECK');
    }
    for(const k of Object.keys(actors)) check(['pending','success'].includes(previous(k)?.state),'NO_ISSUER_PROBE');
    if(role==='owner'){
      const decision=reviews.filter(x=>x.user.id===365076035 && x.commit_id===head && x.state!=='COMMENTED').at(-1);
      check(previous('evidence')?.state==='success' && decision?.state==='APPROVED' &&
        Date.parse(decision.submitted_at)>Date.parse(previous('evidence').created_at),'OWNER_REVIEW_REQUIRED');
    }
  }
  const after=await get('pulls/33');
  check(scope(after)===ready && p.updated_at===after.updated_at,'STALE');
  return {state:ready?'success':'pending',context:actors[role][3]};
}
async function main(){
  const env=process.env, role=process.argv[2];
  check(env.GITHUB_REPOSITORY===repo && env.GITHUB_REF==='refs/heads/control/verify-install-33' &&
    env.GITHUB_EVENT_NAME==='push' && env.GITHUB_ACTOR==='luna-business-pr-worker[bot]' &&
    JSON.parse(readFileSync(env.GITHUB_EVENT_PATH)).after===env.GITHUB_SHA,'UNTRUSTED_EVENT');
  async function api(path,body){
    const token=body?env.ISSUER_TOKEN:env.GITHUB_TOKEN;
    check(token,'TOKEN');
    const response=await fetch('https://api.github.com/repos/'+repo+'/'+path,{redirect:'error',
      method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)});
    check(response.ok,'GITHUB_'+response.status+' '+path);
    return response.json();
  }
  const result=await inspect(path=>api(path),role);
  console.log('PR 33 control installation only',role,result.state);
  if(process.argv[3]!=='publish') {
    if(env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT,'mode='+result.state+'\n');
    return;
  }
  check(result.state===env.EXPECT_MODE,'MODE_CHANGED');
  check(String(actors[role][1])===env.INSTALLATION_ID,'WRONG_INSTALLATION');
  const status=await api('statuses/'+head,{...result,target_url:url+'/actions/runs/'+env.GITHUB_RUN_ID,
    description:result.state==='pending'?'Issuer authenticated; installation still blocked':'PR 33 control installation only; no product or release approval'});
  check(status.creator.id===actors[role][2] && status.context===result.context && status.state===result.state,'ISSUER');
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) await main();
