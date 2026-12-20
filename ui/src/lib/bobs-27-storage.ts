import { z } from "@/lib/zod";
import { DARTS_PER_ROUND, ROUNDS, isPossible, type Bobs27Game } from "@/lib/bobs-27";
import { createPracticeStore, type PracticeStore } from "@/lib/practice-storage";

/* The Bob's 27 game in the browser (spec: bobs-27, D6). How it's kept is in practice-storage.ts. */

export const BOBS_27_STORAGE_KEY = "dartsy.bobs27";

const Bobs27GameSchema = z.object({
  gameId: z.string().min(1),
  // The server would refuse a game that carried on after a bust, every time it was sent.
  hits: z.array(z.number().int().min(0).max(DARTS_PER_ROUND)).max(ROUNDS).refine(isPossible),
});

export function createBobs27Store(storage?: () => Storage): PracticeStore<Bobs27Game> {
  return createPracticeStore({ key: BOBS_27_STORAGE_KEY, name: "Bob's 27", schema: Bobs27GameSchema }, storage);
}
