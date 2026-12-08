"use client";
import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { Language } from "@/lib/i18n";
import { capacityLevel, providerLevel, isFreshReading, type ProviderStatus, type Severity } from "@/lib/server-monitor-model";
import styles from "./server-monitor-console.module.css";
type Metrics = { database_bytes: number; quota_bytes: number; remaining_bytes: number; usage_percent: number; connections_total: number; connections_active: number; checked_at: string | null; top_tables: { schema: string; table: string; total_bytes: number; estimated_rows: number }[] };
type Source = { ready: boolean; enabled: boolean; data: Metrics | null; duration_ms: number | null };
type Overview = { checked_at: string; quota: { plan: string }; databases: { business: Source; operational: Source } };
const labels = { th: { normal: "ปกติ", watch: "เฝ้าระวัง", warning: "เสี่ยงสูง", critical: "ฉุกเฉิน", unknown: "ไม่ทราบสถานะ" }, en: { normal: "Normal", watch: "Watch", warning: "Warning", critical: "Critical", unknown: "Unknown" } };
function usePoll<T>(url: string, interval = 60_000) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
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
    } catch { setFailed(true); } finally { busy.current = false; setLoading(false); }
  }, [url]);
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, interval);
    return () => window.clearInterval(timer);
  }, [refresh, interval]);
  return { data, failed, loading, refresh };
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
export function ProviderStatusPanel({ language, compact = false }: { language: Language; compact?: boolean }) {
  const th = language === "th";
  const { data, failed, loading, refresh } = usePoll<ProviderStatus[]>("/api/it-admin/v1/server-monitor/providers");
  const unknown = failed || !data;
  const providers = unknown ? [] : data?.map(p => isFreshReading(p.checkedAt) ? p : {...p, level: "unknown" as const, notices: [], description: "Stale provider data"});
  const notices = providers?.flatMap(p => p.notices.map(n => ({ ...n, provider: p.name, url: p.url }))) ?? [];
  const issues = providers?.filter(p => p.level !== "normal").length ?? 0;
  const activeIncidents = notices.filter(n=>n.kind==="incident");
  const scheduled = notices.filter(n=>n.kind==="maintenance");
  return <section className={styles.panel} aria-label={th ? "สถานะผู้ให้บริการ" : "Provider status"}>
    <header className={styles.heading}><div><h3>{th ? "สถานะผู้ให้บริการและประกาศ" : "Provider status & notices"}</h3><small>{th ? "สถานะทั่วโลก · ไม่ใช่การยืนยันผลกระทบ CPI" : "Global status · CPI impact not confirmed"}</small></div>{!compact && <button type="button" disabled={loading} onClick={() => void refresh()}>{th ? "รีเฟรช" : "Refresh"}</button>}</header>
    {unknown ? <p role="status">{loading ? (th ? "กำลังตรวจสอบ..." : "Checking...") : (th ? "ไม่สามารถยืนยันสถานะล่าสุดได้" : "Latest status unavailable")}</p> : <>
      <div className={styles.providerSummary}>{providers?.map(p => <div className={styles.providerMini} key={p.name}><ServerIcon/><strong>{p.name}</strong><Badge level={p.level} language={language}/></div>)}</div>
      <div className={styles.summaryActions}>
        <span role="status">{th ? "เหตุขัดข้อง" : "Incidents"}: {activeIncidents.length} · {th ? "บำรุงรักษา" : "Maintenance"}: {scheduled.length} · {th ? "ต้องตรวจสอบ" : "Review"}: {issues}</span>
        <DetailDialog title={th ? "ประกาศและสถานะผู้ให้บริการ" : "Provider notices & status"} language={language} trigger={th ? "ดูประกาศทั้งหมด" : "View notices"}>
          {providers?.map(p=><div key={p.name} className={styles.provider}><ServerIcon/><div><strong>{p.name}</strong><small>{p.description} · <Stamp value={p.checkedAt} language={language}/></small></div><Badge level={p.level} language={language}/><a href={p.url} target="_blank" rel="noreferrer">{th ? "ต้นทาง" : "Source"}</a></div>)}
          {!notices.length && <p>{th ? "ไม่พบประกาศที่ยังไม่สิ้นสุดจากแหล่งที่อ่านได้" : "No open notices from available feeds."}</p>}
          {[...activeIncidents,...scheduled].map(n => <article key={n.provider+n.kind+n.id} className={styles.notice}><Badge level={n.kind==="maintenance"?"watch":providerLevel(n.impact)} language={language}/><div><strong>{n.provider} · {n.kind==="maintenance"?"Maintenance":"Incident"} · {n.name}</strong><small>{n.status} · <Stamp value={n.startsAt||n.updatedAt} language={language}/> {n.endsAt && <>– <Stamp value={n.endsAt} language={language}/></>}</small><p className={styles.detail}>{n.detail}</p></div><a href={n.url} target="_blank" rel="noreferrer">{th?"ต้นทาง":"Source"}</a></article>)}
        </DetailDialog>
        {compact && <Link href="/it-admin/server-monitor">{th?"ดู Server Monitor":"Server Monitor"}</Link>}
      </div>
    </>}
  </section>;
}
function ProjectCard({ name, region, source, language, stale }: { name: string; region: string; source: Source | undefined; language: Language; stale: boolean }) {
  const th = language === "th", d = !stale && source?.ready && isFreshReading(source.data?.checked_at) ? source.data : null;
  const valid = d && Number.isFinite(d.database_bytes) && d.database_bytes > 0 && Number.isFinite(d.quota_bytes) && d.quota_bytes > 0;
  const percent = valid && d ? d.database_bytes / d.quota_bytes * 100 : null;
  const level = capacityLevel(percent);
  const tables = valid && d ? [...d.top_tables].sort((a,b) => b.total_bytes - a.total_bytes).slice(0, 8) : [];
  return <article className={styles.panel}><header className={styles.heading}><ServerIcon/><div className={styles.grow}><h3>{name}</h3><small>{region} · PostgreSQL</small></div><Badge level={level} language={language}/></header>
    <div className={styles.capacity}><div className={styles.gauge} data-level={level} style={{background: percent === null ? undefined : `conic-gradient(var(--severity) ${Math.min(100, percent)}%, #23344b 0)`}}><div><strong>{percent === null ? "—" : percent.toFixed(1) + "%"}</strong><small>{th ? "ใช้พื้นที่" : "Used"}</small></div></div><div><h4>{th ? "ความจุฐานข้อมูล" : "Database capacity"}</h4><strong>{valid && d ? mib(d.database_bytes) + " / " + mib(d.quota_bytes) + " MiB" : "—"}</strong><p>{th ? "คงเหลือ" : "Remaining"}: {valid && d ? mib(Math.max(0,d.quota_bytes-d.database_bytes)) + " MiB" : "—"}</p><small>{th ? "อัปเดต" : "Checked"}: <Stamp value={valid && d ? d.checked_at : null} language={language}/></small></div></div>
    <div className={styles.stats}><div><small>{th ? "การเชื่อมต่อทั้งหมด / Active" : "Connections / active"}</small><strong>{valid && d ? d.connections_total + " / " + d.connections_active : "—"}</strong></div><div><small>Control Plane latency</small><strong>{!stale && source?.ready && source.duration_ms !== null ? source.duration_ms + " ms" : "—"}</strong></div></div>
    <div className={styles.summaryActions}><small>{tables.length ? (th ? "ตารางใหญ่สุด: " : "Largest: ")+tables[0].table+" · "+mib(tables[0].total_bytes)+" MiB" : (th?"ไม่มีข้อมูลตาราง":"No table data")}</small>
      <DetailDialog title={name+" · "+(th?"รายละเอียดฐานข้อมูล":"Database details")} language={language} trigger={th?"ดูรายละเอียด":"Details"}>
        <h4>{th ? "อันดับตารางที่ใช้พื้นที่สูงสุด" : "Largest tables"}</h4>
        {tables.length ? tables.map(t => <div className={styles.tableRow} key={t.schema+"."+t.table}><div><span>{t.schema}.{t.table}</span><b>{mib(t.total_bytes)} MiB</b></div><div className={styles.track}><span style={{width: Math.min(100,t.total_bytes/Math.max(1,tables[0].total_bytes)*100)+"%"}}/></div><small>{th?"จำนวนแถวโดยประมาณ":"Estimated rows"}: {t.estimated_rows.toLocaleString()}</small></div>) : <p>{th?"ยังไม่มีข้อมูลที่ยืนยันได้":"Verified data unavailable"}</p>}
      </DetailDialog>
    </div>
  </article>;
}
export function ServerMonitorConsole({ language }: { language: Language }) {
  const th = language === "th";
  const { data, failed, loading, refresh } = usePoll<Overview>("/api/it-admin/v1/dashboard");
  const [rate,setRate] = useState("33");
  const [projects,setProjects] = useState(2);
  const estimate = 25 + Math.max(0, projects*10-10);
  const fx = Number(rate);
  return <div className={styles.console}><header className={styles.hero}><ServerIcon/><div className={styles.grow}><h2>Server Monitor</h2><p>{th ? "เฝ้าระวังโครงสร้างพื้นฐาน CPI · ข้อมูลจาก Control Plane" : "CPI infrastructure monitoring · Control Plane data"}</p></div><button type="button" disabled={loading} onClick={() => void refresh()}>{th ? "รีเฟรชฐานข้อมูล" : "Refresh database"}</button></header>
    <div className={styles.summaryActions}><small>{th?"เกณฑ์ความเสี่ยง CPI":"CPI risk thresholds"}</small><DetailDialog title={th?"ความหมายของสีสถานะ":"Status legend"} language={language} trigger={th?"ความหมายสี":"Status legend"}><div className={styles.legend}>{(["normal","watch","warning","critical","unknown"] as const).map((l,i)=><span key={l}><Badge level={l} language={language}/> {["0–59%","60–74%","75–89%","≥90%","—"][i]}</span>)}</div></DetailDialog></div>
    {failed && <p role="alert">{th ? "ข้อมูลล่าสุดไม่พร้อม ไม่แสดงสถานะปกติจากข้อมูลเก่า" : "Latest metrics unavailable; old readings are not shown as healthy."}</p>}
    <p className={styles.muted}>{th ? "โควตาตามค่า Free ที่กำหนดใน Control Plane ไม่ใช่การตรวจ Billing แบบสด · เกณฑ์แจ้งเตือนของ CPI" : "Configured Free quota, not live billing · CPI alert thresholds"}</p>
    <div className={styles.grid}><ProjectCard name="CpiPOS-001" region="Mumbai · ap-south-1" source={data?.databases.business} stale={failed || !isFreshReading(data?.checked_at)} language={language}/><ProjectCard name="CpiPOS-Communications" region="Singapore · ap-southeast-1" source={data?.databases.operational} stale={failed} language={language}/></div>
    <ProviderStatusPanel language={language}/>
    <section className={styles.panel}><h3>{th ? "ประมาณการค่าเซิร์ฟเวอร์" : "Server cost estimate"}</h3><p>{th ? "Supabase Pro · สมมติ Compute Micro $10/โปรเจกต์ · ไม่ใช่ใบแจ้งหนี้จริง" : "Supabase Pro · assumes Micro $10/project · not an invoice"}</p><div className={styles.stats}><div><small>Pro / month</small><strong>${estimate}</strong></div><div><small>THB / month</small><strong>{fx > 0 && Number.isFinite(fx) ? (estimate*fx).toLocaleString("th-TH",{maximumFractionDigits:2}) : "—"}</strong></div></div><DetailDialog title={th?"รายละเอียดและประมาณการค่าเซิร์ฟเวอร์":"Cost breakdown & estimate"} language={language} trigger={th?"คำนวณ / ดูรายละเอียด":"Calculate / details"}><div className={styles.inputs}><label>{th ? "จำนวนโปรเจกต์" : "Projects"}<select value={projects} onChange={e=>setProjects(Number(e.target.value))}>{[1,2,3,4,5].map(n=><option key={n}>{n}</option>)}</select></label><label>THB / USD<input type="number" min="1" max="200" step="0.1" value={rate} onChange={e=>setRate(e.target.value)}/></label></div>
    <div className={styles.costRow}><span>1. Pro subscription</span><b>$25</b></div><div className={styles.costRow}><span>2. Compute ({projects} × $10)</span><b>${projects*10}</b></div><div className={styles.costRow}><span>3. Compute credit</span><b>−$10</b></div><p className={styles.muted}>{th ? "ไม่รวมภาษี ค่าเกินโควตา และค่าใช้บริการอื่น · ยังไม่เชื่อม Billing API, Storage, CPU/RAM, Disk I/O หรือประวัติแนวโน้ม" : "Excludes tax, overage and other services · billing API, storage, CPU/RAM, disk I/O and historical trends not connected yet."}</p><a href="https://supabase.com/pricing" target="_blank" rel="noreferrer">Supabase Pricing</a></DetailDialog></section>
  </div>;
}
