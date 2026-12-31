import type { UserMatchState } from '@dartsy/shared/match-state';
import type { BoardMatch } from './board-match';
import { type BracketMatch, type Side, locate, roundCount, roundName, roundStart } from './tournament-bracket';

/*
 * The winner's whole tournament (spec: tournament-board-scoring, D33): their run, from the results, and their totals,
 * from the matches a board scored. Worked out when it's asked for, so a corrected match can't leave an old total. The
 * winner is followed through the bracket by side, never by name, so a renamed player keeps every match. Pure.
 */

export interface RunMatch {
  matchIndex: number;
  round: string;
  opponent: string;
  /** Null for a walkover. */
  legs: { won: number; lost: number } | null;
  hasStats: boolean;
  /** Only a group match can be: they won every other one. */
  isLost?: true;
  /** What they scored in it and with how many darts, for its average. Only for one with stats. */
  totals?: { score: number; darts: number };
}

/** Totals, not averages: the UI divides them, so a long match counts for more than a short one, as it should. */
export interface ChampionTotals {
  /** How many of the run's matches these are from. */
  matchesCounted: number;
  highestCheckout: number;
  /** The fewest darts in a leg won. 0 if they won none: only if they lost the only match counted. */
  bestLeg: number;
  oneHundredAndEightyCount: number;
  oneHundredAndFortyCount: number;
  oneHundredCount: number;
  totalMatchScore: number;
  totalMatchDartsThrown: number;
  firstNineScore: number;
  firstNineDartsThrown: number;
  dartsAtDouble: number;
  doublesHit: number;
}

/** GET /tournaments/{tournamentId}/champion. */
export interface ChampionView {
  name: string;
  legsWon: number;
  legsLost: number;
  /** First match first, without a bye. */
  run: RunMatch[];
  /** Null if no board scored any of them. */
  stats: ChampionTotals | null;
}

/** The winner's matches and the side they were on in each, first to last. `matches` is a complete bracket. */
export function championRun(matches: readonly BracketMatch[]): { match: BracketMatch; side: Side }[] {
  const size = matches.length + 1;
  const run: { match: BracketMatch; side: Side }[] = [];
  let index = matches.length - 1;
  for (;;) {
    const match = matches[index]!;
    if (match.state === 'bye') return run;
    const side = match.winner!;
    run.unshift({ match, side });
    const { round, position } = locate(index, size);
    if (round === 0) return run;
    index = roundStart(round - 1, size) + 2 * position + (side === 'top' ? 0 : 1);
  }
}

/** `scored`: the run's matches that have stats, in any order. `inGroup`: their group's, if there were any (D25). */
export function toChampionView(
  matches: readonly BracketMatch[],
  scored: readonly BoardMatch[],
  inGroup: readonly { match: BracketMatch; side: Side; round: string }[] = [],
): ChampionView {
  const size = matches.length + 1;
  const rounds = roundCount(size);
  const knockout = championRun(matches).map((one) => ({ ...one, round: roundName(locate(one.match.index, size).round, rounds) }));
  const sides = [...inGroup, ...knockout];
  /** The winner's own part of a match a board scored. */
  const playerIn = ({ index }: BracketMatch, side: Side) => {
    const board = scored.find(({ matchIndex }) => matchIndex === index);
    return side === 'top' ? board?.match.initiatorUserMatchState : board?.match.challengedUserMatchState;
  };
  const run = sides.map(({ match, side, round }): RunMatch => {
    const player = playerIn(match, side);
    // Never null: a match without one isn't in the run.
    const result = match.result!;
    return {
      matchIndex: match.index,
      round,
      opponent: match[other(side)]!,
      legs: 'walkover' in result ? null : { won: result[side], lost: result[other(side)] },
      hasStats: player !== undefined,
      ...(match.winner !== side && { isLost: true }),
      ...(player !== undefined && { totals: { score: player.totalMatchScore, darts: player.totalMatchDartsThrown } }),
    };
  });
  const played = sides.flatMap(({ match, side }) => playerIn(match, side) ?? []);
  const final = matches.at(-1)!;
  return {
    name: final[final.winner!]!,
    legsWon: sum(run.map(({ legs }) => legs?.won ?? 0)),
    legsLost: sum(run.map(({ legs }) => legs?.lost ?? 0)),
    run,
    stats: played.length === 0 ? null : totals(played),
  };
}

function totals(played: readonly UserMatchState[]): ChampionTotals {
  const total = (field: Exclude<keyof ChampionTotals, 'matchesCounted'>) => sum(played.map((player) => player[field]));
  // 0 for a group match lost without a leg.
  const legsWon = played.map((player) => player.bestLeg).filter((darts) => darts > 0);
  return {
    matchesCounted: played.length,
    highestCheckout: Math.max(...played.map((player) => player.highestCheckout)),
    bestLeg: legsWon.length === 0 ? 0 : Math.min(...legsWon),
    oneHundredAndEightyCount: total('oneHundredAndEightyCount'),
    oneHundredAndFortyCount: total('oneHundredAndFortyCount'),
    oneHundredCount: total('oneHundredCount'),
    totalMatchScore: total('totalMatchScore'),
    totalMatchDartsThrown: total('totalMatchDartsThrown'),
    firstNineScore: total('firstNineScore'),
    firstNineDartsThrown: total('firstNineDartsThrown'),
    dartsAtDouble: total('dartsAtDouble'),
    doublesHit: total('doublesHit'),
  };
}

const other = (side: Side): Side => (side === 'top' ? 'bottom' : 'top');
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
