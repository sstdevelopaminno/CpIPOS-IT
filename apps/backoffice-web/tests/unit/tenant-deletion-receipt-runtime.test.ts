import { beforeEach, describe, expect, it, vi } from "vitest";
import { JsonRequestError } from "@/lib/server/limited-json";
const mocks = vi.hoisted(() => ({ guard: vi.fn(), verify: vi.fn(), limit: vi.fn() }));
vi.mock("@/lib/it-admin-guard", () => ({
  requireItSupport: mocks.guard,
  parseTenantParam: (value: string) => value,
  guardItAdminError: (error: unknown) => Response.json({ error: "fixture" }, {
    status: error instanceof JsonRequestError ? error.status : 403
  })
}));
vi.mock("@/lib/server/rate-limit", () => ({ enforceRateLimit: mocks.limit }));
vi.mock("@/lib/services/it-admin/tenant-deletion-receipt-service", () => ({ verifyCompletedDeletion: mocks.verify }));
import { GET, POST } from "../../src/app/api/it-admin/v1/tenants/[tenantId]/deletion-receipt/route";

const admin = { auth: { userId: "fixture-user" } };
const context = { params: Promise.resolve({ tenantId: "fixture-tenant" }) };
const endpoint = "https://fixture.invalid/api/it-admin/v1/tenants/fixture-tenant/deletion-receipt";
function req(body: string, contentType = "application/json", query = "") {
  return new Request(endpoint + query, { method: "POST", headers: { "content-type": contentType }, body });
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.guard.mockResolvedValue(admin);
  mocks.limit.mockResolvedValue({ ok: true });
  mocks.verify.mockResolvedValue(null);
});
describe("deletion receipt privacy runtime", () => {
  it("rejects legacy GET without auth or receipt lookup and forbids caching", () => {
    const response = GET();
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.guard).not.toHaveBeenCalled();
    expect(mocks.verify).not.toHaveBeenCalled();
  });
  it("denies unauthorized requests before rate limiting or lookup", async () => {
    mocks.guard.mockRejectedValueOnce(new Error("denied"));
    const response = await POST(req('{"store_code":"test-code"}'), context);
    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.limit).not.toHaveBeenCalled();
    expect(mocks.verify).not.toHaveBeenCalled();
  });
  it("rate limits per actor, including backend failure, before receipt lookup", async () => {
    mocks.limit.mockResolvedValueOnce({ ok: false, retryAfterSeconds: 15 });
    const response = await POST(req('{"store_code":"test-code"}'), context);
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("15");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.limit).toHaveBeenCalledWith({ namespace: "it_admin_tenant_deletion_receipt", key: "fixture-user", max: 20, windowMs: 60000, failClosedOnBackendError: true });
    expect(mocks.verify).not.toHaveBeenCalled();
  });
  it("rejects wrong media type, malformed, oversized or invalid bodies without lookup", async () => {
    expect((await POST(req("{}", "text/plain"), context)).status).toBe(415);
    expect((await POST(req("{"), context)).status).toBe(400);
    expect((await POST(req(JSON.stringify({ store_code: "a".repeat(2000) })), context)).status).toBe(413);
    for (const input of [null, [], {}, { store_code: 1234 }, { store_code: "x" }, { store_code: "a b c" }]) {
      expect((await POST(req(JSON.stringify(input)), context)).status).toBe(422);
    }
    expect(mocks.verify).not.toHaveBeenCalled();
  });
  it("uses only a bounded body code, never the query string, and returns verified evidence without caching", async () => {
    const receipt = { deleted: true, already_deleted: true, storage_cleanup_pending: false };
    mocks.verify.mockResolvedValueOnce(receipt);
    const response = await POST(req('{"store_code":" test-code "}', "application/json", "?store_code=ignored"), context);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ data: receipt, error: null });
    expect(mocks.verify).toHaveBeenCalledWith(admin, "fixture-tenant", "test-code");
    const absent = await POST(req('{"store_code":"other-code"}'), context);
    expect(await absent.json()).toEqual({ data: { deleted: false, already_deleted: false, storage_cleanup_pending: false }, error: null });
  });
});
