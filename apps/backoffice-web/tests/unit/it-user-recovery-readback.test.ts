import { describe, expect, it } from "vitest";
import { verifyRecoveryReadback, type RecoveryAuth, type RecoveryProfile } from "@/lib/services/it-admin/it-user-recovery-readback";
const now = Date.parse("2026-12-11T00:00:00Z");
const expected = { userId:"fixture", role:"it_support" as const, email:"fixture@example.invalid", fullName:"Fixture User", active:true, archived:false, credentialChangeRequested:false };
const profile: RecoveryProfile = {id:expected.userId,email:expected.email,platform_role:expected.role,full_name:expected.fullName,is_active:true,archived_at:null};
const auth: RecoveryAuth = {id:expected.userId,email:expected.email,app_metadata:{platform_role:expected.role},user_metadata:{full_name:expected.fullName},banned_until:null};
describe("recovery authoritative snapshot comparison candidate",()=>{
  it("verifies matching noncredential metadata",()=>expect(verifyRecoveryReadback(profile,auth,expected,now)).toBe("verified_metadata"));
  it("does not infer a password or PIN change from matching metadata",()=>expect(verifyRecoveryReadback(profile,auth,{...expected,credentialChangeRequested:true},now)).toBe("manual_review"));
  it("rejects missing snapshots, mismatched identity, role and active status",()=>{
    expect(verifyRecoveryReadback(null,auth,expected,now)).toBe("manual_review");
    expect(verifyRecoveryReadback(profile,{...auth,id:"other"},expected,now)).toBe("manual_review");
    expect(verifyRecoveryReadback(profile,{...auth,app_metadata:{platform_role:"it_admin"}},expected,now)).toBe("manual_review");
    expect(verifyRecoveryReadback({...profile,is_active:false},auth,expected,now)).toBe("manual_review");
  });
  it("requires inactive archive and a valid future Auth ban",()=>{
    const e={...expected,active:false,archived:true};
    const p={...profile,is_active:false,archived_at:"2026-12-11T00:00:00Z"};
    expect(verifyRecoveryReadback(p,{...auth,banned_until:"2030-01-01T00:00:00Z"},e,now)).toBe("verified_metadata");
    for(const banned_until of [null,"invalid","2020-01-01T00:00:00Z"]) expect(verifyRecoveryReadback(p,{...auth,banned_until},e,now)).toBe("manual_review");
  });
});
