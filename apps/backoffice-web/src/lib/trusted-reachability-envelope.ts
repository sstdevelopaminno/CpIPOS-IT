import {sign,verify,type KeyObject} from "node:crypto";
import type {projectProtectedDatabaseReachability} from "./protected-health-evidence";
type Evidence=ReturnType<typeof projectProtectedDatabaseReachability>;
type Payload={version:1;audience:"cpi-service-health";sequence:number;issuedAt:number;evidence:Evidence};
type Envelope={payload:Payload;signature:string};
const MAX_AGE=180_000;
function canonicalEvidence(raw:unknown,now:number):Evidence|null{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const r=raw as Record<string,unknown>;
 if(Object.keys(r).sort().join(",")!=="evidence,observedAt,schema,service,state"||r.schema!==1||r.service!=="database"||r.evidence!=="authenticated_metrics_rpc")return null;
 if(r.state==="unknown"&&r.observedAt===null)return {schema:1,service:"database",evidence:"authenticated_metrics_rpc",state:"unknown",observedAt:null};
 if(r.state!=="reachable"||typeof r.observedAt!=="string")return null;
 const time=Date.parse(r.observedAt);
 if(!Number.isSafeInteger(time)||time>now||now-time>MAX_AGE||new Date(time).toISOString()!==r.observedAt)return null;
 return {schema:1,service:"database",evidence:"authenticated_metrics_rpc",state:"reachable",observedAt:r.observedAt};
}
function validNumber(n:unknown):n is number{return typeof n==="number"&&Number.isSafeInteger(n)&&n>0;}
function bytes(p:Payload){return Buffer.from("CPI-REACHABILITY-V1\n"+JSON.stringify(p),"utf8");}
/** Trusted server-side caller only. No route, storage or key loading. */
export function signReachabilityEvidence(raw:Evidence,sequence:number,privateKey:KeyObject,now=Date.now()):Envelope{
 const evidence=canonicalEvidence(raw,now);
 if(!evidence||!validNumber(now)||!validNumber(sequence)||privateKey.type!=="private"||privateKey.asymmetricKeyType!=="ed25519")throw Error("invalid_evidence");
 const payload:Payload={version:1,audience:"cpi-service-health",sequence,issuedAt:now,evidence};
 return {payload,signature:sign(null,bytes(payload),privateKey).toString("base64url")};
}
/** Caller MUST maintain an atomic durable high-water mark per trusted publisher.
 * Verification alone does not consume the sequence or persist replay protection.
 */
export function verifyReachabilityEnvelope(raw:unknown,publicKey:KeyObject,lastAcceptedSequence:number,now=Date.now()):Payload|null{
 try{
  if(!validNumber(now)||!Number.isSafeInteger(lastAcceptedSequence)||lastAcceptedSequence<0||publicKey.type!=="public"||publicKey.asymmetricKeyType!=="ed25519"||!raw||typeof raw!=="object"||Array.isArray(raw))return null;
  const e=raw as Record<string,unknown>;
  if(Object.keys(e).sort().join(",")!=="payload,signature"||typeof e.signature!=="string"||!/^[A-Za-z0-9_-]{86}$/.test(e.signature)||!e.payload||typeof e.payload!=="object"||Array.isArray(e.payload))return null;
  const p=e.payload as Record<string,unknown>;
  if(Object.keys(p).sort().join(",")!=="audience,evidence,issuedAt,sequence,version"||p.version!==1||p.audience!=="cpi-service-health"||!validNumber(p.sequence)||p.sequence<=lastAcceptedSequence||!validNumber(p.issuedAt)||p.issuedAt>now||now-p.issuedAt>MAX_AGE)return null;
  const evidence=canonicalEvidence(p.evidence,now);
  if(!evidence||(evidence.observedAt!==null&&Date.parse(evidence.observedAt)>p.issuedAt))return null;
  const payload:Payload={version:1,audience:"cpi-service-health",sequence:p.sequence,issuedAt:p.issuedAt,evidence};
  const sig=Buffer.from(e.signature,"base64url");
  if(sig.length!==64||sig.toString("base64url")!==e.signature||!verify(null,bytes(payload),publicKey,sig))return null;
  return payload;
 }catch{return null;}
}

/** Version two binds generation inside the signature, not caller metadata.
 * V1 remains historical-only for the generation-one migration path. */
type GenerationPayload=Omit<Payload,"version">&{version:2;generation:number};
type GenerationEnvelope={payload:GenerationPayload;signature:string};
function generationBytes(p:GenerationPayload){return Buffer.from("CPI-REACHABILITY-V2\n"+JSON.stringify(p),"utf8");}
export function signGenerationEvidence(raw:Evidence,sequence:number,generation:number,key:KeyObject,now=Date.now()):GenerationEnvelope{
 const evidence=canonicalEvidence(raw,now);
 if(!evidence||!validNumber(sequence)||!validNumber(generation)||generation<2||!validNumber(now)||key.type!=="private"||key.asymmetricKeyType!=="ed25519"||(evidence.observedAt!==null&&Date.parse(evidence.observedAt)>now))throw Error("invalid_generation_evidence");
 const payload:GenerationPayload={version:2,audience:"cpi-service-health",generation,sequence,issuedAt:now,evidence};
 return {payload,signature:sign(null,generationBytes(payload),key).toString("base64url")};
}
export function verifyGenerationEnvelope(raw:unknown,key:KeyObject,last:number,generation:number,now=Date.now()):GenerationPayload|null{
 try{
  if(!validNumber(now)||!validNumber(generation)||generation<2||!Number.isSafeInteger(last)||last<0||key.type!=="public"||key.asymmetricKeyType!=="ed25519"||!raw||typeof raw!=="object"||Array.isArray(raw))return null;
  const e=raw as Record<string,unknown>;
  if(Object.keys(e).sort().join(",")!=="payload,signature"||typeof e.signature!=="string"||!/^[A-Za-z0-9_-]{86}$/.test(e.signature)||!e.payload||typeof e.payload!=="object"||Array.isArray(e.payload))return null;
  const p=e.payload as Record<string,unknown>;
  if(Object.keys(p).sort().join(",")!=="audience,evidence,generation,issuedAt,sequence,version"||p.version!==2||p.audience!=="cpi-service-health"||p.generation!==generation||!validNumber(p.sequence)||p.sequence<=last||!validNumber(p.issuedAt)||p.issuedAt>now||now-p.issuedAt>MAX_AGE)return null;
  const evidence=canonicalEvidence(p.evidence,now);
  if(!evidence||(evidence.observedAt!==null&&Date.parse(evidence.observedAt)>p.issuedAt))return null;
  const payload:GenerationPayload={version:2,audience:"cpi-service-health",generation,sequence:p.sequence,issuedAt:p.issuedAt,evidence};
  const sig=Buffer.from(e.signature,"base64url");
  return sig.length===64&&sig.toString("base64url")===e.signature&&verify(null,generationBytes(payload),key,sig)?payload:null;
 }catch{return null;}
}
