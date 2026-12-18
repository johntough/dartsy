import { ConditionalCheckFailedException, TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import {
  type DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import {
  StoredTournamentSchema,
  type ListRange,
  type TournamentRepository,
  type TournamentSummary,
  startOrder,
  toSummary,
} from './tournament';
import type { StoredTournament, TournamentStatus } from './tournament-bracket';
import { VENUE_SCOPE, type Venue, toVenue } from './venue';

/*
 * dartsy-tournaments, keyed by tournamentId, one item per tournament; and dartsy-venues, one item per venue under a
 * single partition key (spec: tournaments, D7, D8, D24, D25; tournament-board-scoring, D31). Both indexes on the
 * tournaments table project only what a list shows, so a list never reads a bracket.
 */

/** The tournaments with each status, by start: partition key status, sort key startOrder (see startOrder). */
export const BY_STATUS_INDEX = 'byStatus';
/** A venue's tournaments by start: partition key venueKey, sort key startOrder. */
export const BY_VENUE_STARTS_AT_INDEX = 'byVenueStartsAt';

export class DynamoDbTournamentRepository implements TournamentRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
    private readonly venuesTableName: string,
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
                Item: toItem(tournament),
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
  async find(tournamentId: string, consistent = false): Promise<StoredTournament | undefined> {
    const { Item } = await this.client.send(
      new GetCommand({ TableName: this.tableName, Key: { tournamentId }, ConsistentRead: consistent }),
    );
    return Item === undefined ? undefined : StoredTournamentSchema.parse(Item);
  }

  async replace(tournament: StoredTournament, expectedVersion: number): Promise<boolean> {
    try {
      await this.client.send(
        new PutCommand({
          TableName: this.tableName,
          Item: toItem(tournament),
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

  async listByStatus(status: TournamentStatus, range: ListRange): Promise<TournamentSummary[]> {
    return this.query(BY_STATUS_INDEX, 'status', status, range);
  }

  async listByVenue(venueKey: string, range: ListRange): Promise<TournamentSummary[]> {
    return this.query(BY_VENUE_STARTS_AT_INDEX, 'venueKey', venueKey, range);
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

  /**
   * Part of one of an index's partitions. Its start is a condition on the sort key rather than an ExclusiveStartKey,
   * which would have to be within the query's other bounds and name a tournament from this very partition.
   */
  private async query(index: string, partition: string, value: string, range: ListRange): Promise<TournamentSummary[]> {
    const { order, from, limit } = range;
    const { Items = [] } = await this.client.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: index,
        KeyConditionExpression:
          '#partition = :partition' +
          (from === undefined ? '' : ` AND startOrder ${order === 'soonestFirst' ? '>' : '<'} :from`),
        // status is a reserved word.
        ExpressionAttributeNames: { '#partition': partition },
        ExpressionAttributeValues: { ':partition': value, ...(from !== undefined && { ':from': from }) },
        ScanIndexForward: order === 'soonestFirst',
        Limit: limit,
      }),
    );
    return Items.map(toSummary);
  }
}

/** The stored item: the tournament, and its place in the lists, which is only for the indexes. */
function toItem(tournament: StoredTournament) {
  return { ...tournament, startOrder: startOrder(tournament) };
}

/** A transaction cancelled by its first item's condition: the tournament's. */
function tournamentConditionFailed(error: unknown): boolean {
  return error instanceof TransactionCanceledException && error.CancellationReasons?.[0]?.Code === 'ConditionalCheckFailed';
}
