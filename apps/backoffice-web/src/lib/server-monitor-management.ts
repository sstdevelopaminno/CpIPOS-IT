export const MONITOR_PROJECTS = [{ref:"deejlitaivfnsbwqdugy",name:"CpiPOS-001"},{ref:"wznixoeezgyhtwurcswb",name:"CpiPOS-Communications"}] as const;
export const MONITOR_ORG = "vercel_icfg_BmE86cVARhxUirnXfYwpx0yZ";
export type HostMetrics = {memoryPercent:number|null;rootFilesystemPercent:number|null;ioInProgress:number|null};
export type HostReading = {name:string;checkedAt:string|null;metrics:HostMetrics|null;rates?:HostRates|null;samplingSource?:"durable"|"runtime"|"unavailable"};
export type ManagementReading = {plan:string|null;planCheckedAt:string|null;projects:HostReading[]};
type Sample={labels:Record<string,string>;value:number;key:string};
const names = new Set(["node_memory_MemTotal_bytes","node_memory_MemAvailable_bytes","node_filesystem_size_bytes","node_filesystem_avail_bytes","node_disk_io_now","node_cpu_seconds_total","node_disk_read_bytes_total","node_disk_written_bytes_total","node_boot_time_seconds"]);
function parseSeries(input:string,ref:string):Map<string,Sample[]> {
 const series=new Map<string,Sample[]>();
 for(const line of input.split(/\r?\n/)){
  const m=/^([a-zA-Z_:][a-zA-Z0-9_:]*)\{([^}]*)\}\s+([^\s]+)(?:\s+\d+)?\s*$/.exec(line);
  if(!m||!names.has(m[1]))continue;
  const labels:Record<string,string>=Object.create(null);
  const re=/([a-zA-Z_][a-zA-Z0-9_]*)="([^"\\]*)"/g;
  let valid=true;
  const parts=m[2].split(",");
  for(const part of parts){
   re.lastIndex=0;const v=re.exec(part.trim());
   if(!v||v[0]!==part.trim()||Object.hasOwn(labels,v[1])){valid=false;break;}
   labels[v[1]]=v[2];
  }
  const value=Number(m[3]);
  if(!valid||labels.supabase_project_ref!==ref||labels.service_type!=="db"||!Number.isFinite(value)||value<0)continue;
  const key=JSON.stringify(Object.entries(labels).sort(([a],[b])=>a.localeCompare(b)));
  const rows=series.get(m[1])??[];rows.push({labels,value,key});series.set(m[1],rows);
 }
 return series;
}
export function parseHostMetrics(input:string,ref:string):HostMetrics {
 const series=parseSeries(input,ref);
 function percentage(total:string,available:string,filter:(v:Sample)=>boolean):number|null{
  const a=(series.get(total)??[]).filter(filter),b=(series.get(available)??[]).filter(filter);
  if(a.length!==1||b.length!==1||a[0].key!==b[0].key||a[0].value<=0||b[0].value>a[0].value)return null;
  return (1-b[0].value/a[0].value)*100;
 }
 const io=series.get("node_disk_io_now")??[];
 return {memoryPercent:percentage("node_memory_MemTotal_bytes","node_memory_MemAvailable_bytes",()=>true),
 rootFilesystemPercent:percentage("node_filesystem_size_bytes","node_filesystem_avail_bytes",v=>v.labels.mountpoint==="/"),
 ioInProgress:io.length===1?io[0].value:null};
}
export function parseManagementPlan(raw:unknown):string|null{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const r=raw as Record<string,unknown>;
 if(r.id!==MONITOR_ORG&&r.slug!==MONITOR_ORG)return null;
 return typeof r.plan==="string"&&["free","pro","team","enterprise"].includes(r.plan)?r.plan:null;
}

export type HostRates={cpuNonIdlePercent:number|null;diskReadBytesPerSecond:number|null;diskWriteBytesPerSecond:number|null;sampleSeconds:number};
export type CounterSnapshot={at:number;boot:Sample|null;cpu:Sample[];read:Sample[];write:Sample[]};
const cpuModes=new Set(["user","nice","system","idle","iowait","irq","softirq","steal"]);
export function parseCounterSnapshot(input:string,ref:string,at:number):CounterSnapshot{
 const series=parseSeries(input,ref);
 const boot=series.get("node_boot_time_seconds")??[];
 return {at,boot:boot.length===1&&boot[0].value>0?boot[0]:null,cpu:(series.get("node_cpu_seconds_total")??[]).filter(s=>cpuModes.has(s.labels.mode)&&Boolean(s.labels.cpu)),read:series.get("node_disk_read_bytes_total")??[],write:series.get("node_disk_written_bytes_total")??[]};
}
function deltas(a:Sample[],b:Sample[]):{row:Sample;delta:number}[]|null{
 if(!a.length||a.length!==b.length||a.length>1024)return null;
 const before=new Map(a.map(r=>[r.key,r.value]));
 if(before.size!==a.length||new Set(b.map(r=>r.key)).size!==b.length)return null;
 const out=[];
 for(const row of b){const prev=before.get(row.key);if(prev===undefined||row.value<prev)return null;out.push({row,delta:row.value-prev});}
 return out;
}
export function deriveHostRates(previous:CounterSnapshot|null,current:CounterSnapshot):HostRates|null{
 if(!previous||!previous.boot||!current.boot||previous.boot.key!==current.boot.key||previous.boot.value!==current.boot.value)return null;
 const seconds=(current.at-previous.at)/1000;
 if(!Number.isFinite(seconds)||seconds<45||seconds>180)return null;
 const cpu=deltas(previous.cpu,current.cpu);
 let cpuNonIdlePercent:number|null=null;
 if(cpu){
  const groups=new Map<string,typeof cpu>();
  for(const item of cpu){const key=JSON.stringify(Object.entries(item.row.labels).filter(([k])=>k!=="mode").sort(([a],[b])=>a.localeCompare(b)));const group=groups.get(key)??[];group.push(item);groups.set(key,group);}
  // Require the full Linux mode set per CPU and a plausible elapsed counter total.
  if([...groups.values()].every(g=>g.length===cpuModes.size&&new Set(g.map(i=>i.row.labels.mode)).size===cpuModes.size)){
   const total=cpu.reduce((s,i)=>s+i.delta,0),idle=cpu.filter(i=>i.row.labels.mode==="idle").reduce((s,i)=>s+i.delta,0);
   if(total>=seconds*groups.size*.5&&total<=seconds*groups.size*1.5&&idle<=total)cpuNonIdlePercent=(1-idle/total)*100;
  }
 }
 // A single matching device avoids double-counting partitions and layered block devices.
 const rate=(a:Sample[],b:Sample[])=>a.length===1&&b.length===1&&Boolean(b[0].labels.device)?(deltas(a,b)?.[0].delta??NaN)/seconds:NaN;
 const read=rate(previous.read,current.read),write=rate(previous.write,current.write);
 const sameDevice=current.read.length===1&&current.write.length===1&&current.read[0].key===current.write[0].key;
 // Repeated/stale scrape with no CPU progress is not evidence of zero disk traffic.
 return {cpuNonIdlePercent,diskReadBytesPerSecond:cpuNonIdlePercent!==null&&sameDevice&&Number.isFinite(read)?read:null,diskWriteBytesPerSecond:cpuNonIdlePercent!==null&&sameDevice&&Number.isFinite(write)?write:null,sampleSeconds:seconds};
}

export function validateCounterSnapshot(raw:unknown,ref:string):CounterSnapshot|null {
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const v=raw as Record<string,unknown>;
 if(typeof v.at!=="number"||!Number.isSafeInteger(v.at)||v.at<=0)return null;
 const sample=(raw:unknown):Sample|null=>{
  if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
  const s=raw as Record<string,unknown>;
  if(typeof s.value!=="number"||!Number.isFinite(s.value)||s.value<0||typeof s.key!=="string"||s.key.length>2048||!s.labels||typeof s.labels!=="object"||Array.isArray(s.labels))return null;
  const entries=Object.entries(s.labels);
  if(entries.length>24||entries.some(([k,x])=>!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(k)||typeof x!=="string"||x.length>256))return null;
  const labels=Object.fromEntries(entries) as Record<string,string>;
  if(labels.supabase_project_ref!==ref||labels.service_type!=="db"||JSON.stringify(entries.sort(([a],[b])=>a.localeCompare(b)))!==s.key)return null;
  return {labels,value:s.value,key:s.key};
 };
 const boot=sample(v.boot);
 if(!boot||boot.value<=0)return null;
 const list=(raw:unknown):Sample[]|null=>{
  if(!Array.isArray(raw)||raw.length>1024)return null;
  const rows=raw.map(sample);
  if(rows.some(x=>x===null))return null;
  const valid=rows as Sample[];
  return new Set(valid.map(x=>x.key)).size===valid.length?valid:null;
 };
 const cpu=list(v.cpu),read=list(v.read),write=list(v.write);
 if(!cpu||!read||!write||cpu.some(x=>!cpuModes.has(x.labels.mode)||!x.labels.cpu))return null;
 return {at:v.at,boot,cpu,read,write};
}

/** Validate the stored scheduler reading before it reaches the browser. */
export function parseScheduledReading(input:unknown):ManagementReading|null{
 const obj=(v:unknown):Record<string,unknown>|null=>v!==null&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:null;
 const r=obj(input);
 if(!r||!Array.isArray(r.projects)||r.projects.length!==MONITOR_PROJECTS.length)return null;
 const date=(v:unknown):string|null=>typeof v==="string"&&v.length<=40&&Number.isFinite(Date.parse(v))?v:null;
 const number=(v:unknown,max=Number.MAX_SAFE_INTEGER):number|null=>typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=max?v:null;
 const projects:HostReading[]=[];
 for(const project of MONITOR_PROJECTS){
  const found=r.projects.filter((v:unknown)=>obj(v)?.name===project.name);
  if(found.length!==1)return null;
  const row=obj(found[0])!;
  const checkedAt=date(row.checkedAt);
  const m=obj(row.metrics),s=obj(row.rates),seconds=number(s?.sampleSeconds,180);
  const metrics=checkedAt&&m?{memoryPercent:number(m.memoryPercent,100),rootFilesystemPercent:number(m.rootFilesystemPercent,100),ioInProgress:number(m.ioInProgress)}:null;
  const rates=metrics&&s&&seconds!==null&&seconds>=45?{cpuNonIdlePercent:number(s.cpuNonIdlePercent,100),diskReadBytesPerSecond:number(s.diskReadBytesPerSecond),diskWriteBytesPerSecond:number(s.diskWriteBytesPerSecond),sampleSeconds:seconds}:null;
  const samplingSource= row.samplingSource==="durable"||row.samplingSource==="runtime"?row.samplingSource:"unavailable";
  projects.push({name:project.name,checkedAt,metrics,rates,samplingSource});
 }
 const planCheckedAt=date(r.planCheckedAt);
 const plan=planCheckedAt&&typeof r.plan==="string"&&["free","pro","team","enterprise"].includes(r.plan)?r.plan:null;
 return {plan,planCheckedAt:plan?planCheckedAt:null,projects};
}
