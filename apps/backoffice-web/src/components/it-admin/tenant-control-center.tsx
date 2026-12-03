"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useItAccess } from "@/components/layout/app-shell";
import { POS_SALES_MODE_KEYS, type PosSalesModeKey, type PosSalesModeView } from "@/lib/pos-sales-modes";
import { useTenantActionConfirm } from "./tenant-action-confirm";
import { TenantPrimaryOwnerCard } from "./tenant-primary-owner-card";
import { TenantSalesSummary } from "./tenant-sales-summary";
import { TenantDailySalesEmailSettings } from "./tenant-daily-sales-email-settings";
import { TenantCashierDevices } from "./tenant-cashier-devices";
import { TenantPosMenuPolicies } from "./tenant-pos-menu-policies";
import { TenantCrmMenuPolicies } from "./tenant-crm-menu-policies";
import { TenantAndroidSecurityPolicy } from "./tenant-android-security-policy";
import { TenantDiscountManager } from "./tenant-discount-manager";
import { TenantNotificationLanguageModal } from "./tenant-notification-language-modal";
import dashboardStyles from "./tenant-control-center-dashboard.module.css";
import styles from "./tenant-directory-console.module.css";

type ApiEnvelope<T> = { data: T | null; error: { code?: string; message?: string } | null };

type Tenant = {
  id: string;
  tenant_code: string;
  store_code?: string;
  internal_code?: string;
  name: string;
  display_name: string | null;
  contact_phone: string | null;
  is_active: boolean;
  logo_url: string | null;
  company_address: string | null;
  package_id?: string | null;
  created_at: string;
  updated_at: string;
};

type Branch = {
  id: string;
  tenant_id: string;
  branch_code: string;
  branch_name: string;
  address: unknown;
  status: string;
  is_active: boolean;
};

type Package = {
  id: string;
  code: string;
  name: string;
  status: string;
  is_active: boolean;
  monthly_price: number | string | null;
  yearly_price: number | string | null;
  monthly_discount_percent?: number | string | null;
  yearly_discount_percent?: number | string | null;
  quota_mode?: string | null;
  max_branches: number | null;
  max_devices: number | null;
  max_users: number | null;
};

type Contract = {
  id: string;
  package_id: string | null;
  billing_cycle: string;
  contract_period?: "trial_7d" | "monthly" | "yearly";
  amount: number | string | null;
  currency: string;
  status: string;
  effective_status?: string;
  auto_renew?: boolean;
  activated_at: string | null;
  start_at: string | null;
  end_at: string | null;
  trial_end_at: string | null;
  cancelled_at: string | null;
  days_remaining?: number | null;
  max_branches?: number | null;
  max_devices?: number | null;
  max_users?: number | null;
  metadata: unknown;
} | null;

type Lifecycle = {
  lifecycle_status: string;
  trial_started_at: string | null;
  trial_expires_at: string | null;
  current_package_started_at: string | null;
  subscription_expires_at: string | null;
  access_locked: boolean;
  lock_reason: string | null;
  metadata?: Record<string, unknown> | null;
} | null;

type ControlData = {
  tenant: Tenant;
  branches: Branch[];
  packages: Package[];
  contract: Contract;
  current_package: Package | null;
  internal_it_test_mode: "full" | "simulate" | null;
  lifecycle?: Lifecycle;
  usage: { active_devices: number; cashier_active: number; assigned_users: number; online_devices_5m: number };
  sales_modes: PosSalesModeView[];
  billing: {
    current_due: {
      kind:string;status:string;payable_now:boolean;days_until_due:number|null;due_at:string|null;
      next_period_start:string|null;next_period_end:string|null;amount_due:number;amount_paid:number;outstanding:number;
      currency:string;billing_interval:string;package_name:string;open_request_status:string|null;
    } | null;
    latest_request: {
      id: string;
      requested_package_id: string | null;
      request_type: string;
      amount_reported: number | string | null;
      currency: string;
      status: string;
      has_evidence: boolean;
      submitted_at: string | null;
      reviewed_at: string | null;
      kind: "payment_notice" | "renewal_intent" | "custom_quote_request";
      billing_interval: "monthly" | "yearly";
      expected_amount: number | null;
      source: string;
    } | null;
    latest_receipt: {
      id: string;
      payment_request_id: string;
      number: string;
      issued_at: string;
      amount: number;
      currency: string;
    } | null;
  };
  custom_package: {
    terms: {
      tenant_id: string;
      package_id: string;
      status: "draft" | "approved" | "active" | "retired";
      monthly_price: number;
      yearly_price: number;
      proposed_billing_interval?: "monthly" | "yearly" | null;
      monthly_discount_percent: number;
      yearly_discount_percent: number;
      effective_monthly_price: number;
      effective_yearly_price: number;
      max_branches: number;
      max_devices: number;
      max_users: number;
      retention_months: number;
      max_products: number | null;
      monthly_bill_limit: number | null;
      storage_limit_gb: number | null;
      feature_overrides: Record<string, boolean> | null;
      notes: string | null;
      version: number;
      approved_at: string | null;
    } | null;
    feature_catalog: Array<{ code: string; name: string; description?: string | null; is_active?: boolean }>;
    has_open_request: boolean;
  };
  pos_notice: { status: string; title: string | null; message: string | null; admin_reason: string | null } | null;
};

type Tab = "overview" | "profile" | "branches" | "cashiers" | "menuPolicies" | "crmMenus" | "androidSecurity" | "salesModes" | "package" | "customPackage" | "salesSummary" | "dailySalesEmail" | "danger";
type BillingCycle = "monthly" | "yearly";
type ContractPeriod = "trial_7d" | "monthly" | "yearly";

const DEFAULT_SALES_MODE_DRAFTS = Object.fromEntries(POS_SALES_MODE_KEYS.map((key) => [key, key !== "retail_wholesale"])) as Record<PosSalesModeKey, boolean>;

function salesModeDraftFromViews(views: PosSalesModeView[] | undefined): Record<PosSalesModeKey, boolean> {
  return Object.fromEntries(POS_SALES_MODE_KEYS.map((key) => [key, views?.find((mode) => mode.key === key)?.enabled ?? (key !== "retail_wholesale")])) as Record<PosSalesModeKey, boolean>;
}
type Props = {
  tenantId: string;
  fallbackName: string;
  fallbackStoreCode?: string;
  onClose: () => void;
  onChanged: () => void;
  onDeleted: () => void;
};

function addressText(value: unknown) {
  if (!value) return "";
  if (typeof value === "string") return value;
  if (typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    if (typeof record.text === "string") return record.text;
    return [record.address, record.line1, record.district, record.province, record.postcode]
      .filter((item) => typeof item === "string" && item.trim())
      .join(" ");
  }
  return "";
}

function money(value: number | string | null | undefined) {
  const number = Number(value ?? 0);
  return new Intl.NumberFormat("th-TH", { style: "currency", currency: "THB", maximumFractionDigits: 0 }).format(Number.isFinite(number) ? number : 0);
}

function packageAllowsYearly(pkg: Package | null | undefined) {
  if (!pkg) return false;
  const monthly = Number(pkg.monthly_price ?? 0);
  const yearly = Number(pkg.yearly_price ?? 0);
  if (!Number.isFinite(monthly) || !Number.isFinite(yearly)) return false;
  return monthly <= 0 || yearly > 0;
}

function contractLabel(status: string | null | undefined) {
  const normalized = String(status ?? "").toLowerCase();
  if (normalized === "active") return "ใช้งาน";
  if (normalized === "trial") return "ทดลองใช้";
  if (normalized === "suspended") return "หยุดชั่วคราว";
  if (normalized === "cancelled") return "ยกเลิกแล้ว";
  if (normalized === "expired") return "หมดอายุ";
  return "ยังไม่มีสัญญา";
}

function statusClass(status: string | null | undefined) {
  const normalized = String(status ?? "").toLowerCase();
  if (normalized === "active" || normalized === "trial") return styles.controlGood;
  if (normalized === "suspended") return styles.controlWarn;
  return styles.controlMuted;
}

function dateOnly(value: string | null | undefined) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString().slice(0, 10);
}

function todayLocal() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function addBillingDate(dateValue: string, cycle: BillingCycle) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateValue)) return "";
  const source = new Date(`${dateValue}T00:00:00.000Z`);
  if (Number.isNaN(source.getTime())) return "";
  const absoluteMonth = source.getUTCMonth() + (cycle === "yearly" ? 12 : 1);
  const year = source.getUTCFullYear() + Math.floor(absoluteMonth / 12);
  const month = ((absoluteMonth % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(source.getUTCDate(), lastDay);
  return new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
}

function addContractDate(dateValue: string, period: ContractPeriod) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateValue)) return "";
  if (period !== "trial_7d") return addBillingDate(dateValue, period);
  const source = new Date(`${dateValue}T00:00:00.000Z`);
  if (Number.isNaN(source.getTime())) return "";
  return new Date(source.getTime() + 7 * 86_400_000).toISOString().slice(0, 10);
}

function contractPeriodLabel(period: ContractPeriod) {
  if (period === "trial_7d") return "ทดลอง 7 วัน";
  return period === "yearly" ? "รายปี" : "รายเดือน";
}

function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("th-TH", { year: "numeric", month: "short", day: "numeric" });
}

async function parse<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => null)) as ApiEnvelope<T> | null;
  if (!response.ok || !body?.data) throw new Error(body?.error?.message ?? `Request failed (${response.status})`);
  return body.data;
}

async function verifyTenantDeletionReceipt(tenantId: string, storeCode: string): Promise<boolean> {
  if (!storeCode.trim()) return false;
  try {
    // This is a read-only reconciliation, never a second deletion request.
    const response = await fetch(
      `/api/it-admin/v1/tenants/${encodeURIComponent(tenantId)}/control?deletion_status=1&store_code=${encodeURIComponent(storeCode.trim())}`,
      { method: "GET", credentials: "include", cache: "no-store" }
    );
    if (!response.ok) return false;
    const body = await response.json().catch(() => null) as {
      data?: { deleted?: boolean; already_deleted?: boolean; storage_cleanup_pending?: boolean }
    } | null;
    return body?.data?.deleted === true && body.data.already_deleted === true;
  } catch {
    return false;
  }
}

export function TenantControlCenter({ tenantId, fallbackName, fallbackStoreCode, onClose, onChanged, onDeleted }: Props) {
  const { canDelete } = useItAccess();
  const [tab, setTab] = useState<Tab>("overview");
  const [notificationLanguageOpen, setNotificationLanguageOpen] = useState(false);
  const [data, setData] = useState<ControlData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const { confirmAction, confirmationDialog, isConfirming } = useTenantActionConfirm();

  const [profile, setProfile] = useState({ display_name: "", legal_name: "", contact_phone: "", company_address: "", logo_url: "" });
  const [newBranch, setNewBranch] = useState({ branch_code: "", branch_name: "", branch_address: "" });
  const [branchDrafts, setBranchDrafts] = useState<Record<string, { branch_name: string; branch_address: string; branch_active: boolean }>>({});

  const [contractCycle, setContractCycle] = useState<ContractPeriod>("monthly");
  const [contractStartDate, setContractStartDate] = useState("");
  const [contractEndDate, setContractEndDate] = useState("");
  const [contractAutoEnd, setContractAutoEnd] = useState(true);
  const [contractAutoRenew, setContractAutoRenew] = useState(false);
  const [contractEditReason, setContractEditReason] = useState("");
  const [promoReason, setPromoReason] = useState("");
  const [contractEditing, setContractEditing] = useState(false);

  const [packageId, setPackageId] = useState("");
  const [billingCycle, setBillingCycle] = useState<BillingCycle>("monthly");
  const [changeStartDate, setChangeStartDate] = useState(todayLocal());
  const [changeEndDate, setChangeEndDate] = useState(addBillingDate(todayLocal(), "monthly"));
  const [changeAutoEnd, setChangeAutoEnd] = useState(true);
  const [changeAutoRenew, setChangeAutoRenew] = useState(false);
  const [changeReason, setChangeReason] = useState("");
  const [customDraft, setCustomDraft] = useState({
    monthly_price: "0",
    yearly_price: "0",
    monthly_discount_percent: "0",
    yearly_discount_percent: "0",
    max_branches: "1",
    max_devices: "1",
    max_users: "1",
    retention_months: "6",
    max_products: "",
    monthly_bill_limit: "",
    storage_limit_gb: "",
    notes: "",
    feature_overrides: {} as Record<string, boolean>
  });
  const [customBillingCycle, setCustomBillingCycle] = useState<BillingCycle>("monthly");
  const [notice, setNotice] = useState({ customer_title: "ระบบถูกระงับชั่วคราว", customer_message: "", admin_reason: "" });
  const [salesModeDrafts, setSalesModeDrafts] = useState<Record<PosSalesModeKey, boolean>>(DEFAULT_SALES_MODE_DRAFTS);
  const [salesModeReason, setSalesModeReason] = useState("");
  const [deleteReason, setDeleteReason] = useState("");

  const applyData = useCallback((next: ControlData) => {
    setData(next);
    setProfile({
      display_name: next.tenant.display_name ?? next.tenant.name ?? "",
      legal_name: next.tenant.name ?? "",
      contact_phone: next.tenant.contact_phone ?? "",
      company_address: next.tenant.company_address ?? "",
      logo_url: next.tenant.logo_url ?? ""
    });
    setPackageId(next.current_package?.id ?? next.packages[0]?.id ?? "");

    const cycle: ContractPeriod = next.contract?.contract_period
      ?? (next.contract?.status === "trial" ? "trial_7d" : next.contract?.billing_cycle === "yearly" ? "yearly" : "monthly");
    const start = dateOnly(next.contract?.start_at) || todayLocal();
    const end = dateOnly(next.contract?.end_at) || addContractDate(start, cycle);
    setContractCycle(cycle);
    setContractStartDate(start);
    setContractEndDate(end);
    setContractAutoEnd(!next.contract?.end_at);
    setContractAutoRenew(Boolean(next.contract?.auto_renew));
    const paidActive = next.contract?.status === "active" && Number(next.contract?.amount ?? 0) > 0;
    setContractEditReason(paidActive ? "แก้ไขข้อมูลสัญญาจากเมนู Tenants / Stores" : "");
    setPromoReason("");
    setContractEditing(false);

    const changeStart = todayLocal();
    const changeCycle: BillingCycle = next.contract?.billing_cycle === "yearly" && packageAllowsYearly(next.current_package) ? "yearly" : "monthly";
    setBillingCycle(changeCycle);
    setChangeStartDate(changeStart);
    setChangeEndDate(addBillingDate(changeStart, changeCycle));
    setChangeAutoEnd(true);
    setChangeAutoRenew(Boolean(next.contract?.auto_renew));

    const custom = next.custom_package.terms;
    setCustomDraft({
      monthly_price: String(custom?.monthly_price ?? 0),
      yearly_price: String(custom?.yearly_price ?? 0),
      monthly_discount_percent: String(custom?.monthly_discount_percent ?? 0),
      yearly_discount_percent: String(custom?.yearly_discount_percent ?? 0),
      max_branches: String(custom?.max_branches ?? Math.max(1,next.contract?.max_branches ?? 1)),
      max_devices: String(custom?.max_devices ?? Math.max(1,next.contract?.max_devices ?? 1)),
      max_users: String(custom?.max_users ?? Math.max(1,next.contract?.max_users ?? 1)),
      retention_months: String(custom?.retention_months ?? 6),
      max_products: custom?.max_products == null ? "" : String(custom.max_products),
      monthly_bill_limit: custom?.monthly_bill_limit == null ? "" : String(custom.monthly_bill_limit),
      storage_limit_gb: custom?.storage_limit_gb == null ? "" : String(custom.storage_limit_gb),
      notes: custom?.notes ?? "",
      feature_overrides: custom?.feature_overrides ?? {}
    });
    // Stored CUSTOM quote preference wins. Legacy quotes use contract or pricing.
    const storedProposal = custom?.proposed_billing_interval;
    const preferredCycle: BillingCycle = storedProposal === "yearly" || storedProposal === "monthly"
      ? storedProposal
      : next.current_package?.code === "custom" && next.contract?.billing_cycle === "yearly"
        ? "yearly"
        : Number(custom?.monthly_price ?? 0) <= 0 && Number(custom?.yearly_price ?? 0) > 0
          ? "yearly" : "monthly";
    setCustomBillingCycle(preferredCycle);

    setNotice({
      customer_title: next.pos_notice?.title ?? "ระบบถูกระงับชั่วคราว",
      customer_message: next.pos_notice?.message ?? "",
      admin_reason: next.pos_notice?.admin_reason ?? ""
    });
    setSalesModeDrafts(salesModeDraftFromViews(next.sales_modes));
    setSalesModeReason("");
    setBranchDrafts(Object.fromEntries(next.branches.map((branch) => [branch.id, {
      branch_name: branch.branch_name,
      branch_address: addressText(branch.address),
      branch_active: branch.is_active
    }])));
  }, []);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/it-admin/v1/tenants/${tenantId}/control`, { cache: "no-store", credentials: "include" });
      applyData(await parse<ControlData>(response));
    } catch (loadError) {
      const message = loadError instanceof Error ? loadError.message : "โหลดข้อมูลร้านไม่สำเร็จ";
      if (/Tenant was not found\./i.test(message) && fallbackStoreCode) {
        const verified = await verifyTenantDeletionReceipt(tenantId, fallbackStoreCode);
        if (verified) {
          onDeleted();
          return;
        }
      }
      setError(/Tenant was not found\./i.test(message)
        ? "ไม่พบร้านนี้ในฐานข้อมูลแล้ว กรุณารีเฟรชรายการร้านค้า หากเพิ่งลบสำเร็จ ระบบจะตรวจสอบจาก Audit ก่อนยืนยันผล"
        : message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [applyData, tenantId, fallbackStoreCode, onDeleted]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || busy || isConfirming) return;
      if (tab !== "overview") {
        event.preventDefault();
        setTab("overview");
        return;
      }
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, isConfirming, onClose, tab]);

  const mutate = useCallback(async (payload: Record<string, unknown>, message: string, confirmBeforeSave = true) => {
    if (confirmBeforeSave) {
      const storeLabel = data?.tenant.display_name || data?.tenant.name || fallbackName;
      const confirmed = await confirmAction(String(payload.action ?? ""), storeLabel);
      if (!confirmed) return null;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const response = await fetch(`/api/it-admin/v1/tenants/${tenantId}/control`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload)
      });
      const next = await parse<ControlData | { deleted: true; storage_cleanup_pending?: boolean }>(response);
      if ("deleted" in next && next.deleted) {
        if (next.storage_cleanup_pending) {
          window.alert("ลบร้านและข้อมูลฐานข้อมูลแล้ว แต่ยังมีไฟล์สื่อที่รอลบซ้ำในระบบ IT กรุณาให้ผู้ดูแลตรวจสอบรายการ Storage Cleanup ก่อนถือว่าลบครบ");
        }
        onDeleted();
        return next;
      }
      applyData(next as ControlData);
      setSuccess(message);
      onChanged();
      return next;
    } catch (mutationError) {
      if (payload.action === "delete_store") {
        const confirmedCode = String(payload.confirmation_code ?? "");
        if (await verifyTenantDeletionReceipt(tenantId, confirmedCode)) {
          onDeleted();
          return { deleted: true, already_deleted: true };
        }
      }
      setError(mutationError instanceof Error ? mutationError.message : "บันทึกข้อมูลไม่สำเร็จ");
      return null;
    } finally {
      setBusy(false);
    }
  }, [applyData, confirmAction, data, fallbackName, onChanged, onDeleted, tenantId]);

  const selectedPackage = useMemo(() => data?.packages.find((pkg) => pkg.id === packageId) ?? null, [data?.packages, packageId]);
  const storeName = data?.tenant.display_name || data?.tenant.name || fallbackName;
  const currentStatus = data?.contract?.effective_status ?? data?.contract?.status ?? "none";
  const canSuspend = currentStatus === "active" || currentStatus === "trial";
  const canResume = currentStatus === "suspended";
  const canCancel = Boolean(data?.contract) && !["cancelled", "expired"].includes(currentStatus);
  const isTrial = currentStatus === "trial";
  const lifecycleMeta = data?.lifecycle?.metadata ?? {};
  const isPrepaidPendingTrial = isTrial && lifecycleMeta.prepaid_activation_state === "pending_trial_completion" &&
    typeof lifecycleMeta.prepaid_payment_reference === "string";
  const isInternalDemo = data?.lifecycle?.lifecycle_status === "sales_demo";
  const canEditContract = Boolean(data?.contract) && currentStatus !== "cancelled" && !isPrepaidPendingTrial;
  const isPaidActiveContract = ["active", "expired"].includes(String(data?.contract?.status ?? "").toLowerCase()) && Number(data?.contract?.amount ?? 0) > 0;
  const canGrantPromoExtension = Boolean(data?.contract) && !["cancelled", "suspended", "trial"].includes(String(data?.contract?.status ?? "").toLowerCase()) && !isPrepaidPendingTrial;
  const canEditBillingCycle = canEditContract;
  const currentPackageYearlyAvailable = data?.contract?.billing_cycle === "yearly" || packageAllowsYearly(data?.current_package);
  const latestBillingRequest = data?.billing.latest_request ?? null;
  const latestReceipt = data?.billing.latest_receipt ?? null;
  const currentDue = data?.billing.current_due ?? null;
  const customPackageDefinition = data?.packages.find((pkg) => pkg.code === "custom") ?? null;
  const customTerms = data?.custom_package.terms ?? null;
  const customRequestOpen = Boolean(
    latestBillingRequest &&
    latestBillingRequest.kind === "custom_quote_request" &&
    ["pending","under_review"].includes(latestBillingRequest.status)
  );
  const customRelevant = Boolean(
    data?.current_package?.code === "custom" ||
    latestBillingRequest?.requested_package_id === customPackageDefinition?.id ||
    customRequestOpen || customTerms
  );
  // Preparing a quote does not change the active subscription.
  const customCanDraft = Boolean(customPackageDefinition);
  const selectedPackageYearlyAvailable = selectedPackage?.code === "custom"
    ? Number(customTerms?.effective_yearly_price ?? 0) > 0
    : packageAllowsYearly(selectedPackage);
  const hasOpenBillingRequest = Boolean(latestBillingRequest && ["pending", "under_review"].includes(latestBillingRequest.status));
  const canReviseTrialPackage = data?.contract?.status === "trial" &&
    !isPrepaidPendingTrial && !hasOpenBillingRequest &&
    Boolean(packageId) && packageId !== data.contract?.package_id;
  const selectedPackageAmount = selectedPackage
    ? selectedPackage.code === "custom"
      ? Number(billingCycle === "yearly" ? customTerms?.effective_yearly_price ?? 0 : customTerms?.effective_monthly_price ?? 0)
      : (() => {
          const base = Number(billingCycle === "yearly" ? selectedPackage.yearly_price ?? 0 : selectedPackage.monthly_price ?? 0);
          const discount = Number(billingCycle === "yearly" ? selectedPackage.yearly_discount_percent ?? 0 : selectedPackage.monthly_discount_percent ?? 0);
          return Number.isFinite(base) ? Number((base * (1 - Math.max(0,Math.min(100,Number.isFinite(discount) ? discount : 0))/100)).toFixed(2)) : 0;
        })()
    : 0;
  const visibleSalesModes = data?.sales_modes.filter((mode) =>
    (mode.key !== "retail_wholesale" || data.current_package?.code === "custom") &&
    (mode.key !== "recycling" || data.current_package?.code === "custom") &&
    (mode.key !== "optical_retail" || data.current_package?.code === "custom" || Boolean(data.internal_it_test_mode))
  ) ?? [];
  const salesModeEnabledCount = visibleSalesModes.filter((mode) => mode.enabled).length;
  const salesModeTotal = visibleSalesModes.length || POS_SALES_MODE_KEYS.length - 1;
  const hasSalesModeEnabled = Object.values(salesModeDrafts).some(Boolean);

  const changeContractCycle = (cycle: ContractPeriod) => {
    if (!canEditBillingCycle) return;
    if (cycle === "yearly" && !currentPackageYearlyAvailable) return;
    setContractCycle(cycle);
    if (cycle === "trial_7d") setContractAutoRenew(false);
    if (contractAutoEnd && contractStartDate) setContractEndDate(addContractDate(contractStartDate, cycle));
  };
  const changeContractStart = (value: string) => {
    setContractStartDate(value);
    if (contractAutoEnd) setContractEndDate(addContractDate(value, contractCycle));
  };
  const grantPromoExtension = async (promoUnit: "days" | "months", promoValue: number, label: string) => {
    const reason = promoReason.trim();
    if (reason.length < 4) {
      setError("กรุณาระบุเหตุผลการให้สิทธิ์พิเศษอย่างน้อย 4 ตัวอักษร เพื่อบันทึก Audit");
      return;
    }
    const result = await mutate({
      action: "grant_promo_extension",
      promo_unit: promoUnit,
      promo_value: promoValue,
      admin_reason: reason
    }, `ให้สิทธิ์พิเศษ ${label} เรียบร้อย`, true);
    if (result) setPromoReason("");
  };
  const resetContractDraft = () => {
    if (!data?.contract) return;
    const cycle: ContractPeriod = data.contract.contract_period
      ?? (data.contract.status === "trial" ? "trial_7d" : data.contract.billing_cycle === "yearly" ? "yearly" : "monthly");
    const start = dateOnly(data.contract.start_at) || todayLocal();
    const end = dateOnly(data.contract.end_at) || addContractDate(start, cycle);
    setContractCycle(cycle);
    setContractStartDate(start);
    setContractEndDate(end);
    setContractAutoEnd(!data.contract.end_at);
    setContractAutoRenew(Boolean(data.contract.auto_renew));
    setContractEditReason(isPaidActiveContract ? "แก้ไขข้อมูลสัญญาจากเมนู Tenants / Stores" : "");
    setContractEditing(false);
    setError(null);
  };
  const changePackageCycle = (cycle: BillingCycle) => {
    if (cycle === "yearly" && !selectedPackageYearlyAvailable) return;
    setBillingCycle(cycle);
    if (changeAutoEnd && changeStartDate) setChangeEndDate(addBillingDate(changeStartDate, cycle));
  };
  const changePackageStart = (value: string) => {
    setChangeStartDate(value);
    if (changeAutoEnd) setChangeEndDate(addBillingDate(value, billingCycle));
  };
  const selectPackage = (nextPackageId: string) => {
    setPackageId(nextPackageId);
    const nextPackage = data?.packages.find((pkg) => pkg.id === nextPackageId) ?? null;
    if (nextPackage?.code === "custom") {
      const offer = data?.custom_package.terms;
      const nextCycle: BillingCycle = offer?.proposed_billing_interval === "yearly" ||
        (offer?.proposed_billing_interval == null && Number(offer?.effective_monthly_price ?? 0) <= 0 && Number(offer?.effective_yearly_price ?? 0) > 0)
        ? "yearly" : "monthly";
      setBillingCycle(nextCycle);
      if (changeAutoEnd) setChangeEndDate(addBillingDate(changeStartDate, nextCycle));
      return;
    }
    if (billingCycle === "yearly" && !packageAllowsYearly(nextPackage)) {
      setBillingCycle("monthly");
      if (changeAutoEnd) setChangeEndDate(addBillingDate(changeStartDate, "monthly"));
    }
  };

  const detailCopy = tab === "salesSummary"
    ? { eyebrow: "STORE SALES INTELLIGENCE", title: "สรุปยอดขาย", description: "รายวัน · รายเดือน · รายปี · รายบิล · รายสินค้า · ทุกสาขาหรือเฉพาะสาขา" }
    : tab === "dailySalesEmail"
      ? { eyebrow: "DAILY SALES EMAIL", title: "แจ้งสรุปยอดขายไปอีเมล์", description: "เปิดหรือปิดการส่งสรุปยอดขายรายวันไปยังอีเมล Owner ของร้าน" }
    : tab === "profile"
    ? { eyebrow: "STORE PROFILE", title: "ข้อมูลร้าน", description: "แก้ไขชื่อร้าน ข้อมูลติดต่อ ที่อยู่ และโลโก้" }
    : tab === "branches"
      ? { eyebrow: "BRANCH MANAGEMENT", title: "สาขา", description: "จัดการสาขาปัจจุบันและเปิดสาขาใหม่" }
      : tab === "cashiers"
        ? { eyebrow: "CASHIER TERMINALS", title: "เครื่องแคชเชียร์", description: "เพิ่ม แก้ไข เปิด–ปิด และลบเครื่องตามโควตาแพ็กเกจ เชื่อม CpIPOS ออนไลน์" }
      : tab === "menuPolicies"
        ? { eyebrow: "POS MENU CONTROL", title: "เปิดปิดเมนูหลัก", description: "เปิด–ปิดเมนูหลักและเมนูย่อยของ CpIPOS สำหรับร้านนี้" }
      : tab === "crmMenus"
        ? { eyebrow: "CRM MENU CONTROL", title: "เปิดปิดเมนู CRM", description: "ตั้งค่าสวิตช์เมนูหลักและเมนูย่อย CRM แยกจาก POS สำหรับร้านนี้" }
      : tab === "androidSecurity"
        ? { eyebrow: "ANDROID SECURITY", title: "ป้องกันโหมดนักพัฒนา", description: "เปิด–ปิดระบบตรวจ Developer Options และ USB Debugging แยกตามร้าน" }
      : tab === "salesModes"
        ? { eyebrow: "POS SALES MODES", title: "โหมดขาย", description: "เปิดหรือปิดโหมดหน้าขาย POS ของร้านนี้" }
        : tab === "package"
          ? { eyebrow: "PACKAGE & CONTRACT", title: "แพ็กเกจและสิทธิ์", description: "สัญญา รอบบิล และรายการชำระ" }
          : tab === "customPackage"
            ? { eyebrow: "CUSTOM CONTRACT", title: "กำหนดรายละเอียดแพ็กเกจ", description: "ราคา · โควตา · อายุข้อมูล · สิทธิ์รายร้าน" }
          : tab === "danger"
            ? { eyebrow: "STORE SECURITY", title: "พื้นที่อันตราย", description: "ปิดร้านชั่วคราวหรือดำเนินการลบร้านแบบถาวร" }
          : null;

  return (
    <div className={styles.modalBackdrop} onMouseDown={(event) => { if (event.currentTarget === event.target && !busy && !isConfirming && tab === "overview") onClose(); }}>
      <section className={`${styles.modal} ${styles.controlModal}`} role="dialog" aria-modal="true" aria-labelledby="tenant-control-title">
        <header className={styles.controlHeader}>
          <div className={styles.storeIdentity}>
            <div className={styles.storeLogo} style={profile.logo_url ? { backgroundImage: `url(${profile.logo_url})` } : undefined} aria-label="Store logo">
              {!profile.logo_url ? (storeName || "S").slice(0, 1).toUpperCase() : null}
            </div>
            <div>
              <span className={styles.modalEyebrow}>STORE CONTROL CENTER · CPIPOS-001</span>
              <h3 id="tenant-control-title">{storeName}</h3>
              <p>Store Code {data?.tenant.store_code ?? data?.tenant.tenant_code ?? "—"} · Internal {data?.tenant.internal_code ?? "—"}</p>
            </div>
          </div>
          <div className={styles.headerStatusGroup}>
            <span className={`${styles.controlPill} ${data?.tenant.is_active ? styles.controlGood : styles.controlMuted}`}>{data?.tenant.is_active ? "ร้านเปิดใช้งาน" : "ร้านปิดใช้งาน"}</span>
            <span className={`${styles.controlPill} ${statusClass(currentStatus)}`}>{contractLabel(currentStatus)}</span>
            <button type="button" className={styles.closeButton} onClick={onClose} disabled={busy} aria-label="ปิด">×</button>
          </div>
        </header>

        <div className={dashboardStyles.overviewBody}>
          {loading ? <div className={styles.controlLoading}>กำลังโหลด Store Control Center…</div> : null}
          {error && tab === "overview" ? <div className={styles.controlAlertError}><strong>ดำเนินการไม่สำเร็จ</strong><span>{error}</span></div> : null}
          {success && tab === "overview" ? <div className={styles.controlAlertSuccess}>{success}</div> : null}

          {!loading && data ? (
            <>
              <div className={dashboardStyles.overviewIntro}>
                <div>
                  <span>STORE SETTINGS</span>
                  <h4>ตั้งค่าและจัดการร้าน</h4>
                  <p>เลือกเมนูที่ต้องการ ระบบจะเปิดเป็นหน้าต่างย่อย โดยหน้าหลักไม่ต้องเลื่อนยาวลงด้านล่าง</p>
                </div>
                <small>Store {data.tenant.store_code ?? data.tenant.tenant_code} · {contractLabel(currentStatus)}</small>
              </div>

              <div className={dashboardStyles.settingsGrid}>
                <button type="button" className={dashboardStyles.settingsCard} onClick={() => setTab("profile")}>
                  <div className={dashboardStyles.cardTop}><div className={dashboardStyles.cardIcon}>ร้าน</div><span className={dashboardStyles.cardBadge}>PROFILE</span></div>
                  <div className={dashboardStyles.cardText}><span>STORE PROFILE</span><strong>ข้อมูลร้าน</strong><small>ชื่อร้าน ข้อมูลติดต่อ ที่อยู่ และโลโก้ร้าน</small></div>
                  <div className={dashboardStyles.cardBottom}><span>{profile.contact_phone || "ยังไม่มีโทรศัพท์"}</span><strong>เปิดตั้งค่า →</strong></div>
                </button>

                <TenantPrimaryOwnerCard tenantId={tenantId} />

                <button type="button" className={dashboardStyles.settingsCard} onClick={() => setTab("branches")}>
                  <div className={dashboardStyles.cardTop}><div className={dashboardStyles.cardIcon}>สาขา</div><span className={dashboardStyles.cardBadge}>{data.branches.length} แห่ง</span></div>
                  <div className={dashboardStyles.cardText}><span>BRANCH MANAGEMENT</span><strong>สาขา</strong><small>แก้ไขชื่อ ที่อยู่ สถานะ และเปิดสาขาใหม่</small></div>
                  <div className={dashboardStyles.cardBottom}><span>เปิด {data.branches.filter((branch) => branch.is_active).length} / {data.branches.length}</span><strong>จัดการสาขา →</strong></div>
                </button>

                <button type="button" className={dashboardStyles.settingsCard} onClick={() => setTab("cashiers")}>
                  <div className={dashboardStyles.cardTop}><div className={dashboardStyles.cardIcon}>POS</div><span className={dashboardStyles.cardBadge}>ตามแพ็กเกจ</span></div>
                  <div className={dashboardStyles.cardText}><span>CASHIER TERMINALS</span><strong>เครื่องแคชเชียร์</strong><small>เพิ่ม แก้ไข ลบ และเปิด–ปิดเครื่องที่ใช้ขายจริง</small></div>
                  <div className={dashboardStyles.cardBottom}>
                    <span>Active {data.usage.cashier_active} / {data.contract?.max_devices ?? data.current_package?.max_devices ?? "∞"}</span>
                    <strong>จัดการเครื่อง →</strong>
                  </div>
                </button>

                <button type="button" className={dashboardStyles.settingsCard} onClick={() => setTab("menuPolicies")}>
                  <div className={dashboardStyles.cardTop}><div className={dashboardStyles.cardIcon}>☰</div><span className={dashboardStyles.cardBadge}>IT CONTROL</span></div>
                  <div className={dashboardStyles.cardText}><span>POS MAIN MENU CONTROL</span><strong>เปิดปิดเมนูหลัก</strong><small>กำหนดเมนูหลักและเมนูย่อยที่ร้านสามารถใช้งานได้</small></div>
                  <div className={dashboardStyles.cardBottom}><span>รายร้าน · ไม่ลบข้อมูล</span><strong>จัดการเมนู →</strong></div>
                </button>

                <button type="button" className={dashboardStyles.settingsCard} onClick={() => setTab("crmMenus")}>
                  <div className={dashboardStyles.cardTop}><div className={dashboardStyles.cardIcon}>☷</div><span className={dashboardStyles.cardBadge}>CRM · IT CONTROL</span></div>
                  <div className={dashboardStyles.cardText}><span>CUSTOMER PORTAL MENU CONTROL</span><strong>เปิดปิดเมนู CRM</strong><small>กำหนดเมนูหลักและเมนูย่อยของ Customer Portal แยกจาก POS</small></div>
                  <div className={dashboardStyles.cardBottom}><span>รายร้าน · ไม่เปลี่ยนแพ็กเกจ</span><strong>จัดการ CRM →</strong></div>
                </button>

                <button type="button" className={dashboardStyles.settingsCard} onClick={() => setTab("androidSecurity")}>
                  <div className={dashboardStyles.cardTop}><div className={dashboardStyles.cardIcon}>🛡</div><span className={dashboardStyles.cardBadge}>ANDROID · IT CONTROL</span></div>
                  <div className={dashboardStyles.cardText}><span>DEVELOPER MODE GUARD</span><strong>ความปลอดภัย Android</strong><small>ตรวจโหมดนักพัฒนา/USB Debugging · เปิดปิดรายร้าน</small></div>
                  <div className={dashboardStyles.cardBottom}><span>ตั้งค่าเฉพาะร้านนี้</span><strong>ตั้งค่าป้องกัน →</strong></div>
                </button>

                {data ? (
                <Link className={dashboardStyles.settingsCard} href={`/tenants/${encodeURIComponent(tenantId)}/currency`}>
                  <div className={dashboardStyles.cardTop}><div className={dashboardStyles.cardIcon}>₭</div><span className={dashboardStyles.cardBadge}>CUSTOM · IT</span></div>
                  <div className={dashboardStyles.cardText}><span>CURRENCY CONTROL</span><strong>ตั้งค่าสกุลเงิน</strong><small>ตรวจสอบและอนุมัติ THB / LAK สำหรับร้าน CUSTOM เท่านั้น</small></div>
                  <div className={dashboardStyles.cardBottom}><span>ตรวจยอดขาย · บิลค้าง · กะขาย</span><strong>ตั้งค่าสกุลเงิน →</strong></div>
                </Link>

                ) : null}

                <button type="button" className={dashboardStyles.settingsCard} onClick={() => setTab("package")}>
                  <div className={dashboardStyles.cardTop}><div className={dashboardStyles.cardIcon}>แพ็ก</div><span className={dashboardStyles.cardBadge}>{contractLabel(currentStatus)}</span></div>
                  <div className={dashboardStyles.cardText}><span>PACKAGE & CONTRACT</span><strong>แพ็กเกจและสิทธิ์</strong><small>สัญญา รอบบิล การระงับ และสิทธิ์การใช้งาน</small></div>
                  <div className={dashboardStyles.cardBottom}><span>{data.current_package?.name ?? "ยังไม่กำหนดแพ็กเกจ"}</span><strong>เปิดแพ็กเกจ →</strong></div>
                </button>

                <button type="button" className={dashboardStyles.settingsCard} onClick={() => setTab("customPackage")}>
                  <div className={dashboardStyles.cardTop}><div className={dashboardStyles.cardIcon}>C</div><span className={dashboardStyles.cardBadge}>{customRelevant ? (customTerms?.status ?? "รอกำหนด") : "CUSTOM"}</span></div>
                  <div className={dashboardStyles.cardText}><span>CUSTOM PACKAGE</span><strong>กำหนดรายละเอียดแพ็กเกจ</strong><small>ราคา โควตา อายุข้อมูล และสิทธิ์เฉพาะร้าน</small></div>
                  <div className={dashboardStyles.cardBottom}><span>{customRequestOpen ? "มีคำขอรอตกลง" : customRelevant ? "กำหนดรายร้าน" : "ใช้เมื่อเลือกรูปแบบ CUSTOM"}</span><strong>เปิดตั้งค่า →</strong></div>
                </button>

                {data.current_package?.code==="custom"?
                  <Link className={dashboardStyles.settingsCard}
                    href={`/it-admin/tenants/${encodeURIComponent(tenantId)}/optical-finance`}>
                    <div className={dashboardStyles.cardTop}><div className={dashboardStyles.cardIcon}>฿</div>
                      <span className={dashboardStyles.cardBadge}>IT APPROVAL</span></div>
                    <div className={dashboardStyles.cardText}><span>CUSTOM OPTICAL FINANCE</span>
                      <strong>อนุมัติใบสั่งงานและเงินมัดจำ</strong>
                      <small>เปิดใช้สิทธิ์ระดับร้านครั้งเดียว ไม่ต้องอนุมัติทุกบิล (Owner/Manager ดูแลการรับเงินจริง)</small></div>
                    <div className={dashboardStyles.cardBottom}><span>ควบคุมเฉพาะร้านนี้</span><strong>ตรวจสอบ / อนุมัติ →</strong></div>
                  </Link>:null}

                <button type="button" className={dashboardStyles.settingsCard} onClick={() => setTab("salesModes")}>
                  <div className={dashboardStyles.cardTop}><div className={dashboardStyles.cardIcon}>ขาย</div><span className={dashboardStyles.cardBadge}>{salesModeEnabledCount}/{salesModeTotal} เปิด</span></div>
                  <div className={dashboardStyles.cardText}><span>POS SALES MODES</span><strong>โหมดขาย</strong><small>เปิดหรือปิดโหมดหน้าขายสำหรับร้านนี้</small></div>
                  <div className={dashboardStyles.cardBottom}><span>{data.sales_modes.filter((mode) => mode.enabled).map((mode) => mode.short_label).join(" · ") || "ยังไม่เปิดโหมด"}</span><strong>ตั้งค่าโหมด →</strong></div>
                </button>

                <button type="button" className={dashboardStyles.settingsCard} onClick={() => setTab("salesSummary")}>
                  <div className={dashboardStyles.cardTop}><div className={dashboardStyles.cardIcon}>฿</div><span className={dashboardStyles.cardBadge}>POS LIVE DATA</span></div>
                  <div className={dashboardStyles.cardText}><span>SALES REPORT</span><strong>สรุปยอดขาย</strong><small>รายวัน เดือน ปี · บิลขาย · สินค้า · แยกสาขา</small></div>
                  <div className={dashboardStyles.cardBottom}><span>ข้อมูลจาก CpiPOS-001 · อ่านอย่างเดียว</span><strong>ดูรายงาน →</strong></div>
                </button>

                <button type="button" className={dashboardStyles.settingsCard} onClick={() => setNotificationLanguageOpen(true)}>
                  <div className={dashboardStyles.cardTop}><div className={dashboardStyles.cardIcon}>文</div><span className={dashboardStyles.cardBadge}>EMAIL + PUSH · IT</span></div>
                  <div className={dashboardStyles.cardText}><span>INTERNATIONAL NOTIFICATION LANGUAGE</span><strong>ตั้งค่าภาษาระบบแจ้งเตือน</strong><small>กำหนดภาษาไทย อังกฤษ หรือลาว สำหรับข้อความแจ้งเตือนจากระบบของร้าน</small></div>
                  <div className={dashboardStyles.cardBottom}><span>รายร้าน · ไม่กระทบภาษา POS</span><strong>เปิดตั้งค่า →</strong></div>
                </button>

                <button type="button" className={dashboardStyles.settingsCard} onClick={() => setTab("dailySalesEmail")}>
                  <div className={dashboardStyles.cardTop}><div className={dashboardStyles.cardIcon}>@</div><span className={dashboardStyles.cardBadge}>DAILY EMAIL</span></div>
                  <div className={dashboardStyles.cardText}><span>SALES EMAIL SUMMARY</span><strong>แจ้งสรุปยอดขายไปอีเมล์</strong><small>ส่งยอดเมื่อวานให้ Owner · เฉพาะวันที่มีบิลขายสำเร็จ</small></div>
                  <div className={dashboardStyles.cardBottom}><span>ตัดวัน 00:00 · ส่ง 00:15 น.</span><strong>ตั้งค่าการส่ง →</strong></div>
                </button>

                <Link className={dashboardStyles.settingsCard} href={`/tenants/${tenantId}/devices`}>
                  <div className={dashboardStyles.cardTop}><div className={dashboardStyles.cardIcon}>MDM</div><span className={dashboardStyles.cardBadge}>{data.usage.online_devices_5m} online</span></div>
                  <div className={dashboardStyles.cardText}><span>DEVICES / MDM</span><strong>อุปกรณ์ POS</strong><small>ดูอุปกรณ์ที่ผูกกับร้าน สถานะ Active และ Heartbeat</small></div>
                  <div className={dashboardStyles.cardBottom}><span>Active {data.usage.active_devices}</span><strong>เปิด Devices →</strong></div>
                </Link>

                <button type="button" className={`${dashboardStyles.settingsCard} ${dashboardStyles.settingsCardDanger}`} onClick={() => setTab("danger")}>
                  <div className={dashboardStyles.cardTop}><div className={dashboardStyles.cardIcon}>!</div><span className={dashboardStyles.cardBadge}>SECURITY</span></div>
                  <div className={dashboardStyles.cardText}><span>STORE SECURITY</span><strong>พื้นที่อันตราย</strong><small>ปิดร้านชั่วคราว หรือดำเนินการลบร้านถาวร</small></div>
                  <div className={dashboardStyles.cardBottom}><span>{data.tenant.is_active ? "ร้านกำลังเปิดใช้งาน" : "ร้านถูกปิดใช้งาน"}</span><strong>เปิดเมนู →</strong></div>
                </button>
              </div>

              <section className={`${styles.quickStats} ${dashboardStyles.overviewStats}`}>
                <article><span>สาขา</span><strong>{data.branches.filter((branch) => branch.is_active).length} / {data.branches.length}</strong><small>เปิดใช้งาน / ทั้งหมด</small></article>
                <article><span>อุปกรณ์ Active</span><strong>{data.usage.active_devices}</strong><small>จาก CpiPOS-001</small></article>
                <article><span>Online 5 นาที</span><strong>{data.usage.online_devices_5m}</strong><small>Heartbeat ล่าสุด</small></article>
                <article><span>ผู้ใช้ที่ผูกสาขา</span><strong>{data.usage.assigned_users}</strong><small>นับ User ไม่ซ้ำ</small></article>
              </section>
            </>
          ) : null}
        </div>

        <footer className={styles.controlFooter}>
          <div><span>Authority: CpiPOS-001</span><small>Contract authority: tenant_subscription_contracts · ทุกการเปลี่ยนแปลงสำคัญมี Audit Log</small></div>
          <div className={styles.footerLinks}><Link href={`/tenants/${tenantId}/branches`}>เมนูสาขา</Link><Link href={`/tenants/${tenantId}/devices`}>Devices / MDM</Link><button type="button" onClick={onClose} disabled={busy}>ปิด</button></div>
        </footer>
      </section>

      {!loading && data && detailCopy ? (
        <div className={dashboardStyles.sectionBackdrop} role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target && !busy && !isConfirming) setTab("overview"); }}>
          <section className={dashboardStyles.sectionDialog} role="dialog" aria-modal="true" aria-labelledby="tenant-section-title" onWheelCapture={(event) => event.stopPropagation()}>
            <header className={dashboardStyles.sectionHeader}>
              <div className={dashboardStyles.sectionHeading}>
                <span className={dashboardStyles.sectionEyebrow}>{detailCopy.eyebrow}</span>
                <h4 id="tenant-section-title">{detailCopy.title}</h4>
                <p>{detailCopy.description}</p>
              </div>
              <button type="button" className={dashboardStyles.sectionClose} onClick={() => setTab("overview")} disabled={busy} aria-label="กลับหน้าตั้งค่า">×</button>
            </header>

            <div className={dashboardStyles.sectionBody}>
              {error ? <div className={styles.controlAlertError}><strong>ดำเนินการไม่สำเร็จ</strong><span>{error}</span></div> : null}
              {success ? <div className={styles.controlAlertSuccess}>{success}</div> : null}

              {tab === "salesSummary" ? <TenantSalesSummary tenantId={tenantId} /> : null}
              {tab === "androidSecurity" ? <TenantAndroidSecurityPolicy tenantId={tenantId} /> : null}
              {tab === "dailySalesEmail" ? <TenantDailySalesEmailSettings tenantId={tenantId} /> : null}
              {tab === "menuPolicies" ? (
                <TenantPosMenuPolicies tenantId={tenantId} storeName={storeName} />
              ) : null}
              {tab === "crmMenus" ? (
                <TenantCrmMenuPolicies tenantId={tenantId} storeName={storeName} />
              ) : null}
              {tab === "cashiers" ? (
                <TenantCashierDevices tenantId={tenantId} storeName={storeName}
                  confirmAction={confirmAction}
                  onChanged={() => { void load(true); onChanged(); }} />
              ) : null}

              {tab === "profile" ? (
                <div className={styles.controlStack}>
                  <section className={styles.controlSection}>
                    <div className={styles.controlSectionHeader}>
                      <div><span>STORE PROFILE</span><h4>ข้อมูลและตั้งค่าเริ่มต้นร้าน</h4></div>
                      <small>Store {data.tenant.store_code ?? data.tenant.tenant_code} · Internal {data.tenant.internal_code ?? "—"}</small>
                    </div>
                    <div className={styles.formGrid}>
                      <label><span>ชื่อร้านที่แสดง</span><input value={profile.display_name} onChange={(e) => setProfile((v) => ({ ...v, display_name: e.target.value }))} /></label>
                      <label><span>ชื่อทางการ / ชื่อนิติบุคคล</span><input value={profile.legal_name} onChange={(e) => setProfile((v) => ({ ...v, legal_name: e.target.value }))} /></label>
                      <label className={styles.span2}><span>โทรศัพท์ร้าน</span><input value={profile.contact_phone} onChange={(e) => setProfile((v) => ({ ...v, contact_phone: e.target.value }))} /></label>
                      <label className={styles.span2}><span>ที่อยู่ร้าน</span><textarea rows={3} value={profile.company_address} onChange={(e) => setProfile((v) => ({ ...v, company_address: e.target.value }))} /></label>
                      <label className={styles.span2}><span>โลโก้ร้าน (URL)</span><input placeholder="https://..." value={profile.logo_url} onChange={(e) => setProfile((v) => ({ ...v, logo_url: e.target.value }))} /><small>Store Profile ใช้เฉพาะคอลัมน์จริงใน CpiPOS-001 เพื่อไม่ให้การบันทึกชน schema</small></label>
                    </div>
                    <div className={styles.sectionActions}>
                      <button className={styles.primaryButton} type="button" disabled={busy} onClick={() => void mutate({ action: "update_profile", ...profile }, "บันทึกข้อมูลร้านเรียบร้อย")}>บันทึกข้อมูลร้าน</button>
                    </div>
                  </section>
                </div>
              ) : null}

              {tab === "branches" ? (
                <div className={styles.controlStack}>
                  <section className={styles.controlSection}>
                    <div className={styles.controlSectionHeader}><div><span>BRANCHES</span><h4>เปิดสาขาและแก้ไขชื่อสาขา</h4></div><small>{data.branches.length} สาขา</small></div>
                    <div className={styles.branchList}>
                      {data.branches.map((branch) => {
                        const draft = branchDrafts[branch.id] ?? { branch_name: branch.branch_name, branch_address: addressText(branch.address), branch_active: branch.is_active };
                        return (
                          <article className={styles.branchCard} key={branch.id}>
                            <div className={styles.branchCardTop}><div><strong>{branch.branch_code}</strong><span>{branch.is_active ? "เปิดใช้งาน" : "ปิดใช้งาน"}</span></div><label className={styles.switchLabel}><input type="checkbox" checked={draft.branch_active} onChange={(e) => setBranchDrafts((all) => ({ ...all, [branch.id]: { ...draft, branch_active: e.target.checked } }))} /><span>เปิดสาขา</span></label></div>
                            <div className={styles.formGrid}>
                              <label><span>ชื่อสาขา</span><input value={draft.branch_name} onChange={(e) => setBranchDrafts((all) => ({ ...all, [branch.id]: { ...draft, branch_name: e.target.value } }))} /></label>
                              <label><span>ที่อยู่สาขา</span><input value={draft.branch_address} onChange={(e) => setBranchDrafts((all) => ({ ...all, [branch.id]: { ...draft, branch_address: e.target.value } }))} /></label>
                            </div>
                            <div className={styles.sectionActions}><button type="button" className={styles.secondaryButton} disabled={busy} onClick={() => void mutate({ action: "update_branch", branch_id: branch.id, ...draft }, `บันทึกสาขา ${branch.branch_code} เรียบร้อย`)}>บันทึกสาขา</button></div>
                          </article>
                        );
                      })}
                    </div>
                  </section>

                  <section className={styles.controlSection}>
                    <div className={styles.controlSectionHeader}><div><span>NEW BRANCH</span><h4>เปิดสาขาใหม่</h4></div></div>
                    <div className={styles.formGrid}>
                      <label><span>Branch Code</span><input placeholder="เช่น bkk-002" value={newBranch.branch_code} onChange={(e) => setNewBranch((v) => ({ ...v, branch_code: e.target.value }))} /></label>
                      <label><span>ชื่อสาขา</span><input placeholder="สาขา..." value={newBranch.branch_name} onChange={(e) => setNewBranch((v) => ({ ...v, branch_name: e.target.value }))} /></label>
                      <label className={styles.span2}><span>ที่อยู่สาขา</span><textarea rows={2} value={newBranch.branch_address} onChange={(e) => setNewBranch((v) => ({ ...v, branch_address: e.target.value }))} /></label>
                    </div>
                    <div className={styles.sectionActions}><button className={styles.primaryButton} type="button" disabled={busy || !newBranch.branch_code.trim() || !newBranch.branch_name.trim()} onClick={async () => { const result = await mutate({ action: "create_branch", ...newBranch }, "เปิดสาขาใหม่เรียบร้อย"); if (result) setNewBranch({ branch_code: "", branch_name: "", branch_address: "" }); }}>เปิดสาขาใหม่</button></div>
                  </section>
                </div>
              ) : null}

              {tab === "salesModes" ? (
                <div className={styles.controlStack}>
                  <section className={styles.controlSection}>
                    <div className={styles.controlSectionHeader}>
                      <div><span>POS SALES MODES</span><h4>โหมดขายหน้าร้าน</h4><small>เปิด/ปิดได้เฉพาะร้านนี้ โดย Feature Gate ของแพ็กเกจยังทำงานร่วมกัน</small></div>
                      <span className={`${styles.controlPill} ${hasSalesModeEnabled ? styles.controlGood : styles.controlWarn}`}>{salesModeEnabledCount}/{salesModeTotal} เปิดใช้งาน</span>
                    </div>
                    <div className={dashboardStyles.salesModeGrid}>
                      {visibleSalesModes.map((mode) => {
                        const enabled = salesModeDrafts[mode.key];
                        return (
                          <label className={`${dashboardStyles.salesModeCard} ${enabled ? dashboardStyles.salesModeCardOn : dashboardStyles.salesModeCardOff}`} key={mode.key}>
                            <input type="checkbox" checked={enabled} onChange={(event) => setSalesModeDrafts((current) => ({ ...current, [mode.key]: event.target.checked, ...(mode.key === "retail_wholesale" && event.target.checked ? { general_sale: false } : {}), ...(mode.key === "general_sale" && event.target.checked ? { retail_wholesale: false } : {}) }))} />
                            <span className={dashboardStyles.salesModeToggle} aria-hidden="true" />
                            <span className={dashboardStyles.salesModeCopy}>
                              <strong>{mode.label}</strong>
                              <small>{mode.description}</small>
                            </span>
                            <em>{enabled ? "เปิด" : "ปิด"}</em>
                          </label>
                        );
                      })}
                    </div>
                    {!hasSalesModeEnabled ? <div className={styles.dangerWarning}><strong>ต้องเปิดอย่างน้อย 1 โหมด</strong><p>ระบบไม่อนุญาตให้ปิดทุกโหมดพร้อมกัน เพื่อป้องกันหน้าขายไม่มีทางรับออเดอร์</p></div> : null}
                    <div className={styles.formGrid}>
                      <label className={styles.span2}><span>เหตุผลภายใน (Audit)</span><textarea rows={3} value={salesModeReason} onChange={(event) => setSalesModeReason(event.target.value)} placeholder="เช่น ร้านนี้ยังไม่รับเดลิเวอรี่ หรือปิดโต๊ะบุฟเฟ่ชั่วคราว" /></label>
                    </div>
                    <div className={styles.sectionActions}>
                      <button className={styles.primaryButton} type="button" disabled={busy || !hasSalesModeEnabled} onClick={async () => { const result = await mutate({ action: "update_sales_modes", sales_modes: salesModeDrafts, admin_reason: salesModeReason }, "บันทึกโหมดขายเรียบร้อย", true); if (result) setSalesModeReason(""); }}>บันทึกโหมดขาย</button>
                    </div>
                    <div className={styles.securityNote}>{data.current_package?.code === "custom"
                      ? "CUSTOM ทุกร้านใช้ UI หน้าขายมาตรฐานเดียวกัน • เลือกโหมดทั่วไป/ร้านแว่นตา/Recycling ตามสัญญาได้แยกกัน • ระบบจะจัดเตรียมเมนูหน้าขายและสิทธิ์สต๊อกที่จำเป็นเมื่ออนุมัติโหมด โดยไม่เปิดสิทธิ์ที่ IT ปิดไว้"
                      : "เมื่อปิดโหมด ระบบจะล็อกปุ่มเลือกโหมดบนหน้าขาย POS ของร้านนี้ และยังคงเคารพสิทธิ์จากแพ็กเกจ/ฟีเจอร์เดิมอีกชั้นหนึ่ง"}</div>
                  </section>
                </div>
              ) : null}
              {tab === "customPackage" ? (
                <div className={styles.controlStack}>
                  <section className={styles.packageHero}>
                    <div>
                      <span>CUSTOM · PER STORE</span>
                      <h4>{customRelevant ? "รายละเอียดเฉพาะร้าน" : "ยังไม่ได้เลือก CUSTOM"}</h4>
                      <p>{customRequestOpen ? "ลูกค้าส่งคำขอแล้ว · รอ IT กำหนดและตกลง" : customTerms ? `สถานะ ${customTerms.status} · เวอร์ชัน ${customTerms.version}` : "ใช้เมื่อลูกค้าเลือก CUSTOM เท่านั้น"}</p>
                    </div>
                    <div className={styles.packageMetrics}>
                      <span>สาขา {customTerms?.max_branches ?? "—"}</span>
                      <span>เครื่อง {customTerms?.max_devices ?? "—"}</span>
                      <span>ผู้ใช้ {customTerms?.max_users ?? "—"}</span>
                    </div>
                  </section>

                  {data.current_package?.code !== "custom" ? <div className={styles.securityNote}>
                    ร้านนี้ยังไม่ใช้ CUSTOM: IT สามารถเตรียมข้อเสนอและบันทึกร่างไว้ล่วงหน้าได้
                    แต่การบันทึกไม่เปลี่ยนสัญญา แพ็กเกจ โหมดขาย หรือยอดชำระ จนกว่าจะอนุมัติตามขั้นตอน
                  </div> : null}
                  {customTerms?.status === "draft" && data.contract ? <div className={styles.securityNote}>
                    <strong>ร่าง CUSTOM ยังไม่เปลี่ยนสัญญาจริง</strong>
                    <div>สัญญาจริง: {data.contract.max_branches ?? "—"} สาขา / {data.contract.max_devices ?? "—"} เครื่อง / {data.contract.max_users ?? "—"} ผู้ใช้ · {data.contract.billing_cycle === "yearly" ? "รายปี" : "รายเดือน"}</div>
                    <div>ร่าง: {customTerms.max_branches} สาขา / {customTerms.max_devices} เครื่อง / {customTerms.max_users} ผู้ใช้ · เสนอ{customBillingCycle === "yearly" ? "รายปี" : "รายเดือน"}</div>
                  </div> : null}

                  {customCanDraft ? <section className={styles.controlSection}>
                    <div className={styles.controlSectionHeader}>
                      <div><span>COMMERCIAL TERMS</span><h4>ราคาและอายุข้อมูล</h4></div>
                      <small>Sales Retention ของแพ็กเกจมาตรฐานล็อก 6 เดือน · CUSTOM กำหนดแยกร้าน</small>
                    </div>
                    <div className={styles.formGrid}>
                      <label><span>ราคารายเดือน</span><input type="number" min="0" step="0.01" value={customDraft.monthly_price} onChange={(e)=>setCustomDraft((v)=>({...v,monthly_price:e.target.value}))}/></label>
                      <label><span>ส่วนลดรายเดือน %</span><input type="number" min="0" max="100" step="0.01" value={customDraft.monthly_discount_percent} onChange={(e)=>setCustomDraft((v)=>({...v,monthly_discount_percent:e.target.value}))}/></label>
                      <label><span>ราคารายปี</span><input type="number" min="0" step="0.01" value={customDraft.yearly_price} onChange={(e)=>setCustomDraft((v)=>({...v,yearly_price:e.target.value}))}/></label>
                      <label><span>ส่วนลดรายปี %</span><input type="number" min="0" max="100" step="0.01" value={customDraft.yearly_discount_percent} onChange={(e)=>setCustomDraft((v)=>({...v,yearly_discount_percent:e.target.value}))}/></label>
                      <label><span>เก็บยอดขาย</span><select value={customDraft.retention_months} onChange={(e)=>setCustomDraft((v)=>({...v,retention_months:e.target.value}))}><option value="6">6 เดือน</option><option value="12">12 เดือน</option><option value="18">18 เดือน</option><option value="24">24 เดือน</option><option value="36">36 เดือน</option></select></label>
                      <label><span>รอบที่จะเสนอ (บันทึกในร่าง)</span><select value={customBillingCycle} onChange={(e)=>setCustomBillingCycle(e.target.value as BillingCycle)}><option value="monthly">รายเดือน</option><option value="yearly">รายปี</option></select></label>
                    </div>
                  </section> : null}

                  {customCanDraft ? <section className={styles.controlSection}>
                    <div className={styles.controlSectionHeader}><div><span>QUOTAS</span><h4>โควตาการใช้งาน</h4></div></div>
                    <div className={styles.formGrid}>
                      <label><span>สาขา</span><input type="number" min="1" value={customDraft.max_branches} onChange={(e)=>setCustomDraft((v)=>({...v,max_branches:e.target.value}))}/></label>
                      <label><span>เครื่องขาย</span><input type="number" min="1" value={customDraft.max_devices} onChange={(e)=>setCustomDraft((v)=>({...v,max_devices:e.target.value}))}/></label>
                      <label><span>ผู้ใช้งาน</span><input type="number" min="1" value={customDraft.max_users} onChange={(e)=>setCustomDraft((v)=>({...v,max_users:e.target.value}))}/></label>
                      <label><span>สินค้า</span><input type="number" min="1" placeholder="ไม่กำหนด" value={customDraft.max_products} onChange={(e)=>setCustomDraft((v)=>({...v,max_products:e.target.value}))}/></label>
                      <label><span>บิล / เดือน</span><input type="number" min="1" placeholder="ไม่กำหนด" value={customDraft.monthly_bill_limit} onChange={(e)=>setCustomDraft((v)=>({...v,monthly_bill_limit:e.target.value}))}/></label>
                      <label><span>Storage GB</span><input type="number" min="0.01" step="0.01" placeholder="ไม่กำหนด" value={customDraft.storage_limit_gb} onChange={(e)=>setCustomDraft((v)=>({...v,storage_limit_gb:e.target.value}))}/></label>
                      <label className={styles.span2}><span>หมายเหตุ</span><textarea rows={2} value={customDraft.notes} onChange={(e)=>setCustomDraft((v)=>({...v,notes:e.target.value}))} placeholder="รายละเอียดที่ตกลงกับลูกค้า"/></label>
                    </div>

                    <details style={{ marginTop: 12 }}>
                      <summary style={{ cursor:"pointer",fontWeight:800,fontSize:13,color:"#31547e" }}>สิทธิ์เพิ่มเติม ({Object.keys(customDraft.feature_overrides).length})</summary>
                      <div className={dashboardStyles.salesModeGrid} style={{ marginTop: 10 }}>
                        {data.custom_package.feature_catalog.map((feature) => {
                          const checked = customDraft.feature_overrides[feature.code];
                          return <label className={dashboardStyles.salesModeCard} key={feature.code}>
                            <input type="checkbox" checked={checked === true}
                              onChange={(e)=>setCustomDraft((v)=>({...v,feature_overrides:{...v.feature_overrides,[feature.code]:e.target.checked}}))}/>
                            <span className={dashboardStyles.salesModeToggle} aria-hidden="true"/>
                            <span className={dashboardStyles.salesModeCopy}><strong>{feature.name}</strong><small>{feature.code}</small></span>
                            <em>{checked === true ? "เปิด" : "ค่าเดิม"}</em>
                          </label>;
                        })}
                      </div>
                    </details>

                    <div className={styles.sectionActions}>
                      <button className={styles.secondaryButton} type="button" disabled={busy}
                        onClick={() => void mutate({
                          action:"update_custom_package_terms",
                          custom_monthly_price:Number(customDraft.monthly_price || 0),
                          custom_yearly_price:Number(customDraft.yearly_price || 0),
                          custom_proposed_billing_interval:customBillingCycle,
                          custom_monthly_discount_percent:Number(customDraft.monthly_discount_percent || 0),
                          custom_yearly_discount_percent:Number(customDraft.yearly_discount_percent || 0),
                          custom_max_branches:Number(customDraft.max_branches || 1),
                          custom_max_devices:Number(customDraft.max_devices || 1),
                          custom_max_users:Number(customDraft.max_users || 1),
                          custom_retention_months:Number(customDraft.retention_months || 6),
                          custom_max_products:customDraft.max_products ? Number(customDraft.max_products) : null,
                          custom_monthly_bill_limit:customDraft.monthly_bill_limit ? Number(customDraft.monthly_bill_limit) : null,
                          custom_storage_limit_gb:customDraft.storage_limit_gb ? Number(customDraft.storage_limit_gb) : null,
                          custom_feature_overrides:customDraft.feature_overrides,
                          custom_notes:customDraft.notes
                        },"บันทึกร่าง CUSTOM แล้ว",true)}>บันทึกร่าง</button>
                      {data.current_package?.code === "custom" && customTerms ? (
                        <button className={styles.primaryButton} type="button" disabled={busy}
                          onClick={() => void mutate({action:"apply_custom_provisioning_limits"},
                            "ใช้โควตาสาขา เครื่องขาย และผู้ใช้งานจาก IT กับร้านแล้ว (ไม่อนุมัติราคาหรือรับเงิน)",true)}>
                          ใช้โควตาที่บันทึกกับร้านทันที (ไม่อนุมัติราคา)
                        </button>
                      ) : null}
                      {customTerms?.status === "draft" && !customRequestOpen ? <button
                        className={styles.primaryButton} type="button" disabled={busy}
                        onClick={() => void mutate({action:"approve_custom_terms_draft"},
                          "อนุมัติข้อเสนอ CUSTOM แล้ว · ยังไม่เปลี่ยนแพ็กเกจหรือเรียกเก็บเงิน",true)}>
                        อนุมัติร่างเพื่อเสนอแพ็กเกจ (ไม่เรียกเก็บเงิน)
                      </button> : null}
                      {customRequestOpen ? <button className={styles.primaryButton} type="button" disabled={busy || !customTerms}
                        onClick={() => void mutate({
                          action:"approve_custom_package_request",
                          billing_cycle:customBillingCycle,
                          admin_reason:customDraft.notes
                        },"อนุมัติ CUSTOM แล้ว · POS พร้อมรับรายการชำระ",true)}>อนุมัติและส่งยอดให้ POS</button> : null}
                    </div>
                    {data.current_package?.code === "custom" && customTerms ? (
                      <div className={styles.securityNote}>
                        <strong>โควตาปัจจุบันที่ POS ตรวจจริง:</strong>{" "}
                        สาขา {data.contract?.max_branches ?? "—"} ·
                        เครื่องขาย {data.contract?.max_devices ?? "—"} ·
                        ผู้ใช้ {data.contract?.max_users ?? "—"}
                        <div>โควตาร่าง IT ที่บันทึก: สาขา {customTerms.max_branches} ·
                          เครื่องขาย {customTerms.max_devices} · ผู้ใช้ {customTerms.max_users}</div>
                        <div>กดปุ่มใช้โควตาหลังบันทึกร่างเพื่อเปลี่ยนจำนวนที่ร้านเพิ่มได้ โดยไม่เปลี่ยนราคา สัญญา หรือสถานะชำระเงิน</div>
                      </div>
                    ) : null}
                    {customRequestOpen ? <div className={styles.securityNote}>หลังอนุมัติ ลูกค้าจะเห็นยอดที่ตกลงในเมนูชำระเงิน และยังต้องผ่านการตรวจเงินเข้า/Settlement ก่อนเปลี่ยนแพ็กเกจจริง</div> :
                      customTerms?.status === "draft" ? <div className={styles.securityNote}>ร่างนี้จะใช้เมื่อมีคำขอ CUSTOM และ IT กดอนุมัติรอบถัดไป</div> : null}
                  </section> : null}
                </div>
              ) : null}

              {tab === "package" ? (
                <div className={styles.controlStack}>
                  {data.internal_it_test_mode ? (
                    <p className={styles.securityNote}>บัญชี IT Admin และ IT Support ที่ยืนยันสิทธิ์แล้วสามารถเปลี่ยนโหมดทดสอบได้ ทุกการเปลี่ยนแปลงบันทึกใน Audit Log</p>
                  ) : null}
                  {data.internal_it_test_mode ? (
                    <section className={styles.controlSection} aria-label="ร้านทดสอบภายใน IT">
                      <div className={styles.controlSectionHeader}><div>
                        <span>INTERNAL QA ONLY</span><h4>ร้านทดสอบ IT · 900001</h4>
                      </div><strong>{data.internal_it_test_mode === "full" ? "เปิดสิทธิ์ครบ" : "จำลองแพ็กเกจ"}</strong></div>
                      <div className={styles.securityNote}>ใช้ข้อมูลและหน้าจอระบบจริง แต่ไม่สร้างยอดชำระเงินจากการเปลี่ยนแพ็กเกจทดสอบ ฝ่าย IT เท่านั้นที่ปรับโหมดนี้ได้</div>
                      <div className={styles.sectionActions}>
                        <button type="button" className={styles.primaryButton} disabled={busy || data.internal_it_test_mode === "full"}
                          onClick={()=>void mutate({action:"set_it_test_mode",it_test_mode:"full"},"เปิดทุกฟังก์ชันสำหรับทดสอบแล้ว",true)}>เปิดสิทธิ์ครบ</button>
                        <button type="button" className={styles.secondaryButton} disabled={busy || data.internal_it_test_mode === "simulate"}
                          onClick={()=>void mutate({action:"set_it_test_mode",it_test_mode:"simulate"},"เปิดการจำลองแพ็กเกจแล้ว",true)}>จำลองสิทธิ์แพ็กเกจ</button>
                      </div>
                      <div className={styles.formGrid}>
                        <label><span>แพ็กเกจสำหรับทดสอบ</span><select value={packageId} onChange={e=>selectPackage(e.target.value)}>
                          {data.packages.map(pkg=><option key={pkg.id} value={pkg.id}>{pkg.name} · {pkg.code}</option>)}
                        </select></label>
                      </div>
                      <div className={styles.sectionActions}>
                        <button type="button" className={styles.primaryButton} disabled={busy || !packageId}
                          onClick={()=>void mutate({action:"change_package",package_id:packageId},"เปลี่ยนแพ็กเกจทดสอบเรียบร้อย (ไม่สร้างรายการชำระเงินจริง)",true)}>
                          ใช้แพ็กเกจนี้สำหรับทดสอบ
                        </button>
                      </div>
                    </section>
                  ) : null}
                  <section className={styles.packageHero}>
                    <div>
                      <span>CURRENT PACKAGE</span>
                      <h4>{data.current_package?.name ?? "ยังไม่กำหนดแพ็กเกจ"}</h4>
                      <p>{data.current_package?.code ?? "—"} · {contractLabel(currentStatus)} · {data.contract?.billing_cycle === "yearly" ? "รายปี" : data.contract ? "รายเดือน" : "—"}</p>
                    </div>
                    <div className={styles.packageMetrics}><span>สาขา {data.contract?.max_branches ?? data.current_package?.max_branches ?? "—"}</span><span>อุปกรณ์ {data.contract?.max_devices ?? data.current_package?.max_devices ?? "—"}</span><span>ผู้ใช้ {data.contract?.max_users ?? data.current_package?.max_users ?? "—"}</span></div>
                  </section>

                  <TenantDiscountManager tenantId={tenantId} />

                  {isPrepaidPendingTrial ? (
                    <div className={styles.securityNote} role="status" style={{ display: "grid", gap: 5 }}>
                      <strong>ยืนยันรับชำระเงินล่วงหน้า {money(Number(lifecycleMeta.prepaid_amount_thb ?? 0))}</strong>
                      <span>สิทธิ์ทดลองใช้: {formatDate(data.lifecycle?.trial_started_at)} – {formatDate(data.lifecycle?.trial_expires_at)}</span>
                      <span>แพ็กเกจที่ชำระแล้วจะเริ่มหลังครบทดลองใช้: {formatDate(String(lifecycleMeta.prepaid_activation_due_at ?? data.lifecycle?.trial_expires_at ?? ""))}</span>
                      <small>ระยะเวลาแพ็กเกจที่ชำระแล้ว 30 วันนับจากการเปิดใช้แพ็กเกจจริง โดยไม่เรียกเก็บเงินซ้ำระหว่างทดลองใช้</small>
                    </div>
                  ) : null}

                  <section className={styles.quickStats}>
                    <article><span>{isTrial ? "เริ่มทดลองใช้" : "เปิดสัญญา"}</span><strong>{formatDate(data.contract?.start_at)}</strong><small>{isTrial ? "ยังไม่เริ่มนับแพ็กเกจชำระเงิน" : data.contract?.billing_cycle === "yearly" ? "รอบรายปี" : "รอบรายเดือน"}</small></article>
                    <article><span>{isTrial ? "หมดทดลองใช้" : "หมดอายุ"}</span><strong>{formatDate(data.contract?.end_at)}</strong><small>{isTrial ? "ตามเวลาสิทธิ์ทดลองใช้ในฐานข้อมูล" : data.contract?.end_at ? "POS ตรวจ ended_at อัตโนมัติ" : "ยังไม่กำหนด"}</small></article>
                    <article><span>คงเหลือ</span><strong>{data.contract?.days_remaining == null ? "—" : `${data.contract.days_remaining} วัน`}</strong><small>{contractLabel(currentStatus)}</small></article>
                    <article><span>Auto renew</span><strong>{data.contract?.auto_renew ? "เปิด" : "ปิด"}</strong><small>{isPrepaidPendingTrial ? "คงค่าไว้หลังครบ Trial" : "แก้ไขด้านล่าง"}</small></article>
                  </section>

                  {data.contract ? (
                    <section className={styles.controlSection}>
                      <div className={styles.controlSectionHeader}><div><span>CONTRACT PERIOD</span><h4>วันที่สัญญาและรอบบิล</h4></div><div className={styles.sectionActions}><span className={`${styles.controlPill} ${statusClass(currentStatus)}`}>{contractLabel(currentStatus)}</span>{canEditContract && !contractEditing ? <button type="button" className={styles.secondaryButton} onClick={() => { setContractEditing(true); setError(null); }}>แก้ไขสัญญา</button> : null}</div></div>
                      <p className={styles.sectionCopy}>{canEditContract
                        ? currentStatus === "expired"
                          ? "สัญญาหมดอายุแล้ว แต่ IT ยังแก้วันสัญญา/วันหมดอายุ หรือให้สิทธิ์พิเศษเพื่อแก้ปัญหาและจัดโปรโมชั่นรายร้านได้"
                          : "กด “แก้ไขสัญญา” แล้วเลือก ทดลอง 7 วัน / รายเดือน / รายปี พร้อมวันที่และ Auto renew"
                        : "สัญญาที่ถูกยกเลิกหรือกำลังรอเริ่มสิทธิ์ชำระล่วงหน้าต้องใช้ขั้นตอนเฉพาะก่อนแก้ไข"}</p>
                      <div className={styles.formGrid}>
                        <label><span>วันที่เปิดสัญญา</span><input type="date" value={contractStartDate} onChange={(e) => changeContractStart(e.target.value)} disabled={!canEditContract || !contractEditing} /></label>
                        <label><span>รอบสัญญา</span><select value={contractCycle} onChange={(e) => changeContractCycle(e.target.value as ContractPeriod)} disabled={!canEditBillingCycle || !contractEditing}><option value="trial_7d">ทดลอง 7 วัน</option><option value="monthly">รายเดือน</option><option value="yearly" disabled={!currentPackageYearlyAvailable}>รายปี{!currentPackageYearlyAvailable ? " · ยังไม่ตั้งราคา" : ""}</option></select><small>แก้รอบสัญญาได้โดยไม่แก้ Settlement/ใบเสร็จเดิม</small></label>
                        <label><span>วันหมดอายุ</span><input type="date" value={contractEndDate} onChange={(e) => setContractEndDate(e.target.value)} disabled={!canEditContract || !contractEditing || contractAutoEnd} /></label>
                        <label className={styles.switchLabel}><input type="checkbox" checked={contractAutoEnd} disabled={!canEditContract || !contractEditing} onChange={(e) => { const checked = e.target.checked; setContractAutoEnd(checked); if (checked) setContractEndDate(addContractDate(contractStartDate, contractCycle)); }} /><span>คำนวณวันหมดอายุอัตโนมัติ</span></label>
                        <label className={styles.switchLabel}><input type="checkbox" checked={contractAutoRenew} disabled={!canEditContract || !contractEditing} onChange={(e) => setContractAutoRenew(e.target.checked)} /><span>ต่ออายุอัตโนมัติ</span></label>
                        {isPaidActiveContract ? <label className={styles.span2}><span>เหตุผลการแก้ไขโดย IT (Audit)</span><textarea rows={2} value={contractEditReason} disabled={!contractEditing} onChange={(e) => setContractEditReason(e.target.value)} placeholder="เช่น แก้วันเริ่ม/วันหมดอายุที่บันทึกผิด หรือปรับตามสัญญาที่อนุมัติแล้ว" /><small>ระบบใส่เหตุผลเริ่มต้นไว้ให้แล้ว สามารถแก้ข้อความได้ก่อนบันทึก</small></label> : null}
                      </div>
                      {currentDue ? <div className={styles.securityNote}><strong>รอบที่ต้องชำระปัจจุบัน:</strong> {currentDue.status === "open" ? "รอชำระ" : currentDue.status === "overdue" ? "เกินกำหนด" : currentDue.status === "under_review" ? "รอตรวจสอบการชำระ" : currentDue.status === "pending" ? "รอดำเนินการ" : currentDue.status === "trial_due" ? "Trial ใกล้หมด" : currentDue.status === "trial" ? "ทดลองใช้" : currentDue.status === "upcoming" ? "ยังไม่ถึงกำหนด" : currentDue.status} · {money(Number(currentDue.amount_due ?? 0))} · ครบกำหนด {formatDate(currentDue.due_at)}</div> : null}
                    {isPrepaidPendingTrial ? <div className={styles.securityNote}>แพ็กเกจชำระล่วงหน้ารอเริ่มหลังครบ Trial ระบบปิดการแก้วันสัญญาชั่วคราวเพื่อไม่ให้สิทธิ์ลูกค้าหาย</div> : null}
                      {!currentPackageYearlyAvailable ? <div className={styles.securityNote}>แพ็กเกจนี้ยังไม่ได้กำหนดราคารายปีใน Package / Subscription จึงไม่เปิดให้เปลี่ยนเป็นรายปี เพื่อป้องกันสัญญาราคา 0 บาทโดยไม่ตั้งใจ</div> : null}
                      {isPaidActiveContract ? <div className={styles.securityNote}><strong>สัญญาชำระเงินจริง:</strong> เปลี่ยนระยะสัญญาได้ แต่ประวัติ Settlement และใบเสร็จเดิมจะไม่ถูกแก้ไข</div> : null}
                      {canGrantPromoExtension ? <div className={styles.promoGrant}>
                        <div><strong>สิทธิ์พิเศษ / โปรโมชั่นรายร้าน</strong><span>ต่ออายุฟรีโดยไม่สร้าง Settlement หรือใบเสร็จใหม่ ระบบบันทึกผู้แก้ เหตุผล และช่วงสิทธิ์ใน Audit</span></div>
                        <label><span>เหตุผลการให้สิทธิ์พิเศษ</span><input value={promoReason} onChange={(e) => setPromoReason(e.target.value)} placeholder="เช่น ชดเชยเหตุขัดข้อง หรือโปรโมชั่นฟรี 1 เดือน" disabled={busy} /></label>
                        <div className={styles.promoButtons}>
                          <button type="button" className={styles.secondaryButton} disabled={busy} onClick={() => void grantPromoExtension("days", 7, "ฟรี 7 วัน")}>ฟรี 7 วัน</button>
                          <button type="button" className={styles.successButton} disabled={busy} onClick={() => void grantPromoExtension("months", 1, "ฟรี 1 เดือน")}>ฟรี 1 เดือน</button>
                        </div>
                      </div> : null}
                      <div className={styles.packagePreview}><strong>{contractPeriodLabel(contractCycle)}</strong><span>{contractStartDate || "—"} → {contractEndDate || "—"}</span></div>
                      {contractEditing ? <div className={styles.sectionActions}><button className={styles.secondaryButton} type="button" disabled={busy} onClick={resetContractDraft}>ยกเลิกการแก้ไข</button><button className={styles.primaryButton} type="button" disabled={busy || !canEditContract || !contractStartDate || !contractEndDate || (contractCycle === "yearly" && !currentPackageYearlyAvailable)} onClick={async () => { if (isPaidActiveContract && contractEditReason.trim().length < 4) { setError("กรุณาระบุเหตุผลการแก้ไขสัญญาอย่างน้อย 4 ตัวอักษร เพื่อบันทึก Audit"); return; } await mutate({ action: "update_contract", contract_period: contractCycle, start_date: contractStartDate, end_date: contractAutoEnd ? undefined : contractEndDate, auto_calculate_end: contractAutoEnd, auto_renew: contractAutoRenew, admin_reason: contractEditReason }, "อัปเดตรอบสัญญาและสิทธิ์เรียบร้อย", true); }}>บันทึกการแก้ไขสัญญา</button></div> : null}
                    </section>
                  ) : null}

                  {data.contract?.status === "trial" ? (
                    <section className={styles.controlSection} aria-label="แก้แพ็กเกจระหว่างทดลองใช้">
                      <div className={styles.controlSectionHeader}>
                        <div><span>TRIAL PACKAGE REVISION · IT ADMIN</span><h4>เปลี่ยนแพ็กเกจระหว่างทดลองใช้</h4></div>
                        <span className={styles.controlPill}>ไม่สร้างใบเสร็จ / ไม่เปิดแพ็กเกจชำระเงินจริง</span>
                      </div>
                      <p className={styles.sectionCopy}>
                        เจ้าหน้าที่ IT เปลี่ยนแพ็กเกจ Trial ได้หลายครั้งโดยใช้สัญญาเดิม คงวันทดลองและบันทึกประวัติทุกครั้ง
                        โหมดขายเดิมที่แพ็กเกจใหม่ไม่รองรับจะกลับไปใช้ค่าเริ่มต้นของแพ็กเกจใหม่
                      </p>
                      <div className={styles.formGrid}>
                        <label><span>แพ็กเกจทดลองใหม่</span>
                          <select value={packageId} onChange={(event) => selectPackage(event.target.value)} disabled={busy}>
                            {data.packages.map((pkg) => <option key={pkg.id} value={pkg.id}>{pkg.name} · {pkg.code}</option>)}
                          </select>
                        </label>
                        <label className={styles.span2}><span>เหตุผลการแก้ไข (บันทึก Audit)</span>
                          <input value={changeReason} onChange={(event) => setChangeReason(event.target.value)}
                            placeholder="เช่น ปรับจาก Starter เป็น Business ระหว่างทดลอง" disabled={busy}/>
                        </label>
                      </div>
                      {isPrepaidPendingTrial ? (
                        <div className={styles.securityNote}>ร้านนี้มีแพ็กเกจชำระล่วงหน้าที่รอเริ่มหลัง Trial ต้องตรวจสอบสิทธิ์ที่ชำระแล้วก่อนเปลี่ยนแพ็กเกจ</div>
                      ) : hasOpenBillingRequest ? (
                        <div className={styles.securityNote}>มีรายการชำระรอตรวจสอบ กรุณาจัดการรายการเดิมในตารางชำระแพ็กเกจก่อนแก้ Trial</div>
                      ) : null}
                      <div className={styles.sectionActions}>
                        <button type="button" className={styles.primaryButton}
                          disabled={busy || !canReviseTrialPackage || changeReason.trim().length < 4 ||
                            (data.contract?.billing_cycle === "yearly" && !selectedPackageYearlyAvailable) ||
                            (selectedPackage?.code === "custom" && customTerms?.status !== "approved" && customTerms?.status !== "active")}
                          onClick={() => void mutate({
                            action: "revise_trial_package",
                            package_id: packageId,
                            admin_reason: changeReason
                          }, "บันทึกการเปลี่ยนแพ็กเกจ Trial แล้ว โดยไม่เปลี่ยนประวัติการชำระเงิน", true)}>
                          บันทึกแพ็กเกจทดลองใหม่
                        </button>
                      </div>
                      {data.contract?.billing_cycle === "yearly" && !selectedPackageYearlyAvailable ?
                        <div className={styles.securityNote}>สัญญาเดิมเป็นรายปี แต่แพ็กเกจใหม่ไม่มีราคารายปี กรุณาแก้รอบสัญญาก่อน</div> : null}
                      <small>การเปลี่ยนเป็นแพ็กเกจชำระเงินจริงต้องใช้ส่วน FIRST BILLING และตรวจหลักฐานรับเงินเท่านั้น</small>
                    </section>
                  ) : null}

                  <section className={styles.controlSection}>
                    <div className={styles.controlSectionHeader}>
                      <div><span>FIRST BILLING / PACKAGE PAYMENT</span><h4>{isTrial ? "เตรียมชำระรอบแรกเพื่อเปิดแพ็กเกจจริง" : "เตรียมรายการชำระสำหรับแพ็กเกจ"}</h4></div>
                      <small>Tenants / Stores ตั้งค่าร้านและแพ็กเกจเท่านั้น · ใบเสร็จออกอัตโนมัติหลัง IT ตรวจเงินเข้าจริง</small>
                    </div>

                    <div className={styles.securityNote} role="note">
                      <strong>ลำดับที่ถูกต้อง:</strong> สร้างรายการชำระจากหน้านี้ → เปิด “ตารางชำระแพ็กเกจ” → ตรวจยอดเงินจริงจากธนาคาร →
                      กดอนุมัติ → ระบบเปิด/ต่อแพ็กเกจ สร้างรอบบิล และออกใบเสร็จพร้อมกันอัตโนมัติ
                    </div>

                    {latestReceipt ? <div className={styles.packagePreview}>
                      <strong>ใบเสร็จล่าสุด {latestReceipt.number}</strong>
                      <span>{formatDate(latestReceipt.issued_at)} · {money(latestReceipt.amount)} · ออกแล้วจาก Settlement ที่ยืนยันเงินจริง</span>
                    </div> : null}

                    {hasOpenBillingRequest ? <div className={styles.securityNote} role="status" style={{ display: "grid", gap: 6 }}>
                      <strong>มีรายการชำระรอตรวจสอบแล้ว · {latestBillingRequest?.status === "under_review" ? "กำลังตรวจสอบ" : "รอตรวจสอบ"}</strong>
                      <span>ยอดตามแพ็กเกจ {money(latestBillingRequest?.expected_amount ?? 0)} · {latestBillingRequest?.billing_interval === "yearly" ? "รายปี" : "รายเดือน"}</span>
                      <small>ยังไม่ออกใบเสร็จจนกว่า IT จะตรวจรายการธนาคารและกดอนุมัติ</small>
                      <div className={styles.sectionActions}>
                        <Link className={styles.primaryButton} href={`/it-admin/subscription-payments/${tenantId}`}>เปิดตรวจสอบการชำระ →</Link>
                      </div>
                    </div> : <>
                      <div className={styles.formGrid}>
                        <label><span>แพ็กเกจ</span><select value={packageId} onChange={(e) => selectPackage(e.target.value)}>{data.packages.map((pkg) => <option value={pkg.id} key={pkg.id}>{pkg.name} · {pkg.code}</option>)}</select></label>
                        <label><span>รอบชำระ</span><select value={billingCycle} onChange={(e) => changePackageCycle(e.target.value as BillingCycle)}><option value="monthly">รายเดือน</option><option value="yearly" disabled={!selectedPackageYearlyAvailable}>รายปี{!selectedPackageYearlyAvailable ? " · ยังไม่ตั้งราคา" : ""}</option></select></label>
                        <label className={styles.span2}><span>หมายเหตุภายใน (Audit)</span><input placeholder={isTrial ? "เช่น เตรียมเปิดแพ็กเกจจริงหลังตรวจรับเงินรอบแรก" : "เช่น ลูกค้าขอต่ออายุ/เปลี่ยนแพ็กเกจ"} value={changeReason} onChange={(e) => setChangeReason(e.target.value)} /></label>
                      </div>
                      {!selectedPackageYearlyAvailable ? <div className={styles.securityNote}>แพ็กเกจที่เลือกยังไม่มีราคารายปี ระบบจะยังไม่สร้างรายการรายปีจนกว่าจะตั้งราคาในระบบ IT</div> : null}
                      {selectedPackage?.code === "custom" && customTerms?.status !== "approved" && customTerms?.status !== "active" ?
                        <div className={styles.securityNote}>ก่อนเปลี่ยนเป็น CUSTOM ต้องบันทึกและอนุมัติร่างข้อเสนอในเมนู กำหนดรายละเอียดแพ็กเกจ ก่อนสร้างรายการชำระ</div> : null}
                      {selectedPackage ? <div className={styles.packagePreview}>
                        <strong>{selectedPackage.name}</strong>
                        <span>{billingCycle === "yearly" ? "รายปี" : "รายเดือน"} · ยอดที่ต้องตรวจรับ {money(selectedPackageAmount)} · รอบบริการจริงจะเริ่มจาก Settlement</span>
                      </div> : null}
                      <div className={styles.sectionActions}>
                        <button className={styles.primaryButton} type="button"
                          disabled={busy || isPrepaidPendingTrial || !packageId || selectedPackageAmount <= 0 ||
                            (selectedPackage?.code === "custom" && customTerms?.status !== "approved" && customTerms?.status !== "active") ||
                            (billingCycle === "yearly" && !selectedPackageYearlyAvailable)}
                          onClick={() => void mutate({
                            action: "prepare_paid_package",
                            package_id: packageId,
                            billing_cycle: billingCycle,
                            auto_renew: changeAutoRenew,
                            admin_reason: changeReason
                          }, "สร้างรายการชำระแล้ว กรุณาไปตารางชำระแพ็กเกจเพื่อตรวจเงินเข้าและอนุมัติ", true)}>
                          {isTrial ? "สร้างรายการชำระรอบแรก" : "สร้างรายการชำระแพ็กเกจ"}
                        </button>
                        <Link className={styles.secondaryButton} href={`/it-admin/subscription-payments/${tenantId}`}>ไปตารางชำระแพ็กเกจ</Link>
                        <Link className={styles.secondaryButton} href={`/it-admin/tenants/${tenantId}/addons`}>Add-ons เฉพาะร้าน →</Link>
                      </div>
                    </>}
                  </section>

                  <section className={styles.controlSection}>
                    <div className={styles.controlSectionHeader}><div><span>PACKAGE ACCESS</span><h4>หยุด / เปิดแพ็กเกจและข้อความแจ้งลูกค้า</h4></div><span className={`${styles.controlPill} ${statusClass(currentStatus)}`}>{contractLabel(currentStatus)}</span></div>
                    <div className={styles.noticeEditorGrid}>
                      <div className={styles.noticeFields}>
                        <label><span>หัวข้อที่ลูกค้าเห็น</span><input value={notice.customer_title} onChange={(e) => setNotice((v) => ({ ...v, customer_title: e.target.value }))} /></label>
                        <label><span>ข้อความที่ลูกค้าเห็นบน POS</span><textarea rows={4} placeholder="อธิบายสาเหตุและวิธีติดต่อ..." value={notice.customer_message} onChange={(e) => setNotice((v) => ({ ...v, customer_message: e.target.value }))} /></label>
                        <label><span>เหตุผลภายใน IT (ลูกค้าไม่เห็น)</span><textarea rows={3} placeholder="บันทึกเหตุผลสำหรับ Audit Log" value={notice.admin_reason} onChange={(e) => setNotice((v) => ({ ...v, admin_reason: e.target.value }))} /></label>
                      </div>
                      <div className={styles.posNoticePreview}>
                        <span>POS POPUP PREVIEW</span>
                        <div className={styles.previewLogo} style={profile.logo_url ? { backgroundImage: `url(${profile.logo_url})` } : undefined}>{!profile.logo_url ? "CP" : null}</div>
                        <strong>{notice.customer_title || "ระบบถูกระงับชั่วคราว"}</strong>
                        <p>{notice.customer_message || "ข้อความแจ้งลูกค้าจะแสดงตรงนี้"}</p>
                        <small>{storeName}</small>
                      </div>
                    </div>
                    <div className={styles.packageActionBar}>
                      <button type="button" className={styles.warningButton} disabled={busy || !canSuspend || notice.customer_message.trim().length < 4 || notice.admin_reason.trim().length < 4} onClick={() => void mutate({ action: "suspend_package", ...notice }, "หยุดแพ็กเกจชั่วคราวแล้ว", true)}>หยุดแพ็กเกจชั่วคราว</button>
                      <button type="button" className={styles.successButton} disabled={busy || !canResume} onClick={() => void mutate({ action: "resume_package" }, "เปิดแพ็กเกจกลับมาใช้งานแล้ว", true)}>เปิดใช้งานต่อ</button>
                      <button type="button" className={styles.dangerOutlineButton} disabled={busy || !canCancel || notice.admin_reason.trim().length < 4} onClick={() => void mutate({ action: "cancel_subscription", ...notice }, "ยกเลิกแพ็กเกจแล้ว", true)}>ยกเลิกแพ็กเกจ</button>
                    </div>
                    <div className={styles.securityNote}>POS ใช้สถานะสัญญาและ ended_at เป็น Feature Gate อยู่แล้ว ส่วนข้อความลูกค้าและเหตุผลภายใน IT แยกคนละฟิลด์เพื่อป้องกันข้อมูลภายใน IT หลุดไปยังหน้าขาย POS</div>
                  </section>
                </div>
              ) : null}

              {tab === "danger" ? (
                <div className={styles.controlStack}>
                  <section className={styles.controlSection}>
                    <div className={styles.controlSectionHeader}><div><span>STORE ACCESS</span><h4>เปิด / ปิดร้าน</h4></div><span className={`${styles.controlPill} ${data.tenant.is_active ? styles.controlGood : styles.controlMuted}`}>{data.tenant.is_active ? "เปิดใช้งาน" : "ปิดใช้งาน"}</span></div>
                    <p className={styles.sectionCopy}>การปิดร้านเป็น Soft disable ข้อมูลยังอยู่ครบ สามารถเปิดกลับได้ภายหลัง</p>
                    <div className={styles.formGrid}><label className={styles.span2}><span>เหตุผลการปิดร้าน</span><textarea rows={3} value={deleteReason} onChange={(e) => setDeleteReason(e.target.value)} placeholder="เหตุผลสำหรับ Audit Log" /></label></div>
                    <div className={styles.sectionActions}>
                      {data.tenant.is_active ? <button type="button" className={styles.warningButton} disabled={busy || deleteReason.trim().length < 4} onClick={() => void mutate({ action: "deactivate_store", admin_reason: deleteReason }, "ปิดร้านชั่วคราวแล้ว", true)}>ปิดร้านชั่วคราว</button> : <button type="button" className={styles.successButton} disabled={busy} onClick={() => void mutate({ action: "reactivate_store" }, "เปิดร้านกลับมาใช้งานแล้ว", true)}>เปิดร้านกลับมาใช้งาน</button>}
                    </div>
                  </section>

                  {canDelete ? <section className={`${styles.controlSection} ${styles.dangerSection}`}>
                    <div className={styles.controlSectionHeader}><div><span>PERMANENT DELETE · IT SUPPORT</span><h4>ตรวจสอบและอนุมัติการลบถาวร</h4></div><strong>ต้องผ่านคิวอนุมัติ</strong></div>
                    <div className={styles.dangerWarning}>
                      <strong>ห้ามลบข้อมูลทันทีเพียงเพราะร้านถูกระงับหรือปิดใช้งาน</strong>
                      <p>ต้องผ่านช่วงผ่อนผันการชำระเงินและระยะเก็บรักษาข้อมูลก่อน จากนั้น IT Support ต้องตรวจสอบสถานะ รหัสร้าน เหตุผล และการปลดอุปกรณ์ MDM ให้เสร็จ ระบบจึงอนุญาตให้ลบข้อมูลร้าน สาขา รายการขาย สต๊อก คำสั่ง และสิทธิ์ใช้งานผ่านขั้นตอนที่มี Audit</p>
                    </div>
                    <div className={styles.sectionActions}>
                      <Link className={styles.dangerButton} href="/it-admin/deletion-reviews" onClick={onClose}>
                        ไปตรวจสอบและยืนยันการลบถาวร
                      </Link>
                    </div>
                  </section> : <section className={styles.controlSection}>
                    <div className={styles.controlSectionHeader}><div><span>DELETE PERMISSION</span><h4>การลบร้านถาวร</h4></div><strong>IT Support เท่านั้น</strong></div>
                    <p className={styles.sectionCopy}>IT Admin สามารถจัดการร้านและระงับการใช้งานได้ แต่การลบถาวรต้องผ่านคิวอนุมัติและ IT Support ผู้มีสิทธิ์เต็มเท่านั้น</p>
                  </section>}
                </div>
              ) : null}
            </div>

            <footer className={dashboardStyles.sectionFooter}>
              <span>กด Esc หรือปุ่มกลับเพื่อกลับหน้าตั้งค่าหลัก</span>
              <button type="button" className={dashboardStyles.backButton} onClick={() => setTab("overview")} disabled={busy}>กลับหน้าตั้งค่า</button>
            </footer>
          </section>
        </div>
      ) : null}

      {confirmationDialog}
      {notificationLanguageOpen ? <TenantNotificationLanguageModal tenantId={tenantId} onClose={() => setNotificationLanguageOpen(false)} /> : null}
    </div>
  );
}
