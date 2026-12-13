import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import vm from "node:vm";
vi.mock("@/lib/it-admin-guard",()=>({ItAdminGuardError:class extends Error {code:string;status:number;constructor(code:string,message:string,status=403){super(message);this.code=code;this.status=status;}}}));
import { requireAction, authorizeTenantAction } from "../../src/lib/tenant-control-policy";
describe("tenant control canonical authorization",()=>{
 it("rejects ambiguous and nonstring action values",()=>{
  expect(requireAction("delete_store")).toBe("delete_store");
  for(const value of [" delete_store","delete_store ","delete_store\n","DELETE_STORE",["delete_store"],null,{}])expect(()=>requireAction(value)).toThrow();
 });
 it("rejects destructive actions before any DB access for stale or insufficient privileges",()=>{
  for(const profile of [{platform_role:"it_admin",is_active:true,archived_at:null},{platform_role:"it_support",is_active:false,archived_at:null},{platform_role:"it_support",is_active:true,archived_at:"2026-12-08"}]){
   const context={auth:{platformRole:"it_support"},profile,get supabase(){throw Error("unexpected DB access");}};
   expect(()=>authorizeTenantAction(context as never,"delete_store")).toThrow();
  }
 });
 it("allows ordinary IT actions but reserves permanent deletion for dual verified Support roles",()=>{
  const ctx={auth:{platformRole:"it_admin"},profile:{platform_role:"it_admin",is_active:true,archived_at:null}};
  expect(authorizeTenantAction(ctx as never,"update_profile")).toBe("update_profile");
  expect(()=>authorizeTenantAction(ctx as never,"delete_store")).toThrow();
  expect(authorizeTenantAction({auth:{platformRole:"it_support"},profile:{...ctx.profile,platform_role:"it_support"}} as never,"delete_store")).toBe("delete_store");
  const service=readFileSync(new URL("../../src/lib/services/it-admin/tenant-control-service.ts",import.meta.url),"utf8");
  const actionBody=service.slice(service.indexOf("export async function applyTenantControlAction("));
  expect(actionBody.indexOf("authorizeTenantAction(context, input.action)")).toBeGreaterThan(0);
  expect(actionBody.indexOf("authorizeTenantAction(context, input.action)")).toBeLessThan(actionBody.indexOf("await loadTenant("));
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