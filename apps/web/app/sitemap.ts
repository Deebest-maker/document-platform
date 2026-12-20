import type { MetadataRoute } from "next";
import { buildSitemap } from "../lib/seo";

// A static export needs the route to say it is built once (M8A, ADR-040); with
// no setting it is already static, so the normal build is unchanged.
export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  return buildSitemap();
}
