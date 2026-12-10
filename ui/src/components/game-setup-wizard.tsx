
"use client";

import { useState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Bot, Trophy, Users, X } from "lucide-react";
import type { GameConfig, PlayerProfile } from "@/hooks/use-game";
import { Slider } from "./ui/slider";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import OnScreenKeyboard from "@/components/on-screen-keyboard";
import { BOT_LEVELS, botName, botSubject } from "@/lib/bot";
import { cn } from "@/lib/utils";

interface GameSetupWizardProps {
  /** Resolves once the match has been created (or creating it has failed). */
  onSetupComplete: (config: Omit<GameConfig, 'legsWon' | 'player1Location'>) => Promise<void>;
  onCancel: () => void;
  playerProfile: PlayerProfile;
}

const MAX_STEPS = 4;

type Opponent = "bot" | "local";

const DEFAULT_BOT_LEVEL = 3;

export function GameSetupWizard({ onSetupComplete, onCancel, playerProfile }: GameSetupWizardProps) {
  const [step, setStep] = useState(1);
  const [opponent, setOpponent] = useState<Opponent | null>(null);
  const [botLevel, setBotLevel] = useState(DEFAULT_BOT_LEVEL);
  const [player1Name, setPlayer1Name] = useState(playerProfile.name || "Player 1");
  const [player2Name, setPlayer2Name] = useState("Player 2");
  const [initialScore, setInitialScore] = useState("501");
  const [legs, setLegs] = useState(5);
  const [isStarting, setIsStarting] = useState(false);

  const [activeInput, setActiveInput] = useState<'player1Name' | 'player2Name' | null>(null);
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);
  const player1Ref = useRef<HTMLInputElement>(null);
  const player2Ref = useRef<HTMLInputElement>(null);

  // The keyboard takes the bottom of the screen: keep the field being typed into visible above it.
  useEffect(() => {
    if (isKeyboardVisible) {
      (activeInput === 'player2Name' ? player2Ref : player1Ref).current?.scrollIntoView({ block: "nearest" });
    }
  }, [isKeyboardVisible, activeInput]);

  const handleNext = () => {
    setIsKeyboardVisible(false);
    setStep(prev => Math.min(prev + 1, MAX_STEPS));
  };

  const handleBack = () => {
    setIsKeyboardVisible(false);
    if (step === 1) {
      onCancel();
      return;
    }
    setStep(prev => Math.max(prev - 1, 1));
  };

  const handleStartGame = async () => {
    setIsStarting(true);
    try {
      await onSetupComplete({
        player1Name,
        player2Name: opponent === "bot" ? botName(botLevel) : player2Name,
        player2Subject: opponent === "bot" ? botSubject(botLevel) : "user2_subject",
        initialScore: parseInt(initialScore, 10),
        legs: legs,
      });
    } finally {
      setIsStarting(false);
    }
  };

  const handleInputFocus = (inputName: 'player1Name' | 'player2Name') => {
    setActiveInput(inputName);
    setIsKeyboardVisible(true);
  };

  const handleKeyboardInput = (key: string) => {
    if (activeInput === 'player1Name') {
      setPlayer1Name(prev => prev + key);
    } else if (activeInput === 'player2Name') {
      setPlayer2Name(prev => prev + key);
    }
  };

  const handleKeyboardBackspace = () => {
    if (activeInput === 'player1Name') {
      setPlayer1Name(prev => prev.slice(0, -1));
    } else if (activeInput === 'player2Name') {
      setPlayer2Name(prev => prev.slice(0, -1));
    }
  };

  const handleKeyboardEnter = () => {
    if (activeInput === 'player1Name') {
      player2Ref.current?.focus();
    } else if (activeInput === 'player2Name') {
      setIsKeyboardVisible(false);
      setActiveInput(null);
    }
  };

  const chooseOpponent = (choice: Opponent) => {
    setOpponent(choice);
    setStep(2);
  };

  const scoreOptions = ["301", "501", "801", "1001"];

  const renderStepContent = () => {
    switch(step) {
      case 1:
        return (
          <div className="space-y-4 text-center">
            <h3 className="text-xl font-medium">Choose Your Opponent</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <OpponentButton
                icon={<Bot className="h-10 w-10" />}
                label="Play Against Bot"
                selected={opponent === "bot"}
                onClick={() => chooseOpponent("bot")}
              />
              <OpponentButton
                icon={<Users className="h-10 w-10" />}
                label="Local 2 Player Game"
                selected={opponent === "local"}
                onClick={() => chooseOpponent("local")}
              />
            </div>
          </div>
        );
      case 2:
        if (opponent === "bot") {
          return (
            <div className="space-y-4 text-center">
              <h3 className="text-xl font-medium">Choose Bot Level</h3>
              <p className="text-sm text-muted-foreground">Level 1 is the easiest, level 10 the hardest.</p>
              <div className="flex flex-col gap-1.5 text-left" role="radiogroup" aria-label="Bot level">
                {BOT_LEVELS.map(({ level, label, targetAverage }) => {
                  const selected = level === botLevel;
                  return (
                    <Button
                      key={level}
                      variant={selected ? "default" : "outline"}
                      role="radio"
                      aria-checked={selected}
                      aria-label={`Level ${level}: ${label}, averages about ${targetAverage}`}
                      onClick={() => setBotLevel(level)}
                      className="grid h-12 grid-cols-[2.5rem_1fr_auto] items-center gap-3 px-4 text-lg"
                    >
                      <span className="text-left text-2xl font-bold tabular-nums">{level}</span>
                      <span className="truncate text-left font-semibold">{label}</span>
                      <span className={cn("tabular-nums", selected ? "opacity-80" : "text-muted-foreground")}>
                        ~{targetAverage} avg
                      </span>
                    </Button>
                  );
                })}
              </div>
            </div>
          );
        }
        return (
          <div className="space-y-6 text-left">
            <h3 className="text-xl font-medium text-center">Enter Player Names</h3>
            <div className="space-y-2">
              <Label htmlFor="player1Name" className="text-lg">Player 1</Label>
              <div className="relative">
                <Input
                  ref={player1Ref}
                  id="player1Name"
                  value={player1Name}
                  disabled
                  inputMode="none"
                  className="pr-10 h-14 text-2xl"
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="player2Name" className="text-lg">Player 2</Label>
              <div className="relative">
                <Input
                  ref={player2Ref}
                  id="player2Name"
                  value={player2Name}
                  onChange={() => {}}
                  onFocus={() => handleInputFocus('player2Name')}
                  inputMode="none"
                  className="pr-10 h-14 text-2xl"
                />
                {player2Name && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="absolute right-1 top-1/2 -translate-y-1/2 h-10 w-10"
                    onClick={() => setPlayer2Name('')}
                    aria-label="Clear player 2 name"
                  >
                    <X className="h-6 w-6" />
                  </Button>
                )}
              </div>
            </div>
          </div>
        );
      case 3:
        return (
          <div className="space-y-4 text-center">
            <h3 className="text-xl font-medium">Select Starting Score</h3>
            <Tabs
              value={initialScore}
              onValueChange={setInitialScore}
              className="w-full"
            >
              <TabsList className="grid w-full grid-cols-2 sm:grid-cols-4 h-28 sm:h-16 gap-2">
                {scoreOptions.map((score) => (
                  // No panels: the tabs only choose the score, so aria-controls would point at nothing.
                  <TabsTrigger key={score} value={score} className="h-full text-xl" aria-controls={undefined}>
                    {score}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </div>
        );
      case 4:
        return (
          <div className="space-y-8 text-center pt-4">
            <div className="space-y-2">
              <h3 className="text-xl font-medium">Best of</h3>
              <p className="text-7xl font-bold text-primary">{legs}</p>
            </div>
            <Slider
              aria-label="Number of legs"
              defaultValue={[legs]}
              min={1}
              max={31}
              step={2}
              onValueChange={(value) => setLegs(value[0])}
              className="h-8"
            />
          </div>
        );
      default:
        return null;
    }
  }

  const getStepDescription = () => {
    switch(step) {
      case 1:
        return `Step 1 of ${MAX_STEPS}: Choose Your Opponent`;
      case 2:
        return opponent === "bot"
          ? `Step 2 of ${MAX_STEPS}: Choose Bot Level`
          : `Step 2 of ${MAX_STEPS}: Enter Player Names`;
      case 3:
        return `Step 3 of ${MAX_STEPS}: Select Starting Score`;
      case 4:
        return `Step 4 of ${MAX_STEPS}: Set Number of Legs`;
      default:
        return '';
    }
  }

  const needsNames = opponent === "local";
  const isStartGameDisabled = step < MAX_STEPS || !player1Name || (needsNames && !player2Name) || isStarting;
  const isNextDisabled = (step === 1 && opponent === null) || (step === 2 && needsNames && !player2Name);

  return (
    // One screen high: the steps scroll, the keyboard (when open) and the buttons stay at the bottom.
    <div className="flex h-[100dvh] w-full flex-col items-center justify-center bg-secondary p-2 sm:p-4">
      <Card className="flex max-h-full w-full max-w-2xl flex-col overflow-hidden shadow-2xl">
        <div className="min-h-0 flex-1 overflow-y-auto">
            <CardHeader className="p-4 sm:p-8">
              <div className="flex justify-center mb-2 sm:mb-6">
                 <Trophy className="h-10 w-10 text-primary sm:h-16 sm:w-16"/>
              </div>
              <CardTitle className="text-center text-3xl sm:text-4xl">Game Setup</CardTitle>
              <CardDescription className="text-center text-base sm:text-lg">
                {getStepDescription()}
              </CardDescription>
            </CardHeader>
            <CardContent className="px-4 sm:min-h-[320px] sm:px-8">
              {renderStepContent()}
            </CardContent>
        </div>

        <div className="shrink-0 bg-background">
            {isKeyboardVisible && (
              <OnScreenKeyboard
                onKeyPress={handleKeyboardInput}
                onBackspace={handleKeyboardBackspace}
                onEnter={handleKeyboardEnter}
                onClose={() => setIsKeyboardVisible(false)}
              />
            )}
            <CardFooter className="flex justify-between border-t p-4 sm:p-6">
              <Button variant="outline" onClick={handleBack} disabled={isStarting} className="h-14 px-8 text-lg">
                {step === 1 ? "Cancel" : "Back"}
              </Button>
              {step < MAX_STEPS ? (
                <Button onClick={handleNext} disabled={isNextDisabled} className="h-14 px-8 text-lg">
                  Next
                </Button>
              ) : (
                <Button onClick={handleStartGame} disabled={isStartGameDisabled} className="w-auto h-14 px-8 text-lg">
                    {isStarting ? "Starting…" : "Start Game"}
                </Button>
              )}
            </CardFooter>
        </div>
      </Card>
    </div>
  );
}

function OpponentButton({ icon, label, selected, onClick }: {
  icon: React.ReactNode;
  label: string;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      variant="outline"
      onClick={onClick}
      aria-pressed={selected}
      className={cn("h-28 flex-col gap-2 text-xl sm:h-40", selected && "border-primary ring-2 ring-primary")}
    >
      {icon}
      {label}
    </Button>
  );
}
