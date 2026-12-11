import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/it-admin-guard", () => ({ ItAdminGuardError: class extends Error {} }));
import { authorizeTenantAction } from "@/lib/tenant-control-policy";
import type { ItAdminContext } from "@/lib/it-admin-guard";

function ctx(role: string, current: string, active = true, archived: string | null = null) {
  return { auth: { platformRole: role }, profile: { platform_role: current, is_active: active, archived_at: archived } } as Pick<ItAdminContext, "auth" | "profile">;
}
describe("tenant control authorization", () => {
  it("permits supported non-delete operations for current IT admin", () => {
    expect(authorizeTenantAction(ctx("it_admin","it_admin"), "update_profile")).toBe("update_profile");
  });
  it("requires both authoritative and session support role for deletion", () => {
    expect(authorizeTenantAction(ctx("it_support","it_support"), "delete_store")).toBe("delete_store");
    for (const [role,current] of [["it_admin","it_admin"],["it_support","it_admin"],["it_admin","it_support"]]) {
      expect(() => authorizeTenantAction(ctx(role,current), "delete_store")).toThrow();
    }
  });
  it("denies invalid actions and inactive or archived identities", () => {
    for (const raw of [null, {}, ["delete_store"], "unknown"]) expect(() => authorizeTenantAction(ctx("it_support","it_support"), raw)).toThrow();
    expect(() => authorizeTenantAction(ctx("it_support","it_support",false), "update_profile")).toThrow();
    expect(() => authorizeTenantAction(ctx("it_support","it_support",true,"2026-01-01"), "update_profile")).toThrow();
  });
});
