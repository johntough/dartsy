"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, ChevronRight, History, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import MatchHistoryDetail from "@/components/match-history-detail";
import {
  fetchMatchHistoryDetail,
  fetchMatchHistoryPage,
  formatCompletedAt,
  matchAverage,
  playerName,
  resultText,
} from "@/lib/match-history";
import type { MatchHistoryDetail as Detail, MatchHistoryEntry } from "@/lib/types";
import { cn } from "@/lib/utils";

interface GameHistoryPageProps {
  onBack: () => void;
}

type ListState = { kind: "loading" } | { kind: "error" } | { kind: "ready"; matches: MatchHistoryEntry[]; nextCursor: string | null };

/**
 * The signed-in player's completed matches, newest first, 20 at a time. Selecting one shows it leg by leg; going back
 * returns to the list as it was, without loading it again.
 */
export default function GameHistoryPage({ onBack }: GameHistoryPageProps) {
  const [list, setList] = useState<ListState>({ kind: "loading" });
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const [selected, setSelected] = useState<{ matchId: string; detail: Detail | "loading" | "error" } | null>(null);

  // Each attempt loads the first page; Try again starts another.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    fetchMatchHistoryPage(null).then(
      (page) => current && setList({ kind: "ready", ...page }),
      (error) => {
        console.error("Error loading the game history", error);
        if (current) setList({ kind: "error" });
      },
    );
    return () => {
      current = false;
    };
  }, [attempt]);

  const retry = () => {
    setList({ kind: "loading" });
    setAttempt((n) => n + 1);
  };

  const loadMore = async () => {
    if (list.kind !== "ready" || list.nextCursor === null) return;
    setIsLoadingMore(true);
    setMoreFailed(false);
    try {
      const page = await fetchMatchHistoryPage(list.nextCursor);
      setList({ kind: "ready", matches: [...list.matches, ...page.matches], nextCursor: page.nextCursor });
    } catch (error) {
      console.error("Error loading more of the game history", error);
      setMoreFailed(true);
    } finally {
      setIsLoadingMore(false);
    }
  };

  const open = async (matchId: string) => {
    setSelected({ matchId, detail: "loading" });
    try {
      const detail = await fetchMatchHistoryDetail(matchId);
      // Only if it's still the match on screen: Back may have been pressed meanwhile.
      setSelected((current) => (current?.matchId === matchId ? { matchId, detail } : current));
    } catch (error) {
      console.error(`Error loading match ${matchId}`, error);
      setSelected((current) => (current?.matchId === matchId ? { matchId, detail: "error" } : current));
    }
  };

  if (selected !== null && typeof selected.detail === "object") {
    return <MatchHistoryDetail match={selected.detail} onBack={() => setSelected(null)} />;
  }

  return (
    <div className="flex min-h-[100dvh] w-full flex-col items-center bg-secondary p-2 sm:p-4">
      <Card className="w-full max-w-2xl shadow-2xl">
        <CardHeader className="p-4 sm:p-6">
          <CardTitle className="flex items-center gap-3 text-3xl sm:text-4xl">
            <History className="h-8 w-8 text-primary sm:h-10 sm:w-10" />
            Game History
          </CardTitle>
          <CardDescription className="mt-2 text-base sm:text-lg">Your completed matches, most recent first.</CardDescription>
        </CardHeader>
        <CardContent className="px-2 sm:px-6">
          {list.kind === "loading" && <Loading label="Loading your matches" />}

          {list.kind === "error" && (
            <div className="flex flex-col items-center gap-4 py-8 text-center">
              <p className="text-lg">Your game history couldn&apos;t be loaded.</p>
              <Button variant="outline" onClick={retry} className="h-12 px-6 text-base">
                Try again
              </Button>
            </div>
          )}

          {list.kind === "ready" && list.matches.length === 0 && (
            <p className="py-8 text-center text-lg text-muted-foreground">
              No matches yet. Matches you finish will appear here.
            </p>
          )}

          {list.kind === "ready" && list.matches.length > 0 && (
            <ul className="divide-y" aria-label="Completed matches">
              {list.matches.map((match) => (
                <li key={match.matchId}>
                  <MatchRow
                    match={match}
                    isOpening={selected?.matchId === match.matchId && selected.detail === "loading"}
                    openFailed={selected?.matchId === match.matchId && selected.detail === "error"}
                    onOpen={() => open(match.matchId)}
                  />
                </li>
              ))}
            </ul>
          )}

          {list.kind === "ready" && list.nextCursor !== null && (
            <div className="mt-4 flex flex-col items-center gap-2">
              {moreFailed && <p className="text-sm text-destructive">More matches couldn&apos;t be loaded.</p>}
              <Button variant="outline" onClick={loadMore} disabled={isLoadingMore} className="h-12 px-6 text-base">
                {isLoadingMore && <Loader2 className="mr-2 h-5 w-5 animate-spin" />}
                Load more
              </Button>
            </div>
          )}

          <div className="mt-8 flex justify-center pb-2">
            <Button onClick={onBack} className="h-14 px-8 text-lg">
              <ArrowLeft className="mr-2 h-5 w-5" />
              Back
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function Loading({ label }: { label: string }) {
  return (
    <div className="flex justify-center py-8" role="status" aria-label={label}>
      <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
    </div>
  );
}

interface MatchRowProps {
  match: MatchHistoryEntry;
  isOpening: boolean;
  openFailed: boolean;
  onOpen: () => void;
}

/** One match: when, against whom, the result and the player's average. Tapping it opens the match. */
function MatchRow({ match, isOpening, openFailed, onOpen }: MatchRowProps) {
  const opponent = playerName(match.opponent, "Opponent");
  const average = matchAverage(match.player);
  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={isOpening}
      className="flex w-full items-center gap-3 px-2 py-3 text-left hover:bg-muted/50 focus-visible:bg-muted/50 sm:px-4"
    >
      <div className="min-w-0 flex-1">
        <p className="text-sm text-muted-foreground">{formatCompletedAt(match.completedAt)}</p>
        <p className="truncate text-lg font-semibold">vs {opponent}</p>
        <p className="text-sm text-muted-foreground">
          {match.initialStartingScore} · Best of {match.totalLegs}
          {average > 0 && ` · Avg ${average.toFixed(2)}`}
        </p>
        {openFailed && <p className="text-sm text-destructive">This match couldn&apos;t be loaded. Tap to try again.</p>}
      </div>
      <span
        className={cn(
          "shrink-0 rounded-md px-3 py-1 text-base font-bold sm:text-lg",
          match.won ? "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300" : "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300",
        )}
      >
        {resultText(match)}
      </span>
      {isOpening ? (
        <Loader2 className="h-5 w-5 shrink-0 animate-spin text-muted-foreground" aria-label="Opening" />
      ) : (
        <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
      )}
    </button>
  );
}
