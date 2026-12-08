import { fail, ok } from "@/lib/http";
import { guardItAdminError, parseTenantParam, requireItSupport } from "@/lib/it-admin-guard";
import { readBoundedJson } from "@/lib/server/limited-json";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { verifyCompletedDeletion } from "@/lib/services/it-admin/tenant-deletion-receipt-service";

export const dynamic = "force-dynamic";

function privateResponse(response: Response): Response {
  response.headers.set("cache-control", "private, no-store");
  return response;
}

// Old clients must reload. Never read, echo or redirect a query-string code.
export function GET() {
  const response = privateResponse(fail("method_not_allowed", "Reload to use receipt verification.", 405));
  response.headers.set("allow", "POST");
  return response;
}

// POST is read-only reconciliation, not a deletion or mutation.
export async function POST(req: Request, context: { params: Promise<{ tenantId: string }> }) {
  try {
    const admin = await requireItSupport();
    const { tenantId: rawTenantId } = await context.params;
    const tenantId = parseTenantParam(rawTenantId);
    const limit = await enforceRateLimit({
      namespace: "it_admin_tenant_deletion_receipt",
      key: admin.auth.userId,
      max: 20,
      windowMs: 60_000,
      failClosedOnBackendError: true
    });
    if (!limit.ok) {
      const response = privateResponse(fail("rate_limited", "Receipt verification is temporarily limited.", 429));
      response.headers.set("retry-after", String(limit.retryAfterSeconds));
      return response;
    }
    if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return privateResponse(fail("unsupported_media_type", "A JSON request body is required.", 415));
    }
    const body = await readBoundedJson<unknown>(req, 1024);
    if (!body || typeof body !== "object" || Array.isArray(body) || !("store_code" in body) || typeof body.store_code !== "string") {
      return privateResponse(fail("invalid_receipt_code", "A valid receipt code is required.", 422));
    }
    const confirmationCode = body.store_code.trim();
    if (!/^[0-9a-z-]{4,80}$/i.test(confirmationCode)) {
      return privateResponse(fail("invalid_receipt_code", "A valid receipt code is required.", 422));
    }
    const receipt = await verifyCompletedDeletion(admin, tenantId, confirmationCode);
    return privateResponse(ok(receipt ?? { deleted: false, already_deleted: false, storage_cleanup_pending: false }));
  } catch (error) {
    return privateResponse(guardItAdminError(error));
  }
}
