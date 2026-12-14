// Projection of authenticated dashboard results only; not a public ingestion contract.
// A successful metrics RPC proves reachability at its own timestamp, not POS uptime.
const MAX_AGE=180_000;
const MAX_SKEW=15_000;
function record(value:unknown):Record<string,unknown>|null{
 return value!==null&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null;
}
function timestamp(value:unknown):number|null{
 if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value))return null;
 const parsed=Date.parse(value);
 if(!Number.isFinite(parsed))return null;
 // Reject impossible calendar dates rather than accepting Date.parse normalization.
 const day=value.slice(0,10);
 const calendar=Date.parse(day+"T00:00:00Z");
 if(!Number.isFinite(calendar)||new Date(calendar).toISOString().slice(0,10)!==day)return null;
 return parsed;
}
function observation(raw:unknown,now:number):number|null{
 const source=record(raw),data=record(source?.data);
 if(source?.enabled!==true||source.ready!==true||source.error_code!==null||!data)return null;
 const at=timestamp(data.checked_at);
 return at!==null&&at<=now&&now-at<=MAX_AGE?at:null;
}
export function projectProtectedDatabaseReachability(raw:unknown,now=Date.now()){
 const unknown={schema:1 as const,service:"database" as const,evidence:"authenticated_metrics_rpc" as const,state:"unknown" as const,observedAt:null};
 if(!Number.isSafeInteger(now)||now<=0)return unknown;
 const root=record(raw),db=record(root?.databases);
 if(!db)return unknown;
 const primary=observation(db.business,now),communications=observation(db.operational,now);
 if(primary===null||communications===null||Math.abs(primary-communications)>MAX_SKEW)return unknown;
 return {schema:1 as const,service:"database" as const,evidence:"authenticated_metrics_rpc" as const,state:"reachable" as const,observedAt:new Date(Math.min(primary,communications)).toISOString()};
}
