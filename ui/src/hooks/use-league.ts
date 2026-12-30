"use client";

import { useCallback } from "react";
import { useChange } from "@/hooks/use-change";
import { useReloadable } from "@/hooks/use-reloadable";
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

export type { ChangeOutcome, RunChange } from "@/hooks/use-change";

/** Running a league's changes (spec: leagues, D36). */
export const useLeagueChange = (reload: () => Promise<unknown>) => useChange("League", reload);
