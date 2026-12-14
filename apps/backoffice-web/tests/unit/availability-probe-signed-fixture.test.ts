import {createHmac,randomBytes,timingSafeEqual} from "node:crypto";
import {describe,it,expect,vi} from "vitest";
import {probeDatabaseAvailability} from "../../src/lib/availability-probe";
import {buildPublicDatabaseHealth} from "../../src/lib/public-health-bridge";

// Synthetic verifier only: not Supabase Auth, PostgREST or a production issuer.
const now=Date.parse("2026-12-13T16:50:00Z");
const key=randomBytes(32);
const enc=(v:unknown)=>Buffer.from(JSON.stringify(v)).toString("base64url");
const sign=(body:string)=>createHmac("sha256",key).update(body).digest();
function token(issuer:string,extra:Record<string,unknown>={}){
 const body=enc({alg:"HS256",typ:"JWT"})+"."+enc({iss:issuer,aud:"authenticated",role:"cpi_availability_probe",iat:now/1000,exp:now/1000+600,...extra});
 return body+"."+sign(body).toString("base64url");
}
const primary="https://deejlitaivfnsbwqdugy.supabase.co/auth/v1";
const communications="https://wznixoeezgyhtwurcswb.supabase.co/auth/v1";
const credential=(token:string)=>({publishableKey:"sb_publishable_fixture",token});
function mockGateway(){
 return vi.fn<typeof fetch>().mockImplementation(async(url,options)=>{
  try{
   const origin=new URL(String(url)).origin;
   const jwt=new Headers(options?.headers).get("authorization")?.replace(/^Bearer /,"")??"";
   const [h,p,s,...extra]=jwt.split(".");
   if(extra.length||!h||!p||!s)throw Error("invalid");
   const header=JSON.parse(Buffer.from(h,"base64url").toString());
   const claims=JSON.parse(Buffer.from(p,"base64url").toString());
   const signature=Buffer.from(s,"base64url"),expected=sign(h+"."+p);
   if(header.alg!=="HS256"||signature.length!==expected.length||!timingSafeEqual(signature,expected)||claims.iss!==origin+"/auth/v1"||claims.aud!=="authenticated"||claims.role!=="cpi_availability_probe"||!Number.isSafeInteger(claims.exp)||claims.exp<=now/1000||claims.exp>now/1000+900||!Number.isSafeInteger(claims.iat)||claims.iat>now/1000||claims.exp<=claims.iat||(claims.nbf!==undefined&&(!Number.isSafeInteger(claims.nbf)||claims.nbf>now/1000)))throw Error("invalid");
   return new Response("true",{headers:{"content-type":"application/json"}});
  }catch{return new Response("false",{status:401,headers:{"content-type":"application/json"}});}
 });
}
describe("synthetic signed JWT gateway fixture",()=>{
 it("accepts separately scoped signed tokens and projects no credentials",async()=>{
  const request=mockGateway();
  const rows=await probeDatabaseAvailability({primary:credential(token(primary)),communications:credential(token(communications))},request,()=>now);
  expect(request).toHaveBeenCalledTimes(2);
  expect(buildPublicDatabaseHealth(rows,now).state).toBe("operational");
  expect(JSON.stringify(rows)).not.toContain("fixture");
 });
 it("fails closed on wrong issuer, audience, signature, not-before or cross-project token",async()=>{
  const good=token(primary),parts=good.split(".");
  const forged=parts[0]+"."+enc({iss:primary,aud:"authenticated",role:"cpi_availability_probe",iat:now/1000,exp:now/1000+601})+"."+parts[2];
  for(const invalid of [token(communications),token(primary,{aud:"wrong"}),forged,token(primary,{nbf:now/1000+60})]){
   const rows=await probeDatabaseAvailability({primary:credential(invalid),communications:credential(token(communications))},mockGateway(),()=>now);
   expect(rows[0].state).toBe("unknown");
   expect(buildPublicDatabaseHealth(rows,now).state).toBe("unknown");
  }
 });
 it("does not send expired, broad-role or overlong-lived tokens",async()=>{
  for(const invalid of [token(primary,{exp:now/1000-1}),token(primary,{role:"service_role"}),token(primary,{exp:now/1000+901})]){
   const request=mockGateway();
   const rows=await probeDatabaseAvailability({primary:credential(invalid),communications:credential(token(communications))},request,()=>now);
   expect(request).toHaveBeenCalledTimes(1);
   expect(rows[0].state).toBe("unknown");
  }
 });
});
