import { formatPoints, formatScore, roundsOf, targetName } from "@/lib/bobs-27";
import { cn } from "@/lib/utils";

interface Bobs27RoundsProps {
  /** Darts that hit in each round played, double 1 first. */
  hits: readonly number[];
}

/** Each round played as a row of a table: its hits, its points and the score after it. For a game finished or in play. */
export default function Bobs27Rounds({ hits }: Bobs27RoundsProps) {
  return (
    <table className="w-full text-lg">
      <caption className="sr-only">Hits, points and score in each round</caption>
      <thead>
        <tr className="border-b text-sm text-muted-foreground">
          <th scope="col" className="py-2 text-left font-medium">
            Target
          </th>
          {["Hits", "Points", "Score"].map((heading) => (
            <th key={heading} scope="col" className="py-2 text-right font-medium">
              {heading}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y">
        {roundsOf(hits).map((round) => (
          <tr key={round.round}>
            <th scope="row" className="py-2 pl-1 text-left font-semibold">
              {targetName(round.round)}
            </th>
            <td className="py-2 text-right">{round.hits}</td>
            <td className={cn("py-2 text-right", round.points > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-300")}>
              {formatPoints(round.points)}
            </td>
            <td className="py-2 pr-1 text-right font-semibold">{formatScore(round.score)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
