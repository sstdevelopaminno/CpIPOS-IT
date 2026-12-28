import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isScopedCustomCyclelessNotice } from "@/lib/services/it-admin/scoped-custom-billing";
import { submitLinePackagePaymentSlip } from "@/lib/payments/line-payment-slip-service";

const m = vi.hoisted(() => ({
  snapshot: vi.fn(), database: vi.fn(), scan: vi.fn(), push: vi.fn(),
  upload: vi.fn(), remove: vi.fn(), update: vi.fn(), insert: vi.fn(), rpc: vi.fn(),
  open: vi.fn(), saved: vi.fn(), from: vi.fn(),
}));
vi.mock("@/lib/payments/line-payment-service", () => ({ getLinePackagePaymentSnapshot: m.snapshot }));
vi.mock("@/lib/supabase-admin", () => ({ getPrimarySupabaseServiceClient: m.database }));
vi.mock("@/lib/payments/subscription-slip-ai", () => ({ scanSubscriptionSlipFromPrimary: m.scan }));
vi.mock("@/lib/support-chat/support-push", () => ({ dispatchSupportPush: m.push }));

const a = "11111111-1111-4111-8111-111111111111";
const b = "22222222-2222-4222-8222-222222222222";
const outside = "33333333-3333-4333-8333-333333333333";
const rid = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const pid = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const metadata = {
  kind: "payment_notice", source: "it_custom_agreement", billing_interval: "monthly",
  expected_amount: 5123, custom_terms_version: 8,
  custom_terms_snapshot: { terms_version: 8, proposed_billing_interval: "monthly", monthly_price: 5123 },
};
function notice(overrides: Record<string, unknown> = {}) {
  return { id: rid, status: "pending", requested_package_id: pid, amount_reported: null,
    evidence_url: null, metadata, ...overrides };
}
function snapshot(overrides: Record<string, unknown> = {}) {
  return {
    package: { id: pid, code: "custom", name: "Fixture CUSTOM", billing_interval: "monthly" },
    due: { status: "pending", kind: "trial", support_required: false, billing_cycle_id: null,
      self_service_payment_allowed: false, currency: "THB", outstanding_amount: 5123,
      source: "derived_entitlement", due_date: "2027-01-01", period_start: "2027-01-01", period_end: "2027-02-01" },
    open_request: { id: rid, can_attach_evidence: true },
    payment_account: { account_name: "Synthetic", account_number: "", promptpay_id: "" },
    ...overrides,
  };
}
function chain(end: ReturnType<typeof vi.fn>) {
  const q = { select: vi.fn(), eq: vi.fn(), in: vi.fn(), limit: vi.fn(),
    is: vi.fn(), contains: vi.fn(), maybeSingle: end };
  for (const f of [q.select,q.eq,q.in,q.limit,q.is,q.contains]) f.mockReturnValue(q);
  return q;
}
function submit(tenantId: string) {
  return submitLinePackagePaymentSlip({
    session: { tenantId, storeCode: "synthetic", storeName: "Synthetic", bindingId: "fixture" } as Parameters<typeof submitLinePackagePaymentSlip>[0]["session"],
    slip: new File([new Uint8Array([137,80,78,71,13,10,26,10])], "fixture.png", { type: "image/png" }),
  });
}

describe("cycleless approved two-tenant CUSTOM payment", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("IT_CUSTOM_BILLING_SCOPE_TENANTS", a + "," + b);
    m.snapshot.mockResolvedValue(snapshot());
    m.open.mockResolvedValue({ data: notice(), error: null });
    m.saved.mockResolvedValue({ data: { id: rid, status: "pending", submitted_at: "fixture" }, error: null });
    m.update.mockReturnValue(chain(m.saved));
    m.insert.mockReturnValue(chain(m.saved));
    m.from.mockReturnValue({ ...chain(m.open), update: m.update, insert: m.insert });
    m.upload.mockResolvedValue({ error: null });
    m.remove.mockResolvedValue({ error: null });
    m.database.mockReturnValue({ from: m.from, rpc: m.rpc, storage: { from: () => ({ upload: m.upload, remove: m.remove }) } });
    m.scan.mockResolvedValue({
      status: "needs_review", model: "mock", parsed: { amount: 5123 },
      checks: { passed: false, amount_match: true, payee_match: false, issues: [] }, error_message: null,
    });
    m.push.mockResolvedValue(null);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("permits only a valid prepared quote snapshot with no conflicting cycle", () => {
    const base = { tenantId: a, packageCode: "custom", dueKind: "trial", prepared: true, metadata };
    expect(isScopedCustomCyclelessNotice(base)).toBe(true);
    expect(isScopedCustomCyclelessNotice({ ...base, dueKind: "subscription" })).toBe(true);
    for (const invalid of [
      { tenantId: outside }, { packageCode: "standard" }, { prepared: false }, { dueKind: "internal_demo" },
      { metadata: { ...metadata, kind: "custom_quote_request" } },
      { metadata: { ...metadata, source: "line_payment_center" } },
      { metadata: { ...metadata, billing_cycle_id: rid } },
      { metadata: { ...metadata, expected_amount: 1 } },
      { metadata: { ...metadata, custom_terms_version: 9 } },
      { metadata: { ...metadata, custom_terms_snapshot: null } },
    ]) expect(isScopedCustomCyclelessNotice({ ...base, ...invalid })).toBe(false);
  });
  it("passes actual submit handler, updates the same approved request, and never settles funds", async () => {
    const result = await submit(a);
    expect(result.request.id).toBe(rid);
    expect(result.request.status).toBe("pending");
    expect(m.upload).toHaveBeenCalledTimes(1);
    expect(m.update).toHaveBeenCalledWith(expect.objectContaining({
      evidence_url: a + "/" + rid + "/slip.png",
      metadata: expect.objectContaining({ source: "it_custom_agreement", expected_amount: 5123,
        custom_terms_snapshot: metadata.custom_terms_snapshot, billing_cycle_id: null }),
    }));
    expect(m.insert).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled(); // no bank settlement or provisional grant for this mock scan
  });
  it("keeps an automatically matched cycleless slip for IT confirmation, without provisional access", async () => {
    m.scan.mockResolvedValue({ status: "verified", model: "fixture-vision", parsed: { amount: 5123 },
      checks: { passed: true, amount_match: true, payee_match: true, issues: [] }, error_message: null });
    const result = await submit(a);
    expect(result.request.status).toBe("pending");
    expect(result.request.provisional_access).toBe(false);
    expect(m.update).toHaveBeenCalledWith({
      auto_check_status: "needs_review",
      auto_check_reason: "scoped_custom_cycleless_verified_awaits_it_review",
    });
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.push).toHaveBeenCalledTimes(1);
  });
  it("permits a scoped manual renewal without Auto-created cycle, preserving the request", async () => {
    m.snapshot.mockResolvedValue(snapshot({ due: { ...snapshot().due, kind: "subscription" } }));
    const result = await submit(b);
    expect(result.request.id).toBe(rid);
    expect(m.upload).toHaveBeenCalledTimes(1);
    expect(m.insert).not.toHaveBeenCalled();
  });
  it("continues to reject missing cycles for other tenants and normal packages before upload", async () => {
    await expect(submit(outside)).rejects.toMatchObject({ code: "billing_cycle_missing" });
    m.snapshot.mockResolvedValue(snapshot({ package: { ...snapshot().package, code: "standard" } }));
    await expect(submit(a)).rejects.toMatchObject({ code: "billing_cycle_missing" });
    expect(m.upload).not.toHaveBeenCalled();
    expect(m.update).not.toHaveBeenCalled();
  });
  it("blocks new, stale, already uploaded and unsnapshotted requests", async () => {
    for (const invalid of [
      null, notice({ status: "under_review" }), notice({ evidence_url: "already-present" }),
      notice({ id: outside }), notice({ requested_package_id: outside }),
      notice({ metadata: { ...metadata, expected_amount: 1 } }),
      notice({ metadata: { ...metadata, custom_terms_snapshot: null } }),
      notice({ metadata: { ...metadata, custom_terms_version: 9 } }),
      notice({ metadata: { ...metadata, billing_cycle_id: outside } }),
    ]) {
      m.open.mockResolvedValue({ data: invalid, error: null });
      await expect(submit(a)).rejects.toMatchObject({ code: "billing_cycle_missing" });
    }
    expect(m.upload).not.toHaveBeenCalled();
    expect(m.update).not.toHaveBeenCalled();
    expect(m.insert).not.toHaveBeenCalled();
  });
  it("preserves ordinary first-time self-service when a standard canonical cycle exists", async () => {
    const cycle = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    m.snapshot.mockResolvedValue(snapshot({
      package: { ...snapshot().package, code: "standard" },
      due: { ...snapshot().due, billing_cycle_id: cycle, self_service_payment_allowed: true },
      open_request: null,
    }));
    m.open.mockResolvedValue({ data: null, error: null });
    await submit(a);
    expect(m.insert).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({ source: "line_payment_center", billing_cycle_id: cycle }),
    }));
    expect(m.update).not.toHaveBeenCalled();
  });
  it("preserves ordinary canonical recurring CUSTOM path", async () => {
    const cycle = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    m.snapshot.mockResolvedValue(snapshot({ due: { ...snapshot().due, kind: "subscription", billing_cycle_id: cycle } }));
    m.open.mockResolvedValue({ data: notice({ metadata: { ...metadata, billing_cycle_id: cycle } }), error: null });
    const result = await submit(a);
    expect(result.request.id).toBe(rid);
    expect(m.update).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({ billing_cycle_id: cycle, source: "it_custom_agreement" }),
    }));
  });
});
