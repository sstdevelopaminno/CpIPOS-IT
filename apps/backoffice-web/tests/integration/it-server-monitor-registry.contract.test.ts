import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
describe("guarded registry API",()=>{
 it("requires IT support before fixed primary read and sends no-store",()=>{
 const route=readFileSync(new URL("../../src/app/api/it-admin/v1/server-monitor/alerts/route.ts",import.meta.url),"utf8");
 expect(route.indexOf("await requireItSupport()")).toBeLessThan(route.indexOf('context.supabase.rpc("get_it_provider_alert_registry")'));
 expect(route).toContain('response.headers.set("cache-control","no-store")');
 expect(route).not.toContain("export async function POST");
 });
});