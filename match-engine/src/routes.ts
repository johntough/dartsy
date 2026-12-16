/**
 * The API's routes, as API Gateway route keys. The single list behind the handler's route table, the local gateway and
 * the HTTP API's routes in infra/, so the three can't disagree. No imports: infra/ imports this file directly.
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
  'PUT /user/me/profile',
  'GET /user/me/lifetimeStats',
  'GET /user/me/matches',
  'GET /user/me/matches/{matchId}',
  'POST /practice/roundTheBoard',
  'GET /practice/roundTheBoard/history',
  'POST /tournaments',
  'GET /tournaments',
  'GET /tournaments/{tournamentId}',
  'PUT /tournaments/{tournamentId}/matches/{matchIndex}',
  'PUT /tournaments/{tournamentId}/players/{line}',
  'DELETE /tournaments/{tournamentId}',
  'GET /venues',
  'GET /venues/{venueKey}/tournaments',
] as const;

export type RouteKey = (typeof ROUTE_KEYS)[number];

export interface RouteMatch {
  routeKey: RouteKey;
  /** The path parameters by name, as they appear in the path (still URL-encoded). */
  params: Record<string, string>;
}

/** Each route key's method, and its path as a regex: a {name} matches one non-empty path segment, as in API Gateway. */
const MATCHERS = ROUTE_KEYS.map((routeKey) => {
  const [method, path] = routeKey.split(' ') as [string, string];
  const names: string[] = [];
  const pattern = path.replace(/\{(\w+)\}/g, (_, name: string) => {
    names.push(name);
    return '([^/]+)';
  });
  return { routeKey, method, regex: new RegExp(`^${pattern}$`), names };
});

/** The route a request matches, or undefined: API Gateway would answer that request with a 404 itself. */
export function matchRoute(method: string, rawPath: string): RouteMatch | undefined {
  for (const { routeKey, method: routeMethod, regex, names } of MATCHERS) {
    const match = routeMethod === method ? regex.exec(rawPath) : null;
    if (match !== null) {
      return { routeKey, params: Object.fromEntries(names.map((name, i) => [name, match[i + 1]!])) };
    }
  }
  return undefined;
}
