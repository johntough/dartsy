import { ConditionalCheckFailedException, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand, type UpdateCommandInput } from '@aws-sdk/lib-dynamodb';
import type { ProfileUpdate } from '@dartsy/shared/match-state';

/** A user's lifetime stats, written only by match-completion-service. A missing field reads as 0. */
export interface LifetimeStats {
  gamesPlayed: number;
  gamesWon: number;
  highestCheckout: number;
  bestLeg: number;
  oneHundredPlusScores: number;
  oneHundredFortyPlusScores: number;
  oneHundredEightyScores: number;
  numberOfDartsThrown: number;
  totalScore: number;
  /** Scored, and darts thrown, in the first three visits of every leg: the first 9 average. */
  firstNineScore: number;
  firstNineDartsThrown: number;
  /** Darts thrown at a double, and the ones that won a leg: the checkout %. */
  dartsAtDouble: number;
  doublesHit: number;
}

export const EMPTY_LIFETIME_STATS: Readonly<LifetimeStats> = Object.freeze({
  gamesPlayed: 0,
  gamesWon: 0,
  highestCheckout: 0,
  bestLeg: 0,
  oneHundredPlusScores: 0,
  oneHundredFortyPlusScores: 0,
  oneHundredEightyScores: 0,
  numberOfDartsThrown: 0,
  totalScore: 0,
  firstNineScore: 0,
  firstNineDartsThrown: 0,
  dartsAtDouble: 0,
  doublesHit: 0,
});

const STAT_FIELDS = Object.keys(EMPTY_LIFETIME_STATS) as (keyof LifetimeStats)[];

/**
 * A user as GET /user/me returns it, in the Java class's field order. An attribute missing from the item is null
 * (location and lifetimeStats are absent until first set). version is never read or returned.
 */
export interface StoredUser {
  idpSubject: string;
  email: string | null;
  name: string | null;
  location: string | null;
  roles: string[] | null;
  lifetimeStats: LifetimeStats | null;
  /** Whether they're emailed about tournaments they register for (spec: tournament-registration, D29): on until turned off. */
  tournamentEmails: boolean;
}

export interface NewUser {
  idpSubject: string;
  email: string | null;
  name: string | null;
  roles: string[];
}

export interface UserRepository {
  /** Strongly consistent, so a read after a create or profile change sees it. */
  findById(idpSubject: string): Promise<StoredUser | undefined>;

  /** Creates the user only if none exists with this idpSubject. Returns false if one already did. */
  create(user: NewUser): Promise<boolean>;

  /** Changes only name and location, and only on an existing user. Returns false if there's no such user. */
  updateProfile(idpSubject: string, update: ProfileUpdate): Promise<boolean>;

  /** Only on an existing user: returns false if there's no such user. */
  setTournamentEmails(idpSubject: string, isOn: boolean): Promise<boolean>;

  /** Deletes the user, with their lifetime stats. Does nothing if there's no such user. */
  delete(idpSubject: string): Promise<void>;
}

/**
 * The shared "users" table, keyed by idpSubject (the Cognito sub).
 *
 * Two writers share each item and touch disjoint attributes (D7):
 * - this service creates the item (email, name, roles, version 1) and later changes only name, location and
 *   tournamentEmails, which tournament-service's email function reads;
 * - match-completion-service changes only lifetimeStats and version, conditional on version.
 * A profile edit can't overwrite stats it never writes, so neither writer needs to lock against the other, and a
 * profile edit leaves version alone: version guards only lifetimeStats, which is what match-completion needs.
 */
export class DynamoDbUserRepository implements UserRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async findById(idpSubject: string): Promise<StoredUser | undefined> {
    const { Item } = await this.client.send(
      new GetCommand({ TableName: this.tableName, Key: { idpSubject }, ConsistentRead: true }),
    );
    if (Item === undefined) {
      return undefined;
    }
    return {
      idpSubject: Item.idpSubject as string,
      email: stringOrNull(Item.email),
      name: stringOrNull(Item.name),
      location: stringOrNull(Item.location),
      roles: Item.roles === undefined || Item.roles === null ? null : Array.from(Item.roles as Iterable<string>),
      lifetimeStats: Item.lifetimeStats === undefined || Item.lifetimeStats === null ? null : readStats(Item.lifetimeStats),
      tournamentEmails: Item.tournamentEmails !== false,
    };
  }

  /**
   * version 1 is what the Java enhanced client's version attribute wrote on create; match-completion's first stats
   * update expects it. A null email or name is left out of the item, as the enhanced client did.
   */
  async create(user: NewUser): Promise<boolean> {
    try {
      await this.client.send(
        new PutCommand({
          TableName: this.tableName,
          Item: {
            idpSubject: user.idpSubject,
            ...(user.email !== null && { email: user.email }),
            ...(user.name !== null && { name: user.name }),
            roles: user.roles,
            version: 1,
          },
          ConditionExpression: 'attribute_not_exists(#idpSubject)',
          ExpressionAttributeNames: { '#idpSubject': 'idpSubject' },
        }),
      );
      return true;
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) {
        return false;
      }
      throw error;
    }
  }

  /**
   * One UpdateItem, no read first. A null value removes the attribute, which reads back as null, as the Java
   * whole-item save did. "name" is a DynamoDB reserved word, hence the placeholders.
   */
  async updateProfile(idpSubject: string, update: ProfileUpdate): Promise<boolean> {
    const set: string[] = [];
    const remove: string[] = [];
    const values: Record<string, string> = {};
    for (const field of ['name', 'location'] as const) {
      const value = update[field];
      if (value === null) {
        remove.push(`#${field}`);
      } else {
        set.push(`#${field} = :${field}`);
        values[`:${field}`] = value;
      }
    }
    const updateExpression = [set.length > 0 && `SET ${set.join(', ')}`, remove.length > 0 && `REMOVE ${remove.join(', ')}`]
      .filter(Boolean)
      .join(' ');

    return this.update(idpSubject, {
      UpdateExpression: updateExpression,
      ExpressionAttributeNames: { '#name': 'name', '#location': 'location' },
      ...(Object.keys(values).length > 0 && { ExpressionAttributeValues: values }),
    });
  }

  async setTournamentEmails(idpSubject: string, isOn: boolean): Promise<boolean> {
    return this.update(idpSubject, {
      UpdateExpression: 'SET #tournamentEmails = :isOn',
      ExpressionAttributeNames: { '#tournamentEmails': 'tournamentEmails' },
      ExpressionAttributeValues: { ':isOn': isOn },
    });
  }

  /** Changes an existing user. False if there's no such user, rather than making one. */
  private async update(
    idpSubject: string,
    change: Pick<UpdateCommandInput, 'UpdateExpression' | 'ExpressionAttributeNames' | 'ExpressionAttributeValues'>,
  ): Promise<boolean> {
    try {
      await this.client.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: { idpSubject },
          ...change,
          ConditionExpression: 'attribute_exists(#idpSubject)',
          ExpressionAttributeNames: { ...change.ExpressionAttributeNames, '#idpSubject': 'idpSubject' },
        }),
      );
      return true;
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) {
        return false;
      }
      throw error;
    }
  }

  async delete(idpSubject: string): Promise<void> {
    await this.client.send(new DeleteCommand({ TableName: this.tableName, Key: { idpSubject } }));
  }
}

function stringOrNull(value: unknown): string | null {
  return value === undefined || value === null ? null : String(value);
}

/** A stored lifetimeStats map; a missing field reads as 0, as the Java int fields did. */
export function readStats(stored: Record<string, unknown>): LifetimeStats {
  const stats = { ...EMPTY_LIFETIME_STATS };
  for (const field of STAT_FIELDS) {
    const value = stored[field];
    if (value !== undefined && value !== null) {
      stats[field] = Number(value);
    }
  }
  return stats;
}

/** Endpoint, region and credentials come from the standard AWS environment (AWS_ENDPOINT_URL_DYNAMODB locally). */
export function createDocumentClient(): DynamoDBDocumentClient {
  return DynamoDBDocumentClient.from(new DynamoDBClient({}));
}
