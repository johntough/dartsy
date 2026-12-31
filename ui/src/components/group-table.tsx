import type { ReactNode } from "react";
import { differenceText, placeText } from "@/lib/league-home";
import type { Group, GroupRow } from "@/lib/tournament";
import { averageText, tableNotes } from "@/lib/tournament-groups";
import { cn } from "@/lib/utils";

const COLUMNS: { letters: string; name: string; text: (row: GroupRow) => string | number }[] = [
  { letters: "Avg", name: "3-dart average", text: averageText },
  { letters: "W", name: "Won", text: (row) => row.won },
  { letters: "L", name: "Lost", text: (row) => row.lost },
  { letters: "LD", name: "Leg difference", text: (row) => differenceText(row.legDifference) },
];

/**
 * A group's table (spec: group-tournaments, D16, D27), as a league's looks. It all fits the smallest phone, a long name
 * taking more lines. The places that go through have a bar beside them, and say so to a screen reader.
 */
export default function GroupTable({ group, labelledBy }: { group: Group; labelledBy: string }) {
  return (
    <>
      <table aria-labelledby={labelledBy} className="w-full text-sm tabular-nums sm:text-lg">
        <thead>
          <tr className="border-b text-xs text-muted-foreground sm:text-base">
            <Heading letters="#" name="Position" className="w-8 py-2 text-center font-medium sm:w-12" />
            <th scope="col" className="text-left font-medium">
              Player
            </th>
            {COLUMNS.map(({ letters, name }) => (
              <Heading key={letters} letters={letters} name={name} className="px-1 text-right font-medium sm:px-3" />
            ))}
            <Heading letters="Pts" name="Points" className="pl-1 pr-2 text-right font-semibold text-foreground sm:px-3" />
          </tr>
        </thead>
        <tbody>
          {group.table.map((row) => (
            <tr key={row.seat} className="border-b last:border-0">
              <td className={cn("border-l-4 py-3 text-center text-muted-foreground", row.isThrough ? "border-l-primary" : "border-l-transparent")}>
                {placeText(row)}
              </td>
              <th scope="row" className="py-3 pr-1 text-left font-semibold wrap-anywhere">
                {row.name}
                {row.isThrough && <span className="sr-only">, in a place that goes through</span>}
              </th>
              {COLUMNS.map(({ letters, text }) => (
                <td key={letters} className="whitespace-nowrap px-1 text-right sm:px-3">
                  {text(row)}
                </td>
              ))}
              <td className="pl-1 pr-2 text-right font-bold text-primary sm:px-3 sm:text-xl">{row.points}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {tableNotes(group).map((note) => (
        <p key={note} className="mt-2 px-2 text-sm text-muted-foreground wrap-break-word">
          {note}
        </p>
      ))}
    </>
  );
}

/** What the table's letters and bars mean. */
export function GroupTableKey({ advancing }: { advancing: number }): ReactNode {
  return (
    <p className="px-2 text-sm text-muted-foreground">
      The top {advancing === 1 ? "player goes" : `${advancing} go`} through, marked with a bar. Avg 3-dart average, W won, L lost, LD leg
      difference. Players level on points are separated by leg difference, then their matches against each other, then average.
    </p>
  );
}

function Heading({ letters, name, className }: { letters: string; name: string; className: string }) {
  return (
    <th scope="col" className={className}>
      <span aria-hidden>{letters}</span>
      <span className="sr-only">{name}</span>
    </th>
  );
}
