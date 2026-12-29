import { describe, expect, it } from "vitest";
import {
  activeFixtures,
  activeTeams,
  atVenue,
  countsText,
  dateProblem,
  daysBetween,
  formatDate,
  matchDays,
  movedText,
  moveDay,
  moveProblem,
  newFixtureId,
  newFreeWeekId,
  onlyDatesDiffer,
  postpone,
  rearrange,
  replaceFixture,
  replaceFreeWeek,
  sameFixtures,
  sameSchedule,
  swapSides,
  teamChoices,
  warnings,
} from "@/lib/fixtures";
import type { Fixture, FreeWeek, Schedule } from "@/lib/league";

const TEAMS = ["Anchor", "Bell", "Crown", "Dolphin"].map((name, index) => ({ teamId: `t${index + 1}`, name }));
const START = "2026-10-05";

/** Fixture `n`, on a date, between teams given by number. */
const fixture = (n: number, date: string, home: number, away: number): Fixture => ({
  fixtureId: `fixture${n}`,
  date,
  homeId: `t${home}`,
  awayId: `t${away}`,
});
const only = (...fixtures: Fixture[]): Schedule => ({ fixtures, freeWeeks: [] });
const christmas = (date: string): FreeWeek => ({ kind: "break", freeWeekId: "week-1", date, title: "Christmas", description: "" });
const off = (team: number, date: string): FreeWeek => ({ kind: "team", freeWeekId: `team-${team}`, date, teamId: `t${team}` });
const dates = ({ fixtures, freeWeeks }: Schedule) => [...fixtures, ...freeWeeks].map(({ date }) => date);

describe("dates", () => {
  it("are shown with their weekday, whatever the time zone", () => {
    expect(formatDate("2027-01-04")).toBe("Mon 4 Jan 2027");
    expect(formatDate("2026-10-25")).toBe("Sun 25 Oct 2026");
  });

  it("are counted in days, across a clock change and a year end", () => {
    expect(daysBetween("2026-10-24", "2026-10-26")).toBe(2);
    expect(daysBetween("2027-01-01", "2026-12-31")).toBe(-1);
  });

  it.each([
    ["", "Choose a date"],
    ["12026-10-05", "Choose a date"],
    ["2026-10-055", "Choose a date"],
    ["2026-10-05", null],
    ["2028-10-05", null],
    ["2024-10-04", null],
    ["2028-10-06", "Choose a date within two years of the season's start"],
    ["2024-10-03", "Choose a date within two years of the season's start"],
  ])("a fixture on %j: %j", (date, problem) => {
    expect(dateProblem(date, START)).toBe(problem);
  });
});

describe("newFixtureId", () => {
  it("is 8 characters league-service takes, and new to the division", () => {
    expect(newFixtureId([])).toMatch(/^[\w-]{8}$/);
    const bytes = [new Uint8Array(6), new Uint8Array(6).fill(0xff), new Uint8Array(6).fill(0xfb)];

    expect(newFixtureId([{ ...fixture(1, START, 1, 2), fixtureId: "AAAAAAAA" }], () => bytes.shift()!)).toBe("________");
    expect(newFixtureId([], () => bytes.shift()!)).toBe("-_v7-_v7");
  });

  it("is new to its free weeks for one of those", () => {
    expect(newFreeWeekId([])).toMatch(/^[\w-]{8}$/);
    const bytes = [new Uint8Array(6), new Uint8Array(6).fill(0xff)];
    expect(newFreeWeekId([{ ...christmas(START), freeWeekId: "AAAAAAAA" }], () => bytes.shift()!)).toBe("________");
  });
});

describe("matchDays", () => {
  it("are in order, each with its fixtures as they were added", () => {
    const [a, b, c] = [fixture(1, "2027-01-04", 1, 2), fixture(2, "2026-12-28", 3, 4), fixture(3, "2027-01-04", 3, 4)];

    expect(matchDays(only(a, b, c))).toEqual([
      { date: "2026-12-28", fixtures: [b], freeWeeks: [] },
      { date: "2027-01-04", fixtures: [a, c], freeWeeks: [] },
    ]);
  });

  it("have free weeks too, on a date of their own or with fixtures", () => {
    const [a, week, rest] = [fixture(1, "2027-01-04", 1, 2), christmas("2026-12-28"), off(3, "2027-01-04")];

    expect(matchDays({ fixtures: [a], freeWeeks: [rest, week] })).toEqual([
      { date: "2026-12-28", fixtures: [], freeWeeks: [week] },
      { date: "2027-01-04", fixtures: [a], freeWeeks: [rest] },
    ]);
  });
});

describe("warnings", () => {
  const on = (date: string, ...pairs: [number, number][]) => ({
    date,
    fixtures: pairs.map(([home, away], n) => fixture(n, date, home, away)),
    freeWeeks: [] as FreeWeek[],
  });

  it("say when a team plays more than once on a date", () => {
    expect(warnings(on(START, [1, 2], [3, 4]), TEAMS, START)).toEqual([]);
    expect(warnings(on(START, [1, 2], [3, 1]), TEAMS, START)).toEqual(["Anchor plays twice on this date"]);
    expect(warnings(on(START, [1, 2], [2, 1], [1, 3]), TEAMS, START)).toEqual(["Anchor plays 3 times on this date", "Bell plays twice on this date"]);
  });

  it("say when a team with a free week plays", () => {
    const freeWeeks = [christmas(START), off(2, START), off(4, START)];
    expect(warnings({ ...on(START, [1, 2]), freeWeeks }, TEAMS, START)).toEqual(["Bell has a free week, but plays on this date"]);
  });

  it("say when a date is before the season starts", () => {
    expect(warnings(on("2026-10-04", [1, 2]), TEAMS, START)).toEqual(["Before the season starts, on Mon 5 Oct 2026"]);
  });
});

describe("teamChoices", () => {
  it("has those already playing that day apart", () => {
    const { free, playing } = teamChoices(TEAMS, [fixture(1, START, 1, 3), fixture(2, "2026-10-12", 2, 4)], START);

    expect(free.map((team) => team.name)).toEqual(["Bell", "Dolphin"]);
    expect(playing.map((team) => team.name)).toEqual(["Anchor", "Crown"]);
  });
});

describe("changing a fixture", () => {
  it("replaces it where it is, or swaps its sides", () => {
    const [a, b] = [fixture(1, START, 1, 2), fixture(2, START, 3, 4)];
    const swapped = swapSides(a);

    expect(swapped).toEqual(fixture(1, START, 2, 1));
    expect(replaceFixture([a, b], swapped)).toEqual([swapped, b]);
  });

  it("replaces a free week where it is", () => {
    const moved = christmas("2026-10-12");
    expect(replaceFreeWeek([off(1, START), christmas(START)], moved)).toEqual([off(1, START), moved]);
  });
});

describe("moving a match day", () => {
  // The clocks go back on 25 October 2026.
  const list = only(
    fixture(1, "2026-10-19", 1, 2),
    fixture(2, "2026-10-26", 1, 2),
    fixture(3, "2026-12-28", 1, 2),
    fixture(4, "2026-10-26", 3, 4),
  );

  it("moves every fixture on that date alone", () => {
    expect(dates(moveDay(list, "2026-10-26", "2026-10-24", false))).toEqual(["2026-10-19", "2026-10-24", "2026-12-28", "2026-10-24"]);
    expect(movedText(list, "2026-10-26", false)).toBe("2 fixtures");
  });

  it("moves every later one by as many days, across a clock change and a year end", () => {
    expect(dates(moveDay(list, "2026-10-19", "2026-10-26", true))).toEqual(["2026-10-26", "2026-11-02", "2027-01-04", "2026-11-02"]);
    expect(dates(moveDay(list, "2026-10-26", "2026-10-27", true))).toEqual(["2026-10-19", "2026-10-27", "2026-12-29", "2026-10-27"]);
    expect(movedText(list, "2026-10-26", true)).toBe("3 fixtures");
  });

  it("takes free weeks with it", () => {
    const both = { fixtures: [fixture(1, START, 1, 2)], freeWeeks: [off(3, START), christmas("2026-12-28")] };

    expect(dates(moveDay(both, START, "2026-10-06", false))).toEqual(["2026-10-06", "2026-10-06", "2026-12-28"]);
    expect(dates(moveDay(both, START, "2026-10-06", true))).toEqual(["2026-10-06", "2026-10-06", "2026-12-29"]);
    expect(movedText(both, START, false)).toBe("1 fixture and 1 free week");
    expect(movedText(both, START, true)).toBe("1 fixture and 2 free weeks");
    expect(movedText(both, "2026-12-28", false)).toBe("1 free week");
  });

  it("can't take any of them more than two years from the start", () => {
    const tooFar = "Choose a date within two years of the season's start";

    expect(moveProblem(list, "2026-10-19", "2028-09-01", false, START)).toBeNull();
    expect(moveProblem(list, "2026-10-19", "2028-09-01", true, START)).toBe(tooFar);
    expect(moveProblem(list, "2026-10-19", "2029-10-19", false, START)).toBe(tooFar);
    expect(moveProblem(list, "2026-10-19", "", true, START)).toBe("Choose a date");
  });
});

it("moves a match to a neutral venue and back, which is a change to be saved, though the season is live (D51)", () => {
  const match = fixture(1, START, 1, 2);
  const moved = atVenue(match, " Town Hall ");
  expect(moved).toEqual({ ...match, venue: "Town Hall" });
  expect(sameFixtures([match], [moved])).toBe(false);
  expect(onlyDatesDiffer([match], [moved])).toBe(true);
  expect(sameFixtures([match], [atVenue(moved, null)])).toBe(true);
});

describe("postponing a match (D49)", () => {
  const match = fixture(1, "2026-10-05", 1, 2);
  const postponed = postpone(match);

  it("keeps its date until it has another", () => {
    expect(postponed).toEqual({ ...match, isPostponed: true });
    expect(rearrange(postponed, "2026-11-02")).toEqual({ ...match, date: "2026-11-02" });
  });

  it("is a change to be saved, though the season is live", () => {
    expect(sameFixtures([match], [postponed])).toBe(false);
    expect(sameFixtures([match], [rearrange(postponed, match.date)])).toBe(true);
    expect(onlyDatesDiffer([match], [postponed])).toBe(true);
  });

  it("leaves its teams free that day, and it isn't moved with the rest", () => {
    const other = fixture(2, "2026-10-05", 1, 3);
    expect(warnings({ date: match.date, fixtures: [postponed, other], freeWeeks: [] }, TEAMS, START)).toEqual([]);
    expect(movedText(only(postponed), match.date, true)).toBe("");
    expect(movedText(only(postponed, other), match.date, false)).toBe("1 fixture");
    expect(dates(moveDay(only(postponed, other), match.date, "2026-10-12", true))).toEqual(["2026-10-05", "2026-10-12"]);
  });
});

it("knows a removed team, and its matches (D50)", () => {
  const teams = TEAMS.map((team, index) => ({ ...team, ...(index === 1 && { removal: "keep" as const }) }));
  const all = [fixture(1, START, 1, 2), fixture(2, START, 2, 3), fixture(3, START, 1, 3)];
  expect(activeTeams(teams).map(({ name }) => name)).toEqual(["Anchor", "Crown", "Dolphin"]);
  expect(activeFixtures(all, teams)).toEqual([all[2]]);
});

describe("countsText", () => {
  it("says how many each team has, and which have another number", () => {
    const all = [fixture(1, START, 1, 2), fixture(2, START, 3, 4)];

    expect(countsText(TEAMS, all)).toBe("1 each");
    expect(countsText(TEAMS, [...all, fixture(3, START, 1, 2), fixture(4, START, 1, 3)])).toBe("2 each, except Anchor with 3 and Dolphin with 1");
    expect(countsText(TEAMS, [all[1]!])).toBe("1 each, except Anchor and Bell with 0");
    expect(countsText(TEAMS, [all[0]!])).toBe("1 each, except Crown and Dolphin with 0");
    expect(countsText(TEAMS, [fixture(1, START, 1, 2), fixture(2, START, 1, 3)])).toBe("1 each, except Anchor with 2 and Dolphin with 0");
  });
});

describe("comparing lists", () => {
  const list = [fixture(1, START, 1, 2), fixture(2, START, 3, 4)];

  it("finds the same fixtures in any order", () => {
    expect(sameFixtures(list, list.toReversed())).toBe(true);
    expect(sameFixtures(list, list.slice(1))).toBe(false);
    expect(sameFixtures(list, [list[0]!, swapSides(list[1]!)])).toBe(false);
    expect(sameFixtures(list, [list[0]!, { ...list[1]!, date: "2026-10-12" }])).toBe(false);
  });

  it("finds lists whose dates alone differ", () => {
    expect(onlyDatesDiffer(list, [{ ...list[1]!, date: "2026-10-12" }, list[0]!])).toBe(true);
    expect(onlyDatesDiffer(list, [list[0]!, swapSides(list[1]!)])).toBe(false);
    expect(onlyDatesDiffer(list, list.slice(1))).toBe(false);
  });
});

it("finds the same fixtures and free weeks in any order", () => {
  const schedule = { fixtures: [fixture(1, START, 1, 2)], freeWeeks: [christmas(START), off(1, START)] };
  const withWeeks = (...freeWeeks: FreeWeek[]) => sameSchedule(schedule, { ...schedule, freeWeeks });
  expect(withWeeks(off(1, START), christmas(START))).toBe(true);
  expect(sameSchedule(schedule, { ...schedule, fixtures: [] })).toBe(false);
  expect(withWeeks(christmas(START))).toBe(false);
  expect(withWeeks(christmas("2026-10-12"), off(1, START))).toBe(false);
  expect(withWeeks({ ...christmas(START), title: "Xmas" } as FreeWeek, off(1, START))).toBe(false);
  expect(withWeeks({ ...christmas(START), description: "No darts" } as FreeWeek, off(1, START))).toBe(false);
  expect(withWeeks(christmas(START), { ...off(1, START), teamId: "t2" } as FreeWeek)).toBe(false);
});
