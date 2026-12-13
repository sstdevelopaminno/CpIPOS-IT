import test from "node:test";
import assert from "node:assert/strict";
import {evaluate} from "./preview-merge-gate.mjs";
const headSha="a".repeat(40), mainSha="b".repeat(40), expectedProjectId="fixture-project";
function fixture(){return {headSha,mainSha,expectedProjectId,pr:{number:1,state:"open",draft:false,head:{repo:{full_name:"fixture/repo"},ref:"test/it-protected-preview-fixture",sha:headSha},base:{repo:{full_name:"fixture/repo"},ref:"main",sha:mainSha}},deployment:{id:"dpl_fixture",projectId:expectedProjectId,gitSource:{sha:headSha},target:"preview",alias:[],readyState:"READY"},evidence:{prNumber:1,headSha,baseSha:mainSha,deploymentId:"dpl_fixture",isolationVerified:true,independentReviewPassed:true,authenticatedUatPassed:true,authorizedMerge:true}}}
test("complete matching evidence passes",()=>assert.equal(evaluate(fixture()).state,"success"));
test("normal PR is not required to deploy",()=>{const f=fixture();f.pr.head.ref="fix/example";assert.equal(evaluate(f).state,"success")});
test("missing evidence blocks",()=>{const f=fixture();delete f.evidence;assert.equal(evaluate(f).state,"pending")});
test("missing UAT blocks",()=>{const f=fixture();f.evidence.authenticatedUatPassed=false;assert.equal(evaluate(f).state,"pending")});
test("changed SHA fails",()=>{const f=fixture();f.pr.head.sha="c".repeat(40);assert.equal(evaluate(f).state,"failure")});
test("production target fails",()=>{const f=fixture();f.deployment.target="production";assert.equal(evaluate(f).state,"failure")});
test("stale evidence fails",()=>{const f=fixture();f.evidence.baseSha="c".repeat(40);assert.equal(evaluate(f).state,"failure")});
test("wrong project fails",()=>{const f=fixture();f.deployment.projectId="other";assert.equal(evaluate(f).state,"failure")});
test("draft candidate blocks",()=>{const f=fixture();f.pr.draft=true;assert.equal(evaluate(f).state,"pending")});
test("foreign repository fails",()=>{const f=fixture();f.pr.head.repo.full_name="other/repo";assert.equal(evaluate(f).state,"failure")});
test("custom alias fails",()=>{const f=fixture();f.deployment.alias=["production.example.invalid"];assert.equal(evaluate(f).state,"failure")});
