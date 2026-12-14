import {generateKeyPairSync} from "node:crypto";
import {describe,it,expect,vi} from "vitest";
import {initializeRotationJournal,advanceRotationPhase} from "../../src/lib/trusted-health-rotation-coordinator";
import {createHealthRotationProof} from "../../src/lib/trusted-health-rotation-proof";
import {healthKeyFingerprint} from "../../src/lib/trusted-health-restore-fence";
function fixture(){
 const old=generateKeyPairSync("ed25519"),next=generateKeyPairSync("ed25519");
 const external={enabled:false,generation:1,keyFingerprint:healthKeyFingerprint(old.publicKey),reservedThrough:0,committedThrough:0,envelopeDigest:null,pendingKeyFingerprint:healthKeyFingerprint(next.publicKey) as string|null,attemptPending:false};
 const local={allocated:0,accepted:0,latestEnvelope:null,generation:1,writesEnabled:false,activeKeyFingerprint:null as string|null};
 const proof=createHealthRotationProof(external,local,old.publicKey,next.publicKey,old.privateKey,next.privateKey,external.pendingKeyFingerprint!);
 let journal:unknown=null;
 const d={enabled:true,oldPublicKey:old.publicKey,newPublicKey:next.publicKey,readExternal:vi.fn(async()=>({...external})),readLocal:vi.fn(async()=>({...local})),readJournal:vi.fn(async()=>journal),recordJournal:vi.fn(async(j:unknown)=>{journal=j;return true;})};
 return {d,proof,external,local};
}
describe("rotation coordinator phase zero",()=>{
 it("confirms a durable journal and rechecks existing journal without rewriting",async()=>{
  const {d,proof}=fixture();
  const first=await initializeRotationJournal(d,proof);
  expect(first.status).toBe("journal_confirmed");
  expect(await initializeRotationJournal(d,proof)).toEqual(first);
  expect(d.recordJournal).toHaveBeenCalledTimes(1);
 });
 it("does no work when disabled",async()=>{
  const {d,proof}=fixture();
  expect(await initializeRotationJournal({...d,enabled:false},proof)).toEqual({status:"disabled"});
  expect(d.readExternal).not.toHaveBeenCalled();
 });
 it("rejects active local writes, pending attempt and forged proof",async()=>{
  const {d,proof,external,local}=fixture();
  d.readLocal.mockResolvedValueOnce({...local,writesEnabled:true});
  expect(await initializeRotationJournal(d,proof)).toEqual({status:"not_confirmed"});
  d.readExternal.mockResolvedValueOnce({...external,attemptPending:true});
  expect(await initializeRotationJournal(d,proof)).toEqual({status:"not_confirmed"});
  expect(await initializeRotationJournal(d,{...proof,newSignature:"A".repeat(86)})).toEqual({status:"not_confirmed"});
  expect(d.recordJournal).not.toHaveBeenCalled();
 });
 it("rejects altered journal and post-write drift",async()=>{
  const {d,proof,local}=fixture();
  d.readJournal.mockResolvedValueOnce({phase:2});
  expect(await initializeRotationJournal(d,proof)).toEqual({status:"not_confirmed"});
  d.readLocal.mockResolvedValueOnce(local).mockResolvedValueOnce({...local,accepted:1});
  expect(await initializeRotationJournal(d,proof)).toEqual({status:"not_confirmed"});
 });
 it("does not retry an ambiguous write within an invocation",async()=>{
  const {d,proof}=fixture();
  const original=d.recordJournal.getMockImplementation()!;
  d.recordJournal.mockImplementationOnce(async(j)=>{await original(j);throw Error("lost acknowledgement");});
  expect(await initializeRotationJournal(d,proof)).toEqual({status:"not_confirmed"});
  expect(d.recordJournal).toHaveBeenCalledTimes(1);
  expect((await initializeRotationJournal(d,proof)).status).toBe("journal_confirmed");
  expect(d.recordJournal).toHaveBeenCalledTimes(1);
 });
});

async function phaseFixture(){
 const f=fixture();
 expect((await initializeRotationJournal(f.d,f.proof)).status).toBe("journal_confirmed");
 const newKey=healthKeyFingerprint(f.d.newPublicKey);
 const d={...f.d,
  stageExternal:vi.fn(async()=>{Object.assign(f.external,{generation:2,keyFingerprint:newKey,pendingKeyFingerprint:null});return true;}),
  stageLocal:vi.fn(async()=>{Object.assign(f.local,{generation:2,activeKeyFingerprint:newKey});return true;}),
  enableLocal:vi.fn(async()=>{f.local.writesEnabled=true;return true;}),
  enableExternal:vi.fn(async()=>{f.external.enabled=true;return true;}),
  advanceJournal:vi.fn(async(j:Parameters<Parameters<typeof advanceRotationPhase>[0]["advanceJournal"]>[0])=>{await f.d.recordJournal({...j,phase:j.phase+1});return true;})
 };
 return {...f,d};
}
describe("rotation coordinator phase progression",()=>{
 it("advances one phase per call and confirms terminal state without another write",async()=>{
  const {d,proof}=await phaseFixture();
  for(const phase of [1,2,3,4])expect(await advanceRotationPhase(d,proof)).toEqual({status:"phase_confirmed",phase});
  expect(await advanceRotationPhase(d,proof)).toEqual({status:"phase_confirmed",phase:4});
  expect(d.advanceJournal).toHaveBeenCalledTimes(4);
  for(const action of [d.stageExternal,d.stageLocal,d.enableLocal,d.enableExternal])expect(action).toHaveBeenCalledTimes(1);
 });
 it("blocks tampered proof and restored local state",async()=>{
  const {d,proof,local}=await phaseFixture();
  expect(await advanceRotationPhase(d,{...proof,newSignature:"A".repeat(86)})).toEqual({status:"not_confirmed"});
  local.accepted=1;
  expect(await advanceRotationPhase(d,proof)).toEqual({status:"not_confirmed"});
  expect(d.stageExternal).not.toHaveBeenCalled();
 });
 it("blocks after each committed side effect loses its acknowledgement",async()=>{
  for(const failed of [0,1,2,3]){
   const {d,proof}=await phaseFixture();
   const actions=[d.stageExternal,d.stageLocal,d.enableLocal,d.enableExternal];
   for(let i=0;i<failed;i++)expect(await advanceRotationPhase(d,proof)).toEqual({status:"phase_confirmed",phase:i+1});
   const action=actions[failed],original=action.getMockImplementation()!;
   action.mockImplementationOnce(async()=>{await original();throw Error("lost acknowledgement");});
   expect(await advanceRotationPhase(d,proof)).toEqual({status:"not_confirmed"});
   expect(await advanceRotationPhase({...d},proof)).toEqual({status:"not_confirmed"});
   expect(action).toHaveBeenCalledTimes(1);
   expect(d.advanceJournal).toHaveBeenCalledTimes(failed);
  }
 });
 it("blocks side effect ahead of journal after CAS rejection",async()=>{
  const {d,proof}=await phaseFixture();
  d.advanceJournal.mockResolvedValueOnce(false);
  expect(await advanceRotationPhase(d,proof)).toEqual({status:"not_confirmed"});
  expect(await advanceRotationPhase(d,proof)).toEqual({status:"not_confirmed"});
  expect(d.stageExternal).toHaveBeenCalledTimes(1);
 });
});
