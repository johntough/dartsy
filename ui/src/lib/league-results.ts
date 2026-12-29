import type { MatchResult, PlayedDivision } from "@/lib/league";
import { canDraw } from "@/lib/league-setup";
import { NAME_MAX_LENGTH } from "@/lib/name-input";
import { PRINTABLE } from "@/lib/tournament-names";

/*
 * Entering a match's result (spec: leagues, D22, D27-D29): league-service's rules, checked as it's entered so that it
 * never refuses one. league.contract.test.ts checks they agree.
 */

/** What entering a result needs of a division: a play-off has its own (lib/play-offs.ts). */
export type ResultDivision = Pick<PlayedDivision, "teams" | "results"> & { season: { rules: { bestOf: number } } };

/** The most 180s, checkouts and best legs in one match, together. */
export const MAX_ENTRIES = 40;

export type Score = MatchResult["score"];

/** A 180s, checkout or best leg, whichever it is. `value` is how many, the score, or the darts. */
export interface StatEntry {
  teamId: string;
  player: string;
  value: number;
}

export type StatKind = "oneEighties" | "checkouts" | "bestLegs";

/** A result being entered: the score so far, and the stats. */
export interface ResultDraft {
  score: Score;
  stats: Record<StatKind, readonly StatEntry[]>;
}

const NO_STATS: ResultDraft["stats"] = { oneEighties: [], checkouts: [], bestLegs: [] };

/** A stored result to correct, or a new one. */
export function draftFrom(result: MatchResult | undefined): ResultDraft {
  if (result === undefined) return { score: { home: 0, away: 0 }, stats: NO_STATS };
  const { score, oneEighties, checkouts, bestLegs } = result;
  return {
    score,
    stats: {
      oneEighties: oneEighties.map(({ teamId, player, count }) => ({ teamId, player, value: count })),
      checkouts: checkouts.map(({ teamId, player, score: value }) => ({ teamId, player, value })),
      bestLegs: bestLegs.map(({ teamId, player, darts }) => ({ teamId, player, value: darts })),
    },
  };
}

/** As it's sent. */
export function toResult({ score, stats }: ResultDraft): MatchResult {
  return {
    score,
    oneEighties: stats.oneEighties.map(({ teamId, player, value }) => ({ teamId, player, count: value })),
    checkouts: stats.checkouts.map(({ teamId, player, value }) => ({ teamId, player, score: value })),
    bestLegs: stats.bestLegs.map(({ teamId, player, value }) => ({ teamId, player, darts: value })),
  };
}

/** Why a match can't have ended this way, or null if it can: won, by more than half the games, or drawn at half each. */
export function scoreProblem({ home, away }: Score, bestOf: number): string | null {
  if (home + away > bestOf) return `That's ${home + away} games, and a match is the best of ${bestOf}.`;
  const half = bestOf / 2;
  if (Math.max(home, away) > half || (home === half && away === half)) return null;
  const toWin = Math.floor(half) + 1;
  return canDraw(bestOf) ? `A win takes ${toWin} games. A draw is ${half}–${half}.` : `A win takes ${toWin} games.`;
}

/** One side's games as typed: digits only, of which the last two count, so a 7 typed after a 0 is 7. */
export function typedGames(typed: string): number {
  return Number(typed.replace(/\D/g, "").slice(-2));
}

/** Scores up to 170 that no three darts ending on a double can take out. */
/** All more than any other entry can be. */
const IMPOSSIBLE_CHECKOUTS = [159, 162, 163, 165, 166, 168, 169];

const LIMITS: Record<StatKind, { min: number; max: number; problem: string }> = {
  oneEighties: { min: 1, max: 50, problem: "Enter how many, from 1 to 50" },
  checkouts: { min: 2, max: 170, problem: "Enter a checkout, from 2 to 170" },
  bestLegs: { min: 6, max: 99, problem: "Enter how many darts, from 6 to 99" },
};

/** Why an entry's number can't be right, or null if it can (D28). */
export function valueProblem(kind: StatKind, value: number): string | null {
  const { min, max, problem } = LIMITS[kind];
  if (!Number.isInteger(value) || value < min || value > max) return problem;
  if (IMPOSSIBLE_CHECKOUTS.includes(value)) return `${value} can't be checked out`;
  return null;
}

/** Why a player can't have a name, or null if they can. */
export function playerProblem(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed === "") return "Enter a name";
  if (trimmed.length > NAME_MAX_LENGTH) return `Names can be at most ${NAME_MAX_LENGTH} characters`;
  return PRINTABLE.test(trimmed) ? null : "Names can't contain special characters";
}

export const entryCount = ({ stats }: ResultDraft) => stats.oneEighties.length + stats.checkouts.length + stats.bestLegs.length;

export function addEntry(draft: ResultDraft, kind: StatKind, entry: StatEntry): ResultDraft {
  return withEntries(draft, kind, [...draft.stats[kind], { ...entry, player: entry.player.trim() }]);
}

export function removeEntry(draft: ResultDraft, kind: StatKind, index: number): ResultDraft {
  return withEntries(draft, kind, draft.stats[kind].filter((_, other) => other !== index));
}

const withEntries = (draft: ResultDraft, kind: StatKind, entries: readonly StatEntry[]): ResultDraft => ({
  ...draft,
  stats: { ...draft.stats, [kind]: entries },
});

/** The most names suggested at once: a row or two on a phone. */
const MAX_SUGGESTIONS = 6;

/**
 * Names a team's players already have this season, in this result too, that contain what's typed (D29): so that one player
 * isn't entered under two names. A to Z, those starting with it first; none once it's one of them.
 */
export function suggestPlayers(division: ResultDivision, draft: ResultDraft, teamId: string, typed: string): string[] {
  const entries = [...division.results.flatMap((result) => [...result.oneEighties, ...result.checkouts, ...result.bestLegs]), ...Object.values(draft.stats).flat()];
  const names = new Map<string, string>();
  for (const entry of entries) {
    const key = entry.player.toLowerCase();
    if (entry.teamId === teamId && !names.has(key)) names.set(key, entry.player);
  }
  const key = typed.trim().toLowerCase();
  if (names.get(key) === typed.trim()) return [];
  const isStart = (name: string) => name.startsWith(key);
  return [...names]
    .filter(([name]) => name.includes(key))
    .sort(([a], [b]) => Number(isStart(b)) - Number(isStart(a)) || a.localeCompare(b, "en"))
    .slice(0, MAX_SUGGESTIONS)
    .map(([, name]) => name);
}
