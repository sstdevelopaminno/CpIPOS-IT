import { describe, expect, it, vi } from "vitest";
import { loadDailySalesEmailCurrency } from "../../src/lib/services/it-admin/daily-sales-email-currency";
import { buildDailySalesSummaryEmail } from "../../src/lib/services/it-admin/customer-email-service";
import { localizeCustomerSystemEmail } from "../../src/lib/services/it-admin/localized-customer-email";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/tenant-notification-language", () => ({}));

const day = "2026-12-17";
function fixture(data: Array<{currency_code: string | null; currency: string | null}>, error?: Error) {
  const q = { select: vi.fn(), eq: vi.fn(), gte: vi.fn(), lt: vi.fn(), limit: vi.fn() };
  for (const call of [q.select, q.eq, q.gte, q.lt]) call.mockReturnValue(q);
  q.limit.mockResolvedValue({ data, error });
  const from = vi.fn().mockReturnValue(q);
  return { q, from };
}

describe("scoped daily sales currency", () => {
  it("does not query any other tenant", async () => {
    const db = fixture([]);
    expect(await loadDailySalesEmailCurrency(db, "other", day, 2, "optical")).toBeUndefined();
    expect(db.from).not.toHaveBeenCalled();
  });

  it("uses the same scoped business window as the daily aggregate", async () => {
    const db = fixture([{currency_code: "LAK", currency: null}, {currency_code: null, currency: "LAK"}]);
    expect(await loadDailySalesEmailCurrency(db, "optical", day, 2, "optical")).toBe("LAK");
    expect(db.q.eq).toHaveBeenCalledWith("tenant_id", "optical");
    expect(db.q.eq).toHaveBeenCalledWith("status", "completed");
    expect(db.q.gte).toHaveBeenCalledWith("created_at", "2026-12-16T17:00:00.000Z");
    expect(db.q.lt).toHaveBeenCalledWith("created_at", "2026-12-17T17:00:00.000Z");
  });

  it("does not label missing, mixed, inconsistent or failed lookups", async () => {
    const lak = {currency_code: "LAK", currency: null};
    for (const data of [[lak], [lak, {currency_code: null, currency: null}], [lak, {currency_code: "THB", currency: null}], [lak, {currency_code: "LAK", currency: "THB"}]]) {
      expect(await loadDailySalesEmailCurrency(fixture(data), "optical", day, 2, "optical")).toBeNull();
    }
    expect(await loadDailySalesEmailCurrency(fixture([lak, lak], new Error()), "optical", day, 2, "optical")).toBeNull();
  });

  it("keeps the existing THB template, renders verified LAK, and hides unsafe totals in both formats", () => {
    const input = {storeName: "Fixture", businessDate: day, grossTotal: 5000, netTotal: 4000, completedCount: 2, cancelledCount: 0, cashTotal: 1000, bankTransferTotal: 3000, topProducts: [{rank: 1, name: "Test", quantity: 2, sales_amount: 4000}]};
    for (const key of ["textBody", "htmlBody"] as const) {
      expect(buildDailySalesSummaryEmail(input)[key]).toContain("฿");
      const lak = buildDailySalesSummaryEmail({...input, currency: "LAK"})[key];
      expect(lak.match(/LAK/g)).toHaveLength(5);
      expect(lak).not.toContain("฿");
      const unknown = buildDailySalesSummaryEmail({...input, currency: null})[key];
      expect(unknown).not.toMatch(/฿|4,000|LAK/);
      expect(unknown).toContain("ไม่แสดงยอดเงิน");
    }
    const lao = localizeCustomerSystemEmail(buildDailySalesSummaryEmail({...input, currency: null}), "daily_sales_summary", "lo", {email: "test@example.com", website: "https://example.com", company: "Fixture"});
    expect(lao.textBody).toContain("ບໍ່ສະແດງຍອດເງິນ");
    expect(lao.textBody).not.toContain("4,000");
  });
});
