"use client";

import { useState } from "react";
import { TriangleAlert } from "lucide-react";
import ActionDialog from "@/components/action-dialog";
import Choice from "@/components/choice";
import { DateField } from "@/components/fixture-fields";
import { activeFixtures, dateProblem, formatDate, postpone, rearrange, warnings } from "@/lib/fixtures";
import type { Fixture, PlayedDivision } from "@/lib/league";

const NEW_DATE = "New date";
const POSTPONE = "Postpone";

interface RearrangeDialogProps {
  division: PlayedDivision;
  fixture: Fixture;
  isBusy: boolean;
  onSave: (fixture: Fixture) => void;
  onClose: () => void;
}

/** A match that can't be played on its date (spec: leagues, D49): given another, or postponed until there is one. */
export default function RearrangeDialog({ division, fixture, isBusy, onSave, onClose }: RearrangeDialogProps) {
  const [choice, setChoice] = useState(NEW_DATE);
  const [date, setDate] = useState("");
  const { teams, freeWeeks, season } = division;
  const sides = teams.filter(({ teamId }) => teamId === fixture.homeId || teamId === fixture.awayId);
  const nameOf = (id: string) => sides.find(({ teamId }) => teamId === id)!.name;
  const isPostponing = choice === POSTPONE;
  const isDate = dateProblem(date, season.startDate) === null;

  const moved = rearrange(fixture, date);
  const fixtures = [...activeFixtures(division.fixtures, teams).filter(({ fixtureId }) => fixtureId !== fixture.fixtureId), moved].filter((other) => other.date === date);
  const toCheck = isDate ? warnings({ date, fixtures, freeWeeks: freeWeeks.filter((week) => week.date === date) }, sides, season.startDate) : [];

  return (
    <ActionDialog
      title="Rearrange Match"
      description={`${nameOf(fixture.homeId)} v ${nameOf(fixture.awayId)}, ${fixture.isPostponed ? "postponed from" : "on"} ${formatDate(fixture.date)}.`}
      action={isPostponing ? "Postpone" : "Rearrange"}
      canAct={isPostponing || (isDate && (fixture.isPostponed || date !== fixture.date))}
      isBusy={isBusy}
      onAct={() => onSave(isPostponing ? postpone(fixture) : moved)}
      onClose={onClose}
    >
      <div className="space-y-4">
        {!fixture.isPostponed && <Choice label="What to do" options={[NEW_DATE, POSTPONE]} value={choice} onChange={setChoice} className="grid-cols-2" />}
        {isPostponing ? (
          <p>It stays in the fixtures, marked as postponed, until you give it a new date.</p>
        ) : (
          <DateField label="New date" value={date} onChange={setDate} startDate={season.startDate} />
        )}
        {!isPostponing && (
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
