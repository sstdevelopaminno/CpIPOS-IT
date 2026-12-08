import { describe, expect, it } from "vitest";
import { IT_VERCEL_PRIMARY_ID, IT_VERCEL_CANDIDATE_ID, isItRepository, resolveItProjectId, matchesProjectRepository, uniqueRepositoryProject } from "@/lib/vercel-project-binding";

describe("Vercel explicit project binding", () => {
  const owner = "sstdevelopaminno";
  const old = { id: IT_VERCEL_PRIMARY_ID, name: "cp-ipos-it-web", org: owner, repo: "CpIPOS-IT" };
  const candidate = { ...old, id: IT_VERCEL_CANDIDATE_ID, name: "it-cuttingpointinnovation" };
  it("keeps the canonical project unless an approved candidate is explicitly selected", () => {
    expect(resolveItProjectId(null)).toBe(IT_VERCEL_PRIMARY_ID);
    expect(resolveItProjectId(IT_VERCEL_CANDIDATE_ID)).toBe(IT_VERCEL_CANDIDATE_ID);
    expect(resolveItProjectId("prj_wrong")).toBeNull();
    expect(isItRepository("CpIPOS-IT")).toBe(true);
    expect(isItRepository("CpIPOS")).toBe(false);
  });
  it("rejects incomplete or foreign repository metadata and name-only matches", () => {
    expect(matchesProjectRepository(old, owner, "cpipos-it")).toBe(true);
    expect(matchesProjectRepository({ ...old, org: null }, owner, "CpIPOS-IT")).toBe(false);
    expect(matchesProjectRepository({ ...old, org: "other" }, owner, "CpIPOS-IT")).toBe(false);
    expect(matchesProjectRepository({ ...old, repo: null, name: "CpIPOS-IT" }, owner, "CpIPOS-IT")).toBe(false);
  });
  it("never silently chooses the first of two linked projects", () => {
    expect(uniqueRepositoryProject([old, candidate], owner, "CpIPOS-IT")).toEqual({ project: null, ambiguous: true });
    expect(uniqueRepositoryProject([candidate, old], owner, "CpIPOS-IT")).toEqual({ project: null, ambiguous: true });
    expect(uniqueRepositoryProject([old], owner, "CpIPOS-IT")).toEqual({ project: old, ambiguous: false });
    expect(uniqueRepositoryProject([], owner, "CpIPOS-IT")).toEqual({ project: null, ambiguous: false });
  });
});
