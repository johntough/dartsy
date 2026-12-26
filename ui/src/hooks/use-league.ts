"use client";

import { useCallback, useEffect, useState } from "react";
import { hasStatus } from "@/lib/api-request";
import type { League } from "@/lib/league";
import { fetchLeague } from "@/lib/league-requests";

export type LeagueState = { kind: "loading" } | { kind: "notFound" } | { kind: "error" } | { kind: "ready"; league: League };

/** A league, loaded when it's shown. `reload` reads it again, leaving the one showing if that fails. */
export function useLeague(leagueId: string): { state: LeagueState; retry: () => void; reload: () => Promise<void> } {
  const [state, setState] = useState<LeagueState>({ kind: "loading" });

  const reload = useCallback(async () => {
    try {
      const league = await fetchLeague(leagueId);
      setState({ kind: "ready", league });
    } catch (error) {
      console.error("Couldn't load the league", error);
      setState((current) => (hasStatus(error, 404) ? { kind: "notFound" } : current.kind === "ready" ? current : { kind: "error" }));
    }
  }, [leagueId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const retry = () => {
    setState({ kind: "loading" });
    void reload();
  };
  return { state, retry, reload };
}
