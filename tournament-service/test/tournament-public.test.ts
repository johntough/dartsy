import { hashCode } from '@dartsy/shared/creation-codes';
import type { HttpResponse } from '@dartsy/shared/http';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AdministratorService } from '../src/administrator-service';
import { type BoardMatch, applySave, matchInfo, startMatch } from '../src/board-match';
import type { BoardService } from '../src/board-service';
import { refreshGroups } from '../src/group-schedule';
import type { GroupStage } from '../src/group-setup';
import { createHandler } from '../src/handler';
import type { RegistrationService } from '../src/registration-service';
import { TournamentService } from '../src/tournament';
import type { StoredTournament } from '../src/tournament-bracket';
import type { LiveMatchService } from '../src/tournament-live';
import { type GroupTournament, groupsOf } from '../src/tournament-matches';
import { TournamentStatsService } from '../src/tournament-stats';
import { type EventOptions, apiEvent } from './events';
import { FakeCreatorNames, FakeTournamentRepository, groupTournament, groupsPlayed, scoringOf, storedCode, storedTournament, tournamentId } from './fakes';
import { afterLegs } from './played-match';

/*
 * What anyone at all can see of a tournament with groups, and who decides that they can (spec: group-tournaments, D30,
 * D31), through the handler.
 */

const ID = tournamentId(1);
const NOW = '2026-12-18T20:00:00.000Z';
const TOP = { top: 2, bottom: 0 };

let repository: FakeTournamentRepository;
let matches: Map<number, BoardMatch>;
let handler: ReturnType<typeof createHandler>;

beforeEach(() => {
  repository = new FakeTournamentRepository();
  repository.codes.set(hashCode('T-0000-0000-0001', 'tournament')!, storedCode());
  matches = new Map();
  handler = createHandler({
    tournamentService: new TournamentService(repository, (max) => max - 1, () => new Date('2026-12-16T20:00:00.000Z')),
    statsService: new TournamentStatsService(repository, { findMatch: async (_, index) => matches.get(index) }),
    creatorNames: new FakeCreatorNames(),
    administratorService: {} as AdministratorService,
    registrationService: {} as RegistrationService,
    boardService: {} as BoardService,
    liveService: {} as LiveMatchService,
  });
});

const call = (method: string, path: string, options?: EventOptions): Promise<HttpResponse> => handler(apiEvent(method, path, options));
/** As someone who isn't signed in. */
const visit = (path: string) => call('GET', `/public/tournaments/${path}`, { subject: null });
const bodyOf = (response: HttpResponse) => JSON.parse(response.body!);
const seed = (change: Partial<StoredTournament> = {}, stage: Partial<GroupStage> = {}) =>
  repository.store(refreshGroups(groupTournament({ isPublic: true, ...change }, stage) as GroupTournament));
const stored = () => repository.tournaments.get(ID)!;
const show = (isPublic: boolean, subject = 'alice', expectedVersion = stored().version) =>
  call('PUT', `/tournaments/${ID}/visibility`, { subject, body: { isPublic, expectedVersion } });

/** The groups and knockout all played, Ann winning, her final and first match on a board. */
const finished = () => {
  const results = groupsPlayed(groupTournament()).with(0, TOP).with(1, TOP).with(2, { top: 3, bottom: 0 });
  seed({ results, status: 'complete', champion: 'Ann', scoring: scoringOf({ liveViewing: true, scored: [2, 5] }) });
  for (const [index, legs] of [[2, 3], [5, 2]] as const) {
    const start = startMatch({ tournamentId: ID, info: matchInfo(stored(), index), board: 1, attempt: 2, firstThrower: 'top', startedAt: NOW });
    matches.set(index, applySave(start, afterLegs(start.match, ...Array(legs).fill('top')), NOW));
  }
};

/** Every field in a response, however deep: "rounds[].name". */
function fieldsOf(value: unknown, path = ''): string[] {
  if (Array.isArray(value)) return [...new Set(value.flatMap((item) => fieldsOf(item, `${path}[]`)))].sort();
  if (value === null || typeof value !== 'object') return [path];
  return [...new Set(Object.entries(value).flatMap(([key, field]) => fieldsOf(field, path === '' ? key : `${path}.${key}`)))].sort();
}

describe('GET /public/tournaments/{tournamentId}', () => {
  it('has the tables, matches and knockout, and exactly these fields', async () => {
    // Ann, Bob and Cat level, one of Group 2 removed, a match corrected, and one live, on hold and waiting.
    seed(
      { results: groupsPlayed(groupTournament()).with(7, { top: 0, bottom: 2 }).fill(null, 9), scoring: scoringOf({ boardCount: 2, liveViewing: true, held: [12], schedule: { 10: { board: 2, state: 'live', attempt: 1 } } }) },
      { removed: [6], markers: { 10: 'volunteer' } },
    );
    repository.boardItems.set(ID, [{ board: 2, paired: true, pairedAt: NOW, lastSeenAt: NOW, live: { matchIndex: 10, attempt: 1, legs: { top: 1, bottom: 0 } } }]);
    const response = await visit(ID);
    expect(response.statusCode).toBe(200);
    const body = bodyOf(response);
    expect(body).toMatchObject({ name: stored().name, status: 'inProgress', rounds: [] });
    expect(body.groupStage.groups[0].level).toEqual([[0, 1, 2]]);
    expect(body.groupStage.groups[1].removed).toEqual([{ seat: 6, name: 'Gus' }]);

    seed({ results: groupsPlayed(groupTournament()) });
    const drawn = bodyOf(await visit(ID));
    finished();
    const over = bodyOf(await visit(ID));
    expect(over).toMatchObject({ status: 'complete', champion: 'Ann' });
    const match = ['bottom', 'corrected', 'hasStats', 'index', 'marker', 'marker.kind', 'marker.name', 'marker.round', 'marker.seat', 'result', 'result.bottom', 'result.top', 'schedule', 'schedule.board', 'schedule.legs.bottom', 'schedule.legs.top', 'schedule.state', 'state', 'top', 'winner'];
    const all = [...new Set([...fieldsOf(body), ...fieldsOf(drawn), ...fieldsOf(over)])];
    const known = [
      'champion', 'name', 'playerCount', 'startsAt', 'status', 'tournamentId', 'venueName', 'version',
      'scoring.boardCount', 'scoring.liveViewing', 'scoring.startingScore',
      'groupStage.advancing', 'groupStage.bestOf', 'groupStage.groupCount',
      ...['byAverage', 'byAverage[]', 'byAverage[][]', 'finished', 'finished[]', 'level', 'level[][]', 'matches[]', 'name', 'next', 'removed', 'removed[].name', 'removed[].seat'].map((field) => `groupStage.groups[].${field}`),
      ...['average', 'isByBull', 'isShared', 'isThrough', 'legDifference', 'lost', 'name', 'points', 'position', 'seat', 'won'].map((field) => `groupStage.groups[].table[].${field}`),
      ...match.map((field) => `groupStage.groups[].matches[].${field}`),
      ...match.map((field) => `rounds[].matches[].${field}`),
      'rounds[].name', 'rounds[].bestOf',
    ];
    expect(all.filter((field) => !known.includes(field))).toEqual([]);
    expect(all).toEqual(expect.arrayContaining(['groupStage.groups[].matches[].schedule.legs.top', 'groupStage.groups[].matches[].marker.kind', 'rounds[].matches[].marker.name']));
  });

  it('says nothing of who runs it, their accounts or its devices', async () => {
    seed({ creatorSubject: 'subject-1', creatorName: 'Creator One', administrators: [{ adminId: 'admin-2', subject: 'subject-2', name: 'Helper Two' }], invitations: [{ invitationId: 'invitation-3', codeHash: 'hash-3', createdAt: NOW, expiresAt: '2026-12-25T20:00:00.000Z' }] });
    repository.boardItems.set(ID, [{ board: 1, paired: true, pairedAt: '2026-12-18T18:18:18.000Z', lastSeenAt: null, live: null }]);

    const { body } = await visit(ID);

    expect(body).toContain('Ann');
    expect(body).not.toMatch(/subject|Creator One|Helper Two|admin|invitation|hash|paired|18:18|manage|isCreator/i);
  });

  it('is the same 404 for one that is private, not drawn, a knockout alone, unknown, or not an ID at all', async () => {
    const answers = [await visit(ID), await visit('friday')];
    seed({ isPublic: false });
    answers.push(await visit(ID), await visit(`${ID}/champion`), await visit(`${ID}/matches/3/stats`), await visit(`${ID}/matches/x/stats`));
    // From before there was a switch.
    const { isPublic: _, ...older } = stored();
    repository.store(older);
    answers.push(await visit(ID));
    repository.store({ ...stored(), isPublic: true, status: 'upcoming' });
    answers.push(await visit(ID));
    repository.store({ ...storedTournament(), isPublic: true });
    answers.push(await visit(ID));

    expect(answers.map(({ statusCode }) => statusCode)).toEqual(Array(answers.length).fill(404));
    expect(new Set(answers.map(({ body }) => body)).size).toBe(1);
  });
});

describe('the stats without signing in', () => {
  it("are a finished match's, and the champion's, as signed-in players see them", async () => {
    finished();
    const match = bodyOf(await visit(`${ID}/matches/2/stats`));
    expect(match).toMatchObject({ player: { name: 'Ann', legsWon: 3 }, opponent: { name: 'Eve' }, legs: [{ winner: 'initiator' }, {}, {}] });
    expect(match).toEqual(bodyOf(await call('GET', `/tournaments/${ID}/matches/2/stats`)));
    const champion = bodyOf(await visit(`${ID}/champion`));
    expect(champion).toMatchObject({ name: 'Ann', stats: { matchesCounted: 2 }, run: [{ round: 'Group 1' }, {}, {}, {}, { round: 'Final' }] });
    expect(champion.run.at(-1).totals).toEqual({ score: expect.any(Number), darts: expect.any(Number) });
    expect(champion).toEqual(bodyOf(await call('GET', `/tournaments/${ID}/champion`)));
    expect((await visit(`${ID}/matches/0/stats`)).statusCode).toBe(404);
    expect((await visit(`${ID}/matches/99/stats`)).statusCode).toBe(400);
  });
});

describe('what only some tournaments have', () => {
  it('includes a walkover, and the group match a champion lost', async () => {
    // Ann loses to Dan in her group, and still wins it; her semi-final is a walkover.
    const results = groupsPlayed(groupTournament());
    const index = annAgainstDan(results);
    seed({ results: results.with(index, { top: 1, bottom: 2 }).with(0, { walkover: 'top' }).with(1, TOP).with(2, { top: 3, bottom: 0 }), status: 'complete', champion: 'Ann' });

    expect(bodyOf(await visit(ID)).rounds[0].matches[0].result).toEqual({ walkover: 'top' });
    const { run } = bodyOf(await visit(`${ID}/champion`));
    expect(run.filter(({ isLost }: { isLost?: true }) => isLost)).toEqual([expect.objectContaining({ round: 'Group 1', opponent: 'Dan', isLost: true })]);
  });

  /** The match between Ann and Dan, the first and last of Group 1. */
  function annAgainstDan(results: GroupTournament['results']): number {
    return groupsOf(groupTournament().groupStage!, results)[0]!.matches.find(({ top, bottom }) => top === 0 && bottom === 3)!.match.index;
  }
});

describe('who can view it (D30)', () => {
  const create = (change: object = {}) =>
    call('POST', '/tournaments', {
      body: {
        tournamentId: ID,
        name: 'Friday Groups',
        venueName: 'The Crown',
        startsAt: '2026-12-18T19:30:00.000Z',
        format: { kind: 'fixed', bestOf: 3 },
        players: ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay', 'Gus', 'Hal'],
        groupStage: { maxPlayers: 24, groupCount: 2, advancing: 2, bestOf: 3, startingScore: 501 },
        code: 'T-0000-0000-0001',
        ...change,
      },
    });

  it('is anyone with the link, unless its creator says otherwise', async () => {
    expect(bodyOf(await create()).isPublic).toBe(true);
    expect(stored().isPublic).toBe(true);
  });

  it('can be only signed-in players from the start', async () => {
    expect(bodyOf(await create({ isPublic: false })).isPublic).toBe(false);
    expect(stored().isPublic).toBe(false);
  });

  it("isn't a choice for a knockout alone", async () => {
    expect((await create({ groupStage: undefined, isPublic: true })).statusCode).toBe(400);
    const response = await create({ groupStage: undefined });
    expect(response.statusCode).toBe(201);
    expect(bodyOf(response)).not.toHaveProperty('isPublic');
    expect(stored()).not.toHaveProperty('isPublic');
    expect((await show(true)).statusCode).toBe(400);
  });

  it('can be changed at any time, from the next request on', async () => {
    seed();
    expect((await visit(ID)).statusCode).toBe(200);
    // Read as it is now, not as it may have been a moment ago.
    expect(repository.finds).toEqual([{ tournamentId: ID, consistent: true }]);
    const hidden = await show(false);
    expect(hidden.statusCode).toBe(200);
    expect(bodyOf(hidden)).toMatchObject({ isPublic: false, version: 2 });
    expect((await visit(ID)).statusCode).toBe(404);
    expect((await show(true, 'alice', 1)).statusCode).toBe(409);
    expect(bodyOf(await show(true)).isPublic).toBe(true);
    expect((await visit(ID)).statusCode).toBe(200);

    repository.store({ ...stored(), status: 'complete', results: groupsPlayed(groupTournament()).with(0, TOP).with(1, TOP).with(2, TOP) });
    expect((await show(false)).statusCode).toBe(200);
  });

  it('is for whoever runs it to change, and nobody else', async () => {
    seed({ administrators: [{ adminId: 'a', subject: 'helen', name: 'Helen' }] });
    expect((await show(false, 'bob')).statusCode).toBe(403);
    expect((await show(false, 'helen')).statusCode).toBe(200);
    expect((await call('PUT', `/tournaments/${ID}/visibility`, { subject: null, body: { isPublic: true, expectedVersion: 2 } })).statusCode).toBe(401);
    expect((await call('PUT', `/tournaments/${ID}/visibility`, { body: { isPublic: 'yes', expectedVersion: 2 } })).statusCode).toBe(400);
  });
});
