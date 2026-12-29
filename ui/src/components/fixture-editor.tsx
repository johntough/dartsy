"use client";

import { useRef, useState } from "react";
import { ArrowLeftRight, CalendarDays, Pencil, Plus, Trash2, TriangleAlert, X } from "lucide-react";
import Choice from "@/components/choice";
import DivisionTabs from "@/components/division-tabs";
import { EditFixtureDialog, EditFreeWeekDialog, GoLiveDialog, MoveDayDialog } from "@/components/fixture-dialogs";
import FixtureFields, { type FixtureInputs, FREE_WEEK_SIDE, isFixture } from "@/components/fixture-fields";
import FreeWeekFields from "@/components/free-week-fields";
import FreeWeekLine from "@/components/free-week-line";
import PostponedTag from "@/components/postponed-tag";
import ScreenHeading from "@/components/screen-heading";
import TaskCard, { TASK_BUTTON } from "@/components/task-card";
import { NeutralVenue } from "@/components/venue-field";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { type EditedSeason, editedDivisions, scheduleOf, type SaveOutcome } from "@/hooks/use-fixture-editor";
import { useToast } from "@/hooks/use-toast";
import { listDivisions } from "@/lib/division-names";
import { type FixtureEdits, withEdit } from "@/lib/fixture-edits";
import {
  activeFixtures,
  activeTeams,
  countsText,
  formatDate,
  type MatchDay,
  matchDays,
  movedText,
  MAX_FIXTURES,
  MAX_FREE_WEEKS,
  newFixtureId,
  newFreeWeekId,
  replaceFixture,
  replaceFreeWeek,
  swapSides,
  warnings,
} from "@/lib/fixtures";
import { type FreeWeekInputs, freeWeekName, isFreeOn, isFreeWeek, teamLeftOver, toFreeWeek } from "@/lib/free-weeks";
import type { Division, Fixture, FreeWeek, Schedule, Team } from "@/lib/league";

interface FixtureEditorProps {
  season: EditedSeason;
  isSaving: boolean;
  onEdit: (edits: FixtureEdits) => void;
  onSave: () => Promise<SaveOutcome>;
  onGoLive: () => Promise<SaveOutcome>;
  onClose: () => void;
}

/** The last change, which can be undone. */
interface LastChange {
  division: number;
  text: string;
  /** Every division's: a free week can be added to them all. */
  before: FixtureEdits;
}

/**
 * A season's fixtures, by date, one division at a time (spec: leagues, D12, D18-D20). Everything can change in a draft;
 * only dates and free weeks (D47) once it's live. Changes stay on the device until they're saved, so leaving loses nothing.
 */
export default function FixtureEditor({ season: edited, isSaving, onEdit, onSave, onGoLive, onClose }: FixtureEditorProps) {
  const { toast } = useToast();
  const { season, divisions, edits, league } = edited;
  const [number, setNumber] = useState(1);
  const [lastChange, setLastChange] = useState<LastChange | null>(null);
  const [editing, setEditing] = useState<Fixture | null>(null);
  const [editingWeek, setEditingWeek] = useState<FreeWeek | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [isGoingLive, setIsGoingLive] = useState(false);

  const division = divisions[number - 1]!;
  const { teams } = division;
  const { startDate } = division.season;
  const schedule = scheduleOf(edited, division);
  const { fixtures, freeWeeks } = schedule;
  const isLive = season.status === "live";
  const isDraft = season.status === "draft";
  const unsaved = editedDivisions(edits);
  const active = activeTeams(teams);
  /** Not to be played: one of its teams was removed (D50). */
  const isOff = (fixture: Fixture) => activeFixtures([fixture], teams).length === 0;
  const nameOf = (teamId: string) => teams.find((team) => team.teamId === teamId)!.name;
  const nameFixture = ({ homeId, awayId }: FixtureInputs) => `${nameOf(homeId)} v ${nameOf(awayId)}`;

  const changeTo = (text: string, next: FixtureEdits) => {
    setLastChange({ division: number, text, before: edits });
    onEdit(next);
  };
  const change = (text: string, next: Partial<Schedule>) => changeTo(text, withEdit(edits, division, { ...schedule, ...next }));

  const addFreeWeek = (inputs: FreeWeekInputs, inEvery: boolean) => {
    const added = (inEvery ? divisions : [division]).reduce((all, other) => {
      const current = scheduleOf(edited, other);
      const week = toFreeWeek(newFreeWeekId(current.freeWeeks), inputs);
      return withEdit(all, other, { ...current, freeWeeks: [...current.freeWeeks, week] });
    }, edits);
    changeTo(`${freeWeekName(toFreeWeek("", inputs), teams)} added${inEvery ? " to every division" : ""}`, added);
  };
  const undo = ({ before }: LastChange) => {
    setLastChange(null);
    onEdit(before);
  };

  const save = async () => {
    setLastChange(null);
    if ((await onSave()) === "saved") toast({ title: isLive ? "Changes Saved" : "Draft Saved" });
  };
  const goLive = async () => {
    setIsGoingLive(false);
    setLastChange(null);
    if ((await onGoLive()) !== "saved") return;
    toast({ title: `${season.name} Is Live` });
    // To the league's page, to be shared.
    onClose();
  };

  const empty = divisions.filter((other) => scheduleOf(edited, other).fixtures.length === 0).map((other) => other.division);
  const otherLive = league.seasons.find((other) => other.status === "live");
  const notReady =
    empty.length > 0
      ? `To go live, add fixtures to ${listDivisions(season.divisionNames, empty)}.`
      : otherLive !== undefined
        ? `${otherLive.name} is live. Finish it before this one goes live.`
        : null;

  const notes = [
    ...(unsaved.length > 0 ? [`Unsaved changes to ${listDivisions(season.divisionNames, unsaved)}.`] : []),
    ...(isDraft && notReady !== null ? [notReady] : []),
  ];

  return (
    <>
      <TaskCard
        isBusy={isSaving}
        heading={
          <ScreenHeading icon={CalendarDays} title={`${season.name} Fixtures`}>
            <Button variant="ghost" size="icon" className="h-12 w-12 shrink-0" aria-label="Close" onClick={onClose}>
              <X className="size-6!" />
            </Button>
          </ScreenHeading>
        }
        note={
          season.status !== "complete" && (
            <div className="space-y-1 px-4 pt-3 text-sm text-muted-foreground sm:px-6">
              <div aria-live="polite">
                {lastChange !== null && lastChange.division === number && (
                  <p className="flex items-center justify-between gap-3 text-foreground">
                    <span className="min-w-0 truncate">{lastChange.text}</span>
                    <Button variant="outline" className="h-9 shrink-0 px-3" disabled={isSaving} onClick={() => undo(lastChange)}>
                      Undo
                    </Button>
                  </p>
                )}
              </div>
              {notes.map((note) => (
                <p key={note}>{note}</p>
              ))}
            </div>
          )
        }
        footer={
          season.status === "complete" ? (
            <Button variant="outline" className={TASK_BUTTON} onClick={onClose}>
              Close
            </Button>
          ) : (
            <>
              <Button variant={isLive ? "default" : "outline"} className={TASK_BUTTON} disabled={unsaved.length === 0 || isSaving} onClick={save}>
                {isSaving ? "Saving…" : isLive ? "Save changes" : "Save draft"}
              </Button>
              {isDraft && (
                <Button className={TASK_BUTTON} disabled={notReady !== null || isSaving} onClick={() => setIsGoingLive(true)}>
                  Go live
                </Button>
              )}
            </>
          )
        }
      >
        <div className="space-y-5">
          <DivisionTabs count={divisions.length} names={season.divisionNames} division={number} onChange={setNumber} />
          {isLive && <p className="text-muted-foreground">This season is live, so its matches can only change date or venue. To postpone one with no new date yet, use the league&apos;s Fixtures. Free weeks can still be added and changed.</p>}
          {season.status === "complete" && <p className="text-muted-foreground">This season has finished, so its fixtures can&apos;t change.</p>}
          {season.status !== "complete" && (
            <AddToSchedule
              // Each division has its own next fixture.
              key={number}
              division={{ ...division, teams: active }}
              schedule={schedule}
              isLive={isLive}
              hasOthers={divisions.length > 1}
              onAddFixture={(added) =>
                change(`${nameFixture(added)} added`, { fixtures: [...fixtures, { fixtureId: newFixtureId(fixtures), ...added }] })
              }
              onAddFreeWeek={addFreeWeek}
            />
          )}
          {fixtures.length === 0 ? (
            <p className="py-4 text-center text-muted-foreground">No fixtures yet.</p>
          ) : (
            <p className="text-sm text-muted-foreground">Fixtures per team: {countsText(teams, fixtures)}.</p>
          )}
          {matchDays(schedule).map((day) => (
            <section key={day.date} aria-label={formatDate(day.date)} className="space-y-1">
              <div className="flex min-h-11 items-center justify-between">
                <h2 className="flex items-center gap-2 text-lg font-semibold">
                  <CalendarDays aria-hidden className="h-5 w-5 text-primary" />
                  {formatDate(day.date)}
                </h2>
                {season.status !== "complete" && movedText(day, day.date, false) !== "" && (
                  <Button
                    variant="ghost"
                    className="h-11 px-3 text-base text-primary"
                    aria-label={`Move day: ${formatDate(day.date)}`}
                    onClick={() => setMoving(day.date)}
                  >
                    Move day
                  </Button>
                )}
              </div>
              {warnings({ ...day, fixtures: activeFixtures(day.fixtures, teams) }, active, startDate).map((warning) => (
                <p key={warning} className="flex items-center gap-2 text-sm text-amber-800 dark:text-amber-300">
                  <TriangleAlert aria-hidden className="h-4 w-4 shrink-0" />
                  {warning}
                </p>
              ))}
              <ul className="divide-y rounded-md border">
                {day.freeWeeks.map((week) => (
                  <li key={week.freeWeekId} className="flex items-center bg-primary/5 py-0.5 pl-3 pr-1">
                    <FreeWeekLine week={week} teams={teams} />
                    {season.status !== "complete" && (
                      <>
                        <RowButton label={`Change ${freeWeekName(week, teams)}`} icon={Pencil} onClick={() => setEditingWeek(week)} />
                        <RowButton
                          label={`Delete ${freeWeekName(week, teams)}`}
                          icon={Trash2}
                          onClick={() =>
                            change(`${freeWeekName(week, teams)} deleted`, { freeWeeks: freeWeeks.filter((other) => other !== week) })
                          }
                        />
                      </>
                    )}
                  </li>
                ))}
                {day.fixtures.map((fixture) => (
                  <li key={fixture.fixtureId} className="flex items-center py-0.5 pl-3 pr-1">
                    <span className="min-w-0 flex-1 py-2 wrap-break-word">
                      {nameOf(fixture.homeId)} <span className="text-muted-foreground">v</span> {nameOf(fixture.awayId)}
                      {fixture.isPostponed && <> <PostponedTag /></>}
                      {isOff(fixture) && <span className="text-sm text-muted-foreground"> · Team removed</span>}
                      {fixture.venue !== undefined && <NeutralVenue venue={fixture.venue} className="block" />}
                    </span>
                    {isDraft && (
                      <RowButton
                        label={`Swap home and away: ${nameFixture(fixture)}`}
                        icon={ArrowLeftRight}
                        onClick={() => change(`${nameFixture(swapSides(fixture))}: sides swapped`, { fixtures: replaceFixture(fixtures, swapSides(fixture)) })}
                      />
                    )}
                    {season.status !== "complete" && !isOff(fixture) && (
                      <RowButton label={`Change ${nameFixture(fixture)}`} icon={Pencil} onClick={() => setEditing(fixture)} />
                    )}
                    {isDraft && (
                      <RowButton
                        label={`Delete ${nameFixture(fixture)}`}
                        icon={Trash2}
                        onClick={() =>
                          change(`${nameFixture(fixture)} deleted`, { fixtures: fixtures.filter((other) => other !== fixture) })
                        }
                      />
                    )}
                  </li>
                ))}
              </ul>
              {season.status !== "complete" && freeWeeks.length < MAX_FREE_WEEKS && (
                <LeftOver day={{ ...day, fixtures: activeFixtures(day.fixtures, teams) }} teams={active} onAdd={(week) => addFreeWeek(week, false)} />
              )}
            </section>
          ))}
        </div>
      </TaskCard>
      {editing !== null && (
        <EditFixtureDialog
          leagueId={league.leagueId}
          season={season}
          venues={divisions.flatMap((other) => scheduleOf(edited, other).fixtures).flatMap(({ venue }) => venue ?? [])}
          fixture={editing}
          fixtures={fixtures}
          teams={teams}
          startDate={startDate}
          isLive={isLive}
          onChange={(changed) => {
            setEditing(null);
            change(`${nameFixture(changed)} changed`, { fixtures: replaceFixture(fixtures, changed) });
          }}
          onClose={() => setEditing(null)}
        />
      )}
      {editingWeek !== null && (
        <EditFreeWeekDialog
          week={editingWeek}
          fixtures={fixtures}
          teams={teams}
          startDate={startDate}
          onChange={(changed) => {
            setEditingWeek(null);
            change(`${freeWeekName(changed, teams)} changed`, { freeWeeks: replaceFreeWeek(freeWeeks, changed) });
          }}
          onClose={() => setEditingWeek(null)}
        />
      )}
      {moving !== null && (
        <MoveDayDialog
          date={moving}
          schedule={schedule}
          startDate={startDate}
          onMove={(moved, what) => {
            setMoving(null);
            change(`${what} moved`, moved);
          }}
          onClose={() => setMoving(null)}
        />
      )}
      {isGoingLive && (
        <GoLiveDialog seasonName={season.name} hasEdits={unsaved.length > 0} onGoLive={goLive} onClose={() => setIsGoingLive(false)} />
      )}
    </>
  );
}

function RowButton({ label, icon: Icon, onClick }: { label: string; icon: typeof Pencil; onClick: () => void }) {
  return (
    <Button variant="ghost" size="icon" className="h-11 w-10 shrink-0 text-muted-foreground" aria-label={label} title={label} onClick={onClick}>
      <Icon className="size-5!" />
    </Button>
  );
}

interface LeftOverProps {
  day: MatchDay;
  teams: readonly Team[];
  onAdd: (week: FreeWeekInputs) => void;
}

/** Once a date has one team without a match, its free week in one tap (D47). */
function LeftOver({ day, teams, onAdd }: LeftOverProps) {
  const team = teamLeftOver(day, teams);
  if (team === undefined) return null;
  return (
    <div className="mt-2 flex items-center justify-between gap-2 rounded-md border border-dashed border-primary/50 py-0.5 pl-3 pr-1">
      <p className="min-w-0 wrap-break-word">
        {team.name} <span className="text-muted-foreground">has no match</span>
      </p>
      <Button
        variant="ghost"
        className="h-11 shrink-0 px-3 text-base text-primary"
        aria-label={`Add ${team.name}'s free week`}
        onClick={() => onAdd({ kind: "team", date: day.date, teamId: team.teamId })}
      >
        <Plus />
        Free week
      </Button>
    </div>
  );
}

const MATCH = "Match";
const FREE_WEEK = "Free week";
const BREAK = "League break";

interface AddToScheduleProps {
  division: Division;
  schedule: Schedule;
  isLive: boolean;
  /** Whether the season has other divisions, which a break can be added to as well. */
  hasOthers: boolean;
  onAddFixture: (fixture: FixtureInputs) => void;
  onAddFreeWeek: (week: FreeWeekInputs, inEvery: boolean) => void;
}

/**
 * Adding fixtures, built for speed (D18): the date stays set, and the next one starts at the home team. A team without a
 * match has a free week as its opponent (D47); a break for everyone is apart. Once the season is live no match can be
 * added, so only the team is asked for.
 */
function AddToSchedule({ division, schedule, isLive, hasOthers, onAddFixture, onAddFreeWeek }: AddToScheduleProps) {
  const { startDate } = division.season;
  const { teams } = division;
  const first = isLive ? FREE_WEEK : MATCH;
  const [adding, setAdding] = useState(first);
  // Carries on from the last match day; a free week added to a live season could be any time.
  const [date, setDate] = useState(() => (isLive ? "" : (matchDays(schedule).at(-1)?.date ?? startDate)));
  const [sides, setSides] = useState({ homeId: "", awayId: "" });
  const [text, setText] = useState({ title: "", description: "" });
  const [inEvery, setInEvery] = useState(true);
  const teamSelect = useRef<HTMLSelectElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);

  const isBreak = adding === BREAK;
  const fixture = { date, ...sides };
  /** Null for a match. */
  const freeWeek: FreeWeekInputs | null = isBreak
    ? { kind: "break", date, ...text }
    : isLive || sides.awayId === FREE_WEEK_SIDE
      ? { kind: "team", date, teamId: sides.homeId }
      : null;
  const freeAlready = isBreak || freeWeek === null ? undefined : teams.find(({ teamId }) => teamId === sides.homeId && isFreeOn(schedule.freeWeeks, teamId, date));
  const isReady = freeWeek === null ? isFixture(fixture, startDate) : isFreeWeek(freeWeek, startDate) && freeAlready === undefined;
  const isFull = freeWeek === null ? schedule.fixtures.length >= MAX_FIXTURES : schedule.freeWeeks.length >= MAX_FREE_WEEKS;

  const add = () => {
    if (freeWeek === null) onAddFixture(fixture);
    else onAddFreeWeek(freeWeek, isBreak && hasOthers && inEvery);
    if (isBreak) {
      setText({ title: "", description: "" });
      titleInput.current?.focus();
    } else {
      setSides({ homeId: "", awayId: "" });
      teamSelect.current?.focus();
    }
  };

  return (
    <form
      aria-label={isBreak ? "Add a league break" : isLive ? "Add a free week" : "Add a fixture"}
      className="space-y-2 rounded-md border-2 border-primary/30 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        add();
      }}
    >
      <Choice label="What to add" options={[first, BREAK]} value={adding} onChange={setAdding} className="grid-cols-2" />
      {isBreak || isLive ? (
        <FreeWeekFields
          value={freeWeek!}
          onChange={(next) => {
            setDate(next.date);
            if (next.kind === "team") setSides({ ...sides, homeId: next.teamId });
            else setText({ title: next.title, description: next.description });
          }}
          fixtures={schedule.fixtures}
          teams={teams}
          startDate={startDate}
          teamRef={teamSelect}
          titleRef={titleInput}
        />
      ) : (
        <FixtureFields
          value={fixture}
          onChange={({ date: chosen, ...chosenSides }) => {
            setDate(chosen);
            setSides(chosenSides);
          }}
          others={schedule.fixtures}
          teams={teams}
          startDate={startDate}
          canBeFree
          homeRef={teamSelect}
        />
      )}
      {freeAlready !== undefined && (
        <p aria-live="polite" className="text-sm text-red-700 dark:text-red-300">
          {freeAlready.name} already has a free week on this date
        </p>
      )}
      {isBreak && hasOthers && (
        <div className="flex min-h-11 items-center justify-between gap-4">
          <Label htmlFor="inEvery" className="text-base">
            Add to every division
          </Label>
          <Switch id="inEvery" checked={inEvery} onCheckedChange={setInEvery} />
        </div>
      )}
      <Button type="submit" className="h-12 w-full text-base" disabled={!isReady || isFull}>
        <Plus />
        {isBreak ? "Add break" : freeWeek === null ? "Add fixture" : "Add free week"}
      </Button>
      {isFull && (
        <p className="text-sm text-muted-foreground">
          A division can have at most {freeWeek === null ? `${MAX_FIXTURES} fixtures` : `${MAX_FREE_WEEKS} free weeks`}.
        </p>
      )}
    </form>
  );
}
