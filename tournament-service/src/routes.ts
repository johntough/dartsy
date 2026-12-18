/**
 * tournament-service's routes, as API Gateway route keys, on the same HTTP API as match-engine's
 * (match-engine/src/routes.ts, which says why there's one per endpoint). The single list behind the handler's route
 * table, the local gateway and the HTTP API's routes in infra/. No imports: infra/ imports this file directly.
 */
export const ROUTE_KEYS = [
  'POST /tournaments',
  'GET /tournaments',
  'GET /tournaments/{tournamentId}',
  'PUT /tournaments/{tournamentId}',
  'POST /tournaments/{tournamentId}/draw',
  'PUT /tournaments/{tournamentId}/matches/{matchIndex}',
  'PUT /tournaments/{tournamentId}/matches/{matchIndex}/schedule',
  'PUT /tournaments/{tournamentId}/boards',
  'PUT /tournaments/{tournamentId}/players/{line}',
  'DELETE /tournaments/{tournamentId}',
  'GET /venues',
  'GET /venues/{venueKey}/tournaments',
] as const;

export type RouteKey = (typeof ROUTE_KEYS)[number];
