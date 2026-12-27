"use client";

import { useEffect, useState } from "react";
import { Trophy } from "lucide-react";
import Choice from "@/components/choice";
import CreationCodeInput from "@/components/creation-code-input";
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
import { useToast } from "@/hooks/use-toast";
import { hasStatus } from "@/lib/api-request";
import { checkCode, CODE_REFUSED, wrongKind } from "@/lib/creation-codes";
import {
  type Format,
  MAX_BOARDS,
  MIN_PLAYERS,
  STARTING_SCORES,
  TOURNAMENT_NAME_MAX_LENGTH,
  type Tournament,
  type Venue,
} from "@/lib/tournament";
import { createTournament, fetchVenues } from "@/lib/tournament-requests";
import { dateProblem, type StartInputs, toStartsAt } from "@/lib/tournament-time";
import { canAddVenue, exactVenue } from "@/lib/venues";

interface TournamentWizardProps {
  /** Called with the tournament once it's stored. */
  onCreated: (tournament: Tournament) => void;
  onCancel: () => void;
}

const STEP_NAMES = { 1: "Code", 2: "Name, venue, date and format", 3: "Players" };

const DEFAULT_BEST_OF = 5;
const DEFAULT_BOARDS = 4;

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

/** "Tournament 16 Dec": a name to start from, which the creator will usually change. */
function defaultName(): string {
  return `Tournament ${new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;
}

/**
 * Making a tournament (spec: tournaments, D1-D4, D24; tournament-board-scoring, D1, D27, D28; tournament-live-viewing,
 * D4; creation-codes, D11): the code that lets them, then its name, venue, date, time, format and whether its matches are scored on boards, then its players. The draw comes later, from the tournament's own page. Going back from the players keeps
 * them. The tournament's ID is made when the wizard opens, so if the request fails after it was stored, trying again
 * returns the same tournament rather than making a second one.
 */
export default function TournamentWizard({ onCreated, onCancel }: TournamentWizardProps) {
  const { toast } = useToast();
  const [tournamentId] = useState(() => crypto.randomUUID());
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [code, setCode] = useState("");
  const [codeProblem, setCodeProblem] = useState<string | null>(null);
  /** The code that was found to be usable. Not checked again: once it's made the tournament, it would be refused. */
  const [checkedCode, setCheckedCode] = useState<string | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [name, setName] = useState(defaultName);
  const [venueName, setVenueName] = useState("");
  const [venues, setVenues] = useState<Venue[] | null>(null);
  // Both empty to start with, so they're always a choice (D27).
  const [start, setStart] = useState<StartInputs>({ date: "", time: "" });
  const [keepFormat, setKeepFormat] = useState(true);
  const [bestOf, setBestOf] = useState(DEFAULT_BEST_OF);
  const [rounds, setRounds] = useState({ earlierRounds: 3, quarterFinal: 5, semiFinal: 7, final: 9 });
  const [scoringChoice, setScoringChoice] = useState(DRAW_ONLY);
  const [boardCount, setBoardCount] = useState(DEFAULT_BOARDS);
  const [startingScore, setStartingScore] = useState<number>(501);
  const [players, setPlayers] = useState<string[]>([]);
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
  const canGoOn = trimmedName !== "" && venueChosen && startsAt !== null && startProblem === null;

  const format: Format = keepFormat ? { kind: "fixed", bestOf } : { kind: "byRound", ...rounds };

  const submitCode = async () => {
    if (code.trim() === "" || isChecking) return;
    if (code === checkedCode) return setStep(2);
    const problem = wrongKind(code, "tournament");
    setCodeProblem(problem);
    if (problem !== null) return;
    setIsChecking(true);
    try {
      await checkCode("tournament", code);
      setCheckedCode(code);
      setStep(2);
    } catch (error) {
      console.error("Couldn't check the code", error);
      setCodeProblem(hasStatus(error, 404) ? CODE_REFUSED : "Couldn't check the code. Please try again.");
    }
    setIsChecking(false);
  };

  const create = async () => {
    if (startsAt === null) return;
    setIsCreating(true);
    try {
      const venue = exactVenue(venues ?? [], venueName);
      onCreated(
        await createTournament({
          tournamentId,
          name: trimmedName,
          venueName: venue?.displayName ?? venueName.trim(),
          startsAt,
          format,
          players,
          code,
          ...(isScored && {
            scoring: { startingScore, boardCount, ...(scoringChoice === LIVE_VIEWING && { liveViewing: true as const }) },
          }),
        }),
      );
    } catch (error) {
      console.error("Couldn't create the tournament", error);
      setIsCreating(false);
      if (hasStatus(error, 403)) {
        // Used or expired since it was checked. Everything else is kept (D15).
        setCheckedCode(null);
        setCodeProblem(CODE_REFUSED);
        return setStep(1);
      }
      toast({ title: "Couldn't Create the Tournament", description: "Please try again.", variant: "destructive" });
    }
  };

  return (
    // One screen high: the step scrolls, the buttons stay at the bottom.
    <div className="flex h-[100dvh] w-full flex-col items-center bg-secondary p-2 sm:p-4">
      <Card className="flex max-h-full w-full max-w-2xl flex-col overflow-hidden shadow-2xl">
        <div className="min-h-0 flex-1 overflow-y-auto">
          {/* Cancel and Back are at the bottom, with Next: a form's buttons, together. */}
          <ScreenHeading icon={Trophy} title="New Tournament" />
          <StepBar step={step} of={3} name={STEP_NAMES[step]} />
          <CardContent className="px-4 pt-5 sm:px-6">
            {step === 1 ? (
              <CreationCodeInput
                kind="tournament"
                value={code}
                onChange={(typed) => {
                  setCode(typed);
                  setCodeProblem(null);
                }}
                onEnter={submitCode}
                problem={codeProblem}
              />
            ) : step === 2 ? (
              <div className="space-y-6">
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
                <div className="flex items-center justify-between gap-4 rounded-md border p-4">
                  <Label htmlFor="keepFormat" className="text-lg">
                    Keep format throughout tournament
                  </Label>
                  <Switch id="keepFormat" checked={keepFormat} onCheckedChange={setKeepFormat} />
                </div>
                {keepFormat ? (
                  <BestOfSlider label="Best of" value={bestOf} onChange={setBestOf} large />
                ) : (
                  <div className="space-y-5">
                    <BestOfSlider
                      label="Earlier rounds"
                      value={rounds.earlierRounds}
                      onChange={(earlierRounds) => setRounds({ ...rounds, earlierRounds })}
                    />
                    <BestOfSlider
                      label="Quarter-finals"
                      value={rounds.quarterFinal}
                      onChange={(quarterFinal) => setRounds({ ...rounds, quarterFinal })}
                    />
                    <BestOfSlider
                      label="Semi-finals"
                      value={rounds.semiFinal}
                      onChange={(semiFinal) => setRounds({ ...rounds, semiFinal })}
                    />
                    <BestOfSlider label="Final" value={rounds.final} onChange={(final) => setRounds({ ...rounds, final })} />
                    <p className="text-sm text-muted-foreground">
                      Earlier rounds apply with 9 or more players, quarter-finals with 5 or more.
                    </p>
                  </div>
                )}
                <section aria-labelledby="scoringChoice" className="space-y-4 rounded-md border p-4">
                  <h3 id="scoringChoice" className="text-lg font-medium">
                    Scoring
                  </h3>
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
                      <div className="space-y-2">
                        <span className="text-lg">Starting score</span>
                        <Choice
                          label="Starting score"
                          options={STARTING_SCORES.map(String)}
                          value={String(startingScore)}
                          onChange={(score) => setStartingScore(Number(score))}
                          className="grid-cols-4"
                        />
                      </div>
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
              </div>
            ) : (
              <TournamentPlayersInput players={players} onChange={setPlayers} />
            )}
          </CardContent>
        </div>
        <div className="shrink-0 bg-background">
          <CardFooter className="flex justify-between gap-3 border-t p-4 sm:p-6">
            <Button
              variant="outline"
              onClick={step === 1 ? onCancel : () => setStep(step === 3 ? 2 : 1)}
              disabled={isCreating}
              className="h-14 px-5 text-lg sm:px-8"
            >
              {step === 1 ? "Cancel" : "Back"}
            </Button>
            {step === 1 ? (
              <Button onClick={submitCode} disabled={code.trim() === "" || isChecking} className="h-14 px-8 text-lg">
                {isChecking ? "Checking…" : "Next"}
              </Button>
            ) : step === 2 ? (
              <Button onClick={() => setStep(3)} disabled={!canGoOn} className="h-14 px-8 text-lg">
                Next
              </Button>
            ) : (
              <Button
                onClick={create}
                disabled={players.length < MIN_PLAYERS || isCreating}
                className="h-14 px-5 text-lg sm:px-8"
              >
                {isCreating ? "Creating…" : "Create Tournament"}
              </Button>
            )}
          </CardFooter>
        </div>
      </Card>
    </div>
  );
}

interface BestOfSliderProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
  /** The single best of, shown big as in the match wizard. */
  large?: boolean;
}

/** Odd numbers of legs from 1 to 31, as the match wizard allows (D1). */
function BestOfSlider({ label, value, onChange, large = false }: BestOfSliderProps) {
  return (
    <div className={large ? "space-y-6 pt-2 text-center" : "space-y-2"}>
      {large ? (
        <div className="space-y-2">
          <h3 className="text-xl font-medium">{label}</h3>
          <p className="text-7xl font-bold text-primary">{value}</p>
        </div>
      ) : (
        <div className="flex items-baseline justify-between">
          <span className="text-lg">{label}</span>
          <span className="text-lg font-semibold">Best of {value}</span>
        </div>
      )}
      <Slider
        aria-label={large ? "Best of" : `${label}: best of`}
        value={[value]}
        min={1}
        max={31}
        step={2}
        onValueChange={([next]) => onChange(next!)}
        className="h-8"
      />
    </div>
  );
}
