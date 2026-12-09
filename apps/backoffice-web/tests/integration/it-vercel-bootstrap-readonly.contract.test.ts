import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const src = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("IT Vercel bootstrap read-only boundary", () => {
  const workflow = src("../../.github/workflows/deploy-store-registration-production.yml");
  it("disables all automatic Git deployments in source", () => {
    expect(JSON.parse(src("vercel.json")).git.deploymentEnabled).toBe(false);
  });
  it("uses only the approved protected manual read-only path", () => {
    expect(workflow).toContain("workflow_dispatch:");
    expect(workflow).toContain("refs/heads/main");
    expect(workflow).toContain("permissions:\n  contents: read\n  actions: read\n\nconcurrency:");
    expect(workflow).not.toMatch(/^\s+[\w-]+:\s+write\s*$/m);
    expect(workflow).toContain("Cannot verify environment policy with the workflow read token");
    expect(workflow).toContain('if ! rules=$(gh api --method GET "repos/$GITHUB_REPOSITORY/environments/it-vercel-readonly"); then');
    expect(workflow).toContain("environment: it-vercel-readonly");
    expect(workflow).toContain("prevent_self_review == true");
    expect(workflow).toContain("can_admins_bypass == false");
    expect(workflow).toContain("secrets.IT_VERCEL_READ_TOKEN");
    expect(workflow).toContain("--request GET");
    expect(workflow).not.toMatch(/--request\s+(?:POST|PUT|PATCH|DELETE)|--method\s+(?:POST|PUT|PATCH|DELETE)/i);
    expect(workflow).not.toContain("actions/checkout");
    expect(workflow).not.toContain("secrets.VERCEL_TOKEN");
    expect(workflow).not.toMatch(/\bvercel\s+(?:deploy|build|pull|promote|rollback)\b/);
  });
  it("pins the two approved project IDs and validates linked repo identity", () => {
    expect(workflow).toContain("prj_9jNjDHyctinDjnvCZ2Ya1zBJs38h");
    expect(workflow).toContain("prj_41vfoeFP7u1W1TJV0Gcg8nAJ8EYl");
    expect(workflow).toContain("1327699843");
    expect(workflow).toContain(".accountId == $team");
    expect(workflow).toContain(".id == $id");
    expect(workflow).toContain("CANDIDATE_SHA");
  });
});
