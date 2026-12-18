"use client";

import { useState, type ReactNode } from "react";
import { Bot, Crown, Target, User } from "lucide-react";
import type { GameAverages, Player } from "@/hooks/use-scorer";
import { ALL_COUNTRIES } from "@/lib/countries";
import { cn } from "@/lib/utils";
import FirstThrowerDialog from "./first-thrower-dialog";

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
  /** Player 2 is a bot. */
  player2IsBot?: boolean;
  /** Player 2 (the bot) is throwing now: its panel flashes gently. */
  player2IsThrowing?: boolean;
  /**
   * Given until the match begins: tapping the player not throwing first asks to make them throw first, and this is
   * called once that's confirmed.
   */
  onChooseFirstThrower?: (player: Player) => void;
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
  player2IsBot = false,
  player2IsThrowing = false,
  onChooseFirstThrower,
}: ScoreboardProps) {
  const player1Flag = getFlag(player1Location);
  // Kept after the dialog closes, so its title doesn't change while it fades out.
  const [proposal, setProposal] = useState<{ player: Player; open: boolean } | null>(null);
  const names = { player1: player1Name, player2: player2Name };
  // Only the player not throwing first can be chosen: the other already is.
  const proposeIfChoosable = (player: Player) =>
    onChooseFirstThrower && legStarter !== player ? () => setProposal({ player, open: true }) : undefined;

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
          onSelect={proposeIfChoosable("player1")}
        />
        <PlayerPanel
          name={player2Name}
          icon={player2IsBot ? <Bot className="h-4 w-4 shrink-0" aria-label="Bot" /> : <User className="h-4 w-4 shrink-0" />}
          score={scores.player2}
          matchAverage={matchAverages.player2}
          legAverage={legAverages.player2}
          isCurrent={currentPlayer === "player2"}
          isWinner={winner === "player2"}
          isLegStarter={legStarter === "player2"}
          showAverage={showAverage}
          isThrowing={player2IsThrowing}
          onSelect={proposeIfChoosable("player2")}
        />
      </div>
      <FirstThrowerDialog
        open={proposal?.open ?? false}
        playerName={proposal ? names[proposal.player] : ""}
        onConfirm={() => proposal && onChooseFirstThrower?.(proposal.player)}
        onClose={() => setProposal(prev => prev && { ...prev, open: false })}
      />
    </div>
  );
}

function LegsWon({ count, label }: { count: number; label: string }) {
  return (
    <div
      className="rounded-md bg-card py-1 text-center text-3xl font-bold tabular-nums shadow-xs"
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
  isThrowing?: boolean;
  /** Tapping the panel makes this player throw first (asking first). */
  onSelect?: () => void;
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
  isThrowing = false,
  onSelect,
}: PlayerPanelProps) {
  const highlighted = isCurrent && !isWinner;
  return (
    <div
      className={cn(
        // The highlight switches instantly: a colour fade left the previous thrower's panel half-lit while the bot's
        // turn began, which looked like a flash back to them.
        "relative flex min-w-0 flex-col items-center rounded-lg px-2 py-2",
        highlighted ? "bg-primary text-primary-foreground shadow-md" : "bg-card text-card-foreground",
        isWinner && "bg-yellow-400 text-yellow-950",
        isThrowing && "animate-throwing motion-reduce:animate-none",
        onSelect && "has-[button:hover]:ring-2 has-[button:hover]:ring-primary/50 has-[button:focus-visible]:ring-2 has-[button:focus-visible]:ring-ring",
      )}
      aria-current={highlighted ? "true" : undefined}
    >
      {onSelect && (
        // Over the whole panel, so tapping anywhere on it chooses this player.
        <button
          type="button"
          onClick={onSelect}
          aria-label={`Make ${name} throw first`}
          className="absolute inset-0 z-10 rounded-lg focus-visible:outline-hidden"
        />
      )}
      <div className="flex w-full min-w-0 items-center justify-center gap-1.5 text-base font-semibold sm:text-lg">
        {icon}
        <span className="truncate">{name}</span>
        {isLegStarter && !isWinner && <Target className="h-4 w-4 shrink-0" aria-label="Throws first this leg" />}
        {isWinner && <Crown className="h-4 w-4 shrink-0" aria-label="Leg winner" />}
      </div>
      <p
        key={score}
        className="animate-in fade-in zoom-in-95 transition-none text-6xl font-black leading-none tracking-tighter tabular-nums duration-300 sm:text-7xl lg:text-8xl landscape:max-lg:text-5xl"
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
