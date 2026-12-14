import type {KeyObject} from "node:crypto";
import {verifiedRotationJournalDigest} from "./trusted-health-rotation-proof";
import type {Checkpoint} from "./trusted-health-restore-fence";

type LocalRotationState={allocated:number;accepted:number;latestEnvelope:unknown;generation:number;writesEnabled:boolean;activeKeyFingerprint:string|null};
type ExternalRotationState=Checkpoint & {pendingKeyFingerprint:string|null;attemptPending:boolean};
type Journal={from_generation:1;to_generation:2;old_key:string;new_key:string;anchor_sequence:number;anchor_digest:string|null;proof_digest:string;phase:number};
type Dependencies={
 enabled:boolean;
 oldPublicKey:KeyObject;
 newPublicKey:KeyObject;
 readExternal():Promise<ExternalRotationState>;
 readLocal():Promise<LocalRotationState>;
 readJournal():Promise<unknown>;
 recordJournal(journal:Journal):Promise<boolean>;
};
type Result={status:"disabled"|"not_confirmed"}|{status:"journal_confirmed";proofDigest:string};
/** Initial rotation coordinator candidate: independently read both frozen stores,
 * validate dual-key proof and confirm durable phase zero. Never stages, enables,
 * retries ambiguous writes or accepts caller-supplied checkpoint state.
 * Runtime adapters must provide independently authenticated committed reads.
 */
export async function initializeRotationJournal(d:Dependencies,proof:unknown):Promise<Result>{
 if(d.enabled!==true)return {status:"disabled"};
 try{
  const external=await d.readExternal(),local=await d.readLocal();
  if(external.generation!==1||external.enabled!==false||external.attemptPending!==false||
     local.generation!==1||local.writesEnabled!==false||typeof external.pendingKeyFingerprint!=="string")return {status:"not_confirmed"};
  const digest=verifiedRotationJournalDigest(proof,external,local,d.oldPublicKey,d.newPublicKey,external.pendingKeyFingerprint);
  if(!digest)return {status:"not_confirmed"};
  const expected:Journal={from_generation:1,to_generation:2,old_key:external.keyFingerprint,new_key:external.pendingKeyFingerprint,anchor_sequence:external.committedThrough,anchor_digest:external.envelopeDigest,proof_digest:digest,phase:0};
  const matches=(raw:unknown)=>raw!==null&&typeof raw==="object"&&!Array.isArray(raw)&&Object.keys(raw).length===Object.keys(expected).length&&Object.entries(expected).every(([k,v])=>(raw as Record<string,unknown>)[k]===v);
  const prior=await d.readJournal();
  if(prior!==null&&!matches(prior))return {status:"not_confirmed"};
  if(prior===null&&await d.recordJournal(expected)!==true)return {status:"not_confirmed"};
  if(!matches(await d.readJournal()))return {status:"not_confirmed"};
  const after=await d.readExternal(),localAfter=await d.readLocal();
  if(after.enabled!==false||after.attemptPending!==false||after.generation!==1||
     after.pendingKeyFingerprint!==expected.new_key||localAfter.generation!==1||localAfter.writesEnabled!==false||
     verifiedRotationJournalDigest(proof,after,localAfter,d.oldPublicKey,d.newPublicKey,expected.new_key)!==digest)return {status:"not_confirmed"};
  return {status:"journal_confirmed",proofDigest:digest};
 }catch{return {status:"not_confirmed"};}
}

type PhaseDependencies=Dependencies & {
 // Must be backed by independent durable CAS capabilities. No public caller.
 stageExternal(journal:Journal):Promise<boolean>;
 stageLocal(journal:Journal):Promise<boolean>;
 enableLocal(journal:Journal):Promise<boolean>;
 enableExternal(journal:Journal):Promise<boolean>;
 advanceJournal(journal:Journal):Promise<boolean>;
};
type PhaseResult={status:"disabled"|"not_confirmed"}|{status:"phase_confirmed";phase:number};
function journalMatches(raw:unknown,j:Journal):boolean{
 return raw!==null&&typeof raw==="object"&&!Array.isArray(raw)&&Object.keys(raw).length===Object.keys(j).length&&Object.entries(j).every(([k,v])=>(raw as Record<string,unknown>)[k]===v);
}
/** One phase per invocation. A state mismatch, including a side effect ahead of
 * the journal, requires explicit reconciliation. No automatic replay of writes.
 * This is an orchestration candidate, not a deployed or authenticated adapter.
 */
export async function advanceRotationPhase(d:PhaseDependencies,proof:unknown):Promise<PhaseResult>{
 if(d.enabled!==true)return {status:"disabled"};
 try{
  const raw=await d.readJournal();
  if(!raw||typeof raw!=="object")return {status:"not_confirmed"};
  const j=raw as Journal;
  if(j.from_generation!==1||j.to_generation!==2||!Number.isInteger(j.phase)||j.phase<0||j.phase>4)return {status:"not_confirmed"};
  const canonical:Journal={from_generation:1,to_generation:2,old_key:j.old_key,new_key:j.new_key,anchor_sequence:j.anchor_sequence,anchor_digest:j.anchor_digest,proof_digest:j.proof_digest,phase:j.phase};
  if(!journalMatches(raw,canonical))return {status:"not_confirmed"};
  async function matchesPhase(phase:number){
   const e=await d.readExternal(),l=await d.readLocal();
   if(e.attemptPending!==false||e.generation!==(phase===0?1:2)||e.enabled!==(phase===4)||
      e.keyFingerprint!==(phase===0?j.old_key:j.new_key)||e.pendingKeyFingerprint!==(phase===0?j.new_key:null)||
      e.reservedThrough!==j.anchor_sequence||e.committedThrough!==j.anchor_sequence||e.envelopeDigest!==j.anchor_digest||
      l.generation!==(phase<2?1:2)||l.writesEnabled!==(phase>=3)||l.activeKeyFingerprint!==(phase<2?null:j.new_key))return false;
   // Reconstruct only the historical frozen anchor after checking actual state.
   const anchor:Checkpoint={enabled:false,generation:1,keyFingerprint:j.old_key,reservedThrough:e.reservedThrough,committedThrough:e.committedThrough,envelopeDigest:e.envelopeDigest};
   return verifiedRotationJournalDigest(proof,anchor,l,d.oldPublicKey,d.newPublicKey,j.new_key)===j.proof_digest;
  }
  if(!await matchesPhase(j.phase)||!journalMatches(await d.readJournal(),canonical))return {status:"not_confirmed"};
  if(j.phase===4)return {status:"phase_confirmed",phase:4};
  const action=[d.stageExternal,d.stageLocal,d.enableLocal,d.enableExternal][j.phase];
  if(await action.call(d,{...canonical})!==true)return {status:"not_confirmed"};
  if(!await matchesPhase(j.phase+1)||!journalMatches(await d.readJournal(),canonical))return {status:"not_confirmed"};
  if(await d.advanceJournal({...canonical})!==true)return {status:"not_confirmed"};
  if(!journalMatches(await d.readJournal(),{...canonical,phase:j.phase+1})||!await matchesPhase(j.phase+1))return {status:"not_confirmed"};
  return {status:"phase_confirmed",phase:j.phase+1};
 }catch{return {status:"not_confirmed"};}
}
