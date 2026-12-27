"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { placeText } from "@/lib/league-home";
import type { PlayedDivision } from "@/lib/league";

/** How many of each are shown at first (spec: leagues, D30). */
const TOP = 10;

interface Row {
  position: number;
  isShared: boolean;
  teamId: string;
  player: string;
  value: number;
}

/** A division's most 180s, highest finishes and best legs. */
export default function LeagueStats({ division: { stats, teams } }: { division: PlayedDivision }) {
  const lists: { title: string; rows: Row[] }[] = [
    { title: "Most 180s", rows: stats.most180s.map((row) => ({ ...row, value: row.count })) },
    { title: "Highest finishes", rows: stats.highestCheckouts.map((row) => ({ ...row, value: row.score })) },
    { title: "Best legs (darts)", rows: stats.bestLegs.map((row) => ({ ...row, value: row.darts })) },
  ];
  if (lists.every(({ rows }) => rows.length === 0)) {
    return <p className="py-8 text-center text-lg text-muted-foreground">No 180s, high checkouts or best legs yet.</p>;
  }
  const names = new Map(teams.map((team) => [team.teamId, team.name]));
  return (
    <div className="space-y-5">
      {lists.map(({ title, rows }) => (
        <StatList key={title} title={title} rows={rows} nameOf={(teamId) => names.get(teamId)!} />
      ))}
    </div>
  );
}

function StatList({ title, rows, nameOf }: { title: string; rows: Row[]; nameOf: (teamId: string) => string }) {
  const [showsAll, setShowsAll] = useState(false);
  return (
    <section aria-label={title}>
      <h3 className="px-1 pb-1 text-lg font-semibold">{title}</h3>
      {rows.length === 0 ? (
        <p className="px-1 text-muted-foreground">None yet.</p>
      ) : (
        // Said as they're shown: a shared position isn't the list's own number.
        <ul className="divide-y rounded-md border">
          {(showsAll ? rows : rows.slice(0, TOP)).map((row, index) => (
            <li key={index} className="flex min-h-12 items-center gap-3 px-3 py-1.5">
              <span className="w-8 shrink-0 text-muted-foreground">{placeText(row)}</span>
              <span className="min-w-0 flex-1 wrap-break-word">
                <span className="font-semibold">{row.player}</span> <span className="text-sm text-muted-foreground">{nameOf(row.teamId)}</span>
              </span>
              <span className="text-xl font-bold tabular-nums text-primary">{row.value}</span>
            </li>
          ))}
        </ul>
      )}
      {rows.length > TOP && (
        <Button variant="ghost" className="mt-1 h-11 w-full text-base text-primary" onClick={() => setShowsAll(!showsAll)}>
          {showsAll ? `Show the top ${TOP}` : `Show all ${rows.length}`}
        </Button>
      )}
    </section>
  );
}
