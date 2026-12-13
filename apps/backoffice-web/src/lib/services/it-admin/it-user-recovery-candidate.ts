import "server-only";
import { randomUUID } from "node:crypto";
import { requireItSupport, ItAdminGuardError } from "@/lib/it-admin-guard";

// Candidate only: no live route imports until migration and recovery review.
export async function reserveUserRecoveryIntent(targetUserId: string, operation: "patch" | "archive") {
  const context = await requireItSupport();
  const intentId = randomUUID();
  const result = await context.supabase.rpc("it_reserve_user_recovery_intent", {
    p_intent_id: intentId, p_target_user_id: targetUserId,
    p_actor_user_id: context.auth.userId, p_operation: operation
  });
  if (result.error?.code === "23505") throw new ItAdminGuardError("it_user_recovery_pending", "บัญชีนี้มีรายการที่ต้องตรวจสอบอยู่", 409);
  if (result.error || result.data !== intentId) throw new ItAdminGuardError("it_user_recovery_unavailable", "ไม่สามารถยืนยันการบันทึกรายการกู้คืน", 503);
  return intentId;
}
export async function markUserRecoveryManual(intentId: string) {
  const context = await requireItSupport();
  const result = await context.supabase.rpc("it_mark_user_recovery_manual", {
    p_intent_id: intentId, p_actor_user_id: context.auth.userId
  });
  if (result.error || result.data !== intentId) throw new ItAdminGuardError("it_user_recovery_unavailable", "ไม่สามารถยืนยันสถานะรายการกู้คืน", 503);
}
