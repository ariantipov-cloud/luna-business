import {createHash} from 'node:crypto';
const project = 'ariantipov-cloud/luna-business';
const contract = 'ffc8e6411dcc7ad92694cb71d9d9adf4305ec2447ab24a591d5120f0a6f11cad';
const refused = '481423207ef0498e962eca0e5a6cca0f3b1e9e7d439978f16b86501370f30bc9';
const ids = new Set(['UX-001','UX-002','UX-003','UX-004','AI-001','AI-002','AI-003']);
const digest = s => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s) && !/^0+$/.test(s);
function requireThat(ok, code) {if (!ok) throw new Error(code);}
function fields(value, names) {
  requireThat(value && Object.getPrototypeOf(value) === Object.prototype &&
    Object.keys(value).sort().join(' ') === names.split(' ').sort().join(' ') &&
    names.split(' ').every(k => Object.hasOwn(value,k)), 'FIELDS');
}
function parse(body) {
  // Exactly one JSON block. Reject ambiguous duplicate properties and escapes in keys.
  const normalized = String(body).replaceAll('\r\n','\n');
  const chunks = normalized.split('\x60\x60\x60luna-evidence');
  requireThat(chunks.length === 2 && chunks[1].startsWith('\n'),'EVIDENCE_BLOCK');
  const end = chunks[1].indexOf('\n\x60\x60\x60');
  requireThat(end > 1, 'EVIDENCE_BLOCK');
  const raw = chunks[1].slice(1,end);
  const data = JSON.parse(raw);
  requireThat(raw.replace(/[ \n\t\r]+/g,'') === JSON.stringify(data), 'AMBIGUOUS_JSON');
  return data;
}
// Only the pinned installation commit can introduce these controls on the original empty base.
const initialBase = '46e3af5f7e866dca37bd13487ac5b1b6a893c5bc';
const installationFiles = [
  '.github/CODEOWNERS', '.github/luna-contract.mjs', '.github/luna-contract.test.mjs',
  '.github/workflows/ci.yml', '.github/workflows/luna-contract.yml', 'PRODUCT_CONTRACT.md'
];
function checkFiles(pr, files, installing) {
  if (installing) {
    requireThat(pr.number === 33 && pr.base.ref === 'main' &&
      pr.head.ref === 'control/product-contract-v1' &&
      pr.user?.login === 'luna-business-pr-worker[bot]' &&
      pr.changed_files === installationFiles.length && files.length === installationFiles.length &&
      installationFiles.every(name => files.some(f => f.filename === name &&
        f.status === 'added' && !f.previous_filename)), 'INSTALL_SCOPE');
    return;
  }
  requireThat(files.length > 0 && files.length === pr.changed_files && files.length <= 3000, 'FILE_LIST');
  for (const file of files) {
    if (file.status === 'renamed') requireThat(file.previous_filename, 'RENAME');
    for (const path of [file.filename, file.previous_filename].filter(Boolean)) {
      requireThat(!/^(?:\.github(?:\/|$)|(?:docs\/)?CODEOWNERS$|AGENTS\.md$|PRODUCT_CONTRACT\.md$)/i.test(path),'OWNER_CHANGE_REQUIRED');
    }
  }
}
// This validates metadata only. It cannot authorise a merge, a deployment or a QA decision.
export async function inspectPR({pr,sha,base,files,body,contractBytes,run,artifact,installHead}) {
  requireThat(pr.state === 'open' && !pr.draft && pr.base.repo.full_name === project &&
    pr.head.repo?.full_name === project && pr.head.sha === sha && pr.base.sha === base &&
    [sha,base].every(x => /^[0-9a-f]{40}$/.test(x)) && sha !== base,'WRONG_REVISION');
  requireThat(createHash('sha256').update(contractBytes).digest('hex') === contract,'CONTRACT_CHANGED');
  const installing = base === initialBase && pr.number === 33;
  if (installing) requireThat(sha === installHead, 'INSTALL_PIN');
  checkFiles(pr, files, installing);
  const report = parse(body);
  fields(report,'requirements head base build defects evidence');
  requireThat(Array.isArray(report.requirements) && report.requirements.length > 0 &&
    new Set(report.requirements).size === report.requirements.length &&
    report.requirements.every(id=>ids.has(id)),'REQUIREMENTS');
  requireThat(report.head === sha && report.base === base && digest(report.build) && report.build !== refused,'BUILD');
  requireThat(Array.isArray(report.defects) && report.defects.length === 0,'OPEN_DEFECT');
  fields(report.evidence,'url digest');
  const proof = report.evidence;
  const prefix = 'https://github.com/'+project+'/actions/runs/';
  requireThat(typeof proof.url === 'string' && proof.url.startsWith(prefix) && digest(proof.digest),'EVIDENCE');
  const parts = /^([1-9]\d*)\/artifacts\/([1-9]\d*)$/.exec(proof.url.slice(prefix.length));
  requireThat(parts && parts.slice(1).every(x => Number.isSafeInteger(Number(x))),'BAD_LINK');
  const [job,blob] = await Promise.all([run(parts[1]),artifact(parts[2])]);
  requireThat(String(job.id) === parts[1] && job.repository?.full_name === project &&
    job.head_repository?.full_name === project && job.head_sha === sha &&
    job.status === 'completed' && job.conclusion === 'success' &&
    job.path === '.github/workflows/ci.yml' && job.event === 'pull_request' &&
    job.pull_requests?.some(x => x.number === pr.number && x.head?.sha === sha && x.base?.sha === base),
    'UNRELATED_CI');
  requireThat(String(blob.id) === parts[2] && String(blob.workflow_run?.id) === parts[1] &&
    blob.workflow_run.head_sha === sha && blob.digest === 'sha256:'+proof.digest &&
    blob.name === 'luna-evidence-'+report.build && blob.expired === false && blob.size_in_bytes > 0,
    'MISSING_OR_STALE_EVIDENCE');
  return {metadata:true, authority:false};
}
export async function runCheck(event,get,installHead) {
  const number = event.number;
  requireThat(Number.isSafeInteger(number) && number > 0,'PR');
  const path = 'pulls/'+number;
  const pr = await get(path);
  const sha = event.pull_request.head.sha, base = event.pull_request.base.sha;
  requireThat(pr.number === number && pr.head.sha === sha && pr.base.sha === base &&
    pr.body === event.pull_request.body && pr.changed_files >= 1 && pr.changed_files <= 3000,'STALE_EVENT');
  const files = [];
  for(let page=1;page<=Math.ceil(pr.changed_files/100);page++) {
    files.push(...await get(path+'/files?per_page=100&page='+page));
  }
  const installing = number === 33 && base === initialBase;
  if (installing) requireThat(sha === installHead, 'INSTALL_PIN');
  const file = await get('contents/PRODUCT_CONTRACT.md?ref='+(installing ? sha : base));
  const result = await inspectPR({pr,sha,base,files,body:pr.body,installHead,
    contractBytes:Buffer.from(file.content,'base64'),
    run:id => get('actions/runs/'+id), artifact:id => get('actions/artifacts/'+id)});
  const after = await get(path);
  requireThat(after.state === 'open' && !after.draft && after.head.sha === sha &&
    after.base.sha === base && after.body === pr.body && after.updated_at === pr.updated_at,'STALE_EVENT');
  return result;
}
