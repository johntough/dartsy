"use client";

import { useEffect, useState } from "react";
import { Trophy } from "lucide-react";
import Choice from "@/components/choice";
import CreationCodeInput from "@/components/creation-code-input";
import TournamentFormatInput, { DEFAULT_FORMAT, StartingScoreInput, toFormat } from "@/components/tournament-format-input";
import { TournamentGroupOptionsInput, TournamentSplitInput } from "@/components/tournament-groups-input";
import TournamentMaximumInput from "@/components/tournament-maximum-input";
import TournamentPlayersInput from "@/components/tournament-players-input";
import TournamentStartInput from "@/components/tournament-start-input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import ScreenHeading from "@/components/screen-heading";
import StepBar from "@/components/step-bar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import VenueCombobox from "@/components/venue-combobox";
import { useCreationCode } from "@/hooks/use-creation-code";
import { useToast } from "@/hooks/use-toast";
import { hasStatus } from "@/lib/api-request";
import { DEFAULT_GROUP_BEST_OF, DEFAULT_MAX_PLAYERS, type GroupSplit, playersToSplit, splitFor } from "@/lib/group-setup";
import {
  MAX_BOARDS,
  TOURNAMENT_NAME_MAX_LENGTH,
  type Tournament,
  type Venue,
} from "@/lib/tournament";
import { playerLimits, readMaximum } from "@/lib/tournament-players";
import { createTournament, fetchVenues } from "@/lib/tournament-requests";
import { dateProblem, type StartInputs, toStartsAt } from "@/lib/tournament-time";
import { canAddVenue, exactVenue } from "@/lib/venues";

interface TournamentWizardProps {
  /** Called with the tournament once it's stored. */
  onCreated: (tournament: Tournament) => void;
  onCancel: () => void;
}

const STEP_NAMES = { 1: "Code", 2: "Name, venue, date and format", 3: "Players", 4: "Groups" };

const DEFAULT_BOARDS = 4;
/** A knockout's (spec: tournament-registration, Q6). */
const DEFAULT_KNOCKOUT_MAXIMUM = "32";

const DRAW_ONLY = "Draw only";
const SCORED = "Draw and scoring";
const LIVE_VIEWING = "Draw, scoring & live viewing";

const SCORING_NOTES: Record<string, string> = {
  [DRAW_ONLY]: "You enter each match's result yourself.",
  [SCORED]:
    "Each board's matches are scored on a device you pair with it, such as a tablet. This can't be changed later, but the number of boards can.",
  [LIVE_VIEWING]:
    "As Draw and scoring, and anyone signed in can watch a live match from the bracket, visit by visit. This can't be changed later, but the number of boards can.",
};

const TYPES = [
  { hasGroups: false, name: "Knockout", note: "Lose a match and you're out." },
  { hasGroups: true, name: "Groups, then knockout", note: "Everyone plays the others in their group, and the best go through. For 8 to 48 players, with a board for each group." },
];

/** "Tournament 16 Dec": a name to start from, which the creator will usually change. */
function defaultName(): string {
  return `Tournament ${new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;
}

/**
 * Making a tournament (spec: tournaments, D1-D4, D24; tournament-board-scoring, D1, D27, D28; tournament-live-viewing,
 * D4; creation-codes, D11; group-tournaments, D1-D4): the code that lets them, then its type, name, venue, date, time,
 * format and whether its matches are scored on boards, then any players known of (spec: tournament-registration), then how they're split if it has groups. The draw comes later, from the tournament's own page. Going back from the players
 * keeps them. The tournament's ID is made when the wizard opens, so if the request fails after it was stored, trying again
 * returns the same tournament rather than making a second one.
 */
export default function TournamentWizard({ onCreated, onCancel }: TournamentWizardProps) {
  const { toast } = useToast();
  const [tournamentId] = useState(() => crypto.randomUUID());
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const creationCode = useCreationCode("tournament");
  const [name, setName] = useState(defaultName);
  const [venueName, setVenueName] = useState("");
  const [venues, setVenues] = useState<Venue[] | null>(null);
  // Both empty to start with, so they're always a choice (D27).
  const [start, setStart] = useState<StartInputs>({ date: "", time: "" });
  const [hasGroups, setHasGroups] = useState(false);
  const [groupOptions, setGroupOptions] = useState({ maxPlayers: DEFAULT_MAX_PLAYERS, bestOf: DEFAULT_GROUP_BEST_OF });
  const [typedMaximum, setTypedMaximum] = useState(DEFAULT_KNOCKOUT_MAXIMUM);
  const [chosenSplit, setChosenSplit] = useState<GroupSplit | null>(null);
  const [isPublic, setIsPublic] = useState(true);
  const [format, setFormat] = useState(DEFAULT_FORMAT);
  const [scoringChoice, setScoringChoice] = useState(DRAW_ONLY);
  const [boardCount, setBoardCount] = useState(DEFAULT_BOARDS);
  const [startingScore, setStartingScore] = useState<number>(501);
  const [players, setPlayers] = useState<string[]>([]);
  const [isRegistrationOpen, setIsRegistrationOpen] = useState(true);
  const [isCreating, setIsCreating] = useState(false);

  useEffect(() => {
    let current = true;
    fetchVenues().then(
      (loaded) => current && setVenues(loaded),
      (error) => {
        // Venues are only suggestions: any name can still be typed, and is added as a new one if it's new.
        console.error("Couldn't load the venues", error);
        if (current) setVenues([]);
      },
    );
    return () => {
      current = false;
    };
  }, []);

  const isScored = scoringChoice !== DRAW_ONLY;

  const trimmedName = name.trim();
  const venueChosen = venueName.trim() !== "" && (exactVenue(venues ?? [], venueName) !== undefined || canAddVenue(venues ?? [], venueName));
  const startProblem = dateProblem(start.date, new Date());
  const startsAt = toStartsAt(start);
  const limits = playerLimits(hasGroups);
  const maxPlayers = hasGroups ? groupOptions.maxPlayers : readMaximum(typedMaximum, limits.fewest, limits.most);
  const canGoOn = trimmedName !== "" && venueChosen && startsAt !== null && startProblem === null && maxPlayers !== null;

  const isOverFull = maxPlayers !== null && players.length > maxPlayers;
  const toSplit = playersToSplit(players.length, groupOptions.maxPlayers);
  const lastStep = hasGroups ? 4 : 3;

  const submitCode = async () => {
    if (await creationCode.check()) setStep(2);
  };

  const create = async () => {
    if (startsAt === null || maxPlayers === null) return;
    setIsCreating(true);
    try {
      const venue = exactVenue(venues ?? [], venueName);
      onCreated(
        await createTournament({
          tournamentId,
          name: trimmedName,
          venueName: venue?.displayName ?? venueName.trim(),
          startsAt,
          format: toFormat(format),
          players,
          isRegistrationOpen,
          code: creationCode.code,
          ...(hasGroups && {
            groupStage: { ...groupOptions, ...splitFor(toSplit, chosenSplit)!, startingScore },
            isPublic,
          }),
          ...(!hasGroups && { maxPlayers }),
          ...(!hasGroups && isScored && {
            scoring: { startingScore, boardCount, ...(scoringChoice === LIVE_VIEWING && { liveViewing: true as const }) },
          }),
        }),
      );
    } catch (error) {
      console.error("Couldn't create the tournament", error);
      setIsCreating(false);
      if (hasStatus(error, 403)) {
        // Used or expired since it was checked. Everything else is kept (D15).
        creationCode.refuse();
        return setStep(1);
      }
      toast({ title: "Couldn't Create the Tournament", description: "Please try again.", variant: "destructive" });
    }
  };

  return (
    // One screen high: the step scrolls, the buttons stay at the bottom.
    <main className="flex h-[100dvh] w-full flex-col items-center bg-secondary p-2 sm:p-4">
      <Card className="flex max-h-full w-full max-w-2xl flex-col overflow-hidden shadow-2xl">
        <div className="min-h-0 flex-1 overflow-y-auto">
          {/* Cancel and Back are at the bottom, with Next: a form's buttons, together. */}
          <ScreenHeading icon={Trophy} title="New Tournament" />
          <StepBar step={step} of={lastStep} name={STEP_NAMES[step]} />
          <CardContent className="px-4 pt-5 sm:px-6">
            {step === 1 ? (
              <CreationCodeInput kind="tournament" {...creationCode.input} onEnter={submitCode} />
            ) : step === 2 ? (
              <div className="space-y-6">
                <fieldset className="space-y-2">
                  <legend className="mb-2 text-lg font-medium">Type</legend>
                  {TYPES.map((type) => (
                    <label
                      key={type.name}
                      className="flex cursor-pointer items-start gap-3 rounded-md border p-4 has-checked:border-primary has-checked:bg-muted"
                    >
                      <input
                        type="radio"
                        name="tournamentType"
                        checked={hasGroups === type.hasGroups}
                        onChange={() => setHasGroups(type.hasGroups)}
                        aria-label={type.name}
                        aria-describedby={`type-${type.hasGroups}`}
                        className="mt-1 h-5 w-5 shrink-0 accent-primary"
                      />
                      <span>
                        <span className="block text-lg">{type.name}</span>
                        <span id={`type-${type.hasGroups}`} className="block text-sm text-muted-foreground">
                          {type.note}
                        </span>
                      </span>
                    </label>
                  ))}
                </fieldset>
                <div className="space-y-2">
                  <Label htmlFor="tournamentName" className="text-lg">
                    Tournament name
                  </Label>
                  <Input
                    id="tournamentName"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    maxLength={TOURNAMENT_NAME_MAX_LENGTH}
                    autoComplete="off"
                    autoCapitalize="words"
                    className="h-14 text-xl"
                  />
                </div>
                <VenueCombobox venues={venues} value={venueName} onChange={setVenueName} />
                <TournamentStartInput value={start} onChange={setStart} problem={startProblem} />
                {hasGroups ? (
                  <>
                    <TournamentGroupOptionsInput
                      value={{ ...groupOptions, format, startingScore }}
                      onChange={({ format: nextFormat, startingScore: nextScore, ...options }) => {
                        setFormat(nextFormat);
                        setStartingScore(nextScore);
                        setGroupOptions(options);
                      }}
                    />
                    <div className="space-y-2 rounded-md border p-4">
                      <div className="flex items-center justify-between gap-4">
                        <Label htmlFor="isPublic" className="text-lg">
                          Anyone with the link can view
                        </Label>
                        <Switch id="isPublic" checked={isPublic} onCheckedChange={setIsPublic} aria-describedby="isPublicNote" />
                      </div>
                      <p id="isPublicNote" className="text-sm text-muted-foreground">
                        {isPublic
                          ? "Once the draw is made, players' names and results are public. You can change this at any time."
                          : "Only signed-in Dartsy players can see it. You can change this at any time."}
                      </p>
                    </div>
                  </>
                ) : (
                  <>
                    <TournamentMaximumInput value={typedMaximum} onChange={setTypedMaximum} />
                    <TournamentFormatInput value={format} onChange={setFormat} />
                    <section aria-labelledby="scoringChoice" className="space-y-4 rounded-md border p-4">
                      <h2 id="scoringChoice" className="text-lg font-medium">
                        Scoring
                      </h2>
                      <Choice
                        label="Scoring"
                        options={[DRAW_ONLY, SCORED, LIVE_VIEWING]}
                        value={scoringChoice}
                        onChange={setScoringChoice}
                        className="grid-cols-3"
                        wrap
                      />
                      <p className="text-sm text-muted-foreground">{SCORING_NOTES[scoringChoice]}</p>
                      {isScored && (
                        <>
                          <StartingScoreInput value={startingScore} onChange={setStartingScore} />
                          <div className="space-y-2">
                            <div className="flex items-baseline justify-between">
                              <span className="text-lg">Boards</span>
                              <span className="text-lg font-semibold">{boardCount}</span>
                            </div>
                            <Slider
                              aria-label="Number of boards"
                              value={[boardCount]}
                              min={1}
                              max={MAX_BOARDS}
                              step={1}
                              onValueChange={([next]) => setBoardCount(next!)}
                              className="h-8"
                            />
                          </div>
                        </>
                      )}
                    </section>
                    <p className="text-sm text-muted-foreground">Tournaments are visible to all Dartsy players.</p>
                  </>
                )}
              </div>
            ) : step === 3 ? (
              <div className="space-y-6">
                <div className="space-y-2 rounded-md border p-4">
                  <div className="flex items-center justify-between gap-4">
                    <Label htmlFor="isRegistrationOpen" className="text-lg">
                      Players can register
                    </Label>
                    <Switch
                      id="isRegistrationOpen"
                      checked={isRegistrationOpen}
                      onCheckedChange={setIsRegistrationOpen}
                      aria-describedby="isRegistrationOpenNote"
                    />
                  </div>
                  <p id="isRegistrationOpenNote" className="text-sm text-muted-foreground">
                    {isRegistrationOpen
                      ? "Anyone signed in to Dartsy can put their name down. You confirm who's arrived before the draw. You can change this at any time."
                      : "Only you, and any administrators you invite, can add players. You can change this at any time."}
                  </p>
                </div>
                <TournamentPlayersInput players={players} onChange={setPlayers} min={limits.fewest} max={maxPlayers!} isPublic={hasGroups && isPublic} />
              </div>
            ) : (
              <TournamentSplitInput players={toSplit} isExpected={toSplit !== players.length} chosen={chosenSplit} onChoose={setChosenSplit} />
            )}
          </CardContent>
        </div>
        <div className="shrink-0 bg-background">
          <CardFooter className="flex justify-between gap-3 border-t p-4 sm:p-6">
            <Button
              variant="outline"
              onClick={step === 1 ? onCancel : () => setStep((step - 1) as 1 | 2 | 3)}
              disabled={isCreating}
              className="h-14 px-4 text-lg sm:px-8"
            >
              {step === 1 ? "Cancel" : "Back"}
            </Button>
            {step === 1 ? (
              <Button onClick={submitCode} disabled={!creationCode.canCheck} className="h-14 px-8 text-lg">
                {creationCode.isChecking ? "Checking…" : "Next"}
              </Button>
            ) : step === 2 ? (
              <Button onClick={() => setStep(3)} disabled={!canGoOn} className="h-14 px-8 text-lg">
                Next
              </Button>
            ) : step < lastStep ? (
              <Button onClick={() => setStep(4)} disabled={isOverFull} className="h-14 px-8 text-lg">
                Next
              </Button>
            ) : (
              <Button
                onClick={create}
                disabled={isOverFull || isCreating}
                className="h-14 min-w-0 px-3 text-lg sm:px-8"
              >
                {isCreating ? "Creating…" : "Create Tournament"}
              </Button>
            )}
          </CardFooter>
        </div>
      </Card>
    </main>
  );
}
