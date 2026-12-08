import { ok } from "@/lib/http";
import { guardItAdminError, ItAdminGuardError, requireItSupport } from "@/lib/it-admin-guard";
import { readThroughRuntimeCache } from "@/lib/route-runtime-cache";
import { collectManagementReading } from "@/lib/server-monitor-management-service";
import { MONITOR_PROJECTS, type ManagementReading } from "@/lib/server-monitor-management";
export const dynamic="force-dynamic";
export async function GET(){
 try{
  const context=await requireItSupport();
  if(context.profile.archived_at)throw new ItAdminGuardError("forbidden","IT account is archived.",403);
  const {value}=await readThroughRuntimeCache({key:"it-server-monitor-management-v2",ttlMs:30_000,loader:async():Promise<ManagementReading>=>{
   if(process.env.CPI_MONITOR_SCHEDULER_ENABLED!=="true")return collectManagementReading(context.supabase);
   const r=await context.supabase.rpc("read_it_host_scheduler").abortSignal(AbortSignal.timeout(3500));
   const data=r.error?null:r.data;
   if(!data||typeof data!=="object"||!Array.isArray(data.projects)||data.projects.length!==MONITOR_PROJECTS.length)throw new ItAdminGuardError("scheduler_reading_unavailable","No current scheduled reading.",503);
   return data as ManagementReading;
  }});
  const response=ok(value);response.headers.set("cache-control","no-store");return response;
 }catch(error){const response=guardItAdminError(error);response.headers.set("cache-control","no-store");return response;}
}
