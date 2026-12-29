import { ConditionalCheckFailedException, TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import {
  BatchGetCommand,
  type BatchGetCommandInput,
  type BatchGetCommandOutput,
  BatchWriteCommand,
  type DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
  type QueryCommandInput,
  TransactWriteCommand,
  type TransactWriteCommandInput,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { CODES_PARTITION, type StoredCode, codeKey, useCode } from '@dartsy/shared/creation-codes';
import { setTimeout as wait } from 'node:timers/promises';
import {
  type Administrator,
  type Invitation,
  type LeagueSummary,
  LeagueSummarySchema,
  type Listing,
  type PlayedDivision,
  type SeasonStatus,
  type StoredDivision,
  StoredDivisionSchema,
  type StoredLeague,
  StoredLeagueSchema,
  type StoredPlayOff,
  StoredPlayOffSchema,
  type StoredResult,
  StoredResultSchema,
  type StoredSeason,
  StoredSeasonSchema,
  listingOf,
  nameOrder,
  toSummary,
} from './league';
import type { CodeUse, LeagueRepository } from './league-service';

/*
 * dartsy-leagues (spec: leagues, Data model): partition key leagueId, sort key itemKey. A league's own item, its
 * administrators, seasons, divisions, results and play-offs are together under its ID. An address is under a partition key of its own, so that
 * storing it only if it isn't there makes it unique. So is what finds an invitation's league, under its code's hash. The
 * codes to create a league or season with are all under one partition key (spec: creation-codes, D6).
 *
 * Anything that changes two items is one transaction, whose conditions are the versions the change was made from.
 */

/** The leagues in each list, by name: only those that have gone live. */
export const BY_LISTING_INDEX = 'byListing';
/** The leagues someone runs, from their ADMIN# items. Keys only. */
export const BY_ADMINISTRATOR_INDEX = 'byAdministrator';

const LEAGUE_KEY = 'LEAGUE';
const ADDRESS_KEY = 'ADDRESS';
const INVITE_KEY = 'INVITE';
const SEASON_PREFIX = 'SEASON#';
const addressPartition = (address: string) => `ADDRESS#${address}`;
const invitePartition = (codeHash: string) => `INVITE#${codeHash}`;
const adminKey = (adminId: string) => `ADMIN#${adminId}`;
const seasonKey = (seasonId: string) => `${SEASON_PREFIX}${seasonId}#INFO`;
/** What a division's key and its results' start with, so that one Query reads them all. */
const divisionPrefix = (seasonId: string, division: number) => `${SEASON_PREFIX}${seasonId}#D${division}#`;
const divisionKey = (seasonId: string, division: number) => `${divisionPrefix(seasonId, division)}DIVISION`;
const resultKey = ({ seasonId, division, fixtureId }: StoredResult) => `${divisionPrefix(seasonId, division)}RESULT#${fixtureId}`;

/** Beside the divisions, as a play-off can be between two of them. */
const playOffPrefix = (seasonId: string) => `${SEASON_PREFIX}${seasonId}#PLAYOFF#`;
const playOffKey = ({ seasonId, playOffId }: StoredPlayOff) => `${playOffPrefix(seasonId)}${playOffId}`;

/** The most BatchWriteItem takes, and BatchGetItem. */
const WRITE_BATCH = 25;
const READ_BATCH = 100;
/** How long to leave the table when it hands back requests it had no throughput for. */
const THROTTLED_PAUSE_MS = 200;
const READ_ATTEMPTS = 5;
/** How often a transaction is tried, and the longest pause between, when another is changing the same item. */
const WRITE_ATTEMPTS = 5;
const CONFLICT_PAUSE_MS = 100;

type Write = NonNullable<TransactWriteCommandInput['TransactItems']>[number];

export class DynamoDbLeagueRepository implements LeagueRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async create(league: StoredLeague, code: CodeUse): Promise<'created' | 'idTaken' | 'codeRefused' | 'addressTaken'> {
    const { leagueId, administrators, addresses } = league;
    const lost = await this.transact([
      this.putNew(toItem(league)),
      this.useCode(code, leagueId),
      this.claimAddress(addresses[0]!, leagueId),
      ...administrators.map((administrator) => this.putNew(toAdminItem(leagueId, administrator))),
    ]);
    if (lost === undefined) return 'created';
    if (lost.includes(0)) return 'idTaken';
    return lost.includes(1) ? 'codeRefused' : 'addressTaken';
  }

  async findCode(codeHash: string): Promise<StoredCode | undefined> {
    return (await this.get(CODES_PARTITION, codeKey(codeHash), true)) as StoredCode | undefined;
  }

  async findIdByAddress(address: string): Promise<string | undefined> {
    const item = await this.get(addressPartition(address), ADDRESS_KEY, false);
    return item?.target as string | undefined;
  }

  async find(leagueId: string, consistent = false): Promise<StoredLeague | undefined> {
    const item = await this.get(leagueId, LEAGUE_KEY, consistent);
    return item && StoredLeagueSchema.parse(item);
  }

  async replace(league: StoredLeague, expectedVersion: number, newAddress?: string): Promise<'replaced' | 'stale' | 'addressTaken'> {
    const lost = await this.transact([
      this.putOver(toItem(league), expectedVersion),
      ...(newAddress === undefined ? [] : [this.claimAddress(newAddress, league.leagueId)]),
    ]);
    if (lost === undefined) return 'replaced';
    return lost.includes(0) ? 'stale' : 'addressTaken';
  }

  async list(listing: Listing): Promise<LeagueSummary[]> {
    const items = await this.queryAll({
      IndexName: BY_LISTING_INDEX,
      KeyConditionExpression: 'listing = :listing',
      ExpressionAttributeValues: { ':listing': listing },
    });
    return items.map((item) => LeagueSummarySchema.parse(item.summary));
  }

  async findByAdministrator(subject: string): Promise<StoredLeague[]> {
    const items = await this.queryAll({
      IndexName: BY_ADMINISTRATOR_INDEX,
      KeyConditionExpression: 'adminSubject = :subject',
      ExpressionAttributeValues: { ':subject': subject },
    });
    const keys = items.map(({ leagueId }) => ({ leagueId, itemKey: LEAGUE_KEY }));
    const leagues: StoredLeague[] = [];
    for (let i = 0; i < keys.length; i += READ_BATCH) {
      const found = await this.getBatch(keys.slice(i, i + READ_BATCH));
      leagues.push(...found.map((item) => StoredLeagueSchema.parse(item)));
    }
    return leagues;
  }

  async findSeason(leagueId: string, seasonId: string, consistent = false): Promise<StoredSeason | undefined> {
    const item = await this.get(leagueId, seasonKey(seasonId), consistent);
    return item && StoredSeasonSchema.parse(item);
  }

  async findDivision(leagueId: string, seasonId: string, division: number, consistent = false): Promise<StoredDivision | undefined> {
    const item = await this.get(leagueId, divisionKey(seasonId, division), consistent);
    return item && StoredDivisionSchema.parse(item);
  }

  async findPlayedDivision(leagueId: string, seasonId: string, division: number, consistent = false): Promise<PlayedDivision | undefined> {
    const items = await this.queryAll({
      KeyConditionExpression: 'leagueId = :leagueId AND begins_with(itemKey, :prefix)',
      ExpressionAttributeValues: { ':leagueId': leagueId, ':prefix': divisionPrefix(seasonId, division) },
      ConsistentRead: consistent,
    });
    const key = divisionKey(seasonId, division);
    const stored = items.find((item) => item.itemKey === key);
    if (stored === undefined) return undefined;
    return {
      division: StoredDivisionSchema.parse(stored),
      results: items.filter((item) => item !== stored).map((item) => StoredResultSchema.parse(item)),
    };
  }

  async createSeason(
    league: StoredLeague,
    expectedVersion: number,
    season: StoredSeason,
    divisions: StoredDivision[],
    code?: CodeUse,
  ): Promise<'created' | 'stale' | 'codeRefused'> {
    const lost = await this.transact([
      this.putOver(toItem(league), expectedVersion),
      ...(code === undefined ? [] : [this.useCode(code, `${season.leagueId}/${season.seasonId}`)]),
      this.putNew(toSeasonItem(season)),
      ...divisions.map((division) => this.putNew(toDivisionItem(division))),
    ]);
    if (lost === undefined) return 'created';
    return code !== undefined && lost.includes(1) && !lost.includes(0) ? 'codeRefused' : 'stale';
  }

  async replaceSeason(league: StoredLeague, expectedVersion: number, season: StoredSeason, expectedSeasonVersion: number): Promise<boolean> {
    const lost = await this.transact([
      this.putOver(toItem(league), expectedVersion),
      this.putOver(toSeasonItem(season), expectedSeasonVersion),
    ]);
    return lost === undefined;
  }

  /**
   * The divisions go after the transaction, one at a time: together they could be more than the table's write cap. Once
   * the season is gone nothing can reach them, so any left by an interruption do no harm, and go with the league.
   */
  async deleteSeason(league: StoredLeague, expectedVersion: number, season: StoredSeason): Promise<boolean> {
    const { leagueId, seasonId } = season;
    const lost = await this.transact([
      this.putOver(toItem(league), expectedVersion),
      this.deleteAt({ leagueId, itemKey: seasonKey(seasonId) }, season.version),
    ]);
    if (lost !== undefined) return false;
    for (const index of season.fixtureCounts.keys()) {
      await this.deleteBatch([{ leagueId, itemKey: divisionKey(seasonId, index + 1) }]);
    }
    return true;
  }

  /** The season's version goes up too, so that it can't go live on a count that has just changed. */
  async saveFixtures(division: StoredDivision, expectedVersion: number, status: SeasonStatus): Promise<boolean> {
    const lost = await this.transact([
      this.putOver(toDivisionItem(division), expectedVersion),
      {
        Update: {
          TableName: this.tableName,
          Key: { leagueId: division.leagueId, itemKey: seasonKey(division.seasonId) },
          UpdateExpression: `SET fixtureCounts[${division.division - 1}] = :count ADD version :one`,
          ConditionExpression: '#status = :status',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: { ':count': division.fixtures.length, ':one': 1, ':status': status },
        },
      },
    ]);
    return lost === undefined;
  }

  async saveResult(result: StoredResult, expectedChangeId: string | null): Promise<boolean> {
    const Item = { ...result, itemKey: resultKey(result) };
    const lost = await this.transact([
      expectedChangeId === null ? this.putNew(Item) : { Put: { TableName: this.tableName, Item, ...isChange(expectedChangeId) } },
      this.countResults(result, expectedChangeId === null ? 1 : 0),
    ]);
    return lost === undefined;
  }

  async clearResult(result: StoredResult): Promise<boolean> {
    const Key = { leagueId: result.leagueId, itemKey: resultKey(result) };
    const lost = await this.transact([
      { Delete: { TableName: this.tableName, Key, ...isChange(result.changeId) } },
      this.countResults(result, -1),
    ]);
    return lost === undefined;
  }

  /** The season's version goes up too, so that it can't finish, or go back to a draft, on a count that has just changed. */
  private countResults({ leagueId, seasonId }: StoredResult, change: number): Write {
    return {
      Update: {
        TableName: this.tableName,
        Key: { leagueId, itemKey: seasonKey(seasonId) },
        UpdateExpression: 'ADD resultCount :change, version :one',
        ConditionExpression: '#status = :live',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: { ':change': change, ':one': 1, ':live': 'live' },
      },
    };
  }

  async findPlayOffs(leagueId: string, seasonId: string, consistent = false): Promise<StoredPlayOff[]> {
    const items = await this.queryAll({
      KeyConditionExpression: 'leagueId = :leagueId AND begins_with(itemKey, :prefix)',
      ExpressionAttributeValues: { ':leagueId': leagueId, ':prefix': playOffPrefix(seasonId) },
      ConsistentRead: consistent,
    });
    return items.map((item) => StoredPlayOffSchema.parse(item));
  }

  async savePlayOff(playOff: StoredPlayOff, expectedChangeId: string | null): Promise<boolean> {
    const Item = { ...playOff, itemKey: playOffKey(playOff) };
    const lost = await this.transact([
      expectedChangeId === null ? this.putNew(Item) : { Put: { TableName: this.tableName, Item, ...isChange(expectedChangeId) } },
      this.whileFinished(playOff),
    ]);
    return lost === undefined;
  }

  async deletePlayOff(playOff: StoredPlayOff): Promise<boolean> {
    const Key = { leagueId: playOff.leagueId, itemKey: playOffKey(playOff) };
    const lost = await this.transact([
      { Delete: { TableName: this.tableName, Key, ...isChange(playOff.changeId) } },
      this.whileFinished(playOff),
    ]);
    return lost === undefined;
  }

  /** The season's version goes up, so that it can't be reopened at the same moment. */
  private whileFinished({ leagueId, seasonId }: StoredPlayOff): Write {
    return {
      Update: {
        TableName: this.tableName,
        Key: { leagueId, itemKey: seasonKey(seasonId) },
        UpdateExpression: 'ADD version :one',
        ConditionExpression: '#status = :complete',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: { ':one': 1, ':complete': 'complete' },
      },
    };
  }

  async replaceTeams(league: StoredLeague, expectedVersion: number, division: StoredDivision, expectedDivisionVersion: number): Promise<boolean> {
    const lost = await this.transact([
      this.putOver(toItem(league), expectedVersion),
      this.putOver(toDivisionItem(division), expectedDivisionVersion),
    ]);
    return lost === undefined;
  }

  async findIdByInvitation(codeHash: string): Promise<string | undefined> {
    const item = await this.get(invitePartition(codeHash), INVITE_KEY, true);
    return item?.target as string | undefined;
  }

  /**
   * What finds it goes by itself once it has expired: the table's TTL is on expiresAt, in seconds. It's left there when
   * it's used, so that a resend of the request that used it still finds the league.
   */
  async addInvitation(league: StoredLeague, expectedVersion: number, { codeHash, expiresAt }: Invitation): Promise<boolean> {
    return this.replaceWith(league, expectedVersion, [
      this.putNew({
        leagueId: invitePartition(codeHash),
        itemKey: INVITE_KEY,
        target: league.leagueId,
        expiresAt: Math.floor(Date.parse(expiresAt) / 1000),
      }),
    ]);
  }

  async removeInvitation(league: StoredLeague, expectedVersion: number, invitation: Invitation): Promise<boolean> {
    return this.replaceWith(league, expectedVersion, [this.deleteKey(inviteKeyOf(invitation))]);
  }

  async addAdministrator(league: StoredLeague, expectedVersion: number, administrator: Administrator): Promise<boolean> {
    return this.replaceWith(league, expectedVersion, [this.putNew(toAdminItem(league.leagueId, administrator))]);
  }

  async removeAdministrator(league: StoredLeague, expectedVersion: number, { adminId }: Administrator): Promise<boolean> {
    return this.replaceWith(league, expectedVersion, [
      this.deleteKey({ leagueId: league.leagueId, itemKey: adminKey(adminId) }),
    ]);
  }

  private async replaceWith(league: StoredLeague, expectedVersion: number, writes: Write[]): Promise<boolean> {
    return (await this.transact([this.putOver(toItem(league), expectedVersion), ...writes])) === undefined;
  }

  /** Only results and play-offs have a changedBy. Their changeId stays, so a correction being made meanwhile is still accepted. */
  async replaceChangedBy(leagueId: string, name: string, replacement: string): Promise<void> {
    const results = await this.queryAll({
      KeyConditionExpression: 'leagueId = :leagueId AND begins_with(itemKey, :seasons)',
      FilterExpression: 'changedBy = :name',
      ExpressionAttributeValues: { ':leagueId': leagueId, ':seasons': SEASON_PREFIX, ':name': name },
      ProjectionExpression: 'leagueId, itemKey',
      ConsistentRead: true,
    });
    for (let i = 0; i < results.length; i += WRITE_BATCH) {
      await Promise.all(results.slice(i, i + WRITE_BATCH).map((key) => this.changeChangedBy(key, name, replacement)));
    }
  }

  private async changeChangedBy(Key: Record<string, unknown>, name: string, replacement: string): Promise<void> {
    try {
      await this.client.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key,
          UpdateExpression: 'SET changedBy = :replacement',
          ConditionExpression: 'changedBy = :name',
          ExpressionAttributeValues: { ':name': name, ':replacement': replacement },
        }),
      );
    } catch (error) {
      // Cleared, or changed by someone else, since it was read.
      if (!(error instanceof ConditionalCheckFailedException)) throw error;
    }
  }

  /** Seasons, and all that's in them. The administrators' items stay until the league goes, so they can still find it. */
  async deleteSomeContents(leagueId: string): Promise<boolean> {
    const { Items = [], LastEvaluatedKey } = await this.client.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: 'leagueId = :leagueId AND begins_with(itemKey, :seasons)',
        ExpressionAttributeValues: { ':leagueId': leagueId, ':seasons': SEASON_PREFIX },
        ProjectionExpression: 'leagueId, itemKey',
        ConsistentRead: true,
        Limit: WRITE_BATCH,
      }),
    );
    if (Items.length === 0) return false;
    const allDeleted = await this.deleteBatch(Items);
    return LastEvaluatedKey !== undefined || !allDeleted;
  }

  async delete(league: StoredLeague): Promise<boolean> {
    const { leagueId, administrators, addresses, invitations, version } = league;
    const lost = await this.transact([
      this.deleteAt({ leagueId, itemKey: LEAGUE_KEY }, version),
      ...administrators.map(({ adminId }) => this.deleteKey({ leagueId, itemKey: adminKey(adminId) })),
      ...addresses.map((address) => this.deleteKey({ leagueId: addressPartition(address), itemKey: ADDRESS_KEY })),
      ...invitations.map((invitation) => this.deleteKey(inviteKeyOf(invitation))),
    ]);
    return lost === undefined;
  }

  // --- Requests ---

  private async get(leagueId: string, itemKey: string, consistent: boolean) {
    const { Item } = await this.client.send(
      new GetCommand({ TableName: this.tableName, Key: { leagueId, itemKey }, ConsistentRead: consistent }),
    );
    return Item;
  }

  /** Every page of a query. */
  private async queryAll(query: Omit<QueryCommandInput, 'TableName'>): Promise<Record<string, unknown>[]> {
    const items: Record<string, unknown>[] = [];
    let start: Record<string, unknown> | undefined;
    do {
      const { Items = [], LastEvaluatedKey } = await this.client.send(
        new QueryCommand({ TableName: this.tableName, ...query, ...(start !== undefined && { ExclusiveStartKey: start }) }),
      );
      items.push(...Items);
      start = LastEvaluatedKey;
    } while (start !== undefined);
    return items;
  }

  /** DynamoDB hands back the keys it had no throughput for, or no room for in 16 MB: asked for again. */
  private async getBatch(keys: Record<string, unknown>[]): Promise<Record<string, unknown>[]> {
    const items: Record<string, unknown>[] = [];
    let requests: BatchGetCommandInput['RequestItems'] = { [this.tableName]: { Keys: keys } };
    for (let attempt = 0; attempt < READ_ATTEMPTS; attempt++) {
      if (attempt > 0) await wait(THROTTLED_PAUSE_MS);
      const found: BatchGetCommandOutput = await this.client.send(new BatchGetCommand({ RequestItems: requests }));
      const { Responses, UnprocessedKeys } = found;
      items.push(...(Responses?.[this.tableName] ?? []));
      if (UnprocessedKeys?.[this.tableName] === undefined) return items;
      requests = UnprocessedKeys;
    }
    throw new Error("Some leagues couldn't be read");
  }

  /** At most 25. False if DynamoDB had no throughput for some of them, after a pause. */
  private async deleteBatch(keys: Record<string, unknown>[]): Promise<boolean> {
    const { UnprocessedItems } = await this.client.send(
      new BatchWriteCommand({ RequestItems: { [this.tableName]: keys.map((Key) => ({ DeleteRequest: { Key } })) } }),
    );
    if (UnprocessedItems?.[this.tableName] === undefined) return true;
    await wait(THROTTLED_PAUSE_MS);
    return false;
  }

  /**
   * All of the writes, or none. Undefined once they're made. If other writes got there first, the places in the list of
   * the ones that lost. Anything else throws.
   *
   * DynamoDB also refuses a transaction for touching an item another is changing at that very moment, such as a season two
   * results are being counted on. That says nothing about the conditions, so it's tried again.
   */
  private async transact(writes: Write[]): Promise<number[] | undefined> {
    for (let attempt = 1; ; attempt++) {
      try {
        await this.client.send(new TransactWriteCommand({ TransactItems: writes }));
        return undefined;
      } catch (error) {
        if (!(error instanceof TransactionCanceledException)) throw error;
        const codes = (error.CancellationReasons ?? []).map((reason) => reason.Code ?? 'None');
        const lost = [...codes.keys()].filter((index) => codes[index] !== 'None');
        const isLoss = (index: number) => codes[index] === 'ConditionalCheckFailed' || codes[index] === 'TransactionConflict';
        if (lost.length === 0 || !lost.every(isLoss)) throw error;
        if (codes.includes('ConditionalCheckFailed') || attempt === WRITE_ATTEMPTS) return lost;
      }
      await wait(Math.random() * CONFLICT_PAUSE_MS);
    }
  }

  private putNew(item: Record<string, unknown>): Write {
    return { Put: { TableName: this.tableName, Item: item, ConditionExpression: 'attribute_not_exists(itemKey)' } };
  }

  private useCode({ codeHash, usedAt }: CodeUse, usedFor: string): Write {
    const Key = { leagueId: CODES_PARTITION, itemKey: codeKey(codeHash) };
    return { Update: { TableName: this.tableName, Key, ...useCode(usedFor, usedAt) } };
  }

  private claimAddress(address: string, leagueId: string): Write {
    return this.putNew({ leagueId: addressPartition(address), itemKey: ADDRESS_KEY, target: leagueId });
  }

  private putOver(item: Record<string, unknown>, expectedVersion: number): Write {
    return { Put: { TableName: this.tableName, Item: item, ...isAt(expectedVersion) } };
  }

  private deleteAt(key: Record<string, unknown>, expectedVersion: number): Write {
    return { Delete: { TableName: this.tableName, Key: key, ...isAt(expectedVersion) } };
  }

  private deleteKey(key: Record<string, unknown>): Write {
    return { Delete: { TableName: this.tableName, Key: key } };
  }
}

const isAt = (version: number) => ({
  ConditionExpression: '#version = :expected',
  ExpressionAttributeNames: { '#version': 'version' },
  ExpressionAttributeValues: { ':expected': version },
});

const isChange = (changeId: string) => ({
  ConditionExpression: 'changeId = :expected',
  ExpressionAttributeValues: { ':expected': changeId },
});

const inviteKeyOf = ({ codeHash }: Invitation) => ({ leagueId: invitePartition(codeHash), itemKey: INVITE_KEY });

/** Only for finding someone's leagues: who may change one is on the league itself. */
const toAdminItem = (leagueId: string, { adminId, subject }: Administrator) => ({
  leagueId,
  itemKey: adminKey(adminId),
  adminSubject: subject,
});

/** The stored item: the league, and its place in the lists once it has gone live, which is only for the index. */
function toItem(league: StoredLeague) {
  const listing = listingOf(league);
  return {
    ...league,
    itemKey: LEAGUE_KEY,
    ...(listing !== undefined && { listing, nameOrder: nameOrder(league), summary: toSummary(league) }),
  };
}

const toSeasonItem = (season: StoredSeason) => ({ ...season, itemKey: seasonKey(season.seasonId) });

const toDivisionItem = (division: StoredDivision) => ({
  ...division,
  itemKey: divisionKey(division.seasonId, division.division),
});
