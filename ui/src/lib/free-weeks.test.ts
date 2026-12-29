import { describe, expect, it } from "vitest";
import { freeWeekName, isFreeOn, isFreeWeek, teamLeftOver, toFreeWeek } from "@/lib/free-weeks";
import type { Fixture, FreeWeek } from "@/lib/league";

const START = "2026-10-05";
const BREAK: FreeWeek = { kind: "break", freeWeekId: "week-001", date: "2026-12-28", title: "Christmas break", description: "Back on 4 January" };
const TEAM: FreeWeek = { kind: "team", freeWeekId: "week-002", date: START, teamId: "t2" };

describe("a free week being entered", () => {
  it("is unchanged if nothing is", () => {
    for (const week of [BREAK, TEAM]) expect(toFreeWeek(week.freeWeekId, week)).toEqual(week);
  });

  it("is tidied", () => {
    const inputs = { kind: "break", date: START, title: " Singles ", description: " At the\r\nAnchor\t" } as const;
    expect(toFreeWeek("a", inputs)).toEqual({ ...inputs, freeWeekId: "a", title: "Singles", description: "At the\nAnchor" });
  });

  it.each([
    [BREAK, {}, true],
    [BREAK, { title: " " }, false],
    [BREAK, { title: "a\u0007" }, false],
    [BREAK, { title: ` ${"x".repeat(40)} ` }, true],
    [BREAK, { title: "x".repeat(41) }, false],
    [BREAK, { date: "" }, false],
    [TEAM, {}, true],
    [TEAM, { teamId: "" }, false],
    [TEAM, { date: "2030-01-01" }, false],
  ])("%j with %j is ready: %s", (week, change, isReady) => {
    expect(isFreeWeek({ ...week, ...change } as FreeWeek, START)).toBe(isReady);
  });

  it("is a team's on its date alone", () => {
    const isFree = (teamId: string, date: string) => isFreeOn([BREAK, TEAM], teamId, date);
    expect([isFree("t2", START), isFree("t1", START), isFree("t2", "2026-12-28")]).toEqual([true, false, false]);
  });

  it("is offered to the one team left without a match on a date", () => {
    const teams = ["t1", "t2", "t3"].map((teamId) => ({ teamId, name: teamId }));
    const match = { fixtureId: "f1", date: START, homeId: "t1", awayId: "t3" };
    const left = (fixtures: Fixture[], freeWeeks: FreeWeek[] = [], among = teams) => teamLeftOver({ date: START, fixtures, freeWeeks }, among)?.teamId;
    expect(left([match])).toBe("t2");
    expect(left([match], [TEAM])).toBeUndefined();
    expect(left([match], [], [...teams, { teamId: "t4", name: "t4" }])).toBeUndefined();
    expect(left([match], [TEAM], [...teams, { teamId: "t4", name: "t4" }])).toBe("t4");
    expect(left([match], [], [teams[0]!, teams[2]!])).toBeUndefined();
    // Nothing's been entered for it yet.
    expect(left([], [], [teams[0]!])).toBeUndefined();
  });

  it("is called by its title, or its team", () => {
    const teams = [{ teamId: "t1", name: "Anchor" }, { teamId: "t2", name: "Bell" }];
    expect([BREAK, TEAM].map((week) => freeWeekName(week, teams))).toEqual(["Christmas break", "Bell's free week"]);
  });
});
