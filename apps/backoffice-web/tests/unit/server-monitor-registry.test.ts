import { describe, expect, it } from "vitest";
import { parseAlertRegistry, collectorFresh, PROVIDERS } from "../../src/lib/server-monitor-model";
describe("durable registry parsing",()=>{
 const stamp="2026-12-08T08:00:00Z";
 const raw={providers:PROVIDERS.map(p=>({provider:p.name,checked_at:stamp,indicator:"none",feed_complete:true})),open_count:0,notices:[]};
 it("requires four unique known providers and complete input",()=>{
  expect(parseAlertRegistry(null)).toBeNull();
  expect(parseAlertRegistry({...raw,providers:raw.providers.slice(1)})).toBeNull();
  expect(parseAlertRegistry({...raw,providers:raw.providers.map(()=>raw.providers[0])})).toBeNull();
  expect(parseAlertRegistry({...raw,open_count:-1})).toBeNull();
 });
 it("never marks old or partial feeds current",()=>{
  const r=parseAlertRegistry(raw)!;
  expect(collectorFresh(r,Date.parse(stamp)+600000)).toBe(true);
  expect(collectorFresh(r,Date.parse(stamp)+960000)).toBe(false);
  expect(collectorFresh({...r,providers:r.providers.map(p=>({...p,complete:false}))},Date.parse(stamp))).toBe(false);
 });
});