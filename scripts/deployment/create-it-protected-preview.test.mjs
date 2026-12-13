import {test} from "node:test";
import assert from "node:assert/strict";
import {validateCandidate,validateProtection,validateDeployment,run} from "./create-it-protected-preview.mjs";
import {EXPECTED} from "./verify-it-vercel-target.mjs";
const sha="a".repeat(40), main="b".repeat(40), repo=EXPECTED.org+"/"+EXPECTED.repo;
const pr={number:252,state:"open",draft:false,mergeable:true,head:{sha,ref:"fix/preview",repo:{full_name:repo}},base:{sha:main,ref:"main",repo:{full_name:repo}}};
const runs=["CI IT Admin Web","CPI Security Gate"].map((name,id)=>({name,id,event:"pull_request",head_sha:sha,status:"completed",conclusion:"success",pull_requests:[{number:252}]}));
test("exact head and required checks",()=>{assert.equal(validateCandidate(pr,"252",sha,runs,main),"fix/preview");assert.throws(()=>validateCandidate(pr,"252","c".repeat(40),runs,main));assert.throws(()=>validateCandidate(pr,"252",sha,runs.slice(0,1),main));assert.throws(()=>validateCandidate(pr,"252",sha,[...runs,{...runs[0],id:9,conclusion:"failure"}],main));});
test("reject forks, production branch, closed or stale candidates",()=>{for(const change of [{state:"closed"},{draft:true},{head:{...pr.head,ref:"main"}},{head:{...pr.head,repo:{full_name:"other/repo"}}},{mergeable:false}])assert.throws(()=>validateCandidate({...pr,...change},"252",sha,runs,main));assert.throws(()=>validateCandidate(pr,"252",sha,runs,"c".repeat(40)));});
test("preview authentication fail closed",()=>{validateProtection({ssoProtection:{deploymentType:"all"}});assert.throws(()=>validateProtection({}));assert.throws(()=>validateProtection({ssoProtection:{deploymentType:"production"}}));});
test("reject production deployment, wrong project, sha or URL",()=>{const d={projectId:EXPECTED.projectId,target:null,gitSource:{sha},id:"dpl_fixture",url:"cpipos-fixture.vercel.app",readyState:"READY"};assert.equal(validateDeployment(d,sha).state,"READY");for(const change of [{target:"production"},{projectId:"wrong"},{gitSource:{sha:main}},{url:"example.org"},{alias:[EXPECTED.domain]}])assert.throws(()=>validateDeployment({...d,...change},sha));});
test("reject untrusted execution and missing isolation before any network call",async()=>{await assert.rejects(run({}),/Trusted main/);await assert.rejects(run({GITHUB_REPOSITORY:repo,GITHUB_REF:"refs/heads/main",GITHUB_EVENT_NAME:"workflow_dispatch",CPI_PR_NUMBER:"252",CPI_CANDIDATE_SHA:sha}),/attest/);});

test("remote preview polling requests Git metadata and verifies exact SHA without real network",async()=>{
  const original=globalThis.fetch;
  const calls=[];
  const project={id:EXPECTED.projectId,name:EXPECTED.name,accountId:EXPECTED.teamId,rootDirectory:EXPECTED.root,link:{type:"github",repoId:EXPECTED.repoId,repo:EXPECTED.repo,org:EXPECTED.org,productionBranch:EXPECTED.branch},ssoProtection:{deploymentType:"all"}};
  const domain={name:EXPECTED.domain,projectId:EXPECTED.projectId,verified:true};
  globalThis.fetch=async(input,options)=>{
    const u=new URL(input);calls.push({u,method:options.method,body:options.body});
    let data;
    if(u.hostname==="api.github.com"){
      if(u.pathname.endsWith("/pulls/252"))data=pr;
      else if(u.pathname.endsWith("/git/ref/heads/main"))data={object:{sha:main}};
      else if(u.pathname.endsWith("/actions/runs"))data={total_count:runs.length,workflow_runs:runs};
      else throw Error("Unexpected GitHub path");
    }else if(u.hostname==="api.vercel.com"){
      assert.equal(u.searchParams.get("teamId"),EXPECTED.teamId);
      if(u.pathname.endsWith("/domains/"+EXPECTED.domain))data=domain;
      else if(u.pathname.endsWith("/projects/"+EXPECTED.projectId))data=project;
      else if(u.pathname==="/v13/deployments"&&options.method==="POST"){
        const body=JSON.parse(options.body);
        assert.equal(body.project,EXPECTED.projectId);assert.equal(body.gitSource.sha,sha);
        assert.equal(body.target,undefined);data={id:"dpl_fixture"};
      }else if(u.pathname==="/v13/deployments/dpl_fixture"){
        assert.equal(u.searchParams.get("withGitRepoInfo"),"true");
        data={id:"dpl_fixture",projectId:EXPECTED.projectId,target:null,url:"cpipos-fixture.vercel.app",readyState:"READY",gitSource:{sha},meta:{cpiPreviewPr:"252",cpiExactHead:sha}};
      }else throw Error("Unexpected Vercel path");
    }else throw Error("Unexpected host");
    return new Response(JSON.stringify(data),{status:200,headers:{"content-type":"application/json"}});
  };
  try{
    const evidence=await run({GITHUB_SHA:main,GITHUB_RUN_ID:"42",GITHUB_RUN_ATTEMPT:"1",GITHUB_REPOSITORY:repo,GITHUB_REF:"refs/heads/main",GITHUB_EVENT_NAME:"workflow_dispatch",CPI_PR_NUMBER:"252",CPI_CANDIDATE_SHA:sha,CPI_PREVIEW_ATTESTATION:"ISOLATED_PREVIEW_REVIEWED",CPI_PREVIEW_ISOLATION_VERIFIED:"true",GH_TOKEN:"fixture-only",VERCEL_TOKEN:"fixture-only"});
    assert.deepEqual(evidence,{schema:1,prNumber:252,headSha:sha,baseSha:main,runId:"42",runAttempt:"1",projectId:EXPECTED.projectId,deploymentId:"dpl_fixture",url:"https://cpipos-fixture.vercel.app",state:"READY"});
    assert.equal(calls.filter(c=>c.method==="POST").length,1);
    assert.equal(calls.filter(c=>c.u.pathname==="/v13/deployments/dpl_fixture").length,1);
    const context={GITHUB_SHA:"c".repeat(40),GITHUB_RUN_ID:"42",GITHUB_RUN_ATTEMPT:"1",GITHUB_REPOSITORY:repo,GITHUB_REF:"refs/heads/main",GITHUB_EVENT_NAME:"workflow_dispatch",CPI_PR_NUMBER:"252",CPI_CANDIDATE_SHA:sha,CPI_PREVIEW_ATTESTATION:"ISOLATED_PREVIEW_REVIEWED",CPI_PREVIEW_ISOLATION_VERIFIED:"true",GH_TOKEN:"fixture-only",VERCEL_TOKEN:"fixture-only"};
    await assert.rejects(run(context),/Trusted main changed/);
    await assert.rejects(run({...context,GITHUB_RUN_ID:""}),/Missing trusted run identity/);
    assert.equal(calls.filter(c=>c.method==="POST").length,1);
  }finally{globalThis.fetch=original;}
});
