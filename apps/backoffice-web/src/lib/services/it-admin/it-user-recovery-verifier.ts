import "server-only";
import { getPrimarySupabaseServiceClient } from "@/lib/supabase-admin";
import { verifyRecoveryReadback, type RecoveryProfile, type RecoveryAuth } from "./it-user-recovery-readback";

type Expected = Parameters<typeof verifyRecoveryReadback>[2];
type ReadPorts = {
  readProfile: (id: string) => Promise<RecoveryProfile | null>;
  readAuth: (id: string) => Promise<RecoveryAuth | null>;
  now: () => number;
};
type Verdict = "verified_metadata" | "manual_review";

// Read-only candidate, not an independent attestation authority. Expected state
// must eventually come from an immutable authorized intent, never HTTP input.
// No evidence write, no credential read, no production caller.
export async function verifyCandidateFromSources(ports: ReadPorts, expected: Expected): Promise<Verdict> {
  if (expected.credentialChangeRequested) return "manual_review";
  const start = ports.now();
  try {
    const [profile, auth] = await Promise.all([ports.readProfile(expected.userId), ports.readAuth(expected.userId)]);
    const end = ports.now();
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || end - start >= 60_000) return "manual_review";
    return verifyRecoveryReadback(profile, auth, expected, end);
  } catch {
    return "manual_review";
  }
}

// Intentionally not exported as an HTTP endpoint. The current primary
// service client has broader privileges than a future independent verifier.
export async function readPrimaryRecoveryMetadataCandidate(expected: Expected): Promise<Verdict> {
  const client = getPrimarySupabaseServiceClient();
  return verifyCandidateFromSources({
    async readProfile(id) {
      const result = await client.from("users_profiles").select("id,email,platform_role,is_active,archived_at,full_name").eq("id",id).maybeSingle<RecoveryProfile>();
      if (result.error) throw new Error("profile readback unavailable");
      return result.data;
    },
    async readAuth(id) {
      const result = await client.auth.admin.getUserById(id);
      if (result.error || !result.data.user) return null;
      const user = result.data.user;
      return { id:user.id,email:user.email,app_metadata:{platform_role:user.app_metadata?.platform_role},user_metadata:{full_name:user.user_metadata?.full_name},banned_until:user.banned_until };
    },
    now: Date.now
  }, expected);
}
