import { describe,expect,it } from "vitest";
import { MONITOR_ORG,MONITOR_PROJECTS,parseHostMetrics,parseManagementPlan } from "../../src/lib/server-monitor-management";
describe("management telemetry",()=>{
 const ref=MONITOR_PROJECTS[0].ref;
 const labels='supabase_project_ref="'+ref+'",service_type="db"';
 const line=(name:string,v:number,extra="")=>name+"{"+labels+extra+"} "+v;
 it("reads only exact project db metrics, not counters as percentages",()=>{
 const rows=[line("node_memory_MemTotal_bytes",100),line("node_memory_MemAvailable_bytes",25),line("node_filesystem_size_bytes",100,',device="x",mountpoint="/"'),line("node_filesystem_avail_bytes",40,',device="x",mountpoint="/"'),line("node_disk_io_now",2,',device="x"')];
 expect(parseHostMetrics(rows.join("\n"),ref)).toEqual({memoryPercent:75,rootFilesystemPercent:60,ioInProgress:2});
 expect(parseHostMetrics(rows.join("\n"),MONITOR_PROJECTS[1].ref).memoryPercent).toBeNull();
 expect(parseHostMetrics([...rows,rows[0]].join("\n"),ref).memoryPercent).toBeNull();
 expect(parseHostMetrics("",ref).ioInProgress).toBeNull();
 });
 it("verifies organization identity and plan",()=>{
 expect(parseManagementPlan({id:MONITOR_ORG,plan:"free"})).toBe("free");
 expect(parseManagementPlan({id:"another",plan:"free"})).toBeNull();
 expect(parseManagementPlan({id:MONITOR_ORG,plan:"unknown"})).toBeNull();
 });
});