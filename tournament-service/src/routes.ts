/**
 * tournament-service's routes, as API Gateway route keys, on the same HTTP API as match-engine's
 * (match-engine/src/routes.ts, which says why there's one per endpoint). The single list behind the handler's route
 * table, the local gateway and the HTTP API's routes in infra/. No imports: infra/ imports this file directly.
 */
export const ROUTE_KEYS = [
  'POST /tournaments',
  'POST /tournaments/forgetMe',
  'POST /tournament-codes/check',
  'GET /tournaments',
  'GET /tournaments/{tournamentId}',
  'PUT /tournaments/{tournamentId}',
  'POST /tournaments/{tournamentId}/draw',
  'PUT /tournaments/{tournamentId}/matches/{matchIndex}',
  'PUT /tournaments/{tournamentId}/matches/{matchIndex}/schedule',
  'PUT /tournaments/{tournamentId}/matches/{matchIndex}/marker',
  'PUT /tournaments/{tournamentId}/groups/{group}/bull',
  'PUT /tournaments/{tournamentId}/boards',
  'PUT /tournaments/{tournamentId}/visibility',
  'POST /tournaments/{tournamentId}/boards/{board}/pairing',
  'DELETE /tournaments/{tournamentId}/boards/{board}/pairing',
  'GET /tournaments/{tournamentId}/matches/{matchIndex}/stats',
  'GET /tournaments/{tournamentId}/matches/{matchIndex}/live',
  'GET /tournaments/{tournamentId}/champion',
  'PUT /tournaments/{tournamentId}/players/{line}',
  'DELETE /tournaments/{tournamentId}/players/{line}',
  'DELETE /tournaments/{tournamentId}',
  'POST /tournaments/{tournamentId}/registration',
  'DELETE /tournaments/{tournamentId}/registration',
  'PUT /tournaments/{tournamentId}/registration-settings',
  'POST /tournaments/{tournamentId}/registrations/confirm',
  'POST /tournaments/{tournamentId}/registrations/{registrationId}/unconfirm',
  'DELETE /tournaments/{tournamentId}/registrations/{registrationId}',
  'POST /tournaments/{tournamentId}/players',
  'POST /tournaments/{tournamentId}/players/remove',
  'GET /tournament-registrations',
  'POST /tournaments/{tournamentId}/invitations',
  'DELETE /tournaments/{tournamentId}/invitations/{invitationId}',
  'DELETE /tournaments/{tournamentId}/administrators/{adminId}',
  'POST /tournament-invitations/check',
  'POST /tournament-invitations/accept',
  'GET /venues',
  'GET /venues/{venueKey}/tournaments',
] as const;

export type RouteKey = (typeof ROUTE_KEYS)[number];

/**
 * The routes for devices that score a board (spec: tournament-board-scoring), which aren't signed in: these have no JWT
 * authorizer. board-service.ts checks each request's own credential before anything else: the board's token, or for
 * pairing the code in the body.
 */
export const DEVICE_ROUTE_KEYS = [
  'POST /boards/pair',
  'GET /board',
  'POST /board/matches/{matchIndex}/start',
  'PUT /board/matches/{matchIndex}',
  'PUT /board/matches/{matchIndex}/visits',
] as const;

export type DeviceRouteKey = (typeof DEVICE_ROUTE_KEYS)[number];

/**
 * The read-only routes under /public, for people who aren't signed in (spec: group-tournaments, D31): these have no JWT
 * authorizer, so their functions are given no caller.
 */
export const PUBLIC_ROUTE_KEYS = [
  'GET /public/tournaments/{tournamentId}',
  'GET /public/tournaments/{tournamentId}/matches/{matchIndex}/stats',
  'GET /public/tournaments/{tournamentId}/champion',
] as const;

export type PublicRouteKey = (typeof PUBLIC_ROUTE_KEYS)[number];
