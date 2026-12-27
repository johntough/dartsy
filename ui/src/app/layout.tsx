import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
// Inter, served from this site: asking Google for it would tell Google each visitor's IP address (see /privacy).
import '@fontsource-variable/inter';
import './globals.css';
import { Toaster } from "@/components/ui/toaster"
import { HOME_TITLE, SITE_DESCRIPTION as description, SITE_URL } from '@/lib/site';
import { THEME_SCRIPT } from '@/lib/theme-script';

const title = 'Dartsy';
// Link previews (WhatsApp, Slack, iMessage, social sites) need an absolute image URL; metadataBase makes it absolute.
const previewImage = { url: '/images/dart.png', width: 512, height: 512, alt: 'Dartsy' };

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title,
  description,
  openGraph: {
    type: 'website',
    url: '/',
    siteName: title,
    title: HOME_TITLE,
    description,
    images: [previewImage],
  },
  twitter: {
    // The image is square, so the small card suits it better than summary_large_image.
    card: 'summary',
    title: HOME_TITLE,
    description,
    images: [previewImage],
  },
};

// To the screen's edges, as a native app is: the bottom bar pads itself clear of the iPhone's home indicator.
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Reading the request headers makes every page render per request, which the CSP nonce set in proxy.ts needs:
  // Next adds the nonce to its own inline scripts only when it renders the page.
  const nonce = (await headers()).get('x-nonce') ?? undefined;

  return (
    // The theme script may add the dark class before React hydrates the page.
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* First, so the page is drawn in the player's theme from the start. */}
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="font-sans antialiased">
        {children}
        <Toaster />
      </body>
    </html>
  );
}
