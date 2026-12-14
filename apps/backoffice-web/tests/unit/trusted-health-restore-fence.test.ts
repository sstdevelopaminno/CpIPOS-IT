import {generateKeyPairSync} from "node:crypto";
import {describe,it,expect} from "vitest";
import {checkHealthRotationRestoreFence,checkHealthRestoreFence,type HistoricalAnchor,healthKeyFingerprint,validateHealthSigningKey,healthEnvelopeDigest,reserveHealthCheckpoint,commitHealthCheckpoint} from "../../src/lib/trusted-health-restore-fence";
import {signReachabilityEvidence,signGenerationEvidence} from "../../src/lib/trusted-reachability-envelope";
const key=generateKeyPairSync("ed25519"),other=generateKeyPairSync("ed25519");
const fp=healthKeyFingerprint(key.publicKey);
const envelope=signReachabilityEvidence({schema:1,service:"database",evidence:"authenticated_metrics_rpc",state:"unknown",observedAt:null},7,key.privateKey);
const cp={keyFingerprint:fp,reservedThrough:8,committedThrough:7,envelopeDigest:healthEnvelopeDigest(envelope,key.publicKey),generation:1,enabled:true};
const local={allocated:8,accepted:7,latestEnvelope:envelope};
describe("restore preflight and key custody contract",()=>{
 it("matches independent checkpoint and pinned key",()=>{
  expect(checkHealthRestoreFence(cp,local,key.publicKey)).toBe(true);
  expect(validateHealthSigningKey(key.privateKey,key.publicKey,fp)).toBe(true);
 });
 it("rejects restored or ahead local allocation",()=>{
  expect(checkHealthRestoreFence(cp,{...local,allocated:7},key.publicKey)).toBe(false);
  expect(checkHealthRestoreFence(cp,{...local,allocated:9},key.publicKey)).toBe(false);
 });
 it("rejects missing or tampered evidence",()=>{
  expect(checkHealthRestoreFence(cp,{...local,latestEnvelope:null},key.publicKey)).toBe(false);
  expect(checkHealthRestoreFence(cp,{...local,accepted:6},key.publicKey)).toBe(false);
 });
 it("rejects disabled authority, missing generation and unapproved rotation",()=>{
  expect(checkHealthRestoreFence({...cp,enabled:false},local,key.publicKey)).toBe(false);
  expect(checkHealthRestoreFence({...cp,generation:0},local,key.publicKey)).toBe(false);
  expect(checkHealthRestoreFence(cp,local,other.publicKey)).toBe(false);
  expect(validateHealthSigningKey(other.privateKey,key.publicKey,fp)).toBe(false);
  expect(validateHealthSigningKey(other.privateKey,other.publicKey,fp)).toBe(false);
 });
});

describe("checkpoint compare-and-swap candidate",()=>{
 it("rejects accepted rollback even when allocation matches",()=>{
  const old=signReachabilityEvidence({schema:1,service:"database",evidence:"authenticated_metrics_rpc",state:"unknown",observedAt:null},6,key.privateKey);
  expect(checkHealthRestoreFence(cp,{allocated:8,accepted:6,latestEnvelope:old},key.publicKey)).toBe(false);
  expect(checkHealthRestoreFence({...cp,envelopeDigest:"a".repeat(64)},local,key.publicKey)).toBe(false);
 });
 it("reserves exactly one sequence and rejects stale CAS and pending reservations",()=>{
  const initial={...cp,reservedThrough:7};
  const next=reserveHealthCheckpoint(initial,initial)!;
  expect(next.reservedThrough).toBe(8);
  expect(reserveHealthCheckpoint(next,initial)).toBeNull();
  expect(reserveHealthCheckpoint(next,next)).toBeNull();
  expect(reserveHealthCheckpoint(initial,{...initial,generation:2})).toBeNull();
 });
 it("commits only fresh signed reserved sequence under active generation",()=>{
  const nextEnvelope=signReachabilityEvidence({schema:1,service:"database",evidence:"authenticated_metrics_rpc",state:"unknown",observedAt:null},8,key.privateKey);
  expect(commitHealthCheckpoint(cp,2,nextEnvelope,key.publicKey)).toBeNull();
  expect(commitHealthCheckpoint(cp,1,envelope,key.publicKey)).toBeNull();
  expect(commitHealthCheckpoint(cp,1,nextEnvelope,other.publicKey)).toBeNull();
  const committed=commitHealthCheckpoint(cp,1,nextEnvelope,key.publicKey)!;
  expect(committed.committedThrough).toBe(8);
  expect(committed.envelopeDigest).toBe(healthEnvelopeDigest(nextEnvelope,key.publicKey));
  expect(commitHealthCheckpoint(committed,1,nextEnvelope,key.publicKey)).toBeNull();
 });
});

describe("verified empty historical anchor",()=>{
 it("allows first generation two publication and rejects inconsistent empty state",()=>{
  const newFingerprint=healthKeyFingerprint(other.publicKey);
  const anchor:HistoricalAnchor={generation:2,sequence:0,digest:null,oldPublicKey:key.publicKey,newKeyFingerprint:newFingerprint};
  const empty={generation:2,enabled:true,keyFingerprint:newFingerprint,reservedThrough:0,committedThrough:0,envelopeDigest:null};
  const emptyLocal={allocated:0,accepted:0,latestEnvelope:null};
  expect(checkHealthRotationRestoreFence(empty,emptyLocal,other.publicKey,anchor)).toBe(true);
  expect(checkHealthRotationRestoreFence(empty,emptyLocal,other.publicKey,{...anchor,digest:"a".repeat(64)})).toBe(false);
  expect(checkHealthRotationRestoreFence(empty,{...emptyLocal,latestEnvelope:envelope},other.publicKey,anchor)).toBe(false);
  expect(checkHealthRotationRestoreFence(empty,emptyLocal,other.publicKey)).toBe(false);
  const first=signGenerationEvidence({schema:1,service:"database",evidence:"authenticated_metrics_rpc",state:"unknown",observedAt:null},1,2,other.privateKey);
  const reserved=reserveHealthCheckpoint(empty,empty)!;
  const committed=commitHealthCheckpoint(reserved,2,first,other.publicKey)!;
  expect(committed.committedThrough).toBe(1);
  expect(checkHealthRotationRestoreFence(committed,{allocated:1,accepted:1,latestEnvelope:first},other.publicKey,anchor)).toBe(true);
 });
});
