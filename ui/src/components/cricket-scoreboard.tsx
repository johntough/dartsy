"use client";

import { X } from "lucide-react";
import { MARKS_TO_CLOSE, TARGETS, isDead, targetName, type Side, type Standing, type Thrower } from "@/lib/cricket";
import { cn } from "@/lib/utils";

interface CricketScoreboardProps {
  standing: Standing;
  /** The bot's name in its row, e.g. "Bot · L3". */
  botName: string;
  /** Who's to throw: their row has the primary outline. Null once the game is over. */
  toThrow: Thrower | null;
  className?: string;
}

/** A target's marks: blank, a slash, a cross, or closed (a filled circle with a cross; grey once dead). */
function Mark({ marks, dead }: { marks: number; dead: boolean }) {
  const words = marks >= MARKS_TO_CLOSE ? "closed" : marks === 0 ? "no marks" : marks === 1 ? "1 mark" : "2 marks";
  return (
    <span className="flex justify-center">
      <span className="sr-only">{words}</span>
      {marks >= MARKS_TO_CLOSE ? (
        <span
          aria-hidden
          className={cn(
            "flex h-7 w-7 items-center justify-center rounded-full",
            dead ? "bg-slate-400 text-white dark:bg-slate-500" : "bg-emerald-700 text-white dark:bg-emerald-400 dark:text-emerald-950",
          )}
        >
          <X className="h-4 w-4" strokeWidth={3} />
        </span>
      ) : (
        <span aria-hidden className="flex h-7 w-7 items-center justify-center rounded-full border-2 text-base font-extrabold">
          {marks === 1 ? "/" : marks === 2 ? "X" : ""}
        </span>
      )}
    </span>
  );
}

/**
 * The scoreboard (spec: cricket, Screens): a row each for the player and the bot, with their points and their marks
 * under the seven targets. A dead target's heading is struck through.
 */
export default function CricketScoreboard({ standing, botName, toThrow, className }: CricketScoreboardProps) {
  const rows: { thrower: Thrower; name: string; side: Side }[] = [
    { thrower: "player", name: "You", side: standing.player },
    { thrower: "bot", name: botName, side: standing.bot },
  ];
  return (
    <table className={cn("w-full table-fixed border-separate border-spacing-y-1 rounded-xl border bg-card px-2 pb-1 shadow-sm", className)}>
      <caption className="sr-only">Scoreboard</caption>
      <thead>
        <tr className="text-sm text-muted-foreground">
          <th scope="col" className="w-[4.5rem] pt-1.5 text-left font-normal">
            <span className="sr-only">Player</span>
          </th>
          {TARGETS.map((target) => (
            <th
              key={target}
              scope="col"
              className={cn("pt-1.5 text-center font-semibold", isDead(standing, target) && "line-through")}
            >
              {targetName(target)}
              {isDead(standing, target) && <span className="sr-only"> (dead)</span>}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(({ thrower, name, side }) => {
          const active = toThrow === thrower;
          return (
            <tr
              key={thrower}
              data-active={active}
              className={cn(
                "outline outline-2 -outline-offset-2 rounded-lg [&>*]:py-1",
                active ? "outline-primary" : "outline-transparent",
              )}
            >
              <th scope="row" className="pl-1.5 text-left font-normal">
                <span className="block text-sm font-semibold text-muted-foreground">
                  {name}
                  {active && <span className="sr-only"> (to throw)</span>}
                </span>
                <span className="block text-xl font-extrabold leading-tight tabular-nums">
                  {side.points}
                  <span className="sr-only"> points</span>
                </span>
              </th>
              {TARGETS.map((target) => (
                <td key={target}>
                  <Mark marks={side.marks[target]} dead={isDead(standing, target)} />
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
