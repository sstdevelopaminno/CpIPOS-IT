import type { getPrimarySupabaseServiceClient } from "@/lib/supabase-admin";

type CurrencyDb = Pick<ReturnType<typeof getPrimarySupabaseServiceClient>, "from">;
type CurrencyRow = { currency_code: unknown; currency: unknown };

export async function loadDailySalesEmailCurrency(
  db: CurrencyDb,
  tenantId: string,
  businessDate: string,
  completedCount: number,
  scopedTenantId = process.env.CPIPOS_DAILY_SALES_CURRENCY_TENANT_ID?.trim()
): Promise<string | null | undefined> {
  // Undefined preserves the existing template for every other tenant.
  if (!scopedTenantId || tenantId !== scopedTenantId) return undefined;
  if (!Number.isInteger(completedCount) || completedCount < 1 || completedCount > 999) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(businessDate)) return null;
  const from = Date.parse(businessDate + "T00:00:00+07:00");
  if (!Number.isFinite(from)) return null;

  try {
    const { data, error } = await db.from("orders")
      .select("currency_code:metadata->>currency_code,currency:metadata->>currency")
      .eq("tenant_id", tenantId)
      .eq("status", "completed")
      .gte("created_at", new Date(from).toISOString())
      .lt("created_at", new Date(from + 86_400_000).toISOString())
      .limit(completedCount + 1);
    if (error || !data || data.length !== completedCount) return null;

    const currencies = new Set<string>();
    for (const row of data as CurrencyRow[]) {
      const primary = typeof row.currency_code === "string" ? row.currency_code.trim().toUpperCase() : "";
      const legacy = typeof row.currency === "string" ? row.currency.trim().toUpperCase() : "";
      const code = primary || legacy;
      if (!/^[A-Z]{3}$/.test(code) || (primary && legacy && primary !== legacy)) return null;
      currencies.add(code);
      if (currencies.size > 1) return null;
    }
    return currencies.values().next().value ?? null;
  } catch {
    // A failed lookup must not block other tenants' scheduled mail.
    return null;
  }
}
