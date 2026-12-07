"use client";

import { useState } from "react";
import { BarChart3, LineChart, LogOut, Menu, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface MatchMenuProps {
  showAverage: boolean;
  onToggleAverage: () => void;
  onShowMatchStats: () => void;
  onShowLifetimeStats: () => void;
  onResetGame: () => void;
  onLogout: () => void;
}

type Confirm = "reset" | "logout" | null;

const CONFIRM_TEXT = {
  reset: {
    title: "Reset the game?",
    description: "This ends the match in progress and returns to the start screen.",
    action: "Reset game",
  },
  logout: {
    title: "Log out?",
    description: "This ends the match in progress.",
    action: "Log out",
  },
} as const;

/**
 * During a match the header is hidden: this button opens its actions in a panel instead. Resetting the game and
 * logging out both end the match, so they ask first; one mistap on a phone shouldn't lose it.
 */
export default function MatchMenu({
  showAverage,
  onToggleAverage,
  onShowMatchStats,
  onShowLifetimeStats,
  onResetGame,
  onLogout,
}: MatchMenuProps) {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);

  // Closes the panel, then runs the action.
  const choose = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  const ask = (which: Exclude<Confirm, null>) => () => {
    setOpen(false);
    setConfirm(which);
  };

  const item = "h-14 w-full justify-start gap-3 px-4 text-lg [&_svg]:size-5";

  return (
    <>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <Button variant="outline" className="h-10 px-4 text-base [&_svg]:size-5">
            <Menu />
            Menu
          </Button>
        </SheetTrigger>
        <SheetContent side="right" className="flex w-72 flex-col gap-2 p-4 pt-12 sm:max-w-xs">
          <SheetHeader className="sr-only">
            <SheetTitle>Match menu</SheetTitle>
            <SheetDescription>Stats, settings and leaving the match.</SheetDescription>
          </SheetHeader>

          <Button variant="ghost" className={item} onClick={choose(onShowMatchStats)}>
            <LineChart />
            Match Stats
          </Button>
          <Button variant="ghost" className={item} onClick={choose(onShowLifetimeStats)}>
            <BarChart3 />
            Lifetime Stats
          </Button>
          <div className="flex h-14 items-center justify-between px-4">
            <Label htmlFor="average-toggle" className="text-lg font-medium">
              Show averages
            </Label>
            <Switch id="average-toggle" checked={showAverage} onCheckedChange={onToggleAverage} />
          </div>

          <div className="mt-auto flex flex-col gap-2 border-t pt-2">
            <Button variant="ghost" className={item} onClick={ask("reset")}>
              <RotateCcw />
              Reset Game
            </Button>
            <Button variant="ghost" className={item} onClick={ask("logout")}>
              <LogOut />
              Logout
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      <AlertDialog open={confirm !== null} onOpenChange={isOpen => !isOpen && setConfirm(null)}>
        {confirm && (
          <AlertDialogContent className="w-[calc(100%-2rem)] rounded-lg">
            <AlertDialogHeader>
              <AlertDialogTitle>{CONFIRM_TEXT[confirm].title}</AlertDialogTitle>
              <AlertDialogDescription>{CONFIRM_TEXT[confirm].description}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="gap-2">
              <AlertDialogCancel className="h-12">Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="h-12 bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={confirm === "reset" ? onResetGame : onLogout}
              >
                {CONFIRM_TEXT[confirm].action}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </>
  );
}
