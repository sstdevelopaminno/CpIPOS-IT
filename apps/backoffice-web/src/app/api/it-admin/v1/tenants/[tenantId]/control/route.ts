import { readBoundedJson } from "@/lib/server/limited-json";
import { fail, ok } from "@/lib/http";
import { guardItAdminError, ItAdminGuardError, parseTenantParam, requireItAdmin } from "@/lib/it-admin-guard";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { authorizeTenantAction } from "@/lib/tenant-control-policy";
import { verifyCompletedDeletion, type DeleteReceipt } from "@/lib/services/it-admin/tenant-deletion-receipt-service";
import {
  applyTenantControlAction,
  loadTenantControlCenter,
  type TenantControlInput
} from "@/lib/services/it-admin/tenant-control-service";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, context: { params: Promise<{ tenantId: string }> }) {
  const startedAt = Date.now();
  try {
    const admin = await requireItAdmin();
    const { tenantId: rawTenantId } = await context.params;
    const tenantId = parseTenantParam(rawTenantId);
    const data = await loadTenantControlCenter(admin, tenantId);
    const response = ok(data);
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
      namespace: "it_admin_tenant_control",
      key: admin.auth.userId,
      max: 40,
      windowMs: 60_000
    });
    if (!rateLimit.ok) return fail("rate_limited", "Too many store control changes. Please wait and try again.", 429);

    const body = await readBoundedJson<TenantControlInput | null>(req, 32_768);
    if (!body || typeof body !== "object" || Array.isArray(body)) return fail("invalid_body", "Request body is required.", 422);
    const action = authorizeTenantAction(admin, body.action);

    let data: Awaited<ReturnType<typeof applyTenantControlAction>> | DeleteReceipt;
    try {
      data = await applyTenantControlAction(admin, tenantId, { ...body, action });
    } catch (error) {
      if (
        action !== "delete_store" ||
        !(error instanceof ItAdminGuardError) ||
        error.code !== "tenant_not_found"
      ) throw error;

      // A previous request may have committed the transaction before the HTTP
      // response was lost. Reconcile only with a matching audit receipt.
      const confirmationCode = String(body.confirmation_code ?? "").trim();
      if (String(body.admin_reason ?? "").trim().length < 8) throw error;
      const receipt = await verifyCompletedDeletion(admin, tenantId, confirmationCode);
      if (!receipt) throw error;
      data = receipt;
    }
    const response = ok(data);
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
