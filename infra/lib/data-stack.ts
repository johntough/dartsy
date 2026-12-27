import { Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import { AttributeType, Billing, ProjectionType, TableV2 } from 'aws-cdk-lib/aws-dynamodb';
import { Queue, QueueEncryption } from 'aws-cdk-lib/aws-sqs';
import type { Construct } from 'constructs';
import {
  BOBS_27_HISTORY_INDEX_NAME,
  BOBS_27_HISTORY_TABLE_NAME,
  CRICKET_HISTORY_INDEX_NAME,
  CRICKET_HISTORY_TABLE_NAME,
  FINISH_121_HISTORY_INDEX_NAME,
  FINISH_121_HISTORY_TABLE_NAME,
  LEAGUES_BY_ADMINISTRATOR_INDEX_NAME,
  LEAGUES_BY_LISTING_INDEX_NAME,
  LEAGUES_TABLE_NAME,
  MATCHES_TABLE_NAME,
  MATCH_COMPLETION_DLQ_NAME,
  MATCH_HISTORY_INDEX_NAME,
  MATCH_HISTORY_TABLE_NAME,
  MATCH_COMPLETION_QUEUE_NAME,
  ROUND_THE_BOARD_DLQ_NAME,
  ROUND_THE_BOARD_HISTORY_INDEX_NAME,
  ROUND_THE_BOARD_HISTORY_TABLE_NAME,
  ROUND_THE_BOARD_QUEUE_NAME,
  TOURNAMENTS_BY_CREATOR_INDEX_NAME,
  TOURNAMENTS_BY_STATUS_INDEX_NAME,
  TOURNAMENTS_BY_VENUE_STARTS_AT_INDEX_NAME,
  TOURNAMENTS_TABLE_NAME,
  TOURNAMENT_SCORING_TABLE_NAME,
  USERS_TABLE_NAME,
  VENUES_TABLE_NAME,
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
 * The tournaments table's ceiling. Higher than the others because its items are bigger: a 512-player tournament is
 * about 25 KB, so every result entered costs about 25 write units, a create (in a transaction) about 50, and each
 * viewer's refresh about 3.5 read units (spec: tournaments, Cost and capacity). Still a guard, not a setting.
 */
const TOURNAMENTS_MAX_REQUEST_UNITS_PER_SECOND = 100;

/**
 * The tournament scoring table's ceiling. Saving one leg is already about 12 write units (the match so far and its
 * board, in a transaction), 8 boards can finish one in the same second, and deleting a 64-player tournament is about 300
 * (tournament-board-scoring, Cost and capacity). The monthly budget (DartsyMonitoring) warns if it's ever abused.
 */
const TOURNAMENT_SCORING_MAX_REQUEST_UNITS_PER_SECOND = 100;

/**
 * The leagues table's ceiling, and each of its indexes'. Saving the largest division's fixtures is about 55 write units
 * and reading one about 25 (spec: leagues, What each action costs).
 */
const LEAGUES_MAX_REQUEST_UNITS_PER_SECOND = 100;

/**
 * What both tournament indexes project: the fields a list shows, about 200 bytes a tournament, never the bracket. An
 * index projects its own keys anyway, and DynamoDB refuses a key in this list, so each index adds the other's.
 * tournament-service/test/dynamodb-local.ts and dynamodb/init.sh project the same.
 */
const TOURNAMENT_SUMMARY_ATTRIBUTES = ['name', 'venueName', 'startsAt', 'playerCount', 'champion', 'creatorName'];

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
  /** Every finished Bob's 27 game. Written by the round-the-board-completion Lambda too (spec: bobs-27). */
  readonly bobs27HistoryTable: TableV2;
  /** Every finished 121 Finish game, written by the same Lambda (spec: 121-finish). */
  readonly finish121HistoryTable: TableV2;
  /** Every finished Cricket game, written by the same Lambda (spec: cricket). */
  readonly cricketHistoryTable: TableV2;
  /** Every knockout tournament, one item each. Read and written by tournament-service only (spec: tournaments). */
  readonly tournamentsTable: TableV2;
  /** The venues tournaments are played at, one item each. Read and written by tournament-service only. */
  readonly venuesTable: TableV2;
  /**
   * Each tournament's boards, and the matches scored on them leg by leg. For tournament-service only (spec:
   * tournament-board-scoring).
   */
  readonly tournamentScoringTable: TableV2;
  /**
   * Every league, with its seasons, fixtures, results, administrators and invitations. Read and written by
   * league-service only (spec: leagues).
   */
  readonly leaguesTable: TableV2;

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

    // As Round the Board's history, for the same reasons. Its games come through the same queue.
    this.bobs27HistoryTable = new TableV2(this, 'Bobs27HistoryTable', {
      tableName: BOBS_27_HISTORY_TABLE_NAME,
      partitionKey: { name: 'idpSubject', type: AttributeType.STRING },
      sortKey: { name: 'gameId', type: AttributeType.STRING },
      localSecondaryIndexes: [
        {
          indexName: BOBS_27_HISTORY_INDEX_NAME,
          sortKey: { name: 'completedAt', type: AttributeType.STRING },
          projectionType: ProjectionType.ALL,
        },
      ],
      billing,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      deletionProtection: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    // And again, for 121 Finish.
    this.finish121HistoryTable = new TableV2(this, 'Finish121HistoryTable', {
      tableName: FINISH_121_HISTORY_TABLE_NAME,
      partitionKey: { name: 'idpSubject', type: AttributeType.STRING },
      sortKey: { name: 'gameId', type: AttributeType.STRING },
      localSecondaryIndexes: [
        {
          indexName: FINISH_121_HISTORY_INDEX_NAME,
          sortKey: { name: 'completedAt', type: AttributeType.STRING },
          projectionType: ProjectionType.ALL,
        },
      ],
      billing,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      deletionProtection: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    // And again, for Cricket.
    this.cricketHistoryTable = new TableV2(this, 'CricketHistoryTable', {
      tableName: CRICKET_HISTORY_TABLE_NAME,
      partitionKey: { name: 'idpSubject', type: AttributeType.STRING },
      sortKey: { name: 'gameId', type: AttributeType.STRING },
      localSecondaryIndexes: [
        {
          indexName: CRICKET_HISTORY_INDEX_NAME,
          sortKey: { name: 'completedAt', type: AttributeType.STRING },
          projectionType: ProjectionType.ALL,
        },
      ],
      billing,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      deletionProtection: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    // Its second table, with other indexes: the first, 'TournamentsTable', held only test data and was deleted by hand
    // (D31 of tournament-board-scoring). A new construct ID, so that CloudFormation creates this one.
    this.tournamentsTable = new TableV2(this, 'ScheduledTournamentsTable', {
      tableName: TOURNAMENTS_TABLE_NAME,
      // One item per tournament: the draw and every result, read and changed whole (D7).
      partitionKey: { name: 'tournamentId', type: AttributeType.STRING },
      // Unlike the local indexes above, these can be changed or added to later. Their caps are their own: a list page
      // reads about 6 KB, and they're only written when what a list shows changes: a tournament created, edited, drawn,
      // finished or deleted. The first two sort by startOrder, "<startsAt>#<tournamentId>", as an index gives no order to
      // tournaments that start at the same moment, so a list couldn't be paged (tournament-service's startOrder).
      globalSecondaryIndexes: [
        {
          // The list's tabs: the tournaments with each status, by start (D32 of tournament-board-scoring).
          indexName: TOURNAMENTS_BY_STATUS_INDEX_NAME,
          partitionKey: { name: 'status', type: AttributeType.STRING },
          sortKey: { name: 'startOrder', type: AttributeType.STRING },
          projectionType: ProjectionType.INCLUDE,
          nonKeyAttributes: [...TOURNAMENT_SUMMARY_ATTRIBUTES, 'venueKey'],
          maxReadRequestUnits: MAX_REQUEST_UNITS_PER_SECOND,
          maxWriteRequestUnits: MAX_REQUEST_UNITS_PER_SECOND,
        },
        {
          // A venue's tournaments, by start.
          indexName: TOURNAMENTS_BY_VENUE_STARTS_AT_INDEX_NAME,
          partitionKey: { name: 'venueKey', type: AttributeType.STRING },
          sortKey: { name: 'startOrder', type: AttributeType.STRING },
          projectionType: ProjectionType.INCLUDE,
          nonKeyAttributes: [...TOURNAMENT_SUMMARY_ATTRIBUTES, 'status'],
          maxReadRequestUnits: MAX_REQUEST_UNITS_PER_SECOND,
          maxWriteRequestUnits: MAX_REQUEST_UNITS_PER_SECOND,
        },
        {
          // The tournaments someone created, to take their name off when they delete their account.
          indexName: TOURNAMENTS_BY_CREATOR_INDEX_NAME,
          partitionKey: { name: 'creatorSubject', type: AttributeType.STRING },
          sortKey: { name: 'tournamentId', type: AttributeType.STRING },
          projectionType: ProjectionType.KEYS_ONLY,
          maxReadRequestUnits: MAX_REQUEST_UNITS_PER_SECOND,
          maxWriteRequestUnits: MAX_REQUEST_UNITS_PER_SECOND,
        },
      ],
      billing: Billing.onDemand({
        maxReadRequestUnits: TOURNAMENTS_MAX_REQUEST_UNITS_PER_SECOND,
        maxWriteRequestUnits: TOURNAMENTS_MAX_REQUEST_UNITS_PER_SECOND,
      }),
      // Results entered by hand on the night can't be rebuilt from anywhere else.
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      deletionProtection: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    this.venuesTable = new TableV2(this, 'VenuesTable', {
      tableName: VENUES_TABLE_NAME,
      // scope is always "VENUE", so one Query lists them all; venueKey is the name normalised, so a second spelling
      // of a venue lands on the same item (D24).
      partitionKey: { name: 'scope', type: AttributeType.STRING },
      sortKey: { name: 'venueKey', type: AttributeType.STRING },
      billing,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      deletionProtection: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    this.tournamentScoringTable = new TableV2(this, 'TournamentScoringTable', {
      tableName: TOURNAMENT_SCORING_TABLE_NAME,
      // A tournament's items together: itemKey is BOARD#<n> (a board's pairing and live score, small and often written)
      // or MATCH#<index> (a match's legs, the index padded to 4 digits so they sort in order). So the bracket reads
      // just the boards, and a leg saved here never rewrites the tournament's item (D3 of tournament-board-scoring).
      partitionKey: { name: 'tournamentId', type: AttributeType.STRING },
      sortKey: { name: 'itemKey', type: AttributeType.STRING },
      billing: Billing.onDemand({
        maxReadRequestUnits: TOURNAMENT_SCORING_MAX_REQUEST_UNITS_PER_SECOND,
        maxWriteRequestUnits: TOURNAMENT_SCORING_MAX_REQUEST_UNITS_PER_SECOND,
      }),
      // A finished match's item is its stats, which can't be rebuilt: kept for good (no TTL), and recoverable.
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      deletionProtection: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    this.leaguesTable = new TableV2(this, 'LeaguesTable', {
      tableName: LEAGUES_TABLE_NAME,
      // A league's items together: itemKey is LEAGUE, ADMIN#<adminId>, or SEASON#<seasonId>#... for a season, its
      // divisions and their results, so one Query reads a division whole. An address and an invitation have partition
      // keys of their own (ADDRESS#<address>, INVITE#<hash>), which is what makes an address unique.
      partitionKey: { name: 'leagueId', type: AttributeType.STRING },
      sortKey: { name: 'itemKey', type: AttributeType.STRING },
      globalSecondaryIndexes: [
        {
          // The Active and Finished lists, by name (D2). Only a league that has gone live has a listing, so the others
          // aren't in here. Projects one map holding what a row shows, so a new field for the list goes inside it: an
          // index's projection can't be changed later.
          indexName: LEAGUES_BY_LISTING_INDEX_NAME,
          partitionKey: { name: 'listing', type: AttributeType.STRING },
          sortKey: { name: 'nameOrder', type: AttributeType.STRING },
          projectionType: ProjectionType.INCLUDE,
          nonKeyAttributes: ['summary'],
          maxReadRequestUnits: LEAGUES_MAX_REQUEST_UNITS_PER_SECOND,
          maxWriteRequestUnits: LEAGUES_MAX_REQUEST_UNITS_PER_SECOND,
        },
        {
          // The leagues someone runs, from their ADMIN# items. The leagues themselves are then read by ID.
          indexName: LEAGUES_BY_ADMINISTRATOR_INDEX_NAME,
          partitionKey: { name: 'adminSubject', type: AttributeType.STRING },
          sortKey: { name: 'leagueId', type: AttributeType.STRING },
          projectionType: ProjectionType.KEYS_ONLY,
          maxReadRequestUnits: LEAGUES_MAX_REQUEST_UNITS_PER_SECOND,
          maxWriteRequestUnits: LEAGUES_MAX_REQUEST_UNITS_PER_SECOND,
        },
      ],
      billing: Billing.onDemand({
        maxReadRequestUnits: LEAGUES_MAX_REQUEST_UNITS_PER_SECOND,
        maxWriteRequestUnits: LEAGUES_MAX_REQUEST_UNITS_PER_SECOND,
      }),
      // Epoch seconds, set on invitations only: everything else is kept.
      timeToLiveAttribute: 'expiresAt',
      // Fixtures and results entered by hand can't be rebuilt from anywhere else.
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      deletionProtection: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });
  }
}
