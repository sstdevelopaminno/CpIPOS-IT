import { describe, expect, it } from "vitest";
import { isFreshReading } from "../../src/lib/server-monitor-model";
import { readFileSync } from "node:fs";
describe("server monitor compact details",()=>{
  it("fails closed on stale, absent or invalid readings",()=>{
    const now=Date.parse("2026-12-08T07:00:00Z");
    expect(isFreshReading("2026-12-08T06:59:00Z",now)).toBe(true);
    for(const value of [undefined,null,"invalid","2026-12-08T06:56:59Z","2026-12-08T08:00:00Z"]) expect(isFreshReading(value,now)).toBe(false);
  });
  it("uses native modal focus, accessible labels and responsive scroll",()=>{
    const ui=readFileSync(new URL("../../src/components/it-admin/server-monitor-console.tsx",import.meta.url),"utf8");
    const css=readFileSync(new URL("../../src/components/it-admin/server-monitor-console.module.css",import.meta.url),"utf8");
    expect(ui).toContain("showModal()");
    expect(ui).toContain("aria-labelledby={titleId}");
    expect(ui).toContain("onClose={() => opener.current?.focus()}");
    expect(ui).toContain("ดูประกาศทั้งหมด");
    expect(css).toContain(".dialog::backdrop");
    expect(css).toContain("max-height:90dvh");
    expect(css).toContain("overscroll-behavior:contain");
  });
});