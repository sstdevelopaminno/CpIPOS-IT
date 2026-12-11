import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { executeRecoveryCandidate } from "@/lib/services/it-admin/it-user-recovery-orchestrator";
const expected = {userId:"synthetic",role:"it_support" as const,email:"test@example.invalid",fullName:"Test User",active:true,archived:false,credentialChangeRequested:false};
function fixture() {
 return {
  reserve:vi.fn(async()=> "intent"),
  mutate:vi.fn(async()=>{}),
  readProfile:vi.fn(async()=>({id:expected.userId,email:expected.email,platform_role:expected.role,full_name:expected.fullName,is_active:true,archived_at:null})),
  readAuth:vi.fn(async()=>({id:expected.userId,email:expected.email,app_metadata:{platform_role:expected.role},user_metadata:{full_name:expected.fullName},banned_until:null})),
  markManual:vi.fn(async(_intentId:string)=>{}),
  now:()=>Date.parse("2026-12-11T00:00:00Z")
 };
}
describe("durable recovery orchestration candidate",()=>{
 it("does not mutate when reservation fails",async()=>{
  const p=fixture();p.reserve.mockRejectedValueOnce(new Error("unconfirmed"));
  await expect(executeRecoveryCandidate(p,expected)).rejects.toThrow("unconfirmed");
  expect(p.mutate).not.toHaveBeenCalled();
 });
 it("does not replay ambiguous mutations",async()=>{
  const p=fixture();p.mutate.mockRejectedValueOnce(new Error("transport failed"));
  expect(await executeRecoveryCandidate(p,expected)).toEqual({state:"manual_review",intentId:"intent"});
  expect(p.mutate).toHaveBeenCalledTimes(1);expect(p.markManual).toHaveBeenCalledWith("intent");
 });
 it("requires manual review after credential changes even if metadata matches",async()=>{
  const p=fixture();expect((await executeRecoveryCandidate(p,{...expected,credentialChangeRequested:true})).state).toBe("manual_review");
 });
 it("retains pending intent after successful metadata comparison",async()=>{
  const p=fixture();expect((await executeRecoveryCandidate(p,expected)).state).toBe("metadata_verified_pending_closure");
  expect(p.markManual).not.toHaveBeenCalled();
  expect(p.reserve.mock.invocationCallOrder[0]).toBeLessThan(p.mutate.mock.invocationCallOrder[0]);
 });
 it("fails closed if readback and manual-state persistence both fail",async()=>{
  const p=fixture();p.readAuth.mockRejectedValueOnce(new Error("readback failed"));p.markManual.mockRejectedValueOnce(new Error("registry failed"));
  expect((await executeRecoveryCandidate(p,expected)).state).toBe("registry_confirmation_required");
  expect(p.mutate).toHaveBeenCalledTimes(1);
 });
});
