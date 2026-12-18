/** A construct ID for a route key, e.g. "PUT /match/local/{matchId}/updateState" -> "RoutePutMatchLocalMatchIdUpdateState". */
export function routeConstructId(routeKey: string): string {
  const [method, path] = routeKey.split(' ') as [string, string];
  const capitalise = (word: string) => word[0]!.toUpperCase() + word.slice(1);
  return `Route${capitalise(method.toLowerCase())}${path.split(/[^A-Za-z0-9]+/).filter(Boolean).map(capitalise).join('')}`;
}
