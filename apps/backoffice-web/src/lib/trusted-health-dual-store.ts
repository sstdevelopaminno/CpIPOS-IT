import type {KeyObject} from "node:crypto";
import {projectProtectedDatabaseReachability} from "./protected-health-evidence";
import {signReachabilityEvidence,signGenerationEvidence} from "./trusted-reachability-envelope";
import {checkHealthRotationRestoreFence,type HistoricalAnchor,validateHealthSigningKey,reserveHealthCheckpoint,commitHealthCheckpoint,healthEnvelopeDigest,verifyCheckpointEnvelope,type Checkpoint} from "./trusted-health-restore-fence";
type Envelope=ReturnType<typeof signReachabilityEvidence>|ReturnType<typeof signGenerationEvidence>;
type LocalState={allocated:number;accepted:number;latestEnvelope:unknown};
export interface DualStoreDependencies {
 enabled:boolean;
 privateKey:KeyObject;
 pinnedPublicKey:KeyObject;
 historicalAnchor?:HistoricalAnchor;
 loadAuthenticatedOverview():Promise<unknown>;
 authority:{
  read():Promise<Checkpoint>;
  /** Durable exclusive attempt fence, acquired before any write. A lost acknowledgement leaves it closed. */
  beginAttempt(expected:Checkpoint):Promise<string|null>;
  /** Clear only the matching attempt after confirmed final read-back. */
  acknowledgeAttempt(attempt:string,expected:Checkpoint):Promise<boolean>;
  reserve(expected:Checkpoint,attempt:string):Promise<number|null>;
  finalize(expected:Checkpoint,verifiedDigest:string,attempt:string):Promise<boolean>;
 };
 local:{
  readCommitted():Promise<LocalState>;
  allocateSequence():Promise<number>;
  persistVerifiedEnvelope(sequence:number,envelope:Envelope):Promise<boolean>;
 };
 now?:()=>number;
}
type Result={status:"disabled"|"not_confirmed"}|{status:"checkpoint_committed";sequence:number;generation:number};
/** Internal orchestration candidate only. Capabilities must be independently
 * authenticated, with actual durable CAS, generation-bound authorization and
 * committed read-back from the local primary. Never use a caller-supplied digest.
 * Pending or ambiguous writes require manual reconciliation, not retry.
 * Acknowledgement is a distinct release operation after verified commit; if its
 * response is lost, the evidence was already verified and no ambiguous commit
 * remains, but this invocation still returns not_confirmed. The authority must
 * bind reserve/finalize to the exclusive attempt and reject concurrent callers.
 * A successful result is NOT authorization for public delivery.
 */
export async function publishDualStoreHealth(d:DualStoreDependencies):Promise<Result>{
 if(d.enabled!==true)return {status:"disabled"};
 try{
  const clock=d.now??Date.now;
  const cp=await d.authority.read();
  if(!validateHealthSigningKey(d.privateKey,d.pinnedPublicKey,cp.keyFingerprint))return {status:"not_confirmed"};
  if(!checkHealthRotationRestoreFence(cp,await d.local.readCommitted(),d.pinnedPublicKey,d.historicalAnchor))return {status:"not_confirmed"};
  const next=reserveHealthCheckpoint(cp,cp);
  if(!next)return {status:"not_confirmed"};
  const raw=await d.loadAuthenticatedOverview();
  const attempt=await d.authority.beginAttempt(cp);
  if(!attempt)return {status:"not_confirmed"};
  const sequence=await d.authority.reserve(cp,attempt);
  if(sequence!==next.reservedThrough)return {status:"not_confirmed"};
  if(await d.local.allocateSequence()!==sequence)return {status:"not_confirmed"};
  const now=clock();
  const evidence=projectProtectedDatabaseReachability(raw,now);
  const envelope=cp.generation===1?signReachabilityEvidence(evidence,sequence,d.privateKey,now):signGenerationEvidence(evidence,sequence,cp.generation,d.privateKey,now);
  if(!verifyCheckpointEnvelope(envelope,d.pinnedPublicKey,cp.committedThrough,cp.generation,clock()))return {status:"not_confirmed"};
  if(await d.local.persistVerifiedEnvelope(sequence,envelope)!==true)return {status:"not_confirmed"};
  const local=await d.local.readCommitted();
  if(local.allocated!==sequence||local.accepted!==sequence)return {status:"not_confirmed"};
  const committed=commitHealthCheckpoint(next,cp.generation,local.latestEnvelope,d.pinnedPublicKey,clock());
  if(!committed?.envelopeDigest||committed.envelopeDigest!==healthEnvelopeDigest(envelope,d.pinnedPublicKey,cp.generation))return {status:"not_confirmed"};
  if(await d.authority.finalize(next,committed.envelopeDigest,attempt)!==true)return {status:"not_confirmed"};
  const final=await d.authority.read();
  if(final.generation!==cp.generation||final.reservedThrough!==sequence||final.committedThrough!==sequence||final.envelopeDigest!==committed.envelopeDigest||!checkHealthRotationRestoreFence(final,await d.local.readCommitted(),d.pinnedPublicKey,d.historicalAnchor))return {status:"not_confirmed"};
  if(await d.authority.acknowledgeAttempt(attempt,final)!==true)return {status:"not_confirmed"};
  return {status:"checkpoint_committed",sequence,generation:cp.generation};
 }catch{return {status:"not_confirmed"};}
}
