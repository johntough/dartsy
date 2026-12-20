import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import './globals.css';
import { Toaster } from "@/components/ui/toaster"
import { THEME_SCRIPT } from '@/lib/theme-script';

const title = 'Dartsy';
const description = 'The ultimate darts scoring app.';
// Link previews (WhatsApp, Slack, iMessage, social sites) need an absolute image URL; metadataBase makes it absolute.
const previewImage = { url: '/images/dart.png', width: 512, height: 512, alt: 'Dartsy' };

export const metadata: Metadata = {
  metadataBase: new URL('https://www.dartsy.co.uk'),
  title,
  description,
  openGraph: {
    type: 'website',
    url: '/',
    siteName: title,
    title,
    description,
    images: [previewImage],
  },
  twitter: {
    // The image is square, so the small card suits it better than summary_large_image.
    card: 'summary',
    title,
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
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" />
      </head>
      <body className="font-sans antialiased">
        {children}
        <Toaster />
      </body>
    </html>
  );
}
