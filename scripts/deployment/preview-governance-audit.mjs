import {pathToFileURL} from "node:url";
const REPO="sstdevelopaminno/CpIPOS-IT";
export async function audit({env=process.env,request=fetch}={}){
 if(env.GITHUB_REPOSITORY!==REPO||env.GITHUB_REF!=="refs/heads/main"||env.GITHUB_EVENT_NAME!=="workflow_dispatch"||!env.GH_TOKEN||!/^[a-f0-9]{40}$/.test(env.GITHUB_SHA||""))throw Error("Trusted main dispatch required");
 const root="https://api.github.com/repos/"+REPO;
 async function get(path){
  const r=await request(root+path,{method:"GET",headers:{Authorization:"Bearer "+env.GH_TOKEN,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error("Governance audit HTTP "+r.status+" at "+path);
  return r.json();
 }
 const main=await get("/git/ref/heads/main");
 if(main.object?.sha!==env.GITHUB_SHA)throw Error("Trusted main changed");
 const e=await get("/environments/it-vercel-preview");
 const rules=e.protection_rules;
 const reviewers=Array.isArray(rules)?rules.filter(r=>r.type==="required_reviewers"):[];
 const branch=await get("/environments/it-vercel-preview/deployment-branch-policies?per_page=100");
 const policies=branch.branch_policies;
 const restricted=e.deployment_branch_policy?.custom_branch_policies===true&&e.deployment_branch_policy?.protected_branches===false&&branch.total_count===1&&Array.isArray(policies)&&policies.length===1&&policies[0].name==="main"&&policies[0].type==="branch";
 const independent=reviewers.length===1&&reviewers[0].prevent_self_review===true&&Array.isArray(reviewers[0].reviewers)&&reviewers[0].reviewers.length>0;
 const latest=await get("/git/ref/heads/main");
 if(latest.object?.sha!==env.GITHUB_SHA)throw Error("Trusted main changed");
 const result={environmentId:e.id,mainOnly:restricted,preventSelfReview:independent,reviewerCount:reviewers[0]?.reviewers?.length||0,adminBypassDisabled:e.can_admins_bypass===false,credentialIsolation:"NOT_VERIFIED",statusPublication:"DISABLED"};
 console.log(JSON.stringify(result));
 if(!Number.isSafeInteger(e.id)||!restricted||!independent||!result.adminBypassDisabled)throw Error("Protected environment governance not verified");
 return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{await audit()}catch(e){console.error(e.message);process.exitCode=1}}
