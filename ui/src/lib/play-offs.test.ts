import { describe, expect, it } from "vitest";
import type { PlayedDivision, PlayOff, Standing } from "@/lib/league";
import {
  isDecidedByPlayOff,
  isPlayOff,
  newPlayOff,
  PLAY_OFF_FORMATS,
  type PlayOffInputs,
  playOffInputs,
  playOffText,
  resultDivision,
  sidesIn,
  splitPlayOffs,
} from "@/lib/play-offs";

const NO_STATS = { oneEighties: [], checkouts: [], bestLegs: [] };
const side = (teamId: string, name = teamId) => ({ teamId, division: Number(teamId[0]), name });
const RESULT = { score: { home: 7, away: 5 }, ...NO_STATS };
const playOff = (change: Partial<PlayOff> = {}): PlayOff => ({
  playOffId: "playoff1",
  title: "Play-off",
  date: "2026-11-02",
  bestOf: 13,
  home: side("1/t1"),
  away: side("1/t2"),
  venue: null,
  result: null,
  manage: null,
  ...change,
});
const row = (teamId: string, points: number) => ({ teamId, points }) as Standing;
const division = (playOffs: PlayOff[], change: Partial<PlayedDivision> = {}) =>
  ({ division: 1, playOffs, standings: [row("t1", 9), row("t2", 9), row("t3", 3)], results: [], ...change }) as unknown as PlayedDivision;

describe("a play-off's inputs", () => {
  const INPUTS: PlayOffInputs = { title: "Play-off", date: "2026-11-02", bestOf: 13, homeId: "1/t1", awayId: "2/t1", venue: null };

  it("start with the season's format, made odd so that somebody wins", () => {
    expect(newPlayOff(12, "2026-11-02")).toStrictEqual({ ...INPUTS, homeId: "", awayId: "", venue: undefined });
    expect(newPlayOff(11, "2026-11-02").bestOf).toBe(11);
    expect([PLAY_OFF_FORMATS.slice(0, 3), PLAY_OFF_FORMATS.at(-1)]).toEqual([[1, 3, 5], 31]);
  });

  it("are read back from one to change", () => {
    expect(playOffInputs(playOff({ away: side("2/t1") }))).toEqual(INPUTS);
    expect(playOffInputs(playOff({ venue: "Hall" })).venue).toBe("Hall");
  });

  it.each([
    [{}, true],
    [{ title: " " }, false],
    [{ title: ` ${"x".repeat(40)} ` }, true],
    [{ title: "x".repeat(41) }, false],
    [{ title: "a\u0007" }, false],
    [{ date: "" }, false],
    [{ homeId: "" }, false],
    [{ awayId: "" }, false],
    [{ awayId: "1/t1" }, false],
    [{ venue: "Hall" }, true],
    [{ venue: "" }, false],
    [{ venue: undefined }, false],
  ])("with %j can be saved: %s", (change, isReady) => {
    expect(isPlayOff({ ...INPUTS, ...change }, "2026-10-05")).toBe(isReady);
  });

  it("know teams with their division, but not one that was removed", () => {
    expect(sidesIn({ division: 2, teams: [{ teamId: "t3", name: "Fox" }, { teamId: "t4", name: "Gull", removal: "keep" }] })).toEqual([{ teamId: "2/t3", name: "Fox" }]);
  });
});

describe("play-offs", () => {
  it("are to be played, soonest first, then have been, latest first", () => {
    const ids = (playOffs: PlayOff[]) => playOffs.map(({ playOffId }) => playOffId);
    const all = [playOff({ playOffId: "a" }), playOff({ playOffId: "b", result: RESULT }), playOff({ playOffId: "c" }), playOff({ playOffId: "d", result: RESULT })];
    const { unplayed, played } = splitPlayOffs(division(all));
    expect([ids(unplayed), ids(played)]).toEqual([["a", "c"], ["d", "b"]]);
  });

  it("say their format, and their divisions if there are two", () => {
    expect(playOffText(playOff(), undefined)).toBe("Best of 13");
    expect(playOffText(playOff({ away: side("2/t1") }), undefined)).toBe("Best of 13 · Division 1 v Division 2");
    expect(playOffText(playOff({ away: side("2/t1") }), ["Gold", "Silver"])).toBe("Best of 13 · Gold v Silver");
  });

  it("decide a table once played, between two of its teams level on points", () => {
    const decides = (change: Partial<PlayOff>) => isDecidedByPlayOff(division([playOff({ result: RESULT, ...change })]));
    expect(decides({})).toBe(true);
    expect(decides({ result: null })).toBe(false);
    expect(decides({ away: side("1/t3") })).toBe(false);
    expect(decides({ away: side("2/t2") })).toBe(false);
    expect(decides({ home: side("2/t1"), away: side("2/t2") })).toBe(false);
    expect(isDecidedByPlayOff(division([]))).toBe(false);
  });

  it("have their result entered with the names used this season", () => {
    const by = { teamId: "t1", player: "Dave" };
    const other = { fixtureId: "f1", score: { home: 7, away: 5 }, oneEighties: [{ ...by, count: 1 }], checkouts: [{ ...by, score: 100 }], bestLegs: [{ ...by, darts: 15 }], manage: null };
    const there = { ...by, teamId: "1/t1" };
    const theirs = { ...other, oneEighties: [{ ...there, count: 1 }], checkouts: [{ ...there, score: 100 }], bestLegs: [{ ...there, darts: 15 }] };
    const shown = division([], { results: [other] });
    const expected = { season: { rules: { bestOf: 13 } }, teams: [side("1/t1"), side("1/t2")], results: [theirs] };
    expect(resultDivision(shown, playOff())).toEqual(expected);
    const manage = { changeId: "c1", changedBy: "Alice", changedAt: "" };
    expect(resultDivision(shown, playOff({ result: RESULT, manage })).results).toEqual([theirs, { ...RESULT, fixtureId: "playoff1", manage }]);
  });
});
