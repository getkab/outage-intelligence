import Shell from "@/components/Shell";
import { getBoard, getHistory } from "@/lib/data";
import { vendorViews, incidentViews } from "@/lib/views";
import { Overview } from "@/components/Board";

export const revalidate = 60;

export default async function Page() {
  const [b, history] = await Promise.all([getBoard(), getHistory().catch(() => [])]);
  return <Shell><Overview vendors={vendorViews(b)} incidents={incidentViews(b)} history={history} /></Shell>;
}
