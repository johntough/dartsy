"use client";

import { useCallback } from "react";
import { ChevronRight, Loader2, Trophy } from "lucide-react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useLoaded } from "@/hooks/use-loaded";
import { formatCheckoutPercentage } from "@/lib/doubles";
import { type Champion, statsCoverage } from "@/lib/tournament-boards";
import { fetchChampion } from "@/lib/tournament-requests";
import { threeDartAverage } from "@/lib/visit";

interface TournamentChampionSheetProps {
  tournamentId: string;
  /** For someone who isn't signed in. */
  isPublic: boolean;
  /** Shown while it loads. */
  name: string;
  onViewMatch: (matchIndex: number) => void;
  onClose: () => void;
}

/**
 * The winner's whole tournament (spec: tournament-board-scoring, D33, D34): each match on their way, and their scoring
 * over those a board scored, which may be some or none of them.
 */
export default function TournamentChampionSheet({ tournamentId, isPublic, name, onViewMatch, onClose }: TournamentChampionSheetProps) {
  const load = useCallback(() => fetchChampion(tournamentId, isPublic), [tournamentId, isPublic]);
  const { state, retry } = useLoaded(load);

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      {/* The stats scroll; Close stays in view. */}
      <AlertDialogContent className="flex flex-col overflow-hidden">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center justify-center gap-3 text-2xl">
            <Trophy className="h-7 w-7 shrink-0 text-primary" aria-hidden />
            <span className="truncate">{state.kind === "ready" ? state.value.name : name}</span>
          </AlertDialogTitle>
          <AlertDialogDescription className="text-center text-base">
            {state.kind === "ready"
              ? `Won ${state.value.legsWon} ${state.value.legsWon === 1 ? "leg" : "legs"}, lost ${state.value.legsLost}`
              : "Their whole tournament"}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="-mx-2 min-h-0 flex-1 overflow-y-auto px-2">
          {state.kind === "loading" && (
            <div className="flex justify-center py-8" role="status" aria-label="Loading the winner's stats">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
          )}
          {state.kind === "error" && (
            <div className="flex flex-col items-center gap-4 py-8 text-center">
              <p className="text-lg">The winner&apos;s stats couldn&apos;t be loaded.</p>
              <Button variant="outline" onClick={retry} className="h-12 px-6 text-base">
                Try again
              </Button>
            </div>
          )}
          {state.kind === "ready" && <Stats champion={state.value} onViewMatch={onViewMatch} />}
        </div>
        <AlertDialogFooter>
          <Button variant="outline" className="h-12" onClick={onClose}>
            Close
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function Stats({ champion, onViewMatch }: { champion: Champion; onViewMatch: (matchIndex: number) => void }) {
  const { run, stats } = champion;
  const coverage = statsCoverage(champion);
  return (
    <div className="space-y-5">
      <section aria-labelledby="championRun">
        <h3 id="championRun" className="mb-1 text-lg font-semibold">
          Matches
        </h3>
        <ol className="divide-y rounded-md border">
          {run.map((match) => {
            const score = match.legs === null ? (match.isLost ? "Lost W/O" : "W/O") : `${match.legs.won}–${match.legs.lost}`;
            const row = (
              <>
                <span className="min-w-0 flex-1 text-left">
                  <span className="block text-sm text-muted-foreground">{match.round}</span>
                  <span className="block truncate text-base">v {match.opponent}</span>
                </span>
                <span className="font-mono text-lg font-bold">{score}</span>
              </>
            );
            return (
              <li key={match.matchIndex}>
                {match.hasStats ? (
                  <button
                    type="button"
                    onClick={() => onViewMatch(match.matchIndex)}
                    className="flex w-full items-center gap-2 px-3 py-2 hover:bg-muted focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    {row}
                    <span className="sr-only">View stats</span>
                    <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
                  </button>
                ) : (
                  <div className="flex items-center gap-2 px-3 py-2 pr-10">{row}</div>
                )}
              </li>
            );
          })}
        </ol>
      </section>
      <section aria-labelledby="championStats">
        <h3 id="championStats" className="text-lg font-semibold">
          Scoring
        </h3>
        {coverage !== null && <p className="text-sm text-muted-foreground">{coverage}</p>}
        {stats !== null && (
          <dl className="divide-y">
            <Stat label="Three-dart average" value={threeDartAverage(stats.totalMatchScore, stats.totalMatchDartsThrown).toFixed(2)} />
            <Stat label="First 9 average" value={threeDartAverage(stats.firstNineScore, stats.firstNineDartsThrown).toFixed(2)} />
            <Stat label="Checkout %" value={formatCheckoutPercentage(stats.doublesHit, stats.dartsAtDouble)} />
            <Stat label="Highest checkout" value={stats.highestCheckout} />
            <Stat label="Best leg (darts)" value={stats.bestLeg} />
            <Stat label="180s" value={stats.oneHundredAndEightyCount} />
            <Stat label="140+" value={stats.oneHundredAndFortyCount} />
            <Stat label="100+" value={stats.oneHundredCount} />
          </dl>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-lg font-bold text-primary">{value}</dd>
    </div>
  );
}
