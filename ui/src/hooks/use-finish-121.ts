"use client";

import { useCallback } from "react";
import { usePracticeGame, type PracticeRules } from "@/hooks/use-practice-game";
import { enterAttempt, finish, isFinished, newGame, undo, type Finish121Game } from "@/lib/finish-121";
import { submitFinish121 } from "@/lib/finish-121-requests";
import { createFinish121Store } from "@/lib/finish-121-storage";

const RULES: PracticeRules<Finish121Game> = { name: "121 Finish", newGame, isFinished, submit: submitFinish121 };

/**
 * A 121 Finish game (spec: 121-finish): a practice game, kept and saved as use-practice-game.ts says, entered an attempt
 * at a time. It's finished, and sent, when 170 is checked out or when the player says so.
 */
export function useFinish121(ownerSubject: string) {
  const { apply, ...practice } = usePracticeGame(RULES, ownerSubject, createFinish121Store);
  return {
    ...practice,
    enterAttempt: useCallback((result: number) => apply((game) => enterAttempt(game, result)), [apply]),
    undo: useCallback(() => apply(undo), [apply]),
    finish: useCallback(() => apply(finish), [apply]),
  };
}
