export function discountedAmount(base: unknown, discount: unknown): number {
  const amount = Number(base ?? 0);
  const percent = Number(discount ?? 0);
  if (!Number.isFinite(amount) || amount < 0) return 0;
  const normalizedDiscount = Number.isFinite(percent) ? Math.max(0, Math.min(100, percent)) : 0;
  return Number((amount * (1 - normalizedDiscount / 100)).toFixed(2));
}

export type CustomPaymentTerms = {
  package_id: string;
  status: string;
  proposed_billing_interval: string | null;
  monthly_price: number | null;
  yearly_price: number | null;
  monthly_discount_percent: number | null;
  yearly_discount_percent: number | null;
};

// A draft is not a payable quotation. Never fall back to catalog prices for CUSTOM.
export function getCustomPaymentPrices(terms: CustomPaymentTerms | null) {
  if (!terms || !["approved", "active"].includes(terms.status)) return null;
  const interval = terms.proposed_billing_interval;
  return {
    package_id: terms.package_id,
    monthly_price: interval === "yearly" ? 0 : discountedAmount(terms.monthly_price, terms.monthly_discount_percent),
    yearly_price: interval === "monthly" ? 0 : discountedAmount(terms.yearly_price, terms.yearly_discount_percent)
  };
}
