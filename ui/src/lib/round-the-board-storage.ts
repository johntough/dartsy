import { z } from "@/lib/zod";
import { DOUBLES, MAX_DARTS_PER_DOUBLE, type RoundTheBoardGame } from "@/lib/round-the-board";

/*
 * The Round the Board game in the browser (spec: round-the-board, D2): written after every dart, so a refresh or a
 * closed tab loses nothing, and removed only once the finished game has been saved. A finished game whose save
 * failed is still here on the next visit, and is sent again.
 */

export const ROUND_THE_BOARD_STORAGE_KEY = "dartsy.roundTheBoard";

const STORAGE_VERSION = 1;

export interface StoredRoundTheBoard {
  version: typeof STORAGE_VERSION;
  /** The signed-in user's idpSubject: a game is only ever restored for that user. */
  ownerSubject: string;
  game: RoundTheBoardGame;
}

const darts = z.number().int();

const StoredRoundTheBoardSchema = z.object({
  version: z.literal(STORAGE_VERSION),
  ownerSubject: z.string().min(1),
  game: z.object({
    gameId: z.string().min(1),
    completed: z.array(darts.min(1).max(MAX_DARTS_PER_DOUBLE)).max(DOUBLES),
    current: darts.min(0).max(MAX_DARTS_PER_DOUBLE - 1),
  }),
});

export function storedRoundTheBoard(game: RoundTheBoardGame, ownerSubject: string): StoredRoundTheBoard {
  return { version: STORAGE_VERSION, ownerSubject, game };
}

/**
 * The stored game, if it's one this user may continue. Undefined for nothing stored, unreadable JSON, another version
 * or another user.
 */
export function readStoredRoundTheBoard(raw: string | null, ownerSubject: string): StoredRoundTheBoard | undefined {
  // No signed-in user ("") matches no entry, whose owner can't be empty.
  const result = StoredRoundTheBoardSchema.safeParse(parseJson(raw));
  if (!result.success || result.data.ownerSubject !== ownerSubject) return undefined;
  return result.data as StoredRoundTheBoard;
}

/** The game in localStorage. Storage can throw (some private browsing modes, a full quota): then only resuming is lost. */
export interface RoundTheBoardStore {
  load(ownerSubject: string): RoundTheBoardGame | undefined;
  write(game: RoundTheBoardGame, ownerSubject: string): void;
  remove(): void;
}

export function createRoundTheBoardStore(storage: () => Storage = () => localStorage): RoundTheBoardStore {
  return {
    load(ownerSubject) {
      try {
        return readStoredRoundTheBoard(storage().getItem(ROUND_THE_BOARD_STORAGE_KEY), ownerSubject)?.game;
      } catch (error) {
        console.error("Could not read the stored Round the Board game", error);
        return undefined;
      }
    },
    write(game, ownerSubject) {
      try {
        storage().setItem(ROUND_THE_BOARD_STORAGE_KEY, JSON.stringify(storedRoundTheBoard(game, ownerSubject)));
      } catch (error) {
        console.error("Could not store the Round the Board game", error);
      }
    },
    remove() {
      try {
        storage().removeItem(ROUND_THE_BOARD_STORAGE_KEY);
      } catch (error) {
        console.error("Could not remove the stored Round the Board game", error);
      }
    },
  };
}

/** The value `raw` holds as JSON, or undefined if it isn't JSON. */
function parseJson(raw: string | null): unknown {
  try {
    return JSON.parse(raw ?? "");
  }
  // Stryker disable next-line BlockStatement: an empty catch returns undefined too.
  catch {
    return undefined;
  }
}
