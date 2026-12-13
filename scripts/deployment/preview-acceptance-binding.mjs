import {EXPECTED} from "./verify-it-vercel-target.mjs";
import {validateDeployment} from "./create-it-protected-preview.mjs";
// Pure binding only. Inputs must come from authenticated protected runs, never candidate-supplied JSON.
export function bindAcceptance({pr,mainSha,provenance,artifact,deployment,approval}){
 if(!pr||pr.state!=="open"||pr.draft||pr.base?.ref!=="main"||pr.base?.sha!==mainSha||pr.head?.repo?.full_name!==EXPECTED.org+"/"+EXPECTED.repo||pr.base?.repo?.full_name!==EXPECTED.org+"/"+EXPECTED.repo)throw Error("Candidate identity mismatch");
 if(!/^[a-f0-9]{40}$/.test(pr.head?.sha||"")||!/^[a-f0-9]{40}$/.test(mainSha||""))throw Error("Invalid SHA");
 if(!provenance||provenance.mainSha!==mainSha||!Number.isSafeInteger(provenance.runId)||!Number.isSafeInteger(provenance.runAttempt))throw Error("Missing run provenance");
 const d=validateDeployment(deployment,pr.head.sha);
 if(d.state!=="READY"||!Array.isArray(deployment.alias)||deployment.alias.some(a=>typeof a!=="string"||!a.endsWith(".vercel.app")))throw Error("Preview readiness or alias mismatch");
 const identity={prNumber:pr.number,headSha:pr.head.sha,baseSha:mainSha,deploymentId:d.id};
 if(!artifact||artifact.schema!==1||artifact.projectId!==EXPECTED.projectId||artifact.runId!==String(provenance.runId)||artifact.runAttempt!==String(provenance.runAttempt)||artifact.url!==d.url||artifact.state!=="READY"||Object.entries(identity).some(([k,v])=>artifact[k]!==v))throw Error("Deployment artifact mismatch");
 if(!approval||approval.schema!==1||approval.previewRunId!==provenance.runId||approval.previewRunAttempt!==provenance.runAttempt||Object.entries(identity).some(([k,v])=>approval[k]!==v))throw Error("Acceptance identity mismatch");
 if(approval.uatPassed!==10||approval.uatTotal!==10||approval.limitedModeVerified!==true||approval.independentReviewPassed!==true||approval.isolationVerified!==true||approval.authorizedMerge!==true)throw Error("Acceptance incomplete");
 return {...identity,previewRunId:provenance.runId,previewRunAttempt:provenance.runAttempt,uatPassed:10};
}
