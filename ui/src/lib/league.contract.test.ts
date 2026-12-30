import { beforeEach, describe, expect, it } from "vitest";
import { MAX_ADMINISTRATORS, MAX_INVITATIONS } from "@/lib/administrators";
import { atVenue, newFixtureId, newFreeWeekId, postpone, rearrange, replaceFixture, swapSides } from "@/lib/fixtures";
import { toFreeWeek } from "@/lib/free-weeks";
import { DIVISION_NAME_MAX_LENGTH, divisionNamesProblem } from "@/lib/division-names";
import * as limits from "@/lib/league";
import { VENUE_NAME_MAX_LENGTH } from "@/lib/venues";
import { voidMatches } from "@/lib/league-home";
import { newPlayOff, PLAY_OFF_FORMATS, PLAY_OFF_TITLE_MAX_LENGTH, playOffInputs } from "@/lib/play-offs";
import {
  type Fixture,
  type Removal,
  readDivision,
  readInvitedTo,
  readIsFree,
  readLeague,
  readLeagues,
  readNewInvitation,
  readPlayedDivision,
  readPublicDivision,
  readPublicLeague,
} from "@/lib/league";
import { addEntry, draftFrom, MAX_ENTRIES, scoreProblem, toResult, valueProblem } from "@/lib/league-results";
import { saveReturnTo, takeReturnTo } from "@/lib/return-to";
import type { CreateLeagueRequest, CreateSeasonRequest } from "@/lib/league-requests";
import {
  addressProblem,
  addTeams,
  chosenDivisions,
  chosenRules,
  DEFAULT_FORMAT,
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
const { MAX_FIXTURES: SERVER_MAX_FIXTURES, MAX_FREE_WEEKS: SERVER_MAX_FREE_WEEKS } = await import("../../../league-service/src/fixture-rules");
const resultRules = await import("../../../league-service/src/result-rules");
const { MAX_FIXTURES, MAX_FREE_WEEKS } = await import("@/lib/fixtures");
const { FakeCreatorNames, FakeLeagueRepository, codeOf, hashOf, storedCode } = await import("../../../league-service/test/fakes");
const { apiEvent } = await import("../../../league-service/test/events");

const LEAGUE_ID = "00000000-0000-4000-8000-000000000001";
const SEASON_ID = "00000000-0000-4000-8000-000000000101";

let handler: ReturnType<typeof createHandler>;

beforeEach(() => {
  let ids = 900;
  const repository = new FakeLeagueRepository();
  for (const n of [1, 2, 3]) repository.codes.set(hashOf(n), storedCode());
  handler = createHandler({
    leagueService: new LeagueService(repository, () => `id-${ids++}`),
    creatorNames: new FakeCreatorNames(),
  });
});

async function send(method: string, path: string, body?: unknown, subject = "alice") {
  const [pathname, search] = path.split("?") as [string, string?];
  const query = search === undefined ? undefined : Object.fromEntries(new URLSearchParams(search));
  const response = await handler(apiEvent(method, pathname, { subject, body, query }));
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
  rules: chosenRules(DEFAULT_FORMAT, 2),
  code: codeOf(1),
};
const season: CreateSeasonRequest = {
  seasonId: SEASON_ID,
  name: "Winter",
  startDate: startLimits(new Date()).min,
  divisions: league.divisions,
  rules: [toRules({ bestOf: 11, win: 2, draw: 1 }), toRules({ bestOf: 8, win: 2, draw: 1 })],
  expectedVersion: 1,
};
const fixture = (homeId: string, awayId: string): Fixture => ({ fixtureId: newFixtureId([]), date: season.startDate, homeId, awayId });
const seasonUrl = `/leagues/${LEAGUE_ID}/seasons/${SEASON_ID}`;

describe("league-service's responses, read by the UI", () => {
  it("a league, from the wizard's request", async () => {
    expect(readIsFree(await call("GET", `/league-addresses/${league.address}`))).toBe(true);
    const created = readLeague(await call("POST", "/leagues", league));

    expect(created).toMatchObject({ leagueId: LEAGUE_ID, address: "cafe-and-bar-darts", seasons: [] });
    expect(created.manage).toMatchObject({ version: 1, setup: { divisions: league.divisions, rules: league.rules } });
    expect(readLeague(await call("GET", `/leagues/${LEAGUE_ID}`))).toEqual(created);
    expect(readIsFree(await call("GET", `/league-addresses/${league.address}`))).toBe(false);
    // Taken since it was checked: what sends the wizard back to its first step.
    expect((await send("POST", "/leagues", { ...league, leagueId: SEASON_ID, code: codeOf(2) })).status).toBe(409);
  });

  it("a season, its fixtures saved, then live with a date changed, for its administrators and a viewer", async () => {
    await call("POST", "/leagues", league);
    const drafted = readLeague(await call("POST", `/leagues/${LEAGUE_ID}/seasons`, season));
    expect(drafted.seasons).toEqual([{ seasonId: SEASON_ID, name: "Winter", startDate: season.startDate, status: "draft", divisionCount: 2 }]);
    expect(drafted.manage!.setup.rules).toEqual([{ bestOf: 11, win: 2, draw: null }, { bestOf: 8, win: 2, draw: 1 }]);
    const rulesOf = async (division: number) => readPlayedDivision(await call("GET", `${seasonUrl}/divisions/${division}`)).rules;
    expect([await rulesOf(1), await rulesOf(2)]).toEqual(drafted.manage!.setup.rules);

    const empty = readDivision(await call("GET", `${seasonUrl}/divisions/2`));
    expect(empty).toMatchObject({ division: 2, fixtures: [], season: { startDate: season.startDate, status: "draft" } });
    expect(empty.teams.map((team) => team.name)).toEqual(["Crown", "Dolphin", "Eagle"]);
    // What the editor's Go live button waits for.
    expect((await send("PUT", `${seasonUrl}/status`, { status: "live", expectedVersion: 2 })).status).toBe(409);

    const saved = [];
    for (const division of [1, 2]) {
      const fixtures = [fixture("t1", "t2")];
      saved.push(readDivision(await call("PUT", `${seasonUrl}/divisions/${division}/fixtures`, { fixtures, freeWeeks: [], expectedVersion: 1 })));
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

it("free weeks, as the editor makes them, for anyone (D47)", async () => {
  await call("POST", "/leagues", league);
  await call("POST", `/leagues/${LEAGUE_ID}/seasons`, season);
  const inputs = { kind: "break" as const, date: season.startDate, title: "x".repeat(limits.FREE_WEEK_TITLE_MAX_LENGTH), description: "x".repeat(limits.FREE_WEEK_DESCRIPTION_MAX_LENGTH) };
  const freeWeeks = [toFreeWeek(newFreeWeekId([]), inputs), toFreeWeek(newFreeWeekId([]), { kind: "team", date: season.startDate, teamId: "t1" })];
  for (const division of [1, 2]) {
    const saved = await call("PUT", `${seasonUrl}/divisions/${division}/fixtures`, { fixtures: [fixture("t1", "t2")], freeWeeks, expectedVersion: 1 });
    expect(readDivision(saved).freeWeeks).toEqual(freeWeeks);
  }
  await call("PUT", `${seasonUrl}/status`, { status: "live", expectedVersion: 2 });
  expect(readPublicDivision(await call("GET", `/public${seasonUrl}/divisions/1`)).freeWeeks).toEqual(freeWeeks);
  expect(MAX_FREE_WEEKS).toBe(SERVER_MAX_FREE_WEEKS);
});

describe("codes (creation-codes)", () => {
  const status = async (...request: Parameters<typeof send>) => (await send(...request)).status;
  const check = (code: string) => status("POST", "/league-codes/check", { code });

  it("are checked, then make one league and its first season", async () => {
    expect([await check(codeOf(1)), await check(codeOf(9)), await check("T-0000-0000-0001")]).toEqual([204, 404, 404]);
    const created = readLeague(await call("POST", "/leagues", league));
    expect(created.manage!.seasonsAllowed).toBe(1);
    expect(await check(codeOf(1))).toBe(404);
    // What sends the wizard back to its code step.
    expect(await status("POST", "/leagues", { ...league, leagueId: SEASON_ID, address: "another" })).toBe(403);
    expect(readLeague(await call("POST", `/leagues/${LEAGUE_ID}/seasons`, season)).manage!.seasonsAllowed).toBe(0);
  });

  it("are needed again once the league has no season left, which deleting a draft gives back", async () => {
    await call("POST", "/leagues", league);
    await call("POST", `/leagues/${LEAGUE_ID}/seasons`, season);
    expect(readLeague(await call("DELETE", seasonUrl)).manage!.seasonsAllowed).toBe(1);

    await call("POST", `/leagues/${LEAGUE_ID}/seasons`, { ...season, expectedVersion: 3 });
    for (const division of [1, 2]) {
      await call("PUT", `${seasonUrl}/divisions/${division}/fixtures`, { fixtures: [fixture("t1", "t2")], expectedVersion: 1 });
    }
    await call("PUT", `${seasonUrl}/status`, { status: "live", expectedVersion: 4 });
    const next: CreateSeasonRequest = { ...season, seasonId: LEAGUE_ID, name: "Summer", expectedVersion: 5 };
    expect(await status("POST", `/leagues/${LEAGUE_ID}/seasons`, next)).toBe(403);
    expect(await status("POST", `/leagues/${LEAGUE_ID}/seasons`, { ...next, code: codeOf(1) })).toBe(403);
    expect(await status("POST", `/leagues/${LEAGUE_ID}/seasons`, { ...next, code: codeOf(2) })).toBe(201);
  });
});

describe("following and running a league", () => {
  const byCreator = (method: string, path: string, body?: unknown) => call(method, path, body);

  /** The league above, with a live season of one fixture in each division. */
  async function goLive() {
    await byCreator("POST", "/leagues", league);
    await byCreator("POST", `/leagues/${LEAGUE_ID}/seasons`, season);
    for (const division of [1, 2]) {
      await byCreator("PUT", `${seasonUrl}/divisions/${division}/fixtures`, { fixtures: [fixture("t1", "t2")], expectedVersion: 1 });
    }
    return readLeague(await byCreator("PUT", `${seasonUrl}/status`, { status: "live", expectedVersion: 2 }));
  }
  const draft = addEntry(addEntry(draftFrom(undefined), "oneEighties", { teamId: "t1", player: " Ann ", value: 2 }), "bestLegs", { teamId: "t2", player: "Bo", value: 15 });
  const result = toResult({ ...addEntry(draft, "checkouts", { teamId: "t1", player: "Ann", value: 121 }), score: { home: 6, away: 2 } });

  it("lists it, and shows a result in its table and stats, to its administrators and to anyone", async () => {
    await goLive();
    const [listed] = readLeagues(await call("GET", "/leagues?list=active", undefined, "bob"));
    expect(listed).toMatchObject({ address: league.address, season: { name: "Winter", status: "live" }, divisionCount: 2, teamCount: 5 });
    expect(readLeagues(await call("GET", "/leagues?list=mine", undefined, "bob"))).toEqual([]);

    const { fixtureId } = readPlayedDivision(await byCreator("GET", `${seasonUrl}/divisions/1`)).fixtures[0]!;
    const resultUrl = `${seasonUrl}/divisions/1/fixtures/${fixtureId}/result`;
    const saved = readPlayedDivision(await byCreator("PUT", resultUrl, { result, expectedChangeId: null }));
    expect(saved.results).toMatchObject([{ ...result, manage: { changedBy: expect.any(String) } }]);
    // Read back, what's sent to correct it is what was entered.
    expect(toResult(draftFrom(saved.results[0]))).toEqual(result);
    expect(saved.standings[0]).toMatchObject({ teamId: "t1", won: 1, points: 2 });
    expect(saved.stats.highestCheckouts).toMatchObject([{ player: "Ann", score: 121 }]);
    // Entered by two at once: the second is told.
    expect((await send("PUT", resultUrl, { result, expectedChangeId: null })).status).toBe(409);

    const open = readPublicLeague(await call("GET", `/public/leagues/${league.address.toUpperCase()}`));
    expect(open).toMatchObject({ leagueId: LEAGUE_ID, currentSeasonId: SEASON_ID, manage: null });
    const { season: played, division, standings, stats, results } = readPublicDivision(await call("GET", `/public${seasonUrl}/divisions/1`));
    expect({ played, division, standings, stats }).toEqual({ played: { ...saved.season }, division: 1, standings: saved.standings, stats: saved.stats });
    expect(results).toEqual([{ ...saved.results[0], manage: null }]);

    const { changeId } = saved.results[0]!.manage!;
    expect(readPlayedDivision(await byCreator("PUT", resultUrl, { result: null, expectedChangeId: changeId })).results).toEqual([]);
  });

  it("postpones a match, for anyone to see, then rearranges it, at a neutral venue (D49, D51)", async () => {
    await goLive();
    const url = `${seasonUrl}/divisions/1`;
    const before = readPlayedDivision(await byCreator("GET", url));
    const put = async (changed: Fixture, expectedVersion: number) =>
      readPlayedDivision(await byCreator("PUT", `${url}/fixtures`, { fixtures: replaceFixture(before.fixtures, changed), freeWeeks: before.freeWeeks, expectedVersion }));
    const first = before.fixtures[0]!;
    const postponed = await put(postpone(first), before.version);
    expect(postponed.fixtures).toContainEqual({ ...first, isPostponed: true });
    expect(readPublicDivision(await call("GET", `/public${url}`)).fixtures).toEqual(postponed.fixtures);
    const { fixtures } = await put(atVenue(rearrange(first, "2026-11-30"), "x".repeat(VENUE_NAME_MAX_LENGTH)), postponed.version);
    expect(fixtures).toContainEqual({ ...first, date: "2026-11-30", venue: "x".repeat(VENUE_NAME_MAX_LENGTH) });
    expect(fixtures.some(({ isPostponed }) => isPostponed)).toBe(false);
  });

  it("removes a team, voiding its results for anyone, and puts it back (D50)", async () => {
    await goLive();
    const url = `${seasonUrl}/divisions/1`;
    const { fixtures } = readPlayedDivision(await byCreator("GET", url));
    const before = readPlayedDivision(await byCreator("PUT", `${url}/fixtures/${fixtures[0]!.fixtureId}/result`, { result, expectedChangeId: null }));
    const put = async (removal: Removal | null, expectedVersion: number) =>
      readPlayedDivision(await byCreator("PUT", `${url}/teams/t1/removal`, { removal, expectedVersion }));
    const removed = await put("void", before.version);
    expect(removed.results).toEqual([]);
    const open = readPublicDivision(await call("GET", `/public${url}`));
    expect(open.teams[0]).toMatchObject({ teamId: "t1", removal: "void" });
    expect([...voidMatches(open)]).toContain(fixtures[0]!.fixtureId);
    const back = await put(null, removed.version);
    expect(back).toEqual({ ...before, version: back.version });
  });

  it("adds a play-off across divisions once it has finished, with a result, for anyone (D48)", async () => {
    await goLive();
    await byCreator("PUT", `${seasonUrl}/status`, { status: "complete", expectedVersion: 3 });
    const url = `${seasonUrl}/divisions/1/play-offs/${newFixtureId([])}`;
    const inputs = { ...newPlayOff(12, "2026-11-02"), title: "x".repeat(PLAY_OFF_TITLE_MAX_LENGTH), homeId: "1/t2", awayId: "2/t1", bestOf: 11, venue: "x".repeat(VENUE_NAME_MAX_LENGTH) };
    const made = readPlayedDivision(await byCreator("PUT", url, { ...inputs, result: null, expectedChangeId: null })).playOffs[0]!;
    expect(playOffInputs(made)).toEqual(inputs);
    const theirs = { ...result, oneEighties: [{ teamId: "2/t1", player: "Ann", count: 2 }], checkouts: [], bestLegs: [] };
    const request = { ...inputs, result: theirs, expectedChangeId: made.manage!.changeId };
    expect(readPlayedDivision(await byCreator("PUT", url, request)).playOffs[0]!.result).toEqual(theirs);
    for (const division of [1, 2]) {
      const { playOffs } = readPublicDivision(await call("GET", `/public${seasonUrl}/divisions/${division}`));
      expect(playOffs).toMatchObject([{ home: { name: "Bell", division: 1 }, away: { name: "Crown", division: 2 }, result: theirs, manage: null }]);
    }
    expect(readPlayedDivision(await byCreator("DELETE", url)).playOffs).toEqual([]);

    const accepts = (bestOf: number) => server.SavePlayOffRequestSchema.safeParse({ ...inputs, bestOf, result: null, expectedChangeId: null }).success;
    expect(Array.from({ length: limits.MAX_BEST_OF + 3 }, (_, bestOf) => bestOf).filter(accepts)).toEqual(PLAY_OFF_FORMATS);
  });

  it("changes a season and the league, and deletes them", async () => {
    const live = await goLive();
    const renamed = readPlayedDivision(await byCreator("PUT", `${seasonUrl}/divisions/1/teams/t1`, { name: "Anchor A", expectedVersion: 2 }));
    expect(renamed.teams[0]!.name).toBe("Anchor A");
    const { manage } = readLeague(await byCreator("GET", `/leagues/${LEAGUE_ID}`));
    expect(manage!.version).toBe(live.manage!.version + 1);

    const edit = { name: "Café", description: "", address: "cafe", isPublic: false, expectedVersion: manage!.version };
    const edited = readLeague(await byCreator("PUT", `/leagues/${LEAGUE_ID}`, edit));
    expect(edited).toMatchObject({ address: "cafe", isPublic: false, manage: { oldAddresses: [league.address] } });
    expect((await send("GET", "/public/leagues/cafe")).status).toBe(404);
    const seasonEdit = { name: "Winter A", startDate: season.startDate, expectedVersion: edited.manage!.version };
    expect(readLeague(await byCreator("PUT", seasonUrl, seasonEdit)).seasons[0]!.name).toBe("Winter A");
    const again = readLeague(await byCreator("PUT", `${seasonUrl}/status`, { status: "draft", expectedVersion: seasonEdit.expectedVersion + 1 }));
    expect(again.seasons[0]!.status).toBe("draft");
    expect(readLeague(await byCreator("DELETE", seasonUrl)).seasons).toEqual([]);
    expect((await send("DELETE", `/leagues/${LEAGUE_ID}`)).status).toBe(204);
  });

  it("invites an administrator, who accepts and then leaves", async () => {
    await goLive();
    const { code, league: invited } = readNewInvitation(await byCreator("POST", `/leagues/${LEAGUE_ID}/invitations`));
    expect(invited.manage!.invitations).toHaveLength(1);
    // Kept while they sign in.
    const storage = { path: "", setItem: (_key: string, path: string) => (storage.path = path), getItem: () => storage.path, removeItem: () => {} };
    saveReturnTo(limits.invitationPath(code), storage as unknown as Storage);
    expect(takeReturnTo(storage as unknown as Storage)).toBe(limits.invitationPath(code));

    const check = () => call("POST", "/league-invitations/check", { code }, "bob");
    expect(readInvitedTo(await check())).toEqual({ name: league.name, address: league.address, isAdministrator: false });
    const accepted = readLeague(await call("POST", "/league-invitations/accept", { code }, "bob"));
    expect(accepted).toMatchObject({ role: "administrator", manage: { invitations: null } });
    expect((await send("POST", "/league-invitations/check", { code }, "carol")).status).toBe(404);
    const { adminId } = accepted.manage!.administrators.find(({ isYou }) => isYou)!;
    expect(readLeague(await call("DELETE", `/leagues/${LEAGUE_ID}/administrators/${adminId}`, undefined, "bob")).role).toBe("viewer");
  });
});

describe("divisions' names are league-service's (D52)", () => {
  it("are set with a season, for anyone to see, then changed", async () => {
    const longest = "x".repeat(DIVISION_NAME_MAX_LENGTH);
    await call("POST", "/leagues", { ...league, divisionNames: ["Gold", ""] });
    const made = readLeague(await call("POST", `/leagues/${LEAGUE_ID}/seasons`, { ...season, divisionNames: ["Gold", ""] }));
    expect(made.seasons[0]!.divisionNames).toEqual(["Gold", ""]);
    const edit = { name: "Winter", startDate: season.startDate, expectedVersion: 2 };
    const renamed = readLeague(await call("PUT", seasonUrl, { ...edit, divisionNames: ["Gold", longest] }));
    expect(renamed.seasons[0]!.divisionNames).toEqual(["Gold", longest]);
    expect(renamed.manage!.setup.divisionNames).toEqual(["Gold", longest]);
  });

  it.each([[["Gold", "gold"]], [["Division 2", ""]], [["x".repeat(DIVISION_NAME_MAX_LENGTH + 1), ""]], [["a\u0007", ""]]])("refuses %j, as the screens do", async (divisionNames) => {
    expect(divisionNamesProblem(divisionNames)).not.toBeNull();
    expect((await send("POST", "/leagues", { ...league, divisionNames })).status).toBe(400);
  });
});

describe("a result's rules are league-service's", () => {
  it("every score of every format", () => {
    for (let bestOf = 1; bestOf <= limits.MAX_BEST_OF; bestOf++) {
      for (let home = 0; home <= bestOf + 1; home++) {
        for (let away = 0; away <= bestOf + 1; away++) {
          if ((scoreProblem({ home, away }, bestOf) === null) !== resultRules.isFinalScore({ home, away }, bestOf)) {
            expect.fail(`${home}-${away} in a best of ${bestOf}`);
          }
        }
      }
    }
  });

  it("every 180s, checkout and best leg", () => {
    expect(MAX_ENTRIES).toBe(resultRules.MAX_ENTRIES);
    const empty = toResult({ ...draftFrom(undefined), score: { home: 6, away: 2 } });
    const accepted = (change: object) => server.SaveResultRequestSchema.safeParse({ result: { ...empty, ...change }, expectedChangeId: null }).success;
    const who = { teamId: "t1", player: "Ann" };
    for (let value = 0; value <= 200; value++) {
      expect(valueProblem("oneEighties", value) === null, `${value} 180s`).toBe(accepted({ oneEighties: [{ ...who, count: value }] }));
      expect(valueProblem("checkouts", value) === null, `checkout ${value}`).toBe(accepted({ checkouts: [{ ...who, score: value }] }));
      expect(valueProblem("bestLegs", value) === null, `${value} darts`).toBe(accepted({ bestLegs: [{ ...who, darts: value }] }));
    }
  });
});

describe("the wizards' rules are league-service's", () => {
  const accepts = (schema: { safeParse: (value: unknown) => { success: boolean } }, value: unknown) => schema.safeParse(value).success;

  it("limits", () => {
    expect(limits.MAX_DIVISIONS).toBe(server.MAX_DIVISIONS);
    expect(limits.MAX_TEAMS).toBe(server.MAX_TEAMS);
    expect(limits.MAX_SEASONS).toBe(server.MAX_SEASONS);
    expect(limits.MAX_OLD_ADDRESSES).toBe(server.MAX_OLD_ADDRESSES);
    expect(MAX_ADMINISTRATORS).toBe(server.MAX_ADMINISTRATORS);
    expect(MAX_INVITATIONS).toBe(server.MAX_INVITATIONS);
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
        expect(teams !== null, "team").toBe(accepts(server.CreateLeagueRequestSchema, { ...league, divisions: [["Anchor", name]], rules: chosenRules(DEFAULT_FORMAT, 1) }));
      }
    },
  );

  it("descriptions, whatever's pasted", () => {
    const description = cleanDescription("a\tb\r\nc\u0000\u200d👨‍👩‍👧\n\nd");
    expect(accepts(server.CreateLeagueRequestSchema, { ...league, description })).toBe(true);
  });
});
