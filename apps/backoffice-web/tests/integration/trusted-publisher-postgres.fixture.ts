// Explicitly invoked only by isolated CI, not by ordinary Vitest discovery.
import {execFileSync} from "node:child_process";
import {generateKeyPairSync} from "node:crypto";
import assert from "node:assert/strict";
import {publishTrustedReachability,type TrustedEvidenceStore} from "../../src/lib/trusted-health-publisher";
import {verifyReachabilityEnvelope} from "../../src/lib/trusted-reachability-envelope";

async function main(){
 const name=process.argv[2];
 if(!name||!/^cpi-signed-fixture-[0-9]+-[0-9]+$/.test(name))throw Error("invalid isolated fixture container");
 function sql(statement:string,worker=false){
  return execFileSync("docker",["exec","-i",name,"psql","-X","-q","-U","postgres","-At","-v","ON_ERROR_STOP=1"],{input:(worker?"set session authorization cpi_health_worker;\n":"")+statement+";\n",encoding:"utf8",timeout:15000}).trim();
 }
 const {privateKey,publicKey}=generateKeyPairSync("ed25519");
 const store:TrustedEvidenceStore={
  async allocateSequence(){return Number(sql("select cpi_health_private.allocate_sequence()",true));},
  async persistVerifiedEnvelope(sequence,envelope){
   assert.ok(Number.isSafeInteger(sequence)&&sequence>0);
   assert.ok(verifyReachabilityEnvelope(envelope,publicKey,0));
   const literal=Buffer.from(JSON.stringify(envelope),"utf8").toString("hex");
   return sql("select cpi_health_private.persist_verified_envelope("+sequence+",convert_from(decode('"+literal+"','hex'),'UTF8')::jsonb)",true) === "t";
  }
 };
 const source=()=>{const s={enabled:true,ready:true,error_code:null,data:{checked_at:new Date(Date.now()-1000).toISOString(),private:"fixture-private"}};return Promise.resolve({databases:{business:s,operational:s}});};
 const deps={enabled:true,loadAuthenticatedOverview:source,store,privateKey,pinnedPublicKey:publicKey};
 const result=await publishTrustedReachability(deps);
 assert.deepEqual(result,{status:"persisted",sequence:1});
 const raw=JSON.parse(sql("select latest_envelope from cpi_health_private.replay_state"));
 assert.equal(verifyReachabilityEnvelope(raw,publicKey,0)?.evidence.state,"reachable");
 assert.ok(!JSON.stringify(raw).includes("fixture-private"));
 assert.equal(await store.persistVerifiedEnvelope(1,raw),false);
 assert.deepEqual(await publishTrustedReachability({...deps,pinnedPublicKey:generateKeyPairSync("ed25519").publicKey}),{status:"not_confirmed"});
 assert.equal(sql("select accepted from cpi_health_private.replay_state"),"1");
 const stale=()=>{const s={enabled:true,ready:true,error_code:null,data:{checked_at:new Date(Date.now()-181000).toISOString()}};return Promise.resolve({databases:{business:s,operational:s}});};
 assert.deepEqual(await publishTrustedReachability({...deps,loadAuthenticatedOverview:stale}),{status:"persisted",sequence:3});
 const latest=JSON.parse(sql("select latest_envelope from cpi_health_private.replay_state"));
 assert.equal(verifyReachabilityEnvelope(latest,publicKey,1)?.evidence.state,"unknown");
 assert.equal(sql("select accepted from cpi_health_private.replay_state"),"3");
 assert.equal(await store.persistVerifiedEnvelope(1,raw),false);
 console.log("Real Ed25519 / PG17 signed persistence fixture passed");
}
main().catch(error=>{console.error(error);process.exitCode=1;});
