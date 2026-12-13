import test from "node:test";
import assert from "node:assert/strict";
import {readProtectedEvidence,REPO,REPOSITORY_ID,WORKFLOW_ID} from "./preview-evidence-api.mjs";
const sha="a".repeat(40);
function fixture(){
 const env={GITHUB_REPOSITORY:REPO,GITHUB_REF:"refs/heads/main",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_SHA:sha,GH_TOKEN:"fixture-only",CPI_PREVIEW_RUN_ID:"42"};
 const run={id:42,workflow_id:WORKFLOW_ID,repository:{id:REPOSITORY_ID},head_repository:{id:REPOSITORY_ID},event:"workflow_dispatch",head_branch:"main",head_sha:sha,status:"completed",conclusion:"success",run_attempt:1};
 const jobs={total_count:1,jobs:[{id:5,name:"preview",run_id:42,run_attempt:1,status:"completed",conclusion:"success"}]};
 const f={env,run,jobs,calls:[],race:false,denied:false};let reads=0;
 f.request=async(url,opts)=>{
  assert.equal(opts.method,"GET");assert.equal(opts.redirect,"error");f.calls.push(url);
  if(f.denied)return new Response("",{status:403});
  if(url.endsWith("/git/ref/heads/main"))return Response.json({object:{sha}});
  if(url.endsWith("/actions/runs/42"))return Response.json({...run,run_attempt:f.race&&++reads>1?2:run.run_attempt});
  if(url.endsWith("/attempts/1/jobs?per_page=100"))return Response.json(jobs);
  throw Error("Unexpected endpoint");
 };return f;
}
test("verified API evidence is read only",async()=>{const f=fixture();assert.equal((await readProtectedEvidence(f)).jobId,5);assert.equal(f.calls.length,5)});
for(const [name,mutate] of [["untrusted branch",f=>f.env.GITHUB_REF="refs/heads/other"],["invalid run ID",f=>f.env.CPI_PREVIEW_RUN_ID="bad"],["stale main",f=>f.env.GITHUB_SHA="b".repeat(40)],["wrong workflow",f=>f.run.workflow_id=9],["incomplete jobs",f=>f.jobs.total_count=2],["rerun race",f=>f.race=true],["denied API",f=>f.denied=true]])test("rejects "+name,async()=>{const f=fixture();mutate(f);await assert.rejects(readProtectedEvidence(f))});
