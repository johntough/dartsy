"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, Loader2, Trophy } from "lucide-react";
import CardScreen from "@/components/card-screen";
import { Loading, LoadFailed } from "@/components/load-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import MatchHistoryDetail from "@/components/match-history-detail";
import { useHeadingFocus } from "@/hooks/use-heading-focus";
import { useLoaded } from "@/hooks/use-loaded";
import {
  fetchMatchHistoryDetail,
  fetchMatchHistoryPage,
  formatCompletedDate,
  matchAverage,
  playerName,
  resultText,
} from "@/lib/match-history";
import type { MatchHistoryDetail as Detail, MatchHistoryEntry } from "@/lib/types";
import { cn } from "@/lib/utils";

interface GameHistoryPageProps {
  /** The match showing, from the address, or null for the list. */
  matchId: string | null;
  /** Shows a match, once it's loaded. */
  onOpenMatch: (matchId: string) => void;
  /** Back from a match. */
  onBackToList: () => void;
  onBack: () => void;
}

type ListState = { kind: "loading" } | { kind: "error" } | { kind: "ready"; matches: MatchHistoryEntry[]; nextCursor: string | null };

/**
 * The signed-in player's completed matches, newest first, 20 at a time. Selecting one shows it leg by leg; going back
 * returns to the list as it was, without loading it again.
 */
export default function GameHistoryPage({ matchId, onOpenMatch, onBackToList, onBack }: GameHistoryPageProps) {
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
        console.error("Error loading the match history", error);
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
      console.error("Error loading more of the match history", error);
      setMoreFailed(true);
    } finally {
      setIsLoadingMore(false);
    }
  };

  // The match opens at the top, and going back returns to where the list was.
  const listScroll = useRef(0);
  const isShowingMatch = matchId !== null;
  useHeadingFocus(isShowingMatch);
  useLayoutEffect(() => {
    if (!isShowingMatch) return;
    window.scrollTo(0, 0);
    return () => window.scrollTo(0, listScroll.current);
  }, [isShowingMatch]);

  // The match last selected, to open only that one, and none once the page has been left.
  const opening = useRef<string | null>(null);
  useEffect(
    () => () => {
      opening.current = null;
    },
    [],
  );

  const open = async (matchId: string) => {
    opening.current = matchId;
    setSelected({ matchId, detail: "loading" });
    try {
      const detail = await fetchMatchHistoryDetail(matchId);
      if (opening.current !== matchId) return;
      listScroll.current = window.scrollY;
      setSelected({ matchId, detail });
      onOpenMatch(matchId);
    } catch (error) {
      console.error(`Error loading match ${matchId}`, error);
      setSelected((current) => (current?.matchId === matchId ? { matchId, detail: "error" } : current));
    }
  };

  if (matchId !== null) {
    if (selected?.matchId === matchId && typeof selected.detail === "object") {
      return <MatchHistoryDetail match={selected.detail} onBack={onBackToList} />;
    }
    return <LinkedMatch key={matchId} matchId={matchId} onBack={onBackToList} />;
  }

  return (
    <div className="flex w-full flex-1 flex-col items-center bg-secondary p-2 sm:p-4">
      <Card className="w-full max-w-2xl shadow-2xl">
        <CardHeader className="p-4 sm:p-6">
          {/* A Back at the top too: the list can be long, and the other Back is below it. */}
          <div className="flex items-center justify-between gap-3">
            <CardTitle className="flex items-center gap-3 text-xl sm:text-4xl">
              <Trophy className="h-8 w-8 shrink-0 text-primary sm:h-10 sm:w-10" />
              <h1>Match History</h1>
            </CardTitle>
            <Button onClick={onBack} variant="outline" size="icon" className="h-12 w-12 shrink-0">
              <ArrowLeft className="h-6 w-6" />
              <span className="sr-only">Back</span>
            </Button>
          </div>
        </CardHeader>
        <CardContent className="px-2 sm:px-6">
          {list.kind === "loading" && <Loading what="your matches" />}

          {list.kind === "error" && (
            <LoadFailed text="Your match history couldn't be loaded." onRetry={retry} />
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
              {moreFailed && <p className="text-sm text-red-700 dark:text-red-300">More matches couldn&apos;t be loaded.</p>}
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

/** A match that wasn't opened from the list, as when the page is refreshed: loaded here. */
function LinkedMatch({ matchId, onBack }: { matchId: string; onBack: () => void }) {
  const load = useCallback(() => fetchMatchHistoryDetail(matchId), [matchId]);
  const { state, retry } = useLoaded(load);
  if (state.kind === "ready") return <MatchHistoryDetail match={state.value} onBack={onBack} />;
  return (
    <CardScreen icon={Trophy} title="Match Stats" backLabel="Back to History" onBack={onBack}>
      {state.kind === "loading" ? <Loading what="the match" /> : <LoadFailed text="This match couldn't be loaded." onRetry={retry} />}
    </CardScreen>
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
  const sides = [
    { player: match.player, name: playerName(match.player, "You"), won: match.won },
    { player: match.opponent, name: playerName(match.opponent, "Opponent"), won: !match.won },
  ];
  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={isOpening}
      className="relative w-full px-2 py-3 text-center hover:bg-muted/50 focus-visible:bg-muted/50 sm:px-4"
    >
      <p className="text-sm text-muted-foreground">
        {formatCompletedDate(match.completedAt)} - Best of {match.totalLegs}
      </p>
      {/* What a screen reader says: the result and the opponent, as the detail screen's heading. */}
      <span className="sr-only">
        {resultText(match)} vs {sides[1]!.name}.
      </span>
      <div className="mt-1 grid grid-cols-[1fr_auto_1fr] items-center gap-x-3 gap-y-1" aria-hidden>
        <p className="break-words text-lg font-semibold">{sides[0]!.name}</p>
        <div className="flex gap-1.5">
          {sides.map((side, i) => (
            <span
              key={i}
              className={cn(
                "flex h-8 w-8 items-center justify-center rounded-md text-base font-bold text-white",
                side.won ? "bg-green-700" : "bg-red-700",
              )}
            >
              {side.player.legsWon}
            </span>
          ))}
        </div>
        <p className="break-words text-lg font-semibold">{sides[1]!.name}</p>
        <p className="text-sm text-muted-foreground">{matchAverage(sides[0]!.player).toFixed(2)} Avg</p>
        <span />
        <p className="text-sm text-muted-foreground">{matchAverage(sides[1]!.player).toFixed(2)} Avg</p>
      </div>
      <span className="sr-only">
        {sides.map((side) => `${side.name} averaged ${matchAverage(side.player).toFixed(2)}.`).join(" ")}
      </span>
      {openFailed && <p className="mt-1 text-sm text-red-700 dark:text-red-300">This match couldn&apos;t be loaded. Tap to try again.</p>}
      {isOpening && (
        <Loader2 className="absolute right-2 top-3 h-5 w-5 animate-spin text-muted-foreground" aria-label="Opening" />
      )}
    </button>
  );
}
