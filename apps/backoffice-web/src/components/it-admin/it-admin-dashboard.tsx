"use client";

import Link from "next/link";
import { ProviderStatusPanel } from "./server-monitor-console";
import { capacityLevel, isFreshReading } from "@/lib/server-monitor-model";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Language } from "@/lib/i18n";
import styles from "./it-admin-dashboard.module.css";

type ApiEnvelope<T> = {
  data: T | null;
  error: { code?: string; message?: string } | null;
};

type DatabaseTopTable = {
  schema: string;
  table: string;
  estimated_rows: number;
  total_bytes: number;
};

type DatabaseMetrics = {
  database_bytes: number;
  quota_bytes: number;
  remaining_bytes: number;
  usage_percent: number;
  estimated_rows: number;
  user_tables: number;
  connections_total: number;
  connections_active: number;
  top_tables: DatabaseTopTable[];
  checked_at: string | null;
};

type StorePresence = {
  tenant_id: string;
  code: string;
  name: string;
  is_active: boolean;
  total_devices: number;
  online_devices: number;
  latest_seen_at: string | null;
};

type SourceState<T> = {
  enabled: boolean;
  ready: boolean;
  data: T | null;
  error_code: string | null;
  duration_ms: number | null;
};

type DashboardPayload = {
  status: "ready" | "degraded";
  checked_at: string;
  online_window_minutes: number;
  topology: {
    mode: "single_pos_database" | "dual_plane";
    active_database_count: number;
    reserved_database_count: number;
    operational_plane_enabled: boolean;
    authoritative_plane: "CpiPOS-001";
  };
  quota: {
    plan: "free";
    database_quota_bytes: number;
    source: string;
  };
  stores: {
    total: number | null;
    open: number | null;
    closed: number | null;
    online: number | null;
    presence: StorePresence[] | null;
  };
  devices: {
    total: number | null;
    online: number | null;
    latest_seen_at: string | null;
  };
  data: {
    estimated_rows_total: number | null;
    user_tables_total: number | null;
  };
  databases: {
    business: SourceState<DatabaseMetrics>;
    operational: SourceState<DatabaseMetrics>;
  };
  api: {
    business_plane_ready: boolean;
    operational_plane_enabled: boolean;
    operational_plane_ready: boolean;
    active_planes_total: number;
    active_planes_ready: number;
    business_latency_ms: number | null;
    operational_latency_ms: number | null;
    recent_errors_60m: {
      total: number | null;
      http_4xx: number | null;
      http_5xx: number | null;
      top_routes: Array<{ route: string; count: number }>;
    };
  };
  operations: {
    open_incidents: number | null;
    critical_incidents: number | null;
    pending_commands: number | null;
  };
  degraded_sources: string[];
};

type ModalKind = "stores" | "devices" | "data" | "databases" | "api" | null;
type PresenceFilter = "all" | "online" | "offline";

const copy = {
  th: {
    title: "ภาพรวมระบบ",
    subtitle: "ข้อมูลสดจาก CpiPOS-001 และ CpiPOS-Communications ผ่าน IT Control Plane",
    ready: "ระบบฐานข้อมูลเชื่อมต่อปกติ",
    degraded: "ฐานข้อมูลบางส่วนต้องตรวจสอบ",
    refresh: "รีเฟรช",
    refreshing: "กำลังอัปเดต",
    updated: "อัปเดต",
    stores: "ร้านค้าทั้งหมด",
    open: "เปิด",
    closed: "ปิด",
    online: "ออนไลน์",
    devices: "อุปกรณ์ออนไลน์",
    rows: "ข้อมูลทั้งหมด",
    rowsHint: "ประมาณจำนวนแถวจาก PostgreSQL statistics",
    tables: "ตาราง",
    businessDb: "CpiPOS-001",
    businessRole: "POS / Business / Device / MDM Authority",
    operationalDb: "CpiPOS-Communications",
    operationalRole: "Support Chat / Notifications / Communications",
    used: "ใช้แล้ว",
    remaining: "คงเหลือ",
    api: "POS Control Plane",
    connected: "เชื่อมต่อ",
    partial: "ต้องตรวจสอบ",
    view: "ดูรายละเอียด",
    storeStatus: "สถานะร้านค้า",
    storeStatusDesc: "ร้านออนไลน์ = มีอุปกรณ์ส่ง last_seen ภายในช่วงเวลาที่กำหนด",
    databaseUsage: "การใช้พื้นที่ฐานข้อมูล",
    databaseUsageDesc: "วัดพื้นที่ CpiPOS-001 และ CpiPOS-Communications แยกจากกันแบบสด",
    apiHealth: "การเชื่อมต่อและการวัดค่า",
    apiHealthDesc: "Response time จาก IT Server ไปยังฐาน POS หลักและฐาน Communications",
    businessPlane: "CpiPOS-001 API",
    operationalPlane: "CpiPOS-Communications API",
    response: "ตอบกลับ",
    errors60: "API errors · 60 นาที",
    serverErrors: "5xx",
    incidents: "Device health alerts",
    commands: "Remote command รอดำเนินการ",
    detailsStores: "รายละเอียดร้านค้า",
    detailsDevices: "รายละเอียดอุปกรณ์ออนไลน์",
    presenceTitle: "สถานะการเชื่อมต่อรายร้าน",
    presenceSearch: "ค้นหาชื่อร้านหรือรหัสร้าน",
    presenceAll: "ทั้งหมด",
    presenceOnline: "ออนไลน์",
    presenceOffline: "ออฟไลน์",
    presenceStatus: "สถานะ",
    presenceDeviceCount: "อุปกรณ์ออนไลน์ / ทั้งหมด",
    presenceUnavailable: "ยังไม่สามารถโหลดรายชื่อร้านได้ กรุณารีเฟรชเพื่อตรวจสอบอีกครั้ง",
    presenceNoMatches: "ไม่พบร้านค้าตามตัวกรองที่เลือก",
    presenceNoDevices: "ยังไม่มีอุปกรณ์ลงทะเบียน",
    detailsData: "รายละเอียดข้อมูล",
    detailsDatabases: "รายละเอียดฐานข้อมูล",
    detailsApi: "รายละเอียด API / Operations",
    totalRows: "จำนวนแถวโดยประมาณ",
    totalTables: "จำนวนตาราง",
    connections: "Database connections",
    activeConnections: "Active",
    topTables: "ตารางที่ใช้พื้นที่มาก",
    onlineWindow: "นิยามออนไลน์",
    latestSeen: "อุปกรณ์ seen ล่าสุด",
    noTelemetry: "ยังไม่มี telemetry ล่าสุดในช่วงออนไลน์",
    dataNote: "จำนวนแถวเป็นค่าประมาณจาก PostgreSQL live statistics เพื่อหลีกเลี่ยง COUNT(*) ทุกตารางบน Production",
    quotaNote: "โควตา 500 MB อ้างอิงแผน Supabase Free ที่ตรวจยืนยันปัจจุบัน หากเปลี่ยนแผนต้องอัปเดต quota source",
    degradedSources: "แหล่งข้อมูลที่ยังไม่พร้อม",
    none: "ไม่มี",
    close: "ปิด",
    loading: "กำลังโหลดข้อมูล Dashboard...",
    loadError: "โหลด Dashboard ไม่สำเร็จ",
    retry: "ลองใหม่",
    manageStores: "จัดการร้านค้า",
    monitoring: "Monitoring",
    topology: "โครงสร้างฐานข้อมูล",
    activeDatabase: "ฐานที่ใช้งานจริง",
    reservedDatabase: "ฐานสำรองสำหรับระบบอื่น",
    reservedNote: "ยังไม่มีฐานข้อมูลเพิ่มเติมที่เปิดใช้ใน Dashboard"
  },
  en: {
    title: "System overview",
    subtitle: "Live data from CpiPOS-001 and CpiPOS-Communications through the IT Control Plane",
    ready: "Database control plane healthy",
    degraded: "One or more database sources need attention",
    refresh: "Refresh",
    refreshing: "Refreshing",
    updated: "Updated",
    stores: "Total stores",
    open: "Open",
    closed: "Closed",
    online: "Online",
    devices: "Online devices",
    rows: "Total data",
    rowsHint: "Estimated rows from PostgreSQL statistics",
    tables: "tables",
    businessDb: "CpiPOS-001",
    businessRole: "POS / Business / Device / MDM Authority",
    operationalDb: "CpiPOS-Communications",
    operationalRole: "Support Chat / Notifications / Communications",
    used: "Used",
    remaining: "Remaining",
    api: "POS Control Plane",
    connected: "Connected",
    partial: "Needs attention",
    view: "View details",
    storeStatus: "Store status",
    storeStatusDesc: "Online means at least one device reported last_seen within the configured window",
    databaseUsage: "Database usage",
    databaseUsageDesc: "Live usage for CpiPOS-001 and CpiPOS-Communications, measured separately",
    apiHealth: "Connectivity and measurements",
    apiHealthDesc: "IT Server response time to the primary POS and Communications database planes",
    businessPlane: "CpiPOS-001 API",
    operationalPlane: "CpiPOS-Communications API",
    response: "Response",
    errors60: "API errors · 60 min",
    serverErrors: "5xx",
    incidents: "Device health alerts",
    commands: "Pending remote commands",
    detailsStores: "Store details",
    detailsDevices: "Online device details",
    presenceTitle: "Connectivity by store",
    presenceSearch: "Search by store name or code",
    presenceAll: "All",
    presenceOnline: "Online",
    presenceOffline: "Offline",
    presenceStatus: "Status",
    presenceDeviceCount: "Online / all devices",
    presenceUnavailable: "Store directory is unavailable; refresh to try again",
    presenceNoMatches: "No stores match the selected filter",
    presenceNoDevices: "No registered devices",
    detailsData: "Data details",
    detailsDatabases: "Database details",
    detailsApi: "API / Operations details",
    totalRows: "Estimated rows",
    totalTables: "Tables",
    connections: "Database connections",
    activeConnections: "Active",
    topTables: "Largest tables",
    onlineWindow: "Online definition",
    latestSeen: "Latest device seen",
    noTelemetry: "No recent telemetry inside the online window",
    dataNote: "Row counts use PostgreSQL live statistics to avoid running COUNT(*) across every Production table.",
    quotaNote: "The 500 MB quota reflects the currently verified Supabase Free plan. Update the quota source if the plan changes.",
    degradedSources: "Unavailable sources",
    none: "None",
    close: "Close",
    loading: "Loading Dashboard metrics...",
    loadError: "Dashboard failed to load",
    retry: "Retry",
    manageStores: "Manage stores",
    monitoring: "Monitoring",
    topology: "Database topology",
    activeDatabase: "Active database",
    reservedDatabase: "Reserved for another system",
    reservedNote: "No additional reserved database is currently enabled in this dashboard."
  }
} as const;

async function readDashboard(): Promise<DashboardPayload> {
  const response = await fetch("/api/it-admin/v1/dashboard", { cache: "no-store", credentials: "include" });
  const body = (await response.json().catch(() => null)) as ApiEnvelope<DashboardPayload> | null;
  if (!response.ok || !body?.data) {
    throw new Error(body?.error?.message ?? `Dashboard request failed (${response.status}).`);
  }
  return body.data;
}

function formatNumber(value: number | null, language: Language) {
  if (value === null) return "—";
  return new Intl.NumberFormat(language === "th" ? "th-TH" : "en-US", { maximumFractionDigits: 0 }).format(value);
}

function formatBytes(value: number | null) {
  if (value === null) return "—";
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(0)} KB`;
  if (value < 1024 * 1024 * 1024) return `${(value / 1024 / 1024).toFixed(value < 100 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(value / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function formatDate(value: string | null, language: Language) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(language === "th" ? "th-TH" : "en-US", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(date);
}

function percent(value: number | null) {
  if (value === null || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function MiniStatus({ ready, yes, no }: { ready: boolean; yes: string; no: string }) {
  return <span className={`${styles.statusPill} ${ready ? styles.statusReady : styles.statusWarn}`}>{ready ? yes : no}</span>;
}

function StorageRow({ label, role, source }: { label: string; role: string; source: SourceState<DatabaseMetrics> }) {
  const data = source.data;
  return (
    <div className={styles.storageRow}>
      <div className={styles.storageHead}>
        <div>
          <strong>{label}</strong>
          <span>{role}</span>
        </div>
        <b>{data ? `${formatBytes(data.database_bytes)} / ${formatBytes(data.quota_bytes)}` : "—"}</b>
      </div>
      <div className={styles.progressTrack} aria-hidden="true">
        <span style={{ width: `${percent(data?.usage_percent ?? null)}%` }} />
      </div>
      <div className={styles.storageFoot}>
        <span>{data ? `${data.usage_percent.toFixed(1)}%` : source.error_code ?? "unavailable"}</span>
        <span>{data ? formatBytes(data.remaining_bytes) : "—"}</span>
      </div>
    </div>
  );
}

function DatabaseTable({ source, language }: { source: SourceState<DatabaseMetrics>; language: Language }) {
  if (!source.data) return <div className={styles.modalEmpty}>{source.error_code ?? "unavailable"}</div>;
  return (
    <div className={styles.tableWrap}>
      <table className={styles.detailTable}>
        <tbody>
          {source.data.top_tables.map((row) => (
            <tr key={`${row.schema}.${row.table}`}>
              <td><strong>{row.schema}.{row.table}</strong></td>
              <td>{formatNumber(row.estimated_rows, language)}</td>
              <td>{formatBytes(row.total_bytes)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ItAdminDashboard({ language }: { language: Language }) {
  const text = copy[language];
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalKind>(null);
  const [presenceFilter, setPresenceFilter] = useState<PresenceFilter>("all");
  const [presenceSearch, setPresenceSearch] = useState("");

  const load = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      setData(await readDashboard());
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "dashboard_load_failed");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load(true);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (!modal) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setModal(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modal]);

  const storeChart = useMemo(() => {
    const total = data?.stores.total ?? 0;
    const open = data?.stores.open ?? 0;
    const openAngle = total > 0 ? (open / total) * 360 : 0;
    return `conic-gradient(#2f6df6 0deg ${openAngle}deg, #dfe6ef ${openAngle}deg 360deg)`;
  }, [data]);

  if (loading && !data) {
    return <section className={styles.loadingState}><span className={styles.spinner} /><strong>{text.loading}</strong></section>;
  }

  if (error && !data) {
    return (
      <section className={styles.errorState} role="alert">
        <div><strong>{text.loadError}</strong><span>{error}</span></div>
        <button type="button" onClick={() => void load(false)}>{text.retry}</button>
      </section>
    );
  }

  if (!data) return null;

  const filteredPresence = (data.stores.presence ?? []).filter((store) => {
    const online = store.online_devices > 0;
    if (presenceFilter === "online" && !online) return false;
    if (presenceFilter === "offline" && online) return false;
    const search = presenceSearch.trim().toLocaleLowerCase();
    return !search || store.name.toLocaleLowerCase().includes(search) || store.code.toLocaleLowerCase().includes(search);
  });
  const businessDb = data.databases.business.data;
  const operationalDb = data.databases.operational.data;
  const operationalEnabled = data.topology.operational_plane_enabled;

  return (
    <div className={styles.dashboard}>
      <header className={styles.dashboardHeader}>
        <div className={styles.dashboardHeading}>
          <h2>{text.title}</h2>
          <p>{text.subtitle}</p>
        </div>
        <div className={styles.dashboardHeaderActions}>
          <div className={styles.headerStatus}>
            <MiniStatus ready={data.status === "ready"} yes={text.ready} no={text.degraded} />
            <span>{text.updated}: {formatDate(data.checked_at, language)}</span>
          </div>
          <div className={styles.headerActionRow}>
            <Link className={styles.headerLink} href="/it-admin/tenants">{text.manageStores}</Link>
            <Link className={styles.headerLink} href="/it-admin/monitoring">{text.monitoring}</Link>
            <Link className={styles.headerLink} href="/it-admin/server-monitor">{language === "th" ? "Server Monitor" : "Server Monitor"}</Link>
            <button type="button" className={styles.refreshButton} onClick={() => void load(true)} disabled={refreshing}>
              {refreshing ? text.refreshing : text.refresh}
            </button>
          </div>
        </div>
      </header>

      {error ? <div className={styles.inlineWarning}>{error}</div> : null}
      {[{name: text.businessDb, source: data.databases.business}, {name: text.operationalDb, source: data.databases.operational}].filter(({source}) => source.enabled && (!source.ready || !source.data || !isFreshReading(source.data.checked_at) || capacityLevel(source.data.usage_percent) !== "normal")).map(({name, source}) => <div key={name} className={styles.inlineWarning} role="alert">{name}: {source.ready && source.data && isFreshReading(source.data.checked_at) ? `${source.data.usage_percent.toFixed(1)}%` : (language === "th" ? "ตรวจสอบข้อมูลไม่ได้" : "Data unavailable")} · <Link href="/it-admin/server-monitor">{language === "th" ? "ตรวจสอบความจุ" : "Inspect capacity"}</Link></div>)}

      <ProviderStatusPanel language={language} compact />
      <section className={styles.metricGrid}>
        <button type="button" className={styles.metricCard} onClick={() => setModal("stores")}>
          <span>{text.stores}</span>
          <strong>{formatNumber(data.stores.total, language)}</strong>
          <small>{text.open} {formatNumber(data.stores.open, language)} · {text.closed} {formatNumber(data.stores.closed, language)} · {text.online} {formatNumber(data.stores.online, language)}</small>
        </button>
        <button type="button" className={styles.metricCard} onClick={() => setModal("devices")}>
          <span>{text.devices}</span>
          <strong>{formatNumber(data.devices.online, language)} <em>/ {formatNumber(data.devices.total, language)}</em></strong>
          <small>{data.devices.latest_seen_at ? formatDate(data.devices.latest_seen_at, language) : text.noTelemetry}</small>
        </button>
        <button type="button" className={styles.metricCard} onClick={() => setModal("data")}>
          <span>{text.rows}</span>
          <strong>{formatNumber(data.data.estimated_rows_total, language)}</strong>
          <small>{formatNumber(data.data.user_tables_total, language)} {text.tables} · {text.rowsHint}</small>
        </button>
        <button type="button" className={styles.metricCard} onClick={() => setModal("databases")}>
          <span>{text.businessDb}</span>
          <strong>{formatBytes(businessDb?.database_bytes ?? null)}</strong>
          <small>{text.remaining} {formatBytes(businessDb?.remaining_bytes ?? null)}</small>
        </button>
        <button type="button" className={styles.metricCard} onClick={() => setModal("databases")}>
          <span>{text.topology}</span>
          <strong>{data.topology.active_database_count} Active</strong>
          <small>{operationalEnabled ? `${text.businessDb} · ${text.operationalDb}` : `${text.businessDb} · ${data.topology.reserved_database_count} Reserved`}</small>
        </button>
        <button type="button" className={styles.metricCard} onClick={() => setModal("api")}>
          <span>{text.api}</span>
          <strong>{data.api.active_planes_ready}/{data.api.active_planes_total}</strong>
          <small>{data.api.recent_errors_60m.http_5xx ?? "—"} {text.serverErrors} · {data.operations.open_incidents ?? "—"} alerts</small>
        </button>
      </section>

      <section className={styles.contentGrid}>
        <article className={styles.panel}>
          <div className={styles.panelHeader}>
            <div><h3>{text.storeStatus}</h3><p>{text.storeStatusDesc}</p></div>
            <button type="button" onClick={() => setModal("stores")}>{text.view}</button>
          </div>
          <div className={styles.storeVisual}>
            <div className={styles.donut} style={{ background: storeChart }}>
              <div><strong>{formatNumber(data.stores.online, language)}</strong><span>{text.online}</span></div>
            </div>
            <div className={styles.legend}>
              <div><span className={styles.legendOpen} /><b>{text.open}</b><strong>{formatNumber(data.stores.open, language)}</strong></div>
              <div><span className={styles.legendClosed} /><b>{text.closed}</b><strong>{formatNumber(data.stores.closed, language)}</strong></div>
              <div><span className={styles.legendOnline} /><b>{text.online}</b><strong>{formatNumber(data.stores.online, language)}</strong></div>
            </div>
          </div>
        </article>

        <article className={styles.panel}>
          <div className={styles.panelHeader}>
            <div><h3>{text.databaseUsage}</h3><p>{text.databaseUsageDesc}</p></div>
            <button type="button" onClick={() => setModal("databases")}>{text.view}</button>
          </div>
          <div className={styles.storageList}>
            <StorageRow label={text.businessDb} role={text.businessRole} source={data.databases.business} />
            {operationalEnabled ? <StorageRow label={text.operationalDb} role={text.operationalRole} source={data.databases.operational} /> : (
              <div className={styles.infoBox}><strong>{text.reservedDatabase}</strong><span>{text.reservedNote}</span></div>
            )}
          </div>
        </article>
      </section>

      <section className={styles.apiPanel}>
        <div className={styles.panelHeader}>
          <div><h3>{text.apiHealth}</h3><p>{text.apiHealthDesc}</p></div>
          <button type="button" onClick={() => setModal("api")}>{text.view}</button>
        </div>
        <div className={styles.apiGrid}>
          <div className={styles.apiRow}>
            <span className={`${styles.apiDot} ${data.api.business_plane_ready ? styles.dotReady : styles.dotWarn}`} />
            <div><strong>{text.businessPlane}</strong><small>{text.response} {data.api.business_latency_ms ?? "—"} ms</small></div>
            <MiniStatus ready={data.api.business_plane_ready} yes={text.connected} no={text.partial} />
          </div>
          {operationalEnabled ? (
            <div className={styles.apiRow}>
              <span className={`${styles.apiDot} ${data.api.operational_plane_ready ? styles.dotReady : styles.dotWarn}`} />
              <div><strong>{text.operationalPlane}</strong><small>{text.response} {data.api.operational_latency_ms ?? "—"} ms</small></div>
              <MiniStatus ready={data.api.operational_plane_ready} yes={text.connected} no={text.partial} />
            </div>
          ) : null}
          <div className={styles.apiStat}><span>{text.errors60}</span><strong>{data.api.recent_errors_60m.total ?? "—"}</strong><small>{data.api.recent_errors_60m.http_5xx ?? "—"} {text.serverErrors}</small></div>
          <div className={styles.apiStat}><span>{text.incidents}</span><strong>{data.operations.open_incidents ?? "—"}</strong><small>{data.operations.critical_incidents ?? "—"} critical</small></div>
          <div className={styles.apiStat}><span>{text.commands}</span><strong>{data.operations.pending_commands ?? "—"}</strong><small>Queued / Picked up / Pending</small></div>
        </div>
      </section>

      {modal ? (
        <div className={styles.modalBackdrop} role="presentation" onMouseDown={() => setModal(null)}>
          <section className={styles.modal} role="dialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
            <header>
              <div>
                <h3>{modal === "stores" ? text.detailsStores : modal === "devices" ? text.detailsDevices : modal === "data" ? text.detailsData : modal === "databases" ? text.detailsDatabases : text.detailsApi}</h3>
                <span>{formatDate(data.checked_at, language)}</span>
              </div>
              <button type="button" aria-label={text.close} onClick={() => setModal(null)}>×</button>
            </header>

            {modal === "stores" || modal === "devices" ? (
              <div className={styles.modalBody}>
                {modal === "stores" ? (
                  <div className={styles.detailCards}>
                    <div><span>{text.stores}</span><strong>{formatNumber(data.stores.total, language)}</strong></div>
                    <div><span>{text.open}</span><strong>{formatNumber(data.stores.open, language)}</strong></div>
                    <div><span>{text.closed}</span><strong>{formatNumber(data.stores.closed, language)}</strong></div>
                    <div><span>{text.online}</span><strong>{formatNumber(data.stores.online, language)}</strong></div>
                  </div>
                ) : (
                  <div className={styles.detailCards}>
                    <div><span>{text.devices}</span><strong>{formatNumber(data.devices.online, language)}</strong><small>{text.presenceOnline}</small></div>
                    <div><span>{text.devices}</span><strong>{formatNumber(data.devices.total, language)}</strong><small>{text.presenceAll}</small></div>
                    <div><span>{text.stores}</span><strong>{formatNumber(data.stores.online, language)}</strong><small>{text.presenceOnline}</small></div>
                    <div><span>{text.stores}</span><strong>{formatNumber(data.stores.total, language)}</strong><small>{text.presenceAll}</small></div>
                  </div>
                )}
                <div className={styles.infoBox}>
                  <strong>{text.onlineWindow}</strong>
                  <span>{data.online_window_minutes} min · {text.storeStatusDesc}</span>
                </div>
                <div className={styles.infoBox}>
                  <strong>{text.latestSeen}</strong>
                  <span>{data.devices.latest_seen_at ? formatDate(data.devices.latest_seen_at, language) : text.noTelemetry}</span>
                </div>
                <section className={styles.presenceSection} aria-label={text.presenceTitle}>
                  <div className={styles.presenceHeading}>
                    <strong>{text.presenceTitle}</strong>
                    <small>{formatNumber(data.stores.presence?.length ?? null, language)} {text.stores}</small>
                  </div>
                  <div className={styles.presenceToolbar}>
                    <input
                      type="search"
                      className={styles.presenceSearch}
                      aria-label={text.presenceSearch}
                      placeholder={text.presenceSearch}
                      value={presenceSearch}
                      onChange={(event) => setPresenceSearch(event.target.value)}
                    />
                    <div className={styles.presenceFilters} role="group" aria-label={text.presenceStatus}>
                      {(["all", "online", "offline"] as const).map((filter) => (
                        <button
                          type="button"
                          key={filter}
                          aria-pressed={presenceFilter === filter}
                          onClick={() => setPresenceFilter(filter)}
                          className={presenceFilter === filter ? styles.presenceFilterActive : undefined}
                        >
                          {filter === "all" ? text.presenceAll : filter === "online" ? text.presenceOnline : text.presenceOffline}
                        </button>
                      ))}
                    </div>
                  </div>
                  {data.stores.presence === null ? (
                    <div className={styles.modalEmpty} role="status">{text.presenceUnavailable}</div>
                  ) : filteredPresence.length === 0 ? (
                    <div className={styles.modalEmpty} role="status">{text.presenceNoMatches}</div>
                  ) : (
                    <div className={styles.tableWrap}>
                      <table className={styles.presenceTable}>
                        <thead>
                          <tr>
                            <th scope="col">{text.stores}</th>
                            <th scope="col">{text.presenceStatus}</th>
                            <th scope="col">{text.presenceDeviceCount}</th>
                            <th scope="col">{text.latestSeen}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredPresence.map((store) => (
                            <tr key={store.tenant_id}>
                              <td>
                                <div className={styles.presenceStoreName}>
                                  <strong>{store.name}</strong>
                                  <small>{store.code || "—"} · {store.is_active ? text.open : text.closed}</small>
                                </div>
                              </td>
                              <td>
                                <span className={store.online_devices > 0 ? styles.presenceOnlineBadge : styles.presenceOfflineBadge}>
                                  {store.online_devices > 0 ? text.presenceOnline : text.presenceOffline}
                                </span>
                              </td>
                              <td>
                                <strong>{formatNumber(store.online_devices, language)} / {formatNumber(store.total_devices, language)}</strong>
                                {store.total_devices === 0 ? <small className={styles.presenceSubtext}>{text.presenceNoDevices}</small> : null}
                              </td>
                              <td><span>{formatDate(store.latest_seen_at, language)}</span></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </div>
            ) : null}

            {modal === "data" ? (
              <div className={styles.modalBody}>
                <div className={styles.detailCards}>
                  <div><span>{text.totalRows}</span><strong>{formatNumber(data.data.estimated_rows_total, language)}</strong></div>
                  <div><span>{text.totalTables}</span><strong>{formatNumber(data.data.user_tables_total, language)}</strong></div>
                  <div><span>{text.businessDb}</span><strong>{formatNumber(businessDb?.estimated_rows ?? null, language)}</strong></div>
                  <div><span>{text.operationalDb}</span><strong>{formatNumber(operationalDb?.estimated_rows ?? null, language)}</strong></div>
                </div>
                <div className={styles.infoBox}><span>{text.dataNote}</span></div>
              </div>
            ) : null}

            {modal === "databases" ? (
              <div className={styles.modalBody}>
                <div className={styles.databaseDetailGrid}>
                  <div className={styles.databaseDetail}>
                    <h4>{text.businessDb}</h4>
                    <StorageRow label={text.businessDb} role={text.businessRole} source={data.databases.business} />
                    <div className={styles.connectionLine}><span>{text.connections}</span><strong>{businessDb?.connections_total ?? "—"}</strong><small>{text.activeConnections} {businessDb?.connections_active ?? "—"}</small></div>
                    <h5>{text.topTables}</h5>
                    <DatabaseTable source={data.databases.business} language={language} />
                  </div>
                  {operationalEnabled ? (
                    <div className={styles.databaseDetail}>
                      <h4>{text.operationalDb}</h4>
                      <StorageRow label={text.operationalDb} role={text.operationalRole} source={data.databases.operational} />
                      <div className={styles.connectionLine}><span>{text.connections}</span><strong>{operationalDb?.connections_total ?? "—"}</strong><small>{text.activeConnections} {operationalDb?.connections_active ?? "—"}</small></div>
                      <h5>{text.topTables}</h5>
                      <DatabaseTable source={data.databases.operational} language={language} />
                    </div>
                  ) : null}
                </div>
                {!operationalEnabled ? <div className={styles.infoBox}><strong>{text.reservedDatabase}</strong><span>{text.reservedNote}</span></div> : null}
                <div className={styles.infoBox}><span>{text.quotaNote}</span></div>
              </div>
            ) : null}

            {modal === "api" ? (
              <div className={styles.modalBody}>
                <div className={styles.detailCards}>
                  <div><span>{text.businessPlane}</span><strong>{data.api.business_plane_ready ? "OK" : "—"}</strong><small>{data.api.business_latency_ms ?? "—"} ms</small></div>
                  <div><span>{text.api}</span><strong>{data.api.active_planes_ready}/{data.api.active_planes_total}</strong><small>{data.topology.mode}</small></div>
                  <div><span>{text.errors60}</span><strong>{data.api.recent_errors_60m.total ?? "—"}</strong><small>4xx {data.api.recent_errors_60m.http_4xx ?? "—"} · 5xx {data.api.recent_errors_60m.http_5xx ?? "—"}</small></div>
                  <div><span>{text.incidents}</span><strong>{data.operations.open_incidents ?? "—"}</strong><small>{data.operations.critical_incidents ?? "—"} critical</small></div>
                </div>
                {data.api.recent_errors_60m.top_routes.length ? (
                  <div className={styles.routeList}>{data.api.recent_errors_60m.top_routes.map((route) => <div key={route.route}><code>{route.route}</code><strong>{route.count}</strong></div>)}</div>
                ) : null}
                {!operationalEnabled ? <div className={styles.infoBox}><strong>{text.reservedDatabase}</strong><span>{text.reservedNote}</span></div> : null}
                <div className={styles.infoBox}><strong>{text.degradedSources}</strong><span>{data.degraded_sources.length ? data.degraded_sources.join(" · ") : text.none}</span></div>
              </div>
            ) : null}
          </section>
        </div>
      ) : null}
    </div>
  );
}
