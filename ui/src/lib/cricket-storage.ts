import { z } from "@/lib/zod";
import { type CricketGame, isPossible } from "@/lib/cricket";
import { createPracticeStore, type PracticeStore } from "@/lib/practice-storage";

/* The Cricket game in the browser (spec: cricket, D3). How it's kept is in practice-storage.ts. */

export const CRICKET_STORAGE_KEY = "dartsy.cricket";

const CricketGameSchema = z
  .object({
    gameId: z.string().min(1),
    botLevel: z.number(),
    firstThrower: z.enum(["player", "bot"]),
    visits: z.array(z.array(z.string())),
  })
  // The server would refuse an impossible game, every time it was sent.
  .refine(isPossible);

export function createCricketStore(storage?: () => Storage): PracticeStore<CricketGame> {
  return createPracticeStore({ key: CRICKET_STORAGE_KEY, name: "Cricket", schema: CricketGameSchema }, storage);
}
