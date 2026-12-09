import { afterEach,beforeEach,describe,expect,it,vi } from "vitest";
const mocks=vi.hoisted(()=>({guard:vi.fn(),rpc:vi.fn(),cache:vi.fn(),collect:vi.fn()}));
vi.mock("@/lib/it-admin-guard",()=>{
 class ItAdminGuardError extends Error {
  constructor(public code:string,message:string,public status:number){super(message);}
 }
 return {ItAdminGuardError,requireItSupport:mocks.guard,guardItAdminError:(error:unknown)=>Response.json({error:"fixture"},{status:error instanceof ItAdminGuardError?error.status:403})};
});
vi.mock("@/lib/route-runtime-cache",()=>({readThroughRuntimeCache:mocks.cache}));
vi.mock("@/lib/server-monitor-management-service",()=>({collectManagementReading:mocks.collect}));
import {GET as management} from "../../src/app/api/it-admin/v1/server-monitor/management/route";
import {GET as alerts} from "../../src/app/api/it-admin/v1/server-monitor/alerts/route";
beforeEach(()=>{
 vi.resetAllMocks();
 vi.stubEnv("CPI_MONITOR_SCHEDULER_ENABLED","true");
 vi.stubEnv("CPI_MONITOR_MANAGEMENT_READ_TOKEN","sbp_fc_fixture_only");
 mocks.guard.mockResolvedValue({profile:{archived_at:null},supabase:{rpc:mocks.rpc}});
});
afterEach(()=>vi.unstubAllEnvs());
describe("limited activation release",()=>{
 it("blocks advanced reads before cache, collection or database access unless explicitly enabled",async()=>{
  for(const value of [undefined,"false","TRUE","1"]){
   vi.stubEnv("CPI_MONITOR_ADVANCED_ENABLED",value);
   for(const endpoint of [management,alerts]){
    const response=await endpoint();
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
   }
  }
  expect(mocks.guard).toHaveBeenCalledTimes(8);
  expect(mocks.cache).not.toHaveBeenCalled();
  expect(mocks.collect).not.toHaveBeenCalled();
  expect(mocks.rpc).not.toHaveBeenCalled();
 });
 it("still denies unauthorized access before advanced feature handling",async()=>{
  vi.stubEnv("CPI_MONITOR_ADVANCED_ENABLED","true");
  mocks.guard.mockRejectedValue(new Error("denied"));
  for(const endpoint of [management,alerts])expect((await endpoint()).status).toBe(403);
  expect(mocks.cache).not.toHaveBeenCalled();
  expect(mocks.rpc).not.toHaveBeenCalled();
 });
});
