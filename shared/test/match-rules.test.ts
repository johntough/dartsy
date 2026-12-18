import { describe, expect, it } from 'vitest';
import { HttpError } from '../src/http';
import { checkSameMatch, clearWonLeg, implausibility, legsToWin, requirePlausible } from '../src/match-rules';
import { type MatchState, MatchStateSchema } from '../src/match-state';
import { fixtureJson } from '../testing/fixtures';

/*
 * Each rule on its own. That real games pass every rule is checked from the UI's side, which plays simulated matches
 * with its own game logic and bots through implausibility() (ui/src/lib/match-requests.contract.test.ts).
 */

/** A best of 3 from 501 that Alice won 2-1: every total is one a real match could have. */
function completed(change: (json: Record<string, any>) => void = () => {}): MatchState {
  const json = fixtureJson('stored-match.json');
  json.matchStatus = 'COMPLETED';
  Object.assign(json.initiatorUserMatchState, {
    legsWon: 2,
    highestCheckout: 120,
    bestLeg: 15,
    oneHundredAndEightyCount: 1,
    oneHundredAndFortyCount: 2,
    oneHundredCount: 3,
    totalMatchScore: 1350, // 2 × 501, and 348 in the leg Alice lost
    totalMatchDartsThrown: 48,
    firstNineScore: 800,
    firstNineDartsThrown: 27, // three legs, nine darts each
    dartsAtDouble: 8,
    doublesHit: 2,
  });
  Object.assign(json.challengedUserMatchState, {
    legsWon: 1,
    highestCheckout: 40,
    bestLeg: 18,
    oneHundredCount: 2,
    totalMatchScore: 1200, // 501, and 699 across the two legs Bob lost
    totalMatchDartsThrown: 51,
    firstNineScore: 600,
    firstNineDartsThrown: 27,
    dartsAtDouble: 5,
    doublesHit: 1,
  });
  change(json);
  return MatchStateSchema.parse(json);
}

const alice = (change: (player: Record<string, any>) => void) => (json: Record<string, any>) =>
  change(json.initiatorUserMatchState);

describe('implausibility', () => {
  it('accepts a real completed match, and one in progress', () => {
    expect(implausibility(completed())).toBeUndefined();
    expect(implausibility(MatchStateSchema.parse(fixtureJson('ui-update.json')))).toBeUndefined();
  });

  it('accepts a new match from the lowest start a leg can be won from (2, double 1)', () => {
    const fromTwo = MatchStateSchema.parse({ ...fixtureJson('stored-match.json'), initialStartingScore: 2 });
    expect(implausibility(fromTwo)).toBeUndefined();
  });

  it('accepts a best of 1, and a total at the most the legs played allow', () => {
    const bestOfOne = completed((json) => {
      json.totalLegs = 1;
      // One leg played and one in case it's in progress: 18 first 9 darts at most.
      Object.assign(json.initiatorUserMatchState, { legsWon: 1, doublesHit: 1, totalMatchScore: 501 + 499, firstNineDartsThrown: 18 });
      Object.assign(json.challengedUserMatchState, { legsWon: 0, doublesHit: 0, highestCheckout: 0, bestLeg: 0 });
      Object.assign(json.challengedUserMatchState, { totalMatchScore: 499, firstNineScore: 400, firstNineDartsThrown: 18 });
    });
    expect(implausibility(bestOfOne)).toBeUndefined();
    // 2 × 501, then 499 in each of the other two legs (the one lost, and the one in progress).
    expect(implausibility(completed(alice((p) => (p.totalMatchScore = 2000))))).toBeUndefined();
  });

  it('accepts the limits themselves: a 170 checkout and a nine-dart leg', () => {
    const limits = completed(alice((p) => Object.assign(p, { highestCheckout: 170, bestLeg: 9 })));
    expect(implausibility(limits)).toBeUndefined();
  });

  it('accepts the first 9 limits: all its darts, 9 a leg, all the score, and 60 a dart', () => {
    const allDarts = alice((p) => Object.assign(p, { totalMatchDartsThrown: 30, firstNineDartsThrown: 30 }));
    // 3 legs played and one more in case it's in progress.
    const nineALeg = alice((p) => (p.firstNineDartsThrown = 36));
    const allTheScore = alice((p) => (p.firstNineScore = 1350));
    const sixtyADart = alice((p) => Object.assign(p, { firstNineDartsThrown: 9, firstNineScore: 540 }));
    for (const change of [allDarts, nineALeg, allTheScore, sixtyADart]) {
      expect(implausibility(completed(change))).toBeUndefined();
    }
  });

  it('accepts a match from before the first 9 totals, which has none', () => {
    const before = completed(alice((p) => {
      delete p.firstNineScore;
      delete p.firstNineDartsThrown;
    }));
    expect(implausibility(before)).toBeUndefined();
  });

  it('accepts the checkout % limits: a double hit with every dart at a double, and every dart at a double', () => {
    const everyDartHit = alice((p) => Object.assign(p, { dartsAtDouble: 2, doublesHit: 2 }));
    const everyDart = alice((p) => (p.dartsAtDouble = 48));
    const visitLimits = alice((p) => (p.scores = [{ roundScore: 0, dartsAtDouble: 3 }, { roundScore: 20, dartsAtDouble: 0 }]));
    for (const change of [everyDartHit, everyDart, visitLimits]) {
      expect(implausibility(completed(change))).toBeUndefined();
    }
  });

  it('accepts a match from before the checkout %, which has no totals and legs won without doubles hit', () => {
    const before = completed(alice((p) => {
      delete p.dartsAtDouble;
      delete p.doublesHit;
    }));
    expect(implausibility(before)).toBeUndefined();
  });

  it.each<[string, (json: Record<string, any>) => void, string]>([
    ['negative darts at a double', alice((p) => (p.dartsAtDouble = -1)), 'dartsAtDouble is negative'],
    ['negative doubles hit', alice((p) => (p.doublesHit = -1)), 'doublesHit is negative'],
    ['more doubles hit than legs won', alice((p) => Object.assign(p, { doublesHit: 3, dartsAtDouble: 10 })), '3 doubles hit, but 2 legs won'],
    ['more doubles hit than darts at a double', alice((p) => (p.dartsAtDouble = 1)), '2 doubles hit with 1 darts at a double'],
    ['more darts at a double than darts', alice((p) => (p.dartsAtDouble = 49)), '49 darts at a double, but 48 darts in all'],
    ['a visit with 4 darts at a double', alice((p) => (p.scores = [{ roundScore: 0, dartsAtDouble: 4 }])), 'a visit with 4 darts at a double'],
    ['a visit with -1 darts at a double', alice((p) => (p.scores = [{ roundScore: 0, dartsAtDouble: -1 }])), 'a visit with -1 darts at a double'],
    ['a negative first 9 score', alice((p) => (p.firstNineScore = -1)), 'firstNineScore is negative'],
    ['negative first 9 darts', alice((p) => (p.firstNineDartsThrown = -1)), 'firstNineDartsThrown is negative'],
    [
      'more first 9 darts than darts',
      alice((p) => Object.assign(p, { totalMatchDartsThrown: 30, firstNineDartsThrown: 31 })),
      '31 first 9 darts, but 30 darts in all',
    ],
    ['more than 9 first 9 darts a leg', alice((p) => (p.firstNineDartsThrown = 37)), '37 first 9 darts in 4 legs'],
    ['a first 9 score over the total', alice((p) => (p.firstNineScore = 1351)), '1351 scored in the first 9, but 1350'],
    [
      'a first 9 score over 60 a dart',
      alice((p) => Object.assign(p, { firstNineDartsThrown: 9, firstNineScore: 541 })),
      '541 scored with 9 first 9 darts',
    ],
    ['a negative count', alice((p) => (p.oneHundredAndEightyCount = -1)), 'oneHundredAndEightyCount is negative'],
    ['a negative total', alice((p) => (p.totalMatchScore = -501)), 'totalMatchScore is negative'],
    ['more legs than win the match', alice((p) => (p.legsWon = 3)), '3 legs won, but 2 wins a best of 3'],
    ['a checkout over 170', alice((p) => (p.highestCheckout = 171)), 'over 170'],
    ['a checkout and best leg without a leg won', (json) => playerWithNoLegs(json, 40, 18), 'without a leg won'],
    ['a checkout without a leg won', (json) => playerWithNoLegs(json, 40, 0), 'without a leg won'],
    ['a best leg without a leg won', (json) => playerWithNoLegs(json, 0, 18), 'without a leg won'],
    ['an eight-dart leg from 501', alice((p) => (p.bestLeg = 8)), 'a best leg of 8 darts from 501'],
    ['more than 60 a dart', alice((p) => (p.totalMatchDartsThrown = 22)), '1350 scored with 22 darts'],
    ['more 180s than darts allow', alice((p) => (p.oneHundredAndEightyCount = 13)), 'need 51 darts'],
    ['less than the starting score per leg won', alice((p) => (p.totalMatchScore = 1001)), 'a total of 1001'],
    // 2 × 501, then at most 499 in each of the other legs (the one lost, and one more in case it's in progress).
    ['more than the other legs could score', alice((p) => (p.totalMatchScore = 2001)), 'a total of 2001'],
    ['a completed match with no winner', (json) => playersLegs(json, 1, 1), 'exactly one player'],
    ['no legs to play', (json) => (json.totalLegs = 0), "don't make a match"],
    ['a starting score of 1', (json) => (json.initialStartingScore = 1), "don't make a match"],
  ])('rejects %s', (_, change, reason) => {
    expect(implausibility(completed(change))).toContain(reason);
  });

  it('names the player', () => {
    expect(implausibility(completed((json) => (json.challengedUserMatchState.oneHundredCount = -1)))).toMatch(
      /^challenged player: /,
    );
  });

  it('needs the legs for a best of any length', () => {
    expect([1, 3, 5, 31].map((totalLegs) => legsToWin({ totalLegs }))).toEqual([1, 2, 3, 16]);
  });
});

/** Bob, with no legs won (and a total that fits), and the given highest checkout and best leg. */
function playerWithNoLegs(json: Record<string, any>, highestCheckout: number, bestLeg: number): void {
  Object.assign(json.challengedUserMatchState, { legsWon: 0, doublesHit: 0, highestCheckout, bestLeg, totalMatchScore: 699 });
}

/** Sets both players' legs won and keeps their totals plausible for that. */
function playersLegs(json: Record<string, any>, initiatorLegs: number, challengedLegs: number): void {
  for (const [player, legs] of [
    [json.initiatorUserMatchState, initiatorLegs],
    [json.challengedUserMatchState, challengedLegs],
  ]) {
    Object.assign(player, { legsWon: legs, doublesHit: legs, totalMatchScore: legs * 501 + 300 });
  }
}

/*
 * A best of 3 from 501 that Alice won 2-1, with every leg recorded (spec: game-history, D9). Alice threw first in legs
 * 1 and 3, Bob in leg 2. The totals are exactly what the legs add up to.
 */
const LEG_1 = { starter: 'initiator', winner: 'initiator', checkoutDarts: 2, initiator: [100, 140, 60, 81, 120], challenged: [60, 45, 100, 85], dartsAtDouble: { initiator: 3, challenged: 1 } };
const LEG_2 = { starter: 'challenged', winner: 'challenged', checkoutDarts: 3, initiator: [60, 60, 60, 60], challenged: [100, 100, 100, 121, 80], dartsAtDouble: { initiator: 0, challenged: 4 } };
const LEG_3 = { starter: 'initiator', winner: 'initiator', checkoutDarts: 1, initiator: [180, 140, 100, 41, 40], challenged: [45, 45, 45, 45], dartsAtDouble: { initiator: 1, challenged: 0 } };

const visits = (scores: number[], subject: string, won = false) =>
  scores.map((roundScore, i) => ({ userSubject: subject, roundIndex: i + 1, roundScore, winningScore: won && i === scores.length - 1 }));

/**
 * The match as the UI saves it when Alice wins leg 3: the leg is in legs, and still in both players' scores (the server
 * clears them after checking).
 */
function withLegs(change: (json: Record<string, any>) => void = () => {}): MatchState {
  const json = fixtureJson('stored-match.json');
  json.matchStatus = 'COMPLETED';
  json.legs = structuredClone([LEG_1, LEG_2, LEG_3]);
  Object.assign(json.initiatorUserMatchState, {
    legsWon: 2,
    highestCheckout: 120,
    bestLeg: 13,
    oneHundredAndEightyCount: 1,
    oneHundredAndFortyCount: 2,
    oneHundredCount: 3,
    totalMatchScore: 501 + 240 + 501,
    totalMatchDartsThrown: 14 + 12 + 13,
    dartsAtDouble: 3 + 0 + 1,
    doublesHit: 2,
    scores: visits(LEG_3.initiator, 'user1_subject', true),
  });
  Object.assign(json.challengedUserMatchState, {
    legsWon: 1,
    highestCheckout: 80,
    bestLeg: 15,
    oneHundredCount: 5,
    totalMatchScore: 290 + 501 + 180,
    totalMatchDartsThrown: 12 + 15 + 12,
    dartsAtDouble: 1 + 4 + 0,
    doublesHit: 1,
    scores: visits(LEG_3.challenged, 'user2_subject'),
  });
  change(json);
  return MatchStateSchema.parse(json);
}

/** The same match after two legs (1-1), with Alice's first visit of leg 3 thrown: the scores are the leg in progress. */
function inProgressWithLegs(change: (json: Record<string, any>) => void = () => {}): MatchState {
  return withLegs((json) => {
    json.matchStatus = 'IN_PROGRESS';
    json.legs = json.legs.slice(0, 2);
    Object.assign(json.initiatorUserMatchState, {
      legsWon: 1,
      totalMatchScore: 501 + 240 + 180,
      totalMatchDartsThrown: 14 + 12 + 3,
      dartsAtDouble: 3 + 0,
      doublesHit: 1,
      scores: visits([180], 'user1_subject'),
    });
    Object.assign(json.challengedUserMatchState, {
      totalMatchScore: 290 + 501,
      totalMatchDartsThrown: 12 + 15,
      scores: [],
    });
    change(json);
  });
}

/** Changes leg `n` (from 1) of the match's JSON. */
const leg = (n: number, change: (leg: Record<string, any>) => void) => (json: Record<string, any>) =>
  change(json.legs[n - 1]);

describe('implausibility: the legs recorded', () => {
  it('accepts a real match with every leg recorded, completed or in progress', () => {
    expect(implausibility(withLegs())).toBeUndefined();
    expect(implausibility(inProgressWithLegs())).toBeUndefined();
  });

  it('counts the leg just won once, whichever player won it', () => {
    // Bob won leg 2: the match as saved at that moment, his checkout still in the scores.
    const bobJustWon = inProgressWithLegs((json) => {
      Object.assign(json.initiatorUserMatchState, {
        totalMatchScore: 501 + 240,
        totalMatchDartsThrown: 14 + 12,
        scores: visits(LEG_2.initiator, 'user1_subject'),
      });
      json.challengedUserMatchState.scores = visits(LEG_2.challenged, 'user2_subject', true);
    });
    expect(implausibility(bobJustWon)).toBeUndefined();
  });

  it('accepts a match with fewer legs recorded than played, without adding them up (in progress when they began)', () => {
    const olderLegsMissing = withLegs((json) => {
      json.legs = json.legs.slice(1);
      json.initiatorUserMatchState.totalMatchScore += 1;
    });
    expect(implausibility(olderLegsMissing)).toBeUndefined();
  });

  it('accepts no legs recorded, from a UI before the match history', () => {
    expect(implausibility(withLegs((json) => delete json.legs))).toBeUndefined();
  });

  it('accepts the limits: checkouts of 2 and 170, with 1 and 3 darts, the loser left on 2, and visits of 0 and 180', () => {
    const twoWithOneDart = withLegs((json) => {
      json.legs[0] = { starter: 'challenged', winner: 'initiator', checkoutDarts: 1, initiator: [180, 151, 168, 2], challenged: [180, 180, 139, 0] };
      json.initiatorUserMatchState.totalMatchDartsThrown = 10 + 12 + 13;
      json.challengedUserMatchState.totalMatchScore = 499 + 501 + 180;
    });
    const oneSeventyWithThreeDarts = withLegs((json) => {
      json.legs[0] = { starter: 'initiator', winner: 'initiator', checkoutDarts: 3, initiator: [100, 140, 91, 170], challenged: [60, 45, 100] };
      json.initiatorUserMatchState.totalMatchDartsThrown = 12 + 12 + 13;
      Object.assign(json.challengedUserMatchState, { totalMatchScore: 205 + 501 + 180, totalMatchDartsThrown: 9 + 15 + 12 });
    });
    expect(implausibility(twoWithOneDart)).toBeUndefined();
    expect(implausibility(oneSeventyWithThreeDarts)).toBeUndefined();
  });

  it.each<[string, (json: Record<string, any>) => void, string]>([
    ['more legs than played', (json) => json.legs.push(LEG_3), '4 legs recorded, but 3 played'],
    ['a checkout with no darts', leg(1, (l) => (l.checkoutDarts = 0)), 'leg 1: a checkout with 0 darts'],
    ['a checkout with four darts', leg(1, (l) => (l.checkoutDarts = 4)), 'leg 1: a checkout with 4 darts'],
    ['a negative visit', leg(2, (l) => (l.initiator[0] = -1)), 'leg 2: a visit of -1'],
    ['a visit over 180', leg(2, (l) => (l.challenged[0] = 181)), 'leg 2: a visit of 181'],
    ['a winner short of the start', leg(1, (l) => (l.initiator[0] = 99)), 'the winner scored 500 of 501'],
    ['a winner past the start', leg(1, (l) => (l.initiator[0] = 101)), 'the winner scored 502 of 501'],
    ['a winner with no visits', leg(1, (l) => Object.assign(l, { initiator: [], challenged: [] })), 'the winner scored 0 of 501'],
    ['a checkout of 1', leg(1, (l) => (l.initiator = [180, 180, 140, 1])), 'a checkout of 1'],
    ['a checkout over 170', leg(1, (l) => (l.initiator = [180, 150, 171])), 'a checkout of 171'],
    ['a loser left on 1', leg(1, (l) => (l.challenged = [180, 180, 140, 0])), 'the loser scored 500 of 501'],
    ['a loser who checked out too', leg(1, (l) => (l.challenged = [180, 180, 141, 0])), 'the loser scored 501 of 501'],
    ['a loser who threw last (winner started)', leg(1, (l) => l.challenged.push(0)), '5 visits by the winner and 5 by the loser'],
    ['a loser a visit short (winner started)', leg(1, (l) => l.challenged.pop()), '5 visits by the winner and 3 by the loser'],
    ['a loser a visit short (loser started)', leg(2, (l) => l.initiator.pop()), '5 visits by the winner and 3 by the loser'],
    ['a winner who threw twice in a row', leg(2, (l) => (l.starter = 'initiator')), '5 visits by the winner and 4 by the loser, initiator first'],
    [
      'legs won that the legs recorded disagree with',
      leg(3, (l) => Object.assign(l, { winner: 'challenged', starter: 'challenged', initiator: LEG_3.challenged, challenged: LEG_3.initiator, dartsAtDouble: { initiator: 0, challenged: 1 } })),
      'initiator won 1 of the legs recorded, but has 2 legs won',
    ],
    ['a total the legs disagree with', alice((p) => (p.totalMatchScore += 1)), 'initiator scored 1242 in the legs recorded, but has a total of 1243'],
    ['darts the legs disagree with', alice((p) => (p.totalMatchDartsThrown += 1)), 'initiator threw 39 darts in the legs recorded, but has 40'],
    ["the opponent's total", (json) => (json.challengedUserMatchState.totalMatchScore -= 1), 'challenged scored 971'],
    ["the opponent's darts", (json) => (json.challengedUserMatchState.totalMatchDartsThrown += 3), 'challenged threw 39 darts'],
    ['a winner with no dart at a double', leg(1, (l) => (l.dartsAtDouble.initiator = 0)), 'leg 1: initiator threw 0 darts at a double in 14 darts'],
    ['a loser with a negative count', leg(2, (l) => (l.dartsAtDouble.initiator = -1)), 'leg 2: initiator threw -1 darts at a double in 12 darts'],
    ['a winner with more darts at a double than darts', leg(1, (l) => (l.dartsAtDouble.initiator = 15)), 'leg 1: initiator threw 15 darts at a double in 14 darts'],
    ['a loser with more darts at a double than darts', leg(2, (l) => (l.dartsAtDouble.initiator = 13)), 'leg 2: initiator threw 13 darts at a double in 12 darts'],
    ['doubles hit the legs disagree with', alice((p) => (p.doublesHit = 1)), 'initiator won 2 of the legs recorded, but has 1 doubles hit'],
    ['darts at a double the legs disagree with', alice((p) => (p.dartsAtDouble += 1)), 'initiator threw 4 darts at a double in the legs recorded, but has 5'],
    ["the opponent's darts at a double", (json) => (json.challengedUserMatchState.dartsAtDouble -= 1), 'challenged threw 5 darts at a double'],
  ])('rejects %s', (_, change, reason) => {
    expect(implausibility(withLegs(change))).toContain(reason);
  });

  it('adds the leg in progress to the legs recorded', () => {
    expect(implausibility(inProgressWithLegs(alice((p) => (p.totalMatchScore -= 180))))).toContain('initiator scored 921');
    expect(implausibility(inProgressWithLegs(alice((p) => (p.totalMatchDartsThrown -= 3))))).toContain('initiator threw 29');
    const atADouble = alice((p) => (p.scores[0].dartsAtDouble = 2));
    expect(implausibility(inProgressWithLegs(atADouble))).toContain('initiator threw 5 darts at a double in the legs recorded, but has 3');
    expect(implausibility(inProgressWithLegs((json) => {
      atADouble(json);
      json.initiatorUserMatchState.dartsAtDouble = 5;
    }))).toBeUndefined();
  });

  it('accepts every dart of a leg at a double, for the winner and the loser', () => {
    const everyDart = withLegs((json) => {
      json.legs[0].dartsAtDouble = { initiator: 14, challenged: 12 };
      json.initiatorUserMatchState.dartsAtDouble = 14 + 0 + 1;
      json.challengedUserMatchState.dartsAtDouble = 12 + 4 + 0;
    });
    expect(implausibility(everyDart)).toBeUndefined();
  });

  it("doesn't compare totals with the legs before any leg is played", () => {
    const noLegYet = fixtureJson('stored-match.json');
    Object.assign(noLegYet.initiatorUserMatchState, { totalMatchScore: 60, totalMatchDartsThrown: 3, scores: [] });
    expect(implausibility(MatchStateSchema.parse(noLegYet))).toBeUndefined();
  });

  it("doesn't add up darts at a double when a leg was recorded without them (in progress when the checkout % began)", () => {
    const olderLegWithout = withLegs((json) => {
      delete json.legs[0].dartsAtDouble;
      Object.assign(json.initiatorUserMatchState, { dartsAtDouble: 2, doublesHit: 1 });
    });
    expect(implausibility(olderLegWithout)).toBeUndefined();
  });
});

describe('requirePlausible', () => {
  it('lets a playable match through', () => {
    expect(() => requirePlausible('m1', completed())).not.toThrow();
  });

  it('is a 400 naming the reason', () => {
    const error = (() => {
      try {
        requirePlausible('m1', completed(alice((p) => (p.highestCheckout = 180))));
      } catch (e) {
        return e;
      }
    })();

    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ statusCode: 400, message: expect.stringContaining('a checkout of 180 is over 170') });
  });
});

describe('checkSameMatch', () => {
  const storedMatch = (change: (json: Record<string, any>) => void = () => {}) => {
    const json = fixtureJson('stored-match.json');
    change(json);
    return MatchStateSchema.parse(json);
  };
  const statusOf = (action: () => void): number | undefined => {
    try {
      action();
      return undefined;
    } catch (error) {
      return (error as HttpError).statusCode;
    }
  };
  const stored = storedMatch();

  it('accepts an update for the same match and players', () => {
    expect(statusOf(() => checkSameMatch('m1', stored, storedMatch()))).toBeUndefined();
  });

  it.each([
    ['a matchId other than the path', (json: Record<string, any>) => (json.matchId = 'other-match')],
    ['a null matchId', (json: Record<string, any>) => (json.matchId = null)],
    ['another initiator', (json: Record<string, any>) => (json.initiatorUserMatchState.subject = 'mallory')],
    ['another second player', (json: Record<string, any>) => (json.challengedUserMatchState.subject = 'mallory')],
    ['a null second player', (json: Record<string, any>) => (json.challengedUserMatchState.subject = null)],
    ['another starting score', (json: Record<string, any>) => (json.initialStartingScore = 301)],
    ['another number of legs', (json: Record<string, any>) => (json.totalLegs = 5)],
  ])('rejects %s with 400', (_, change) => {
    expect(statusOf(() => checkSameMatch('m1', stored, storedMatch(change)))).toBe(400);
  });
});

describe('clearWonLeg', () => {
  const visit = (winningScore: boolean) => ({ userSubject: 'p', roundIndex: 0, roundScore: 40, winningScore, dartsAtDouble: 1 });
  const match = (initiator: boolean[], challenged: boolean[]) => {
    const state = MatchStateSchema.parse(fixtureJson('stored-match.json'));
    state.initiatorUserMatchState.scores = initiator.map(visit);
    state.challengedUserMatchState.scores = challenged.map(visit);
    return state;
  };
  const visits = (state: MatchState) => [state.initiatorUserMatchState.scores.length, state.challengedUserMatchState.scores.length];

  it("clears both players' scores once either has won the leg", () => {
    for (const won of [match([false, false, true], [false]), match([false], [false, false, true])]) {
      clearWonLeg(won);
      expect(visits(won)).toEqual([0, 0]);
    }
  });

  it('leaves a leg in progress, and one just starting', () => {
    const playing = match([false], [false, false]);
    clearWonLeg(playing);
    expect(visits(playing)).toEqual([1, 2]);
    const starting = match([], []);
    clearWonLeg(starting);
    expect(visits(starting)).toEqual([0, 0]);
  });
});
