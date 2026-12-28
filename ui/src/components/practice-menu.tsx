"use client";

import { useState } from "react";
import { BookOpen, ListOrdered, LogOut, Menu, RotateCcw } from "lucide-react";
import DarkModeSwitch from "@/components/dark-mode-switch";
import { Button } from "@/components/ui/button";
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
import { GUIDES, PRACTICE_RULES, type PracticeGameName } from "@/lib/guides";

interface PracticeMenuProps {
  /** The game's name, for the menu's. */
  game: PracticeGameName;
  onShowHistory: () => void;
  onEndGame: () => void;
  onLogout: () => void;
}

type Confirm = "end" | "logout" | null;

const CONFIRM_TEXT = {
  end: {
    title: "End the game?",
    description: "This game won't be saved. You'll go back to the start screen.",
    action: "End game",
  },
  logout: {
    title: "Log out?",
    description: "Your game is kept on this device, to carry on when you log back in.",
    action: "Log out",
  },
} as const;

/** A practice game's menu: the game's history so far, its rules, dark mode, End Game and Logout. The last two ask first. */
export default function PracticeMenu({ game, onShowHistory, onEndGame, onLogout }: PracticeMenuProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);

  const showHistory = () => {
    setMenuOpen(false);
    onShowHistory();
  };

  const ask = (which: Exclude<Confirm, null>) => () => {
    setMenuOpen(false);
    setConfirm(which);
  };
  const item = "h-14 w-full justify-start gap-3 px-4 text-lg [&_svg]:size-5";

  return (
    <>
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetTrigger asChild>
          <Button variant="outline" className="h-10 px-4 text-base [&_svg]:size-5">
            <Menu />
            Menu
          </Button>
        </SheetTrigger>
        <SheetContent side="right" className="flex w-72 flex-col gap-2 p-4 pt-12 sm:max-w-xs">
          <SheetHeader className="sr-only">
            <SheetTitle>{game} menu</SheetTitle>
            <SheetDescription>The game so far, its rules, dark mode, and leaving the game.</SheetDescription>
          </SheetHeader>
          <Button variant="ghost" className={item} onClick={showHistory}>
            <ListOrdered />
            Game History
          </Button>
          {/* In a tab of its own, so the game stays where it is. */}
          <Button asChild variant="ghost" className={item}>
            <a href={`${GUIDES.practice.path}#${PRACTICE_RULES[game]}`} target="_blank">
              <BookOpen />
              How to Play
              <span className="sr-only"> (opens a new tab)</span>
            </a>
          </Button>
          <DarkModeSwitch id="practice-dark-mode" className="h-14 px-4" />
          <div className="mt-auto flex flex-col gap-2 border-t pt-2">
            <Button variant="ghost" className={item} onClick={ask("end")}>
              <RotateCcw />
              End Game
            </Button>
            <Button variant="ghost" className={item} onClick={ask("logout")}>
              <LogOut />
              Logout
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      <AlertDialog open={confirm !== null} onOpenChange={(isOpen) => !isOpen && setConfirm(null)}>
        {confirm && (
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{CONFIRM_TEXT[confirm].title}</AlertDialogTitle>
              <AlertDialogDescription>{CONFIRM_TEXT[confirm].description}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="gap-2">
              <AlertDialogCancel className="h-12">Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="h-12 bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={confirm === "end" ? onEndGame : onLogout}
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
