// Pure publication authorization. No network, credentials or status writes.
import {CONTEXT} from "./preview-merge-gate.mjs";
export function authorizePublication({acceptance,identity,policy,live}={}){
 if(!policy||!Number.isSafeInteger(policy.appId)||policy.appId<1||!Number.isSafeInteger(policy.installationId)||policy.installationId<1)throw Error("Dedicated writer not provisioned");
 if(!identity||identity.appId!==policy.appId||identity.installationId!==policy.installationId||identity.source!=="verified-installation")throw Error("Writer identity mismatch");
 if(!acceptance||!/^[a-f0-9]{40}$/.test(acceptance.headSha||"")||!/^[a-f0-9]{40}$/.test(acceptance.baseSha||"")||!Number.isSafeInteger(acceptance.prNumber)||acceptance.prNumber<1||!/^dpl_[A-Za-z0-9]+$/.test(acceptance.deploymentId||"")||!Number.isSafeInteger(acceptance.previewRunId)||acceptance.previewRunId<1||!Number.isSafeInteger(acceptance.previewRunAttempt)||acceptance.previewRunAttempt<1||acceptance.uatPassed!==10)throw Error("Acceptance binding missing");
 if(!live||live.headSha!==acceptance.headSha||live.baseSha!==acceptance.baseSha||live.prNumber!==acceptance.prNumber||live.deploymentId!==acceptance.deploymentId||live.previewRunId!==acceptance.previewRunId||live.previewRunAttempt!==acceptance.previewRunAttempt||live.governanceVerified!==true||live.isolationVerified!==true||live.independentUatVerified!==true||live.deploymentReady!==true)throw Error("Live acceptance not verified");
 return {state:"pending",context:CONTEXT,headSha:acceptance.headSha,reason:"Publication hard locked"};
}
