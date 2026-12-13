import "server-only";
import { verifyRecoveryReadback, type RecoveryProfile, type RecoveryAuth } from "./it-user-recovery-readback";

type Expected = Parameters<typeof verifyRecoveryReadback>[2];
type Ports = {
  reserve: () => Promise<string>;
  mutate: () => Promise<void>;
  readProfile: () => Promise<RecoveryProfile | null>;
  readAuth: () => Promise<RecoveryAuth | null>;
  markManual: (intentId: string) => Promise<void>;
  now: () => number;
};
type Outcome =
  | { state: "manual_review"; intentId: string }
  | { state: "registry_confirmation_required"; intentId: string }
  | { state: "metadata_verified_pending_closure"; intentId: string };

// Candidate orchestration. No production callers until all writers and closure
// authority are reviewed. Reservation must succeed before any mutation.
// Never retry an ambiguous Auth operation, and never store credential material.
export async function executeRecoveryCandidate(ports: Ports, expected: Expected): Promise<Outcome> {
  const intentId = await ports.reserve();
  try {
    await ports.mutate();
    const [profile, auth] = await Promise.all([ports.readProfile(), ports.readAuth()]);
    if (verifyRecoveryReadback(profile, auth, expected, ports.now()) === "verified_metadata") {
      // No closure RPC yet. Keep the durable intent unresolved.
      return { state: "metadata_verified_pending_closure", intentId };
    }
  } catch {
    // Mutation or readback may have failed after committing.
  }
  try {
    await ports.markManual(intentId);
    return { state: "manual_review", intentId };
  } catch {
    // Reservation remains unresolved; do not claim manual state was persisted.
    return { state: "registry_confirmation_required", intentId };
  }
}
