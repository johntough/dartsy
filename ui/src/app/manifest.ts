import type { MetadataRoute } from "next";
import { SITE_DESCRIPTION } from "@/lib/site";

/** How a phone shows Dartsy once it's added to the home screen: its name, its icon, and without the address bar. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Dartsy",
    short_name: "Dartsy",
    description: SITE_DESCRIPTION,
    start_url: "/",
    display: "standalone",
    background_color: "#f1f5f9",
    theme_color: "#ffffff",
    icons: [
      { src: "/images/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/images/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      // Room around the logo, as Android cuts it to its own shape.
      { src: "/images/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
