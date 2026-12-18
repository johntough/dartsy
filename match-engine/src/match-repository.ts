import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import { type DynamoDBDocumentClient, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { type Clock, systemClock } from './config';
import type { MatchRepository } from './match-service';
import { type MatchState, MatchStateSchema, type MatchStatus, legsPlayed } from '@dartsy/shared/match-state';

/** How long a match is kept after its last save: long enough to finish a match, then to restore its result screen. */
export const ACTIVE_TTL_SECONDS = 24 * 60 * 60;
export const FINISHED_TTL_SECONDS = 60 * 60;

/**
 * The "matches" table, keyed by matchId. Each item is { matchId, matchStatus, legsPlayed, state, expiresAt }:
 * - state is the MatchState as a JSON string, always read and written whole;
 * - matchStatus and legsPlayed are copied from the state, for the save condition (and debugging);
 * - expiresAt (epoch seconds) is the table's TTL attribute. Every save pushes it forward, so a match only expires once
 *   nobody has saved it for the TTL.
 */
export class DynamoDbMatchRepository implements MatchRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
    private readonly clock: Clock = systemClock,
  ) {}

  /**
   * Strongly consistent, so a restore right after a save sees it. An expired match reads as absent: DynamoDB deletes
   * expired items in the background, usually within a few days, and returns them until then.
   */
  async findById(matchId: string): Promise<MatchState | undefined> {
    const { Item } = await this.client.send(
      new GetCommand({ TableName: this.tableName, Key: { matchId }, ConsistentRead: true }),
    );
    if (Item === undefined || this.isExpired(Item.expiresAt)) {
      return undefined;
    }
    try {
      return MatchStateSchema.parse(JSON.parse(Item.state as string));
    } catch (error) {
      throw new Error(`Stored state for match ${matchId} could not be read`, { cause: error });
    }
  }

  /**
   * A conditional put: a new match, or a stored one that isn't completed and has no more legs played than this. Items
   * saved before legsPlayed was stored pass on status alone (they expire within a day).
   */
  async save(matchState: MatchState): Promise<boolean> {
    try {
      await this.client.send(
        new PutCommand({
          TableName: this.tableName,
          Item: {
            matchId: matchState.matchId,
            matchStatus: matchState.matchStatus,
            legsPlayed: legsPlayed(matchState),
            state: JSON.stringify(matchState),
            expiresAt: this.nowSeconds() + ttlSecondsFor(matchState.matchStatus),
          },
          ConditionExpression:
            'attribute_not_exists(#matchId) OR ' +
            '(#matchStatus <> :completed AND (attribute_not_exists(#legsPlayed) OR #legsPlayed <= :legsPlayed))',
          ExpressionAttributeNames: {
            '#matchId': 'matchId',
            '#matchStatus': 'matchStatus',
            '#legsPlayed': 'legsPlayed',
          },
          ExpressionAttributeValues: { ':completed': 'COMPLETED', ':legsPlayed': legsPlayed(matchState) },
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

  private isExpired(expiresAt: unknown): boolean {
    return expiresAt !== undefined && expiresAt !== null && Number(expiresAt) <= this.nowSeconds();
  }

  private nowSeconds(): number {
    return Math.floor(this.clock().getTime() / 1000);
  }
}

export function ttlSecondsFor(status: MatchStatus): number {
  return status === 'COMPLETED' ? FINISHED_TTL_SECONDS : ACTIVE_TTL_SECONDS;
}
