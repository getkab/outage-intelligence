import { type Board, LABEL } from "@/lib/data";
import type { IncidentView } from "@/components/Ui";
import type { VendorView, DirRow } from "@/components/Board";

export function vendorNote(r: Board["rows"][number]): string {
  return r.state === "no_source" ? "This vendor publishes no public status source that could be confirmed."
    : r.state === "page_only" ? "A status page exists, but no machine readable feed has been confirmed, so it is not collected."
    : r.state === "stale" ? `Collection is failing. The last known status was ${LABEL[r.lastKnown ?? "unknown"]}.`
    : r.basis === "feed" ? `${r.description ?? "Incident feed"}. This vendor publishes an incident feed only, with no product detail.`
    : `${r.description ?? LABEL[r.state]}${r.openIncidents ? `. ${r.openIncidents} open incident${r.openIncidents > 1 ? "s" : ""} or notice${r.openIncidents > 1 ? "s" : ""}.` : "."}`;
}
export function vendorViews(b: Board): VendorView[] {
  return b.rows.map((r) => ({ slug: r.slug, name: r.name, category: r.category, state: r.state, openIncidents: r.openIncidents }));
}
export function dirRows(b: Board): DirRow[] {
  return b.rows.map((r) => ({ slug: r.slug, name: r.name, category: r.category, state: r.state, openIncidents: r.openIncidents, note: vendorNote(r), collected: r.lastSuccess }));
}
export function incidentViews(b: Board): IncidentView[] {
  const byId = new Map(b.rows.map((r) => [r.id, r]));
  return b.incidents.map((i) => {
    const v = byId.get(i.vendor_id);
    const src = v?.sources.find((x) => x.id === i.source_id);
    return {
      id: i.id, vendor: v?.name ?? "Unknown vendor", vendorSlug: v?.slug ?? "", category: v?.category ?? "", title: i.title, severity: i.severity, lifecycle: i.lifecycle,
      affected: i.affected, sourceUrl: i.source_url, pageUrl: src?.status_page_url ?? null, startedAt: i.vendor_started_at, firstObserved: i.first_observed_at,
      lastObserved: i.last_observed_at, updatedAt: i.vendor_updated_at, basis: src && (src.kind === "rss" || src.kind === "atom") ? "feed" : "component",
      updates: (i.incident_updates ?? []).slice().sort((a, c) => (c.posted_at ?? "").localeCompare(a.posted_at ?? "")).slice(0, 25),
    };
  });
}
export const METHOD: Record<string, string> = { statuspage_v2: "Status page interface", rss: "RSS incident feed", atom: "Atom incident feed", json_custom: "Vendor JSON interface", none: "Not collected" };
