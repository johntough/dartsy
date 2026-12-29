"use client";

import { useState } from "react";
import ActionDialog from "@/components/action-dialog";
import Choice from "@/components/choice";
import FixtureFields, { DateField, isFixture } from "@/components/fixture-fields";
import FreeWeekFields from "@/components/free-week-fields";
import VenueField from "@/components/venue-field";
import { atVenue, formatDate, movedText, moveDay, moveProblem, rearrange } from "@/lib/fixtures";
import { type FreeWeekInputs, isFreeWeek, toFreeWeek } from "@/lib/free-weeks";
import { isVenue } from "@/lib/venues";
import type { Fixture, FreeWeek, Schedule, Season, Team } from "@/lib/league";

interface EditFixtureDialogProps {
  leagueId: string;
  season: Season;
  /** Every division's neutral venues, saved or not. */
  venues: readonly string[];
  fixture: Fixture;
  fixtures: readonly Fixture[];
  teams: readonly Team[];
  startDate: string;
  isLive: boolean;
  onChange: (fixture: Fixture) => void;
  onClose: () => void;
}

/** Changing a fixture's date, teams or venue; not its teams once the season is live (spec: leagues, D12, D18, D51). */
export function EditFixtureDialog({ leagueId, season, venues, fixture, fixtures, teams, startDate, isLive, onChange, onClose }: EditFixtureDialogProps) {
  // One that was postponed needs a new date, which it then has (D49).
  const [inputs, setInputs] = useState(() => rearrange(fixture, fixture.isPostponed ? "" : fixture.date));
  return (
    <ActionDialog
      title={isLive ? "Change Date or Venue" : "Change Fixture"}
      description={isLive ? "The season is live, so its teams can't change." : "Change its date, either team, or where it's played."}
      action="Change"
      canAct={isFixture(inputs, startDate) && isVenue(inputs.venue ?? null)}
      onAct={() => onChange(atVenue(inputs, inputs.venue ?? null))}
      onClose={onClose}
    >
      <FixtureFields
        value={inputs}
        onChange={(next) => setInputs({ ...inputs, ...next })}
        others={fixtures.filter((other) => other.fixtureId !== fixture.fixtureId)}
        teams={teams}
        startDate={startDate}
        dateOnly={isLive}
      />
      <VenueField
        leagueId={leagueId}
        season={season}
        unsaved={venues}
        value={inputs.venue ?? null}
        onChange={(venue) => setInputs({ ...inputs, venue: venue ?? undefined })} />
    </ActionDialog>
  );
}

interface EditFreeWeekDialogProps {
  week: FreeWeek;
  fixtures: readonly Fixture[];
  teams: readonly Team[];
  startDate: string;
  onChange: (week: FreeWeek) => void;
  onClose: () => void;
}

/** Changing anything about a free week, until the season finishes (spec: leagues, D47). */
export function EditFreeWeekDialog({ week, fixtures, teams, startDate, onChange, onClose }: EditFreeWeekDialogProps) {
  const [inputs, setInputs] = useState<FreeWeekInputs>(week);
  return (
    <ActionDialog
      title={week.kind === "team" ? "Change Free Week" : "Change Break"}
      description={week.kind === "team" ? "Change its date or team." : "Change its date or what it says."}
      action="Change"
      canAct={isFreeWeek(inputs, startDate)}
      onAct={() => onChange(toFreeWeek(week.freeWeekId, inputs))}
      onClose={onClose}
    >
      <FreeWeekFields
        value={inputs}
        onChange={setInputs}
        fixtures={fixtures}
        teams={teams}
        startDate={startDate}
      />
    </ActionDialog>
  );
}

const ONE_DAY = "This date only";
const AND_LATER = "And all later dates";

interface MoveDayDialogProps {
  date: string;
  schedule: Schedule;
  startDate: string;
  /** With everything as it'd then be, and what moved: "2 fixtures". */
  onMove: (schedule: Schedule, what: string) => void;
  onClose: () => void;
}

/** Moving a whole match day, alone or with every later one (spec: leagues, D19): a Christmas break in one change. */
export function MoveDayDialog({ date, schedule, startDate, onMove, onClose }: MoveDayDialogProps) {
  const [to, setTo] = useState(date);
  const [scope, setScope] = useState(ONE_DAY);
  const andLater = scope === AND_LATER;
  const what = movedText(schedule, date, andLater);
  return (
    <ActionDialog
      title="Move Match Day"
      description={`Move ${formatDate(date)} to another date. Later dates can move by the same number of days.`}
      action={`Move ${what.replace(/\b[fw]/g, (letter) => letter.toUpperCase())}`}
      canAct={to !== date && moveProblem(schedule, date, to, andLater, startDate) === null}
      onAct={() => onMove(moveDay(schedule, date, to, andLater), what)}
      onClose={onClose}
    >
      <div className="space-y-4">
        <DateField label="New date" value={to} onChange={setTo} startDate={startDate} />
        <Choice label="What to move" options={[ONE_DAY, AND_LATER]} value={scope} onChange={setScope} className="grid-cols-2" />
      </div>
    </ActionDialog>
  );
}

/** Before a season goes live, which fixes everything but its dates and free weeks (spec: leagues, D12, D47). */
export function GoLiveDialog({ seasonName, hasEdits, onGoLive, onClose }: { seasonName: string; hasEdits: boolean; onGoLive: () => void; onClose: () => void }) {
  return (
    <ActionDialog
      title={`Go Live with ${seasonName}?`}
      description={`${hasEdits ? "Your changes will be saved. " : ""}Its teams, rules and list of fixtures are then fixed. You can still change dates, for a postponed match, and add free weeks.`}
      action="Go Live"
      onAct={onGoLive}
      onClose={onClose}
    />
  );
}
