import Link from "next/link";
import { getBoard } from "@/lib/data";
import { vendorViews, incidentViews } from "@/lib/views";
import { AutoRefresh, Clock, ForceDark, SyncBadge, SyncNotice } from "@/components/Ui";
import { TvBoard } from "@/components/Board";
import { SITE } from "@/lib/site";

export const revalidate = 60;

export default async function Page() {
  const b = await getBoard();
  return (
    <div className="tv">
      <ForceDark />
      <div className="tvhead"><strong>{SITE.name}</strong><span style={{ flex: 1 }} /><SyncBadge lastSync={b.lastSync} /><Clock /></div>
      <SyncNotice lastSync={b.lastSync} />
      <TvBoard vendors={vendorViews(b)} incidents={incidentViews(b)} maintenance={b.maintenance.map((m) => { const v = b.rows.find((r) => r.id === m.vendor_id); return { id: m.id, vendor: v?.name ?? "Unknown vendor", slug: v?.slug ?? "", title: m.title, start: m.scheduled_for, end: m.scheduled_until }; })} />
      <div className="foot"><span>Sources are checked every 5 to 15 minutes</span><AutoRefresh seconds={60} /><Link href="/">Exit wall display</Link></div>
    </div>
  );
}
