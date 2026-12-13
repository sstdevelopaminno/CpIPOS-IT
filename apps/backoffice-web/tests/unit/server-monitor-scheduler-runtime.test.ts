import { createHmac } from "node:crypto";
import { afterEach,beforeEach,describe,expect,it,vi } from "vitest";
const mocks=vi.hoisted(()=>({db:vi.fn(),rpc:vi.fn(),collect:vi.fn()}));
vi.mock("@/lib/supabase-admin",()=>({getPrimarySupabaseServiceClient:mocks.db}));
vi.mock("@/lib/server-monitor-management-service",()=>({collectManagementReading:mocks.collect}));
import { POST } from "../../src/app/api/internal/server-monitor/sample/route";
const key="a".repeat(64),now=1796724010000,stamp=String(Math.floor(now/60000)*60000);
const reading={plan:"free",planCheckedAt:new Date(now).toISOString(),projects:[{name:"CpiPOS-001",metrics:{}},{name:"CpiPOS-Communications",metrics:{}}]};
function request(signature?:string,time=stamp){
 return new Request("https://fixture.invalid/api/internal/server-monitor/sample",{method:"POST",headers:{"x-cpi-sample-time":time,"x-cpi-signature":signature??createHmac("sha256",key).update("cpi-host-monitor-v1:"+time).digest("hex")}});
}
function result(data:unknown,error:unknown=null){return {abortSignal:()=>Promise.resolve({data,error})};}
beforeEach(()=>{
 vi.resetAllMocks();
 vi.spyOn(Date,"now").mockReturnValue(now);
 vi.stubEnv("CPI_MONITOR_ADVANCED_ENABLED","true");
 vi.stubEnv("CPI_MONITOR_SCHEDULER_ENABLED","true");
 vi.stubEnv("CPI_MONITOR_SCHEDULER_SECRET",key);
 vi.stubEnv("CPI_MONITOR_MANAGEMENT_READ_TOKEN","sbp_fc_fixture_only");
 mocks.db.mockReturnValue({rpc:mocks.rpc});mocks.collect.mockResolvedValue(reading);
 mocks.rpc.mockImplementation(()=>result(true));
});
afterEach(()=>{vi.unstubAllEnvs();vi.restoreAllMocks();});
describe("signed scheduler route runtime",()=>{
 it("keeps signed scheduler disabled when advanced monitoring is absent, even with valid credentials",async()=>{
  for(const flag of [undefined,"false","TRUE","1"]){vi.stubEnv("CPI_MONITOR_ADVANCED_ENABLED",flag);expect((await POST(request())).status).toBe(404);}
  expect(mocks.db).not.toHaveBeenCalled();expect(mocks.collect).not.toHaveBeenCalled();
 });
 it("rejects disabled, invalid signature and missing scoped token before database access",async()=>{
  vi.stubEnv("CPI_MONITOR_SCHEDULER_ENABLED","false");expect((await POST(request())).status).toBe(404);
  vi.stubEnv("CPI_MONITOR_SCHEDULER_ENABLED","true");expect((await POST(request("0".repeat(64)))).status).toBe(401);
  vi.stubEnv("CPI_MONITOR_MANAGEMENT_READ_TOKEN","classic");expect((await POST(request())).status).toBe(503);
  expect(mocks.db).not.toHaveBeenCalled();expect(mocks.collect).not.toHaveBeenCalled();
 });
 it("claims once, collects and publishes only after valid signature",async()=>{
  const response=await POST(request());
  expect(response.status).toBe(200);expect(await response.json()).toEqual({state:"recorded"});
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(mocks.rpc.mock.calls).toEqual([["claim_it_host_scheduler",{p_stamp:Number(stamp)}],["publish_it_host_scheduler",{p_stamp:Number(stamp),p_reading:reading}]]);
  expect(mocks.collect).toHaveBeenCalledTimes(1);
 });
 it("does not collect on replay or claim failure",async()=>{
  mocks.rpc.mockImplementationOnce(()=>result(false));
  expect(await (await POST(request())).json()).toEqual({state:"duplicate_or_stale"});
  mocks.rpc.mockImplementationOnce(()=>result(null,{message:"fixture error"}));
  expect((await POST(request())).status).toBe(503);
  expect(mocks.collect).not.toHaveBeenCalled();
 });
 it("does not report publication success when database rejects publication",async()=>{
  mocks.rpc.mockImplementationOnce(()=>result(true)).mockImplementationOnce(()=>result(false));
  expect((await POST(request())).status).toBe(503);
 });
});