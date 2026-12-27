"use client";

import { useState } from "react";
import ActionDialog from "@/components/action-dialog";
import Choice from "@/components/choice";
import FixtureFields, { DateField, isFixture } from "@/components/fixture-fields";
import { formatDate, movedCount, moveDay, moveProblem } from "@/lib/fixtures";
import type { Fixture, Team } from "@/lib/league";

interface EditFixtureDialogProps {
  fixture: Fixture;
  fixtures: readonly Fixture[];
  teams: readonly Team[];
  startDate: string;
  isLive: boolean;
  onChange: (fixture: Fixture) => void;
  onClose: () => void;
}

/** Changing a fixture's date or teams; only its date once the season is live (spec: leagues, D12, D18). */
export function EditFixtureDialog({ fixture, fixtures, teams, startDate, isLive, onChange, onClose }: EditFixtureDialogProps) {
  const [inputs, setInputs] = useState(fixture);
  return (
    <ActionDialog
      title={isLive ? "Change Date" : "Change Fixture"}
      description={isLive ? "The season is live, so only the date can change." : "Change its date or either team."}
      action="Change"
      canAct={isFixture(inputs, startDate)}
      onAct={() => onChange(inputs)}
      onClose={onClose}
    >
      <FixtureFields
        value={inputs}
        onChange={(next) => setInputs({ ...fixture, ...next })}
        others={fixtures.filter((other) => other.fixtureId !== fixture.fixtureId)}
        teams={teams}
        startDate={startDate}
        dateOnly={isLive}
      />
    </ActionDialog>
  );
}

const ONE_DAY = "This date only";
const AND_LATER = "And all later dates";

interface MoveDayDialogProps {
  date: string;
  fixtures: readonly Fixture[];
  startDate: string;
  /** With the list as it'd then be, and how many moved. */
  onMove: (fixtures: Fixture[], count: number) => void;
  onClose: () => void;
}

/** Moving a whole match day, alone or with every later one (spec: leagues, D19): a Christmas break in one change. */
export function MoveDayDialog({ date, fixtures, startDate, onMove, onClose }: MoveDayDialogProps) {
  const [to, setTo] = useState(date);
  const [scope, setScope] = useState(ONE_DAY);
  const andLater = scope === AND_LATER;
  const count = movedCount(fixtures, date, andLater);
  return (
    <ActionDialog
      title="Move Match Day"
      description={`Move ${formatDate(date)} to another date. Later dates can move by the same number of days.`}
      action={`Move ${count} ${count === 1 ? "Fixture" : "Fixtures"}`}
      canAct={to !== date && moveProblem(fixtures, date, to, andLater, startDate) === null}
      onAct={() => onMove(moveDay(fixtures, date, to, andLater), count)}
      onClose={onClose}
    >
      <div className="space-y-4">
        <DateField label="New date" value={to} onChange={setTo} startDate={startDate} />
        <Choice label="What to move" options={[ONE_DAY, AND_LATER]} value={scope} onChange={setScope} className="grid-cols-2" />
      </div>
    </ActionDialog>
  );
}

/** Before a season goes live, which fixes everything but its dates (spec: leagues, D12). */
export function GoLiveDialog({ seasonName, hasEdits, onGoLive, onClose }: { seasonName: string; hasEdits: boolean; onGoLive: () => void; onClose: () => void }) {
  return (
    <ActionDialog
      title={`Go Live with ${seasonName}?`}
      description={`${hasEdits ? "Your changes will be saved. " : ""}Its teams, rules and list of fixtures are then fixed. You can still change dates, for a postponed match.`}
      action="Go Live"
      onAct={onGoLive}
      onClose={onClose}
    />
  );
}
