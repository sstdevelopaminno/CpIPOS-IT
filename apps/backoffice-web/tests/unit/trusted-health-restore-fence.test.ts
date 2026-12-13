import {generateKeyPairSync} from "node:crypto";
import {describe,it,expect} from "vitest";
import {checkHealthRestoreFence,healthKeyFingerprint,validateHealthSigningKey} from "../../src/lib/trusted-health-restore-fence";
import {signReachabilityEvidence} from "../../src/lib/trusted-reachability-envelope";
const key=generateKeyPairSync("ed25519"),other=generateKeyPairSync("ed25519");
const fp=healthKeyFingerprint(key.publicKey);
const cp={keyFingerprint:fp,reservedThrough:8,generation:1,enabled:true};
const envelope=signReachabilityEvidence({schema:1,service:"database",evidence:"authenticated_metrics_rpc",state:"unknown",observedAt:null},7,key.privateKey);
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
