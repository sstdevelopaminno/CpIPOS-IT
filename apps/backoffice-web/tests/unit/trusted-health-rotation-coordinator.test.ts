import {generateKeyPairSync} from "node:crypto";
import {describe,it,expect,vi} from "vitest";
import {initializeRotationJournal} from "../../src/lib/trusted-health-rotation-coordinator";
import {createHealthRotationProof} from "../../src/lib/trusted-health-rotation-proof";
import {healthKeyFingerprint} from "../../src/lib/trusted-health-restore-fence";
function fixture(){
 const old=generateKeyPairSync("ed25519"),next=generateKeyPairSync("ed25519");
 const external={enabled:false,generation:1,keyFingerprint:healthKeyFingerprint(old.publicKey),reservedThrough:0,committedThrough:0,envelopeDigest:null,pendingKeyFingerprint:healthKeyFingerprint(next.publicKey),attemptPending:false};
 const local={allocated:0,accepted:0,latestEnvelope:null,generation:1,writesEnabled:false,activeKeyFingerprint:null};
 const proof=createHealthRotationProof(external,local,old.publicKey,next.publicKey,old.privateKey,next.privateKey,external.pendingKeyFingerprint);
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
