"use client";

import { useCallback, useId, useState } from "react";
import ActionDialog from "@/components/action-dialog";
import { DateField, Picker } from "@/components/fixture-fields";
import VenueField from "@/components/venue-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLoaded } from "@/hooks/use-loaded";
import { divisionName } from "@/lib/division-names";
import type { PlayedDivision, PlayOff, Season } from "@/lib/league";
import { calendarDate } from "@/lib/league-home";
import { fetchDivision } from "@/lib/league-requests";
import { isPlayOff, newPlayOff, PLAY_OFF_FORMATS, PLAY_OFF_TITLE_MAX_LENGTH, type PlayOffInputs, playOffInputs, sidesIn } from "@/lib/play-offs";

interface PlayOffDialogProps {
  leagueId: string;
  season: Season;
  /** The one showing. */
  division: PlayedDivision;
  /** Null for a new one. */
  playOff: PlayOff | null;
  isBusy: boolean;
  onSave: (inputs: PlayOffInputs) => void;
  onDelete: () => void;
  onClose: () => void;
}

/**
 * Adding a play-off, or changing or deleting one (spec: leagues, D48), between any two teams of the season. Once it has a
 * result, that's for its teams and format, so only its title and date can change.
 */
export default function PlayOffDialog({ leagueId, season, division, playOff, isBusy, onSave, onDelete, onClose }: PlayOffDialogProps) {
  const id = useId();
  const [inputs, setInputs] = useState(() => (playOff === null ? newPlayOff(division.season.rules.bestOf, calendarDate(new Date())) : playOffInputs(playOff)));
  const [isDeleting, setIsDeleting] = useState(false);
  const { seasonId, divisionCount } = season;
  const load = useCallback(
    () => Promise.all(Array.from({ length: divisionCount }, (_, index) => fetchDivision(leagueId, seasonId, index + 1))),
    [leagueId, seasonId, divisionCount],
  );
  const { state, retry } = useLoaded(load);
  const isPlayed = playOff !== null && playOff.result !== null;

  if (isDeleting) {
    return (
      <ActionDialog
        title={`Delete ${playOff!.title}?`}
        description={isPlayed ? "Its result goes too. This can't be undone." : "This can't be undone."}
        action="Delete Play-Off"
        isDangerous
        isBusy={isBusy}
        onAct={onDelete}
        onClose={() => setIsDeleting(false)}
      />
    );
  }

  const divisions = state.kind === "ready" ? state.value : [];
  const team = (label: string, side: "homeId" | "awayId", other: "homeId" | "awayId") => (
    <Picker label={label} value={inputs[side]} disabled={divisions.length === 0} onChange={(teamId) => setInputs({ ...inputs, [side]: teamId })}>
      <option value="">{divisions.length === 0 ? "Loading…" : label.split(" ")[0]}</option>
      {divisions.map((each) => {
        // A team can't play itself.
        const options = sidesIn(each)
          .filter(({ teamId }) => teamId !== inputs[other])
          .map(({ teamId, name }) => (
            <option key={teamId} value={teamId}>
              {name}
            </option>
          ));
        return divisionCount === 1 ? (
          options
        ) : (
          <optgroup key={each.division} label={divisionName(season.divisionNames, each.division)}>
            {options}
          </optgroup>
        );
      })}
    </Picker>
  );
  return (
    <ActionDialog
      title={playOff === null ? "Add a Play-Off" : "Change Play-Off"}
      description={
        isPlayed
          ? "To change its teams or format, clear its result first."
          : `Any two of the season's teams${divisionCount > 1 ? ", from one division or two" : ""}. If they're level on points in the same division, the winner goes above the loser in the table.`
      }
      action={playOff === null ? "Add Play-Off" : "Save"}
      canAct={isPlayOff(inputs, season.startDate)}
      isBusy={isBusy}
      onAct={() => onSave(inputs)}
      onClose={onClose}
    >
      <div className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor={`${id}title`}>Title</Label>
          <Input
            id={`${id}title`}
            value={inputs.title}
            onChange={(event) => setInputs({ ...inputs, title: event.target.value })}
            maxLength={PLAY_OFF_TITLE_MAX_LENGTH}
            autoComplete="off"
            className="h-12 text-base"
          />
        </div>
        <DateField label="Date" value={inputs.date} onChange={(date) => setInputs({ ...inputs, date })} startDate={season.startDate} />
        {!isPlayed && state.kind === "error" && (
          <div className="flex items-center justify-between gap-3">
            <p>The teams couldn&apos;t be loaded.</p>
            <Button type="button" variant="outline" className="h-11" onClick={retry}>
              Try again
            </Button>
          </div>
        )}
        {!isPlayed && state.kind !== "error" && (
          <>
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
              {team("Home team", "homeId", "awayId")}
              <span className="text-muted-foreground">v</span>
              {team("Away team", "awayId", "homeId")}
            </div>
            <Picker label="Format" value={String(inputs.bestOf)} onChange={(bestOf) => setInputs({ ...inputs, bestOf: Number(bestOf) })}>
              {PLAY_OFF_FORMATS.map((bestOf) => (
                <option key={bestOf} value={bestOf}>
                  Best of {bestOf}
                </option>
              ))}
            </Picker>
          </>
        )}
        <VenueField leagueId={leagueId} season={season} value={inputs.venue} onChange={(venue) => setInputs({ ...inputs, venue })} />
        {playOff !== null && (
          <Button type="button" variant="outline" className="h-12 text-red-700 dark:text-red-300" disabled={isBusy} onClick={() => setIsDeleting(true)}>
            Delete this play-off
          </Button>
        )}
      </div>
    </ActionDialog>
  );
}
