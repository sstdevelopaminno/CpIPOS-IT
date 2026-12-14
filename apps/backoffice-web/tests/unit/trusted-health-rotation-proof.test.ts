import {generateKeyPairSync} from "node:crypto";
import {describe,it,expect} from "vitest";
import {createHealthRotationProof,verifyHealthRotationProof,verifiedRotationJournalDigest} from "../../src/lib/trusted-health-rotation-proof";
import {healthKeyFingerprint,healthEnvelopeDigest,type Checkpoint} from "../../src/lib/trusted-health-restore-fence";
import {signReachabilityEvidence} from "../../src/lib/trusted-reachability-envelope";
function fixture(){
 const old=generateKeyPairSync("ed25519"),next=generateKeyPairSync("ed25519");
 const envelope=signReachabilityEvidence({schema:1,service:"database",evidence:"authenticated_metrics_rpc",state:"unknown",observedAt:null},7,old.privateKey);
 const cp:Checkpoint={enabled:false,generation:1,keyFingerprint:healthKeyFingerprint(old.publicKey),reservedThrough:7,committedThrough:7,envelopeDigest:healthEnvelopeDigest(envelope,old.publicKey)};
 const local={allocated:7,accepted:7,latestEnvelope:envelope};
 const pending=healthKeyFingerprint(next.publicKey);
 const proof=createHealthRotationProof(cp,local,old.publicKey,next.publicKey,old.privateKey,next.privateKey,pending);
 return {old,next,cp,local,pending,proof};
}
describe("offline dual-key rotation proof",()=>{
 it("verifies both keys and preserves historical sequence and digest",()=>{
  const f=fixture();
  expect(f.proof).not.toBeNull();
  expect(verifyHealthRotationProof(f.proof,f.cp,f.local,f.old.publicKey,f.next.publicKey,f.pending)).toEqual({version:1,fromGeneration:1,toGeneration:2,fromKey:f.cp.keyFingerprint,toKey:f.pending,sequence:7,digest:f.cp.envelopeDigest});
 });
 it("rejects active, pending, restored and substituted checkpoints",()=>{
  const f=fixture();
  for(const cp of [{...f.cp,enabled:true},{...f.cp,reservedThrough:8},{...f.cp,generation:2},{...f.cp,envelopeDigest:"a".repeat(64)}]){
   expect(verifyHealthRotationProof(f.proof,cp,f.local,f.old.publicKey,f.next.publicKey,f.pending)).toBeNull();
  }
  expect(verifyHealthRotationProof(f.proof,f.cp,{...f.local,accepted:6},f.old.publicKey,f.next.publicKey,f.pending)).toBeNull();
 });
 it("rejects wrong pending fingerprint, key substitution and tampered signatures",()=>{
  const f=fixture();
  expect(verifyHealthRotationProof(f.proof,f.cp,f.local,f.old.publicKey,f.next.publicKey,"a".repeat(64))).toBeNull();
  expect(verifyHealthRotationProof(f.proof,f.cp,f.local,f.old.publicKey,f.old.publicKey,f.pending)).toBeNull();
  expect(verifyHealthRotationProof({...f.proof,oldSignature:"A".repeat(86)},f.cp,f.local,f.old.publicKey,f.next.publicKey,f.pending)).toBeNull();
  expect(verifyHealthRotationProof({...f.proof,newSignature:"A".repeat(86)},f.cp,f.local,f.old.publicKey,f.next.publicKey,f.pending)).toBeNull();
 });
});

describe("verified rotation journal digest",()=>{
 it("canonicalizes reordered proof and transition fields",()=>{
  const f=fixture(),p=f.proof!;
  const digest=(raw:unknown)=>verifiedRotationJournalDigest(raw,f.cp,f.local,f.old.publicKey,f.next.publicKey,f.pending);
  const reordered={newSignature:p.newSignature,oldSignature:p.oldSignature,transition:Object.fromEntries(Object.entries(p.transition).reverse())};
  expect(digest(p)).toMatch(/^[a-f0-9]{64}$/);
  expect(digest(reordered)).toBe(digest(p));
  expect(digest({...p,newSignature:"A".repeat(86)})).toBeNull();
  expect(digest({...p,transition:{...p.transition,sequence:8}})).toBeNull();
  expect(digest({...p,extra:true})).toBeNull();
  expect(digest(null)).toBeNull();
 });
 it("rejects inconsistent independently obtained state",()=>{
  const f=fixture();
  expect(verifiedRotationJournalDigest(f.proof,{...f.cp,enabled:true},f.local,f.old.publicKey,f.next.publicKey,f.pending)).toBeNull();
  expect(verifiedRotationJournalDigest(f.proof,f.cp,{...f.local,accepted:6},f.old.publicKey,f.next.publicKey,f.pending)).toBeNull();
  expect(verifiedRotationJournalDigest(f.proof,f.cp,f.local,f.old.publicKey,f.old.publicKey,f.pending)).toBeNull();
 });
});
