import type { Metadata } from "next";
import { SITE_DESCRIPTION, SITE_NAME } from "@/lib/site";

// Link previews (WhatsApp, Slack, iMessage, social sites) need an absolute image URL; the layout's metadataBase makes it absolute.
const previewImage = { url: "/images/dart.png", width: 512, height: 512, alt: SITE_NAME };

/** How a page looks when its link is shared. Next replaces these whole, not field by field, so a page gives them all. */
export function linkPreview(title: string, description: string = SITE_DESCRIPTION, path?: string): Pick<Metadata, "openGraph" | "twitter"> {
  return {
    openGraph: { type: "website", siteName: SITE_NAME, locale: "en_GB", title, description, images: [previewImage], ...(path !== undefined && { url: path }) },
    // The image is square, so the small card suits it better than summary_large_image.
    twitter: { card: "summary", title, description, images: [previewImage] },
  };
}

/** A page to be found in a search: its own title, description, address and link preview. */
export function publicPage({ path, title, description }: { path: string; title: string; description: string }): Metadata {
  return { title, description, alternates: { canonical: path }, robots: { index: true }, ...linkPreview(title, description, path) };
}
