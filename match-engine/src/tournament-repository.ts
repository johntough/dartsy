import { ConditionalCheckFailedException, TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import {
  type DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  type QueryCommandInput,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import {
  type SearchPage,
  StoredTournamentSchema,
  type TournamentKey,
  type TournamentRepository,
  type TournamentSummary,
  toSummary,
} from './tournament';
import type { StoredTournament } from './tournament-bracket';
import { VENUE_SCOPE, type Venue, toVenue } from './venue';

/*
 * dartsy-tournaments, keyed by tournamentId, one item per tournament; and dartsy-venues, one item per venue under a
 * single partition key (spec: tournaments, D7, D8, D24, D25). Both indexes on the tournaments table project only what
 * a list shows, so a list never reads a bracket.
 */

/** Every tournament newest first: partition key feed (always "ALL"), sort key createdAt. */
export const BY_CREATED_AT_INDEX = 'byCreatedAt';
/** A venue's tournaments newest first: partition key venueKey, sort key createdAt. */
export const BY_VENUE_INDEX = 'byVenue';

export class DynamoDbTournamentRepository implements TournamentRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
    private readonly venuesTableName: string,
    /** Index items read per page of a search: SEARCH_PAGE_ITEMS in use, small in tests. Unset, a page is up to 1 MB. */
    private readonly searchPageItems?: number,
  ) {}

  /**
   * One transaction (D25): the tournament, if its ID is free, and its venue's count, creating the venue with this
   * spelling if it's new. A taken ID cancels both, so a resend can't count a tournament twice.
   */
  async create(tournament: StoredTournament): Promise<boolean> {
    try {
      await this.client.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: this.tableName,
                Item: tournament,
                ConditionExpression: 'attribute_not_exists(#tournamentId)',
                ExpressionAttributeNames: { '#tournamentId': 'tournamentId' },
              },
            },
            {
              Update: {
                TableName: this.venuesTableName,
                Key: { scope: VENUE_SCOPE, venueKey: tournament.venueKey },
                UpdateExpression:
                  'SET displayName = if_not_exists(displayName, :name), lastTournamentAt = :createdAt ' +
                  'ADD tournamentCount :one',
                ExpressionAttributeValues: {
                  ':name': tournament.venueName,
                  ':createdAt': tournament.createdAt,
                  ':one': 1,
                },
              },
            },
          ],
        }),
      );
      return true;
    } catch (error) {
      if (tournamentConditionFailed(error)) {
        return false;
      }
      throw error;
    }
  }

  /** Eventually consistent: every change returns the tournament as changed, so nothing reads its own write. */
  async find(tournamentId: string): Promise<StoredTournament | undefined> {
    const { Item } = await this.client.send(new GetCommand({ TableName: this.tableName, Key: { tournamentId } }));
    return Item === undefined ? undefined : StoredTournamentSchema.parse(Item);
  }

  async replace(tournament: StoredTournament, expectedVersion: number): Promise<boolean> {
    try {
      await this.client.send(
        new PutCommand({
          TableName: this.tableName,
          Item: tournament,
          ConditionExpression: '#version = :expected',
          ExpressionAttributeNames: { '#version': 'version' },
          ExpressionAttributeValues: { ':expected': expectedVersion },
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

  /** Already deleted (by a resend, say) counts as done, and doesn't take it off the venue's count again. */
  async delete(tournament: StoredTournament): Promise<void> {
    try {
      await this.client.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Delete: {
              TableName: this.tableName,
              Key: { tournamentId: tournament.tournamentId },
              ConditionExpression: 'attribute_exists(#tournamentId)',
              ExpressionAttributeNames: { '#tournamentId': 'tournamentId' },
            },
          },
          {
            Update: {
              TableName: this.venuesTableName,
              Key: { scope: VENUE_SCOPE, venueKey: tournament.venueKey },
              UpdateExpression: 'ADD tournamentCount :minusOne',
              ConditionExpression: 'attribute_exists(venueKey)',
              ExpressionAttributeValues: { ':minusOne': -1 },
            },
          },
        ],
      }),
      );
    } catch (error) {
      if (!tournamentConditionFailed(error)) {
        throw error;
      }
    }
  }

  async list(after: TournamentKey | undefined, limit: number): Promise<TournamentSummary[]> {
    const { Items = [] } = await this.client.send(new QueryCommand({ ...this.feedQuery(after), Limit: limit }));
    return Items.map(toSummary);
  }

  async listByVenue(venueKey: string, after: TournamentKey | undefined, limit: number): Promise<TournamentSummary[]> {
    const { Items = [] } = await this.client.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: BY_VENUE_INDEX,
        KeyConditionExpression: 'venueKey = :venueKey',
        ExpressionAttributeValues: { ':venueKey': venueKey },
        ScanIndexForward: false,
        Limit: limit,
        // An index's start key names the table's key and the index's.
        ...(after !== undefined && {
          ExclusiveStartKey: { tournamentId: after.tournamentId, venueKey, createdAt: after.createdAt },
        }),
      }),
    );
    return Items.map(toSummary);
  }

  /**
   * Reads the feed a page (up to 1 MB) at a time, keeping the tournaments whose nameKey contains the query, until it
   * has `limit` of them, reaches the end, or has read `maxPages` pages. A filter doesn't make a read cheaper, so the
   * page cap is what bounds a search's cost (D27).
   */
  async search(query: string, after: TournamentKey | undefined, limit: number, maxPages: number): Promise<SearchPage> {
    const found: TournamentSummary[] = [];
    let start = after;
    for (let pages = 0; pages < maxPages; pages++) {
      const { Items = [], LastEvaluatedKey } = await this.client.send(
        new QueryCommand({
          ...this.feedQuery(start),
          FilterExpression: 'contains(nameKey, :query)',
          ...(this.searchPageItems !== undefined && { Limit: this.searchPageItems }),
          ExpressionAttributeValues: { ':feed': 'ALL', ':query': query },
        }),
      );
      for (const item of Items) {
        found.push(toSummary(item));
        if (found.length === limit) {
          const last = found[limit - 1]!;
          // The page may hold more matches, or there may be more pages: carry on after the last one returned.
          const more = Items.at(-1) !== item || LastEvaluatedKey !== undefined;
          return { tournaments: found, next: more ? keyOf(last) : undefined };
        }
      }
      if (LastEvaluatedKey === undefined) {
        return { tournaments: found, next: undefined };
      }
      start = { createdAt: LastEvaluatedKey.createdAt as string, tournamentId: LastEvaluatedKey.tournamentId as string };
    }
    return { tournaments: found, next: start };
  }

  async findVenue(venueKey: string): Promise<Venue | undefined> {
    const { Item } = await this.client.send(
      new GetCommand({ TableName: this.venuesTableName, Key: { scope: VENUE_SCOPE, venueKey } }),
    );
    return Item === undefined ? undefined : toVenue(Item);
  }

  /** Every venue, in key order. They're few and small, so this follows the pages to the end. */
  async venues(): Promise<Venue[]> {
    const venues: Venue[] = [];
    let start: Record<string, unknown> | undefined;
    do {
      const { Items = [], LastEvaluatedKey } = await this.client.send(
        new QueryCommand({
          TableName: this.venuesTableName,
          KeyConditionExpression: '#scope = :scope',
          ExpressionAttributeNames: { '#scope': 'scope' },
          ExpressionAttributeValues: { ':scope': VENUE_SCOPE },
          ...(start !== undefined && { ExclusiveStartKey: start }),
        }),
      );
      venues.push(...Items.map(toVenue));
      start = LastEvaluatedKey;
    } while (start !== undefined);
    return venues;
  }

  private feedQuery(after: TournamentKey | undefined): QueryCommandInput {
    return {
      TableName: this.tableName,
      IndexName: BY_CREATED_AT_INDEX,
      KeyConditionExpression: '#feed = :feed',
      ExpressionAttributeNames: { '#feed': 'feed' },
      ExpressionAttributeValues: { ':feed': 'ALL' },
      ScanIndexForward: false,
      ...(after !== undefined && {
        ExclusiveStartKey: { tournamentId: after.tournamentId, feed: 'ALL', createdAt: after.createdAt },
      }),
    };
  }
}

/** A transaction cancelled by its first item's condition: the tournament's. */
function tournamentConditionFailed(error: unknown): boolean {
  return error instanceof TransactionCanceledException && error.CancellationReasons?.[0]?.Code === 'ConditionalCheckFailed';
}

function keyOf(summary: TournamentSummary): TournamentKey {
  return { createdAt: summary.createdAt, tournamentId: summary.tournamentId };
}
