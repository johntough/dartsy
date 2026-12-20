"use client";

import PracticeResult, { type PracticeResultProps } from "@/components/practice-result";
import { DARTS_PER_ROUND, formatScore, gradeOf, isBust, scoreOf, targetName, totalHits, type Bobs27Game } from "@/lib/bobs-27";

interface Bobs27ResultProps extends Omit<PracticeResultProps, "title" | "children"> {
  game: Bobs27Game;
}

/** The finished game (spec: bobs-27): the score, its grade, the darts that hit and, after a bust, where it ended. */
export default function Bobs27Result({ game, ...result }: Bobs27ResultProps) {
  const score = scoreOf(game.hits);
  const bust = isBust(score);
  return (
    <PracticeResult title={bust ? "Bust!" : "Game complete!"} {...result}>
      <p className="text-xl">
        You scored <span className="text-4xl font-bold">{formatScore(score)}</span>
      </p>
      <p className="text-3xl font-bold text-primary">{gradeOf(score)}</p>
      <p className="text-muted-foreground">
        {totalHits(game.hits)} of {game.hits.length * DARTS_PER_ROUND} darts hit
        {bust && `, out at ${targetName(game.hits.length).toLowerCase()}`}
      </p>
    </PracticeResult>
  );
}
