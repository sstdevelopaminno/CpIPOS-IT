import {generateKeyPairSync} from "node:crypto";
import {describe,it,expect,vi} from "vitest";
import {publishTrustedReachability} from "../../src/lib/trusted-health-publisher";
import {verifyReachabilityEnvelope} from "../../src/lib/trusted-reachability-envelope";
const now=Date.parse("2026-12-13T17:35:00Z");
const {privateKey,publicKey}=generateKeyPairSync("ed25519");
function fixture(){
 const source={enabled:true,ready:true,error_code:null,data:{checked_at:new Date(now-1000).toISOString(),private:"fixture-secret"}};
 const loadAuthenticatedOverview=vi.fn().mockResolvedValue({databases:{business:source,operational:source}});
 const store={allocateSequence:vi.fn().mockResolvedValue(7),persistVerifiedEnvelope:vi.fn().mockResolvedValue(true)};
 return {enabled:true,loadAuthenticatedOverview,store,privateKey,pinnedPublicKey:publicKey,now:()=>now};
}
describe("trusted publisher orchestration (mocked store, real Ed25519)",()=>{
 it("projects, signs, verifies then persists the minimal envelope",async()=>{
  const d=fixture();expect(await publishTrustedReachability(d)).toEqual({status:"persisted",sequence:7});
  const [seq,envelope]=d.store.persistVerifiedEnvelope.mock.calls[0];
  expect(seq).toBe(7);expect(verifyReachabilityEnvelope(envelope,publicKey,6,now)?.evidence.state).toBe("reachable");
  expect(JSON.stringify(envelope)).not.toContain("fixture-secret");
 });
 it("does nothing when disabled",async()=>{
  const d=fixture();expect(await publishTrustedReachability({...d,enabled:false})).toEqual({status:"disabled"});
  expect(d.loadAuthenticatedOverview).not.toHaveBeenCalled();expect(d.store.allocateSequence).not.toHaveBeenCalled();
 });
 it("does not persist with wrong pinned key or invalid sequence",async()=>{
  const d=fixture();expect(await publishTrustedReachability({...d,pinnedPublicKey:generateKeyPairSync("ed25519").publicKey})).toEqual({status:"not_confirmed"});
  d.store.allocateSequence.mockResolvedValue(0);expect(await publishTrustedReachability(d)).toEqual({status:"not_confirmed"});
  expect(d.store.persistVerifiedEnvelope).not.toHaveBeenCalled();
 });
 it("does not claim publication on rejection or ambiguous commit",async()=>{
  const d=fixture();d.store.persistVerifiedEnvelope.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error("fixture"));
  expect(await publishTrustedReachability(d)).toEqual({status:"not_confirmed"});
  expect(await publishTrustedReachability(d)).toEqual({status:"not_confirmed"});
  expect(d.store.persistVerifiedEnvelope).toHaveBeenCalledTimes(2);
 });
 it("never persists when authenticated source fails",async()=>{
  const d=fixture();d.loadAuthenticatedOverview.mockRejectedValue(new Error("fixture"));
  expect(await publishTrustedReachability(d)).toEqual({status:"not_confirmed"});
  expect(d.store.allocateSequence).not.toHaveBeenCalled();
 });
 it("signs unknown instead of refreshing stale observations",async()=>{
  const d=fixture();d.now=()=>now+181000;
  expect(await publishTrustedReachability(d)).toEqual({status:"persisted",sequence:7});
  const envelope=d.store.persistVerifiedEnvelope.mock.calls[0][1];
  expect(verifyReachabilityEnvelope(envelope,publicKey,0,d.now())?.evidence).toMatchObject({state:"unknown",observedAt:null});
 });
});
