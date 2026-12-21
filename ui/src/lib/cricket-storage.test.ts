import { beforeEach, describe, expect, it } from "vitest";
import { CRICKET_STORAGE_KEY, createCricketStore } from "@/lib/cricket-storage";

/* What a stored Cricket game must be. How games are kept is tested in round-the-board-storage.test.ts. */

const MISSES = ["M", "M", "M"];
const game = (visits: string[][], changes: object = {}) => ({ gameId: "g1", botLevel: 3, firstThrower: "player", visits, ...changes });

describe("createCricketStore", () => {
  let items: Map<string, string>;
  const storage = () =>
    ({
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
      removeItem: (key: string) => void items.delete(key),
    }) as Storage;

  beforeEach(() => {
    items = new Map();
  });

  it("keeps the game under its own key, for its player", () => {
    const store = createCricketStore(storage);
    const stored = game([["T20", "S19", "M"], ["D25"]]) as Parameters<typeof store.write>[0];

    store.write(stored, "sub-alice");

    expect(CRICKET_STORAGE_KEY).toBe("dartsy.cricket");
    expect([...items.keys()]).toEqual([CRICKET_STORAGE_KEY]);
    expect(store.load("sub-alice")).toEqual(stored);
    expect(store.load("sub-bob")).toBeUndefined();
  });

  it.each<[string, unknown, boolean]>([
    ["a new game", game([]), true],
    ["the bot to throw first, at level 6", game([], { firstThrower: "bot", botLevel: 6 }), true],
    ["a visit in progress", game([MISSES, ["S20"]]), true],
    ["a finished game", game([["T20", "T19", "T18"], MISSES, ["T17", "T16", "T15"], MISSES, ["D25", "S25"]]), true],
    ["50 rounds each", game(Array(100).fill(MISSES)), true],
    ["more than 50 rounds each", game(Array(101).fill(MISSES)), false],
    ["a dart that isn't one", game([["T25"]]), false],
    ["a short visit before the last", game([["S20"], MISSES]), false],
    ["a dart after the win", game([["T20", "T19", "T18"], MISSES, ["T17", "T16", "T15"], MISSES, ["D25", "S25", "M"]]), false],
    ["level 7", game([], { botLevel: 7 }), false],
    ["no first thrower", game([], { firstThrower: undefined }), false],
    ["no game ID", game([], { gameId: "" }), false],
  ])("with %s stored, restored: %s", (_, stored, restored) => {
    items.set(CRICKET_STORAGE_KEY, JSON.stringify({ version: 1, ownerSubject: "sub-alice", game: stored }));

    expect(createCricketStore(storage).load("sub-alice")).toEqual(restored ? stored : undefined);
  });
});
