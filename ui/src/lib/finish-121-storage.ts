import { z } from "@/lib/zod";
import { MAX_ATTEMPTS, RESULTS, isPossible, type Finish121Game } from "@/lib/finish-121";
import { createPracticeStore, type PracticeStore } from "@/lib/practice-storage";

/* The 121 Finish game in the browser (spec: 121-finish, D6). How it's kept is in practice-storage.ts. */

export const FINISH_121_STORAGE_KEY = "dartsy.finish121";

const Finish121GameSchema = z
  .object({
    gameId: z.string().min(1),
    // The server would refuse an impossible game, every time it was sent.
    attempts: z.array(z.number().refine((result) => RESULTS.includes(result))).max(MAX_ATTEMPTS).refine(isPossible),
    finished: z.boolean(),
  })
  // And one with no attempts.
  .refine((game) => !game.finished || game.attempts.length > 0);

export function createFinish121Store(storage?: () => Storage): PracticeStore<Finish121Game> {
  return createPracticeStore({ key: FINISH_121_STORAGE_KEY, name: "121 Finish", schema: Finish121GameSchema }, storage);
}
