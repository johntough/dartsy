import { GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { DynamoDbCreatorNames } from '@dartsy/shared/creator-names';
import { expect, it } from 'vitest';
import { createHandler } from '../src/handler';
import { DynamoDbLeagueRepository } from '../src/league-repository';
import { LeagueService } from '../src/league-service';
import { putCode, useDynamoDbLocal } from './dynamodb-local';
import { apiEvent } from './events';
import { LEAGUE_ID, SEASON_ID, createLeagueRequest, createSeasonRequest, fixture, hashOf, storedCode } from './fakes';

/*
 * The handler wired to the real DynamoDB repository, driven by payload 2.0 events: that the layers fit together against a
 * real table. handler.test.ts covers each endpoint over in-memory fakes.
 */

const dynamo = useDynamoDbLocal();

it("makes a league under its creator's profile name, takes a season live, lists it, enters a result, invites an administrator, and deletes it all", async () => {
  const usersTable = await dynamo.createTable('users', 'idpSubject');
  await dynamo.client.send(new PutCommand({ TableName: usersTable, Item: { idpSubject: 'alice', name: 'Alice', email: 'a@example.com' } }));
  const leaguesTable = await dynamo.createLeaguesTable();
  await putCode(dynamo.client, leaguesTable, hashOf(1), storedCode());
  const handler = createHandler({
    leagueService: new LeagueService(
      new DynamoDbLeagueRepository(dynamo.client, leaguesTable),
      () => crypto.randomUUID(),
      () => new Date('2026-12-26T12:00:00.000Z'),
    ),
    creatorNames: new DynamoDbCreatorNames((query) => dynamo.client.send(new GetCommand(query)), usersTable),
  });
  const call = async (method: string, path: string, body?: unknown, subject = 'alice', query?: Record<string, string>) => {
    const response = await handler(apiEvent(method, path, { subject, ...(body !== undefined && { body }), ...(query && { query }) }));
    return { status: response.statusCode, body: response.body === undefined ? undefined : JSON.parse(response.body) };
  };
  const season = `/leagues/${LEAGUE_ID}/seasons/${SEASON_ID}`;

  expect(await call('POST', '/leagues', createLeagueRequest())).toMatchObject({ status: 201, body: { creatorName: 'Alice' } });
  expect((await call('POST', '/leagues', createLeagueRequest({ leagueId: SEASON_ID, address: 'other' }))).status).toBe(403);
  expect((await call('POST', `/leagues/${LEAGUE_ID}/seasons`, createSeasonRequest())).status).toBe(201);
  expect((await call('PUT', `${season}/status`, { status: 'live', expectedVersion: 2 })).status).toBe(409);
  for (const division of [1, 2]) {
    expect((await call('PUT', `${season}/divisions/${division}/fixtures`, { fixtures: [fixture(1)], expectedVersion: 1 })).status).toBe(200);
  }
  expect((await call('PUT', `${season}/status`, { status: 'live', expectedVersion: 2 })).status).toBe(200);

  expect((await call('GET', '/leagues/ewdl', undefined, 'bob')).body).toMatchObject({ role: 'viewer', currentSeasonId: SEASON_ID });
  expect((await call('GET', `${season}/divisions/2`, undefined, 'bob')).body).toMatchObject({ fixtures: [fixture(1)] });
  expect((await call('GET', '/leagues', undefined, 'bob', { list: 'active' })).body.leagues).toMatchObject([{ address: 'ewdl', teamCount: 5 }]);

  const result = { score: { home: 7, away: 5 }, oneEighties: [], checkouts: [{ teamId: 't1', player: 'Dave', score: 121 }], bestLegs: [] };
  const entered = await call('PUT', `${season}/divisions/1/fixtures/fixture1/result`, { result, expectedChangeId: null });
  expect(entered).toMatchObject({ status: 200, body: { results: [{ manage: { changedBy: 'Alice' } }] } });
  // Someone who isn't signed in sees the same table.
  const shown = await handler(apiEvent('GET', `/public${season}/divisions/1`, { subject: null }));
  expect(JSON.parse(shown.body!)).toMatchObject({ standings: entered.body.standings, stats: { highestCheckouts: [{ score: 121 }] } });
  expect((await call('PUT', `${season}/status`, { status: 'draft', expectedVersion: 3 })).status).toBe(409);

  // A play-off once it has finished, in both its teams' divisions.
  expect((await call('PUT', `${season}/status`, { status: 'complete', expectedVersion: 3 })).status).toBe(200);
  const playOff = { title: 'Promotion', date: '2027-05-03', bestOf: 11, homeId: '1/t3', awayId: '2/t1', result: null, expectedChangeId: null };
  expect((await call('PUT', `${season}/divisions/1/play-offs/playoff1`, playOff)).status).toBe(200);
  expect((await call('GET', `${season}/divisions/2`)).body.playOffs).toMatchObject([{ home: { name: 'Plough' }, away: { name: 'Railway' } }]);

  // Two people open the same invitation at the same moment: one gets it.
  const { code } = (await call('POST', `/leagues/${LEAGUE_ID}/invitations`)).body;
  const accepted = await Promise.all(['bob', 'carol'].map((subject) => call('POST', '/league-invitations/accept', { code }, subject)));
  expect(accepted.map((response) => response.status).toSorted()).toEqual([200, 404]);
  expect((await call('GET', '/leagues/ewdl')).body.manage.administrators).toHaveLength(2);

  expect((await call('DELETE', `/leagues/${LEAGUE_ID}`)).status).toBe(204);
  expect((await call('GET', '/leagues/ewdl')).status).toBe(404);
  expect((await call('GET', '/leagues', undefined, 'bob', { list: 'active' })).body.leagues).toEqual([]);
});
