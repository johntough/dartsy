/** A request's route: its key, and the path parameters by name, as they appear in the path (still URL-encoded). */
export interface RouteMatch<K extends string = string> {
  routeKey: K;
  params: Record<string, string>;
}

/**
 * Matches requests to API Gateway route keys, such as "GET /user/me", as the HTTP API does: a {name} matches one
 * non-empty path segment. Gives undefined for no match: API Gateway would answer that request with a 404 itself.
 */
export function routeMatcher<K extends string>(
  routeKeys: readonly K[],
): (method: string, rawPath: string) => RouteMatch<K> | undefined {
  const matchers = routeKeys.map((routeKey) => {
    const [method, path] = routeKey.split(' ') as [string, string];
    const names: string[] = [];
    const pattern = path.replace(/\{(\w+)\}/g, (_, name: string) => {
      names.push(name);
      return '([^/]+)';
    });
    return { routeKey, method, regex: new RegExp(`^${pattern}$`), names };
  });

  return (method, rawPath) => {
    for (const { routeKey, method: routeMethod, regex, names } of matchers) {
      const match = routeMethod === method ? regex.exec(rawPath) : null;
      if (match !== null) {
        return { routeKey, params: Object.fromEntries(names.map((name, i) => [name, match[i + 1]!])) };
      }
    }
    return undefined;
  };
}
