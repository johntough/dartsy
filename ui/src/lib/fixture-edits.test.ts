import { beforeEach, describe, expect, it, vi } from "vitest";
import { restoreEdits, storeEdits, withEdit, withoutEdit } from "@/lib/fixture-edits";
import type { Division, Fixture, FreeWeek, Schedule, SeasonStatus } from "@/lib/league";

const fixture = (n: number, date = "2026-10-05"): Fixture => ({ fixtureId: `fixture${n}`, date, homeId: "t1", awayId: "t2" });
const division = (number: number, fixtures: Fixture[], version = 1, status: SeasonStatus = "draft"): Division => ({
  season: { seasonId: "s1", name: "Winter", startDate: "2026-10-05", status },
  division: number,
  teams: [],
  fixtures,
  freeWeeks: [],
  version,
});
const only = (...fixtures: Fixture[]): Schedule => ({ fixtures, freeWeeks: [] });
const BREAK: FreeWeek = { kind: "break", freeWeekId: "freeweek", date: "2026-12-28", title: "Christmas", description: "" };

const items = new Map<string, string>();
const storage = {
  getItem: (key: string) => items.get(key) ?? null,
  setItem: (key: string, value: string) => void items.set(key, value),
  removeItem: (key: string) => void items.delete(key),
} as unknown as Storage;
const store = (divisions: Division[], edits: Record<number, Schedule>, subject = "alice") => storeEdits("s1", subject, divisions, edits, () => storage);
const restore = (divisions: Division[], subject = "alice", season = "s1") => restoreEdits(season, subject, divisions, () => storage);

const SAVED = [division(1, [fixture(1)]), division(2, [])];

beforeEach(() => {
  items.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("withEdit", () => {
  it("has a division's changed fixtures, until they're as they were saved again", () => {
    const edits = withEdit({ 2: only(fixture(2)) }, SAVED[0]!, only());
    expect(edits).toEqual({ 1: only(), 2: only(fixture(2)) });
    expect(withEdit(edits, SAVED[0]!, only(fixture(1)))).toEqual({ 2: only(fixture(2)) });
  });

  it("has one whose free weeks alone have changed", () => {
    const edit = { fixtures: [fixture(1)], freeWeeks: [BREAK] };
    expect(withEdit({}, SAVED[0]!, edit)).toEqual({ 1: edit });
  });

  it("can lose a division's", () => {
    expect(withoutEdit({ 1: only(), 2: only() }, 1)).toEqual({ 2: only() });
  });
});

describe("keeping edits", () => {
  it("brings them back for the same user and season", () => {
    store(SAVED, { 2: only(fixture(2)) });

    expect(restore(SAVED)).toEqual({ edits: { 2: only(fixture(2)) }, lost: [] });
    expect(restore(SAVED, "bob")).toEqual({ edits: {}, lost: [] });
    expect(restore(SAVED, "alice", "s2")).toEqual({ edits: {}, lost: [] });
  });

  it("forgets them once there are none", () => {
    store(SAVED, { 2: only(fixture(2)) });
    store(SAVED, {});

    expect(items.size).toBe(0);
  });

  it("drops only those of a division changed since, naming it", () => {
    store(SAVED, { 1: only(), 2: only(fixture(2)) });

    expect(restore([division(1, [fixture(3)], 2), SAVED[1]!])).toEqual({ edits: { 2: only(fixture(2)) }, lost: [1] });
  });

  it("doesn't call them lost if they're what's now saved: only the response to saving them was", () => {
    store(SAVED, { 2: only(fixture(2)) });

    expect(restore([SAVED[0]!, division(2, [fixture(2)], 2)])).toEqual({ edits: {}, lost: [] });
  });

  it("ignores a division the season doesn't have", () => {
    store(SAVED, { 2: only(fixture(2)) });

    expect(restore([SAVED[0]!])).toEqual({ edits: {}, lost: [] });
  });

  it("keeps only changes of date once the season is live, and none once it's complete", () => {
    const moved = only(fixture(1, "2026-10-12"));
    store(SAVED, { 1: moved, 2: only(fixture(2)) });
    const now = (status: SeasonStatus) => [division(1, [fixture(1)], 1, status), division(2, [], 1, status)];

    expect(restore(now("live"))).toEqual({ edits: { 1: moved }, lost: [2] });
    expect(restore(now("complete"))).toEqual({ edits: {}, lost: [1, 2] });
  });

  it("keeps a change to free weeks once it's live", () => {
    const edits = { 1: { fixtures: [fixture(1)], freeWeeks: [BREAK] } };
    store(SAVED, edits);

    expect(restore([division(1, [fixture(1)], 1, "live"), SAVED[1]!])).toEqual({ edits, lost: [] });
  });

  it("brings back those kept before there were free weeks", () => {
    items.set("dartsy.fixtures.s1", JSON.stringify({ ownerSubject: "alice", divisions: [{ division: 2, version: 1, fixtures: [fixture(2)] }] }));

    expect(restore(SAVED)).toEqual({ edits: { 2: only(fixture(2)) }, lost: [] });
  });

  it.each(["not JSON", '{"ownerSubject":"alice"}', "{}"])("starts afresh from %j", (raw) => {
    items.set("dartsy.fixtures.s1", raw);

    expect(restore(SAVED)).toEqual({ edits: {}, lost: [] });
    expect(console.error).toHaveBeenCalled();
  });

  it("logs nothing when there's nothing kept", () => {
    expect(restore(SAVED)).toEqual({ edits: {}, lost: [] });
    expect(console.error).not.toHaveBeenCalled();
  });

  it("carries on without storage", () => {
    const refuse = () => {
      throw new Error("refused");
    };

    expect(() => storeEdits("s1", "alice", SAVED, { 1: only() }, refuse)).not.toThrow();
    expect(console.error).toHaveBeenCalledOnce();
    expect(restoreEdits("s1", "alice", SAVED, refuse)).toEqual({ edits: {}, lost: [] });
  });

  it("uses the browser's own storage", () => {
    vi.stubGlobal("localStorage", storage);
    storeEdits("s1", "alice", SAVED, { 2: only(fixture(2)) });

    expect(restoreEdits("s1", "alice", SAVED).edits).toEqual({ 2: only(fixture(2)) });
    vi.unstubAllGlobals();
  });
});
