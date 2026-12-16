"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Loader2, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import RoundTheBoardDoubles from "@/components/round-the-board-doubles";
import { formatCompletedDate } from "@/lib/match-history";
import { DOUBLES, percentage } from "@/lib/round-the-board";
import { fetchRoundTheBoardHistoryPage } from "@/lib/round-the-board-requests";
import type { RoundTheBoardHistoryEntry } from "@/lib/types";
import { cn } from "@/lib/utils";

interface RoundTheBoardHistoryPageProps {
  onBack: () => void;
}

type ListState =
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "ready"; games: RoundTheBoardHistoryEntry[]; nextCursor: string | null; bestTotalDarts: number | null };

/**
 * The signed-in player's finished Round the Board games, newest first, 20 at a time (spec: round-the-board, History).
 * Each row has the darts it took and the success rate, in green if it's the player's personal best (every game that
 * equals it, on any page: the server keeps the best over all their games, D23); selecting one shows every double. The
 * list already holds each game's darts at every double, so opening one loads nothing, and going back returns to the
 * list as it was.
 */
export default function RoundTheBoardHistoryPage({ onBack }: RoundTheBoardHistoryPageProps) {
  const [list, setList] = useState<ListState>({ kind: "loading" });
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const [selected, setSelected] = useState<RoundTheBoardHistoryEntry | null>(null);

  // Each attempt loads the first page; Try again starts another.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    fetchRoundTheBoardHistoryPage(null).then(
      (page) => current && setList({ kind: "ready", ...page }),
      (error) => {
        console.error("Error loading the Round the Board history", error);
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
      const page = await fetchRoundTheBoardHistoryPage(list.nextCursor);
      setList({ kind: "ready", ...page, games: [...list.games, ...page.games] });
    } catch (error) {
      console.error("Error loading more of the Round the Board history", error);
      setMoreFailed(true);
    } finally {
      setIsLoadingMore(false);
    }
  };

  if (selected !== null) {
    return <RoundTheBoardGameDetail game={selected} onBack={() => setSelected(null)} />;
  }

  return (
    <Screen title="Round The Board History" backLabel="Back" onBack={onBack}>
      {list.kind === "loading" && (
        <div className="flex justify-center py-8" role="status" aria-label="Loading your games">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      )}

      {list.kind === "error" && (
        <div className="flex flex-col items-center gap-4 py-8 text-center">
          <p className="text-lg">Your Round the Board history couldn&apos;t be loaded.</p>
          <Button variant="outline" onClick={retry} className="h-12 px-6 text-base">
            Try again
          </Button>
        </div>
      )}

      {list.kind === "ready" && list.games.length === 0 && (
        <p className="py-8 text-center text-lg text-muted-foreground">
          No games yet. Round the Board games you finish will appear here.
        </p>
      )}

      {list.kind === "ready" && list.games.length > 0 && (
        <ul className="divide-y" aria-label="Finished games">
          {list.games.map((game) => (
            <li key={game.gameId}>
              <GameRow game={game} isBest={game.totalDarts === list.bestTotalDarts} onOpen={() => setSelected(game)} />
            </li>
          ))}
        </ul>
      )}

      {list.kind === "ready" && list.nextCursor !== null && (
        <div className="mt-4 flex flex-col items-center gap-2">
          {moreFailed && <p className="text-sm text-destructive">More games couldn&apos;t be loaded.</p>}
          <Button variant="outline" onClick={loadMore} disabled={isLoadingMore} className="h-12 px-6 text-base">
            {isLoadingMore && <Loader2 className="mr-2 h-5 w-5 animate-spin" />}
            Load more
          </Button>
        </div>
      )}

      <BackButton label="Back" onClick={onBack} />
    </Screen>
  );
}

interface GameRowProps {
  game: RoundTheBoardHistoryEntry;
  /** The player's personal best, or equal to it: green, as match stats marks the better figure. */
  isBest: boolean;
  onOpen: () => void;
}

/** A game in the list: when, the darts it took and the success rate. Selecting it shows every double. */
function GameRow({ game, isBest, onOpen }: GameRowProps) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "grid w-full grid-cols-[1fr_auto_auto] items-center gap-4 px-2 py-4 text-left hover:bg-muted/50 focus-visible:bg-muted/50 sm:px-4",
        isBest && "bg-green-100 hover:bg-green-200 focus-visible:bg-green-200 dark:bg-green-900/40",
      )}
    >
      {/* Full-strength text on green: muted grey on its hover shade falls short of 4.5:1. */}
      <span className={cn("text-base", isBest ? "text-foreground" : "text-muted-foreground")}>
        {formatCompletedDate(game.completedAt)}
        {/* The green says it on screen; a screen reader hears it. */}
        {isBest && <span className="sr-only">, personal best</span>}
      </span>
      <span className="text-lg font-semibold">{game.totalDarts} darts</span>
      <span className="w-20 text-right text-lg font-bold">{percentage(DOUBLES, game.totalDarts)}</span>
    </button>
  );
}

/** One game: when it was played, the darts and success rate overall, then each double, 1 to 20, in a list. */
function RoundTheBoardGameDetail({ game, onBack }: { game: RoundTheBoardHistoryEntry; onBack: () => void }) {
  return (
    <Screen title={formatCompletedDate(game.completedAt)} backLabel="Back to History" onBack={onBack}>
      <p className="mb-4 text-center text-lg">
        <span className="font-bold">{game.totalDarts}</span> darts,{" "}
        <span className="font-bold">{percentage(DOUBLES, game.totalDarts)}</span> success rate
      </p>
      <RoundTheBoardDoubles completed={game.dartsPerDouble} />
      <BackButton label="Back to History" onClick={onBack} />
    </Screen>
  );
}

interface ScreenProps {
  title: string;
  /** What the Back at the top says to a screen reader: the same as the one at the bottom. */
  backLabel: string;
  onBack: () => void;
  children: React.ReactNode;
}

/** A Back at the top as well: the list, and a game's 20 doubles, can be long, and the other Back is below them. */
function Screen({ title, backLabel, onBack, children }: ScreenProps) {
  return (
    <div className="flex min-h-[100dvh] w-full flex-col items-center bg-secondary p-2 sm:p-4">
      <Card className="w-full max-w-2xl shadow-2xl">
        <CardHeader className="p-4 sm:p-6">
          {/* text-xl on phones, as on every history screen: beside the Back, "Round The Board History" needs it to
              stay on one line on a Pixel 7 or an iPhone 15. */}
          <div className="flex items-center justify-between gap-3">
            <CardTitle className="flex items-center gap-3 text-xl sm:text-4xl">
              <Target className="h-8 w-8 shrink-0 text-primary sm:h-10 sm:w-10" />
              <h2>{title}</h2>
            </CardTitle>
            <Button onClick={onBack} variant="outline" size="icon" className="h-12 w-12 shrink-0">
              <ArrowLeft className="h-6 w-6" />
              <span className="sr-only">{backLabel}</span>
            </Button>
          </div>
        </CardHeader>
        <CardContent className="px-2 sm:px-6">{children}</CardContent>
      </Card>
    </div>
  );
}

function BackButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <div className="mt-8 flex justify-center pb-2">
      <Button onClick={onClick} className="h-14 px-8 text-lg">
        <ArrowLeft className="mr-2 h-5 w-5" />
        {label}
      </Button>
    </div>
  );
}
