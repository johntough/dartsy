
"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useToast } from "@/hooks/use-toast";
import { CHECKOUT_DATA } from "@/lib/checkout-data";
import {
    LEGACY_MATCH_ID_KEY,
    MATCH_STORAGE_KEY,
    type StoredMatch,
    bestLegAfter,
    furtherOn,
    isSaveOwed,
    legsPlayed,
    normaliseRestored,
    readStoredMatch,
    storedMatchEntry,
} from "@/lib/match-storage";
import type {
    MatchData,
    UserMatchState,
    RoundScore,
    MatchConfigRequest,
} from "@/lib/types";
import { signInWithRedirect, signOut } from "aws-amplify/auth";
import { Hub } from "aws-amplify/utils";
import { authFetch, getAccessToken, MATCH_ENGINE_URL, RELOAD_USER, USER_CHANNEL } from "@/lib/auth";

export type Player = "player1" | "player2";
export type PlayerProfile = {
  id: number;
  name: string;
  idpSubject: string;
  email: string;
  location: string; // country code
};

export type LifetimeStats = {
    gamesPlayed: number;
    gamesWon: number;
    winPercentage: number;
    oneHundredPlusScores: number;
    oneHundredFortyPlusScores: number;
    oneHundredEightyScores: number;
    lifetimeAverage: number;
    highestCheckout: number;
    bestLeg: number;
    numberOfDartsThrown: number;
    totalScore: number;
};

// Types aligned with frontend state
export type LegHistory = { player1: RoundScore[]; player2: RoundScore[] };

export type PlayerStats = {
    highestCheckout: number;
    bestLeg: number | null; // in darts; null until the player wins a leg
    oneHundredAndEightyCount: number;
    oneHundredAndFortyCount: number;
    oneHundredCount: number;
    totalMatchScore: number;
    totalMatchDartsThrown: number;
};

export type GameAverages = { player1: number; player2: number };

export type GameConfig = {
  initialScore: number;
  legs: number;
  legsWon: { player1: number; player2: number };
  player1Name: string;
  player2Name: string;
  player2Subject: string;
  player1Location: string;
};

const INITIAL_PLAYER_STATS: PlayerStats = {
  highestCheckout: 0,
  bestLeg: null,
  oneHundredAndEightyCount: 0,
  oneHundredAndFortyCount: 0,
  oneHundredCount: 0,
  totalMatchScore: 0,
  totalMatchDartsThrown: 0,
};

const INITIAL_STATS: { player1: PlayerStats, player2: PlayerStats } = {
  player1: { ...INITIAL_PLAYER_STATS },
  player2: { ...INITIAL_PLAYER_STATS },
};

const INITIAL_PROFILE: PlayerProfile = {
  id: 0,
  name: "",
  email: "",
  idpSubject: "",
  location: "none",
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
    totalScore: 0
};

const BOGEY_NUMBERS = [169, 168, 166, 165, 163, 162, 159];

const saveProfileToBackend = async (profile: PlayerProfile): Promise<void> => {
  console.log("Saving profile to backend:", profile);

  // Only name and location can be changed; the user is the one in the token.
  const response = await authFetch(`${MATCH_ENGINE_URL}/user/me/profile`, {
      method: 'PUT',
      headers: {
          'Content-Type': 'application/json'
      },
      body: JSON.stringify({ name: profile.name, location: profile.location })
  });

  if (response.status === 401) {
      throw new Error("Unauthorized");
  }

  if (!response.ok) {
      throw new Error("Something went wrong.");
  }
  console.log("Profile saved successfully.");
};

const fetchLifetimeStatsFromBackend = async (): Promise<LifetimeStats> => {
    console.log("Fetching lifetime stats from backend...");

    const stats: LifetimeStats = {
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
        totalScore: 0
    };

    try {
        const response = await authFetch(`${MATCH_ENGINE_URL}/user/me/lifetimeStats`);

        if (response.status === 401) {
            throw new Error("Unauthorized");
        }

        if (!response.ok) {
            throw new Error("Something went wrong.");
        }

        const data = await response.json();

        stats.gamesPlayed = data.gamesPlayed;
        stats.gamesWon = data.gamesWon;
        if (data.gamesPlayed > 0) {
            stats.winPercentage = (data.gamesWon / data.gamesPlayed) * 100;
        }

        stats.oneHundredPlusScores = data.oneHundredPlusScores;
        stats.oneHundredFortyPlusScores = data.oneHundredFortyPlusScores;
        stats.oneHundredEightyScores = data.oneHundredEightyScores;
        stats.highestCheckout = data.highestCheckout;
        stats.bestLeg = data.bestLeg;
        if (data.numberOfDartsThrown > 0) {
            stats.lifetimeAverage = (data.totalScore / data.numberOfDartsThrown) * 3;
        }
        stats.numberOfDartsThrown = data.numberOfDartsThrown;
        stats.totalScore = data.totalScore;

        console.log("Lifetime stats fetched:", stats);
    } catch (error) {
        console.error('Error returning lifetime stats', error);
    }
    return stats;
}


/** Whether Amplify holds a usable session. A session it can't refresh counts as none: signing in again fixes it. */
async function hasSession(): Promise<boolean> {
  try {
    return (await getAccessToken()) !== undefined;
  } catch {
    return false;
  }
}

/*
 * The match in localStorage (spec: browser-match-state-and-leg-end-saves). Storage can throw (some private browsing
 * modes, quota): the game carries on without it, and only restoring after a refresh is lost.
 */

function loadStoredMatch(ownerSubject: string): StoredMatch | undefined {
  try {
    const raw = localStorage.getItem(MATCH_STORAGE_KEY);
    const entry = readStoredMatch(raw, ownerSubject);
    // Unreadable, old or another user's: never restorable, so don't keep it.
    if (raw !== null && entry === undefined && ownerSubject !== "") {
      console.warn("Discarding a stored match that can't be restored for this user", raw);
      localStorage.removeItem(MATCH_STORAGE_KEY);
    }
    return entry;
  } catch (error) {
    console.error("Could not read the stored match", error);
    return undefined;
  }
}

function writeStoredMatch(entry: StoredMatch): void {
  try {
    localStorage.setItem(MATCH_STORAGE_KEY, JSON.stringify(entry));
  } catch (error) {
    console.error("Could not store the match", error);
  }
}

function removeStoredMatch(): void {
  try {
    localStorage.removeItem(MATCH_STORAGE_KEY);
    localStorage.removeItem(LEGACY_MATCH_ID_KEY);
  } catch (error) {
    console.error("Could not remove the stored match", error);
  }
}

/**
 * The outcome of a save: "saved"; "rejected" when retrying can't help (the match is gone, isn't ours, or the server
 * already has a newer copy: 4xx other than 401); "failed" when it might succeed later (network, 401, 5xx).
 */
type SaveOutcome = "saved" | "rejected" | "failed";

async function saveMatchToBackend(match: MatchData): Promise<SaveOutcome> {
  try {
    const response = await authFetch(`${MATCH_ENGINE_URL}/match/local/${match.matchId}/updateState`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(match),
    });
    if (response.ok) return "saved";
    console.error(`Saving match ${match.matchId} failed: ${response.status}`);
    return response.status >= 400 && response.status < 500 && response.status !== 401 ? "rejected" : "failed";
  } catch (error) {
    console.error(`Saving match ${match.matchId} failed`, error);
    return "failed";
  }
}

type RestoreResult = { kind: "found"; match: MatchData } | { kind: "gone" } | { kind: "unavailable" };

/** The server's copy of a match. "gone" for 403/404 (expired, or not ours); "unavailable" when it couldn't be asked. */
async function fetchMatchFromBackend(matchId: string): Promise<RestoreResult> {
  try {
    const response = await authFetch(`${MATCH_ENGINE_URL}/match/restore/${matchId}`);
    if (response.ok) return { kind: "found", match: await response.json() };
    if (response.status === 403 || response.status === 404) return { kind: "gone" };
    console.error(`Restoring match ${matchId} failed: ${response.status}`);
    return { kind: "unavailable" };
  } catch (error) {
    console.error(`Restoring match ${matchId} failed`, error);
    return { kind: "unavailable" };
  }
}

export function useGame() {
  const [matchData, setMatchData] = useState<MatchData | null>(null);
  const [isGameStarted, setIsGameStarted] = useState(false);
  
  const [inputValue, setInputValue] = useState("");
  const [winner, setWinner] = useState<Player | null>(null);
  const [matchWinner, setMatchWinner] = useState<Player | null>(null);
  
  const [isLegWon, setIsLegWon] = useState(false);
  const [isMatchWinnerDialogOpen, setIsMatchWinnerDialogOpen] = useState(false);

  const [isCheckoutPending, setIsCheckoutPending] = useState(false);
  const [pendingCheckout, setPendingCheckout] = useState<{player: Player; score: number} | null>(null);
  
  const [showAverage, setShowAverage] = useState(true);

  const [checkoutSuggestions, setCheckoutSuggestions] = useState<string[]>([]);
  const [isSuggestionsLoading, setIsSuggestionsLoading] = useState(false);

  const [isDartboardOpen, setIsDartboardOpen] = useState(false);

  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [profile, setProfile] = useState<PlayerProfile>(INITIAL_PROFILE);

  const [isStatsVisible, setIsStatsVisible] = useState(false);
  
  const [isProfilePageVisible, setIsProfilePageVisible] = useState(false);
  const toggleProfilePage = () => setIsProfilePageVisible(prev => !prev);

  const [isHowToPlayVisible, setIsHowToPlayVisible] = useState(false);
  const toggleHowToPlay = () => setIsHowToPlayVisible(prev => !prev);

  const [isLifetimeStatsVisible, setIsLifetimeStatsVisible] = useState(false);
  const [lifetimeStats, setLifetimeStats] = useState<LifetimeStats>(INITIAL_LIFETIME_STATS);

  const { toast } = useToast();

  const restoreGameFromData = useCallback((data: MatchData) => {
    setMatchData(data);
    setIsGameStarted(true);
    // Reset transient state that isn't saved
    setIsLegWon(false);
    setWinner(null);
    setInputValue("");
    setMatchWinner(data.matchStatus === 'COMPLETED' ? (data.initiatorUserMatchState.legsWon > data.challengedUserMatchState.legsWon ? 'player1' : 'player2') : null);
    setIsCheckoutPending(false);
    setPendingCheckout(null);
  },[]);

  const ownerSubject = isLoggedIn ? profile.idpSubject : "";
  const ownerSubjectRef = useRef(ownerSubject);
  ownerSubjectRef.current = ownerSubject;
  const isSavingRef = useRef(false);

  /**
   * Sends the stored match to the server if a finished leg hasn't been saved yet (or, for a completed match, until the
   * final save is accepted). Called at each leg end, after a restore, before starting a new match, before signing out
   * and when the browser comes back online. Reads the match from storage, so it also covers a completed match that's
   * no longer on screen. Returns whether a save is still owed afterwards.
   */
  const saveOwedMatch = useCallback(async (): Promise<boolean> => {
    const owner = ownerSubjectRef.current;
    const entry = loadStoredMatch(owner);
    if (entry === undefined || !isSaveOwed(entry)) return false;
    // One save at a time; the one in flight saves again afterwards if more is owed by then.
    if (isSavingRef.current) return true;

    isSavingRef.current = true;
    let outcome: SaveOutcome;
    try {
      outcome = await saveMatchToBackend(entry.match);
    } finally {
      isSavingRef.current = false;
    }
    if (outcome === "failed") return true;

    // Saved, or rejected for good (retrying can't help): either way this many legs are no longer owed. The stored match
    // may have moved on during the save, so update what's there now.
    const sentLegs = legsPlayed(entry.match);
    const latest = loadStoredMatch(owner);
    if (latest !== undefined && latest.match.matchId === entry.match.matchId) {
      const savedLegs = Math.max(latest.savedLegs, sentLegs);
      if (latest.match.matchStatus === "COMPLETED" && legsPlayed(latest.match) <= savedLegs) {
        removeStoredMatch();
      } else {
        writeStoredMatch({ ...latest, savedLegs });
      }
    }
    if (outcome === "rejected") {
      console.warn(`The server rejected match ${entry.match.matchId}; it won't be saved again`);
      return false;
    }
    return saveOwedMatch();
  }, []);

  // Keep the stored match in step with the one on screen, after every change.
  useEffect(() => {
    if (matchData === null || ownerSubject === "") return;
    const existing = loadStoredMatch(ownerSubject);
    const savedLegs = existing?.match.matchId === matchData.matchId ? existing.savedLegs : 0;
    // A completed match whose final save was accepted has been removed: don't store it again.
    if (matchData.matchStatus === "COMPLETED" && legsPlayed(matchData) <= savedLegs) return;
    writeStoredMatch(storedMatchEntry(matchData, ownerSubject, savedLegs));
  }, [matchData, ownerSubject]);

  // Once signed in (the stored match belongs to one user), restore it: the browser's copy or the server's, whichever
  // is further on. Once per user per page load.
  const restoredForRef = useRef("");
  useEffect(() => {
    if (ownerSubject === "" || restoredForRef.current === ownerSubject) return;
    restoredForRef.current = ownerSubject;

    const restore = async () => {
        try {
            localStorage.removeItem(LEGACY_MATCH_ID_KEY);
        } catch {
            // Storage unavailable: nothing to restore either.
        }
        const entry = loadStoredMatch(ownerSubject);
        if (entry === undefined) return;

        // A completed match is never shown again; it's only kept until its final save is accepted.
        if (entry.match.matchStatus === "COMPLETED") {
            await saveOwedMatch();
            return;
        }

        const server = await fetchMatchFromBackend(entry.match.matchId);
        if (server.kind === "gone") {
            // Expired (no leg finished for 24 hours) or not this user's: abandoned.
            removeStoredMatch();
            return;
        }

        let match = entry.match;
        if (server.kind === "found") {
            match = furtherOn(entry.match, server.match);
            if (match === server.match) {
                if (server.match.matchStatus === "COMPLETED") {
                    // Finished elsewhere: nothing to continue here.
                    removeStoredMatch();
                    return;
                }
                writeStoredMatch(storedMatchEntry(server.match, ownerSubject, legsPlayed(server.match)));
            }
        }
        // "unavailable" (offline, server error): carry on from the browser's copy; the owed save catches up later.
        restoreGameFromData(normaliseRestored(match));
        await saveOwedMatch();
    };
    restore();
  }, [ownerSubject, restoreGameFromData, saveOwedMatch]);

  // Back online: send any leg that couldn't be saved.
  useEffect(() => {
    const onOnline = () => { void saveOwedMatch(); };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [saveOwedMatch]);

  const gameConfig: GameConfig | null = useMemo(() => {
    if (!matchData) return null;
    return {
        initialScore: matchData.initialStartingScore,
        legs: matchData.totalLegs,
        player1Name: matchData.initiatorUserMatchState.name,
        player2Name: matchData.challengedUserMatchState.name,
        player1Location: matchData.initiatorUserMatchState.location,
        legsWon: {
            player1: matchData.initiatorUserMatchState.legsWon,
            player2: matchData.challengedUserMatchState.legsWon,
        }
    }
  }, [matchData]);

  const scores = useMemo(() => {
    if (!matchData) return { player1: 0, player2: 0 };
    const p1Score = matchData.initialStartingScore - matchData.initiatorUserMatchState.scores.reduce((sum, s) => sum + s.roundScore, 0);
    const p2Score = matchData.initialStartingScore - matchData.challengedUserMatchState.scores.reduce((sum, s) => sum + s.roundScore, 0);
    return { player1: p1Score, player2: p2Score };
  }, [matchData]);
  
  const currentPlayer = useMemo(() => matchData?.currentTurnPlayerSubject === "user1_subject" ? "player1" : "player2", [matchData]);
  const legStarter = useMemo(() => matchData?.currentLegStarterPlayerSubject === "user1_subject" ? "player1" : "player2", [matchData]);

  const stats = useMemo(() => {
    if (!matchData) return INITIAL_STATS;
    const mapStateToStats = (state: UserMatchState): PlayerStats => ({
        highestCheckout: state.highestCheckout,
        bestLeg: state.bestLeg,
        oneHundredAndEightyCount: state.oneHundredAndEightyCount,
        oneHundredAndFortyCount: state.oneHundredAndFortyCount,
        oneHundredCount: state.oneHundredCount,
        totalMatchScore: state.totalMatchScore,
        totalMatchDartsThrown: state.totalMatchDartsThrown
    });
    return {
        player1: mapStateToStats(matchData.initiatorUserMatchState),
        player2: mapStateToStats(matchData.challengedUserMatchState)
    }
  }, [matchData]);

  const legHistory = useMemo(() => {
    if (!matchData) return { player1: [], player2: [] };
    return {
        player1: matchData.initiatorUserMatchState.scores,
        player2: matchData.challengedUserMatchState.scores
    }
  }, [matchData]);
  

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
      await saveOwedMatch();
      removeStoredMatch();
      setIsLoggedIn(false);
      setProfile(INITIAL_PROFILE);
      setMatchData(null);

      try {
          // Clears the stored tokens and redirects through Cognito's /logout back to the app.
          await signOut();
      } catch (error) {
          console.error('Sign-out failed', error);
      }
  };
  
  const toggleLifetimeStats = async () => {
    if (!isLifetimeStatsVisible) {
        try {
            const fetchedStats = await fetchLifetimeStatsFromBackend();
            setLifetimeStats(fetchedStats);
        } catch (error) {
            console.error("Failed to fetch lifetime stats:", error);
            toast({ title: "Error", description: "Could not load lifetime stats.", variant: "destructive" });
        }
    }
    setIsLifetimeStatsVisible(prev => !prev);
  };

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
    if (await saveOwedMatch()) {
        toast({ title: "Couldn't Save Last Match", description: "Your previous match hasn't been saved yet. Check your connection and try again.", variant: "destructive" });
        return false;
    }

    const matchConfigRequest: MatchConfigRequest = {
        initiatorUserSubject: profile.idpSubject,
        initiatorUserName: profile.name,
        initiatorUserLocation: profile.location,
        challengedUserSubject: config.player2Subject,
        challengedUserName: config.player2Name,
        challengedUserLocation: "",
        gameMode: 'LOCAL',
        initialStartingScore: config.initialScore,
        totalLegs: config.legs,
        currentLegStarterPlayerSubject: 'user1_subject',
        currentTurnPlayerSubject: 'user1_subject'
    };

    let matchId: string;
    try {
        const response = await authFetch(`${MATCH_ENGINE_URL}/match/local/configure`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(matchConfigRequest)
        });

        if (response.status === 401) {
            throw new Error("Unauthorized");
        }

        if (!response.ok) {
            throw new Error("Something went wrong.");
        }

        matchId = await response.text();
    } catch (error) {
        console.error('Error configuring local match', error);
        toast({ title: "Couldn't Start Match", description: "The match could not be created. Please try again.", variant: "destructive" });
        return false;
    }

    const newMatchData: MatchData = {
        matchId,
        matchStatus: 'IN_PROGRESS',
        gameMode: 'LOCAL',
        initialStartingScore: config.initialScore,
        totalLegs: config.legs,
        currentLegStarterPlayerSubject: 'user1_subject',
        currentTurnPlayerSubject: 'user1_subject',
        initiatorUserMatchState: {
            subject: profile.idpSubject,
            name: profile.name,
            location: profile.location,
            highestCheckout: 0,
            bestLeg: Infinity,
            oneHundredAndEightyCount: 0,
            oneHundredAndFortyCount: 0,
            oneHundredCount: 0,
            legsWon: 0,
            totalMatchScore: 0,
            totalMatchDartsThrown: 0,
            scores: []
        },
        challengedUserMatchState: {
            subject: config.player2Subject,
            name: config.player2Name,
            location: 'none',
            highestCheckout: 0,
            bestLeg: Infinity,
            oneHundredAndEightyCount: 0,
            oneHundredAndFortyCount: 0,
            oneHundredCount: 0,
            legsWon: 0,
            totalMatchScore: 0,
            totalMatchDartsThrown: 0,
            scores: []
        }
    };

    writeStoredMatch(storedMatchEntry(newMatchData, profile.idpSubject, 0));
    setMatchData(newMatchData);
    setIsGameStarted(true);
    return true;
  };

  const startNewLeg = useCallback(() => {
    if (!matchData) return;
    if (matchWinner) return;
    
    setMatchData(prev => {
        if (!prev) return null;
        return {
            ...prev,
            initiatorUserMatchState: { ...prev.initiatorUserMatchState, scores: [] },
            challengedUserMatchState: { ...prev.challengedUserMatchState, scores: [] }
        };
    });
    setInputValue("");
    setWinner(null);
    setIsLegWon(false);
    setIsCheckoutPending(false);
    setPendingCheckout(null);
  }, [matchData, matchWinner]);

  const startNewMatch = useCallback(() => {
    setIsGameStarted(false);
    setMatchData(null);
    setMatchWinner(null);
    setWinner(null);
    setIsStatsVisible(false);
  }, []);

  /**
   * Finishes a leg won with the given match (the winning throw already applied): records the winner's best leg and
   * checkout, completes the match if that was the deciding leg, then stores it and saves it to the server. This is
   * the only server save during a match. Kept out of any state updater, which React may call twice.
   */
  const finalizeWinner = (match: MatchData, winningPlayer: Player, checkoutScore: number, dartsUsedInLeg: number) => {
      const winningPlayerStateKey = winningPlayer === 'player1' ? 'initiatorUserMatchState' : 'challengedUserMatchState';
      const playerState = match[winningPlayerStateKey];
      const newMatchData: MatchData = {
          ...match,
          [winningPlayerStateKey]: {
              ...playerState,
              bestLeg: bestLegAfter(playerState.bestLeg, dartsUsedInLeg),
              highestCheckout: Math.max(playerState.highestCheckout, checkoutScore),
          },
      };

      const legsToWin = Math.ceil(newMatchData.totalLegs / 2);
      if (newMatchData[winningPlayerStateKey].legsWon >= legsToWin) {
          newMatchData.matchStatus = 'COMPLETED';
          setMatchWinner(winningPlayer);
          setIsMatchWinnerDialogOpen(true);
      } else {
          setIsLegWon(true);
      }
      setWinner(winningPlayer);
      setMatchData(newMatchData);

      // Stored now rather than by the effect after the next render, so the save below sends this leg.
      const existing = loadStoredMatch(ownerSubject);
      const savedLegs = existing?.match.matchId === newMatchData.matchId ? existing.savedLegs : 0;
      writeStoredMatch(storedMatchEntry(newMatchData, ownerSubject, savedLegs));
      void saveOwedMatch();
  };

  const handleCheckoutDartsSelected = (darts: number) => {
    if (pendingCheckout && matchData) {
      const { player, score } = pendingCheckout;
      const playerStateKey = player === 'player1' ? 'initiatorUserMatchState' : 'challengedUserMatchState';
      const totalTurns = matchData[playerStateKey].scores.length;
      const dartsThrownInLeg = (totalTurns * 3) + darts;
      
      const newMatchData = { ...matchData };
      const playerState = { ...newMatchData[playerStateKey] };

      // TODO :check this si correct
      const nextLegStarterSubject = matchData.currentLegStarterPlayerSubject === 'user1_subject' ? 'user2_subject' : 'user1_subject';
      newMatchData.currentLegStarterPlayerSubject = nextLegStarterSubject;
      newMatchData.currentTurnPlayerSubject = nextLegStarterSubject;

      playerState.legsWon += 1;
      playerState.totalMatchDartsThrown += darts;
      playerState.totalMatchScore += score;
      // A new array: pushing onto the old one would change the match already on screen.
      playerState.scores = [...playerState.scores, {
          roundScore: score,
          roundIndex: playerState.scores.length + 1,
          winningScore: true,
          userSubject: player === 'player1' ? 'user1_subject' : 'user2_subject'
      }];

      newMatchData[playerStateKey] = playerState;
      finalizeWinner(newMatchData, player, score, dartsThrownInLeg);
    }
    setIsCheckoutPending(false);
    setPendingCheckout(null);
  };

  const cancelCheckout = useCallback(() => {
    setIsCheckoutPending(false);
    setPendingCheckout(null);
  }, []);

  const handleCheckout = useCallback(() => {
    if (winner || matchWinner) return;
    const currentScore = scores[currentPlayer];
    const possibleCheckout = currentScore <= 170 && !BOGEY_NUMBERS.includes(currentScore);
    if (!possibleCheckout) {
        toast({
            title: "Invalid Checkout",
            description: `You cannot checkout on a score of ${currentScore}.`,
            variant: "destructive",
        });
        return;
    }
    setPendingCheckout({ player: currentPlayer, score: scores[currentPlayer] });
    setIsCheckoutPending(true);
    setInputValue("");
  }, [winner, matchWinner, scores, currentPlayer, toast]);
  
  const submitScore = useCallback((scoreToSubmit: number) => {
    if (winner || matchWinner || isCheckoutPending || !matchData) return;

    const score = scoreToSubmit;
    if (isNaN(score)) return;
    
    const newMatchData = { ...matchData };
    const playerStateKey = currentPlayer === 'player1' ? 'initiatorUserMatchState' : 'challengedUserMatchState';
    // scores copied too: the pushes below would otherwise change the match already on screen (and stored).
    const playerState = { ...newMatchData[playerStateKey], scores: [...newMatchData[playerStateKey].scores] };

    playerState.totalMatchDartsThrown += 3;
    playerState.oneHundredAndEightyCount += score === 180 ? 1 : 0;
    playerState.oneHundredAndFortyCount += (score >= 140 && score < 180) ? 1 : 0;
    playerState.oneHundredCount += (score >= 100 && score < 140) ? 1 : 0;

    const currentScore = scores[currentPlayer];
    const newScore = currentScore - score;
    const roundIndex = playerState.scores.length + 1;

    if (newScore < 0 || newScore === 1) { // Bust
      toast({
        title: "Bust!",
        description: `Your score remains at ${currentScore}.`,
        variant: "destructive",
      });
      playerState.scores.push({ roundScore: 0, roundIndex, winningScore: false, userSubject: playerState.subject });
      newMatchData.currentTurnPlayerSubject = currentPlayer === 'player1' ? 'user2_subject' : 'user1_subject';
    } else if (newScore === 0) {
      const possibleCheckout = currentScore <= 170 && !BOGEY_NUMBERS.includes(currentScore);
      if (possibleCheckout) {
        setPendingCheckout({ player: currentPlayer, score: score });
        setIsCheckoutPending(true);
        setInputValue("");
        // Don't save yet, wait for darts selection
        return; 
      } else {
        toast({
          title: "Invalid Checkout",
          description: `You cannot checkout on a score of ${currentScore}.`,
          variant: "destructive",
        });
        playerState.scores.push({ roundScore: 0, roundIndex, winningScore: false, userSubject: playerState.subject });
        newMatchData.currentTurnPlayerSubject = currentPlayer === 'player1' ? 'user2_subject' : 'user1_subject';
      }
    } else {
      playerState.totalMatchScore += score;
      playerState.scores.push({ roundScore: score, roundIndex, winningScore: false, userSubject: playerState.subject });
      newMatchData.currentTurnPlayerSubject = currentPlayer === 'player1' ? 'user2_subject' : 'user1_subject';
    }

    newMatchData[playerStateKey] = playerState;
    // Stored in the browser (see the effect on matchData); the server is only saved when a leg is won.
    setMatchData(newMatchData);
    setInputValue("");

  }, [winner, matchWinner, scores, currentPlayer, toast, isCheckoutPending, matchData]);

  const handleNumberPress = (num: string) => {
    setInputValue((prev) => {
      const newValue = prev + num;
      if (parseInt(newValue, 10) > 180) {
        toast({
          title: "Invalid Score",
          description: "Maximum score is 180.",
          variant: "destructive",
        });
        return prev;
      }
      return newValue;
    });
  };

  const handleSubmit = () => {
    if(!inputValue) return;
    const enteredScore = parseInt(inputValue, 10);
    submitScore(enteredScore);
  }

  const handleQuickScore = (score: string) => {
    const enteredScore = parseInt(score, 10);
    submitScore(enteredScore);
  }
  
  const acknowledgeLegWin = useCallback(() => {
    setIsLegWon(false);
     if (!matchWinner) {
       setTimeout(() => {
        startNewLeg();
      }, 500); // short delay
    } else {
       setIsMatchWinnerDialogOpen(true);
     }
  }, [matchWinner, startNewLeg]);

  const acknowledgeMatchWin = () => {
    setIsMatchWinnerDialogOpen(false);
    setIsStatsVisible(true);
  };

  useEffect(() => {
    const score = scores[currentPlayer];
    const canCheckout = score <= 170 && !BOGEY_NUMBERS.includes(score);

    if (canCheckout && !winner) {
      const suggestions = CHECKOUT_DATA[score as keyof typeof CHECKOUT_DATA];
      if (suggestions) {
        setCheckoutSuggestions([suggestions.join(', ')]);
      } else {
        setCheckoutSuggestions([]);
      }
    } else {
      setCheckoutSuggestions([]);
    }
  }, [scores, currentPlayer, winner]);


  const matchAverages = useMemo(() => {
    if (!stats) return { player1: 0, player2: 0 };
    const p1Avg = stats.player1.totalMatchDartsThrown > 0 ? (stats.player1.totalMatchScore / stats.player1.totalMatchDartsThrown) * 3 : 0;
    const p2Avg = stats.player2.totalMatchDartsThrown > 0 ? (stats.player2.totalMatchScore / stats.player2.totalMatchDartsThrown) * 3 : 0;
    return { player1: p1Avg, player2: p2Avg };
  }, [stats]);

  const legAverages = useMemo(() => {
    if (!legHistory) return { player1: 0, player2: 0 };
    const calcLegAverage = (playerLegHistory: RoundScore[]) => {
      if (playerLegHistory.length === 0) return 0;
      
      const legScore = playerLegHistory.reduce((sum, turn) => sum + turn.roundScore, 0);
      // This is a simplification. For accurate leg average, we need to know exact darts for checkout.
      // The schema doesn't store this per-leg, so we use the match-level data which is more accurate.
      // A truly accurate leg-by-leg average would require schema changes.
      const legDarts = playerLegHistory.length * 3;

      return legDarts > 0 ? (legScore / legDarts) * 3 : 0;
    };
    return {
      player1: calcLegAverage(legHistory.player1),
      player2: calcLegAverage(legHistory.player2),
    };
  }, [legHistory]);
  
  const toggleShowAverage = () => setShowAverage(prev => !prev);
  const openDartboard = () => setIsDartboardOpen(true);
  const closeDartboard = () => setIsDartboardOpen(false);

  const handleDartboardSubmit = (score: number) => {
    submitScore(score);
    closeDartboard();
  };
  
  const toggleStatsScreen = () => setIsStatsVisible(prev => !prev);
  
  return {
    scores,
    matchAverages,
    legAverages,
    currentPlayer,
    inputValue,
    winner,
    matchWinner,
    player1Name: gameConfig?.player1Name ?? "",
    player2Name: gameConfig?.player2Name ?? "",
    legHistory,
    gameConfig,
    isGameStarted,
    isCheckoutPending,
    checkoutScore: pendingCheckout?.score ?? 0,
    isLegWon,
    isMatchWinnerDialogOpen,
    legStarter,
    showAverage,
    checkoutSuggestions,
    isSuggestionsLoading,
    isDartboardOpen,
    isLoggedIn,
    setIsLoggedIn,
    profile,
    setProfile,
    handleSaveProfile,
    stats,
    isStatsVisible,
    toggleStatsScreen,
    isProfilePageVisible,
    toggleProfilePage,
    isHowToPlayVisible,
    toggleHowToPlay,
    handleLogin,
    handleLogout,
    acknowledgeLegWin,
    acknowledgeMatchWin,
    handleSetupComplete,
    handleNumberPress,
    handleDelete: () => setInputValue(prev => prev.slice(0, -1)),
    handleSubmit,
    startNewMatch,
    handleQuickScore,
    handleCheckout,
    handleCheckoutDartsSelected,
    cancelCheckout,
    toggleShowAverage,
    openDartboard,
    closeDartboard,
    handleDartboardSubmit,
    isLifetimeStatsVisible,
    lifetimeStats,
    toggleLifetimeStats,
  };
}
