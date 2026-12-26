import { beforeEach, describe, expect, it } from "vitest";
import { newFixtureId, swapSides } from "@/lib/fixtures";
import * as limits from "@/lib/league";
import { type Fixture, readDivision, readIsFree, readLeague } from "@/lib/league";
import type { CreateLeagueRequest, CreateSeasonRequest } from "@/lib/league-requests";
import {
  addressProblem,
  addTeams,
  chosenDivisions,
  cleanDescription,
  isLeagueName,
  seasonNameProblem,
  setupFrom,
  startLimits,
  suggestAddress,
  toRules,
} from "@/lib/league-setup";

/*
 * Leagues between the UI and league-service (spec: leagues). Its real handler, over its in-memory test repository, is
 * driven by the UI's own request bodies and read with the UI's readers, and what the wizards let through is checked
 * against its schemas. This imports code from league-service and shared, so run `npm ci` in those too (CI does).
 */

// handler.ts reads its configuration when it's loaded, so set it first; its real AWS clients are never called.
process.env.AWS_REGION ??= "eu-west-2";
process.env.POWERTOOLS_LOG_LEVEL ??= "SILENT";
const { createHandler } = await import("../../../league-service/src/handler");
const { LeagueService } = await import("../../../league-service/src/league-service");
const server = await import("../../../league-service/src/league");
const { MAX_FIXTURES: SERVER_MAX_FIXTURES } = await import("../../../league-service/src/fixture-rules");
const { MAX_FIXTURES } = await import("@/lib/fixtures");
const { FakeCreatorNames, FakeLeagueRepository } = await import("../../../league-service/test/fakes");
const { apiEvent } = await import("../../../league-service/test/events");

const LEAGUE_ID = "00000000-0000-4000-8000-000000000001";
const SEASON_ID = "00000000-0000-4000-8000-000000000101";

let handler: ReturnType<typeof createHandler>;

beforeEach(() => {
  let ids = 900;
  handler = createHandler({
    leagueService: new LeagueService(new FakeLeagueRepository(), () => `id-${ids++}`),
    creatorNames: new FakeCreatorNames(),
  });
});

async function send(method: string, path: string, body?: unknown, subject = "alice") {
  const response = await handler(apiEvent(method, path, { subject, body }));
  return { status: response.statusCode, body: JSON.parse(response.body ?? "null") as unknown };
}

/** The body of a successful response. */
async function call(method: string, path: string, body?: unknown, subject?: string): Promise<unknown> {
  const response = await send(method, path, body, subject);
  expect(response.status, `${method} ${path}`).toBeLessThan(300);
  return response.body;
}

const league: CreateLeagueRequest = {
  leagueId: LEAGUE_ID,
  name: "Café & Bar Darts",
  description: cleanDescription("Mondays\r\n\t8pm "),
  address: suggestAddress("Café & Bar Darts"),
  isPublic: true,
  divisions: chosenDivisions(addTeams(setupFrom([["Anchor", "Bell"], ["Crown"]]), 1, "Dolphin\nEagle").setup),
  rules: toRules({ bestOf: 12, win: 3, draw: 1 }),
};
const season: CreateSeasonRequest = {
  seasonId: SEASON_ID,
  name: "Winter",
  startDate: startLimits(new Date()).min,
  divisions: league.divisions,
  rules: toRules({ bestOf: 11, win: 2, draw: 1 }),
  expectedVersion: 1,
};
const fixture = (homeId: string, awayId: string): Fixture => ({ fixtureId: newFixtureId([]), date: season.startDate, homeId, awayId });
const seasonUrl = `/leagues/${LEAGUE_ID}/seasons/${SEASON_ID}`;

describe("league-service's responses, read by the UI", () => {
  it("a league, from the wizard's request", async () => {
    expect(readIsFree(await call("GET", `/league-addresses/${league.address}`))).toBe(true);
    const created = readLeague(await call("POST", "/leagues", league));

    expect(created).toMatchObject({ leagueId: LEAGUE_ID, address: "cafe-and-bar-darts", seasons: [] });
    expect(created.manage).toEqual({ version: 1, setup: { divisions: league.divisions, rules: league.rules } });
    expect(readLeague(await call("GET", `/leagues/${LEAGUE_ID}`))).toEqual(created);
    expect(readIsFree(await call("GET", `/league-addresses/${league.address}`))).toBe(false);
    // Taken since it was checked: what sends the wizard back to its first step.
    expect((await send("POST", "/leagues", { ...league, leagueId: SEASON_ID })).status).toBe(409);
  });

  it("a season, its fixtures saved, then live with a date changed, for its administrators and a viewer", async () => {
    await call("POST", "/leagues", league);
    const drafted = readLeague(await call("POST", `/leagues/${LEAGUE_ID}/seasons`, season));
    expect(drafted.seasons).toEqual([{ seasonId: SEASON_ID, name: "Winter", status: "draft", divisionCount: 2 }]);
    expect(drafted.manage!.setup.rules).toEqual({ bestOf: 11, win: 2, draw: null });

    const empty = readDivision(await call("GET", `${seasonUrl}/divisions/2`));
    expect(empty).toMatchObject({ division: 2, fixtures: [], season: { startDate: season.startDate, status: "draft" } });
    expect(empty.teams.map((team) => team.name)).toEqual(["Crown", "Dolphin", "Eagle"]);
    // What the editor's Go live button waits for.
    expect((await send("PUT", `${seasonUrl}/status`, { status: "live", expectedVersion: 2 })).status).toBe(409);

    const saved = [];
    for (const division of [1, 2]) {
      const fixtures = [fixture("t1", "t2")];
      saved.push(readDivision(await call("PUT", `${seasonUrl}/divisions/${division}/fixtures`, { fixtures, expectedVersion: 1 })));
      expect(saved.at(-1)).toMatchObject({ fixtures, version: 2 });
    }
    // Saving fixtures leaves the league's version alone, so the editor can go live from the one it loaded.
    const live = readLeague(await call("PUT", `${seasonUrl}/status`, { status: "live", expectedVersion: drafted.manage!.version }));
    expect(live.seasons[0]!.status).toBe("live");

    const [first] = saved[0]!.fixtures;
    const save = (fixtures: Fixture[]) => send("PUT", `${seasonUrl}/divisions/1/fixtures`, { fixtures, expectedVersion: 2 });
    expect((await save([swapSides(first!)])).status).toBe(409);
    expect(readDivision((await save([{ ...first!, date: startLimits(new Date()).max }])).body).version).toBe(3);

    expect(readLeague(await call("GET", `/leagues/${LEAGUE_ID}`, undefined, "bob")).manage).toBeNull();
  });
});

describe("the wizards' rules are league-service's", () => {
  const accepts = (schema: { safeParse: (value: unknown) => { success: boolean } }, value: unknown) => schema.safeParse(value).success;

  it("limits", () => {
    expect(limits.MAX_DIVISIONS).toBe(server.MAX_DIVISIONS);
    expect(limits.MAX_TEAMS).toBe(server.MAX_TEAMS);
    expect(limits.MAX_SEASONS).toBe(server.MAX_SEASONS);
    expect(MAX_FIXTURES).toBe(SERVER_MAX_FIXTURES);
    const withRules = (rules: object) => accepts(server.RulesSchema, { bestOf: 1, win: 1, draw: null, ...rules });
    expect([limits.MAX_BEST_OF, limits.MAX_BEST_OF + 2].map((bestOf) => withRules({ bestOf }))).toEqual([true, false]);
    expect([limits.MAX_WIN_POINTS, limits.MAX_WIN_POINTS + 1].map((win) => withRules({ win }))).toEqual([true, false]);
    const withDescription = (description: string) => accepts(server.CreateLeagueRequestSchema, { ...league, description });
    expect([limits.DESCRIPTION_MAX_LENGTH, limits.DESCRIPTION_MAX_LENGTH + 1].map((length) => withDescription("x".repeat(length)))).toEqual([true, false]);
  });

  it.each(["abc", "ab", "a".repeat(30), "a".repeat(31), "a-b", "a--b", "-ab", "ab-", "a_b", "café", "new", "season", "join", "123", "", "a b"])(
    "address %j",
    (address) => {
      expect(addressProblem(address) === null).toBe(accepts(server.AddressSchema, address));
    },
  );

  it.each(["Winter", "東京", "!!", " ", "a".repeat(30), "a".repeat(31), "a".repeat(40), "a".repeat(41), "tab\there", "zero\u200bwidth", "👍"])(
    "name %j",
    (name) => {
      expect(isLeagueName(name), "league").toBe(accepts(server.CreateLeagueRequestSchema, { ...league, name }));
      expect(seasonNameProblem(name, []) === null, "season").toBe(accepts(server.CreateSeasonRequestSchema, { ...season, name }));
      const teams = addTeams(setupFrom([["Anchor", "Bell"]]), 0, name).refused.length === 0 ? ["Anchor", name] : null;
      // What's typed is split at tabs, and nothing is added for a blank.
      if (!/[\t]|^\s*$/.test(name)) {
        expect(teams !== null, "team").toBe(accepts(server.CreateLeagueRequestSchema, { ...league, divisions: [["Anchor", name]] }));
      }
    },
  );

  it("descriptions, whatever's pasted", () => {
    const description = cleanDescription("a\tb\r\nc\u0000\u200d👨‍👩‍👧\n\nd");
    expect(accepts(server.CreateLeagueRequestSchema, { ...league, description })).toBe(true);
  });
});
