"use client";

import { Button } from "@/components/ui/button";
import { BarChart3, History, LogIn, LogOut, User } from "lucide-react";
import type { PlayerProfile } from "@/hooks/use-game";

interface HeaderProps {
  isLoggedIn: boolean;
  profile: PlayerProfile;
  onLogin: () => void;
  onLogout: () => void;
  onToggleProfile: () => void;
  onToggleLifetimeStats: () => void;
  /** Opens History: Round the Board's or the matches'. */
  onShowHistory: () => void;
}

/** The bar shown outside a match (during one, its actions are in the match menu). Icon-only buttons on phones. */
export default function Header({
  isLoggedIn,
  profile,
  onLogin,
  onLogout,
  onToggleProfile,
  onToggleLifetimeStats,
  onShowHistory,
}: HeaderProps) {
  const action = "h-11 px-3 text-base sm:h-14 sm:px-6 sm:text-lg [&_svg]:size-5";
  const label = "sr-only sm:not-sr-only";

  return (
    <header className="flex w-full items-center justify-between gap-2 border-b bg-card p-2 text-card-foreground shadow-md sm:p-4">
      <div className="flex min-w-0 items-center gap-2 sm:gap-4">
        <h1 className="hidden text-xl font-bold sm:block">{isLoggedIn ? "Welcome" : "Dartsy"}</h1>
        {isLoggedIn ? (
          <Button variant="ghost" onClick={onToggleProfile} className="h-auto min-w-0 p-2" aria-label={`${profile.name}, Edit profile`}>
            <span className="truncate text-lg font-bold text-primary sm:text-xl">{profile.name}</span>
            <User className="h-6 w-6 shrink-0 text-muted-foreground" />
          </Button>
        ) : (
          <span className="text-xl font-bold sm:hidden">Dartsy</span>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2 sm:gap-4">
        {isLoggedIn && (
          <Button variant="outline" onClick={onToggleLifetimeStats} className={action}>
            <BarChart3 />
            <span className={label}>Lifetime Stats</span>
          </Button>
        )}
        {isLoggedIn && (
          <Button variant="outline" onClick={onShowHistory} className={action}>
            <History />
            <span className={label}>History</span>
          </Button>
        )}
        {isLoggedIn ? (
          <Button variant="outline" onClick={onLogout} className={action}>
            <LogOut />
            <span className={label}>Logout</span>
          </Button>
        ) : (
          <Button variant="outline" onClick={onLogin} className={action}>
            <LogIn />
            <span className={label}>Login</span>
          </Button>
        )}
      </div>
    </header>
  );
}
