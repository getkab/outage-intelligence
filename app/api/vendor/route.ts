import { NextRequest, NextResponse } from "next/server";
import { getBoard, getVendorServices, RANK, type Level } from "@/lib/data";
import { vendorNote, METHOD } from "@/lib/views";

export const revalidate = 60;

// Everything this board monitors for one vendor. The slug is validated; nothing here fetches an outside address.
export async function GET(req: NextRequest) {
  const slug = req.nextUrl.searchParams.get("slug") ?? "";
  if (!/^[a-z0-9-]{1,60}$/.test(slug)) return NextResponse.json({ error: "bad slug" }, { status: 400 });
  const board = await getBoard();
  const v = board.rows.find((r) => r.slug === slug);
  if (!v) return NextResponse.json({ error: "not found" }, { status: 404 });
  const services = v.sources.some((s) => s.kind === "statuspage_v2") ? await getVendorServices(v.id) : [];
  const groups = new Map<string, { name: string; status: Level; count: number }>();
  for (const s of services) {
    const name = s.group_name ?? s.name;
    const g = groups.get(name) ?? { name, status: "operational" as Level, count: 0 };
    g.count++; if (RANK[s.status] > RANK[g.status]) g.status = s.status;
    groups.set(name, g);
  }
  const list = Array.from(groups.values());
  const kinds = Array.from(new Set(v.sources.filter((s) => s.kind !== "none").map((s) => METHOD[s.kind])));
  const mine = [...board.incidents, ...board.maintenance].filter((i) => i.vendor_id === v.id);
  return NextResponse.json({
    vendor: { slug: v.slug, name: v.name, category: v.category, state: v.state, note: vendorNote(v), pageUrl: v.pageUrl, lastSuccess: v.lastSuccess, intervalMinutes: v.intervalMinutes, method: kinds.length ? kinds.join(" and ") : v.sources.length ? "Status page exists, not collected" : "No public source" },
    groups: list.slice(0, 400), total: list.length,
    incidents: mine.slice(0, 60).map((i) => ({ id: i.id, title: i.title, severity: i.severity, startedAt: i.vendor_started_at ?? i.first_observed_at, isMaintenance: i.is_maintenance })),
  }, { headers: { "Cache-Control": "public, s-maxage=60" } });
}
