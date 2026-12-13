import { describe,expect,it } from "vitest";
import { MONITOR_PROJECTS,parseCounterSnapshot,validateCounterSnapshot } from "../../src/lib/server-monitor-management";
describe("durable snapshot trust boundary",()=>{
 const ref=MONITOR_PROJECTS[0].ref;
 const raw=parseCounterSnapshot('node_boot_time_seconds{supabase_project_ref="'+ref+'",service_type="db"} 100',ref,1000);
 it("accepts exact project baseline and rejects invalid values",()=>{
 expect(validateCounterSnapshot(raw,ref)).toEqual(raw);
 expect(validateCounterSnapshot(raw,MONITOR_PROJECTS[1].ref)).toBeNull();
 expect(validateCounterSnapshot({...raw,at:-1},ref)).toBeNull();
 expect(validateCounterSnapshot({...raw,boot:{...raw.boot,value:-1}},ref)).toBeNull();
 expect(validateCounterSnapshot({...raw,cpu:[null]},ref)).toBeNull();
 });
});