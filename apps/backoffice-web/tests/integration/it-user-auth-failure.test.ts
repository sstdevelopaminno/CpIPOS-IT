import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireItSupport: vi.fn(),
  appendAuditLog: vi.fn(),
  getUserById: vi.fn(),
  updateUserById: vi.fn(),
  update: vi.fn(),
}));

vi.mock("@/lib/it-admin-guard", () => ({
  requireItSupport: mocks.requireItSupport,
  ItAdminGuardError: class extends Error {},
  guardItAdminError: () => new Response(null, { status: 500 }),
}));
vi.mock("@/lib/audit-log", () => ({ appendAuditLog: mocks.appendAuditLog }));

import { PATCH } from "@/app/api/it-admin/v1/it-users/route";

const current = { id: "fixture-user", email: "fixture@example.invalid", full_name: "Fixture User", avatar_url: null, platform_role: "it_admin", is_active: true, created_at: null, updated_at: null };
const updated = { ...current, full_name: "Updated Fixture" };
function query() {
  const chain = {
    select: vi.fn(),
    eq: vi.fn(),
    in: vi.fn(),
    is: vi.fn(),
    maybeSingle: vi.fn().mockResolvedValue({ data: current, error: null }),
    single: vi.fn().mockResolvedValue({ data: updated, error: null }),
    update: mocks.update,
  };
  chain.select.mockReturnValue(chain);
  chain.eq.mockReturnValue(chain);
  chain.in.mockReturnValue(chain);
  chain.is.mockReturnValue(chain);
  mocks.update.mockReturnValue(chain);
  return chain;
}
function request() {
  return new Request("http://localhost/api/it-admin/v1/it-users", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ user_id: current.id, full_name: updated.full_name }),
  });
}
describe("IT user Auth failure injection (mocked dependencies only)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    const chain = query();
    mocks.requireItSupport.mockResolvedValue({
      auth: { userId: "fixture-actor", platformRole: "it_support" },
      requestMeta: {},
      supabase: { from: vi.fn().mockReturnValue(chain), auth: { admin: { getUserById: mocks.getUserById, updateUserById: mocks.updateUserById } } },
    });
    mocks.getUserById.mockResolvedValue({ error: null, data: { user: { app_metadata: {}, user_metadata: {} } } });
    mocks.updateUserById.mockResolvedValue({ error: null });
    mocks.appendAuditLog.mockResolvedValue(undefined);
  });
  it.each(["provider rejection", "ambiguous transport failure"])("returns explicit reconciliation for %s without replay", async (mode) => {
    if (mode === "provider rejection") mocks.updateUserById.mockResolvedValue({ error: { message: "fixture failure" } });
    else mocks.updateUserById.mockRejectedValue(new Error("fixture transport failure"));
    const response = await PATCH(request());
    expect(response.status).toBe(409);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect((await response.json()).error.code).toBe("it_user_auth_reconciliation_required");
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(mocks.updateUserById).toHaveBeenCalledTimes(1);
    expect(mocks.appendAuditLog).toHaveBeenCalledTimes(1);
    expect(mocks.appendAuditLog).toHaveBeenCalledWith(expect.objectContaining({
      action: "it_system_user_auth_reconciliation_required",
      afterData: expect.objectContaining({ auth_sync_confirmed: false, password_change_requested: false }),
    }));
  });
  it("reports success only on confirmed Auth update", async () => {
    const response = await PATCH(request());
    expect(response.status).toBe(200);
    expect(mocks.appendAuditLog).toHaveBeenCalledWith(expect.objectContaining({ action: "it_system_user_updated" }));
    expect(mocks.updateUserById).toHaveBeenCalledWith(current.id, expect.not.objectContaining({ password: expect.anything() }));
  });
});
