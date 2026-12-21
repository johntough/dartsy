"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePracticeGame, type PracticeRules } from "@/hooks/use-practice-game";
import { botVisitFor } from "@/lib/bot/bot";
import {
  addBotVisit,
  canThrow,
  enterDart,
  isFinished,
  newGame,
  toThrow,
  undo,
  type CricketGame,
  type Thrower,
} from "@/lib/cricket";
import { submitCricket } from "@/lib/cricket-requests";
import { createCricketStore } from "@/lib/cricket-storage";

/** The set-up's choices (D2). */
export interface CricketSettings {
  botLevel: number;
  firstThrower: Thrower;
}

/** Level 3, Club player, and the player first, until they choose otherwise (D2, D6). */
export const DEFAULT_SETTINGS: CricketSettings = { botLevel: 3, firstThrower: "player" };

/**
 * A Cricket game against the bot (spec: cricket): a practice game, kept and saved as use-practice-game.ts says, entered a
 * dart at a time. The set-up's choices are kept for Play Again. The bot's turns are taken by useBotTurn, while the game
 * is on screen.
 */
export function useCricket(ownerSubject: string) {
  const settingsRef = useRef<CricketSettings>(DEFAULT_SETTINGS);
  const [settings, setSettings] = useState<CricketSettings>(DEFAULT_SETTINGS);
  // Made once: usePracticeGame's callbacks depend on it. A new game takes the latest settings from the ref.
  const [rules] = useState<PracticeRules<CricketGame>>(() => ({
    name: "Cricket",
    newGame: (gameId) => newGame(gameId, settingsRef.current.botLevel, settingsRef.current.firstThrower),
    isFinished,
    submit: submitCricket,
  }));
  const { apply, playAgain, ...practice } = usePracticeGame(rules, ownerSubject, createCricketStore);
  return {
    ...practice,
    settings,
    playAgain,
    /** Starts a new game with these choices, which Play Again then keeps. */
    start: useCallback(
      (chosen: CricketSettings) => {
        settingsRef.current = chosen;
        setSettings(chosen);
        playAgain();
      },
      [playAgain],
    ),
    enterDart: useCallback((dart: string) => apply((game) => enterDart(game, dart)), [apply]),
    addBotVisit: useCallback((darts: readonly string[]) => apply((game) => addBotVisit(game, darts)), [apply]),
    undo: useCallback(() => apply(undo), [apply]),
  };
}

/** After the player's visit, before the bot throws: Undo in this time takes back the dart before the bot reacts (D9). */
export const BOT_WAIT_MS = 1000;
/** Between the bot's darts appearing on the board (D8). */
export const BOT_DART_MS = 500;
/** How long the bot's winning visit stays on the board before the result. */
export const BOT_WIN_PAUSE_MS = 1500;

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

/**
 * The bot's turn, while its game is on screen (D8, D9): a wait, then its visit (seeded, D7), shown dart by dart, and then
 * added to the game. Anything that changes the game first, such as Undo, calls it off; it starts again from the game as
 * it is then. With reduced motion its darts all appear at once.
 *
 * Returns whether it's the bot's turn (the board can't be tapped), whether it's throwing (after the wait), and the darts
 * of its visit shown so far (null when it isn't throwing).
 */
export function useBotTurn(game: CricketGame, addVisit: (darts: readonly string[]) => void) {
  const isBotsTurn = !isFinished(game) && canThrow(game) && toThrow(game) === "bot";
  // Which point of which game the shown darts belong to, so darts from a turn that was called off are never shown.
  const turn = `${game.gameId}#${game.visits.length}`;
  const [shown, setShown] = useState<{ turn: string; darts: readonly string[] } | null>(null);

  useEffect(() => {
    if (!isBotsTurn) return;
    const visit = botVisitFor(game);
    const wins = isFinished(addBotVisit(game, visit));
    const reduced = prefersReducedMotion();
    const timers: ReturnType<typeof setTimeout>[] = [];
    const at = (ms: number, then: () => void) => timers.push(setTimeout(then, ms));
    // Every dart but the last is shown before the visit is added; the last is shown as it's added, unless it wins, when
    // the whole visit is shown for a moment first.
    const shownBefore = wins ? visit.length : visit.length - 1;
    for (let count = 0; count <= shownBefore; count++) {
      at(reduced ? BOT_WAIT_MS : BOT_WAIT_MS + count * BOT_DART_MS, () =>
        setShown({ turn, darts: visit.slice(0, reduced ? shownBefore : count) }),
      );
    }
    const lastShown = BOT_WAIT_MS + (reduced ? 0 : shownBefore * BOT_DART_MS);
    at(lastShown + (wins ? BOT_WIN_PAUSE_MS : BOT_DART_MS), () => addVisit(visit));
    return () => timers.forEach(clearTimeout);
  }, [game, addVisit, isBotsTurn, turn]);

  const isThrowing = isBotsTurn && shown?.turn === turn;
  return { isBotsTurn, isThrowing, botDarts: isThrowing ? shown!.darts : null };
}
