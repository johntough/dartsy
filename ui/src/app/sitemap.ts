import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

/** The pages worth finding in a search. The rest need signing in, or ask not to be listed. */
export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: `${SITE_URL}/` }];
}
