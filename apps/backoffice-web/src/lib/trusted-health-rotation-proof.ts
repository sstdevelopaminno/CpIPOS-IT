import {sign,verify,createHash,type KeyObject} from "node:crypto";
import {healthKeyFingerprint,healthEnvelopeDigest,validateHealthSigningKey,type Checkpoint} from "./trusted-health-restore-fence";
import {verifyReachabilityEnvelope} from "./trusted-reachability-envelope";
type Local={allocated:number;accepted:number;latestEnvelope:unknown};
type Transition={version:1;fromGeneration:number;toGeneration:number;fromKey:string;toKey:string;sequence:number;digest:string|null};
type Proof={transition:Transition;oldSignature:string;newSignature:string};
function transition(cp:Checkpoint,local:Local,oldKey:KeyObject,newKey:KeyObject,pendingFingerprint:string):Transition|null{
 try{
  const old=healthKeyFingerprint(oldKey),next=healthKeyFingerprint(newKey);
  if(cp.enabled!==false||!Number.isSafeInteger(cp.generation)||cp.generation<1||cp.generation===Number.MAX_SAFE_INTEGER||cp.keyFingerprint!==old||next!==pendingFingerprint||old===next)return null;
  const seq=cp.committedThrough;
  if(!Number.isSafeInteger(seq)||seq<0||cp.reservedThrough!==seq||local.allocated!==seq||local.accepted!==seq)return null;
  if(seq===0){if(cp.envelopeDigest!==null||local.latestEnvelope!==null)return null;}
  else{
   const raw=local.latestEnvelope as {payload?:{issuedAt?:number}}|null;
   const issued=raw?.payload?.issuedAt;
   if(typeof issued!=="number"||!Number.isSafeInteger(issued)||issued<=0||issued>Date.now())return null;
   if(verifyReachabilityEnvelope(raw,oldKey,seq-1,issued)?.sequence!==seq)return null;
   if(!cp.envelopeDigest||healthEnvelopeDigest(raw,oldKey)!==cp.envelopeDigest)return null;
  }
  return {version:1,fromGeneration:cp.generation,toGeneration:cp.generation+1,fromKey:old,toKey:next,sequence:seq,digest:cp.envelopeDigest};
 }catch{return null;}
}
function bytes(t:Transition){return Buffer.from("CPI-HEALTH-ROTATION-V1\n"+JSON.stringify(t),"utf8");}
function validSignature(value:unknown,t:Transition,key:KeyObject){
 if(typeof value!=="string"||!/^[A-Za-z0-9_-]{86}$/.test(value))return false;
 const s=Buffer.from(value,"base64url");
 return s.length===64&&s.toString("base64url")===value&&verify(null,bytes(t),key,s);
}
/** Offline transition proof candidate. Both keys are independently pinned.
 * Does not grant write access, activate a generation or authorize delivery. */
export function createHealthRotationProof(cp:Checkpoint,local:Local,oldPublic:KeyObject,newPublic:KeyObject,oldPrivate:KeyObject,newPrivate:KeyObject,pendingFingerprint:string):Proof|null{
 try{
  const t=transition(cp,local,oldPublic,newPublic,pendingFingerprint);
  if(!t||!validateHealthSigningKey(oldPrivate,oldPublic,t.fromKey)||!validateHealthSigningKey(newPrivate,newPublic,t.toKey))return null;
  return {transition:t,oldSignature:sign(null,bytes(t),oldPrivate).toString("base64url"),newSignature:sign(null,bytes(t),newPrivate).toString("base64url")};
 }catch{return null;}
}
/** Recompute against independently read frozen state; never trust caller state. */
export function verifyHealthRotationProof(raw:unknown,cp:Checkpoint,local:Local,oldPublic:KeyObject,newPublic:KeyObject,pendingFingerprint:string):Transition|null{
 try{
  const t=transition(cp,local,oldPublic,newPublic,pendingFingerprint);
  if(!t||!raw||typeof raw!=="object"||Array.isArray(raw))return null;
  const p=raw as Record<string,unknown>;
  if(Object.keys(p).sort().join(",")!=="newSignature,oldSignature,transition"||!p.transition||typeof p.transition!=="object"||Array.isArray(p.transition))return null;
  const candidate=p.transition as Record<string,unknown>;
  if(Object.keys(candidate).sort().join(",")!==Object.keys(t).sort().join(",")||Object.entries(t).some(([k,v])=>candidate[k]!==v))return null;
  return validSignature(p.oldSignature,t,oldPublic)&&validSignature(p.newSignature,t,newPublic)?t:null;
 }catch{return null;}
}

/** Verify both signatures against independently obtained frozen state before
 * deriving a canonical journal digest. Never hash an unverified caller proof.
 * This candidate supports the currently implemented 1 -> 2 rotation only.
 */
export function verifiedRotationJournalDigest(raw:unknown,cp:Checkpoint,local:Local,oldPublic:KeyObject,newPublic:KeyObject,pendingFingerprint:string):string|null{
 try{
  const t=verifyHealthRotationProof(raw,cp,local,oldPublic,newPublic,pendingFingerprint);
  if(!t||t.fromGeneration!==1||t.toGeneration!==2)return null;
  const p=raw as Proof;
  // Rebuild property order from verified transition, not incoming JSON order.
  const canonical={transition:t,oldSignature:p.oldSignature,newSignature:p.newSignature};
  return createHash("sha256").update("CPI-HEALTH-ROTATION-JOURNAL-V1\n"+JSON.stringify(canonical),"utf8").digest("hex");
 }catch{return null;}
}
