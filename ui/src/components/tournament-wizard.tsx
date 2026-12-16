"use client";

import { useEffect, useRef, useState } from "react";
import { Plus, Trophy, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import VenueCombobox from "@/components/venue-combobox";
import { useToast } from "@/hooks/use-toast";
import { NAME_INPUT_PROPS } from "@/lib/name-input";
import {
  type Format,
  MAX_PLAYERS,
  MIN_PLAYERS,
  TOURNAMENT_NAME_MAX_LENGTH,
  type Tournament,
  type Venue,
} from "@/lib/tournament";
import { addNames } from "@/lib/tournament-names";
import { createTournament, fetchVenues } from "@/lib/tournament-requests";
import { canAddVenue, exactVenue } from "@/lib/venues";

interface TournamentWizardProps {
  /** Called with the tournament once the draw is made. */
  onCreated: (tournament: Tournament) => void;
  onCancel: () => void;
}

const DEFAULT_BEST_OF = 5;

/** "Tournament 16 Dec": a name to start from, which the creator will usually change. */
function defaultName(): string {
  return `Tournament ${new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;
}

/**
 * Making a tournament (spec: tournaments, D1-D4, D24): its name, venue and format, then its players, then the draw,
 * which match-engine makes. Going back from the players keeps them. The tournament's ID is made when the wizard opens,
 * so if the draw's request fails after it was stored, trying again returns the same draw rather than a second one.
 */
export default function TournamentWizard({ onCreated, onCancel }: TournamentWizardProps) {
  const { toast } = useToast();
  const [tournamentId] = useState(() => crypto.randomUUID());
  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState(defaultName);
  const [venueName, setVenueName] = useState("");
  const [venues, setVenues] = useState<Venue[] | null>(null);
  const [keepFormat, setKeepFormat] = useState(true);
  const [bestOf, setBestOf] = useState(DEFAULT_BEST_OF);
  const [rounds, setRounds] = useState({ earlierRounds: 3, quarterFinal: 5, semiFinal: 7, final: 9 });
  const [players, setPlayers] = useState<string[]>([]);
  const [typed, setTyped] = useState("");
  const [refused, setRefused] = useState<{ name: string; problem: string }[]>([]);
  const [isDrawing, setIsDrawing] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);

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

  const trimmedName = name.trim();
  const venueChosen = venueName.trim() !== "" && (exactVenue(venues ?? [], venueName) !== undefined || canAddVenue(venues ?? [], venueName));
  const canGoOn = trimmedName !== "" && venueChosen;

  const format: Format = keepFormat ? { kind: "fixed", bestOf } : { kind: "byRound", ...rounds };

  const add = (input: string) => {
    const result = addNames(players, input);
    setPlayers(result.names);
    setRefused(result.refused);
    if (result.refused.length === 0) setTyped("");
    // The keyboard stays up for the next name (D4).
    nameInput.current?.focus();
  };

  const makeDraw = async () => {
    setIsDrawing(true);
    try {
      const venue = exactVenue(venues ?? [], venueName);
      onCreated(
        await createTournament({
          tournamentId,
          name: trimmedName,
          venueName: venue?.displayName ?? venueName.trim(),
          format,
          players,
        }),
      );
    } catch (error) {
      console.error("Couldn't make the draw", error);
      toast({ title: "Couldn't Make the Draw", description: "Please try again.", variant: "destructive" });
      setIsDrawing(false);
    }
  };

  return (
    // One screen high: the step scrolls, the buttons stay at the bottom.
    <div className="flex h-[100dvh] w-full flex-col items-center justify-center bg-secondary p-2 sm:p-4">
      <Card className="flex max-h-full w-full max-w-2xl flex-col overflow-hidden shadow-2xl">
        <div className="min-h-0 flex-1 overflow-y-auto">
          <CardHeader className="p-4 sm:p-8">
            <div className="mb-2 flex justify-center sm:mb-6">
              <Trophy className="h-10 w-10 text-primary sm:h-16 sm:w-16" />
            </div>
            <CardTitle className="text-center text-3xl sm:text-4xl">Create Tournament</CardTitle>
            <CardDescription className="text-center text-base sm:text-lg">
              {step === 1 ? "Step 1 of 2: Name, Venue and Format" : "Step 2 of 2: Players"}
            </CardDescription>
          </CardHeader>
          <CardContent className="px-4 sm:px-8">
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
                <p className="text-sm text-muted-foreground">Tournaments are visible to all Dartsy players.</p>
              </div>
            ) : (
              <div className="space-y-4">
                <form
                  className="flex gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    add(typed);
                  }}
                >
                  <Label htmlFor="playerName" className="sr-only">
                    Player name
                  </Label>
                  <Input
                    ref={nameInput}
                    id="playerName"
                    value={typed}
                    placeholder="Player name"
                    onChange={(event) => setTyped(event.target.value)}
                    onPaste={(event) => {
                      const pasted = event.clipboardData.getData("text");
                      if (/[\r\n\t]/.test(pasted)) {
                        event.preventDefault();
                        add(pasted);
                      }
                    }}
                    {...NAME_INPUT_PROPS}
                    enterKeyHint="enter"
                    className="h-14 text-xl"
                  />
                  <Button type="submit" className="h-14 shrink-0 px-5 text-lg" disabled={typed.trim() === ""}>
                    <Plus className="mr-1 h-5 w-5" />
                    Add
                  </Button>
                </form>
                {refused.length > 0 && (
                  <ul className="space-y-1 text-sm text-red-700" aria-live="polite">
                    {refused.map(({ name: refusedName, problem }) => (
                      <li key={refusedName}>{problem}</li>
                    ))}
                  </ul>
                )}
                <p className="text-muted-foreground" aria-live="polite">
                  {players.length} {players.length === 1 ? "player" : "players"} ({MIN_PLAYERS}–{MAX_PLAYERS}). Paste a
                  list to add several at once.
                </p>
                <ul className="divide-y rounded-md border" aria-label="Players">
                  {[...players].reverse().map((player) => (
                    <li key={player} className="flex items-center justify-between gap-2 px-3 py-1">
                      <span className="truncate text-lg">{player}</span>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-11 w-11 shrink-0"
                        aria-label={`Remove ${player}`}
                        onClick={() => setPlayers(players.filter((other) => other !== player))}
                      >
                        <X className="h-5 w-5" />
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </div>
        <div className="shrink-0 bg-background">
          <CardFooter className="flex justify-between border-t p-4 sm:p-6">
            <Button
              variant="outline"
              onClick={step === 1 ? onCancel : () => setStep(1)}
              disabled={isDrawing}
              className="h-14 px-8 text-lg"
            >
              {step === 1 ? "Cancel" : "Back"}
            </Button>
            {step === 1 ? (
              <Button onClick={() => setStep(2)} disabled={!canGoOn} className="h-14 px-8 text-lg">
                Next
              </Button>
            ) : (
              <Button onClick={makeDraw} disabled={players.length < MIN_PLAYERS || isDrawing} className="h-14 px-8 text-lg">
                {isDrawing ? "Drawing…" : "Make Draw"}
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
