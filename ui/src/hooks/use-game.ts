
"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useToast } from "@/hooks/use-toast";
import {
    LEGACY_MATCH_ID_KEY,
    type ServerCopy,
    afterSave,
    isSaveOwed,
    legsPlayed,
    planRestore,
    storedMatchEntry,
} from "@/lib/match-storage";
import type {
    LifetimeStats,
    MatchData,
    PlayerProfile,
    UserMatchState,
    RoundScore,
} from "@/lib/types";
import { configureRequest, newMatch, profileUpdate } from "@/lib/match-requests";
import { readLifetimeStats, readMatch } from "@/lib/match-responses";
import { editVisit } from "@/lib/score-edit";
import { type DoublesRange, botDartsAtDouble, dartsAtDoubleRange, storedVisitRange } from "@/lib/doubles";
import { createMatchStore } from "@/lib/match-store";
import {
    applyVisit,
    hasMatchBegun,
    hasWonMatch,
    judgeEntry,
    threeDartAverage,
    withFirstThrower,
    type VisitOutcome,
} from "@/lib/visit";
import { botLevelOf, skillFor, throwVisit } from "@/lib/bot";
import { signInWithRedirect, signOut } from "aws-amplify/auth";
import { Hub } from "aws-amplify/utils";
import { authFetch, getAccessToken, MATCH_ENGINE_URL, RELOAD_USER, USER_CHANNEL } from "@/lib/auth";

export type Player = "player1" | "player2";
// In lib/types.ts with the other API types; re-exported for the components that import them from here.
export type { LifetimeStats, PlayerProfile } from "@/lib/types";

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
    firstNineScore: number;
    firstNineDartsThrown: number;
    dartsAtDouble: number;
    doublesHit: number;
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
  firstNineScore: 0,
  firstNineDartsThrown: 0,
  dartsAtDouble: 0,
  doublesHit: 0,
};

const INITIAL_STATS: { player1: PlayerStats, player2: PlayerStats } = {
  player1: { ...INITIAL_PLAYER_STATS },
  player2: { ...INITIAL_PLAYER_STATS },
};

const INITIAL_PROFILE: PlayerProfile = {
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
    totalScore: 0,
    firstNineScore: 0,
    firstNineDartsThrown: 0,
    firstNineAverage: 0,
    dartsAtDouble: 0,
    doublesHit: 0,
};


/**
 * "How many darts missed at a double?", waiting for the marker's answer (spec: checkout-percentage, D6): `range` is
 * the darts at a double the visit could have had. Then either the visit is played on `match` (with `fromEdit`, it was
 * a correction to the checkout, so correcting ends), or the player's `row`th visit is corrected to `score`.
 */
type DoublesQuestion = {
  player: Player;
  range: DoublesRange;
  then:
    | { kind: "visit"; match: MatchData; outcome: VisitOutcome; fromEdit: boolean }
    | { kind: "edit"; row: number; score: number };
};

/** How long the bot's whole turn takes, so the user sees it happen. */
const BOT_TURN_MS = 1000;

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


/** The server's copy of a match. "gone" for 403/404 (expired, or not ours); "unavailable" when it couldn't be asked. */
async function fetchMatchFromBackend(matchId: string): Promise<ServerCopy> {
  try {
    const response = await authFetch(`${MATCH_ENGINE_URL}/match/restore/${matchId}`);
    if (response.ok) return { kind: "found", match: readMatch(await response.json()) };
    if (response.status === 403 || response.status === 404) return { kind: "gone" };
    console.error(`Restoring match ${matchId} failed: ${response.status}`);
    return { kind: "unavailable" };
  } catch (error) {
    console.error(`Restoring match ${matchId} failed`, error);
    return { kind: "unavailable" };
  }
}

/** The darts missed at a double a question offers, fewest first. */
function missedOptions({ range, then }: DoublesQuestion): number[] {
  const hit = then.kind === "visit" && then.outcome.kind === "checkout" ? 1 : 0;
  const options: number[] = [];
  for (let atDouble = range.min; atDouble <= range.max; atDouble++) options.push(atDouble - hit);
  return options;
}

export function useGame() {
  const [matchData, setMatchData] = useState<MatchData | null>(null);
  const [isGameStarted, setIsGameStarted] = useState(false);
  
  const [inputValue, setInputValue] = useState("");
  /** A visit of this leg being corrected: the keypad enters its new score instead of the next visit's. */
  const [editTarget, setEditTarget] = useState<{ player: Player; row: number } | null>(null);
  const [winner, setWinner] = useState<Player | null>(null);
  const [matchWinner, setMatchWinner] = useState<Player | null>(null);
  
  const [isMatchWinnerDialogOpen, setIsMatchWinnerDialogOpen] = useState(false);

  const [isCheckoutPending, setIsCheckoutPending] = useState(false);
  /**
   * A checkout waiting for the darts used. `match` is the match to apply it to when it isn't the one on screen: a visit
   * corrected to the checkout applies to the leg as it was before that visit.
   */
  const [pendingCheckout, setPendingCheckout] = useState<{player: Player; score: number; match?: MatchData} | null>(null);
  const [doublesQuestion, setDoublesQuestion] = useState<DoublesQuestion | null>(null);
  
  const [showAverage, setShowAverage] = useState(false);

  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [profile, setProfile] = useState<PlayerProfile>(INITIAL_PROFILE);

  const [isStatsVisible, setIsStatsVisible] = useState(false);
  
  /** Null until loaded: Play's tiles and the Stats tab load them each time they're shown. */
  const [lifetimeStats, setLifetimeStats] = useState<LifetimeStats | null>(null);

  const { toast } = useToast();
  // One per page load: its in-memory copy (when storage can't be used) must outlive re-renders.
  const [matchStore] = useState(createMatchStore);

  const restoreGameFromData = useCallback((data: MatchData) => {
    setMatchData(data);
    setIsGameStarted(true);
    // Reset transient state that isn't saved
    setWinner(null);
    setInputValue("");
    // Only a match in progress is restored: a completed one is never shown again (see the restore effect).
    setMatchWinner(null);
    setIsCheckoutPending(false);
    setPendingCheckout(null);
    setDoublesQuestion(null);
    setEditTarget(null);
  },[]);

  const ownerSubject = isLoggedIn ? profile.idpSubject : "";
  // For callbacks that must keep one identity (saveOwedMatch, startNewMatch). Updated in an effect, not during render;
  // declared before the effects that call saveOwedMatch, so it's current when they run.
  const ownerSubjectRef = useRef(ownerSubject);
  useEffect(() => {
    ownerSubjectRef.current = ownerSubject;
  }, [ownerSubject]);
  const isSavingRef = useRef(false);

  /**
   * Sends the stored match to the server if a finished leg hasn't been saved yet (or, for a completed match, until the
   * final save is accepted). Called at each leg end, after a restore, before starting a new match, before signing out
   * and when the browser comes back online. Reads the match from storage, so it also covers a completed match that's
   * no longer on screen. Returns whether a save is still owed afterwards.
   */
  const saveOwedMatch = useCallback(async (): Promise<boolean> => {
    // Loops while more is owed after a save: legs finished while it was in flight.
    for (;;) {
      const owner = ownerSubjectRef.current;
      const entry = matchStore.load(owner);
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

      // Saved, or rejected for good (retrying can't help): either way this many legs are no longer owed. The stored
      // match may have moved on during the save, so update what's there now.
      const updated = afterSave(matchStore.load(owner), entry.match);
      if (updated === "remove") {
        matchStore.remove();
      } else if (updated !== undefined) {
        matchStore.write(updated);
      }
      if (outcome === "rejected") {
        console.warn(`The server rejected match ${entry.match.matchId}; it won't be saved again`);
        return false;
      }
    }
  }, [matchStore]);

  // Keep the stored match in step with the one on screen, after every change.
  useEffect(() => {
    // A completed match is stored once, by finalizeWinner, and removed once its final save is accepted. That save can
    // finish before this effect runs: storing it here would bring it back, owing a save it has already had.
    if (matchData === null || ownerSubject === "" || matchData.matchStatus === "COMPLETED") return;
    const existing = matchStore.load(ownerSubject);
    const savedLegs = existing?.match.matchId === matchData.matchId ? existing.savedLegs : 0;
    matchStore.write(storedMatchEntry(matchData, ownerSubject, savedLegs));
  }, [matchData, matchStore, ownerSubject]);

  // Once signed in (the stored match belongs to one user), restore it: the browser's copy or the server's, whichever
  // is further on. Once per user per page load.
  const restoredForRef = useRef("");
  // Whose stored match has been dealt with (restored, discarded or there was none): the match's own page waits for it.
  const [restoreSettledFor, setRestoreSettledFor] = useState("");
  useEffect(() => {
    if (ownerSubject === "" || restoredForRef.current === ownerSubject) return;
    restoredForRef.current = ownerSubject;

    const restore = async () => {
        try {
            localStorage.removeItem(LEGACY_MATCH_ID_KEY);
        } catch {
            // Storage unavailable: nothing to restore either.
        }
        const entry = matchStore.load(ownerSubject);
        if (entry === undefined) return;

        // A completed match is never shown again; it's only kept until its final save is accepted.
        if (entry.match.matchStatus === "COMPLETED") {
            await saveOwedMatch();
            return;
        }

        const plan = planRestore(entry, await fetchMatchFromBackend(entry.match.matchId));
        if (plan.kind === "discard") {
            // Expired (no leg finished for 24 hours), not this user's, or finished elsewhere.
            matchStore.remove();
            return;
        }
        if (plan.store) matchStore.write(plan.store);
        restoreGameFromData(plan.match);
        await saveOwedMatch();
    };
    restore().finally(() => setRestoreSettledFor(ownerSubject));
  }, [matchStore, ownerSubject, restoreGameFromData, saveOwedMatch]);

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
        player2Subject: matchData.challengedUserMatchState.subject,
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
  
  const currentPlayer: Player = matchData?.currentTurnPlayerSubject === "user1_subject" ? "player1" : "player2";
  const legStarter: Player = matchData?.currentLegStarterPlayerSubject === "user1_subject" ? "player1" : "player2";

  // Against a bot, player 2 is the bot (spec: play-against-bot). It throws whenever it's its turn in a live leg.
  const botLevel = botLevelOf(matchData?.challengedUserMatchState.subject);
  const isBotMatch = botLevel !== undefined;
  const isBotTurn = isBotMatch && matchData?.matchStatus === "IN_PROGRESS" && currentPlayer === "player2" && !winner && !matchWinner;
  // A dialog is waiting for the marker: the darts a checkout used, or the darts missed at a double.
  const isAsking = isCheckoutPending || doublesQuestion !== null;

  // Who throws first can be changed until the first dart (then it alternates each leg). Not on the bot's turn: once it
  // is to throw first, it throws a second later.
  const canChooseFirstThrower = matchData !== null && !hasMatchBegun(matchData) && !isBotTurn;

  const chooseFirstThrower = (player: Player) => {
    if (!canChooseFirstThrower) return;
    setMatchData(prev => prev && withFirstThrower(prev, player));
    // A score typed but not entered was the other player's.
    setInputValue("");
  };

  const stats = useMemo(() => {
    if (!matchData) return INITIAL_STATS;
    const mapStateToStats = (state: UserMatchState): PlayerStats => ({
        highestCheckout: state.highestCheckout,
        bestLeg: state.bestLeg,
        oneHundredAndEightyCount: state.oneHundredAndEightyCount,
        oneHundredAndFortyCount: state.oneHundredAndFortyCount,
        oneHundredCount: state.oneHundredCount,
        totalMatchScore: state.totalMatchScore,
        totalMatchDartsThrown: state.totalMatchDartsThrown,
        firstNineScore: state.firstNineScore,
        firstNineDartsThrown: state.firstNineDartsThrown,
        dartsAtDouble: state.dartsAtDouble,
        doublesHit: state.doublesHit,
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
      matchStore.remove();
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
    if (await saveOwedMatch()) {
        toast({ title: "Couldn't Save Last Match", description: "Your previous match hasn't been saved yet. Check your connection and try again.", variant: "destructive" });
        return false;
    }

    const matchConfigRequest = configureRequest(profile, config);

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

    const newMatchData = newMatch(matchId, profile, config);

    matchStore.write(storedMatchEntry(newMatchData, profile.idpSubject, 0));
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
    setIsCheckoutPending(false);
    setPendingCheckout(null);
    setDoublesQuestion(null);
    setEditTarget(null);
  }, [matchData, matchWinner]);

  /**
   * Leaves the match for the home screen: after it's won, or when the user resets (abandons) it. An abandoned match
   * is forgotten, or a refresh would restore it; the server's copy just expires. A completed match stays stored until
   * its final save is accepted, so its stats aren't lost (saveOwedMatch removes it).
   */
  const startNewMatch = useCallback(() => {
    if (matchStore.load(ownerSubjectRef.current)?.match.matchStatus === "IN_PROGRESS") {
      matchStore.remove();
    }
    setIsGameStarted(false);
    setMatchData(null);
    setMatchWinner(null);
    setWinner(null);
    setIsStatsVisible(false);
    setDoublesQuestion(null);
    setEditTarget(null);
  }, [matchStore]);

  /**
   * Finishes a leg won with the given match (the winning visit already applied by applyVisit): completes the match if
   * that was the deciding leg, then stores it and saves it to the server. This is the only server save during a
   * match. Kept out of any state updater, which React may call twice.
   */
  const finalizeWinner = (match: MatchData, winningPlayer: Player) => {
      const newMatchData: MatchData = hasWonMatch(match, winningPlayer) ? { ...match, matchStatus: 'COMPLETED' } : match;
      if (newMatchData.matchStatus === 'COMPLETED') {
          setMatchWinner(winningPlayer);
          setIsMatchWinnerDialogOpen(true);
      }
      setWinner(winningPlayer);
      setMatchData(newMatchData);

      // Stored now rather than by the effect after the next render, so the save below sends this leg.
      const existing = matchStore.load(ownerSubject);
      const savedLegs = existing?.match.matchId === newMatchData.matchId ? existing.savedLegs : 0;
      matchStore.write(storedMatchEntry(newMatchData, ownerSubject, savedLegs));
      void saveOwedMatch();

      // No "leg won" dialog: the next leg starts straight away (its updates apply after the ones above).
      if (newMatchData.matchStatus !== 'COMPLETED') {
          startNewLeg();
      }
  };

  /** Applies a visit by `player`, however it was decided (keypad or bot): the same rules and stats for both. */
  const playVisit = (match: MatchData, player: Player, outcome: VisitOutcome) => {
      const after = applyVisit(match, player, outcome);
      if (outcome.kind === "checkout") {
          finalizeWinner(after, player);
      } else {
          // Stored in the browser (see the effect on matchData); the server is only saved when a leg is won.
          setMatchData(after);
      }
  };

  /**
   * Plays a visit once its darts at a double are known: straight away when the maths leaves only one count, otherwise
   * after asking the marker (D6). `fromEdit`: a correction to the checkout, which ends correcting once played.
   */
  const playOrAsk = (match: MatchData, player: Player, outcome: VisitOutcome, range: DoublesRange, fromEdit = false) => {
    if (range.min === range.max) {
      playVisitAtDouble(match, player, outcome, range.min, fromEdit);
    } else {
      setDoublesQuestion({ player, range, then: { kind: "visit", match, outcome, fromEdit } });
    }
  };

  const playVisitAtDouble = (match: MatchData, player: Player, outcome: VisitOutcome, dartsAtDouble: number, fromEdit: boolean) => {
    playVisit(match, player, { ...outcome, dartsAtDouble });
    if (fromEdit) setEditTarget(null);
  };

  const handleCheckoutDartsSelected = (darts: number) => {
    if (pendingCheckout && matchData) {
      const { player, score } = pendingCheckout;
      // The checkout's score is what was left before it.
      const range = dartsAtDoubleRange(score, { kind: "checkout", darts });
      const outcome: VisitOutcome = { kind: "checkout", score, darts, dartsAtDouble: range.min };
      playOrAsk(pendingCheckout.match ?? matchData, player, outcome, range, pendingCheckout.match !== undefined);
    }
    setIsCheckoutPending(false);
    setPendingCheckout(null);
  };

  /** The marker's answer: darts missed at a double. A checkout's darts at a double also include the one that hit. */
  const handleDoublesMissedSelected = (missed: number) => {
    if (!doublesQuestion) return;
    const { player, then } = doublesQuestion;
    setDoublesQuestion(null);
    if (then.kind === "visit") {
      const dartsAtDouble = then.outcome.kind === "checkout" ? missed + 1 : missed;
      playVisitAtDouble(then.match, player, then.outcome, dartsAtDouble, then.fromEdit);
    } else if (matchData) {
      const result = editVisit(matchData, player, then.row, then.score, missed);
      if (result.ok) {
        setMatchData(result.match);
        setEditTarget(null);
      }
    }
  };

  /** Cancelling the question takes back the visit (or the correction), as cancelling the checkout dialog does. */
  const cancelDoublesQuestion = useCallback(() => setDoublesQuestion(null), []);

  const cancelCheckout = useCallback(() => {
    setIsCheckoutPending(false);
    setPendingCheckout(null);
  }, []);

  const submitScore = (score: number) => {
    if (winner || matchWinner || isAsking || isBotTurn || !matchData || isNaN(score)) return;

    const currentScore = scores[currentPlayer];
    setInputValue("");
    const bust = () =>
      playOrAsk(matchData, currentPlayer, { kind: "bust", dartsAtDouble: 0 }, dartsAtDoubleRange(currentScore, { kind: "bust" }));

    switch (judgeEntry(currentScore, score)) {
      case "bust":
        toast({
          title: "Bust!",
          description: `Your score remains at ${currentScore}.`,
          variant: "destructive",
        });
        bust();
        break;
      case "checkout":
        // Applied once the darts used are known (the checkout dialog).
        setPendingCheckout({ player: currentPlayer, score });
        setIsCheckoutPending(true);
        break;
      case "no-checkout":
        toast({
          title: "Invalid Checkout",
          description: `You cannot checkout on a score of ${currentScore}.`,
          variant: "destructive",
        });
        bust();
        break;
      case "score":
        // A 0 may be a bust typed as 0 (D5): from 6, D19 with the first dart busts after one dart at a double, so a
        // 0 allows both, as it does when corrected (storedVisitRange).
        playOrAsk(
          matchData,
          currentPlayer,
          { kind: "score", score, dartsAtDouble: 0 },
          storedVisitRange(currentScore, score),
        );
        break;
    }
  };

  /** The bot's visit: thrown from its remaining score, then applied like any other visit. */
  const playBotVisit = () => {
    if (!isBotTurn || !matchData || botLevel === undefined) return;
    const visit = throwVisit(scores.player2, skillFor(botLevel));
    // Never asked: what it went for a double with is known from its darts (D7).
    const dartsAtDouble = botDartsAtDouble(scores.player2, visit.darts);
    playVisit(matchData, "player2", visit.kind === "checkout"
      ? { kind: "checkout", score: visit.score, darts: visit.darts.length, dartsAtDouble }
      : visit.kind === "bust" ? { kind: "bust", dartsAtDouble } : { kind: "score", score: visit.score, dartsAtDouble });
  };
  // The bot timer below calls the latest playBotVisit. Updated in an effect, not during render; declared before the
  // timer's effect, and the timer fires BOT_TURN_MS later anyway.
  const playBotVisitRef = useRef(playBotVisit);
  useEffect(() => {
    playBotVisitRef.current = playBotVisit;
  });

  // The bot's turn takes BOT_TURN_MS, then its visit is applied in one go. One timer per turn, keyed on the visit
  // number: re-renders in between don't restart it, and the cleanup cancels it (Strict Mode's double effect run, a new
  // match, sign-out). A refresh mid-turn just throws the visit again.
  const botTurnKey = isBotTurn && matchData
      ? `${matchData.matchId}:${legsPlayed(matchData)}:${matchData.challengedUserMatchState.scores.length}`
      : null;
  useEffect(() => {
    if (botTurnKey === null) return;
    const timer = setTimeout(() => playBotVisitRef.current(), BOT_TURN_MS);
    return () => clearTimeout(timer);
  }, [botTurnKey]);

  const handleNumberPress = (num: string) => {
    if (isBotTurn) return;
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
    if(!inputValue || isBotTurn || isAsking) return;
    const enteredScore = parseInt(inputValue, 10);
    if (editTarget) {
      applyEdit(enteredScore);
      return;
    }
    submitScore(enteredScore);
  }

  /** Tapping a visit in the history corrects it; tapping it again (or Enter) leaves edit mode. */
  const toggleEdit = (player: Player, row: number) => {
    // The bot's visits are what it threw: only the user's own can be corrected.
    if (winner || matchWinner || isAsking || isBotTurn || (isBotMatch && player === "player2")) return;
    setEditTarget(target => (target?.player === player && target.row === row ? null : { player, row }));
    setInputValue("");
  };

  const applyEdit = (newScore: number) => {
    if (!matchData || !editTarget || isAsking) return;
    const result = editVisit(matchData, editTarget.player, editTarget.row, newScore);
    setInputValue("");
    if (!result.ok) {
      toast({
        title: "Can't change that score",
        description: result.reason === "impossible" && result.left === 0
          ? `That would finish the leg after ${result.darts} darts.`
          : result.reason === "impossible"
            ? `That would leave ${result.left} after ${result.darts} darts, which isn't possible.`
            : "Scores are 0 to 180.",
        variant: "destructive",
      });
      return;
    }
    if ("checkout" in result) {
      // Applied once the darts used are known (the checkout dialog); until then the leg stays as it is, still correcting.
      setPendingCheckout({ player: editTarget.player, score: result.checkout, match: result.match });
      setIsCheckoutPending(true);
      return;
    }
    // The darts at a double of the corrected visit are asked again only if its new score leaves a choice (D9).
    if (result.dartsAtDouble.min !== result.dartsAtDouble.max) {
      setDoublesQuestion({ player: editTarget.player, range: result.dartsAtDouble, then: { kind: "edit", row: editTarget.row, score: newScore } });
      return;
    }
    setMatchData(result.match);
    setEditTarget(null);
  };

  
  const acknowledgeMatchWin = () => {
    setIsMatchWinnerDialogOpen(false);
    setIsStatsVisible(true);
  };

  const matchAverages = useMemo(() => ({
    player1: threeDartAverage(stats.player1.totalMatchScore, stats.player1.totalMatchDartsThrown),
    player2: threeDartAverage(stats.player2.totalMatchScore, stats.player2.totalMatchDartsThrown),
  }), [stats]);

  const firstNineAverages = useMemo(() => ({
    player1: threeDartAverage(stats.player1.firstNineScore, stats.player1.firstNineDartsThrown),
    player2: threeDartAverage(stats.player2.firstNineScore, stats.player2.firstNineDartsThrown),
  }), [stats]);

  // Every visit of the leg counted as three darts, the checkout included: the darts of a checkout visit aren't kept per
  // leg, only in the match total.
  const checkoutPercentages = useMemo(() => ({
    player1: { hit: stats.player1.doublesHit, darts: stats.player1.dartsAtDouble },
    player2: { hit: stats.player2.doublesHit, darts: stats.player2.dartsAtDouble },
  }), [stats]);

  const legAverages = useMemo(() => {
    const legAverage = (visits: RoundScore[]) =>
      threeDartAverage(visits.reduce((sum, visit) => sum + visit.roundScore, 0), visits.length * 3);
    return { player1: legAverage(legHistory.player1), player2: legAverage(legHistory.player2) };
  }, [legHistory]);

  const toggleShowAverage = () => setShowAverage(prev => !prev);
  
  const toggleStatsScreen = () => setIsStatsVisible(prev => !prev);
  
  return {
    scores,
    matchAverages,
    firstNineAverages,
    checkoutPercentages,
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
    isMatchWinnerDialogOpen,
    legStarter,
    showAverage,
    isLoggedIn,
    setIsLoggedIn,
    profile,
    setProfile,
    handleSaveProfile,
    stats,
    isStatsVisible,
    toggleStatsScreen,
    handleLogin,
    handleLogout,
    acknowledgeMatchWin,
    handleSetupComplete,
    handleNumberPress,
    handleDelete: () => setInputValue(prev => prev.slice(0, -1)),
    isBotMatch,
    isBotTurn,
    canChooseFirstThrower,
    chooseFirstThrower,
    handleSubmit,
    editTarget,
    toggleEdit,
    startNewMatch,
    handleCheckoutDartsSelected,
    cancelCheckout,
    isDoublesQuestionOpen: doublesQuestion !== null,
    // Darts missed at a double the marker can choose: a checkout's darts at a double include the one that hit.
    doublesMissedOptions: doublesQuestion === null ? [] : missedOptions(doublesQuestion),
    handleDoublesMissedSelected,
    cancelDoublesQuestion,
    toggleShowAverage,
    lifetimeStats,
    loadLifetimeStats,
    /** True while a signed-in player's stored match may still be restored. */
    isRestoring: ownerSubject !== "" && restoreSettledFor !== ownerSubject,
  };
}
