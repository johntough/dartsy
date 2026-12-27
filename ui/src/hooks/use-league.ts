"use client";

import { useCallback, useState } from "react";
import { useReloadable } from "@/hooks/use-reloadable";
import { useToast } from "@/hooks/use-toast";
import { hasStatus } from "@/lib/api-request";
import { fetchLeague, fetchPlayedDivision, fetchPublicDivision, fetchPublicLeague } from "@/lib/league-requests";

/** A league, by ID or address, loaded when it's shown: as anyone sees it if `isPublic`, without signing in (D38). */
export function useLeague(idOrAddress: string, isPublic = false) {
  const load = useCallback(() => (isPublic ? fetchPublicLeague(idOrAddress) : fetchLeague(idOrAddress)), [idOrAddress, isPublic]);
  return useReloadable(load);
}

/** One of a league's divisions with its results, or nothing yet while `seasonId` is undefined. */
export function useDivision(leagueId: string, seasonId: string | undefined, division: number, isPublic: boolean) {
  const load = useCallback(
    () => (isPublic ? fetchPublicDivision : fetchPlayedDivision)(leagueId, seasonId!, division),
    [leagueId, seasonId, division, isPublic],
  );
  return useReloadable(seasonId === undefined ? null : load);
}

export type ChangeOutcome = "saved" | "reloaded" | "failed";

/** Makes a change: `what` completes "Couldn't …" if it fails. */
export type RunChange = (what: string, action: () => Promise<void>) => Promise<ChangeOutcome>;

/**
 * Running a league's changes (spec: leagues, D36): "saved"; "reloaded" when someone else's change got there first, so what
 * was being changed may be different now; or "failed", to try again.
 */
export function useLeagueChange(reload: () => Promise<unknown>): { isSaving: boolean; run: RunChange } {
  const { toast } = useToast();
  const [isSaving, setIsSaving] = useState(false);
  const run: RunChange = async (what, action) => {
    setIsSaving(true);
    try {
      await action();
      return "saved";
    } catch (error) {
      console.error(`Couldn't ${what}`, error);
      if (hasStatus(error, 409)) {
        await reload();
        toast({ title: "This League Was Updated Elsewhere", description: "It's been reloaded: check it and try again." });
        return "reloaded";
      }
      toast({ title: `Couldn't ${what}`, description: "Please try again.", variant: "destructive" });
      return "failed";
    } finally {
      setIsSaving(false);
    }
  };
  return { isSaving, run };
}
