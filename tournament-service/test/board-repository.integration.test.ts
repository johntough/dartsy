import { GetCommand } from '@aws-sdk/lib-dynamodb';
import { describe, expect, it } from 'vitest';
import { applySave, matchInfo, startMatch } from '../src/board-match';
import { DynamoDbBoardRepository } from '../src/board-repository';
import { nextVersion } from '../src/tournament';
import type { StoredTournament } from '../src/tournament-bracket';
import { DynamoDbTournamentRepository } from '../src/tournament-repository';
import { boardRepositoryContract } from './board-repository-contract';
import { createTournament, useDynamoDbLocal } from './dynamodb-local';
import { scoringOf, storedTournament } from './fakes';
import { afterLegs } from './played-match';

const dynamo = useDynamoDbLocal();

async function setUp() {
  const tables = await dynamo.createTournamentTables();
  const tournaments = new DynamoDbTournamentRepository(dynamo.client, tables);
  return {
    tables,
    tournaments,
    boards: new DynamoDbBoardRepository(dynamo.client, tables),
    addTournament: (tournament: StoredTournament) => createTournament(dynamo.client, tables, tournament),
  };
}

boardRepositoryContract('DynamoDB', setUp);

describe('DynamoDbBoardRepository', () => {
  const tournament = storedTournament({ scoring: scoringOf() });
  const { tournamentId } = tournament;
  const now = '2026-12-18T19:00:00.000Z';
  const later = '2026-12-18T19:02:00.000Z';

  it('keeps no pairing code once it has been used', async () => {
    const { tables, boards } = await setUp();
    await boards.offerPairing(tournamentId, 1, 'code', later);
    await boards.redeemPairing(tournamentId, 1, 'code', 'token', now);

    const { Item } = await dynamo.client.send(
      new GetCommand({ TableName: tables.scoring, Key: { tournamentId, itemKey: 'BOARD#1' } }),
    );
    expect(Item).toEqual({ tournamentId, itemKey: 'BOARD#1', tokenHash: 'token', pairedAt: now, lastSeenAt: now });
  });

  it('lets one of two devices use a code', async () => {
    const { boards } = await setUp();
    await boards.offerPairing(tournamentId, 1, 'code', later);

    const used = await Promise.all(['a', 'b', 'c'].map((token) => boards.redeemPairing(tournamentId, 1, 'code', token, now)));

    expect(used.filter(Boolean)).toHaveLength(1);
  });

  it('stores one of two matches finished at once from the same version', async () => {
    const { tournaments, boards, addTournament } = await setUp();
    await addTournament(tournament);
    const finish = async (index: number, board: number) => {
      await boards.offerPairing(tournamentId, board, 'code', later);
      await boards.redeemPairing(tournamentId, board, 'code', 'token', now);
      const info = matchInfo(tournament, index);
      const start = startMatch({ tournamentId, info, board, attempt: 2, firstThrower: 'top', startedAt: now });
      const write = { tournamentId, tokenHash: 'token', now };
      await boards.saveMatch({ ...write, match: start, isStart: true });
      return { ...write, match: applySave(start, afterLegs(start.match, 'top', 'top', 'top'), later), isStart: false };
    };
    const writes = [await finish(0, 1), await finish(1, 2)];

    const saved = await Promise.all(writes.map((write) => boards.saveMatch({ ...write, tournament: nextVersion(tournament) })));

    expect(saved.filter(Boolean).length).toBeLessThanOrEqual(1);
    expect((await tournaments.find(tournamentId, true))!.version).toBe(saved.includes(true) ? 2 : 1);
  });

  it("throws for a failure that isn't another write", async () => {
    const boards = new DynamoDbBoardRepository(dynamo.client, { tournaments: 'missing', scoring: 'missing' });
    const start = startMatch({ tournamentId, info: matchInfo(tournament, 0), board: 1, attempt: 2, firstThrower: 'top', startedAt: now });

    await expect(boards.unpair(tournamentId, 1)).rejects.toThrow();
    await expect(boards.saveMatch({ tournamentId, tokenHash: 't', now, match: start, isStart: true })).rejects.toThrow();
  });
});
