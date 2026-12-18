import { describe, expect, it } from 'vitest';
import { boardKey, matchKey, toBoardStatus } from '../src/tournament-scoring-items';

describe('tournament scoring items', () => {
  it('keys boards by number, and matches so that they sort in order', () => {
    expect(boardKey(8)).toBe('BOARD#8');
    expect(matchKey(0)).toBe('MATCH#0000');
    expect(matchKey(510)).toBe('MATCH#0510');
  });

  it("reads a board's device and live match, never its secrets", () => {
    const live = { matchIndex: 3, attempt: 9, legs: { top: 1, bottom: 2 } };
    const item = { tournamentId: 't', itemKey: 'BOARD#3', tokenHash: 'secret', pairingCodeHash: 'secret', pairedAt: 'a', lastSeenAt: 'b', live };

    expect(toBoardStatus(item)).toEqual({ board: 3, paired: true, pairedAt: 'a', lastSeenAt: 'b', live });
  });

  it('reads a board that has nothing yet, or has had its match cleared', () => {
    const empty = { board: 1, paired: false, pairedAt: null, lastSeenAt: null, live: null };
    expect(toBoardStatus({ itemKey: 'BOARD#1' })).toEqual(empty);
    expect(toBoardStatus({ itemKey: 'BOARD#1', live: null })).toEqual(empty);
  });

  it('refuses a board whose live match is malformed', () => {
    expect(() => toBoardStatus({ itemKey: 'BOARD#1', live: { matchIndex: 3 } })).toThrow();
  });
});
