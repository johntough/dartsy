"use client";

import { useCallback, useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import ActionDialog from "@/components/action-dialog";
import { Picker } from "@/components/fixture-fields";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useLoaded } from "@/hooks/use-loaded";
import { DIVISION_NAME_MAX_LENGTH, divisionName, type DivisionNames, divisionNamesProblem } from "@/lib/division-names";
import { activeTeams } from "@/lib/fixtures";
import { type PlayedDivision, type Removal, type Season, SEASON_NAME_MAX_LENGTH, type Team, TEAM_NAME_MAX_LENGTH } from "@/lib/league";
import { matchCounts } from "@/lib/league-home";
import { fetchPlayedDivision } from "@/lib/league-requests";
import { renameProblem, seasonNameProblem, startLimits, startProblem } from "@/lib/league-setup";

/*
 * What Manage asks before it changes a season or a league (spec: leagues, D12-D14, D37, D46).
 */

interface AskProps {
  isBusy: boolean;
  onAct: () => void;
  onClose: () => void;
}

/** How many of a season's matches have been played, over every division. */
function useMatchCounts(leagueId: string, { seasonId, divisionCount }: Season) {
  const load = useCallback(
    async () => {
      const divisions = await Promise.all(Array.from({ length: divisionCount }, (_, index) => fetchPlayedDivision(leagueId, seasonId, index + 1)));
      return { ...matchCounts(divisions), removed: divisions.flatMap(({ teams }) => teams).filter(({ removal }) => removal !== undefined) };
    },
    [leagueId, seasonId, divisionCount],
  );
  return useLoaded(load).state;
}

const matches = (count: number) => `${count} ${count === 1 ? "match" : "matches"}`;

/** Finishing early is allowed, but not without saying what's left (D14). */
export function FinishSeasonDialog({ leagueId, season, ...ask }: AskProps & { leagueId: string; season: Season }) {
  const counts = useMatchCounts(leagueId, season);
  const left =
    counts.kind === "loading"
      ? "Checking its results…"
      : counts.kind === "error"
        ? "Its results couldn't be checked, so some matches may not have been played."
        : counts.value.unplayed === 0
          ? "Every match has been played."
          : `${matches(counts.value.unplayed)} without a result will stay unplayed.`;
  return (
    <ActionDialog
      {...ask}
      title={`Finish ${season.name}?`}
      description={`${left} Its results are then fixed, but you can add play-offs. You can reopen it if no other season is live.`}
      action="Finish Season"
      canAct={counts.kind !== "loading"}
    />
  );
}

/** Undoes going live too soon, while there's nothing to lose (D13). */
export function BackToDraftDialog({ leagueId, season, ...ask }: AskProps & { leagueId: string; season: Season }) {
  const counts = useMatchCounts(leagueId, season);
  const played = counts.kind === "ready" ? counts.value.played : 0;
  // Its results may be void, but they're still there.
  const removed = counts.kind === "ready" ? counts.value.removed[0] : undefined;
  return (
    <ActionDialog
      {...ask}
      title={`Make ${season.name} a Draft Again?`}
      description={
        removed !== undefined
          ? `${removed.name} was removed from it. Put it back first.`
          : played > 0
          ? `It has ${matches(played)} with a result. Clear them first.`
          : "Only administrators will see it, and its fixtures can be changed, until it goes live again."
      }
      action="Back to Draft"
      canAct={counts.kind !== "loading" && played === 0 && removed === undefined}
    />
  );
}

export function ReopenSeasonDialog({ season, ...ask }: AskProps & { season: Season }) {
  return (
    <ActionDialog {...ask} title={`Reopen ${season.name}?`} description="It will be live again, so results can be entered and corrected." action="Reopen Season" />
  );
}

export function DeleteDraftDialog({ season, ...ask }: AskProps & { season: Season }) {
  return (
    <ActionDialog
      {...ask}
      title={`Delete ${season.name}?`}
      description="The draft and its fixtures go for good. This can't be undone."
      action="Delete Draft"
      isDangerous
    />
  );
}

/** Everything goes, for everyone, so it asks for the league's name (D37). */
export function DeleteLeagueDialog({ name, ...ask }: AskProps & { name: string }) {
  const [typed, setTyped] = useState("");
  return (
    <ActionDialog
      {...ask}
      title={`Delete ${name}?`}
      description={`Every season, result and stat goes for everyone, and its link stops working. This can't be undone. To go ahead, type ${name}`}
      action={ask.isBusy ? "Deleting…" : "Delete League"}
      isDangerous
      canAct={typed.trim().toLowerCase() === name.toLowerCase()}
    >
      <Input aria-label="League name" value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" className="h-12 text-base" />
    </ActionDialog>
  );
}

interface EditSeasonDialogProps {
  season: Season;
  /** The league's other seasons' names. */
  others: string[];
  isBusy: boolean;
  onSave: (edit: { name: string; startDate: string }) => void;
  onClose: () => void;
}

/** A season's name, and its start date while it's a draft. */
export function EditSeasonDialog({ season, others, isBusy, onSave, onClose }: EditSeasonDialogProps) {
  const [name, setName] = useState(season.name);
  const [startDate, setStartDate] = useState(season.startDate);
  const isDraft = season.status === "draft";
  const now = new Date();
  // One set long ago can stay as it is.
  const badDate = startDate === season.startDate ? null : startDate === "" ? "Choose a date" : startProblem(startDate, now);
  const problem = seasonNameProblem(name, others) ?? badDate;
  const isChanged = name.trim() !== season.name || startDate !== season.startDate;
  return (
    <ActionDialog
      title={isDraft ? "Name and Start Date" : "Rename Season"}
      description={isDraft ? "Its fixtures keep the dates they have." : "Its results and table stay as they are."}
      action="Save"
      isBusy={isBusy}
      canAct={isChanged && problem === null}
      onAct={() => onSave({ name: name.trim(), startDate })}
      onClose={onClose}
    >
      <div className="space-y-2">
        <Label htmlFor="seasonName">Name</Label>
        <Input id="seasonName" value={name} onChange={(event) => setName(event.target.value)} maxLength={SEASON_NAME_MAX_LENGTH} autoComplete="off" className="h-12 text-base" />
      </div>
      {isDraft && (
        <div className="space-y-2">
          <Label htmlFor="seasonStart">Start date</Label>
          <Input
            id="seasonStart"
            type="date"
            {...startLimits(now)}
            value={startDate}
            onChange={(event) => setStartDate(event.target.value)}
            className="h-12 min-w-0 appearance-none text-base"
          />
        </div>
      )}
      <Problem text={problem} />
    </ActionDialog>
  );
}

interface NameDivisionsDialogProps {
  season: Season;
  isBusy: boolean;
  onSave: (names: string[]) => void;
  onClose: () => void;
}

/** What a season's divisions are called, at any time (D52). */
export function NameDivisionsDialog({ season: { divisionCount, divisionNames }, isBusy, onSave, onClose }: NameDivisionsDialogProps) {
  const id = useId();
  const before = Array.from({ length: divisionCount }, (_, index) => divisionNames?.[index] ?? "");
  const [names, setNames] = useState(before);
  const problem = divisionNamesProblem(names);
  return (
    <ActionDialog
      title="Division Names"
      description="Call them what you like, such as Gold and Silver. One left empty goes by its number. The next season starts with the same names."
      action="Save"
      isBusy={isBusy}
      canAct={names.some((name, index) => name.trim() !== before[index]) && problem === null}
      onAct={() => onSave(names.map((name) => name.trim()))}
      onClose={onClose}
    >
      {names.map((name, index) => (
        <div key={index} className="space-y-1">
          <Label htmlFor={`${id}${index}`}>Division {index + 1}</Label>
          <Input
            id={`${id}${index}`}
            value={name}
            placeholder={`Division ${index + 1}`}
            onChange={(event) => setNames(names.with(index, event.target.value))}
            maxLength={DIVISION_NAME_MAX_LENGTH}
            autoComplete="off"
            autoCapitalize="words"
            className="h-12 text-base"
          />
        </div>
      ))}
      <Problem text={problem} />
    </ActionDialog>
  );
}

interface RenameTeamDialogProps {
  divisionNames: DivisionNames;
  division: PlayedDivision;
  isBusy: boolean;
  onSave: (teamId: string, name: string) => void;
  onClose: () => void;
}

/** Renaming one of a division's teams (D12): its fixtures and results stay, and the next season starts from the new name. */
export function RenameTeamDialog({ divisionNames, division: { division, teams }, isBusy, onSave, onClose }: RenameTeamDialogProps) {
  const [teamId, setTeamId] = useState(teams[0]!.teamId);
  const team = teams.find((other) => other.teamId === teamId)!;
  const [name, setName] = useState(team.name);
  const isChanged = name.trim() !== team.name;
  const problem = isChanged ? renameProblem(name, teams.filter((other) => other !== team).map((other) => other.name)) : null;
  return (
    <ActionDialog
      title="Rename a Team"
      description={`${divisionName(divisionNames, division)}. Its fixtures and results stay as they are. No two teams in the season can have the same name.`}
      action="Rename"
      isBusy={isBusy}
      canAct={isChanged && problem === null}
      onAct={() => onSave(teamId, name.trim())}
      onClose={onClose}
    >
      <div className="space-y-2">
        <Label htmlFor="renamedTeam">Team</Label>
        <div className="relative">
          <select
            id="renamedTeam"
            value={teamId}
            onChange={(event) => {
              setTeamId(event.target.value);
              setName(teams.find((other) => other.teamId === event.target.value)!.name);
            }}
            className="h-12 w-full appearance-none truncate rounded-md border border-input bg-background pl-3 pr-8 text-base ring-offset-background focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            {teams.map((other) => (
              <option key={other.teamId} value={other.teamId}>
                {other.name}
              </option>
            ))}
          </select>
          <ChevronDown aria-hidden className="pointer-events-none absolute right-2.5 top-4 h-4 w-4 text-muted-foreground" />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="newTeamName">New name</Label>
        <Input id="newTeamName" value={name} onChange={(event) => setName(event.target.value)} maxLength={TEAM_NAME_MAX_LENGTH} autoComplete="off" autoCapitalize="words" className="h-12 text-base" />
      </div>
      <Problem text={problem} />
    </ActionDialog>
  );
}

interface RemoveTeamDialogProps {
  divisionNames: DivisionNames;
  division: PlayedDivision;
  isBusy: boolean;
  onSave: (team: Team, removal: Removal) => void;
  onClose: () => void;
}

/** Removing a team that has left part way through the season (D50): its results are void too, unless they're kept. */
export function RemoveTeamDialog({ divisionNames, division, isBusy, onSave, onClose }: RemoveTeamDialogProps) {
  const [teamId, setTeamId] = useState("");
  const [isVoid, setIsVoid] = useState(true);
  const team = division.teams.find((other) => other.teamId === teamId);
  const { fixtures, results } = division;
  const played = fixtures.filter(({ homeId, awayId, fixtureId }) => [homeId, awayId].includes(teamId) && results.some((result) => result.fixtureId === fixtureId)).length;
  return (
    <ActionDialog
      title="Remove a Team"
      description={`From ${divisionName(divisionNames, division.division)}, for the rest of the season. Its matches still to be played will be void. You can put it back later.`}
      action="Remove Team"
      isDangerous
      isBusy={isBusy}
      canAct={team !== undefined}
      onAct={() => onSave(team!, isVoid ? "void" : "keep")}
      onClose={onClose}
    >
      <Picker label="Team" value={teamId} onChange={setTeamId}>
        <option value="">Choose a team</option>
        {activeTeams(division.teams).map((other) => (
          <option key={other.teamId} value={other.teamId}>
            {other.name}
          </option>
        ))}
      </Picker>
      <div className="flex min-h-11 items-center justify-between gap-4">
        <Label htmlFor="voidResults" className="text-base">
          Remove its results too
        </Label>
        <Switch id="voidResults" checked={isVoid} onCheckedChange={setIsVoid} />
      </div>
      <p aria-live="polite" className="text-sm text-muted-foreground">
        {team !== undefined && `${team.name} has played ${matches(played)}. `}
        {isVoid
          ? "Results against it will be void: their points, 180s, high checkouts and best legs won't count for either team, and it leaves the table."
          : "Its results will still count for both teams, and it stays in the table."}
      </p>
    </ActionDialog>
  );
}

/** Undoes that: nothing was lost. */
export function PutBackDialog({ division, isBusy, onSave, onClose }: { division: PlayedDivision; isBusy: boolean; onSave: (team: Team) => void; onClose: () => void }) {
  const removed = division.teams.filter(({ removal }) => removal !== undefined);
  const [teamId, setTeamId] = useState(removed[0]!.teamId);
  return (
    <ActionDialog
      title="Put a Team Back"
      description="Its results count again, and its other matches can be played."
      action="Put Back"
      isBusy={isBusy}
      onAct={() => onSave(removed.find((team) => team.teamId === teamId)!)}
      onClose={onClose}
    >
      <Picker label="Team" value={teamId} onChange={setTeamId}>
        {removed.map((team) => (
          <option key={team.teamId} value={team.teamId}>
            {team.name}
          </option>
        ))}
      </Picker>
    </ActionDialog>
  );
}

function Problem({ text }: { text: string | null }) {
  return (
    <p aria-live="polite" className="text-sm text-red-700 empty:hidden dark:text-red-300">
      {text}
    </p>
  );
}
