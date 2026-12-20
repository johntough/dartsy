import { z } from "@/lib/zod";
import {
  createPracticeStore,
  readStoredPracticeGame,
  storedPracticeGame,
  type PracticeStore,
  type StoredPracticeGame,
} from "@/lib/practice-storage";
import { DOUBLES, MAX_DARTS_PER_DOUBLE, type RoundTheBoardGame } from "@/lib/round-the-board";

/* The Round the Board game in the browser (spec: round-the-board, D2). How it's kept is in practice-storage.ts. */

export const ROUND_THE_BOARD_STORAGE_KEY = "dartsy.roundTheBoard";

const darts = z.number().int();

const RoundTheBoardGameSchema = z.object({
  gameId: z.string().min(1),
  completed: z.array(darts.min(1).max(MAX_DARTS_PER_DOUBLE)).max(DOUBLES),
  current: darts.min(0).max(MAX_DARTS_PER_DOUBLE - 1),
});

export function storedRoundTheBoard(game: RoundTheBoardGame, ownerSubject: string): StoredPracticeGame<RoundTheBoardGame> {
  return storedPracticeGame(game, ownerSubject);
}

/** The stored game, if it's one this user may continue. */
export function readStoredRoundTheBoard(
  raw: string | null,
  ownerSubject: string,
): StoredPracticeGame<RoundTheBoardGame> | undefined {
  return readStoredPracticeGame(RoundTheBoardGameSchema, raw, ownerSubject);
}

export function createRoundTheBoardStore(storage?: () => Storage): PracticeStore<RoundTheBoardGame> {
  return createPracticeStore(
    { key: ROUND_THE_BOARD_STORAGE_KEY, name: "Round the Board", schema: RoundTheBoardGameSchema },
    storage,
  );
}
