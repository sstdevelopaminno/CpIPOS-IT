import "server-only";
import { assertItSupportAction, ItAdminGuardError, type ItAdminContext } from "@/lib/it-admin-guard";

export type DeleteReceipt = {
  deleted: boolean;
  already_deleted: boolean;
  storage_cleanup_pending: boolean;
};

// Read-only evidence: never infer a successful deletion from a missing tenant alone.
export async function verifyCompletedDeletion(
  admin: ItAdminContext,
  tenantId: string,
  confirmationCode: string
): Promise<DeleteReceipt | null> {
  assertItSupportAction(admin, "เฉพาะ IT Support เท่านั้นที่ตรวจสอบหลักฐานการลบถาวรได้");
  if (!/^[0-9a-z-]{4,80}$/i.test(confirmationCode)) return null;
  const [tenantResult, auditResult] = await Promise.all([
    admin.supabase.from("tenants").select("id").eq("id", tenantId).maybeSingle<{ id: string }>(),
    admin.supabase.from("audit_logs")
      .select("metadata,created_at")
      .eq("target_table", "tenants")
      .eq("target_id", tenantId)
      .eq("action", "tenant_permanently_deleted")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle<{ metadata: Record<string, unknown> | null; created_at: string }>()
  ]);
  if (tenantResult.error || auditResult.error) {
    throw new ItAdminGuardError("tenant_deletion_status_unavailable", "Unable to verify the store deletion receipt.", 503);
  }
  if (tenantResult.data || !auditResult.data) return null;
  // The IT deletion review shows the internal tenant code, while the atomic
  // cascade/audit receipt records the current six-digit access code as store_code.
  // Both values originate from the same audited deletion, never from client claims.
  const receiptCode = String(auditResult.data.metadata?.store_code ?? "");
  const internalCode = String(auditResult.data.metadata?.internal_code ?? "");
  if (confirmationCode !== receiptCode && confirmationCode !== internalCode) return null;
  const cleanup = await admin.supabase.from("it_tenant_deletion_cleanup")
    .select("status")
    .eq("tenant_id", tenantId)
    .eq("status", "pending")
    .maybeSingle<{ status: string }>();
  if (cleanup.error) {
    throw new ItAdminGuardError("tenant_deletion_status_unavailable", "Unable to verify outstanding storage cleanup.", 503);
  }
  return { deleted: true, already_deleted: true, storage_cleanup_pending: Boolean(cleanup.data) };
}

