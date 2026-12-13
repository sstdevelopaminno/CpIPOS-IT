import test from "node:test";
import assert from "node:assert/strict";
import {authorizePublication} from "./preview-trusted-writer.mjs";
function fixture(){const acceptance={prNumber:1,headSha:"a".repeat(40),baseSha:"b".repeat(40),deploymentId:"dpl_fixture",previewRunId:42,previewRunAttempt:1,uatPassed:10};return {acceptance,policy:{appId:123,installationId:456},identity:{appId:123,installationId:456,source:"verified-installation"},live:{...acceptance,governanceVerified:true,isolationVerified:true,independentUatVerified:true,deploymentReady:true}}}
test("complete simulated acceptance remains pending",()=>assert.equal(authorizePublication(fixture()).state,"pending"));
test("unprovisioned writer fails",()=>{const f=fixture();delete f.policy;assert.throws(()=>authorizePublication(f),/not provisioned/)});
test("wrong app or installation or identity source fails",()=>{for(const patch of [{appId:124},{installationId:457},{source:"dispatch-input"}]){const f=fixture();Object.assign(f.identity,patch);assert.throws(()=>authorizePublication(f),/identity mismatch/)}});
test("stale evidence fails",()=>{for(const patch of [{headSha:"c".repeat(40)},{baseSha:"c".repeat(40)},{deploymentId:"dpl_other"},{prNumber:2},{previewRunAttempt:2}]){const f=fixture();Object.assign(f.live,patch);assert.throws(()=>authorizePublication(f),/not verified/)}});
test("incomplete live checks fail closed",()=>{for(const k of ["governanceVerified","isolationVerified","independentUatVerified","deploymentReady"]){const f=fixture();f.live[k]=false;assert.throws(()=>authorizePublication(f),/not verified/)}});
test("missing UAT or run binding fails",()=>{for(const patch of [{uatPassed:9},{previewRunId:0},{previewRunAttempt:0}]){const f=fixture();Object.assign(f.acceptance,patch);assert.throws(()=>authorizePublication(f),/binding missing/)}});
