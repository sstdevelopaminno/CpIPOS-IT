// Stage 2a: trusted-main transport for a dedicated pending status.
// Success publication deliberately unavailable until protected evidence provenance is implemented.
import { CONTEXT, PREFIX } from "./preview-merge-gate.mjs";
export const REPO = "sstdevelopaminno/CpIPOS-IT";
export async function publishPending({env=process.env, request=fetch}={}) {
  if(env.GITHUB_REPOSITORY!==REPO || env.GITHUB_REF!=="refs/heads/main" || env.GITHUB_EVENT_NAME!=="workflow_dispatch") throw Error("Trusted main dispatch required");
  const number=env.CPI_PR_NUMBER, sha=env.CPI_CANDIDATE_SHA;
  if(!/^[1-9][0-9]{0,7}$/.test(number||"") || !/^[a-f0-9]{40}$/.test(sha||"") || !env.GH_TOKEN) throw Error("Missing or invalid dispatch identity");
  const root="https://api.github.com/repos/"+REPO;
  async function api(path, method="GET", body) {
    const res=await request(root+path,{method,headers:{Authorization:"Bearer "+env.GH_TOKEN,Accept:"application/vnd.github+json","Content-Type":"application/json"},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000),body:body===undefined?undefined:JSON.stringify(body)});
    if(!res.ok) throw Error("GitHub status operation failed: HTTP "+res.status);
    return res.json();
  }
  async function verify(){
    const pr=await api("/pulls/"+number), main=await api("/git/ref/heads/main");
    if(pr.number!==Number(number)||pr.state!=="open"||pr.draft||pr.head?.sha!==sha||pr.head?.repo?.full_name!==REPO||pr.base?.repo?.full_name!==REPO||pr.base?.ref!=="main"||pr.base?.sha!==main.object?.sha||!pr.head?.ref?.startsWith(PREFIX))throw Error("Candidate identity mismatch");
    return main.object.sha;
  }
  const base=await verify();
  if(await verify()!==base)throw Error("Candidate base changed");
  const result=await api("/statuses/"+sha,"POST",{state:"pending",context:CONTEXT,description:"Protected acceptance evidence required"});
  if(result.state!=="pending"||result.context!==CONTEXT)throw Error("Status publication unconfirmed");
  return {sha,state:result.state,context:result.context};
}
