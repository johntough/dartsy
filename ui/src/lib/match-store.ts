import { LEGACY_MATCH_ID_KEY, MATCH_STORAGE_KEY, readStoredMatch, type StoredMatch } from "@/lib/match-storage";

/** The match kept in the browser (spec: browser-match-state-and-leg-end-saves). */
export interface MatchStore {
  /** The stored entry, if it's one this user may restore. Anything else found is removed. */
  load(ownerSubject: string): StoredMatch | undefined;
  write(entry: StoredMatch): void;
  /** Removes the entry, and the old match ID key. */
  remove(): void;
}

/**
 * The match in localStorage, with a copy in memory for when storage can't be used: it can throw (some private
 * browsing modes, a full quota). The match is saved to the server from what's stored, so without the copy its legs
 * would never reach the server; with it, the game and its saves carry on, and only restoring after a refresh is lost.
 * Once a write fails, the copy is used until one succeeds: what storage still holds is out of date.
 * A tournament's board keeps its match under a `key` of its own (board-device.ts).
 */
export function createMatchStore(storage: () => Storage = () => localStorage, key = MATCH_STORAGE_KEY): MatchStore {
  let copy: StoredMatch | undefined;
  let useCopy = false;

  const fromCopy = (ownerSubject: string) => (ownerSubject !== "" && copy?.ownerSubject === ownerSubject ? copy : undefined);

  return {
    load(ownerSubject) {
      if (useCopy) return fromCopy(ownerSubject);
      try {
        const raw = storage().getItem(key);
        const entry = readStoredMatch(raw, ownerSubject);
        // Unreadable, old or another user's: never restorable, so don't keep it.
        // Stryker disable next-line ConditionalExpression: with nothing stored, removing it changes nothing (only the
        // warning would mislead).
        if (raw !== null && entry === undefined && ownerSubject !== "") {
          console.warn("Discarding a stored match that can't be restored for this user", raw);
          storage().removeItem(key);
        }
        return entry;
      } catch (error) {
        console.error("Could not read the stored match", error);
        return fromCopy(ownerSubject);
      }
    },
    write(entry) {
      copy = entry;
      try {
        storage().setItem(key, JSON.stringify(entry));
        useCopy = false;
      } catch (error) {
        console.error("Could not store the match", error);
        useCopy = true;
      }
    },
    remove() {
      copy = undefined;
      try {
        storage().removeItem(key);
        storage().removeItem(LEGACY_MATCH_ID_KEY);
        useCopy = false;
      } catch (error) {
        console.error("Could not remove the stored match", error);
        useCopy = true;
      }
    },
  };
}
