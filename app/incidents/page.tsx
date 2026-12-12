import Shell from "@/components/Shell";
import { getBoard } from "@/lib/data";
import { incidentViews } from "@/lib/views";
import { IncidentsTable } from "@/components/Board";

export const revalidate = 60;

export default async function Page() {
  const b = await getBoard();
  const categories = Array.from(new Set(b.rows.map((r) => r.category))).sort();
  return <Shell><h1>Open incidents</h1><IncidentsTable incidents={incidentViews(b)} categories={categories} /></Shell>;
}
