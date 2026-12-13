export type Severity = "normal" | "watch" | "warning" | "critical" | "unknown";
export function capacityLevel(percent: number | null): Severity {
  if (percent === null || !Number.isFinite(percent) || percent < 0) return "unknown";
  if (percent >= 90) return "critical";
  if (percent >= 75) return "warning";
  if (percent >= 60) return "watch";
  return "normal";
}
export function providerLevel(indicator: unknown): Severity {
  switch (indicator) {
    case "none": return "normal";
    case "maintenance": return "watch";
    case "minor": return "watch";
    case "major": return "warning";
    case "critical": return "critical";
    default: return "unknown";
  }
}
export const PROVIDERS = [
  { name: "Supabase", url: "https://status.supabase.com", regions: ["ap-south-1", "ap-southeast-1"] },
  { name: "Vercel", url: "https://www.vercel-status.com", regions: [] },
  { name: "GitHub", url: "https://www.githubstatus.com", regions: [] },
  { name: "Cloudflare", url: "https://www.cloudflarestatus.com", regions: [] }
] as const;
export type ProviderNotice = { id: string; name: string; status: string; impact: string; updatedAt: string | null; startsAt: string | null; endsAt: string | null; kind: "incident" | "maintenance"; detail: string };
export type ProviderStatus = { name: string; url: string; checkedAt: string; level: Severity; description: string; notices: ProviderNotice[]; noticesComplete?: boolean };
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function str(value: unknown, limit = 300): string { return typeof value === "string" ? value.slice(0, limit) : ""; }
function date(value: unknown): string | null {
  const s = str(value);
  return s && Number.isFinite(Date.parse(s)) ? s : null;
}
export function parseProviderSummary(provider: typeof PROVIDERS[number], raw: unknown, checkedAt: string): ProviderStatus {
  const root = record(raw), status = record(root.status);
  const reportedLevel = providerLevel(status.indicator);
  const complete = Array.isArray(root.incidents) && Array.isArray(root.scheduled_maintenances);
  // Supabase official compatibility feed may omit incidents while reporting a valid global indicator.
  // Do not infer zero incidents or collector health from the omitted field.
  const page = record(root.page);
  const supabaseCompatibility = provider.name === "Supabase" && page.name === "Supabase" && page.url === "https://status.supabase.com/" && !Object.prototype.hasOwnProperty.call(root, "incidents") && Array.isArray(root.scheduled_maintenances) && Array.isArray(root.components) && root.components.length > 0 && status.description === "All Systems Operational" && reportedLevel === "normal";
  const level = !complete && !supabaseCompatibility && reportedLevel === "normal" ? "unknown" : reportedLevel;
  const notices: ProviderNotice[] = [];
  for (const [kind, rows] of [["incident", root.incidents], ["maintenance", root.scheduled_maintenances]] as const) {
    if (!Array.isArray(rows)) continue;
    for (const item of rows.slice(0, 30)) {
      const row = record(item), id = str(row.id), name = str(row.name), state = str(row.status);
      if (!id || !name || !state || ["resolved", "completed", "postmortem"].includes(state)) continue;
      const updates = Array.isArray(row.incident_updates) ? row.incident_updates : [];
      const latest = updates.map(record).sort((a,b) => (Date.parse(str(b.updated_at || b.created_at)) || 0) - (Date.parse(str(a.updated_at || a.created_at)) || 0))[0];
      notices.push({ id, name, status: state, impact: str(row.impact), updatedAt: date(row.updated_at), startsAt: date(row.scheduled_for), endsAt: date(row.scheduled_until), kind, detail: str(latest?.body, 1200) });
    }
  }
  return { name: provider.name, url: provider.url, checkedAt, level, description: !complete ? (supabaseCompatibility ? "Official status operational; incident list unavailable" : "Status feed incomplete; available notices shown") : str(status.description), notices, noticesComplete: complete };
}

export function isFreshReading(value: string | null | undefined, now = Date.now()): boolean {
  if (!value) return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && timestamp <= now + 30_000 && now - timestamp <= 180_000;
}

export type CapacitySnapshot = { at: string; bytes: number };
export type ResourceReading = { cluster_bytes: number | null; max_connections: number | null; cluster_connections: number | null; read_only: boolean | null; storage_bytes: number | null; storage_objects: number | null; storage_checked_at: string | null; history: CapacitySnapshot[] };
export function parseResourceReading(raw: unknown): ResourceReading | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = record(raw);
  const num = (v: unknown): number | null => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null;
  const history = Array.isArray(r.history) ? r.history.slice(0, 91).flatMap(v => {
    const item = record(v), at = date(item.at), bytes = num(item.bytes);
    return at !== null && bytes !== null ? [{ at, bytes }] : [];
  }).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)) : [];
  return { cluster_bytes:num(r.cluster_bytes),max_connections:num(r.max_connections),cluster_connections:num(r.cluster_connections),read_only:typeof r.read_only==="boolean"?r.read_only:null,storage_bytes:num(r.storage_bytes),storage_objects:num(r.storage_objects),storage_checked_at:date(r.storage_checked_at),history };
}
export function capacityRisk(percent: number | null, readOnly: boolean | null | undefined): Severity {
  return readOnly === true ? "critical" : capacityLevel(percent);
}

export type RegistryNotice = { provider:string; kind:"incident"|"maintenance"; id:string; title:string; state:string; impact:string; firstSeen:string; lastSeen:string; resolvedAt:string|null; detail:string; scheduledFor:string|null; scheduledUntil:string|null };
export type AlertRegistry = { providers:{provider:string;checkedAt:string|null;level:Severity;complete:boolean}[]; openCount:number; notices:RegistryNotice[] };
export function parseAlertRegistry(raw:unknown):AlertRegistry|null {
 const r=record(raw);
 if (!Array.isArray(r.providers)||!Array.isArray(r.notices)||typeof r.open_count!=="number"||!Number.isSafeInteger(r.open_count)||r.open_count<0) return null;
 const names=new Set<string>(PROVIDERS.map(p=>p.name));
 const providers=r.providers.flatMap(x=>{const v=record(x),provider=str(v.provider);return names.has(provider)?[{provider,checkedAt:date(v.checked_at),level:providerLevel(v.indicator),complete:v.feed_complete===true}]:[];});
 if (providers.length!==4||new Set(providers.map(x=>x.provider)).size!==4) return null;
 const notices=r.notices.slice(0,60).flatMap(x=>{
  const v=record(x),provider=str(v.provider),kind=v.kind,id=str(v.notice_id,200),firstSeen=date(v.first_seen),lastSeen=date(v.last_seen);
  if(!names.has(provider)||(kind!=="incident"&&kind!=="maintenance")||!id||!firstSeen||!lastSeen) return [];
  const resolvedAt=date(v.resolved_at);
  if(v.resolved_at!=null&&!resolvedAt)return [];
  return [{provider,kind,id,title:str(v.title),state:str(v.state,80),impact:str(v.impact,80),firstSeen,lastSeen,resolvedAt,detail:str(v.detail,1200),scheduledFor:date(v.scheduled_for),scheduledUntil:date(v.scheduled_until)} satisfies RegistryNotice];
 });
 if(notices.length!==r.notices.length||r.open_count<notices.filter(n=>!n.resolvedAt).length)return null;
 return {providers,openCount:r.open_count,notices};
}
export function collectorFresh(registry:AlertRegistry,observedAt:number):boolean {
 return registry.providers.every(p=>p.checkedAt!==null&&Date.parse(p.checkedAt)<=observedAt+30_000&&observedAt-Date.parse(p.checkedAt)<=900_000&&p.complete&&p.level!=="unknown");
}

/** Configured Free quota comparison, not live disk/billing capacity. */
export function quotaComparison(bytes: number, quota: number, clusterBytes: number | null | undefined, verifiedPlan: string | null | undefined) {
  if (!Number.isFinite(bytes) || bytes <= 0 || !Number.isFinite(quota) || quota <= 0 || (verifiedPlan && verifiedPlan !== "free")) return null;
  return { percent: bytes / quota * 100, remaining: Math.max(0, quota - bytes), estimate: clusterBytes == null || verifiedPlan !== "free" };
}

/** Keep health unknown for estimates; separately surface reference-quota threshold warnings. */
export function quotaPresentation(comparison: ReturnType<typeof quotaComparison>, readOnly: boolean | null | undefined) {
  const level = capacityRisk(comparison?.estimate ? null : comparison?.percent ?? null, readOnly);
  const estimateWarning = comparison?.estimate && comparison.percent >= 90 ? capacityLevel(comparison.percent) : null;
  return { level, estimateWarning };
}
