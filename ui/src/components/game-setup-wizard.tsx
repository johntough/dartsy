
"use client";

import { useState, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Trophy, X } from "lucide-react";
import type { GameConfig, PlayerProfile } from "@/hooks/use-game";
import { Slider } from "./ui/slider";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import OnScreenKeyboard from "@/components/on-screen-keyboard";

interface GameSetupWizardProps {
  /** Resolves once the match has been created (or creating it has failed). */
  onSetupComplete: (config: Omit<GameConfig, 'legsWon' | 'player1Location'>) => Promise<void>;
  onCancel: () => void;
  playerProfile: PlayerProfile;
}

const MAX_STEPS = 3;

export function GameSetupWizard({ onSetupComplete, onCancel, playerProfile }: GameSetupWizardProps) {
  const [step, setStep] = useState(1);
  const [player1Name, setPlayer1Name] = useState(playerProfile.name || "Player 1");
  const [player2Name, setPlayer2Name] = useState("Player 2");
  const [initialScore, setInitialScore] = useState("501");
  const [legs, setLegs] = useState(5);
  const [isStarting, setIsStarting] = useState(false);

  const [activeInput, setActiveInput] = useState<'player1Name' | 'player2Name' | null>(null);
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);
  const player1Ref = useRef<HTMLInputElement>(null);
  const player2Ref = useRef<HTMLInputElement>(null);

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
        player2Name,
        player2Subject: "user2_subject",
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

  const scoreOptions = ["301", "501", "801", "1001"];

  const renderStepContent = () => {
    switch(step) {
      case 1:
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
      case 2:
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
                  <TabsTrigger key={score} value={score} className="h-full text-xl">
                    {score}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </div>
        );
      case 3:
        return (
          <div className="space-y-8 text-center pt-4">
            <div className="space-y-2">
              <h3 className="text-xl font-medium">Best of</h3>
              <p className="text-7xl font-bold text-primary">{legs}</p>
            </div>
            <Slider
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
        return `Step 1 of ${MAX_STEPS}: Enter Player Names`;
      case 2:
        return `Step 2 of ${MAX_STEPS}: Select Starting Score`;
      case 3:
        return `Step 3 of ${MAX_STEPS}: Set Number of Legs`;
      default:
        return '';
    }
  }

  const isStartGameDisabled = step < MAX_STEPS || !player1Name || !player2Name || isStarting;

  return (
    <div className="flex min-h-screen w-full flex-col items-center justify-center bg-secondary p-4">
      <Card className="w-full max-w-2xl shadow-2xl relative overflow-hidden">
        <div className={cn("transition-all duration-300 ease-in-out", isKeyboardVisible ? 'pb-[280px]' : 'pb-[96px]')}>
            <CardHeader className="p-8">
              <div className="flex justify-center mb-6">
                 <Trophy className="w-16 h-16 text-primary"/>
              </div>
              <CardTitle className="text-center text-4xl">Game Setup</CardTitle>
              <CardDescription className="text-center text-lg">
                {getStepDescription()}
              </CardDescription>
            </CardHeader>
            <CardContent className="min-h-[320px] px-8">
              {renderStepContent()}
            </CardContent>
        </div>

        <div className="absolute bottom-0 left-0 right-0 z-10 bg-background/50 backdrop-blur-sm">
            {isKeyboardVisible && (
              <OnScreenKeyboard
                onKeyPress={handleKeyboardInput}
                onBackspace={handleKeyboardBackspace}
                onEnter={handleKeyboardEnter}
                onClose={() => setIsKeyboardVisible(false)}
              />
            )}
            <CardFooter className="flex justify-between p-6 border-t">
              <Button variant="outline" onClick={handleBack} disabled={isStarting} className="h-14 px-8 text-lg">
                {step === 1 ? "Cancel" : "Back"}
              </Button>
              {step < MAX_STEPS ? (
                <Button onClick={handleNext} className="h-14 px-8 text-lg">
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
