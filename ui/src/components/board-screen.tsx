"use client";

import type { ReactNode } from "react";
import { CheckCircle2, CircleSlash, Clock, Hand, Link2Off, Loader2, QrCode, Shuffle, WifiOff } from "lucide-react";
import BoardLockHelp from "@/components/board-lock-help";
import BoardNextMatch from "@/components/board-next-match";
import { DarkModeButton } from "@/components/dark-mode-switch";
import MatchScorer from "@/components/match-scorer";
import { Button } from "@/components/ui/button";
import { useBoard } from "@/hooks/use-board";
import { useWakeLock } from "@/hooks/use-wake-lock";
import { groupOfRound } from "@/lib/tournament-groups";

/**
 * Board mode (/board): a device that scores one board of a tournament, without signing in (spec:
 * tournament-board-scoring, D18). It's outside the app's layout, and has no header, bar, menu or Back: there's nothing
 * here but the board's matches, and a dark mode button at the top.
 */
export default function BoardScreen() {
  const {
    scorer,
    board,
    wasUnpaired,
    pairing,
    retryPairing,
    cancelPairing,
    view,
    trouble,
    isStopped,
    dismissStopped,
    isStarting,
    startMatch,
    nextMatch,
  } = useBoard();
  useWakeLock(Boolean(board));

  if (pairing !== null) {
    const back = pairing.wasPaired && (
      <Button variant="outline" onClick={cancelPairing} className="h-14 px-8 text-lg">
        Keep Current Board
      </Button>
    );
    if (pairing.state === "pairing") return <Message icon={<Spinner />} title="Pairing…" />;
    if (pairing.state === "used") {
      return (
        <Message icon={<QrCode />} title="This code can't be used" text="It has been used already, or has expired. Ask the tournament director for a new one, and scan it.">
          {back}
        </Message>
      );
    }
    return (
      <Message icon={<WifiOff />} title="Couldn't pair this device" text="Check its connection and try again.">
        <Button onClick={retryPairing} className="h-14 px-8 text-lg">
          Try Again
        </Button>
        {back}
      </Message>
    );
  }
  if (board === undefined) return <Message icon={<Spinner />} title="Loading…" />;
  if (board === null) {
    return (
      <Message
        icon={<Link2Off />}
        title={wasUnpaired ? "This device is no longer paired" : "This device isn't paired"}
        text="Ask the tournament director to pair it: scan the QR code they show for your board."
      />
    );
  }

  const name = `Board ${board}`;
  const isInGroup = view !== undefined && "match" in view && groupOfRound(view.match.round) !== null;
  if (scorer.isGameStarted) {
    const unsaved = trouble === "unsaved" && "Not saved yet. Trying again…";
    return (
      <MatchScorer
        scorer={scorer}
        onLeave={nextMatch}
        leaveLabel="Next Match"
        winNote={`The result goes straight into the ${isInGroup ? "table" : "bracket"}.`}
        menu={
          <>
            <p className="mr-auto min-w-0 px-1 text-sm font-semibold" role="status">
              {name}
              {unsaved && <span className="font-normal"> · {unsaved}</span>}
            </p>
            <DarkModeButton />
          </>
        }
        statsNote={
          unsaved && (
            <p role="status" className="p-4 text-center">
              {unsaved} Keep this page open.
            </p>
          )
        }
      />
    );
  }

  const heading = view ? `${view.tournamentName} · ${name}` : name;
  const footer = (
    <>
      {view && trouble === "offline" && <p role="status">No connection. Trying again…</p>}
      <BoardLockHelp />
    </>
  );
  if (isStopped) {
    return (
      <Message heading={heading} icon={<Hand />} title="The organiser stopped this match" text="Its scores here aren't kept.">
        <Button onClick={dismissStopped} className="h-14 px-8 text-lg">
          Continue
        </Button>
      </Message>
    );
  }
  if (trouble === "unsaved") {
    return <Message heading={heading} icon={<WifiOff />} title="The last match hasn't been saved yet" text="Check this device's connection, and keep this page open. It'll be sent again by itself." />;
  }
  switch (view?.state) {
    case undefined:
      return trouble === "offline" ? (
        <Message heading={heading} icon={<WifiOff />} title="No connection" text="Trying again every few seconds." />
      ) : (
        <Message heading={heading} icon={<Spinner />} title="Finding the next match…" />
      );
    case "next":
      return (
        <Frame heading={heading} footer={footer}>
          {/* A match moved here starts afresh: the question of who throws first isn't left open from the last one. */}
          <BoardNextMatch key={view.match.matchIndex} match={view.match} calls={view} isStarting={isStarting} onStart={startMatch} />
        </Frame>
      );
    case "waiting":
      return <Message heading={heading} footer={footer} icon={<Clock />} title="Waiting for the next match…" text="It'll show here as soon as its players are ready." />;
    case "allComplete":
      return <Message heading={heading} footer={footer} icon={<CheckCircle2 />} title="All games complete on this board" text="Thanks for scoring." />;
    case "notDrawn":
      return <Message heading={heading} footer={footer} icon={<Shuffle />} title="The draw hasn't been made yet" text="The first match will show here once it has." />;
    case "closed":
      return <Message heading={heading} footer={footer} icon={<CircleSlash />} title="This board has been closed" text="If the tournament director opens it again, its next match will show here." />;
    case "live":
      // Its match is about to be on screen.
      return null;
  }
}

const Spinner = () => <Loader2 className="animate-spin" />;

/** A screen between matches: whose board this is at the top, and the rest in the middle. */
function Frame({ heading, footer, children }: { heading?: string; footer?: ReactNode; children: ReactNode }) {
  return (
    <main className="flex min-h-[100dvh] w-full flex-col items-center bg-secondary p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-center">
      {/* The heading centred, dark mode at the side: as wide again on the left, so the heading stays in the middle. */}
      <div className="grid w-full grid-cols-[2.5rem_minmax(0,1fr)_2.5rem] items-start gap-2">
        <p className="col-start-2 break-words py-2 text-lg font-semibold">{heading}</p>
        <DarkModeButton />
      </div>
      <div className="flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-4">{children}</div>
      <div className="flex flex-col items-center gap-2">{footer}</div>
    </main>
  );
}

interface MessageProps {
  heading?: string;
  footer?: ReactNode;
  icon: ReactNode;
  title: string;
  text?: string;
  children?: ReactNode;
}

function Message({ heading, footer, icon, title, text, children }: MessageProps) {
  return (
    <Frame heading={heading} footer={footer}>
      <div aria-hidden className="text-primary [&_svg]:h-16 [&_svg]:w-16">
        {icon}
      </div>
      <div role="status" className="space-y-2">
        <h1 className="text-3xl font-bold">{title}</h1>
        {text && <p className="mx-auto max-w-md text-xl text-muted-foreground">{text}</p>}
      </div>
      {children}
    </Frame>
  );
}
