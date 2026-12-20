import { authFetch, MATCH_ENGINE_URL } from "@/lib/auth";
import { readMatchHistoryDetail, readMatchHistoryPage } from "@/lib/match-responses";
import type { HistoryPlayer, Leg, LegSide, MatchHistoryDetail, MatchHistoryEntry, MatchHistoryPage } from "@/lib/types";
import { threeDartAverage } from "@/lib/visit";

/*
 * The signed-in player's completed matches (spec: game-history): fetching them from match-engine, and what the history
 * screens show of them. The player is always the initiator; the opponent the challenged player.
 */

/** A page of the history, newest first: the first page, or the one after `cursor`. Throws if it can't be loaded. */
export async function fetchMatchHistoryPage(cursor: string | null): Promise<MatchHistoryPage> {
  const query = cursor === null ? "" : `?cursor=${encodeURIComponent(cursor)}`;
  const response = await authFetch(`${MATCH_ENGINE_URL}/user/me/matches${query}`);
  if (!response.ok) throw new Error(`Couldn't load the game history: HTTP ${response.status}`);
  return readMatchHistoryPage(await response.json());
}

/** One match from the history, with its legs. Throws if it can't be loaded. */
export async function fetchMatchHistoryDetail(matchId: string): Promise<MatchHistoryDetail> {
  const response = await authFetch(`${MATCH_ENGINE_URL}/user/me/matches/${encodeURIComponent(matchId)}`);
  if (!response.ok) throw new Error(`Couldn't load match ${matchId}: HTTP ${response.status}`);
  return readMatchHistoryDetail(await response.json());
}

const COMPLETED_DATE = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });

/** The day the match finished, in the browser's time zone, without the time: e.g. "Fri, 11 Dec, 2026". */
export function formatCompletedDate(completedAt: string): string {
  const part = Object.fromEntries(COMPLETED_DATE.formatToParts(new Date(completedAt)).map((p) => [p.type, p.value]));
  return `${part.weekday}, ${part.day} ${part.month}, ${part.year}`;
}

/** The result from the player's side, e.g. "Won 2–1" or "Lost 0–2". */
export function resultText(match: MatchHistoryEntry): string {
  return `${match.won ? "Won" : "Lost"} ${match.player.legsWon}–${match.opponent.legsWon}`;
}

/** A player's three-dart average for the match. */
export function matchAverage(player: HistoryPlayer): number {
  return threeDartAverage(player.totalMatchScore, player.totalMatchDartsThrown);
}

/** A player's name, or a stand-in when it wasn't set. */
export function playerName(player: HistoryPlayer, fallback: string): string {
  return player.name?.trim() || fallback;
}

/** One round of a leg: each player's visit in it, if they threw one. */
export interface LegRound {
  initiator: number | undefined;
  challenged: number | undefined;
}

/** A leg's visits as rounds, one row each, as the scoreboard shows them. */
export function legRounds(leg: Leg): LegRound[] {
  const rounds = Math.max(leg.initiator.length, leg.challenged.length);
  return Array.from({ length: rounds }, (_, i) => ({ initiator: leg.initiator[i], challenged: leg.challenged[i] }));
}

/** One player's doubles hit and darts at a double, for checkout %. */
export interface CheckoutCount {
  hit: number;
  darts: number;
}

/**
 * Each player's checkout counts over the legs that kept them: darts at a double from each leg, and a double hit for
 * each leg won. Legs from before checkout % have none, so they're left out; undefined if no leg has them, as in a
 * match from before it.
 */
export function checkoutCounts(legs: Leg[]): Record<LegSide, CheckoutCount> | undefined {
  const counted = legs.flatMap((leg) => (leg.dartsAtDouble === undefined ? [] : [{ winner: leg.winner, ...leg.dartsAtDouble }]));
  if (counted.length === 0) return undefined;
  const count = (side: LegSide): CheckoutCount => ({
    hit: counted.filter((leg) => leg.winner === side).length,
    darts: counted.reduce((sum, leg) => sum + leg[side], 0),
  });
  return { initiator: count("initiator"), challenged: count("challenged") };
}

/** What the leg's loser had left when it ended. */
export function loserLeft(leg: Leg, startingScore: number): number {
  const loser: LegSide = leg.winner === "initiator" ? "challenged" : "initiator";
  return startingScore - leg[loser].reduce((sum, score) => sum + score, 0);
}

/** The darts the leg's winner threw: three a visit, and in the last only those the checkout took. */
export function winnerDarts(leg: Leg): number {
  return (leg[leg.winner].length - 1) * 3 + leg.checkoutDarts;
}
