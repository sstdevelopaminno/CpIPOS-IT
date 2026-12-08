import { ok } from "@/lib/http";
import { guardItAdminError, requireItSupport } from "@/lib/it-admin-guard";
import { readThroughRuntimeCache } from "@/lib/route-runtime-cache";
import { PROVIDERS, parseProviderSummary, type ProviderStatus } from "@/lib/server-monitor-model";
export const dynamic = "force-dynamic";
async function fetchProvider(provider: typeof PROVIDERS[number]): Promise<ProviderStatus> {
  const checkedAt = new Date().toISOString();
  try {
    const result = await fetch(provider.url + "/api/v2/summary.json", {
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000), headers: { accept: "application/json" }
    });
    if (!result.ok) throw new Error("status_http_failure");
    return parseProviderSummary(provider, await result.json(), checkedAt);
  } catch {
    return { name: provider.name, url: provider.url, checkedAt, level: "unknown", description: "Status feed unavailable", notices: [] };
  }
}
export async function GET() {
  try {
    const context = await requireItSupport();
    const { value } = await readThroughRuntimeCache({
      key: `it-server-provider-status:${context.auth.userId}`, ttlMs: 60_000,
      loader: () => Promise.all(PROVIDERS.map(fetchProvider))
    });
    const response = ok(value);
    response.headers.set("cache-control", "no-store");
    return response;
  } catch (error) {
    const response = guardItAdminError(error);
    response.headers.set("cache-control", "no-store");
    return response;
  }
}
