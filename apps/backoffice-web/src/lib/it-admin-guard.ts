import "server-only";

import { headers } from "next/headers";
import { getAuthContext, type AuthContext } from "@/lib/auth-context";
import { RequiredEnvironmentVariableError } from "@/lib/env";
import { FeatureGateError } from "@/lib/feature-gate";
import { fail } from "@/lib/http";
import { getItControlPlaneClient } from "@/lib/it-control-plane";
import { getPrimarySupabaseServiceClient } from "@/lib/supabase-admin";
import { JsonRequestError } from "@/lib/server/limited-json";

export type ItAdminContext = {
  auth: AuthContext;
  profile: {
    full_name: string | null;
    avatar_url: string | null;
    is_active: boolean | null;
    archived_at: string | null;
    platform_role: string | null;
  };
  supabase: ReturnType<typeof getPrimarySupabaseServiceClient>;
  itSupabase: ReturnType<typeof getItControlPlaneClient>;
  requestMeta: {
    ipAddress: string | null;
    userAgent: string | null;
  };
};

export class ItAdminGuardError extends Error {
  status: number;
  code: string;

  constructor(code: string, message: string, status = 403) {
    super(message);
    this.name = "ItAdminGuardError";
    this.code = code;
    this.status = status;
  }
}

function readIpAddress(headerStore: Headers): string | null {
  const forwarded = headerStore.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = headerStore.get("x-real-ip")?.trim();
  return forwarded || realIp || null;
}

export async function requireItAdmin(): Promise<ItAdminContext> {
  let auth: AuthContext;
  try {
    auth = await getAuthContext({ requireBranchScope: false });
  } catch (error) {
    if (error instanceof Error && /not authenticated/i.test(error.message)) {
      throw new ItAdminGuardError("unauthorized", "Authentication is required.", 401);
    }
    throw error;
  }

  if (auth.platformRole !== "it_admin" && auth.platformRole !== "it_support") {
    throw new ItAdminGuardError("forbidden", "Only IT staff can access this endpoint.", 403);
  }

  // JWT app_metadata can outlive privilege revocation and account deactivation.
  // Recheck the primary, authoritative profile on every privileged IT request.
  const profileLookup = await getPrimarySupabaseServiceClient()
    .from("users_profiles").select("full_name,avatar_url,is_active,archived_at,platform_role")
    .eq("id", auth.userId)
    .maybeSingle<{
      full_name: string | null;
      avatar_url: string | null;
      is_active: boolean | null;
      archived_at: string | null;
      platform_role: string | null;
    }>();
  if (profileLookup.error) {
    throw new ItAdminGuardError("admin_profile_unavailable", "Unable to verify current IT admin privileges.", 503);
  }
  if (
    profileLookup.data?.is_active !== true ||
    profileLookup.data.archived_at !== null ||
    (profileLookup.data.platform_role !== "it_admin" && profileLookup.data.platform_role !== "it_support")
  ) {
    throw new ItAdminGuardError("forbidden", "IT account is inactive or its privileges were revoked.", 403);
  }

  const headerStore = await headers();
  const requestMeta = {
    ipAddress: readIpAddress(headerStore),
    userAgent: headerStore.get("user-agent")
  };

  // IT Control Plane authority is always CpiPOS-001 for identity/business state
  // and CpiPOS-002 for MDM/operational state. Never route an IT-admin authority
  // query through tenant business-data routing.
  return {
    auth,
    profile: profileLookup.data!,
    get supabase() {
      return getPrimarySupabaseServiceClient();
    },
    get itSupabase() {
      return getItControlPlaneClient();
    },
    requestMeta
  };
}

export async function requireItSupport(): Promise<ItAdminContext> {
  const context = await requireItAdmin();
  if (context.auth.platformRole !== "it_support" || context.profile.platform_role !== "it_support") {
    throw new ItAdminGuardError(
      "it_support_required",
      "รายการนี้อนุญาตเฉพาะ IT Support ซึ่งมีสิทธิ์เต็มเท่านั้น",
      403
    );
  }
  return context;
}

export function assertItSupportAction(context: ItAdminContext, message = "รายการนี้อนุญาตเฉพาะ IT Support ซึ่งมีสิทธิ์เต็มเท่านั้น") {
  if (context.auth.platformRole !== "it_support" || context.profile.platform_role !== "it_support") {
    throw new ItAdminGuardError("it_support_required", message, 403);
  }
}

export function parseTenantParam(raw: string | undefined): string {
  const value = String(raw ?? "").trim();
  if (!value) {
    throw new ItAdminGuardError("missing_tenant_id", "tenantId is required.", 422);
  }
  return value;
}

export function parseBranchParam(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  return value || null;
}

export function guardItAdminError(error: unknown): Response {
  if (error instanceof JsonRequestError) return fail(error.code, error.message, error.status);
  if (error instanceof ItAdminGuardError) {
    return fail(error.code, error.message, error.status);
  }
  if (error instanceof FeatureGateError) {
    return fail(error.code, error.message, error.status);
  }
  if (error instanceof RequiredEnvironmentVariableError) {
    return fail("server_configuration_missing", `Missing server configuration: ${error.variableName}.`, 503);
  }

  console.error("[it-admin-api] internal error", error);
  return fail("it_admin_internal_error", "Internal server error.", 500);
}
