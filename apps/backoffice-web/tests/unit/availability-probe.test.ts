import {describe,it,expect,vi} from "vitest";
import {probeDatabaseAvailability} from "../../src/lib/availability-probe";
import {buildPublicDatabaseHealth} from "../../src/lib/public-health-bridge";
const now=Date.parse("2026-12-13T16:40:00Z");
const credential=(role="cpi_availability_probe",exp=now/1000+600)=>({publishableKey:"sb_publishable_fixture",token:"e30."+Buffer.from(JSON.stringify({role,exp})).toString("base64url")+".fixture"});
const credentials={primary:credential(),communications:credential()};
const ok=()=>new Response("true",{headers:{"content-type":"application/json"}});
describe("read-only availability probe",()=>{
 it("uses only fixed GET RPC endpoints and returns minimal synchronized evidence",async()=>{
  const request=vi.fn<typeof fetch>().mockImplementation(async()=>ok());
  const rows=await probeDatabaseAvailability(credentials,request,()=>now);
  expect(request).toHaveBeenCalledTimes(2);
  for(const [url,options] of request.mock.calls){
   expect(String(url)).toMatch(/^https:\/\/[a-z]+\.supabase\.co\/rest\/v1\/rpc\/cpi_availability_probe$/);
   expect(options).toMatchObject({method:"GET",cache:"no-store",redirect:"error"});
   expect(options?.body).toBeUndefined();
  }
  expect(rows.map(r=>r.state)).toEqual(["operational","operational"]);
  expect(buildPublicDatabaseHealth(rows,now).state).toBe("operational");
  expect(JSON.stringify(rows)).not.toContain("fixture");
 });
 it("does not send broad, expired or absent credentials",async()=>{
  const request=vi.fn<typeof fetch>();
  const rows=await probeDatabaseAvailability({primary:credential("service_role"),communications:credential("cpi_availability_probe",now/1000-1)},request,()=>now);
  expect(request).not.toHaveBeenCalled();expect(rows.every(r=>r.state==="unknown")).toBe(true);
 });
 it("fails closed on HTTP errors, malformed response and excessive body",async()=>{
  for(const response of [()=>new Response("true",{status:403}),()=>new Response('{"ok":true}',{headers:{"content-type":"application/json"}}),()=>new Response(" ".repeat(33)+"true",{headers:{"content-type":"application/json"}})]){
   const request=vi.fn<typeof fetch>().mockImplementation(async()=>response());
   const rows=await probeDatabaseAvailability(credentials,request,()=>now);
   expect(rows.every(r=>r.state==="unknown")).toBe(true);
  }
 });
 it("does not infer outage from transport or authentication failure",async()=>{
  const request=vi.fn<typeof fetch>().mockResolvedValueOnce(ok()).mockRejectedValueOnce(new Error("private details"));
  const rows=await probeDatabaseAvailability(credentials,request,()=>now);
  expect(buildPublicDatabaseHealth(rows,now).state).toBe("unknown");
  expect(JSON.stringify(rows)).not.toContain("private");
 });
});
