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

/** The existing verified settlement can create the first or manually prepared
 * CUSTOM billing cycle. This is NOT a generic cycle exception: it only
 * accepts a locally verified prepared request for an explicitly scoped tenant,
 * with the exact approved quote snapshot. The caller must independently match
 * the canonical due-state request ID, package, currency, amount and status. */
export function isScopedCustomCyclelessNotice(input: {
  tenantId: string; packageCode: string | null; dueKind: string;
  prepared: boolean; metadata: Record<string, unknown> | null | undefined;
}, configured = process.env.IT_CUSTOM_BILLING_SCOPE_TENANTS ?? "") {
  const m = input.metadata;
  if (!input.prepared || !isScopedCustomBilling(input.tenantId, configured) ||
      input.packageCode !== "custom" || !["trial", "subscription"].includes(input.dueKind) ||
      !m || m.kind !== "payment_notice" || m.source !== "it_custom_agreement" ||
      (m.billing_cycle_id != null && m.billing_cycle_id !== "")) return false;
  const snapshot = m.custom_terms_snapshot;
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return false;
  const terms = snapshot as Record<string, unknown>;
  const interval = m.billing_interval;
  if ((interval !== "monthly" && interval !== "yearly") || terms.proposed_billing_interval !== interval) return false;
  const amount = Number(m.expected_amount);
  const approvedAmount = Number(interval === "monthly" ? terms.monthly_price : terms.yearly_price);
  const version = Number(terms.terms_version);
  return Number.isFinite(amount) && amount > 0 && amount <= 10_000_000 &&
    approvedAmount === amount && Number.isSafeInteger(version) && version > 0 &&
    Number(m.custom_terms_version) === version;
}
