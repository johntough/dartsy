import { badRequest } from './http';
import { type Leg, type LegSide, type MatchState, type UserMatchState, legsPlayed } from './match-state';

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
/** The most one visit scores (three treble 20s). */
const MAX_VISIT = 3 * MAX_PER_DART;
/** Darts in a visit. */
const DARTS_PER_VISIT = 3;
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
  'dartsAtDouble',
  'doublesHit',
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

  const legsReason = legsImplausibility(match);
  if (legsReason !== undefined) {
    return legsReason;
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
  const doublesReason = doublesImplausibility(player);
  if (doublesReason !== undefined) {
    return doublesReason;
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

/**
 * The checkout % totals (spec: checkout-percentage, D11): each leg won is at most one double hit, each double hit was
 * a dart at a double, and a dart at a double is one of the darts thrown; a visit has 0 to 3. Only upper bounds: a
 * match stored before these totals existed carries 0s, and must still pass.
 */
function doublesImplausibility(player: UserMatchState): string | undefined {
  if (player.doublesHit > player.legsWon) {
    return `${player.doublesHit} doubles hit, but ${player.legsWon} legs won`;
  }
  if (player.doublesHit > player.dartsAtDouble) {
    return `${player.doublesHit} doubles hit with ${player.dartsAtDouble} darts at a double`;
  }
  if (player.dartsAtDouble > player.totalMatchDartsThrown) {
    return `${player.dartsAtDouble} darts at a double, but ${player.totalMatchDartsThrown} darts in all`;
  }
  const visit = player.scores.find((score) => score.dartsAtDouble < 0 || score.dartsAtDouble > DARTS_PER_VISIT);
  if (visit !== undefined) {
    return `a visit with ${visit.dartsAtDouble} darts at a double`;
  }
  return undefined;
}

const SIDES = [
  ['initiator', 'initiatorUserMatchState'],
  ['challenged', 'challengedUserMatchState'],
] as const;

/**
 * The finished legs the UI records for the match history (spec: game-history, D9). Each must be a leg that could have
 * been played. Once every leg played is recorded, they must also add up to the players' totals: a match in progress
 * when the legs were first recorded (or saved by an older UI) records fewer, and only each leg is checked.
 */
function legsImplausibility(match: MatchState): string | undefined {
  const played = legsPlayed(match);
  if (match.legs.length > played) {
    return `${match.legs.length} legs recorded, but ${played} played`;
  }
  for (const [index, leg] of match.legs.entries()) {
    const reason = legImplausibility(match.initialStartingScore, leg);
    if (reason !== undefined) {
      return `leg ${index + 1}: ${reason}`;
    }
  }
  // With no leg played there's nothing recorded to compare: matches from before the legs, and the tests' made-up
  // totals, are left to the rules above.
  if (match.legs.length === 0 || match.legs.length < played) {
    return undefined;
  }

  // The leg just won is in both legs and scores until the server clears scores: count it once.
  const legJustWon = SIDES.some(([, key]) => match[key].scores.at(-1)?.winningScore === true);
  for (const [side, key] of SIDES) {
    const player = match[key];
    const current = legJustWon ? [] : player.scores.map((score) => score.roundScore);
    const won = match.legs.filter((leg) => leg.winner === side).length;
    if (won !== player.legsWon) {
      return `${side} won ${won} of the legs recorded, but has ${player.legsWon} legs won`;
    }
    const scored = sum(match.legs.map((leg) => sum(leg[side])).concat(current));
    if (scored !== player.totalMatchScore) {
      return `${side} scored ${scored} in the legs recorded, but has a total of ${player.totalMatchScore}`;
    }
    const darts = sum(match.legs.map((leg) => legDarts(leg, side))) + current.length * DARTS_PER_VISIT;
    if (darts !== player.totalMatchDartsThrown) {
      return `${side} threw ${darts} darts in the legs recorded, but has ${player.totalMatchDartsThrown}`;
    }
    const doublesReason = legsDoublesImplausibility(match, side, legJustWon);
    if (doublesReason !== undefined) {
      return doublesReason;
    }
  }
  return undefined;
}

/**
 * With every leg recorded with its darts at a double, they add up to the player's checkout % totals: one double hit a
 * leg won, and the darts at a double of the legs and the leg in progress. A match in progress when the checkout % was
 * released has legs without them, and only each leg is checked.
 */
function legsDoublesImplausibility(match: MatchState, side: LegSide, legJustWon: boolean): string | undefined {
  const perLeg = match.legs.map((leg) => leg.dartsAtDouble);
  if (perLeg.some((dartsAtDouble) => dartsAtDouble === undefined)) {
    return undefined;
  }
  const player = match[side === 'initiator' ? 'initiatorUserMatchState' : 'challengedUserMatchState'];
  const won = match.legs.filter((leg) => leg.winner === side).length;
  if (player.doublesHit !== won) {
    return `${side} won ${won} of the legs recorded, but has ${player.doublesHit} doubles hit`;
  }
  const current = legJustWon ? [] : player.scores.map((score) => score.dartsAtDouble);
  const atDouble = sum(perLeg.map((dartsAtDouble) => dartsAtDouble![side]).concat(current));
  if (atDouble !== player.dartsAtDouble) {
    return `${side} threw ${atDouble} darts at a double in the legs recorded, but has ${player.dartsAtDouble}`;
  }
  return undefined;
}

/**
 * Why a finished leg couldn't have been played from `start`: the winner's visits add up to it and end in a checkout,
 * the loser's leave at least 2, and the players took turns from the starter.
 */
function legImplausibility(start: number, leg: Leg): string | undefined {
  if (leg.checkoutDarts < 1 || leg.checkoutDarts > DARTS_PER_VISIT) {
    return `a checkout with ${leg.checkoutDarts} darts`;
  }
  const visit = [...leg.initiator, ...leg.challenged].find((score) => score < 0 || score > MAX_VISIT);
  if (visit !== undefined) {
    return `a visit of ${visit}`;
  }
  const loser: LegSide = leg.winner === 'initiator' ? 'challenged' : 'initiator';
  const winnerVisits = leg[leg.winner];
  if (sum(winnerVisits) !== start) {
    return `the winner scored ${sum(winnerVisits)} of ${start}`;
  }
  // The last visit took the winner from what it scored to 0, so it's the checkout. Its sum being the start means there
  // is one, and that every visit before it left at least 2 (the checkout itself is at least 2).
  const checkout = winnerVisits.at(-1)!;
  if (checkout < 2 || checkout > MAX_CHECKOUT) {
    return `a checkout of ${checkout}`;
  }
  if (sum(leg[loser]) > start - 2) {
    return `the loser scored ${sum(leg[loser])} of ${start}`;
  }
  // Turns alternate from the starter, and the leg ends on the winner's visit.
  const expectedLoserVisits = winnerVisits.length - (leg.starter === leg.winner ? 1 : 0);
  if (leg[loser].length !== expectedLoserVisits) {
    return `${winnerVisits.length} visits by the winner and ${leg[loser].length} by the loser, ${leg.starter} first`;
  }
  // The winner's checkout was at least one dart at a double; nobody threw more darts at a double than darts.
  if (leg.dartsAtDouble !== undefined) {
    for (const side of [leg.winner, loser]) {
      const atDouble = leg.dartsAtDouble[side];
      const least = side === leg.winner ? 1 : 0;
      if (atDouble < least || atDouble > legDarts(leg, side)) {
        return `${side} threw ${atDouble} darts at a double in ${legDarts(leg, side)} darts`;
      }
    }
  }
  return undefined;
}

/** Darts `side` threw in a finished leg: three a visit, except the winner's checkout. */
function legDarts(leg: Leg, side: LegSide): number {
  const darts = leg[side].length * DARTS_PER_VISIT;
  return leg.winner === side ? darts - DARTS_PER_VISIT + leg.checkoutDarts : darts;
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/** Throws 400 if the match couldn't have been played. */
export function requirePlausible(matchId: string, match: MatchState): void {
  const reason = implausibility(match);
  if (reason !== undefined) {
    throw badRequest(`Update for match ${matchId} is not a playable match: ${reason}`);
  }
}

/**
 * A score update may not change which match it is, who is playing, or its starting score and length (the
 * plausibility rules above are only meaningful against the match as configured). Not its mode either, but
 * LOCAL is the only one the schema accepts: compare gameMode here if another comes back.
 */
export function checkSameMatch(matchId: string, stored: MatchState, update: MatchState): void {
  if (
    update.matchId !== matchId ||
    update.initialStartingScore !== stored.initialStartingScore ||
    update.totalLegs !== stored.totalLegs ||
    update.initiatorUserMatchState.subject !== stored.initiatorUserMatchState.subject ||
    update.challengedUserMatchState.subject !== stored.challengedUserMatchState.subject
  ) {
    throw badRequest(`Update for match ${matchId} does not match the stored match or players`);
  }
}

/**
 * If a leg has just been won, clears both players' scores of it. Otherwise restoring the match before the
 * next leg's first throw would bring back the finished leg, with nothing left to score.
 */
export function clearWonLeg(match: MatchState): void {
  const players = [match.initiatorUserMatchState, match.challengedUserMatchState];
  if (players.some((player) => player.scores.at(-1)?.winningScore === true)) {
    for (const player of players) player.scores = [];
  }
}
