import {describe,it,expect} from "vitest";
import {buildPublicDatabaseHealth,aggregateDatabaseStates,validateAvailabilityEvidence} from "../../src/lib/public-health-bridge";
const now=Date.parse("2026-12-13T16:30:00Z");
const row=(service:string,state:string,observedAt=now)=>({kind:"database_availability_probe_v1",service,state,observedAt,credential:"PRIVATE",tenant:"PRIVATE"});
describe("public health evidence bridge",()=>{
 it("fails closed with missing, stale, foreign or host metric evidence",()=>{
  for(const input of [[],null,[row("primary","operational")],[row("primary","operational",now-240000),row("communications","operational",now-240000)],[{...row("primary","operational"),kind:"host_metric"}],[row("foreign","operational")]])expect(buildPublicDatabaseHealth(input,now).state).toBe("unknown");
 });
 it("requires synchronized observations and excludes conflicting samples",()=>{
  expect(buildPublicDatabaseHealth([row("primary","operational"),row("communications","operational",now-60000)],now).state).toBe("unknown");
  expect(validateAvailabilityEvidence([row("primary","operational"),row("primary","outage")],now)).toEqual([]);
  expect(buildPublicDatabaseHealth([row("primary","operational",now-60000),row("communications","operational",now-60000),row("primary","operational")],now).state).toBe("unknown");
 });
 it("aggregates explicit availability signals",()=>{
  expect(aggregateDatabaseStates(["operational","operational"])).toBe("operational");
  expect(aggregateDatabaseStates(["outage","operational"])).toBe("partial");
  expect(aggregateDatabaseStates(["outage","outage"])).toBe("outage");
  expect(aggregateDatabaseStates(["operational","unknown"])).toBe("unknown");
 });
 it("projects only public fields and never invents history",()=>{
  const result=buildPublicDatabaseHealth([row("primary","operational"),row("communications","operational")],now);
  expect(result.state).toBe("operational");expect(result.days).toHaveLength(30);
  expect(result.days.at(-1)?.verifiedSamples).toBe(1);
  expect(result.days.every(d=>d.sampleSuccessPercent===null)).toBe(true);
  expect(JSON.stringify(result)).not.toContain("PRIVATE");expect(JSON.stringify(result)).not.toContain("communications");
 });
 it("rejects future observations and does not infer availability from capacity",()=>{
  expect(validateAvailabilityEvidence([row("primary","operational",now+60000),{...row("communications","operational"),kind:"capacity"}],now)).toEqual([]);
 });
});
