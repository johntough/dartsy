"use client";

import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CricketSettings } from "@/hooks/use-cricket";
import { CRICKET_BOT_LEVELS } from "@/lib/bot/cricket-levels";
import type { Thrower } from "@/lib/cricket";
import { cn } from "@/lib/utils";

interface CricketSetupProps {
  /** The last choices, or the defaults. */
  initial: CricketSettings;
  onStart: (settings: CricketSettings) => void;
  onBack: () => void;
}

/** The set-up before a game (spec: cricket, D2): the bot's level, and who throws first. */
export default function CricketSetup({ initial, onStart, onBack }: CricketSetupProps) {
  const [botLevel, setBotLevel] = useState(initial.botLevel);
  const [firstThrower, setFirstThrower] = useState<Thrower>(initial.firstThrower);
  const choice = (isOn: boolean) =>
    cn("border-2", isOn ? "border-primary bg-primary/10 hover:bg-primary/15" : "border-border bg-card");
  return (
    <main className="flex min-h-[100dvh] w-full max-w-xl flex-col gap-5 p-4">
      <div className="flex items-center gap-3">
        <Button onClick={onBack} variant="outline" size="icon" className="h-11 w-11 shrink-0 rounded-full">
          <ArrowLeft className="h-5 w-5" />
          <span className="sr-only">Back to Practice</span>
        </Button>
        <h1 className="text-2xl font-extrabold">Cricket</h1>
      </div>

      <section aria-labelledby="cricket-level" className="flex flex-col gap-2">
        <h2 id="cricket-level" className="text-lg font-bold">
          Bot level
        </h2>
        {CRICKET_BOT_LEVELS.map(({ level, label, targetMpr }) => {
          const isOn = level === botLevel;
          return (
            <Button
              key={level}
              variant="outline"
              aria-pressed={isOn}
              className={cn("h-14 justify-start gap-3 px-3 text-left text-base", choice(isOn))}
              onClick={() => setBotLevel(level)}
            >
              <span
                className={cn(
                  "flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-extrabold",
                  isOn ? "bg-primary text-primary-foreground" : "bg-secondary",
                )}
              >
                {level}
              </span>
              <span className="flex-1 font-semibold">{label}</span>
              {/* Muted is too faint on the chosen level's tint, so there it takes the text colour. */}
              <span className={cn("text-sm font-normal", isOn ? "text-foreground" : "text-muted-foreground")}>~{targetMpr.toFixed(1)} MPR</span>
            </Button>
          );
        })}
      </section>

      <section aria-labelledby="cricket-first" className="flex flex-col gap-2">
        <h2 id="cricket-first" className="text-lg font-bold">
          Who throws first
        </h2>
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ["player", "You"],
              ["bot", "The bot"],
            ] as const
          ).map(([thrower, label]) => (
            <Button
              key={thrower}
              variant="outline"
              aria-pressed={firstThrower === thrower}
              className={cn("h-13 text-base font-semibold", choice(firstThrower === thrower))}
              onClick={() => setFirstThrower(thrower)}
            >
              {label}
            </Button>
          ))}
        </div>
      </section>

      <p className="text-sm text-muted-foreground">
        Close 20 to 15 and the bull before the bot does. Once you&apos;ve closed a number, hitting it scores points until
        the bot closes it too.
      </p>

      <Button className="mt-auto h-14 text-lg font-bold" onClick={() => onStart({ botLevel, firstThrower })}>
        Start
      </Button>
    </main>
  );
}
