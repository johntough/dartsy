import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
// Inter, served from this site: asking Google for it would tell Google each visitor's IP address (see /privacy).
import '@fontsource-variable/inter';
import './globals.css';
import { Toaster } from "@/components/ui/toaster"
import { linkPreview } from '@/lib/page-metadata';
import { SESSION_SCRIPT } from '@/lib/session-script';
import { HOME_TITLE, SITE_DESCRIPTION, SITE_NAME, SITE_URL } from '@/lib/site';
import { THEME_SCRIPT } from '@/lib/theme-script';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: SITE_NAME,
  description: SITE_DESCRIPTION,
  ...linkPreview(HOME_TITLE),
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
    // The head's scripts may add classes before React hydrates the page.
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* First, so the page is drawn in the player's theme, and as they'll see it, from the start. */}
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: SESSION_SCRIPT }} />
      </head>
      <body className="font-sans antialiased">
        {children}
        <Toaster />
      </body>
    </html>
  );
}
