import {afterEach,beforeEach,describe,it,expect,vi} from "vitest";
const mocks=vi.hoisted(()=>({guard:vi.fn(),token:vi.fn(),cache:vi.fn(),loader:vi.fn()}));
vi.mock("@/lib/it-admin-guard",()=>({
 requireItAdmin:mocks.guard,
 ItAdminGuardError:class extends Error{constructor(public code:string,message:string,public status:number){super(message);}},
 guardItAdminError:(error:{status?:number})=>new Response(null,{status:error.status??500})
}));
vi.mock("@/lib/supabase-server",()=>({getVerifiedSupabaseAccessToken:mocks.token}));
vi.mock("@/lib/route-runtime-cache",()=>({readThroughRuntimeCache:mocks.cache}));
vi.mock("@/lib/services/it-admin/dashboard-overview-service",()=>({loadDashboardOverview:mocks.loader}));
import {GET} from "@/app/api/it-admin/v1/dashboard/reachability/route";
describe("protected reachability route (mocked authorization boundary)",()=>{
 beforeEach(()=>{
  vi.resetAllMocks();vi.stubEnv("CPI_PROTECTED_HEALTH_EVIDENCE_ENABLED","true");
  mocks.guard.mockResolvedValue({auth:{userId:"fixture-user"}});
  mocks.token.mockResolvedValue("fixture-token");
  mocks.cache.mockImplementation(async({loader})=>({value:await loader()}));
  const source={enabled:true,ready:true,error_code:null,data:{checked_at:new Date().toISOString(),private:"fixture"}};
  mocks.loader.mockResolvedValue({databases:{business:source,operational:source},private:"fixture"});
 });
 afterEach(()=>vi.unstubAllEnvs());
 it.each([401,403])("rejects guard failure %s before loading",async(status)=>{
  mocks.guard.mockRejectedValue({status});
  const result=await GET();expect(result.status).toBe(status);expect(result.headers.get("cache-control")).toBe("no-store");
  expect(mocks.token).not.toHaveBeenCalled();expect(mocks.cache).not.toHaveBeenCalled();
 });
 it("is disabled by default",async()=>{
  vi.stubEnv("CPI_PROTECTED_HEALTH_EVIDENCE_ENABLED","");expect((await GET()).status).toBe(404);expect(mocks.cache).not.toHaveBeenCalled();
 });
 it("rejects missing verified token",async()=>{
  mocks.token.mockResolvedValue(null);expect((await GET()).status).toBe(401);expect(mocks.cache).not.toHaveBeenCalled();
 });
 it("uses the authenticated user's cache and returns only sanitized evidence",async()=>{
  const result=await GET();expect(result.status).toBe(200);expect(result.headers.get("cache-control")).toBe("no-store");
  expect(mocks.token).toHaveBeenCalledWith("fixture-user");
  expect(mocks.cache).toHaveBeenCalledWith(expect.objectContaining({key:"it-admin-dashboard:fixture-user",ttlMs:30000}));
  expect(mocks.loader).toHaveBeenCalledWith("fixture-token");
  const body=await result.json();expect(body.data.state).toBe("reachable");expect(JSON.stringify(body)).not.toContain("fixture");
 });
});
