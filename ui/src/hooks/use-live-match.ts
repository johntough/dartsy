"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getIdToken } from "@/lib/auth";
import { LIVE_EVENTS } from "@/lib/config";
import { type LiveEventHosts, subscribeLive } from "@/lib/live-events";
import { type LiveEvent, type Watched, applyEvent, readLiveEvent } from "@/lib/live-match";
import { fetchLiveMatch, TournamentRequestError } from "@/lib/tournament-requests";

/** Without the Event API (locally, and in the e2e tests): how often the match is read again instead (D14). */
export const POLL_MS = 2000;
/** A read that fails is tried again after somewhere between these, so viewers coming back at once don't (D8). */
export const RETRY_MIN_MS = 500;
export const RETRY_MAX_MS = 3000;

export type LiveState = { kind: "loading" } | { kind: "notFound" } | { kind: "ready"; watched: Watched };

export interface LiveMatchOptions {
  hosts?: LiveEventHosts;
  subscribe?: typeof subscribeLive;
  random?: () => number;
}

/**
 * A match of a tournament with live viewing, as it's played (spec: tournament-live-viewing, D8, D13, D14): read once,
 * then kept up to date by its channel's events, read again whenever the connection is made again or an event shows
 * one was missed. Events that arrive while it's being read are applied to what's read. Without the Event API, it's
 * read every POLL_MS while the page is visible.
 */
export function useLiveMatch(tournamentId: string, matchIndex: string, options: LiveMatchOptions = {}) {
  const { hosts = LIVE_EVENTS, subscribe = subscribeLive, random = Math.random } = options;
  const [state, setState] = useState<LiveState>({ kind: "loading" });
  const [isReconnecting, setIsReconnecting] = useState(false);
  const watched = useRef<Watched | undefined>(undefined);
  /** Events since the latest read began, applied once it's done. Undefined when no read is under way. */
  const pending = useRef<LiveEvent[] | undefined>(undefined);
  /** Only the latest read is shown: an earlier one finishing late is older. */
  const reads = useRef(0);
  const isMounted = useRef(true);

  const show = useCallback((next: Watched) => {
    watched.current = next;
    setState({ kind: "ready", watched: next });
  }, []);

  const load = useCallback(async () => {
    const read = ++reads.current;
    pending.current = [];
    for (;;) {
      try {
        const snapshot = await fetchLiveMatch(tournamentId, matchIndex);
        if (read !== reads.current || !isMounted.current) return;
        const caughtUp = (pending.current ?? []).reduce((current, event) => applyEvent(current, event).watched, snapshot);
        pending.current = undefined;
        show(caughtUp);
        return;
      } catch (error) {
        if (read !== reads.current || !isMounted.current) return;
        if (error instanceof TournamentRequestError && error.status === 404) {
          pending.current = undefined;
          setState({ kind: "notFound" });
          return;
        }
        console.error("Couldn't load the match being watched", error);
        await new Promise((resolve) => setTimeout(resolve, RETRY_MIN_MS + random() * (RETRY_MAX_MS - RETRY_MIN_MS)));
        if (read !== reads.current || !isMounted.current) return;
      }
    }
  }, [tournamentId, matchIndex, random, show]);

  const receive = useCallback(
    (json: unknown) => {
      const event = readLiveEvent(json);
      if (event === undefined) return;
      if (pending.current !== undefined || watched.current === undefined) {
        pending.current?.push(event);
        return;
      }
      const applied = applyEvent(watched.current, event);
      show(applied.watched);
      if (applied.refetch) void load();
    },
    [load, show],
  );

  const isPushed = hosts.httpHost !== "" && hosts.realtimeHost !== "";

  useEffect(() => {
    isMounted.current = true;
    void load();
    return () => {
      isMounted.current = false;
    };
  }, [load]);

  useEffect(() => {
    if (!isPushed) return;
    return subscribe({
      hosts,
      channel: `/live/${tournamentId}/${matchIndex}`,
      idToken: getIdToken,
      onEvent: receive,
      onOpen: () => {
        setIsReconnecting(false);
        void load();
      },
      onLost: () => setIsReconnecting(true),
    });
    // hosts is read once: it's the build's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPushed, subscribe, tournamentId, matchIndex, receive, load]);

  const isOver = state.kind === "notFound" || (state.kind === "ready" && state.watched.state === "complete");
  useEffect(() => {
    if (isPushed || isOver) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [isPushed, isOver, load]);

  return { state, isReconnecting };
}
