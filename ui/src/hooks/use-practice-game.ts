"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PracticeStore } from "@/lib/practice-storage";

/** What the hook needs to know of a practice game. Made once, outside any component: the hook's callbacks depend on it. */
export interface PracticeRules<Game extends { gameId: string }> {
  /** The game's name in logged errors, e.g. "Round the Board". */
  name: string;
  newGame(gameId: string): Game;
  isFinished(game: Game): boolean;
  /** Sends a finished game to match-engine. Throws if it wasn't accepted. */
  submit(game: Game): Promise<void>;
}

/** Where the finished game's save has got to. "idle" until the game is finished. */
export type SaveState = "idle" | "saving" | "saved" | "failed";

/** The outcome of the latest save of the game: "pending" until there is one (a finished game is then being saved). */
type Outcome = "pending" | "saved" | "failed";

/**
 * A practice game, whichever it is (specs: round-the-board, bobs-27): the game itself, kept in local storage after every
 * entry so it can be resumed, and sent to match-engine as soon as it's finished. A finished game is kept until it's
 * saved: one whose save failed is sent again from the result screen, or when the player next signs in. Each game's own
 * hook (use-round-the-board.ts) adds its moves, made with `apply`.
 *
 * `ownerSubject` is the signed-in player's idpSubject, or "" when signed out.
 */
export function usePracticeGame<Game extends { gameId: string }>(
  rules: PracticeRules<Game>,
  ownerSubject: string,
  makeStore: () => PracticeStore<Game>,
  newGameId: () => string = () => crypto.randomUUID(),
) {
  const [store] = useState(makeStore);
  const [game, setGame] = useState<Game | null>(null);
  const [isActive, setIsActive] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>("pending");

  // A new player (or none): their stored game, if any, replaces whatever was here. Done while rendering rather than in
  // an effect, so the old player's game is never shown for the new one.
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  if (loadedFor !== ownerSubject) {
    setLoadedFor(ownerSubject);
    setGame(ownerSubject === "" ? null : (store.load(ownerSubject) ?? null));
    setIsActive(false);
    setOutcome("pending");
  }

  const isGameFinished = game !== null && rules.isFinished(game);
  const saveState: SaveState = !isGameFinished ? "idle" : outcome === "pending" ? "saving" : outcome;

  // A finished game is saved straight away: as its last entry is made, when one is found stored still unsaved, and on Retry.
  // One save at a time, as effects can run twice in development.
  const savingRef = useRef<string | null>(null);
  useEffect(() => {
    if (game === null || !rules.isFinished(game) || outcome !== "pending" || savingRef.current === game.gameId) return;
    savingRef.current = game.gameId;
    rules
      .submit(game)
      .then(
        () => {
          store.remove();
          setOutcome("saved");
        },
        (error: unknown) => {
          console.error(`Error saving ${rules.name} game ${game.gameId}`, error);
          setOutcome("failed");
        },
      )
      .finally(() => {
        savingRef.current = null;
      });
  }, [game, outcome, rules, store]);

  /** Applies an entry (or its undo) and stores the result. Does nothing with no game. */
  const apply = useCallback(
    (change: (current: Game) => Game) => {
      if (game === null) return;
      const next = change(game);
      if (next === game) return;
      setGame(next);
      store.write(next, ownerSubject);
    },
    [game, ownerSubject, store],
  );

  /** A stored game that's not finished, or finished but not saved yet: opening continues it. */
  const canResume = game !== null && outcome !== "saved";

  /** Starts a new game. */
  const startNew = useCallback(() => {
    const started = rules.newGame(newGameId());
    setGame(started);
    setOutcome("pending");
    store.write(started, ownerSubject);
    setIsActive(true);
  }, [newGameId, ownerSubject, rules, store]);

  /** Opens the game: the stored game if there is one to continue, otherwise a new one. */
  const open = useCallback(() => {
    if (canResume) {
      setIsActive(true);
    } else {
      startNew();
    }
  }, [canResume, startNew]);

  /** Back to the home screen, keeping the game: an unsaved one is still stored, to resume or save later. */
  const leave = useCallback(() => setIsActive(false), []);

  /** Abandons the game in progress: it's not saved. */
  const endGame = useCallback(() => {
    store.remove();
    setGame(null);
    setOutcome("pending");
    setIsActive(false);
  }, [store]);

  /** Sends the finished game again after a failed save. */
  const retrySave = useCallback(() => setOutcome("pending"), []);

  return {
    game,
    isActive,
    saveState,
    canResume,
    open,
    playAgain: startNew,
    leave,
    endGame,
    retrySave,
    apply,
  };
}
