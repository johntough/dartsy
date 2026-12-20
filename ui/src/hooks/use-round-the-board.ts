"use client";

import { useCallback } from "react";
import { usePracticeGame, type PracticeRules } from "@/hooks/use-practice-game";
import type { PracticeStore } from "@/lib/practice-storage";
import { hit, isFinished, miss, newGame, undo, type RoundTheBoardGame } from "@/lib/round-the-board";
import { submitRoundTheBoard } from "@/lib/round-the-board-requests";
import { createRoundTheBoardStore } from "@/lib/round-the-board-storage";

const RULES: PracticeRules<RoundTheBoardGame> = {
  name: "Round the Board",
  newGame,
  isFinished,
  submit: submitRoundTheBoard,
};

/**
 * A Round the Board game (spec: round-the-board): a practice game, kept and saved as use-practice-game.ts says, whose
 * entries are a miss or a hit for each dart. It's finished, and sent, as soon as double 20 is hit.
 */
export function useRoundTheBoard(
  ownerSubject: string,
  newGameId?: () => string,
  makeStore: () => PracticeStore<RoundTheBoardGame> = createRoundTheBoardStore,
) {
  const { apply, ...practice } = usePracticeGame(RULES, ownerSubject, makeStore, newGameId);
  return {
    ...practice,
    miss: useCallback(() => apply(miss), [apply]),
    hit: useCallback(() => apply(hit), [apply]),
    undo: useCallback(() => apply(undo), [apply]),
  };
}
