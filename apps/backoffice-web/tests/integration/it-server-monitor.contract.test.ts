import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const source = (p:string) => readFileSync(new URL(p,import.meta.url),"utf8");
describe("IT server monitoring boundary",()=> {
  it("uses the existing IT Support authorization and fixed public status feeds",()=>{
    const route=source("../../src/app/api/it-admin/v1/server-monitor/providers/route.ts");
    expect(route).toContain("requireItSupport()");
    expect(route).toContain("redirect: \"error\"");
    expect(route).toContain("AbortSignal.timeout");
    expect(route).not.toContain("SERVICE_ROLE");
  });
  it("adds navigation without replacing POS monitoring",()=>{
    const layout=source("../../src/app/(it-admin)/layout.tsx");
    expect(layout).toContain('href: "/it-admin/server-monitor"');
    expect(layout).toContain('href: "/it-admin/monitoring"');
  });
});
