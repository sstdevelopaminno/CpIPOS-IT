// Pure acceptance policy. No credentials, writes, network calls or deployment side effects.
export const CONTEXT = "CPI Protected Preview Acceptance";
export const PREFIX = "test/it-protected-preview-";
export function evaluate({pr, headSha, mainSha, deployment, evidence, expectedProjectId}) {
  if (!pr || pr.state !== "open" || pr.base?.ref !== "main" || !/^[a-f0-9]{40}$/.test(headSha || "") || pr.head?.sha !== headSha || pr.base?.sha !== mainSha) return {state:"failure",reason:"candidate identity changed"};
  if (!pr.head?.ref || !pr.head?.repo?.full_name || pr.head.repo.full_name !== pr.base?.repo?.full_name) return {state:"failure",reason:"repository identity mismatch"};
  if (!pr.head.ref.startsWith(PREFIX)) return {state:"success",reason:"not a protected preview candidate"};
  if (pr.draft || !deployment || !evidence) return {state:"pending",reason:"preview acceptance incomplete"};
  if (!expectedProjectId || deployment.projectId !== expectedProjectId || deployment.gitSource?.sha !== headSha || ![null,undefined,"preview"].includes(deployment.target) || deployment.readyState !== "READY" || !Array.isArray(deployment.alias) || deployment.alias.some(a => !a.endsWith(".vercel.app")) || !/^dpl_[A-Za-z0-9]+$/.test(deployment.id || "")) return {state:"failure",reason:"deployment identity or readiness mismatch"};
  if (evidence.prNumber !== pr.number || evidence.headSha !== headSha || evidence.baseSha !== mainSha || evidence.deploymentId !== deployment.id) return {state:"failure",reason:"stale acceptance evidence"};
  if (![evidence.isolationVerified,evidence.independentReviewPassed,evidence.authenticatedUatPassed,evidence.authorizedMerge].every(v=>v===true)) return {state:"pending",reason:"protected approval incomplete"};
  return {state:"success",reason:"acceptance evidence matched"};
}
