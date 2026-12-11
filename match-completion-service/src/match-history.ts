import type { PutCommandInput } from '@aws-sdk/lib-dynamodb';
import { logger } from './config';
import { isInitiatorWinner } from './match-completion';
import type { Leg, MatchState, UserMatchState } from './match-state';

/*
 * The match history (spec: game-history): one item per completed match, for the player who started it, which
 * match-engine lists and shows (match-engine/src/match-history.ts reads what's written here).
 *
 * The item: idpSubject and matchId (the table's key), completedAt (its index's sort key), summary (all the list shows:
 * the index projects only this, and can never be changed, so anything new for the list goes inside it), legs, and
 * version (of this shape).
 */

/** One player's totals for the match. */
export interface HistoryPlayer {
  name: string | null;
  location: string | null;
  legsWon: number;
  highestCheckout: number;
  bestLeg: number;
  oneHundredAndEightyCount: number;
  oneHundredAndFortyCount: number;
  oneHundredCount: number;
  totalMatchScore: number;
  totalMatchDartsThrown: number;
  firstNineScore: number;
  firstNineDartsThrown: number;
}

export interface MatchSummary {
  initialStartingScore: number;
  totalLegs: number;
  /** Whether the player (who started the match) won it. */
  won: boolean;
  opponentIsBot: boolean;
  player: HistoryPlayer;
  opponent: HistoryPlayer;
}

export interface MatchHistoryItem {
  idpSubject: string;
  matchId: string;
  /** ISO-8601, UTC: sorts as text in time order. */
  completedAt: string;
  summary: MatchSummary;
  legs: Leg[];
  version: typeof ITEM_VERSION;
}

const ITEM_VERSION = 1;

/** A bot opponent's subject, as the UI sets it (ui/src/lib/bot/index.ts). */
const BOT_SUBJECT_PREFIX = 'bot:';

/** The match history table, write only. */
export interface MatchHistoryRepository {
  /** Stores the item unless the user already has this match. Returns false, changing nothing, if they had. */
  save(item: MatchHistoryItem): Promise<boolean>;
}

/**
 * When the match was completed: when match-engine sent it, from the message's SentTimestamp (epoch milliseconds).
 * `now` if there's none, as when the local poller can't read one.
 */
export function completedAt(sentTimestamp: string | undefined, now: () => Date): string {
  const sent = Number(sentTimestamp);
  return new Date(Number.isFinite(sent) && sent > 0 ? sent : now().getTime()).toISOString();
}

/** The history item for the match's initiator. Undefined for a match with no matchId, which can't be kept. */
export function toHistoryItem(matchState: MatchState, completed: string): MatchHistoryItem | undefined {
  if (matchState.matchId == null) {
    return undefined;
  }
  const opponent = matchState.challengedUserMatchState;
  return {
    idpSubject: matchState.initiatorUserMatchState.subject,
    matchId: matchState.matchId,
    completedAt: completed,
    summary: {
      initialStartingScore: matchState.initialStartingScore,
      totalLegs: matchState.totalLegs,
      won: isInitiatorWinner(matchState),
      opponentIsBot: opponent.subject?.startsWith(BOT_SUBJECT_PREFIX) ?? false,
      player: historyPlayer(matchState.initiatorUserMatchState),
      opponent: historyPlayer(opponent),
    },
    legs: matchState.legs,
    version: ITEM_VERSION,
  };
}

/** Exactly the fields the history keeps, so nothing else in the message (such as the subject) is stored. */
function historyPlayer(player: UserMatchState): HistoryPlayer {
  return {
    name: player.name,
    location: player.location,
    legsWon: player.legsWon,
    highestCheckout: player.highestCheckout,
    bestLeg: player.bestLeg,
    oneHundredAndEightyCount: player.oneHundredAndEightyCount,
    oneHundredAndFortyCount: player.oneHundredAndFortyCount,
    oneHundredCount: player.oneHundredCount,
    totalMatchScore: player.totalMatchScore,
    totalMatchDartsThrown: player.totalMatchDartsThrown,
    firstNineScore: player.firstNineScore,
    firstNineDartsThrown: player.firstNineDartsThrown,
  };
}

/**
 * The put DynamoDbMatchHistoryRepository sends. Only if the item isn't there: the same match can arrive again (an SQS
 * retry, or match-engine publishing it again after the queue's 5-minute deduplication), and the first write wins, so a
 * match's completedAt, and its place in the list, never move.
 */
export function putHistoryInput(tableName: string, item: MatchHistoryItem): PutCommandInput {
  return {
    TableName: tableName,
    Item: item,
    ConditionExpression: 'attribute_not_exists(#matchId)',
    ExpressionAttributeNames: { '#matchId': 'matchId' },
  };
}

/**
 * Keeps the completed match in its initiator's history, as the lifetime stats count only the initiator: in a LOCAL
 * match the opponent is a guest or a bot, with no account. Safe to repeat.
 */
export async function persistMatchHistory(
  matchState: MatchState,
  completed: string,
  repository: MatchHistoryRepository,
): Promise<void> {
  const item = toHistoryItem(matchState, completed);
  if (item === undefined) {
    logger.warn('Match has no matchId; not kept in the match history');
    return;
  }
  const added = await repository.save(item);
  logger.info(
    added
      ? `Match ${item.matchId} added to the history of user ${item.idpSubject}`
      : `Match ${item.matchId} already in the history of user ${item.idpSubject}; skipping`,
    { matchId: item.matchId, subject: item.idpSubject, legs: item.legs.length },
  );
}
