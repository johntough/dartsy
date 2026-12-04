import { NextRequest, NextResponse } from 'next/server';
import { COGNITO, COGNITO_REGION, MATCH_ENGINE_URL } from '@/lib/config';

/**
 * Content-Security-Policy with a per-request nonce, as in the Next.js CSP guide. Tokens are held in the browser, so
 * the CSP is what makes an injected script hard to run (Cognito spec, D10).
 *
 * Starts as Content-Security-Policy-Report-Only: violations show in the browser console but nothing is blocked. Once a
 * sign-in, a local match and a remote match run without violations, set CSP_MODE=enforce (read at runtime).
 */
export function middleware(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const isDev = process.env.NODE_ENV === 'development';

  const matchEngine = new URL(MATCH_ENGINE_URL);
  const matchEngineWs = `${matchEngine.protocol === 'https:' ? 'wss:' : 'ws:'}//${matchEngine.host}`;

  const csp = [
    `default-src 'self'`,
    // 'unsafe-eval' only for `next dev` (React refresh).
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? ` 'unsafe-eval'` : ''}`,
    // Inline styles are set by component libraries; a much smaller risk than inline scripts.
    `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`,
    `font-src 'self' https://fonts.gstatic.com`,
    `img-src 'self' data: https://placehold.co`,
    // match-engine (HTTP, SSE and SockJS's native WebSocket transport), Cognito's OAuth endpoints and its API
    // (token refresh).
    [
      `connect-src 'self'`,
      matchEngine.origin,
      matchEngineWs,
      COGNITO.domain && `https://${COGNITO.domain}`,
      `https://cognito-idp.${COGNITO_REGION}.amazonaws.com`,
    ].filter(Boolean).join(' '),
    `frame-ancestors 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `object-src 'none'`,
  ].join('; ');

  const cspHeader = process.env.CSP_MODE === 'enforce'
    ? 'Content-Security-Policy'
    : 'Content-Security-Policy-Report-Only';

  // Next reads the nonce from the request's CSP header and adds it to the inline scripts it renders.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set(cspHeader, csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set(cspHeader, csp);
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  // Add Strict-Transport-Security once the app is served over HTTPS.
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
