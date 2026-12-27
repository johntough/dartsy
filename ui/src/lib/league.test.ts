import { describe, expect, it } from "vitest";
import { fixturesPath, newSeasonPath, readDivision, readIsFree, readLeague } from "@/lib/league";

const LEAGUE = {
  leagueId: "l1",
  name: "Eastwick",
  address: "eastwick",
  seasons: [{ seasonId: "s1", name: "Winter", status: "draft", divisionCount: 1 }],
  manage: { version: 2, setup: { divisions: [["Anchor", "Bell"]], rules: { bestOf: 11, win: 3, draw: null } } },
};
const DIVISION = {
  season: { seasonId: "s1", name: "Winter", startDate: "2026-10-05", status: "draft" },
  division: 1,
  teams: [{ teamId: "t1", name: "Anchor" }],
  fixtures: [{ fixtureId: "f1", date: "2026-10-05", homeId: "t1", awayId: "t2" }],
  version: 1,
};

describe("reading responses", () => {
  it("keeps what the screens use, and refuses anything else", () => {
    expect(readLeague({ ...LEAGUE, creatorName: "Alice" })).toEqual(LEAGUE);
    expect(readLeague({ ...LEAGUE, manage: null }).manage).toBeNull();
    expect(readDivision({ ...DIVISION, standings: [] })).toEqual(DIVISION);
    expect(readIsFree({ isFree: true })).toBe(true);
    expect(() => readLeague({ ...LEAGUE, leagueId: "" })).toThrow();
    expect(() => readDivision({ ...DIVISION, version: undefined })).toThrow();
    expect(() => readIsFree({})).toThrow();
  });
});

describe("paths", () => {
  it("name the league and season", () => {
    expect(newSeasonPath("a&b")).toBe("/leagues/season/new?id=a%26b");
    expect(fixturesPath("l1", "s1")).toBe("/leagues/season/fixtures?id=l1&season=s1");
  });
});
