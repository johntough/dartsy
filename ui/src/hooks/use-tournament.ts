"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { hasStatus } from "@/lib/api-request";
import type { Result, Tournament } from "@/lib/tournament";
import {
  chooseMarker,
  deleteTournament,
  editTournament,
  fetchPublicTournament,
  fetchTournament,
  makeDraw,
  moveMatch,
  recordBull,
  recordResult,
  register,
  removePlayer,
  renamePlayer,
  setBoardCount,
  setVisibility,
  type TournamentEdit,
  unpairBoard,
  withdraw,
} from "@/lib/tournament-requests";
import type { Destination } from "@/lib/tournament-boards";

/**
 * How often a tournament on screen is loaded again, so viewers see the draw and results as they're made (D16). A minute: a
 * result reaches an idle screen within a minute, at half the reads of every 30 seconds. A screen that's picked up or
 * switched back to loads at once, and the creator's own changes show straight away.
 */
export const REFRESH_MS = 60_000;
/**
 * While matches are being scored on boards: viewers see one start, each leg and its result within 30 seconds
 * (tournament-board-scoring, D13).
 */
export const SCORED_REFRESH_MS = 30_000;

export type ChangeOutcome = "saved" | "reloaded" | "failed";

export type TournamentState =
  | { kind: "loading" }
  | { kind: "notFound" }
  | { kind: "error" }
  | { kind: "ready"; tournament: Tournament };

/**
 * A tournament, kept up to date (spec: tournaments, D12, D16): loaded again every minute while the page is visible
 * (every 30 seconds while its matches are scored on boards) and whenever it becomes visible again, so a phone left on the draw catches up when it's picked up. The creator's
 * changes return the tournament as changed. A change made from an out-of-date copy (409: another device got there
 * first) loads the tournament again and says so, rather than overwriting the other change. `isPublic`: as someone who isn't
 * signed in sees it, and can't change it.
 */
export function useTournament(tournamentId: string, isPublic = false) {
  const { toast } = useToast();
  const [state, setState] = useState<TournamentState>({ kind: "loading" });
  const [isSaving, setIsSaving] = useState(false);
  // A refresh that started before a change finished mustn't put the older copy back.
  const latestVersion = useRef(0);
  // Nor one that started before the player registered or withdrew, which don't change the version.
  const ownChanges = useRef(0);

  const show = useCallback((tournament: Tournament) => {
    if (tournament.version < latestVersion.current) return;
    latestVersion.current = tournament.version;
    setState({ kind: "ready", tournament });
  }, []);

  const load = useCallback(async () => {
    const before = ownChanges.current;
    try {
      const loaded = await (isPublic ? fetchPublicTournament : fetchTournament)(tournamentId);
      if (before === ownChanges.current) show(loaded);
    } catch (error) {
      console.error("Couldn't load the tournament", error);
      // Once it's shown, a failed refresh leaves it showing: the next one will catch up.
      setState((current) =>
        hasStatus(error, 404) ? { kind: "notFound" } : current.kind === "ready" ? current : { kind: "error" },
      );
    }
  }, [tournamentId, isPublic, show]);

  useEffect(() => {
    void load();
  }, [load]);

  const isBeingScored =
    state.kind === "ready" && state.tournament.scoring !== null && state.tournament.status === "inProgress";
  const refreshMs = isBeingScored ? SCORED_REFRESH_MS : REFRESH_MS;

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") void load();
    };
    const timer = setInterval(refresh, refreshMs);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [load, refreshMs]);

  const retry = () => {
    setState({ kind: "loading" });
    void load();
  };

  /**
   * Runs a change: "saved", "reloaded" when another change got there first (what was being changed may have changed,
   * so it's shown again rather than left open), or "failed", to try again. It's made from the version showing.
   */
  const change = async (what: string, send: (version: number) => Promise<Tournament>): Promise<ChangeOutcome> => {
    if (state.kind !== "ready") return "failed";
    setIsSaving(true);
    try {
      show(await send(state.tournament.version));
      return "saved";
    } catch (error) {
      console.error(`Couldn't ${what}`, error);
      if (hasStatus(error, 409)) {
        toast({ title: "This Tournament Was Updated Elsewhere", description: "It's been reloaded: check it and try again." });
        await load();
        return "reloaded";
      }
      toast({ title: `Couldn't ${what}`, description: "Please try again.", variant: "destructive" });
      return "failed";
    } finally {
      setIsSaving(false);
    }
  };

  /**
   * The player's own registration (spec: tournament-registration, D33): made from no version, so there's no out-of-date
   * copy. "refused": a 409, which is for the name. Anything else may be because it has filled up, closed or been drawn, so
   * it's loaded again.
   */
  const changeOwn = async (what: string, send: () => Promise<Tournament>): Promise<"saved" | "refused" | "failed"> => {
    setIsSaving(true);
    try {
      const changed = await send();
      ownChanges.current++;
      show(changed);
      return "saved";
    } catch (error) {
      console.error(`Couldn't ${what}`, error);
      await load();
      if (hasStatus(error, 409)) return "refused";
      toast({ title: `Couldn't ${what}`, description: "Check the tournament and try again.", variant: "destructive" });
      return "failed";
    } finally {
      setIsSaving(false);
    }
  };

  return {
    state,
    isSaving,
    register: (name: string) => changeOwn("Register You", () => register(tournamentId, name)),
    withdraw: () => changeOwn("Withdraw", () => withdraw(tournamentId)),
    retry,
    /** Loads it again now. */
    refresh: load,
    saveResult: (matchIndex: number, result: Result | null) =>
      change(result === null ? "Clear the Result" : "Save the Result", (version) =>
        recordResult(tournamentId, matchIndex, result, version),
      ),
    makeDraw: () => change("Make the Draw", (version) => makeDraw(tournamentId, version)),
    /**
     * From the copy the edit was started from, not the one showing now: an edit sends all it can change, so one made
     * elsewhere since would be lost.
     */
    edit: (from: Tournament, edit: TournamentEdit) =>
      change("Save the Tournament", () => editTournament(tournamentId, edit, from.version)),
    rename: (line: number, name: string) =>
      change("Rename the Player", (version) => renamePlayer(tournamentId, line, name, version)),
    setBoardCount: (boardCount: number) =>
      change("Change the Boards", (version) => setBoardCount(tournamentId, boardCount, version)),
    moveMatch: (matchIndex: number, to: Destination) =>
      change("Move the Match", (version) => moveMatch(tournamentId, matchIndex, to, version)),
    setVisibility: (isPublicNow: boolean) =>
      change("Change Who Can View", (version) => setVisibility(tournamentId, isPublicNow, version)),
    recordBull: (group: number, seats: number[]) =>
      change("Save Nearest the Bull", (version) => recordBull(tournamentId, group, seats, version)),
    chooseMarker: (matchIndex: number, marker: number | "volunteer") =>
      change("Change the Marker", (version) => chooseMarker(tournamentId, matchIndex, marker, version)),
    removePlayer: (seat: number) => change("Remove the Player", (version) => removePlayer(tournamentId, seat, version)),
    /** Not a change to the tournament itself, so there's no version to be out of date. */
    unpair: async (board: number): Promise<void> => {
      setIsSaving(true);
      try {
        await unpairBoard(tournamentId, board);
        await load();
      } catch (error) {
        console.error("Couldn't unpair the board", error);
        toast({ title: "Couldn't Unpair the Board", description: "Please try again.", variant: "destructive" });
      } finally {
        setIsSaving(false);
      }
    },
    remove: async (): Promise<boolean> => {
      setIsSaving(true);
      try {
        await deleteTournament(tournamentId);
        return true;
      } catch (error) {
        console.error("Couldn't delete the tournament", error);
        toast({ title: "Couldn't Delete the Tournament", description: "Please try again.", variant: "destructive" });
        return false;
      } finally {
        setIsSaving(false);
      }
    },
  };
}
