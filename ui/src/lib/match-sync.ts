import type { MatchStore } from "@/lib/match-store";
import { type ServerCopy, afterSave, isSaveOwed, planRestore, storedMatchEntry } from "@/lib/match-storage";
import type { MatchData } from "@/lib/types";

/*
 * Keeps a match being scored in step with the browser's storage and the server (specs:
 * browser-match-state-and-leg-end-saves, and tournament-board-scoring, D19). The scorer (use-scorer.ts) says what
 * happened; this decides what's stored, what the server is still owed, and what to carry on from after a refresh. It
 * knows nothing of who's signed in: whose match it is and which server has it are given to it.
 */

/**
 * The outcome of a save: "saved"; "rejected" when retrying can't help (the match is gone, isn't ours, or the server
 * already has a newer copy); "failed" when it might succeed later.
 */
export type SaveOutcome = "saved" | "rejected" | "failed";

/** Where matches are saved. Neither call throws: what went wrong is in the answer. */
export interface MatchServer {
  save(match: MatchData): Promise<SaveOutcome>;
  fetch(matchId: string): Promise<ServerCopy>;
}

export interface MatchSync {
  /** Whose matches these are, from now on; "" for nobody's. A stored match is only ever restored for its owner. */
  setOwner(owner: string): void;
  /** Stores a match in progress, after every change to it. The server isn't told until a leg is finished. */
  record(match: MatchData): void;
  /** Stores a match whose leg (or last leg) has just been won, and starts saving it to the server. */
  finishLeg(match: MatchData): void;
  /**
   * Sends the stored match to the server if a finished leg hasn't been saved yet (or, for a completed match, until
   * the final save is accepted). It reads the match from storage, so it also covers a completed match that's no
   * longer on screen. Returns whether a save is still owed afterwards.
   */
  saveOwed(): Promise<boolean>;
  /** The stored match to carry on with, if there is one: the browser's copy or the server's, whichever is further on. */
  restore(): Promise<MatchData | undefined>;
  /**
   * Forgets a match left before it was finished, or a refresh would restore it; the server's copy just expires. A
   * completed one stays stored until its final save is accepted, so its stats aren't lost.
   */
  abandon(): void;
  /** Forgets whatever is stored. */
  forget(): void;
}

export function createMatchSync(store: MatchStore, server: MatchServer): MatchSync {
  let owner = "";
  let isSaving = false;

  const write = (match: MatchData) => {
    const existing = store.load(owner);
    const savedLegs = existing?.match.matchId === match.matchId ? existing.savedLegs : 0;
    store.write(storedMatchEntry(match, owner, savedLegs));
  };

  const saveOwed = async (): Promise<boolean> => {
    // Loops while more is owed after a save: legs finished while it was in flight.
    for (;;) {
      const savingFor = owner;
      const entry = store.load(savingFor);
      if (entry === undefined || !isSaveOwed(entry)) return false;
      // One save at a time; the one in flight saves again afterwards if more is owed by then.
      if (isSaving) return true;

      isSaving = true;
      let outcome: SaveOutcome;
      try {
        outcome = await server.save(entry.match);
      } finally {
        isSaving = false;
      }
      if (outcome === "failed") return true;

      // Saved, or rejected for good (retrying can't help): either way this many legs are no longer owed. The stored
      // match may have moved on during the save, so update what's there now.
      const updated = afterSave(store.load(savingFor), entry.match);
      if (updated === "remove") {
        store.remove();
      } else if (updated !== undefined) {
        store.write(updated);
      }
      if (outcome === "rejected") {
        console.warn(`The server rejected match ${entry.match.matchId}; it won't be saved again`);
        return false;
      }
    }
  };

  return {
    setOwner(next) {
      owner = next;
    },
    record(match) {
      // A completed match is stored once, by finishLeg, and removed once its final save is accepted. That save can
      // finish before this is called: storing it here would bring it back, owing a save it has already had.
      if (owner === "" || match.matchStatus === "COMPLETED") return;
      write(match);
    },
    finishLeg(match) {
      write(match);
      void saveOwed();
    },
    saveOwed,
    async restore() {
      const entry = store.load(owner);
      if (entry === undefined) return undefined;

      // A completed match is never shown again; it's only kept until its final save is accepted.
      if (entry.match.matchStatus === "COMPLETED") {
        await saveOwed();
        return undefined;
      }

      const plan = planRestore(entry, await server.fetch(entry.match.matchId));
      if (plan.kind === "discard") {
        // Expired (no leg finished for 24 hours), not this owner's, or finished elsewhere.
        store.remove();
        return undefined;
      }
      if (plan.store) store.write(plan.store);
      return plan.match;
    },
    abandon() {
      if (store.load(owner)?.match.matchStatus === "IN_PROGRESS") store.remove();
    },
    forget() {
      store.remove();
    },
  };
}
