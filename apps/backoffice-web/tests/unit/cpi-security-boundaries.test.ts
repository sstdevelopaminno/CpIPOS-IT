import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import vm from "node:vm";
vi.mock("@/lib/it-admin-guard",()=>({ItAdminGuardError:class extends Error {code:string;status:number;constructor(code:string,message:string,status=403){super(message);this.code=code;this.status=status;}}}));
import { requireAction, applyTenantControlAction } from "../../src/lib/services/it-admin/tenant-control-service";
describe("tenant control canonical authorization",()=>{
 it("rejects ambiguous and nonstring action values",()=>{
  expect(requireAction("delete_store")).toBe("delete_store");
  for(const value of [" delete_store","delete_store ","delete_store\n","DELETE_STORE",["delete_store"],null,{}])expect(()=>requireAction(value)).toThrow();
 });
 it("rejects destructive actions before any DB access for stale or insufficient privileges",async()=>{
  for(const profile of [{platform_role:"it_admin",is_active:true,archived_at:null},{platform_role:"it_support",is_active:false,archived_at:null},{platform_role:"it_support",is_active:true,archived_at:"2026-12-08"}]){
   const context={auth:{platformRole:"it_support"},profile,get supabase(){throw Error("unexpected DB access");}};
   await expect(applyTenantControlAction(context as never,"fixture",{action:"delete_store"})).rejects.toMatchObject({status:403});
  }
 });
});
describe("service worker message boundary",()=>{
 it("rejects foreign origins and allows same-origin windows",()=>{
  const listeners:Record<string,(event:unknown)=>void>={};
  const skipWaiting=vi.fn();
  const self={location:{origin:"https://it.fixture.invalid"},skipWaiting,addEventListener:(name:string,fn:(event:unknown)=>void)=>{listeners[name]=fn;}};
  vm.runInNewContext(readFileSync(new URL("../../public/sw.js",import.meta.url),"utf8"),{self,URL});
  for(const event of [{origin:"https://foreign.invalid",source:{type:"window",url:"https://it.fixture.invalid/"},data:{type:"SKIP_WAITING"}},{origin:"https://it.fixture.invalid",source:{type:"window",url:"https://foreign.invalid/"},data:{type:"SKIP_WAITING"}},{origin:"https://it.fixture.invalid",source:null,data:{type:"SKIP_WAITING"}}])listeners.message(event);
  expect(skipWaiting).not.toHaveBeenCalled();
  listeners.message({origin:"https://it.fixture.invalid",source:{type:"window",url:"https://it.fixture.invalid/"},data:{type:"SKIP_WAITING"}});
  expect(skipWaiting).toHaveBeenCalledTimes(1);
 });
});