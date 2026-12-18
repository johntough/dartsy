"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useToast } from "@/hooks/use-toast";
import { legsPlayed } from "@/lib/match-storage";
import type { MatchSync } from "@/lib/match-sync";
import type { MatchData, UserMatchState, RoundScore } from "@/lib/types";
import { editVisit } from "@/lib/score-edit";
import { type DoublesRange, botDartsAtDouble, dartsAtDoubleRange, storedVisitRange } from "@/lib/doubles";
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

export type Player = "player1" | "player2";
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

/** The darts missed at a double a question offers, fewest first. */
function missedOptions({ range, then }: DoublesQuestion): number[] {
  const hit = then.kind === "visit" && then.outcome.kind === "checkout" ? 1 : 0;
  const options: number[] = [];
  for (let atDouble = range.min; atDouble <= range.max; atDouble++) options.push(atDouble - hit);
  return options;
}

/**
 * A match being scored: what's on screen and everything the marker can do to it, whoever is (or isn't) signed in.
 * `sync` stores it and saves it, and `owner` is whose matches it stores ("" for nobody yet): a stored match is
 * restored once its owner is known.
 */
export function useScorer(sync: MatchSync, owner: string) {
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

  const [isStatsVisible, setIsStatsVisible] = useState(false);
  
  const { toast } = useToast();
  /** Carries on with a match from where it was. */
  const resume = useCallback((data: MatchData) => {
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

  // Declared before the effects that use the stored match, so the owner is current when they run.
  useEffect(() => {
    sync.setOwner(owner);
  }, [sync, owner]);

  // Keep the stored match in step with the one on screen, after every change.
  useEffect(() => {
    if (matchData !== null) sync.record(matchData);
  }, [matchData, sync, owner]);

  // Once its owner is known, restore the stored match. Once per owner per page load.
  const restoredForRef = useRef("");
  // Whose stored match has been dealt with (restored, discarded or there was none): the match's own page waits for it.
  const [restoreSettledFor, setRestoreSettledFor] = useState("");
  useEffect(() => {
    if (owner === "" || restoredForRef.current === owner) return;
    restoredForRef.current = owner;

    const restore = async () => {
        const match = await sync.restore();
        if (match === undefined) return;
        resume(match);
        await sync.saveOwed();
    };
    restore().finally(() => setRestoreSettledFor(owner));
  }, [sync, owner, resume]);

  // Back online: send any leg that couldn't be saved.
  useEffect(() => {
    const onOnline = () => { void sync.saveOwed(); };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [sync]);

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

  /** Starts scoring a new match. */
  const start = (match: MatchData) => {
    // Stored now rather than by the effect after the next render.
    sync.record(match);
    // Nothing unfinished in the last match is carried into this one, such as a score typed but not entered.
    resume(match);
  };

  /** Takes the match off the screen and forgets the stored one, whatever state it's in. */
  const discard = () => {
    sync.forget();
    setMatchData(null);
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
   * Leaves the match: after it's won, or when the user resets (abandons) it.
   */
  const startNewMatch = useCallback(() => {
    sync.abandon();
    setIsGameStarted(false);
    setMatchData(null);
    setMatchWinner(null);
    setWinner(null);
    // Still open if a board's organiser stopped the match as it was won.
    setIsMatchWinnerDialogOpen(false);
    setIsStatsVisible(false);
    setDoublesQuestion(null);
    setEditTarget(null);
  }, [sync]);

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
      sync.finishLeg(newMatchData);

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
    stats,
    isStatsVisible,
    toggleStatsScreen,
    acknowledgeMatchWin,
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
    /** True while the owner's stored match may still be restored. */
    isRestoring: owner !== "" && restoreSettledFor !== owner,
    start,
    discard,
  };
}
