import { hashCode, newCode } from '@dartsy/shared/creation-codes';
import type { HttpResponse } from '@dartsy/shared/http';
import { GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { setTimeout as wait } from 'node:timers/promises';
import { beforeEach, describe, expect, it } from 'vitest';
import { DynamoDbCreatorNames } from '@dartsy/shared/creator-names';
import { DynamoDbBoardRepository } from '../src/board-repository';
import { AdministratorService } from '../src/administrator-service';
import { BoardService } from '../src/board-service';
import { createHandler } from '../src/handler';
import { RegistrationService } from '../src/registration-service';
import { TournamentService } from '../src/tournament';
import { DynamoDbTournamentRepository } from '../src/tournament-repository';
import { LiveMatchService } from '../src/tournament-live';
import { TournamentStatsService } from '../src/tournament-stats';
import { putCode, useDynamoDbLocal } from './dynamodb-local';
import { type EventOptions, apiEvent } from './events';
import { afterLegs } from './played-match';

/*
 * The handler wired to the real DynamoDB repositories, driven by payload 2.0 events: that the layers fit together
 * against real tables. handler.test.ts covers each endpoint's cases over in-memory fakes.
 */

const dynamo = useDynamoDbLocal();
const ID = '00000000-0000-4000-8000-000000000001';

let usersTable: string;
let scoringTable: string;
let handler: ReturnType<typeof createHandler>;

beforeEach(async () => {
  const tables = await dynamo.createTournamentTables();
  scoringTable = tables.scoring;
  usersTable = await dynamo.createTable('users', 'idpSubject');
  const tournaments = new DynamoDbTournamentRepository(dynamo.client, tables);
  const boards = new DynamoDbBoardRepository(dynamo.client, tables);
  handler = createHandler({
    tournamentService: new TournamentService(tournaments, () => 0),
    administratorService: new AdministratorService(tournaments),
    registrationService: new RegistrationService(tournaments, (mostMs) => wait(Math.random() * mostMs)),
    boardService: new BoardService(tournaments, boards, (mostMs) => wait(Math.random() * mostMs)),
    statsService: new TournamentStatsService(tournaments, boards),
    liveService: new LiveMatchService(tournaments, boards),
    creatorNames: new DynamoDbCreatorNames((query) => dynamo.client.send(new GetCommand(query)), usersTable),
  });
});

function call(method: string, path: string, options?: EventOptions): Promise<HttpResponse> {
  return handler(apiEvent(method, path, options));
}

const bodyOf = (response: HttpResponse) => JSON.parse(response.body!);

async function create(subject: string, change: object = {}) {
  const code = newCode('tournament');
  await putCode(dynamo.client, scoringTable, hashCode(code, 'tournament')!);
  const response = await call('POST', '/tournaments', {
    subject,
    body: {
      tournamentId: ID,
      name: 'Friday Knockout',
      venueName: 'The Crown',
      startsAt: new Date().toISOString(),
      format: { kind: 'fixed', bestOf: 3 },
      players: ['Ann', 'Bob', 'Cat', 'Dan'],
      code,
      ...change,
    },
  });
  expect(response.statusCode).toBe(201);
  return bodyOf(response);
}

describe('running a tournament', () => {
  it("is made under the creator's profile name, edited, drawn, takes a result, is listed at its venue, and is deleted", async () => {
    // As match-engine registers a player.
    await dynamo.client.send(
      new PutCommand({ TableName: usersTable, Item: { idpSubject: 'alice', email: 'alice@example.com', name: 'Alice', version: 1 } }),
    );

    expect(await create('alice')).toMatchObject({ creatorName: 'Alice', isCreator: true, version: 1 });
    const list = async (tab: string) => bodyOf(await call('GET', '/tournaments', { query: { tab } })).tournaments;
    expect(await list('upcoming')).toHaveLength(1);
    const edit = { startsAt: new Date(Date.now() - 60_000).toISOString(), players: ['Ann', 'Bob', 'Cat', 'Eve'], expectedVersion: 1 };
    expect((await call('PUT', `/tournaments/${ID}`, { body: edit })).statusCode).toBe(200);
    const draw = await call('POST', `/tournaments/${ID}/draw`, { body: { expectedVersion: 2 } });
    expect(bodyOf(draw)).toMatchObject({ status: 'inProgress', players: [], version: 3 });
    expect(await list('upcoming')).toEqual([]);
    expect(await list('live')).toEqual([expect.objectContaining({ tournamentId: ID, startsAt: edit.startsAt })]);

    const result = { result: { top: 2, bottom: 0 }, expectedVersion: 3 };
    expect((await call('PUT', `/tournaments/${ID}/matches/0`, { body: result })).statusCode).toBe(200);
    expect(bodyOf(await call('GET', `/tournaments/${ID}`, { subject: 'bob' }))).toMatchObject({ version: 4, isCreator: false });
    expect(bodyOf(await call('GET', '/venues/the-crown/tournaments')).tournaments).toHaveLength(1);

    expect((await call('DELETE', `/tournaments/${ID}`)).statusCode).toBe(204);
    expect(await list('live')).toEqual([]);
  });

  it('is helped by an administrator, invited by a link, until their account is deleted', async () => {
    await create('alice');
    const { code } = bodyOf(await call('POST', `/tournaments/${ID}/invitations`));
    const accept = (subject: string) => call('POST', '/tournament-invitations/accept', { subject, body: { code } });
    const answers = await Promise.all([accept('ben'), accept('caz')]);
    expect(answers.map(({ statusCode }) => statusCode).sort()).toEqual([200, 404]);
    const helper = answers[0]!.statusCode === 200 ? 'ben' : 'caz';

    const draw = () => call('POST', `/tournaments/${ID}/draw`, { subject: helper, body: { expectedVersion: 3 } });
    expect((await draw()).statusCode).toBe(200);
    expect((await call('POST', '/tournaments/forgetMe', { subject: helper })).statusCode).toBe(204);
    expect((await draw()).statusCode).toBe(403);
    expect(bodyOf(await call('GET', `/tournaments/${ID}`)).manage.administrators).toHaveLength(1);
  });

  it('keeps live viewing, for a member of its group (tournament-live-viewing, D4)', async () => {
    const scoring = { startingScore: 501, boardCount: 1, liveViewing: true };
    await create('alice', { scoring });

    expect(bodyOf(await call('GET', `/tournaments/${ID}`, { subject: 'bob' })).scoring).toEqual(scoring);
  });

  it('schedules matches onto boards as it is drawn and played', async () => {
    const matches = (body: any) => body.rounds.flatMap((round: any) => round.matches).map((match: any) => match.schedule);
    expect((await create('alice', { scoring: { startingScore: 501, boardCount: 1 } })).scoring).toEqual({ startingScore: 501, boardCount: 1, liveViewing: false });

    const drawn = bodyOf(await call('POST', `/tournaments/${ID}/draw`, { body: { expectedVersion: 1 } }));
    expect(matches(drawn)).toEqual([{ state: 'waiting', board: 1 }, null, null]);
    const held = await call('PUT', `/tournaments/${ID}/matches/0/schedule`, { body: { to: 'hold', expectedVersion: 2 } });
    expect(matches(bodyOf(held))).toEqual([{ state: 'held' }, { state: 'waiting', board: 1 }, null]);
    const two = await call('PUT', `/tournaments/${ID}/boards`, { body: { boardCount: 2, expectedVersion: 3 } });
    expect(bodyOf(two).boards.map((board: any) => board.board)).toEqual([1, 2]);

    const stored = bodyOf(await call('GET', `/tournaments/${ID}`, { subject: 'bob' }));
    expect(matches(stored)).toEqual([{ state: 'held' }, { state: 'waiting', board: 1 }, null]);
    expect(stored.boards).toBeUndefined();
    expect((await call('DELETE', `/tournaments/${ID}`)).statusCode).toBe(204);
  });

  it('is scored by paired devices to its winner, whose stats are then there for anyone', async () => {
    await create('alice', { scoring: { startingScore: 501, boardCount: 2 } });
    const pair = async (board: number) => {
      const { pairing } = bodyOf(await call('POST', `/tournaments/${ID}/boards/${board}/pairing`));
      const { token } = bodyOf(await call('POST', '/boards/pair', { subject: null, token: null, body: { pairing } }));
      return (method: string, path: string, body?: unknown) =>
        call(method, path, { subject: null, token: null, authorization: `Board ${token}`, ...(body !== undefined && { body }) });
    };
    const devices = [await pair(1), await pair(2)];
    expect(bodyOf(await devices[0]!('GET', '/board')).state).toBe('notDrawn');
    await call('POST', `/tournaments/${ID}/draw`, { body: { expectedVersion: 1 } });

    /** Plays whatever is on each board at the same time, 2-0 to the top player. */
    const playAll = (boards: typeof devices) =>
      Promise.all(
        boards.map(async (device) => {
          const { match } = bodyOf(await device('GET', '/board'));
          const path = `/board/matches/${match.matchIndex}`;
          const { matchState } = bodyOf(await device('POST', `${path}/start`, { firstThrower: 'top' }));
          const one = afterLegs(matchState, 'top');
          expect((await device('PUT', path, one)).statusCode).toBe(204);
          expect(bodyOf(await device('GET', '/board')).matchState.legs).toHaveLength(1);
          expect((await device('PUT', path, afterLegs(matchState, 'top', 'top'))).statusCode).toBe(204);
          return match;
        }),
      );
    await playAll(devices);
    const screens = await Promise.all(devices.map(async (device) => bodyOf(await device('GET', '/board'))));
    expect(screens.map(({ state }) => state)).toEqual(['next', 'allComplete']);
    const final = await playAll([devices[0]!]);
    expect(final[0]).toMatchObject({ matchIndex: 2, round: 'Final' });

    const finished = bodyOf(await call('GET', `/tournaments/${ID}`, { subject: 'bob' }));
    expect(finished).toMatchObject({ status: 'complete', champion: final[0].top });
    const champion = bodyOf(await call('GET', `/tournaments/${ID}/champion`, { subject: 'bob' }));
    expect(champion).toMatchObject({ name: final[0].top, legsWon: 4, legsLost: 0, stats: { matchesCounted: 2 } });
    const stats = bodyOf(await call('GET', `/tournaments/${ID}/matches/2/stats`, { subject: 'bob' }));
    expect(stats).toMatchObject({ won: true, player: { name: final[0].top, totalMatchScore: 1002 }, legs: [{}, {}] });

    expect((await call('DELETE', `/tournaments/${ID}`)).statusCode).toBe(204);
    expect((await devices[0]!('GET', '/board')).statusCode).toBe(401);
  });

  it.each([
    ["isn't registered", undefined],
    ['has no name', { idpSubject: 'alice', email: 'alice@example.com' }],
    ['has a null name', { idpSubject: 'alice', name: null }],
  ])('names a creator who %s', async (_, user) => {
    if (user !== undefined) await dynamo.client.send(new PutCommand({ TableName: usersTable, Item: user }));

    expect((await create('alice')).creatorName).toBe('A Dartsy player');
  });
});

it('gives the last places to as many as there are when 20 people register at once, and the rest wait in order (tournament-registration, D10)', async () => {
  await create('alice', { players: [], maxPlayers: 8, isRegistrationOpen: true });
  const people = Array.from({ length: 20 }, (_, i) => `Player ${i + 1}`);
  const accountOf = (name: string) => name.replace(' ', '-');

  const responses = await Promise.all(people.map((name) => call('POST', `/tournaments/${ID}/registration`, { subject: accountOf(name), body: { name } })));

  expect(responses.map(({ statusCode }) => statusCode)).toEqual(Array(20).fill(200));
  const { lists } = bodyOf(await call('GET', `/tournaments/${ID}`, { subject: 'alice' })).registration;
  expect([lists.registered.length, lists.reserves.length]).toEqual([8, 12]);
  const first = lists.reserves[0].name;
  await call('DELETE', `/tournaments/${ID}/registration`, { subject: accountOf(lists.registered[0].name) });
  const own = bodyOf(await call('GET', '/tournament-registrations', { subject: accountOf(first) })).registrations;
  expect(own).toEqual([{ tournamentId: ID, state: 'registered', name: first }]);
});
