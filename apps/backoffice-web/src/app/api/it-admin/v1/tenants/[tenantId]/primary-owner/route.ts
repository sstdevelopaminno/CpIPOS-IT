import { appendAuditLog } from "@/lib/audit-log";
import { fail, ok } from "@/lib/http";
import { guardItAdminError, ItAdminGuardError, parseTenantParam, requireItAdmin } from "@/lib/it-admin-guard";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { readBoundedJson } from "@/lib/server/limited-json";
import { OwnerCredentialError, parseOwnerCredential, persistOwnerPin, persistOwnerLoginPassword } from "@/lib/services/it-admin/owner-credential-service";
import { matchesPersistedFields } from "@/lib/services/it-admin/verified-mutation";

export const dynamic = "force-dynamic";

const EMPLOYEE_CODE_PATTERN = /^[A-Z0-9][A-Z0-9._-]{2,31}$/;

type OwnerRoleRow = {
  user_id: string;
  branch_id: string;
  created_at: string;
  is_default: boolean;
};

type OwnerProfileRow = {
  id: string;
  email: string | null;
  full_name: string | null;
  platform_role: string | null;
  pin_hash: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

type TenantOwnerRow = {
  owner_name: string | null;
  owner_phone: string | null;
};

type OwnerPosProfileRow = {
  tenant_id: string;
  user_id: string;
  employee_code: string | null;
  position_title: string | null;
  permission_role: string | null;
  created_at: string;
  updated_at: string;
};

type OwnerUpdateBody = {
  full_name?: unknown;
  email?: unknown;
  phone?: unknown;
  employee_code?: unknown;
  owner_pin?: unknown;
  expected_owner_id?: unknown;
};

function text(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function validEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function normalizeEmployeeCode(value: unknown) {
  return text(value, 32).toUpperCase().replace(/\s+/g, "");
}

async function loadPrimaryOwner(admin: Awaited<ReturnType<typeof requireItAdmin>>, tenantId: string) {
  const roles = await admin.supabase
    .from("user_branch_roles")
    .select("user_id,branch_id,created_at,is_default")
    .eq("tenant_id", tenantId)
    .eq("role", "owner")
    .order("created_at", { ascending: true })
    .limit(100)
    .returns<OwnerRoleRow[]>();

  if (roles.error) throw new Error(`primary_owner_roles_query_failed:${roles.error.message}`);
  if (!roles.data?.length) return null;

  const ownerUserIds = Array.from(new Set(roles.data.map((row) => row.user_id).filter(Boolean)));
  const profilesResult = await admin.supabase
    .from("users_profiles")
    .select("id,email,full_name,platform_role,pin_hash,is_active,created_at,updated_at")
    .in("id", ownerUserIds)
    .returns<OwnerProfileRow[]>();
  if (profilesResult.error) throw new Error(`primary_owner_profiles_query_failed:${profilesResult.error.message}`);

  const profilesByUser = new Map((profilesResult.data ?? []).map((profile) => [profile.id, profile]));
  const canonicalResult = await admin.supabase.from("tenants")
    .select("primary_owner_user_id").eq("id", tenantId)
    .maybeSingle<{ primary_owner_user_id: string | null }>();
  if (canonicalResult.error || !canonicalResult.data) {
    throw new Error("primary_owner_reference_query_failed");
  }
  const canonicalId = canonicalResult.data.primary_owner_user_id;
  if (canonicalId && !roles.data.some((role) => role.user_id === canonicalId)) {
    throw new ItAdminGuardError("primary_owner_assignment_missing", "The protected first Owner has no Owner role; ask IT to repair the assignment.", 409);
  }
  const rankedRoles = [...roles.data].sort((left, right) => {
    if (left.is_default !== right.is_default) return left.is_default ? -1 : 1;
    const leftProfile = profilesByUser.get(left.user_id);
    const rightProfile = profilesByUser.get(right.user_id);
    const leftIsTenantUser = leftProfile?.platform_role !== "it_admin";
    const rightIsTenantUser = rightProfile?.platform_role !== "it_admin";
    if (leftIsTenantUser !== rightIsTenantUser) return leftIsTenantUser ? -1 : 1;
    return new Date(left.created_at).getTime() - new Date(right.created_at).getTime();
  });

  const firstRole = (canonicalId
    ? rankedRoles.find((row) => row.user_id === canonicalId && profilesByUser.has(row.user_id))
    : rankedRoles.find((row) => profilesByUser.has(row.user_id))) ?? null;
  if (!firstRole) throw new ItAdminGuardError("primary_owner_profile_missing", "Primary owner profile was not found.", 409);
  const profile = profilesByUser.get(firstRole.user_id);
  if (!profile) throw new ItAdminGuardError("primary_owner_profile_missing", "Primary owner profile was not found.", 409);

  const [tenantResult, posProfileResult] = await Promise.all([
    admin.supabase
      .from("tenants")
      .select("owner_name,owner_phone")
      .eq("id", tenantId)
      .maybeSingle<TenantOwnerRow>(),
    admin.supabase
      .from("pos_user_profiles")
      .select("tenant_id,user_id,employee_code,position_title,permission_role,created_at,updated_at")
      .eq("tenant_id", tenantId)
      .eq("user_id", firstRole.user_id)
      .maybeSingle<OwnerPosProfileRow>()
  ]);

  if (tenantResult.error) throw new Error(`primary_owner_tenant_query_failed:${tenantResult.error.message}`);
  if (posProfileResult.error) throw new Error(`primary_owner_pos_profile_query_failed:${posProfileResult.error.message}`);

  const branchIds = new Set(
    roles.data
      .filter((row) => row.user_id === firstRole.user_id)
      .map((row) => row.branch_id)
      .filter(Boolean)
  );
  const employeeCode = normalizeEmployeeCode(posProfileResult.data?.employee_code ?? "");
  const pinConfigured = Boolean(profile.pin_hash);

  return {
    user_id: profile.id,
    full_name: profile.full_name ?? tenantResult.data?.owner_name ?? "",
    email: profile.email ?? "",
    phone: tenantResult.data?.owner_phone ?? "",
    employee_code: employeeCode,
    pos_profile_configured: Boolean(posProfileResult.data && employeeCode),
    is_active: profile.is_active,
    pin_configured: pinConfigured,
    login_ready: Boolean(profile.is_active && employeeCode && pinConfigured),
    created_at: profile.created_at,
    role_created_at: firstRole.created_at,
    owner_branch_count: branchIds.size
  };
}

export async function GET(_req: Request, context: { params: Promise<{ tenantId: string }> }) {
  const startedAt = Date.now();
  try {
    const admin = await requireItAdmin();
    const { tenantId: rawTenantId } = await context.params;
    const tenantId = parseTenantParam(rawTenantId);
    const primaryOwner = await loadPrimaryOwner(admin, tenantId);
    const response = ok({ primary_owner: primaryOwner });
    response.headers.set("cache-control", "no-store");
    response.headers.set("x-admin-api-ms", String(Date.now() - startedAt));
    return response;
  } catch (error) {
    const response = guardItAdminError(error);
    response.headers.set("cache-control", "no-store");
    response.headers.set("x-admin-api-ms", String(Date.now() - startedAt));
    return response;
  }
}

export async function POST(req: Request, context: { params: Promise<{ tenantId: string }> }) {
  const startedAt = Date.now();
  try {
    const admin = await requireItAdmin();
    const { tenantId: rawTenantId } = await context.params;
    const tenantId = parseTenantParam(rawTenantId);

    const rateLimit = await enforceRateLimit({
      namespace: "it_admin_primary_owner",
      key: admin.auth.userId,
      max: 20,
      windowMs: 60_000
    });
    if (!rateLimit.ok) return fail("rate_limited", "Too many owner profile changes. Please wait and try again.", 429);

    const body = await readBoundedJson<OwnerUpdateBody | null>(req, 8192);
    if (!body || typeof body !== "object" || Array.isArray(body)) return fail("invalid_body", "Request body is required.", 422);
    if ("owner_pin" in body || "login_password" in body || "password" in body) {
      return fail("owner_credential_requires_separate_action", "กรุณาโหลดหน้าใหม่และเปลี่ยนรหัสผ่านเมนู PIN หรือรหัส Login โดยเฉพาะ", 409);
    }

    const fullName = text(body.full_name, 160);
    const email = text(body.email, 320).toLowerCase();
    const phone = text(body.phone, 40);
    const employeeCode = normalizeEmployeeCode(body.employee_code);
    if (fullName.length < 2) return fail("owner_name_required", "Owner name is required.", 422);
    if (!validEmail(email)) return fail("owner_email_invalid", "Owner email is invalid.", 422);
    if (!employeeCode) return fail("owner_employee_code_required", "POS employee code is required before the owner can sign in.", 422);
    if (!EMPLOYEE_CODE_PATTERN.test(employeeCode)) {
      return fail("owner_employee_code_invalid", "POS employee code must be 3 to 32 characters using letters, numbers, dot, underscore, or dash.", 422);
    }

    const before = await loadPrimaryOwner(admin, tenantId);
    if (!before) throw new ItAdminGuardError("primary_owner_missing", "This store does not have a primary owner user yet.", 409);
    if (body.expected_owner_id !== undefined && body.expected_owner_id !== before.user_id) {
      throw new ItAdminGuardError("owner_profile_target_changed", "บัญชีเจ้าของร้านเปลี่ยนไป กรุณาโหลดข้อมูลใหม่", 409);
    }

    const [beforeProfile, beforeTenant, beforePosProfile, duplicateCode] = await Promise.all([
      admin.supabase
        .from("users_profiles")
        .select("email,full_name,updated_at")
        .eq("id", before.user_id)
        .maybeSingle<{ email: string | null; full_name: string | null; updated_at: string }>(),
      admin.supabase
        .from("tenants")
        .select("owner_name,owner_phone,updated_at")
        .eq("id", tenantId)
        .maybeSingle<{ owner_name: string | null; owner_phone: string | null; updated_at: string }>(),
      admin.supabase
        .from("pos_user_profiles")
        .select("tenant_id,user_id,employee_code,position_title,permission_role,created_at,updated_at")
        .eq("tenant_id", tenantId)
        .eq("user_id", before.user_id)
        .maybeSingle<OwnerPosProfileRow>(),
      admin.supabase
        .from("pos_user_profiles")
        .select("user_id")
        .eq("tenant_id", tenantId)
        .eq("employee_code", employeeCode)
        .neq("user_id", before.user_id)
        .limit(1)
        .returns<Array<{ user_id: string }>>()
    ]);

    if (beforeProfile.error || !beforeProfile.data) throw new Error(`primary_owner_profile_before_failed:${beforeProfile.error?.message ?? "missing"}`);
    if (beforeTenant.error || !beforeTenant.data) throw new Error(`primary_owner_tenant_before_failed:${beforeTenant.error?.message ?? "missing"}`);
    if (beforePosProfile.error) throw new Error(`primary_owner_pos_profile_before_failed:${beforePosProfile.error.message}`);
    if (duplicateCode.error) throw new Error(`primary_owner_employee_code_check_failed:${duplicateCode.error.message}`);
    if ((duplicateCode.data ?? []).length > 0) {
      return fail("owner_employee_code_conflict", "This POS employee code is already assigned to another user in the store.", 409);
    }

    const now = new Date().toISOString();
    const profilePatch: Record<string, unknown> = { full_name: fullName, email, updated_at: now };
    const tenantPatch = { owner_name: fullName, owner_phone: phone || null, updated_at: now };
    const posProfilePatch = {
      tenant_id: tenantId,
      user_id: before.user_id,
      employee_code: employeeCode,
      position_title: beforePosProfile.data?.position_title || "เจ้าของร้าน",
      permission_role: "owner",
      updated_at: now,
      ...(beforePosProfile.data ? {} : { created_at: now })
    };

    const restorePosProfile = async () => {
      if (beforePosProfile.data) {
        await admin.supabase.from("pos_user_profiles").upsert(beforePosProfile.data, { onConflict: "tenant_id,user_id" });
      } else {
        await admin.supabase.from("pos_user_profiles").delete().eq("tenant_id", tenantId).eq("user_id", before.user_id);
      }
    };

    const profileUpdate = await admin.supabase.from("users_profiles").update(profilePatch).eq("id", before.user_id)
      .select("id,full_name,email").single();
    if (profileUpdate.error || !matchesPersistedFields(profileUpdate.data, { id: before.user_id, full_name: fullName, email })) {
      throw new ItAdminGuardError("primary_owner_profile_update_unconfirmed", "ไม่สามารถยืนยันข้อมูลเจ้าของร้านหลังบันทึก", 409);
    }

    const tenantUpdate = await admin.supabase.from("tenants").update(tenantPatch).eq("id", tenantId)
      .select("id,owner_name,owner_phone").single();
    if (tenantUpdate.error || !matchesPersistedFields(tenantUpdate.data, { id: tenantId, owner_name: fullName, owner_phone: phone || null })) {
      await admin.supabase.from("users_profiles").update(beforeProfile.data).eq("id", before.user_id);
      throw new ItAdminGuardError("primary_owner_tenant_update_unconfirmed", "ไม่สามารถยืนยันข้อมูลร้านหลังบันทึก", 409);
    }

    const posProfileUpdate = await admin.supabase
      .from("pos_user_profiles")
      .upsert(posProfilePatch, { onConflict: "tenant_id,user_id" })
      .select("tenant_id,user_id,employee_code,permission_role").single();
    if (posProfileUpdate.error || !matchesPersistedFields(posProfileUpdate.data, { tenant_id: tenantId, user_id: before.user_id, employee_code: employeeCode, permission_role: "owner" })) {
      await Promise.all([
        admin.supabase.from("users_profiles").update(beforeProfile.data).eq("id", before.user_id),
        admin.supabase.from("tenants").update(beforeTenant.data).eq("id", tenantId)
      ]);
      throw new ItAdminGuardError("primary_owner_pos_profile_update_unconfirmed", "ไม่สามารถยืนยันข้อมูล POS Login หลังบันทึก", 409);
    }

    if ((beforeProfile.data.email ?? "").toLowerCase() !== email) {
      const authUpdate = await admin.supabase.auth.admin.updateUserById(before.user_id, { email });
      if (authUpdate.error || authUpdate.data.user?.id !== before.user_id || authUpdate.data.user?.email?.toLowerCase() !== email) {
        await Promise.all([
          admin.supabase.from("users_profiles").update(beforeProfile.data).eq("id", before.user_id),
          admin.supabase.from("tenants").update(beforeTenant.data).eq("id", tenantId),
          restorePosProfile()
        ]);
        throw new ItAdminGuardError("owner_auth_email_update_failed", "Unable to confirm owner login email update.", 409);
      }
    }

    const employeeCodeChanged = normalizeEmployeeCode(before.employee_code) !== employeeCode;
    await appendAuditLog({
      tenantId,
      actorUserId: admin.auth.userId,
      actorRole: admin.auth.platformRole,
      action: employeeCodeChanged
        ? "tenant_primary_owner_login_identity_updated"
        : "tenant_primary_owner_updated",
      targetTable: "users_profiles",
      targetId: before.user_id,
      targetUserId: before.user_id,
      module: "it_admin",
      beforeData: {
        full_name: before.full_name,
        email: before.email,
        phone: before.phone,
        employee_code: before.employee_code,
        pin_configured: before.pin_configured,
        login_ready: before.login_ready
      },
      afterData: {
        full_name: fullName,
        email,
        phone,
        employee_code: employeeCode,
        pin_configured: before.pin_configured,
        login_ready: Boolean(before.is_active && employeeCode && before.pin_configured)
      },
      metadata: {
        source: "store_control_center",
        primary_owner: true,
        pin_changed: false,
        employee_code_changed: employeeCodeChanged,
        pos_identity_repaired: !before.pos_profile_configured
      },
      ipAddress: admin.requestMeta.ipAddress ?? undefined,
      userAgent: admin.requestMeta.userAgent ?? undefined
    });

    const primaryOwner = await loadPrimaryOwner(admin, tenantId);
    if (!matchesPersistedFields(primaryOwner, { user_id: before.user_id, full_name: fullName, email, phone, employee_code: employeeCode })) {
      throw new ItAdminGuardError("owner_profile_readback_failed", "ข้อมูลล่าสุดไม่ตรงกับค่าที่บันทึก กรุณาตรวจสอบอีกครั้ง", 409);
    }
    const response = ok({ primary_owner: primaryOwner });
    response.headers.set("cache-control", "no-store");
    response.headers.set("x-admin-api-ms", String(Date.now() - startedAt));
    return response;
  } catch (error) {
    const response = guardItAdminError(error);
    response.headers.set("cache-control", "no-store");
    response.headers.set("x-admin-api-ms", String(Date.now() - startedAt));
    return response;
  }
}

/** Credential-only update: neither profile details, POS role/branch nor billing are changed. */
export async function PATCH(req: Request, context: { params: Promise<{ tenantId: string }> }) {
  const startedAt = Date.now();
  try {
    const admin = await requireItAdmin();
    const { tenantId: rawTenantId } = await context.params;
    const tenantId = parseTenantParam(rawTenantId);
    const rateLimit = await enforceRateLimit({
      namespace: "it_admin_primary_owner_credential",
      key: admin.auth.userId,
      max: 10,
      windowMs: 60_000,
      failClosedOnBackendError: true
    });
    if (!rateLimit.ok) throw new ItAdminGuardError("rate_limited", "กรุณารอก่อนเปลี่ยนรหัสอีกครั้ง", 429);
    const input = parseOwnerCredential(await readBoundedJson(req, 4096));

    const owner = await loadPrimaryOwner(admin, tenantId);
    const canonical = await admin.supabase.from("tenants").select("primary_owner_user_id").eq("id", tenantId)
      .maybeSingle<{ primary_owner_user_id: string | null }>();
    if (canonical.error || !owner || canonical.data?.primary_owner_user_id !== input.expectedOwnerId ||
        owner.user_id !== input.expectedOwnerId) {
      throw new ItAdminGuardError("owner_credential_target_changed", "บัญชี Owner ไม่ตรงกับเจ้าของร้านที่เลือก กรุณาโหลดข้อมูลใหม่", 409);
    }
    const userId = owner.user_id;
    const [profile, otherRoles, otherOwners] = await Promise.all([
      admin.supabase.from("users_profiles").select("id,email,platform_role,is_active,archived_at,updated_at")
        .eq("id", userId).maybeSingle(),
      admin.supabase.from("user_branch_roles").select("id", { count: "exact", head: true })
        .eq("user_id", userId).neq("tenant_id", tenantId),
      admin.supabase.from("tenants").select("id", { count: "exact", head: true })
        .eq("primary_owner_user_id", userId).neq("id", tenantId)
    ]);
    if (profile.error || !profile.data || profile.data.platform_role !== "tenant_user" ||
        profile.data.is_active !== true || profile.data.archived_at !== null || userId === admin.auth.userId) {
      throw new ItAdminGuardError("owner_credential_target_forbidden", "บัญชีนี้ไม่ใช่ Owner ลูกค้าที่พร้อมให้เปลี่ยนรหัส", 409);
    }
    if (otherRoles.error || otherOwners.error || otherRoles.count !== 0 || otherOwners.count !== 0) {
      throw new ItAdminGuardError("owner_credential_shared_identity", "บัญชีนี้เชื่อมโยงกับร้านอื่นหรือยังยืนยันขอบเขตไม่ได้ จึงไม่เปลี่ยนรหัส", 409);
    }

    const profileUpdatedAt = profile.data.updated_at;
    if (input.kind === "pin") {
      if (!profileUpdatedAt) throw new ItAdminGuardError("owner_profile_version_missing", "ไม่สามารถยืนยันเวอร์ชันเจ้าของร้าน", 409);
      await persistOwnerPin(input.secret, async (hash) => {
        const result = await admin.supabase.from("users_profiles")
          .update({ pin_hash: hash, updated_at: new Date().toISOString() })
          .eq("id", userId).eq("platform_role", "tenant_user").eq("is_active", true).is("archived_at", null)
          .eq("updated_at", profileUpdatedAt).select("id").single();
        return !result.error && result.data?.id === userId;
      }, async () => {
        const result = await admin.supabase.from("users_profiles").select("pin_hash").eq("id", userId).maybeSingle();
        return result.error ? null : result.data?.pin_hash ?? null;
      });
    } else {
      const auth = admin.supabase.auth.admin;
      const current = await auth.getUserById(userId);
      const authUser = current.data?.user;
      const authRole = authUser?.app_metadata?.platform_role;
      if (current.error || authUser?.id !== userId || !authUser.email ||
          authUser.email.toLowerCase() !== String(profile.data.email ?? "").toLowerCase() ||
          authRole === "it_admin" || authRole === "it_support") {
        throw new ItAdminGuardError("owner_auth_identity_mismatch", "ไม่สามารถยืนยันบัญชี Auth ของเจ้าของร้านได้", 409);
      }
      await persistOwnerLoginPassword(userId, input.secret, async (password) => {
        const result = await auth.updateUserById(userId, { password });
        return result.error ? null : result.data?.user?.id ?? null;
      }, async () => {
        const result = await auth.getUserById(userId);
        return result.error ? null : result.data?.user?.id ?? null;
      });
    }

    await appendAuditLog({
      tenantId, actorUserId: admin.auth.userId, actorRole: admin.auth.platformRole,
      action: input.kind === "pin" ? "tenant_primary_owner_pin_updated" : "tenant_primary_owner_login_password_updated",
      targetTable: "users_profiles", targetId: userId, targetUserId: userId, module: "it_admin",
      metadata: { source: "store_control_center", credential_kind: input.kind, verified: true },
      ipAddress: admin.requestMeta.ipAddress ?? undefined, userAgent: admin.requestMeta.userAgent ?? undefined
    });
    const response = ok({ credential_kind: input.kind, verified: true, owner_user_id: userId });
    response.headers.set("cache-control", "no-store");
    response.headers.set("x-admin-api-ms", String(Date.now() - startedAt));
    return response;
  } catch (error) {
    const response = error instanceof OwnerCredentialError
      ? fail(error.code, error.message, error.status)
      : guardItAdminError(error);
    response.headers.set("cache-control", "no-store");
    response.headers.set("x-admin-api-ms", String(Date.now() - startedAt));
    return response;
  }
}
