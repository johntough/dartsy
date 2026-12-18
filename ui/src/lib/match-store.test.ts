import { beforeEach, describe, expect, it, vi } from "vitest";
import { newMatch } from "@/lib/match-requests";
import { LEGACY_MATCH_ID_KEY, MATCH_STORAGE_KEY, storedMatchEntry } from "@/lib/match-storage";
import { createMatchStore } from "@/lib/match-store";

/** localStorage, whose methods can be made to throw as some browsers' do. */
class FakeStorage {
  items = new Map<string, string>();
  broken = { get: false, set: false, remove: false };
  getItem(key: string) {
    if (this.broken.get) throw new DOMException("Denied", "SecurityError");
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    if (this.broken.set) throw new DOMException("Full", "QuotaExceededError");
    this.items.set(key, value);
  }
  removeItem(key: string) {
    if (this.broken.remove) throw new DOMException("Denied", "SecurityError");
    this.items.delete(key);
  }
}

const profile = { idpSubject: "alice", name: "Alice", location: "GB" };
const entry = (savedLegs = 0, matchId = "m1") =>
  storedMatchEntry(newMatch(matchId, profile, { initialScore: 501, legs: 3, player2Name: "Bob", player2Subject: "user2_subject" }), "alice", savedLegs);

let storage: FakeStorage;
let store: ReturnType<typeof createMatchStore>;

beforeEach(() => {
  storage = new FakeStorage();
  store = createMatchStore(() => storage as unknown as Storage);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("createMatchStore", () => {
  it("keeps a match under a key of its own, apart from Play mode's", () => {
    const board = createMatchStore(() => storage as unknown as Storage, "dartsy.board.match");
    store.write(entry(1));
    board.write(entry(2, "m2"));
    expect([...storage.items.keys()]).toEqual([MATCH_STORAGE_KEY, "dartsy.board.match"]);
    expect(board.load("alice")).toEqual(entry(2, "m2"));

    board.remove();
    expect(board.load("alice")).toBeUndefined();
    expect(store.load("alice")).toEqual(entry(1));
  });

  it("writes the entry to storage and loads it back for its owner only, leaving it stored", () => {
    store.write(entry(1));

    expect(JSON.parse(storage.items.get(MATCH_STORAGE_KEY)!)).toEqual(entry(1));
    expect(createMatchStore(() => storage as unknown as Storage).load("alice")).toEqual(entry(1));
    expect(storage.items.has(MATCH_STORAGE_KEY)).toBe(true);
  });

  it("uses the browser's localStorage unless given another", () => {
    vi.stubGlobal("localStorage", storage);
    try {
      createMatchStore().write(entry(1));
    } finally {
      vi.unstubAllGlobals();
    }

    expect(storage.items.has(MATCH_STORAGE_KEY)).toBe(true);
  });

  it("removes an entry that can't be restored for the signed-in user, but not while no one is", () => {
    storage.items.set(MATCH_STORAGE_KEY, "{not json");

    expect(store.load("")).toBeUndefined();
    expect(storage.items.has(MATCH_STORAGE_KEY)).toBe(true);
    expect(store.load("alice")).toBeUndefined();
    expect(storage.items.has(MATCH_STORAGE_KEY)).toBe(false);
  });

  it("removes the entry and the old match ID key", () => {
    store.write(entry());
    storage.items.set(LEGACY_MATCH_ID_KEY, "m0");

    store.remove();

    expect(storage.items.size).toBe(0);
    expect(store.load("alice")).toBeUndefined();
  });

  it("keeps the match in memory when storage can't be read or written", () => {
    storage.broken = { get: true, set: true, remove: true };

    store.write(entry(1));

    expect(store.load("alice")).toEqual(entry(1));
    expect(store.load("bob")).toBeUndefined();
    expect(store.load("")).toBeUndefined();
    store.remove();
    expect(store.load("alice")).toBeUndefined();
  });

  it("uses the copy in memory once a write fails, rather than the out-of-date entry still in storage", () => {
    store.write(entry(0));
    storage.broken.set = true;

    store.write(entry(1));
    expect(store.load("alice")).toEqual(entry(1));

    storage.broken.set = false;
    store.write(entry(2));
    expect(createMatchStore(() => storage as unknown as Storage).load("alice")).toEqual(entry(2));
    expect(store.load("alice")).toEqual(entry(2));
  });

  it("never gives the copy in memory to no one (signed out)", () => {
    storage.broken.set = true;
    store.write(storedMatchEntry(entry().match, "", 0));

    expect(store.load("")).toBeUndefined();
  });

  it("falls back to the copy in memory when storage stops being readable", () => {
    store.write(entry(1));
    storage.broken.get = true;

    expect(store.load("alice")).toEqual(entry(1));
    expect(store.load("bob")).toBeUndefined();
  });

  it("goes back to storage once a write succeeds (it may change there, from another tab)", () => {
    storage.broken.set = true;
    store.write(entry(1));
    storage.broken.set = false;
    store.write(entry(2));

    storage.items.set(MATCH_STORAGE_KEY, JSON.stringify(entry(3)));

    expect(store.load("alice")).toEqual(entry(3));
  });

  it("goes back to storage once a remove succeeds", () => {
    storage.broken.set = true;
    store.write(entry(1));
    store.remove();

    storage.items.set(MATCH_STORAGE_KEY, JSON.stringify(entry(3)));

    expect(store.load("alice")).toEqual(entry(3));
  });

  it("forgets a removed match even when storage can't remove it", () => {
    store.write(entry(1));
    storage.broken.remove = true;

    store.remove();

    expect(store.load("alice")).toBeUndefined();
  });

  it("falls back to memory when storage itself can't be reached", () => {
    const unreachable = createMatchStore(() => {
      throw new DOMException("Denied", "SecurityError");
    });

    unreachable.write(entry(1));

    expect(unreachable.load("alice")).toEqual(entry(1));
  });
});
