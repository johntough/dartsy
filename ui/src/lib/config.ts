// Shared by the browser code and the proxy (src/proxy.ts), so this file must not import anything browser-only (e.g. Amplify).

/**
 * match-engine's base URL: the API Gateway HTTP API's invoke URL in AWS, the local gateway container under docker compose.
 * Inlined at build time (Docker build arg).
 */
export const MATCH_ENGINE_URL = process.env.NEXT_PUBLIC_MATCH_ENGINE_URL || 'http://localhost:8080';

/** Cognito settings. NEXT_PUBLIC_* values are inlined at build time (Docker build args). */
export const COGNITO = {
  userPoolId: process.env.NEXT_PUBLIC_COGNITO_USER_POOL_ID ?? '',
  clientId: process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID ?? '',
  domain: process.env.NEXT_PUBLIC_COGNITO_DOMAIN ?? '',
  // Must equal the app client's callback and sign-out URL exactly, trailing slash included.
  appUrl: process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000/',
};

/**
 * Live viewing's Event API (spec: tournament-live-viewing, D14, D16): its HTTP and realtime hosts, as
 * DartsyTournamentService outputs them (LiveEventsHttpDns, LiveEventsRealtimeDns). Without both, a match being watched
 * is read again every few seconds instead, as it is locally and in the e2e tests.
 */
export const LIVE_EVENTS = {
  httpHost: process.env.NEXT_PUBLIC_LIVE_EVENTS_HTTP_HOST ?? '',
  realtimeHost: process.env.NEXT_PUBLIC_LIVE_EVENTS_REALTIME_HOST ?? '',
};

/** The pool's region, from its ID (`eu-west-2_AbCdEf123`). */
export const COGNITO_REGION = COGNITO.userPoolId.split('_')[0] || 'eu-west-2';
