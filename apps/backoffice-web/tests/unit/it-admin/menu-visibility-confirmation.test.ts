import { beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ requireAdmin: vi.fn(), audit: vi.fn(), write: vi.fn() }));
vi.mock("@/lib/it-admin-guard", () => ({
  requireItAdmin: fixture.requireAdmin, parseTenantParam: (v: string) => v,
  guardItAdminError: () => Response.json({ error: { code: "internal" } }, { status: 500 })
}));
vi.mock("@/lib/server/internal-it-test-store", () => ({ getItQaMode: async () => "simulate" }));
vi.mock("@/lib/server/rate-limit", () => ({ enforceRateLimit: async () => ({ ok: true }) }));
vi.mock("@/lib/audit-log", () => ({ appendAuditLog: fixture.audit }));
import { PUT } from "@/app/api/it-admin/v1/tenants/[tenantId]/menu-visibility/route";

const TENANT = "fixture-menu-tenant";
const VERSION = "2026-12-01T00:00:00Z";
type Policy = { tenant_id: string; menu_key: string; is_enabled: boolean; updated_at: string };
let policyRows: Policy[];
let persist: boolean;
let reads = 0;
function from(table: string) {
  const chain = {
    select() { return chain; }, eq() { return chain; }, order() { return chain; }, limit() { return chain; },
    maybeSingle() {
      return Promise.resolve({ data: table === "tenant_subscription_contracts"
        ? { id: "fixture-contract", updated_at: VERSION, status: "active", package_id: "fixture-package" }
        : { code: "standard" }, error: null });
    },
    returns() {
      reads += 1;
      return Promise.resolve({ data: policyRows.map(row => ({ ...row })), error: null });
    },
    upsert(changes: Policy[]) {
      fixture.write(changes);
      if (persist) {
        for (const next of changes) {
          policyRows = policyRows.filter(row => row.menu_key !== next.menu_key);
          policyRows.push({ ...next, updated_at: "2026-12-02T00:00:00Z" });
        }
      }
      return Promise.resolve({ error: null });
    }
  };
  return chain;
}
const params = () => ({ params: Promise.resolve({ tenantId: TENANT }) });
function request(version = VERSION) {
  return new Request("https://example.invalid/fixture", { method: "PUT", body: JSON.stringify({ visibility: { sales: false }, expected_updated_at: version }) });
}

beforeEach(() => {
  vi.clearAllMocks(); reads = 0; persist = true;
  policyRows = [{ tenant_id: TENANT, menu_key: "main.sales", is_enabled: true, updated_at: VERSION }];
  fixture.requireAdmin.mockResolvedValue({ auth: { userId: "fixture-it" }, requestMeta: {}, supabase: { from } });
});
describe("legacy IT menu visibility persistence", () => {
  it("returns authoritative visibility and database version after the write", async () => {
    const response = await PUT(request(), params());
    expect(response.status).toBe(200);
    expect((await response.json()).data).toMatchObject({ visibility: { sales: false, shift: true }, updated_at: "2026-12-02T00:00:00Z" });
    expect(reads).toBe(2);
    expect(fixture.audit).toHaveBeenCalledTimes(1);
  });
  it("rejects the nominally successful update when the stored value did not change", async () => {
    persist = false;
    const response = await PUT(request(), params());
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("menu_policy_readback_failed");
    expect(fixture.audit).not.toHaveBeenCalled();
  });
  it("does not attempt a write from an out-of-date version", async () => {
    expect((await PUT(request("stale"), params())).status).toBe(409);
    expect(fixture.write).not.toHaveBeenCalled();
  });
});
