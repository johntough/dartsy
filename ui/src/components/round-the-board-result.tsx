"use client";

import PracticeResult, { type PracticeResultProps } from "@/components/practice-result";
import { successRate, totalDarts, type RoundTheBoardGame } from "@/lib/round-the-board";

interface RoundTheBoardResultProps extends Omit<PracticeResultProps, "title" | "children"> {
  game: RoundTheBoardGame;
}

/** The finished game (spec: round-the-board, D16): how many darts it took, and the success rate. */
export default function RoundTheBoardResult({ game, ...result }: RoundTheBoardResultProps) {
  return (
    <PracticeResult title="Round complete!" {...result}>
      <p className="text-xl">
        Finished in <span className="text-4xl font-bold">{totalDarts(game)}</span> darts
      </p>
      <p className="text-xl">
        <span className="text-4xl font-bold">{successRate(game)}</span> success rate
      </p>
    </PracticeResult>
  );
}
