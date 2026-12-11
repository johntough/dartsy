import { badRequest } from './http';
import { type MatchState, type UserMatchState, legsPlayed } from './match-state';

/*
 * Whether a score update describes a match that could have been played. The UI sends each player's totals, and a
 * completed match's totals become lifetime stats (match-completion-service), so without these rules anyone with a
 * valid token could claim any stats.
 *
 * Only rules that no real game can break: darts physics, and what the UI itself enforces (checkouts of at most 170,
 * at most 40 with one dart and 110 with two; a visit corrected to at most 180; a leg can't be left on 1). The UI's own
 * tests play simulated matches through these rules (ui/src/lib/match-requests.contract.test.ts), so a rule that
 * rejected a real game would fail there.
 */

/** The most one dart scores (treble 20). */
const MAX_PER_DART = 60;
/** The highest checkout (treble 20, treble 20, bull). */
export const MAX_CHECKOUT = 170;

/** Legs a player needs to win the match: best of totalLegs. */
export function legsToWin(match: Pick<MatchState, 'totalLegs'>): number {
  return Math.ceil(match.totalLegs / 2);
}

const COUNTS = [
  'highestCheckout',
  'bestLeg',
  'oneHundredAndEightyCount',
  'oneHundredAndFortyCount',
  'oneHundredCount',
  'legsWon',
  'totalMatchScore',
  'totalMatchDartsThrown',
  'firstNineScore',
  'firstNineDartsThrown',
] as const;

/** Darts in a leg's first three visits, which the first 9 average counts. */
const FIRST_NINE_DARTS = 9;

/** Why the match couldn't have been played, or undefined if it could. */
export function implausibility(match: MatchState): string | undefined {
  const start = match.initialStartingScore;
  if (match.totalLegs < 1 || start < 2) {
    return `totalLegs ${match.totalLegs} and initialStartingScore ${start} don't make a match`;
  }

  for (const [label, player] of [
    ['initiator', match.initiatorUserMatchState],
    ['challenged player', match.challengedUserMatchState],
  ] as const) {
    const reason = playerImplausibility(match, player);
    if (reason !== undefined) {
      return `${label}: ${reason}`;
    }
  }

  if (match.matchStatus === 'COMPLETED') {
    const winners = [match.initiatorUserMatchState, match.challengedUserMatchState].filter(
      // With two players, "exactly one has the legs to win" and "exactly one hasn't" are the same rule.
      // Stryker disable next-line EqualityOperator: so !== can't be told apart from ===.
      (player) => player.legsWon === legsToWin(match),
    );
    if (winners.length !== 1) {
      return `a completed match needs exactly one player with ${legsToWin(match)} legs`;
    }
  }
  return undefined;
}

function playerImplausibility(match: MatchState, player: UserMatchState): string | undefined {
  const start = match.initialStartingScore;
  const darts = player.totalMatchDartsThrown;

  const negative = COUNTS.find((field) => player[field] < 0);
  if (negative !== undefined) {
    return `${negative} is negative`;
  }
  if (player.legsWon > legsToWin(match)) {
    return `${player.legsWon} legs won, but ${legsToWin(match)} wins a best of ${match.totalLegs}`;
  }
  if (player.highestCheckout > MAX_CHECKOUT) {
    return `a checkout of ${player.highestCheckout} is over ${MAX_CHECKOUT}`;
  }
  if ((player.highestCheckout > 0 || player.bestLeg > 0) && player.legsWon === 0) {
    return 'a checkout or best leg without a leg won';
  }
  if (player.bestLeg > 0 && player.bestLeg < Math.ceil(start / MAX_PER_DART)) {
    return `a best leg of ${player.bestLeg} darts from ${start}`;
  }
  if (player.totalMatchScore > darts * MAX_PER_DART) {
    return `${player.totalMatchScore} scored with ${darts} darts`;
  }
  const firstNineReason = firstNineImplausibility(match, player);
  if (firstNineReason !== undefined) {
    return firstNineReason;
  }
  // A 140+ (and so a 180) takes three darts: two score at most 120. A 100+ takes at least two.
  const dartsNeeded =
    3 * (player.oneHundredAndEightyCount + player.oneHundredAndFortyCount) + 2 * player.oneHundredCount;
  if (dartsNeeded > darts) {
    return `the 100+, 140+ and 180 counts need ${dartsNeeded} darts, but ${darts} were thrown`;
  }
  // Each leg won scored exactly the starting score. Every other leg played, and the one in progress, scored at most 2
  // less (a leg can't be left on 1).
  const otherLegs = legsPlayed(match) - player.legsWon + 1;
  const most = player.legsWon * start + otherLegs * (start - 2);
  if (player.totalMatchScore < player.legsWon * start || player.totalMatchScore > most) {
    return `a total of ${player.totalMatchScore} with ${player.legsWon} of ${legsPlayed(match)} legs won from ${start}`;
  }
  return undefined;
}

/**
 * The first 9 totals are a part of the match totals, at most 9 darts from each leg played and the one in progress, and
 * at most 60 a dart. Only upper bounds: a match stored before these totals existed carries 0s, and must still pass.
 */
function firstNineImplausibility(match: MatchState, player: UserMatchState): string | undefined {
  const darts = player.firstNineDartsThrown;
  const score = player.firstNineScore;
  if (darts > player.totalMatchDartsThrown) {
    return `${darts} first 9 darts, but ${player.totalMatchDartsThrown} darts in all`;
  }
  const legs = legsPlayed(match) + 1;
  if (darts > legs * FIRST_NINE_DARTS) {
    return `${darts} first 9 darts in ${legs} legs`;
  }
  if (score > player.totalMatchScore) {
    return `${score} scored in the first 9, but ${player.totalMatchScore} in all`;
  }
  if (score > darts * MAX_PER_DART) {
    return `${score} scored with ${darts} first 9 darts`;
  }
  return undefined;
}

/** Throws 400 if the match couldn't have been played. */
export function requirePlausible(matchId: string, match: MatchState): void {
  const reason = implausibility(match);
  if (reason !== undefined) {
    throw badRequest(`Update for match ${matchId} is not a playable match: ${reason}`);
  }
}
