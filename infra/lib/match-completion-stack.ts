import { execFileSync } from 'node:child_process';
import { copyFileSync } from 'node:fs';
import path from 'node:path';
import {
  ArnFormat,
  AssetHashType,
  DockerImage,
  Duration,
  RemovalPolicy,
  Stack,
  type StackProps,
} from 'aws-cdk-lib';
import { PolicyDocument, PolicyStatement, Role, ServicePrincipal } from 'aws-cdk-lib/aws-iam';
import { Architecture, Code, EventSourceMapping, Function, Runtime } from 'aws-cdk-lib/aws-lambda';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import type { Construct } from 'constructs';
import { MATCH_COMPLETION_FUNCTION_NAME, MATCH_COMPLETION_QUEUE_NAME, USERS_TABLE_NAME } from './names.ts';

const SERVICE_DIR = path.join(import.meta.dirname, '..', '..', 'match-completion-service');

/**
 * The match-completion Lambda: applies completed matches from the queue to users' lifetime stats.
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

  constructor(scope: Construct, id: string, props: StackProps) {
    super(scope, id, props);

    const usersTableArn = this.formatArn({ service: 'dynamodb', resource: 'table', resourceName: USERS_TABLE_NAME });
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
            // Only the attributes the function uses (user-repository.ts): its GetItem projects idpSubject,
            // lifetimeStats and version, and its UpdateItem sets lifetimeStats and version. So it can't read emails
            // or change names or roles. The Null check stops a request naming no attributes (e.g. a GetItem without a
            // projection, which returns the whole item) from passing ForAllValues vacuously.
            new PolicyStatement({
              sid: 'ReadAndWriteOnlyLifetimeStats',
              actions: ['dynamodb:GetItem', 'dynamodb:UpdateItem'],
              resources: [usersTableArn],
              conditions: {
                'ForAllValues:StringEquals': { 'dynamodb:Attributes': ['idpSubject', 'lifetimeStats', 'version'] },
                Null: { 'dynamodb:Attributes': 'false' },
                StringEqualsIfExists: { 'dynamodb:ReturnValues': ['NONE', 'UPDATED_OLD', 'UPDATED_NEW'] },
              },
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
      code: matchCompletionCode(),
      memorySize: 256,
      timeout: Duration.seconds(10),
      environment: {
        DYNAMODB_USERS_TABLE: USERS_TABLE_NAME,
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
  }
}

/**
 * The function's code: match-completion-service's own esbuild build (build.mjs), run at synth time, so a deploy
 * always ships what's in the repo. Only the bundle and its source map go in the zip. The Docker image is a fallback
 * CDK requires but never uses here, as the local build always succeeds or fails outright.
 */
function matchCompletionCode(): Code {
  return Code.fromAsset(SERVICE_DIR, {
    assetHashType: AssetHashType.OUTPUT,
    bundling: {
      image: DockerImage.fromRegistry('public.ecr.aws/lambda/nodejs:26'),
      local: {
        tryBundle(outputDir: string): boolean {
          execFileSync(process.execPath, ['build.mjs'], { cwd: SERVICE_DIR, stdio: ['ignore', 'ignore', 'inherit'] });
          for (const file of ['handler.mjs', 'handler.mjs.map']) {
            copyFileSync(path.join(SERVICE_DIR, 'dist', file), path.join(outputDir, file));
          }
          return true;
        },
      },
    },
  });
}
