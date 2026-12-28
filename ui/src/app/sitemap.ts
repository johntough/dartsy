import type { MetadataRoute } from "next";
import { GUIDES, GUIDES_PATH } from "@/lib/guides";
import { SITE_URL } from "@/lib/site";

/** The pages worth finding in a search. The rest need signing in, or ask not to be listed. */
export default function sitemap(): MetadataRoute.Sitemap {
  return ["/", GUIDES_PATH, ...Object.values(GUIDES).map(({ path }) => path)].map((path) => ({ url: `${SITE_URL}${path}` }));
}
