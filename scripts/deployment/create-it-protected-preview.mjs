// Trusted main-only remote Git deployment; never execute candidate code on the credential-bearing runner.
import { pathToFileURL } from "node:url";
import { EXPECTED, validateTarget } from "./verify-it-vercel-target.mjs";
const REPO = EXPECTED.org + "/" + EXPECTED.repo;
const REQUIRED = ["CI IT Admin Web", "CPI Security Gate"];
export function validateCandidate(pr, number, sha, runs, mainSha) {
  if (!/^[1-9][0-9]{0,7}$/.test(number) || !/^[a-f0-9]{40}$/.test(sha)) throw Error("Invalid PR number or SHA");
  if (pr.number !== Number(number) || pr.state !== "open" || pr.draft || pr.head?.sha !== sha || pr.head?.repo?.full_name !== REPO || pr.base?.repo?.full_name !== REPO || pr.base?.ref !== "main" || pr.head?.ref === "main" || !pr.head?.ref) throw Error("Candidate identity mismatch");
  if (pr.base.sha !== mainSha || pr.mergeable !== true) throw Error("Candidate base or mergeability changed");
  const names = new Set([...REQUIRED,...runs.filter(r=>r.event==="pull_request" && r.head_sha===sha).map(r=>r.name)]);
  for (const name of names) {
    const latest = runs.filter(r=>r.name===name && r.event==="pull_request" && r.head_sha===sha && r.pull_requests?.some(p=>p.number===Number(number))).sort((a,b)=>b.id-a.id)[0];
    if (!latest || latest.status!=="completed" || latest.conclusion!=="success") throw Error("Exact-head check not passed: "+name);
  }
  return pr.head.ref;
}
export function validateProtection(project) {
  // Conservative allowlist: require Vercel Authentication covering all previews.
  if (!["all","preview","prod_deployment_urls_and_all_previews"].includes(project?.ssoProtection?.deploymentType)) throw Error("Preview authentication not verified");
}
export function validateDeployment(d, sha) {
  if (d.projectId!==EXPECTED.projectId || ![null,undefined,"preview"].includes(d.target) || d.gitSource?.sha!==sha || !/^dpl_[A-Za-z0-9]+$/.test(d.id||"") || !/^[a-z0-9-]+\.vercel\.app$/.test(d.url||"")) throw Error("Deployment identity mismatch");
  if (d.alias!==undefined && (!Array.isArray(d.alias)||d.alias.some(a=>typeof a!=="string"||!a.endsWith(".vercel.app")))) throw Error("Production or custom alias detected");
  return {id:d.id,url:"https://"+d.url,state:d.readyState||d.state||"UNKNOWN",sha};
}
async function request(origin,path,token,method="GET",body) {
  const res=await fetch(origin+path,{method,headers:{Authorization:"Bearer "+token,Accept:"application/json","Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(20000)});
  if(!res.ok) throw Error(method+" "+path.split("?")[0]+" HTTP "+res.status);
  return res.json();
}
export async function run(env=process.env) {
  const number=env.CPI_PR_NUMBER, sha=env.CPI_CANDIDATE_SHA;
  if(env.GITHUB_REPOSITORY!==REPO || env.GITHUB_REF!=="refs/heads/main" || env.GITHUB_EVENT_NAME!=="workflow_dispatch") throw Error("Trusted main dispatch required");
  if(!/^[1-9][0-9]{0,7}$/.test(number||"") || !/^[a-f0-9]{40}$/.test(sha||"")) throw Error("Invalid PR or SHA");
  if(env.CPI_PREVIEW_ATTESTATION!=="ISOLATED_PREVIEW_REVIEWED" || env.CPI_PREVIEW_ISOLATION_VERIFIED!=="true") throw Error("Owner must attest reviewed candidate and separately isolated preview configuration");
  if(!/^[a-f0-9]{40}$/.test(env.GITHUB_SHA||"") || !/^[1-9][0-9]*$/.test(env.GITHUB_RUN_ID||"") || !/^[1-9][0-9]*$/.test(env.GITHUB_RUN_ATTEMPT||""))throw Error("Missing trusted run identity");
  if(!env.GH_TOKEN || !env.VERCEL_TOKEN) throw Error("Missing protected credential");
  const gh=(p)=>request("https://api.github.com","/repos/"+REPO+p,env.GH_TOKEN);
  const vc=(p,m,b)=>request("https://api.vercel.com",p+(p.includes("?")?"&":"?")+"teamId="+EXPECTED.teamId,env.VERCEL_TOKEN,m,b);
  const readCandidate=async()=>{
    const pr=await gh("/pulls/"+number);
    const main=await gh("/git/ref/heads/main");
    if(main.object?.sha!==env.GITHUB_SHA)throw Error("Trusted main changed");
    const result=await gh("/actions/runs?event=pull_request&head_sha="+sha+"&per_page=100");
    if(result.total_count>100) throw Error("Too many runs; manual inspection required");
    return validateCandidate(pr,number,sha,result.workflow_runs,main.object.sha);
  };
  const ref=await readCandidate();
  const project=await vc("/v9/projects/"+EXPECTED.projectId);
  const domain=await vc("/v9/projects/"+EXPECTED.projectId+"/domains/"+EXPECTED.domain);
  validateTarget(project,domain);validateProtection(project);
  if(await readCandidate()!==ref) throw Error("Candidate ref changed");
  // No target field: Vercel API defaults to preview. No aliases, project settings or promotion.
  const created=await vc("/v13/deployments","POST",{name:EXPECTED.name,project:EXPECTED.projectId,gitSource:{type:"github",repoId:Number(EXPECTED.repoId),ref,sha},meta:{cpiPreviewPr:number,cpiExactHead:sha}});
  if(!/^dpl_[A-Za-z0-9]+$/.test(created.id||"")) throw Error("Missing deployment ID");
  console.log("Preview request submitted; ID "+created.id);
  for(let i=0;i<60;i++){
    const d=await vc("/v13/deployments/"+created.id+"?withGitRepoInfo=true");
    const verified=validateDeployment(d,sha);
    if(verified.state==="READY"){
      if(d.id!==created.id || d.meta?.cpiPreviewPr!==number || d.meta?.cpiExactHead!==sha) throw Error("Deployment evidence metadata mismatch");
      if(await readCandidate()!==ref) throw Error("Candidate changed before evidence");
      const evidence={schema:1,prNumber:Number(number),headSha:sha,baseSha:env.GITHUB_SHA,runId:env.GITHUB_RUN_ID,runAttempt:env.GITHUB_RUN_ATTEMPT,projectId:EXPECTED.projectId,deploymentId:verified.id,url:verified.url,state:verified.state};
      if(!/^[a-f0-9]{40}$/.test(evidence.baseSha||"") || !/^[1-9][0-9]*$/.test(evidence.runId||"") || !/^[1-9][0-9]*$/.test(evidence.runAttempt||""))throw Error("Missing trusted run identity");
      return evidence;
    }
    if(["ERROR","CANCELED","BLOCKED"].includes(verified.state)) throw Error("Preview "+verified.state);
    await new Promise(resolve=>setTimeout(resolve,5000));
  }
  throw Error("Preview readiness unconfirmed; inspect deployment ID before retry");
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try{const evidence=await run();console.log(JSON.stringify(evidence));}catch(e){console.error("Preview gate failed: "+(e instanceof Error?e.message:"unknown"));process.exitCode=1;}
}
