import {createHash,createPublicKey,type KeyObject} from "node:crypto";
import {verifyReachabilityEnvelope} from "./trusted-reachability-envelope";

export function healthKeyFingerprint(key:KeyObject):string{
 if(key.type!=="public"||key.asymmetricKeyType!=="ed25519")throw Error("invalid_public_key");
 return createHash("sha256").update(key.export({type:"spki",format:"der"})).digest("hex");
}
type Checkpoint={keyFingerprint:string;reservedThrough:number;generation:number;enabled:boolean};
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
  if(local.allocated!==checkpoint.reservedThrough)return false;
  if(local.accepted===0)return local.latestEnvelope===null;
  // Historical signature check at its own issued time is NOT freshness for delivery.
  const raw=local.latestEnvelope as {payload?:{issuedAt?:number}}|null;
  const issued=raw?.payload?.issuedAt;
  if(!counter(issued)||issued===0||issued>Date.now())return false;
  return verifyReachabilityEnvelope(raw,pinnedPublicKey,local.accepted-1,issued)?.sequence===local.accepted;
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
