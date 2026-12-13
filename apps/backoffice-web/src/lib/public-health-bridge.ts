// Availability evidence only. Capacity, provider reports and host metrics are not uptime evidence.
export const DATABASE_SERVICES = ["primary", "communications"] as const;
type Service = typeof DATABASE_SERVICES[number];
export type HealthState = "operational"|"degraded"|"partial"|"outage"|"maintenance"|"unknown";
type Evidence = {service:Service; observedAt:number; state:HealthState};
const STATES: readonly HealthState[] = ["operational","degraded","partial","outage","maintenance","unknown"];
const MINUTE=60_000;
const DAY=1440*MINUTE;
const FRESHNESS=3*MINUTE;
const MAX_ROWS=90_000;
function record(v:unknown):Record<string,unknown>|null {
 return v!==null&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:null;
}
export function validateAvailabilityEvidence(raw:unknown,now:number):Evidence[] {
 if(!Number.isSafeInteger(now)||now<=0||!Array.isArray(raw)||raw.length>MAX_ROWS)return [];
 const rows=new Map<string,Evidence>();
 const conflicts=new Set<string>();
 for(const input of raw){
  const row=record(input);
  if(!row||row.kind!=="database_availability_probe_v1")continue;
  if(!DATABASE_SERVICES.includes(row.service as Service)||typeof row.observedAt!=="number"||!Number.isSafeInteger(row.observedAt)||row.observedAt%MINUTE!==0||row.observedAt>now||row.observedAt<now-31*DAY||!STATES.includes(row.state as HealthState))continue;
  const projected:Evidence={service:row.service as Service,observedAt:row.observedAt,state:row.state as HealthState};
  const key=projected.service+":"+projected.observedAt;
  const existing=rows.get(key);
  if(existing&&existing.state!==projected.state)conflicts.add(key);
  rows.set(key,projected);
 }
 return [...rows.entries()].map(([key,value])=>conflicts.has(key)?{...value,state:"unknown" as const}:value);
}
export function aggregateDatabaseStates(states:readonly HealthState[]):HealthState{
 if(states.length!==DATABASE_SERVICES.length)return "unknown";
 if(states.every(s=>s==="outage"))return "outage";
 if(states.some(s=>s==="outage"||s==="partial"))return "partial";
 if(states.some(s=>s==="degraded"))return "degraded";
 if(states.some(s=>s==="unknown"))return "unknown";
 if(states.some(s=>s==="maintenance"))return "maintenance";
 return states.every(s=>s==="operational")?"operational":"unknown";
}
export function buildPublicDatabaseHealth(raw:unknown,now=Date.now()){
 const rows=validateAvailabilityEvidence(raw,now);
 const slots=new Map<number,Map<Service,HealthState>>();
 for(const row of rows){
  const slot=slots.get(row.observedAt)??new Map<Service,HealthState>();
  slot.set(row.service,row.state);slots.set(row.observedAt,slot);
 }
 const last=Math.floor(now/MINUTE)*MINUTE;
 const at=(stamp:number)=>aggregateDatabaseStates(DATABASE_SERVICES.map(s=>slots.get(stamp)?.get(s)??"unknown"));
 // Never combine readings from different minutes. Older complete evidence must not mask a newer partial reading.
 const latest=[...slots.keys()].reduce((max,stamp)=>Math.max(max,stamp),0);
 const current=latest>0&&now-latest<=FRESHNESS?at(latest):"unknown";
 const midnight=Math.floor((now+7*60*MINUTE)/DAY)*DAY-7*60*MINUTE;
 const days=Array.from({length:30},(_,i)=>{
  const start=midnight-(29-i)*DAY;
  const end=Math.min(start+DAY,last+MINUTE);
  let observed=0,operational=0;
  const expected=Math.max(0,(end-start)/MINUTE);
  for(let stamp=start;stamp<end;stamp+=MINUTE){
   const state=at(stamp);
   const slot=slots.get(stamp);
   const complete=DATABASE_SERVICES.every(service=>slot?.has(service)&&slot.get(service)!=="unknown");
   if(complete){observed++;if(state==="operational")operational++;}
  }
  // This is sample success, not continuous time-based SLA. Do not compute a percentage for gaps.
  return {day:new Date(start+7*60*MINUTE).toISOString().slice(0,10),expectedSamples:expected,verifiedSamples:observed,operationalSamples:operational,sampleSuccessPercent:expected>0&&observed===expected?Math.round(operational/expected*10000)/100:null};
 });
 return {schema:1,service:"database",state:current,observedAt:latest>0&&now-latest<=FRESHNESS&&current!=="unknown"?new Date(latest).toISOString():null,days};
}
