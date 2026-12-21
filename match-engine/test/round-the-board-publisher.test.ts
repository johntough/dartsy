import { readFileSync } from 'node:fs';
import { SendMessageCommand } from '@aws-sdk/client-sqs';
import { describe, expect, it } from 'vitest';
// The consumer's own schema: this is the shared message contract, checked from the producer's side.
import {
  BEST_GAME_ID as CONSUMER_BEST_GAME_ID,
  RoundTheBoardMessageSchema as ConsumerSchema,
} from '../../match-completion-service/src/round-the-board';
import { Bobs27MessageSchema as ConsumerBobs27Schema, finalScore } from '../../match-completion-service/src/bobs-27';
import { Finish121MessageSchema as ConsumerFinish121Schema, readGame } from '../../match-completion-service/src/finish-121';
import {
  CricketMessageSchema as ConsumerCricketSchema,
  readGame as readCricketGame,
} from '../../match-completion-service/src/cricket';
import { type Bobs27Message, Bobs27Service, isFinishedGame } from '../src/bobs-27';
import { type CricketMessage, CricketService, isFinishedGame as isFinishedCricketGame } from '../src/cricket';
import { type Finish121Request, Finish121Service, isPossibleGame } from '../src/finish-121';
import { BEST_GAME_ID } from '../src/round-the-board-history';
import { type RoundTheBoardMessage, RoundTheBoardService } from '../src/round-the-board';
import { SqsRoundTheBoardPublisher } from '../src/round-the-board-publisher';

const QUEUE_URL = 'http://elasticmq:9324/000000000000/round-the-board-complete.fifo';

/** The message match-completion-service's tests are written against. */
const CONSUMER_FIXTURE: RoundTheBoardMessage = JSON.parse(
  readFileSync(
    new URL('../../match-completion-service/test/fixtures/round-the-board-message.json', import.meta.url),
    'utf8',
  ),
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

describe('SqsRoundTheBoardPublisher', () => {
  it("sends the game to the FIFO queue, grouped by player, with the gameId as deduplication ID", async () => {
    const sqs = new FakeSqs();

    await new SqsRoundTheBoardPublisher(sqs as never, QUEUE_URL).publishRoundTheBoardComplete(CONSUMER_FIXTURE);

    expect(sqs.sent).toHaveLength(1);
    const input = sqs.sent[0]!.input;
    expect(input.QueueUrl).toBe(QUEUE_URL);
    expect(input.MessageGroupId).toBe('player-sub');
    expect(input.MessageDeduplicationId).toBe('3f2b8c1e-6a4d-4e2b-9c7a-1d5e8f0a2b3c');
    expect(JSON.parse(input.MessageBody!)).toEqual(CONSUMER_FIXTURE);
  });

  it('throws when SQS is unavailable, so the request fails and the UI sends the game again', async () => {
    const sqs = new FakeSqs();
    sqs.failWith = new Error('queue unavailable');

    await expect(
      new SqsRoundTheBoardPublisher(sqs as never, QUEUE_URL).publishRoundTheBoardComplete(CONSUMER_FIXTURE),
    ).rejects.toThrow('queue unavailable');
  });

  it("contract: what the service publishes reads, with match-completion-service's schema, as the consumer's fixture", async () => {
    const sqs = new FakeSqs();
    const { idpSubject, ...request } = CONSUMER_FIXTURE;

    await new RoundTheBoardService(new SqsRoundTheBoardPublisher(sqs as never, QUEUE_URL)).complete(idpSubject, request);

    expect(ConsumerSchema.parse(JSON.parse(sqs.sent[0]!.input.MessageBody!))).toEqual(CONSUMER_FIXTURE);
  });
});

describe("Bob's 27, on the same queue", () => {
  const FIXTURE: Bobs27Message = JSON.parse(
    readFileSync(new URL('../../match-completion-service/test/fixtures/bobs-27-message.json', import.meta.url), 'utf8'),
  );

  it("contract: what the service publishes reads, with match-completion-service's schema, as the consumer's fixture", async () => {
    const sqs = new FakeSqs();
    const { idpSubject, gameId, hitsPerDouble } = FIXTURE;

    await new Bobs27Service(new SqsRoundTheBoardPublisher(sqs as never, QUEUE_URL)).complete(idpSubject, {
      gameId,
      hitsPerDouble,
    });

    const input = sqs.sent[0]!.input;
    expect(input).toMatchObject({ QueueUrl: QUEUE_URL, MessageGroupId: idpSubject, MessageDeduplicationId: gameId });
    expect(ConsumerBobs27Schema.parse(JSON.parse(input.MessageBody!))).toEqual(FIXTURE);
  });

  it('contract: both services agree on which games are finished', () => {
    // Every way to start: 0 to 3 hits in each of the first 7 rounds, where a game can first bust.
    for (let n = 0; n < 4 ** 7; n++) {
      const hits = Array.from({ length: 7 }, (_, round) => Math.floor(n / 4 ** round) % 4);
      for (const game of [hits, [...hits, ...Array(14).fill(0)], [...hits, ...Array(14).fill(1)]]) {
        if (isFinishedGame(game) !== (finalScore(game) !== null)) expect.fail(`They disagree on ${game}`);
      }
    }
  });
});

describe('the personal best item', () => {
  it('is read by the key match-completion-service writes it under', () => {
    expect(BEST_GAME_ID).toBe(CONSUMER_BEST_GAME_ID);
  });
});

describe('121 Finish, on the same queue', () => {
  const FIXTURE: Finish121Request & { idpSubject: string } = JSON.parse(
    readFileSync(new URL('../../match-completion-service/test/fixtures/finish-121-message.json', import.meta.url), 'utf8'),
  );

  it("contract: what the service publishes reads, with match-completion-service's schema, as the consumer's fixture", async () => {
    const sqs = new FakeSqs();
    const { idpSubject, gameId, attempts } = FIXTURE;

    await new Finish121Service(new SqsRoundTheBoardPublisher(sqs as never, QUEUE_URL)).complete(idpSubject, {
      gameId,
      attempts,
    });

    const input = sqs.sent[0]!.input;
    expect(input).toMatchObject({ QueueUrl: QUEUE_URL, MessageGroupId: idpSubject, MessageDeduplicationId: gameId });
    expect(ConsumerFinish121Schema.parse(JSON.parse(input.MessageBody!))).toEqual(FIXTURE);
  });

  it('contract: both services agree on which games are possible', () => {
    // From each target up to 170, reached without a miss: every way the next five attempts can go.
    for (let checkouts = 0; checkouts < 50; checkouts++) {
      for (let n = 0; n < 3 ** 5; n++) {
        const next = Array.from({ length: 5 }, (_, attempt) => [0, 3, 6][Math.floor(n / 3 ** attempt) % 3]!);
        const game = [...Array(checkouts).fill(6), ...next];
        if (isPossibleGame(game) !== readGame(game).possible) expect.fail(`They disagree on ${game}`);
      }
    }
  });
});

describe('Cricket, on the same queue', () => {
  const FIXTURE: CricketMessage = JSON.parse(
    readFileSync(new URL('../../match-completion-service/test/fixtures/cricket-message.json', import.meta.url), 'utf8'),
  );

  it("contract: what the service publishes reads, with match-completion-service's schema, as the consumer's fixture", async () => {
    const sqs = new FakeSqs();
    const { game: _, idpSubject, ...request } = FIXTURE;

    await new CricketService(new SqsRoundTheBoardPublisher(sqs as never, QUEUE_URL)).complete(idpSubject, request);

    const input = sqs.sent[0]!.input;
    expect(input).toMatchObject({ QueueUrl: QUEUE_URL, MessageGroupId: idpSubject, MessageDeduplicationId: request.gameId });
    expect(ConsumerCricketSchema.parse(JSON.parse(input.MessageBody!))).toEqual(FIXTURE);
  });

  it('contract: both services agree on which games are finished', () => {
    // Random games of darts at the targets and around them, cut at every length, from either thrower: the finished
    // ones, the unfinished, and those that go on past the win.
    const valid = ['M', 'S25', 'D25', ...[20, 19, 18, 17, 16, 15].flatMap((n) => [`S${n}`, `D${n}`, `T${n}`])];
    // One game in ten has darts that aren't cricket's too.
    const invalid = [...valid, 'T25', 'S14'];
    let seed = 2015;
    const random = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    let finished = 0;
    for (let game = 0; game < 300; game++) {
      const visits = Array.from({ length: 40 }, () =>
        Array.from({ length: 3 }, () => {
          const darts = game % 10 === 0 ? invalid : valid;
          return darts[Math.floor(random() * darts.length)]!;
        }),
      );
      for (let length = 1; length <= visits.length; length++) {
        for (const firstThrower of ['player', 'bot'] as const) {
          const cut = visits.slice(0, length);
          for (const last of [3, 2, 1]) {
            const shaped = [...cut.slice(0, -1), cut.at(-1)!.slice(0, last)];
            const { possible, winner } = readCricketGame(firstThrower, shaped);
            const consumer = possible && winner !== null;
            if (isFinishedCricketGame(shaped) !== consumer) {
              expect.fail(`They disagree on ${JSON.stringify({ firstThrower, shaped })}`);
            }
            if (consumer) finished += 1;
          }
        }
      }
    }
    expect(finished).toBeGreaterThan(100);
  });
});
