import { describe, expect, it } from 'vitest';
import { requireInitiator } from '../src/match-access';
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
