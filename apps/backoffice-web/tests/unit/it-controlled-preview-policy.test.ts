import { describe, expect, it } from "vitest";
import { validControlledPreviewSource, validDeploymentTarget, IT_VERCEL_CANDIDATE_ID, IT_VERCEL_PRIMARY_ID } from "@/lib/vercel-project-binding";

describe("IT controlled preview source policy", () => {
  const sha = "a".repeat(40);
  it("allows only explicit non-production branch and full SHA", () => {
    for (const ref of ["fix/recovery", "it-support/test", "feature/monitor", "ops/preflight"]) expect(validControlledPreviewSource(ref, sha)).toBe(true);
    for (const ref of ["main", "master", "refs/heads/main", "fix/../main", "fix//main", "fix/x/", "fix/x;echo"]) expect(validControlledPreviewSource(ref, sha)).toBe(false);
    for (const bad of ["", "abcd", "A".repeat(40), "z".repeat(40)]) expect(validControlledPreviewSource("fix/recovery", bad)).toBe(false);
  });
  it("rejects missing or ambiguous target and keeps preview candidate separate", () => {
    expect(validDeploymentTarget("preview")).toBe(true);
    expect(validDeploymentTarget("production")).toBe(true);
    for (const bad of [undefined, null, "staging", "PRODUCTION", {}]) expect(validDeploymentTarget(bad)).toBe(false);
    expect(IT_VERCEL_CANDIDATE_ID).not.toBe(IT_VERCEL_PRIMARY_ID);
  });
});
