import type { Metadata } from "next";
import { GUIDES, type GuideName } from "@/lib/guides";
import { publicPage } from "@/lib/page-metadata";
import { SITE_NAME } from "@/lib/site";

export function guideMetadata(name: GuideName): Metadata {
  const { path, searchTitle, description } = GUIDES[name];
  return publicPage({ path, title: `${searchTitle} | ${SITE_NAME}`, description });
}
