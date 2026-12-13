import test from "node:test";
import assert from "node:assert/strict";
import {inspectAcceptance} from "./preview-success-publisher.mjs";
test("rejects invalid dispatch before network",async()=>{let calls=0;await assert.rejects(inspectAcceptance({env:{},request:async()=>{calls++;}}),/Invalid candidate/);assert.equal(calls,0)});
test("rejects missing protected token before network",async()=>{let calls=0;await assert.rejects(inspectAcceptance({env:{CPI_PR_NUMBER:"42",CPI_CANDIDATE_SHA:"a".repeat(40),CPI_DEPLOYMENT_ID:"dpl_fixture"},request:async()=>{calls++;}}),/Missing protected/);assert.equal(calls,0)});
