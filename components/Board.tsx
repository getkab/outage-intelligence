"use client";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LABEL, RANK, Pill, Rel, When, Seg, StarButton, usePager, useStack, useStackStatus, useTick, useDrawers, writeStack, readStack, sevText, span, type IncidentView, type StackItem } from "@/components/Ui";

export type VendorView = { slug: string; name: string; category: string; state: string; openIncidents: number };
const ORDER = ["major_outage", "partial_outage", "degraded", "stale", "maintenance", "operational", "unmonitored"] as const;
const bucket = (s: string) => (s === "no_source" || s === "page_only" || s === "unknown" ? "unmonitored" : s);
const BUCKET_LABEL: Record<string, string> = { major_outage: "major outage", partial_outage: "partial outage", degraded: "degraded", stale: "stale data", maintenance: "in maintenance", operational: "operational", unmonitored: "no live feed" };
const impact = (i: IncidentView) => (RANK[i.severity] ?? 0) >= 3;

function summary(vendors: VendorView[]) {
  const counts: Record<string, number> = {};
  for (const v of vendors) counts[bucket(v.state)] = (counts[bucket(v.state)] ?? 0) + 1;
  const live = vendors.length - (counts.unmonitored ?? 0) - (counts.stale ?? 0);
  const trouble = (counts.major_outage ?? 0) + (counts.partial_outage ?? 0) + (counts.degraded ?? 0);
  return { counts, live, trouble };
}
function Headline({ vendors }: { vendors: VendorView[] }) {
  const { counts, live, trouble } = summary(vendors);
  if (live === 0) return <p className="headline">No vendor status has been collected yet. This fills in after the first successful collection run.</p>;
  return <p className="headline"><b>{counts.operational ?? 0} of {live}</b> monitored vendors report normal service{trouble ? <>, and <b>{trouble}</b> {trouble === 1 ? "reports" : "report"} a problem.</> : "."}</p>;
}
function Bar({ vendors }: { vendors: VendorView[] }) {
  const { counts } = summary(vendors);
  return <div className="bar" role="img" aria-label="Share of vendors in each state">{ORDER.map((k) => counts[k] ? <span key={k} className={`b-${k === "unmonitored" ? "unknown" : k}`} style={{ flex: counts[k] }} title={`${counts[k]} ${BUCKET_LABEL[k]}`} /> : null)}</div>;
}
export type HistoryPoint = { t: string; problems: number; monitored: number };
/** Vendors reporting a problem over the last 24 hours, drawn as a stepped line. */
function History({ points }: { points: HistoryPoint[] }) {
  if (points.length < 2) return <p className="muted small" style={{ margin: "0 0 14px" }}>The 24 hour trend starts filling in now. It needs at least two readings, taken 15 minutes apart.</p>;
  const W = 600, H = 30, max = Math.max(...points.map((p) => p.problems), 1), min = Math.min(...points.map((p) => p.problems)), top = Math.max(max * 1.4, 5);
  const t0 = Date.parse(points[0].t), t1 = Date.parse(points[points.length - 1].t), dt = Math.max(1, t1 - t0);
  const x = (p: HistoryPoint) => ((Date.parse(p.t) - t0) / dt) * W, y = (p: HistoryPoint) => H - 2 - (p.problems / top) * (H - 4);
  let d = `M0,${y(points[0])}`;
  for (let i = 1; i < points.length; i++) d += ` H${x(points[i]).toFixed(1)} V${y(points[i]).toFixed(1)}`;
  const last = points[points.length - 1], first = points[0];
  const hours = Math.round(dt / 3600000);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 14, margin: "0 0 14px", flexWrap: "wrap" }}>
      <span className="small muted">Vendors reporting a problem, last {hours < 1 ? "hour" : hours >= 23 ? "24 hours" : `${hours} hours`}</span>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ flex: "1 1 240px", maxWidth: 620, height: H }} role="img" aria-label={`Between ${min} and ${max} vendors reported a problem. Now ${last.problems}.`}>
        <path d={d + ` V${H} H0 Z`} fill="var(--degraded)" opacity=".14" /><path d={d} fill="none" stroke="var(--degraded)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      </svg>
      <span className="small num" style={{ color: "var(--text-secondary)" }}>now {last.problems}, low {min}, high {max}{last.problems !== first.problems ? `, ${last.problems > first.problems ? "up" : "down"} from ${first.problems}` : ""}</span>
    </div>
  );
}
const problem = (s: string) => RANK[s] >= 2 && bucket(s) !== "unmonitored";
const matches = (v: VendorView, q: string) => v.name.toLowerCase().includes(q) || v.slug.includes(q);
function Wall({ vendors, filter, mine, onOpen, query = "" }: { vendors: VendorView[]; filter: string | null; mine: Set<string>; onOpen?: (slug: string) => void; query?: string }) {
  const groups = useMemo(() => {
    const m = new Map<string, VendorView[]>();
    for (const v of vendors) { if (!m.has(v.category)) m.set(v.category, []); m.get(v.category)!.push(v); }
    return Array.from(m.entries()).sort((a, b) => b[1].length - a[1].length).map(([c, list]) => [c, list.sort((a, b) => (RANK[b.state] >= 2 ? RANK[b.state] : 0) - (RANK[a.state] >= 2 ? RANK[a.state] : 0) || a.name.localeCompare(b.name))] as const);
  }, [vendors]);
  return (
    <div className="wall">{groups.map(([cat, list]) => {
      const bad = list.filter((v) => RANK[v.state] >= 3).length;
      return (
        <div className="wall-group" key={cat}>
          <h3><span>{cat}</span><span>{bad ? `${bad} of ${list.length}` : list.length}</span></h3>
          {list.map((v) => {
            const b = bucket(v.state);
            const hit = query !== "" && matches(v, query);
            const cls = `tile ${RANK[v.state] >= 2 && b !== "unmonitored" ? "alert" : ""} ${b === "unmonitored" ? "off" : ""} ${(filter && filter !== b) || (query && !hit) ? "dim" : ""} ${hit ? "hit" : ""}`;
            const inner = <><span className={`lamp b-${v.state}`} /><span className="nm">{v.name}{mine.has(v.slug) ? <span className="star"> ★</span> : null}</span>{v.openIncidents > 0 && RANK[v.state] >= 3 ? <span className="ct">{v.openIncidents}</span> : null}</>;
            return onOpen ? <button key={v.slug} className={cls} title={`${v.name}: ${LABEL[v.state]}`} onClick={() => onOpen(v.slug)}>{inner}</button> : <div key={v.slug} className={cls}>{inner}</div>;
          })}
        </div>
      );
    })}</div>
  );
}
/** One row per vendor, worst first, vendors in the viewer's stack pinned to the top. */
function worklist(incidents: IncidentView[], mine: Set<string>) {
  const m = new Map<string, IncidentView[]>();
  for (const i of incidents) { if (!m.has(i.vendorSlug)) m.set(i.vendorSlug, []); m.get(i.vendorSlug)!.push(i); }
  return Array.from(m.values()).map((list) => { list.sort((a, b) => (RANK[b.severity] ?? 0) - (RANK[a.severity] ?? 0) || (b.startedAt ?? "").localeCompare(a.startedAt ?? "")); return list; })
    .sort((a, b) => Number(mine.has(b[0].vendorSlug)) - Number(mine.has(a[0].vendorSlug)) || (RANK[b[0].severity] ?? 0) - (RANK[a[0].severity] ?? 0) || (b[0].startedAt ?? "").localeCompare(a[0].startedAt ?? ""));
}

export function Overview({ vendors, incidents, history }: { vendors: VendorView[]; incidents: IncidentView[]; history: HistoryPoint[] }) {
  const router = useRouter();
  // A returning visitor with a saved stack lands on it once per browser session. The Overview tab still opens the overview.
  useEffect(() => {
    try {
      if (sessionStorage.getItem("koi.landed")) return;
      sessionStorage.setItem("koi.landed", "1");
      const u = new URL(window.location.href);
      if (readStack().length > 0 && !u.searchParams.has("vendor") && !u.searchParams.has("incident")) router.replace("/stack");
    } catch { /* storage unavailable: stay on the overview */ }
  }, [router]);
  const [stack] = useStack();
  const mine = useMemo(() => new Set(stack.map((s) => s.split("~")[0])), [stack]);
  const [filter, setFilter] = useState<string | null>(null);
  const [scope, setScope] = useState<"impact" | "all">("impact");
  const d = useDrawers(incidents);
  const [text, setText] = useState("");
  const [view, setView] = useState<"all" | "problems" | "mine">("all");
  const [hideDark, setHideDark] = useSetting("koi.hideNoFeed");
  const box = useRef<HTMLInputElement>(null);
  // The slash key jumps to the vendor search, unless the visitor is already typing somewhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))) return;
      e.preventDefault(); box.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const q = text.trim().toLowerCase();
  const dark = vendors.filter((v) => bucket(v.state) === "unmonitored").length;
  const inView = vendors.filter((v) => (view === "all" || (view === "problems" ? problem(v.state) : mine.has(v.slug))) && !(hideDark && bucket(v.state) === "unmonitored"));
  const hits = q ? inView.filter((v) => matches(v, q)) : [];
  const hiddenHits = q ? vendors.filter((v) => matches(v, q)).length - hits.length : 0;
  const showEverything = () => { setView("all"); setHideDark(false); };
  const { counts } = summary(vendors);
  const withImpact = incidents.filter(impact);
  const rows = worklist(scope === "impact" ? withImpact : incidents, mine);
  const shown = rows.slice(0, 11);
  return (
    <>
      <Headline vendors={vendors} />
      <Bar vendors={vendors} />
      <div className="legend">{ORDER.filter((k) => counts[k]).map((k) => (
        <button key={k} aria-pressed={filter === k} onClick={() => setFilter(filter === k ? null : k)} title={`Highlight the ${counts[k]} vendors that are ${BUCKET_LABEL[k]}`}>
          <span className={`lamp b-${k === "unmonitored" ? "unknown" : k}`} /><b>{counts[k]}</b> {BUCKET_LABEL[k]}
        </button>
      ))}{filter && <button onClick={() => setFilter(null)}>Clear highlight</button>}</div>
      <History points={history} />
      <div className="split">
        <section>
          <div className="sect"><h2>{inView.length === vendors.length ? `All ${vendors.length} vendors` : `${inView.length} of ${vendors.length} vendors`}</h2><span className="muted small">Select a vendor to see what is monitored</span></div>
          {vendors.length > 0 && (
            <div className="toolbar">
              <Seg value={view} onChange={setView} options={[["all", "All"], ["problems", `Problems ${vendors.filter((v) => problem(v.state)).length}`], ["mine", `My stack ${vendors.filter((v) => mine.has(v.slug)).length}`]]} />
              <input ref={box} type="search" aria-label="Find a vendor" placeholder="Find a vendor (press /)" value={text} onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && hits.length === 1) d.openVendor(hits[0].slug); if (e.key === "Escape") setText(""); }} />
              {dark > 0 && <label><input type="checkbox" checked={hideDark} onChange={(e) => setHideDark(e.target.checked)} />Hide {dark} with no live feed</label>}
            </div>
          )}
          {q && <p className="small muted" aria-live="polite" style={{ margin: "0 0 8px" }}>{hits.length === 0 ? "No vendor here matches." : hits.length === 1 ? <>1 match. Press Enter to open <b>{hits[0].name}</b>.</> : <>{hits.length} matches{hits.length <= 8 ? <>: {hits.map((v, i) => <Fragment key={v.slug}>{i ? ", " : ""}<button className="linkish" onClick={() => d.openVendor(v.slug)}>{v.name}</button></Fragment>)}</> : ""}.</>}{hiddenHits > 0 && <> {hiddenHits} more {hiddenHits === 1 ? "is" : "are"} hidden by the current view. <button className="linkish" onClick={showEverything}>Show all vendors</button></>}</p>}
          {vendors.length === 0 ? <div className="empty">The vendor directory is empty. No vendors have been loaded yet.</div>
            : inView.length === 0 ? <div className="empty">{view === "mine" && mine.size === 0 ? "My stack is empty in this browser. Use the star on any vendor to add it." : view === "problems" ? "No vendor is reporting a problem right now." : "No vendor matches this view."} <button className="linkish" onClick={showEverything}>Show all vendors</button></div>
            : <Wall vendors={inView} filter={filter} mine={mine} onOpen={d.openVendor} query={q} />}
        </section>
        <section>
          <div className="sect"><h2>Needs attention</h2><Seg value={scope} onChange={setScope} options={[["impact", `With impact ${withImpact.length}`], ["all", `All open ${incidents.length}`]]} /></div>
          <div className="work">
            {shown.length === 0 ? <div className="empty">{incidents.length === 0 ? "No vendor is reporting an open incident right now." : "No open incident has a stated impact. Switch to All open to see vendor notices."}</div> : shown.map((list) => {
              const i = list[0];
              return (
                <button className="wrow" key={i.id} onClick={() => (list.length > 1 ? d.openVendor(i.vendorSlug) : d.openIncident(i))}>
                  <span className={`lamp b-${i.severity}`} title={sevText(i)} />
                  <span className="v">{i.vendor}{mine.has(i.vendorSlug) ? <span style={{ color: "var(--accent)" }}> ★</span> : null}<small>{sevText(i)}{list.length > 1 ? `, ${list.length} open` : ""}</small></span>
                  <span className="d"><Rel iso={i.startedAt ?? i.firstObserved} bare /></span>
                  <span className="t">{i.title}</span>
                </button>
              );
            })}
          </div>
          {rows.length > shown.length && <p className="small" style={{ margin: "8px 0 0" }}><Link href="/incidents">See all {rows.length} vendors with open items</Link></p>}
        </section>
      </div>
      {d.node}
    </>
  );
}

export function IncidentsTable({ incidents, categories }: { incidents: IncidentView[]; categories: string[] }) {
  const [text, setText] = useState(""); const [cat, setCat] = useState(""); const [scope, setScope] = useState<"impact" | "all" | "mine">("impact");
  const [stack] = useStack();
  const mine = useMemo(() => new Set(stack.map((s) => s.split("~")[0])), [stack]);
  const d = useDrawers(incidents);
  const rows = incidents.filter((i) => (scope === "all" || (scope === "impact" ? impact(i) : mine.has(i.vendorSlug))) && (!cat || i.category === cat) && (!text || (i.vendor + " " + i.title + " " + (i.affected ?? "")).toLowerCase().includes(text.toLowerCase())))
    .sort((a, b) => (RANK[b.severity] ?? 0) - (RANK[a.severity] ?? 0) || (b.startedAt ?? "").localeCompare(a.startedAt ?? ""));
  const { slice, ui } = usePager(rows, "incidents");
  return (
    <>
      <div className="toolbar">
        <Seg value={scope} onChange={setScope} options={[["impact", "With impact"], ["mine", "My stack"], ["all", "All open"]]} />
        <input type="search" aria-label="Search incidents" placeholder="Search vendor or incident" value={text} onChange={(e) => setText(e.target.value)} />
        <select aria-label="Category" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All categories</option>{categories.map((c) => <option key={c}>{c}</option>)}</select>
      </div>
      {rows.length === 0 ? <div className="empty">{incidents.length === 0 ? "No vendor is reporting an open incident right now." : scope === "mine" && mine.size === 0 ? "My stack is empty in this browser, so there is nothing to filter to. Star vendors in the Vendors section." : "No open incident matches these filters."}</div> : (
        <div className="scroll"><table>
          <thead><tr><th>Vendor</th><th>Incident</th><th>Severity</th><th className="hide-sm">Stage</th><th className="nowrap">Open for</th></tr></thead>
          <tbody>{slice.map((i) => (
            <tr key={i.id} className="click" onClick={() => d.openIncident(i)}>
              <td className="strong nowrap">{i.vendor}</td><td className="clip"><div title={i.title}>{i.title}</div></td>
              <td className="nowrap"><Pill state={i.severity} text={sevText(i)} /></td><td className="hide-sm" style={{ textTransform: "capitalize" }}>{i.lifecycle.replace("_", " ")}</td>
              <td className="nowrap"><Rel iso={i.startedAt ?? i.firstObserved} bare /></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {ui}{d.node}
    </>
  );
}

export type DirRow = VendorView & { note: string; collected: string | null };
export function Directory({ rows, categories }: { rows: DirRow[]; categories: string[] }) {
  const [text, setText] = useState(""); const [cat, setCat] = useState(""); const [scope, setScope] = useState<"all" | "problems" | "mine" | "nofeed">("all");
  const [stack] = useStack();
  const mine = useMemo(() => new Set(stack.map((s) => s.split("~")[0])), [stack]);
  const d = useDrawers([]);
  const shown = rows.filter((r) => (!text || r.name.toLowerCase().includes(text.toLowerCase())) && (!cat || r.category === cat) &&
    (scope === "all" || (scope === "problems" ? RANK[r.state] >= 2 && bucket(r.state) !== "unmonitored" : scope === "mine" ? mine.has(r.slug) : bucket(r.state) === "unmonitored")))
    .sort((a, b) => (bucket(b.state) === "unmonitored" ? -1 : RANK[b.state]) - (bucket(a.state) === "unmonitored" ? -1 : RANK[a.state]) || a.name.localeCompare(b.name));
  const { slice, ui } = usePager(shown, "vendors");
  const n = (f: (r: DirRow) => boolean) => rows.filter(f).length;
  return (
    <>
      <div className="toolbar">
        <Seg value={scope} onChange={setScope} options={[["all", `All ${rows.length}`], ["problems", `Problems ${n((r) => RANK[r.state] >= 2 && bucket(r.state) !== "unmonitored")}`], ["mine", `My stack ${n((r) => mine.has(r.slug))}`], ["nofeed", `No live feed ${n((r) => bucket(r.state) === "unmonitored")}`]]} />
        <input type="search" aria-label="Search vendors" placeholder="Search vendors" value={text} onChange={(e) => setText(e.target.value)} />
        <select aria-label="Category" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All categories</option>{categories.map((c) => <option key={c}>{c}</option>)}</select>
      </div>
      {rows.length === 0 ? <div className="empty">The vendor directory is empty. No vendors have been loaded yet.</div> : shown.length === 0 ? <div className="empty">{scope === "mine" && mine.size === 0 ? "My stack is empty in this browser. Use the star on any vendor to add it." : "No vendor matches these filters."}</div> : (
        <div className="scroll"><table>
          <thead><tr><th /><th>Vendor</th><th className="hide-sm">Category</th><th>Status</th><th className="hide-sm">Detail</th><th className="hide-sm nowrap">Last collected</th></tr></thead>
          <tbody>{slice.map((r) => (
            <tr key={r.slug} className="click" onClick={() => d.openVendor(r.slug)}>
              <td style={{ width: 28, paddingRight: 0 }}><StarButton item={r.slug} name={r.name} /></td>
              <td className="strong nowrap">{r.name}</td><td className="hide-sm nowrap">{r.category}</td><td className="nowrap"><Pill state={r.state} /></td>
              <td className="clip hide-sm"><div title={r.note}>{r.note}</div></td><td className="hide-sm nowrap">{r.collected ? <Rel iso={r.collected} /> : <span className="muted">Not collected</span>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {ui}{d.node}
    </>
  );
}

export type MaintRow = { id: string; vendor: string; slug: string; title: string; affected: string | null; lifecycle: string; start: string | null; end: string | null; url: string | null; posted: string | null };
export function MaintenanceTable({ rows }: { rows: MaintRow[] }) {
  const [win, setWin] = useState<"now" | "week" | "all">("week");
  const [text, setText] = useState(""); const [onlyMine, setOnlyMine] = useState(false);
  const [stack] = useStack();
  const mine = useMemo(() => new Set(stack.map((s) => s.split("~")[0])), [stack]);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { setNow(Date.now()); }, []);
  const DAY = 86400000;
  const shown = useMemo(() => {
    if (now === null) return [];
    return rows.filter((r) => {
      const s = r.start ? Date.parse(r.start) : null, e = r.end ? Date.parse(r.end) : null;
      if (e !== null && e < now) return false;                       // finished windows are never listed
      if (s === null) return win === "all" && r.posted !== null && now - Date.parse(r.posted) < 3 * DAY; // undated notices only under All, and only while recent
      if (e === null && s < now - 2 * DAY) return false;             // started long ago with no end time: treated as over
      const inProgress = s <= now;
      if (win === "now" && !(inProgress || s - now < DAY)) return false;
      if (win === "week" && !(inProgress || s - now < 7 * DAY)) return false;
      return (!onlyMine || mine.has(r.slug)) && (!text || (r.vendor + " " + r.title).toLowerCase().includes(text.toLowerCase()));
    }).sort((a, b) => Number(!!b.start && Date.parse(b.start) <= now) - Number(!!a.start && Date.parse(a.start) <= now) || (a.start ?? "9").localeCompare(b.start ?? "9"));
  }, [rows, now, win, text, onlyMine, mine]);
  const { slice, ui } = usePager(shown, "maintenance windows");
  const dayOf = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" }) : "Date not stated by the vendor");
  return (
    <>
      <div className="toolbar">
        <Seg value={win} onChange={setWin} options={[["now", "Next 24 hours"], ["week", "Next 7 days"], ["all", "All upcoming"]]} />
        <input type="search" aria-label="Search maintenance" placeholder="Search vendor or title" value={text} onChange={(e) => setText(e.target.value)} />
        <label><input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} /> My stack only</label>
      </div>
      {now === null ? <div className="empty">Loading maintenance windows.</div> : shown.length === 0 ? <div className="empty">{rows.length === 0 ? "No vendor has an upcoming maintenance window on record." : onlyMine && mine.size === 0 ? "My stack is empty in this browser, so there is nothing to filter to." : "No maintenance window matches this view. Finished windows are not listed."}</div> : (
        <div className="scroll"><table>
          <thead><tr><th className="nowrap">Starts</th><th className="nowrap hide-sm">Ends</th><th>Vendor</th><th>Maintenance</th><th className="hide-sm">Source</th></tr></thead>
          <tbody>{slice.map((r, k) => {
            const isLive = (x: MaintRow) => x.start !== null && Date.parse(x.start) <= now;
            const dayFor = (x: MaintRow) => isLive(x) ? "In progress now" : dayOf(x.start);
            const live = isLive(r);
            const day = dayFor(r); const head = k === 0 || dayFor(slice[k - 1]) !== day;
            return (
              <Fragment key={r.id}>
                {head && <tr className="dayhead"><td colSpan={5}>{day}</td></tr>}
                <tr>
                  <td className="nowrap">{live ? <>Started <Rel iso={r.start} /></> : <When iso={r.start} />}</td>
                  <td className="nowrap hide-sm">{r.end ? (live || new Date(r.end).toDateString() !== new Date(r.start ?? r.end).toDateString() ? <Rel iso={r.end} /> : <When iso={r.end} />) : <span className="muted">Not stated</span>}</td>
                  <td className="strong nowrap">{r.vendor}{mine.has(r.slug) ? <span style={{ color: "var(--accent)" }}> ★</span> : null}</td>
                  <td className="clip"><div title={r.title + (r.affected ? " | " + r.affected : "")}>{r.title}</div></td>
                  <td className="hide-sm nowrap">{r.url ? <a href={r.url} target="_blank" rel="noopener noreferrer">Vendor notice</a> : <span className="muted">No link</span>}</td>
                </tr>
              </Fragment>
            );
          })}</tbody>
        </table></div>
      )}
      {ui}
    </>
  );
}

export type KevRow = { cve: string; vendor: string; product: string; name: string; desc: string; added: string; due: string | null; ransom: boolean; tracked: boolean; slugs: string[] };
export function KevTable({ rows }: { rows: KevRow[] }) {
  const anyTracked = rows.some((r) => r.tracked);
  const [stack, , ready] = useStack();
  const mine = useMemo(() => new Set(stack.map((s) => s.split("~")[0])), [stack]);
  const isMine = (r: KevRow) => r.slugs.some((s) => mine.has(s));
  const mineCount = rows.filter(isMine).length;
  const [scope, setScope] = useState<"mine" | "tracked" | "all">(anyTracked ? "tracked" : "all");
  const [touched, setTouched] = useState(false);
  // Default to the viewer's own stack once it has loaded, unless they already chose a view.
  useEffect(() => { if (ready && !touched && mineCount > 0) setScope("mine"); }, [ready, touched, mineCount]);
  const [text, setText] = useState(""); const [ransom, setRansom] = useState(false); const [open, setOpen] = useState<string | null>(null);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { setNow(Date.now()); }, []);
  const shown = rows.filter((r) => (scope === "all" || (scope === "mine" ? isMine(r) : r.tracked)) && (!ransom || r.ransom) && (!text || (r.vendor + " " + r.product + " " + r.cve + " " + r.name).toLowerCase().includes(text.toLowerCase())));
  const { slice, ui } = usePager(shown, "entries");
  const fmt = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return (
    <>
      <div className="toolbar">
        <Seg value={scope} onChange={(v) => { setTouched(true); setScope(v); }} options={[["mine", `My stack ${mineCount}`], ["tracked", `Vendors on this board ${rows.filter((r) => r.tracked).length}`], ["all", `All recent ${rows.length}`]]} />
        <input type="search" aria-label="Search vulnerabilities" placeholder="Search vendor, product, or CVE" value={text} onChange={(e) => setText(e.target.value)} />
        <label><input type="checkbox" checked={ransom} onChange={(e) => setRansom(e.target.checked)} /> Known ransomware use only</label>
      </div>
      {rows.length === 0 ? <div className="empty">The catalog has not been copied yet. Until it is, check the CISA catalog directly.</div> : shown.length === 0 ? <div className="empty">{scope === "mine" && mine.size === 0 ? "My stack is empty in this browser, so there is nothing to filter to." : scope === "mine" ? "No recent entry names a vendor in your stack." : "No entry matches these filters."}</div> : (
        <div className="scroll"><table>
          <thead><tr><th className="nowrap">Added</th><th>Vendor and product</th><th>Vulnerability</th><th className="nowrap hide-sm">Federal due date</th></tr></thead>
          <tbody>{slice.map((k) => {
            const days = k.due && now ? Math.ceil((Date.parse(k.due + "T23:59:59Z") - now) / 86400000) : null;
            return (
              <Fragment key={k.cve}>
                <tr className={`click ${isMine(k) ? "flag" : ""}`} onClick={() => setOpen(open === k.cve ? null : k.cve)}>
                  <td className="nowrap num">{fmt(k.added)}</td>
                  <td className="nowrap"><span className="strong">{k.vendor}</span> <span className="muted">{k.product.length > 40 ? k.product.slice(0, 40) + "…" : k.product}</span>{isMine(k) ? <span style={{ color: "var(--accent)" }}> ★</span> : null}{k.ransom ? <span className="tag bad">Ransomware</span> : null}</td>
                  <td className="clip"><div><a className="cve" href={`https://nvd.nist.gov/vuln/detail/${k.cve}`} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>{k.cve}</a> {k.name}</div></td>
                  <td className="nowrap hide-sm">{k.due ? <>{fmt(k.due)}{days !== null ? <span className={`tag ${days < 0 ? "bad" : days <= 7 ? "warn" : ""}`}>{days < 0 ? "Past" : days === 0 ? "Today" : `${days}d`}</span> : null}</> : <span className="muted">Not set</span>}</td>
                </tr>
                {open === k.cve && <tr><td /><td colSpan={3} style={{ whiteSpace: "normal", maxWidth: 900 }}>{k.product}. {k.desc}</td></tr>}
              </Fragment>
            );
          })}</tbody>
        </table></div>
      )}
      {ui}
    </>
  );
}

export type SourceRow = { id: string; vendor: string; label: string; method: string; state: "ok" | "problem" | "off"; text: string; error: string | null; lastSuccess: string | null; http: string; fails: number; interval: number | null; page: string; feed: string | null };
export function SourcesTable({ rows }: { rows: SourceRow[] }) {
  const problems = rows.filter((r) => r.state === "problem").length;
  const [scope, setScope] = useState<"problem" | "ok" | "off" | "all">(problems ? "problem" : "ok");
  const [text, setText] = useState("");
  const shown = rows.filter((r) => (scope === "all" || r.state === scope) && (!text || r.vendor.toLowerCase().includes(text.toLowerCase())));
  const { slice, ui } = usePager(shown, "sources");
  const n = (s: string) => rows.filter((r) => r.state === s).length;
  return (
    <>
      <p className="headline" style={{ fontSize: 17 }}>{rows.length === 0 ? "No sources are registered yet." : problems === 0 ? <><b>All {n("ok")}</b> collected sources succeeded on their last check.</> : <><b>{problems}</b> of {n("ok") + problems} collected sources {problems === 1 ? "is" : "are"} failing or stale.</>}</p>
      <div className="toolbar">
        <Seg value={scope} onChange={setScope} options={[["problem", `Failing or stale ${problems}`], ["ok", `Collecting ${n("ok")}`], ["off", `Not collected ${n("off")}`], ["all", `All ${rows.length}`]]} />
        <input type="search" aria-label="Search sources" placeholder="Search vendor" value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      {rows.length === 0 ? null : shown.length === 0 ? <div className="empty">{scope === "problem" ? "No source is failing or stale." : "No source matches this view."}</div> : (
        <div className="scroll"><table>
          <thead><tr><th>Vendor</th><th>Health</th><th className="hide-sm">Method</th><th className="nowrap">Last success</th><th className="hide-sm">Response</th><th className="hide-sm nowrap">Checked every</th><th className="hide-sm">Addresses</th></tr></thead>
          <tbody>{slice.map((s) => (
            <tr key={s.id}>
              <td className="nowrap"><span className="strong">{s.vendor}</span>{s.label ? <span className="muted"> {s.label}</span> : null}</td>
              <td><Pill state={s.state === "ok" ? "operational" : s.state === "problem" ? "stale" : "page_only"} text={s.text} />{s.error ? <div className="muted small">{s.error}{s.fails > 1 ? `, ${s.fails} failures in a row` : ""}</div> : null}</td>
              <td className="hide-sm nowrap">{s.method}</td>
              <td className="nowrap">{s.state === "off" ? <span className="muted">Not collected</span> : <Rel iso={s.lastSuccess} none="Never" />}</td>
              <td className="hide-sm nowrap num">{s.http}</td>
              <td className="hide-sm nowrap">{s.interval ? `${s.interval} min` : ""}</td>
              <td className="hide-sm nowrap">{s.page ? <a href={s.page} target="_blank" rel="noopener noreferrer">Status page</a> : <span className="muted">No link</span>}{s.feed ? <>, <a href={s.feed} target="_blank" rel="noopener noreferrer">feed</a></> : null}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {ui}
    </>
  );
}

/* ---------- My stack ---------- */
function useImportFromLink() {
  const [imported, setImported] = useState(0);
  useEffect(() => {
    const u = new URL(window.location.href);
    const add = u.searchParams.get("add");
    if (!add) return;
    const incoming = add.split("|").map((s) => s.trim()).filter((s) => /^[a-z0-9-]{1,60}(~[^"\\<>]{1,120})?$/.test(s));
    writeStack([...readStack(), ...incoming]);
    setImported(incoming.length);
    u.searchParams.delete("add");
    window.history.replaceState(null, "", u.pathname);
  }, []);
  return imported;
}
const blind = (i: StackItem) => bucket(i.state) === "unmonitored";
const needs = (i: StackItem) => i.state !== "operational" && !blind(i);
export function StackBoard() {
  const imported = useImportFromLink();
  const [items, set, ready] = useStack();
  const tick = useTick(60);
  const { data, error, fetchedAt } = useStackStatus(items, tick);
  const d = useDrawers([]);
  if (!ready) return <div className="empty">Loading your stack.</div>;
  if (items.length === 0) return <div className="empty" style={{ maxWidth: 720 }}>Your stack is empty in this browser. Open <Link href="/vendors">Vendors</Link> and use the star on the vendors and products you depend on. The list is saved only in this browser. It is not sent anywhere and it does not follow you to another device.</div>;
  const attention = (data ?? []).filter(needs).sort((a, b) => (RANK[b.state] ?? 0) - (RANK[a.state] ?? 0));
  const fine = (data ?? []).filter((i) => !needs(i) && !blind(i));
  const dark = (data ?? []).filter(blind);
  return (
    <>
      {imported > 0 && <div className="notice info">{imported} entries were added to your stack from the link you opened.</div>}
      {error && <div className="notice">{error} {data ? "Showing what loaded earlier." : "Nothing has loaded yet."}</div>}
      {!data ? <div className="empty">Loading status for {items.length} entries.</div> : (
        <>
          <p className="headline">{attention.length === 0 && fine.length === 0 ? <>None of the <b>{data.length}</b> entries in your stack {data.length === 1 ? "has" : "have"} a live status right now.</> : attention.length === 0 ? <><b>{fine.length} of {data.length}</b> entries in your stack report normal service{dark.length ? <>, and <b>{dark.length}</b> {dark.length === 1 ? "has" : "have"} no live status.</> : "."}</> : <><b>{attention.length} of {data.length}</b> entries in your stack {attention.length === 1 ? "needs" : "need"} a look{dark.length ? <>, and <b>{dark.length}</b> {dark.length === 1 ? "has" : "have"} no live status.</> : "."}</>}</p>
          {attention.length > 0 && <>
            <div className="sect"><h2>Needs a look</h2></div>
            <div className="stackgrid" style={{ marginBottom: 22 }}>{attention.map((i) => (
              <div className="srow" key={i.key}>
                <span className={`lamp b-${i.state}`} />
                <button className="linkbtn nm" style={{ color: "var(--text-primary)", textAlign: "left", fontSize: 14 }} onClick={() => d.openVendor(i.vendorSlug)}>{i.label}</button>
                <button className="x" title={`Remove ${i.label} from My stack`} aria-label={`Remove ${i.label} from My stack`} onClick={() => set(items.filter((x) => x !== i.key))}>Remove</button>
                <span className="ds"><span className={`c-${i.state}`}>{LABEL[i.state]}</span>. {i.description}{i.label !== i.vendor ? ` (${i.vendor})` : ""}</span>
              </div>
            ))}</div>
          </>}
          {dark.length > 0 && <>
            <div className="sect"><h2>No live status ({dark.length})</h2></div>
            <div className="stackgrid" style={{ marginBottom: 22 }}>{dark.map((i) => (
              <div className="srow" key={i.key}>
                <span className={`lamp b-${i.state}`} />
                <button className="linkbtn nm" style={{ color: "var(--text-secondary)", textAlign: "left", fontSize: 14 }} onClick={() => d.openVendor(i.vendorSlug)}>{i.label}</button>
                <button className="x" title={`Remove ${i.label} from My stack`} aria-label={`Remove ${i.label} from My stack`} onClick={() => set(items.filter((x) => x !== i.key))}>Remove</button>
                <span className="ds">{i.description} This board cannot tell you whether it is up.</span>
              </div>
            ))}</div>
          </>}
          <div className="sect"><h2>Operational ({fine.length})</h2></div>
          {fine.length === 0 ? <p className="muted">Nothing in your stack is reporting normal service right now.</p> : (
            <div className="stackgrid">{fine.map((i) => (
              <div className="srow" key={i.key} style={{ padding: "5px 2px" }}>
                <span className="lamp b-operational" />
                <button className="linkbtn nm" style={{ color: "var(--text-secondary)", textAlign: "left", fontSize: 13.5, fontWeight: 400 }} onClick={() => d.openVendor(i.vendorSlug)}>{i.label}{i.label !== i.vendor ? <span className="muted"> {i.vendor}</span> : null}</button>
                <button className="x" title={`Remove ${i.label} from My stack`} aria-label={`Remove ${i.label} from My stack`} onClick={() => set(items.filter((x) => x !== i.key))}>Remove</button>
              </div>
            ))}</div>
          )}
          <p className="muted small" style={{ marginTop: 16 }}>Saved in this browser only. This view reloads every 60 seconds{fetchedAt ? <>, last loaded <Rel iso={new Date(fetchedAt).toISOString()} /></> : null}. Each vendor source is collected every 5 to 15 minutes.</p>
        </>
      )}
      {d.node}
    </>
  );
}

/* ---------- Wall display ---------- */
function useSetting(key: string): [boolean, (v: boolean) => void] {
  const [v, setV] = useState(false);
  useEffect(() => { try { setV(localStorage.getItem(key) === "1"); } catch { /* not saved */ } }, [key]);
  return [v, (n) => { setV(n); try { localStorage.setItem(key, n ? "1" : "0"); } catch { /* not saved */ } }];
}
export type TvMaint = { id: string; vendor: string; slug: string; title: string; start: string | null; end: string | null };
export function TvBoard({ vendors, incidents, maintenance }: { vendors: VendorView[]; incidents: IncidentView[]; maintenance: TvMaint[] }) {
  const [items, , ready] = useStack();
  const tick = useTick(30);
  const { data } = useStackStatus(items, Math.floor(tick / 2));
  const mine = useMemo(() => new Set(items.map((s) => s.split("~")[0])), [items]);
  const { counts } = summary(vendors);
  const rows = worklist(incidents.filter(impact), mine).slice(0, 7);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { setNow(Date.now()); }, [tick]);
  const [rotate, setRotate] = useSetting("koi.tv.rotate");
  const [sound, setSound] = useSetting("koi.tv.sound");
  const [audio, setAudio] = useState<AudioContext | null>(null);
  const showMaint = rotate && tick % 2 === 1;
  const soon = now === null ? [] : maintenance.filter((m) => { const s = m.start ? Date.parse(m.start) : null, e = m.end ? Date.parse(m.end) : null; return s !== null && (e === null ? s > now - 86400000 : e > now) && s - now < 86400000; })
    .sort((a, b) => Number(mine.has(b.slug)) - Number(mine.has(a.slug)) || (a.start ?? "").localeCompare(b.start ?? "")).slice(0, 8);
  // One short tone for each major outage that was not on screen before. Ids already announced are remembered for the session, so a tone never repeats.
  const majors = incidents.filter((i) => i.severity === "major_outage").map((i) => i.id).join(",");
  useEffect(() => {
    try {
      const seen = new Set((sessionStorage.getItem("koi.tv.seen") ?? "").split(",").filter(Boolean));
      const first = sessionStorage.getItem("koi.tv.seen") === null;
      const fresh = majors.split(",").filter((id) => id && !seen.has(id));
      sessionStorage.setItem("koi.tv.seen", Array.from(new Set([...seen, ...fresh])).join(","));
      if (!first && fresh.length && sound && audio) {
        const o = audio.createOscillator(), g = audio.createGain();
        o.frequency.value = 660; g.gain.setValueAtTime(0.0001, audio.currentTime); g.gain.exponentialRampToValueAtTime(0.25, audio.currentTime + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 1.2);
        o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + 1.25);
      }
    } catch { /* no storage or no audio: stay silent */ }
  }, [majors, sound, audio]);
  const attention = (data ?? []).filter(needs);
  const dark = (data ?? []).filter(blind);
  return (
    <>
      <Headline vendors={vendors} />
      <Bar vendors={vendors} />
      <div className="legend">{ORDER.filter((k) => counts[k]).map((k) => <span key={k}><span className={`lamp b-${k === "unmonitored" ? "unknown" : k}`} /><b>{counts[k]}</b> {BUCKET_LABEL[k]}</span>)}</div>
      <div className="split">
        <section><h2>All {vendors.length} vendors</h2><Wall vendors={vendors} filter={null} mine={mine} /></section>
        <section>
          {showMaint ? <>
            <h2>Maintenance in the next 24 hours</h2>
            <div className="work">{soon.length === 0 ? <div className="empty">No vendor has maintenance scheduled in the next 24 hours.</div> : soon.map((m) => (
              <div className="wrow" key={m.id}>
                <span className="lamp b-maintenance" /><span className="v">{m.vendor}{mine.has(m.slug) ? <span style={{ color: "var(--accent)" }}> ★</span> : null}</span>
                <span className="d">{now && m.start ? (Date.parse(m.start) <= now ? "in progress" : `in ${span(Date.parse(m.start) - now)}`) : ""}</span><span className="t">{m.title}</span>
              </div>
            ))}</div>
          </> : <>
            <h2>Incidents with stated impact</h2>
            <div className="work">{rows.length === 0 ? <div className="empty">{vendors.length === 0 ? "No vendor status has been collected yet." : "No vendor is reporting an incident with a stated impact."}</div> : rows.map((list) => {
              const i = list[0]; const age = now ? now - Date.parse(i.startedAt ?? i.firstObserved) : 0;
              return (
                <div className="wrow" key={i.id}>
                  <span className={`lamp b-${i.severity}`} /><span className="v">{i.vendor}{mine.has(i.vendorSlug) ? <span style={{ color: "var(--accent)" }}> ★</span> : null}<small>{LABEL[i.severity]}{list.length > 1 ? `, ${list.length} open` : ""}</small></span>
                  <span className="d">{now ? (age > 7 * 86400000 ? "over 7d" : span(age)) : ""}</span><span className="t">{i.title}</span>
                </div>
              );
            })}</div>
          </>}
          <h2 style={{ marginTop: "1.3vw" }}>My stack</h2>
          {!ready ? null : items.length === 0 ? <p className="muted">No stack is saved in this browser. Star vendors on this device and they appear here.</p> : !data ? <p className="muted">Loading your stack.</p>
            : <>{attention.length > 0 && <div className="chips">{attention.map((i) => <span className="chip" key={i.key}><span className={`lamp b-${i.state}`} />{i.label}<span className={`c-${i.state}`}>{LABEL[i.state]}</span></span>)}</div>}
              <p className="muted">{data.length - attention.length - dark.length} {attention.length ? "other entries report" : "entries report"} normal service{dark.length ? `, ${dark.length} with no live status` : ""}.</p></>}
          <p className="tvopts">
            <label><input type="checkbox" checked={rotate} onChange={(e) => setRotate(e.target.checked)} /> Alternate with maintenance every 30 seconds</label>
            <label><input type="checkbox" checked={sound && !!audio} onChange={(e) => { setSound(e.target.checked); if (e.target.checked && !audio) { try { setAudio(new AudioContext()); } catch { /* no audio */ } } }} /> Tone on a new major outage</label>
            {sound && !audio ? <span> Sound was on last time. Tick it again on this screen, because a browser only allows sound after a click.</span> : null}
          </p>
        </section>
      </div>
    </>
  );
}
