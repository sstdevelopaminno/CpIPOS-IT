import { beforeEach, describe, expect, it, vi } from "vitest";

const TENANT = "8a000000-0000-4000-8000-000000000002";
const OWNER = "8a000000-0000-4000-8000-000000000001";
const OTHER = "8a000000-0000-4000-8000-000000000003";
const IT = "8a000000-0000-4000-8000-000000000004";
const fixture = vi.hoisted(() => ({
  requireAdmin: vi.fn(), appendAudit: vi.fn(), rate: vi.fn(),
  authGet: vi.fn(), authUpdate: vi.fn(), mutations: [] as { table: string; keys: string[] }[]
}));
vi.mock("@/lib/it-admin-guard", () => {
  class ItAdminGuardError extends Error {
    constructor(public code: string, message: string, public status = 403) { super(message); }
  }
  return {
    ItAdminGuardError,
    requireItAdmin: fixture.requireAdmin,
    parseTenantParam: (value: string) => value,
    assertItSupportAction: vi.fn(),
    guardItAdminError: (error: ItAdminGuardError) => Response.json({ error: { code: error.code, message: error.message }, data: null }, { status: error.status || 500 }),
  };
});
vi.mock("@/lib/audit-log", () => ({ appendAuditLog: fixture.appendAudit }));
vi.mock("@/lib/server/rate-limit", () => ({ enforceRateLimit: fixture.rate }));

import { PATCH, POST } from "@/app/api/it-admin/v1/tenants/[tenantId]/primary-owner/route";
import { PATCH as PATCH_PLATFORM_USER } from "@/app/api/it-admin/v1/platform-users/route";

type Row = Record<string, unknown>;
let tables: Record<string, Row[]>;
let noPinWrite = false;

function from(table: string) {
  const rows = tables[table] ?? [];
  let patch: Row | null = null;
  const filters: Array<(row: Row) => boolean> = [];
  let head = false;
  const evaluate = () => {
    const matched = rows.filter(row => filters.every(fn => fn(row)));
    if (patch) {
      fixture.mutations.push({ table, keys: Object.keys(patch) });
      if (noPinWrite) return { data: null, error: null, count: 0 };
      for (const row of matched) Object.assign(row, patch);
    }
    return { data: head ? null : matched, error: null, count: matched.length };
  };
  const chain = {
    select(_cols: string, options?: { head?: boolean }) { head = options?.head === true; return chain; },
    eq(key: string, value: unknown) { filters.push(row => row[key] === value); return chain; },
    neq(key: string, value: unknown) { filters.push(row => row[key] !== value); return chain; },
    is(key: string, value: unknown) { filters.push(row => row[key] === value); return chain; },
    in(key: string, values: unknown[]) { filters.push(row => values.includes(row[key])); return chain; },
    order() { return chain; }, limit() { return chain; },
    update(value: Row) { patch = value; return chain; },
    returns() { return Promise.resolve(evaluate()); },
    maybeSingle() { const result = evaluate(); return Promise.resolve({ ...result, data: result.data?.[0] ?? null }); },
    single() { const result = evaluate(); return Promise.resolve({ ...result, data: result.data?.[0] ?? null }); },
    then(resolve: (value: ReturnType<typeof evaluate>) => unknown) { return Promise.resolve(evaluate()).then(resolve); }
  };
  return chain;
}
function authUser() { return { id: OWNER, email: "fixture@example.invalid", app_metadata: { platform_role: "tenant_user" } }; }
function request(kind: "pin" | "login_password", secret: string, expected = OWNER) {
  return new Request("https://example.invalid/api/test", { method: "PATCH", headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind, expected_owner_id: expected, secret, confirm_secret: secret }) });
}
const params = () => ({ params: Promise.resolve({ tenantId: TENANT }) });

beforeEach(() => {
  vi.clearAllMocks();
  noPinWrite = false;
  fixture.mutations.length = 0;
  const timestamp = "2026-12-01T00:00:00Z";
  tables = {
    tenants: [{ id: TENANT, primary_owner_user_id: OWNER, owner_name: "Fixture Owner", owner_phone: "" }],
    user_branch_roles: [{ id: "role", tenant_id: TENANT, user_id: OWNER, branch_id: "branch", role: "owner", is_default: true, created_at: timestamp }],
    users_profiles: [{ id: OWNER, email: "fixture@example.invalid", full_name: "Fixture Owner", platform_role: "tenant_user", is_active: true, archived_at: null, created_at: timestamp, updated_at: timestamp, pin_hash: null }],
    pos_user_profiles: [{ tenant_id: TENANT, user_id: OWNER, employee_code: "FIXTURE", permission_role: "owner" }]
  };
  fixture.requireAdmin.mockResolvedValue({ auth: { userId: IT, platformRole: "it_support" }, requestMeta: {}, supabase: { from, auth: { admin: { getUserById: fixture.authGet, updateUserById: fixture.authUpdate } } } });
  fixture.rate.mockResolvedValue({ ok: true });
  fixture.authGet.mockResolvedValue({ data: { user: authUser() }, error: null });
  fixture.authUpdate.mockResolvedValue({ data: { user: authUser() }, error: null });
});

describe("owner credential endpoint (in-memory only)", () => {
  it("updates Auth password only and never writes POS/role/profile", async () => {
    const res = await PATCH(request("login_password", "fixture-only-password"), params());
    expect(res.status).toBe(200);
    expect(fixture.authUpdate).toHaveBeenCalledExactlyOnceWith(OWNER, { password: "fixture-only-password" });
    expect(fixture.mutations).toEqual([]);
    const body = await res.json();
    expect(body.data).toMatchObject({ verified: true, owner_user_id: OWNER, credential_kind: "login_password" });
    expect(JSON.stringify(body)).not.toContain("fixture-only-password");
    expect(JSON.stringify(fixture.appendAudit.mock.calls)).not.toContain("fixture-only-password");
  });
  it("updates only PIN hash and timestamp and checks persisted value", async () => {
    const res = await PATCH(request("pin", "8642"), params());
    expect(res.status).toBe(200);
    expect(fixture.authUpdate).not.toHaveBeenCalled();
    expect(fixture.mutations).toEqual([{ table: "users_profiles", keys: ["pin_hash", "updated_at"] }]);
    expect(JSON.stringify(await res.json())).not.toContain(String(tables.users_profiles[0].pin_hash));
  });
  it("refuses wrong owner, shared owner, and zero-row writes", async () => {
    expect((await PATCH(request("login_password", "fixture-only-password", OTHER), params())).status).toBe(409);
    tables.user_branch_roles.push({ user_id: OWNER, tenant_id: OTHER, role: "staff" });
    expect((await PATCH(request("login_password", "fixture-only-password"), params())).status).toBe(409);
    tables.user_branch_roles.pop();
    noPinWrite = true;
    expect((await PATCH(request("pin", "8642"), params())).status).toBe(409);
    expect(fixture.authUpdate).not.toHaveBeenCalled();
    expect(fixture.appendAudit).not.toHaveBeenCalled();
  });
  it("fails closed when Auth rejects a password change; no success audit", async () => {
    fixture.authUpdate.mockResolvedValue({ data: { user: null }, error: { message: "synthetic failure" } });
    const res = await PATCH(request("login_password", "fixture-only-password"), params());
    expect(res.status).toBe(409);
    expect(fixture.mutations).toEqual([]);
    expect(fixture.appendAudit).not.toHaveBeenCalled();
  });
  it("does not allow credential changes via the old combined profile request", async () => {
    const old = new Request("https://example.invalid/api/test", { method: "POST", body: JSON.stringify({ owner_pin: "8642" }) });
    expect((await POST(old, params())).status).toBe(409);
    expect(fixture.mutations).toEqual([]);
  });
});

describe("platform-user password reset preserves single-store additional Owner access", () => {
  const additionalOwner = "8a000000-0000-4000-8000-000000000005";
  function credentialRequest(userId: string) {
    return new Request("https://example.invalid/platform-users", { method: "PATCH", body: JSON.stringify({
      action: "reset_login_password", user_id: userId, password: "fixture-only-password", confirm_password: "fixture-only-password"
    }) });
  }
  function addSecondaryOwner() {
    tables.users_profiles.push({ id: additionalOwner, email: "secondary@example.invalid", full_name: "Fixture Secondary Owner", platform_role: "tenant_user", is_active: true, archived_at: null });
    tables.user_branch_roles.push({ user_id: additionalOwner, tenant_id: TENANT, role: "owner" });
    const user = { id: additionalOwner, email: "secondary@example.invalid", app_metadata: { platform_role: "tenant_user" } };
    fixture.authGet.mockResolvedValue({ data: { user }, error: null });
    fixture.authUpdate.mockResolvedValue({ data: { user }, error: null });
  }
  it("allows credential-only reset for an additional Owner, not the canonical Owner", async () => {
    addSecondaryOwner();
    expect((await PATCH_PLATFORM_USER(credentialRequest(OWNER))).status).toBe(409);
    expect(fixture.authUpdate).not.toHaveBeenCalled();
    const response = await PATCH_PLATFORM_USER(credentialRequest(additionalOwner));
    expect(response.status).toBe(200);
    expect(fixture.authUpdate).toHaveBeenCalledExactlyOnceWith(additionalOwner, { password: "fixture-only-password" });
    expect(fixture.mutations).toEqual([]);
  });
  it("refuses a shared Owner or an undefined canonical reference", async () => {
    addSecondaryOwner();
    tables.user_branch_roles.push({ user_id: additionalOwner, tenant_id: OTHER, role: "owner" });
    expect((await PATCH_PLATFORM_USER(credentialRequest(additionalOwner))).status).toBe(409);
    tables.user_branch_roles.pop();
    tables.tenants[0].primary_owner_user_id = null;
    expect((await PATCH_PLATFORM_USER(credentialRequest(additionalOwner))).status).toBe(409);
    expect(fixture.authUpdate).not.toHaveBeenCalled();
  });
});
