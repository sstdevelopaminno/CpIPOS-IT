import {generateKeyPairSync} from "node:crypto";
import {describe,it,expect} from "vitest";
import {signReachabilityEvidence,verifyReachabilityEnvelope} from "../../src/lib/trusted-reachability-envelope";
const now=Date.parse("2026-12-13T17:05:00Z");
const {privateKey,publicKey}=generateKeyPairSync("ed25519");
const evidence={schema:1,service:"database",evidence:"authenticated_metrics_rpc",state:"reachable",observedAt:new Date(now-1000).toISOString()} as const;
describe("trusted reachability envelope (ephemeral keys)",()=>{
 it("accepts a signed minimal payload",()=>{
  const signed=signReachabilityEvidence(evidence,2,privateKey,now);
  expect(verifyReachabilityEnvelope(signed,publicKey,1,now)?.evidence).toEqual(evidence);
 });
 it("rejects replay against caller-provided high-water mark",()=>{
  const signed=signReachabilityEvidence(evidence,2,privateKey,now);
  expect(verifyReachabilityEnvelope(signed,publicKey,2,now)).toBeNull();
  expect(verifyReachabilityEnvelope(signed,publicKey,3,now)).toBeNull();
 });
 it("rejects tampering, wrong key, wrong audience, extra fields and stale evidence",()=>{
  const signed=signReachabilityEvidence(evidence,2,privateKey,now);
  const other=generateKeyPairSync("ed25519");
  for(const raw of [{...signed,payload:{...signed.payload,sequence:3}},{...signed,payload:{...signed.payload,audience:"other"}},{...signed,payload:{...signed.payload,evidence:{...evidence,secret:"fixture"}}},{...signed,secret:"fixture"}])expect(verifyReachabilityEnvelope(raw,publicKey,0,now)).toBeNull();
  expect(verifyReachabilityEnvelope(signed,other.publicKey,0,now)).toBeNull();
  expect(verifyReachabilityEnvelope(signed,publicKey,0,now+180000)).toBeNull();
  expect(verifyReachabilityEnvelope(signed,publicKey,0,now-1)).toBeNull();
 });
 it("allows explicit unknown but never manufactures a fresh observation",()=>{
  const unknown={...evidence,state:"unknown",observedAt:null} as const;
  const signed=signReachabilityEvidence(unknown,3,privateKey,now);
  expect(verifyReachabilityEnvelope(signed,publicKey,2,now)?.evidence).toEqual(unknown);
  expect(()=>signReachabilityEvidence({...evidence,observedAt:new Date(now-180001).toISOString()},4,privateKey,now)).toThrow();
 });
});
