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
