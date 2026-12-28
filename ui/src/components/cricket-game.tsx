"use client";

import { useState } from "react";
import { ArrowLeft, Undo2 } from "lucide-react";
import BotThrow from "@/components/bot-throw";
import CricketBoard from "@/components/cricket-board";
import CricketDartChoice from "@/components/cricket-dart-choice";
import CricketScoreboard from "@/components/cricket-scoreboard";
import CricketVisits from "@/components/cricket-visits";
import PracticeMenu from "@/components/practice-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useBotTurn } from "@/hooks/use-cricket";
import { useHeadingFocus } from "@/hooks/use-heading-focus";
import { cricketBotLevel } from "@/lib/bot/cricket-levels";
import {
  DARTS_PER_VISIT,
  MAX_ROUNDS,
  MISS,
  canThrow,
  canUndo,
  dartLabel,
  effectOf,
  enterDart,
  hitOf,
  isFinished,
  shownDarts,
  standingOf,
  targetName,
  throwerOf,
  toThrow,
  type CricketGame as Game,
  type CricketTarget,
} from "@/lib/cricket";
import { cn } from "@/lib/utils";

interface CricketGameProps {
  game: Game;
  onEnterDart: (dart: string) => void;
  onBotVisit: (darts: readonly string[]) => void;
  onUndo: () => void;
  onEndGame: () => void;
  onLogout: () => void;
}

/** A dart by name, for the question before a winning dart: "Treble 20", "Outer bull", "Bullseye". */
export function dartName(dart: string): string {
  const hit = hitOf(dart);
  if (hit === null) return "Miss";
  if (hit.target === 25) return hit.marks === 2 ? "Bullseye" : "Outer bull";
  return `${["Single", "Double", "Treble"][hit.marks - 1]} ${hit.target}`;
}

/**
 * Cricket in play (spec: cricket, Screens): the scoreboard, the board to tap, the visit so far, and Undo and Miss. The bot
 * takes its turn by itself (useBotTurn). A dart that would win asks first, as a finished game is saved at once (D14).
 * On a phone it's one column; on a tablet in landscape, the scoreboard and the visit are beside the board.
 */
export default function CricketGame({ game, onEnterDart, onBotVisit, onUndo, onEndGame, onLogout }: CricketGameProps) {
  const [isHistoryVisible, setIsHistoryVisible] = useState(false);
  useHeadingFocus(isHistoryVisible);
  const [choosing, setChoosing] = useState<CricketTarget | null>(null);
  const [winningDart, setWinningDart] = useState<string | null>(null);
  const { isBotsTurn, isThrowing, botDarts } = useBotTurn(game, onBotVisit);

  if (isHistoryVisible) {
    return <GameSoFar game={game} onBack={() => setIsHistoryVisible(false)} />;
  }

  const standing = standingOf(game);
  const level = cricketBotLevel(game.botLevel);
  const isFull = !canThrow(game) && !isFinished(game);
  const canEnter = !isBotsTurn && !isFull;
  const shown = botDarts !== null ? { thrower: "bot" as const, darts: botDarts } : shownDarts(game);
  // The player's visit in progress: the darts they've thrown in it, if it's theirs and not over.
  const last = game.visits[game.visits.length - 1];
  const lastIsPlayers = last !== undefined && throwerOf(game.firstThrower, game.visits.length - 1) === "player";
  const visit = !isBotsTurn ? (lastIsPlayers && last.length < DARTS_PER_VISIT ? last : []) : (shown?.darts ?? []);

  const enter = (dart: string) => {
    setChoosing(null);
    if (isFinished(enterDart(game, dart))) setWinningDart(dart);
    else onEnterDart(dart);
  };
  // The latest visit with a dart in it, dart by dart, and the points: said to a screen reader.
  const said =
    last === undefined || last.length === 0
      ? ""
      : `${lastIsPlayers ? "You" : "The bot"} threw ${last.map(dartName).join(", ")}. Points: you ${standing.player.points}, bot ${standing.bot.points}.`;
  const winning = winningDart === null ? null : effectOf(standing, "player", winningDart);

  return (
    <main className="flex min-h-[100dvh] w-full max-w-5xl flex-col gap-2 p-3 sm:gap-3 sm:p-4">
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {said}
      </p>
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold leading-tight">Cricket</h1>
          <p className="text-sm text-muted-foreground">
            Against {level.label} bot · level {level.level}
          </p>
        </div>
        <PracticeMenu game="Cricket" onShowHistory={() => setIsHistoryVisible(true)} onEndGame={onEndGame} onLogout={onLogout} />
      </div>

      <div className="flex flex-1 flex-col gap-2 sm:gap-3 md:landscape:grid md:landscape:grid-cols-2 md:landscape:items-center md:landscape:gap-6">
        <div className="contents md:landscape:flex md:landscape:flex-col md:landscape:gap-4">
          <CricketScoreboard
            className="order-1"
            standing={standing}
            botName={`Bot · L${level.level}`}
            toThrow={isFinished(game) ? null : toThrow(game)}
          />

          <section
            className="order-3 grid grid-cols-[7.5rem_repeat(3,minmax(0,1fr))] items-center gap-2"
            aria-label={isBotsTurn ? "The bot's visit" : "Your visit"}
          >
            {isBotsTurn ? <BotThrow isThrowing={isThrowing} /> : <span className="text-sm text-muted-foreground">Your visit</span>}
            {Array.from({ length: DARTS_PER_VISIT }, (_, index) => {
              const dart = visit[index];
              const isNext = !isBotsTurn && index === visit.length;
              return (
                <span
                  key={index}
                  className={cn(
                    "flex h-10 items-center justify-center rounded-lg border-2 text-base",
                    dart !== undefined
                      ? "border-secondary bg-secondary font-bold"
                      : isNext
                        ? "border-primary text-sm text-muted-foreground"
                        : "border-dashed text-sm text-muted-foreground",
                  )}
                >
                  {dart !== undefined ? dartLabel(dart) : isBotsTurn ? "" : `Dart ${index + 1}`}
                </span>
              );
            })}
          </section>

          {isFull && (
            <p className="order-4 text-center text-sm text-muted-foreground">
              That&apos;s {MAX_ROUNDS} rounds each, the most a game can have. Undo, or end the game from the menu.
            </p>
          )}

          <div className="order-5 grid grid-cols-2 gap-3">
            <Button variant="outline" className="h-12 text-base" onClick={onUndo} disabled={!canUndo(game)}>
              <Undo2 />
              Undo
            </Button>
            <Button
              className="h-12 bg-red-700 text-base font-bold text-white hover:bg-red-800"
              onClick={() => enter(MISS)}
              disabled={!canEnter}
            >
              Miss
            </Button>
          </div>
        </div>

        <div className="order-2 flex justify-center">
          <CricketBoard
            className="aspect-square w-full max-w-[min(100%,26rem,calc(100dvh-23rem))] md:landscape:max-w-[min(100%,calc(100dvh-8rem))]"
            standing={standing}
            darts={shown}
            canTap={canEnter}
            selected={choosing}
            onSelect={setChoosing}
          />
        </div>
      </div>

      <CricketDartChoice target={choosing} standing={standing} onChoose={enter} onCancel={() => setChoosing(null)} />

      <AlertDialog open={winningDart !== null} onOpenChange={(isOpen) => !isOpen && setWinningDart(null)}>
        {winningDart !== null && (
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{dartName(winningDart)}?</AlertDialogTitle>
              <AlertDialogDescription>
                {winning?.closes
                  ? `That closes ${targetName(winning.target)} and wins the game.`
                  : `That scores ${winning?.points ?? 0} and wins the game.`}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="gap-2">
              <AlertDialogCancel className="h-12">Go back</AlertDialogCancel>
              <AlertDialogAction className="h-12" onClick={() => onEnterDart(winningDart)}>
                Win the game
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </main>
  );
}

/** The game in play, visit by visit. Back returns to the game as it was. */
function GameSoFar({ game, onBack }: { game: Game; onBack: () => void }) {
  return (
    <main className="flex min-h-[100dvh] w-full max-w-xl flex-col gap-4 p-4">
      <h1 className="text-2xl font-bold">Game History</h1>
      {game.visits.length === 0 ? (
        <p className="py-8 text-center text-lg text-muted-foreground">No darts yet.</p>
      ) : (
        <CricketVisits firstThrower={game.firstThrower} visits={game.visits} />
      )}
      <div className="flex justify-center pb-2 pt-4">
        <Button onClick={onBack} className="h-14 px-8 text-lg">
          <ArrowLeft className="mr-2 h-5 w-5" />
          Back to Game
        </Button>
      </div>
    </main>
  );
}
