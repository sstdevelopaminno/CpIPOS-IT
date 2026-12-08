import { ok } from "@/lib/http";
import { guardItAdminError, parseTenantParam, requireItSupport } from "@/lib/it-admin-guard";
import { verifyCompletedDeletion } from "@/lib/services/it-admin/tenant-deletion-receipt-service";

export const dynamic = "force-dynamic";

export async function GET(req: Request, context: { params: Promise<{ tenantId: string }> }) {
  try {
    const admin = await requireItSupport();
    const { tenantId: rawTenantId } = await context.params;
    const tenantId = parseTenantParam(rawTenantId);
    const confirmationCode = String(new URL(req.url).searchParams.get("store_code") ?? "").trim();
    const receipt = await verifyCompletedDeletion(admin, tenantId, confirmationCode);
    const response = ok(receipt ?? { deleted: false, already_deleted: false, storage_cleanup_pending: false });
    response.headers.set("cache-control", "private, no-store");
    return response;
  } catch (error) {
    const response = guardItAdminError(error);
    response.headers.set("cache-control", "private, no-store");
    return response;
  }
}
