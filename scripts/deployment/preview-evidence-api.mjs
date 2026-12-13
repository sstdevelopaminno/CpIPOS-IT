import { verifyProtectedRun } from "./preview-evidence-verifier.mjs";
export const REPO="sstdevelopaminno/CpIPOS-IT";
export const REPOSITORY_ID=1327699843;
export const WORKFLOW_ID=451898121;
// Read-only binding. Does not certify candidate deployment, human UAT or publish success.
export async function readProtectedEvidence({env=process.env,request=fetch}={}){
 if(env.GITHUB_REPOSITORY!==REPO||env.GITHUB_REF!=="refs/heads/main"||env.GITHUB_EVENT_NAME!=="workflow_dispatch"||!env.GH_TOKEN)throw Error("Trusted main dispatch required");
 const raw=env.CPI_PREVIEW_RUN_ID;
 if(!/^[1-9][0-9]{0,14}$/.test(raw||""))throw Error("Invalid run ID");
 const runId=Number(raw);
 const root="https://api.github.com/repos/"+REPO;
 async function get(path){
  const response=await request(root+path,{method:"GET",headers:{Authorization:"Bearer "+env.GH_TOKEN,Accept:"application/vnd.github+json"},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error("Protected evidence lookup HTTP "+response.status);
  return response.json();
 }
 const main=await get("/git/ref/heads/main");
 const mainSha=main.object?.sha;
 if(mainSha!==env.GITHUB_SHA||!/^[a-f0-9]{40}$/.test(mainSha||""))throw Error("Trusted main changed");
 const run=await get("/actions/runs/"+runId);
 if(!Number.isSafeInteger(run.run_attempt)||run.run_attempt<1)throw Error("Invalid run attempt");
 const result=await get("/actions/runs/"+runId+"/attempts/"+run.run_attempt+"/jobs?per_page=100");
 if(!Array.isArray(result.jobs)||result.total_count!==result.jobs.length||result.jobs.length>100)throw Error("Incomplete job evidence");
 const verified=verifyProtectedRun({run,jobs:result.jobs,expected:{mainSha,workflowId:WORKFLOW_ID,repositoryId:REPOSITORY_ID,runId}});
 const current=await get("/actions/runs/"+runId);
 const latest=await get("/git/ref/heads/main");
 if(current.run_attempt!==verified.runAttempt||latest.object?.sha!==mainSha)throw Error("Evidence changed during verification");
 verifyProtectedRun({run:current,jobs:result.jobs,expected:{mainSha,workflowId:WORKFLOW_ID,repositoryId:REPOSITORY_ID,runId}});
 return verified;
}
