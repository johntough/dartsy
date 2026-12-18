import { beforeEach, describe, expect, it, vi } from "vitest";
import { newMatch } from "@/lib/match-requests";
import { MATCH_STORAGE_KEY, type ServerCopy, legsPlayed, readStoredMatch } from "@/lib/match-storage";
import { createMatchStore } from "@/lib/match-store";
import { type MatchServer, type SaveOutcome, createMatchSync } from "@/lib/match-sync";
import type { MatchData } from "@/lib/types";
import { applyVisit } from "@/lib/visit";

/*
 * What's stored and saved as a match is scored, over the real store and a server that answers as it's told. No sign-in
 * here: the owner could be a user or a tournament's board.
 */

const OWNER = "owner-1";

/** A match with this many legs won by player 1. */
function match(legs: number, changes: Partial<MatchData> = {}): MatchData {
  let played = newMatch("m1", { idpSubject: "a", name: "Ann", location: "none" }, { initialScore: 301, legs: 9, player2Name: "Bob", player2Subject: "b" });
  for (let leg = 0; leg < legs; leg++) {
    played = applyVisit(played, "player1", { kind: "checkout", score: 301, darts: 3, dartsAtDouble: 1 });
  }
  return { ...played, ...changes };
}
const completed = (legs: number) => match(legs, { matchStatus: "COMPLETED" });

let items: Map<string, string>;
let saves: { match: MatchData; answer: (outcome: SaveOutcome) => void }[];
let serverCopy: ServerCopy;

beforeEach(() => {
  items = new Map();
  saves = [];
  serverCopy = { kind: "unavailable" };
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

const storage = {
  getItem: (key: string) => items.get(key) ?? null,
  setItem: vi.fn((key: string, value: string) => void items.set(key, value)),
  removeItem: (key: string) => void items.delete(key),
} as unknown as Storage;

const server: MatchServer = {
  save: vi.fn((sent: MatchData) => new Promise<SaveOutcome>((answer) => saves.push({ match: sent, answer }))),
  fetch: vi.fn(async () => serverCopy),
};

/** A sync as a page load makes it: what an earlier one stored is still there. */
function open(owner = OWNER) {
  const sync = createMatchSync(createMatchStore(() => storage), server);
  sync.setOwner(owner);
  return sync;
}

const stored = (owner = OWNER) => readStoredMatch(items.get(MATCH_STORAGE_KEY) ?? null, owner);
/** Lets everything waiting on an answer run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));
async function answer(outcome: SaveOutcome): Promise<void> {
  saves.at(-1)!.answer(outcome);
  await settle();
}

describe("recording a match in progress", () => {
  it("stores it for its owner, without telling the server", () => {
    open().record(match(0));

    expect(stored()).toMatchObject({ ownerSubject: OWNER, savedLegs: 0, match: { matchId: "m1" } });
    expect(saves).toEqual([]);
  });

  it("stores nothing while there's no owner", () => {
    const sync = createMatchSync(createMatchStore(() => storage), server);

    sync.record(match(0));

    expect(items.size).toBe(0);
  });

  it("doesn't bring back a completed match", () => {
    open().record(completed(1));

    expect(items.size).toBe(0);
  });

  it("remembers which legs are saved, but not for another match", async () => {
    const sync = open();
    sync.finishLeg(match(1));
    await answer("saved");

    sync.record(match(1));
    expect(stored()?.savedLegs).toBe(1);

    sync.record(match(0, { matchId: "m2" }));
    expect(stored()).toMatchObject({ savedLegs: 0, match: { matchId: "m2" } });
  });
});

describe("saving a finished leg", () => {
  it("stores the match at once, and saves it", async () => {
    open().finishLeg(match(1));

    expect(stored()).toMatchObject({ savedLegs: 0 });
    expect(saves.map((save) => legsPlayed(save.match))).toEqual([1]);

    await answer("saved");
    expect(stored()).toMatchObject({ savedLegs: 1 });
  });

  it("owes nothing with nothing stored, or with every leg saved", async () => {
    const sync = open();
    expect(await sync.saveOwed()).toBe(false);

    sync.record(match(0));
    expect(await sync.saveOwed()).toBe(false);
    expect(saves).toEqual([]);
  });

  it("still owes a leg that couldn't be saved, and sends it when asked again", async () => {
    const sync = open();
    sync.finishLeg(match(1));
    await answer("failed");
    expect(stored()).toMatchObject({ savedLegs: 0 });

    const again = sync.saveOwed();
    await answer("failed");
    expect(await again).toBe(true);

    const third = sync.saveOwed();
    await answer("saved");
    expect(await third).toBe(false);
    expect(saves).toHaveLength(3);
  });

  it("doesn't send again what the server refused for good", async () => {
    const sync = open();
    sync.record(match(1));

    const save = sync.saveOwed();
    await answer("rejected");

    expect(await save).toBe(false);
    expect(await sync.saveOwed()).toBe(false);
    expect(saves).toHaveLength(1);
  });

  it("stops at a refusal, even with another leg finished meanwhile", async () => {
    const sync = open();
    sync.finishLeg(match(1));
    sync.finishLeg(match(2));

    await answer("rejected");

    expect(saves).toHaveLength(1);
    expect(stored()).toMatchObject({ savedLegs: 1 });
  });

  it("makes one save at a time, then sends what was finished meanwhile", async () => {
    const sync = open();
    sync.finishLeg(match(1));
    sync.finishLeg(match(2));

    expect(await sync.saveOwed()).toBe(true);
    expect(saves).toHaveLength(1);

    await answer("saved");
    expect(saves.map((save) => legsPlayed(save.match))).toEqual([1, 2]);
    await answer("saved");
    expect(stored()).toMatchObject({ savedLegs: 2 });
  });

  it("can save again after a save breaks", async () => {
    const sync = open();
    sync.record(match(1));
    vi.mocked(server.save).mockRejectedValueOnce(new Error("broken"));
    await expect(sync.saveOwed()).rejects.toThrow("broken");

    void sync.saveOwed();
    expect(saves).toHaveLength(1);
  });

  it("removes a completed match once it's saved, and not before", async () => {
    const sync = open();
    sync.finishLeg(completed(1));
    await answer("failed");
    expect(stored()?.match.matchStatus).toBe("COMPLETED");

    vi.mocked(storage.setItem).mockClear();
    void sync.saveOwed();
    await answer("saved");
    expect(items.size).toBe(0);
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it("leaves a match that replaced the one being saved", async () => {
    const sync = open();
    sync.finishLeg(match(1));
    sync.record(match(0, { matchId: "m2" }));

    await answer("saved");

    expect(stored()).toMatchObject({ savedLegs: 0, match: { matchId: "m2" } });
  });

  it("keeps the save for the owner it was made for, if they've gone when it's answered", async () => {
    const sync = open();
    sync.finishLeg(match(1));
    sync.setOwner("");

    await answer("saved");

    expect(stored()).toMatchObject({ savedLegs: 1 });
  });
});

describe("restoring", () => {
  it("has nothing to restore when nothing is stored, or it's someone else's", async () => {
    expect(await open().restore()).toBeUndefined();

    open().record(match(0));
    expect(await open("owner-2").restore()).toBeUndefined();
    expect(server.fetch).not.toHaveBeenCalled();
  });

  it("carries on from the browser's copy when the server can't be asked", async () => {
    open().record(applyVisit(match(0), "player1", { kind: "score", score: 60, dartsAtDouble: 0 }));

    const restored = await open().restore();

    expect(server.fetch).toHaveBeenCalledWith("m1");
    expect(restored?.initiatorUserMatchState.scores).toHaveLength(1);
    expect(stored()?.match).toEqual(restored);
  });

  it("carries on from the server's copy when it's further on, and stores it as saved", async () => {
    open().record(match(0));
    serverCopy = { kind: "found", match: match(2) };

    expect(legsPlayed((await open().restore())!)).toBe(2);
    expect(stored()).toMatchObject({ savedLegs: 2 });
  });

  it("forgets a match the server no longer has", async () => {
    open().record(match(0));
    serverCopy = { kind: "gone" };

    expect(await open().restore()).toBeUndefined();
    expect(items.size).toBe(0);
  });

  it("doesn't show a completed match again, but waits for its final save", async () => {
    open().finishLeg(completed(1));
    await answer("failed");

    let settled = false;
    const restoring = open().restore().finally(() => (settled = true));
    await settle();
    expect(settled).toBe(false);
    await answer("saved");

    expect(await restoring).toBeUndefined();
    expect(items.size).toBe(0);
    expect(server.fetch).not.toHaveBeenCalled();
  });
});

describe("leaving a match", () => {
  it("forgets one that isn't finished", () => {
    const sync = open();
    sync.record(match(0));

    sync.abandon();

    expect(items.size).toBe(0);
  });

  it("keeps a completed one until it's saved, unless it's to be forgotten anyway", () => {
    const sync = open();
    sync.abandon();
    sync.finishLeg(completed(1));

    sync.abandon();
    expect(stored()?.match.matchStatus).toBe("COMPLETED");

    sync.forget();
    expect(items.size).toBe(0);
  });
});
