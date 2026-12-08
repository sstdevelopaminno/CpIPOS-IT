// Explicit resource identity is independent of ChatGPT OAuth visibility.
export const IT_VERCEL_TEAM_ID = "team_ZKmv6uQSU9QUyP08mxAr2YDI";
export const IT_VERCEL_PRIMARY_ID = "prj_9jNjDHyctinDjnvCZ2Ya1zBJs38h";
export const IT_VERCEL_CANDIDATE_ID = "prj_41vfoeFP7u1W1TJV0Gcg8nAJ8EYl";
export const IT_VERCEL_CANDIDATE_NAME = "it-cuttingpointinnovation";
export const IT_GITHUB_REPO_ID = 1327699843;

type ProjectIdentity = { id?: string | null; name?: string | null; repo?: string | null; org?: string | null };

export function isItRepository(repo: string) {
  return repo.toLowerCase() === "cpipos-it";
}

export function resolveItProjectId(configured: string | null) {
  const id = configured ?? IT_VERCEL_PRIMARY_ID;
  return id === IT_VERCEL_PRIMARY_ID || id === IT_VERCEL_CANDIDATE_ID ? id : null;
}

export function matchesProjectRepository(project: ProjectIdentity, owner: string, repo: string) {
  return Boolean(project.id && project.name && project.org && project.repo &&
    project.org.toLowerCase() === owner.toLowerCase() &&
    project.repo.toLowerCase() === repo.toLowerCase());
}

export function uniqueRepositoryProject<T extends ProjectIdentity>(projects: T[], owner: string, repo: string) {
  const matches = projects.filter((project) => matchesProjectRepository(project, owner, repo));
  return { project: matches.length === 1 ? matches[0] : null, ambiguous: matches.length > 1 };
}

export function validDeploymentTarget(target: unknown): target is "preview" | "production" {
  return target === "preview" || target === "production";
}

export function validControlledPreviewSource(ref: string, sha: string) {
  return /^(?:fix|it-support|feature|ops)\/[A-Za-z0-9][A-Za-z0-9._/-]{0,159}$/.test(ref) &&
    !ref.includes("..") && !ref.includes("//") && !ref.endsWith("/") &&
    /^[0-9a-f]{40}$/.test(sha);
}
