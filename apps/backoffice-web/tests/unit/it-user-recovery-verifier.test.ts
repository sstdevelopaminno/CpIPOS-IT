import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase-admin", () => ({getPrimarySupabaseServiceClient:vi.fn()}));
import { verifyCandidateFromSources } from "@/lib/services/it-admin/it-user-recovery-verifier";
const expected={userId:"fixture",role:"it_support" as const,email:"fixture@example.invalid",fullName:"Fixture",active:true,archived:false,credentialChangeRequested:false};
function ports(){
 return {
  readProfile:vi.fn(async(_id:string)=>({id:expected.userId,email:expected.email,platform_role:expected.role,full_name:expected.fullName,is_active:true,archived_at:null})),
  readAuth:vi.fn(async(_id:string)=>({id:expected.userId,email:expected.email,app_metadata:{platform_role:expected.role},user_metadata:{full_name:expected.fullName},banned_until:null})),
  now:vi.fn(()=>1000)
 };
}
describe("primary readback verifier candidate",()=>{
 it("reads both sources by bound identity",async()=>{
  const p=ports();expect(await verifyCandidateFromSources(p,expected)).toBe("verified_metadata");
  expect(p.readProfile).toHaveBeenCalledWith(expected.userId);expect(p.readAuth).toHaveBeenCalledWith(expected.userId);
 });
 it("fails closed on provider error",async()=>{
  const p=ports();p.readAuth.mockRejectedValueOnce(new Error("unavailable"));
  expect(await verifyCandidateFromSources(p,expected)).toBe("manual_review");
 });
 it("rejects stale or reversed read window",async()=>{
  for(const end of [61_000,999,NaN]){const p=ports();p.now.mockReturnValueOnce(1000).mockReturnValueOnce(end);expect(await verifyCandidateFromSources(p,expected)).toBe("manual_review");}
 });
 it("does not attempt credential proof",async()=>{
  const p=ports();expect(await verifyCandidateFromSources(p,{...expected,credentialChangeRequested:true})).toBe("manual_review");expect(p.readAuth).not.toHaveBeenCalled();
 });
});
