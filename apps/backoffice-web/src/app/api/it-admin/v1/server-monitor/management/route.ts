import { ok } from "@/lib/http";
import { guardItAdminError, ItAdminGuardError, requireItSupport } from "@/lib/it-admin-guard";
import { readThroughRuntimeCache } from "@/lib/route-runtime-cache";
import { MONITOR_ORG, MONITOR_PROJECTS, parseHostMetrics, parseManagementPlan, parseCounterSnapshot, deriveHostRates, validateCounterSnapshot, type CounterSnapshot, type ManagementReading } from "@/lib/server-monitor-management";
export const dynamic="force-dynamic";
const BASE="https://api.supabase.com/v1";
const MAX_BYTES=2_000_000;
// Bounded, process-local warm-instance baseline; cold starts return unknown rates.
const baselines=new Map<string,CounterSnapshot>();
async function readBounded(url:string,token:string):Promise<string|null>{
 try{
  const r=await fetch(url,{method:"GET",headers:{authorization:"Bearer "+token,accept:"application/json, text/plain"},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(6500)});
  if(!r.ok||!r.body)return null;
  const reader=r.body.getReader(),decoder=new TextDecoder();
  let text="",size=0;
  try{
   for(;;){const chunk=await reader.read();if(chunk.done)break;size+=chunk.value.byteLength;if(size>MAX_BYTES){await reader.cancel();return null;}text+=decoder.decode(chunk.value,{stream:true});}
   return text+decoder.decode();
  }finally{reader.releaseLock();}
 }catch{return null;}
}
async function load(client:Awaited<ReturnType<typeof requireItSupport>>["supabase"]):Promise<ManagementReading>{
 const token=process.env.CPI_MONITOR_MANAGEMENT_READ_TOKEN?.trim();
 // Scoped PAT only: never fall back to classic PAT or project service key.
 if(!token?.startsWith("sbp_fc")){baselines.clear();return {plan:null,planCheckedAt:null,projects:MONITOR_PROJECTS.map(p=>({name:p.name,checkedAt:null,metrics:null,rates:null}))};}
 const orgPromise=readBounded(BASE+"/organizations/"+MONITOR_ORG,token);
 const projects=Promise.all(MONITOR_PROJECTS.map(async p=>{
  const raw=await readBounded(BASE+"/projects/"+p.ref+"/analytics/endpoints/metrics",token);
  if(raw===null){baselines.delete(p.ref);return {name:p.name,checkedAt:null,metrics:null,rates:null};}
  const now=Date.now(),current=validateCounterSnapshot(parseCounterSnapshot(raw,p.ref,now),p.ref);
  const metrics=parseHostMetrics(raw,p.ref);
  if(!current){baselines.delete(p.ref);return {name:p.name,checkedAt:new Date(now).toISOString(),metrics,rates:null,samplingSource:"unavailable" as const};}
  // Raw HTTP exposition and credentials are never persisted. Only bounded allowlisted metric series.
  const payload=JSON.stringify(current);
  let previous=baselines.get(p.ref)??null,samplingSource:"durable"|"runtime"="runtime";
  if(new TextEncoder().encode(payload).byteLength<=120000){
   try{
    const result=await client.rpc("exchange_it_host_baseline",{p_project_ref:p.ref,p_snapshot:current}).abortSignal(AbortSignal.timeout(3500));
    if(!result.error){previous=validateCounterSnapshot(result.data,p.ref);samplingSource="durable";}
   }catch{/* optional persistence unavailable; warm baseline only */}
  }
  const rates=deriveHostRates(previous,current);
  baselines.set(p.ref,current);
  return {name:p.name,checkedAt:new Date(now).toISOString(),metrics,rates,samplingSource};
 }));
 const [org,readings]=await Promise.all([orgPromise,projects]);
 let plan:string|null=null;
 try{if(org!==null)plan=parseManagementPlan(JSON.parse(org));}catch{/* unknown */}
 return {plan,planCheckedAt:plan?new Date().toISOString():null,projects:readings};
}
export async function GET(){
 try{
  const context=await requireItSupport();
  if(context.profile.archived_at)throw new ItAdminGuardError("forbidden","IT account is archived.",403);
  const {value}=await readThroughRuntimeCache({key:"it-server-monitor-management-v1",ttlMs:60_000,loader:()=>load(context.supabase)});
  const response=ok(value);response.headers.set("cache-control","no-store");return response;
 }catch(error){const response=guardItAdminError(error);response.headers.set("cache-control","no-store");return response;}
}
