// Read-only project/domain verification. No deployment, environment values, or credential output.
import { pathToFileURL } from "node:url";
export const EXPECTED = Object.freeze({
  teamId: "team_ZKmv6uQSU9QUyP08mxAr2YDI",
  projectId: "prj_9jNjDHyctinDjnvCZ2Ya1zBJs38h",
  name: "cp-ipos-it-web",
  repoId: "1327699843",
  repo: "CpIPOS-IT",
  org: "sstdevelopaminno",
  branch: "main",
  root: "apps/backoffice-web",
  domain: "it.cuttingpointinnovation.com",
});
export function validateTarget(project, domain) {
  const p = EXPECTED;
  if (project?.id !== p.projectId || project?.name !== p.name || project?.accountId !== p.teamId) throw new Error("Project identity mismatch");
  const link = project.link;
  if (link?.type !== "github" || String(link.repoId) !== p.repoId || link.repo !== p.repo || link.org !== p.org || link.productionBranch !== p.branch || project.rootDirectory !== p.root) throw new Error("Git linkage, production branch or root mismatch");
  if (domain?.name !== p.domain || domain?.projectId !== p.projectId || domain?.verified !== true || domain?.redirect || domain?.gitBranch || domain?.customEnvironmentId) throw new Error("Verified production domain mismatch");
  return { project: p.name, projectId: p.projectId, teamId: p.teamId, repository: p.org + "/" + p.repo, branch: p.branch, domain: p.domain, verified: true };
}
export async function verify(token, fetcher = fetch) {
  if (typeof token !== "string" || !token.trim()) throw new Error("Missing VERCEL_TOKEN; configure a separately authorized credential privately");
  const get = async (path, label) => {
    const response = await fetcher("https://api.vercel.com" + path + "?teamId=" + EXPECTED.teamId, {headers:{Authorization:"Bearer " + token, Accept:"application/json"},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
    if (!response.ok) throw new Error(label + " HTTP " + response.status);
    return response.json();
  };
  const project = await get("/v9/projects/" + EXPECTED.projectId,"Project lookup");
  const domain = await get("/v9/projects/" + EXPECTED.projectId + "/domains/" + EXPECTED.domain,"Domain lookup");
  return validateTarget(project,domain);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { console.log(JSON.stringify(await verify(process.env.VERCEL_TOKEN),null,2)); }
  catch (error) { console.error("Preflight failed: " + (error instanceof Error ? error.message : "unknown error")); process.exitCode=1; }
}
