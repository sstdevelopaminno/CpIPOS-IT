import type {KeyObject} from "node:crypto";
import {commitHealthCheckpoint,checkHealthRotationRestoreFence,type HistoricalAnchor,type Checkpoint} from "./trusted-health-restore-fence";
type LocalState={allocated:number;accepted:number;latestEnvelope:unknown};
type Dependencies={
 pinnedPublicKey:KeyObject;
 historicalAnchor?:HistoricalAnchor;
 readCheckpoint():Promise<Checkpoint>;
 readLocalCommitted():Promise<LocalState>;
 finalizeCAS(expected:Checkpoint,digest:string,attempt:string):Promise<boolean>;
 acknowledgeCAS(expected:Checkpoint,attempt:string):Promise<boolean>;
 now?:()=>number;
};
function same(a:Checkpoint,b:Checkpoint){
 return a.enabled===true&&b.enabled===true&&a.generation===b.generation&&a.keyFingerprint===b.keyFingerprint&&a.reservedThrough===b.reservedThrough&&a.committedThrough===b.committedThrough&&a.envelopeDigest===b.envelopeDigest;
}
/** Verifier-side candidate. Read from independent restricted connections;
 * the caller's digest is only a comparison, never the value trusted for CAS. */
export function createIndependentHealthAuthority(d:Dependencies){
 return {
  async finalize(expected:Checkpoint,proposedDigest:string,attempt:string):Promise<boolean>{
   try{
    const cp=await d.readCheckpoint();
    if(!same(cp,expected))return false;
    const local=await d.readLocalCommitted();
    if(local.allocated!==cp.reservedThrough||local.accepted!==cp.reservedThrough)return false;
    const verified=commitHealthCheckpoint(cp,cp.generation,local.latestEnvelope,d.pinnedPublicKey,(d.now??Date.now)());
    if(!verified?.envelopeDigest||verified.envelopeDigest!==proposedDigest)return false;
    return await d.finalizeCAS(cp,verified.envelopeDigest,attempt)===true;
   }catch{return false;}
  },
  async acknowledgeAttempt(attempt:string,expected:Checkpoint):Promise<boolean>{
   try{
    const cp=await d.readCheckpoint();
    if(!same(cp,expected)||cp.committedThrough!==cp.reservedThrough||!checkHealthRotationRestoreFence(cp,await d.readLocalCommitted(),d.pinnedPublicKey,d.historicalAnchor))return false;
    return await d.acknowledgeCAS(cp,attempt)===true;
   }catch{return false;}
  }
 };
}
