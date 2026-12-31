import { z } from "@/lib/zod";
import type { BracketMatch, BracketRound, Tournament } from "@/lib/tournament";

/*
 * A tournament scored on boards (spec: tournament-board-scoring), as its screens show it: how each match stands, what
 * the organiser can do with it, and the winner's stats. tournament-service decides what's allowed; these say what to
 * offer, so that nothing it would refuse is.
 */

/** Where the organiser can send a match: back in the queue, on hold, or to a board. */
export type Destination = "queue" | "hold" | { board: number };

/** How a match stands, for its card (D15). Null when there's nothing to say: not ready, queued, or just a result. */
export function matchStatus({ schedule, corrected, state }: BracketMatch): string | null {
  switch (schedule?.state) {
    case "live":
      return `Live · Board ${schedule.board}`;
    case "waiting":
      return `Waiting · Board ${schedule.board}`;
    case "held":
      return "On hold";
    default:
      // A corrected result that was then cleared is no result at all.
      return corrected && state === "played" ? "Corrected by organiser" : null;
  }
}

export function isLive(match: BracketMatch): boolean {
  return match.schedule?.state === "live";
}

/** Whether a match can be watched as it's played: it's live, in a tournament with live viewing (D15). */
export function isWatchable(tournament: Pick<Tournament, "scoring">, match: BracketMatch): boolean {
  return tournament.scoring?.liveViewing === true && isLive(match);
}

/** What selecting a match opens: the way to change it, its stats or the match as it's played. */
export type MatchAction = "result" | "match" | "stats" | "watch";

/**
 * What selecting a match does for whoever's looking, or null if there's nothing to open (spec: group-tournaments, D50).
 * Those who run the tournament get the match's sheet, or its result if it isn't scored on boards. Anyone else goes straight
 * to what there is to see; but a visitor gets the sheet for a live match, to log in from.
 */
export function matchAction(tournament: Pick<Tournament, "scoring" | "manage">, match: BracketMatch, isVisitor: boolean): MatchAction | null {
  if (match.state !== "ready" && match.state !== "played") return null;
  if (tournament.manage !== null) return tournament.scoring === null ? "result" : "match";
  if (isWatchable(tournament, match)) return isVisitor ? "match" : "watch";
  return match.hasStats ? "stats" : null;
}

/** The match with this index, and its round. Undefined if there's none. */
export function findMatch(
  rounds: readonly BracketRound[],
  index: number,
): { round: BracketRound; match: BracketMatch } | undefined {
  for (const round of rounds) {
    const match = round.matches.find((candidate) => candidate.index === index);
    if (match !== undefined) return { round, match };
  }
  return undefined;
}

/** The match its winner goes on to, or undefined for the final. */
function nextMatch(rounds: readonly BracketRound[], index: number): BracketMatch | undefined {
  const round = rounds.findIndex(({ matches }) => matches.some((match) => match.index === index));
  const position = rounds[round]!.matches.findIndex((match) => match.index === index);
  return rounds[round + 1]?.matches[Math.floor(position / 2)];
}

/**
 * What stops a match's result being entered or changed by hand (D10): it's being played, so it must be abandoned
 * first, or the match its winner went on to is. Null if nothing does.
 */
export function resultLock(rounds: readonly BracketRound[], match: BracketMatch): "live" | "nextLive" | null {
  if (isLive(match)) return "live";
  const next = nextMatch(rounds, match.index);
  return next !== undefined && isLive(next) ? "nextLive" : null;
}

/** The match waiting or being played on a board, if there is one. */
export function matchOnBoard(rounds: readonly BracketRound[], board: number): BracketMatch | undefined {
  return rounds
    .flatMap(({ matches }) => matches)
    .find(({ schedule }) => schedule !== null && "board" in schedule && schedule.board === board);
}

/** A board a match can be moved to, and the match waiting there, which it changes places with. */
export interface BoardChoice {
  board: number;
  waiting: BracketMatch | null;
}

/** The boards a match that isn't being played can be moved to (D5): the others that are open, without a live match. */
export function boardChoices({ rounds, scoring }: Pick<Tournament, "rounds" | "scoring">, match: BracketMatch): BoardChoice[] {
  return boardNumbers(scoring?.boardCount ?? 0)
    .map((board) => ({ board, waiting: matchOnBoard(rounds, board) ?? null }))
    .filter(({ waiting }) => waiting === null || (!isLive(waiting) && waiting.index !== match.index));
}

/** The open boards, 1 to `count`. */
export function boardNumbers(count: number): number[] {
  return Array.from({ length: count }, (_, i) => i + 1);
}

const MINUTE_MS = 60 * 1000;

/**
 * When a board's device was last in touch. It's noted at most once a minute, and not during a leg, so a few minutes is
 * normal while a match is being played.
 */
export function lastSeenText(lastSeenAt: string, now: Date): string {
  const minutes = Math.floor((now.getTime() - Date.parse(lastSeenAt)) / MINUTE_MS);
  if (minutes < 2) return "Seen just now";
  if (minutes < 60) return `Seen ${minutes} minutes ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Seen ${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  return "Not seen for over a day";
}

/** POST .../pairing: the code for the link in the QR. Throws if there isn't one. */
export function readPairing(json: unknown): string {
  return z.object({ pairing: z.string().min(1) }).parse(json).pairing;
}

const ChampionSchema = z.object({
  name: z.string(),
  legsWon: z.number(),
  legsLost: z.number(),
  /** Their matches, first to last. `legs` is null for a walkover. */
  run: z.array(
    z.object({
      matchIndex: z.number(),
      round: z.string(),
      opponent: z.string(),
      legs: z.object({ won: z.number(), lost: z.number() }).nullable(),
      hasStats: z.boolean(),
      /** A group match they lost: the only kind a winner can. */
      isLost: z.literal(true).optional(),
      /** What they scored in it, and with how many darts. Only for one with stats. */
      totals: z.object({ score: z.number(), darts: z.number() }).optional(),
    }),
  ),
  /** Totals over the matches scored on a board. Null if none was. */
  stats: z
    .object({
      matchesCounted: z.number(),
      highestCheckout: z.number(),
      bestLeg: z.number(),
      oneHundredAndEightyCount: z.number(),
      oneHundredAndFortyCount: z.number(),
      oneHundredCount: z.number(),
      totalMatchScore: z.number(),
      totalMatchDartsThrown: z.number(),
      firstNineScore: z.number(),
      firstNineDartsThrown: z.number(),
      dartsAtDouble: z.number(),
      doublesHit: z.number(),
    })
    .nullable(),
});

export type Champion = z.infer<typeof ChampionSchema>;

/** GET .../champion. Throws if it isn't one. */
export function readChampion(json: unknown): Champion {
  return ChampionSchema.parse(json);
}

/** Which matches the winner's scoring stats are from (D33): null when it's all of them, so there's nothing to add. */
export function statsCoverage({ run, stats }: Champion): string | null {
  if (stats === null) return "Scoring stats are only recorded for matches scored in Dartsy.";
  return stats.matchesCounted === run.length ? null : `From ${stats.matchesCounted} of ${run.length} matches`;
}
