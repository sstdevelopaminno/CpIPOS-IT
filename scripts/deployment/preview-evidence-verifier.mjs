// Read-only provenance policy. Not a success publisher or proof of human UAT.
export function verifyProtectedRun({run,jobs,expected}){
 if(!expected || !/^[a-f0-9]{40}$/.test(expected.mainSha||"") || !Number.isSafeInteger(expected.workflowId) || !Number.isSafeInteger(expected.runId) || !Number.isSafeInteger(expected.repositoryId))throw Error("Invalid trusted run identity");
 if(run?.id!==expected.runId || run.workflow_id!==expected.workflowId || run.repository?.id!==expected.repositoryId || run.head_repository?.id!==expected.repositoryId || run.event!=="workflow_dispatch" || run.head_branch!=="main" || run.head_sha!==expected.mainSha || run.status!=="completed" || run.conclusion!=="success")throw Error("Protected run provenance mismatch");
 if(!Number.isSafeInteger(run.run_attempt)||run.run_attempt<1 || !Array.isArray(jobs))throw Error("Missing run attempt or jobs");
 const matches=jobs.filter(j=>j.name==="preview" && j.run_id===run.id && j.run_attempt===run.run_attempt);
 if(matches.length!==1 || matches[0].status!=="completed" || matches[0].conclusion!=="success")throw Error("Protected preview job not successful");
 return {runId:run.id,runAttempt:run.run_attempt,jobId:matches[0].id,mainSha:run.head_sha};
}
