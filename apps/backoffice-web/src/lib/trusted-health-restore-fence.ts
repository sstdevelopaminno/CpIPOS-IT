import {createHash,createPublicKey,type KeyObject} from "node:crypto";
import {verifyReachabilityEnvelope,verifyGenerationEnvelope} from "./trusted-reachability-envelope";

export function healthKeyFingerprint(key:KeyObject):string{
 if(key.type!=="public"||key.asymmetricKeyType!=="ed25519")throw Error("invalid_public_key");
 return createHash("sha256").update(key.export({type:"spki",format:"der"})).digest("hex");
}
export type Checkpoint={keyFingerprint:string;reservedThrough:number;committedThrough:number;envelopeDigest:string|null;generation:number;enabled:boolean};
type LocalState={allocated:number;accepted:number;latestEnvelope:unknown};
function counter(n:unknown):n is number{return typeof n==="number"&&Number.isSafeInteger(n)&&n>=0;}

/** Internal preflight only. Checkpoint MUST come from an independent durable
 * authority, not the restored database. Reserve each sequence there atomically
 * before signing; check generation at reservation and at delivery. This pure
 * function does not implement the authority or authorize publication.
 */
export function checkHealthRestoreFence(checkpoint:Checkpoint,local:LocalState,pinnedPublicKey:KeyObject):boolean{
 try{
  if(checkpoint.enabled!==true||!counter(checkpoint.generation)||checkpoint.generation===0||checkpoint.keyFingerprint!==healthKeyFingerprint(pinnedPublicKey)||!counter(checkpoint.reservedThrough)||!counter(local.allocated)||!counter(local.accepted)||local.accepted>local.allocated)return false;
  // Any mismatch requires explicit recovery; do not auto-reset or catch up.
  if(local.allocated!==checkpoint.reservedThrough||!counter(checkpoint.committedThrough)||local.accepted!==checkpoint.committedThrough)return false;
  if(local.accepted===0)return local.latestEnvelope===null&&checkpoint.envelopeDigest===null;
  // Historical signature check at its own issued time is NOT freshness for delivery.
  const raw=local.latestEnvelope as {payload?:{issuedAt?:number}}|null;
  const issued=raw?.payload?.issuedAt;
  if(!counter(issued)||issued===0||issued>Date.now())return false;
  return verifyCheckpointEnvelope(raw,pinnedPublicKey,local.accepted-1,checkpoint.generation,issued)?.sequence===local.accepted&&healthEnvelopeDigest(raw,pinnedPublicKey,checkpoint.generation)===checkpoint.envelopeDigest;
 }catch{return false;}
}

/** Accept only an independently pinned Ed25519 key pair. No key loading,
 * environment access, export of private material or implicit rotation.
 */
export function validateHealthSigningKey(privateKey:KeyObject,pinnedPublicKey:KeyObject,expectedFingerprint:string):boolean{
 try{
  return privateKey.type==="private"&&privateKey.asymmetricKeyType==="ed25519"&&/^[a-f0-9]{64}$/.test(expectedFingerprint)&&healthKeyFingerprint(pinnedPublicKey)===expectedFingerprint&&healthKeyFingerprint(createPublicKey(privateKey))===expectedFingerprint;
 }catch{return false;}
}

/** Canonical digest independent of JSONB property order. Verify before hashing. */
export function verifyCheckpointEnvelope(raw:unknown,key:KeyObject,last:number,generation:number,now:number){
 return generation===1?verifyReachabilityEnvelope(raw,key,last,now):generation===2?verifyGenerationEnvelope(raw,key,last,generation,now):null;
}
export function healthEnvelopeDigest(raw:unknown,key:KeyObject,generation=1):string|null{
 try{
  const envelope=raw as {payload:{issuedAt:number};signature:string};
  const payload=verifyCheckpointEnvelope(raw,key,0,generation,envelope.payload.issuedAt);
  if(!payload)return null;
  return createHash("sha256").update((generation===1?"CPI-HEALTH-CHECKPOINT-V1\n":"CPI-HEALTH-CHECKPOINT-V2\n")+JSON.stringify({payload,signature:envelope.signature})).digest("hex");
 }catch{return null;}
}

/** Pure compare-and-swap transition candidate, NOT a durable authority.
 * Caller must perform the entire comparison and write atomically in an
 * independent store, with authenticated generation-bound worker identity.
 * A pending reservation blocks further reservations until reconciliation.
 */
export function reserveHealthCheckpoint(current:Checkpoint,expected:Checkpoint):Checkpoint|null{
 if(!current.enabled||!expected.enabled||!counter(current.generation)||current.generation===0||
    !counter(current.reservedThrough)||!counter(current.committedThrough)||
    current.committedThrough!==current.reservedThrough||
    current.reservedThrough===Number.MAX_SAFE_INTEGER||
    !/^[a-f0-9]{64}$/.test(current.keyFingerprint)||
    (current.committedThrough===0?current.envelopeDigest!==null:!current.envelopeDigest||!/^[a-f0-9]{64}$/.test(current.envelopeDigest))||
    current.generation!==expected.generation||current.keyFingerprint!==expected.keyFingerprint||
    current.reservedThrough!==expected.reservedThrough||current.committedThrough!==expected.committedThrough||
    current.envelopeDigest!==expected.envelopeDigest)return null;
 return {...current,reservedThrough:current.reservedThrough+1};
}

/** Finalize only the currently reserved sequence under the same generation.
 * Independent authority must verify local commit evidence and perform CAS.
 * No automatic cancellation or retry of ambiguous writes.
 */
export function commitHealthCheckpoint(current:Checkpoint,generation:number,raw:unknown,key:KeyObject,now=Date.now()):Checkpoint|null{
 try{
  if(current.enabled!==true||!counter(generation)||generation===0||current.generation!==generation||
     !counter(current.reservedThrough)||!counter(current.committedThrough)||
     current.reservedThrough!==current.committedThrough+1||current.keyFingerprint!==healthKeyFingerprint(key))return null;
  const verified=verifyCheckpointEnvelope(raw,key,current.committedThrough,generation,now);
  if(!verified||verified.sequence!==current.reservedThrough)return null;
  const digest=healthEnvelopeDigest(raw,key,generation);
  return digest?{...current,committedThrough:verified.sequence,envelopeDigest:digest}:null;
 }catch{return null;}
}

/** A single independently pinned rotation anchor, not a general old-key fallback.
 * Historical evidence is accepted only at the exact transition sequence/digest.
 * Never use this helper for fresh publication or signature authorization. */
export type HistoricalAnchor={generation:2;sequence:number;digest:string|null;oldPublicKey:KeyObject;newKeyFingerprint:string};
export function checkHealthRotationRestoreFence(cp:Checkpoint,local:LocalState,currentKey:KeyObject,anchor?:HistoricalAnchor):boolean{
 try{
  if(cp.generation===1)return checkHealthRestoreFence(cp,local,currentKey);
  if(cp.generation!==2||!anchor||anchor.generation!==2||!counter(anchor.sequence)||
   (anchor.sequence===0?anchor.digest!==null:typeof anchor.digest!=="string"||!/^[a-f0-9]{64}$/.test(anchor.digest))||cp.keyFingerprint!==anchor.newKeyFingerprint||
   healthKeyFingerprint(currentKey)!==anchor.newKeyFingerprint||healthKeyFingerprint(anchor.oldPublicKey)===anchor.newKeyFingerprint||
   cp.committedThrough<anchor.sequence)return false;
  if(cp.committedThrough>anchor.sequence)return checkHealthRestoreFence(cp,local,currentKey);
  if(cp.envelopeDigest!==anchor.digest||cp.reservedThrough!==anchor.sequence)return false;
  return checkHealthRestoreFence({...cp,generation:1,keyFingerprint:healthKeyFingerprint(anchor.oldPublicKey)},local,anchor.oldPublicKey);
 }catch{return false;}
}
