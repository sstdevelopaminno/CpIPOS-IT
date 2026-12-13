import test from "node:test";
import assert from "node:assert/strict";
import {publishPending,REPO} from "./preview-status-publisher.mjs";
import {CONTEXT} from "./preview-merge-gate.mjs";
const sha="a".repeat(40),base="b".repeat(40);
function fixture(){
 const env={GITHUB_REPOSITORY:REPO,GITHUB_REF:"refs/heads/main",GITHUB_EVENT_NAME:"workflow_dispatch",CPI_PR_NUMBER:"42",CPI_CANDIDATE_SHA:sha,GH_TOKEN:"fixture-only"};
 const pr={number:42,state:"open",draft:false,head:{sha,ref:"test/it-protected-preview-fixture",repo:{full_name:REPO}},base:{sha:base,ref:"main",repo:{full_name:REPO}}};
 const calls=[];let reads=0;
 const f={env,pr,calls,change:false,fail:false};
 f.request=async(url,options)=>{
  calls.push({url,method:options.method,body:options.body});
  assert.equal(options.redirect,"error");
  if(url.endsWith("/pulls/42")){reads++;return Response.json(f.change&&reads>1?{...pr,head:{...pr.head,sha:"c".repeat(40)}}:pr);}
  if(url.endsWith("/git/ref/heads/main"))return Response.json({object:{sha:base}});
  if(url.endsWith("/statuses/"+sha)){if(f.fail)return new Response("",{status:403});return Response.json({state:"pending",context:CONTEXT});}
  throw Error("Unexpected endpoint");
 };
 return f;
}
test("publishes only pending for verified exact head",async()=>{const f=fixture();assert.equal((await publishPending(f)).state,"pending");const posts=f.calls.filter(x=>x.method==="POST");assert.equal(posts.length,1);assert.equal(JSON.parse(posts[0].body).state,"pending");});
for(const [name,modify] of [
 ["untrusted ref",f=>f.env.GITHUB_REF="refs/heads/other"],
 ["untrusted event",f=>f.env.GITHUB_EVENT_NAME="pull_request"],
 ["wrong repository",f=>f.env.GITHUB_REPOSITORY="other/repo"],
 ["invalid SHA",f=>f.env.CPI_CANDIDATE_SHA="invalid"],
 ["missing token",f=>delete f.env.GH_TOKEN],
 ["draft PR",f=>f.pr.draft=true],
 ["closed PR",f=>f.pr.state="closed"],
 ["foreign head",f=>f.pr.head.repo.full_name="other/repo"],
 ["ordinary branch",f=>f.pr.head.ref="fix/ordinary"],
 ["stale base",f=>f.pr.base.sha="c".repeat(40)],
 ["head changes during verification",f=>f.change=true]
])test("rejects "+name,async()=>{const f=fixture();modify(f);await assert.rejects(publishPending(f));assert.equal(f.calls.filter(x=>x.method==="POST").length,0);});
test("rejects denied status publication",async()=>{const f=fixture();f.fail=true;await assert.rejects(publishPending(f),/HTTP 403/);});
