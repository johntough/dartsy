import { describe, expect, it } from 'vitest';
import { checkSameMatch, requireInitiator } from '../src/match-access';
import { storedMatch } from './fakes';

/** The rules on their own; match-service.test.ts covers the order they're applied in and the unknown-match 404. */

function statusOf(action: () => void): number | undefined {
  try {
    action();
    return undefined;
  } catch (error) {
    return (error as { statusCode?: number }).statusCode;
  }
}

describe('requireInitiator', () => {
  const match = storedMatch();

  it('allows the initiator', () => {
    expect(statusOf(() => requireInitiator('m1', match, 'alice'))).toBeUndefined();
  });

  it('forbids anyone else, including the placeholder second player of a local match', () => {
    expect(statusOf(() => requireInitiator('m1', match, 'mallory'))).toBe(403);
    expect(statusOf(() => requireInitiator('m1', match, 'user2_subject'))).toBe(403);
  });

  it('forbids every caller when the stored initiator is null', () => {
    const noInitiator = storedMatch((json) => (json.initiatorUserMatchState.subject = null));
    expect(statusOf(() => requireInitiator('m1', noInitiator, ''))).toBe(403);
  });
});

describe('checkSameMatch', () => {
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
