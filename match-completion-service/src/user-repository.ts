import { ConditionalCheckFailedException, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import {
  EMPTY_LIFETIME_STATS,
  type LifetimeStats,
  type StoredUser,
  type UserRepository,
  VersionConflictError,
} from './match-completion';

const STAT_FIELDS = Object.keys(EMPTY_LIFETIME_STATS) as (keyof LifetimeStats)[];

/**
 * The shared "users" table, keyed by idpSubject.
 *
 * Writes only lifetimeStats and version, never the whole item, so the attributes match-engine owns (email, name,
 * location, roles) are left alone. match-engine creates a user at version 1 and from then on writes only name and
 * location, without touching version, so version guards only lifetimeStats: it detects concurrent stats updates.
 * The rule is the one the Java enhanced client's @DynamoDbVersionAttribute used:
 *
 *   read version n  -> condition version = n,                   write version n + 1
 *   no version read -> condition attribute_not_exists(version), write version 1
 *
 * Both also require attribute_exists(idpSubject), so a user deleted between the read and the write isn't
 * re-created with only stats.
 */
export class DynamoDbUserRepository implements UserRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async findById(idpSubject: string): Promise<StoredUser | undefined> {
    const { Item } = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { idpSubject },
        ConsistentRead: true,
        ProjectionExpression: 'idpSubject, lifetimeStats, version',
      }),
    );
    if (Item === undefined) {
      return undefined;
    }
    return {
      idpSubject: Item.idpSubject as string,
      lifetimeStats: Item.lifetimeStats === undefined ? undefined : readStats(Item.lifetimeStats),
      version: Item.version === undefined ? undefined : Number(Item.version),
    };
  }

  async saveLifetimeStats(idpSubject: string, stats: LifetimeStats, readVersion: number | undefined): Promise<void> {
    const versionCondition = readVersion === undefined ? 'attribute_not_exists(#version)' : '#version = :expected';
    try {
      await this.client.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: { idpSubject },
          UpdateExpression: 'SET #lifetimeStats = :stats, #version = :next',
          ConditionExpression: `attribute_exists(#idpSubject) AND ${versionCondition}`,
          ExpressionAttributeNames: {
            '#idpSubject': 'idpSubject',
            '#lifetimeStats': 'lifetimeStats',
            '#version': 'version',
          },
          ExpressionAttributeValues: {
            ':stats': pickStats(stats),
            ':next': (readVersion ?? 0) + 1,
            ...(readVersion === undefined ? {} : { ':expected': readVersion }),
          },
        }),
      );
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) {
        throw new VersionConflictError(idpSubject, { cause: error });
      }
      throw error;
    }
  }
}

/** A stored lifetimeStats map; a missing field reads as 0, as the Java int fields did. */
function readStats(stored: Record<string, unknown>): LifetimeStats {
  const stats = { ...EMPTY_LIFETIME_STATS };
  for (const field of STAT_FIELDS) {
    const value = stored[field];
    if (value !== undefined && value !== null) {
      stats[field] = Number(value);
    }
  }
  return stats;
}

/** Exactly the nine stats fields; nothing else is written. */
function pickStats(stats: LifetimeStats): LifetimeStats {
  return Object.fromEntries(STAT_FIELDS.map((field) => [field, stats[field]])) as unknown as LifetimeStats;
}

/** Endpoint, region and credentials come from the standard AWS environment (AWS_ENDPOINT_URL_DYNAMODB locally). */
export function createDocumentClient(): DynamoDBDocumentClient {
  return DynamoDBDocumentClient.from(new DynamoDBClient({}));
}
