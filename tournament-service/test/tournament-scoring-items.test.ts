import { describe, expect, it } from 'vitest';
import { startMatch } from '../src/board-match';
import { administrationKey, boardKey, matchKey, registrationKey, toBoardMatch, toBoardStatus, toPairedBoard } from '../src/tournament-scoring-items';

describe('tournament scoring items', () => {
  it('keys boards by number, and matches so that they sort in order', () => {
    expect(boardKey(8)).toBe('BOARD#8');
    expect(matchKey(0)).toBe('MATCH#0000');
    expect(matchKey(510)).toBe('MATCH#0510');
  });

  it('keys who helps to run what by account, apart from every tournament', () => {
    expect(administrationKey('ben', 't1')).toEqual({ tournamentId: 'ADMIN#ben', itemKey: 't1' });
  });

  it('keys who registered for what in the same way', () => {
    expect(registrationKey('ben', 't1')).toEqual({ tournamentId: 'REGISTRANT#ben', itemKey: 't1' });
  });

  it("reads a board's device and live match, never its secrets", () => {
    const live = { matchIndex: 3, attempt: 9, legs: { top: 1, bottom: 2 } };
    const item = { tournamentId: 't', itemKey: 'BOARD#3', tokenHash: 'secret', pairingCodeHash: 'secret', pairedAt: 'a', lastSeenAt: 'b', live };

    expect(toBoardStatus(item)).toEqual({ board: 3, paired: true, pairedAt: 'a', lastSeenAt: 'b', live });
  });

  it('reads the leg under way with the live match, when there is one (tournament-live-viewing, D5)', () => {
    const currentLeg = { starter: 'bottom', visits: { top: [{ score: 45, dartsAtDouble: 0 }], bottom: [{ score: 0, dartsAtDouble: 2 }] }, seq: 4 };
    const live = { matchIndex: 3, attempt: 9, legs: { top: 1, bottom: 2 }, currentLeg };

    expect(toBoardStatus({ itemKey: 'BOARD#3', live }).live).toEqual(live);
    for (const malformed of [{ ...currentLeg, starter: 'left' }, { ...currentLeg, seq: undefined }, { ...currentLeg, visits: { top: [] } }]) {
      expect(() => toBoardStatus({ itemKey: 'BOARD#3', live: { ...live, currentLeg: malformed } })).toThrow();
    }
    const visit = (change: object) => ({ ...currentLeg, visits: { top: [{ score: 45, dartsAtDouble: 0, ...change }], bottom: [] } });
    expect(() => toBoardStatus({ itemKey: 'BOARD#3', live: { ...live, currentLeg: visit({ score: '45' }) } })).toThrow();
    expect(() => toBoardStatus({ itemKey: 'BOARD#3', live: { ...live, currentLeg: visit({ dartsAtDouble: 0.5 }) } })).toThrow();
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

describe('toPairedBoard', () => {
  it("has the token's hash, when the device was seen and what it's scoring, and nothing about pairing codes", () => {
    const item = { itemKey: 'BOARD#1', pairingCodeHash: 'code', tokenHash: 'token', lastSeenAt: 'now' };
    expect(toPairedBoard(item)).toEqual({ tokenHash: 'token', lastSeenAt: 'now', live: null });
    expect(toPairedBoard({ itemKey: 'BOARD#1' })).toEqual({ live: null });
    const currentLeg = { starter: 'bottom', visits: { top: [], bottom: [{ score: 26, dartsAtDouble: 0 }] }, seq: 4 };
    const live = { matchIndex: 3, attempt: 9, legs: { top: 1, bottom: 2 }, currentLeg };
    expect(toPairedBoard({ ...item, live })).toEqual({ tokenHash: 'token', lastSeenAt: 'now', live });
  });
});

describe('toBoardMatch', () => {
  it('reads back a match as it was stored, without its keys', () => {
    const info = { matchIndex: 0, top: 'Ann', bottom: 'Bob', round: 'Final', bestOf: 5, startingScore: 501 };
    const match = startMatch({ tournamentId: 't', info, board: 1, attempt: 2, firstThrower: 'top', startedAt: 'now' });
    expect(toBoardMatch({ ...match, tournamentId: 't', itemKey: 'MATCH#0000', legsPlayed: 0 })).toEqual(match);
  });

  it("refuses an item that isn't a whole match", () => {
    expect(() => toBoardMatch({ matchIndex: 0, attempt: 2, board: 1, status: 'live', startedAt: 'now' })).toThrow();
  });
});
