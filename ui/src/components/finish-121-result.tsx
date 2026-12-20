"use client";

import PracticeResult, { type PracticeResultProps } from "@/components/practice-result";
import { formatAttempts, highestOf, isCompleted, type Finish121Game } from "@/lib/finish-121";

interface Finish121ResultProps extends Omit<PracticeResultProps, "title" | "children"> {
  game: Finish121Game;
}

/** The finished game (spec: 121-finish): the highest checkout, the attempts it took, and how many there were in all. */
export default function Finish121Result({ game, ...result }: Finish121ResultProps) {
  const highest = highestOf(game.attempts);
  return (
    <PracticeResult title={isCompleted(game.attempts) ? "Game complete!" : "Game finished"} {...result}>
      {highest === null ? (
        <p className="text-xl">No checkouts this time</p>
      ) : (
        <>
          <p className="text-xl">
            Highest checkout <span className="text-4xl font-bold">{highest.checkout}</span>
          </p>
          <p className="text-2xl font-bold text-primary">in {formatAttempts(highest.attempts)}</p>
        </>
      )}
      <p className="text-muted-foreground">{formatAttempts(game.attempts.length)} in all</p>
    </PracticeResult>
  );
}
