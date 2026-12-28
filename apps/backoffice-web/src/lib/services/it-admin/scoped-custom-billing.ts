// Server-side incident allowlist. Never expose the configured tenant IDs to clients.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isScopedCustomBilling(tenantId: string, configured = process.env.IT_CUSTOM_BILLING_SCOPE_TENANTS ?? "") {
  const ids = configured.split(",").map(value => value.trim().toLowerCase());
  return ids.length === 2 && new Set(ids).size === 2 && ids.every(value => UUID.test(value)) && ids.includes(tenantId.toLowerCase());
}
export type ScopedCustomTerms = {
  package_id: string; status: string; version: number; approved_at: string | null;
  max_branches: number; max_devices: number; max_users: number;
  proposed_billing_interval: string | null;
  monthly_price: number | string | null; yearly_price: number | string | null;
  monthly_discount_percent: number | string | null; yearly_discount_percent: number | string | null;
};
export function scopedCustomPrices(terms: ScopedCustomTerms | null) {
  if (!terms || terms.status !== "approved" || !terms.approved_at ||
      !Number.isSafeInteger(terms.version) || terms.version < 1 ||
      !["monthly", "yearly"].includes(terms.proposed_billing_interval ?? "") ||
      ![terms.max_branches, terms.max_devices, terms.max_users].every(n => Number.isInteger(n) && n >= 1 && n <= 999999)) return null;
  // Match the existing verified-settlement contract; do not issue a notice
  // that uses a discount the unchanged settlement function cannot accept.
  const monthly = terms.proposed_billing_interval === "monthly";
  const rawAmount = Number(monthly ? terms.monthly_price : terms.yearly_price);
  const discount = monthly ? terms.monthly_discount_percent : terms.yearly_discount_percent;
  if (!Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount > 10_000_000 || discount == null || Number(discount) !== 0) return null;
  return { package_id: terms.package_id, version: terms.version,
    monthly_price: monthly ? rawAmount : 0, yearly_price: monthly ? 0 : rawAmount };
}
export function matchesScopedVersion(expected: unknown, current: number | null) {
  return current === null ? expected === null : typeof expected === "number" &&
    Number.isSafeInteger(expected) && expected > 0 && expected === current;
}
