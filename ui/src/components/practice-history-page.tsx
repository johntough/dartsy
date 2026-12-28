"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Loader2, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useHeadingFocus } from "@/hooks/use-heading-focus";
import { formatCompletedDate } from "@/lib/match-history";
import { cn } from "@/lib/utils";

/** A finished game in any practice game's history. */
interface HistoryEntry {
  gameId: string;
  /** ISO-8601. */
  completedAt: string;
}

/** A page of a history, newest first. nextCursor fetches the next page; null on the last. */
interface HistoryPage<Entry> {
  games: Entry[];
  nextCursor: string | null;
}

interface PracticeHistoryPageProps<Entry extends HistoryEntry, Page extends HistoryPage<Entry>> {
  /** The game's name, as the messages have it, e.g. "Round the Board". */
  name: string;
  /** The screen's heading. */
  title: string;
  /** The first page, or the one after a cursor. Throws on failure. */
  fetchPage: (cursor: string | null) => Promise<Page>;
  /** Whether a game is the player's personal best, or equal to it, which the server keeps over all their games. */
  isBest: (game: Entry, page: Page) => boolean;
  /** A game's figures in its row, after the date. */
  renderFigures: (game: Entry) => React.ReactNode;
  /** A game's own screen, beneath its date. */
  renderDetail: (game: Entry) => React.ReactNode;
  onBack: () => void;
}

type ListState<Page> = { kind: "loading" } | { kind: "error" } | { kind: "ready"; page: Page };

/**
 * The signed-in player's finished practice games, newest first, 20 at a time (specs: round-the-board, History; bobs-27).
 * Each row has the date and the game's figures, in green if it's the player's personal best (every game that equals it,
 * on any page: the server keeps the best over all their games); selecting one shows its detail. The list already holds
 * each game in full, so opening one loads nothing, and going back returns to the list as it was.
 */
export default function PracticeHistoryPage<Entry extends HistoryEntry, Page extends HistoryPage<Entry>>({
  name,
  title,
  fetchPage,
  isBest,
  renderFigures,
  renderDetail,
  onBack,
}: PracticeHistoryPageProps<Entry, Page>) {
  const [list, setList] = useState<ListState<Page>>({ kind: "loading" });
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const [selected, setSelected] = useState<Entry | null>(null);

  // Each attempt loads the first page; Try again starts another.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    fetchPage(null).then(
      (page) => current && setList({ kind: "ready", page }),
      (error) => {
        console.error(`Error loading the ${name} history`, error);
        if (current) setList({ kind: "error" });
      },
    );
    return () => {
      current = false;
    };
  }, [attempt, fetchPage, name]);

  const retry = () => {
    setList({ kind: "loading" });
    setAttempt((n) => n + 1);
  };

  const loadMore = async () => {
    if (list.kind !== "ready" || list.page.nextCursor === null) return;
    setIsLoadingMore(true);
    setMoreFailed(false);
    try {
      const page = await fetchPage(list.page.nextCursor);
      setList({ kind: "ready", page: { ...page, games: [...list.page.games, ...page.games] } });
    } catch (error) {
      console.error(`Error loading more of the ${name} history`, error);
      setMoreFailed(true);
    } finally {
      setIsLoadingMore(false);
    }
  };

  useHeadingFocus(selected !== null);

  if (selected !== null) {
    const back = () => setSelected(null);
    return (
      <Screen title={formatCompletedDate(selected.completedAt)} backLabel="Back to History" onBack={back}>
        {renderDetail(selected)}
        <BackButton label="Back to History" onClick={back} />
      </Screen>
    );
  }

  return (
    <Screen title={title} backLabel="Back" onBack={onBack}>
      {list.kind === "loading" && (
        <div className="flex justify-center py-8" role="status" aria-label="Loading your games">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      )}

      {list.kind === "error" && (
        <div className="flex flex-col items-center gap-4 py-8 text-center">
          <p className="text-lg">Your {name} history couldn&apos;t be loaded.</p>
          <Button variant="outline" onClick={retry} className="h-12 px-6 text-base">
            Try again
          </Button>
        </div>
      )}

      {list.kind === "ready" && list.page.games.length === 0 && (
        <p className="py-8 text-center text-lg text-muted-foreground">
          No games yet. {name} games you finish will appear here.
        </p>
      )}

      {list.kind === "ready" && list.page.games.length > 0 && (
        <ul className="divide-y" aria-label="Finished games">
          {list.page.games.map((game) => (
            <li key={game.gameId}>
              <GameRow completedAt={game.completedAt} isBest={isBest(game, list.page)} onOpen={() => setSelected(game)}>
                {renderFigures(game)}
              </GameRow>
            </li>
          ))}
        </ul>
      )}

      {list.kind === "ready" && list.page.nextCursor !== null && (
        <div className="mt-4 flex flex-col items-center gap-2">
          {moreFailed && <p className="text-sm text-red-700 dark:text-red-300">More games couldn&apos;t be loaded.</p>}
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
  completedAt: string;
  /** The player's personal best, or equal to it: green, as match stats marks the better figure. */
  isBest: boolean;
  onOpen: () => void;
  children: React.ReactNode;
}

/** A game in the list: when, and its figures. Selecting it shows its detail. */
function GameRow({ completedAt, isBest, onOpen, children }: GameRowProps) {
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
        {formatCompletedDate(completedAt)}
        {/* The green says it on screen; a screen reader hears it. */}
        {isBest && <span className="sr-only">, personal best</span>}
      </span>
      {children}
    </button>
  );
}

interface ScreenProps {
  title: string;
  /** What the Back at the top says to a screen reader: the same as the one at the bottom. */
  backLabel: string;
  onBack: () => void;
  children: React.ReactNode;
}

/** A Back at the top as well: the list, and a game's detail, can be long, and the other Back is below them. */
function Screen({ title, backLabel, onBack, children }: ScreenProps) {
  return (
    <div className="flex w-full flex-1 flex-col items-center bg-secondary p-2 sm:p-4">
      <Card className="w-full max-w-2xl shadow-2xl">
        <CardHeader className="p-4 sm:p-6">
          {/* text-xl on phones, as on every history screen: beside the Back, "Round The Board History" needs it to
              stay on one line on a Pixel 7 or an iPhone 15. */}
          <div className="flex items-center justify-between gap-3">
            <CardTitle className="flex items-center gap-3 text-xl sm:text-4xl">
              <Target className="h-8 w-8 shrink-0 text-primary sm:h-10 sm:w-10" />
              <h1>{title}</h1>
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
