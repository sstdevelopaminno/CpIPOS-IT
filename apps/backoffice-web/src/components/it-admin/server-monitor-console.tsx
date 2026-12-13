"use client";
import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { Language } from "@/lib/i18n";
import { quotaComparison, quotaPresentation, providerLevel, isFreshReading, collectorFresh, type AlertRegistry, type ResourceReading, type ProviderStatus, type Severity } from "@/lib/server-monitor-model";
import styles from "./server-monitor-console.module.css";
import type { ManagementReading, HostReading } from "@/lib/server-monitor-management";
type Metrics = { resources?: ResourceReading | null; database_bytes: number; quota_bytes: number; remaining_bytes: number; usage_percent: number; connections_total: number; connections_active: number; checked_at: string | null; top_tables: { schema: string; table: string; total_bytes: number; estimated_rows: number }[] };
type Source = { ready: boolean; enabled: boolean; data: Metrics | null; duration_ms: number | null };
type Overview = { checked_at: string; quota: { plan: string }; databases: { business: Source; operational: Source } };
const labels = { th: { normal: "ปกติ", watch: "เฝ้าระวัง", warning: "เสี่ยงสูง", critical: "ฉุกเฉิน", unknown: "ไม่ทราบสถานะ" }, en: { normal: "Normal", watch: "Watch", warning: "Warning", critical: "Critical", unknown: "Unknown" } };
function usePoll<T>(url: string, interval = 60_000) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [observedAt, setObservedAt] = useState(0);
  const busy = useRef(false);
  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    try {
      const response = await fetch(url, { cache: "no-store", credentials: "include", signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error("fetch_failed");
      const body = await response.json() as { data: T | null };
      if (body.data === null || body.data === undefined) throw new Error("invalid_data");
      setData(body.data);
      setFailed(false);
    } catch { setFailed(true); } finally { setObservedAt(Date.now()); busy.current = false; setLoading(false); }
  }, [url]);
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, interval);
    return () => window.clearInterval(timer);
  }, [refresh, interval]);
  return { data, failed, loading, refresh, observedAt };
}
function DetailDialog({title, language, children, trigger}: {title:string;language:Language;children:ReactNode;trigger:string}) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const closeLabel = language === "th" ? "ปิด" : "Close";
  return <>
    <button ref={opener} type="button" className={styles.detailButton} aria-haspopup="dialog" onClick={() => ref.current?.showModal()}>{trigger}</button>
    <dialog ref={ref} aria-labelledby={titleId} className={styles.dialog} onClose={() => opener.current?.focus()} onClick={event => {if(event.target===event.currentTarget) ref.current?.close();}}>
      <div className={styles.dialogSurface}>
        <header className={styles.dialogHeader}><h3 id={titleId}>{title}</h3><button type="button" aria-label={closeLabel} onClick={() => ref.current?.close()}>×</button></header>
        <div className={styles.dialogBody}>{children}</div>
      </div>
    </dialog>
  </>;
}
function Stamp({ value, language }: { value: string | null; language: Language }) {
  return <>{value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString(language === "th" ? "th-TH" : "en-GB", { timeZone: "Asia/Bangkok" }) + " ICT" : "—"}</>;
}
function Badge({ level, language }: { level: Severity; language: Language }) { return <span className={styles.badge} data-level={level}><i aria-hidden="true" />{labels[language][level]}</span>; }
function ServerIcon() { return <svg aria-hidden="true" width="36" height="36" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="4" width="26" height="10" rx="3"/><rect x="3" y="18" width="26" height="10" rx="3"/><path d="M8 9h2m4 0h2m-8 14h2m4 0h2m5-14h4m-4 14h4"/></svg>; }
function mib(bytes: number) { return (bytes / 1048576).toFixed(2); }
function AlertRegistryPanel({language}:{language:Language}) {
 const th=language==="th";
 const {data,failed,loading,observedAt}=usePoll<AlertRegistry>("/api/it-admin/v1/server-monitor/alerts");
 const [filter,setFilter]=useState<"open"|"all">("open");
 const ready=!failed&&data!==null;
 const fresh=ready&&collectorFresh(data,observedAt);
 const rows=ready?data.notices.filter(n=>filter==="all"||!n.resolvedAt):[];
 return <div className={styles.summaryActions} aria-label={th?"ศูนย์แจ้งเตือนย้อนหลัง":"Durable alert registry"}>
   <span role="status"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>{" "}{th?"เหตุการณ์ที่บันทึกไว้":"Recorded open alerts"}: {ready?data.openCount:"—"} · {loading&&!data?(th?"กำลังตรวจสอบ":"Checking"):fresh?(th?"ข้อมูล Collector ล่าสุด":"Collector current"):(th?"ยังยืนยัน Collector ไม่ได้":"Collector not verified")}</span>
   <DetailDialog title={th?"ประวัติแจ้งเตือน Server":"Server alert history"} language={language} trigger={th?"เปิดศูนย์แจ้งเตือน":"Open alert center"}>
    {!ready?<p role="status">{th?"ยังไม่สามารถอ่าน Alert Registry ได้ ไม่ถือว่าไม่มีเหตุการณ์":"Registry unavailable; this does not mean there are no alerts."}</p>:<>
      {!fresh&&<p role="alert">{th?"ข้อมูลอาจไม่ครบหรือเก่า ตรวจสอบสถานะต้นทางด้วย":"Collector information may be stale or incomplete."}</p>}
      <p>{th?"สถานะทั่วโลก ไม่ใช่การยืนยันผลกระทบ CPI":"Global provider notices, not confirmed CPI impact."}</p>
      <div className={styles.summaryActions}><label>{th?"แสดง":"Show"} <select value={filter} onChange={e=>setFilter(e.target.value==="all"?"all":"open")}><option value="open">{th?"ยังไม่ปิด":"Open"}</option><option value="all">{th?"รวมประวัติ":"History"}</option></select></label><small>{th?"รายการล่าสุดไม่เกิน 60":"Up to 60 recent notices"}</small></div>
      {data.providers.map(x=><div className={styles.costRow} key={x.provider}><strong>{x.provider}</strong><small><Stamp value={x.checkedAt} language={language}/></small><Badge level={x.complete&&x.checkedAt&&Date.parse(x.checkedAt)<=observedAt+30000&&observedAt-Date.parse(x.checkedAt)<=900000?x.level:"unknown"} language={language}/></div>)}
      {!rows.length&&<p>{th?"ไม่มีรายการที่อ่านได้ตามตัวกรอง":"No matching recorded notices."}</p>}
      {rows.map(n=><article className={styles.notice} key={n.provider+n.kind+n.id}><Badge level={n.resolvedAt?"unknown":n.kind==="maintenance"?"watch":providerLevel(n.impact)} language={language}/><div><strong>{n.provider} · {n.title}</strong><small>{n.state} · {th?"พบครั้งแรก":"First seen"}: <Stamp value={n.firstSeen} language={language}/></small><small>{th?"พบล่าสุด":"Last seen"}: <Stamp value={n.lastSeen} language={language}/></small>{n.resolvedAt&&<small>{th?"ปิดรายการ":"Closed"}: <Stamp value={n.resolvedAt} language={language}/></small>}{n.scheduledFor&&<small>{th?"เริ่มบำรุงรักษา":"Maintenance start"}: <Stamp value={n.scheduledFor} language={language}/></small>}<p className={styles.detail}>{n.detail}</p></div></article>)}
    </>}
   </DetailDialog>
 </div>;
}
export function ProviderStatusPanel({ language, compact = false }: { language: Language; compact?: boolean }) {
  const th = language === "th";
  const { data, failed, loading, refresh, observedAt } = usePoll<ProviderStatus[]>("/api/it-admin/v1/server-monitor/providers");
  const unknown = failed || !data;
  const providers = unknown ? [] : data?.map(p => isFreshReading(p.checkedAt, observedAt) ? p : {...p, level: "unknown" as const, notices: [], description: "Stale provider data"});
  const notices = providers?.flatMap(p => p.notices.map(n => ({ ...n, provider: p.name, url: p.url }))) ?? [];
  const issues = providers?.filter(p => p.level !== "normal").length ?? 0;
  const activeIncidents = notices.filter(n=>n.kind==="incident");
  const scheduled = notices.filter(n=>n.kind==="maintenance");
  const incomplete = providers?.some(p=>p.noticesComplete===false || p.level==="unknown") ?? false;
  return <section className={styles.panel} aria-label={th ? "สถานะผู้ให้บริการ" : "Provider status"}>
    <header className={styles.heading}><div><h3>{th ? "สถานะผู้ให้บริการและประกาศ" : "Provider status & notices"}</h3><small>{th ? "สถานะทั่วโลก · ไม่ใช่การยืนยันผลกระทบ CPI" : "Global status · CPI impact not confirmed"}</small></div>{!compact && <button type="button" disabled={loading} onClick={() => void refresh()}>{th ? "รีเฟรช" : "Refresh"}</button>}</header>
    <AlertRegistryPanel language={language}/>
    {unknown ? <p role="status">{loading ? (th ? "กำลังตรวจสอบ..." : "Checking...") : (th ? "ไม่สามารถยืนยันสถานะล่าสุดได้" : "Latest status unavailable")}</p> : <>
      {incomplete && <p role="status">{th?"ข้อมูลประกาศบางส่วนไม่ครบ สถานะทางการไม่ใช่การยืนยันว่าไม่มีเหตุขัดข้อง":"Some notice feeds are incomplete; official status does not confirm zero incidents."}</p>}
      <div className={styles.providerSummary}>{providers?.map(p => <div className={styles.providerMini} key={p.name}><ServerIcon/><strong>{p.name}</strong><Badge level={p.level} language={language}/></div>)}</div>
      <div className={styles.summaryActions}>
        <span role="status">{th ? "เหตุขัดข้อง" : "Incidents"}: {activeIncidents.length}{incomplete ? (th?" (ข้อมูลบางส่วน)":" (partial)") : ""} · {th ? "บำรุงรักษา" : "Maintenance"}: {scheduled.length} · {th ? "ต้องตรวจสอบ" : "Review"}: {issues}</span>
        <DetailDialog title={th ? "ประกาศและสถานะผู้ให้บริการ" : "Provider notices & status"} language={language} trigger={th ? "ดูประกาศทั้งหมด" : "View notices"}>
          {providers?.map(p=><div key={p.name} className={styles.provider}><ServerIcon/><div><strong>{p.name}</strong><small>{p.description} · <Stamp value={p.checkedAt} language={language}/></small></div><Badge level={p.level} language={language}/><a href={p.url} target="_blank" rel="noreferrer">{th ? "ต้นทาง" : "Source"}</a></div>)}
          {!notices.length && <p>{th ? "ไม่พบประกาศที่ยังไม่สิ้นสุดจากแหล่งที่อ่านได้" : "No open notices from available feeds."}</p>}
          {[...activeIncidents,...scheduled].map(n => <article key={n.provider+n.kind+n.id} className={styles.notice}><Badge level={n.kind==="maintenance"?"watch":providerLevel(n.impact)} language={language}/><div><strong>{n.provider} · {n.kind==="maintenance"?"Maintenance":"Incident"} · {n.name}</strong><small>{n.status} · {n.kind==="maintenance" ? (n.startsAt ? <><Stamp value={n.startsAt} language={language}/>{n.endsAt && <>– <Stamp value={n.endsAt} language={language}/></>}</> : (th?"เวลาบำรุงรักษา: ดูรายละเอียดประกาศ":"Maintenance time: see provider notice")) : <><span>{th?"อัปเดต: ":"Updated: "}</span><Stamp value={n.updatedAt} language={language}/></>}</small><p className={styles.detail}>{n.detail}</p></div><a href={n.url} target="_blank" rel="noreferrer">{th?"ต้นทาง":"Source"}</a></article>)}
        </DetailDialog>
        {compact && <Link href="/it-admin/server-monitor">{th?"ดู Server Monitor":"Server Monitor"}</Link>}
      </div>
    </>}
  </section>;
}
function ResourceDetail({reading,language,observedAt}:{reading:ResourceReading|null;language:Language;observedAt:number}) {
  const th=language==="th";
  const [days,setDays]=useState(30);
  const cutoff=observedAt-days*86_400_000;
  const rows=reading?.history.filter(p=>Date.parse(p.at)>=cutoff && Date.parse(p.at)<=observedAt+30_000)??[];
  const peak=Math.max(1,...rows.map(p=>p.bytes));
  const points=rows.map(p=>[24+Math.max(0,Math.min(1,(Date.parse(p.at)-cutoff)/(days*86_400_000)))*252,104-p.bytes/peak*80]);
  const storageFresh=reading?.storage_checked_at && observedAt-Date.parse(reading.storage_checked_at)<=2*3600_000 && Date.parse(reading.storage_checked_at)<=observedAt+30_000;
  return <section className={styles.resourceDetail}><h4>{th?"ทรัพยากรและประวัติ":"Resources and history"}</h4>
    <div className={styles.stats}><div><small>{th?"Storage (ขนาดไฟล์ล่าสุด)":"Storage (last measured object bytes)"}</small><strong>{storageFresh && reading?.storage_bytes!=null?mib(reading.storage_bytes)+" MiB":"—"}</strong><small>{storageFresh&&reading?.storage_objects!=null?reading.storage_objects+" files":"—"} · <Stamp value={reading?.storage_checked_at??null} language={language}/></small></div><div><small>Database read-only setting</small><strong>{reading?.read_only===true?"ON":reading?.read_only===false?"OFF":"—"}</strong></div></div>
    <div className={styles.summaryActions}><small>{th?"แนวโน้มความจุรวม PostgreSQL":"PostgreSQL cluster size trend"}</small><label>{th?"ช่วงเวลา":"Period"} <select value={days} onChange={e=>setDays(Number(e.target.value))}>{[7,30,90].map(n=><option key={n} value={n}>{n} {th?"วัน":"days"}</option>)}</select></label></div>
    {rows.length>=2?<><svg viewBox="0 0 300 120" width="100%" role="img" aria-label={th?"กราฟขนาดฐานข้อมูลจากข้อมูลที่บันทึกจริง":"Recorded database size trend"}><path d="M24 12V104H284" fill="none" stroke="#7186a0"/><polyline points={points.map(p=>p.join(",")).join(" ")} fill="none" stroke="#63bfff" strokeWidth="2"/>{points.map((p,i)=><circle key={rows[i].at} cx={p[0]} cy={p[1]} r="2" fill="#63bfff"><title>{rows[i].at+" · "+mib(rows[i].bytes)+" MiB"}</title></circle>)}</svg><small>{rows.length} {th?"จุดข้อมูล":"samples"} · {mib(rows[0].bytes)} → {mib(rows[rows.length-1].bytes)} MiB</small></>:<p>{th?"ข้อมูลย้อนหลังยังไม่เพียงพอ ไม่สร้างกราฟจำลอง":"Insufficient recorded history; no synthetic trend."}</p>}
    <p className={styles.muted}>{th?"ข้อมูล Host Metrics แสดงแยกด้านล่าง · ยอดเรียกเก็บจริงยังไม่เชื่อม":"Host metrics shown separately below · actual billing not connected."}</p>
  </section>;
}
function HostDetail({reading,language,observedAt}:{reading?:HostReading;language:Language;observedAt:number}){
 const th=language==="th",fresh=isFreshReading(reading?.checkedAt,observedAt),m=fresh?reading?.metrics:null,rates=fresh?reading?.rates:null;
 const fmt=(n:number|null|undefined)=>n==null?"—":n.toFixed(1)+"%";
 return <section className={styles.resourceDetail}><h4>{th?"ทรัพยากรเครื่องฐานข้อมูล":"Database host metrics"}</h4><div className={styles.stats}><div><small>CPU non-idle</small><strong>{fmt(rates?.cpuNonIdlePercent)}</strong></div><div><small>RAM used</small><strong>{fmt(m?.memoryPercent)}</strong></div><div><small>Root filesystem used</small><strong>{fmt(m?.rootFilesystemPercent)}</strong></div><div><small>Disk I/O in progress (single device)</small><strong>{m?.ioInProgress??"—"}</strong></div></div><small>{th?"ค่าที่อ่านได้จาก Management Metrics API · ไม่ใช่พื้นที่คิดค่าบริการ":"Management Metrics API readings · not billable disk quota"} · <Stamp value={reading?.checkedAt??null} language={language}/></small><div className={styles.stats}><div><small>Disk read (MiB/s)</small><strong>{rates?.diskReadBytesPerSecond==null?"—":(rates.diskReadBytesPerSecond/1048576).toFixed(2)}</strong></div><div><small>Disk write (MiB/s)</small><strong>{rates?.diskWriteBytesPerSecond==null?"—":(rates.diskWriteBytesPerSecond/1048576).toFixed(2)}</strong></div></div><p>{rates?`${th?"ช่วงวัด":"Sample window"}: ${rates.sampleSeconds.toFixed(0)} s`:(th?"รอข้อมูลสองช่วงเวลาที่ตรวจสอบได้":"Waiting for two verified samples")}</p><small>{th?"แหล่งตัวอย่าง":"Sample storage"}: {reading?.samplingSource==="durable"&&fresh?(th?"ฐานข้อมูล":"Database"):reading?.samplingSource==="runtime"&&fresh?(th?"หน่วยความจำ Runtime":"Runtime memory"):"—"}</small><small>{th?"CPU non-idle รวม I/O wait · อัตรา Disk แสดงเฉพาะอุปกรณ์เดียวที่ยืนยันได้":"CPU non-idle includes I/O wait · disk rate only for a single verified device"}</small></section>;
}
function ProjectCard({ name, region, source, language, stale, observedAt, host, hostObservedAt, verifiedPlan }: { name: string; region: string; source: Source | undefined; language: Language; stale: boolean; observedAt:number; host?:HostReading;hostObservedAt:number;verifiedPlan?:string|null }) {
  const th = language === "th", d = !stale && source?.ready && isFreshReading(source.data?.checked_at, observedAt) ? source.data : null;
  const valid = d && Number.isFinite(d.database_bytes) && d.database_bytes > 0 && Number.isFinite(d.quota_bytes) && d.quota_bytes > 0;
  const comparison = valid && d ? quotaComparison(d.database_bytes,d.quota_bytes,d.resources?.cluster_bytes,verifiedPlan) : null;
  const percent = comparison?.percent ?? null;
  const { level, estimateWarning } = quotaPresentation(comparison,d?.resources?.read_only);
  const tables = valid && d ? [...d.top_tables].sort((a,b) => b.total_bytes - a.total_bytes).slice(0, 8) : [];
  return <article className={styles.panel}><header className={styles.heading}><ServerIcon/><div className={styles.grow}><h3>{name}</h3><small>{region} · PostgreSQL</small></div><Badge level={level} language={language}/></header>
    <div className={styles.capacity}><div className={styles.gauge} data-level={comparison?.estimate && level !== "critical" ? "unknown" : level} style={{background: percent === null ? undefined : `conic-gradient(var(--severity) ${Math.min(100, percent)}%, #23344b 0)`}}><div><strong>{percent === null ? "—" : percent.toFixed(1) + "%"}</strong><small>{comparison?.estimate ? (th ? "ประมาณการ" : "Estimate") : (th ? "ใช้พื้นที่" : "Used")}</small></div></div><div><h4>{th ? "ความจุฐานข้อมูล" : "Database capacity"}</h4><strong>{valid && d ? mib(d.database_bytes) + (comparison ? " / " + mib(d.quota_bytes) + " MiB" : " MiB · "+(th?"ไม่ยืนยันโควตา":"quota unverified")) : "—"}</strong><p>{comparison?.estimate ? (th ? "ส่วนต่างโควตาโดยประมาณ (ไม่ใช่ Disk ว่าง)" : "Estimated quota headroom (not free disk)") : (th ? "คงเหลือตามโควตา" : "Quota remaining")}: {comparison ? mib(comparison.remaining) + " MiB" : "—"}</p>{comparison?.estimate && <small>{d?.resources?.cluster_bytes == null ? (th?"ขนาดฐานข้อมูลปัจจุบันเท่านั้น · อาจต่ำกว่าขนาดรวมจริง":"Current database only · may understate cluster usage") : (th?"ขนาดฐานข้อมูลรวม":"Cluster database size")} · {th?"เทียบโควตา Free ที่กำหนด ไม่ใช่ Billing จริง":"Configured Free quota comparison, not live billing"}</small>}{estimateWarning && <p role="status">{th?"คำเตือน: ค่าประมาณถึง 90% ของโควตาอ้างอิงแล้ว โปรดตรวจสอบโควตาจริง":"Warning: estimate has reached 90% of reference quota; verify actual quota"}</p>}<small>{th ? "อัปเดต" : "Checked"}: <Stamp value={valid && d ? d.checked_at : null} language={language}/></small></div></div>
    <div className={styles.stats}><div><small>{th ? "การเชื่อมต่อ (ทั้งหมด / Max หรือ Active)" : "Connections (total / max or active)"}</small><strong>{valid && d ? d.resources?.cluster_connections != null && d.resources.max_connections != null ? d.resources.cluster_connections + " / " + d.resources.max_connections : d.connections_total + " / " + d.connections_active : "—"}</strong></div><div><small>Control Plane latency</small><strong>{!stale && source?.ready && source.duration_ms !== null ? source.duration_ms + " ms" : "—"}</strong></div></div>
    <div className={styles.summaryActions}><small>{tables.length ? (th ? "ตารางใหญ่สุด: " : "Largest: ")+tables[0].table+" · "+mib(tables[0].total_bytes)+" MiB" : (th?"ไม่มีข้อมูลตาราง":"No table data")}</small>
      <DetailDialog title={name+" · "+(th?"รายละเอียดฐานข้อมูล":"Database details")} language={language} trigger={th?"ดูรายละเอียด":"Details"}>
        <ResourceDetail reading={d?.resources ?? null} language={language} observedAt={observedAt}/>
        <HostDetail reading={host} language={language} observedAt={hostObservedAt}/>
        <h4>{th ? "อันดับตารางที่ใช้พื้นที่สูงสุด" : "Largest tables"}</h4>
        {tables.length ? tables.map(t => <div className={styles.tableRow} key={t.schema+"."+t.table}><div><span>{t.schema}.{t.table}</span><b>{mib(t.total_bytes)} MiB</b></div><div className={styles.track}><span style={{width: Math.min(100,t.total_bytes/Math.max(1,tables[0].total_bytes)*100)+"%"}}/></div><small>{th?"จำนวนแถวโดยประมาณ":"Estimated rows"}: {t.estimated_rows.toLocaleString()}</small></div>) : <p>{th?"ยังไม่มีข้อมูลที่ยืนยันได้":"Verified data unavailable"}</p>}
      </DetailDialog>
    </div>
  </article>;
}
export function ServerMonitorConsole({ language }: { language: Language }) {
  const th = language === "th";
  const { data, failed, loading, refresh, observedAt } = usePoll<Overview>("/api/it-admin/v1/dashboard");
  const management=usePoll<ManagementReading>("/api/it-admin/v1/server-monitor/management");
  const plan=!management.failed&&isFreshReading(management.data?.planCheckedAt,management.observedAt)?management.data?.plan:null;
  const [rate,setRate] = useState("33");
  const [projects,setProjects] = useState(2);
  const estimate = 25 + Math.max(0, projects*10-10);
  const fx = Number(rate);
  return <div className={styles.console}><header className={styles.hero}><ServerIcon/><div className={styles.grow}><h2>Server Monitor</h2><p>{th ? "เฝ้าระวังโครงสร้างพื้นฐาน CPI · ข้อมูลจาก Control Plane" : "CPI infrastructure monitoring · Control Plane data"}</p></div><button type="button" disabled={loading} onClick={() => void refresh()}>{th ? "รีเฟรชฐานข้อมูล" : "Refresh database"}</button></header>
    <div className={styles.summaryActions}><small>{th?"เกณฑ์ความเสี่ยง CPI":"CPI risk thresholds"}</small><DetailDialog title={th?"ความหมายของสีสถานะ":"Status legend"} language={language} trigger={th?"ความหมายสี":"Status legend"}><div className={styles.legend}>{(["normal","watch","warning","critical","unknown"] as const).map((l,i)=><span key={l}><Badge level={l} language={language}/> {["0–59%","60–74%","75–89%","≥90%","—"][i]}</span>)}</div></DetailDialog></div>
    {failed && <p role="alert">{th ? "ข้อมูลล่าสุดไม่พร้อม ไม่แสดงสถานะปกติจากข้อมูลเก่า" : "Latest metrics unavailable; old readings are not shown as healthy."}</p>}
    <p className={styles.muted}>{th ? "โควตาตามค่า Free ที่กำหนดใน Control Plane ไม่ใช่การตรวจ Billing แบบสด · เกณฑ์แจ้งเตือนของ CPI" : "Configured Free quota, not live billing · CPI alert thresholds"}</p>
    <div className={styles.grid}><ProjectCard host={!management.failed?management.data?.projects.find(p=>p.name==="CpiPOS-001"):undefined} hostObservedAt={management.observedAt} verifiedPlan={plan} name="CpiPOS-001" region="Mumbai · ap-south-1" source={data?.databases.business} stale={failed || !isFreshReading(data?.checked_at, observedAt)} observedAt={observedAt} language={language}/><ProjectCard host={!management.failed?management.data?.projects.find(p=>p.name==="CpiPOS-Communications"):undefined} hostObservedAt={management.observedAt} verifiedPlan={plan} name="CpiPOS-Communications" region="Singapore · ap-southeast-1" source={data?.databases.operational} stale={failed || !isFreshReading(data?.checked_at, observedAt)} observedAt={observedAt} language={language}/></div>
    <ProviderStatusPanel language={language}/>
    <section className={styles.panel}><h3>{th ? "ประมาณการค่าเซิร์ฟเวอร์" : "Server cost estimate"}</h3><p>{th ? "Supabase Pro · สมมติ Compute Micro $10/โปรเจกต์ · ไม่ใช่ใบแจ้งหนี้จริง" : "Supabase Pro · assumes Micro $10/project · not an invoice"}</p><p>{th?"แพ็กเกจที่ยืนยันจาก API":"Verified plan"}: <strong>{plan??"—"}</strong> · {th?"ยอดเรียกเก็บจริงยังไม่เชื่อม":"Actual invoice not connected"}</p><div className={styles.stats}><div><small>Pro / month</small><strong>${estimate}</strong></div><div><small>THB / month</small><strong>{fx > 0 && Number.isFinite(fx) ? (estimate*fx).toLocaleString("th-TH",{maximumFractionDigits:2}) : "—"}</strong></div></div><DetailDialog title={th?"รายละเอียดและประมาณการค่าเซิร์ฟเวอร์":"Cost breakdown & estimate"} language={language} trigger={th?"คำนวณ / ดูรายละเอียด":"Calculate / details"}><div className={styles.inputs}><label>{th ? "จำนวนโปรเจกต์" : "Projects"}<select value={projects} onChange={e=>setProjects(Number(e.target.value))}>{[1,2,3,4,5].map(n=><option key={n}>{n}</option>)}</select></label><label>THB / USD<input type="number" min="1" max="200" step="0.1" value={rate} onChange={e=>setRate(e.target.value)}/></label></div>
    <div className={styles.costRow}><span>1. Pro subscription</span><b>$25</b></div><div className={styles.costRow}><span>2. Compute ({projects} × $10)</span><b>${projects*10}</b></div><div className={styles.costRow}><span>3. Compute credit</span><b>−$10</b></div><p className={styles.muted}>{th ? "ไม่รวมภาษี ค่าเกินโควตา และค่าใช้บริการอื่น · ยังไม่เชื่อมยอดเรียกเก็บจริง" : "Excludes tax, overage and other services · actual billing not connected yet."}</p><a href="https://supabase.com/pricing" target="_blank" rel="noreferrer">Supabase Pricing</a></DetailDialog></section>
  </div>;
}
