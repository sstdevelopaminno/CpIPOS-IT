import {generateKeyPairSync} from "node:crypto";
import {describe,it,expect,vi} from "vitest";
import {publishDualStoreHealth} from "../../src/lib/trusted-health-dual-store";
import {healthKeyFingerprint,reserveHealthCheckpoint,type Checkpoint} from "../../src/lib/trusted-health-restore-fence";
import type {signReachabilityEvidence} from "../../src/lib/trusted-reachability-envelope";
function fixture(){
 const {privateKey,publicKey}=generateKeyPairSync("ed25519");
 let cp:Checkpoint={enabled:true,generation:1,keyFingerprint:healthKeyFingerprint(publicKey),reservedThrough:0,committedThrough:0,envelopeDigest:null};
 let local={allocated:0,accepted:0,latestEnvelope:null as unknown};
 let fence:string|null=null;
 let serial=0;
 const authority={
  beginAttempt:vi.fn(async(expected:Checkpoint)=>{if(fence||!reserveHealthCheckpoint(cp,expected))return null;fence=String(++serial);return fence;}),
  acknowledgeAttempt:vi.fn(async(attempt:string,expected:Checkpoint)=>{if(fence!==attempt||cp.committedThrough!==expected.committedThrough||cp.envelopeDigest!==expected.envelopeDigest||cp.reservedThrough!==cp.committedThrough)return false;fence=null;return true;}),
  read:vi.fn(async()=>({...cp})),
  reserve:vi.fn(async(expected:Checkpoint,attempt:string)=>{if(fence!==attempt)return null;const next=reserveHealthCheckpoint(cp,expected);if(!next)return null;cp=next;return cp.reservedThrough;}),
  finalize:vi.fn(async(expected:Checkpoint,digest:string,attempt:string)=>{if(fence!==attempt||cp.generation!==expected.generation||cp.reservedThrough!==expected.reservedThrough||cp.committedThrough!==expected.committedThrough)return false;cp={...cp,committedThrough:cp.reservedThrough,envelopeDigest:digest};return true;})
 };
 const store={
  readCommitted:vi.fn(async()=>({...local})),
  allocateSequence:vi.fn(async()=>++local.allocated),
  persistVerifiedEnvelope:vi.fn(async(seq:number,envelope:ReturnType<typeof signReachabilityEvidence>)=>{local={...local,accepted:seq,latestEnvelope:envelope};return true;})
 };
 const source=vi.fn(async()=>({}));
 return {enabled:true,privateKey,pinnedPublicKey:publicKey,authority,local:store,loadAuthenticatedOverview:source};
}
describe("dual-store orchestration candidate with mocked durable capabilities",()=>{
 it("commits both stores with verified read-back",async()=>{const d=fixture();expect(await publishDualStoreHealth(d)).toEqual({status:"checkpoint_committed",sequence:1,generation:1});expect(await publishDualStoreHealth(d)).toEqual({status:"checkpoint_committed",sequence:2,generation:1});});
 it("blocks without work when disabled",async()=>{const d=fixture();expect(await publishDualStoreHealth({...d,enabled:false})).toEqual({status:"disabled"});expect(d.authority.read).not.toHaveBeenCalled();});
 it("blocks on external outage",async()=>{const d=fixture();d.authority.read.mockRejectedValueOnce(Error("fixture"));expect(await publishDualStoreHealth(d)).toEqual({status:"not_confirmed"});expect(d.local.allocateSequence).not.toHaveBeenCalled();});
 it("blocks ambiguous local commit and subsequent reservation",async()=>{const d=fixture();d.local.persistVerifiedEnvelope.mockRejectedValueOnce(Error("fixture"));expect(await publishDualStoreHealth(d)).toEqual({status:"not_confirmed"});expect(d.authority.finalize).not.toHaveBeenCalled();expect(await publishDualStoreHealth(d)).toEqual({status:"not_confirmed"});expect(d.authority.reserve).toHaveBeenCalledTimes(1);});
 it("rejects inconsistent read-back",async()=>{const d=fixture();d.local.readCommitted.mockResolvedValueOnce({allocated:0,accepted:0,latestEnvelope:null}).mockResolvedValueOnce({allocated:1,accepted:1,latestEnvelope:null});expect(await publishDualStoreHealth(d)).toEqual({status:"not_confirmed"});expect(d.authority.finalize).not.toHaveBeenCalled();});
 it("does not report success on ambiguous external finalization",async()=>{const d=fixture();d.authority.finalize.mockRejectedValueOnce(Error("fixture"));expect(await publishDualStoreHealth(d)).toEqual({status:"not_confirmed"});expect(await publishDualStoreHealth(d)).toEqual({status:"not_confirmed"});expect(d.authority.reserve).toHaveBeenCalledTimes(1);});
});

describe("persistent attempt fence contract",()=>{
 it("blocks after a committed finalization loses its acknowledgement",async()=>{
  const d=fixture();const original=d.authority.finalize.getMockImplementation()!;
  d.authority.finalize.mockImplementationOnce(async(...args)=>{await original(...args);throw Error("lost acknowledgement");});
  expect(await publishDualStoreHealth(d)).toEqual({status:"not_confirmed"});
  expect((await d.authority.read()).committedThrough).toBe(1);
  expect(await publishDualStoreHealth({...d})).toEqual({status:"not_confirmed"});
  expect(d.authority.reserve).toHaveBeenCalledTimes(1);
 });
 it("blocks after finalization succeeds but final read-back fails",async()=>{
  const d=fixture();const original=d.authority.finalize.getMockImplementation()!;
  d.authority.finalize.mockImplementationOnce(async(...args)=>{const result=await original(...args);d.authority.read.mockRejectedValueOnce(Error("read failure"));return result;});
  expect(await publishDualStoreHealth(d)).toEqual({status:"not_confirmed"});
  expect(await publishDualStoreHealth({...d})).toEqual({status:"not_confirmed"});
  expect(d.authority.reserve).toHaveBeenCalledTimes(1);
 });
});
