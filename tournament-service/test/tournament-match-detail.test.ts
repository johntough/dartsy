import { describe, expect, it } from 'vitest';
import { applySave, matchInfo, startMatch } from '../src/board-match';
import { toMatchDetail } from '../src/tournament-match-detail';
import { scoringOf, storedTournament, tournamentId } from './fakes';
import { afterLegs } from './played-match';

const now = '2026-12-18T19:30:00.000Z';
const start = startMatch({
  tournamentId: tournamentId(1),
  info: matchInfo(storedTournament({ scoring: scoringOf() }), 0),
  board: 1,
  attempt: 2,
  firstThrower: 'top',
  startedAt: now,
});
const played = (...winners: ('top' | 'bottom')[]) => applySave(start, afterLegs(start.match, ...winners), now);

describe('toMatchDetail', () => {
  it("has both players' totals under the bracket's names, and the legs", () => {
    const detail = toMatchDetail(played('top', 'bottom', 'top', 'top'), { top: 'Anne', bottom: 'Bob' });

    expect(detail).toMatchObject({
      matchId: `${tournamentId(1)}:0:2`,
      completedAt: now,
      initialStartingScore: 501,
      totalLegs: 5,
      won: true,
      player: { name: 'Anne', legsWon: 3, highestCheckout: 141, bestLeg: 9, totalMatchScore: 1623, totalMatchDartsThrown: 33 },
      opponent: { name: 'Bob', legsWon: 1, totalMatchScore: 861 },
    });
    expect(detail.legs).toHaveLength(4);
    expect(toMatchDetail(played('bottom', 'bottom', 'bottom'), { top: 'Ann', bottom: 'Bob' }).won).toBe(false);
  });

  // That the UI reads it as it does match-engine's is in its contract tests (ui/src/lib/match-responses.contract.test.ts).
  it('names nobody by account, and gives each player every total', () => {
    const { player, ...detail } = toMatchDetail(played('top', 'top', 'top'), { top: 'Ann', bottom: 'Bob' });

    expect(detail.opponentIsBot).toBe(false);
    expect(player).toEqual({
      name: 'Ann',
      location: null,
      legsWon: 3,
      highestCheckout: 141,
      bestLeg: 9,
      oneHundredAndEightyCount: 6,
      oneHundredAndFortyCount: 3,
      oneHundredCount: 0,
      totalMatchScore: 1503,
      totalMatchDartsThrown: 27,
      firstNineScore: 1503,
      firstNineDartsThrown: 27,
    });
  });
});
