import { describe, expect, it } from "vitest";
import type { League, LeagueSummary, PlayedDivision, Season, SeasonStatus } from "@/lib/league";
import {
  calendarDate,
  dayNote,
  differenceText,
  expiryText,
  inviteProblem,
  manageActions,
  matchCounts,
  matchDate,
  matchLeagues,
  placeText,
  playedDays,
  summaryText,
  unplayedDays,
  usableInvitations,
  viewFrom,
  viewPath,
  voidMatches,
  withSeason,
} from "@/lib/league-home";

const season = (seasonId: string, status: SeasonStatus, divisionCount = 2): Season => ({ seasonId, name: seasonId, startDate: "2026-10-05", status, divisionCount });
const leagueWith = (seasons: Season[], change: Partial<League> = {}) =>
  ({ seasons, currentSeasonId: seasons.at(-1)?.seasonId ?? null, role: "creator", ...change }) as League;

describe("a league's view", () => {
  const league = leagueWith([season("old", "complete", 1), season("now", "live", 3)]);
  const view = (query: string) => viewFrom(league, new URLSearchParams(query))!;

  it("starts at the current season's top division's table", () => {
    expect(view("")).toEqual({ season: league.seasons[1], division: 1, tab: "table" });
    expect(viewFrom(leagueWith([]), new URLSearchParams())).toBeNull();
  });

  it("is what the URL asks for, if there is such a thing", () => {
    expect(view("season=old&division=1&tab=stats")).toEqual({ season: league.seasons[0], division: 1, tab: "stats" });
    expect(view("division=3").division).toBe(3);
    expect(["0", "4", "1.5", "x", "-1"].map((division) => view(`division=${division}`).division)).toEqual([1, 1, 1, 1, 1]);
    expect(view("season=gone&tab=gone")).toEqual(view(""));
  });

  it("has a URL with only what isn't the start, which leads back to it", () => {
    expect(viewPath("eastwick", league, view(""))).toBe("/leagues/eastwick");
    expect(viewPath("eastwick", league, view("season=old&tab=results"))).toBe("/leagues/eastwick?season=old&tab=results");
    expect(viewPath("eastwick", league, view("division=2"))).toBe("/leagues/eastwick?division=2");
  });

  it("keeps the tab in another season, and the division if it has one", () => {
    const from = view("division=2&tab=fixtures");
    expect(withSeason(from, season("two", "complete", 2))).toMatchObject({ season: { seasonId: "two" }, division: 2, tab: "fixtures" });
    expect(withSeason(from, league.seasons[0]!).division).toBe(1);
  });
});

describe("dates", () => {
  it("are the browser's own, with the year once it isn't obvious", () => {
    expect(calendarDate(new Date(2027, 0, 4, 23, 59))).toBe("2027-01-04");
    expect(matchDate("2027-01-11", "2026-12-27")).toBe("Mon 11 Jan");
    // 299 days either way, then 300.
    expect(matchDate("2027-10-22", "2026-12-27")).toBe("Fri 22 Oct");
    expect(matchDate("2027-10-23", "2026-12-27")).toBe("Sat 23 Oct 2027");
    expect(matchDate("2026-03-02", "2026-12-27")).toBe("Mon 2 Mar 2026");
  });
});

describe("matches", () => {
  const fixture = (fixtureId: string, date: string) => ({ fixtureId, date, homeId: "t1", awayId: "t2" });
  const division = {
    teams: [{ teamId: "t1", name: "Anchor" }, { teamId: "t2", name: "Bell" }],
    fixtures: [fixture("a", "2026-10-05"), fixture("b", "2026-10-05"), fixture("c", "2026-10-12"), fixture("d", "2026-10-19"), fixture("e", "2026-10-26")],
    freeWeeks: [],
    results: [{ fixtureId: "b" }, { fixtureId: "d" }, { fixtureId: "a" }],
  } as unknown as PlayedDivision;

  it("are fixtures until they've a result: soonest first, then latest first", () => {
    expect(unplayedDays(division, "2026-10-01").map(({ date, fixtures }) => [date, fixtures.map(({ fixtureId }) => fixtureId)])).toEqual([
      ["2026-10-12", ["c"]],
      ["2026-10-26", ["e"]],
    ]);
    const played = playedDays(division, "2026-10-01");
    expect(played.map(({ date, matches }) => [date, matches.map((match) => match.fixture.fixtureId)])).toEqual([
      ["2026-10-19", ["d"]],
      ["2026-10-05", ["a", "b"]],
    ]);
    expect(played[1]!.matches[1]!.result).toBe(division.results[0]);
    expect(matchCounts([division, division])).toEqual({ played: 6, unplayed: 4 });
  });

  it("are overdue once their date has gone, and the first from today is next", () => {
    const days = unplayedDays({ ...division, results: [] }, "2026-10-12");
    expect(days.map(({ date }) => dayNote(date, days, "2026-10-12"))).toEqual(["Overdue", "Next", null, null]);
  });

  it("are void once a team is removed, moving to the results as their date goes (D50)", () => {
    const team = (removal?: "void" | "keep") => ({
      ...division,
      teams: [{ teamId: "t1", name: "Anchor", removal }, { teamId: "t2", name: "Bell" }, { teamId: "t3", name: "Crown" }],
      fixtures: [...division.fixtures, { ...fixture("f", "2026-10-26"), homeId: "t3" }],
    });
    const ids = (days: { fixtures: { fixtureId: string }[] }[]) => days.flatMap(({ fixtures }) => fixtures.map(({ fixtureId }) => fixtureId));
    expect([...voidMatches(team())]).toEqual([]);
    // Those with a result among the division's still count.
    expect([...voidMatches(team("keep"))]).toEqual(["c", "e"]);
    const removed = { ...team("void"), results: [] };
    expect([...voidMatches(removed)]).toEqual(["a", "b", "c", "d", "e"]);
    expect(matchCounts([removed])).toEqual({ played: 0, unplayed: 1 });

    const today = "2026-10-19";
    const days = unplayedDays(removed, today);
    expect(ids(days)).toEqual(["d", "e", "f"]);
    expect(days.map(({ date }) => dayNote(date, days, today, voidMatches(removed)))).toEqual([null, "Next"]);
    expect(playedDays(removed, today).flatMap(({ matches }) => matches.map((match) => [match.fixture.fixtureId, match.result]))).toEqual([["c", null], ["a", null], ["b", null]]);
  });

  it("have no free weeks of a team that was removed", () => {
    const week = (teamId: string) => ({ kind: "team" as const, freeWeekId: teamId, date: "2026-10-13", teamId });
    const both = { ...division, teams: [{ teamId: "t1", name: "Anchor", removal: "void" as const }, { teamId: "t2", name: "Bell" }], freeWeeks: [week("t1"), week("t2")] };
    const shown = (days: { freeWeeks: { freeWeekId: string }[] }[]) => days.flatMap(({ freeWeeks }) => freeWeeks.map(({ freeWeekId }) => freeWeekId));
    expect(shown(unplayedDays(both, "2026-10-13"))).toEqual(["t2"]);
    expect(shown(playedDays(both, "2026-10-14"))).toEqual(["t2"]);
  });

  it("are neither overdue nor next while postponed (D49)", () => {
    const postponed = (...ids: string[]) =>
      unplayedDays({ ...division, results: [], fixtures: division.fixtures.map((match) => (ids.includes(match.fixtureId) ? { ...match, isPostponed: true as const } : match)) }, "2026-10-12");
    const notes = (days: ReturnType<typeof postponed>) => days.map(({ date }) => dayNote(date, days, "2026-10-12"));
    expect(notes(postponed("a", "c"))).toEqual(["Overdue", null, "Next", null]);
    expect(notes(postponed("a", "b"))).toEqual([null, "Next", null, null]);
  });

  it("have free weeks among them, which become results once their date has gone", () => {
    const week = (date: string) => ({ kind: "break" as const, freeWeekId: date, date, title: "Break", description: "" });
    const both = { ...division, freeWeeks: [week("2026-10-13"), week("2026-10-19")] };
    const split = (today: string) => [unplayedDays(both, today), playedDays(both, today)].map((days) => days.flatMap(({ freeWeeks }) => freeWeeks.map(({ date }) => date)));
    expect(split("2026-10-13")).toEqual([["2026-10-13", "2026-10-19"], []]);
    expect(split("2026-10-14")).toEqual([["2026-10-19"], ["2026-10-13"]]);
    expect(playedDays(both, "2026-10-20").map(({ date, matches, freeWeeks }) => [date, matches.length, freeWeeks.length])).toEqual([
      ["2026-10-19", 1, 1],
      ["2026-10-13", 0, 1],
      ["2026-10-05", 2, 0],
    ]);
    // A break isn't what's played next, even if there's nothing else to come.
    const days = unplayedDays(both, "2026-10-13");
    expect(days.map(({ date }) => [date, dayNote(date, days, "2026-10-13")])).toEqual([
      ["2026-10-12", "Overdue"],
      ["2026-10-13", null],
      ["2026-10-19", null],
      ["2026-10-26", "Next"],
    ]);
    const breaks = days.filter(({ fixtures }) => fixtures.length === 0);
    expect(dayNote("2026-10-13", breaks, "2026-10-13")).toBeNull();
  });
});

it("writes positions and differences as tables do", () => {
  expect([placeText({ position: 1, isShared: false }), placeText({ position: 2, isShared: true })]).toEqual(["1", "2="]);
  expect([5, 0, -3].map(differenceText)).toEqual(["+5", "0", "−3"]);
});

describe("the list", () => {
  const summary = (name: string, change: Partial<LeagueSummary> = {}): LeagueSummary => ({
    leagueId: name,
    address: "a",
    name,
    season: { name: "Winter", status: "live" },
    divisionCount: 2,
    teamCount: 14,
    ...change,
  });

  it("is searched by any part of a name, ignoring case and punctuation", () => {
    const leagues = [summary("Eastwick Darts"), summary("Rose & Crown")];
    const found = (typed: string) => matchLeagues(leagues, typed).map(({ name }) => name);
    expect(found("WICK")).toEqual(["Eastwick Darts"]);
    expect(found("rose and")).toEqual(["Rose & Crown"]);
    expect(found(" ")).toEqual(["Eastwick Darts", "Rose & Crown"]);
    expect(found("x")).toEqual([]);
  });

  it("says each one's season and size", () => {
    expect(summaryText(summary("a"))).toBe("Winter · 2 divisions · 14 teams");
    expect(summaryText(summary("a", { season: { name: "Winter", status: "draft" }, divisionCount: 1, teamCount: 1 }))).toBe("Winter (draft) · 1 division · 1 team");
    expect(summaryText(summary("a", { season: null }))).toBe("No season yet · 2 divisions · 14 teams");
  });
});

describe("manageActions", () => {
  const draft = season("draft", "draft");
  const live = season("live", "live");
  const done = season("done", "complete");
  /** What can be done, by name. */
  const can = (league: League, showing: Season | null) =>
    Object.entries(manageActions(league, showing))
      .filter(([, isAllowed]) => isAllowed)
      .map(([action]) => action);

  it("depends on the season showing, and the others", () => {
    const viewer = { role: "administrator" } as const;
    expect(can(leagueWith([], viewer), null)).toEqual(["createSeason"]);
    expect(can(leagueWith([draft], viewer), draft)).toEqual(["editFixtures", "renameTeams", "deleteDraft"]);
    expect(can(leagueWith([live], viewer), live)).toEqual(["createSeason", "editFixtures", "renameTeams", "removeTeam", "finish", "backToDraft"]);
    expect(can(leagueWith([live, draft], viewer), live)).toEqual(["editFixtures", "renameTeams", "removeTeam", "finish"]);
    expect(can(leagueWith([done], viewer), done)).toEqual(["createSeason", "addPlayOff", "reopen"]);
    expect(can(leagueWith([done, live], viewer), done)).toEqual(["createSeason", "addPlayOff"]);
  });

  it("lets only the creator delete the league, and stops at 50 seasons", () => {
    expect(can(leagueWith([done, live]), done)).toEqual(["createSeason", "addPlayOff", "deleteLeague"]);
    const many = (count: number) => leagueWith(Array.from({ length: count }, (_, index) => season(`s${index}`, "complete")));
    expect([49, 50].map((count) => manageActions(many(count), null).createSeason)).toEqual([true, false]);
  });
});

describe("invitations", () => {
  const NOW = new Date("2026-10-05T12:00:00.000Z");
  const until = (expiresAt: string) => ({ invitationId: expiresAt, createdAt: "2026-10-01T00:00:00.000Z", expiresAt });

  it("can be used until they expire", () => {
    const later = until("2026-10-05T12:00:00.001Z");
    expect(usableInvitations([until("2026-10-05T12:00:00.000Z"), later], NOW)).toEqual([later]);
    expect(expiryText(until("2026-10-12T12:00:00.000Z"), NOW)).toBe("Expires in 7 days");
    expect(expiryText(until("2026-10-06T12:00:01.000Z"), NOW)).toBe("Expires in 2 days");
    expect(expiryText(until("2026-10-06T12:00:00.000Z"), NOW)).toBe("Expires within a day");
  });

  it("stop at 5 unused, or 10 administrators counting them", () => {
    expect(inviteProblem(1, 4)).toBeNull();
    expect(inviteProblem(1, 5)).toMatch(/^You have 5 unused/);
    expect(inviteProblem(5, 4)).toBeNull();
    expect(inviteProblem(6, 4)).toBe("A league can have 10 administrators, counting unused invitations.");
  });
});
