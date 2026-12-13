import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const src = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const service = src("src/lib/services/it-admin/tenant-control-service.ts");
const ui = src("src/components/it-admin/tenant-control-center.tsx");
const sql = src("../../docs/sql/release/it-trial-contract-correction-237-candidate.sql");
const trial = sql.slice(sql.indexOf("create function public.it_correct_trial_contract_dates_v1"));

describe("IT #237 trial date correction release contract", () => {
  it("isolates trial from the paid update path and has no legacy fallback", () => {
    const branch = service.slice(service.indexOf("// Trial corrections use one database transaction"), service.indexOf("    const packageResult", service.indexOf("// Trial corrections use one database transaction")));
    expect(branch).toContain('rpc("it_correct_trial_contract_dates_v1"');
    expect(branch).toContain("p_expected_updated_at: contract.updated_at");
    expect(branch).toContain("trial_terms_change_requires_package_workflow");
    expect(branch).toContain("trial_correction_reason_required");
    expect(branch).toContain("if (trialError) throw");
    expect(branch).not.toContain('.from("tenant_subscription_contracts")');
    expect(ui).toContain("isPaidActiveContract || isTrialContract");
  });
  it("keeps trial out of paid billing reconciliation and blocks old admin writes", () => {
    expect(sql).toContain("if v_contract.status='trial' then");
    expect(sql).toContain("if old.status='trial' or new.status='trial' then");
    expect(trial).toContain("last_trial_date_correction");
    expect(trial).not.toContain("last_admin_contract_correction");
  });
  it("requires IT actor, exact version and unambiguous unpaid evidence", () => {
    for (const token of ["security invoker", "current_user<>'service_role'", "u.platform_role::text='it_admin'", "for update", "trial_contract_conflict", "l.first_package_started_at is not null", "tenant_subscription_payment_requests", "tenant_subscription_settlements", "tenant_billing_cycles", "tenant_lifecycle_deletion_reviews", "it_tenant_deletion_review_queue", "trial_correction_requires_evidence_review"]) expect(trial).toContain(token);
    expect(trial).toContain("from public,anon,authenticated");
  });
  it("changes only trial window and runtime, preserving financial facts", () => {
    expect(trial).toContain("case when v_expired then 'expired' else 'trial' end");
    expect(trial).toContain("trial_runtime_sync_failed");
    expect(trial).toContain("trial_contract_dates_atomically_corrected");
    expect(trial).toContain("already_current");
    expect(trial).not.toMatch(/(?:update|insert into|delete from) public\.(?:tenant_subscription_settlements|tenant_subscription_receipts|tenant_billing_cycles|tenant_subscription_payment_requests|tenant_feature_subscriptions)/i);
    expect(trial).not.toMatch(/(?:first_package_started_at|current_package_started_at|subscription_expires_at)\s*=/i);
  });
});
