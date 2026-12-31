"use client";

import { useCallback } from "react";
import { Loader2 } from "lucide-react";
import MatchHistoryDetail from "@/components/match-history-detail";
import TournamentScreen from "@/components/tournament-screen";
import { Button } from "@/components/ui/button";
import { useLoaded } from "@/hooks/use-loaded";
import { fetchMatchStats } from "@/lib/tournament-requests";

interface TournamentMatchStatsProps {
  tournamentId: string;
  matchIndex: number;
  /** For someone who isn't signed in. */
  isPublic: boolean;
  backLabel: string;
  onBack: () => void;
}

/** A match a board scored, leg by leg, as the match history shows one (spec: tournament-board-scoring, D6). */
export default function TournamentMatchStats({ tournamentId, matchIndex, isPublic, backLabel, onBack }: TournamentMatchStatsProps) {
  const load = useCallback(() => fetchMatchStats(tournamentId, matchIndex, isPublic), [tournamentId, matchIndex, isPublic]);
  const { state, retry } = useLoaded(load);

  if (state.kind === "ready") {
    return <MatchHistoryDetail match={state.value} onBack={onBack} backLabel={backLabel} />;
  }
  return (
    <TournamentScreen title="Match Stats" backLabel={backLabel} onBack={onBack}>
      {state.kind === "loading" ? (
        <div className="flex justify-center py-8" role="status" aria-label="Loading the match's stats">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="flex flex-col items-center gap-4 py-8 text-center">
          <p className="text-lg">The stats couldn&apos;t be loaded. If the result has just been corrected, they&apos;re gone.</p>
          <Button variant="outline" onClick={retry} className="h-12 px-6 text-base">
            Try again
          </Button>
        </div>
      )}
    </TournamentScreen>
  );
}
