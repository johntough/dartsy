"use client";

import { useState, useEffect, useCallback } from "react";
import { useToast } from "@/hooks/use-toast";
import { type GameConfig, useScorer } from "@/hooks/use-scorer";
import { deleteAccount, forgetPlayer } from "@/lib/account";
import { LEGACY_MATCH_ID_KEY } from "@/lib/match-storage";
import type { LifetimeStats, PlayerProfile } from "@/lib/types";
import { configureRequest, newMatch, profileUpdate } from "@/lib/match-requests";
import { readLifetimeStats } from "@/lib/match-responses";
import { createMatchStore } from "@/lib/match-store";
import { createMatchSync } from "@/lib/match-sync";
import { createPlayMatch, playMatchServer } from "@/lib/play-match-server";
import { signInWithRedirect, signOut } from "aws-amplify/auth";
import { Hub } from "aws-amplify/utils";
import { authFetch, getAccessToken, MATCH_ENGINE_URL, RELOAD_USER, USER_CHANNEL } from "@/lib/auth";

// Defined with the API's other types and with the scorer; re-exported for the components that import them from here.
export type { LifetimeStats, PlayerProfile } from "@/lib/types";
export type { GameAverages, GameConfig, LegHistory, Player, PlayerStats } from "@/hooks/use-scorer";

const INITIAL_PROFILE: PlayerProfile = {
  name: "",
  email: "",
  idpSubject: "",
  location: "none",
  tournamentEmails: true,
};

const INITIAL_LIFETIME_STATS: LifetimeStats = {
    gamesPlayed: 0,
    gamesWon: 0,
    winPercentage: 0,
    oneHundredPlusScores: 0,
    oneHundredFortyPlusScores: 0,
    oneHundredEightyScores: 0,
    lifetimeAverage: 0,
    highestCheckout: 0,
    bestLeg: 0,
    numberOfDartsThrown: 0,
    totalScore: 0,
    firstNineScore: 0,
    firstNineDartsThrown: 0,
    firstNineAverage: 0,
    dartsAtDouble: 0,
    doublesHit: 0,
};


const saveProfileToBackend = async (profile: PlayerProfile): Promise<void> => {
  console.log("Saving profile to backend:", profile);

  // Only name and location can be changed; the user is the one in the token.
  const response = await authFetch(`${MATCH_ENGINE_URL}/user/me/profile`, {
      method: 'PUT',
      headers: {
          'Content-Type': 'application/json'
      },
      body: JSON.stringify(profileUpdate(profile))
  });

  if (response.status === 401) {
      throw new Error("Unauthorized");
  }

  if (!response.ok) {
      throw new Error("Something went wrong.");
  }
  console.log("Profile saved successfully.");
};

/** The signed-in user's lifetime stats; all zeros if they can't be loaded (logged). */
const fetchLifetimeStatsFromBackend = async (): Promise<LifetimeStats> => {
    try {
        const response = await authFetch(`${MATCH_ENGINE_URL}/user/me/lifetimeStats`);

        if (response.status === 401) {
            throw new Error("Unauthorized");
        }

        if (!response.ok) {
            throw new Error("Something went wrong.");
        }

        return readLifetimeStats(await response.json());
    } catch (error) {
        console.error('Error returning lifetime stats', error);
        return { ...INITIAL_LIFETIME_STATS };
    }
}


/** Whether Amplify holds a usable session. A session it can't refresh counts as none: signing in again fixes it. */
async function hasSession(): Promise<boolean> {
  try {
    return (await getAccessToken()) !== undefined;
  } catch {
    return false;
  }
}

/** Play mode: the signed-in user, their profile and lifetime stats, and the match they're scoring (useScorer). */
export function useGame() {
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [profile, setProfile] = useState<PlayerProfile>(INITIAL_PROFILE);

  /** Null until loaded: Play's tiles and the Stats tab load them each time they're shown. */
  const [lifetimeStats, setLifetimeStats] = useState<LifetimeStats | null>(null);

  const { toast } = useToast();
  // One per page load: the store's in-memory copy (when storage can't be used) must outlive re-renders.
  const [sync] = useState(() => createMatchSync(createMatchStore(), playMatchServer));
  // A stored match belongs to one user.
  const ownerSubject = isLoggedIn ? profile.idpSubject : "";
  const { start, discard, ...scorer } = useScorer(sync, ownerSubject);

  useEffect(() => {
    if (ownerSubject === "") return;
    try {
      localStorage.removeItem(LEGACY_MATCH_ID_KEY);
    } catch {
      // Storage unavailable: nothing there either.
    }
  }, [ownerSubject]);

  const handleLogin = async () => {
    // Already signed in (only the profile failed to load): load it again instead.
    if (await hasSession()) {
        Hub.dispatch(USER_CHANNEL, { event: RELOAD_USER });
        return;
    }

    // No stored match is removed here: it belongs to one user, and is only restored for them (or removed when someone
    // else signs in). Removing it would lose an unsaved leg of a user whose session simply expired.
    try {
        // Cognito managed login sends the user straight to Google, then back to the app with a code that Amplify exchanges.
        await signInWithRedirect({ provider: 'Google' });
    } catch (error) {
        if (error instanceof Error && error.name === 'UserAlreadyAuthenticatedException') {
            Hub.dispatch(USER_CHANNEL, { event: RELOAD_USER });
            return;
        }
        console.error('Sign-in failed', error);
        toast({ title: "Login Failed", description: "Could not start sign-in. Please try again.", variant: "destructive" });
    }
  };

  const handleLogout = async () => {
      // Last chance to send an unsaved leg (or a completed match's stats) while still signed in.
      await sync.saveOwed();
      await leave();
  };

  /** Shows signed out, forgets the match, and signs out. */
  const leave = async () => {
      setIsLoggedIn(false);
      setProfile(INITIAL_PROFILE);
      discard();

      try {
          // Clears the stored tokens and redirects through Cognito's /logout back to the app.
          await signOut();
      } catch (error) {
          console.error('Sign-out failed', error);
      }
  };

  /** Deletes the player's account, forgets them on this device, and signs out. Returns whether it was deleted. */
  const handleDeleteAccount = async (): Promise<boolean> => {
    try {
      await deleteAccount();
    } catch (error) {
      console.error("Failed to delete the account:", error);
      toast({ title: "Couldn't Delete Your Account", description: "Check your connection and try again.", variant: "destructive" });
      return false;
    }
    // Nothing unsaved is sent first, as signing out does: it would only be stored again.
    forgetPlayer(profile.idpSubject);
    toast({ title: "Account Deleted" });
    await leave();
    return true;
  };

  /** Turns emails about tournaments on or off, straight away. Anything else being changed in the profile isn't saved. */
  const handleTournamentEmails = async (isOn: boolean) => {
    try {
      const response = await authFetch(`${MATCH_ENGINE_URL}/user/me/tournamentEmails`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isOn }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      setProfile((now) => ({ ...now, tournamentEmails: isOn }));
    } catch (error) {
      console.error("Couldn't change tournament emails", error);
      toast({ title: "Couldn't Change Tournament Emails", description: "Check your connection and try again.", variant: "destructive" });
    }
  };

  /** Loads the lifetime stats afresh. Never throws: all zeros if they can't be loaded. */
  const loadLifetimeStats = useCallback(async () => {
    setLifetimeStats(await fetchLifetimeStatsFromBackend());
  }, []);

  const handleSaveProfile = async (newProfile: PlayerProfile) => {
    try {
      await saveProfileToBackend(newProfile);
      setProfile(newProfile);
      toast({ title: "Profile Saved!", description: "Your details have been updated." });
    } catch (error) {
      console.error("Failed to save profile:", error);
      toast({ title: "Save Failed", description: "Could not save your profile. Please try again.", variant: "destructive" });
    }
  };

  /**
   * Creates the match on the backend and starts it once the backend has returned its ID. Scores are saved to that ID,
   * so the match isn't playable before then. Returns whether the match started.
   */
  const handleSetupComplete = async (config: Omit<GameConfig, 'legsWon' | 'player1Location'>): Promise<boolean> => {
    // The stored match is about to be replaced: a previous match's unsaved leg, or unsaved final result, must reach the
    // server first. Creating a match needs the server anyway, so if this fails, so would that.
    if (await sync.saveOwed()) {
        toast({ title: "Couldn't Save Last Match", description: "Your previous match hasn't been saved yet. Check your connection and try again.", variant: "destructive" });
        return false;
    }

    let matchId: string;
    try {
        matchId = await createPlayMatch(configureRequest(profile, config));
    } catch (error) {
        console.error('Error configuring local match', error);
        toast({ title: "Couldn't Start Match", description: "The match could not be created. Please try again.", variant: "destructive" });
        return false;
    }

    start(newMatch(matchId, profile, config));
    return true;
  };

  return {
    ...scorer,
    isLoggedIn,
    setIsLoggedIn,
    profile,
    setProfile,
    handleSaveProfile,
    handleTournamentEmails,
    handleLogin,
    handleLogout,
    handleDeleteAccount,
    handleSetupComplete,
    lifetimeStats,
    loadLifetimeStats,
  };
}
