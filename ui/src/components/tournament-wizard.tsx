"use client";

import { useEffect, useState } from "react";
import { Lock, Trophy } from "lucide-react";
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import VenueCombobox from "@/components/venue-combobox";
import { useToast } from "@/hooks/use-toast";
import { getGroups } from "@/lib/auth";
import {
  type Format,
  LIVE_VIEWING_GROUP,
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
import { cn } from "@/lib/utils";

interface TournamentWizardProps {
  /** Called with the tournament once it's stored. */
  onCreated: (tournament: Tournament) => void;
  onCancel: () => void;
}

const DEFAULT_BEST_OF = 5;
const DEFAULT_BOARDS = 4;

const DRAW_ONLY = "Draw only";
const SCORED = "Draw and scoring";
/** For members of LIVE_VIEWING_GROUP only (spec: tournament-live-viewing, D4). */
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
 * D4): its name, venue, date,
 * time, format and whether its matches are scored on boards, then its players. The draw comes later, from the tournament's own page. Going back from the players keeps
 * them. The tournament's ID is made when the wizard opens, so if the request fails after it was stored, trying again
 * returns the same tournament rather than making a second one.
 */
export default function TournamentWizard({ onCreated, onCancel }: TournamentWizardProps) {
  const { toast } = useToast();
  const [tournamentId] = useState(() => crypto.randomUUID());
  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState(defaultName);
  const [venueName, setVenueName] = useState("");
  const [venues, setVenues] = useState<Venue[] | null>(null);
  // Both empty to start with, so they're always a choice (D27).
  const [start, setStart] = useState<StartInputs>({ date: "", time: "" });
  const [keepFormat, setKeepFormat] = useState(true);
  const [bestOf, setBestOf] = useState(DEFAULT_BEST_OF);
  const [rounds, setRounds] = useState({ earlierRounds: 3, quarterFinal: 5, semiFinal: 7, final: 9 });
  const [scoringChoice, setScoringChoice] = useState(DRAW_ONLY);
  const [canLiveView, setCanLiveView] = useState(false);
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

  useEffect(() => {
    let current = true;
    getGroups().then(
      (groups) => current && setCanLiveView(groups.includes(LIVE_VIEWING_GROUP)),
      // Without them, the choice isn't offered: the server would refuse it anyway.
      (error) => console.error("Couldn't read the user's groups", error),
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
          ...(isScored && {
            scoring: { startingScore, boardCount, ...(scoringChoice === LIVE_VIEWING && { liveViewing: true as const }) },
          }),
        }),
      );
    } catch (error) {
      console.error("Couldn't create the tournament", error);
      toast({ title: "Couldn't Create the Tournament", description: "Please try again.", variant: "destructive" });
      setIsCreating(false);
    }
  };

  return (
    // One screen high: the step scrolls, the buttons stay at the bottom.
    <div className="flex h-[100dvh] w-full flex-col items-center bg-secondary p-2 sm:p-4">
      <Card className="flex max-h-full w-full max-w-2xl flex-col overflow-hidden shadow-2xl">
        <div className="min-h-0 flex-1 overflow-y-auto">
          {/* Cancel and Back are at the bottom, with Next: a form's buttons, together. */}
          <ScreenHeading icon={Trophy} title="New Tournament" />
          <StepBar step={step} of={2} name={step === 1 ? "Name, venue, date and format" : "Players"} />
          <CardContent className="px-4 pt-5 sm:px-6">
            {step === 1 ? (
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
                    locked={canLiveView ? [] : [LIVE_VIEWING]}
                  />
                  <p className="text-sm text-muted-foreground">{SCORING_NOTES[scoringChoice]}</p>
                  {!canLiveView && (
                    <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                      <Lock aria-hidden className="size-4 shrink-0" />
                      Live viewing is reserved for admin users.
                    </p>
                  )}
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
              onClick={step === 1 ? onCancel : () => setStep(1)}
              disabled={isCreating}
              className="h-14 px-5 text-lg sm:px-8"
            >
              {step === 1 ? "Cancel" : "Back"}
            </Button>
            {step === 1 ? (
              <Button onClick={() => setStep(2)} disabled={!canGoOn} className="h-14 px-8 text-lg">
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

interface ChoiceProps {
  label: string;
  options: string[];
  value: string;
  onChange: (value: string) => void;
  className: string;
  /** Longer options: each may wrap onto two lines. */
  wrap?: boolean;
  /** Options shown, with a padlock, that can't be chosen: reserved for admin users. */
  locked?: string[];
}

/** One of a few options, side by side, as the match wizard chooses a starting score. */
function Choice({ label, options, value, onChange, className, wrap = false, locked = [] }: ChoiceProps) {
  return (
    <Tabs value={value} onValueChange={onChange}>
      <TabsList aria-label={label} className={cn("grid h-14 w-full gap-1", wrap && "h-auto min-h-14", className)}>
        {options.map((option) => (
          // No panels: the tabs only choose, so aria-controls would point at nothing.
          <TabsTrigger
            key={option}
            value={option}
            disabled={locked.includes(option)}
            className={cn("h-full px-1 text-base", wrap && "whitespace-normal py-2 leading-tight")}
            aria-controls={undefined}
          >
            {locked.includes(option) ? (
              <span className="flex flex-col items-center gap-1">
                <Lock aria-hidden className="size-4" />
                {option}
                <span className="sr-only"> (reserved for admin users)</span>
              </span>
            ) : (
              option
            )}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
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
