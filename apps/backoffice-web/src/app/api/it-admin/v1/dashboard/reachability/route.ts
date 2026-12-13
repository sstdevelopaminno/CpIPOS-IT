import { ok } from "@/lib/http";
import { guardItAdminError, ItAdminGuardError, requireItAdmin } from "@/lib/it-admin-guard";
import { readThroughRuntimeCache } from "@/lib/route-runtime-cache";
import { loadDashboardOverview } from "@/lib/services/it-admin/dashboard-overview-service";
import { getVerifiedSupabaseAccessToken } from "@/lib/supabase-server";
import { projectProtectedDatabaseReachability } from "@/lib/protected-health-evidence";
export const dynamic="force-dynamic";
export async function GET(){
 try{
  const context=await requireItAdmin();
  if(process.env.CPI_PROTECTED_HEALTH_EVIDENCE_ENABLED!=="true")return new Response(null,{status:404,headers:{"cache-control":"no-store"}});
  const accessToken=await getVerifiedSupabaseAccessToken(context.auth.userId);
  if(!accessToken)throw new ItAdminGuardError("unauthorized","Authentication is required.",401);
  const {value}=await readThroughRuntimeCache({key:`it-admin-dashboard:${context.auth.userId}`,ttlMs:30_000,loader:()=>loadDashboardOverview(accessToken)});
  const response=ok(projectProtectedDatabaseReachability(value));
  response.headers.set("cache-control","no-store");
  return response;
 }catch(error){
  const response=guardItAdminError(error);
  response.headers.set("cache-control","no-store");
  return response;
 }
}
