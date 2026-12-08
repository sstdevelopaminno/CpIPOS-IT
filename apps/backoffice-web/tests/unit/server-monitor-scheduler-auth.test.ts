import { createHmac } from "node:crypto";
import { describe,expect,it } from "vitest";
import { verifySchedulerSignature } from "../../src/lib/server-monitor-scheduler-auth";
describe("scheduler HMAC",()=>{
 const secret="a".repeat(64),stamp="1796724000000";
 const sign=(value:string)=>createHmac("sha256",secret).update("cpi-host-monitor-v1:"+value).digest("hex");
 it("accepts only the bound current minute",()=>{
  expect(verifySchedulerSignature(secret,stamp,sign(stamp),Number(stamp)+10000)).toBe(Number(stamp));
  expect(verifySchedulerSignature(secret,stamp,sign(stamp),Number(stamp)+91000)).toBeNull();
  expect(verifySchedulerSignature(secret,stamp,"0".repeat(64),Number(stamp))).toBeNull();
  expect(verifySchedulerSignature(secret,String(Number(stamp)+60000),sign(stamp),Number(stamp)+60000)).toBeNull();
  expect(verifySchedulerSignature(undefined,stamp,sign(stamp),Number(stamp))).toBeNull();
 });
});