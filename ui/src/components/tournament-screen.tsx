"use client";

import { ArrowLeft, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface TournamentScreenProps {
  title: string;
  /** What both Backs say: the one at the top only to a screen reader. None on the tab's first screen. */
  backLabel?: string;
  onBack?: () => void;
  /** Beside the title, where the Back would be: the list's Create. */
  action?: React.ReactNode;
  /** Wider for the bracket, which scrolls sideways inside it. */
  wide?: boolean;
  children: React.ReactNode;
}

/**
 * The frame of every tournament screen, as the history screens have it: the title with a Back beside it at the top,
 * and another Back at the bottom, as a list or a bracket can be long. The Tournaments tab's first screen has none.
 */
export default function TournamentScreen({ title, backLabel, onBack, action, wide = false, children }: TournamentScreenProps) {
  return (
    <div className="flex w-full flex-1 flex-col items-center bg-secondary p-2 sm:p-4">
      <Card className={wide ? "w-full max-w-6xl shadow-2xl" : "w-full max-w-2xl shadow-2xl"}>
        <CardHeader className="p-4 sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <CardTitle className="flex min-w-0 items-center gap-3 text-xl sm:text-4xl">
              <Trophy className="h-8 w-8 shrink-0 text-primary sm:h-10 sm:w-10" />
              <h2 className="truncate">{title}</h2>
            </CardTitle>
            {action}
            {onBack && (
              <Button onClick={onBack} variant="outline" size="icon" className="h-12 w-12 shrink-0">
                <ArrowLeft className="h-6 w-6" />
                <span className="sr-only">{backLabel}</span>
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="px-2 sm:px-6">
          {children}
          {onBack && (
            <div className="mt-8 flex justify-center pb-2">
              <Button onClick={onBack} className="h-14 px-8 text-lg">
                <ArrowLeft className="mr-2 h-5 w-5" />
                {backLabel}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
