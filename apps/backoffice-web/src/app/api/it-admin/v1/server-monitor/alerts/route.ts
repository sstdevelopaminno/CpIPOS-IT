import { ok } from "@/lib/http";
import { guardItAdminError, ItAdminGuardError, requireItSupport } from "@/lib/it-admin-guard";
import { parseAlertRegistry } from "@/lib/server-monitor-model";
export const dynamic = "force-dynamic";
export async function GET() {
 try {
  const context=await requireItSupport();
  if(process.env.CPI_MONITOR_ADVANCED_ENABLED!=="true")throw new ItAdminGuardError("advanced_monitor_disabled","Advanced monitoring is not enabled.",503);
  const result=await context.supabase.rpc("get_it_provider_alert_registry").abortSignal(AbortSignal.timeout(6000));
  const registry=result.error?null:parseAlertRegistry(result.data);
  if(!registry)throw new ItAdminGuardError("alert_registry_unavailable","Alert registry is not available.",503);
  const response=ok(registry);
  response.headers.set("cache-control","no-store");
  return response;
 }catch(error){
  const response=guardItAdminError(error);
  response.headers.set("cache-control","no-store");
  return response;
 }
}
