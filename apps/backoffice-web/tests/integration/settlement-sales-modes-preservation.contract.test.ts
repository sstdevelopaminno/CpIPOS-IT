import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const migration = readFileSync(resolve(process.cwd(), "../../supabase/migrations/20261129145415_preserve_same_package_sales_modes_on_settlement.sql"), "utf8");
describe("same-package settlement sales mode preservation", () => {
  it("preserves only the prior contract selection for fixed packages", () => {
    expect(migration).toContain("when v_contract.package_id=v_package.id");
    expect(migration).toContain("and jsonb_typeof(v_contract.metadata->'sales_modes')='object'");
    expect(migration).toContain("then jsonb_build_object('sales_modes',v_contract.metadata->'sales_modes')");
    expect(migration).not.toContain("v_req.metadata->'sales_modes'");
  });
  it("keeps CUSTOM handling and prevents carryover on package changes", () => {
    expect(migration).toContain("when lower(v_package.code)='custom' and v_contract.package_id=v_package.id");
    expect(migration).toContain("then coalesce(v_contract.metadata,'{}'::jsonb)");
    expect(migration).toContain("else '{}'::jsonb");
  });
  it("guards against unexpected function drift and leaves grants untouched", () => {
    expect(migration).toContain("settlement_sales_modes_patch_unexpected_definition");
    expect(migration).toContain("EXECUTE replace(v_definition,v_old,v_new)");
    expect(migration).not.toMatch(/GRANT EXECUTE|ALTER FUNCTION|DROP FUNCTION/i);
  });
});
