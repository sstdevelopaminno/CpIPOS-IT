import { appendAuditLog } from "@/lib/audit-log";
import { isCurrentSubscriptionContract, summarizeContractIntegrity, type ContractIntegrityCandidate } from "@/lib/contract-integrity";
import { getTenantLimits, invalidateTenantFeatureGateCache } from "@/lib/feature-gate";
import { fail, ok } from "@/lib/http";
import { guardItAdminError, parseTenantParam, requireItAdmin } from "@/lib/it-admin-guard";
import { POS_SALES_MODE_KEYS, type PosSalesModeKey } from "@/lib/pos-sales-modes";
import { getSalesModeSelectionError, normalizeRequestedPosSalesModes } from "@/lib/pos-sales-mode-entitlements";
import { ensureCustomSalesModePrerequisites } from "@/lib/services/it-admin/custom-sales-mode-provisioning";

type ContractPayload = {
  plan_id?: string;
  status?: "trial" | "active" | "suspended" | "expired" | "cancelled";
  billing_interval?: "monthly" | "yearly";
  amount_per_cycle?: number | null;
  currency?: string | null;
  start_date?: string;
  end_date?: string | null;
  max_branches?: number | null;
  max_devices?: number | null;
  max_users?: number | null;
  sales_modes?: Partial<Record<PosSalesModeKey, boolean>> | null;
};

type ContractRow = {
  id: string;
  tenant_id: string;
  package_id: string;
  status: string;
  started_at: string;
  ended_at: string | null;
  branch_limit: number | null;
  terminal_limit_per_branch: number | null;
  max_branches: number | null;
  max_devices: number | null;
  max_users: number | null;
  billing_interval: string | null;
  amount_per_cycle: number | null;
  currency: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
};

type PlanPriceRow = {
  id: string;
  monthly_price: number | null;
  yearly_price: number | null;
  max_branches: number | null;
  max_devices: number | null;
  max_users: number | null;
  metadata: Record<string, unknown> | null;
};

const CONTRACT_SELECT =
  "id,tenant_id,package_id,status,started_at,ended_at,branch_limit,terminal_limit_per_branch,max_branches,max_devices,max_users,billing_interval,amount_per_cycle,currency,metadata,created_at";

const CONTRACT_INTEGRITY_SELECT = "id,status,started_at,ended_at";

export async function GET(_req: Request, context: { params: Promise<{ tenantId: string }> }) {
  try {
    const { supabase } = await requireItAdmin();
    const { tenantId: tenantIdParam } = await context.params;
    const tenantId = parseTenantParam(tenantIdParam);

    const [{ data: plans, error: plansError }, { data: contract, error: contractError }, { data: integrityRows, error: integrityError }, limits] = await Promise.all([
      supabase
        .from("subscription_packages")
        .select("id,code,name,monthly_price,yearly_price,max_branches,max_devices,max_users,metadata,status,is_active")
        .order("monthly_price", { ascending: true }),
      supabase
        .from("tenant_subscription_contracts")
        .select(CONTRACT_SELECT)
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle<ContractRow>(),
      supabase
        .from("tenant_subscription_contracts")
        .select(CONTRACT_INTEGRITY_SELECT)
        .eq("tenant_id", tenantId)
        .in("status", ["active", "trial"])
        .returns<ContractIntegrityCandidate[]>(),
      getTenantLimits(tenantId)
    ]);

    if (plansError) {
      throw new Error(plansError.message);
    }
    if (contractError) {
      throw new Error(contractError.message);
    }
    if (integrityError) throw new Error("contract_integrity_read_failed:" + integrityError.message);

    return ok({
      plans: plans ?? [],
      active_contract: contract ?? null,
      contract_integrity: summarizeContractIntegrity(integrityRows ?? []),
      limits
    });
  } catch (error) {
    return guardItAdminError(error);
  }
}

export async function PATCH(req: Request, context: { params: Promise<{ tenantId: string }> }) {
  try {
    const { auth, supabase, requestMeta } = await requireItAdmin();
    const { tenantId: tenantIdParam } = await context.params;
    const tenantId = parseTenantParam(tenantIdParam);
    const body = (await req.json().catch(() => ({}))) as ContractPayload;

    const { data: latestContract, error: latestError } = await supabase
      .from("tenant_subscription_contracts")
      .select(CONTRACT_SELECT)
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle<ContractRow>();

    if (latestError) {
      throw new Error(latestError.message);
    }

    const { data: integrityRows, error: integrityError } = await supabase
      .from("tenant_subscription_contracts")
      .select(CONTRACT_INTEGRITY_SELECT)
      .eq("tenant_id", tenantId)
      .in("status", ["active", "trial"])
      .returns<ContractIntegrityCandidate[]>();
    if (integrityError) throw new Error("contract_integrity_read_failed:" + integrityError.message);
    const integrity = summarizeContractIntegrity(integrityRows ?? []);
    if (integrity.has_conflict || integrity.has_invalid_dates) {
      return fail("contract_integrity_conflict",
        "พบสัญญาที่มีผลใช้งานซ้อนกันหรือช่วงวันผิดปกติ กรุณาตรวจสอบสัญญาและการเงินกับฝ่าย IT ก่อนแก้ไข", 409);
    }
    // A PATCH must not reactivate another contract while a different grant
    // is currently effective. A financial handover needs an atomic workflow.
    if ((body.status === "active" || body.status === "trial") &&
        (integrityRows ?? []).some(row => isCurrentSubscriptionContract(row) &&
          row.id !== latestContract?.id)) {
      return fail("contract_transition_requires_review",
        "ต้องตรวจสอบและสิ้นสุดสัญญาปัจจุบันโดยฝ่าย IT ก่อนเปิดสัญญาใหม่", 409);
    }

    // This legacy route is still reachable from the per-tenant admin screen.
    // It may correct trial dates and sales modes, but must not bypass settlement
    // with active -> trial downgrade or direct trial package reassignment.
    if (!latestContract && body.status === "active") {
      return fail("first_paid_activation_requires_settlement",
        "สัญญาใหม่ที่มีสถานะใช้งานต้องผ่านการตรวจรับเงินก่อนเปิดแพ็กเกจจริง กรุณาสร้าง Trial หรือใช้ขั้นตอนชำระแพ็กเกจ", 409);
    }
    if (latestContract && body.status === "trial" && latestContract.status !== "trial") {
      return fail("trial_reactivation_requires_review",
        "ไม่สามารถเปลี่ยนสัญญาชำระเงินจริงกลับเป็น Trial เพื่อข้ามการชำระ กรุณาใช้เมนูสัญญาหรือ Settlement ที่ได้รับอนุมัติ", 409);
    }
    if (latestContract && body.plan_id && body.plan_id !== latestContract.package_id &&
        latestContract.status !== "trial") {
      return fail("paid_plan_change_requires_settlement",
        "การเปลี่ยนแพ็กเกจของสัญญาที่ไม่ใช่ Trial ต้องสร้างรายการชำระและตรวจรับเงินจริงก่อน ห้ามเปลี่ยนผ่านหน้าบันทึกสัญญา", 409);
    }
    if (latestContract?.status === "trial" && body.plan_id &&
        body.plan_id !== latestContract.package_id) {
      return fail("trial_package_use_store_control",
        "แก้แพ็กเกจระหว่างทดลองได้ที่ ร้านค้า / Tenants → แพ็กเกจและสิทธิ์ → เปลี่ยนแพ็กเกจระหว่างทดลองใช้ เพื่อบันทึกเหตุผลและตรวจสถานะการชำระ", 409);
    }
    const nowIso = new Date().toISOString();
    const patch: Record<string, unknown> = {};

    if (typeof body.plan_id === "string" && body.plan_id.trim()) {
      patch.package_id = body.plan_id.trim();
    }
    if (typeof body.status === "string") {
      patch.status = body.status;
    }
    if (body.billing_interval === "monthly" || body.billing_interval === "yearly") {
      patch.billing_interval = body.billing_interval;
    }
    if (typeof body.amount_per_cycle === "number" && Number.isFinite(body.amount_per_cycle)) {
      patch.amount_per_cycle = Math.max(0, body.amount_per_cycle);
    }
    if (typeof body.currency === "string" && body.currency.trim()) {
      patch.currency = body.currency.trim().slice(0, 3).toUpperCase();
    }
    if (typeof body.start_date === "string" && body.start_date.trim()) {
      patch.started_at = `${body.start_date.trim()}T00:00:00.000Z`;
    }
    if (body.end_date === null) {
      patch.ended_at = null;
    } else if (typeof body.end_date === "string" && body.end_date.trim()) {
      patch.ended_at = `${body.end_date.trim()}T23:59:59.999Z`;
    }

    if (typeof body.max_branches === "number") {
      patch.max_branches = Math.max(1, Math.trunc(body.max_branches));
      patch.branch_limit = patch.max_branches;
    }
    if (typeof body.max_devices === "number") {
      patch.max_devices = Math.max(1, Math.trunc(body.max_devices));
      patch.terminal_limit_per_branch = patch.max_devices;
    }
    if (typeof body.max_users === "number") {
      patch.max_users = Math.max(1, Math.trunc(body.max_users));
    }

    const hasSalesModesField = Object.prototype.hasOwnProperty.call(body, "sales_modes");
    if (hasSalesModesField) {
      const metadata = { ...(latestContract?.metadata ?? {}) };
      if (body.sales_modes === null) {
        delete metadata.sales_modes;
      } else {
        if (!body.sales_modes || typeof body.sales_modes !== "object" || Array.isArray(body.sales_modes)) {
          return fail("invalid_sales_modes", "sales_modes must be an object or null.", 422);
        }
        const raw = body.sales_modes as Record<string, unknown>;
        const unknownKeys = Object.keys(raw).filter(
          (key) => !(POS_SALES_MODE_KEYS as readonly string[]).includes(key)
        );
        if (unknownKeys.length > 0 ||
            Object.values(raw).some((value) => typeof value !== "boolean")) {
          return fail("invalid_sales_modes", "Sales mode keys and values are invalid.", 422);
        }
        metadata.sales_modes = normalizeRequestedPosSalesModes(raw);
      }
      patch.metadata = metadata;
    }

    // A plan change must not carry explicit sales-mode overrides from the old
    // package into the new package. If IT does not submit sales_modes together
    // with the plan change, remove the old override so CpIPOS falls back to the
    // new package's default_sales_modes and sales_mode_limit.
    if (
      latestContract &&
      patch.package_id &&
      latestContract.package_id !== patch.package_id &&
      !hasSalesModesField
    ) {
      const metadata = { ...(latestContract.metadata ?? {}) };
      delete metadata.sales_modes;
      patch.metadata = metadata;
    }

    if (Object.keys(patch).length === 0) {
      return fail("empty_patch", "No contract update fields provided.", 422);
    }

    // A pure RW mode switch must never reset the negotiated CUSTOM price,
    // billing interval or branch/device/user quotas to plan defaults.
    const rwModeOnlyChange = Boolean(latestContract && hasSalesModesField &&
      Object.keys(patch).every(key => key === "metadata") &&
      (normalizeRequestedPosSalesModes(latestContract.metadata?.sales_modes).retail_wholesale ||
        normalizeRequestedPosSalesModes(body.sales_modes).retail_wholesale));
    const pricePackageId = String(patch.package_id ?? latestContract?.package_id ?? "");
    if ((patch.package_id || patch.billing_interval || hasSalesModesField) && pricePackageId) {
      const billingInterval = String(patch.billing_interval ?? latestContract?.billing_interval ?? "monthly");
      const { data: planPrice, error: planPriceError } = await supabase
        .from("subscription_packages")
        .select("id,monthly_price,yearly_price,max_branches,max_devices,max_users,metadata")
        .eq("id", pricePackageId)
        .maybeSingle<PlanPriceRow>();
      if (planPriceError) {
        throw new Error(planPriceError.message);
      }
      if (planPrice) {
        if (hasSalesModesField && body.sales_modes !== null && body.sales_modes) {
          const rawLimit = Number(planPrice.metadata?.sales_mode_limit ?? 0);
          const salesModeLimit = Number.isFinite(rawLimit) && rawLimit > 0
            ? Math.min(POS_SALES_MODE_KEYS.length, Math.trunc(rawLimit))
            : null;
          const selectedModes = normalizeRequestedPosSalesModes(body.sales_modes);
          const enabledCount = POS_SALES_MODE_KEYS.filter((key) => selectedModes[key]).length;
          if (salesModeLimit !== null && enabledCount > salesModeLimit) {
            return fail(
              "sales_mode_limit_exceeded",
              `แพ็กเกจนี้เปิดโหมดขายได้สูงสุด ${salesModeLimit} โหมด`,
              422
            );
          }
        }
        if (!rwModeOnlyChange && patch.amount_per_cycle === undefined) {
          patch.amount_per_cycle = billingInterval === "yearly" ? planPrice.yearly_price ?? planPrice.monthly_price ?? 0 : planPrice.monthly_price ?? 0;
          patch.currency = patch.currency ?? "THB";
        }
        const packageMetadata = planPrice.metadata ?? {};
        const singleRegister =
          String(packageMetadata.login_mode ?? "").toLowerCase() === "single_register" ||
          String(packageMetadata.branch_selection ?? "").toLowerCase() === "hidden" ||
          packageMetadata.no_branch_mode === true ||
          packageMetadata.single_device_mode === true;
        if (!rwModeOnlyChange && patch.max_branches === undefined) {
          patch.max_branches = singleRegister ? 1 : Math.max(1, Math.trunc(Number(planPrice.max_branches ?? 1)));
          patch.branch_limit = patch.max_branches;
        }
        if (!rwModeOnlyChange && patch.max_devices === undefined) {
          patch.max_devices = singleRegister ? 1 : Math.max(1, Math.trunc(Number(planPrice.max_devices ?? 1)));
          patch.terminal_limit_per_branch = patch.max_devices;
        }
        if (!rwModeOnlyChange && patch.max_users === undefined && planPrice.max_users != null) {
          patch.max_users = Math.max(1, Math.trunc(Number(planPrice.max_users)));
        }
      }
    }

    const effectiveStatus = String(patch.status ?? latestContract?.status ?? "trial");
    const effectiveAmount = Number(patch.amount_per_cycle ?? latestContract?.amount_per_cycle ?? 0);
    const requestedPlanChanged = Boolean(latestContract && patch.package_id && latestContract.package_id !== patch.package_id);
    const requestedIntervalChanged = Boolean(latestContract && patch.billing_interval &&
      latestContract.billing_interval !== patch.billing_interval);
    const initialPaidActivation = !latestContract && effectiveStatus === "active" && effectiveAmount > 0;
    const paidPlanActivation = Boolean(latestContract && effectiveStatus === "active" && effectiveAmount > 0 &&
      (["trial","expired","cancelled"].includes(latestContract.status) || requestedPlanChanged || requestedIntervalChanged));

    if (initialPaidActivation || paidPlanActivation) {
      return fail(
        "paid_activation_requires_settlement",
        "แพ็กเกจที่มีค่าบริการต้องเปิดผ่านการยืนยันรับเงินจริง เพื่อสร้างรอบบิลและใบเสร็จทุกครั้ง",
        409
      );
    }

    // Both IT contract editors must provision the same cashier menu and stock
    // rights for any CUSTOM tenant selected by IT. A fixed plan must never
    // receive Optical/Recycling via an accidental partial payload.
    if (hasSalesModesField && body.sales_modes !== null && body.sales_modes) {
      const grantPlanId=String(patch.package_id ?? latestContract?.package_id ?? "");
      const selected=await supabase.from("subscription_packages").select("code,metadata")
        .eq("id",grantPlanId).maybeSingle();
      if (selected.error || !selected.data) {
        return fail("sales_modes_package_lookup_failed",
          "ไม่สามารถตรวจสอบแพ็กเกจสำหรับโหมดขายได้",503);
      }
      const nextModes=normalizeRequestedPosSalesModes(body.sales_modes);
      const validation=getSalesModeSelectionError(nextModes,selected.data.code,selected.data.metadata);
      if (validation) {
        return fail(validation,
          validation==="retail_wholesale_requires_custom" || validation==="retail_wholesale_requires_exclusive_mode"
            ? "RW เปิดเฉพาะ CUSTOM และต้องเลือกเป็นโหมดขายเดียว"
            : validation==="recycling_mode_requires_custom"
            ? "โหมด Recycling เปิดให้ลูกค้า CUSTOM ทุกร้านที่ซื้อสิทธิ์นี้เท่านั้น"
            : validation==="optical_mode_requires_custom"
              ? "โหมดร้านแว่นตาต้องเป็นแพ็กเกจ CUSTOM"
              : "กรุณาตรวจสอบโหมดที่เปิดให้ตรงกับข้อกำหนดแพ็กเกจ",422);
      }
      if (String(selected.data.code).toLowerCase()==="custom") {
        await ensureCustomSalesModePrerequisites(supabase,tenantId,nextModes);
      }
    }

    let updated: ContractRow;
    if (latestContract) {
      const { data, error } = await supabase
        .from("tenant_subscription_contracts")
        .update(patch)
        .eq("id", latestContract.id)
        .eq("tenant_id", tenantId)
        .select(CONTRACT_SELECT)
        .single<ContractRow>();

      if (error) {
        throw new Error(error.message);
      }
      updated = data;
    } else {
      if (!patch.package_id) {
        return fail("plan_required", "plan_id is required for initial contract creation.", 422);
      }
      const { data, error } = await supabase
        .from("tenant_subscription_contracts")
        .insert({
          tenant_id: tenantId,
          package_id: patch.package_id,
          contract_type: "saas",
          billing_interval: patch.billing_interval ?? "monthly",
          deployment_mode: "cloud",
          status: patch.status ?? "trial",
          branch_limit: patch.max_branches ?? 1,
          terminal_limit_per_branch: patch.max_devices ?? 1,
          max_branches: patch.max_branches ?? 1,
          max_devices: patch.max_devices ?? 1,
          max_users: patch.max_users ?? null,
          amount_per_cycle: patch.amount_per_cycle ?? 0,
          currency: patch.currency ?? "THB",
          started_at: patch.started_at ?? nowIso,
          ended_at: patch.ended_at ?? null,
          metadata: patch.metadata ?? {}
        })
        .select(CONTRACT_SELECT)
        .single<ContractRow>();

      if (error) {
        throw new Error(error.message);
      }
      updated = data;
    }

    invalidateTenantFeatureGateCache(tenantId);
    if (patch.package_id) {
      const { error: tenantPackageError } = await supabase.from("tenants").update({ package_id: patch.package_id }).eq("id", tenantId);
      if (tenantPackageError) {
        throw new Error(tenantPackageError.message);
      }
    }

    const planChanged = Boolean(latestContract && patch.package_id && latestContract.package_id !== patch.package_id);
    const previousStatus = latestContract?.status ?? null;
    const nextStatus = String(updated.status);

    await appendAuditLog({
      tenantId,
      actorUserId: auth.userId,
      actorRole: "it_admin",
      action: latestContract ? "contract_updated" : "contract_created",
      targetTable: "tenant_subscription_contracts",
      targetId: updated.id,
      beforeData: latestContract ?? undefined,
      afterData: updated,
      metadata: {
        changed_fields: Object.keys(patch)
      },
      ipAddress: requestMeta.ipAddress ?? undefined,
      userAgent: requestMeta.userAgent ?? undefined
    });

    if (planChanged) {
      await appendAuditLog({
        tenantId,
        actorUserId: auth.userId,
        actorRole: "it_admin",
        action: "plan_changed",
        targetTable: "tenant_subscription_contracts",
        targetId: updated.id,
        metadata: {
          from_plan_id: latestContract?.package_id ?? null,
          to_plan_id: updated.package_id
        },
        ipAddress: requestMeta.ipAddress ?? undefined,
        userAgent: requestMeta.userAgent ?? undefined
      });
    }

    if (previousStatus && previousStatus !== nextStatus) {
      if (nextStatus === "suspended") {
        await appendAuditLog({
          tenantId,
          actorUserId: auth.userId,
          actorRole: "it_admin",
          action: "contract_suspended",
          targetTable: "tenant_subscription_contracts",
          targetId: updated.id,
          metadata: {
            from_status: previousStatus,
            to_status: nextStatus
          },
          ipAddress: requestMeta.ipAddress ?? undefined,
          userAgent: requestMeta.userAgent ?? undefined
        });
      }

      if (previousStatus === "suspended" && (nextStatus === "active" || nextStatus === "trial")) {
        await appendAuditLog({
          tenantId,
          actorUserId: auth.userId,
          actorRole: "it_admin",
          action: "contract_reactivated",
          targetTable: "tenant_subscription_contracts",
          targetId: updated.id,
          metadata: {
            from_status: previousStatus,
            to_status: nextStatus
          },
          ipAddress: requestMeta.ipAddress ?? undefined,
          userAgent: requestMeta.userAgent ?? undefined
        });
      }
    }

    const limits = await getTenantLimits(tenantId);

    return ok({
      contract: updated,
      limits
    });
  } catch (error) {
    return guardItAdminError(error);
  }
}

