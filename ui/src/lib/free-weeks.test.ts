import { describe, expect, it } from "vitest";
import { freeWeekName, inputsFrom, isFreeWeek, toFreeWeek } from "@/lib/free-weeks";
import type { FreeWeek } from "@/lib/league";

const START = "2026-10-05";
const BREAK: FreeWeek = { kind: "break", freeWeekId: "week-001", date: "2026-12-28", title: "Christmas break", description: "Back on 4 January" };
const TEAM: FreeWeek = { kind: "team", freeWeekId: "week-002", date: START, teamId: "t2" };

describe("a free week being entered", () => {
  it("is read back as it was", () => {
    for (const week of [BREAK, TEAM]) expect(toFreeWeek(week.freeWeekId, inputsFrom(week))).toEqual(week);
  });

  it("is tidied, and a team's has no title", () => {
    const inputs = { date: START, teamId: "", title: " Singles ", description: " At the\r\nAnchor\t" };
    expect(toFreeWeek("a", inputs)).toEqual({ kind: "break", freeWeekId: "a", date: START, title: "Singles", description: "At the\nAnchor" });
    expect(toFreeWeek("a", { ...inputs, teamId: "t1" })).toEqual({ kind: "team", freeWeekId: "a", date: START, teamId: "t1" });
  });

  it.each([
    [{}, true],
    [{ title: " " }, false],
    [{ title: "a\u0007" }, false],
    [{ title: ` ${"x".repeat(40)} ` }, true],
    [{ title: "x".repeat(41) }, false],
    [{ title: "", teamId: "t1" }, true],
    [{ date: "" }, false],
    [{ teamId: "t1", date: "2030-01-01" }, false],
  ])("with %j is ready: %s", (change, isReady) => {
    expect(isFreeWeek({ ...inputsFrom(BREAK), ...change }, START)).toBe(isReady);
  });

  it("is called by its title, or its team", () => {
    const teams = [{ teamId: "t1", name: "Anchor" }, { teamId: "t2", name: "Bell" }];
    expect([BREAK, TEAM].map((week) => freeWeekName(week, teams))).toEqual(["Christmas break", "Bell's free week"]);
  });
});
