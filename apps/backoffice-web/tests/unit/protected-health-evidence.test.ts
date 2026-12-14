import {describe,it,expect} from "vitest";
import {projectProtectedDatabaseReachability} from "../../src/lib/protected-health-evidence";
const now=Date.parse("2026-12-13T17:00:00Z");
const source=(at=new Date(now).toISOString())=>({enabled:true,ready:true,error_code:null,data:{checked_at:at,top_tables:[{table:"PRIVATE"}],database_bytes:123},credential:"PRIVATE"});
const payload=(business:unknown=source(),operational:unknown=source())=>({status:"ready",checked_at:new Date(now).toISOString(),databases:{business,operational},stores:{presence:["PRIVATE"]},token:"PRIVATE"});
describe("protected database reachability evidence",()=>{
 it("projects only fresh successful synchronized RPC observations",()=>{
  const result=projectProtectedDatabaseReachability(payload(source(new Date(now-10000).toISOString()),source()),now);
  expect(result).toEqual({schema:1,service:"database",evidence:"authenticated_metrics_rpc",state:"reachable",observedAt:new Date(now-10000).toISOString()});
  expect(JSON.stringify(result)).not.toContain("PRIVATE");
 });
 it("does not infer reachability from dashboard ready or metrics without timestamps",()=>{
  for(const raw of [{status:"ready"},payload(source(),null),payload(source(),{...source(),data:{database_bytes:1}}),payload(source(),{...source(),ready:false}),payload(source(),{...source(),enabled:false}),payload(source(),{...source(),error_code:"private"})])expect(projectProtectedDatabaseReachability(raw,now).state).toBe("unknown");
 });
 it("rejects stale, future, malformed, impossible and asynchronous observations",()=>{
  for(const at of [new Date(now-180001).toISOString(),new Date(now+1).toISOString(),"2026-12-13","2026-02-30T00:00:00Z","invalid",new Date(now-15001).toISOString()])expect(projectProtectedDatabaseReachability(payload(source(at),source()),now).state).toBe("unknown");
 });
 it("never refreshes source timestamps using dashboard or cache timestamps",()=>{
  const old=new Date(now-181000).toISOString();
  expect(projectProtectedDatabaseReachability(payload(source(old),source(old)),now).observedAt).toBeNull();
 });
});
