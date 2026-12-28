import {describe, expect, it} from "vitest";
import {isScopedCustomBilling, scopedCustomPrices, matchesScopedVersion} from "../../src/lib/services/it-admin/scoped-custom-billing";
const a="11111111-1111-4111-8111-111111111111", b="22222222-2222-4222-8222-222222222222", c="33333333-3333-4333-8333-333333333333";
describe("two-tenant CUSTOM billing incident",()=>{
  it("only allows exactly two explicitly configured tenants and fails closed",()=>{
    expect(isScopedCustomBilling(a,a+","+b)).toBe(true);
    expect(isScopedCustomBilling(b,a+","+b)).toBe(true);
    for(const scope of ["",a,a+","+a,a+","+b+","+c,a+",bad"]) expect(isScopedCustomBilling(a,scope)).toBe(false);
    expect(isScopedCustomBilling(c,a+","+b)).toBe(false);
  });
  it("uses distinct per-tenant monthly quote prices and never falls back to zero-priced catalog",()=>{
    for(const amount of [5100,3700]) {
      const quote={package_id:"custom",status:"approved",version:8,approved_at:"2026-01-01",max_branches:1,max_devices:1,max_users:1,proposed_billing_interval:"monthly",monthly_price:amount,yearly_price:60000,monthly_discount_percent:0,yearly_discount_percent:0};
      expect(scopedCustomPrices(quote)).toEqual({package_id:"custom",version:8,monthly_price:amount,yearly_price:0});
      expect(scopedCustomPrices({...quote,status:"draft"})).toBeNull();
      expect(scopedCustomPrices({...quote,status:"retired"})).toBeNull();
      expect(scopedCustomPrices({...quote,status:"active"})).toBeNull();
      expect(scopedCustomPrices({...quote,approved_at:null})).toBeNull();
      expect(scopedCustomPrices({...quote,proposed_billing_interval:null})).toBeNull();
      expect(scopedCustomPrices({...quote,monthly_discount_percent:10})).toBeNull();
      expect(scopedCustomPrices({...quote,max_users:1000000})).toBeNull();
      expect(scopedCustomPrices({...quote,monthly_price:10000000.01})).toBeNull();
      expect(scopedCustomPrices({...quote,monthly_price:10000000})?.monthly_price).toBe(10000000);
      expect(scopedCustomPrices({...quote,proposed_billing_interval:"yearly"})).toEqual({package_id:"custom",version:8,monthly_price:0,yearly_price:60000});
    }
    expect(scopedCustomPrices(null)).toBeNull();
  });
  it("requires the exact operator-reviewed version (no legacy omission bypass)",()=>{
    expect(matchesScopedVersion(8,8)).toBe(true);
    for(const v of [undefined,null,7,9,"8",0]) expect(matchesScopedVersion(v,8)).toBe(false);
    expect(matchesScopedVersion(null,null)).toBe(true);
  });
});
