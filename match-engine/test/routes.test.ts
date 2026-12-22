import { describe, expect, it } from 'vitest';
import { DEVICE_ROUTE_KEYS, ROUTE_KEYS as TOURNAMENT_ROUTE_KEYS } from '../../tournament-service/src/routes';
import { ROUTE_KEYS } from '../src/routes';

// Both services' routes are on one HTTP API, which the local gateway stands in for. How a route is matched is tested in
// shared/test/routes.test.ts.
describe("the API's routes", () => {
  const all = [...ROUTE_KEYS, ...TOURNAMENT_ROUTE_KEYS, ...DEVICE_ROUTE_KEYS];

  it('are each in one service only: the API refuses the same route twice', () => {
    expect(new Set(all).size).toBe(all.length);
  });

  it('include none that API Gateway would treat as a catch-all', () => {
    for (const key of all) {
      expect(key).toMatch(/^(GET|POST|PUT|DELETE) \/[\w/{}]+$/);
      expect(key).not.toContain('+}');
    }
  });

  it("are tournament-service's under /tournaments and /venues, and match-engine's everywhere else", () => {
    const isTournaments = (key: string) => /^[A-Z]+ \/(tournaments|venues)(\/|$)/.test(key);
    expect(TOURNAMENT_ROUTE_KEYS.every(isTournaments)).toBe(true);
    expect(ROUTE_KEYS.some(isTournaments)).toBe(false);
  });

  // Adding a route here leaves its function as the only check on who's asking.
  it('have a signed-in caller, but for the five that the devices scoring boards use', () => {
    expect(DEVICE_ROUTE_KEYS).toEqual([
      'POST /boards/pair',
      'GET /board',
      'POST /board/matches/{matchIndex}/start',
      'PUT /board/matches/{matchIndex}',
      'PUT /board/matches/{matchIndex}/visits',
    ]);
  });
});
