import type { GetCommandInput, UpdateCommandInput } from '@aws-sdk/lib-dynamodb';
import { EMPTY_LIFETIME_STATS, type LifetimeStats, type StoredUser } from './match-completion';
import { USER_ATTRIBUTES } from './user-attributes';

/*
 * The requests DynamoDbUserRepository (user-repository.ts) sends, and how it reads what comes back. No I/O, so the
 * rules here (the optimistic-locking condition above all) are unit-tested exactly and mutation-tested; the integration
 * tests check they work against DynamoDB.
 *
 * Writes only lifetimeStats, version and lastAppliedMatchId, never the whole item, so the attributes match-engine owns
 * (email, name, location, roles) are left alone. match-engine ignores lastAppliedMatchId. match-engine creates a user
 * at version 1 and from then on writes only name and location, without touching version, so version guards only
 * lifetimeStats: it detects concurrent stats updates. The rule is the one the Java enhanced client's
 * @DynamoDbVersionAttribute used:
 *
 *   read version n  -> condition version = n,                   write version n + 1
 *   no version read -> condition attribute_not_exists(version), write version 1
 *
 * Both also require attribute_exists(idpSubject), so a user deleted between the read and the write isn't re-created
 * with only stats.
 */

const STAT_FIELDS = Object.keys(EMPTY_LIFETIME_STATS) as (keyof LifetimeStats)[];

/** Reads a user strongly consistently, so a read-modify-write starts from the latest version. */
export function getUserInput(tableName: string, idpSubject: string): GetCommandInput {
  return {
    TableName: tableName,
    Key: { idpSubject },
    ConsistentRead: true,
    // Every attribute in USER_ATTRIBUTES: the IAM policy rejects a request naming any other.
    ProjectionExpression: USER_ATTRIBUTES.join(', '),
  };
}

/** The user in a GetItem result; undefined when there's none. */
export function toStoredUser(item: Record<string, unknown> | undefined): StoredUser | undefined {
  if (item === undefined) {
    return undefined;
  }
  return {
    idpSubject: item.idpSubject as string,
    lifetimeStats: item.lifetimeStats === undefined ? undefined : readStats(item.lifetimeStats as Record<string, unknown>),
    version: item.version === undefined ? undefined : Number(item.version),
    lastAppliedMatchId: typeof item.lastAppliedMatchId === 'string' ? item.lastAppliedMatchId : undefined,
  };
}

/**
 * Saves the stats if the user still has `readVersion` and still exists (DynamoDB rejects it otherwise, which the
 * repository reports as a VersionConflictError), and records `matchId` when there is one.
 */
export function saveStatsInput(
  tableName: string,
  idpSubject: string,
  stats: LifetimeStats,
  readVersion: number | undefined,
  matchId: string | undefined,
): UpdateCommandInput {
  const versionCondition = readVersion === undefined ? 'attribute_not_exists(#version)' : '#version = :expected';
  const setMatchId = matchId !== undefined;
  const set = ['#lifetimeStats = :stats', '#version = :next'];
  if (setMatchId) {
    set.push('#lastAppliedMatchId = :matchId');
  }
  return {
    TableName: tableName,
    Key: { idpSubject },
    UpdateExpression: `SET ${set.join(', ')}`,
    ConditionExpression: `attribute_exists(#idpSubject) AND ${versionCondition}`,
    ExpressionAttributeNames: {
      '#idpSubject': 'idpSubject',
      '#lifetimeStats': 'lifetimeStats',
      '#version': 'version',
      ...(setMatchId && { '#lastAppliedMatchId': 'lastAppliedMatchId' }),
    },
    ExpressionAttributeValues: {
      ':stats': pickStats(stats),
      ':next': (readVersion ?? 0) + 1,
      ...(readVersion === undefined ? {} : { ':expected': readVersion }),
      ...(setMatchId && { ':matchId': matchId }),
    },
  };
}

/** A stored lifetimeStats map; a missing field reads as 0, as the Java int fields did. */
function readStats(stored: Record<string, unknown>): LifetimeStats {
  const stats = { ...EMPTY_LIFETIME_STATS };
  for (const field of STAT_FIELDS) {
    stats[field] = Number(stored[field] ?? 0);
  }
  return stats;
}

/** Exactly the nine stats fields; nothing else is written. */
function pickStats(stats: LifetimeStats): LifetimeStats {
  return Object.fromEntries(STAT_FIELDS.map((field) => [field, stats[field]])) as unknown as LifetimeStats;
}
