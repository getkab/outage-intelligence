import Shell from "@/components/Shell";
import { getBoard } from "@/lib/data";
import { MaintenanceTable, type MaintRow } from "@/components/Board";

export const revalidate = 60;

export default async function Page() {
  const b = await getBoard();
  const byId = new Map(b.rows.map((r) => [r.id, r]));
  const rows: MaintRow[] = b.maintenance.map((i) => ({
    id: i.id, vendor: byId.get(i.vendor_id)?.name ?? "Unknown vendor", slug: byId.get(i.vendor_id)?.slug ?? "", title: i.title, affected: i.affected, lifecycle: i.lifecycle,
    start: i.scheduled_for, end: i.scheduled_until, url: i.source_url, posted: i.vendor_started_at,
  }));
  return <Shell><h1>Scheduled maintenance</h1><MaintenanceTable rows={rows} /></Shell>;
}
