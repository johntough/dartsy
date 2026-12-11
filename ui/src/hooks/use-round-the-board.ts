"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  hit,
  isFinished,
  miss,
  newGame,
  undo,
  type RoundTheBoardGame,
} from "@/lib/round-the-board";
import { submitRoundTheBoard } from "@/lib/round-the-board-requests";
import { createRoundTheBoardStore, type RoundTheBoardStore } from "@/lib/round-the-board-storage";

/** Where the finished game's save has got to. "idle" until the game is finished. */
export type SaveState = "idle" | "saving" | "saved" | "failed";

/** The outcome of the latest save of the game: "pending" until there is one (a finished game is then being saved). */
type Outcome = "pending" | "saved" | "failed";

/**
 * A Round the Board game (spec: round-the-board): the game itself, kept in local storage after every dart so it can be
 * resumed, and sent to match-engine as soon as double 20 is hit. A finished game is kept until it's saved: one whose
 * save failed is sent again from the result screen, or when the player next signs in.
 *
 * `ownerSubject` is the signed-in player's idpSubject, or "" when signed out.
 */
export function useRoundTheBoard(
  ownerSubject: string,
  newGameId: () => string = () => crypto.randomUUID(),
  makeStore: () => RoundTheBoardStore = createRoundTheBoardStore,
) {
  const [store] = useState(makeStore);
  const [game, setGame] = useState<RoundTheBoardGame | null>(null);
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

  const isGameFinished = game !== null && isFinished(game);
  const saveState: SaveState = !isGameFinished ? "idle" : outcome === "pending" ? "saving" : outcome;

  // A finished game is saved straight away: as double 20 is hit, when one is found stored still unsaved, and on Retry.
  // One save at a time, as effects can run twice in development.
  const savingRef = useRef<string | null>(null);
  useEffect(() => {
    if (game === null || !isFinished(game) || outcome !== "pending" || savingRef.current === game.gameId) return;
    savingRef.current = game.gameId;
    submitRoundTheBoard(game)
      .then(
        () => {
          store.remove();
          setOutcome("saved");
        },
        (error: unknown) => {
          console.error(`Error saving Round the Board game ${game.gameId}`, error);
          setOutcome("failed");
        },
      )
      .finally(() => {
        savingRef.current = null;
      });
  }, [game, outcome, store]);

  /** Applies a dart (or its undo) and stores the result. */
  const apply = useCallback(
    (change: (current: RoundTheBoardGame) => RoundTheBoardGame) => {
      if (game === null) return;
      const next = change(game);
      if (next === game) return;
      setGame(next);
      store.write(next, ownerSubject);
    },
    [game, ownerSubject, store],
  );

  /** A stored game that's not finished, or finished but not saved yet: Round the Board continues it. */
  const canResume = game !== null && outcome !== "saved";

  /** Starts a new game. */
  const startNew = useCallback(() => {
    const started = newGame(newGameId());
    setGame(started);
    setOutcome("pending");
    store.write(started, ownerSubject);
    setIsActive(true);
  }, [newGameId, ownerSubject, store]);

  /** Opens Round the Board: the stored game if there is one to continue, otherwise a new one. */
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
    miss: useCallback(() => apply(miss), [apply]),
    hit: useCallback(() => apply(hit), [apply]),
    undo: useCallback(() => apply(undo), [apply]),
  };
}
