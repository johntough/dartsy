import { ConditionalCheckFailedException, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { type LifetimeStats, type StoredUser, type UserRepository, VersionConflictError } from './match-completion';
import { getUserInput, saveStatsInput, toStoredUser } from './user-requests';

/**
 * The shared "users" table, keyed by idpSubject. Sends the requests user-requests.ts builds, where the rules (what's
 * written, and the optimistic-locking condition) are described.
 */
export class DynamoDbUserRepository implements UserRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async findById(idpSubject: string): Promise<StoredUser | undefined> {
    const { Item } = await this.client.send(new GetCommand(getUserInput(this.tableName, idpSubject)));
    return toStoredUser(Item);
  }

  async saveLifetimeStats(
    idpSubject: string,
    stats: LifetimeStats,
    readVersion: number | undefined,
    matchId: string | undefined,
  ): Promise<void> {
    try {
      await this.client.send(
        new UpdateCommand(saveStatsInput(this.tableName, idpSubject, stats, readVersion, matchId)),
      );
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) {
        throw new VersionConflictError(idpSubject, { cause: error });
      }
      throw error;
    }
  }
}

/** Endpoint, region and credentials come from the standard AWS environment (AWS_ENDPOINT_URL_DYNAMODB locally). */
export function createDocumentClient(): DynamoDBDocumentClient {
  return DynamoDBDocumentClient.from(new DynamoDBClient({}));
}
