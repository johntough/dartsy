import { beforeEach, describe, expect, it } from "vitest";
import { BOBS_27_STORAGE_KEY, createBobs27Store } from "@/lib/bobs-27-storage";

/* What a stored Bob's 27 game must be. How games are kept is tested in round-the-board-storage.test.ts. */

describe("createBobs27Store", () => {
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
    const store = createBobs27Store(storage);
    const game = { gameId: "g1", hits: [0, 1, 2, 3] };

    store.write(game, "sub-alice");

    expect(BOBS_27_STORAGE_KEY).toBe("dartsy.bobs27");
    expect([...items.keys()]).toEqual([BOBS_27_STORAGE_KEY]);
    expect(store.load("sub-alice")).toEqual(game);
    expect(store.load("sub-bob")).toBeUndefined();
  });

  it.each<[string, unknown, boolean]>([
    ["a new game", { gameId: "g1", hits: [] }, true],
    ["a finished game", { gameId: "g1", hits: Array(21).fill(1) }, true],
    ["a bust", { gameId: "g1", hits: [0, 0, 0, 0, 0] }, true],
    ["rounds after a bust", { gameId: "g1", hits: [0, 0, 0, 0, 0, 3] }, false],
    ["22 rounds", { gameId: "g1", hits: Array(22).fill(1) }, false],
    ["four hits", { gameId: "g1", hits: [4] }, false],
    ["fewer than no hits", { gameId: "g1", hits: [-1] }, false],
    ["a fraction of a hit", { gameId: "g1", hits: [1.5] }, false],
    ["no game ID", { gameId: "", hits: [1] }, false],
  ])("with %s stored: %j, restored %s", (_, game, restored) => {
    items.set(BOBS_27_STORAGE_KEY, JSON.stringify({ version: 1, ownerSubject: "sub-alice", game }));

    expect(createBobs27Store(storage).load("sub-alice")).toEqual(restored ? game : undefined);
  });
});
