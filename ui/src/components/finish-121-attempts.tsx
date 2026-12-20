import { MISSED, formatResult, targetsOf } from "@/lib/finish-121";
import { cn } from "@/lib/utils";

interface Finish121AttemptsProps {
  /** How each attempt went, in order. */
  attempts: readonly number[];
}

/** Each attempt as a row of a table: its target and how it went. For a game finished or in play. */
export default function Finish121Attempts({ attempts }: Finish121AttemptsProps) {
  return (
    <table className="w-full text-lg">
      <caption className="sr-only">Target and result of each attempt</caption>
      <thead>
        <tr className="border-b text-sm text-muted-foreground">
          <th scope="col" className="py-2 text-left font-medium">
            Attempt
          </th>
          {["Target", "Result"].map((heading) => (
            <th key={heading} scope="col" className="py-2 text-right font-medium">
              {heading}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y">
        {targetsOf(attempts).map((target, index) => (
          <tr key={index}>
            <th scope="row" className="py-2 pl-1 text-left font-semibold">
              {index + 1}
            </th>
            <td className="py-2 text-right font-semibold">{target}</td>
            <td className={cn("py-2 pr-1 text-right", attempts[index] === MISSED ? "text-red-700 dark:text-red-300" : "text-emerald-700 dark:text-emerald-400")}>
              {formatResult(attempts[index]!)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
