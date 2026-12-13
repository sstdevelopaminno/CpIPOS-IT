import { ok } from "@/lib/http";
import { guardItAdminError, ItAdminGuardError, requireItSupport } from "@/lib/it-admin-guard";
import { readThroughRuntimeCache } from "@/lib/route-runtime-cache";
import { collectManagementReading } from "@/lib/server-monitor-management-service";
import { parseScheduledReading, type ManagementReading } from "@/lib/server-monitor-management";
export const dynamic="force-dynamic";
export async function GET(){
 try{
  const context=await requireItSupport();
  if(context.profile.archived_at)throw new ItAdminGuardError("forbidden","IT account is archived.",403);
  if(process.env.CPI_MONITOR_ADVANCED_ENABLED!=="true")throw new ItAdminGuardError("advanced_monitor_disabled","Advanced monitoring is not enabled.",503);
  const {value}=await readThroughRuntimeCache({key:"it-server-monitor-management-v2",ttlMs:30_000,loader:async():Promise<ManagementReading>=>{
   if(process.env.CPI_MONITOR_SCHEDULER_ENABLED!=="true")return collectManagementReading(context.supabase);
   const r=await context.supabase.rpc("read_it_host_scheduler").abortSignal(AbortSignal.timeout(3500));
   const data=r.error?null:parseScheduledReading(r.data);
   if(!data)throw new ItAdminGuardError("scheduler_reading_unavailable","No current scheduled reading.",503);
   return data;
  }});
  const response=ok(value);response.headers.set("cache-control","no-store");return response;
 }catch(error){const response=guardItAdminError(error);response.headers.set("cache-control","no-store");return response;}
}
