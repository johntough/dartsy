"use client";

import { useCallback } from "react";
import { usePracticeGame, type PracticeRules } from "@/hooks/use-practice-game";
import { enterRound, isFinished, newGame, undo, type Bobs27Game } from "@/lib/bobs-27";
import { submitBobs27 } from "@/lib/bobs-27-requests";
import { createBobs27Store } from "@/lib/bobs-27-storage";

const RULES: PracticeRules<Bobs27Game> = { name: "Bob's 27", newGame, isFinished, submit: submitBobs27 };

/**
 * A Bob's 27 game (spec: bobs-27): a practice game, kept and saved as use-practice-game.ts says, entered a round at a
 * time. It's finished, and sent, with a bust or after the bullseye.
 */
export function useBobs27(ownerSubject: string) {
  const { apply, ...practice } = usePracticeGame(RULES, ownerSubject, createBobs27Store);
  return {
    ...practice,
    enterRound: useCallback((hits: number) => apply((game) => enterRound(game, hits)), [apply]),
    undo: useCallback(() => apply(undo), [apply]),
  };
}
