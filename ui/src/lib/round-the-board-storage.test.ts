import { describe, expect, it, vi } from "vitest";
import { hit, miss, newGame } from "@/lib/round-the-board";
import {
  ROUND_THE_BOARD_STORAGE_KEY,
  createRoundTheBoardStore,
  readStoredRoundTheBoard,
  storedRoundTheBoard,
} from "@/lib/round-the-board-storage";

const GAME = miss(hit(hit(miss(newGame("game-1")))));

/** An in-memory Storage, as localStorage behaves. */
function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => void items.delete(key),
    setItem: (key, value) => void items.set(key, value),
  };
}

function broken(): Storage {
  throw new Error("SecurityError: storage is disabled");
}

/** A stored entry, loosely typed so a test can break it. */
type Entry = { version: unknown; ownerSubject: unknown; game: { gameId: unknown; completed: unknown; current: unknown } };

describe("readStoredRoundTheBoard", () => {
  const raw = (change: (entry: Entry) => void = () => {}) => {
    const entry: Entry = structuredClone(storedRoundTheBoard(GAME, "sub-alice"));
    change(entry);
    return JSON.stringify(entry);
  };

  it("reads the game stored for this user", () => {
    expect(readStoredRoundTheBoard(raw(), "sub-alice")).toEqual({ version: 1, ownerSubject: "sub-alice", game: GAME });
  });

  it("reads a finished game, and one 99 misses into a double", () => {
    const done = raw((entry) => (entry.game = { gameId: "g", completed: Array(20).fill(100), current: 0 }));
    const atLimit = raw((entry) => (entry.game.current = 99));

    expect(readStoredRoundTheBoard(done, "sub-alice")).toBeDefined();
    expect(readStoredRoundTheBoard(atLimit, "sub-alice")).toBeDefined();
  });

  it.each<[string, string | null, string?]>([
    ["nothing stored", null],
    ["unreadable JSON", "{"],
    ["another user's game", raw(), "sub-bob"],
    ["no signed-in user", raw(), ""],
    ["another version", raw((entry) => (entry.version = 2))],
    ["no owner", raw((entry) => (entry.ownerSubject = ""))],
    ["no game ID", raw((entry) => (entry.game.gameId = ""))],
    ["21 doubles", raw((entry) => (entry.game.completed = Array(21).fill(1)))],
    ["a double that took no darts", raw((entry) => (entry.game.completed = [0]))],
    ["a double that took 101 darts", raw((entry) => (entry.game.completed = [101]))],
    ["100 misses at a double", raw((entry) => (entry.game.current = 100))],
    ["negative misses", raw((entry) => (entry.game.current = -1))],
    ["a fraction of a dart", raw((entry) => (entry.game.current = 1.5))],
  ])("is undefined for %s", (_, stored, owner = "sub-alice") => {
    expect(readStoredRoundTheBoard(stored, owner)).toBeUndefined();
  });
});

describe("createRoundTheBoardStore", () => {
  it("writes, loads and removes the game, under its own key", () => {
    const storage = memoryStorage();
    const store = createRoundTheBoardStore(() => storage);

    store.write(GAME, "sub-alice");
    expect(JSON.parse(storage.getItem(ROUND_THE_BOARD_STORAGE_KEY)!)).toEqual(storedRoundTheBoard(GAME, "sub-alice"));
    expect(store.load("sub-alice")).toEqual(GAME);
    expect(store.load("sub-bob")).toBeUndefined();

    store.remove();
    expect(storage.getItem(ROUND_THE_BOARD_STORAGE_KEY)).toBeNull();
    expect(store.load("sub-alice")).toBeUndefined();
  });

  it("uses localStorage unless given another storage", () => {
    vi.stubGlobal("localStorage", memoryStorage());
    createRoundTheBoardStore().write(GAME, "sub-alice");

    expect(createRoundTheBoardStore().load("sub-alice")).toEqual(GAME);
    vi.unstubAllGlobals();
  });

  it("loads nothing, quietly, when nothing is stored for the player", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const storage = memoryStorage();
    const store = createRoundTheBoardStore(() => storage);

    expect(store.load("sub-alice")).toBeUndefined();
    store.write(GAME, "sub-bob");
    expect(store.load("sub-alice")).toBeUndefined();

    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it("uses dartsy.roundTheBoard, apart from the match", () => {
    expect(ROUND_THE_BOARD_STORAGE_KEY).toBe("dartsy.roundTheBoard");
  });

  it("carries on when storage can't be used, logging why", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const store = createRoundTheBoardStore(broken);

    store.write(GAME, "sub-alice");
    expect(store.load("sub-alice")).toBeUndefined();
    store.remove();

    expect(error.mock.calls.map(([message]) => message)).toEqual([
      "Could not store the Round the Board game",
      "Could not read the stored Round the Board game",
      "Could not remove the stored Round the Board game",
    ]);
    error.mockRestore();
  });
});
