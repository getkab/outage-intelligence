import Shell from "@/components/Shell";
import { getBoard, isStale } from "@/lib/data";
import { METHOD } from "@/lib/views";
import { SourcesTable, type SourceRow } from "@/components/Board";

export const revalidate = 60;

export default async function Page() {
  const b = await getBoard();
  const now = Date.now();
  const byId = new Map(b.rows.map((r) => [r.id, r]));
  const rows: SourceRow[] = b.sources.map((s) => {
    const collected = s.kind !== "none";
    const bad = collected && (s.consecutive_failures > 0 || isStale(s, now));
    return {
      id: s.id, vendor: byId.get(s.vendor_id)?.name ?? "Unknown vendor", label: s.label, method: METHOD[s.kind] ?? s.kind,
      state: !collected ? "off" as const : bad ? "problem" as const : "ok" as const,
      text: !collected ? "Not collected" : !s.last_attempt_at ? "Never attempted" : s.consecutive_failures > 0 ? "Failing" : bad ? "Stale" : "Collecting",
      error: s.last_error, lastSuccess: s.last_success_at,
      http: !collected || !s.last_http_status ? "" : s.last_http_status === 304 ? `Unchanged, ${s.last_response_ms ?? "?"} ms` : `${s.last_http_status}, ${s.last_response_ms ?? "?"} ms`,
      fails: s.consecutive_failures, interval: collected ? s.interval_minutes : null, page: s.status_page_url, feed: s.feed_url,
    };
  }).sort((a, c) => a.vendor.localeCompare(c.vendor));
  return (
    <Shell>
      <h1>Sources</h1>
      <SourcesTable rows={rows} />
      <p className="muted small" style={{ marginTop: 14 }}>The collector runs every 5 minutes and checks each source at its own interval. A source counts as stale when it has not succeeded within three intervals or 20 minutes, whichever is longer.</p>
    </Shell>
  );
}
