import { cache } from "react";

// Read only data access. The board never contacts a vendor. It reads what the collector stored.
const BASE = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const KEY = process.env.NEXT_PUBLIC_SUPABASE_KEY ?? "";

export type Level = "operational" | "degraded" | "partial_outage" | "major_outage" | "maintenance" | "unknown";
export type VendorState = Level | "no_source" | "page_only" | "stale";

export const RANK: Record<string, number> = { major_outage: 5, partial_outage: 4, degraded: 3, maintenance: 2, unknown: 1, operational: 0 };
export const LABEL: Record<string, string> = {
  operational: "Operational", degraded: "Degraded", partial_outage: "Partial outage", major_outage: "Major outage",
  maintenance: "Maintenance", unknown: "Unknown", no_source: "No public source", page_only: "Not collected yet", stale: "Stale data",
};
export const ICON: Record<string, string> = {
  operational: "●", degraded: "▲", partial_outage: "◆", major_outage: "■", maintenance: "◷", unknown: "?", no_source: "–", page_only: "○", stale: "!",
};

export type Vendor = { id: string; slug: string; name: string; category: string; priority: number; has_public_source: boolean };
export type Source = {
  id: string; vendor_id: string; label: string; status_page_url: string; feed_url: string | null; kind: string; interval_minutes: number;
  last_attempt_at: string | null; last_success_at: string | null; last_http_status: number | null; last_response_ms: number | null;
  last_error: string | null; consecutive_failures: number; verified_on: string | null;
};
export type SourceStatus = { source_id: string; vendor_id: string; status: Level; description: string | null; basis: string; observed_at: string };
export type Update = { external_id: string; lifecycle: string | null; body: string | null; posted_at: string | null };
export type Incident = {
  id: string; vendor_id: string; source_id: string; is_maintenance: boolean; title: string; severity: Level; lifecycle: string;
  affected: string | null; source_url: string | null; vendor_started_at: string | null; first_observed_at: string; last_observed_at: string;
  vendor_updated_at: string | null; resolved_at: string | null; scheduled_for: string | null; scheduled_until: string | null;
  incident_updates?: Update[];
};
export type Run = { id: number; started_at: string; finished_at: string | null; sources_attempted: number; sources_succeeded: number; sources_failed: number };

export type VendorRow = Vendor & {
  state: VendorState; lastKnown: Level | null; basis: string | null; description: string | null; openIncidents: number;
  lastSuccess: string | null; intervalMinutes: number | null; pageUrl: string | null; sources: Source[];
};

function config() {
  if (!BASE || !KEY) throw new Error("The board is not configured: the data connection settings are missing.");
}

async function q<T>(path: string): Promise<T[]> {
  config();
  const r = await fetch(`${BASE}/rest/v1/${path}`, { headers: { apikey: KEY }, next: { revalidate: 60 } });
  if (!r.ok) throw new Error(`Data request failed with status ${r.status}`);
  return r.json();
}

// Reads every matching row in pages, so lists are never silently cut off. The ceiling only guards against a runaway table.
const PAGE = 1000;
const CEILING = 10000;
async function qAll<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  for (let offset = 0; offset < CEILING; offset += PAGE) {
    const rows = await q<T>(`${path}&limit=${PAGE}&offset=${offset}`);
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

// Exact row count without downloading the rows.
async function qCount(path: string): Promise<number> {
  config();
  const r = await fetch(`${BASE}/rest/v1/${path}&limit=1`, { headers: { apikey: KEY, Prefer: "count=exact" }, next: { revalidate: 60 } });
  if (!r.ok) throw new Error(`Data request failed with status ${r.status}`);
  const total = Number((r.headers.get("content-range") ?? "").split("/")[1]);
  return Number.isFinite(total) ? total : 0;
}

// Time windows are rounded to the minute so repeated page builds share one cached request.
function minutesAgoIso(minutes: number): string {
  const now = Math.floor(Date.now() / 60000) * 60000;
  return new Date(now - minutes * 60000).toISOString();
}

const INCIDENT_COLS = "id,vendor_id,source_id,is_maintenance,title,severity,lifecycle,affected,source_url,vendor_started_at,first_observed_at,last_observed_at,vendor_updated_at,resolved_at,scheduled_for,scheduled_until";

// Links shown on the board must be plain https addresses. Anything else is dropped before it reaches a page.
export function safeHref(v: string | null | undefined): string | null {
  if (!v) return null;
  try { const u = new URL(v); return u.protocol === "https:" && !u.username && !u.password ? u.toString() : null; } catch { return null; }
}

export function isStale(s: Source, now: number): boolean {
  if (!s.last_success_at) return true;
  return now - Date.parse(s.last_success_at) > Math.max(s.interval_minutes * 3, 20) * 60000;
}

// One board read per request: the page shell and the page share it.
export const getBoard = cache(async function getBoard() {
  const dayAgo = minutesAgoIso(1440);
  const [vendors, sources, statuses, incidents, maintenance, resolved24h, runs] = await Promise.all([
    qAll<Vendor>("vendors?select=id,slug,name,category,priority,has_public_source&order=name,id"),
    qAll<Source>("vendor_sources?select=id,vendor_id,label,status_page_url,feed_url,kind,interval_minutes,last_attempt_at,last_success_at,last_http_status,last_response_ms,last_error,consecutive_failures,verified_on&order=id"),
    qAll<SourceStatus>("source_status?select=source_id,vendor_id,status,description,basis,observed_at&order=source_id"),
    qAll<Incident>(`incidents?select=${INCIDENT_COLS},incident_updates(external_id,lifecycle,body,posted_at)&resolved_at=is.null&is_maintenance=eq.false&order=vendor_started_at.desc.nullslast,id`),
    qAll<Incident>(`incidents?select=${INCIDENT_COLS}&resolved_at=is.null&is_maintenance=eq.true&order=scheduled_for.asc.nullslast,id`),
    qCount(`incidents?select=id&is_maintenance=eq.false&resolved_at=gte.${dayAgo}`),
    q<Run>("collector_runs?select=id,started_at,finished_at,sources_attempted,sources_succeeded,sources_failed&sources_attempted=gt.0&order=id.desc&limit=1"),
  ]);
  for (const s of sources) { s.status_page_url = safeHref(s.status_page_url) ?? ""; s.feed_url = safeHref(s.feed_url); }
  for (const i of [...incidents, ...maintenance]) i.source_url = safeHref(i.source_url);
  const now = Date.now();
  const stBySource = new Map(statuses.map((s) => [s.source_id, s]));
  const openByVendor = new Map<string, number>();
  for (const i of incidents) openByVendor.set(i.vendor_id, (openByVendor.get(i.vendor_id) ?? 0) + 1);

  const rows: VendorRow[] = vendors.map((v) => {
    const vs = sources.filter((s) => s.vendor_id === v.id);
    const collectable = vs.filter((s) => s.kind !== "none");
    const row: VendorRow = { ...v, state: "no_source", lastKnown: null, basis: null, description: null, openIncidents: openByVendor.get(v.id) ?? 0,
      lastSuccess: null, intervalMinutes: null, pageUrl: vs[0]?.status_page_url || null, sources: vs };
    if (vs.length === 0) return row;
    if (collectable.length === 0) { row.state = "page_only"; return row; }
    row.intervalMinutes = Math.min(...collectable.map((s) => s.interval_minutes));
    const successes = collectable.map((s) => s.last_success_at).filter(Boolean) as string[];
    row.lastSuccess = successes.length ? successes.sort()[0] : null; // the oldest success is the honest freshness figure
    let worst: SourceStatus | null = null;
    let anyFresh = false;
    for (const s of collectable) {
      const st = stBySource.get(s.id);
      if (!st) continue;
      if (!isStale(s, now)) anyFresh = true;
      if (!worst || RANK[st.status] > RANK[worst.status]) worst = st;
    }
    if (worst) { row.lastKnown = worst.status; row.basis = worst.basis; row.description = worst.description; }
    row.state = !worst ? "unknown" : anyFresh ? worst.status : "stale";
    return row;
  });

  const live = rows.filter((r) => RANK[r.state] !== undefined && r.state !== "unknown");
  const count = (s: VendorState) => rows.filter((r) => r.state === s).length;
  const stats = {
    vendors: rows.length,
    live: live.length,
    operational: count("operational"), degraded: count("degraded"), partial: count("partial_outage"), major: count("major_outage"), maintenance: count("maintenance"),
    unknown: count("unknown") + count("stale") + count("page_only"),
    stale: count("stale"), pageOnly: count("page_only"), noSource: count("no_source"),
    recovering: incidents.filter((i) => i.lifecycle === "monitoring" || i.lifecycle === "recovering").length,
    openIncidents: incidents.length,
    resolved24h,
    failingSources: sources.filter((s) => s.kind !== "none" && s.consecutive_failures > 0).length,
    collectable: sources.filter((s) => s.kind !== "none").length,
    health: live.length ? Math.round((count("operational") / live.length) * 100) : null,
  };
  const lastSync = runs[0]?.finished_at ?? null;
  return { rows, sources, incidents, maintenance, stats, lastSync, generatedAt: new Date(now).toISOString() };
});

export type Board = Awaited<ReturnType<typeof getBoard>>;

export const getVendorServices = cache(async function getVendorServices(vendorId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(vendorId)) return [];
  return qAll<{ name: string; group_name: string | null; status: Level; last_seen_at: string }>(
    `vendor_services?select=name,group_name,status,last_seen_at&vendor_id=eq.${vendorId}&order=name,group_name`);
});

export function duration(fromIso: string | null, now = Date.now()): string {
  if (!fromIso) return "Unknown";
  let m = Math.max(0, Math.floor((now - Date.parse(fromIso)) / 60000));
  const d = Math.floor(m / 1440); m -= d * 1440;
  const h = Math.floor(m / 60); m -= h * 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export function ago(iso: string | null, now = Date.now()): string {
  return iso ? `${duration(iso, now)} ago` : "never";
}

export type Kev = { cve_id: string; vendor_project: string; product: string; vulnerability_name: string; date_added: string; due_date: string | null; known_ransomware: string; short_description: string; fetched_at: string };
export async function getKev() {
  const rows = await q<Kev>("kev_entries?select=*&order=date_added.desc,cve_id.desc&limit=75");
  return { rows };
}

export type Snapshot = { taken_at: string; operational: number; degraded: number; partial_outage: number; major_outage: number; maintenance: number; monitored: number; open_incidents: number };
export async function getHistory() {
  const since = minutesAgoIso(1440);
  const rows = await q<Snapshot>(`health_snapshots?select=*&taken_at=gte.${since}&order=taken_at.asc&limit=200`);
  return rows.map((r) => ({ t: r.taken_at, problems: r.degraded + r.partial_outage + r.major_outage, monitored: r.monitored }));
}
