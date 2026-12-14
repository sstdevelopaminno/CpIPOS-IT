import { DATABASE_SERVICES } from "./public-health-bridge";
type Service = typeof DATABASE_SERVICES[number];
type ProbeEvidence={kind:"database_availability_probe_v1";service:Service;observedAt:number;state:"operational"|"unknown"};
type Credentials=Readonly<Record<Service,{publishableKey:string;token:string}>>;
const TARGETS:Readonly<Record<Service,string>>={
 primary:"https://deejlitaivfnsbwqdugy.supabase.co/rest/v1/rpc/cpi_availability_probe",
 communications:"https://wznixoeezgyhtwurcswb.supabase.co/rest/v1/rpc/cpi_availability_probe"
};
const MINUTE=60_000;
// Local claim check is a defense in depth only: the remote API must verify signature, audience and role.
function scopedCredential(value:Credentials[Service]|undefined,now:number):boolean{
 if(!value||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(value.publishableKey)||typeof value.token!=="string"||value.token.length>4096)return false;
 try{
  const segments=value.token.split(".");
  if(segments.length!==3||segments.some(s=>!s||!/^[A-Za-z0-9_-]+$/.test(s)))return false;
  const claims=JSON.parse(Buffer.from(segments[1],"base64url").toString("utf8"));
  return claims.role==="cpi_availability_probe"&&Number.isSafeInteger(claims.exp)&&claims.exp*1000>now&&claims.exp*1000<=now+15*MINUTE;
 }catch{return false;}
}
/** Called only by a trusted server-side operator; never expose this as an unauthenticated trigger. */
export async function probeDatabaseAvailability(credentials:Credentials,request:typeof fetch=fetch,clock:()=>number=Date.now):Promise<ProbeEvidence[]>{
 const start=clock();
 if(!Number.isSafeInteger(start)||start<=0)return [];
 const observedAt=Math.floor(start/MINUTE)*MINUTE;
 return Promise.all(DATABASE_SERVICES.map(async service=>{
  let state:ProbeEvidence["state"]="unknown";
  const credential=credentials[service];
  if(scopedCredential(credential,start)){
   try{
    const response=await request(TARGETS[service],{method:"GET",headers:{apikey:credential.publishableKey,Authorization:"Bearer "+credential.token,Accept:"application/json"},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(3000)});
    // Do not parse error text or infer outage from transport/auth failure. The RPC returns a scalar.
    if(response.ok&&response.headers.get("content-type")?.split(";")[0].trim()==="application/json"){
     const reader=response.body?.getReader();
     if(reader){
      let size=0;let body="";const decoder=new TextDecoder();
      try{
       while(true){
        const part=await reader.read();
        if(part.done)break;
        size+=part.value.byteLength;
        if(size>32){await reader.cancel();break;}
        body+=decoder.decode(part.value,{stream:true});
       }
       if(size<=32&&JSON.parse(body+decoder.decode())===true&&clock()-start<=5000)state="operational";
      }finally{reader.releaseLock();}
     }
    }
   }catch{/* unknown; no raw error or secret leaves the probe */}
  }
  return {kind:"database_availability_probe_v1" as const,service,observedAt,state};
 }));
}
