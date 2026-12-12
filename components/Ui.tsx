"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

const KEY = "koi.stack.v1";
export const LABEL: Record<string, string> = { operational: "Operational", degraded: "Degraded", partial_outage: "Partial outage", major_outage: "Major outage", maintenance: "Maintenance", unknown: "Unknown", no_source: "No public source", page_only: "Not collected yet", stale: "Stale data" };
export const RANK: Record<string, number> = { major_outage: 5, partial_outage: 4, stale: 3, degraded: 3, maintenance: 2, unknown: 1, page_only: 1, no_source: 1, operational: 0 };

export function Pill({ state, text }: { state: string; text?: string }) {
  return <span className={`pill c-${state}`}><span className={`lamp b-${state}`} aria-hidden />{text ?? LABEL[state] ?? state}</span>;
}

/* ---------- My stack, saved in this browser only ---------- */
export function readStack(): string[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 80) : []; } catch { return []; }
}
export function writeStack(items: string[]) {
  try { localStorage.setItem(KEY, JSON.stringify(Array.from(new Set(items)).slice(0, 80))); window.dispatchEvent(new Event("koi-stack")); } catch { /* storage unavailable: the list simply does not persist */ }
}
export function useStack(): [string[], (next: string[]) => void, boolean] {
  const [items, setItems] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const sync = () => setItems(readStack());
    sync(); setReady(true);
    window.addEventListener("koi-stack", sync); window.addEventListener("storage", sync);
    return () => { window.removeEventListener("koi-stack", sync); window.removeEventListener("storage", sync); };
  }, []);
  return [items, (n) => { writeStack(n); setItems(readStack()); }, ready];
}
export type StackItem = { key: string; label: string; vendor: string; vendorSlug: string; state: string; description: string; openIncidents: number; lastChecked: string | null; pageUrl: string | null };
export function useStackStatus(items: string[], tick: number) {
  const [data, setData] = useState<StackItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const joined = items.join("|");
  useEffect(() => {
    if (!items.length) { setData([]); setError(null); return; }
    let live = true;
    fetch("/api/stack?items=" + encodeURIComponent(joined)).then(async (r) => { if (!r.ok) throw new Error("status " + r.status); return r.json(); })
      .then((j) => { if (live) { setData(j.items); setError(null); setFetchedAt(Date.now()); } })
      .catch(() => { if (live) setError("Your stack could not be refreshed just now."); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joined, tick]);
  return { data, error, fetchedAt };
}
export function StarButton({ item, name }: { item: string; name: string }) {
  const [items, set, ready] = useStack();
  if (!ready) return null;
  const on = items.includes(item);
  return <button className="star-btn" aria-pressed={on} title={on ? `Remove ${name} from My stack` : `Add ${name} to My stack`} aria-label={on ? `Remove ${name} from My stack` : `Add ${name} to My stack`}
    onClick={(e) => { e.stopPropagation(); set(on ? items.filter((x) => x !== item) : [...items, item]); }}>{on ? "★" : "☆"}</button>;
}

/* ---------- Time ---------- */
export function useTick(seconds: number) {
  const [t, setT] = useState(0);
  useEffect(() => { const i = setInterval(() => setT((x) => x + 1), seconds * 1000); return () => clearInterval(i); }, [seconds]);
  return t;
}
export function span(ms: number): string {
  let m = Math.max(0, Math.floor(Math.abs(ms) / 60000));
  const d = Math.floor(m / 1440); m -= d * 1440; const h = Math.floor(m / 60); m -= h * 60;
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`;
}
function absolute(iso: string) { return new Date(iso).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }); }
/** Relative time that stays true while the page sits open. The exact local time is in the tooltip. */
export function Rel({ iso, none = "Not stated", bare = false }: { iso: string | null; none?: string; bare?: boolean }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { const f = () => setNow(Date.now()); f(); const i = setInterval(f, 30000); return () => clearInterval(i); }, []);
  if (!iso) return <span className="muted">{none}</span>;
  if (now === null) return <time dateTime={iso} className="num">{iso.slice(0, 16).replace("T", " ")} UTC</time>;
  const diff = Date.parse(iso) - now;
  const text = Math.abs(diff) < 60000 ? "just now" : bare ? span(diff) : diff < 0 ? `${span(diff)} ago` : `in ${span(diff)}`;
  return <time dateTime={iso} title={absolute(iso)} className="num">{text}</time>;
}
export function When({ iso }: { iso: string | null }) {
  const [s, setS] = useState<string | null>(null);
  useEffect(() => { if (iso) setS(new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })); }, [iso]);
  if (!iso) return <span className="muted">Not stated</span>;
  return <time dateTime={iso} title={s ? absolute(iso) : undefined} className="num">{s ?? iso.slice(11, 16) + " UTC"}</time>;
}
export function Clock() {
  const [s, setS] = useState("");
  useEffect(() => { const f = () => setS(new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })); f(); const i = setInterval(f, 5000); return () => clearInterval(i); }, []);
  return <span className="clock">{s}</span>;
}
export function AutoRefresh({ seconds = 60 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    // Data refreshes in place. If the board itself has been updated since this page opened, reload the whole page so layout fixes reach screens left open.
    let first: string | null = null;
    const tick = async () => {
      try {
        const r = await fetch("/api/version", { cache: "no-store" });
        const { v } = await r.json();
        if (first === null) first = v; else if (v !== first) { window.location.reload(); return; }
      } catch { /* offline: keep the current page */ }
      router.refresh();
    };
    tick();
    const i = setInterval(tick, seconds * 1000);
    return () => clearInterval(i);
  }, [router, seconds]);
  return <span>This page reloads its data every {seconds} seconds</span>;
}

/* Freshness is computed in the browser against the browser clock, so a page that failed to regenerate can never claim to be current. */
function useAge(iso: string | null) {
  const [age, setAge] = useState<number | null>(null);
  useEffect(() => { const f = () => setAge(iso ? Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60000)) : null); f(); const i = setInterval(f, 20000); return () => clearInterval(i); }, [iso]);
  return age;
}
function ageText(m: number) { return m < 1 ? "under a minute ago" : `${span(m * 60000)} ago`; }
export function SyncBadge({ lastSync }: { lastSync: string | null }) {
  const age = useAge(lastSync);
  const delayed = lastSync === null || (age !== null && age >= 20);
  return (
    <span className="sync">
      <span className="age">{lastSync === null ? "No successful collection yet" : age === null ? "" : `Collected ${ageText(age)}`}</span>
      <span className={`live ${delayed ? "bad" : "ok"}`}><span className={`lamp ${delayed ? "b-degraded" : "b-operational"}`} aria-hidden />{delayed ? "Collection delayed" : "Live"}</span>
    </span>
  );
}
export function SyncNotice({ lastSync }: { lastSync: string | null }) {
  const age = useAge(lastSync);
  if (lastSync !== null && (age === null || age < 20)) return null;
  return <div className="notice">{lastSync === null ? "The collector has not completed a successful run yet, so no vendor status can be shown as current."
    : `The collector last completed a successful run ${ageText(age ?? 0)}. What you see is the last known data, not the current state.`}</div>;
}

/* ---------- Navigation ---------- */
export function Tabs({ counts }: { counts: { incidents: number; failing: number } }) {
  const path = usePathname();
  const items: [string, string, number?][] = [["/", "Overview"], ["/stack", "My stack"], ["/incidents", "Incidents", counts.incidents], ["/vendors", "Vendors"], ["/maintenance", "Maintenance"], ["/kev", "Vulnerabilities"], ["/sources", "Sources", counts.failing]];
  return <nav className="tabs" aria-label="Sections">{items.map(([href, label, n]) => <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>{label}{n ? <span className="n">{n}</span> : null}</Link>)}</nav>;
}

/* ---------- Paging ---------- */
export function usePager<T>(rows: T[], noun: string, initial = 25) {
  const [size, setSize] = useState(initial);
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const p = Math.min(page, pages - 1);
  const slice = rows.slice(p * size, (p + 1) * size);
  const ui = rows.length === 0 ? null : (
    <div className="pager">
      <span className="num">{p * size + 1} to {Math.min(rows.length, (p + 1) * size)} of {rows.length} {noun}</span>
      <span className="grow" />
      <label>Rows per page <select value={size} onChange={(e) => { setSize(Number(e.target.value)); setPage(0); }}><option>25</option><option>50</option><option>100</option></select></label>
      <button className="btn" disabled={p === 0} onClick={() => setPage(p - 1)}>Previous</button>
      <span className="num">Page {p + 1} of {pages}</span>
      <button className="btn" disabled={p >= pages - 1} onClick={() => setPage(p + 1)}>Next</button>
    </div>
  );
  return { slice, ui };
}
export function Seg<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return <span className="seg" role="group">{options.map(([v, l]) => <button key={v} aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>)}</span>;
}

/* ---------- Drawers ---------- */
export type IncidentView = {
  id: string; vendor: string; vendorSlug: string; category: string; title: string; severity: string; lifecycle: string; affected: string | null;
  sourceUrl: string | null; pageUrl: string | null; startedAt: string | null; firstObserved: string; lastObserved: string; updatedAt: string | null;
  basis: string; updates: { lifecycle: string | null; body: string | null; posted_at: string | null }[];
};
export function sevText(i: { basis: string; severity: string }) {
  if (i.severity === "unknown") return i.basis === "feed" ? "Impact not stated" : "Unknown";
  if (i.severity === "operational") return "Notice, no impact stated";
  return LABEL[i.severity];
}
/** Copies the address of whatever is open, so it can be sent to someone else. */
export function CopyLink() {
  const [done, setDone] = useState(false);
  return <button className="btn" onClick={() => { navigator.clipboard?.writeText(window.location.href).then(() => { setDone(true); setTimeout(() => setDone(false), 2500); }).catch(() => setDone(false)); }}>{done ? "Link copied" : "Copy link"}</button>;
}
function useEscape(close: () => void) {
  useEffect(() => { const f = (e: KeyboardEvent) => { if (e.key === "Escape") close(); }; window.addEventListener("keydown", f); return () => window.removeEventListener("keydown", f); }, [close]);
}
export function IncidentDrawer({ incident: i, onClose, onVendor }: { incident: IncidentView; onClose: () => void; onVendor?: (slug: string) => void }) {
  useEscape(onClose);
  return (
    <>
      <div className="drawer-bg" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label="Incident detail">
        <div style={{ display: "flex", gap: 8 }}><button className="btn" onClick={onClose}>Close</button><CopyLink /></div>
        <h3>{i.title}</h3>
        <Pill state={i.severity} text={sevText(i)} /> <span className="muted" style={{ marginLeft: 10 }}>{onVendor ? <button className="linkbtn" onClick={() => onVendor(i.vendorSlug)}>{i.vendor}</button> : i.vendor}, {i.lifecycle.replace("_", " ")}, open for <Rel iso={i.startedAt ?? i.firstObserved} bare /></span>
        {i.basis === "feed" && <div className="notice info" style={{ marginTop: 12 }}>This vendor publishes a feed without a machine readable severity or state. The stage is read from the vendor&apos;s wording, and an item with no update for 72 hours is treated as closed.</div>}
        <h2>Vendor updates</h2>
        {i.updates.length === 0 ? <p className="muted">The vendor has not published any update text for this incident.</p> : (
          <div className="timeline">{i.updates.map((u, n) => <div className="u" key={n}><b>{u.lifecycle || "Update"}</b> <span className="muted small"><Rel iso={u.posted_at} none="" /></span><p>{u.body}</p></div>)}</div>
        )}
        <h2>Details</h2>
        <dl className="kv">
          <dt>Affected</dt><dd>{i.affected || "Not stated by the vendor"}</dd>
          <dt>Vendor start time</dt><dd><Rel iso={i.startedAt} /></dd>
          <dt>Last vendor update</dt><dd><Rel iso={i.updatedAt} /></dd>
          <dt>First seen by this board</dt><dd><Rel iso={i.firstObserved} /></dd>
          <dt>Last confirmed open</dt><dd><Rel iso={i.lastObserved} /></dd>
          <dt>Estimated resolution</dt><dd>Not published by the vendor</dd>
          <dt>Official source</dt><dd>{i.sourceUrl ? <a href={i.sourceUrl} target="_blank" rel="noopener noreferrer">Vendor incident page</a> : i.pageUrl ? <a href={i.pageUrl} target="_blank" rel="noopener noreferrer">Vendor status page</a> : "No link published"}</dd>
        </dl>
      </aside>
    </>
  );
}

type VendorDetail = {
  vendor: { slug: string; name: string; category: string; state: string; note: string; pageUrl: string | null; lastSuccess: string | null; intervalMinutes: number | null; method: string };
  groups: { name: string; status: string; count: number }[]; total: number;
  incidents: { id: string; title: string; severity: string; startedAt: string | null; isMaintenance: boolean }[];
};
/** Everything this board monitors for one vendor: the source, each product on its status page, and what is open. */
export function VendorDrawer({ slug, onClose, onIncident }: { slug: string; onClose: () => void; onIncident?: (id: string) => void }) {
  useEscape(onClose);
  const [d, setD] = useState<VendorDetail | null>(null);
  const [err, setErr] = useState(false);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let live = true; setD(null); setErr(false); setAll(false);
    fetch("/api/vendor?slug=" + slug).then((r) => { if (!r.ok) throw new Error(); return r.json(); }).then((j) => { if (live) setD(j); }).catch(() => { if (live) setErr(true); });
    return () => { live = false; };
  }, [slug]);
  const groups = d ? d.groups.slice().sort((a, b) => (RANK[b.status] ?? 0) - (RANK[a.status] ?? 0) || a.name.localeCompare(b.name)) : [];
  const shown = all ? groups : groups.slice(0, 14);
  const open = d ? d.incidents.filter((i) => !i.isMaintenance) : [];
  const maint = d ? d.incidents.filter((i) => i.isMaintenance) : [];
  return (
    <>
      <div className="drawer-bg" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label="Vendor detail">
        <div style={{ display: "flex", gap: 8 }}><button className="btn" onClick={onClose}>Close</button><CopyLink /></div>
        {err ? <p>This vendor&apos;s detail could not be loaded just now. Nothing about its status should be assumed from this panel.</p> : !d ? <p className="muted">Loading what is monitored for this vendor.</p> : (
          <>
            <h3 style={{ display: "flex", alignItems: "center", gap: 8 }}>{d.vendor.name}<StarButton item={d.vendor.slug} name={d.vendor.name} /></h3>
            <Pill state={d.vendor.state} /> <span className="muted" style={{ marginLeft: 10 }}>{d.vendor.category}</span>
            <p style={{ margin: "10px 0 0" }}>{d.vendor.note}</p>
            <h2>What this board monitors</h2>
            <dl className="kv">
              <dt>Source</dt><dd>{d.vendor.method}{d.vendor.pageUrl ? <>, <a href={d.vendor.pageUrl} target="_blank" rel="noopener noreferrer">official status page</a></> : null}</dd>
              <dt>Last collected</dt><dd>{d.vendor.lastSuccess ? <><Rel iso={d.vendor.lastSuccess} />, checked every {d.vendor.intervalMinutes} minutes</> : "Not collected"}</dd>
            </dl>
            {open.length > 0 && <>
              <h2>Open incidents and notices ({open.length})</h2>
              <div className="work">{open.map((i) => (
                <button className="wrow" key={i.id} onClick={() => onIncident?.(i.id)} disabled={!onIncident}>
                  <span className={`lamp b-${i.severity}`} /><span className="t" style={{ gridColumn: "2 / 3" }}>{i.title}</span><span className="d"><Rel iso={i.startedAt} bare none="" /></span>
                </button>
              ))}</div>
            </>}
            <h2>Products on the vendor&apos;s status page {d.total ? `(${d.total})` : ""}</h2>
            {groups.length === 0 ? <p className="muted">{d.vendor.state === "no_source" || d.vendor.state === "page_only" ? "Nothing is collected for this vendor, so there are no products to show." : "This vendor reports incidents only. It does not publish the status of individual products."}</p> : (
              <>
                <div className="plist">{shown.map((g) => [
                  <span key={g.name + "l"} className={`lamp b-${g.status}`} />,
                  <span key={g.name + "n"}>{g.name}{g.count > 1 ? <span className="muted"> ({g.count} components)</span> : null}</span>,
                  <span key={g.name + "s"} className={`c-${g.status} small`}>{LABEL[g.status]}</span>,
                  <span key={g.name + "b"}><StarButton item={`${d.vendor.slug}~${g.name}`} name={g.name} /></span>,
                ])}</div>
                {groups.length > 14 && <button className="linkbtn" style={{ marginTop: 8 }} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${groups.length} products`}</button>}
              </>
            )}
            {maint.length > 0 && <p className="muted small" style={{ marginTop: 16 }}>{maint.length} scheduled maintenance {maint.length === 1 ? "entry" : "entries"} on record. See the Maintenance section.</p>}
          </>
        )}
      </aside>
    </>
  );
}
/** Holds whichever drawer is open so any list can open a vendor or an incident. The open item is mirrored in the address, so the link can be shared. */
export function useDrawers(incidents: IncidentView[]) {
  const [vendor, setVendor] = useState<string | null>(null);
  const [incident, setIncident] = useState<IncidentView | null>(null);
  const [missing, setMissing] = useState(false);
  const byId = useMemo(() => new Map(incidents.map((i) => [i.id, i])), [incidents]);
  useEffect(() => {
    const u = new URL(window.location.href);
    const i = u.searchParams.get("incident"), v = u.searchParams.get("vendor");
    if (i) { const hit = byId.get(i); if (hit) setIncident(hit); else setMissing(true); }
    else if (v && /^[a-z0-9-]{1,60}$/.test(v)) setVendor(v);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const u = new URL(window.location.href);
    u.searchParams.delete("vendor"); u.searchParams.delete("incident");
    if (incident) u.searchParams.set("incident", incident.id); else if (vendor) u.searchParams.set("vendor", vendor);
    window.history.replaceState(null, "", u.pathname + (u.search || ""));
  }, [vendor, incident]);
  const node = <>
    {missing && <div className="notice info" style={{ position: "fixed", bottom: 16, left: 16, zIndex: 30, margin: 0, maxWidth: 420 }}>The incident in that link is no longer open, so there is nothing to show for it. <button className="linkbtn" onClick={() => setMissing(false)}>Dismiss</button></div>}
    {incident ? <IncidentDrawer incident={incident} onClose={() => setIncident(null)} onVendor={(s) => { setIncident(null); setVendor(s); }} />
      : vendor ? <VendorDrawer slug={vendor} onClose={() => setVendor(null)} onIncident={(id) => { const i = byId.get(id); if (i) { setVendor(null); setIncident(i); } }} /> : null}
  </>;
  return { node, openVendor: setVendor, openIncident: setIncident };
}

/* ---------- Theme ---------- */
type ThemeMode = "system" | "light" | "dark";
function applyTheme(mode: ThemeMode) {
  const light = mode === "light" || (mode === "system" && window.matchMedia("(prefers-color-scheme: light)").matches);
  document.documentElement.setAttribute("data-theme", light ? "light" : "dark");
}
/** Cycles System, Light, Dark. System follows the computer's setting, including when it changes at sunset. */
export function ThemeSwitch() {
  const [mode, setMode] = useState<ThemeMode>("system");
  useEffect(() => {
    let m: ThemeMode = "system";
    try { const v = localStorage.getItem("koi.theme"); if (v === "light" || v === "dark") m = v; } catch { /* not saved */ }
    setMode(m); applyTheme(m);
  }, []);
  useEffect(() => {
    if (mode !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const on = () => applyTheme("system");
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [mode]);
  const next: Record<ThemeMode, ThemeMode> = { system: "light", light: "dark", dark: "system" };
  const label = { system: "Theme: system", light: "Theme: light", dark: "Theme: dark" }[mode];
  return (
    <button className="theme" title={`${label}. Select to change.`} aria-label={`${label}. Select to change.`} onClick={() => {
      const n = next[mode]; setMode(n); applyTheme(n);
      try { if (n === "system") localStorage.removeItem("koi.theme"); else localStorage.setItem("koi.theme", n); } catch { /* not saved */ }
    }}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        {mode === "light" ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>
          : mode === "dark" ? <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
          : <><circle cx="12" cy="12" r="9" /><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" /></>}
      </svg>
      <span>{mode === "system" ? "System" : mode === "light" ? "Light" : "Dark"}</span>
    </button>
  );
}
/** The wall display is always dark; the visitor's choice comes back when they leave it. */
export function ForceDark() {
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", "dark");
    return () => {
      let m: ThemeMode = "system";
      try { const v = localStorage.getItem("koi.theme"); if (v === "light" || v === "dark") m = v; } catch { /* not saved */ }
      applyTheme(m);
    };
  }, []);
  return null;
}
