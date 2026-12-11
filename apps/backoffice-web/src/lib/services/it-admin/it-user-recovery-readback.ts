// Compare authoritative snapshots, never infer credential changes from metadata.
export type RecoveryProfile = { id: string; email: string | null; platform_role: string | null; is_active: boolean | null; archived_at: string | null; full_name: string | null };
export type RecoveryAuth = { id: string; email?: string | null; app_metadata?: Record<string, unknown>; user_metadata?: Record<string, unknown>; banned_until?: string | null };
export function verifyRecoveryReadback(profile: RecoveryProfile | null, auth: RecoveryAuth | null, expected: { userId: string; role: "it_admin" | "it_support"; email: string; fullName: string; active: boolean; archived: boolean; credentialChangeRequested: boolean }, now: number): "verified_metadata" | "manual_review" {
  if (!profile || !auth || !Number.isFinite(now) || expected.credentialChangeRequested) return "manual_review";
  if (!expected.email || !expected.fullName || (expected.archived && expected.active)) return "manual_review";
  if (profile.id !== expected.userId || auth.id !== expected.userId || profile.platform_role !== expected.role || auth.app_metadata?.platform_role !== expected.role) return "manual_review";
  if (profile.email !== expected.email || auth.email !== expected.email || profile.full_name !== expected.fullName || auth.user_metadata?.full_name !== expected.fullName) return "manual_review";
  if (profile.is_active !== expected.active || (expected.archived ? !profile.archived_at || !Number.isFinite(Date.parse(profile.archived_at)) : profile.archived_at !== null)) return "manual_review";
  const ban = auth.banned_until == null ? null : Date.parse(auth.banned_until);
  if (ban !== null && !Number.isFinite(ban)) return "manual_review";
  if (expected.active ? ban !== null && ban > now : ban === null || ban <= now) return "manual_review";
  return "verified_metadata";
}
