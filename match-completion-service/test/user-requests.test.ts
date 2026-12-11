import { describe, expect, it } from 'vitest';
import type { LifetimeStats } from '../src/match-completion';
import { getUserInput, saveStatsInput, toStoredUser } from '../src/user-requests';

/*
 * The DynamoDB requests, exactly: what's read, what's written, and the optimistic-locking condition. The integration
 * tests (user-repository.integration.test.ts) check DynamoDB applies them as intended.
 */

const STATS: LifetimeStats = {
  gamesPlayed: 10,
  gamesWon: 6,
  highestCheckout: 121,
  bestLeg: 14,
  oneHundredPlusScores: 30,
  oneHundredFortyPlusScores: 12,
  oneHundredEightyScores: 3,
  numberOfDartsThrown: 600,
  totalScore: 15000,
  firstNineScore: 4200,
  firstNineDartsThrown: 270,
  dartsAtDouble: 40,
  doublesHit: 15,
};

describe('getUserInput', () => {
  it('reads the user strongly consistently, and only the attributes the IAM policy allows', () => {
    expect(getUserInput('users', 'sub-1')).toStrictEqual({
      TableName: 'users',
      Key: { idpSubject: 'sub-1' },
      ConsistentRead: true,
      ProjectionExpression: 'idpSubject, lifetimeStats, version, lastAppliedMatchId',
    });
  });
});

describe('toStoredUser', () => {
  it('is undefined when there is no user', () => {
    expect(toStoredUser(undefined)).toBeUndefined();
  });

  it('reads a user with stats, version and the last applied match', () => {
    expect(
      toStoredUser({ idpSubject: 'sub-1', lifetimeStats: { ...STATS }, version: 4, lastAppliedMatchId: 'm-9' }),
    ).toStrictEqual({ idpSubject: 'sub-1', lifetimeStats: STATS, version: 4, lastAppliedMatchId: 'm-9' });
  });

  it('reads a user match-engine has just registered: no stats, version or match yet', () => {
    expect(toStoredUser({ idpSubject: 'sub-1' })).toStrictEqual({
      idpSubject: 'sub-1',
      lifetimeStats: undefined,
      version: undefined,
      lastAppliedMatchId: undefined,
    });
  });

  it('reads a missing or null stat as 0, takes numbers as numbers, and drops fields it does not know', () => {
    const user = toStoredUser({
      idpSubject: 'sub-1',
      lifetimeStats: { gamesPlayed: '3', gamesWon: null, totalScore: 900, unknownStat: 7 },
      version: '2',
    });

    expect(user?.lifetimeStats).toStrictEqual({
      gamesPlayed: 3,
      gamesWon: 0,
      highestCheckout: 0,
      bestLeg: 0,
      oneHundredPlusScores: 0,
      oneHundredFortyPlusScores: 0,
      oneHundredEightyScores: 0,
      numberOfDartsThrown: 0,
      totalScore: 900,
      firstNineScore: 0,
      firstNineDartsThrown: 0,
      dartsAtDouble: 0,
      doublesHit: 0,
    });
    expect(user?.version).toBe(2);
  });

  it('ignores a last applied match that is not a string', () => {
    expect(toStoredUser({ idpSubject: 'sub-1', lastAppliedMatchId: 42 })?.lastAppliedMatchId).toBeUndefined();
  });
});

describe('saveStatsInput', () => {
  it('writes the stats only if the version is still the one read, bumps it, and records the match', () => {
    expect(saveStatsInput('users', 'sub-1', STATS, 4, 'm-9')).toStrictEqual({
      TableName: 'users',
      Key: { idpSubject: 'sub-1' },
      UpdateExpression: 'SET #lifetimeStats = :stats, #version = :next, #lastAppliedMatchId = :matchId',
      ConditionExpression: 'attribute_exists(#idpSubject) AND #version = :expected',
      ExpressionAttributeNames: {
        '#idpSubject': 'idpSubject',
        '#lifetimeStats': 'lifetimeStats',
        '#version': 'version',
        '#lastAppliedMatchId': 'lastAppliedMatchId',
      },
      ExpressionAttributeValues: { ':stats': STATS, ':next': 5, ':expected': 4, ':matchId': 'm-9' },
    });
  });

  it('writes version 1 only if there is still no version, and leaves the last match alone without a matchId', () => {
    expect(saveStatsInput('users', 'sub-1', STATS, undefined, undefined)).toStrictEqual({
      TableName: 'users',
      Key: { idpSubject: 'sub-1' },
      UpdateExpression: 'SET #lifetimeStats = :stats, #version = :next',
      ConditionExpression: 'attribute_exists(#idpSubject) AND attribute_not_exists(#version)',
      ExpressionAttributeNames: { '#idpSubject': 'idpSubject', '#lifetimeStats': 'lifetimeStats', '#version': 'version' },
      ExpressionAttributeValues: { ':stats': STATS, ':next': 1 },
    });
  });

  it('writes exactly the stats, nothing else the object carries', () => {
    const input = saveStatsInput('users', 'sub-1', { ...STATS, name: 'Mallory' } as LifetimeStats, 1, 'm-1');

    expect(input.ExpressionAttributeValues?.[':stats']).toStrictEqual(STATS);
  });
});
