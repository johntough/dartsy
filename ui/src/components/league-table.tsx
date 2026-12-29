"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { differenceText, placeText } from "@/lib/league-home";
import type { PlayedDivision, Standing } from "@/lib/league";
import { isDecidedByPlayOff } from "@/lib/play-offs";
import { cn } from "@/lib/utils";

interface LeagueTableProps {
  division: PlayedDivision;
  showsDetail: boolean;
  onShowDetail: (shows: boolean) => void;
}

interface Column {
  letters: string;
  name: string;
  text: (row: Standing) => string | number;
}

const PLAYED: Column[] = [
  { letters: "P", name: "Played", text: (row) => row.played },
  { letters: "W", name: "Won", text: (row) => row.won },
];
const DRAWN: Column = { letters: "D", name: "Drawn", text: (row) => row.drawn };
const LOST: Column = { letters: "L", name: "Lost", text: (row) => row.lost };
const GAMES: Column[] = [
  { letters: "GF", name: "Games for", text: (row) => row.gamesFor },
  { letters: "GA", name: "Games against", text: (row) => row.gamesAgainst },
  { letters: "GD", name: "Games difference", text: (row) => differenceText(row.gamesDifference) },
];

/**
 * A division's table (spec: leagues, D24-D26): the games columns and a key to the letters only with its detail shown. The
 * numbers then scroll sideways if they don't fit, and the teams stay put. No column for draws when there can't be any.
 */
export default function LeagueTable({ division, showsDetail, onShowDetail }: LeagueTableProps) {
  const { teams, standings, season } = division;
  const canDraw = season.rules.draw !== null;
  const columns = [...PLAYED, ...(canDraw ? [DRAWN] : []), LOST, ...(showsDetail ? GAMES : [])];
  const names = new Map(teams.map((team) => [team.teamId, team.name]));
  const Chevron = showsDetail ? ChevronUp : ChevronDown;
  // Solid, so that the numbers go beneath it.
  const stuck = "sticky z-10 bg-card";

  return (
    <>
      {/* Focusable once it can scroll, so that the arrow keys can scroll it. */}
      <div className="overflow-x-auto" {...(showsDetail && { tabIndex: 0, role: "region", "aria-label": "Table, with detail" })}>
        <table className="w-full text-base tabular-nums sm:text-lg">
          <thead>
            <tr className="border-b text-xs text-muted-foreground sm:text-base">
              <th scope="col" className={cn(stuck, "left-0 w-8 min-w-8 py-2 text-center font-medium sm:w-12 sm:min-w-12")}>
                <span aria-hidden>#</span>
                <span className="sr-only">Position</span>
              </th>
              <th scope="col" className={cn(stuck, "left-8 text-left font-medium sm:left-12")}>
                Team
              </th>
              {columns.map(({ letters, name }) => (
                <Heading key={letters} letters={letters} name={name} className="px-1.5 font-medium sm:px-3" />
              ))}
              <Heading letters="Pts" name="Points" className="pl-1.5 pr-2 font-semibold text-foreground sm:px-3" />
            </tr>
          </thead>
          <tbody>
            {standings.map((row) => (
              // A long word in a team's name breaks (wrap-anywhere), rather than widen the table past a small phone.
              <tr key={row.teamId} className="border-b last:border-0">
                <td className={cn(stuck, "left-0 py-3 text-center text-muted-foreground")}>{placeText(row)}</td>
                <th
                  scope="row"
                  className={cn(stuck, "left-8 py-3 pr-1 text-left font-semibold wrap-anywhere sm:left-12", showsDetail && "min-w-26 max-w-36 sm:max-w-none")}
                >
                  {names.get(row.teamId)}
                </th>
                {columns.map(({ letters, text }) => (
                  <td key={letters} className="whitespace-nowrap px-1.5 text-right sm:px-3">
                    {text(row)}
                  </td>
                ))}
                <td className="pl-1.5 pr-2 text-right font-bold text-primary sm:px-3 sm:text-xl">{row.points}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {isDecidedByPlayOff(division) && <p className="mt-2 px-2 text-sm text-muted-foreground">Teams level on points are in order of their play-off.</p>}
      {teams.map(({ teamId, name, removal }) => removal !== undefined && (
        <p key={teamId} className="mt-2 px-2 text-sm text-muted-foreground wrap-break-word">
          {name} left during the season. {removal === "void" ? "Its results are void." : "Its results still count."}
        </p>
      ))}
      <div className="mt-2 flex justify-center">
        <Button variant="ghost" className="h-11 text-base text-primary" aria-expanded={showsDetail} onClick={() => onShowDetail(!showsDetail)}>
          {showsDetail ? "Hide detail" : "View detail"}
          <Chevron aria-hidden />
        </Button>
      </div>
      {showsDetail && (
        <p className="mt-1 px-2 text-sm text-muted-foreground">
          P played, W won, {canDraw && "D drawn, "}L lost. GF, GA and GD: games for, against and difference. Teams level on points are
          separated by games difference, then by their matches against each other.
        </p>
      )}
    </>
  );
}

function Heading({ letters, name, className }: { letters: string; name: string; className: string }) {
  return (
    <th scope="col" className={cn("text-right", className)}>
      <span aria-hidden>{letters}</span>
      <span className="sr-only">{name}</span>
    </th>
  );
}
