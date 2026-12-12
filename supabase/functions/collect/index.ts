// Outage Intelligence collector (Supabase edge function "collect").
// Reads only from the approved source registry in the database. Authenticates with a shared secret that lives in the database vault.
import { createClient } from "jsr:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
// Identifies the collector to vendors. Set COLLECTOR_CONTACT_URL in the edge function secrets to your own site.
const CONTACT = Deno.env.get("COLLECTOR_CONTACT_URL");
const UA = `Outage-Intelligence/0.2 (${CONTACT ? `+${CONTACT}; ` : ""}vendor status collector)`;
const TIMEOUT_MS = 12000;
const MAX_BYTES = 6_000_000;
const MAX_REDIRECTS = 5;
const BATCH = 10;
const KEV_URL = "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json";

type Source = { id: string; feed_url: string | null; kind: string; interval_minutes: number; last_attempt_at: string | null; etag: string | null; last_modified: string | null };

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

const SP_INDICATOR: Record<string, string> = { none: "operational", minor: "degraded", major: "partial_outage", critical: "major_outage", maintenance: "maintenance" };
const SP_COMPONENT: Record<string, string> = { operational: "operational", degraded_performance: "degraded", partial_outage: "partial_outage", major_outage: "major_outage", under_maintenance: "maintenance" };
const SP_LIFECYCLE: Record<string, string> = { investigating: "investigating", identified: "identified", monitoring: "monitoring", resolved: "resolved", postmortem: "resolved", scheduled: "scheduled", in_progress: "in_progress", verifying: "in_progress", completed: "completed" };
const RANK: Record<string, number> = { major_outage: 5, partial_outage: 4, degraded: 3, maintenance: 2, unknown: 1, operational: 0 };
const PROBLEM = /outage|degrad|disrupt|\bissue|incident|unavailable|failure|failing|\bdown\b|latency|delay|error|interruption|unable to/i;
const DAY = 86400000;

function iso(v: unknown): string | null {
  if (!v || typeof v !== "string") return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

function clean(s: string): string {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]+>/g, " ")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
    .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

// Only plain https addresses are ever stored as links. Anything else from a vendor payload is dropped.
function safeUrl(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 2000) return null;
  try { const u = new URL(v.trim()); return u.protocol === "https:" && !u.username && !u.password ? u.toString() : null; } catch { return null; }
}

function incident(p: Record<string, unknown>) {
  const i: Record<string, unknown> = { is_maintenance: false, affected: null, source_url: null, vendor_started_at: null, vendor_updated_at: null, resolved: false, scheduled_for: null, scheduled_until: null, updates: [], ...p };
  i.source_url = safeUrl(i.source_url);
  return i;
}

// Redirects are followed only to https addresses on the same host as the registered source, so a vendor redirect can never send the collector elsewhere.
async function fetchSource(url: string, headers: Record<string, string>): Promise<Response> {
  const host = new URL(url).hostname;
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetch(current, { headers, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (res.status < 300 || res.status >= 400 || res.status === 304) return res;
    const loc = res.headers.get("location");
    await res.body?.cancel();
    if (!loc) throw new Error("HTTP " + res.status + " redirect without a location");
    const next = new URL(loc, current);
    if (next.protocol !== "https:" || next.hostname !== host) throw new Error("redirect to another host refused: " + next.hostname);
    current = next.toString();
  }
  throw new Error("too many redirects");
}

// Reads the body but stops as soon as it passes the size cap, so an oversized response is never held in memory.
async function readCapped(res: Response): Promise<string> {
  const declared = Number(res.headers.get("content-length") ?? "0");
  if (declared > MAX_BYTES) { await res.body?.cancel(); throw new Error("response too large"); }
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) { await reader.cancel(); throw new Error("response too large"); }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) { all.set(c, o); o += c.byteLength; }
  return new TextDecoder().decode(all);
}

// Every database call is checked. A failed write is reported in the logs and, where possible, in the source diagnostics.
async function ingest(p: Record<string, unknown>): Promise<void> {
  const { error } = await db.rpc("ingest_source", { p });
  if (error) throw new Error("ingest failed: " + error.message);
}

function overall(incidents: any[], basis: string, okText: string) {
  let worst = "operational";
  for (const i of incidents) if (!i.resolved && !i.is_maintenance && RANK[i.severity] > RANK[worst] && i.severity !== "unknown") worst = i.severity;
  const open = incidents.filter((i) => !i.resolved && !i.is_maintenance).length;
  return { level: worst, description: worst === "operational" ? (open ? "Vendor notices open, no impact stated" : okText) : "Incident reported by the vendor", basis };
}

function parseStatuspage(j: any) {
  if (!j || !j.status || !Array.isArray(j.components)) throw new Error("unexpected statuspage payload");
  const groups = new Map<string, string>();
  for (const c of j.components) if (c.group) groups.set(c.id, c.name);
  const components = j.components.filter((c: any) => !c.group).slice(0, 1500).map((c: any) => ({
    external_id: String(c.id), name: String(c.name ?? ""), group_name: c.group_id ? groups.get(c.group_id) ?? null : null,
    status: SP_COMPONENT[c.status] ?? "unknown", status_raw: String(c.status ?? ""),
  }));
  const mapIncident = (i: any, maint: boolean) => ({
    external_id: String(i.id), is_maintenance: maint, title: String(i.name ?? "Untitled"),
    severity: maint ? "maintenance" : (SP_INDICATOR[i.impact] ?? "unknown"),
    lifecycle: SP_LIFECYCLE[i.status] ?? (maint ? "scheduled" : "investigating"),
    affected: Array.isArray(i.components) ? i.components.map((c: any) => c.name).slice(0, 12).join(", ") : null,
    source_url: safeUrl(i.shortlink),
    vendor_started_at: iso(i.started_at) ?? iso(i.created_at), vendor_updated_at: iso(i.updated_at),
    resolved: i.status === "resolved" || i.status === "postmortem" || i.status === "completed",
    scheduled_for: iso(i.scheduled_for), scheduled_until: iso(i.scheduled_until),
    updates: (Array.isArray(i.incident_updates) ? i.incident_updates : []).slice(0, 40).map((u: any) => ({ external_id: String(u.id), lifecycle: String(u.status ?? ""), body: clean(String(u.body ?? "")), posted_at: iso(u.display_at) ?? iso(u.created_at) })),
  });
  const incidents = [
    ...(Array.isArray(j.incidents) ? j.incidents : []).map((i: any) => mapIncident(i, false)),
    ...(Array.isArray(j.scheduled_maintenances) ? j.scheduled_maintenances : []).map((i: any) => mapIncident(i, true)),
  ];
  return {
    status: { level: SP_INDICATOR[j.status.indicator] ?? "unknown", description: String(j.status.description ?? ""), basis: "component" },
    components, incidents, full_incident_list: true,
  };
}

function tag(block: string, name: string): string {
  const m = block.match(new RegExp("<" + name + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + name + ">", "i"));
  return m ? m[1] : "";
}

function parseFeed(xml: string) {
  if (!/<rss|<feed|<rdf/i.test(xml.slice(0, 2000))) throw new Error("not a feed");
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>|<entry[\s>][\s\S]*?<\/entry>/gi) ?? [];
  const now = Date.now();
  const incidents: any[] = [];
  for (const b of blocks.slice(0, 60)) {
    const title = clean(tag(b, "title"));
    const body = clean(tag(b, "description") || tag(b, "content") || tag(b, "summary") || tag(b, "content:encoded"));
    const when = iso(clean(tag(b, "pubDate") || tag(b, "updated") || tag(b, "published") || tag(b, "dc:date")));
    let link = clean(tag(b, "link"));
    if (!link) { const m = b.match(/<link[^>]*href="([^"]+)"/i); if (m) link = m[1]; }
    const guid = clean(tag(b, "guid") || tag(b, "id")) || link || title;
    if (!title || !guid || !when) continue;
    const age = now - Date.parse(when);
    if (age > 14 * DAY) continue;
    const head = (title + " " + body.slice(0, 400)).toLowerCase();
    const maint = /maintenance|scheduled|planned/.test(title.toLowerCase());
    // Feeds carry no machine readable state. Resolution is read from the vendor's own wording, and an item with no update for 72 hours is treated as closed.
    const resolved = /\bresolved\b|\bcompleted\b|\brestored\b|operating normally|has been mitigated|all systems operational/.test(head) || age > 3 * DAY;
    // An item only counts against the vendor when its own wording describes a problem. Notices and announcements are listed with no impact stated.
    const severity = maint ? "maintenance" : PROBLEM.test(title) ? "unknown" : "operational";
    incidents.push(incident({
      external_id: guid.slice(0, 300), is_maintenance: maint, title: title.slice(0, 300), severity,
      lifecycle: resolved ? (maint ? "completed" : "resolved") : (maint ? "scheduled" : "investigating"),
      source_url: link, vendor_started_at: when, vendor_updated_at: when, resolved,
      updates: body ? [{ external_id: "feed", lifecycle: "", body: body.slice(0, 4000), posted_at: when }] : [],
    }));
  }
  const problems = incidents.filter((i) => !i.resolved && !i.is_maintenance && i.severity === "unknown").length;
  return {
    status: problems > 0 ? { level: "degraded", description: "Incident reported in the vendor feed", basis: "feed" } : { level: "operational", description: "No open incidents in the vendor feed", basis: "feed" },
    components: [], incidents, full_incident_list: false,
  };
}

// Custom JSON adapters, one per vendor interface.
function parseSlack(j: any) {
  const list = Array.isArray(j?.active_incidents) ? j.active_incidents : [];
  const sev: Record<string, string> = { outage: "major_outage", incident: "degraded", notice: "operational", maintenance: "maintenance" };
  const incidents = list.map((i: any) => incident({
    external_id: String(i.id), title: String(i.title ?? "Untitled"), is_maintenance: i.type === "maintenance", severity: sev[i.type] ?? "unknown",
    lifecycle: "investigating", affected: Array.isArray(i.services) ? i.services.join(", ") : null, source_url: typeof i.url === "string" ? i.url : null,
    vendor_started_at: iso(i.date_created), vendor_updated_at: iso(i.date_updated),
    updates: (Array.isArray(i.notes) ? i.notes : []).slice(0, 20).map((n: any, k: number) => ({ external_id: String(n.date_created ?? k), lifecycle: "", body: clean(String(n.body ?? "")).slice(0, 4000), posted_at: iso(n.date_created) })),
  }));
  return { status: overall(incidents, "component", "Slack reports no active incidents"), components: [], incidents, full_incident_list: true };
}

function parseGoogleWorkspace(j: any) {
  if (!Array.isArray(j)) throw new Error("unexpected Google Workspace payload");
  const now = Date.now();
  const sev: Record<string, string> = { SERVICE_OUTAGE: "major_outage", SERVICE_DISRUPTION: "degraded", SERVICE_INFORMATION: "operational" };
  const incidents = j.filter((i: any) => !i.end || now - Date.parse(i.end) < 3 * DAY).slice(0, 60).map((i: any) => {
    const desc = clean(String(i.external_desc ?? "").replace(/\*\*[^*]+\*\*/g, " "));
    return incident({
      external_id: String(i.id), title: `${i.service_name ?? "Google Workspace"}: ${desc.slice(0, 200)}`, severity: sev[i.status_impact] ?? "unknown",
      lifecycle: i.end ? "resolved" : "investigating", resolved: !!i.end,
      affected: Array.isArray(i.affected_products) ? i.affected_products.map((p: any) => p.title).join(", ") : null,
      source_url: i.uri ? "https://www.google.com/appsstatus/dashboard/" + i.uri : null, vendor_started_at: iso(i.begin), vendor_updated_at: iso(i.end) ?? iso(i.modified),
      updates: (Array.isArray(i.updates) ? i.updates : []).slice(0, 15).map((u: any) => ({ external_id: String(u.created ?? u.when), lifecycle: String(u.status ?? "").toLowerCase().replace(/_/g, " "), body: clean(String(u.text ?? "")).slice(0, 4000), posted_at: iso(u.when) ?? iso(u.created) })),
    });
  });
  return { status: overall(incidents, "component", "Google reports no open Workspace incidents"), components: [], incidents, full_incident_list: true };
}

function parseSalesforce(j: any) {
  if (!Array.isArray(j)) throw new Error("unexpected Salesforce payload");
  const incidents = j.slice(0, 80).map((i: any) => {
    const type = String(i.type ?? "");
    const maint = /maint/i.test(type);
    return incident({
      external_id: String(i.id), is_maintenance: maint, title: `${(Array.isArray(i.serviceKeys) ? i.serviceKeys.join(", ") : "Salesforce") || "Salesforce"}: ${type || "Incident"}`,
      severity: maint ? "maintenance" : /disruption|outage/i.test(type) ? "partial_outage" : /degrad/i.test(type) ? "degraded" : "unknown",
      lifecycle: "investigating", affected: Array.isArray(i.instanceKeys) ? i.instanceKeys.slice(0, 15).join(", ") + (i.instanceKeys.length > 15 ? ` and ${i.instanceKeys.length - 15} more instances` : "") : null,
      source_url: typeof i.additionalInformation === "string" && i.additionalInformation.startsWith("https://") ? i.additionalInformation : "https://status.salesforce.com/incidents/" + i.id,
      vendor_started_at: iso(i.IncidentImpacts?.[0]?.startTime) ?? iso(i.createdAt), vendor_updated_at: iso(i.updatedAt),
      updates: (Array.isArray(i.IncidentEvents) ? i.IncidentEvents : []).slice(0, 20).map((e: any) => ({ external_id: String(e.id), lifecycle: String(e.type ?? ""), body: clean(String(e.message ?? "")).slice(0, 4000), posted_at: iso(e.createdAt) })),
    });
  });
  return { status: overall(incidents, "component", "Salesforce reports no active incidents"), components: [], incidents, full_incident_list: true };
}

function parseVultr(j: any) {
  const now = Date.now();
  const all: any[] = [...(Array.isArray(j?.service_alerts) ? j.service_alerts : [])];
  for (const [key, r] of Object.entries<any>(j?.regions ?? {})) for (const a of (Array.isArray(r?.alerts) ? r.alerts : [])) all.push({ ...a, region: r.location ?? key });
  const seen = new Set<string>();
  const incidents = all.filter((a) => a?.id && !seen.has(a.id) && seen.add(a.id)).filter((a) => a.status !== "resolved" || now - Date.parse(a.start_date ?? "") < 3 * DAY).slice(0, 80).map((a) => {
    const maint = /maintenance/i.test(String(a.subject ?? ""));
    const first = String(a.entries?.[0]?.message ?? "");
    return incident({
      external_id: String(a.id), is_maintenance: maint, title: String(a.subject ?? "Untitled"), resolved: a.status === "resolved",
      severity: maint ? "maintenance" : /outage/i.test(first + a.subject) ? "partial_outage" : /degrad/i.test(first) ? "degraded" : "unknown",
      lifecycle: a.status === "resolved" ? (maint ? "completed" : "resolved") : (maint ? "scheduled" : "investigating"), affected: a.region ? String(a.region) : null,
      source_url: "https://status.vultr.com/", vendor_started_at: iso(a.start_date), vendor_updated_at: iso(a.entries?.[a.entries.length - 1]?.updated_at) ?? iso(a.start_date),
      updates: (Array.isArray(a.entries) ? a.entries : []).slice(0, 20).map((e: any, k: number) => ({ external_id: String(e.updated_at ?? k), lifecycle: "", body: clean(String(e.message ?? "")).slice(0, 4000), posted_at: iso(e.updated_at) })),
    });
  });
  return { status: overall(incidents, "component", "Vultr reports no open alerts"), components: [], incidents, full_incident_list: true };
}

function parseCustom(url: string, text: string) {
  const host = new URL(url).hostname;
  const j = JSON.parse(text);
  if (host === "slack-status.com") return parseSlack(j);
  if (host === "www.google.com") return parseGoogleWorkspace(j);
  if (host === "api.status.salesforce.com") return parseSalesforce(j);
  if (host === "status.vultr.com") return parseVultr(j);
  throw new Error("no adapter for " + host);
}

async function collectOne(s: Source): Promise<boolean> {
  const started = Date.now();
  const base: any = { source_id: s.id };
  try {
    if (!s.feed_url || !s.feed_url.startsWith("https://")) throw new Error("source has no https feed address");
    const headers: Record<string, string> = { "User-Agent": UA, "Accept": "application/json, application/rss+xml, application/atom+xml, text/xml, */*" };
    if (s.etag) headers["If-None-Match"] = s.etag;
    if (s.last_modified) headers["If-Modified-Since"] = s.last_modified;
    const res = await fetchSource(s.feed_url, headers);
    base.http_status = res.status;
    if (res.status === 304) {
      await res.body?.cancel();
      base.response_ms = Date.now() - started;
      await ingest({ ...base, ok: true, not_modified: true });
      return true;
    }
    if (!res.ok) { await res.body?.cancel(); throw new Error("HTTP " + res.status); }
    const text = await readCapped(res);
    base.response_ms = Date.now() - started;
    const parsed = s.kind === "statuspage_v2" ? parseStatuspage(JSON.parse(text)) : s.kind === "json_custom" ? parseCustom(s.feed_url, text) : parseFeed(text);
    const payload: any = { ...base, ok: true, ...parsed };
    const etag = res.headers.get("etag"); if (etag) payload.etag = etag;
    const lm = res.headers.get("last-modified"); if (lm) payload.last_modified = lm;
    await ingest(payload);
    return true;
  } catch (e) {
    base.response_ms = base.response_ms ?? Date.now() - started;
    const message = String((e as Error)?.message ?? e).slice(0, 400);
    const { error } = await db.rpc("ingest_source", { p: { ...base, ok: false, error: message } });
    if (error) console.error(`source ${s.id}: could not record failure (${error.message}); original error: ${message}`);
    return false;
  }
}

async function collectKev() {
  const res = await fetch(KEV_URL, { headers: { "User-Agent": UA }, redirect: "error", signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error("KEV HTTP " + res.status);
  const j = JSON.parse(await readCapped(res));
  const rows = (Array.isArray(j?.vulnerabilities) ? j.vulnerabilities : []).filter((v: any) => typeof v.cveID === "string").map((v: any) => ({
    cve_id: v.cveID, vendor_project: String(v.vendorProject ?? "").slice(0, 200), product: String(v.product ?? "").slice(0, 300), vulnerability_name: String(v.vulnerabilityName ?? "").slice(0, 400),
    date_added: v.dateAdded || null, due_date: v.dueDate || null, known_ransomware: String(v.knownRansomwareCampaignUse ?? "").slice(0, 40), short_description: String(v.shortDescription ?? "").slice(0, 2000), fetched_at: new Date().toISOString(),
  }));
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db.from("kev_entries").upsert(rows.slice(i, i + 500), { onConflict: "cve_id" });
    if (error) throw new Error("KEV upsert failed: " + error.message);
  }
  return rows.length;
}

Deno.serve(async (req: Request) => {
  const secret = req.headers.get("x-collector-secret") ?? "";
  const { data: allowed, error: authError } = await db.rpc("check_collector_secret", { p: secret });
  if (authError) { console.error("secret check failed: " + authError.message); return json({ error: "unavailable" }, 503); }
  if (allowed !== true) return json({ error: "forbidden" }, 403);

  const url = new URL(req.url);
  if (url.searchParams.get("task") === "kev") {
    try { return json({ kev: await collectKev() }); } catch (e) { return json({ error: String((e as Error)?.message ?? e) }, 500); }
  }
  const force = url.searchParams.get("force") === "1";
  const only = url.searchParams.get("source");

  const { data: locked, error: lockError } = await db.rpc("try_collector_lock", { p_name: "collect", p_seconds: 240 });
  if (lockError) { console.error("lock failed: " + lockError.message); return json({ error: "lock unavailable" }, 503); }
  if (locked !== true) return json({ skipped: "another run holds the lock" });

  const { data: run, error: runInsertError } = await db.from("collector_runs").insert({ tier: force ? "manual" : "scheduled" }).select("id").single();
  if (runInsertError) console.error("could not record the run: " + runInsertError.message);
  let attempted = 0, succeeded = 0, failed = 0, runError: string | null = null;
  try {
    let q = db.from("vendor_sources").select("id,feed_url,kind,interval_minutes,last_attempt_at,etag,last_modified").eq("enabled", true).in("kind", ["statuspage_v2", "rss", "atom", "json_custom"]);
    if (only) q = q.eq("id", only);
    const { data: sources, error } = await q;
    if (error) throw new Error(error.message);
    const now = Date.now();
    const due = (sources as Source[] ?? []).filter((s) => force || !s.last_attempt_at || now - Date.parse(s.last_attempt_at) >= s.interval_minutes * 60000 - 45000);
    for (let i = 0; i < due.length; i += BATCH) {
      const results = await Promise.all(due.slice(i, i + BATCH).map(collectOne));
      for (const ok of results) { attempted++; ok ? succeeded++ : failed++; }
    }
  } catch (e) {
    runError = String((e as Error)?.message ?? e).slice(0, 400);
  } finally {
    if (run?.id) {
      const { error } = await db.from("collector_runs").update({ finished_at: new Date().toISOString(), sources_attempted: attempted, sources_succeeded: succeeded, sources_failed: failed, error: runError }).eq("id", run.id);
      if (error) console.error("could not close the run record: " + error.message);
    }
    const { error: releaseError } = await db.rpc("release_collector_lock", { p_name: "collect" });
    if (releaseError) console.error("could not release the lock: " + releaseError.message);
  }
  return json({ attempted, succeeded, failed, error: runError });
});
