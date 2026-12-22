import { NextRequest, NextResponse } from 'next/server';
import { COGNITO, COGNITO_REGION, LIVE_EVENTS, MATCH_ENGINE_URL } from '@/lib/config';

/**
 * Content-Security-Policy with a per-request nonce, as in the Next.js CSP guide. Tokens are held in the browser, so
 * the CSP is what makes an injected script hard to run (Cognito spec, D10).
 *
 * Enforced: the browser blocks whatever the policy doesn't allow. Every browser test runs against it (ui/e2e,
 * ui/e2e-stack) and fails on a violation. CSP_MODE=report-only is the way back if it blocks something it shouldn't:
 * the browser then only reports violations, in its console. Set in Amplify, it takes effect on the next deploy.
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const isDev = process.env.NODE_ENV === 'development';

  const matchEngine = new URL(MATCH_ENGINE_URL);

  const csp = [
    `default-src 'self'`,
    // 'unsafe-eval' only for `next dev` (React refresh).
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? ` 'unsafe-eval'` : ''}`,
    // Inline styles are set by component libraries; a much smaller risk than inline scripts.
    `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`,
    `font-src 'self' https://fonts.gstatic.com`,
    `img-src 'self' data:`,
    // match-engine's HTTP API, Cognito's OAuth endpoints and its API (token refresh), and live viewing's WebSocket
    // (spec: tournament-live-viewing, D16): only its realtime host is connected to; the HTTP host is only named in it.
    [
      `connect-src 'self'`,
      matchEngine.origin,
      COGNITO.domain && `https://${COGNITO.domain}`,
      `https://cognito-idp.${COGNITO_REGION}.amazonaws.com`,
      LIVE_EVENTS.realtimeHost && `wss://${LIVE_EVENTS.realtimeHost}`,
    ].filter(Boolean).join(' '),
    `frame-ancestors 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `object-src 'none'`,
  ].join('; ');

  const cspHeader = process.env.CSP_MODE === 'report-only'
    ? 'Content-Security-Policy-Report-Only'
    : 'Content-Security-Policy';

  // Next reads the nonce from the request's CSP header and adds it to the inline scripts it renders.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set(cspHeader, csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set(cspHeader, csp);
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  // Strict-Transport-Security is added by Amplify Hosting.
  return response;
}

export const config = {
  matcher: [
    {
      // Pages only: not static assets, images or prefetches.
      source: '/((?!api|_next/static|_next/image|favicon.ico).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
