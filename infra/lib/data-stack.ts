import { Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import { AttributeType, Billing, ProjectionType, TableV2 } from 'aws-cdk-lib/aws-dynamodb';
import { Queue, QueueEncryption } from 'aws-cdk-lib/aws-sqs';
import type { Construct } from 'constructs';
import {
  MATCHES_TABLE_NAME,
  MATCH_COMPLETION_DLQ_NAME,
  MATCH_HISTORY_INDEX_NAME,
  MATCH_HISTORY_TABLE_NAME,
  MATCH_COMPLETION_QUEUE_NAME,
  ROUND_THE_BOARD_DLQ_NAME,
  ROUND_THE_BOARD_HISTORY_INDEX_NAME,
  ROUND_THE_BOARD_HISTORY_TABLE_NAME,
  ROUND_THE_BOARD_QUEUE_NAME,
  USERS_TABLE_NAME,
} from './names.ts';

/**
 * A hard ceiling on each table's on-demand throughput, in request units per second: a guard against a runaway loop or
 * abuse running up the bill, not a capacity setting. Real use is a handful of requests per match (the UI saves only at
 * the end of each leg), so this is far above it. Requests past it are throttled, not billed: raise it if real traffic
 * ever gets close. A write of a full leg's match (about 2-3 KB) costs about 3 write units.
 */
const MAX_REQUEST_UNITS_PER_SECOND = 10;

const billing = Billing.onDemand({
  maxReadRequestUnits: MAX_REQUEST_UNITS_PER_SECOND,
  maxWriteRequestUnits: MAX_REQUEST_UNITS_PER_SECOND,
});

/**
 * The stateful resources: the DynamoDB tables, and the match-completion and Round the Board queues.
 *
 * Kept apart from the stacks holding the Lambdas and API so those can be changed, or even torn down and redeployed,
 * without any risk to the data. The table definitions mirror dynamodb/init.sh, and the queues mirror
 * elasticmq/elasticmq.conf, which create the same resources locally: keep them in step.
 */
export class DataStack extends Stack {
  /** User profiles and lifetime stats. Read and written by both Lambdas. */
  readonly usersTable: TableV2;
  /** In-progress match state. match-engine only; items expire through TTL. */
  readonly matchesTable: TableV2;
  /** Every completed match, kept for its player. Written by match-completion, read by match-engine (spec: game-history). */
  readonly matchHistoryTable: TableV2;
  /** Completed matches, from match-engine to match-completion. */
  readonly matchCompletionQueue: Queue;
  /** Completed matches that match-completion failed to process three times. */
  readonly matchCompletionDeadLetterQueue: Queue;
  /** Every finished Round the Board game. Written by the round-the-board-completion Lambda (spec: round-the-board). */
  readonly roundTheBoardHistoryTable: TableV2;
  /** Finished Round the Board games, from match-engine to the round-the-board-completion Lambda. */
  readonly roundTheBoardQueue: Queue;
  /** Round the Board games that failed to be stored three times. */
  readonly roundTheBoardDeadLetterQueue: Queue;

  constructor(scope: Construct, id: string, props: StackProps) {
    super(scope, id, { ...props, terminationProtection: true });

    this.usersTable = new TableV2(this, 'UsersTable', {
      tableName: USERS_TABLE_NAME,
      partitionKey: { name: 'idpSubject', type: AttributeType.STRING },
      billing,
      // Lifetime stats can't be rebuilt from anywhere else, so keep 35 days of point-in-time recovery.
      // Billed per GB of table data: a fraction of a cent at this size.
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      deletionProtection: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    this.matchesTable = new TableV2(this, 'MatchesTable', {
      tableName: MATCHES_TABLE_NAME,
      partitionKey: { name: 'matchId', type: AttributeType.STRING },
      billing,
      // Epoch seconds, set by match-engine on every save (24 h while in progress, 1 h once finished).
      timeToLiveAttribute: 'expiresAt',
      // Short-lived state: no point-in-time recovery. Still protected, as deleting it ends every match in progress.
      deletionProtection: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    this.matchHistoryTable = new TableV2(this, 'MatchHistoryTable', {
      tableName: MATCH_HISTORY_TABLE_NAME,
      // A user's matches. matchId as the sort key makes a repeated write of the same match land on the same item.
      partitionKey: { name: 'idpSubject', type: AttributeType.STRING },
      sortKey: { name: 'matchId', type: AttributeType.STRING },
      // The list, newest first. Projects the summary map but not the legs, so a page of the list stays small. A local
      // index can't be changed or added later: a new field for the list goes inside summary, which is projected whole.
      localSecondaryIndexes: [
        {
          indexName: MATCH_HISTORY_INDEX_NAME,
          sortKey: { name: 'completedAt', type: AttributeType.STRING },
          projectionType: ProjectionType.INCLUDE,
          nonKeyAttributes: ['summary'],
        },
      ],
      billing,
      // Like lifetime stats, the history can't be rebuilt from anywhere else.
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      deletionProtection: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    // FIFO, deduplicated by the matchId match-engine sends (not by content). Both queues are retained: CloudFormation
    // requires it to import them, and a queue holding unprocessed matches shouldn't go with a stack anyway.
    this.matchCompletionDeadLetterQueue = new Queue(this, 'MatchCompletionDeadLetterQueue', {
      queueName: MATCH_COMPLETION_DLQ_NAME,
      fifo: true,
      contentBasedDeduplication: false,
      // The maximum. A message keeps its original enqueue time when it's moved here, so a shorter period could expire
      // a failed match before anyone looks at it.
      retentionPeriod: Duration.days(14),
      encryption: QueueEncryption.SQS_MANAGED,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    this.matchCompletionQueue = new Queue(this, 'MatchCompletionQueue', {
      queueName: MATCH_COMPLETION_QUEUE_NAME,
      fifo: true,
      contentBasedDeduplication: false,
      // 6 x the match-completion function's 10 s timeout, so a message isn't redelivered while still being processed.
      visibilityTimeout: Duration.seconds(60),
      encryption: QueueEncryption.SQS_MANAGED,
      deadLetterQueue: { queue: this.matchCompletionDeadLetterQueue, maxReceiveCount: 3 },
      removalPolicy: RemovalPolicy.RETAIN,
    });

    this.roundTheBoardHistoryTable = new TableV2(this, 'RoundTheBoardHistoryTable', {
      tableName: ROUND_THE_BOARD_HISTORY_TABLE_NAME,
      // A user's games. gameId (made by the browser) as the sort key makes a repeated write land on the same item.
      partitionKey: { name: 'idpSubject', type: AttributeType.STRING },
      sortKey: { name: 'gameId', type: AttributeType.STRING },
      // The history list, newest first (match-engine). Projects everything: items are about 200 bytes, so a page of the
      // list holds every game's darts at each double, and no single-game read is needed.
      localSecondaryIndexes: [
        {
          indexName: ROUND_THE_BOARD_HISTORY_INDEX_NAME,
          sortKey: { name: 'completedAt', type: AttributeType.STRING },
          projectionType: ProjectionType.ALL,
        },
      ],
      billing,
      // Like the match history, it can't be rebuilt from anywhere else.
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      deletionProtection: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    // As the match-completion queues, deduplicated by the gameId match-engine sends.
    this.roundTheBoardDeadLetterQueue = new Queue(this, 'RoundTheBoardDeadLetterQueue', {
      queueName: ROUND_THE_BOARD_DLQ_NAME,
      fifo: true,
      contentBasedDeduplication: false,
      retentionPeriod: Duration.days(14),
      encryption: QueueEncryption.SQS_MANAGED,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    this.roundTheBoardQueue = new Queue(this, 'RoundTheBoardQueue', {
      queueName: ROUND_THE_BOARD_QUEUE_NAME,
      fifo: true,
      contentBasedDeduplication: false,
      // 6 x the round-the-board-completion function's 10 s timeout.
      visibilityTimeout: Duration.seconds(60),
      encryption: QueueEncryption.SQS_MANAGED,
      deadLetterQueue: { queue: this.roundTheBoardDeadLetterQueue, maxReceiveCount: 3 },
      removalPolicy: RemovalPolicy.RETAIN,
    });
  }
}
