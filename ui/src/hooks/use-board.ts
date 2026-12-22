"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useScorer } from "@/hooks/use-scorer";
import { useToast } from "@/hooks/use-toast";
import { createBoardClient, pairBoard } from "@/lib/board-client";
import {
  BOARD_MATCH_KEY,
  BOARD_POLL_MS,
  type BoardView,
  boardNumber,
  boardOf,
  createTokenStore,
  pollMs,
} from "@/lib/board-device";
import { createMatchStore } from "@/lib/match-store";
import { createMatchSync } from "@/lib/match-sync";
import { pairingFromHash } from "@/lib/pairing-code";

/** Pairing with a code from a link: under way, or why it didn't work. */
type Pairing = {
  code: string;
  state: "pairing" | "used" | "offline";
  /** The device is still paired to a board, which it can go back to. */
  wasPaired: boolean;
};

/**
 * A device that scores a tournament's board (spec: tournament-board-scoring, D18): pairing it, what its board has to
 * show, and the match being scored. It has nothing to do with whoever is signed in on the device.
 *
 * Between matches it asks what's next every 10 seconds, but only once the last match's result has been saved. While
 * scoring it doesn't ask: it finds out that the organiser stopped the match, or unpaired it, when it next saves a leg.
 */
export function useBoard() {
  const { toast } = useToast();
  // One of each per page load.
  const [client] = useState(createBoardClient);
  const [tokens] = useState(() => createTokenStore(() => localStorage));
  const [sync] = useState(() => {
    const kept = createMatchSync(createMatchStore(() => localStorage, BOARD_MATCH_KEY), client.server);
    // Every change, for viewers too if the tournament has live viewing (spec: tournament-live-viewing, D12).
    return {
      ...kept,
      record(match: Parameters<typeof kept.record>[0]) {
        kept.record(match);
        client.offerVisits(match);
      },
    };
  });

  /** Undefined until storage has been read, which is only once the page is in the browser; null when not paired. */
  const [token, setToken] = useState<string | null>();
  const [wasUnpaired, setWasUnpaired] = useState(false);
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [view, setView] = useState<BoardView>();
  /** Why what's showing may be out of date: the last result isn't saved, or the server couldn't be asked. */
  const [trouble, setTrouble] = useState<"unsaved" | "offline" | null>(null);
  const [isStopped, setIsStopped] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  /** Goes up to ask what's next now, rather than at the next poll. */
  const [asked, setAsked] = useState(0);

  const scorer = useScorer(sync, token ? boardOf(token) : "");
  const { isGameStarted, isRestoring, start, startNewMatch } = scorer;
  // Set as a match starts, not after the next render: an answer already on its way mustn't start it again.
  const isScoring = useRef(false);
  useEffect(() => {
    isScoring.current = isGameStarted;
  }, [isGameStarted]);
  const isPairing = useRef(false);

  const adopt = useCallback(
    (next: string) => {
      client.use(next);
      setToken(next);
      setWasUnpaired(false);
      setView(undefined);
      setTrouble(null);
      setIsStopped(false);
    },
    [client],
  );

  const pair = useCallback(
    async (code: string) => {
      isPairing.current = true;
      const before = tokens.load();
      const wasPaired = before !== undefined;
      setPairing({ code, state: "pairing", wasPaired });
      if (before !== undefined) {
        // Its last chance to send what it owes: the new code may be for another board.
        client.use(before);
        sync.setOwner(boardOf(before));
        await sync.saveOwed();
      }
      const answer = await pairBoard(code);
      isPairing.current = false;
      if (answer.kind !== "ok") {
        setPairing({ code, state: answer.kind === "unavailable" ? "offline" : "used", wasPaired });
        return;
      }
      tokens.save(answer.value);
      // Paired again to the board it's scoring on, it carries on with the match.
      if (before === undefined || boardOf(before) !== boardOf(answer.value)) startNewMatch();
      adopt(answer.value);
      setPairing(null);
    },
    [adopt, client, startNewMatch, sync, tokens],
  );

  /** Goes back to the board the device was paired to already, if it was. */
  const goBack = useCallback(() => {
    setPairing(null);
    const stored = tokens.load();
    if (stored === undefined) setToken(null);
    else adopt(stored);
  }, [adopt, tokens]);

  // A link with a code pairs the device, whether it opened the page or the page was open already.
  const isRead = useRef(false);
  useEffect(() => {
    const readLink = () => {
      const code = pairingFromHash(window.location.hash);
      if (code === undefined) return false;
      // First, so that the code isn't left in the address bar or the history.
      window.history.replaceState(null, "", window.location.pathname);
      void pair(code);
      return true;
    };
    if (!isRead.current) {
      isRead.current = true;
      // Storage can only be read here: the server, which renders the page first, has none.
      if (!readLink()) queueMicrotask(goBack);
    }
    window.addEventListener("hashchange", readLink);
    return () => window.removeEventListener("hashchange", readLink);
  }, [pair, goBack]);

  useEffect(
    () =>
      client.listen((lost) => {
        // Its old token may be refused as a new one replaces it.
        if (isPairing.current) return;
        const stored = tokens.load();
        if (lost === "unpaired" && token && stored !== undefined && stored !== token) {
          // Paired again in another tab.
          adopt(stored);
          return;
        }
        sync.forget();
        startNewMatch();
        setView(undefined);
        setTrouble(null);
        if (lost === "stopped") {
          setIsStopped(true);
        } else if (token) {
          tokens.clear(token);
          client.use(undefined);
          setToken(null);
          setWasUnpaired(true);
        }
      }),
    [adopt, client, startNewMatch, sync, token, tokens],
  );

  const play = (live: BoardView) => {
    if (live.state !== "live" || isScoring.current) return;
    isScoring.current = true;
    setTrouble(null);
    start(live.matchState);
  };

  /** Asks what the board has to show, once nothing is owed. The answer is ignored if it's no longer wanted. */
  const refresh = async (isWanted: () => boolean) => {
    await client.settled();
    const isOwed = await sync.saveOwed();
    if (!isWanted()) return undefined;
    if (isOwed) {
      setTrouble("unsaved");
      return undefined;
    }
    const answer = await client.view();
    if (!isWanted()) return undefined;
    if (answer.kind !== "ok") {
      setTrouble("offline");
      return undefined;
    }
    setTrouble(null);
    setView(answer.value);
    play(answer.value);
    return answer.value;
  };
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  });

  const isPolling = Boolean(token) && pairing === null && !isGameStarted && !isRestoring && !isStopped;
  useEffect(() => {
    if (!isPolling) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let isOver = false;
    let isAsking = false;
    const ask = async () => {
      clearTimeout(timer);
      // One at a time; the one under way sets the next.
      if (isAsking) return;
      let shown: BoardView | undefined;
      if (document.visibilityState === "visible") {
        isAsking = true;
        shown = await refreshRef.current(() => !isOver && !isScoring.current);
        isAsking = false;
      }
      if (!isOver) timer = setTimeout(ask, pollMs(shown));
    };
    void ask();
    document.addEventListener("visibilitychange", ask);
    window.addEventListener("online", ask);
    return () => {
      isOver = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", ask);
      window.removeEventListener("online", ask);
    };
    // A new token or `asked` asks again at once.
  }, [isPolling, token, asked]);

  // While scoring, a leg that couldn't be saved is sent again without waiting for the next one to finish.
  useEffect(() => {
    if (!isGameStarted) return;
    const timer = setInterval(async () => {
      await client.settled();
      const isOwed = await sync.saveOwed();
      if (isScoring.current) setTrouble(isOwed ? "unsaved" : null);
    }, BOARD_POLL_MS);
    return () => clearInterval(timer);
  }, [client, isGameStarted, sync]);

  const startMatch = async (firstThrower: "top" | "bottom") => {
    if (view?.state !== "next" || isStarting) return;
    setIsStarting(true);
    const answer = await client.start(view.match.matchIndex, firstThrower);
    setIsStarting(false);
    if (answer.kind === "ok") {
      play(answer.value);
    } else if (answer.kind === "refused") {
      toast({ title: "This Match Has Moved", description: "The tournament director has changed what's on this board." });
      setView(undefined);
      setAsked((times) => times + 1);
    } else if (answer.kind !== "unpaired") {
      toast({ title: "Couldn't Start the Match", description: "Check your connection and try again.", variant: "destructive" });
    }
  };

  return {
    scorer,
    /** Undefined until it's known, null when the device isn't paired. */
    board: token && boardNumber(token),
    wasUnpaired,
    pairing,
    retryPairing: () => pairing && void pair(pairing.code),
    cancelPairing: goBack,
    view,
    trouble,
    isStopped,
    /** On from the message that the match was stopped. */
    dismissStopped: () => setIsStopped(false),
    isStarting,
    startMatch,
    /** Leaves a match that's been won, for whatever the board has next. */
    nextMatch: () => {
      startNewMatch();
      setView(undefined);
    },
  };
}
