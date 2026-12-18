import { HttpError } from '@dartsy/shared/http';
import type { MatchState } from '@dartsy/shared/match-state';
import { describe, expect, it } from 'vitest';
import { type BoardMatch, applySave, legsOf, matchInfo, startMatch } from '../src/board-match';
import { scoringOf, storedTournament, tournamentId } from './fakes';
import { afterLegs } from './played-match';

const START = '2026-12-18T19:00:00.000Z';
const NOW = '2026-12-18T19:30:00.000Z';

const tournament = storedTournament({
  format: { kind: 'byRound', earlierRounds: 1, quarterFinal: 3, semiFinal: 5, final: 7 },
  results: [{ top: 3, bottom: 1 }, { walkover: 'bottom' }, null],
  scoring: scoringOf(),
});

function started(): BoardMatch {
  const info = { ...matchInfo(tournament, 0), bestOf: 5 };
  return startMatch({ tournamentId: tournamentId(1), info, board: 2, attempt: 7, firstThrower: 'bottom', startedAt: START });
}
const update = (...winners: ('top' | 'bottom')[]) => afterLegs(started().match, ...winners);
const statusOf = (action: () => unknown): number | undefined => {
  try {
    action();
    return undefined;
  } catch (error) {
    return (error as HttpError).statusCode;
  }
};

describe('matchInfo', () => {
  it("has the match's players, round, best of and starting score", () => {
    expect(matchInfo(tournament, 0)).toEqual({ matchIndex: 0, top: 'Ann', bottom: 'Bob', round: 'Semi-finals', bestOf: 5, startingScore: 501 });
    expect(matchInfo(tournament, 2)).toEqual({ matchIndex: 2, top: 'Ann', bottom: 'Dan', round: 'Final', bestOf: 7, startingScore: 501 });
  });
});

describe('startMatch', () => {
  it('is a new match between top and bottom, its ID naming the attempt, with the first thrower to throw', () => {
    const match = started();

    expect(match).toMatchObject({ matchIndex: 0, attempt: 7, board: 2, status: 'live', startedAt: START });
    expect(match).not.toHaveProperty('completedAt');
    expect(match.match).toMatchObject({
      matchId: `${tournamentId(1)}:0:7`,
      matchStatus: 'IN_PROGRESS',
      initialStartingScore: 501,
      totalLegs: 5,
      currentLegStarterPlayerSubject: 'bottom',
      currentTurnPlayerSubject: 'bottom',
      initiatorUserMatchState: { subject: 'top', name: 'Ann', legsWon: 0 },
      challengedUserMatchState: { subject: 'bottom', name: 'Bob', legsWon: 0 },
      legs: [],
    });
    expect(legsOf(match)).toEqual({ top: 0, bottom: 0 });
  });
});

describe('applySave', () => {
  it('keeps the match as it is after a leg, ready for the next', () => {
    const saved = applySave(started(), update('top', 'bottom', 'top'), NOW);

    expect(saved).toMatchObject({ status: 'live', attempt: 7, board: 2, startedAt: START });
    expect(saved).not.toHaveProperty('completedAt');
    expect(legsOf(saved)).toEqual({ top: 2, bottom: 1 });
    expect(saved.match.legs).toHaveLength(3);
    expect(saved.match.initiatorUserMatchState.scores).toEqual([]);
    expect(saved.match.challengedUserMatchState.scores).toEqual([]);
  });

  it('takes the same save again, but never one with fewer legs', () => {
    const saved = applySave(started(), update('top', 'top'), NOW);

    expect(applySave(saved, update('top', 'top'), NOW)).toEqual(saved);
    expect(statusOf(() => applySave(saved, update('top'), NOW))).toBe(409);
  });

  it('completes the match with the last leg', () => {
    const saved = applySave(started(), update('bottom', 'top', 'bottom', 'bottom'), NOW);

    expect(saved).toMatchObject({ status: 'complete', completedAt: NOW });
    expect(legsOf(saved)).toEqual({ top: 1, bottom: 3 });
  });

  it("keeps the organiser's names, whatever the device sends", () => {
    const renamed = update('top');
    renamed.initiatorUserMatchState.name = 'Cheat';
    renamed.challengedUserMatchState.location = 'GB';

    const { match } = applySave(started(), renamed, NOW);

    expect(match.initiatorUserMatchState).toMatchObject({ name: 'Ann', location: null, legsWon: 1 });
    expect(match.challengedUserMatchState).toMatchObject({ name: 'Bob', location: null });
  });

  it.each<[string, number, (match: MatchState) => void]>([
    ['another attempt', 409, (match) => (match.matchId = `${tournamentId(1)}:0:6`)],
    ['no match ID', 409, (match) => (match.matchId = null)],
    ['a different length', 400, (match) => (match.totalLegs = 1)],
    ['another player', 400, (match) => (match.initiatorUserMatchState.subject = 'alice')],
    ['scores nobody could have', 400, (match) => (match.initiatorUserMatchState.totalMatchScore = 5000)],
    ['a win with legs to play', 400, (match) => (match.matchStatus = 'COMPLETED')],
    ["a leg that isn't recorded", 400, (match) => match.legs.pop()],
  ])('refuses %s with %i', (_, status, change) => {
    const changed = update('top', 'top');
    change(changed);
    expect(statusOf(() => applySave(started(), changed, NOW))).toBe(status);
  });
});
