"use client";

import { useState } from "react";
import { ArrowLeft, Undo2 } from "lucide-react";
import Dartboard from "@/components/dartboard";
import PracticeMenu from "@/components/practice-menu";
import RoundTheBoardDoubles from "@/components/round-the-board-doubles";
import { Button } from "@/components/ui/button";
import { useHeadingFocus } from "@/hooks/use-heading-focus";
import {
  DOUBLES,
  MAX_DARTS_PER_DOUBLE,
  canMiss,
  canUndo,
  percentage,
  targetDouble,
  totalDarts,
  type RoundTheBoardGame as Game,
} from "@/lib/round-the-board";

interface RoundTheBoardGameProps {
  game: Game;
  onMiss: () => void;
  onHit: () => void;
  onUndo: () => void;
  onEndGame: () => void;
  onLogout: () => void;
}

/**
 * Round the Board in play (spec: round-the-board, D14, D15): the board with the target double lit, the darts so far,
 * and a button for each dart, Miss or Hit, with Undo for a mistap. As in a match, there's no header: the game's
 * history so far, End Game and Logout are in the menu, and the last two ask first.
 */
export default function RoundTheBoardGame({ game, onMiss, onHit, onUndo, onEndGame, onLogout }: RoundTheBoardGameProps) {
  const [isHistoryVisible, setIsHistoryVisible] = useState(false);
  useHeadingFocus(isHistoryVisible);
  const target = targetDouble(game);
  const atLimit = target !== null && !canMiss(game);

  if (isHistoryVisible) {
    return <GameSoFar game={game} onBack={() => setIsHistoryVisible(false)} />;
  }

  return (
    <main className="flex h-[100dvh] w-full max-w-xl flex-col gap-3 overflow-hidden p-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold">Round The Board</h1>
        <PracticeMenu
          game="Round the Board"
          onShowHistory={() => setIsHistoryVisible(true)}
          onEndGame={onEndGame}
          onLogout={onLogout}
        />
      </div>

      <div className="text-center">
        {/* Announced as the target moves on, for screen readers. */}
        <p className="text-3xl font-bold" aria-live="polite">
          Double {target}
        </p>
        <dl className="mt-1 flex justify-center gap-6 text-muted-foreground">
          <div className="flex gap-1">
            <dt>Darts:</dt>
            <dd className="font-semibold text-foreground">{totalDarts(game)}</dd>
          </div>
          <div className="flex gap-1" aria-live="polite" aria-atomic="true">
            <dt>At this double:</dt>
            <dd className="font-semibold text-foreground">{game.current}</dd>
          </div>
          <div className="flex gap-1">
            <dt>Hit:</dt>
            <dd className="font-semibold text-foreground">
              {game.completed.length}/{DOUBLES}
            </dd>
          </div>
        </dl>
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center">
        <Dartboard target={target} doublesHit={game.completed.length} className="h-full max-h-full w-full max-w-full" />
      </div>

      {atLimit && (
        <p className="text-center text-sm text-muted-foreground" role="status">
          That&apos;s {MAX_DARTS_PER_DOUBLE - 1} misses at this double: the next dart has to be the hit.
        </p>
      )}

      <div className="flex flex-col gap-2">
        <Button variant="outline" className="h-11 self-center px-6 text-base" onClick={onUndo} disabled={!canUndo(game)}>
          <Undo2 />
          Undo
        </Button>
        <div className="grid grid-cols-2 gap-3">
          <Button
            className="h-20 bg-red-600 text-2xl font-bold text-white hover:bg-red-700"
            onClick={onMiss}
            disabled={!canMiss(game)}
          >
            Miss
          </Button>
          <Button className="h-20 bg-emerald-600 text-2xl font-bold text-white hover:bg-emerald-700" onClick={onHit}>
            Hit
          </Button>
        </div>
      </div>
    </main>
  );
}

/**
 * The game in play, double by double: each double hit so far with its darts and success rate, then the one being
 * aimed at, with the misses at it so far. Back returns to the game as it was.
 */
function GameSoFar({ game, onBack }: { game: Game; onBack: () => void }) {
  const darts = totalDarts(game);
  return (
    <main className="flex min-h-[100dvh] w-full max-w-xl flex-col gap-4 p-4">
      <h1 className="text-2xl font-bold">Game History</h1>
      <p className="text-center text-lg">
        <span className="font-bold">{darts}</span> darts so far,{" "}
        <span className="font-bold">{percentage(game.completed.length, darts)}</span> success rate
      </p>
      <RoundTheBoardDoubles completed={game.completed} current={game.current} />
      <div className="flex justify-center pb-2 pt-4">
        <Button onClick={onBack} className="h-14 px-8 text-lg">
          <ArrowLeft className="mr-2 h-5 w-5" />
          Back to Game
        </Button>
      </div>
    </main>
  );
}
