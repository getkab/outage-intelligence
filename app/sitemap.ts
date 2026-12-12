import type { MetadataRoute } from "next";
import { SITE } from "@/lib/site";
const PAGES = ["", "/incidents", "/vendors", "/maintenance", "/kev", "/sources", "/about"];
export default function sitemap(): MetadataRoute.Sitemap {
  return PAGES.map((p) => ({ url: `${SITE.url}${p}`, changeFrequency: p === "/about" ? "monthly" : "always" }));
}
