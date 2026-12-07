"use client";

import type { ReactNode } from "react";
import { Crown, Target, User } from "lucide-react";
import type { GameAverages, Player } from "@/hooks/use-game";
import { ALL_COUNTRIES } from "@/lib/countries";
import { cn } from "@/lib/utils";

interface ScoreboardProps {
  player1Name: string;
  player2Name: string;
  player1Location: string;
  scores: { player1: number; player2: number };
  matchAverages: GameAverages;
  legAverages: GameAverages;
  currentPlayer: Player;
  winner: Player | null;
  legs: number;
  legsWon: { player1: number; player2: number };
  legStarter: Player;
  showAverage: boolean;
}

const getFlag = (locationCode: string) => {
  if (!locationCode || locationCode === "none") return null;
  return ALL_COUNTRIES.find(c => c.code === locationCode)?.flag ?? null;
};

/** Legs won either side of "Best of N", then each player's remaining score, the player to throw highlighted. */
export default function Scoreboard({
  player1Name,
  player2Name,
  player1Location,
  scores,
  matchAverages,
  legAverages,
  currentPlayer,
  winner,
  legs,
  legsWon,
  legStarter,
  showAverage,
}: ScoreboardProps) {
  const player1Flag = getFlag(player1Location);

  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <LegsWon count={legsWon.player1} label={`${player1Name} legs won`} />
        <p className="px-2 text-center text-sm font-semibold leading-tight">
          Best of
          <br />
          {legs}
        </p>
        <LegsWon count={legsWon.player2} label={`${player2Name} legs won`} />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <PlayerPanel
          name={player1Name}
          icon={player1Flag ? <span aria-hidden>{player1Flag}</span> : <User className="h-4 w-4 shrink-0" />}
          score={scores.player1}
          matchAverage={matchAverages.player1}
          legAverage={legAverages.player1}
          isCurrent={currentPlayer === "player1"}
          isWinner={winner === "player1"}
          isLegStarter={legStarter === "player1"}
          showAverage={showAverage}
        />
        <PlayerPanel
          name={player2Name}
          icon={<User className="h-4 w-4 shrink-0" />}
          score={scores.player2}
          matchAverage={matchAverages.player2}
          legAverage={legAverages.player2}
          isCurrent={currentPlayer === "player2"}
          isWinner={winner === "player2"}
          isLegStarter={legStarter === "player2"}
          showAverage={showAverage}
        />
      </div>
    </div>
  );
}

function LegsWon({ count, label }: { count: number; label: string }) {
  return (
    <div
      className="rounded-md bg-card py-1 text-center text-3xl font-bold tabular-nums shadow-sm"
      aria-label={`${label}: ${count}`}
    >
      {count}
    </div>
  );
}

interface PlayerPanelProps {
  name: string;
  icon: ReactNode;
  score: number;
  matchAverage: number;
  legAverage: number;
  isCurrent: boolean;
  isWinner: boolean;
  isLegStarter: boolean;
  showAverage: boolean;
}

function PlayerPanel({
  name,
  icon,
  score,
  matchAverage,
  legAverage,
  isCurrent,
  isWinner,
  isLegStarter,
  showAverage,
}: PlayerPanelProps) {
  const highlighted = isCurrent && !isWinner;

  return (
    <div
      className={cn(
        "flex min-w-0 flex-col items-center rounded-lg px-2 py-2 transition-colors duration-300",
        highlighted ? "bg-primary text-primary-foreground shadow-md" : "bg-card text-card-foreground",
        isWinner && "bg-yellow-400 text-yellow-950",
      )}
      aria-current={highlighted ? "true" : undefined}
    >
      <div className="flex w-full min-w-0 items-center justify-center gap-1.5 text-base font-semibold sm:text-lg">
        {icon}
        <span className="truncate">{name}</span>
        {isLegStarter && !isWinner && <Target className="h-4 w-4 shrink-0" aria-label="Threw first this leg" />}
        {isWinner && <Crown className="h-4 w-4 shrink-0" aria-label="Leg winner" />}
      </div>
      <p
        key={score}
        className="animate-in fade-in zoom-in-95 text-6xl font-black leading-none tracking-tighter tabular-nums duration-300 sm:text-7xl lg:text-8xl landscape:max-lg:text-5xl"
      >
        {score}
      </p>
      {showAverage && (
        <p className={cn("mt-1 text-xs tabular-nums", highlighted ? "opacity-80" : "text-muted-foreground")}>
          Avg {matchAverage.toFixed(1)} · Leg {legAverage.toFixed(1)}
        </p>
      )}
    </div>
  );
}
