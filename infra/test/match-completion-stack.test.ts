import { Match, Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { appWithCdkJsonContext } from './app.ts';
import { MatchCompletionStack } from '../lib/match-completion-stack.ts';

// Synthesising runs match-completion-service's build (build.mjs), so its dependencies must be installed.
const template = Template.fromStack(
  new MatchCompletionStack(appWithCdkJsonContext(), 'DartsyMatchCompletion', { env: { account: '111111111111', region: 'eu-west-2' } }),
);

/** The one resource of the type whose property `key` is `value`, of the two (one per function) the stack has. */
const named = (type: string, key: string, value: string) => {
  const resources = Object.values(template.findResources(type));
  expect(resources).toHaveLength(2);
  const found = resources.filter((resource) => resource.Properties[key] === value);
  expect(found).toHaveLength(1);
  return found[0]!;
};

const role = (name: string) => named('AWS::IAM::Role', 'RoleName', `${name}-role`);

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
    expect(named('AWS::Logs::LogGroup', 'LogGroupName', '/aws/lambda/dartsy-match-completion').Properties).toMatchObject({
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

  it.each(['dartsy-match-completion', 'dartsy-round-the-board-completion'])('%s can be trusted only by Lambda', (name) => {
    expect(role(name).Properties.AssumeRolePolicyDocument.Statement).toEqual([
      { Action: 'sts:AssumeRole', Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' } },
    ]);
  });

  // CloudFormation can't import an AWS::IAM::Policy, so every permission must stay inline on the role.
  it('keeps every permission in the role inline policy', () => {
    expect(Object.keys(template.findResources('AWS::IAM::Policy'))).toEqual([]);
    for (const name of ['dartsy-match-completion', 'dartsy-round-the-board-completion']) {
      expect(role(name).Properties.ManagedPolicyArns, name).toBeUndefined();
    }
  });

  it('grants only the queue, the lifetime-stats attributes of the users table, puts to match history, and its own logs', () => {
    const [policy] = role('dartsy-match-completion').Properties.Policies;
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

  describe('round-the-board-completion (spec: round-the-board)', () => {
    it('runs the Round the Board handler from the same service: Node 26 on arm64, 256 MB, 10 s, its tables from env', () => {
      template.hasResourceProperties('AWS::Lambda::Function', {
        FunctionName: 'dartsy-round-the-board-completion',
        Runtime: 'nodejs26.x',
        Architectures: ['arm64'],
        Handler: 'round-the-board-handler.handler',
        MemorySize: 256,
        Timeout: 10,
        Environment: {
          Variables: {
            DYNAMODB_ROUND_THE_BOARD_HISTORY_TABLE: 'dartsy-round-the-board-history',
            DYNAMODB_BOBS_27_HISTORY_TABLE: 'dartsy-bobs-27-history',
            DYNAMODB_FINISH_121_HISTORY_TABLE: 'dartsy-finish-121-history',
            DYNAMODB_CRICKET_HISTORY_TABLE: 'dartsy-cricket-history',
            NODE_OPTIONS: '--enable-source-maps',
          },
        },
      });
    });

    it('ships only its own bundle, so the two functions have different code', () => {
      const code = (name: string) => named('AWS::Lambda::Function', 'FunctionName', name).Properties.Code.S3Key;
      expect(code('dartsy-round-the-board-completion')).not.toEqual(code('dartsy-match-completion'));
    });

    it('logs to its own log group, kept 30 days', () => {
      expect(
        named('AWS::Logs::LogGroup', 'LogGroupName', '/aws/lambda/dartsy-round-the-board-completion').Properties,
      ).toMatchObject({ RetentionInDays: 30 });
    });

    it('is triggered by the Round the Board queue, reporting failed records individually', () => {
      const trigger = named(
        'AWS::Lambda::EventSourceMapping',
        'EventSourceArn',
        'arn:aws:sqs:eu-west-2:111111111111:dartsy-round-the-board-complete.fifo',
      );
      expect(trigger.Properties).toMatchObject({ BatchSize: 10, FunctionResponseTypes: ['ReportBatchItemFailures'] });
    });

    it('grants only its queue, writes to the four practice histories, and its own logs', () => {
      const [policy] = role('dartsy-round-the-board-completion').Properties.Policies;
      expect(policy.PolicyName).toBe('round-the-board-completion');
      expect(policy.PolicyDocument.Statement).toEqual([
        {
          Sid: 'ConsumeRoundTheBoardQueue',
          Effect: 'Allow',
          Action: ['sqs:DeleteMessage', 'sqs:GetQueueAttributes', 'sqs:ReceiveMessage'],
          Resource: 'arn:aws:sqs:eu-west-2:111111111111:dartsy-round-the-board-complete.fifo',
        },
        {
          Sid: 'WriteRoundTheBoardHistory',
          Effect: 'Allow',
          Action: ['dynamodb:PutItem', 'dynamodb:UpdateItem'],
          Resource: 'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-round-the-board-history',
        },
        {
          Sid: 'WriteBobs27History',
          Effect: 'Allow',
          Action: ['dynamodb:PutItem', 'dynamodb:UpdateItem'],
          Resource: 'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-bobs-27-history',
        },
        {
          Sid: 'WriteFinish121History',
          Effect: 'Allow',
          Action: ['dynamodb:PutItem', 'dynamodb:UpdateItem'],
          Resource: 'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-finish-121-history',
        },
        {
          Sid: 'WriteCricketHistory',
          Effect: 'Allow',
          Action: ['dynamodb:PutItem', 'dynamodb:UpdateItem'],
          Resource: 'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-cricket-history',
        },
        {
          Sid: 'WriteOwnLogs',
          Effect: 'Allow',
          Action: ['logs:CreateLogStream', 'logs:PutLogEvents'],
          Resource: 'arn:aws:logs:eu-west-2:111111111111:log-group:/aws/lambda/dartsy-round-the-board-completion:*',
        },
      ]);
    });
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
