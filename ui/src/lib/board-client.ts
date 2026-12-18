import { type BoardView, matchIndexOf, readBoardView, readToken, toBoard } from "@/lib/board-device";
import { MATCH_ENGINE_URL } from "@/lib/config";
import type { MatchServer, SaveOutcome } from "@/lib/match-sync";

/*
 * A board's device and tournament-service (spec: tournament-board-scoring, D7). It sends the board's token, never a
 * signed-in user's, even if there is one. Neither the token nor a pairing code is ever logged.
 */

/**
 * What came of a request. "unpaired" (401): the device isn't this board's, or the code is no good. "refused" (409): the
 * match isn't the device's to score. "invalid" (400): it'll never be accepted. "unavailable": anything else, so it may
 * work if it's sent again.
 */
export type Answer<T> = { kind: "ok"; value: T } | { kind: "unpaired" | "refused" | "invalid" | "unavailable" };

/** Why a device must stop what it's doing: it's no longer the board's, or its match was stopped. */
export type Lost = "unpaired" | "stopped";

/** Long enough for a cold start on a poor connection; a request that hangs would hold up every one after it. */
const TIMEOUT_MS = 15_000;

const REFUSALS = { 400: "invalid", 401: "unpaired", 409: "refused" } as const;

async function send<T>(method: string, path: string, read: (json: unknown) => T, body?: unknown, token?: string): Promise<Answer<T>> {
  try {
    const response = await fetch(`${MATCH_ENGINE_URL}${path}`, {
      method,
      headers: {
        ...(body !== undefined && { "Content-Type": "application/json" }),
        ...(token !== undefined && { Authorization: `Board ${token}` }),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.ok) return { kind: "ok", value: read(response.status === 204 ? undefined : await response.json()) };
    console.error(`${method} ${path} failed: ${response.status}`);
    return { kind: REFUSALS[response.status as keyof typeof REFUSALS] ?? "unavailable" };
  } catch (error) {
    console.error(`${method} ${path} failed`, error);
    return { kind: "unavailable" };
  }
}

/** Swaps a pairing code for the board's token. A code works once. */
export function pairBoard(pairing: string): Promise<Answer<string>> {
  return send("POST", "/boards/pair", readToken, { pairing });
}

export interface BoardClient {
  /** The token to send from now on. */
  use(token: string | undefined): void;
  view(): Promise<Answer<BoardView>>;
  start(matchIndex: number, firstThrower: "top" | "bottom"): Promise<Answer<BoardView>>;
  /** Where the scorer saves the board's match. */
  server: MatchServer;
  /** Resolves once no save is on its way. */
  settled(): Promise<unknown>;
  /** Tells `listener` when the device has to stop, until the returned function is called. */
  listen(listener: (lost: Lost) => void): () => void;
}

export function createBoardClient(): BoardClient {
  let token: string | undefined;
  let saving: Promise<unknown> = Promise.resolve();
  let listener: ((lost: Lost) => void) | undefined;

  const ask = async <T>(method: string, path: string, read: (json: unknown) => T, body?: unknown): Promise<Answer<T>> => {
    const sentWith = token;
    const answer = await send(method, path, read, body, sentWith);
    // An answer about a token that has been replaced since says nothing of the device now.
    if (answer.kind === "unpaired" && sentWith === token) listener?.("unpaired");
    return answer;
  };

  const view = () => ask("GET", "/board", readBoardView);

  const saveMatch: MatchServer["save"] = async (match) => {
    const path = `/board/matches/${matchIndexOf(match.matchId)}`;
    const { kind } = await ask<void>("PUT", path, () => undefined, toBoard(match));
    if (kind === "refused") listener?.("stopped");
    const outcomes: Record<typeof kind, SaveOutcome> = {
      ok: "saved",
      refused: "rejected",
      invalid: "rejected",
      // Kept: if the device is paired to the same board again, it can still be saved.
      unpaired: "failed",
      unavailable: "failed",
    };
    return outcomes[kind];
  };

  return {
    use(next) {
      token = next;
    },
    view,
    start: (matchIndex, firstThrower) => ask("POST", `/board/matches/${matchIndex}/start`, readBoardView, { firstThrower }),
    server: {
      save(match) {
        const sent = saveMatch(match);
        saving = sent;
        return sent;
      },
      /** "gone" unless it's the match live on the board: it was abandoned or finished, or started again elsewhere. */
      async fetch(matchId) {
        const answer = await view();
        if (answer.kind === "unavailable") return { kind: "unavailable" };
        if (answer.kind === "ok" && answer.value.state === "live" && answer.value.matchState.matchId === matchId) {
          return { kind: "found", match: answer.value.matchState };
        }
        return { kind: "gone" };
      },
    },
    settled: () => saving,
    listen(next) {
      listener = next;
      return () => {
        if (listener === next) listener = undefined;
      };
    },
  };
}
