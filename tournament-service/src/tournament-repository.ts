import {
  ConditionalCheckFailedException,
  TransactionCanceledException,
  TransactionConflictException,
} from '@aws-sdk/client-dynamodb';
import {
  BatchWriteCommand,
  type BatchWriteCommandInput,
  DeleteCommand,
  type DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  type TransactWriteCommandInput,
} from '@aws-sdk/lib-dynamodb';
import { CODES_PARTITION, type StoredCode, codeKey, useCode } from '@dartsy/shared/creation-codes';
import { setTimeout as wait } from 'node:timers/promises';
import {
  type DiscardedScores,
  StoredTournamentSchema,
  type ListRange,
  type TournamentRepository,
  type TournamentSummary,
  startOrder,
  toSummary,
} from './tournament';
import { administratorsOf } from './tournament-administrators';
import type { BoardStatus, StoredTournament, TournamentStatus } from './tournament-bracket';
import { BOARD_PREFIX, administrationKey, administratorPartition, boardKey, matchKey, registrantPartition, registrationKey, toBoardStatus } from './tournament-scoring-items';
import { VENUE_SCOPE, type Venue, toVenue } from './venue';

/*
 * dartsy-tournaments, keyed by tournamentId, one item per tournament; and dartsy-venues, one item per venue under a
 * single partition key (spec: tournaments, D7, D8, D24, D25; tournament-board-scoring, D31). The first two indexes on the
 * tournaments table project only what a list shows, so a list never reads a bracket. And dartsy-tournament-scoring, a
 * scored tournament's boards and matches (tournament-scoring-items.ts).
 */

/** The tournaments with each status, by start: partition key status, sort key startOrder (see startOrder). */
export const BY_STATUS_INDEX = 'byStatus';
/** A venue's tournaments by start: partition key venueKey, sort key startOrder. */
export const BY_VENUE_STARTS_AT_INDEX = 'byVenueStartsAt';

/** The tournaments someone created: partition key creatorSubject, sort key tournamentId. Keys only. */
export const BY_CREATOR_INDEX = 'byCreator';

/** The most BatchWriteItem takes. */
const BATCH_SIZE = 25;
const BATCH_PAUSES_MS = [100, 200, 400, 800];

type TransactItems = NonNullable<TransactWriteCommandInput['TransactItems']>;
type DeleteRequests = NonNullable<BatchWriteCommandInput['RequestItems']>[string];

export interface TournamentTables {
  tournaments: string;
  venues: string;
  scoring: string;
}

export class DynamoDbTournamentRepository implements TournamentRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tables: TournamentTables,
  ) {}

  /**
   * One transaction (D25): the tournament, if its ID is free, and its venue's count, creating the venue with this
   * spelling if it's new; and the code it's made with, used up. A taken ID or a refused code cancels it all, so a resend
   * can't count a tournament twice, and a create that fails never costs a code.
   */
  async create(tournament: StoredTournament, codeHash: string): Promise<'created' | 'idTaken' | 'codeRefused'> {
    try {
      await this.client.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: this.tables.tournaments,
                Item: toItem(tournament),
                ConditionExpression: 'attribute_not_exists(#tournamentId)',
                ExpressionAttributeNames: { '#tournamentId': 'tournamentId' },
              },
            },
            {
              Update: {
                TableName: this.tables.venues,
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
            {
              Update: {
                TableName: this.tables.scoring,
                Key: { tournamentId: CODES_PARTITION, itemKey: codeKey(codeHash) },
                ...useCode(tournament.tournamentId, tournament.createdAt),
              },
            },
          ],
        }),
      );
      return 'created';
    } catch (error) {
      if (conditionFailed(error, 0)) return 'idTaken';
      if (conditionFailed(error, 2)) return 'codeRefused';
      throw error;
    }
  }

  async findCode(codeHash: string): Promise<StoredCode | undefined> {
    const { Item } = await this.client.send(
      new GetCommand({
        TableName: this.tables.scoring,
        Key: { tournamentId: CODES_PARTITION, itemKey: codeKey(codeHash) },
        ConsistentRead: true,
      }),
    );
    return Item as StoredCode | undefined;
  }

  /** Eventually consistent: every change returns the tournament as changed, so nothing reads its own write. */
  async find(tournamentId: string, consistent = false): Promise<StoredTournament | undefined> {
    const { Item } = await this.client.send(
      new GetCommand({ TableName: this.tables.tournaments, Key: { tournamentId }, ConsistentRead: consistent }),
    );
    return Item === undefined ? undefined : StoredTournamentSchema.parse(Item);
  }

  async replace(tournament: StoredTournament, expectedVersion: number, discarded?: DiscardedScores): Promise<boolean> {
    return this.replaceWith(tournament, expectedVersion, discarded === undefined ? [] : this.discard(tournament.tournamentId, discarded));
  }

  async addAdministrator(tournament: StoredTournament, expectedVersion: number, subject: string): Promise<boolean> {
    const Item = administrationKey(subject, tournament.tournamentId);
    return this.replaceWith(tournament, expectedVersion, [{ Put: { TableName: this.tables.scoring, Item } }]);
  }

  async removeAdministrator(tournament: StoredTournament, expectedVersion: number, subject: string): Promise<boolean> {
    return this.replaceWith(tournament, expectedVersion, [this.deleteAdministration(subject, tournament.tournamentId)]);
  }

  private deleteAdministration(subject: string, tournamentId: string) {
    return { Delete: { TableName: this.tables.scoring, Key: administrationKey(subject, tournamentId) } };
  }

  async forgetAdministration(tournamentId: string, subject: string): Promise<void> {
    await this.client.send(new DeleteCommand(this.deleteAdministration(subject, tournamentId).Delete));
  }

  async addRegistration(tournament: StoredTournament, expectedVersion: number, subject: string): Promise<boolean> {
    const Item = registrationKey(subject, tournament.tournamentId);
    return this.replaceWith(tournament, expectedVersion, [{ Put: { TableName: this.tables.scoring, Item } }]);
  }

  async removeRegistration(tournament: StoredTournament, expectedVersion: number, subject: string): Promise<boolean> {
    const Key = registrationKey(subject, tournament.tournamentId);
    return this.replaceWith(tournament, expectedVersion, [{ Delete: { TableName: this.tables.scoring, Key } }]);
  }

  async forgetRegistration(tournamentId: string, subject: string): Promise<void> {
    await this.client.send(new DeleteCommand({ TableName: this.tables.scoring, Key: registrationKey(subject, tournamentId) }));
  }

  async findIdsByRegistrant(subject: string): Promise<string[]> {
    return this.notedIds(registrantPartition(subject));
  }

  async findIdsByAdministrator(subject: string): Promise<string[]> {
    return this.notedIds(administratorPartition(subject));
  }

  /** The tournaments with a note under one person's partition. */
  private async notedIds(partition: string): Promise<string[]> {
    const ids: string[] = [];
    let start: Record<string, unknown> | undefined;
    do {
      const { Items = [], LastEvaluatedKey } = await this.client.send(
        new QueryCommand({
          TableName: this.tables.scoring,
          KeyConditionExpression: 'tournamentId = :partition',
          ExpressionAttributeValues: { ':partition': partition },
          ConsistentRead: true,
          ...(start !== undefined && { ExclusiveStartKey: start }),
        }),
      );
      ids.push(...Items.map((item) => item.itemKey as string));
      start = LastEvaluatedKey;
    } while (start !== undefined);
    return ids;
  }

  /** Replaces a tournament if its version is still `expectedVersion`, with any other writes: all of it or none. */
  private async replaceWith(tournament: StoredTournament, expectedVersion: number, others: TransactItems): Promise<boolean> {
    const put = replaceInput(this.tables.tournaments, tournament, expectedVersion);
    try {
      if (others.length === 0) {
        // Half the cost of a transaction, and nearly every change.
        await this.client.send(new PutCommand(put));
      } else {
        await this.client.send(new TransactWriteCommand({ TransactItems: [{ Put: put }, ...others] }));
      }
      return true;
    } catch (error) {
      // A conflict: a board was being saved at that moment, so the version is about to change.
      if (
        error instanceof ConditionalCheckFailedException ||
        error instanceof TransactionConflictException ||
        lostToAnotherWrite(error)
      ) {
        return false;
      }
      throw error;
    }
  }

  /** A match's scores deleted, and the board it was live on, if it was, left with none. */
  private discard(tournamentId: string, { matchIndex, board }: DiscardedScores) {
    const scores = { Delete: { TableName: this.tables.scoring, Key: { tournamentId, itemKey: matchKey(matchIndex) } } };
    if (board === undefined) return [scores];
    return [
      scores,
      {
        Update: {
          TableName: this.tables.scoring,
          Key: { tournamentId, itemKey: boardKey(board) },
          UpdateExpression: 'REMOVE #live',
          ExpressionAttributeNames: { '#live': 'live' },
        },
      },
    ];
  }

  async boards(tournamentId: string): Promise<BoardStatus[]> {
    // At most 8 small items: always one page.
    const { Items = [] } = await this.client.send(
      new QueryCommand({
        TableName: this.tables.scoring,
        KeyConditionExpression: 'tournamentId = :tournamentId AND begins_with(itemKey, :boards)',
        ExpressionAttributeValues: { ':tournamentId': tournamentId, ':boards': BOARD_PREFIX },
      }),
    );
    return Items.map(toBoardStatus);
  }

  async deleteScores(tournamentId: string): Promise<void> {
    let start: Record<string, unknown> | undefined;
    do {
      const { Items = [], LastEvaluatedKey } = await this.client.send(
        new QueryCommand({
          TableName: this.tables.scoring,
          KeyConditionExpression: 'tournamentId = :tournamentId',
          ExpressionAttributeValues: { ':tournamentId': tournamentId },
          ProjectionExpression: 'tournamentId, itemKey',
          ConsistentRead: true,
          ...(start !== undefined && { ExclusiveStartKey: start }),
        }),
      );
      for (let i = 0; i < Items.length; i += BATCH_SIZE) {
        await this.deleteBatch(Items.slice(i, i + BATCH_SIZE).map((Key) => ({ DeleteRequest: { Key } })));
      }
      start = LastEvaluatedKey;
    } while (start !== undefined);
  }

  /** DynamoDB hands back what it had no throughput for: sent again after a longer wait each time, then given up on. */
  private async deleteBatch(requests: DeleteRequests): Promise<void> {
    let left = requests;
    for (const pause of [0, ...BATCH_PAUSES_MS]) {
      await wait(pause);
      const { UnprocessedItems } = await this.client.send(
        new BatchWriteCommand({ RequestItems: { [this.tables.scoring]: left } }),
      );
      left = UnprocessedItems?.[this.tables.scoring] ?? [];
      if (left.length === 0) return;
    }
    throw new Error(`${left.length} tournament scoring items couldn't be deleted yet`);
  }

  /** Already deleted (by a resend, say) counts as done, and doesn't take it off the venue's count again. */
  async delete(tournament: StoredTournament): Promise<void> {
    try {
      await this.client.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Delete: {
              TableName: this.tables.tournaments,
              Key: { tournamentId: tournament.tournamentId },
              ConditionExpression: 'attribute_exists(#tournamentId)',
              ExpressionAttributeNames: { '#tournamentId': 'tournamentId' },
            },
          },
          {
            Update: {
              TableName: this.tables.venues,
              Key: { scope: VENUE_SCOPE, venueKey: tournament.venueKey },
              UpdateExpression: 'ADD tournamentCount :minusOne',
              ConditionExpression: 'attribute_exists(venueKey)',
              ExpressionAttributeValues: { ':minusOne': -1 },
            },
          },
          ...administratorsOf(tournament).map(({ subject }) => this.deleteAdministration(subject, tournament.tournamentId)),
        ],
      }),
      );
    } catch (error) {
      if (!conditionFailed(error, 0)) {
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

  async findIdsByCreator(subject: string): Promise<string[]> {
    const ids: string[] = [];
    let start: Record<string, unknown> | undefined;
    do {
      const { Items = [], LastEvaluatedKey } = await this.client.send(
        new QueryCommand({
          TableName: this.tables.tournaments,
          IndexName: BY_CREATOR_INDEX,
          KeyConditionExpression: 'creatorSubject = :subject',
          ExpressionAttributeValues: { ':subject': subject },
          ...(start !== undefined && { ExclusiveStartKey: start }),
        }),
      );
      ids.push(...Items.map((item) => item.tournamentId as string));
      start = LastEvaluatedKey;
    } while (start !== undefined);
    return ids;
  }

  async findVenue(venueKey: string): Promise<Venue | undefined> {
    const { Item } = await this.client.send(
      new GetCommand({ TableName: this.tables.venues, Key: { scope: VENUE_SCOPE, venueKey } }),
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
          TableName: this.tables.venues,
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
        TableName: this.tables.tournaments,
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

/** Stores a tournament in place of version `expectedVersion`: alone, or as part of a transaction. */
export function replaceInput(tableName: string, tournament: StoredTournament, expectedVersion: number) {
  return {
    TableName: tableName,
    Item: toItem(tournament),
    ConditionExpression: '#version = :expected',
    ExpressionAttributeNames: { '#version': 'version' },
    ExpressionAttributeValues: { ':expected': expectedVersion },
  };
}

/** A transaction cancelled only because of other writes: by its conditions, or by one to the same items at once. */
export function lostToAnotherWrite(error: unknown): boolean {
  if (!(error instanceof TransactionCanceledException)) return false;
  const codes = (error.CancellationReasons ?? []).map((reason) => reason.Code).filter((code) => code !== 'None');
  return codes.length > 0 && codes.every((code) => code === 'ConditionalCheckFailed' || code === 'TransactionConflict');
}

/** The stored item: the tournament, and its place in the lists, which is only for the indexes. */
function toItem(tournament: StoredTournament) {
  return { ...tournament, startOrder: startOrder(tournament) };
}

/** A transaction cancelled by the condition of the item at `index`. The first is the tournament's. */
function conditionFailed(error: unknown, index: number): boolean {
  return error instanceof TransactionCanceledException && error.CancellationReasons?.[index]?.Code === 'ConditionalCheckFailed';
}
