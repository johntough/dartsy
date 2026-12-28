
"use client";

import { useState, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Bot, Plus, Users, X } from "lucide-react";
import MenuTile from "@/components/menu-tile";
import ScreenHeading from "@/components/screen-heading";
import StepBar from "@/components/step-bar";
import type { GameConfig, PlayerProfile } from "@/hooks/use-game";
import { Slider } from "./ui/slider";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NAME_INPUT_PROPS } from "@/lib/name-input";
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

/** Each step's heading, under the step bar. */
const stepHeading = "text-base font-semibold";

export function GameSetupWizard({ onSetupComplete, onCancel, playerProfile }: GameSetupWizardProps) {
  const [step, setStep] = useState(1);
  const [opponent, setOpponent] = useState<Opponent | null>(null);
  const [botLevel, setBotLevel] = useState(DEFAULT_BOT_LEVEL);
  const [player1Name] = useState(playerProfile.name || "Player 1");
  const [player2Name, setPlayer2Name] = useState("Player 2");
  const [initialScore, setInitialScore] = useState("501");
  const [legs, setLegs] = useState(5);
  const [isStarting, setIsStarting] = useState(false);

  const player2Ref = useRef<HTMLInputElement>(null);
  const trimmedPlayer2Name = player2Name.trim();

  const handleNext = () => {
    setStep(prev => Math.min(prev + 1, MAX_STEPS));
  };

  // Only from step 2 on: the first has no Back, as choosing an opponent goes on, and the cross leaves.
  const handleBack = () => {
    setStep(prev => prev - 1);
  };

  const handleStartGame = async () => {
    setIsStarting(true);
    try {
      await onSetupComplete({
        player1Name,
        player2Name: opponent === "bot" ? botName(botLevel) : trimmedPlayer2Name,
        player2Subject: opponent === "bot" ? botSubject(botLevel) : "user2_subject",
        initialScore: parseInt(initialScore, 10),
        legs: legs,
      });
    } finally {
      setIsStarting(false);
    }
  };

  const clearPlayer2Name = () => {
    setPlayer2Name('');
    player2Ref.current?.focus();
  };

  const chooseOpponent = (choice: Opponent) => {
    setOpponent(choice);
    setStep(2);
  };

  /** The arrow keys choose the next or previous level, round from one end to the other, as in any group of radio buttons. */
  const onLevelKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    // With another key it's a shortcut (Alt and Left is the browser's Back).
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const by = ["ArrowDown", "ArrowRight"].includes(event.key) ? 1 : ["ArrowUp", "ArrowLeft"].includes(event.key) ? -1 : 0;
    if (by === 0) return;
    // Not scrolling the step.
    event.preventDefault();
    const index = BOT_LEVELS.findIndex(({ level }) => level === botLevel);
    const next = (index + by + BOT_LEVELS.length) % BOT_LEVELS.length;
    setBotLevel(BOT_LEVELS[next]!.level);
    event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus();
  };

  const scoreOptions = ["301", "501", "801", "1001"];

  const renderStepContent = () => {
    switch(step) {
      case 1:
        return (
          <div className="space-y-3">
            <h2 className={stepHeading}>Who are you playing?</h2>
            <div className="flex flex-col gap-3">
              <MenuTile
                icon={Bot}
                label="The bot"
                detail="Choose how good it is, and play on your own."
                pressed={opponent === "bot"}
                onClick={() => chooseOpponent("bot")}
              />
              <MenuTile
                icon={Users}
                label="Someone here"
                detail="Two players taking turns on this device."
                pressed={opponent === "local"}
                onClick={() => chooseOpponent("local")}
              />
            </div>
          </div>
        );
      case 2:
        if (opponent === "bot") {
          return (
            <div className="space-y-3">
              <h2 className={stepHeading}>Choose the bot&apos;s level</h2>
              <p className="text-sm text-muted-foreground">Level 1 is the easiest, level 10 the hardest.</p>
              <div className="flex flex-col gap-1.5 text-left" role="radiogroup" aria-label="Bot level" onKeyDown={onLevelKeyDown}>
                {BOT_LEVELS.map(({ level, label, targetAverage }) => {
                  const selected = level === botLevel;
                  return (
                    <Button
                      key={level}
                      variant={selected ? "default" : "outline"}
                      role="radio"
                      aria-checked={selected}
                      // One stop for Tab: the level chosen.
                      tabIndex={selected ? 0 : -1}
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
          <div className="space-y-6">
            <h2 className={stepHeading}>Player names</h2>
            <div className="space-y-2">
              <Label htmlFor="player1Name" className="text-lg">Player 1</Label>
              <div className="relative">
                <Input
                  id="player1Name"
                  value={player1Name}
                  disabled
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
                  onChange={(e) => setPlayer2Name(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !isNextDisabled) handleNext();
                  }}
                  {...NAME_INPUT_PROPS}
                  enterKeyHint="next"
                  className="pr-10 h-14 text-2xl"
                />
                {player2Name && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="absolute right-1 top-1/2 -translate-y-1/2 h-10 w-10"
                    onClick={clearPlayer2Name}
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
          <div className="space-y-3">
            <h2 className={stepHeading}>Starting score</h2>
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
          <div className="space-y-8 text-center">
            <div className="space-y-2">
              <h2 className="text-base font-semibold">Best of</h2>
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

  const stepName = ["Opponent", opponent === "bot" ? "Bot level" : "Players", "Starting score", "Legs"][step - 1]!;

  const needsNames = opponent === "local";
  const isStartGameDisabled = step < MAX_STEPS || !player1Name || (needsNames && !trimmedPlayer2Name) || isStarting;
  const isNextDisabled = step === 2 && needsNames && !trimmedPlayer2Name;

  return (
    // One screen high: the steps scroll, the buttons stay at the bottom.
    <main className="flex h-[100dvh] w-full flex-col items-center bg-secondary p-2 sm:p-4">
      <Card className="flex max-h-full w-full max-w-2xl flex-col overflow-hidden shadow-2xl">
        <div className="min-h-0 flex-1 overflow-y-auto">
            <ScreenHeading icon={Plus} title="New Match">
              <Button onClick={onCancel} disabled={isStarting} variant="outline" size="icon" className="h-12 w-12 shrink-0">
                <X className="h-6 w-6" />
                <span className="sr-only">Cancel</span>
              </Button>
            </ScreenHeading>
            <StepBar step={step} of={MAX_STEPS} name={stepName} />
            <CardContent className="px-4 pb-6 pt-5 sm:px-6">
              {renderStepContent()}
            </CardContent>
        </div>

        {step > 1 && (
        <div className="shrink-0 bg-background">
            <CardFooter className="flex justify-between border-t p-4 sm:p-6">
              <Button variant="outline" onClick={handleBack} disabled={isStarting} className="h-14 px-8 text-lg">
                Back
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
        )}
      </Card>
    </main>
  );
}
