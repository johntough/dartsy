/**
 * league-service's routes, as API Gateway route keys, on the same HTTP API as match-engine's
 * (match-engine/src/routes.ts, which says why there's one per endpoint). The single list behind the handler's route
 * table, the local gateway and the HTTP API's routes in infra/. No imports: infra/ imports this file directly.
 */
export const ROUTE_KEYS = [
  'POST /leagues',
  'POST /leagues/forgetMe',
  'POST /league-codes/check',
  'GET /leagues',
  'GET /league-addresses/{address}',
  'GET /leagues/{leagueId}',
  'PUT /leagues/{leagueId}',
  'DELETE /leagues/{leagueId}',
  'POST /leagues/{leagueId}/seasons',
  'PUT /leagues/{leagueId}/seasons/{seasonId}',
  'DELETE /leagues/{leagueId}/seasons/{seasonId}',
  'PUT /leagues/{leagueId}/seasons/{seasonId}/status',
  'GET /leagues/{leagueId}/seasons/{seasonId}/divisions/{division}',
  'PUT /leagues/{leagueId}/seasons/{seasonId}/divisions/{division}/fixtures',
  'PUT /leagues/{leagueId}/seasons/{seasonId}/divisions/{division}/fixtures/{fixtureId}/result',
  'PUT /leagues/{leagueId}/seasons/{seasonId}/divisions/{division}/teams/{teamId}',
  'PUT /leagues/{leagueId}/seasons/{seasonId}/divisions/{division}/teams/{teamId}/removal',
  'PUT /leagues/{leagueId}/seasons/{seasonId}/divisions/{division}/play-offs/{playOffId}',
  'DELETE /leagues/{leagueId}/seasons/{seasonId}/divisions/{division}/play-offs/{playOffId}',
  'POST /leagues/{leagueId}/invitations',
  'DELETE /leagues/{leagueId}/invitations/{invitationId}',
  'DELETE /leagues/{leagueId}/administrators/{adminId}',
  'POST /league-invitations/check',
  'POST /league-invitations/accept',
] as const;

export type RouteKey = (typeof ROUTE_KEYS)[number];

/**
 * The read-only routes under /public, for people who aren't signed in (spec: leagues, D38): these have no JWT
 * authorizer, so their functions are given no caller.
 */
export const PUBLIC_ROUTE_KEYS = [
  'GET /public/leagues/{leagueId}',
  'GET /public/leagues/{leagueId}/seasons/{seasonId}/divisions/{division}',
] as const;

export type PublicRouteKey = (typeof PUBLIC_ROUTE_KEYS)[number];
