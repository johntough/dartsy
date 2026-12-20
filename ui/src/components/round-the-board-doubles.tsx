import { cn } from "@/lib/utils";
import { percentage } from "@/lib/round-the-board";

interface RoundTheBoardDoublesProps {
  /** Darts thrown at each double hit, double 1 first. */
  completed: number[];
  /** In a game still being played: the misses so far at the double being aimed at, the one after the last hit. */
  current?: number;
}

/**
 * Each double as a row of a table: its darts and success rate (1 hit in its darts). Shared by a finished game in the
 * Round the Board history and the game in play, which also has the double being aimed at, marked as in progress.
 */
export default function RoundTheBoardDoubles({ completed, current }: RoundTheBoardDoublesProps) {
  return (
    <table className="w-full text-lg">
      <caption className="sr-only">Darts and success rate at each double</caption>
      <thead>
        <tr className="border-b text-sm text-muted-foreground">
          <th scope="col" className="py-2 text-left font-medium">
            Double
          </th>
          <th scope="col" className="py-2 text-right font-medium">
            Darts
          </th>
          <th scope="col" className="py-2 text-right font-medium">
            Success
          </th>
        </tr>
      </thead>
      <tbody className="divide-y">
        {completed.map((darts, index) => (
          <Row key={index} double={index + 1} darts={darts} success={percentage(1, darts)} />
        ))}
        {current !== undefined && (
          <Row double={completed.length + 1} darts={current} success="Throwing" isCurrent />
        )}
      </tbody>
    </table>
  );
}

interface RowProps {
  double: number;
  darts: number;
  success: string;
  isCurrent?: boolean;
}

function Row({ double, darts, success, isCurrent = false }: RowProps) {
  return (
    <tr className={cn(isCurrent && "bg-amber-100 dark:bg-amber-300/15")} aria-current={isCurrent ? "step" : undefined}>
      <th scope="row" className="py-2 pl-1 text-left font-semibold">
        D{double}
      </th>
      <td className="py-2 text-right">{darts}</td>
      <td className={cn("py-2 pr-1 text-right font-semibold", isCurrent && "text-base font-medium")}>{success}</td>
    </tr>
  );
}
