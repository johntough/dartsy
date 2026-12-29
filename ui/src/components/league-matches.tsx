"use client";

import type { ReactNode } from "react";
import { CalendarClock, CalendarDays, Pencil, Plus, Trophy } from "lucide-react";
import FreeWeekLine from "@/components/free-week-line";
import PostponedTag from "@/components/postponed-tag";
import { NeutralVenue } from "@/components/venue-field";
import { Button } from "@/components/ui/button";
import { calendarDate, dayNote, matchDate, playedDays, unplayedDays, voidMatches } from "@/lib/league-home";
import type { DivisionNames } from "@/lib/division-names";
import type { Fixture, FreeWeek, MatchResult, PlayedDivision, PlayOff } from "@/lib/league";
import { playOffText, splitPlayOffs } from "@/lib/play-offs";
import { cn } from "@/lib/utils";

interface LeagueMatchesProps {
  division: PlayedDivision;
  /** The season's. */
  divisionNames: DivisionNames;
  /** Opens a match to enter or correct its result: for administrators, while the season is live. */
  onEnter?: (fixture: Fixture) => void;
  /** Opens a match to give it another date or venue, or postpone it (D49, D51): for them too. */
  onRearrange?: (fixture: Fixture) => void;
  /** For administrators, once the season has finished. */
  playOffs?: PlayOffActions;
}

/** What can be done with play-offs (spec: leagues, D48). */
interface PlayOffActions {
  onAdd: () => void;
  onEnter: (playOff: PlayOff) => void;
  onEdit: (playOff: PlayOff) => void;
}

/** Matches still to be played, and free weeks, soonest first (spec: leagues, D45, D47). An overdue match stays at the top until it's scored. */
export function LeagueFixtures({ division, divisionNames, onEnter, onRearrange, playOffs }: LeagueMatchesProps) {
  const { status } = division.season;
  const today = calendarDate(new Date());
  const days = unplayedDays(division, today);
  const { unplayed } = splitPlayOffs(division);
  const isVoid = voidMatches(division);
  return (
    <div className="space-y-4">
      {playOffs !== undefined && (
        <Button variant="outline" className="mt-2 h-12 w-full text-base" onClick={playOffs.onAdd}>
          <Plus aria-hidden />
          Add a play-off
        </Button>
      )}
      <PlayOffs divisionNames={divisionNames} playOffs={unplayed} today={today} actions={playOffs} />
      {days.length + unplayed.length === 0 && <Empty>{division.fixtures.length === 0 ? "No fixtures yet." : "Every match has been played."}</Empty>}
      {status === "complete" && days.some(({ fixtures }) => fixtures.length > 0) && <p className="px-1 text-muted-foreground">These matches weren&apos;t played.</p>}
      {days.map(({ date, fixtures, freeWeeks }) => (
        <Day key={date} division={division} freeWeeks={freeWeeks} date={date} today={today} note={status === "live" ? dayNote(date, days, today, isVoid) : null}>
          {fixtures.map((fixture) => (
            <Match
              key={fixture.fixtureId}
              {...namesIn(division, fixture)}
              result={null}
              isPostponed={fixture.isPostponed}
              venue={fixture.venue}
              isVoid={isVoid.has(fixture.fixtureId)}
              onEnter={onEnter && (() => onEnter(fixture))}
              onRearrange={onRearrange && (() => onRearrange(fixture))}
            />
          ))}
        </Day>
      ))}
    </div>
  );
}

/** Matches with a score, and free weeks that have gone, latest first. An administrator selects one to correct it. */
export function LeagueResults({ division, divisionNames, onEnter, playOffs }: LeagueMatchesProps) {
  const today = calendarDate(new Date());
  const days = playedDays(division, today);
  const { played } = splitPlayOffs(division);
  const isVoid = voidMatches(division);
  if (days.length + played.length === 0) return <Empty>No results yet.</Empty>;
  const canCorrect = (onEnter !== undefined && days.some(({ matches }) => matches.some(({ result }) => result !== null))) || (playOffs !== undefined && played.length > 0);
  return (
    <div className="space-y-4">
      {canCorrect && <p className="px-1 text-sm text-muted-foreground">Select a {playOffs !== undefined && "play-off's "}score to correct it.</p>}
      <PlayOffs divisionNames={divisionNames} playOffs={played} today={today} actions={playOffs} />
      {days.map(({ date, matches, freeWeeks }) => (
        <Day key={date} division={division} freeWeeks={freeWeeks} date={date} today={today}>
          {matches.map(({ fixture, result }) => (
            <Match
              key={fixture.fixtureId}
              {...namesIn(division, fixture)}
              result={result}
              venue={fixture.venue}
              isVoid={isVoid.has(fixture.fixtureId)}
              onEnter={onEnter && (() => onEnter(fixture))}
            />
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

/** Apart from the season's own matches, as they came after it. */
function PlayOffs({ divisionNames, playOffs, today, actions }: { divisionNames: DivisionNames; playOffs: PlayOff[]; today: string; actions?: PlayOffActions }) {
  if (playOffs.length === 0) return null;
  return (
    <section aria-label="Play-offs">
      <h2 className="flex items-center gap-2 px-1 pb-1 font-semibold">
        <Trophy aria-hidden className="h-4 w-4 text-primary" />
        Play-offs
      </h2>
      <ul className="space-y-2">
        {playOffs.map((playOff) => (
          <li key={playOff.playOffId} className="rounded-md border-2 border-primary/30">
            <div className="flex items-center gap-2 border-b bg-primary/5 py-1 pl-3 pr-1">
              <div className="min-w-0 flex-1 py-1">
                <h3 className="font-semibold leading-snug wrap-break-word">{playOff.title}</h3>
                <p className="text-sm text-muted-foreground">
                  {matchDate(playOff.date, today)} · {playOffText(playOff, divisionNames)}
                </p>
              </div>
              {actions !== undefined && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-11 w-11 shrink-0 text-muted-foreground"
                  aria-label={`Change ${playOff.title}: ${playOff.home.name} v ${playOff.away.name}`}
                  onClick={() => actions.onEdit(playOff)}
                >
                  <Pencil className="size-5!" />
                </Button>
              )}
            </div>
            <Match as="div" home={playOff.home.name} away={playOff.away.name} result={playOff.result} venue={playOff.venue} onEnter={actions && (() => actions.onEnter(playOff))} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function namesIn({ teams }: PlayedDivision, { homeId, awayId }: Fixture): { home: string; away: string } {
  const nameOf = (id: string) => teams.find(({ teamId }) => teamId === id)!.name;
  return { home: nameOf(homeId), away: nameOf(awayId) };
}

interface MatchProps {
  as?: "li" | "div";
  home: string;
  away: string;
  /** Null if it hasn't been played. */
  result: Pick<MatchResult, "score"> | null;
  /** It needs a new date before a result can be entered. */
  isPostponed?: boolean;
  /** A neutral one's name, if it isn't at the home team's (D51). */
  venue?: string | null;
  /** One of its teams was removed (D50): there's nothing to do with it. */
  isVoid?: boolean;
  /** Enters or corrects its result, for those who can. */
  onEnter?: () => void;
  onRearrange?: () => void;
}

/** The two teams, the winner's name bold, with the score or what enters it between them. */
function Match({ as: Row = "li", home, away, result, isPostponed = false, isVoid = false, venue = null, onEnter, onRearrange }: MatchProps) {
  const match = `${home} v ${away}`;
  const winner = result === null ? 0 : Math.sign(result.score.home - result.score.away);
  return (
    <Row
      className={cn(
        "grid min-h-14 items-center gap-3 px-2 py-1",
        onRearrange === undefined || isVoid ? "grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]" : "grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] pr-0",
      )}
    >
      <span className={cn("text-right wrap-break-word", winner > 0 && "font-bold")}>{home}</span>
      {isVoid ? <VoidTag /> : result !== null ? <Score score={result.score} match={match} onEnter={onEnter} /> : isPostponed ? <PostponedTag /> : <Enter match={match} onEnter={onEnter} />}
      <span className={cn("wrap-break-word", winner < 0 && "font-bold")}>{away}</span>
      {onRearrange !== undefined && !isVoid && (
        <Button
          variant="ghost"
          size="icon"
          className="h-11 w-10 text-muted-foreground"
          aria-label={`Change date or venue: ${match}`}
          title="Change date or venue"
          onClick={onRearrange}
        >
          <CalendarClock className="size-5!" />
        </Button>
      )}
      {venue !== null && !isVoid && <NeutralVenue venue={venue} className="col-span-full -mt-2 pb-1 text-center" />}
    </Row>
  );
}

function VoidTag() {
  return <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">Void</span>;
}

function Enter({ match, onEnter }: { match: string; onEnter?: () => void }) {
  if (onEnter === undefined) return <span className="text-center text-muted-foreground">v</span>;
  return (
    <Button variant="outline" className="h-11 w-16 px-0 text-sm" aria-label={`Enter result: ${match}`} onClick={onEnter}>
      Enter
    </Button>
  );
}

function Score({ score, match, onEnter }: { score: MatchResult["score"]; match: string; onEnter?: () => void }) {
  const text = `${score.home} – ${score.away}`;
  const look = "w-18 rounded-md bg-muted text-center text-base font-bold tabular-nums";
  if (onEnter === undefined) return <span className={cn(look, "py-1.5")}>{text}</span>;
  return (
    <Button variant="outline" className={cn(look, "h-11 border-transparent px-0 hover:border-border")} aria-label={`${text}, change result: ${match}`} onClick={onEnter}>
      {text}
    </Button>
  );
}
