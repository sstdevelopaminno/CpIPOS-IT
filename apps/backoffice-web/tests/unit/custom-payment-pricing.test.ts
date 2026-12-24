import {describe, expect, it} from "vitest";
import {getCustomPaymentPrices} from "../../src/lib/services/it-admin/custom-payment-pricing";
const terms = {package_id:"custom",status:"approved",proposed_billing_interval:"monthly",monthly_price:5000,yearly_price:60000,monthly_discount_percent:10,yearly_discount_percent:5};
describe("CUSTOM payment notice pricing",()=>{
  it("uses the approved tenant quotation and discount, not catalog prices",()=>{
    expect(getCustomPaymentPrices(terms)).toEqual({package_id:"custom",monthly_price:4500,yearly_price:0});
  });
  it("blocks drafts, missing terms and the non-approved interval",()=>{
    expect(getCustomPaymentPrices({...terms,status:"draft"})).toBeNull();
    expect(getCustomPaymentPrices(null)).toBeNull();
    expect(getCustomPaymentPrices({...terms,status:"active",proposed_billing_interval:"yearly"})).toEqual({package_id:"custom",monthly_price:0,yearly_price:57000});
  });
});
