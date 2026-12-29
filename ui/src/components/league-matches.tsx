"use client";

import type { ReactNode } from "react";
import { CalendarDays } from "lucide-react";
import FreeWeekLine from "@/components/free-week-line";
import { Button } from "@/components/ui/button";
import { calendarDate, dayNote, matchDate, playedDays, unplayedDays } from "@/lib/league-home";
import type { Fixture, FreeWeek, PlayedDivision } from "@/lib/league";
import { cn } from "@/lib/utils";

interface LeagueMatchesProps {
  division: PlayedDivision;
  /** Opens a match to enter or correct its result: for administrators, while the season is live. */
  onEnter?: (fixture: Fixture) => void;
}

/** Matches still to be played, and free weeks, soonest first (spec: leagues, D45, D47). An overdue match stays at the top until it's scored. */
export function LeagueFixtures({ division, onEnter }: LeagueMatchesProps) {
  const { status } = division.season;
  const today = calendarDate(new Date());
  const days = unplayedDays(division, today);
  if (days.length === 0) return <Empty>{division.fixtures.length === 0 ? "No fixtures yet." : "Every match has been played."}</Empty>;
  return (
    <div className="space-y-4">
      {status === "complete" && days.some(({ fixtures }) => fixtures.length > 0) && <p className="px-1 text-muted-foreground">These matches weren&apos;t played.</p>}
      {days.map(({ date, fixtures, freeWeeks }) => (
        <Day key={date} division={division} freeWeeks={freeWeeks} date={date} today={today} note={status === "live" ? dayNote(date, days, today) : null}>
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

/** Matches with a score, and free weeks that have gone, latest first. An administrator selects one to correct it. */
export function LeagueResults({ division, onEnter }: LeagueMatchesProps) {
  const today = calendarDate(new Date());
  const days = playedDays(division, today);
  if (days.length === 0) return <Empty>No results yet.</Empty>;
  return (
    <div className="space-y-4">
      {onEnter !== undefined && days.some(({ matches }) => matches.length > 0) && <p className="px-1 text-sm text-muted-foreground">Select a score to correct it.</p>}
      {days.map(({ date, matches, freeWeeks }) => (
        <Day key={date} division={division} freeWeeks={freeWeeks} date={date} today={today}>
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

interface DayProps {
  division: PlayedDivision;
  date: string;
  today: string;
  note?: "Overdue" | "Next" | null;
  freeWeeks: FreeWeek[];
  /** Its matches. */
  children: ReactNode[];
}

/** A date: a card for each break, then its matches, and last the teams without one. */
function Day({ division, date, today, note = null, freeWeeks, children }: DayProps) {
  const breaks = freeWeeks.filter((week) => week.kind === "break");
  const teams = freeWeeks.filter((week) => week.kind === "team");
  const text = matchDate(date, today);
  return (
    <section aria-label={text}>
      <h2 className="flex items-center gap-2 px-1 pb-1 font-semibold">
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
      </h2>
      <div className="space-y-2">
        {breaks.map((week) => (
          <div key={week.freeWeekId} className="flex rounded-md border bg-primary/5 px-3 py-1">
            <FreeWeekLine week={week} teams={division.teams} />
          </div>
        ))}
        {children.length + teams.length > 0 && (
          <ul className="divide-y rounded-md border">
            {children}
            {teams.map((week) => (
              <li key={week.freeWeekId} className="flex min-h-14 items-center px-2 py-1 text-center">
                <FreeWeekLine week={week} teams={division.teams} />
              </li>
            ))}
          </ul>
        )}
      </div>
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
