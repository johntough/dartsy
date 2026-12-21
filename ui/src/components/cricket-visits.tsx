"use client";

import { dartLabel, throwerOf, type Thrower } from "@/lib/cricket";

/** A game's visits, round by round: the player's and the bot's side by side, in the order they threw. */
export default function CricketVisits({ firstThrower, visits }: { firstThrower: Thrower; visits: readonly (readonly string[])[] }) {
  const rounds: { round: number; player?: readonly string[]; bot?: readonly string[] }[] = [];
  visits.forEach((visit, index) => {
    const round = Math.floor(index / 2);
    rounds[round] ??= { round: round + 1 };
    rounds[round][throwerOf(firstThrower, index)] = visit;
  });
  const first = firstThrower === "player" ? (["player", "You"] as const) : (["bot", "Bot"] as const);
  const second = firstThrower === "player" ? (["bot", "Bot"] as const) : (["player", "You"] as const);
  const darts = (visit?: readonly string[]) => (visit === undefined ? "" : visit.map(dartLabel).join("  "));
  return (
    <table className="w-full text-left text-base">
      <thead>
        <tr className="border-b text-sm text-muted-foreground">
          <th scope="col" className="w-16 py-2 font-normal">
            Round
          </th>
          <th scope="col" className="py-2 font-normal">
            {first[1]}
          </th>
          <th scope="col" className="py-2 font-normal">
            {second[1]}
          </th>
        </tr>
      </thead>
      <tbody>
        {rounds.map((round) => (
          <tr key={round.round} className="border-b last:border-0">
            <td className="py-2 tabular-nums text-muted-foreground">{round.round}</td>
            <td className="py-2 font-semibold">{darts(round[first[0]])}</td>
            <td className="py-2 font-semibold">{darts(round[second[0]])}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
