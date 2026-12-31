"use client";

import { type ReactNode, useState } from "react";
import { ChevronLeft, Clock, Hand, Loader2, SearchX, Trophy } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useApp } from "@/components/app-provider";
import { DarkModeButton } from "@/components/dark-mode-switch";
import MatchScorer from "@/components/match-scorer";
import { TaskScreen } from "@/components/tab-screen";
import { Button } from "@/components/ui/button";
import { useHeadingFocus } from "@/hooks/use-heading-focus";
import { useLiveMatch } from "@/hooks/use-live-match";
import type { useScorer } from "@/hooks/use-scorer";
import type { BoardMatch } from "@/lib/board-device";
import { completeMatchData, liveMatchData } from "@/lib/live-match";
import { type Player, matchView } from "@/lib/match-view";
import { tournamentPath } from "@/lib/tournament";
import { groupOfRound, groupPath } from "@/lib/tournament-groups";
import type { MatchData } from "@/lib/types";

/**
 * Watching a match of a tournament with live viewing (spec: tournament-live-viewing, R5–R8, D13):
 * /tournament/watch?id=<tournamentId>&match=<index>, full screen. The scoring screen as its board shows it, read-only,
 * with the bar a board device has: ‹ Bracket, the board and round, and dark mode.
 */
export default function WatchScreen() {
  return (
    <TaskScreen returnTo={`/tournament/watch?${useSearchParams()}`}>
      <Watch />
    </TaskScreen>
  );
}

/** Where a match's result goes, and Back does: the bracket, or its group's page (spec: group-tournaments, D50). */
interface Home {
  path: string;
  name: string;
  result: string;
}

function Watch() {
  const query = useSearchParams();
  const tournamentId = query.get("id") ?? "";
  const matchIndex = query.get("match") ?? "";
  const { state, isReconnecting } = useLiveMatch(tournamentId, matchIndex);
  useHeadingFocus(state.kind === "ready" ? state.watched.state : state.kind);
  const group = groupOfRound(state.kind === "ready" ? state.watched.match?.round : undefined);
  const home: Home =
    group === null ? { path: tournamentPath(tournamentId), name: "Bracket", result: "bracket" } : { path: groupPath(tournamentId, group), name: `Group ${group}`, result: "table" };

  if (state.kind === "loading") {
    return (
      <Message home={home} icon={<Loader2 className="animate-spin" />} title="Loading the match…" />
    );
  }
  if (state.kind === "notFound") {
    return <Message home={home} icon={<SearchX />} title="This match can't be watched" text="Only matches of a tournament with live viewing can be." />;
  }
  const { watched } = state;
  const about = describe(watched.match, watched.board);
  switch (watched.state) {
    case "pending":
    case "waiting":
      return (
        <Message
          home={home}
          about={about}
          icon={<Clock />}
          title="This match hasn't started yet"
          text={watched.match === null ? "Its players aren't known yet." : `${watched.match.top} v ${watched.match.bottom}. It'll start here by itself.`}
        />
      );
    case "stopped":
      return <Message home={home} about={about} icon={<Hand />} title="The organiser stopped this match" text="If it's started again, it'll show here." />;
    case "complete":
      if (watched.matchState === null) {
        return <Message home={home} about={about} icon={<Trophy />} title="This match is over" text={`Its result is in the ${home.result}.`} />;
      }
      return <Watching key="complete" match={completeMatchData(watched.matchState)} isComplete home={home} about={about} />;
    case "live":
      return <Watching key="live" match={liveMatchData(watched)} isComplete={false} home={home} about={about} isReconnecting={isReconnecting} />;
  }
}

/** "Board 3 · Quarter-finals", or as much of it as is known. */
function describe(match: BoardMatch | null, board: number | null): string {
  return [board === null ? null : `Board ${board}`, match?.round].filter((part) => part != null).join(" · ");
}

interface WatchingProps {
  match: MatchData;
  isComplete: boolean;
  home: Home;
  about: string;
  isReconnecting?: boolean;
}

/** The scorer's screen for the match as it is: a winner dialog once it's won, then its stats. */
function Watching({ match, isComplete, home, about, isReconnecting = false }: WatchingProps) {
  const { back } = useApp();
  const [isDialogOpen, setIsDialogOpen] = useState(isComplete);
  const [isStatsVisible, setIsStatsVisible] = useState(false);
  const view = matchView(match);
  const top = match.initiatorUserMatchState.legsWon;
  const bottom = match.challengedUserMatchState.legsWon;
  const matchWinner: Player | null = isComplete ? (top > bottom ? "player1" : "player2") : null;
  // Nothing a viewer does changes the match: there's nothing to type, correct or choose.
  const nothing = () => {};
  const scorer: Omit<ReturnType<typeof useScorer>, "start" | "discard"> = {
    ...view,
    inputValue: "",
    winner: null,
    matchWinner,
    isGameStarted: true,
    isCheckoutPending: false,
    checkoutScore: 0,
    isMatchWinnerDialogOpen: isDialogOpen,
    showAverage: false,
    isStatsVisible,
    // With no menu, the stats only open from the winner dialog, and close back to where it was opened.
    toggleStatsScreen: nothing,
    acknowledgeMatchWin: () => {
      setIsDialogOpen(false);
      setIsStatsVisible(true);
    },
    handleNumberPress: nothing,
    handleDelete: nothing,
    isBotMatch: false,
    isBotTurn: false,
    canChooseFirstThrower: false,
    chooseFirstThrower: nothing,
    handleSubmit: nothing,
    editTarget: null,
    toggleEdit: nothing,
    startNewMatch: nothing,
    handleCheckoutDartsSelected: nothing,
    cancelCheckout: nothing,
    isDoublesQuestionOpen: false,
    doublesMissedOptions: [],
    handleDoublesMissedSelected: nothing,
    cancelDoublesQuestion: nothing,
    toggleShowAverage: nothing,
    isRestoring: false,
  };
  return (
    <MatchScorer
      scorer={scorer}
      readOnly
      onLeave={() => back(home.path)}
      leaveLabel={`Back to ${home.name}`}
      winNote={`The result is in the ${home.result}.`}
      menu={<Bar home={home} about={about} note={isReconnecting ? "Reconnecting…" : undefined} />}
    />
  );
}

/**
 * As a board device's: what's on screen to the left, dark mode to the right; and ‹ Bracket before it all (R6), or
 * ‹ Group 2 in a group. Back to where it was opened from, or to that page when it wasn't (a shared link).
 */
function Bar({ home, about, note }: { home: Home; about: string; note?: string }) {
  const { back } = useApp();
  return (
    <>
      <Button variant="ghost" className="h-10 shrink-0 px-2" onClick={() => back(home.path)}>
        <ChevronLeft className="h-5 w-5" />
        {home.name}
      </Button>
      <p className="mr-auto min-w-0 truncate px-1 text-sm font-semibold" role="status">
        {about}
        {note && <span className="font-normal"> · {note}</span>}
      </p>
      <DarkModeButton />
    </>
  );
}

interface MessageProps {
  home: Home;
  about?: string;
  icon: ReactNode;
  title: string;
  text?: string;
}

/** A screen without a match to show: the bar at the top, and why in the middle. */
function Message({ home, about = "", icon, title, text }: MessageProps) {
  return (
    <main className="flex min-h-[100dvh] w-full flex-col items-center bg-secondary p-2 pb-[max(1rem,env(safe-area-inset-bottom))] text-center sm:p-4">
      <div className="flex h-12 w-full max-w-4xl shrink-0 items-center gap-2 text-left">
        <Bar home={home} about={about} />
      </div>
      <div className="flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-4">
        <div aria-hidden className="text-primary [&_svg]:h-16 [&_svg]:w-16">
          {icon}
        </div>
        <div role="status" className="space-y-2">
          <h1 className="text-3xl font-bold">{title}</h1>
          {text && <p className="mx-auto max-w-md text-xl text-muted-foreground">{text}</p>}
        </div>
      </div>
    </main>
  );
}
