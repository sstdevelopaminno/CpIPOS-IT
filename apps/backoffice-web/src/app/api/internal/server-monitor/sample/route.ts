import { getPrimarySupabaseServiceClient } from "@/lib/supabase-admin";
import { collectManagementReading } from "@/lib/server-monitor-management-service";
import { verifySchedulerSignature } from "@/lib/server-monitor-scheduler-auth";
export const dynamic="force-dynamic";
export const runtime="nodejs";
const reply=(status:number,state:string)=>Response.json({state},{status,headers:{"cache-control":"no-store"}});
export async function POST(request:Request){
 if(process.env.CPI_MONITOR_ADVANCED_ENABLED!=="true"||process.env.CPI_MONITOR_SCHEDULER_ENABLED!=="true")return reply(404,"disabled");
 const stamp=verifySchedulerSignature(process.env.CPI_MONITOR_SCHEDULER_SECRET,request.headers.get("x-cpi-sample-time"),request.headers.get("x-cpi-signature"),Date.now());
 if(stamp===null)return reply(401,"unauthorized");
 if(!process.env.CPI_MONITOR_MANAGEMENT_READ_TOKEN?.trim().startsWith("sbp_fc"))return reply(503,"not_configured");
 try{
  const db=getPrimarySupabaseServiceClient();
  const claim=await db.rpc("claim_it_host_scheduler",{p_stamp:stamp}).abortSignal(AbortSignal.timeout(3500));
  if(claim.error)return reply(503,"claim_unavailable");
  if(claim.data!==true)return reply(200,"duplicate_or_stale");
  const reading=await collectManagementReading(db);
  const result=await db.rpc("publish_it_host_scheduler",{p_stamp:stamp,p_reading:reading}).abortSignal(AbortSignal.timeout(3500));
  if(result.error||result.data!==true)return reply(503,"publish_unavailable");
  return reply(200,reading.projects.every(p=>p.metrics!==null)?"recorded":"recorded_partial");
 }catch{return reply(503,"unavailable");}
}
