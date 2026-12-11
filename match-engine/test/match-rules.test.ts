import { describe, expect, it } from 'vitest';
import { HttpError } from '../src/http';
import { implausibility, legsToWin, requirePlausible } from '../src/match-rules';
import { type MatchState, MatchStateSchema } from '../src/match-state';
import { fixtureJson } from './fakes';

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
      Object.assign(json.initiatorUserMatchState, { legsWon: 1, totalMatchScore: 501 + 499, firstNineDartsThrown: 18 });
      Object.assign(json.challengedUserMatchState, { legsWon: 0, highestCheckout: 0, bestLeg: 0 });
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

  it.each<[string, (json: Record<string, any>) => void, string]>([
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
  Object.assign(json.challengedUserMatchState, { legsWon: 0, highestCheckout, bestLeg, totalMatchScore: 699 });
}

/** Sets both players' legs won and keeps their totals plausible for that. */
function playersLegs(json: Record<string, any>, initiatorLegs: number, challengedLegs: number): void {
  for (const [player, legs] of [
    [json.initiatorUserMatchState, initiatorLegs],
    [json.challengedUserMatchState, challengedLegs],
  ]) {
    Object.assign(player, { legsWon: legs, totalMatchScore: legs * 501 + 300 });
  }
}

describe('requirePlausible', () => {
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
