// Server-side incident allowlist. Never expose the configured tenant IDs to clients.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isScopedCustomBilling(tenantId: string, configured = process.env.IT_CUSTOM_BILLING_SCOPE_TENANTS ?? "") {
  const ids = configured.split(",").map(value => value.trim().toLowerCase());
  return ids.length === 2 && new Set(ids).size === 2 && ids.every(value => UUID.test(value)) && ids.includes(tenantId.toLowerCase());
}
export type ScopedCustomTerms = {
  package_id: string; status: string; version: number;
  proposed_billing_interval: string | null;
  monthly_price: number | string | null; yearly_price: number | string | null;
  monthly_discount_percent: number | string | null; yearly_discount_percent: number | string | null;
};
export function scopedCustomPrices(terms: ScopedCustomTerms | null) {
  if (!terms || !["approved", "active"].includes(terms.status) ||
      !Number.isSafeInteger(terms.version) || terms.version < 1) return null;
  const price = (base: unknown, discount: unknown) => {
    const amount = Number(base ?? 0), percent = Number(discount ?? 0);
    if (!Number.isFinite(amount) || amount < 0 || !Number.isFinite(percent) || percent < 0 || percent > 100) return 0;
    return Number((amount * (1 - percent / 100)).toFixed(2));
  };
  return { package_id: terms.package_id, version: terms.version,
    monthly_price: terms.proposed_billing_interval === "yearly" ? 0 : price(terms.monthly_price, terms.monthly_discount_percent),
    yearly_price: terms.proposed_billing_interval === "monthly" ? 0 : price(terms.yearly_price, terms.yearly_discount_percent) };
}
export function matchesScopedVersion(expected: unknown, current: number | null) {
  return current === null ? expected === null : typeof expected === "number" &&
    Number.isSafeInteger(expected) && expected > 0 && expected === current;
}
