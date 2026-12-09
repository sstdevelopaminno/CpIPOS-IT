import { test } from "node:test";
import assert from "node:assert/strict";
import { EXPECTED as e, validateTarget, verify } from "./verify-it-vercel-target.mjs";
const project={id:e.projectId,name:e.name,accountId:e.teamId,rootDirectory:e.root,link:{type:"github",repoId:Number(e.repoId),repo:e.repo,org:e.org,productionBranch:e.branch}};
const domain={name:e.domain,projectId:e.projectId,verified:true,gitBranch:null};
test("accepts only the original target",()=>assert.equal(validateTarget(project,domain).verified,true));
test("rejects another project, owner, repository, root, branch and domain",()=>{
  for(const p of [{...project,id:"wrong"},{...project,name:"it-cuttingpointinnovation"},{...project,accountId:"wrong"},{...project,rootDirectory:"wrong"},{...project,link:{...project.link,repoId:123}},{...project,link:{...project.link,productionBranch:"other"}}]) assert.throws(()=>validateTarget(p,domain));
  for(const d of [{...domain,projectId:"wrong"},{...domain,verified:false},{...domain,redirect:"https://other.invalid"},{...domain,gitBranch:"preview"},{...domain,customEnvironmentId:"custom"}]) assert.throws(()=>validateTarget(project,d));
});
test("stops on 404 without a second lookup or exposing credentials",async()=>{
  let calls=0;
  await assert.rejects(verify("fixture-token",async()=>{calls++;return {ok:false,status:404};}),/^Error: Project lookup HTTP 404$/);
  assert.equal(calls,1);
});
test("uses only the intended HTTPS endpoints and read-only requests",async()=>{
  const calls=[];
  const result=await verify("fixture-token",async(url,options)=>{calls.push(url);assert.equal(options.method,undefined);assert.equal(options.redirect,"error");assert.equal(options.headers.Authorization,"Bearer fixture-token");return {ok:true,json:async()=>calls.length===1?project:domain};});
  assert.equal(result.projectId,e.projectId);
  assert.deepEqual(calls,["https://api.vercel.com/v9/projects/"+e.projectId+"?teamId="+e.teamId,"https://api.vercel.com/v9/projects/"+e.projectId+"/domains/"+e.domain+"?teamId="+e.teamId]);
  assert(!JSON.stringify(result).includes("fixture-token"));
});
test("rejects a missing credential before any network access",async()=>await assert.rejects(verify("",async()=>{throw new Error("unexpected fetch");}),/Missing VERCEL_TOKEN/));
