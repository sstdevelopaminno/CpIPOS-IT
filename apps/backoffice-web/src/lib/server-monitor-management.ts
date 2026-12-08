export const MONITOR_PROJECTS = [{ref:"deejlitaivfnsbwqdugy",name:"CpiPOS-001"},{ref:"wznixoeezgyhtwurcswb",name:"CpiPOS-Communications"}] as const;
export const MONITOR_ORG = "vercel_icfg_BmE86cVARhxUirnXfYwpx0yZ";
export type HostMetrics = {memoryPercent:number|null;rootFilesystemPercent:number|null;ioInProgress:number|null};
export type HostReading = {name:string;checkedAt:string|null;metrics:HostMetrics|null};
export type ManagementReading = {plan:string|null;planCheckedAt:string|null;projects:HostReading[]};
type Sample={labels:Record<string,string>;value:number;key:string};
const names = new Set(["node_memory_MemTotal_bytes","node_memory_MemAvailable_bytes","node_filesystem_size_bytes","node_filesystem_avail_bytes","node_disk_io_now"]);
export function parseHostMetrics(input:string,ref:string):HostMetrics {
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
