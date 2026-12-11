// Retry only the explicit IT237 fence rejection, which aborts the entire RPC.
type RpcResult = { error: { code?: string; message?: string } | null };
export function isHistoricalReconciliationBusy(error: RpcResult["error"]): boolean {
  return error?.code === "55P03" && error.message === "it237_reconciliation_busy_retry";
}

export async function refreshDeletionReviewWithRetry<T extends RpcResult>(
  run: () => PromiseLike<T>,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<T> {
  const delays = [100, 250, 500] as const;
  for (const delay of delays) {
    const result = await run();
    if (!isHistoricalReconciliationBusy(result.error)) return result;
    await sleep(delay);
  }
  return await run();
}
