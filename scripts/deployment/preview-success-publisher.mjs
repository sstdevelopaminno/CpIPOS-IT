// Trusted-main acceptance preflight. Publication remains disabled until a distinct
// trusted status writer and independently approved UAT artifact are provisioned.
import {readProtectedEvidence,REPO,WORKFLOW_ID} from "./preview-evidence-api.mjs";
import {readApprovalHistory} from "./preview-approval-provenance.mjs";
import {EXPECTED,validateTarget} from "./verify-it-vercel-target.mjs";
import {validateProtection,validateDeployment} from "./create-it-protected-preview.mjs";
import {PREFIX} from "./preview-merge-gate.mjs";
export async function inspectAcceptance({env=process.env,request=fetch}={}){
 const number=env.CPI_PR_NUMBER,sha=env.CPI_CANDIDATE_SHA,id=env.CPI_DEPLOYMENT_ID;
 if(!/^[1-9][0-9]{0,7}$/.test(number||"")||!/^[a-f0-9]{40}$/.test(sha||"")||!/^dpl_[A-Za-z0-9]+$/.test(id||""))throw Error("Invalid candidate identity");
 if(!env.VERCEL_TOKEN)throw Error("Missing protected Vercel credential");
 const provenance=await readProtectedEvidence({env,request});
 const approval=await readApprovalHistory({env,request,runId:provenance.runId,workflowId:WORKFLOW_ID,expectedMainSha:provenance.mainSha,expectedEnvironmentId:Number(env.CPI_TRUSTED_PREVIEW_ENVIRONMENT_ID),expectedReviewerId:Number(env.CPI_TRUSTED_PREVIEW_REVIEWER_ID)});
 const gh=async path=>get("https://api.github.com/repos/"+REPO+path,env.GH_TOKEN);
 const vc=async path=>get("https://api.vercel.com"+path+(path.includes("?")?"&":"?")+"teamId="+EXPECTED.teamId,env.VERCEL_TOKEN);
 async function get(url,token){const r=await request(url,{method:"GET",headers:{Authorization:"Bearer "+token,Accept:"application/json"},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error("Acceptance lookup HTTP "+r.status);return r.json();}
 async function candidate(){
  const pr=await gh("/pulls/"+number),main=await gh("/git/ref/heads/main");
  if(pr.number!==Number(number)||pr.state!=="open"||pr.draft||pr.head?.sha!==sha||pr.head?.repo?.full_name!==REPO||pr.base?.repo?.full_name!==REPO||pr.base?.ref!=="main"||pr.base?.sha!==provenance.mainSha||main.object?.sha!==provenance.mainSha||!pr.head?.ref?.startsWith(PREFIX))throw Error("Candidate changed");
 }
 await candidate();
 const project=await vc("/v9/projects/"+EXPECTED.projectId);
 const domain=await vc("/v9/projects/"+EXPECTED.projectId+"/domains/"+EXPECTED.domain);
 validateTarget(project,domain);validateProtection(project);
 const d=await vc("/v13/deployments/"+id+"?withGitRepoInfo=true");
 const verified=validateDeployment(d,sha);
 if(verified.id!==id||verified.state!=="READY"||!Array.isArray(d.alias)||d.alias.some(a=>typeof a!=="string"||!a.endsWith(".vercel.app"))||d.meta?.cpiPreviewPr!==number||d.meta?.cpiExactHead!==sha)throw Error("Deployment acceptance mismatch");
 await candidate();
 return {state:"pending",reason:"Independent UAT artifact and dedicated status writer not provisioned",prNumber:Number(number),headSha:sha,baseSha:provenance.mainSha,deploymentId:id,previewRunId:provenance.runId,reviewerId:approval.reviewerId};
}
