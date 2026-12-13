// Verify actual GitHub environment approval history; never treat dispatch inputs as approval.
import {REPO,REPOSITORY_ID} from "./preview-evidence-api.mjs";
export async function readApprovalHistory({env=process.env,request=fetch,runId,workflowId,expectedMainSha,expectedEnvironmentId,expectedReviewerId}={}){
 if(env.GITHUB_REPOSITORY!==REPO||env.GITHUB_REF!=="refs/heads/main"||env.GITHUB_EVENT_NAME!=="workflow_dispatch"||!env.GH_TOKEN||env.GITHUB_SHA!==expectedMainSha||!/^[a-f0-9]{40}$/.test(expectedMainSha||""))throw Error("Untrusted approval reader");
 for(const id of [runId,workflowId,expectedEnvironmentId,expectedReviewerId])if(!Number.isSafeInteger(id)||id<1)throw Error("Missing trusted approval identity");
 const root="https://api.github.com/repos/"+REPO;
 async function get(path){const r=await request(root+path,{method:"GET",headers:{Authorization:"Bearer "+env.GH_TOKEN,Accept:"application/vnd.github+json"},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error("Approval lookup HTTP "+r.status);return r.json();}
 const run=await get("/actions/runs/"+runId);
 // Restrict to first attempt because approval history is not attempt-specific.
 if(run.id!==runId||run.workflow_id!==workflowId||run.repository?.id!==REPOSITORY_ID||run.head_repository?.id!==REPOSITORY_ID||run.head_branch!=="main"||run.head_sha!==expectedMainSha||run.event!=="workflow_dispatch"||run.status!=="completed"||run.conclusion!=="success"||run.run_attempt!==1)throw Error("Approval run mismatch");
 const reviews=await get("/actions/runs/"+runId+"/approvals");
 if(!Array.isArray(reviews))throw Error("Missing approval history");
 const applicable=reviews.filter(x=>x.environments?.some(e=>e.id===expectedEnvironmentId));
 if(applicable.length!==1||applicable[0].state!=="approved"||applicable[0].user?.id!==expectedReviewerId||run.actor?.id===expectedReviewerId||run.triggering_actor?.id===expectedReviewerId)throw Error("Independent environment approval unverified");
 const latest=await get("/actions/runs/"+runId);
 const main=await get("/git/ref/heads/main");
 if(latest.run_attempt!==1||latest.conclusion!=="success"||latest.head_sha!==expectedMainSha||main.object?.sha!==expectedMainSha)throw Error("Approval evidence changed");
 return {runId,runAttempt:1,environmentId:expectedEnvironmentId,reviewerId:expectedReviewerId,mainSha:expectedMainSha};
}
