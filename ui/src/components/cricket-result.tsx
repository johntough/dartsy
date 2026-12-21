"use client";

import PracticeResult, { type PracticeResultProps } from "@/components/practice-result";
import { cricketBotLevel } from "@/lib/bot/cricket-levels";
import { closingOrder, formatMpr, mprOf, standingOf, targetName, winnerOf, type CricketGame } from "@/lib/cricket";

interface CricketResultProps extends Omit<PracticeResultProps, "title" | "eyebrow" | "children"> {
  game: CricketGame;
}

/**
 * The finished game (spec: cricket, D17): who won, the player's darts, marks per round and the points, and the order
 * they closed the targets in, as bars along their darts. Figures, pills and bars in the theme's primary; the MPR on the
 * personal-best green.
 */
export default function CricketResult({ game, ...result }: CricketResultProps) {
  const standing = standingOf(game);
  const { player, bot } = standing;
  const won = winnerOf(game) === "player";
  const level = cricketBotLevel(game.botLevel);
  const order = closingOrder(player);
  return (
    <PracticeResult eyebrow={won ? "Cricket · closed out" : "Cricket"} title={won ? "You won" : "The bot won"} {...result}>
      <p className="text-muted-foreground">
        In {player.darts} darts, against {level.label} bot (level {level.level})
      </p>
      <div className="grid grid-cols-2 gap-3 pt-2 text-left">
        <div className="rounded-lg bg-green-100 px-4 py-3 dark:bg-green-900/40">
          <p className="text-sm text-green-800 dark:text-green-200">Marks per round</p>
          <p className="text-3xl font-extrabold text-primary">{formatMpr(mprOf(player))}</p>
        </div>
        <div className="rounded-lg bg-secondary px-4 py-3">
          <p className="text-sm text-muted-foreground">Points</p>
          <p className="text-3xl font-extrabold text-primary">
            {player.points}
            <span className="text-lg font-semibold text-muted-foreground">
              <span aria-hidden> – </span>
              <span className="sr-only"> to </span>
              {bot.points}
            </span>
          </p>
        </div>
      </div>
      {order.length > 0 && (
        <section aria-labelledby="closing-order" className="flex flex-col gap-2 pt-2 text-left">
          <h2 id="closing-order" className="text-base font-bold">
            Closing order
          </h2>
          <ol className="flex flex-col gap-2">
            {order.map(({ target, dart }) => (
              <li key={target} className="grid grid-cols-[3rem_minmax(0,1fr)_4rem] items-center gap-3">
                <span className="flex h-7 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
                  {targetName(target)}
                </span>
                <span className="h-2.5 rounded-full bg-secondary" aria-hidden>
                  <span className="block h-2.5 rounded-full bg-primary" style={{ width: `${Math.round((dart / player.darts) * 100)}%` }} />
                </span>
                <span className="text-right text-sm text-muted-foreground">dart {dart}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </PracticeResult>
  );
}
