import { beforeEach, describe, expect, it } from "vitest";
import { FINISH_121_STORAGE_KEY, createFinish121Store } from "@/lib/finish-121-storage";

/* What a stored 121 Finish game must be. How games are kept is tested in round-the-board-storage.test.ts. */

describe("createFinish121Store", () => {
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
    const store = createFinish121Store(storage);
    const game = { gameId: "g1", attempts: [0, 3, 6, 9], finished: false };

    store.write(game, "sub-alice");

    expect(FINISH_121_STORAGE_KEY).toBe("dartsy.finish121");
    expect([...items.keys()]).toEqual([FINISH_121_STORAGE_KEY]);
    expect(store.load("sub-alice")).toEqual(game);
    expect(store.load("sub-bob")).toBeUndefined();
  });

  it.each<[string, unknown, boolean]>([
    ["a new game", { gameId: "g1", attempts: [], finished: false }, true],
    ["a game the player finished", { gameId: "g1", attempts: [0], finished: true }, true],
    ["a completed game", { gameId: "g1", attempts: Array(50).fill(6), finished: false }, true],
    ["500 attempts", { gameId: "g1", attempts: Array(500).fill(0), finished: false }, true],
    ["501 attempts", { gameId: "g1", attempts: Array(501).fill(0), finished: false }, false],
    ["an attempt after 170", { gameId: "g1", attempts: [...Array(50).fill(6), 0], finished: false }, false],
    ["a finished game with no attempts", { gameId: "g1", attempts: [], finished: true }, false],
    ["four darts", { gameId: "g1", attempts: [4], finished: false }, false],
    ["no word on whether it's finished", { gameId: "g1", attempts: [0] }, false],
    ["no game ID", { gameId: "", attempts: [0], finished: false }, false],
  ])("with %s stored, restored: %j %s", (_, game, restored) => {
    items.set(FINISH_121_STORAGE_KEY, JSON.stringify({ version: 1, ownerSubject: "sub-alice", game }));

    expect(createFinish121Store(storage).load("sub-alice")).toEqual(restored ? game : undefined);
  });
});
