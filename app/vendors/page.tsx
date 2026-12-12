import Shell from "@/components/Shell";
import { getBoard } from "@/lib/data";
import { dirRows } from "@/lib/views";
import { Directory } from "@/components/Board";

export const revalidate = 60;

export default async function Page() {
  const b = await getBoard();
  const rows = dirRows(b);
  return <Shell><h1>Vendors</h1><Directory rows={rows} categories={Array.from(new Set(rows.map((r) => r.category))).sort()} /></Shell>;
}
