"use client";

import type { ReactNode } from "react";
import { CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import { calendarDate, dayNote, matchDate, playedDays, unplayedDays } from "@/lib/league-home";
import type { Fixture, PlayedDivision } from "@/lib/league";
import { cn } from "@/lib/utils";

interface LeagueMatchesProps {
  division: PlayedDivision;
  /** Opens a match to enter or correct its result: for administrators, while the season is live. */
  onEnter?: (fixture: Fixture) => void;
}

/** Matches still to be played, soonest first (spec: leagues, D45). An overdue one stays at the top until it's scored. */
export function LeagueFixtures({ division, onEnter }: LeagueMatchesProps) {
  const { status } = division.season;
  const days = unplayedDays(division);
  const today = calendarDate(new Date());
  if (days.length === 0) return <Empty>{division.fixtures.length === 0 ? "No fixtures yet." : "Every match has been played."}</Empty>;
  return (
    <div className="space-y-4">
      {status === "complete" && <p className="px-1 text-muted-foreground">These matches weren&apos;t played.</p>}
      {days.map(({ date, fixtures }) => (
        <Day key={date} date={date} today={today} note={status === "live" ? dayNote(date, days, today) : null}>
          {fixtures.map((fixture) => (
            <Match key={fixture.fixtureId} division={division} fixture={fixture}>
              {(match) =>
                onEnter === undefined ? (
                  <span className="text-center text-muted-foreground">v</span>
                ) : (
                  <Button variant="outline" className="h-11 w-16 px-0 text-sm" aria-label={`Enter result: ${match}`} onClick={() => onEnter(fixture)}>
                    Enter
                  </Button>
                )
              }
            </Match>
          ))}
        </Day>
      ))}
    </div>
  );
}

/** Matches with a score, latest first. An administrator selects one to correct it. */
export function LeagueResults({ division, onEnter }: LeagueMatchesProps) {
  const days = playedDays(division);
  const today = calendarDate(new Date());
  if (days.length === 0) return <Empty>No results yet.</Empty>;
  return (
    <div className="space-y-4">
      {onEnter !== undefined && <p className="px-1 text-sm text-muted-foreground">Select a score to correct it.</p>}
      {days.map(({ date, matches }) => (
        <Day key={date} date={date} today={today}>
          {matches.map(({ fixture, result: { score } }) => (
            <Match key={fixture.fixtureId} division={division} fixture={fixture} winner={Math.sign(score.home - score.away)}>
              {(match) => {
                const text = `${score.home} – ${score.away}`;
                const look = "w-18 rounded-md bg-muted text-center text-base font-bold tabular-nums";
                return onEnter === undefined ? (
                  <span className={cn(look, "py-1.5")}>{text}</span>
                ) : (
                  <Button
                    variant="outline"
                    className={cn(look, "h-11 border-transparent px-0 hover:border-border")}
                    aria-label={`${text}, change result: ${match}`}
                    onClick={() => onEnter(fixture)}
                  >
                    {text}
                  </Button>
                );
              }}
            </Match>
          ))}
        </Day>
      ))}
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="py-8 text-center text-lg text-muted-foreground">{children}</p>;
}

function Day({ date, today, note = null, children }: { date: string; today: string; note?: "Overdue" | "Next" | null; children: ReactNode }) {
  const text = matchDate(date, today);
  return (
    <section aria-label={text}>
      <h3 className="flex items-center gap-2 px-1 pb-1 font-semibold">
        <CalendarDays aria-hidden className="h-4 w-4 text-primary" />
        {text}
        {note !== null && (
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-xs",
              note === "Next" ? "bg-muted" : "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
            )}
          >
            {note}
          </span>
        )}
      </h3>
      <ul className="divide-y rounded-md border">{children}</ul>
    </section>
  );
}

interface MatchProps {
  division: PlayedDivision;
  fixture: Fixture;
  /** Whose name is bold: 1 for the home team, -1 for the away team, 0 for neither. */
  winner?: number;
  /** Between the teams, given the match's name. */
  children: (match: string) => ReactNode;
}

function Match({ division, fixture, winner = 0, children }: MatchProps) {
  const nameOf = (teamId: string) => division.teams.find((team) => team.teamId === teamId)!.name;
  const home = nameOf(fixture.homeId);
  const away = nameOf(fixture.awayId);
  return (
    <li className="grid min-h-14 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 px-2 py-1">
      <span className={cn("text-right wrap-break-word", winner > 0 && "font-bold")}>{home}</span>
      {children(`${home} v ${away}`)}
      <span className={cn("wrap-break-word", winner < 0 && "font-bold")}>{away}</span>
    </li>
  );
}
