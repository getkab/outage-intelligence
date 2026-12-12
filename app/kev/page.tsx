import Shell from "@/components/Shell";
import { getKev, getBoard } from "@/lib/data";
import { KevTable, type KevRow } from "@/components/Board";
import { Rel } from "@/components/Ui";

export const revalidate = 600;

export default async function Page() {
  const [kev, board] = await Promise.all([getKev(), getBoard()]);
  const tracked = board.rows.map((r) => [r.name.toLowerCase().split(" (")[0], r.slug] as const);
  const slugsFor = (vendor: string) => { const v = vendor.toLowerCase(); return tracked.filter(([t]) => t.length > 3 && (v === t || v.startsWith(t + " ") || t.startsWith(v + " "))).map(([, slug]) => slug); };
  const rows: KevRow[] = kev.rows.map((k) => ({ cve: k.cve_id, vendor: k.vendor_project, product: k.product, name: k.vulnerability_name, desc: k.short_description, added: k.date_added, due: k.due_date, ransom: k.known_ransomware === "Known", tracked: slugsFor(k.vendor_project).length > 0, slugs: slugsFor(k.vendor_project) }));
  const fetched = kev.rows[0]?.fetched_at ?? null;
  const stale = fetched ? Date.now() - Date.parse(fetched) > 2 * 86400000 : false;
  return (
    <Shell>
      <h1>Known exploited vulnerabilities</h1>
      {stale && <div className="notice">The catalog has not been copied successfully for more than two days, so newer entries may be missing. Check CISA directly.</div>}
      <KevTable rows={rows} />
      <p className="muted small" style={{ marginTop: 14 }}>
        The {rows.length} most recent entries from the <a href="https://www.cisa.gov/known-exploited-vulnerabilities-catalog" target="_blank" rel="noopener noreferrer">CISA Known Exploited Vulnerabilities catalog</a>, copied once a day{fetched ? <>, last copied <Rel iso={fetched} /></> : null}. An entry is not a statement that a vendor is having an outage. Select a row to read the description.
      </p>
    </Shell>
  );
}
