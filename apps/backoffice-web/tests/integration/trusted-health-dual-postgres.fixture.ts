// Synthetic CI only: two isolated PostgreSQL containers, no production endpoints.
import {execFileSync} from "node:child_process";
import {generateKeyPairSync} from "node:crypto";
import assert from "node:assert/strict";
import {publishDualStoreHealth} from "../../src/lib/trusted-health-dual-store";
import {createIndependentHealthAuthority} from "../../src/lib/trusted-health-independent-authority";
import {healthKeyFingerprint,type Checkpoint} from "../../src/lib/trusted-health-restore-fence";
import {verifyReachabilityEnvelope} from "../../src/lib/trusted-reachability-envelope";
async function main(){
 const localName=process.argv[2],externalName=process.argv[3];
 if(!localName||!externalName||!/^cpi-dual-local-[0-9]+-[0-9]+$/.test(localName)||!/^cpi-dual-external-[0-9]+-[0-9]+$/.test(externalName))throw Error("invalid isolated containers");
 type Role="cpi_health_worker"|"cpi_health_checkpoint_reader"|"cpi_checkpoint_publisher"|"cpi_checkpoint_verifier";
 function sql(name:string,statement:string,role?:Role){
  return execFileSync("docker",["exec","-i",name,"psql","-X","-q","-U","postgres","-At","-v","ON_ERROR_STOP=1"],{input:(role?"set session authorization "+role+";\n":"")+statement+";\n",encoding:"utf8",timeout:15000}).trim();
 }
 const {privateKey,publicKey}=generateKeyPairSync("ed25519");
 const fingerprint=healthKeyFingerprint(publicKey);
 const q=(x:string|null)=>{if(x===null)return "null";if(!/^[a-f0-9-]+$/.test(x))throw Error("invalid fixture literal");return "'"+x+"'";};
 const n=(x:number)=>{assert.ok(Number.isSafeInteger(x)&&x>=0);return String(x);};
 const prefix="cpi_checkpoint_private.";
 sql(externalName,"insert into "+prefix+"state(singleton,generation,key_fingerprint,enabled) values(true,1,"+q(fingerprint)+",true)");
 const read=async(role:"cpi_checkpoint_publisher"|"cpi_checkpoint_verifier"):Promise<Checkpoint>=>JSON.parse(sql(externalName,"select "+prefix+"read_checkpoint()",role));
 const localRead=async(role:"cpi_health_worker"|"cpi_health_checkpoint_reader")=>JSON.parse(sql(localName,"select cpi_health_private.read_committed()",role));
 const args=(cp:Checkpoint)=>[n(cp.generation),q(cp.keyFingerprint),n(cp.committedThrough),q(cp.envelopeDigest)].join(",");
 const verifier=createIndependentHealthAuthority({
  pinnedPublicKey:publicKey,readCheckpoint:()=>read("cpi_checkpoint_verifier"),readLocalCommitted:()=>localRead("cpi_health_checkpoint_reader"),
  async finalizeCAS(cp,digest,attempt){return sql(externalName,"select "+prefix+"finalize("+[n(cp.generation),q(cp.keyFingerprint),n(cp.reservedThrough),q(cp.envelopeDigest),q(digest),q(attempt)].join(",")+")","cpi_checkpoint_verifier")==="t";},
  async acknowledgeCAS(cp,attempt){return sql(externalName,"select "+prefix+"acknowledge("+args(cp)+","+q(attempt)+")","cpi_checkpoint_verifier")==="t";}
 });
 const authority={
  read:()=>read("cpi_checkpoint_publisher"),
  async beginAttempt(cp:Checkpoint){return sql(externalName,"select "+prefix+"begin_attempt("+args(cp)+")","cpi_checkpoint_publisher")||null;},
  async reserve(cp:Checkpoint,attempt:string){const v=sql(externalName,"select "+prefix+"reserve("+args(cp)+","+q(attempt)+")","cpi_checkpoint_publisher");return v?Number(v):null;},
  ...verifier
 };
 const deps:Parameters<typeof publishDualStoreHealth>[0]={
  enabled:true,privateKey,pinnedPublicKey:publicKey,authority,
  async loadAuthenticatedOverview(){const s={enabled:true,ready:true,error_code:null,data:{checked_at:new Date(Date.now()-1000).toISOString(),private:"fixture-private"}};return {databases:{business:s,operational:s}};},
  local:{readCommitted:()=>localRead("cpi_health_worker"),
   async allocateSequence(){return Number(sql(localName,"select cpi_health_private.allocate_sequence()","cpi_health_worker"));},
   async persistVerifiedEnvelope(sequence,envelope){assert.ok(verifyReachabilityEnvelope(envelope,publicKey,0));const literal=Buffer.from(JSON.stringify(envelope),"utf8").toString("hex");return sql(localName,"select cpi_health_private.persist_verified_envelope("+n(sequence)+",convert_from(decode('"+literal+"','hex'),'UTF8')::jsonb)","cpi_health_worker")==="t";}
  }
 };
 for(const sequence of [1,2])assert.deepEqual(await publishDualStoreHealth(deps),{status:"checkpoint_committed",sequence,generation:1});
 const evidence=await localRead("cpi_health_checkpoint_reader");
 assert.equal(verifyReachabilityEnvelope(evidence.latestEnvelope,publicKey,1)?.evidence.state,"reachable");
 assert.ok(!JSON.stringify(evidence).includes("fixture-private"));
 assert.equal(await verifier.finalize(await authority.read(),"a".repeat(64),"00000000-0000-0000-0000-000000000000"),false);
 // Real successful commit with lost response; neither restart nor retry clears fence.
 const ambiguous={...deps,authority:{...authority,async finalize(cp:Checkpoint,digest:string,attempt:string){assert.equal(await verifier.finalize(cp,digest,attempt),true);throw Error("simulated lost response");}}};
 assert.deepEqual(await publishDualStoreHealth(ambiguous),{status:"not_confirmed"});
 assert.equal((await authority.read()).committedThrough,3);
 execFileSync("docker",["restart",externalName],{timeout:30000});
 for(let i=0;i<60;i++){try{execFileSync("docker",["exec",externalName,"pg_isready","-U","postgres"],{stdio:"ignore",timeout:2000});break;}catch{await new Promise(resolve=>setTimeout(resolve,1000));}}
 assert.deepEqual(await publishDualStoreHealth(deps),{status:"not_confirmed"});
 assert.equal((await localRead("cpi_health_checkpoint_reader")).accepted,3);
 assert.equal((await authority.read()).committedThrough,3);
 console.log("Two isolated PG17 stores: signed evidence, restricted authority, and durable ambiguous commit fence passed");
}
main().catch(error=>{console.error(error);process.exitCode=1;});
