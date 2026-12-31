import { describe, expect, it } from 'vitest';
import { ORDER_OF_PLAY, dealGroups } from '../src/group-draw';
import { moveInGroups, refreshGroups } from '../src/group-schedule';
import { ADVANCING, advancingFor, groupCountsFor, undrawnStage } from '../src/group-setup';
import { groupTable, levelSeats } from '../src/group-table';
import { seatsByMatch } from '../src/markers';
import type { Result } from '../src/tournament-bracket';
import { type GroupTournament, groupsOf, isGroupMatch, matchesOf, outcomeOf } from '../src/tournament-matches';
import { startOnBoard } from '../src/tournament-schedule';
import { groupTournament, scoringOf } from './fakes';
import { seededRng } from './seeded-rng';

/*
 * Whole tournaments with groups, played at random from the draw to the winner, with matches moved and held and players removed
 * on the way. Not run by the mutation tests: it's too slow to run for each mutant.
 */

const enter = (t: GroupTournament, index: number, result: Result) => refreshGroups({ ...t, results: t.results.with(index, result) });
const start = (t: GroupTournament, index: number) => refreshGroups({ ...t, scoring: startOnBoard(t.scoring, index, 2) });
const move = (t: GroupTournament, index: number, to: Parameters<typeof moveInGroups>[2]) => {
  const moved = moveInGroups(t, index, to);
  return moved && refreshGroups(moved);
};
const remove = (t: GroupTournament, seat: number) => refreshGroups({ ...t, groupStage: { ...t.groupStage, removed: [...t.groupStage.removed, seat] } });

/** Nobody plays or marks on two boards, marks their own match or is asked back once removed. */
function check(t: GroupTournament): void {
  const { schedule } = t.scoring;
  const indexes = Object.keys(schedule).map(Number);
  const seats = seatsByMatch(t);
  const matches = matchesOf(t);
  const players = indexes.flatMap((index) => seats[index]!);
  const markers = indexes.flatMap((index) => t.groupStage.markers[index] ?? []).filter((marker) => marker !== 'volunteer');
  const places = [...players, ...markers];
  expect(new Set(places).size).toBe(places.length);
  expect(places.filter((seat) => t.groupStage.removed.includes(seat))).toEqual([]);
  const used = indexes.map((index) => schedule[index]!.board);
  expect(new Set(used).size).toBe(used.length);
  expect(indexes.every((index) => matches[index]!.state === 'ready')).toBe(true);
}

describe('whole tournaments', () => {
  const setups = [8, 11, 12, 15, 19, 20, 24, 31, 48].flatMap((players) =>
    groupCountsFor(players).flatMap((groupCount) =>
      ADVANCING.filter((advancing) => advancingFor(players, groupCount).includes(advancing)).map((advancing) => ({ players, groupCount, advancing })),
    ),
  );

  it.each(setups)('$players players, $groupCount groups, top $advancing: played to the end, nobody in two places', ({ players, groupCount, advancing }) => {
    for (let seed = 1; seed <= 2; seed++) {
      const rng = seededRng(seed * 1000 + players * 10 + advancing);
      const groups = dealGroups(Array.from({ length: players }, (_, i) => `P${i}`), groupCount, rng);
      const count = groupCount * advancing - 1 + groups.reduce((sum, group) => sum + ORDER_OF_PLAY[group.length]!.length, 0);
      const settings = undrawnStage({ maxPlayers: 48, groupCount, advancing, bestOf: 3 });
      const scoring = scoringOf({ boardCount: groupCount });
      let t = refreshGroups(groupTournament({ playerCount: players, results: Array(count).fill(null), scoring }, { ...settings, groups }) as GroupTournament);
      let marked = 0;
      let steps = 0;
      while (outcomeOf(t).status !== 'complete') {
        expect(steps++).toBeLessThan(count * 4);
        check(t);
        const matches = matchesOf(t);
        const ready = matches.filter(({ state, index }) => state === 'ready' && t.scoring.schedule[index]?.state !== 'live').map(({ index }) => index);
        // Now and then: a match moved to another board, or held and released, or a player removed.
        const any = ready[rng(Math.max(ready.length, 1))];
        const chance = rng(12);
        if (any !== undefined && chance === 0) t = move(t, any, { board: rng(groupCount) + 1 }) ?? t;
        if (any !== undefined && chance === 1) t = move(move(t, any, 'hold')!, any, 'queue')!;
        if (chance === 2 && t.groupStage.removed.length === 0 && ready.some((index) => isGroupMatch(t, index))) {
          const [seat] = groupsOf(t.groupStage, t.results).filter(({ seats }) => seats.length > advancing).flatMap(({ seats }) => seats.slice(-1));
          const live = Object.entries(t.scoring.schedule).filter(([, { state }]) => state === 'live').flatMap(([index]) => seatsByMatch(t)[Number(index)]!);
          if (seat !== undefined && !live.includes(seat.seat)) t = remove(t, seat.seat);
        }
        check(t);
        const on = Object.entries(t.scoring.schedule);
        if (on.length > 0) {
          const [index, entry] = on[rng(on.length)]!;
          if (entry.state === 'waiting') t = start(t, Number(index));
          else {
            if (t.groupStage.markers[index] !== undefined) marked++;
            const best = isGroupMatch(t, Number(index)) ? 2 : 3;
            t = enter(t, Number(index), rng(2) === 0 ? { top: best, bottom: rng(best) } : { top: rng(best), bottom: best });
          }
          continue;
        }
        // Nothing on a board: only because players are level, so they throw for the bull.
        const level = groupsOf(t.groupStage, t.results).flatMap((group) => levelSeats(group, groupTable(group, t.groupStage), advancing));
        expect(level).not.toEqual([]);
        t = refreshGroups({ ...t, groupStage: { ...t.groupStage, bulls: [...t.groupStage.bulls, ...level] } });
      }
      expect(marked).toBeGreaterThan(0);
      expect(t.results.slice(0, groupCount * advancing - 1)).not.toContain(null);
    }
  });
});

