import { describe,expect,it } from "vitest";
import { MONITOR_PROJECTS,parseCounterSnapshot,deriveHostRates } from "../../src/lib/server-monitor-management";
const ref=MONITOR_PROJECTS[0].ref;
const labels='supabase_project_ref="'+ref+'",service_type="db"';
const row=(name:string,value:number,extra="")=>name+"{"+labels+extra+"} "+value;
function sample(at:number,t:number,boot=100,device="x",missing=false){
 const modes=["user","nice","system","idle","iowait","irq","softirq","steal"];
 const cpu=modes.filter(m=>!missing||m!=="idle").map(m=>row("node_cpu_seconds_total",100+(m==="idle"?t*.75:m==="user"?t*.25:0),',cpu="0",mode="'+m+'"'));
 return parseCounterSnapshot([row("node_boot_time_seconds",boot),...cpu,row("node_disk_read_bytes_total",t*1048576,',device="'+device+'"'),row("node_disk_written_bytes_total",t*524288,',device="'+device+'"')].join("\n"),ref,at);
}
describe("bounded CPU and disk counter windows",()=>{
 it("calculates actual deltas, not accumulated counters",()=>{
 expect(deriveHostRates(sample(1000,60),sample(61000,120))).toEqual({cpuNonIdlePercent:25,diskReadBytesPerSecond:1048576,diskWriteBytesPerSecond:524288,sampleSeconds:60});
 });
 it("fails closed on first sample, reboot, stale interval, reset and missing cpu modes",()=>{
 const a=sample(1000,60);
 expect(deriveHostRates(null,a)).toBeNull();
 expect(deriveHostRates(a,sample(61000,120,101))).toBeNull();
 expect(deriveHostRates(a,sample(200000,120))).toBeNull();
 expect(deriveHostRates(a,sample(61000,10))?.cpuNonIdlePercent).toBeNull();
 expect(deriveHostRates(a,sample(61000,120,100,"x",true))?.diskReadBytesPerSecond).toBeNull();
 expect(deriveHostRates(a,sample(61000,120,100,"y"))?.diskReadBytesPerSecond).toBeNull();
 expect(deriveHostRates(a,sample(61000,60))?.cpuNonIdlePercent).toBeNull();
 });
});