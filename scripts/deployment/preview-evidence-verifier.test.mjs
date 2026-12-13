import test from "node:test";
import assert from "node:assert/strict";
import {verifyProtectedRun} from "./preview-evidence-verifier.mjs";
const sha="a".repeat(40);
function f(){return {expected:{mainSha:sha,workflowId:2,runId:3,repositoryId:4},run:{id:3,workflow_id:2,repository:{id:4},head_repository:{id:4},event:"workflow_dispatch",head_branch:"main",head_sha:sha,status:"completed",conclusion:"success",run_attempt:1},jobs:[{id:5,name:"preview",run_id:3,run_attempt:1,status:"completed",conclusion:"success"}]}}
test("matching trusted run and preview job",()=>assert.equal(verifyProtectedRun(f()).jobId,5));
for(const [name,mutate] of [["wrong workflow",x=>x.run.workflow_id=9],["fork",x=>x.run.head_repository.id=9],["PR event",x=>x.run.event="pull_request"],["wrong ref",x=>x.run.head_branch="candidate"],["stale main",x=>x.run.head_sha="b".repeat(40)],["failed run",x=>x.run.conclusion="failure"],["skipped job",x=>x.jobs[0].conclusion="skipped"],["stale attempt",x=>x.jobs[0].run_attempt=2],["missing job",x=>x.jobs=[]],["duplicate job",x=>x.jobs.push({...x.jobs[0]})]])test("rejects "+name,()=>{const x=f();mutate(x);assert.throws(()=>verifyProtectedRun(x))});
