import type {KeyObject} from "node:crypto";
import {projectProtectedDatabaseReachability} from "./protected-health-evidence";
import {signReachabilityEvidence,verifyReachabilityEnvelope} from "./trusted-reachability-envelope";

type Envelope=ReturnType<typeof signReachabilityEvidence>;
/** Internal capability only. Implement with the reviewed private SQL store.
 * Allocation must commit before returning; persist must atomically store the
 * envelope AND advance its high-water mark, returning true only on confirmed commit.
 */
export interface TrustedEvidenceStore {
 allocateSequence():Promise<number>;
 persistVerifiedEnvelope(sequence:number,envelope:Envelope):Promise<boolean>;
}
type Dependencies={
 enabled:boolean;
 loadAuthenticatedOverview:()=>Promise<unknown>;
 store:TrustedEvidenceStore;
 privateKey:KeyObject;
 pinnedPublicKey:KeyObject;
 now?:()=>number;
};
type PublishResult={status:"disabled"|"not_confirmed"}|{status:"persisted";sequence:number};

/** Not a route or scheduler. Caller must authorize the internal worker and
 * supply its authenticated source and trusted key custody, never request data.
 * Never emit evidence on ambiguous store outcomes. No automatic retry.
 */
export async function publishTrustedReachability(deps:Dependencies):Promise<PublishResult>{
 if(deps.enabled!==true)return {status:"disabled"};
 try{
  if(deps.privateKey.type!=="private"||deps.privateKey.asymmetricKeyType!=="ed25519"||deps.pinnedPublicKey.type!=="public"||deps.pinnedPublicKey.asymmetricKeyType!=="ed25519")return {status:"not_confirmed"};
  const clock=deps.now??Date.now;
  const raw=await deps.loadAuthenticatedOverview();
  const sequence=await deps.store.allocateSequence();
  if(!Number.isSafeInteger(sequence)||sequence<=0)return {status:"not_confirmed"};
  const now=clock();
  const evidence=projectProtectedDatabaseReachability(raw,now);
  const envelope=signReachabilityEvidence(evidence,sequence,deps.privateKey,now);
  // This check is cryptographic only: the store must enforce durable ordering.
  if(!verifyReachabilityEnvelope(envelope,deps.pinnedPublicKey,0,clock()))return {status:"not_confirmed"};
  const committed=await deps.store.persistVerifiedEnvelope(sequence,envelope);
  return committed===true?{status:"persisted",sequence}:{status:"not_confirmed"};
 }catch{return {status:"not_confirmed"};}
}
