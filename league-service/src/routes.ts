/**
 * league-service's routes, as API Gateway route keys, on the same HTTP API as match-engine's
 * (match-engine/src/routes.ts, which says why there's one per endpoint). The single list behind the handler's route
 * table, the local gateway and the HTTP API's routes in infra/. No imports: infra/ imports this file directly.
 *
 * None yet: they come with the features behind them (spec: leagues, Routes and Rollout).
 */
export const ROUTE_KEYS = [] as const;

export type RouteKey = (typeof ROUTE_KEYS)[number];

/**
 * The read-only routes under /public, for people who aren't signed in (spec: leagues, D38): these have no JWT
 * authorizer, so their functions are given no caller.
 */
export const PUBLIC_ROUTE_KEYS = [] as const;

export type PublicRouteKey = (typeof PUBLIC_ROUTE_KEYS)[number];
