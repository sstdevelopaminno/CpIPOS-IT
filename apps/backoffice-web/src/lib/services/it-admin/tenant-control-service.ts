import "server-only";

import crypto from "node:crypto";
import { appendAuditLog } from "@/lib/audit-log";
import { invalidateTenantFeatureGateCache } from "@/lib/feature-gate";
import { POS_SALES_MODE_KEYS, normalizePosSalesModes, toPosSalesModeViews, type PosSalesModeMap } from "@/lib/pos-sales-modes";
import { getSalesModeSelectionError, normalizeRequestedPosSalesModes } from "@/lib/pos-sales-mode-entitlements";
import { ensureCustomSalesModePrerequisites } from "@/lib/services/it-admin/custom-sales-mode-provisioning";
import { ItAdminGuardError, type ItAdminContext } from "@/lib/it-admin-guard";
import { getItQaMode } from "@/lib/server/internal-it-test-store";
import { decideTrialPackageRevision } from "@/lib/it-trial-package-policy";
import { summarizeContractIntegrity } from "@/lib/contract-integrity";

const ACTIVE_CONTRACT_STATUSES = ["trial", "active", "suspended"] as const;
const BILLING_CYCLES = new Set(["monthly", "yearly"]);
const CONTRACT_PERIODS = new Set(["trial_7d", "monthly", "yearly"]);
const CONTRACT_STATUSES = new Set(["trial", "active", "suspended", "expired", "cancelled"]);
const DAY_MS = 86_400_000;

type JsonRecord = Record<string, unknown>;

type TenantDbRow = {
  id: string;
  code: string;
  name: string;
  display_name: string | null;
  owner_name: string | null;
  owner_phone: string | null;
  contact_phone: string | null;
  package_id: string | null;
  is_active: boolean;
  logo_url: string | null;
  company_address: string | null;
  created_at: string;
  updated_at: string;
};

type AccessCodeRow = {
  tenant_id: string;
  access_code: string;
  purpose: string | null;
  is_active: boolean;
  issued_at: string;
};

type BranchDbRow = {
  id: string;
  tenant_id: string;
  code: string;
  name: string;
  address: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

type PackageRow = {
  id: string;
  code: string;
  name: string;
  status: string;
  is_active: boolean;
  monthly_price: number | string | null;
  yearly_price: number | string | null;
  monthly_discount_percent: number | string | null;
  yearly_discount_percent: number | string | null;
  quota_mode: string | null;
  max_branches: number | null;
  max_devices: number | null;
  max_users: number | null;
  max_products: number | null;
  monthly_bill_limit: number | null;
  storage_limit_gb: number | string | null;
  retention_months: number | null;
  metadata?: unknown;
};

type ContractDbRow = {
  id: string;
  tenant_id: string;
  package_id: string;
  contract_type: string;
  billing_interval: string;
  deployment_mode: string;
  status: string;
  branch_limit: number | null;
  terminal_limit_per_branch: number | null;
  max_branches: number | null;
  max_devices: number | null;
  max_users: number | null;
  amount_per_cycle: number | string | null;
  currency: string;
  auto_renew: boolean;
  started_at: string;
  ended_at: string | null;
  metadata: unknown;
  created_at: string;
  updated_at: string;
};

type CustomTermsRow = {
  tenant_id: string;
  package_id: string;
  status: "draft" | "approved" | "active" | "retired";
  monthly_price: number | string;
  yearly_price: number | string;
  monthly_discount_percent: number | string;
  yearly_discount_percent: number | string;
  proposed_billing_interval: "monthly" | "yearly" | null;
  max_branches: number;
  max_devices: number;
  max_users: number;
  retention_months: number;
  max_products: number | null;
  monthly_bill_limit: number | null;
  storage_limit_gb: number | string | null;
  feature_overrides: Record<string, boolean> | null;
  notes: string | null;
  version: number;
  approved_by: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
};

type PaymentRequestRow = {
  id: string;
  tenant_id: string;
  requested_package_id: string | null;
  request_type: string;
  amount_reported: number | string | null;
  currency: string | null;
  status: string;
  evidence_url: string | null;
  submitted_at: string | null;
  reviewed_at: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
};

type ReceiptRow = {
  id: string;
  tenant_id: string;
  payment_request_id: string;
  receipt_number: string;
  issued_at: string;
  amount: number | string;
  currency: string;
};

type LifecycleRow = {
  tenant_id: string;
  lifecycle_status: string;
  trial_started_at: string | null;
  trial_expires_at: string | null;
  first_package_started_at: string | null;
  current_package_started_at: string | null;
  subscription_expires_at: string | null;
  access_locked: boolean;
  lock_reason: string | null;
  metadata: unknown;
};

export type TenantControlAction =
  | "update_profile"
  | "create_branch"
  | "update_branch"
  | "update_contract"
  | "grant_promo_extension"
  | "update_custom_package_terms"
  | "apply_custom_provisioning_limits"
  | "approve_custom_terms_draft"
  | "approve_custom_package_request"
  | "prepare_paid_package"
  | "change_package"
  | "revise_trial_package"
  | "set_it_test_mode"
  | "update_sales_modes"
  | "suspend_package"
  | "resume_package"
  | "cancel_subscription"
  | "deactivate_store"
  | "reactivate_store"
  | "delete_store";

export type TenantControlInput = {
  action?: string;
  display_name?: string;
  legal_name?: string;
  contact_phone?: string;
  company_address?: string;
  logo_url?: string;
  branch_id?: string;
  branch_code?: string;
  branch_name?: string;
  branch_address?: string;
  branch_active?: boolean;
  package_id?: string;
  billing_cycle?: string;
  contract_period?: string;
  custom_monthly_price?: number;
  custom_yearly_price?: number | null;
  custom_proposed_billing_interval?: string;
  custom_monthly_discount_percent?: number;
  custom_yearly_discount_percent?: number;
  custom_max_branches?: number;
  custom_max_devices?: number;
  custom_max_users?: number;
  custom_retention_months?: number;
  custom_max_products?: number | null;
  custom_monthly_bill_limit?: number | null;
  custom_storage_limit_gb?: number | null;
  custom_feature_overrides?: Record<string, boolean>;
  custom_notes?: string;
  start_date?: string;
  end_date?: string;
  auto_calculate_end?: boolean;
  auto_renew?: boolean;
  promo_unit?: string;
  promo_value?: number;
  admin_reason?: string;
  customer_message?: string;
  customer_title?: string;
  sales_modes?: Partial<PosSalesModeMap>;
  confirmation_code?: string;
  it_test_mode?: "full" | "simulate";
};

const TENANT_SELECT = "id,code,name,display_name,owner_name,owner_phone,contact_phone,package_id,is_active,logo_url,company_address,created_at,updated_at";
const BRANCH_SELECT = "id,tenant_id,code,name,address,is_active,created_at,updated_at";
const PACKAGE_SELECT = "id,code,name,status,is_active,monthly_price,yearly_price,monthly_discount_percent,yearly_discount_percent,quota_mode,max_branches,max_devices,max_users,max_products,monthly_bill_limit,storage_limit_gb,retention_months,metadata";
const CONTRACT_SELECT = "id,tenant_id,package_id,contract_type,billing_interval,deployment_mode,status,branch_limit,terminal_limit_per_branch,max_branches,max_devices,max_users,amount_per_cycle,currency,auto_renew,started_at,ended_at,metadata,created_at,updated_at";
const LIFECYCLE_SELECT = "tenant_id,lifecycle_status,trial_started_at,trial_expires_at,first_package_started_at,current_package_started_at,subscription_expires_at,access_locked,lock_reason,metadata";

function cleanText(value: unknown, max = 500): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function optionalText(value: unknown, max = 500): string | null {
  const text = cleanText(value, max);
  return text || null;
}

function asRecord(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? { ...(value as JsonRecord) } : {};
}

function requireAction(raw: unknown): TenantControlAction {
  const action = cleanText(raw, 64) as TenantControlAction;
  const allowed: TenantControlAction[] = [
    "update_profile",
    "create_branch",
    "update_branch",
    "update_contract",
    "grant_promo_extension",
    "update_custom_package_terms",
    "apply_custom_provisioning_limits",
    "approve_custom_terms_draft",
    "approve_custom_package_request",
    "prepare_paid_package",
    "change_package",
    "revise_trial_package",
    "set_it_test_mode",
    "update_sales_modes",
    "suspend_package",
    "resume_package",
    "cancel_subscription",
    "deactivate_store",
    "reactivate_store",
    "delete_store"
  ];
  if (!allowed.includes(action)) {
    throw new ItAdminGuardError("invalid_tenant_action", "Unknown tenant control action.", 422);
  }
  return action;
}

function requireBillingCycle(value: unknown, fallback = "monthly") {
  const cycle = cleanText(value, 20) || fallback;
  if (!BILLING_CYCLES.has(cycle)) {
    throw new ItAdminGuardError("invalid_billing_cycle", "Billing cycle must be monthly or yearly.", 422);
  }
  return cycle as "monthly" | "yearly";
}

function requireContractPeriod(value: unknown, fallback: "trial_7d" | "monthly" | "yearly") {
  const period = cleanText(value, 20) || fallback;
  if (!CONTRACT_PERIODS.has(period)) {
    throw new ItAdminGuardError("invalid_contract_period", "Contract period must be trial_7d, monthly or yearly.", 422);
  }
  return period as "trial_7d" | "monthly" | "yearly";
}

function parseContractDate(value: unknown, field: string): string {
  const date = cleanText(value, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new ItAdminGuardError("invalid_contract_date", `${field} must use YYYY-MM-DD.`, 422);
  }
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new ItAdminGuardError("invalid_contract_date", `${field} is not a valid calendar date.`, 422);
  }
  return parsed.toISOString();
}

function addBillingPeriod(startIso: string, billingCycle: "monthly" | "yearly"): string {
  const source = new Date(startIso);
  const sourceYear = source.getUTCFullYear();
  const sourceMonth = source.getUTCMonth();
  const sourceDay = source.getUTCDate();
  const monthDelta = billingCycle === "yearly" ? 12 : 1;
  const absoluteMonth = sourceMonth + monthDelta;
  const targetYear = sourceYear + Math.floor(absoluteMonth / 12);
  const targetMonth = ((absoluteMonth % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const targetDay = Math.min(sourceDay, lastDay);
  return new Date(
    Date.UTC(
      targetYear,
      targetMonth,
      targetDay,
      source.getUTCHours(),
      source.getUTCMinutes(),
      source.getUTCSeconds(),
      source.getUTCMilliseconds()
    )
  ).toISOString();
}

function addContractPeriod(startIso: string, period: "trial_7d" | "monthly" | "yearly"): string {
  if (period === "trial_7d") {
    const source = new Date(startIso);
    return new Date(source.getTime() + 7 * DAY_MS).toISOString();
  }
  return addBillingPeriod(startIso, period);
}

function addPromoExtension(baseIso: string, unit: "days" | "months", value: number): string {
  const source = new Date(baseIso);
  if (Number.isNaN(source.getTime())) throw new ItAdminGuardError("invalid_promo_base", "Promotion base date is invalid.", 422);
  if (unit === "days") return new Date(source.getTime() + value * DAY_MS).toISOString();
  const targetMonth = source.getUTCMonth() + value;
  const targetYear = source.getUTCFullYear() + Math.floor(targetMonth / 12);
  const normalizedMonth = ((targetMonth % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, normalizedMonth + 1, 0)).getUTCDate();
  const targetDay = Math.min(source.getUTCDate(), lastDay);
  return new Date(Date.UTC(
    targetYear,
    normalizedMonth,
    targetDay,
    source.getUTCHours(),
    source.getUTCMinutes(),
    source.getUTCSeconds(),
    source.getUTCMilliseconds()
  )).toISOString();
}

function validateContractWindow(startIso: string, endIso: string) {
  if (new Date(endIso).getTime() <= new Date(startIso).getTime()) {
    throw new ItAdminGuardError("invalid_contract_window", "Contract expiry must be after the contract start date.", 422);
  }
}

function discountedAmount(base: unknown, discount: unknown): number {
  const amount = Number(base ?? 0);
  const percent = Number(discount ?? 0);
  if (!Number.isFinite(amount) || amount < 0) return 0;
  const normalizedDiscount = Number.isFinite(percent) ? Math.max(0, Math.min(100, percent)) : 0;
  return Number((amount * (1 - normalizedDiscount / 100)).toFixed(2));
}

function packageAmount(pkg: PackageRow, billingCycle: "monthly" | "yearly"): number {
  return billingCycle === "yearly"
    ? discountedAmount(pkg.yearly_price, pkg.yearly_discount_percent)
    : discountedAmount(pkg.monthly_price, pkg.monthly_discount_percent);
}

function customTermsAmount(terms: CustomTermsRow, billingCycle: "monthly" | "yearly"): number {
  return billingCycle === "yearly"
    ? discountedAmount(terms.yearly_price, terms.yearly_discount_percent)
    : discountedAmount(terms.monthly_price, terms.monthly_discount_percent);
}

function customTermsSnapshot(terms: CustomTermsRow) {
  return {
    terms_version: terms.version,
    proposed_billing_interval: terms.proposed_billing_interval,
    monthly_price: Number(terms.monthly_price),
    yearly_price: Number(terms.yearly_price),
    monthly_discount_percent: Number(terms.monthly_discount_percent),
    yearly_discount_percent: Number(terms.yearly_discount_percent),
    max_branches: terms.max_branches,
    max_devices: terms.max_devices,
    max_users: terms.max_users,
    retention_months: terms.retention_months,
    max_products: terms.max_products,
    monthly_bill_limit: terms.monthly_bill_limit,
    storage_limit_gb: terms.storage_limit_gb == null ? null : Number(terms.storage_limit_gb),
    feature_overrides: terms.feature_overrides ?? {}
  };
}

function effectiveContractStatus(contract: ContractDbRow | null) {
  if (!contract) return "none";
  if ((contract.status === "active" || contract.status === "trial") && contract.ended_at) {
    const endMs = new Date(contract.ended_at).getTime();
    if (Number.isFinite(endMs) && endMs <= Date.now()) return "expired";
  }
  return contract.status;
}

function normalizeContract(contract: ContractDbRow | null, lifecycle: LifecycleRow | null) {
  if (!contract) return null;
  const metadata = asRecord(contract.metadata);
  const effectiveStatus = effectiveContractStatus(contract);
  const storedPeriod = cleanText(metadata.admin_contract_period, 20);
  const contractPeriod = CONTRACT_PERIODS.has(storedPeriod)
    ? storedPeriod as "trial_7d" | "monthly" | "yearly"
    : contract.status === "trial"
      ? "trial_7d"
      : contract.billing_interval === "yearly" ? "yearly" : "monthly";
  const trialEndsAt = contract.status === "trial" ? lifecycle?.trial_expires_at ?? contract.ended_at : null;
  const displayedEndAt = contract.status === "trial" ? trialEndsAt : contract.ended_at;
  return {
    id: contract.id,
    tenant_id: contract.tenant_id,
    package_id: contract.package_id,
    contract_type: contract.contract_type,
    billing_cycle: contract.billing_interval,
    billing_interval: contract.billing_interval,
    contract_period: contractPeriod,
    amount: contract.amount_per_cycle,
    amount_per_cycle: contract.amount_per_cycle,
    currency: contract.currency,
    status: contract.status,
    effective_status: effectiveStatus,
    auto_renew: contract.auto_renew,
    activated_at: contract.started_at,
    start_at: contract.started_at,
    started_at: contract.started_at,
    end_at: displayedEndAt,
    ended_at: displayedEndAt,
    trial_end_at: trialEndsAt,
    cancelled_at: cleanText(metadata.cancelled_at, 80) || null,
    max_branches: contract.max_branches ?? contract.branch_limit,
    max_devices: contract.max_devices ?? contract.terminal_limit_per_branch,
    max_users: contract.max_users,
    metadata: contract.metadata,
    created_at: contract.created_at,
    updated_at: contract.updated_at,
    days_remaining: displayedEndAt ? Math.max(0, Math.ceil((new Date(displayedEndAt).getTime() - Date.now()) / DAY_MS)) : null
  };
}

async function loadTenant(context: ItAdminContext, tenantId: string): Promise<TenantDbRow> {
  const { data, error } = await context.supabase.from("tenants").select(TENANT_SELECT).eq("id", tenantId).maybeSingle<TenantDbRow>();
  if (error) throw new Error(`tenant_query_failed:${error.message}`);
  if (!data) throw new ItAdminGuardError("tenant_not_found", "Tenant was not found.", 404);
  return data;
}

async function loadLatestAccessCode(context: ItAdminContext, tenantId: string): Promise<AccessCodeRow | null> {
  const { data, error } = await context.supabase
    .from("tenant_access_codes")
    .select("tenant_id,access_code,purpose,is_active,issued_at")
    .eq("tenant_id", tenantId)
    .eq("is_active", true)
    .order("issued_at", { ascending: false })
    .limit(1)
    .returns<AccessCodeRow[]>();
  if (error) throw new Error(`tenant_access_code_query_failed:${error.message}`);
  return data?.[0] ?? null;
}

async function loadCurrentContract(context: ItAdminContext, tenantId: string): Promise<ContractDbRow | null> {
  const latest = await context.supabase
    .from("tenant_subscription_contracts")
    .select(CONTRACT_SELECT)
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle<ContractDbRow>();
  if (latest.error) throw new Error(`tenant_contract_query_failed:${latest.error.message}`);
  return latest.data ?? null;
}

async function loadLifecycle(context: ItAdminContext, tenantId: string): Promise<LifecycleRow | null> {
  const { data, error } = await context.supabase.from("tenant_data_lifecycle").select(LIFECYCLE_SELECT).eq("tenant_id", tenantId).maybeSingle<LifecycleRow>();
  if (error) throw new Error(`tenant_lifecycle_query_failed:${error.message}`);
  return data ?? null;
}

async function updateLifecycle(context: ItAdminContext, tenantId: string, patch: JsonRecord) {
  const current = await loadLifecycle(context, tenantId);
  if (!current) return;
  const { error } = await context.supabase
    .from("tenant_data_lifecycle")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("tenant_id", tenantId);
  if (error) throw new Error(`tenant_lifecycle_update_failed:${error.message}`);
}

async function audit(
  context: ItAdminContext,
  tenantId: string | undefined,
  action: string,
  targetTable: string,
  targetId: string | undefined,
  beforeData: JsonRecord,
  afterData: JsonRecord,
  metadata: JsonRecord = {}
) {
  await appendAuditLog({
    tenantId,
    actorUserId: context.auth.userId,
    actorRole: context.auth.platformRole,
    action,
    targetTable,
    targetId,
    module: "it_admin",
    beforeData,
    afterData,
    metadata,
    ipAddress: context.requestMeta.ipAddress ?? undefined,
    userAgent: context.requestMeta.userAgent ?? undefined
  });
}

export async function loadTenantControlCenter(context: ItAdminContext, tenantId: string) {
  const tenant = await loadTenant(context, tenantId);
  const [branchesResult, packagesResult, contract, accessCode, lifecycle, paymentRequestResult, receiptResult, customTermsResult, featureCatalogResult, currentDueResult] = await Promise.all([
    context.supabase.from("branches").select(BRANCH_SELECT).eq("tenant_id", tenantId).order("created_at", { ascending: true }).returns<BranchDbRow[]>(),
    context.supabase
      .from("subscription_packages")
      .select(PACKAGE_SELECT)
      .eq("is_active", true)
      .eq("status", "active")
      .order("display_order", { ascending: true })
      .returns<PackageRow[]>(),
    loadCurrentContract(context, tenantId),
    loadLatestAccessCode(context, tenantId),
    loadLifecycle(context, tenantId),
    context.supabase
      .from("tenant_subscription_payment_requests")
      .select("id,tenant_id,requested_package_id,request_type,amount_reported,currency,status,evidence_url,submitted_at,reviewed_at,metadata,created_at")
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle<PaymentRequestRow>(),
    context.supabase
      .from("tenant_subscription_receipts")
      .select("id,tenant_id,payment_request_id,receipt_number,issued_at,amount,currency")
      .eq("tenant_id", tenantId)
      .order("issued_at", { ascending: false })
      .limit(1)
      .maybeSingle<ReceiptRow>(),
    context.supabase
      .from("tenant_custom_package_terms")
      .select("tenant_id,package_id,status,proposed_billing_interval,monthly_price,yearly_price,monthly_discount_percent,yearly_discount_percent,max_branches,max_devices,max_users,retention_months,max_products,monthly_bill_limit,storage_limit_gb,feature_overrides,notes,version,approved_by,approved_at,created_at,updated_at")
      .eq("tenant_id", tenantId)
      .maybeSingle<CustomTermsRow>(),
    context.supabase
      .from("package_feature_catalog")
      .select("code,name,description,is_active")
      .eq("is_active", true)
      .order("name", { ascending: true }),
    context.supabase.rpc("subscription_billing_due_state",{p_tenant_id:tenantId})
  ]);

  if (branchesResult.error) throw new Error(`tenant_branches_query_failed:${branchesResult.error.message}`);
  if (packagesResult.error) throw new Error(`subscription_packages_query_failed:${packagesResult.error.message}`);
  if (paymentRequestResult.error) throw new Error(`subscription_payment_request_query_failed:${paymentRequestResult.error.message}`);
  if (receiptResult.error) throw new Error(`subscription_receipt_query_failed:${receiptResult.error.message}`);
  if (customTermsResult.error) throw new Error(`custom_package_terms_query_failed:${customTermsResult.error.message}`);
  if (featureCatalogResult.error) throw new Error(`feature_catalog_query_failed:${featureCatalogResult.error.message}`);
  if (currentDueResult.error) throw new Error(`subscription_due_state_failed:${currentDueResult.error.message}`);

  const packages = packagesResult.data ?? [];
  const currentPackageId = contract?.package_id ?? tenant.package_id;
  let currentPackage = currentPackageId ? packages.find((pkg) => pkg.id === currentPackageId) ?? null : null;
  if (!currentPackage && currentPackageId) {
    const result = await context.supabase.from("subscription_packages").select(PACKAGE_SELECT).eq("id", currentPackageId).maybeSingle<PackageRow>();
    if (result.error) throw new Error(`current_package_query_failed:${result.error.message}`);
    currentPackage = result.data ?? null;
  }

  const activeSince = new Date(Date.now() - 5 * 60_000).toISOString();
  const [devicesResult, cashierResult, onlineResult, userRolesResult] = await Promise.all([
    context.supabase.from("branch_devices").select("id", { count: "exact", head: true }).eq("tenant_id", tenantId).eq("is_active", true),
    context.supabase.from("branch_devices").select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId).eq("device_type", "pos_terminal").eq("status", "active").eq("is_active", true),
    context.supabase.from("branch_devices").select("id", { count: "exact", head: true }).eq("tenant_id", tenantId).eq("is_active", true).gte("last_seen_at", activeSince),
    context.supabase.from("user_branch_roles").select("user_id").eq("tenant_id", tenantId).returns<Array<{ user_id: string }>>()
  ]);
  if (devicesResult.error) throw new Error(`tenant_devices_count_failed:${devicesResult.error.message}`);
  if (cashierResult.error) throw new Error(`tenant_cashier_count_failed:${cashierResult.error.message}`);
  if (onlineResult.error) throw new Error(`tenant_online_devices_count_failed:${onlineResult.error.message}`);
  if (userRolesResult.error) throw new Error(`tenant_users_count_failed:${userRolesResult.error.message}`);

  const storeCode = accessCode?.access_code ?? tenant.code;
  const itTestMode = await getItQaMode(context, tenantId);
  const contractView = normalizeContract(contract, lifecycle);
  const metadata = asRecord(contract?.metadata);
  // CUSTOM uses explicit IT selections; absent mode keys must never default to ON.
  const modeSource = itTestMode === "full"
    ? { ...asRecord(metadata.sales_modes), optical_retail: asRecord(metadata.sales_modes).optical_retail !== false }
    : currentPackage?.code === "custom"
    ? Object.fromEntries(POS_SALES_MODE_KEYS.map(key => [
        key, asRecord(metadata.sales_modes)[key] === true
      ]))
    : metadata.sales_modes;
  const salesModes = toPosSalesModeViews(modeSource);
  const uniqueUsers = new Set((userRolesResult.data ?? []).map((row) => row.user_id).filter(Boolean));

  return {
    tenant: {
      id: tenant.id,
      tenant_code: storeCode,
      store_code: storeCode,
      internal_code: tenant.code,
      name: tenant.name,
      display_name: tenant.display_name,
      tax_id: null,
      contact_email: null,
      contact_phone: tenant.contact_phone ?? tenant.owner_phone,
      is_active: tenant.is_active,
      logo_url: tenant.logo_url,
      company_address: tenant.company_address,
      package_id: tenant.package_id,
      created_at: tenant.created_at,
      updated_at: tenant.updated_at
    },
    branches: (branchesResult.data ?? []).map((branch) => ({
      ...branch,
      branch_code: branch.code,
      branch_name: branch.name,
      status: branch.is_active ? "active" : "inactive"
    })),
    packages,
    contract: contractView,
    current_package: currentPackage,
    internal_it_test_mode: itTestMode,
    lifecycle,
    usage: {
      active_devices: devicesResult.count ?? 0,
      cashier_active: cashierResult.count ?? 0,
      assigned_users: uniqueUsers.size,
      online_devices_5m: onlineResult.count ?? 0
    },
    sales_modes: salesModes,
    billing: {
      current_due: currentDueResult.data ?? null,
      latest_request: paymentRequestResult.data ? {
        id: paymentRequestResult.data.id,
        requested_package_id: paymentRequestResult.data.requested_package_id,
        request_type: paymentRequestResult.data.request_type,
        amount_reported: paymentRequestResult.data.amount_reported,
        currency: paymentRequestResult.data.currency ?? "THB",
        status: paymentRequestResult.data.status,
        has_evidence: Boolean(paymentRequestResult.data.evidence_url),
        submitted_at: paymentRequestResult.data.submitted_at,
        reviewed_at: paymentRequestResult.data.reviewed_at,
        kind: paymentRequestResult.data.metadata?.kind === "payment_notice"
          ? "payment_notice"
          : paymentRequestResult.data.metadata?.kind === "custom_quote_request"
            ? "custom_quote_request"
            : "renewal_intent",
        billing_interval: paymentRequestResult.data.metadata?.billing_interval === "yearly" ? "yearly" : "monthly",
        expected_amount: paymentRequestResult.data.metadata?.expected_amount == null
          ? null
          : Number(paymentRequestResult.data.metadata.expected_amount),
        source: typeof paymentRequestResult.data.metadata?.source === "string"
          ? paymentRequestResult.data.metadata.source
          : "unknown"
      } : null,
      latest_receipt: receiptResult.data ? {
        id: receiptResult.data.id,
        payment_request_id: receiptResult.data.payment_request_id,
        number: receiptResult.data.receipt_number,
        issued_at: receiptResult.data.issued_at,
        amount: Number(receiptResult.data.amount),
        currency: receiptResult.data.currency || "THB"
      } : null
    },
    custom_package: {
      terms: customTermsResult.data
        ? {
            ...customTermsResult.data,
            monthly_price: Number(customTermsResult.data.monthly_price),
            yearly_price: Number(customTermsResult.data.yearly_price),
            monthly_discount_percent: Number(customTermsResult.data.monthly_discount_percent),
            yearly_discount_percent: Number(customTermsResult.data.yearly_discount_percent),
            storage_limit_gb: customTermsResult.data.storage_limit_gb == null ? null : Number(customTermsResult.data.storage_limit_gb),
            effective_monthly_price: customTermsAmount(customTermsResult.data, "monthly"),
            effective_yearly_price: customTermsAmount(customTermsResult.data, "yearly")
          }
        : null,
      feature_catalog: featureCatalogResult.data ?? [],
      has_open_request: Boolean(
        paymentRequestResult.data &&
        ["pending","under_review"].includes(paymentRequestResult.data.status) &&
        paymentRequestResult.data.metadata?.kind === "custom_quote_request"
      )
    },
    pos_notice: contract
      ? {
          status: contractView?.effective_status ?? contract.status,
          title: cleanText(metadata.customer_title, 120) || null,
          message: cleanText(metadata.customer_message, 600) || null,
          admin_reason: cleanText(metadata.admin_reason, 600) || null
        }
      : null
  };
}

export async function applyTenantControlAction(context: ItAdminContext, tenantId: string, input: TenantControlInput) {
  const action = requireAction(input.action);
  const tenant = await loadTenant(context, tenantId);
  const now = new Date().toISOString();

  if (action === "set_it_test_mode") {
    if (!["it_admin", "it_support"].includes(String(context.profile.platform_role)) || !await getItQaMode(context, tenantId)) {
      throw new ItAdminGuardError("it_test_scope_forbidden", "Only verified active IT staff may manage the internal test store.", 403);
    }
    const nextMode = input.it_test_mode;
    if (nextMode !== "full" && nextMode !== "simulate") {
      throw new ItAdminGuardError("invalid_it_test_mode", "Choose full or simulate.", 422);
    }
    const original = await context.supabase.from("tenants").select("metadata")
      .eq("id", tenantId).maybeSingle<{ metadata: Record<string, unknown> | null }>();
    if (original.error) throw original.error;
    const changes = { metadata: { ...asRecord(original.data?.metadata), it_test_access_mode: nextMode }, updated_at: now };
    const updated = await context.supabase.from("tenants").update(changes).eq("id", tenantId);
    if (updated.error) throw updated.error;
    invalidateTenantFeatureGateCache(tenantId);
    await audit(context, tenantId, "internal_test_mode_changed", "tenants", tenantId,
      { it_test_access_mode: asRecord(original.data?.metadata).it_test_access_mode ?? "full" },
      { it_test_access_mode: nextMode });
    return loadTenantControlCenter(context, tenantId);
  }

  if (action === "update_profile") {
    const displayName = cleanText(input.display_name, 160);
    const legalName = cleanText(input.legal_name, 200);
    if (!displayName && !legalName) {
      throw new ItAdminGuardError("store_name_required", "Store display name or legal name is required.", 422);
    }
    const changes = {
      display_name: displayName || tenant.display_name || tenant.name,
      name: legalName || tenant.name,
      contact_phone: optionalText(input.contact_phone, 40),
      company_address: optionalText(input.company_address, 1000),
      logo_url: optionalText(input.logo_url, 1000),
      updated_at: now
    };
    const { error } = await context.supabase.from("tenants").update(changes).eq("id", tenantId);
    if (error) throw new Error(`tenant_profile_update_failed:${error.message}`);
    await audit(context, tenantId, "tenant_profile_updated", "tenants", tenantId, asRecord(tenant), asRecord(changes));
  }

  if (action === "create_branch") {
    const branchCode = cleanText(input.branch_code, 64).toLowerCase();
    const branchName = cleanText(input.branch_name, 160);
    if (!branchCode || !branchName) {
      throw new ItAdminGuardError("branch_fields_required", "Branch code and branch name are required.", 422);
    }
    const row = {
      tenant_id: tenantId,
      code: branchCode,
      name: branchName,
      address: optionalText(input.branch_address, 1000),
      is_active: true,
      updated_at: now
    };
    const { data, error } = await context.supabase.from("branches").insert(row).select("id").single<{ id: string }>();
    if (error || !data) throw new Error(`branch_create_failed:${error?.message ?? "unknown"}`);
    await audit(context, tenantId, "branch_created", "branches", data.id, {}, asRecord(row));
  }

  if (action === "update_branch") {
    const branchId = cleanText(input.branch_id, 80);
    if (!branchId) throw new ItAdminGuardError("branch_id_required", "branch_id is required.", 422);
    const before = await context.supabase.from("branches").select(BRANCH_SELECT).eq("id", branchId).eq("tenant_id", tenantId).maybeSingle<BranchDbRow>();
    if (before.error) throw new Error(`branch_query_failed:${before.error.message}`);
    if (!before.data) throw new ItAdminGuardError("branch_not_found", "Branch was not found.", 404);
    const changes = {
      name: cleanText(input.branch_name, 160) || before.data.name,
      address: input.branch_address === undefined ? before.data.address : optionalText(input.branch_address, 1000),
      is_active: typeof input.branch_active === "boolean" ? input.branch_active : before.data.is_active,
      updated_at: now
    };
    const { error } = await context.supabase.from("branches").update(changes).eq("id", branchId).eq("tenant_id", tenantId);
    if (error) throw new Error(`branch_update_failed:${error.message}`);
    await audit(context, tenantId, "branch_updated", "branches", branchId, asRecord(before.data), asRecord(changes));
  }

  if (action === "update_contract") {
    const contract = await loadCurrentContract(context, tenantId);
    if (!contract) throw new ItAdminGuardError("subscription_not_found", "This store has no subscription contract.", 409);
    if (contract.status === "cancelled") {
      throw new ItAdminGuardError("subscription_closed", "Cancelled contracts must be reactivated through the package workflow before editing.", 409);
    }

    const lifecycleBeforeContractEdit = await loadLifecycle(context, tenantId);
    if (contract.status === "trial" &&
        asRecord(lifecycleBeforeContractEdit?.metadata).prepaid_activation_state === "pending_trial_completion") {
      throw new ItAdminGuardError("prepaid_trial_contract_protected",
        "สัญญา Trial นี้มีแพ็กเกจที่ชำระล่วงหน้ารอเปิดใช้งาน กรุณาตรวจสอบการชำระกับ IT ก่อนแก้วันสัญญา", 409);
    }
    const paidActiveContract = ["active", "expired"].includes(contract.status) && Number(contract.amount_per_cycle ?? 0) > 0;
    const currentBillingCycle: "monthly" | "yearly" = contract.billing_interval === "yearly" ? "yearly" : "monthly";
    const contractMetadata = asRecord(contract.metadata);
    const storedPeriod = cleanText(contractMetadata.admin_contract_period, 20);
    const currentPeriod = CONTRACT_PERIODS.has(storedPeriod)
      ? storedPeriod as "trial_7d" | "monthly" | "yearly"
      : contract.status === "trial"
        ? "trial_7d"
        : currentBillingCycle;
    const requestedPeriod = requireContractPeriod(
      input.contract_period ?? input.billing_cycle,
      currentPeriod
    );

    const correctionReason = optionalText(input.admin_reason, 600);
    if (paidActiveContract && (!correctionReason || correctionReason.length < 4)) {
      throw new ItAdminGuardError(
        "paid_contract_correction_reason_required",
        "กรุณาระบุเหตุผลการแก้ไขสัญญาอย่างน้อย 4 ตัวอักษร เพื่อบันทึก Audit",
        422
      );
    }

    // Tenants / Stores is the authoritative service-window source. For an
    // already-settled paid contract the trigger reconciles only period metadata
    // on the linked first-paid cycle/settlement/receipt; payment amount, bank
    // reference, receipt number and issued-at remain immutable.
    const billingCycle = paidActiveContract
      ? currentBillingCycle
      : requestedPeriod === "yearly"
        ? "yearly"
        : requestedPeriod === "monthly"
          ? "monthly"
          : currentBillingCycle;

    const startIso = input.start_date ? parseContractDate(input.start_date, "start_date") : contract.started_at;
    const endIso = input.auto_calculate_end === false && input.end_date
      ? parseContractDate(input.end_date, "end_date")
      : input.end_date
        ? parseContractDate(input.end_date, "end_date")
        : addContractPeriod(startIso, requestedPeriod);
    validateContractWindow(startIso, endIso);

    const packageResult = await context.supabase.from("subscription_packages").select(PACKAGE_SELECT).eq("id", contract.package_id).maybeSingle<PackageRow>();
    if (packageResult.error) throw new Error(`package_query_failed:${packageResult.error.message}`);

    const expiresInPast = Date.parse(endIso) <= Date.now();
    const nextContractStatus = contract.status === "expired" && !expiresInPast ? "active" : contract.status;
    const changes: JsonRecord = {
      status: nextContractStatus,
      billing_interval: billingCycle,
      amount_per_cycle: paidActiveContract
        ? contract.amount_per_cycle
        : packageResult.data ? packageAmount(packageResult.data, billingCycle) : contract.amount_per_cycle,
      auto_renew: typeof input.auto_renew === "boolean" ? input.auto_renew : contract.auto_renew,
      started_at: startIso,
      ended_at: endIso,
      metadata: {
        ...contractMetadata,
        admin_contract_period: requestedPeriod,
        last_admin_contract_correction: {
          reason: correctionReason ?? "แก้ไขรอบสัญญาจากเมนู Tenants / Stores",
          corrected_at: now,
          corrected_by: context.auth.userId,
          previous_contract_period: currentPeriod,
          new_contract_period: requestedPeriod,
          previous_started_at: contract.started_at,
          previous_ended_at: contract.ended_at,
          new_started_at: startIso,
          new_ended_at: endIso,
          billing_period_synced_to_contract: true,
          payment_facts_unchanged: true
        }
      },
      updated_at: now
    };

    const { error } = await context.supabase.from("tenant_subscription_contracts")
      .update(changes).eq("id", contract.id).eq("tenant_id", tenantId);
    if (error) throw new Error(`contract_update_failed:${error.message}`);

    const lifecycle = await loadLifecycle(context, tenantId);
    if (lifecycle) {
      const lifecyclePatch: JsonRecord = nextContractStatus === "trial"
        ? {
            trial_started_at: startIso,
            trial_expires_at: endIso,
            access_locked: expiresInPast,
            lock_reason: expiresInPast ? "trial_expired" : null
          }
        : {
            current_package_started_at: startIso,
            subscription_expires_at: endIso,
            lifecycle_status: ["active", "expired"].includes(nextContractStatus) ? (expiresInPast ? "expired" : "active") : lifecycle.lifecycle_status,
            access_locked: nextContractStatus === "suspended" || expiresInPast,
            lock_reason: nextContractStatus === "suspended" ? lifecycle.lock_reason : expiresInPast ? "subscription_expired" : null
          };
      await updateLifecycle(context, tenantId, lifecyclePatch);
    }

    invalidateTenantFeatureGateCache(tenantId);
    await audit(
      context,
      tenantId,
      paidActiveContract ? "tenant_paid_contract_admin_corrected" : "tenant_contract_dates_updated",
      "tenant_subscription_contracts",
      contract.id,
      asRecord(contract),
      asRecord(changes),
      {
        admin_reason: correctionReason,
        contract_period: requestedPeriod,
        billing_interval_unchanged_for_paid_contract: paidActiveContract,
        billing_period_synced_to_contract: true,
        payment_facts_unchanged: true
      }
    );
  }

  if (action === "grant_promo_extension") {
    const contract = await loadCurrentContract(context, tenantId);
    if (!contract) throw new ItAdminGuardError("subscription_not_found", "This store has no subscription contract.", 409);

    const rawStatus = String(contract.status ?? "").toLowerCase();
    if (["cancelled", "suspended", "trial"].includes(rawStatus)) {
      throw new ItAdminGuardError(
        "promo_extension_not_allowed",
        "สิทธิ์พิเศษใช้ได้กับแพ็กเกจใช้งาน/หมดอายุเท่านั้น หากถูกระงับหรือยกเลิกให้แก้สถานะสัญญาก่อน",
        409
      );
    }

    const promoUnit = cleanText(input.promo_unit, 10);
    const promoValue = Math.trunc(Number(input.promo_value ?? 0));
    if (promoUnit !== "days" && promoUnit !== "months") {
      throw new ItAdminGuardError("invalid_promo_unit", "promo_unit must be days or months.", 422);
    }
    const maxValue = promoUnit === "days" ? 365 : 12;
    if (!Number.isFinite(promoValue) || promoValue < 1 || promoValue > maxValue) {
      throw new ItAdminGuardError("invalid_promo_value", `Promotion value must be between 1 and ${maxValue}.`, 422);
    }

    const reason = optionalText(input.admin_reason, 600);
    if (!reason || reason.length < 4) {
      throw new ItAdminGuardError(
        "promo_reason_required",
        "กรุณาระบุเหตุผลการให้สิทธิ์พิเศษอย่างน้อย 4 ตัวอักษร เพื่อบันทึก Audit",
        422
      );
    }

    const currentEndMs = contract.ended_at ? Date.parse(contract.ended_at) : Number.NaN;
    const nowMs = Date.parse(now);
    const baseIso = Number.isFinite(currentEndMs) && currentEndMs > nowMs ? contract.ended_at as string : now;
    const newEndIso = addPromoExtension(baseIso, promoUnit, promoValue);
    const contractMetadata = asRecord(contract.metadata);
    const existingHistory = Array.isArray(contractMetadata.it_promo_extensions)
      ? contractMetadata.it_promo_extensions.slice(-19)
      : [];
    const grant = {
      unit: promoUnit,
      value: promoValue,
      reason,
      granted_at: now,
      granted_by: context.auth.userId,
      previous_end_at: contract.ended_at,
      extension_base_at: baseIso,
      new_end_at: newEndIso,
      settlement_rows_unchanged: true,
      receipt_rows_unchanged: true
    };
    const changes: JsonRecord = {
      status: "active",
      ended_at: newEndIso,
      metadata: {
        ...contractMetadata,
        it_promo_extensions: [...existingHistory, grant],
        last_it_promo_extension: grant
      },
      updated_at: now
    };

    const contractUpdate = await context.supabase.from("tenant_subscription_contracts")
      .update(changes).eq("id", contract.id).eq("tenant_id", tenantId);
    if (contractUpdate.error) throw new Error(`promo_contract_update_failed:${contractUpdate.error.message}`);

    const lifecycle = await loadLifecycle(context, tenantId);
    if (lifecycle) {
      const lifecycleMetadata = asRecord(lifecycle.metadata);
      await updateLifecycle(context, tenantId, {
        lifecycle_status: "active",
        current_package_started_at: lifecycle.current_package_started_at ?? contract.started_at,
        subscription_expires_at: newEndIso,
        access_locked: false,
        lock_reason: null,
        metadata: {
          ...lifecycleMetadata,
          last_it_promo_extension: grant
        }
      });
    }

    invalidateTenantFeatureGateCache(tenantId);
    await audit(
      context,
      tenantId,
      "tenant_promo_extension_granted",
      "tenant_subscription_contracts",
      contract.id,
      asRecord(contract),
      asRecord(changes),
      {
        promo_unit: promoUnit,
        promo_value: promoValue,
        admin_reason: reason,
        previous_end_at: contract.ended_at,
        new_end_at: newEndIso,
        settlement_rows_unchanged: true,
        receipt_rows_unchanged: true
      }
    );
  }

  if (action === "update_custom_package_terms") {
    const customPackage = await context.supabase.from("subscription_packages")
      .select(PACKAGE_SELECT)
      .eq("code","custom").eq("is_active",true).eq("status","active")
      .maybeSingle<PackageRow>();
    if (customPackage.error) throw new Error(`custom_package_query_failed:${customPackage.error.message}`);
    if (!customPackage.data) throw new ItAdminGuardError("custom_package_not_available","ไม่พบแพ็กเกจ CUSTOM ที่เปิดใช้งาน",409);

    const currentResult = await context.supabase.from("tenant_custom_package_terms")
      .select("tenant_id,package_id,status,proposed_billing_interval,monthly_price,yearly_price,monthly_discount_percent,yearly_discount_percent,max_branches,max_devices,max_users,retention_months,max_products,monthly_bill_limit,storage_limit_gb,feature_overrides,notes,version,approved_by,approved_at,created_at,updated_at")
      .eq("tenant_id",tenantId).maybeSingle<CustomTermsRow>();
    if (currentResult.error) throw new Error(`custom_terms_query_failed:${currentResult.error.message}`);
    const current = currentResult.data;

    const readNumber = (value: unknown, fallback: number, min: number, max: number, label: string) => {
      const parsed = Number(value ?? fallback);
      if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
        throw new ItAdminGuardError("custom_terms_invalid", `${label} ไม่ถูกต้อง`, 422);
      }
      return parsed;
    };
    const monthlyPrice = readNumber(input.custom_monthly_price, Number(current?.monthly_price ?? 0), 0, 10_000_000, "ราคารายเดือน");
    const yearlyPrice = readNumber(input.custom_yearly_price, Number(current?.yearly_price ?? 0), 0, 100_000_000, "ราคารายปี");
    const monthlyDiscount = readNumber(input.custom_monthly_discount_percent, Number(current?.monthly_discount_percent ?? 0), 0, 100, "ส่วนลดรายเดือน");
    const yearlyDiscount = readNumber(input.custom_yearly_discount_percent, Number(current?.yearly_discount_percent ?? 0), 0, 100, "ส่วนลดรายปี");
    // This is a proposed cycle, not an instruction to modify the live contract.
    const proposedBilling = input.custom_proposed_billing_interval === undefined
      ? current?.proposed_billing_interval ?? null
      : requireBillingCycle(input.custom_proposed_billing_interval);
    const discountedMonthly = discountedAmount(monthlyPrice, monthlyDiscount);
    const discountedYearly = discountedAmount(yearlyPrice, yearlyDiscount);
    if (proposedBilling === "monthly" && discountedMonthly <= 0 && discountedYearly > 0) {
      throw new ItAdminGuardError("custom_cycle_price_missing", "ข้อเสนอรายเดือนต้องมีราคาต่อเดือนหลังหักส่วนลดมากกว่า 0 กรุณาเลือกรายปี", 422);
    }
    if (proposedBilling === "yearly" && discountedYearly <= 0 && discountedMonthly > 0) {
      throw new ItAdminGuardError("custom_cycle_price_missing", "ข้อเสนอรายปีต้องมีราคาต่อปีหลังหักส่วนลดมากกว่า 0 กรุณาเลือกรายเดือน", 422);
    }
    const maxBranches = Math.trunc(readNumber(input.custom_max_branches, current?.max_branches ?? 1, 1, 2_000_000_000, "จำนวนสาขา"));
    const maxDevices = Math.trunc(readNumber(input.custom_max_devices, current?.max_devices ?? 1, 1, 2_000_000_000, "จำนวนเครื่องขาย"));
    const maxUsers = Math.trunc(readNumber(input.custom_max_users, current?.max_users ?? 1, 1, 2_000_000_000, "จำนวนผู้ใช้งาน"));
    const retentionMonths = Math.trunc(readNumber(input.custom_retention_months, current?.retention_months ?? 6, 1, 120, "ระยะเก็บข้อมูล"));

    const nullablePositiveInt = (value: unknown, fallback: number | null, max: number) => {
      if (value === null) return null;
      if (value === undefined) return fallback;
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed < 1 || parsed > max) {
        throw new ItAdminGuardError("custom_terms_invalid","โควตาเพิ่มเติมไม่ถูกต้อง",422);
      }
      return Math.trunc(parsed);
    };
    const nullablePositive = (value: unknown, fallback: number | null, max: number) => {
      if (value === null) return null;
      if (value === undefined) return fallback;
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed <= 0 || parsed > max) {
        throw new ItAdminGuardError("custom_terms_invalid","Storage ไม่ถูกต้อง",422);
      }
      return Number(parsed.toFixed(2));
    };

    const activeBranches = await context.supabase.from("branches")
      .select("id",{count:"exact",head:true}).eq("tenant_id",tenantId).eq("is_active",true);
    const activeDevices = await context.supabase.from("branch_devices")
      .select("id",{count:"exact",head:true}).eq("tenant_id",tenantId).eq("is_active",true).eq("status","active");
    const roleUsers = await context.supabase.from("user_branch_roles").select("user_id").eq("tenant_id",tenantId);
    if (activeBranches.error || activeDevices.error || roleUsers.error) throw new Error("custom_terms_usage_check_failed");
    const userCount = new Set((roleUsers.data ?? []).map((row) => String(row.user_id))).size;
    if (maxBranches < Number(activeBranches.count ?? 0) || maxDevices < Number(activeDevices.count ?? 0) || maxUsers < userCount) {
      throw new ItAdminGuardError("custom_terms_below_usage","โควตาใหม่ต้องไม่น้อยกว่าจำนวนที่ร้านใช้งานอยู่",409);
    }

    const catalog = await context.supabase.from("package_feature_catalog")
      .select("code").eq("is_active",true).returns<Array<{code:string}>>();
    if (catalog.error) throw new Error(`feature_catalog_query_failed:${catalog.error.message}`);
    const allowedCodes = new Set((catalog.data ?? []).map((row)=>row.code));
    const featureOverrides: Record<string,boolean> = {};
    for (const [code,enabled] of Object.entries(input.custom_feature_overrides ?? current?.feature_overrides ?? {})) {
      if (allowedCodes.has(code) && typeof enabled === "boolean") featureOverrides[code]=enabled;
    }

    const payload = {
      tenant_id: tenantId,
      package_id: customPackage.data.id,
      status: "draft",
      proposed_billing_interval: proposedBilling,
      monthly_price: Number(monthlyPrice.toFixed(2)),
      yearly_price: Number(yearlyPrice.toFixed(2)),
      monthly_discount_percent: Number(monthlyDiscount.toFixed(2)),
      yearly_discount_percent: Number(yearlyDiscount.toFixed(2)),
      max_branches: maxBranches,
      max_devices: maxDevices,
      max_users: maxUsers,
      retention_months: retentionMonths,
      max_products: nullablePositiveInt(input.custom_max_products,current?.max_products ?? null,10_000_000),
      monthly_bill_limit: nullablePositiveInt(input.custom_monthly_bill_limit,current?.monthly_bill_limit ?? null,100_000_000),
      storage_limit_gb: nullablePositive(input.custom_storage_limit_gb,current?.storage_limit_gb == null ? null : Number(current.storage_limit_gb),1_000_000),
      feature_overrides: featureOverrides,
      notes: optionalText(input.custom_notes,1000),
      approved_by: null,
      approved_at: null,
      updated_at: now
    };
    const saved = await context.supabase.from("tenant_custom_package_terms")
      .upsert(payload,{onConflict:"tenant_id"})
      .select("tenant_id,package_id,status,proposed_billing_interval,monthly_price,yearly_price,monthly_discount_percent,yearly_discount_percent,max_branches,max_devices,max_users,retention_months,max_products,monthly_bill_limit,storage_limit_gb,feature_overrides,notes,version,approved_by,approved_at,created_at,updated_at")
      .single<CustomTermsRow>();
    if (saved.error) throw new Error(`custom_terms_save_failed:${saved.error.message}`);

    await audit(context,tenantId,"custom_package_terms_draft_saved","tenant_custom_package_terms",tenantId,
      current ? asRecord(current) : {}, asRecord(saved.data), { package_id: customPackage.data.id });
  }

  if (action === "apply_custom_provisioning_limits") {
    // Explicit IT capacity authorization for the CURRENT CUSTOM contract.
    // Pricing approval, subscription status, billing cycles and bank settlement
    // remain independent; editing a draft must never silently change live limits.
    const contractResult = await context.supabase.from("tenant_subscription_contracts")
      .select("id,package_id,status,max_branches,max_devices,max_users,metadata")
      .eq("tenant_id",tenantId).order("created_at",{ascending:false}).limit(1)
      .maybeSingle<{id:string;package_id:string;status:string;max_branches:number|null;
        max_devices:number|null;max_users:number|null;metadata:Record<string,unknown>|null}>();
    if(contractResult.error)throw new Error("custom_capacity_contract_lookup_failed");
    const contract=contractResult.data;
    if(!contract || !["active","trial"].includes(contract.status))
      throw new ItAdminGuardError("custom_capacity_contract_inactive",
        "ต้องมีสัญญา CUSTOM ที่ใช้งานหรือทดลองอยู่ก่อนกำหนดโควตา",409);
    const pkg=await context.supabase.from("subscription_packages")
      .select("code").eq("id",contract.package_id).maybeSingle<{code:string}>();
    if(pkg.error)throw new Error("custom_capacity_package_lookup_failed");
    if(pkg.data?.code!=="custom")
      throw new ItAdminGuardError("custom_capacity_package_required",
        "กำหนดโควตาโดยตรงได้เฉพาะร้านที่ใช้แพ็กเกจ CUSTOM จริง",409);
    const terms=await context.supabase.from("tenant_custom_package_terms")
      .select("tenant_id,package_id,max_branches,max_devices,max_users,version,status")
      .eq("tenant_id",tenantId).eq("package_id",contract.package_id)
      .maybeSingle<{tenant_id:string;package_id:string;max_branches:number;
        max_devices:number;max_users:number;version:number;status:string}>();
    if(terms.error)throw new Error("custom_capacity_terms_lookup_failed");
    if(!terms.data)throw new ItAdminGuardError("custom_capacity_terms_missing",
      "ต้องบันทึกร่างจำนวนสาขา เครื่องขาย และผู้ใช้งานก่อน",409);
    const limits=terms.data;
    if(![limits.max_branches,limits.max_devices,limits.max_users].every(
      v=>Number.isSafeInteger(v)&&v>=1&&v<=2_000_000_000))
      throw new ItAdminGuardError("custom_capacity_terms_invalid","โควตา CUSTOM ต้องเป็นจำนวนเต็มบวก",422);
    const [branches,devices,roles]=await Promise.all([
      context.supabase.from("branches").select("id",{head:true,count:"exact"})
        .eq("tenant_id",tenantId).eq("is_active",true),
      context.supabase.from("branch_devices").select("id",{head:true,count:"exact"})
        .eq("tenant_id",tenantId).eq("status","active"),
      context.supabase.from("user_branch_roles").select("user_id").eq("tenant_id",tenantId)
    ]);
    if(branches.error||devices.error||roles.error)
      throw new Error("custom_capacity_usage_lookup_failed");
    const userCount=new Set((roles.data??[]).map(x=>String(x.user_id))).size;
    if(limits.max_branches<Number(branches.count??0)||
       limits.max_devices<Number(devices.count??0)||limits.max_users<userCount)
      throw new ItAdminGuardError("custom_capacity_below_usage",
        "โควตาใหม่ต้องไม่ต่ำกว่าการใช้งานจริง",409);
    const approvedCapacity={
      max_branches:limits.max_branches,max_devices:limits.max_devices,
      max_users:limits.max_users,terms_version:limits.version,
      approved_at:now,approved_by:context.auth.userId
    };
    const metadata={...asRecord(contract.metadata),
      it_approved_custom_limits:approvedCapacity};
    // Supabase's CUSTOM-contract trigger validates and copies these explicit
    // IT-authorized limits onto enforceQuota's actual contract fields.
    const updated=await context.supabase.from("tenant_subscription_contracts")
      .update({metadata,updated_at:now}).eq("id",contract.id).eq("tenant_id",tenantId)
      .eq("package_id",contract.package_id).in("status",["active","trial"])
      .select("id,max_branches,max_devices,max_users").maybeSingle<{
        id:string;max_branches:number;max_devices:number;max_users:number}>();
    if(updated.error)throw new Error("custom_capacity_contract_update_failed:"+updated.error.message);
    if(!updated.data||updated.data.max_branches!==limits.max_branches||
       updated.data.max_devices!==limits.max_devices||updated.data.max_users!==limits.max_users)
      throw new Error("custom_capacity_trigger_mismatch");
    invalidateTenantFeatureGateCache(tenantId);
    await audit(context,tenantId,"custom_provisioning_limits_applied",
      "tenant_subscription_contracts",contract.id,
      {max_branches:contract.max_branches,max_devices:contract.max_devices,
        max_users:contract.max_users},
      {max_branches:updated.data.max_branches,max_devices:updated.data.max_devices,
        max_users:updated.data.max_users,terms_version:limits.version},
      {price_approval:false,subscription_settlement:false});
  }

  if (action === "approve_custom_terms_draft") {
    // Approves a quotation for any tenant, even while on a standard package.
    // This is NOT a package activation, payment instruction or live contract update.
    const selectedPackage = await context.supabase.from("subscription_packages")
      .select("id").eq("code", "custom").eq("is_active", true).eq("status", "active").maybeSingle();
    if (selectedPackage.error) throw selectedPackage.error;
    if (!selectedPackage.data) throw new ItAdminGuardError("custom_package_not_available", "CUSTOM is not active.", 409);
    const draft = await context.supabase.from("tenant_custom_package_terms")
      .select("tenant_id,package_id,status,proposed_billing_interval,monthly_price,yearly_price,monthly_discount_percent,yearly_discount_percent,max_branches,max_devices,max_users,version")
      .eq("tenant_id", tenantId).eq("package_id", selectedPackage.data.id)
      .maybeSingle<CustomTermsRow>();
    if (draft.error) throw draft.error;
    if (!draft.data || draft.data.status !== "draft") {
      throw new ItAdminGuardError("custom_draft_required", "กรุณาบันทึกร่าง CUSTOM ก่อนอนุมัติข้อเสนอ", 409);
    }
    const cycle = draft.data.proposed_billing_interval ??
      (customTermsAmount(draft.data, "monthly") > 0 ? "monthly" : "yearly");
    const amount = customTermsAmount(draft.data, cycle);
    if (amount <= 0) throw new ItAdminGuardError("custom_price_required", "ข้อเสนอ CUSTOM ต้องมีราคาตามรอบบิลมากกว่า 0", 422);
    const [branches, devices, roles, pending] = await Promise.all([
      context.supabase.from("branches").select("id", { count: "exact", head: true }).eq("tenant_id", tenantId).eq("is_active", true),
      context.supabase.from("branch_devices").select("id", { count: "exact", head: true }).eq("tenant_id", tenantId).eq("is_active", true).eq("status", "active"),
      context.supabase.from("user_branch_roles").select("user_id").eq("tenant_id", tenantId),
      context.supabase.from("tenant_subscription_payment_requests").select("id", { count: "exact", head: true })
        .eq("tenant_id", tenantId).in("status", ["pending", "under_review"])
    ]);
    for (const result of [branches, devices, roles, pending]) if (result.error) throw result.error;
    if ((pending.count ?? 0) > 0) throw new ItAdminGuardError("payment_request_pending", "มีคำขอชำระเงินรออยู่ ให้ดำเนินการผ่านคำขอนั้นก่อน", 409);
    const assignedUsers = new Set((roles.data ?? []).map(r => r.user_id)).size;
    if ((branches.count ?? 0) > draft.data.max_branches ||
      (devices.count ?? 0) > draft.data.max_devices || assignedUsers > draft.data.max_users) {
      throw new ItAdminGuardError("custom_terms_below_usage", "โควตาต้องไม่ต่ำกว่าการใช้งานจริงของร้าน", 409);
    }
    const updated = await context.supabase.from("tenant_custom_package_terms")
      .update({ status: "approved", approved_by: context.auth.userId, approved_at: now, updated_at: now })
      .eq("tenant_id", tenantId).eq("package_id", selectedPackage.data.id)
      .eq("status", "draft").eq("version", draft.data.version)
      .select("version,status,proposed_billing_interval").maybeSingle();
    if (updated.error) throw updated.error;
    if (!updated.data) throw new ItAdminGuardError("custom_draft_changed", "ร่าง CUSTOM เปลี่ยนแปลง กรุณาโหลดหน้าใหม่", 409);
    await audit(context, tenantId, "custom_terms_quotation_approved", "tenant_custom_package_terms", tenantId,
      { status: draft.data.status, version: draft.data.version },
      { status: "approved", version: updated.data.version, proposed_billing_interval: cycle },
      { package_id: selectedPackage.data.id, amount, billing_cycle: cycle, no_payment_created: true });
    // Contract, quotas, payment requests, settlements and receipts remain untouched.
  }

  if (action === "approve_custom_package_request") {
    const billingCycle = requireBillingCycle(input.billing_cycle);
    const customPackage = await context.supabase.from("subscription_packages")
      .select(PACKAGE_SELECT).eq("code","custom").eq("is_active",true).eq("status","active")
      .maybeSingle<PackageRow>();
    if (customPackage.error) throw new Error(`custom_package_query_failed:${customPackage.error.message}`);
    if (!customPackage.data) throw new ItAdminGuardError("custom_package_not_available","ไม่พบแพ็กเกจ CUSTOM ที่เปิดใช้งาน",409);

    const termsResult = await context.supabase.from("tenant_custom_package_terms")
      .select("tenant_id,package_id,status,proposed_billing_interval,monthly_price,yearly_price,monthly_discount_percent,yearly_discount_percent,max_branches,max_devices,max_users,retention_months,max_products,monthly_bill_limit,storage_limit_gb,feature_overrides,notes,version,approved_by,approved_at,created_at,updated_at")
      .eq("tenant_id",tenantId).eq("package_id",customPackage.data.id).maybeSingle<CustomTermsRow>();
    if (termsResult.error) throw new Error(`custom_terms_query_failed:${termsResult.error.message}`);
    if (!termsResult.data) throw new ItAdminGuardError("custom_terms_required","กรุณากำหนดรายละเอียด CUSTOM ก่อนอนุมัติ",422);
    const terms = termsResult.data;
    if (terms.proposed_billing_interval && terms.proposed_billing_interval !== billingCycle) {
      throw new ItAdminGuardError("custom_proposal_cycle_mismatch", "รอบบิลที่อนุมัติไม่ตรงกับข้อเสนอ CUSTOM ที่บันทึกไว้ กรุณาตรวจสอบรอบบิล", 409);
    }
    const expectedAmount = customTermsAmount(terms,billingCycle);
    if (expectedAmount <= 0) {
      throw new ItAdminGuardError("custom_price_required",
        billingCycle === "yearly" ? "กรุณาตั้งราคารายปีของ CUSTOM ก่อนอนุมัติ" : "กรุณาตั้งราคารายเดือนของ CUSTOM ก่อนอนุมัติ",422);
    }

    const requestResult = await context.supabase.from("tenant_subscription_payment_requests")
      .select("id,status,requested_package_id,metadata,amount_reported,evidence_url")
      .eq("tenant_id",tenantId).eq("requested_package_id",customPackage.data.id)
      .in("status",["pending","under_review"]).order("created_at",{ascending:false}).limit(1)
      .maybeSingle<{id:string;status:string;requested_package_id:string|null;metadata:Record<string,unknown>|null;amount_reported:number|null;evidence_url:string|null}>();
    if (requestResult.error) throw new Error(`custom_request_query_failed:${requestResult.error.message}`);
    if (!requestResult.data || requestResult.data.metadata?.kind !== "custom_quote_request") {
      throw new ItAdminGuardError("custom_request_not_found","ไม่พบคำขอเปลี่ยนเป็น CUSTOM ที่รอการตกลง",409);
    }
    if (requestResult.data.evidence_url) {
      throw new ItAdminGuardError("custom_request_already_paid","คำขอนี้มีหลักฐานการชำระแล้ว ไม่สามารถแก้เงื่อนไขก่อน Settlement ได้",409);
    }

    const snapshot = customTermsSnapshot(terms);
    const requestMetadata = {
      ...(requestResult.data.metadata ?? {}),
      kind: "payment_notice",
      source: "it_custom_agreement",
      billing_interval: billingCycle,
      expected_amount: expectedAmount,
      custom_terms_snapshot: snapshot,
      custom_terms_version: terms.version,
      custom_agreed_at: now,
      custom_agreed_by: context.auth.userId,
      note: optionalText(input.admin_reason,600) ?? (requestResult.data.metadata?.note ?? "")
    };
    const requestUpdate = await context.supabase.from("tenant_subscription_payment_requests")
      .update({
        status:"pending",
        amount_reported:null,
        evidence_url:null,
        reviewed_at:null,
        reviewed_by:null,
        review_note:null,
        metadata:requestMetadata,
        updated_at:now
      }).eq("id",requestResult.data.id).eq("tenant_id",tenantId);
    if (requestUpdate.error) throw new Error(`custom_request_approval_failed:${requestUpdate.error.message}`);

    const termsUpdate = await context.supabase.from("tenant_custom_package_terms")
      .update({status:"approved",approved_by:context.auth.userId,approved_at:now,updated_at:now})
      .eq("tenant_id",tenantId).eq("package_id",customPackage.data.id);
    if (termsUpdate.error) throw new Error(`custom_terms_approval_failed:${termsUpdate.error.message}`);

    const lifecycle = await loadLifecycle(context,tenantId);
    if (lifecycle) {
      const lifecycleMetadata = asRecord(lifecycle.metadata);
      await updateLifecycle(context,tenantId,{
        metadata:{...lifecycleMetadata,sales_retention_months:terms.retention_months,custom_terms_version:terms.version}
      });
    }

    const overrides = terms.feature_overrides ?? {};
    const existingFeatures = await context.supabase.from("tenant_feature_subscriptions")
      .select("id,feature_code,source").eq("tenant_id",tenantId).is("branch_id",null)
      .returns<Array<{id:string;feature_code:string;source:string}>>();
    if (existingFeatures.error) throw new Error(`custom_feature_query_failed:${existingFeatures.error.message}`);
    const existingByCode = new Map((existingFeatures.data ?? []).map((row)=>[row.feature_code,row]));
    for (const row of existingFeatures.data ?? []) {
      if (row.source === "custom_contract" && !Object.prototype.hasOwnProperty.call(overrides,row.feature_code)) {
        const removed = await context.supabase.from("tenant_feature_subscriptions").delete().eq("id",row.id);
        if (removed.error) throw new Error(`custom_feature_remove_failed:${removed.error.message}`);
      }
    }
    for (const [featureCode,isEnabled] of Object.entries(overrides)) {
      if (typeof isEnabled !== "boolean") continue;
      const existing = existingByCode.get(featureCode);
      const result = existing
        ? await context.supabase.from("tenant_feature_subscriptions")
            .update({is_enabled:isEnabled,source:"custom_contract",updated_at:now}).eq("id",existing.id)
        : await context.supabase.from("tenant_feature_subscriptions")
            .insert({tenant_id:tenantId,branch_id:null,feature_code:featureCode,is_enabled:isEnabled,source:"custom_contract"});
      if (result.error) throw new Error(`custom_feature_save_failed:${result.error.message}`);
    }

    invalidateTenantFeatureGateCache(tenantId);
    await audit(context,tenantId,"custom_package_request_agreed","tenant_subscription_payment_requests",requestResult.data.id,
      asRecord(requestResult.data),{status:"pending",metadata:requestMetadata},{
        expected_amount:expectedAmount,billing_interval:billingCycle,custom_terms_version:terms.version
      });
  }

  if (action === "revise_trial_package") {
    // A genuine tenant trial may be reassigned as often as IT needs, but this
    // NEVER converts a paid plan, creates a paid cycle, or changes the receipt.
    const requestedPackageId = cleanText(input.package_id, 80);
    const reason = optionalText(input.admin_reason, 600);
    const previous = await loadCurrentContract(context, tenantId);
    if (!previous) {
      throw new ItAdminGuardError("subscription_not_found", "ร้านยังไม่มีสัญญาสำหรับแก้ไข กรุณาสร้างสัญญาผ่านขั้นตอนที่ถูกต้อง", 409);
    }
    const [lifecycle, packages, requests, settled, overlaps] = await Promise.all([
      loadLifecycle(context, tenantId),
      context.supabase.from("subscription_packages").select(PACKAGE_SELECT)
        .eq("id", requestedPackageId).eq("is_active", true).eq("status", "active")
        .maybeSingle<PackageRow>(),
      context.supabase.from("tenant_subscription_payment_requests").select("id")
        .eq("tenant_id", tenantId).in("status", ["pending", "under_review"])
        .limit(1),
      context.supabase.from("tenant_subscription_receipts").select("id")
        .eq("tenant_id", tenantId).gte("issued_at", previous.created_at).limit(1),
      context.supabase.from("tenant_subscription_contracts").select("id,status,started_at,ended_at")
        .eq("tenant_id", tenantId).in("status", ["trial", "active"])
    ]);
    if (packages.error || requests.error || settled.error || overlaps.error) {
      throw new ItAdminGuardError("trial_package_check_unavailable",
        "ไม่สามารถตรวจสอบแพ็กเกจ ประวัติชำระเงิน หรือสัญญาได้ กรุณาลองใหม่", 503);
    }
    const meta = asRecord(lifecycle?.metadata);
    const conflict = summarizeContractIntegrity(overlaps.data ?? []);
    const decision = decideTrialPackageRevision({
      contractStatus: previous.status,
      currentPackageId: previous.package_id,
      requestedPackageId,
      adminReason: reason,
      hasOpenPaymentRequest: (requests.data ?? []).length > 0,
      prepaidActivationPending: meta.prepaid_activation_state === "pending_trial_completion",
      hasSettledTrialPayment: (settled.data ?? []).length > 0,
      hasContractConflict: conflict.has_conflict || conflict.has_invalid_dates ||
        (overlaps.data ?? []).some(row =>
          row.id !== previous.id && (row.status === "active" || row.status === "trial") &&
          (!row.ended_at || Date.parse(row.ended_at) > Date.now()))
    });
    if (!decision.allowed) {
      throw new ItAdminGuardError(decision.code, decision.message, 409);
    }
    const selected = packages.data;
    if (!selected) {
      throw new ItAdminGuardError("package_not_available", "แพ็กเกจนี้ไม่ได้เปิดใช้งานในระบบ IT", 422);
    }
    if (tenant.package_id !== previous.package_id) {
      throw new ItAdminGuardError("tenant_contract_package_mismatch",
        "พบแพ็กเกจร้านไม่ตรงกับสัญญาปัจจุบัน กรุณาตรวจสอบข้อมูลก่อนเปลี่ยน", 409);
    }
    let customTerms: CustomTermsRow | null = null;
    if (selected.code === "custom" || selected.quota_mode === "custom") {
      const custom = await context.supabase.from("tenant_custom_package_terms")
        .select("tenant_id,package_id,status,proposed_billing_interval,monthly_price,yearly_price,monthly_discount_percent,yearly_discount_percent,max_branches,max_devices,max_users,retention_months,max_products,monthly_bill_limit,storage_limit_gb,feature_overrides,notes,version,approved_by,approved_at,created_at,updated_at")
        .eq("tenant_id", tenantId).eq("package_id", selected.id)
        .in("status", ["approved", "active"]).maybeSingle<CustomTermsRow>();
      if (custom.error) throw new Error("trial_custom_terms_lookup_failed:" + custom.error.message);
      if (!custom.data) {
        throw new ItAdminGuardError("trial_custom_terms_required",
          "ต้องอนุมัติรายละเอียดแพ็กเกจ CUSTOM ของร้านก่อนเลือกทดลอง", 422);
      }
      customTerms = custom.data;
    }
    const isYearly = previous.billing_interval === "yearly";
    if (isYearly && !customTerms && Number(selected.yearly_price ?? 0) <= 0) {
      throw new ItAdminGuardError("yearly_price_not_configured",
        "แพ็กเกจใหม่ไม่มีราคาต่อปี กรุณาแก้รอบสัญญาให้เป็นรายเดือนก่อนเปลี่ยน", 422);
    }
    const maxBranches = Math.max(1, Number(customTerms?.max_branches ?? selected.max_branches ?? 1));
    const maxDevices = Math.max(1, Number(customTerms?.max_devices ?? selected.max_devices ?? 1));
    const maxUsers = Math.max(1, Number(customTerms?.max_users ?? selected.max_users ?? 1));
    const metadata = { ...asRecord(previous.metadata) };
    delete metadata.sales_modes; // Never inherit modes from an unrelated package.
    metadata.last_it_trial_package_revision = {
      previous_package_id: previous.package_id,
      next_package_id: requestedPackageId,
      actor_user_id: context.auth.userId,
      reason,
      at: now,
      trial_dates_unchanged: true,
      payment_facts_unchanged: true
    };
    const amount = customTerms
      ? customTermsAmount(customTerms, isYearly ? "yearly" : "monthly")
      : packageAmount(selected, isYearly ? "yearly" : "monthly");
    const changes = {
      package_id: requestedPackageId,
      amount_per_cycle: amount,
      max_branches: maxBranches,
      branch_limit: maxBranches,
      max_devices: maxDevices,
      terminal_limit_per_branch: maxDevices,
      max_users: maxUsers,
      metadata,
      updated_at: now
    };
    // Guard against a concurrently settled or replaced contract. A failure to
    // update the tenants pointer is compensated before returning an error.
    const revised = await context.supabase.from("tenant_subscription_contracts")
      .update(changes).eq("id", previous.id).eq("tenant_id", tenantId)
      .eq("status", "trial").eq("package_id", previous.package_id)
      .select("id").maybeSingle<{ id: string }>();
    if (revised.error || !revised.data) {
      throw new ItAdminGuardError("trial_contract_concurrent_change",
        "สัญญาถูกเปลี่ยนระหว่างบันทึก กรุณารีเฟรชและตรวจสอบสถานะอีกครั้ง", 409);
    }
    const pointed = await context.supabase.from("tenants")
      .update({ package_id: requestedPackageId, updated_at: now })
      .eq("id", tenantId).eq("package_id", previous.package_id)
      .select("id").maybeSingle<{ id: string }>();
    if (pointed.error || !pointed.data) {
      const rollback = await context.supabase.from("tenant_subscription_contracts")
        .update({
          package_id: previous.package_id,
          amount_per_cycle: previous.amount_per_cycle,
          max_branches: previous.max_branches, branch_limit: previous.branch_limit,
          max_devices: previous.max_devices, terminal_limit_per_branch: previous.terminal_limit_per_branch,
          max_users: previous.max_users, metadata: previous.metadata
        })
        .eq("tenant_id", tenantId).eq("id", previous.id).eq("status", "trial")
        .eq("package_id", requestedPackageId)
        .select("id").maybeSingle<{ id: string }>();
      if (rollback.error || !rollback.data) {
        console.error("[trial-package] urgent manual reconciliation required", {
          tenantId, contractId: previous.id, message: rollback.error?.message ?? "rollback_row_not_found"
        });
        throw new ItAdminGuardError("trial_package_reconciliation_required",
          "พบข้อมูลแพ็กเกจไม่ตรงกัน กรุณาให้ฝ่าย IT ตรวจสอบก่อนทำรายการซ้ำ", 503);
      }
      throw new ItAdminGuardError("trial_package_pointer_not_saved",
        "บันทึกแพ็กเกจไม่สำเร็จและย้อนการเปลี่ยนแปลงแล้ว กรุณารีเฟรชข้อมูล", 409);
    }
    invalidateTenantFeatureGateCache(tenantId);
    await audit(context, tenantId, "it_trial_package_revised", "tenant_subscription_contracts",
      previous.id, asRecord(previous), asRecord(changes), {
        old_package_id: previous.package_id,
        new_package_id: requestedPackageId,
        admin_reason: reason,
        status_unchanged: "trial",
        payment_facts_unchanged: true
      });
    return loadTenantControlCenter(context, tenantId);
  }

  if (action === "change_package") {
    if (!["it_admin", "it_support"].includes(String(context.profile.platform_role)) || !await getItQaMode(context, tenantId)) {
      throw new ItAdminGuardError("paid_activation_requires_settlement",
        "ร้านลูกค้าทั่วไปต้องเปลี่ยนแพ็กเกจผ่านการตรวจรับชำระเงินจริง", 409);
    }
    // QA package changes create a ZERO-VALUE contract (never a financial
    // settlement, billing cycle, bank verification, or official receipt).
    const packageId = cleanText(input.package_id, 80);
    const selected = await context.supabase.from("subscription_packages").select(PACKAGE_SELECT)
      .eq("id", packageId).eq("is_active", true).eq("status", "active")
      .maybeSingle<PackageRow>();
    if (selected.error) throw selected.error;
    if (!selected.data) throw new ItAdminGuardError("package_not_found", "Package not found.", 404);
    const previous = await loadCurrentContract(context, tenantId);
    // Package downgrades must not silently hide a previously approved mode.
    // IT must first choose the modes that fit the destination tier.
    const previousModes = normalizeRequestedPosSalesModes(asRecord(previous?.metadata).sales_modes);
    const previousModeCount = Object.values(previousModes).filter(Boolean).length;
    const previousModeIssue = getSalesModeSelectionError(previousModes, selected.data.code, selected.data.metadata);
    if (previousModeCount > 0 &&
        (previousModeIssue === "sales_mode_limit_exceeded" || previousModeIssue === "optical_mode_requires_custom" || previousModeIssue === "retail_wholesale_requires_custom")) {
      throw new ItAdminGuardError(previousModeIssue,
        "โหมดขายเดิมไม่รองรับแพ็กเกจใหม่ กรุณาปรับโหมดที่เปิดใช้งานก่อนเปลี่ยนแพ็กเกจ", 422);
    }
    const metadata = {
      it_internal_test_contract: true, package_change_by: context.auth.userId,
      package_change_at: now, simulated_package_code: selected.data.code,
      sales_modes: asRecord(previous?.metadata).sales_modes ?? undefined
    };
    const recorded = await context.supabase.from("tenant_subscription_contracts").insert({
      tenant_id: tenantId, package_id: selected.data.id, contract_type: "saas",
      billing_interval: "monthly", deployment_mode: "cloud",
      status: "active", amount_per_cycle: 0, currency: "THB",
      auto_renew: false, started_at: now, ended_at: null,
      branch_limit: Math.max(1, selected.data.max_branches ?? 1),
      terminal_limit_per_branch: Math.max(1, selected.data.max_devices ?? 1),
      metadata
    }).select("id").single<{ id: string }>();
    if (recorded.error || !recorded.data) throw recorded.error ?? new Error("it_test_package_contract_failed");
    const tenantUpdate = await context.supabase.from("tenants")
      .update({ package_id: packageId, updated_at: now }).eq("id", tenantId);
    if (tenantUpdate.error) throw tenantUpdate.error;
    await updateLifecycle(context, tenantId, {
      lifecycle_status: "active", access_locked: false, lock_reason: null,
      subscription_expires_at: null
    });
    invalidateTenantFeatureGateCache(tenantId);
    await audit(context, tenantId, "internal_test_package_changed", "tenant_subscription_contracts",
      recorded.data.id, { previous_package_id: previous?.package_id ?? null },
      { package_id: packageId, test_only: true, amount_per_cycle: 0 },
      { excludes_real_payment_settlement: true, package_code: selected.data.code });
    return loadTenantControlCenter(context, tenantId);
  }

  if (action === "prepare_paid_package") {
    const packageId = cleanText(input.package_id, 80);
    if (!packageId) throw new ItAdminGuardError("package_id_required", "package_id is required.", 422);
    const billingCycle = requireBillingCycle(input.billing_cycle);
    const packageResult = await context.supabase
      .from("subscription_packages")
      .select(PACKAGE_SELECT)
      .eq("id", packageId)
      .eq("is_active", true)
      .eq("status", "active")
      .maybeSingle<PackageRow>();
    if (packageResult.error) throw new Error(`package_query_failed:${packageResult.error.message}`);
    if (!packageResult.data) throw new ItAdminGuardError("package_not_available", "Selected package is not available.", 409);

    let customTermsForPayment: CustomTermsRow | null = null;
    let expectedAmount = packageAmount(packageResult.data, billingCycle);
    if (packageResult.data.quota_mode === "custom" || packageResult.data.code === "custom") {
      const customTerms = await context.supabase.from("tenant_custom_package_terms")
        .select("tenant_id,package_id,status,proposed_billing_interval,monthly_price,yearly_price,monthly_discount_percent,yearly_discount_percent,max_branches,max_devices,max_users,retention_months,max_products,monthly_bill_limit,storage_limit_gb,feature_overrides,notes,version,approved_by,approved_at,created_at,updated_at")
        .eq("tenant_id",tenantId).eq("package_id",packageId)
        .in("status",["approved","active"]).maybeSingle<CustomTermsRow>();
      if (customTerms.error) throw new Error(`custom_terms_query_failed:${customTerms.error.message}`);
      if (!customTerms.data) {
        throw new ItAdminGuardError("custom_terms_required","กรุณากำหนดและอนุมัติรายละเอียด CUSTOM ของร้านก่อนสร้างรายการชำระ",422);
      }
      if (customTerms.data.proposed_billing_interval && customTerms.data.proposed_billing_interval !== billingCycle) {
        throw new ItAdminGuardError("custom_proposal_cycle_mismatch", "รอบบิลไม่ตรงกับข้อเสนอ CUSTOM ที่อนุมัติไว้", 409);
      }
      customTermsForPayment = customTerms.data;
      expectedAmount = customTermsAmount(customTerms.data,billingCycle);
    }
    if (!Number.isFinite(expectedAmount) || expectedAmount <= 0) {
      throw new ItAdminGuardError(
        billingCycle === "yearly" ? "yearly_price_not_configured" : "package_price_not_configured",
        billingCycle === "yearly"
          ? "แพ็กเกจนี้ยังไม่มีราคารายปี กรุณาตั้งราคาในระบบ IT ก่อนสร้างรายการชำระ"
          : "แพ็กเกจนี้ยังไม่มีราคาที่พร้อมเรียกเก็บ",
        422
      );
    }

    const existing = await context.supabase
      .from("tenant_subscription_payment_requests")
      .select("id,status,requested_package_id,metadata")
      .eq("tenant_id", tenantId)
      .in("status", ["pending", "under_review"])
      .limit(1)
      .maybeSingle<{ id: string; status: string; requested_package_id: string | null; metadata: Record<string, unknown> | null }>();
    if (existing.error) throw new Error(`subscription_open_request_query_failed:${existing.error.message}`);
    if (existing.data) {
      throw new ItAdminGuardError(
        "open_payment_request_exists",
        "ร้านนี้มีรายการชำระที่กำลังรอตรวจสอบอยู่แล้ว กรุณาเปิดตารางชำระแพ็กเกจเพื่อตรวจสอบรายการเดิม",
        409
      );
    }

    const previous = await loadCurrentContract(context, tenantId);
    // The tenant-specific discount quote is authoritative for IT-prepared
    // renewals of the existing package. Never modify settled bills or an
    // existing pending request and never carry the discount to a new package.
    if (!customTermsForPayment && previous?.package_id === packageId &&
        previous.billing_interval === billingCycle) {
      const dueResult=await context.supabase.rpc("subscription_billing_due_state",{p_tenant_id:tenantId});
      if(dueResult.error)throw new Error("discount_due_lookup_failed:"+dueResult.error.message);
      const nextStart=String((dueResult.data as {next_period_start?:string}|null)?.next_period_start??"");
      if(nextStart) {
        const quote=await context.supabase.rpc("tenant_discount_quote",{
          p_tenant_id:tenantId,p_package_id:packageId,p_start_date:nextStart,
          p_base_amount:previous.amount_per_cycle??expectedAmount
        });
        if(quote.error)throw new Error("tenant_discount_quote_failed:"+quote.error.message);
        const priced=Number((quote.data as {amount_due?:number;percent?:number}|null)?.amount_due);
        const appliedPercent=Number((quote.data as {amount_due?:number;percent?:number}|null)?.percent);
        if(Number.isFinite(priced)&&priced>0&&Number.isFinite(appliedPercent)&&appliedPercent>0){
          expectedAmount=priced;
        }
      }
    }
    const requestType = !previous
      ? "new_subscription"
      : previous.status === "trial"
        ? "trial_conversion"
        : previous.package_id !== packageId
          ? "package_change"
          : "renewal";
    const reason = optionalText(input.admin_reason, 600);
    const requestId = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const metadata = {
      kind: "payment_notice",
      billing_interval: billingCycle,
      expected_amount: expectedAmount,
      source: "it_tenant_control",
      ...(customTermsForPayment ? { source: "it_custom_agreement" } : {}),
      created_by_it: context.auth.userId,
      payer_name: "",
      transfer_reference: "",
      transfer_at: "",
      note: reason ?? "",
      requested_start_date: cleanText(input.start_date, 10) || null,
      auto_renew_requested: typeof input.auto_renew === "boolean" ? input.auto_renew : false,
      receipt_policy: "issue_only_after_verified_settlement",
      ...(customTermsForPayment ? {
        custom_terms_snapshot: customTermsSnapshot(customTermsForPayment),
        custom_terms_version: customTermsForPayment.version
      } : {})
    };

    const inserted = await context.supabase
      .from("tenant_subscription_payment_requests")
      .insert({
        id: requestId,
        tenant_id: tenantId,
        requested_package_id: packageId,
        request_type: requestType,
        amount_reported: null,
        currency: "THB",
        evidence_url: null,
        status: "pending",
        metadata
      })
      .select("id")
      .single<{ id: string }>();
    if (inserted.error || !inserted.data) {
      if (inserted.error?.code === "23505") {
        throw new ItAdminGuardError(
          "open_payment_request_exists",
          "ร้านนี้มีรายการชำระที่กำลังรอตรวจสอบอยู่แล้ว กรุณาเปิดตารางชำระแพ็กเกจเพื่อตรวจสอบรายการเดิม",
          409
        );
      }
      throw new Error(`subscription_payment_request_create_failed:${inserted.error?.message ?? "unknown"}`);
    }

    await audit(
      context,
      tenantId,
      "subscription_payment_request_created_by_it",
      "tenant_subscription_payment_requests",
      inserted.data.id,
      {},
      {
        tenant_id: tenantId,
        requested_package_id: packageId,
        request_type: requestType,
        expected_amount: expectedAmount,
        billing_interval: billingCycle,
        status: "pending",
        created_at: createdAt
      },
      {
        package_code: packageResult.data.code,
        package_name: packageResult.data.name,
        first_paid_activation: previous?.status === "trial" || !previous,
        receipt_policy: "automatic_after_verified_settlement"
      }
    );
  }

  if (action === "update_sales_modes") {
    const contract = await loadCurrentContract(context, tenantId);
    if (!contract) throw new ItAdminGuardError("subscription_not_found", "This store has no subscription contract.", 409);
    if (contract.status === "cancelled" || effectiveContractStatus(contract) === "expired") {
      throw new ItAdminGuardError("subscription_closed", "Closed contracts cannot update POS sales modes.", 409);
    }
    // Only exact IT selections are grants. The old fallback enabled five
    // unrelated modes when a partial payload was posted.
    const nextModes = normalizeRequestedPosSalesModes(input.sales_modes);
    const pkg = await context.supabase.from("subscription_packages")
      .select("code,metadata").eq("id", contract.package_id)
      .maybeSingle<{ code: string; metadata: Record<string, unknown> | null }>();
    if (pkg.error) throw pkg.error;
    if (!pkg.data) throw new ItAdminGuardError("package_not_found", "ไม่พบแพ็กเกจปัจจุบัน", 409);
    const validation = getSalesModeSelectionError(nextModes, pkg.data.code, pkg.data.metadata);
    if (validation === "sales_mode_required") {
      throw new ItAdminGuardError(validation, "กรุณาเปิดใช้งานโหมดขายอย่างน้อยหนึ่งโหมด", 422);
    }
    if (validation === "sales_mode_limit_exceeded") {
      throw new ItAdminGuardError(validation,
        "จำนวนโหมดขายเกินสิทธิ์ของแพ็กเกจ กรุณาเลือกโหมดให้ตรงกับแพ็กเกจก่อนบันทึก", 422);
    }
    if (validation === "optical_mode_requires_custom" && !await getItQaMode(context, tenantId)) {
      throw new ItAdminGuardError("optical_custom_only",
        "โหมดร้านแว่นตาเปิดได้เฉพาะ CUSTOM หรือร้านทดสอบ IT", 403);
    }
    if (validation === "recycling_mode_requires_custom") {
      throw new ItAdminGuardError("recycling_custom_only",
        "โหมด Recycling เป็นตัวเลือกที่เปิดให้ลูกค้ารายใดก็ได้ที่ใช้แพ็กเกจ CUSTOM ไม่อนุญาตในแพ็กเกจทั่วไป", 403);
    }
    if (validation === "retail_wholesale_requires_custom" || validation === "retail_wholesale_requires_exclusive_mode") {
      throw new ItAdminGuardError(validation,
        "RW เปิดได้เฉพาะ CUSTOM และต้องเลือกเป็นโหมดขายเดียว", 422);
    }
    // Install the same cashier/stock permissions for ANY selected CUSTOM
    // tenant. Never silently unlock other sales modes or override IT denials.
    const provisioned = pkg.data.code === "custom"
      ? await ensureCustomSalesModePrerequisites(context.supabase, tenantId, nextModes)
      : {menus:[],features:[]};
    const beforeMeta = asRecord(contract.metadata);
    const reason = optionalText(input.admin_reason, 600);
    const changes = {
      updated_at: now,
      metadata: {
        ...beforeMeta,
        sales_modes: nextModes,
        sales_modes_updated_at: now,
        sales_modes_updated_by: context.auth.userId,
        sales_modes_admin_reason: reason
      }
    };
    const { error } = await context.supabase.from("tenant_subscription_contracts").update(changes).eq("id", contract.id).eq("tenant_id", tenantId);
    if (error) throw new Error(`sales_modes_update_failed:${error.message}`);
    invalidateTenantFeatureGateCache(tenantId);
    await audit(context, tenantId, "tenant_sales_modes_updated", "tenant_subscription_contracts", contract.id, asRecord(contract), asRecord(changes), { sales_modes: nextModes, admin_reason: reason, provisioned_custom_dependencies: provisioned });
  }
  if (["suspend_package", "resume_package", "cancel_subscription"].includes(action)) {
    const contract = await loadCurrentContract(context, tenantId);
    if (!contract) throw new ItAdminGuardError("subscription_not_found", "This store has no subscription contract.", 409);
    if (!CONTRACT_STATUSES.has(contract.status)) throw new ItAdminGuardError("invalid_contract_status", "Unsupported contract status.", 409);
    const beforeMeta = asRecord(contract.metadata);
    let nextStatus = contract.status;
    const nextMeta = { ...beforeMeta };
    const changes: JsonRecord = { updated_at: now };
    let customerTitle: string | null = null;
    let customerMessage: string | null = null;

    if (action === "suspend_package") {
      if (!ACTIVE_CONTRACT_STATUSES.includes(contract.status as (typeof ACTIVE_CONTRACT_STATUSES)[number]) || contract.status === "suspended") {
        throw new ItAdminGuardError("subscription_not_suspendable", "Only active or trial subscriptions can be suspended.", 409);
      }
      const reason = cleanText(input.admin_reason, 600);
      const message = cleanText(input.customer_message, 600);
      if (reason.length < 4 || message.length < 4) {
        throw new ItAdminGuardError("suspension_reason_required", "Internal reason and customer message are required.", 422);
      }
      nextStatus = "suspended";
      customerTitle = cleanText(input.customer_title, 120) || "ระบบถูกระงับชั่วคราว";
      customerMessage = message;
      nextMeta.previous_status = contract.status;
      nextMeta.admin_reason = reason;
      nextMeta.customer_title = customerTitle;
      nextMeta.customer_message = customerMessage;
      nextMeta.suspended_at = now;
      nextMeta.suspended_by = context.auth.userId;
    }

    if (action === "resume_package") {
      if (contract.status !== "suspended") {
        throw new ItAdminGuardError("subscription_not_suspended", "Only a suspended subscription can be resumed.", 409);
      }
      const previousStatus = cleanText(nextMeta.previous_status, 20);
      nextStatus = previousStatus === "trial" ? "trial" : "active";
      nextMeta.resumed_at = now;
      nextMeta.resumed_by = context.auth.userId;
      delete nextMeta.customer_title;
      delete nextMeta.customer_message;
      delete nextMeta.admin_reason;
      delete nextMeta.suspended_at;
      delete nextMeta.suspended_by;
    }

    if (action === "cancel_subscription") {
      if (contract.status === "cancelled" || contract.status === "expired") {
        throw new ItAdminGuardError("subscription_already_closed", "Subscription is already closed.", 409);
      }
      const reason = cleanText(input.admin_reason, 600);
      if (reason.length < 4) throw new ItAdminGuardError("cancellation_reason_required", "Cancellation reason is required.", 422);
      nextStatus = "cancelled";
      customerTitle = cleanText(input.customer_title, 120) || "แพ็กเกจสิ้นสุดการใช้งาน";
      customerMessage = cleanText(input.customer_message, 600) || "แพ็กเกจของร้านนี้ถูกยกเลิก กรุณาติดต่อผู้ดูแลระบบ";
      nextMeta.admin_reason = reason;
      nextMeta.customer_title = customerTitle;
      nextMeta.customer_message = customerMessage;
      nextMeta.cancelled_by = context.auth.userId;
      nextMeta.cancelled_at = now;
      changes.ended_at = now;
    }

    changes.status = nextStatus;
    changes.metadata = nextMeta;
    const { error } = await context.supabase.from("tenant_subscription_contracts").update(changes).eq("id", contract.id).eq("tenant_id", tenantId);
    if (error) throw new Error(`subscription_update_failed:${error.message}`);

    const lifecycle = await loadLifecycle(context, tenantId);
    if (lifecycle) {
      const lifecycleMeta = asRecord(lifecycle.metadata);
      if (action === "suspend_package") {
        await updateLifecycle(context, tenantId, {
          lifecycle_status: "suspended",
          access_locked: true,
          lock_reason: "subscription_suspended",
          metadata: { ...lifecycleMeta, pos_notice: { status: "suspended", title: customerTitle, message: customerMessage, updated_at: now } }
        });
      } else if (action === "resume_package") {
        await updateLifecycle(context, tenantId, {
          lifecycle_status: nextStatus === "trial" ? "trial" : "active",
          access_locked: false,
          lock_reason: null,
          metadata: { ...lifecycleMeta, pos_notice: null }
        });
      } else {
        await updateLifecycle(context, tenantId, {
          lifecycle_status: "expired",
          subscription_expires_at: now,
          access_locked: true,
          lock_reason: "subscription_cancelled",
          metadata: { ...lifecycleMeta, pos_notice: { status: "cancelled", title: customerTitle, message: customerMessage, updated_at: now } }
        });
      }
    }

    invalidateTenantFeatureGateCache(tenantId);
    await audit(
      context,
      tenantId,
      action === "suspend_package" ? "tenant_subscription_suspended" : action === "resume_package" ? "tenant_subscription_resumed" : "tenant_subscription_cancelled",
      "tenant_subscription_contracts",
      contract.id,
      asRecord(contract),
      { ...changes, status: nextStatus }
    );
  }

  if (action === "deactivate_store" || action === "reactivate_store") {
    const nextActive = action === "reactivate_store";
    const reason = cleanText(input.admin_reason, 600);
    if (!nextActive && reason.length < 4) {
      throw new ItAdminGuardError("deactivation_reason_required", "Reason is required when deactivating a store.", 422);
    }
    const changes = { is_active: nextActive, updated_at: now };
    const { error } = await context.supabase.from("tenants").update(changes).eq("id", tenantId);
    if (error) throw new Error(`tenant_status_update_failed:${error.message}`);
    await audit(context, tenantId, nextActive ? "tenant_reactivated" : "tenant_deactivated", "tenants", tenantId, asRecord(tenant), asRecord(changes), { admin_reason: reason || null });
  }

  if (action === "delete_store") {
    const accessCode = await loadLatestAccessCode(context, tenantId);
    const confirmationCode = cleanText(input.confirmation_code, 80);
    const expectedCode = accessCode?.access_code ?? tenant.code;
    const reason = cleanText(input.admin_reason, 600);
    if (confirmationCode !== expectedCode) {
      throw new ItAdminGuardError("tenant_delete_confirmation_failed", "Store code confirmation does not match.", 422);
    }
    if (reason.length < 8) {
      throw new ItAdminGuardError("tenant_delete_reason_required", "A detailed deletion reason is required.", 422);
    }
    if (tenant.is_active) {
      throw new ItAdminGuardError("tenant_must_be_inactive", "Deactivate the store before permanent deletion.", 409);
    }
    if (context.auth.platformRole !== "it_support") {
      throw new ItAdminGuardError("tenant_delete_it_support_required", "Only IT Support may finalize a permanent deletion.", 403);
    }

    // This action is also exposed through Store Control. It MUST NOT bypass
    // the retention-window and Device Owner release review queue. The Primary
    // database RPC independently enforces the same checks in one transaction.
    const [reviewLookup, lifecycleLookup] = await Promise.all([
      context.supabase.from("tenant_lifecycle_deletion_reviews")
        .select("review_status,confirmed_at,confirmed_by,service_ended_at,access_grace_until,deletion_review_at,mdm_release_required,mdm_release_completed_at")
        .eq("tenant_id", tenantId).maybeSingle<{
          review_status: string;
          confirmed_at: string | null;
          confirmed_by: string | null;
          service_ended_at: string;
          access_grace_until: string;
          deletion_review_at: string;
          mdm_release_required: boolean;
          mdm_release_completed_at: string | null;
        }>(),
      context.supabase.from("tenant_data_lifecycle")
        .select("access_locked,lock_reason,first_package_started_at,trial_expires_at,subscription_expires_at")
        .eq("tenant_id", tenantId).maybeSingle<{
          access_locked: boolean;
          lock_reason: string | null;
          first_package_started_at: string | null;
          trial_expires_at: string | null;
          subscription_expires_at: string | null;
        }>()
    ]);
    if (reviewLookup.error || lifecycleLookup.error) {
      throw new ItAdminGuardError("tenant_delete_review_unavailable", "Unable to verify deletion approval.", 503);
    }
    const review = reviewLookup.data;
    const lifecycle = lifecycleLookup.data;
    if (!review || review.review_status !== "ready_to_delete" || !review.confirmed_at || !review.confirmed_by) {
      throw new ItAdminGuardError("tenant_delete_review_required", "Approve the deletion in IT > Deletion Reviews first.", 409);
    }
    if (review.mdm_release_required && !review.mdm_release_completed_at) {
      throw new ItAdminGuardError("tenant_delete_mdm_release_required", "Release managed Device Owners before deletion.", 409);
    }
    const nowMs = Date.now();
    if (!Number.isFinite(Date.parse(review.deletion_review_at)) ||
        Date.parse(review.deletion_review_at) > nowMs ||
        !Number.isFinite(Date.parse(review.access_grace_until)) ||
        Date.parse(review.access_grace_until) > nowMs) {
      throw new ItAdminGuardError("tenant_delete_retention_active", "The retention or paid grace window is still active.", 409);
    }
    const currentEnd = lifecycle?.first_package_started_at
      ? lifecycle.subscription_expires_at
      : lifecycle?.trial_expires_at;
    if (!lifecycle || lifecycle.access_locked !== true ||
        lifecycle.lock_reason !== "tenant_deletion_confirmed" ||
        !currentEnd || Date.parse(currentEnd) !== Date.parse(review.service_ended_at)) {
      throw new ItAdminGuardError("tenant_delete_lifecycle_changed", "Store lifecycle changed after approval. Review again.", 409);
    }

    // The database transaction removes all current tenant-scoped primary rows and
    // journals Storage/Auth cleanup. Storage is removed through the Storage API
    // before exclusive Auth identities are deleted, as required by Supabase.
    // Shared users and IT accounts are never removed.
    const { data: deleted, error: deletionError } = await context.supabase.rpc("it_delete_tenant_cascade", {
      p_tenant_id: tenantId,
      p_confirmation_code: confirmationCode,
      p_admin_reason: reason,
      p_actor_user_id: context.auth.userId
    });
    if (deletionError || !deleted?.deleted) {
      const dbCode = String(deletionError?.message ?? "");
      const code = dbCode.match(/tenant_delete_[a-z_]+|tenant_must_be_inactive|tenant_devices_still_online|tenant_not_found/)?.[0];
      const messages: Record<string, string> = {
        tenant_delete_cross_plane_requires_reconciliation: "Store data may be on another database. Reconcile data routing before permanent deletion.",
        tenant_delete_desktop_license_requires_reconciliation: "This store has a separate Desktop license. Resolve the license and its receipts before deleting the store.",
        tenant_delete_unmanaged_table: "A store data table needs a safe deletion rule. Nothing has been deleted.",
        tenant_delete_unmanaged_fk_table: "A store table uses a non-cascade tenant relationship that needs an explicit deletion rule. Nothing has been deleted.",
        tenant_delete_residual_table: "Store data remained after the transactional purge check. The deletion was rolled back.",
        tenant_delete_confirmation_failed: "Store code confirmation does not match.",
        tenant_delete_reason_required: "A detailed deletion reason is required.",
        tenant_devices_still_online: "A device from this store was online within the last 5 minutes.",
        tenant_must_be_inactive: "Deactivate the store before permanent deletion.",
        tenant_not_found: "Store was already removed or could not be found."
      };
      if (code) {
        throw new ItAdminGuardError(code, messages[code] ?? "Store deletion was rolled back. Contact IT with the error code.", 409);
      }
      console.error("[tenant-permanent-delete] atomic transaction failed", {
        tenantId, code: deletionError?.code, message: deletionError?.message
      });
      throw new ItAdminGuardError("tenant_delete_transaction_failed", "Unable to delete all related store data atomically. No store data was removed.", 409);
    }

    const files = (Array.isArray(deleted.storage_objects) ? deleted.storage_objects : []) as Array<{
      bucket: string; path: string
    }>;
    const authUserIds = (Array.isArray(deleted.auth_users_to_delete) ? deleted.auth_users_to_delete : [])
      .map((value: unknown) => String(value ?? "").trim())
      .filter((value: string) => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value));

    let storageCleanupPending = files.length > 0;
    let authCleanupPending = authUserIds.length > 0;
    let authUsersDeleted = 0;

    // Supabase Storage objects must be removed through the Storage API. Do this
    // before Auth deletion so a user-owned object cannot block user cleanup.
    if (storageCleanupPending) {
      try {
        const byBucket = new Map<string, string[]>();
        for (const file of files) {
          if (!file.bucket || !file.path?.startsWith(tenantId + "/")) {
            throw new Error("Invalid tenant-scoped storage path");
          }
          byBucket.set(file.bucket, [...(byBucket.get(file.bucket) ?? []), file.path]);
        }
        for (const [bucket, paths] of byBucket) {
          for (let offset = 0; offset < paths.length; offset += 100) {
            const { error } = await context.supabase.storage.from(bucket).remove(paths.slice(offset, offset + 100));
            if (error) throw error;
          }
        }
        const { error: storageJournalError } = await context.supabase
          .from("it_tenant_deletion_cleanup")
          .update({ storage_completed_at: new Date().toISOString() })
          .eq("tenant_id", tenantId);
        if (storageJournalError) throw storageJournalError;
        storageCleanupPending = false;
      } catch (cleanupError) {
        console.error("[tenant-permanent-delete] storage cleanup pending", {
          tenantId, message: cleanupError instanceof Error ? cleanupError.message : "unknown"
        });
      }
    }

    // Only exclusive tenant users are journaled by the database function.
    // Treat an already-missing Auth user as idempotent success for retries.
    if (!storageCleanupPending && authCleanupPending) {
      try {
        for (const userId of authUserIds) {
          const result = await context.supabase.auth.admin.deleteUser(userId);
          if (result.error && !/not found/i.test(String(result.error.message ?? ""))) {
            throw result.error;
          }
          if (!result.error) authUsersDeleted += 1;
        }
        const { error: authJournalError } = await context.supabase
          .from("it_tenant_deletion_cleanup")
          .update({ auth_users_completed_at: new Date().toISOString() })
          .eq("tenant_id", tenantId);
        if (authJournalError) throw authJournalError;
        authCleanupPending = false;
      } catch (cleanupError) {
        console.error("[tenant-permanent-delete] auth cleanup pending", {
          tenantId, message: cleanupError instanceof Error ? cleanupError.message : "unknown"
        });
      }
    }

    if (!storageCleanupPending && !authCleanupPending) {
      const completedAt = new Date().toISOString();
      const { error: cleanupError } = await context.supabase
        .from("it_tenant_deletion_cleanup")
        .update({ status: "complete", completed_at: completedAt })
        .eq("tenant_id", tenantId)
        .eq("status", "pending");
      if (cleanupError) {
        console.error("[tenant-permanent-delete] cleanup journal completion failed", {
          tenantId, message: cleanupError.message
        });
      }
    }

    invalidateTenantFeatureGateCache(tenantId);
    const snapshot = { store_code: expectedCode, internal_code: tenant.code, name: tenant.name, deleted_at: now };
    await audit(context, undefined, "tenant_permanently_deleted", "tenants", tenantId, asRecord(tenant), {}, {
      ...snapshot, admin_reason: reason, deleted_tenant_id: tenantId,
      auth_users_deleted: authUsersDeleted,
      shared_users_preserved: deleted.shared_users_preserved,
      storage_cleanup_pending: storageCleanupPending,
      auth_cleanup_pending: authCleanupPending
    });
    return {
      deleted: true,
      tenant_id: tenantId,
      tenant_code: expectedCode,
      auth_users_deleted: authUsersDeleted,
      shared_users_preserved: deleted.shared_users_preserved,
      storage_cleanup_pending: storageCleanupPending,
      auth_cleanup_pending: authCleanupPending
    };
  }

  return loadTenantControlCenter(context, tenantId);
}
