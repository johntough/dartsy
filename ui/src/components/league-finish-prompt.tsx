"use client";

import { useCallback } from "react";
import { Flag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLoaded } from "@/hooks/use-loaded";
import type { Season } from "@/lib/league";
import { matchCounts } from "@/lib/league-home";
import { fetchPlayedDivision } from "@/lib/league-requests";

interface LeagueFinishPromptProps {
  leagueId: string;
  season: Season;
  /** The one that's showing, whose matches have all been played. */
  division: number;
  onFinish: () => void;
}

/** Suggests finishing a season once every division's matches have a result (spec: leagues, D14): it's never done for them. */
export default function LeagueFinishPrompt({ leagueId, season, division, onFinish }: LeagueFinishPromptProps) {
  const { seasonId, divisionCount } = season;
  const load = useCallback(async () => {
    const others = Array.from({ length: divisionCount }, (_, index) => index + 1).filter((number) => number !== division);
    return matchCounts(await Promise.all(others.map((number) => fetchPlayedDivision(leagueId, seasonId, number))));
  }, [leagueId, seasonId, divisionCount, division]);
  const { state } = useLoaded(load);
  if (state.kind !== "ready" || state.value.unplayed > 0) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border-2 border-primary/30 bg-primary/5 p-3">
      <p className="min-w-40 flex-1">Every match of {season.name} has been played.</p>
      <Button className="h-11" onClick={onFinish}>
        <Flag aria-hidden />
        Finish season
      </Button>
    </div>
  );
}
