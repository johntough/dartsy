import { describe, expect, it } from 'vitest';
import { type BoardMatch, applySave, matchInfo, startMatch } from '../src/board-match';
import { type Result, type Side, type StoredTournament, bracketMatches } from '../src/tournament-bracket';
import { toChampionView } from '../src/tournament-champion';
import { scoringOf, storedTournament } from './fakes';
import { afterLegs } from './played-match';

const now = '2026-12-18T19:30:00.000Z';

/** Eight lines, won by "F": the bottom of match 2, the top of match 5, then the bottom of the final. */
const lines = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
const top: Result = { top: 3, bottom: 1 };
const tournament = (change: Partial<StoredTournament> = {}) =>
  storedTournament({ lines, results: [top, top, { top: 2, bottom: 3 }, top, top, top, { top: 0, bottom: 3 }], scoring: scoringOf(), ...change });

function scored(t: StoredTournament, matchIndex: number, ...winners: Side[]): BoardMatch {
  const start = startMatch({ tournamentId: t.tournamentId, info: matchInfo(t, matchIndex), board: 1, attempt: 2, firstThrower: 'top', startedAt: now });
  return applySave(start, afterLegs(start.match, ...winners), now);
}
const view = (t: StoredTournament, ...matches: BoardMatch[]) => toChampionView(bracketMatches(t.lines, t.results), matches);

describe('toChampionView', () => {
  it('follows the winner through each round, on either side, with the legs they won and lost', () => {
    expect(view(tournament())).toEqual({
      name: 'F',
      legsWon: 9,
      legsLost: 3,
      run: [
        { matchIndex: 2, round: 'Quarter-finals', opponent: 'E', legs: { won: 3, lost: 2 }, hasStats: false },
        { matchIndex: 5, round: 'Semi-finals', opponent: 'G', legs: { won: 3, lost: 1 }, hasStats: false },
        { matchIndex: 6, round: 'Final', opponent: 'A', legs: { won: 3, lost: 0 }, hasStats: false },
      ],
      stats: null,
    });
  });

  it('adds up the matches a board scored, from the side the winner was on', () => {
    const t = tournament();
    const final = scored(t, 6, 'bottom', 'bottom', 'bottom');
    const first = scored(t, 2, 'top', 'bottom', 'top', 'bottom', 'bottom');
    first.match.challengedUserMatchState.highestCheckout = 121;
    first.match.challengedUserMatchState.bestLeg = 12;
    first.match.challengedUserMatchState.oneHundredCount = 1;

    const champion = view(t, final, first);

    expect(champion.run.map(({ hasStats }) => hasStats)).toEqual([true, false, true]);
    expect(champion.stats).toEqual({
      matchesCounted: 2,
      highestCheckout: 141,
      bestLeg: 9,
      oneHundredAndEightyCount: 12,
      oneHundredAndFortyCount: 6,
      oneHundredCount: 1,
      totalMatchScore: 6 * 501 + 2 * 120,
      totalMatchDartsThrown: 6 * 9 + 2 * 6,
      firstNineScore: 6 * 501 + 2 * 120,
      firstNineDartsThrown: 6 * 9 + 2 * 6,
      dartsAtDouble: 6,
      doublesHit: 6,
    });
  });

  it("counts the winner's own totals when they were at the top", () => {
    const t = tournament();
    expect(view(t, scored(t, 5, 'top', 'top', 'bottom', 'top')).stats).toMatchObject({ matchesCounted: 1, doublesHit: 3 });
  });

  it('shows a walkover with no legs, and leaves out a first-round bye', () => {
    const t = tournament({ lines: ['A', 'B', 'C', 'D', null, 'F', 'G', 'H'], results: [top, top, null, top, top, { walkover: 'top' }, { top: 0, bottom: 3 }] });

    expect(view(t)).toMatchObject({
      legsWon: 3,
      legsLost: 0,
      run: [
        { matchIndex: 5, opponent: 'G', legs: null },
        { matchIndex: 6, opponent: 'A', legs: { won: 3, lost: 0 } },
      ],
    });
  });
});
