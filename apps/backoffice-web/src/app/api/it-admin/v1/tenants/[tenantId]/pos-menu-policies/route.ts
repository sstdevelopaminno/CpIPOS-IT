import { readBoundedJson } from "@/lib/server/limited-json";
import { appendAuditLog } from "@/lib/audit-log";
import { fail, ok } from "@/lib/http";
import { matchesPersistedFields } from "@/lib/services/it-admin/verified-mutation";
import { guardItAdminError, parseTenantParam, requireItAdmin } from "@/lib/it-admin-guard";
import { POS_MENU_CATALOG, isPosMenuAlwaysEnabled, isValidPosMenuKey } from "@/lib/pos-menu-policy";
import { resolvePosMenuAvailability, type FeatureFlag, type PlanFlag, type ContractStatus } from "@/lib/pos-menu-effective-state";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { getItQaMode } from "@/lib/server/internal-it-test-store";
import { isFinancePackageAllowed, type FinancePackageRuntime } from "@/lib/finance-package-policy";
import { ACCOUNTANT_MAIN_MENU_KEYS, ACCOUNTANT_MORE_MENU_KEYS, ACCOUNTANT_SETTINGS_MENU_KEYS } from "@/lib/accountant-menu-policy";
import { DEFAULT_POS_SALES_MODES, POS_SALES_MODE_KEYS, normalizePosSalesModes, type PosSalesModeMap } from "@/lib/pos-sales-modes";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ tenantId: string }> }) {
  try {
    const admin = await requireItAdmin();
    const tenantId = parseTenantParam((await context.params).tenantId);
    // Read the same independent IT switches plus the subscription feature
    // grants that the customer POS uses for each active store branch.
    const [tenant, rows, contract, branches, featureOverrides] = await Promise.all([
      admin.supabase.from("tenants").select("id").eq("id", tenantId).maybeSingle(),
      admin.supabase.from("tenant_pos_menu_policies").select("menu_key,is_enabled,updated_at")
        .eq("tenant_id", tenantId),
      admin.supabase.from("tenant_subscription_contracts")
        .select("package_id,status,ended_at,metadata").eq("tenant_id", tenantId)
        .order("created_at", { ascending: false }).limit(1)
        .maybeSingle<{ package_id: string; status: string; ended_at: string | null; metadata: Record<string, unknown> | null }>(),
      admin.supabase.from("branches").select("id").eq("tenant_id", tenantId).eq("is_active", true),
      admin.supabase.from("tenant_feature_subscriptions")
        .select("feature_code,is_enabled,branch_id").eq("tenant_id", tenantId)
        .returns<FeatureFlag[]>()
    ]);
    if (tenant.error) throw tenant.error;
    if (!tenant.data) return fail("tenant_not_found", "ไม่พบร้านค้า", 404);
    if (rows.error) throw rows.error;
    if (contract.error) throw contract.error;
    if (branches.error) throw branches.error;
    if (featureOverrides.error) throw featureOverrides.error;
    const plan = contract.data?.package_id
      ? await admin.supabase.from("subscription_package_features")
        .select("feature_code,included").eq("package_id", contract.data.package_id)
        .returns<PlanFlag[]>()
      : { data: [] as PlanFlag[], error: null };
    if (plan.error) throw plan.error;
    const packageResult = contract.data?.package_id
      ? await admin.supabase.from("subscription_packages").select("code,metadata")
        .eq("id", contract.data.package_id).maybeSingle<{ code: string; metadata: Record<string, unknown> | null }>()
      : { data: null, error: null };
    if (packageResult.error) throw packageResult.error;
    // IT displays the same actual Finance package eligibility as the POS server;
    // internal QA full mode never upgrades a Growth/Starter package into Finance.
    const runtimeResult = await admin.supabase.from("tenant_subscription_runtime")
      .select("lifecycle_status,access_locked,lock_reason,expires_at")
      .eq("tenant_id", tenantId)
      .maybeSingle<FinancePackageRuntime>();
    const financePackageAllowed = !runtimeResult.error && isFinancePackageAllowed({
      packageCode: packageResult.data?.code,
      contractStatus: contract.data?.status,
      endedAt: contract.data?.ended_at,
      runtime: runtimeResult.data ?? null
    });
    const internalMode = await getItQaMode(admin, tenantId);
    const isFull = internalMode === "full";
    const isCustom = isFull || String(packageResult.data?.code ?? "").toLowerCase() === "custom";
    const rawOverrides = Object.fromEntries((rows.data ?? []).map(row => [row.menu_key, row.is_enabled]));
    const overrides = isFull
      ? Object.fromEntries(POS_MENU_CATALOG.map(menu => [menu.key, rawOverrides[menu.key] !== false]))
      : rawOverrides;
    const availability = resolvePosMenuAvailability({
      overrides, is_custom: isCustom, internal_test_full: isFull,
      finance_package_allowed: financePackageAllowed,
      contract: (contract.data ?? null) as ContractStatus,
      plan: plan.data ?? [],
      feature_overrides: featureOverrides.data ?? [],
      active_branch_ids: (branches.data ?? []).map(branch => branch.id)
    });
    const explicitSalesModes = contract.data?.metadata?.sales_modes;
    const packageDefaults = Array.isArray(packageResult.data?.metadata?.default_sales_modes)
      ? packageResult.data!.metadata!.default_sales_modes.map((value) => String(value ?? "").trim())
      : [];
    let effectiveSalesModes: PosSalesModeMap;
    if (explicitSalesModes && typeof explicitSalesModes === "object" && !Array.isArray(explicitSalesModes)) {
      effectiveSalesModes = normalizePosSalesModes(explicitSalesModes);
    } else if (packageDefaults.length > 0) {
      effectiveSalesModes = { ...DEFAULT_POS_SALES_MODES };
      for (const key of POS_SALES_MODE_KEYS) effectiveSalesModes[key] = false;
      for (const key of packageDefaults) {
        if ((POS_SALES_MODE_KEYS as readonly string[]).includes(key)) {
          effectiveSalesModes[key as keyof PosSalesModeMap] = true;
        }
      }
    } else {
      effectiveSalesModes = normalizePosSalesModes(explicitSalesModes);
    }

    if (!isCustom) effectiveSalesModes.retail_wholesale = false;
    else if (effectiveSalesModes.retail_wholesale) effectiveSalesModes.general_sale = false;
    const rawSalesModeLimit = Number(packageResult.data?.metadata?.sales_mode_limit ?? 0);
    const salesModeLimit = Number.isFinite(rawSalesModeLimit) && rawSalesModeLimit > 0
      ? Math.min(POS_SALES_MODE_KEYS.length, Math.trunc(rawSalesModeLimit))
      : null;
    if (salesModeLimit !== null) {
      const enabledKeys = POS_SALES_MODE_KEYS.filter((key) => effectiveSalesModes[key]);
      if (enabledKeys.length > salesModeLimit) {
        const preferred = packageDefaults.length
          ? packageDefaults.filter((key) => (POS_SALES_MODE_KEYS as readonly string[]).includes(key))
          : [...POS_SALES_MODE_KEYS];
        const allowed = new Set<string>();
        for (const key of [...preferred, ...POS_SALES_MODE_KEYS]) {
          if (effectiveSalesModes[key as keyof PosSalesModeMap] && allowed.size < salesModeLimit) {
            allowed.add(key);
          }
        }
        effectiveSalesModes = Object.fromEntries(
          POS_SALES_MODE_KEYS.map((key) => [key, allowed.has(key)])
        ) as PosSalesModeMap;
      }
    }
    const salesModes = explicitSalesModes;
    const opticalAuthorized = isCustom && contract.data &&
      (contract.data.status === "trial" || contract.data.status === "active") &&
      (!contract.data.ended_at || Date.parse(contract.data.ended_at) > Date.now()) &&
      salesModes && typeof salesModes === "object" && !Array.isArray(salesModes) &&
      (salesModes as Record<string, unknown>).optical_retail === true;
    const response = ok({
      tenant_id: tenantId, is_custom: isCustom, is_optical_custom: Boolean(opticalAuthorized), internal_test_full: isFull, catalog: POS_MENU_CATALOG, overrides, availability,
      finance_package_allowed: financePackageAllowed,
      accountant_navigation: {
        main: ACCOUNTANT_MAIN_MENU_KEYS,
        more: ACCOUNTANT_MORE_MENU_KEYS,
        settings: ACCOUNTANT_SETTINGS_MENU_KEYS,
        restricted: ["settings.users"],
      },
      sales_modes: effectiveSalesModes,
      sales_modes_source: explicitSalesModes && typeof explicitSalesModes === "object" ? "contract_override" : "package_default",
      total: POS_MENU_CATALOG.length,
      disabled: POS_MENU_CATALOG.filter(item => item.key !== "main.shift" && (isCustom && item.key !== "main.finance" ? overrides[item.key] !== true : overrides[item.key] === false)).length,
      unavailable: POS_MENU_CATALOG.filter(item => availability[item.key]?.reason !== "available").length
    });
    response.headers.set("cache-control", "private, no-store");
    return response;
  } catch (error) { return guardItAdminError(error); }
}

export async function PATCH(request: Request, context: { params: Promise<{ tenantId: string }> }) {
  try {
    const admin = await requireItAdmin();
    const rate = await enforceRateLimit({
      namespace: "it_tenant_pos_menu_toggle", key: admin.auth.userId,
      max: 30, windowMs: 60_000
    });
    if (!rate.ok) return fail("rate_limited", "กรุณารอสักครู่แล้วลองใหม่", 429);
    const tenantId = parseTenantParam((await context.params).tenantId);
    const body = await readBoundedJson<{
      menu_key?: unknown; is_enabled?: unknown
    } | null>(request, 4_096);
    const key = typeof body?.menu_key === "string" ? body.menu_key.trim() : "";
    if (!isValidPosMenuKey(key) || typeof body?.is_enabled !== "boolean") {
      return fail("invalid_menu_policy", "กรุณาเลือกเมนูและสถานะที่ถูกต้อง", 422);
    }
    if (isPosMenuAlwaysEnabled(key) && body.is_enabled === false) {
      return fail("core_menu_required", "เมนูเปิด/ปิดกะเป็นเมนูหลักของ POS และไม่สามารถปิดได้", 422);
    }
    const existing = await admin.supabase.from("tenant_pos_menu_policies")
      .select("is_enabled").eq("tenant_id", tenantId).eq("menu_key", key)
      .maybeSingle<{ is_enabled: boolean }>();
    if (existing.error) throw existing.error;
    const next = await admin.supabase.from("tenant_pos_menu_policies")
      .upsert({
        tenant_id: tenantId, menu_key: key, is_enabled: body.is_enabled,
        updated_by: admin.auth.userId, updated_at: new Date().toISOString()
      }, { onConflict: "tenant_id,menu_key" })
      .select("tenant_id,menu_key,is_enabled,updated_at").single();
    if (next.error) throw next.error;
    if (!matchesPersistedFields(next.data, { tenant_id: tenantId, menu_key: key, is_enabled: body.is_enabled })) {
      return fail("menu_policy_readback_failed", "สถานะเมนู POS ที่บันทึกไม่ตรงกับฐานข้อมูล", 409);
    }
    await appendAuditLog({
      tenantId, actorUserId: admin.auth.userId, actorRole: "it_admin",
      action: "it_tenant_pos_menu_policy_changed",
      targetTable: "tenant_pos_menu_policies",
      beforeData: { menu_key: key, is_enabled: existing.data?.is_enabled ?? true },
      afterData: { menu_key: key, is_enabled: body.is_enabled },
      metadata: { menu_key: key },
      ipAddress: admin.requestMeta.ipAddress ?? undefined,
      userAgent: admin.requestMeta.userAgent ?? undefined
    });
    const response = ok(next.data);
    response.headers.set("cache-control", "private, no-store");
    return response;
  } catch (error) { return guardItAdminError(error); }
}
