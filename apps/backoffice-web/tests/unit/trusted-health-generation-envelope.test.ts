import {generateKeyPairSync} from "node:crypto";
import {describe,it,expect} from "vitest";
import {signGenerationEvidence,verifyGenerationEnvelope,signReachabilityEvidence,verifyReachabilityEnvelope} from "../../src/lib/trusted-reachability-envelope";
describe("generation-bound envelope v2 candidate",()=>{
 it("binds generation, sequence, signature and protocol domain",()=>{
  const k=generateKeyPairSync("ed25519"),other=generateKeyPairSync("ed25519"),now=Date.now();
  const evidence={schema:1,service:"database",evidence:"authenticated_metrics_rpc",state:"unknown",observedAt:null} as const;
  const e=signGenerationEvidence(evidence,4,2,k.privateKey,now);
  expect(verifyGenerationEnvelope(e,k.publicKey,3,2,now)?.generation).toBe(2);
  expect(verifyGenerationEnvelope(e,k.publicKey,3,3,now)).toBeNull();
  expect(verifyGenerationEnvelope({...e,payload:{...e.payload,generation:3}},k.publicKey,3,3,now)).toBeNull();
  expect(verifyGenerationEnvelope(e,other.publicKey,3,2,now)).toBeNull();
  expect(verifyGenerationEnvelope(e,k.publicKey,4,2,now)).toBeNull();
  expect(verifyGenerationEnvelope(e,k.publicKey,3,2,now+180001)).toBeNull();
  expect(verifyReachabilityEnvelope(e,k.publicKey,3,now)).toBeNull();
  expect(verifyGenerationEnvelope(signReachabilityEvidence(evidence,4,k.privateKey,now),k.publicKey,3,2,now)).toBeNull();
 });
});
