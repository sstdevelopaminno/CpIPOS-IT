import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
describe("resource history render purity",()=>{
  it("uses poll observation time and never draws historical points from render-time clocks",()=>{
    const code=readFileSync(new URL("../../src/components/it-admin/server-monitor-console.tsx",import.meta.url),"utf8");
    const resource=code.slice(code.indexOf("function ResourceDetail"),code.indexOf("function ProjectCard"));
    expect(resource).not.toContain("Date.now()");
    expect(resource).toContain("observedAt-days*86_400_000");
    expect(resource).toContain("Date.parse(p.at)-cutoff");
    expect(code).toContain("setObservedAt(Date.now())");
    expect(code).toContain("quotaComparison(d.database_bytes,d.quota_bytes,d.resources?.cluster_bytes,verifiedPlan)");
    expect(code).toContain("quotaPresentation(comparison,d?.resources?.read_only)");
    expect(code).toContain("estimateWarning && <p role=\"status\">");
    expect(code).toContain("isFreshReading(source.data?.checked_at, observedAt)");
  });
});