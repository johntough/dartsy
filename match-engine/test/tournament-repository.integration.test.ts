import { TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import { DeleteCommand } from '@aws-sdk/lib-dynamodb';
import { describe, expect, it } from 'vitest';
import { DynamoDbTournamentRepository } from '../src/tournament-repository';
import { storedTournament } from './fakes';
import { useDynamoDbLocal } from './dynamodb-local';
import { tournamentRepositoryContract } from './tournament-repository-contract';

const dynamo = useDynamoDbLocal();

// Against tables and indexes as infra and dynamodb/init.sh create them: the transactions, the conditions, the
// indexes' start keys and the search's paging are what the fake can't prove.
tournamentRepositoryContract('DynamoDB', async (searchPageItems) => {
  const { tournaments, venues } = await dynamo.createTournamentTables();
  return new DynamoDbTournamentRepository(dynamo.client, tournaments, venues, searchPageItems);
});

describe('DynamoDbTournamentRepository errors', () => {
  // Tables that don't exist: every call fails with something other than a failed condition, which must not be read
  // as one.
  const missing = () => new DynamoDbTournamentRepository(dynamo.client, 'no-such-tournaments', 'no-such-venues');

  it('passes on any failure but a taken ID when creating', async () => {
    await expect(missing().create(storedTournament())).rejects.toThrow();
  });

  it('passes on any failure but a stale version when replacing', async () => {
    await expect(missing().replace(storedTournament(), 1)).rejects.toThrow();
  });

  it('passes on any failure but an already-deleted tournament when deleting', async () => {
    await expect(missing().delete(storedTournament())).rejects.toThrow();
  });

  it("fails a delete whose venue has gone, rather than make a venue with no name", async () => {
    const { tournaments, venues } = await dynamo.createTournamentTables();
    const repository = new DynamoDbTournamentRepository(dynamo.client, tournaments, venues);
    await repository.create(storedTournament());
    await dynamo.client.send(new DeleteCommand({ TableName: venues, Key: { scope: 'VENUE', venueKey: 'the-crown' } }));

    await expect(repository.delete(storedTournament())).rejects.toThrow(TransactionCanceledException);
    expect(await repository.find(storedTournament().tournamentId)).toBeDefined();
  });
});
