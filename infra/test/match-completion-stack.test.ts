import { Match, Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { appWithCdkJsonContext } from './app.ts';
import { MatchCompletionStack } from '../lib/match-completion-stack.ts';

// Synthesising runs match-completion-service's build (build.mjs), so its dependencies must be installed.
const template = Template.fromStack(
  new MatchCompletionStack(appWithCdkJsonContext(), 'DartsyMatchCompletion', { env: { account: '111111111111', region: 'eu-west-2' } }),
);

const only = (type: string) => {
  const resources = Object.values(template.findResources(type));
  expect(resources).toHaveLength(1);
  return resources[0]!;
};

describe('MatchCompletionStack', () => {
  it('runs the function as configured by hand: Node 26 on arm64, 256 MB, 10 s, tables from env', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      FunctionName: 'dartsy-match-completion',
      Runtime: 'nodejs26.x',
      Architectures: ['arm64'],
      Handler: 'handler.handler',
      MemorySize: 256,
      Timeout: 10,
      Environment: {
        Variables: {
          DYNAMODB_USERS_TABLE: 'dartsy-users',
          DYNAMODB_MATCH_HISTORY_TABLE: 'dartsy-match-history',
          NODE_OPTIONS: '--enable-source-maps',
        },
      },
    });
  });

  it('logs to its own log group, kept 30 days (no CDK-managed second log group)', () => {
    expect(only('AWS::Logs::LogGroup').Properties).toMatchObject({
      LogGroupName: '/aws/lambda/dartsy-match-completion',
      RetentionInDays: 30,
    });
  });

  it('is triggered by the match-completion queue, reporting failed records individually', () => {
    template.hasResourceProperties('AWS::Lambda::EventSourceMapping', {
      EventSourceArn: 'arn:aws:sqs:eu-west-2:111111111111:dartsy-match-completion.fifo',
      BatchSize: 10,
      FunctionResponseTypes: ['ReportBatchItemFailures'],
    });
  });

  it('can be trusted only by Lambda', () => {
    expect(only('AWS::IAM::Role').Properties.AssumeRolePolicyDocument.Statement).toEqual([
      { Action: 'sts:AssumeRole', Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' } },
    ]);
  });

  // CloudFormation can't import an AWS::IAM::Policy, so every permission must stay inline on the role.
  it('keeps every permission in the role inline policy', () => {
    expect(Object.keys(template.findResources('AWS::IAM::Policy'))).toEqual([]);
    expect(only('AWS::IAM::Role').Properties.ManagedPolicyArns).toBeUndefined();
  });

  it('grants only the queue, the lifetime-stats attributes of the users table, puts to match history, and its own logs', () => {
    const [policy] = only('AWS::IAM::Role').Properties.Policies;
    expect(policy.PolicyName).toBe('match-completion');
    expect(policy.PolicyDocument.Statement).toEqual([
      {
        Sid: 'ConsumeMatchCompletionQueue',
        Effect: 'Allow',
        Action: ['sqs:DeleteMessage', 'sqs:GetQueueAttributes', 'sqs:ReceiveMessage'],
        Resource: 'arn:aws:sqs:eu-west-2:111111111111:dartsy-match-completion.fifo',
      },
      {
        Sid: 'ReadAndWriteOnlyLifetimeStats',
        Effect: 'Allow',
        Action: ['dynamodb:GetItem', 'dynamodb:UpdateItem'],
        Resource: 'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-users',
        Condition: {
          // Spelled out, not imported, so a change to what the function may touch shows up in review.
          'ForAllValues:StringEquals': {
            'dynamodb:Attributes': ['idpSubject', 'lifetimeStats', 'version', 'lastAppliedMatchId'],
          },
          Null: { 'dynamodb:Attributes': 'false' },
          StringEqualsIfExists: { 'dynamodb:ReturnValues': ['NONE', 'UPDATED_OLD', 'UPDATED_NEW'] },
        },
      },
      {
        Sid: 'WriteMatchHistory',
        Effect: 'Allow',
        Action: 'dynamodb:PutItem',
        Resource: 'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-match-history',
      },
      {
        Sid: 'WriteOwnLogs',
        Effect: 'Allow',
        Action: ['logs:CreateLogStream', 'logs:PutLogEvents'],
        Resource: 'arn:aws:logs:eu-west-2:111111111111:log-group:/aws/lambda/dartsy-match-completion:*',
      },
    ]);
  });

  // Required to import: CloudFormation needs a deletion policy on every resource it adopts.
  it('retains every resource', () => {
    for (const resource of Object.values(template.toJSON().Resources) as { Type: string; DeletionPolicy?: string }[]) {
      if (resource.Type !== 'AWS::CDK::Metadata') expect(resource.DeletionPolicy, resource.Type).toBe('Retain');
    }
  });

  it('ships the bundle as a zip, not a container image', () => {
    template.hasResourceProperties('AWS::Lambda::Function', { Code: { S3Key: Match.stringLikeRegexp('\\.zip$') } });
  });
});
