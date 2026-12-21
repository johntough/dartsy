import { ArnFormat, Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import { PolicyDocument, PolicyStatement, Role, ServicePrincipal } from 'aws-cdk-lib/aws-iam';
import { Architecture, EventSourceMapping, Function, Runtime } from 'aws-cdk-lib/aws-lambda';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import type { Construct } from 'constructs';
import { USER_ATTRIBUTES } from '../../match-completion-service/src/user-attributes.ts';
import {
  BOBS_27_HISTORY_TABLE_NAME,
  CRICKET_HISTORY_TABLE_NAME,
  FINISH_121_HISTORY_TABLE_NAME,
  MATCH_COMPLETION_FUNCTION_NAME,
  MATCH_COMPLETION_QUEUE_NAME,
  MATCH_HISTORY_TABLE_NAME,
  ROUND_THE_BOARD_FUNCTION_NAME,
  ROUND_THE_BOARD_HISTORY_TABLE_NAME,
  ROUND_THE_BOARD_QUEUE_NAME,
  USERS_TABLE_NAME,
} from './names.ts';
import { serviceCode } from './service-code.ts';

/**
 * The match-completion Lambda: applies completed matches from the queue to users' lifetime stats, and keeps each one
 * in the player's match history. Also the round-the-board-completion Lambda (spec: round-the-board, D9), built from the
 * same service with its own entry point, role and queue: it keeps each finished practice game in the player's
 * history. That one was created by CDK, not imported, but is built the same way, so the two read alike.
 *
 * First built by hand with the AWS CLI and adopted with `cdk import`, so every property here matches what was
 * created. Some choices follow from that:
 * - permissions are one inline policy on the role, written out in full. `grant*()` methods and `SqsEventSource` would
 *   add a separate AWS::IAM::Policy, which CloudFormation can't import;
 * - the trigger is a plain EventSourceMapping for the same reason (SqsEventSource grants);
 * - everything is retained: CloudFormation requires a deletion policy to import, and Retain is the safe one.
 */
export class MatchCompletionStack extends Stack {
  readonly function: Function;
  readonly roundTheBoardFunction: Function;

  constructor(scope: Construct, id: string, props: StackProps) {
    super(scope, id, props);

    const usersTableArn = this.formatArn({ service: 'dynamodb', resource: 'table', resourceName: USERS_TABLE_NAME });
    const matchHistoryTableArn = this.formatArn({
      service: 'dynamodb',
      resource: 'table',
      resourceName: MATCH_HISTORY_TABLE_NAME,
    });
    const queueArn = this.formatArn({
      service: 'sqs',
      resource: MATCH_COMPLETION_QUEUE_NAME,
      arnFormat: ArnFormat.NO_RESOURCE_NAME,
    });

    // Created up front, so it has a retention period: Lambda would otherwise create it with logs kept forever.
    const logGroupName = `/aws/lambda/${MATCH_COMPLETION_FUNCTION_NAME}`;
    const logGroup = new LogGroup(this, 'LogGroup', {
      logGroupName,
      retention: RetentionDays.ONE_MONTH,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    const role = new Role(this, 'Role', {
      roleName: `${MATCH_COMPLETION_FUNCTION_NAME}-role`,
      // No aws:SourceArn / aws:SourceAccount conditions: Lambda doesn't document them for execution roles, and
      // creating the event source mapping fails with them ("Please add Lambda as a Trusted Entity").
      assumedBy: new ServicePrincipal('lambda.amazonaws.com'),
      inlinePolicies: {
        'match-completion': new PolicyDocument({
          statements: [
            // What the event source mapping needs to poll the queue and delete processed messages.
            new PolicyStatement({
              sid: 'ConsumeMatchCompletionQueue',
              actions: ['sqs:ReceiveMessage', 'sqs:DeleteMessage', 'sqs:GetQueueAttributes'],
              resources: [queueArn],
            }),
            // Only the attributes the function uses, taken from match-completion-service/src/user-attributes.ts: its
            // GetItem projects them all, and its UpdateItem sets lifetimeStats, version and lastAppliedMatchId. So it
            // can't read emails or change names or roles. The Null check stops a request naming no attributes (e.g. a GetItem without a
            // projection, which returns the whole item) from passing ForAllValues vacuously.
            new PolicyStatement({
              sid: 'ReadAndWriteOnlyLifetimeStats',
              actions: ['dynamodb:GetItem', 'dynamodb:UpdateItem'],
              resources: [usersTableArn],
              conditions: {
                'ForAllValues:StringEquals': { 'dynamodb:Attributes': [...USER_ATTRIBUTES] },
                Null: { 'dynamodb:Attributes': 'false' },
                StringEqualsIfExists: { 'dynamodb:ReturnValues': ['NONE', 'UPDATED_OLD', 'UPDATED_NEW'] },
              },
            }),
            // One conditional put per completed match (attribute_not_exists, so a repeat changes nothing). No reads.
            new PolicyStatement({
              sid: 'WriteMatchHistory',
              actions: ['dynamodb:PutItem'],
              resources: [matchHistoryTableArn],
            }),
            new PolicyStatement({
              sid: 'WriteOwnLogs',
              actions: ['logs:CreateLogStream', 'logs:PutLogEvents'],
              resources: [
                this.formatArn({
                  service: 'logs',
                  resource: 'log-group',
                  resourceName: `${logGroupName}:*`,
                  arnFormat: ArnFormat.COLON_RESOURCE_NAME,
                }),
              ],
            }),
          ],
        }),
      },
    });
    role.applyRemovalPolicy(RemovalPolicy.RETAIN);

    this.function = new Function(this, 'Function', {
      functionName: MATCH_COMPLETION_FUNCTION_NAME,
      runtime: Runtime.NODEJS_26_X,
      // Graviton: about 20% cheaper than x86. The bundle is plain JavaScript, so it runs on either.
      architecture: Architecture.ARM_64,
      handler: 'handler.handler',
      code: serviceCode('match-completion-service'),
      memorySize: 256,
      timeout: Duration.seconds(10),
      environment: {
        DYNAMODB_USERS_TABLE: USERS_TABLE_NAME,
        DYNAMODB_MATCH_HISTORY_TABLE: MATCH_HISTORY_TABLE_NAME,
        NODE_OPTIONS: '--enable-source-maps',
      },
      role,
      logGroup,
    });
    this.function.applyRemovalPolicy(RemovalPolicy.RETAIN);

    // ReportBatchItemFailures is required by the handler: it reports failed records so only those are retried.
    const trigger = new EventSourceMapping(this, 'QueueTrigger', {
      target: this.function,
      eventSourceArn: queueArn,
      batchSize: 10,
      reportBatchItemFailures: true,
    });
    trigger.applyRemovalPolicy(RemovalPolicy.RETAIN);

    this.roundTheBoardFunction = this.roundTheBoardCompletion();
  }

  /** The round-the-board-completion Lambda, its log group, its role (it can only write the practice histories) and its trigger. */
  private roundTheBoardCompletion(): Function {
    const tableArn = this.formatArn({
      service: 'dynamodb',
      resource: 'table',
      resourceName: ROUND_THE_BOARD_HISTORY_TABLE_NAME,
    });
    const bobs27TableArn = this.formatArn({
      service: 'dynamodb',
      resource: 'table',
      resourceName: BOBS_27_HISTORY_TABLE_NAME,
    });
    const finish121TableArn = this.formatArn({
      service: 'dynamodb',
      resource: 'table',
      resourceName: FINISH_121_HISTORY_TABLE_NAME,
    });
    const cricketTableArn = this.formatArn({
      service: 'dynamodb',
      resource: 'table',
      resourceName: CRICKET_HISTORY_TABLE_NAME,
    });
    const queueArn = this.formatArn({
      service: 'sqs',
      resource: ROUND_THE_BOARD_QUEUE_NAME,
      arnFormat: ArnFormat.NO_RESOURCE_NAME,
    });

    const logGroupName = `/aws/lambda/${ROUND_THE_BOARD_FUNCTION_NAME}`;
    const logGroup = new LogGroup(this, 'RoundTheBoardLogGroup', {
      logGroupName,
      retention: RetentionDays.ONE_MONTH,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    const role = new Role(this, 'RoundTheBoardRole', {
      roleName: `${ROUND_THE_BOARD_FUNCTION_NAME}-role`,
      assumedBy: new ServicePrincipal('lambda.amazonaws.com'),
      inlinePolicies: {
        'round-the-board-completion': new PolicyDocument({
          statements: [
            new PolicyStatement({
              sid: 'ConsumeRoundTheBoardQueue',
              actions: ['sqs:ReceiveMessage', 'sqs:DeleteMessage', 'sqs:GetQueueAttributes'],
              resources: [queueArn],
            }),
            // One conditional put per finished game (attribute_not_exists, so a repeat changes nothing), and a
            // conditional update of the player's personal best item (only ever lower). No reads.
            new PolicyStatement({
              sid: 'WriteRoundTheBoardHistory',
              actions: ['dynamodb:PutItem', 'dynamodb:UpdateItem'],
              resources: [tableArn],
            }),
            // The same writes for a Bob's 27 game (spec: bobs-27).
            new PolicyStatement({
              sid: 'WriteBobs27History',
              actions: ['dynamodb:PutItem', 'dynamodb:UpdateItem'],
              resources: [bobs27TableArn],
            }),
            // And for a 121 Finish game (spec: 121-finish).
            new PolicyStatement({
              sid: 'WriteFinish121History',
              actions: ['dynamodb:PutItem', 'dynamodb:UpdateItem'],
              resources: [finish121TableArn],
            }),
            // And for a Cricket game (spec: cricket).
            new PolicyStatement({
              sid: 'WriteCricketHistory',
              actions: ['dynamodb:PutItem', 'dynamodb:UpdateItem'],
              resources: [cricketTableArn],
            }),
            new PolicyStatement({
              sid: 'WriteOwnLogs',
              actions: ['logs:CreateLogStream', 'logs:PutLogEvents'],
              resources: [
                this.formatArn({
                  service: 'logs',
                  resource: 'log-group',
                  resourceName: `${logGroupName}:*`,
                  arnFormat: ArnFormat.COLON_RESOURCE_NAME,
                }),
              ],
            }),
          ],
        }),
      },
    });
    role.applyRemovalPolicy(RemovalPolicy.RETAIN);

    const fn = new Function(this, 'RoundTheBoardFunction', {
      functionName: ROUND_THE_BOARD_FUNCTION_NAME,
      runtime: Runtime.NODEJS_26_X,
      architecture: Architecture.ARM_64,
      handler: 'round-the-board-handler.handler',
      code: serviceCode('match-completion-service', 'round-the-board-handler'),
      memorySize: 256,
      timeout: Duration.seconds(10),
      environment: {
        DYNAMODB_ROUND_THE_BOARD_HISTORY_TABLE: ROUND_THE_BOARD_HISTORY_TABLE_NAME,
        DYNAMODB_BOBS_27_HISTORY_TABLE: BOBS_27_HISTORY_TABLE_NAME,
        DYNAMODB_FINISH_121_HISTORY_TABLE: FINISH_121_HISTORY_TABLE_NAME,
        DYNAMODB_CRICKET_HISTORY_TABLE: CRICKET_HISTORY_TABLE_NAME,
        NODE_OPTIONS: '--enable-source-maps',
      },
      role,
      logGroup,
    });
    fn.applyRemovalPolicy(RemovalPolicy.RETAIN);

    const trigger = new EventSourceMapping(this, 'RoundTheBoardQueueTrigger', {
      target: fn,
      eventSourceArn: queueArn,
      batchSize: 10,
      reportBatchItemFailures: true,
    });
    trigger.applyRemovalPolicy(RemovalPolicy.RETAIN);
    return fn;
  }
}
