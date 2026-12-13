import { describe, expect, it, vi } from "vitest";
import { isHistoricalReconciliationBusy, refreshDeletionReviewWithRetry } from "../../src/lib/services/it-admin/deletion-review-refresh";

const busy = { error: { code: "55P03", message: "it237_reconciliation_busy_retry" }, data: null };
const success = { error: null, data: { upserted: 1 } };
describe("IT237 deletion-review refresh retry", () => {
  it("retries a fresh RPC after fence rejection and stops on success", async () => {
    const run = vi.fn().mockResolvedValueOnce(busy).mockResolvedValueOnce(success);
    const sleep = vi.fn().mockResolvedValue(undefined);
    expect(await refreshDeletionReviewWithRetry(run, sleep)).toEqual(success);
    expect(run).toHaveBeenCalledTimes(2);
    expect(sleep.mock.calls).toEqual([[100]]);
  });
  it("caps contention at four calls and 850 ms of backoff", async () => {
    const run = vi.fn().mockResolvedValue(busy);
    const sleep = vi.fn().mockResolvedValue(undefined);
    expect(await refreshDeletionReviewWithRetry(run, sleep)).toEqual(busy);
    expect(run).toHaveBeenCalledTimes(4);
    expect(sleep.mock.calls).toEqual([[100],[250],[500]]);
  });
  it("does not retry unrelated lock, auth, isolation or transport errors", async () => {
    for (const error of [
      { code: "55P03", message: "could not obtain lock" },
      { code: "42501", message: "permission denied" },
      { code: "25001", message: "it237_reconciliation_read_committed_required" },
      { code: "08006", message: "connection failure" }
    ]) {
      const run = vi.fn().mockResolvedValue({ error });
      const sleep = vi.fn();
      expect(await refreshDeletionReviewWithRetry(run, sleep)).toEqual({ error });
      expect(run).toHaveBeenCalledTimes(1);
      expect(sleep).not.toHaveBeenCalled();
      expect(isHistoricalReconciliationBusy(error)).toBe(false);
    }
  });
});
