import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { logger } from '../src/config';
import {
  type MatchHistoryItem,
  completedAt,
  persistMatchHistory,
  putHistoryInput,
  toHistoryItem,
} from '../src/match-history';
import { type MatchState, MatchStateSchema } from '../src/match-state';
import { FakeMatchHistoryRepository } from './support/fake-match-history-repository';

/** match-engine's message (a 2-1 win for the initiator, with every leg), parsed, with optional changes. */
function producerMatch(change: (json: Record<string, any>) => void = () => {}): MatchState {
  const json = JSON.parse(readFileSync(new URL('./fixtures/producer-message.json', import.meta.url), 'utf8'));
  json.gameMode = 'LOCAL';
  change(json);
  return MatchStateSchema.parse(json);
}

const COMPLETED = '2026-12-10T18:30:00.000Z';

describe('completedAt', () => {
  const now = () => new Date('2026-12-11T09:00:00.000Z');

  it('is when the message was sent, in ISO-8601 UTC', () => {
    expect(completedAt(String(Date.parse(COMPLETED)), now)).toBe(COMPLETED);
    expect(completedAt('1', now)).toBe('1970-01-01T00:00:00.001Z');
  });

  it.each([
    ['missing', undefined],
    ['0, as the local poller sends when it has none', '0'],
    ['not a number', 'soon'],
    ['negative', '-5'],
  ])('is now when the sent time is %s', (_, sent) => {
    expect(completedAt(sent, now)).toBe('2026-12-11T09:00:00.000Z');
  });
});

describe('toHistoryItem', () => {
  it("is the initiator's item: their match, its summary and its legs", () => {
    const match = producerMatch();

    expect(toHistoryItem(match, COMPLETED)).toEqual<MatchHistoryItem>({
      idpSubject: 'initiator-sub',
      matchId: 'match-123',
      completedAt: COMPLETED,
      summary: {
        initialStartingScore: 501,
        totalLegs: 3,
        won: true,
        opponentIsBot: false,
        player: {
          name: 'Initiator',
          location: 'Leeds',
          legsWon: 2,
          highestCheckout: 120,
          bestLeg: 15,
          oneHundredAndEightyCount: 1,
          oneHundredAndFortyCount: 2,
          oneHundredCount: 3,
          totalMatchScore: 1503,
          totalMatchDartsThrown: 45,
          firstNineScore: 810,
          firstNineDartsThrown: 27,
        },
        opponent: {
          name: 'Challenged',
          location: 'York',
          legsWon: 1,
          highestCheckout: 80,
          bestLeg: 18,
          oneHundredAndEightyCount: 0,
          oneHundredAndFortyCount: 1,
          oneHundredCount: 4,
          totalMatchScore: 1300,
          totalMatchDartsThrown: 48,
          firstNineScore: 702,
          firstNineDartsThrown: 27,
        },
      },
      legs: match.legs,
      version: 1,
    });
    expect(match.legs).toHaveLength(3);
  });

  it('records a loss, as the stats do (a draw too)', () => {
    const lost = producerMatch((json) => (json.challengedUserMatchState.legsWon = 2));
    const drawn = producerMatch((json) => (json.challengedUserMatchState.legsWon = 2));
    drawn.initiatorUserMatchState.legsWon = 2;

    expect(toHistoryItem(lost, COMPLETED)?.summary.won).toBe(false);
    expect(toHistoryItem(drawn, COMPLETED)?.summary.won).toBe(false);
  });

  it.each([
    ['bot:3', true],
    ['bot:', true],
    ['user2_subject', false],
    ['robot:3', false],
    [null, false],
  ])('marks an opponent with subject %s as a bot: %s', (subject, isBot) => {
    const match = producerMatch((json) => (json.challengedUserMatchState.subject = subject));
    expect(toHistoryItem(match, COMPLETED)?.summary.opponentIsBot).toBe(isBot);
  });

  it('keeps no legs for a match from a UI before the match history', () => {
    expect(toHistoryItem(producerMatch((json) => delete json.legs), COMPLETED)?.legs).toEqual([]);
  });

  it('is undefined for a match with no matchId', () => {
    expect(toHistoryItem(producerMatch((json) => delete json.matchId), COMPLETED)).toBeUndefined();
    expect(toHistoryItem(producerMatch((json) => (json.matchId = null)), COMPLETED)).toBeUndefined();
  });
});

describe('putHistoryInput', () => {
  it('puts the item only if the user does not have the match yet', () => {
    const item = toHistoryItem(producerMatch(), COMPLETED)!;

    expect(putHistoryInput('match-history', item)).toEqual({
      TableName: 'match-history',
      Item: item,
      ConditionExpression: 'attribute_not_exists(#matchId)',
      ExpressionAttributeNames: { '#matchId': 'matchId' },
    });
  });
});

describe('persistMatchHistory', () => {
  let repository: FakeMatchHistoryRepository;

  beforeEach(() => {
    repository = new FakeMatchHistoryRepository();
  });

  it("stores the initiator's item", async () => {
    await persistMatchHistory(producerMatch(), COMPLETED, repository);

    expect(repository.items).toEqual([toHistoryItem(producerMatch(), COMPLETED)]);
  });

  it('keeps the first write of a match, when it arrives again later', async () => {
    const info = vi.spyOn(logger, 'info');
    await persistMatchHistory(producerMatch(), COMPLETED, repository);
    await persistMatchHistory(producerMatch(), '2026-12-10T18:40:00.000Z', repository);

    expect(repository.items.map((item) => item.completedAt)).toEqual([COMPLETED]);
    expect(info).toHaveBeenLastCalledWith(expect.stringContaining('already in the history'), expect.anything());
    info.mockRestore();
  });

  it('stores nothing for a match with no matchId, and warns', async () => {
    const warn = vi.spyOn(logger, 'warn');

    await persistMatchHistory(producerMatch((json) => delete json.matchId), COMPLETED, repository);

    expect(repository.items).toEqual([]);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('fails when the write does, so the message is retried', async () => {
    repository.save = async () => {
      throw new Error('dynamodb unavailable');
    };

    await expect(persistMatchHistory(producerMatch(), COMPLETED, repository)).rejects.toThrow('dynamodb unavailable');
  });
});
