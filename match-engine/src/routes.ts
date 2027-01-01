/**
 * match-engine's routes, as API Gateway route keys. The single list behind the handler's route table, the local gateway
 * and the HTTP API's routes in infra/, so the three can't disagree. tournament-service and league-service have the API's other
 * routes, each in its own routes.ts. No imports: infra/ imports this file directly.
 *
 * One route per endpoint rather than ANY /{proxy+} (D3): a catch-all route also catches CORS preflights, which then
 * hit the JWT authorizer and fail with 401. With explicit routes no route matches OPTIONS, so API Gateway answers
 * preflights itself, and an unknown path is a 404 from API Gateway without invoking the function.
 */
export const ROUTE_KEYS = [
  'POST /match/local/configure',
  'PUT /match/local/{matchId}/updateState',
  'GET /match/restore/{matchId}',
  'GET /user/me',
  'PUT /user/me',
  'DELETE /user/me',
  'PUT /user/me/profile',
  'PUT /user/me/tournamentEmails',
  'GET /user/me/lifetimeStats',
  'GET /user/me/matches',
  'GET /user/me/matches/{matchId}',
  'POST /practice/roundTheBoard',
  'GET /practice/roundTheBoard/history',
  'POST /practice/bobs27',
  'GET /practice/bobs27/history',
  'POST /practice/finish121',
  'GET /practice/finish121/history',
  'POST /practice/cricket',
  'GET /practice/cricket/history',
] as const;

export type RouteKey = (typeof ROUTE_KEYS)[number];
