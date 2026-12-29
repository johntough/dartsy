import { describe, expect, it } from "vitest";
import {
  administratorsPath,
  fixturesPath,
  invitationPath,
  leaguePath,
  newSeasonPath,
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

const PUBLIC_LEAGUE = {
  leagueId: "l1",
  name: "Eastwick",
  description: "Mondays",
  address: "eastwick",
  seasons: [{ seasonId: "s1", name: "Winter", startDate: "2026-10-05", status: "live", divisionCount: 1, divisionNames: ["Gold"] }],
  currentSeasonId: "s1",
};
const LEAGUE = {
  ...PUBLIC_LEAGUE,
  isPublic: false,
  role: "creator",
  manage: {
    version: 2,
    oldAddresses: [],
    administrators: [{ adminId: "a1", name: "Alice", isCreator: true, isYou: true }],
    invitations: [{ invitationId: "i1", createdAt: "2026-10-05T09:00:00.000Z", expiresAt: "2026-10-12T09:00:00.000Z" }],
    setup: { divisions: [["Anchor", "Bell"]], divisionNames: ["Gold"], rules: { bestOf: 11, win: 3, draw: null } },
    seasonsAllowed: 1,
  },
};
const DIVISION = {
  season: { seasonId: "s1", name: "Winter", startDate: "2026-10-05", status: "draft" },
  division: 1,
  teams: [{ teamId: "t1", name: "Anchor" }],
  fixtures: [{ fixtureId: "f1", date: "2026-10-05", homeId: "t1", awayId: "t2" }],
  freeWeeks: [
    { kind: "break", freeWeekId: "w1", date: "2026-12-28", title: "Christmas", description: "" },
    { kind: "team", freeWeekId: "w2", date: "2026-10-05", teamId: "t1" },
  ],
  version: 1,
};

const RULES = { bestOf: 11, win: 3, draw: null };
const RESULT = { fixtureId: "f1", score: { home: 6, away: 2 }, oneEighties: [{ teamId: "t1", player: "Ann", count: 2 }], checkouts: [], bestLegs: [] };
const PUBLIC_DIVISION = {
  division: 1,
  teams: DIVISION.teams,
  fixtures: DIVISION.fixtures,
  freeWeeks: DIVISION.freeWeeks,
  season: { ...DIVISION.season, rules: RULES },
  results: [RESULT],
  playOffs: [
    {
      playOffId: "p1",
      title: "Play-off",
      date: "2026-11-02",
      bestOf: 13,
      home: { teamId: "1/t1", division: 1, name: "Anchor" },
      away: { teamId: "2/t1", division: 2, name: "Eagle" },
      venue: null,
      result: null,
    },
  ],
  standings: [
    { teamId: "t1", position: 1, isShared: false, played: 1, won: 1, drawn: 0, lost: 0, gamesFor: 6, gamesAgainst: 2, gamesDifference: 4, points: 3 },
  ],
  stats: { most180s: [{ position: 1, isShared: false, teamId: "t1", player: "Ann", count: 2 }], highestCheckouts: [], bestLegs: [] },
};

describe("reading responses", () => {
  it("keeps what the screens use, and refuses anything else", () => {
    expect(readLeague({ ...LEAGUE, somethingNew: 1 })).toEqual(LEAGUE);
    expect(readLeague({ ...LEAGUE, manage: null }).manage).toBeNull();
    expect(readDivision({ ...DIVISION, standings: [] })).toEqual(DIVISION);
    expect(readIsFree({ isFree: true })).toBe(true);
    expect(() => readLeague({ ...LEAGUE, leagueId: "" })).toThrow();
    expect(() => readDivision({ ...DIVISION, version: undefined })).toThrow();
    expect(() => readIsFree({})).toThrow();
  });

  it("reads a league that anyone can see as one the reader doesn't run", () => {
    expect(readPublicLeague(PUBLIC_LEAGUE)).toEqual({ ...PUBLIC_LEAGUE, isPublic: true, role: "viewer", manage: null });
    expect(() => readPublicLeague({ ...PUBLIC_LEAGUE, leagueId: "" })).toThrow();
  });

  it("reads which matches are postponed (D49), or at a neutral venue (D51)", () => {
    const fixtures = [{ fixtureId: "f1", date: "2026-10-05", homeId: "t1", awayId: "t2", isPostponed: true as const, venue: "Town Hall" }];
    expect(readPublicDivision({ ...PUBLIC_DIVISION, fixtures }).fixtures).toEqual(fixtures);
  });

  it("reads which teams were removed (D50)", () => {
    const teams = [{ teamId: "t1", name: "Anchor", removal: "void" as const }, { teamId: "t2", name: "Bell", removal: "keep" as const }];
    expect(readPublicDivision({ ...PUBLIC_DIVISION, teams }).teams).toEqual(teams);
  });

  it("reads a division with its results, table and stats", () => {
    const manage = { changeId: "c1", changedBy: "Alice", changedAt: "2026-10-06T09:00:00.000Z" };
    const played = { ...PUBLIC_DIVISION, results: [{ ...RESULT, manage }], playOffs: [{ ...PUBLIC_DIVISION.playOffs[0]!, manage }], version: 3 };
    expect(readPlayedDivision(played)).toEqual(played);
    expect(() => readPlayedDivision(PUBLIC_DIVISION)).toThrow();
    const playOffs = [{ ...PUBLIC_DIVISION.playOffs[0]!, manage: null }];
    expect(readPublicDivision(PUBLIC_DIVISION)).toEqual({ ...PUBLIC_DIVISION, results: [{ ...RESULT, manage: null }], playOffs, version: 0 });
  });

  it("reads the lists and invitations", () => {
    const listed = { leagueId: "l1", address: "eastwick", name: "Eastwick", season: null, divisionCount: 1, teamCount: 2 };
    expect(readLeagues({ leagues: [listed] })).toEqual([listed]);
    expect(readNewInvitation({ code: "abc", league: LEAGUE })).toEqual({ code: "abc", league: LEAGUE });
    const invitedTo = { name: "Eastwick", address: "eastwick", isAdministrator: false };
    expect(readInvitedTo(invitedTo)).toEqual(invitedTo);
  });
});

describe("paths", () => {
  it("name the league and season", () => {
    expect(leaguePath("eastwick")).toBe("/leagues/eastwick");
    expect(administratorsPath("a/b")).toBe("/leagues/a%2Fb/administrators");
    expect(invitationPath("abc")).toBe("/leagues/join#abc");
    expect(newSeasonPath("a&b")).toBe("/leagues/season/new?id=a%26b");
    expect(fixturesPath("l1", "s1")).toBe("/leagues/season/fixtures?id=l1&season=s1");
  });
});
