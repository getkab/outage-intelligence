import { NextRequest, NextResponse } from "next/server";
import { getBoard, getVendorServices, RANK, LABEL, type Level } from "@/lib/data";

export const revalidate = 60;

// Items are "vendor-slug" or "vendor-slug~Component or group name". Input is validated and capped; nothing here fetches an outside address.
const SLUG = /^[a-z0-9-]{1,60}$/;
const NAME = /^[^"\\<>]{1,120}$/;

export async function GET(req: NextRequest) {
  const raw = (req.nextUrl.searchParams.get("items") ?? "").split("|").map((s) => s.trim()).filter(Boolean).slice(0, 80);
  const parsed = raw.map((key) => { const [slug, ...rest] = key.split("~"); return { key, slug, name: rest.join("~") }; })
    .filter((p) => SLUG.test(p.slug) && (!p.name || NAME.test(p.name)));
  if (!parsed.length) return NextResponse.json({ items: [] });

  const board = await getBoard();
  const bySlug = new Map(board.rows.map((r) => [r.slug, r]));
  const needServices = Array.from(new Set(parsed.filter((p) => p.name && bySlug.has(p.slug)).map((p) => p.slug)));
  const services = new Map<string, Awaited<ReturnType<typeof getVendorServices>>>();
  await Promise.all(needServices.map(async (slug) => { services.set(slug, await getVendorServices(bySlug.get(slug)!.id)); }));

  const items = parsed.map((p) => {
    const v = bySlug.get(p.slug);
    if (!v) return { key: p.key, label: p.name || p.slug, vendor: p.slug, vendorSlug: p.slug, state: "unknown", description: "This vendor is no longer in the directory.", openIncidents: 0, lastChecked: null, pageUrl: null };
    const base = { key: p.key, vendor: v.name, vendorSlug: v.slug, openIncidents: v.openIncidents, lastChecked: v.lastSuccess, pageUrl: v.pageUrl };
    if (!p.name) {
      const description = v.state === "no_source" ? "This vendor has no public status source." : v.state === "page_only" ? "A status page exists but this board does not collect it yet."
        : v.state === "stale" ? `Collection is failing. Last known status: ${LABEL[v.lastKnown ?? "unknown"]}.` : v.description ?? LABEL[v.state];
      return { ...base, label: v.name, state: v.state, description };
    }
    if (v.state === "no_source" || v.state === "page_only") return { ...base, label: p.name, state: v.state, description: `${v.name} has no collected status source.` };
    const match = (services.get(p.slug) ?? []).filter((s) => s.group_name === p.name || s.name === p.name);
    if (!match.length) return { ...base, label: p.name, state: "unknown", description: `${v.name} does not list this product on its status page.` };
    let worst: Level = "operational";
    for (const m of match) if (RANK[m.status] > RANK[worst]) worst = m.status;
    const bad = match.filter((m) => m.status !== "operational").length;
    const state = v.state === "stale" ? "stale" : worst;
    return { ...base, label: p.name, state, description: v.state === "stale" ? `Collection is failing. Last known status: ${LABEL[worst]}.` : bad ? `${bad} of ${match.length} components affected` : `${match.length} component${match.length === 1 ? "" : "s"} operational` };
  });
  return NextResponse.json({ items, generatedAt: board.generatedAt }, { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=30" } });
}
