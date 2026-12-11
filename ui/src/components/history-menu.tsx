"use client";

import { ArrowLeft, History, Target, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface HistoryMenuProps {
  onRoundTheBoardHistory: () => void;
  onGameHistory: () => void;
  onBack: () => void;
}

/** The header's History: which history to look at, Round the Board's or the matches'. */
export default function HistoryMenu({ onRoundTheBoardHistory, onGameHistory, onBack }: HistoryMenuProps) {
  const choice = "h-16 w-full justify-start gap-3 px-6 text-lg [&_svg]:size-6";
  return (
    <div className="flex min-h-[100dvh] w-full flex-col items-center bg-secondary p-2 sm:p-4">
      <Card className="w-full max-w-2xl shadow-2xl">
        <CardHeader className="p-4 sm:p-6">
          <CardTitle className="flex items-center gap-3 text-3xl sm:text-4xl">
            <History className="h-8 w-8 text-primary sm:h-10 sm:w-10" />
            <h2>History</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 px-4 sm:px-6">
          <Button variant="outline" className={choice} onClick={onRoundTheBoardHistory}>
            <Target />
            Round The Board History
          </Button>
          <Button variant="outline" className={choice} onClick={onGameHistory}>
            <Trophy />
            Game History
          </Button>
          <div className="mt-6 flex justify-center pb-2">
            <Button onClick={onBack} className="h-14 px-8 text-lg">
              <ArrowLeft className="mr-2 h-5 w-5" />
              Back
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
