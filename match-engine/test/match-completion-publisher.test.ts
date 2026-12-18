import { readFileSync } from 'node:fs';
import { SendMessageCommand } from '@aws-sdk/client-sqs';
import { describe, expect, it } from 'vitest';
// The consumer's own schema: this is the shared message contract, checked from the producer's side.
import { MatchStateSchema as ConsumerSchema } from '../../match-completion-service/src/match-state';
import { MESSAGE_GROUP_ID, SqsMatchCompletionPublisher } from '../src/match-completion-publisher';
import { type MatchState, MatchStateSchema } from '@dartsy/shared/match-state';
import { storedMatch } from './fakes';

const QUEUE_URL = 'http://elasticmq:9324/000000000000/match-completion-queue.fifo';

/** The message match-completion-service's handler tests are written against. */
const CONSUMER_FIXTURE: Record<string, any> = JSON.parse(
  readFileSync(new URL('../../match-completion-service/test/fixtures/producer-message.json', import.meta.url), 'utf8'),
);

class FakeSqs {
  readonly sent: SendMessageCommand[] = [];
  failWith: Error | undefined;

  async send(command: SendMessageCommand): Promise<object> {
    if (this.failWith) {
      throw this.failWith;
    }
    this.sent.push(command);
    return {};
  }
}

function completedMatch(): MatchState {
  return storedMatch((json) => {
    json.matchId = 'match-123';
    json.matchStatus = 'COMPLETED';
    json.initiatorUserMatchState.legsWon = 2;
    json.challengedUserMatchState.legsWon = 1;
  });
}

function publisherWith(sqs: FakeSqs) {
  return new SqsMatchCompletionPublisher(sqs as never, QUEUE_URL);
}

describe('SqsMatchCompletionPublisher', () => {
  it('sends the match to the FIFO queue with the shared group and the matchId as deduplication ID', async () => {
    const sqs = new FakeSqs();

    await publisherWith(sqs).publishMatchComplete(completedMatch());

    expect(sqs.sent).toHaveLength(1);
    const input = sqs.sent[0]!.input;
    expect(input.QueueUrl).toBe(QUEUE_URL);
    expect(input.MessageGroupId).toBe('match-completion');
    expect(input.MessageDeduplicationId).toBe('match-123');
    expect(JSON.parse(input.MessageBody!)).toMatchObject({
      matchId: 'match-123',
      matchStatus: 'COMPLETED',
      gameMode: 'LOCAL',
      initialStartingScore: 501,
      initiatorUserMatchState: { subject: 'alice', legsWon: 2 },
      challengedUserMatchState: { subject: 'user2_subject', legsWon: 1 },
    });
  });

  it('uses one message group for every match', () => {
    expect(MESSAGE_GROUP_ID).toBe('match-completion');
  });

  it('sends a match with no matchId without a deduplication ID', async () => {
    const sqs = new FakeSqs();
    const noId = completedMatch();
    noId.matchId = null;

    await publisherWith(sqs).publishMatchComplete(noId);

    expect(sqs.sent[0]!.input.MessageDeduplicationId).toBeUndefined();
  });

  it('throws when SQS is unavailable, so the score update fails and the UI sends it again', async () => {
    const sqs = new FakeSqs();
    sqs.failWith = new Error('queue unavailable');

    await expect(publisherWith(sqs).publishMatchComplete(completedMatch())).rejects.toThrow('queue unavailable');
  });

  describe("contract with match-completion-service's schema", () => {
    // The consumer's fixture describes a REMOTE match; a LOCAL one is the only kind this service now publishes.
    const localFixture = { ...CONSUMER_FIXTURE, gameMode: 'LOCAL' };

    it("the consumer's fixture is a message this service can produce, with the same keys", () => {
      const asProduced = MatchStateSchema.parse(localFixture);

      expect(Object.keys(asProduced).sort()).toEqual(Object.keys(CONSUMER_FIXTURE).sort());
      expect(Object.keys(asProduced.initiatorUserMatchState).sort()).toEqual(
        Object.keys(CONSUMER_FIXTURE.initiatorUserMatchState).sort(),
      );
    });

    it('the published body reads, with the consumer schema, exactly as the fixture does', async () => {
      const sqs = new FakeSqs();

      await publisherWith(sqs).publishMatchComplete(MatchStateSchema.parse(localFixture));

      const published = ConsumerSchema.parse(JSON.parse(sqs.sent[0]!.input.MessageBody!));
      expect(published).toEqual(ConsumerSchema.parse(localFixture));
      // Guard against both sides defaulting a renamed field to 0: the values the consumer uses are really there.
      expect(published.initiatorUserMatchState.totalMatchScore).toBe(1503);
      expect(published.challengedUserMatchState.totalMatchDartsThrown).toBe(48);
    });
  });
});
