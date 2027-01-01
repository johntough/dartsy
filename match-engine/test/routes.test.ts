import { describe, expect, it } from 'vitest';
import { PUBLIC_ROUTE_KEYS, ROUTE_KEYS as LEAGUE_ROUTE_KEYS } from '../../league-service/src/routes';
import { DEVICE_ROUTE_KEYS, PUBLIC_ROUTE_KEYS as PUBLIC_TOURNAMENT_ROUTE_KEYS, ROUTE_KEYS as TOURNAMENT_ROUTE_KEYS } from '../../tournament-service/src/routes';
import { ROUTE_KEYS } from '../src/routes';

// The three services' routes are on one HTTP API, which the local gateway stands in for. How a route is matched is tested in
// shared/test/routes.test.ts.
describe("the API's routes", () => {
  const all: string[] = [...ROUTE_KEYS, ...TOURNAMENT_ROUTE_KEYS, ...DEVICE_ROUTE_KEYS, ...LEAGUE_ROUTE_KEYS, ...PUBLIC_ROUTE_KEYS, ...PUBLIC_TOURNAMENT_ROUTE_KEYS];

  it('are each in one service only: the API refuses the same route twice', () => {
    expect(new Set(all).size).toBe(all.length);
  });

  it('include none that API Gateway would treat as a catch-all', () => {
    for (const key of all) {
      expect(key).toMatch(/^(GET|POST|PUT|DELETE) \/[\w/{}-]+$/);
      expect(key).not.toContain('+}');
    }
  });

  it("are tournament-service's under /tournaments, /tournament-codes, /tournament-invitations, /tournament-registrations and /venues, league-service's under the leagues' paths and /public, and match-engine's everywhere else", () => {
    const isTournaments = (key: string) => /^[A-Z]+ \/(tournaments|tournament-codes|tournament-invitations|tournament-registrations|venues)(\/|$)/.test(key);
    const isLeagues = (key: string) => /^[A-Z]+ \/(leagues|league-addresses|league-codes|league-invitations)(\/|$)/.test(key);
    expect(TOURNAMENT_ROUTE_KEYS.every(isTournaments)).toBe(true);
    expect(LEAGUE_ROUTE_KEYS.every(isLeagues)).toBe(true);
    expect(ROUTE_KEYS.some((key) => isTournaments(key) || isLeagues(key))).toBe(false);
  });

  // Adding a route here leaves its function as the only check on who's asking.
  it('have a signed-in caller, but for the five that the devices scoring boards use, and the public ones below', () => {
    expect(DEVICE_ROUTE_KEYS).toEqual([
      'POST /boards/pair',
      'GET /board',
      'POST /board/matches/{matchIndex}/start',
      'PUT /board/matches/{matchIndex}',
      'PUT /board/matches/{matchIndex}/visits',
    ]);
  });

  // Anyone on the internet can call these (specs: leagues, D38; group-tournaments, D31).
  it('include only five public ones, which view a league or a tournament', () => {
    expect(PUBLIC_ROUTE_KEYS).toEqual([
      'GET /public/leagues/{leagueId}',
      'GET /public/leagues/{leagueId}/seasons/{seasonId}/divisions/{division}',
    ]);
    expect(PUBLIC_TOURNAMENT_ROUTE_KEYS).toEqual([
      'GET /public/tournaments/{tournamentId}',
      'GET /public/tournaments/{tournamentId}/matches/{matchIndex}/stats',
      'GET /public/tournaments/{tournamentId}/champion',
    ]);
  });
});
