"use client";

import { useEffect } from "react";
import { ChevronRight, Crosshair, Plus, Target } from "lucide-react";
import { useApp } from "@/components/app-provider";
import TabScreen from "@/components/tab-screen";
import { Button } from "@/components/ui/button";
import { formatCheckoutPercentage } from "@/lib/doubles";
import { isFinished, targetDouble } from "@/lib/round-the-board";

/**
 * Play, the first tab: what to pick up (a match or a Round the Board game in progress), a new match, and three of the
 * player's lifetime stats, loaded afresh each time it's shown.
 */
export default function PlayScreen() {
  const { game, roundTheBoard, open } = useApp();
  const { isLoggedIn, loadLifetimeStats } = game;

  useEffect(() => {
    if (isLoggedIn) void loadLifetimeStats();
  }, [isLoggedIn, loadLifetimeStats]);

  return (
    <TabScreen>
      <div className="w-full max-w-2xl space-y-4 p-4">
        <MatchResumeCard />
        {roundTheBoard.canResume && roundTheBoard.game !== null && (
          <ResumeCard
            icon={<Crosshair className="h-7 w-7" aria-hidden />}
            title="Round the Board"
            detail={
              isFinished(roundTheBoard.game)
                ? "Finished: not saved yet"
                : `Throwing at double ${targetDouble(roundTheBoard.game)}`
            }
            action="Resume Round the Board"
            onResume={() => {
              roundTheBoard.open();
              open("/practice/round-the-board");
            }}
          />
        )}
        <Button onClick={() => open("/new-match")} className="h-20 w-full text-2xl">
          <Plus className="mr-2 h-7 w-7" />
          New Match
        </Button>
        <StatTiles />
      </div>
    </TabScreen>
  );
}

/** The match in progress, or just won, to go back to: none while a stored one is still being restored. */
function MatchResumeCard() {
  const { game, open } = useApp();
  const { isGameStarted, gameConfig, matchWinner, scores, player1Name, player2Name } = game;
  if (!isGameStarted || gameConfig === null) return null;
  const legs = `${gameConfig.legsWon.player1}–${gameConfig.legsWon.player2}`;
  return (
    <ResumeCard
      icon={<Target className="h-7 w-7" aria-hidden />}
      title={`${player1Name} v ${player2Name}`}
      detail={
        matchWinner === null
          ? `${gameConfig.initialScore} · Best of ${gameConfig.legs} · Legs ${legs} · ${scores.player1} to ${scores.player2}`
          : `Won by ${matchWinner === "player1" ? player1Name : player2Name}, ${legs}`
      }
      action={matchWinner === null ? "Resume Match" : "See the Match Stats"}
      onResume={() => open("/match")}
    />
  );
}

interface ResumeCardProps {
  icon: React.ReactNode;
  title: string;
  detail: string;
  /** What the card does, at its top: the whole card is the button. */
  action: string;
  onResume: () => void;
}

function ResumeCard({ icon, title, detail, action, onResume }: ResumeCardProps) {
  return (
    <button
      type="button"
      onClick={onResume}
      className="flex w-full items-center gap-4 rounded-lg border-2 border-primary bg-card p-4 text-left shadow-md hover:bg-muted/50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        {/* Spaced, so the button's name (read from its text) reads as words. */}
        <span className="block text-sm font-semibold uppercase tracking-wide text-primary">{action}</span>{" "}
        <span className="block truncate text-lg font-bold">{title}</span>{" "}
        <span className="block truncate text-muted-foreground">{detail}</span>
      </span>
      <ChevronRight className="h-6 w-6 shrink-0 text-muted-foreground" aria-hidden />
    </button>
  );
}

/** Three lifetime stats, each opening the Stats tab. A dash until they've loaded, or with nothing to show. */
function StatTiles() {
  const { game, open } = useApp();
  const stats = game.lifetimeStats;
  const tiles = [
    { label: "3-Dart Average", value: stats === null || stats.lifetimeAverage === 0 ? "-" : stats.lifetimeAverage.toFixed(2) },
    {
      label: "Checkout %",
      // Just the percentage: the hits and darts are on the Stats tab.
      value: stats === null ? "-" : formatCheckoutPercentage(stats.doublesHit, stats.dartsAtDouble).split(" ")[0]!,
    },
    { label: "180s", value: stats === null ? "-" : String(stats.oneHundredEightyScores) },
  ];
  return (
    <section aria-label="Your stats">
      <ul className="grid grid-cols-3 gap-3">
        {tiles.map((tile) => (
          <li key={tile.label}>
            <button
              type="button"
              onClick={() => open("/stats")}
              className="flex h-full w-full flex-col items-center justify-center gap-1 rounded-lg border bg-card p-3 text-center text-card-foreground shadow-sm hover:bg-muted/50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="text-2xl font-bold text-primary tabular-nums sm:text-3xl">{tile.value}</span>
              <span className="text-xs text-muted-foreground sm:text-sm">{tile.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
