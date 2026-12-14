// Synthetic CI only: two isolated PostgreSQL containers, no production endpoints.
import {execFileSync} from "node:child_process";
import {generateKeyPairSync} from "node:crypto";
import assert from "node:assert/strict";
import {initializeRotationJournal,advanceRotationPhase} from "../../src/lib/trusted-health-rotation-coordinator";
import {publishDualStoreHealth} from "../../src/lib/trusted-health-dual-store";
import {createIndependentHealthAuthority} from "../../src/lib/trusted-health-independent-authority";
import {healthKeyFingerprint,type HistoricalAnchor,type Checkpoint} from "../../src/lib/trusted-health-restore-fence";
import {createHealthRotationProof,verifyHealthRotationProof,verifiedRotationJournalDigest} from "../../src/lib/trusted-health-rotation-proof";
import {verifyReachabilityEnvelope,verifyGenerationEnvelope} from "../../src/lib/trusted-reachability-envelope";
async function main(){
 const localName=process.argv[2],externalName=process.argv[3];
 if(!localName||!externalName||!/^cpi-dual-local-[0-9]+-[0-9]+$/.test(localName)||!/^cpi-dual-external-[0-9]+-[0-9]+$/.test(externalName))throw Error("invalid isolated containers");
 type Role="cpi_health_worker"|"cpi_health_checkpoint_reader"|"cpi_checkpoint_publisher"|"cpi_checkpoint_verifier"|"cpi_checkpoint_rotation_admin"|"cpi_health_rotation_admin"|"cpi_health_generation_one"|"cpi_health_generation_two"|"cpi_checkpoint_generation_two";
 function sql(name:string,statement:string,role?:Role){
  return execFileSync("docker",["exec","-i",name,"psql","-X","-q","-U","postgres","-At","-v","ON_ERROR_STOP=1"],{input:(role?"set session authorization "+role+";\n":"")+statement+";\n",encoding:"utf8",timeout:15000}).trim();
 }
 const {privateKey,publicKey}=generateKeyPairSync("ed25519");
 const fingerprint=healthKeyFingerprint(publicKey);
 const q=(x:string|null)=>{if(x===null)return "null";if(!/^[a-f0-9-]+$/.test(x))throw Error("invalid fixture literal");return "'"+x+"'";};
 const n=(x:number)=>{assert.ok(Number.isSafeInteger(x)&&x>=0);return String(x);};
 const prefix="cpi_checkpoint_private.";
 sql(externalName,"insert into "+prefix+"state(singleton,generation,key_fingerprint,enabled) values(true,1,"+q(fingerprint)+",true)");
 const read=async(role:"cpi_checkpoint_publisher"|"cpi_checkpoint_verifier"|"cpi_checkpoint_generation_two"):Promise<Checkpoint>=>JSON.parse(sql(externalName,"select "+prefix+"read_checkpoint()",role));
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
 // Exercise fail-closed rotation preparation on the already committed sequence.
 const nextKeys=generateKeyPairSync("ed25519");
 const nextFingerprint=healthKeyFingerprint(nextKeys.publicKey);
 const before=await authority.read();
 const freezeArgs=args(before)+","+q(nextFingerprint);
 // A pending attempt blocks rotation; use the actual ambiguous commit below.
 const ambiguous={...deps,authority:{...authority,async finalize(cp:Checkpoint,digest:string,attempt:string){assert.equal(await verifier.finalize(cp,digest,attempt),true);throw Error("simulated lost response");}}};
 assert.deepEqual(await publishDualStoreHealth(ambiguous),{status:"not_confirmed"});
 assert.equal((await authority.read()).committedThrough,3);
 execFileSync("docker",["restart",externalName],{timeout:30000});
 for(let i=0;i<60;i++){try{execFileSync("docker",["exec",externalName,"pg_isready","-U","postgres"],{stdio:"ignore",timeout:2000});break;}catch{await new Promise(resolve=>setTimeout(resolve,1000));}}
 assert.deepEqual(await publishDualStoreHealth(deps),{status:"not_confirmed"});
 assert.equal((await localRead("cpi_health_checkpoint_reader")).accepted,3);
 assert.equal((await authority.read()).committedThrough,3);
 // Install follow-on candidates only after the original E2E assertions.
 for(const [name,file] of [[localName,"health-local-generation-fence-candidate"],[externalName,"health-checkpoint-rotation-candidate"]]){
  execFileSync("docker",["exec",name,"psql","-X","-U","postgres","-v","ON_ERROR_STOP=1","-f","/fixture/"+file+".sql"],{timeout:15000});
 }
 assert.equal(sql(externalName,"select "+prefix+"freeze_for_rotation("+args(await authority.read())+","+q(nextFingerprint)+")","cpi_checkpoint_rotation_admin"),"f");
 // Explicit fixture-only reconciliation: prove committed evidence before releasing the known attempt.
 const pending=await authority.read();
 const attempt=sql(externalName,"select attempt from "+prefix+"state");
 assert.equal(await verifier.acknowledgeAttempt(attempt,pending),true);
 // Owner-only fixture activation of generation one; the candidate defaults to disabled.
 sql(localName,"update cpi_health_private.replay_state set writes_enabled=true");
 assert.equal(sql(externalName,"select "+prefix+"freeze_for_rotation("+freezeArgs+")","cpi_checkpoint_rotation_admin"),"f");
 assert.equal(sql(externalName,"select "+prefix+"freeze_for_rotation("+args(pending)+","+q(nextFingerprint)+")","cpi_checkpoint_rotation_admin"),"t");
 assert.equal(sql(localName,"select cpi_health_private.freeze_generation(1,3)","cpi_health_rotation_admin"),"t");
 assert.equal(sql(localName,"select cpi_health_private.allocate_generation(1,3) is null","cpi_health_generation_one"),"t");
 assert.equal(sql(localName,"select cpi_health_private.allocate_generation(2,3) is null","cpi_health_generation_one"),"t");
 assert.equal((await authority.read()).enabled,false);
 assert.equal((await authority.read()).committedThrough,3);
 assert.equal((await authority.read()).keyFingerprint,fingerprint);
 assert.equal((await localRead("cpi_health_checkpoint_reader")).accepted,3);
 assert.equal(sql(externalName,"select pending_key_fingerprint from "+prefix+"state"),nextFingerprint);
 assert.throws(()=>sql(localName,"select cpi_health_private.allocate_sequence()","cpi_health_worker"));
 assert.throws(()=>sql(externalName,"select "+prefix+"freeze_for_rotation("+args(pending)+","+q(nextFingerprint)+")","cpi_checkpoint_publisher"));
 const frozen=await authority.read(),frozenLocal=await localRead("cpi_health_checkpoint_reader");
 const proof=createHealthRotationProof(frozen,frozenLocal,publicKey,nextKeys.publicKey,privateKey,nextKeys.privateKey,nextFingerprint);
 assert.ok(proof);
 assert.ok(verifyHealthRotationProof(proof,frozen,frozenLocal,publicKey,nextKeys.publicKey,nextFingerprint));
 for(const [name,file] of [[localName,"health-local-generation-two-candidate"],[externalName,"health-checkpoint-generation-two-candidate"]]){
  execFileSync("docker",["exec",name,"psql","-X","-U","postgres","-v","ON_ERROR_STOP=1","-f","/fixture/"+file+".sql"],{timeout:15000});
 }
 const stageArgs=[q(fingerprint),q(nextFingerprint),n(frozen.committedThrough),q(frozen.envelopeDigest)].join(",");
 execFileSync("docker",["exec",externalName,"psql","-X","-U","postgres","-v","ON_ERROR_STOP=1","-f","/fixture/health-rotation-journal-candidate.sql"],{timeout:15000});
 const proofDigest=verifiedRotationJournalDigest(proof,await authority.read(),await localRead("cpi_health_checkpoint_reader"),publicKey,nextKeys.publicKey,nextFingerprint);
 assert.ok(proofDigest);
 assert.equal(verifiedRotationJournalDigest({...proof,newSignature:"A".repeat(86)},await authority.read(),await localRead("cpi_health_checkpoint_reader"),publicKey,nextKeys.publicKey,nextFingerprint),null);
 const journalRead=()=>JSON.parse(sql(externalName,"select coalesce("+prefix+"read_rotation_journal(),'null'::jsonb)","cpi_checkpoint_rotation_admin"));
 const advance=(phase:number,digest=proofDigest)=>sql(externalName,"select "+prefix+"advance_rotation_journal("+[n(phase),q(digest),stageArgs].join(",")+")","cpi_checkpoint_rotation_admin");
 const enableArgs=[q(nextFingerprint),n(frozen.committedThrough),q(frozen.envelopeDigest)].join(",");
 // Install restricted rotation read capabilities in isolated databases only.
 for(const [name,file] of [[externalName,"health-rotation-restricted-external-candidate"],[localName,"health-rotation-restricted-local-candidate"]]){
  execFileSync("docker",["exec",name,"psql","-X","-U","postgres","-v","ON_ERROR_STOP=1","-f","/fixture/"+file+".sql"],{timeout:15000});
 }
 assert.equal(journalRead(),null);
 for(const role of ["cpi_checkpoint_publisher","cpi_checkpoint_verifier","cpi_checkpoint_generation_two"] as const)
  assert.throws(()=>sql(externalName,"select "+prefix+"read_rotation_state()",role));
 for(const role of ["cpi_health_worker","cpi_health_checkpoint_reader","cpi_health_generation_one","cpi_health_generation_two"] as const)
  assert.throws(()=>sql(localName,"select cpi_health_private.read_rotation_state()",role));
 assert.throws(()=>sql(externalName,"select * from "+prefix+"state","cpi_checkpoint_rotation_admin"));
 assert.throws(()=>sql(localName,"select * from cpi_health_private.replay_state","cpi_health_rotation_admin"));
 const coordinator:Parameters<typeof advanceRotationPhase>[0]={
  enabled:true,oldPublicKey:publicKey,newPublicKey:nextKeys.publicKey,
  async readExternal(){return JSON.parse(sql(externalName,"select "+prefix+"read_rotation_state()","cpi_checkpoint_rotation_admin"));},
  async readLocal(){return JSON.parse(sql(localName,"select cpi_health_private.read_rotation_state()","cpi_health_rotation_admin"));},
  async readJournal(){return journalRead();},
  async recordJournal(j){return sql(externalName,"select "+prefix+"record_rotation_journal("+[q(j.old_key),q(j.new_key),n(j.anchor_sequence),q(j.anchor_digest),q(j.proof_digest)].join(",")+")","cpi_checkpoint_rotation_admin")==="t";},
  async stageExternal(){return sql(externalName,"select "+prefix+"stage_generation_two("+stageArgs+")","cpi_checkpoint_rotation_admin")==="t";},
  async stageLocal(){return sql(localName,"select cpi_health_private.stage_generation_two("+q(nextFingerprint)+",3)","cpi_health_rotation_admin")==="t";},
  async enableLocal(){return sql(localName,"select cpi_health_private.enable_generation_two("+q(nextFingerprint)+",3)","cpi_health_rotation_admin")==="t";},
  async enableExternal(){return sql(externalName,"select "+prefix+"enable_generation_two("+enableArgs+")","cpi_checkpoint_rotation_admin")==="t";},
  async advanceJournal(j){return advance(j.phase,j.proof_digest)==="t";}
 };
 assert.deepEqual(await initializeRotationJournal(coordinator,proof),{status:"journal_confirmed",proofDigest});
 assert.deepEqual(await initializeRotationJournal(coordinator,proof),{status:"journal_confirmed",proofDigest});
 assert.equal(sql(externalName,"select "+prefix+"record_rotation_journal("+stageArgs+","+q(proofDigest)+")","cpi_checkpoint_rotation_admin"),"f");
 assert.equal(journalRead().phase,0);
 assert.equal(advance(0),"f");
 assert.throws(()=>sql(externalName,"select "+prefix+"read_rotation_journal()","cpi_checkpoint_verifier"));
 // Inject a real committed external stage with a lost acknowledgement.
 // Restart before the next coordinator invocation; no automatic replay is allowed.
 let stageCalls=0;
 const ambiguousStage={...coordinator,async stageExternal(j:Parameters<typeof coordinator.stageExternal>[0]){
  stageCalls++;
  assert.equal(await coordinator.stageExternal(j),true);
  throw Error("fixture lost stage acknowledgement");
 }};
 assert.deepEqual(await advanceRotationPhase(ambiguousStage,proof),{status:"not_confirmed"});
 assert.equal(journalRead().phase,0);
 assert.equal((await coordinator.readExternal()).generation,2);
 assert.equal((await coordinator.readExternal()).enabled,false);
 assert.equal((await coordinator.readLocal()).writesEnabled,false);
 execFileSync("docker",["restart",externalName],{timeout:30000});
 for(let i=0;i<60;i++){try{execFileSync("docker",["exec",externalName,"pg_isready","-U","postgres"],{stdio:"ignore",timeout:2000});break;}catch{await new Promise(resolve=>setTimeout(resolve,1000));}}
 execFileSync("docker",["exec",externalName,"pg_isready","-U","postgres"],{timeout:5000});
 assert.deepEqual(await advanceRotationPhase(ambiguousStage,proof),{status:"not_confirmed"});
 assert.equal(stageCalls,1);
 assert.equal(journalRead().phase,0);
 assert.equal((await coordinator.readExternal()).enabled,false);
 assert.equal((await coordinator.readLocal()).writesEnabled,false);
 // Explicit fixture-only reconciliation, not a production recovery API.
 const staged=await coordinator.readExternal(),stillFrozen=await coordinator.readLocal();
 assert.equal(staged.generation,2);
 assert.equal(staged.keyFingerprint,nextFingerprint);
 assert.equal(staged.pendingKeyFingerprint,null);
 assert.equal(staged.attemptPending,false);
 assert.equal(staged.committedThrough,frozen.committedThrough);
 assert.equal(staged.reservedThrough,frozen.committedThrough);
 assert.equal(staged.envelopeDigest,frozen.envelopeDigest);
 assert.equal(stillFrozen.generation,1);
 assert.equal(stillFrozen.writesEnabled,false);
 assert.equal(verifiedRotationJournalDigest(proof,frozen,stillFrozen,publicKey,nextKeys.publicKey,nextFingerprint),proofDigest);
 assert.equal(advance(0),"t");
 assert.equal(journalRead().phase,1);
 console.log("Committed stage lost acknowledgement: restart and replay fence passed");
 assert.equal((await authority.read()).enabled,false);
 assert.equal(sql(localName,"select cpi_health_private.allocate_generation(2,3) is null","cpi_health_generation_two"),"t");
 assert.equal(advance(0),"f");
 assert.equal(advance(1,"a".repeat(64)),"f");
 // Restart both stores between acknowledged phases.
 for(const name of [externalName,localName]){
  execFileSync("docker",["restart",name],{timeout:30000});
  for(let i=0;i<60;i++){try{execFileSync("docker",["exec",name,"pg_isready","-U","postgres"],{stdio:"ignore",timeout:2000});break;}catch{await new Promise(resolve=>setTimeout(resolve,1000));}}
  execFileSync("docker",["exec",name,"pg_isready","-U","postgres"],{timeout:5000});
 }
 assert.equal(journalRead().phase,1);
 assert.equal(journalRead().proof_digest,proofDigest);
 // Each remaining side effect commits before the simulated response loss.
 // Reconciliation here is fixture-only and must not become an automatic retry.
 for(const [phase,method,container] of [[1,"stageLocal",localName],[2,"enableLocal",localName],[3,"enableExternal",externalName]] as const){
  let calls=0;
  const ambiguousPhase={...coordinator,[method]:async(j:Parameters<typeof coordinator.stageLocal>[0])=>{
   calls++;
   assert.equal(await coordinator[method](j),true);
   throw Error("fixture lost phase acknowledgement");
  }};
  assert.equal(journalRead().phase,phase);
  assert.deepEqual(await advanceRotationPhase(ambiguousPhase,proof),{status:"not_confirmed"});
  assert.equal(journalRead().phase,phase);
  execFileSync("docker",["restart",container],{timeout:30000});
  for(let i=0;i<60;i++){try{execFileSync("docker",["exec",container,"pg_isready","-U","postgres"],{stdio:"ignore",timeout:2000});break;}catch{await new Promise(resolve=>setTimeout(resolve,1000));}}
  execFileSync("docker",["exec",container,"pg_isready","-U","postgres"],{timeout:5000});
  assert.deepEqual(await advanceRotationPhase({...ambiguousPhase},proof),{status:"not_confirmed"});
  assert.equal(calls,1);
  assert.equal(journalRead().phase,phase);
  assert.equal(journalRead().proof_digest,proofDigest);
  const e=await coordinator.readExternal(),l=await coordinator.readLocal();
  assert.equal(e.generation,2);
  assert.equal(e.enabled,phase===3);
  if(phase===3){
   // Raw rotation state is enabled, but publisher-facing authority must
   // remain fenced until the matching journal completion commits.
   assert.equal((await read("cpi_checkpoint_generation_two")).enabled,false);
   assert.equal(sql(externalName,"select "+prefix+"begin_attempt(2,"+q(nextFingerprint)+",3,"+q(frozen.envelopeDigest)+") is null","cpi_checkpoint_generation_two"),"t");
   assert.equal((await coordinator.readExternal()).attemptPending,false);
   assert.equal(journalRead().phase,3);
  }
  assert.equal(e.keyFingerprint,nextFingerprint);
  assert.equal(e.pendingKeyFingerprint,null);
  assert.equal(e.attemptPending,false);
  assert.equal(e.reservedThrough,frozen.committedThrough);
  assert.equal(e.committedThrough,frozen.committedThrough);
  assert.equal(e.envelopeDigest,frozen.envelopeDigest);
  assert.equal(l.generation,2);
  assert.equal(l.activeKeyFingerprint,nextFingerprint);
  assert.equal(l.writesEnabled,phase>=2);
  assert.equal(verifiedRotationJournalDigest(proof,frozen,l,publicKey,nextKeys.publicKey,nextFingerprint),proofDigest);
  if(phase===1)assert.equal(sql(localName,"select cpi_health_private.allocate_generation(2,3) is null","cpi_health_generation_two"),"t");
  assert.equal(advance(phase),"t");
  assert.equal(journalRead().phase,phase+1);
  assert.equal(advance(phase),"f");
  console.log("Committed phase "+(phase+1)+" lost acknowledgement: restart and replay fence passed");
 }

 assert.deepEqual(await advanceRotationPhase(coordinator,proof),{status:"phase_confirmed",phase:4});
 assert.equal((await authority.read()).generation,2);
 assert.equal((await authority.read()).committedThrough,3);
 assert.equal((await authority.read()).envelopeDigest,frozen.envelopeDigest);
 assert.equal((await authority.read()).keyFingerprint,nextFingerprint);
 assert.equal(verifyReachabilityEnvelope((await localRead("cpi_health_checkpoint_reader")).latestEnvelope,publicKey,2)?.sequence,3);
 assert.throws(()=>sql(localName,"select cpi_health_private.allocate_generation(2,3)","cpi_health_generation_one"));
 assert.throws(()=>sql(externalName,"select "+prefix+"begin_attempt(2,"+q(nextFingerprint)+",3,"+q(frozen.envelopeDigest)+")","cpi_checkpoint_publisher"));
 assert.equal(advance(3),"f");
 assert.equal(journalRead().phase,4);
 assert.equal(advance(4),"f");
 assert.ok(frozen.envelopeDigest);
 const anchor:HistoricalAnchor={generation:2,sequence:3,digest:frozen.envelopeDigest,oldPublicKey:publicKey,newKeyFingerprint:nextFingerprint};
 const newVerifier=createIndependentHealthAuthority({
  pinnedPublicKey:nextKeys.publicKey,historicalAnchor:anchor,readCheckpoint:()=>read("cpi_checkpoint_verifier"),readLocalCommitted:()=>localRead("cpi_health_checkpoint_reader"),
  async finalizeCAS(cp,digest,a){return sql(externalName,"select "+prefix+"finalize("+[n(cp.generation),q(cp.keyFingerprint),n(cp.reservedThrough),q(cp.envelopeDigest),q(digest),q(a)].join(",")+")","cpi_checkpoint_verifier")==="t";},
  async acknowledgeCAS(cp,a){return sql(externalName,"select "+prefix+"acknowledge("+args(cp)+","+q(a)+")","cpi_checkpoint_verifier")==="t";}
 });
 const nextAuthority={
  read:()=>read("cpi_checkpoint_generation_two"),
  async beginAttempt(cp:Checkpoint){return sql(externalName,"select "+prefix+"begin_attempt("+args(cp)+")","cpi_checkpoint_generation_two")||null;},
  async reserve(cp:Checkpoint,a:string){const v=sql(externalName,"select "+prefix+"reserve("+args(cp)+","+q(a)+")","cpi_checkpoint_generation_two");return v?Number(v):null;},
  ...newVerifier
 };
 execFileSync("docker",["exec",localName,"psql","-X","-U","postgres","-v","ON_ERROR_STOP=1","-f","/fixture/health-evidence-v2-candidate.sql"],{timeout:15000});
 const nextDeps:Parameters<typeof publishDualStoreHealth>[0]={
  ...deps,privateKey:nextKeys.privateKey,pinnedPublicKey:nextKeys.publicKey,historicalAnchor:anchor,authority:nextAuthority,
  local:{readCommitted:()=>localRead("cpi_health_checkpoint_reader"),
   async allocateSequence(){const cp=await nextAuthority.read();return Number(sql(localName,"select cpi_health_private.allocate_generation(2,"+n(cp.committedThrough)+")","cpi_health_generation_two"));},
   async persistVerifiedEnvelope(sequence,envelope){assert.ok(verifyGenerationEnvelope(envelope,nextKeys.publicKey,sequence-1,2));const literal=Buffer.from(JSON.stringify(envelope),"utf8").toString("hex");return sql(localName,"select cpi_health_private.persist_generation(2,"+n(sequence)+",convert_from(decode('"+literal+"','hex'),'UTF8')::jsonb)","cpi_health_generation_two")==="t";}
  }
 };
 assert.deepEqual(await publishDualStoreHealth({...nextDeps,historicalAnchor:undefined}),{status:"not_confirmed"});
 assert.deepEqual(await publishDualStoreHealth({...nextDeps,historicalAnchor:{...anchor,digest:"a".repeat(64)}}),{status:"not_confirmed"});
 assert.deepEqual(await publishDualStoreHealth({...nextDeps,privateKey}),{status:"not_confirmed"});
 for(const sequence of [4,5]){
  assert.deepEqual(await publishDualStoreHealth(nextDeps),{status:"checkpoint_committed",sequence,generation:2});
  const latest=(await localRead("cpi_health_checkpoint_reader")).latestEnvelope;
  assert.equal(verifyGenerationEnvelope(latest,nextKeys.publicKey,sequence-1,2)?.sequence,sequence);
  assert.equal(verifyGenerationEnvelope(latest,publicKey,sequence-1,2),null);
  assert.equal(verifyReachabilityEnvelope(latest,nextKeys.publicKey,sequence-1),null);
  assert.equal(verifyGenerationEnvelope(latest,nextKeys.publicKey,sequence-1,3),null);
 }
 assert.equal((await nextAuthority.read()).committedThrough,5);
 console.log("Generation two signed publication and old-key rejection passed");
 console.log("Generation two staged and enabled with preserved historical anchor in fixture");
 console.log("Two isolated PG17 stores: rotation preparation, frozen writes, retained high-water mark passed");
 console.log("Two isolated PG17 stores: signed evidence, restricted authority, and durable ambiguous commit fence passed");
}
main().catch(error=>{console.error(error);process.exitCode=1;});
