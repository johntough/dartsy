"use client";

import { useState } from "react";
import { TriangleAlert } from "lucide-react";
import ActionDialog from "@/components/action-dialog";
import Choice from "@/components/choice";
import { DateField } from "@/components/fixture-fields";
import VenueField from "@/components/venue-field";
import { activeFixtures, atVenue, dateProblem, formatDate, postpone, rearrange, warnings } from "@/lib/fixtures";
import type { Fixture, PlayedDivision, Season } from "@/lib/league";
import { isVenue } from "@/lib/venues";

const NEW_DATE = "New date";
const POSTPONE = "Postpone";
const VENUE = "Venue";

interface RearrangeDialogProps {
  leagueId: string;
  season: Season;
  division: PlayedDivision;
  fixture: Fixture;
  isBusy: boolean;
  /** With what completes "Couldn't …" if it fails, and what's said once it's done. */
  onSave: (fixture: Fixture, what: string, done: string) => void;
  onClose: () => void;
}

/** A match that can't be played when or where it should be (spec: leagues, D49, D51): given another date or venue, or postponed. */
export default function RearrangeDialog({ leagueId, season: shown, division, fixture, isBusy, onSave, onClose }: RearrangeDialogProps) {
  const [choice, setChoice] = useState(NEW_DATE);
  const [date, setDate] = useState("");
  const [venue, setVenue] = useState(fixture.venue ?? null);
  const { teams, freeWeeks, season } = division;
  const sides = teams.filter(({ teamId }) => teamId === fixture.homeId || teamId === fixture.awayId);
  const nameOf = (id: string) => sides.find(({ teamId }) => teamId === id)!.name;
  const isPostponing = choice === POSTPONE;
  const isDate = dateProblem(date, season.startDate) === null;

  const moved = rearrange(fixture, date);
  const fixtures = [...activeFixtures(division.fixtures, teams).filter(({ fixtureId }) => fixtureId !== fixture.fixtureId), moved].filter((other) => other.date === date);
  const toCheck = isDate ? warnings({ date, fixtures, freeWeeks: freeWeeks.filter((week) => week.date === date) }, sides, season.startDate) : [];

  const isMoving = choice === VENUE;
  const change = isPostponing
    ? { action: "Postpone", canAct: true, save: () => onSave(postpone(fixture), "Postpone the Match", "Match Postponed") }
    : isMoving
      ? {
          action: "Change Venue",
          canAct: isVenue(venue) && (venue?.trim() ?? null) !== (fixture.venue ?? null),
          save: () => onSave(atVenue(fixture, venue), "Change the Venue", "Venue Changed"),
        }
      : {
          action: "Rearrange",
          canAct: isDate && (fixture.isPostponed || date !== fixture.date),
          save: () => onSave(moved, "Rearrange the Match", "Match Rearranged"),
        };

  return (
    <ActionDialog
      title="Change Match"
      description={`${nameOf(fixture.homeId)} v ${nameOf(fixture.awayId)}, ${fixture.isPostponed ? "postponed from" : "on"} ${formatDate(fixture.date)}.`}
      action={change.action}
      canAct={change.canAct}
      isBusy={isBusy}
      onAct={change.save}
      onClose={onClose}
    >
      <div className="space-y-4">
        <Choice
          label="What to change"
          options={fixture.isPostponed ? [NEW_DATE, VENUE] : [NEW_DATE, POSTPONE, VENUE]}
          value={choice}
          onChange={setChoice}
          className={fixture.isPostponed ? "grid-cols-2" : "grid-cols-3"}
        />
        {isMoving ? (
          <VenueField leagueId={leagueId} season={shown} value={venue} onChange={setVenue} />
        ) : isPostponing ? (
          <p>It stays in the fixtures, marked as postponed, until you give it a new date.</p>
        ) : (
          <DateField label="New date" value={date} onChange={setDate} startDate={season.startDate} />
        )}
        {choice === NEW_DATE && (
          <div aria-live="polite">
            {toCheck.map((warning) => (
              <p key={warning} className="flex items-center gap-2 text-sm text-amber-800 dark:text-amber-300">
                <TriangleAlert aria-hidden className="h-4 w-4 shrink-0" />
                {warning}
              </p>
            ))}
          </div>
        )}
      </div>
    </ActionDialog>
  );
}
