import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import { type DynamoDBDocumentClient, GetCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { legsPlayed } from '@dartsy/shared/match-state';
import { type BoardMatch, legsOf } from './board-match';
import type { BoardRepository, BoardWrite, PairedBoard, VisitsWrite } from './board-service';
import { type TournamentTables, lostToAnotherWrite, replaceInput } from './tournament-repository';
import { boardKey, matchKey, toBoardMatch, toPairedBoard } from './tournament-scoring-items';

/*
 * The devices' side of dartsy-tournament-scoring (tournament-scoring-items.ts). Everything a device writes is on
 * condition that its token is still the board's, so one that's unpaired during a request changes nothing.
 */
export class DynamoDbBoardRepository implements BoardRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tables: Pick<TournamentTables, 'tournaments' | 'scoring'>,
  ) {}

  async offerPairing(tournamentId: string, board: number, codeHash: string, expiresAt: string): Promise<void> {
    await this.client.send(
      new UpdateCommand({
        TableName: this.tables.scoring,
        Key: { tournamentId, itemKey: boardKey(board) },
        UpdateExpression: 'SET pairingCodeHash = :codeHash, pairingExpiresAt = :expiresAt',
        ExpressionAttributeValues: { ':codeHash': codeHash, ':expiresAt': expiresAt },
      }),
    );
  }

  /** One conditional write, so two devices can't both use a code. The old device's last-seen time goes with it. */
  async redeemPairing(tournamentId: string, board: number, codeHash: string, tokenHash: string, now: string): Promise<boolean> {
    return this.updateIf(
      new UpdateCommand({
        TableName: this.tables.scoring,
        Key: { tournamentId, itemKey: boardKey(board) },
        UpdateExpression:
          'SET tokenHash = :tokenHash, pairedAt = :now, lastSeenAt = :now REMOVE pairingCodeHash, pairingExpiresAt',
        ConditionExpression: 'pairingCodeHash = :codeHash AND pairingExpiresAt > :now',
        ExpressionAttributeValues: { ':tokenHash': tokenHash, ':codeHash': codeHash, ':now': now },
      }),
    );
  }

  async unpair(tournamentId: string, board: number): Promise<void> {
    // Conditional, or it would make an item for a board that has none.
    await this.updateIf(
      new UpdateCommand({
        TableName: this.tables.scoring,
        Key: { tournamentId, itemKey: boardKey(board) },
        UpdateExpression: 'REMOVE tokenHash, pairedAt, lastSeenAt, pairingCodeHash, pairingExpiresAt',
        ConditionExpression: 'attribute_exists(itemKey)',
      }),
    );
  }

  async findBoard(tournamentId: string, board: number): Promise<PairedBoard | undefined> {
    const item = await this.get(tournamentId, boardKey(board));
    return item === undefined ? undefined : toPairedBoard(item);
  }

  async seen(tournamentId: string, board: number, tokenHash: string, now: string): Promise<void> {
    await this.updateIf(
      new UpdateCommand({
        TableName: this.tables.scoring,
        Key: { tournamentId, itemKey: boardKey(board) },
        UpdateExpression: 'SET lastSeenAt = :now',
        ConditionExpression: 'tokenHash = :tokenHash',
        ExpressionAttributeValues: { ':tokenHash': tokenHash, ':now': now },
      }),
    );
  }

  async findMatch(tournamentId: string, matchIndex: number): Promise<BoardMatch | undefined> {
    const item = await this.get(tournamentId, matchKey(matchIndex));
    return item === undefined ? undefined : toBoardMatch(item);
  }

  async saveMatch({ tournamentId, tokenHash, now, match, isStart, tournament }: BoardWrite): Promise<boolean> {
    const { matchIndex, attempt, board } = match;
    const legs = legsPlayed(match.match);
    const live = match.status === 'live';
    try {
      await this.client.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: this.tables.scoring,
                Item: { ...match, legsPlayed: legs, tournamentId, itemKey: matchKey(matchIndex) },
                ...(!isStart && {
                  ConditionExpression: 'attempt = :attempt AND #status = :live AND legsPlayed <= :legs',
                  ExpressionAttributeNames: { '#status': 'status' },
                  ExpressionAttributeValues: { ':attempt': attempt, ':live': 'live', ':legs': legs },
                }),
              },
            },
            {
              Update: {
                TableName: this.tables.scoring,
                Key: { tournamentId, itemKey: boardKey(board) },
                UpdateExpression: live ? 'SET lastSeenAt = :now, #live = :live' : 'SET lastSeenAt = :now REMOVE #live',
                ConditionExpression: 'tokenHash = :tokenHash',
                ExpressionAttributeNames: { '#live': 'live' },
                ExpressionAttributeValues: {
                  ':now': now,
                  ':tokenHash': tokenHash,
                  ...(live && { ':live': { matchIndex, attempt, legs: legsOf(match) } }),
                },
              },
            },
            ...(tournament === undefined
              ? []
              : [{ Put: replaceInput(this.tables.tournaments, tournament, tournament.version - 1) }]),
          ],
        }),
      );
      return true;
    } catch (error) {
      if (lostToAnotherWrite(error)) return false;
      throw error;
    }
  }

  /**
   * Only into the match the board has live, so a late send from an earlier leg or an abandoned attempt changes nothing.
   * The leg-end save replaces `live` whole, which leaves the leg behind (tournament-live-viewing, D17).
   */
  async saveVisits({ tournamentId, board, tokenHash, matchIndex, attempt, legs, currentLeg }: VisitsWrite): Promise<boolean> {
    return this.updateIf(
      new UpdateCommand({
        TableName: this.tables.scoring,
        Key: { tournamentId, itemKey: boardKey(board) },
        UpdateExpression: 'SET #live.currentLeg = :currentLeg',
        ConditionExpression:
          'tokenHash = :tokenHash AND #live.matchIndex = :matchIndex AND #live.attempt = :attempt' +
          ' AND #live.legs.top = :top AND #live.legs.bottom = :bottom' +
          ' AND (attribute_not_exists(#live.currentLeg) OR #live.currentLeg.seq < :seq)',
        ExpressionAttributeNames: { '#live': 'live' },
        ExpressionAttributeValues: {
          ':currentLeg': currentLeg,
          ':tokenHash': tokenHash,
          ':matchIndex': matchIndex,
          ':attempt': attempt,
          ':top': legs.top,
          ':bottom': legs.bottom,
          ':seq': currentLeg.seq,
        },
      }),
    );
  }

  private async get(tournamentId: string, itemKey: string): Promise<Record<string, unknown> | undefined> {
    const { Item } = await this.client.send(
      new GetCommand({ TableName: this.tables.scoring, Key: { tournamentId, itemKey }, ConsistentRead: true }),
    );
    return Item;
  }

  /** False if the update's condition isn't met. */
  private async updateIf(update: UpdateCommand): Promise<boolean> {
    try {
      await this.client.send(update);
      return true;
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) return false;
      throw error;
    }
  }
}
