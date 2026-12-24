import { describe, expect, it } from "vitest";
import { matchesCustomTermsVersion } from "@/lib/services/it-admin/custom-terms-version";

describe("CUSTOM quote optimistic concurrency", () => {
  it("permits the exact reviewed quote version and creation only when no row exists", () => {
    expect(matchesCustomTermsVersion(4,4)).toBe(true);
    expect(matchesCustomTermsVersion(null,null)).toBe(true);
    expect(matchesCustomTermsVersion(null,4)).toBe(false);
    expect(matchesCustomTermsVersion(4,null)).toBe(false);
  });
  it("refuses stale, future or malformed quote revisions", () => {
    for (const value of [3,5,"4",0,-1,4.5,NaN,Infinity,{}]) expect(matchesCustomTermsVersion(value,4)).toBe(false);
  });
  it("preserves legacy client compatibility while server writes use a CAS", () => {
    expect(matchesCustomTermsVersion(undefined,4)).toBe(true);
  });
});
