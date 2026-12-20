import { z } from "@/lib/zod";

/*
 * A practice game in the browser (specs: round-the-board, D2; bobs-27, D6): written after every entry, so a refresh or
 * a closed tab loses nothing, and removed only once the finished game has been saved. A finished game whose save failed
 * is still here on the next visit, and is sent again. Each game has its own key, so one of each can be in progress.
 */

const STORAGE_VERSION = 1;

/** Which game a store keeps. */
export interface PracticeGameFormat<Game> {
  /** Its localStorage key. */
  key: string;
  /** The game's name in logged errors, e.g. "Round the Board". */
  name: string;
  /** What a stored game must be to be restored. */
  schema: z.ZodType<Game>;
}

export interface StoredPracticeGame<Game> {
  version: typeof STORAGE_VERSION;
  /** The signed-in user's idpSubject: a game is only ever restored for that user. */
  ownerSubject: string;
  game: Game;
}

export function storedPracticeGame<Game>(game: Game, ownerSubject: string): StoredPracticeGame<Game> {
  return { version: STORAGE_VERSION, ownerSubject, game };
}

/**
 * The stored game, if it's one this user may continue. Undefined for nothing stored, unreadable JSON, another version
 * or another user.
 */
export function readStoredPracticeGame<Game>(
  schema: z.ZodType<Game>,
  raw: string | null,
  ownerSubject: string,
): StoredPracticeGame<Game> | undefined {
  // No signed-in user ("") matches no entry, whose owner can't be empty.
  const result = z
    .object({ version: z.literal(STORAGE_VERSION), ownerSubject: z.string().min(1), game: schema })
    .safeParse(parseJson(raw));
  if (!result.success || result.data.ownerSubject !== ownerSubject) return undefined;
  return result.data;
}

/** The game in localStorage. Storage can throw (some private browsing modes, a full quota): then only resuming is lost. */
export interface PracticeStore<Game> {
  load(ownerSubject: string): Game | undefined;
  write(game: Game, ownerSubject: string): void;
  remove(): void;
}

export function createPracticeStore<Game>(
  { key, name, schema }: PracticeGameFormat<Game>,
  storage: () => Storage = () => localStorage,
): PracticeStore<Game> {
  return {
    load(ownerSubject) {
      try {
        return readStoredPracticeGame(schema, storage().getItem(key), ownerSubject)?.game;
      } catch (error) {
        console.error(`Could not read the stored ${name} game`, error);
        return undefined;
      }
    },
    write(game, ownerSubject) {
      try {
        storage().setItem(key, JSON.stringify(storedPracticeGame(game, ownerSubject)));
      } catch (error) {
        console.error(`Could not store the ${name} game`, error);
      }
    },
    remove() {
      try {
        storage().removeItem(key);
      } catch (error) {
        console.error(`Could not remove the stored ${name} game`, error);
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
