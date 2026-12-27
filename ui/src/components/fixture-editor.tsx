"use client";

import { useRef, useState } from "react";
import { ArrowLeftRight, CalendarDays, Pencil, Plus, Trash2, TriangleAlert, X } from "lucide-react";
import DivisionTabs from "@/components/division-tabs";
import { EditFixtureDialog, GoLiveDialog, MoveDayDialog } from "@/components/fixture-dialogs";
import FixtureFields, { type FixtureInputs, isFixture } from "@/components/fixture-fields";
import ScreenHeading from "@/components/screen-heading";
import TaskCard, { TASK_BUTTON } from "@/components/task-card";
import { Button } from "@/components/ui/button";
import { divisionNames, type EditedSeason, editedDivisions, fixturesOf, type SaveOutcome } from "@/hooks/use-fixture-editor";
import { useToast } from "@/hooks/use-toast";
import {
  countsText,
  formatDate,
  matchDays,
  MAX_FIXTURES,
  newFixtureId,
  replaceFixture,
  swapSides,
  warnings,
} from "@/lib/fixtures";
import type { Division, Fixture } from "@/lib/league";

interface FixtureEditorProps {
  season: EditedSeason;
  isSaving: boolean;
  onEdit: (division: Division, fixtures: readonly Fixture[]) => void;
  onSave: () => Promise<SaveOutcome>;
  onGoLive: () => Promise<SaveOutcome>;
  onClose: () => void;
}

/** The last change, which can be undone. */
interface LastChange {
  division: number;
  text: string;
  before: readonly Fixture[];
}

/**
 * A season's fixtures, by date, one division at a time (spec: leagues, D12, D18-D20). Everything can change in a draft;
 * only dates once it's live. Changes stay on the device until they're saved, so leaving loses nothing.
 */
export default function FixtureEditor({ season: edited, isSaving, onEdit, onSave, onGoLive, onClose }: FixtureEditorProps) {
  const { toast } = useToast();
  const { season, divisions, edits, league } = edited;
  const [number, setNumber] = useState(1);
  const [lastChange, setLastChange] = useState<LastChange | null>(null);
  const [editing, setEditing] = useState<Fixture | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [isGoingLive, setIsGoingLive] = useState(false);

  const division = divisions[number - 1]!;
  const { teams } = division;
  const { startDate } = division.season;
  const fixtures = fixturesOf(edited, division);
  const isLive = season.status === "live";
  const isDraft = season.status === "draft";
  const unsaved = editedDivisions(edits);
  const nameOf = (teamId: string) => teams.find((team) => team.teamId === teamId)!.name;
  const nameFixture = ({ homeId, awayId }: FixtureInputs) => `${nameOf(homeId)} v ${nameOf(awayId)}`;

  const change = (text: string, next: readonly Fixture[]) => {
    setLastChange({ division: number, text, before: fixtures });
    onEdit(division, next);
  };
  const undo = ({ before }: LastChange) => {
    setLastChange(null);
    onEdit(division, before);
  };

  const save = async () => {
    setLastChange(null);
    if ((await onSave()) === "saved") toast({ title: isLive ? "Dates Saved" : "Draft Saved" });
  };
  const goLive = async () => {
    setIsGoingLive(false);
    setLastChange(null);
    if ((await onGoLive()) !== "saved") return;
    toast({ title: `${season.name} Is Live` });
    // To the league's page, to be shared.
    onClose();
  };

  const empty = divisions.filter((other) => fixturesOf(edited, other).length === 0).map((other) => other.division);
  const otherLive = league.seasons.find((other) => other.status === "live");
  const notReady =
    empty.length > 0
      ? `To go live, add fixtures to ${divisionNames(empty)}.`
      : otherLive !== undefined
        ? `${otherLive.name} is live. Finish it before this one goes live.`
        : null;

  const notes = [
    ...(unsaved.length > 0 ? [`Unsaved changes to ${divisionNames(unsaved)}.`] : []),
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
                {isSaving ? "Saving…" : isLive ? "Save dates" : "Save draft"}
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
          <DivisionTabs count={divisions.length} division={number} onChange={setNumber} />
          {isLive && <p className="text-muted-foreground">This season is live, so only its dates can change.</p>}
          {season.status === "complete" && <p className="text-muted-foreground">This season has finished, so its fixtures can&apos;t change.</p>}
          {isDraft && (
            <AddFixture
              // Each division has its own next fixture.
              key={number}
              division={division}
              fixtures={fixtures}
              onAdd={(added) => change(`${nameFixture(added)} added`, [...fixtures, { fixtureId: newFixtureId(fixtures), ...added }])}
            />
          )}
          {fixtures.length === 0 ? (
            <p className="py-4 text-center text-muted-foreground">No fixtures yet.</p>
          ) : (
            <p className="text-sm text-muted-foreground">Fixtures per team: {countsText(teams, fixtures)}.</p>
          )}
          {matchDays(fixtures).map((day) => (
            <section key={day.date} aria-label={formatDate(day.date)} className="space-y-1">
              <div className="flex min-h-11 items-center justify-between">
                <h2 className="flex items-center gap-2 text-lg font-semibold">
                  <CalendarDays aria-hidden className="h-5 w-5 text-primary" />
                  {formatDate(day.date)}
                </h2>
                {season.status !== "complete" && (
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
              {warnings(day, teams, startDate).map((warning) => (
                <p key={warning} className="flex items-center gap-2 text-sm text-amber-800 dark:text-amber-300">
                  <TriangleAlert aria-hidden className="h-4 w-4 shrink-0" />
                  {warning}
                </p>
              ))}
              <ul className="divide-y rounded-md border">
                {day.fixtures.map((fixture) => (
                  <li key={fixture.fixtureId} className="flex items-center py-0.5 pl-3 pr-1">
                    <span className="min-w-0 flex-1 py-2 wrap-break-word">
                      {nameOf(fixture.homeId)} <span className="text-muted-foreground">v</span> {nameOf(fixture.awayId)}
                    </span>
                    {isDraft && (
                      <RowButton
                        label={`Swap home and away: ${nameFixture(fixture)}`}
                        icon={ArrowLeftRight}
                        onClick={() => change(`${nameFixture(swapSides(fixture))}: sides swapped`, replaceFixture(fixtures, swapSides(fixture)))}
                      />
                    )}
                    {season.status !== "complete" && (
                      <RowButton label={`Change ${nameFixture(fixture)}`} icon={Pencil} onClick={() => setEditing(fixture)} />
                    )}
                    {isDraft && (
                      <RowButton
                        label={`Delete ${nameFixture(fixture)}`}
                        icon={Trash2}
                        onClick={() =>
                          change(
                            `${nameFixture(fixture)} deleted`,
                            fixtures.filter((other) => other !== fixture),
                          )
                        }
                      />
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </TaskCard>
      {editing !== null && (
        <EditFixtureDialog
          fixture={editing}
          fixtures={fixtures}
          teams={teams}
          startDate={startDate}
          isLive={isLive}
          onChange={(changed) => {
            setEditing(null);
            change(`${nameFixture(changed)} changed`, replaceFixture(fixtures, changed));
          }}
          onClose={() => setEditing(null)}
        />
      )}
      {moving !== null && (
        <MoveDayDialog
          date={moving}
          fixtures={fixtures}
          startDate={startDate}
          onMove={(moved, count) => {
            setMoving(null);
            change(`${count} ${count === 1 ? "fixture" : "fixtures"} moved`, moved);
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

interface AddFixtureProps {
  division: Division;
  fixtures: readonly Fixture[];
  onAdd: (fixture: FixtureInputs) => void;
}

/** Adding fixtures, built for speed (D18): the date stays set, and the next one starts at the home team. */
function AddFixture({ division, fixtures, onAdd }: AddFixtureProps) {
  const { startDate } = division.season;
  // Carries on from the last match day.
  const [inputs, setInputs] = useState<FixtureInputs>(() => ({
    date: matchDays(fixtures).at(-1)?.date ?? startDate,
    homeId: "",
    awayId: "",
  }));
  const homeSelect = useRef<HTMLSelectElement>(null);
  const isFull = fixtures.length >= MAX_FIXTURES;
  return (
    <form
      aria-label="Add a fixture"
      className="space-y-2 rounded-md border-2 border-primary/30 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        onAdd(inputs);
        setInputs({ ...inputs, homeId: "", awayId: "" });
        homeSelect.current?.focus();
      }}
    >
      <FixtureFields value={inputs} onChange={setInputs} others={fixtures} teams={division.teams} startDate={startDate} homeRef={homeSelect} />
      <Button type="submit" className="h-12 w-full text-base" disabled={!isFixture(inputs, startDate) || isFull}>
        <Plus />
        Add fixture
      </Button>
      {isFull && <p className="text-sm text-muted-foreground">A division can have at most {MAX_FIXTURES} fixtures.</p>}
    </form>
  );
}
