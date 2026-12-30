import type { Metadata } from "next";
import PlayScreen from "@/components/play-screen";
import StructuredData from "@/components/structured-data";
import { publicPage } from "@/lib/page-metadata";
import { HOME_TITLE, SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/site";

export const metadata: Metadata = publicPage({ path: "/", title: HOME_TITLE, description: SITE_DESCRIPTION });

export default function HomePage() {
  return (
    <>
      {/* The name and logo search engines show for the site. */}
      <StructuredData
        data={{
          "@graph": [
            { "@type": "WebSite", name: SITE_NAME, alternateName: "dartsy.co.uk", url: `${SITE_URL}/` },
            { "@type": "Organization", name: SITE_NAME, url: `${SITE_URL}/`, logo: `${SITE_URL}/images/icons/icon-512.png` },
          ],
        }}
      />
      <PlayScreen />
    </>
  );
}
