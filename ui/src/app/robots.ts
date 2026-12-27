import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

/**
 * Search engines may read every page. Those they mustn't list (leagues, which have players' names) say so themselves,
 * which only works if they can be read: so nothing is disallowed here.
 */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/" }, sitemap: `${SITE_URL}/sitemap.xml` };
}
