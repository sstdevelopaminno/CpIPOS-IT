import test from "node:test";
import assert from "node:assert/strict";
import {readApprovalHistory} from "./preview-approval-provenance.mjs";
import {REPO,REPOSITORY_ID} from "./preview-evidence-api.mjs";
const sha="a".repeat(40);
function fixture(){
 const f={env:{GITHUB_REPOSITORY:REPO,GITHUB_REF:"refs/heads/main",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_SHA:sha,GH_TOKEN:"fixture-only"},runId:42,workflowId:12,expectedMainSha:sha,expectedEnvironmentId:21,expectedReviewerId:31};
 f.run={id:42,workflow_id:12,repository:{id:REPOSITORY_ID},head_repository:{id:REPOSITORY_ID},head_branch:"main",head_sha:sha,event:"workflow_dispatch",status:"completed",conclusion:"success",run_attempt:1,actor:{id:32},triggering_actor:{id:32}};
 f.reviews=[{state:"approved",user:{id:31},environments:[{id:21}]}];f.main=sha;
 f.request=async(url,o)=>{assert.equal(o.method,"GET");if(url.endsWith("/approvals"))return Response.json(f.reviews);if(url.endsWith("/actions/runs/42"))return Response.json(f.run);if(url.endsWith("/git/ref/heads/main"))return Response.json({object:{sha:f.main}});throw Error("Unexpected endpoint")};return f;
}
test("independent approval history matches",async()=>assert.equal((await readApprovalHistory(fixture())).reviewerId,31));
for(const [name,change] of [["missing approval",f=>f.reviews=[]],["rejected",f=>f.reviews[0].state="rejected"],["wrong reviewer",f=>f.reviews[0].user.id=99],["self approval",f=>f.run.actor.id=31],["self rerun",f=>f.run.triggering_actor.id=31],["wrong environment",f=>f.reviews[0].environments[0].id=99],["ambiguous history",f=>f.reviews.push(f.reviews[0])],["rerun",f=>f.run.run_attempt=2],["wrong workflow",f=>f.run.workflow_id=99],["stale main",f=>f.main="b".repeat(40)]])test("rejects "+name,async()=>{const f=fixture();change(f);await assert.rejects(readApprovalHistory(f))});
