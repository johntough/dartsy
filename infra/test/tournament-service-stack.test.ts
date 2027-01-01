import { readFileSync } from 'node:fs';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { DEVICE_ROUTE_KEYS, PUBLIC_ROUTE_KEYS, ROUTE_KEYS } from '../../tournament-service/src/routes.ts';
import { routeConstructId } from '../lib/route-construct-id.ts';
import { TournamentServiceStack } from '../lib/tournament-service-stack.ts';
import { appWithCdkJsonContext } from './app.ts';

// Synthesising runs tournament-service's build (build.mjs), so its dependencies must be installed.
const template = Template.fromStack(
  new TournamentServiceStack(appWithCdkJsonContext(), 'DartsyTournamentService', {
    env: { account: '111111111111', region: 'eu-west-2' },
    apiId: 'api123',
    appUrl: 'https://www.dartsy.test',
    userPoolId: 'eu-west-2_pool',
    appClientId: 'client-id',
  }),
);

type Resource = { Type: string; Properties: Record<string, any>; DeletionPolicy?: string };
const all = (type: string) => Object.values(template.findResources(type)) as Resource[];
const only = (type: string) => {
  const resources = all(type);
  expect(resources).toHaveLength(1);
  return resources[0]!;
};

/** The one that isn't the email function's. */
const api = (type: string) => {
  const found = all(type).filter((resource) => !JSON.stringify(resource.Properties).includes('/aws/lambda/dartsy-tournament-emails') && resource.Properties.FunctionName !== 'dartsy-tournament-emails');
  expect(found).toHaveLength(1);
  return found[0]!;
};
const email = (type: string) => all(type).find((resource) => resource !== api(type))!;
const queueId = (name: string) => Object.entries(template.findResources('AWS::SQS::Queue')).find(([, { Properties }]) => Properties.QueueName === name)![0];

describe('TournamentServiceStack', () => {
  it('runs the function as match-engine is: Node 26 on arm64, 256 MB, 10 s, logs kept 30 days', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      FunctionName: 'dartsy-tournament-service',
      Runtime: 'nodejs26.x',
      Architectures: ['arm64'],
      Handler: 'handler.handler',
      MemorySize: 256,
      Timeout: 10,
      Environment: {
        Variables: {
          DYNAMODB_USERS_TABLE: 'dartsy-users',
          DYNAMODB_TOURNAMENTS_TABLE: 'dartsy-tournaments',
          DYNAMODB_VENUES_TABLE: 'dartsy-venues',
          DYNAMODB_TOURNAMENT_SCORING_TABLE: 'dartsy-tournament-scoring',
          LIVE_EVENTS_HTTP_DNS: Match.anyValue(),
          TOURNAMENT_EMAILS_QUEUE_URL: { Ref: queueId('dartsy-tournament-emails.fifo') },
          NODE_OPTIONS: '--enable-source-maps',
        },
      },
    });
    expect(api('AWS::Logs::LogGroup').Properties).toMatchObject({
      LogGroupName: '/aws/lambda/dartsy-tournament-service',
      RetentionInDays: 30,
    });
  });

  it("adds exactly its routes to match-engine's API, each behind the JWT authorizer but the devices' and the public ones, all to the one integration", () => {
    const routes = all('AWS::ApiGatewayV2::Route');
    expect(routes.map((route) => route.Properties.RouteKey).sort()).toEqual([...ROUTE_KEYS, ...DEVICE_ROUTE_KEYS, ...PUBLIC_ROUTE_KEYS].sort());
    const authorizerId = Object.keys(template.findResources('AWS::ApiGatewayV2::Authorizer'))[0];
    const integrationId = Object.keys(template.findResources('AWS::ApiGatewayV2::Integration'))[0];
    for (const route of routes) {
      const isOpen = ([...DEVICE_ROUTE_KEYS, ...PUBLIC_ROUTE_KEYS] as readonly string[]).includes(route.Properties.RouteKey);
      expect(route.Properties, route.Properties.RouteKey).toEqual({
        ApiId: 'api123',
        RouteKey: route.Properties.RouteKey,
        ...(isOpen ? { AuthorizationType: 'NONE' } : { AuthorizationType: 'JWT', AuthorizerId: { Ref: authorizerId } }),
        Target: { 'Fn::Join': ['', ['integrations/', { Ref: integrationId }]] },
      });
    }
    expect(only('AWS::ApiGatewayV2::Integration').Properties).toMatchObject({
      ApiId: 'api123',
      IntegrationType: 'AWS_PROXY',
      PayloadFormatVersion: '2.0',
    });
  });

  it("makes no HTTP API or stage of its own, and no export: match-engine's stack owns those", () => {
    expect(all('AWS::ApiGatewayV2::Api')).toEqual([]);
    expect(all('AWS::ApiGatewayV2::Stage')).toEqual([]);
    for (const output of Object.values(template.findOutputs('*'))) expect(output.Export).toBeUndefined();
  });

  describe('live viewing (tournament-live-viewing, D1, D2, D11)', () => {
    const eventApi = () => only('AWS::AppSync::Api');
    const apiId = () => Object.keys(template.findResources('AWS::AppSync::Api'))[0]!;
    const namespaceId = () => Object.keys(template.findResources('AWS::AppSync::ChannelNamespace'))[0]!;

    it('has an Event API that viewers connect and subscribe to signed in, for the UI app client, and only IAM publishes to', () => {
      expect(eventApi().Properties).toEqual({
        Name: 'dartsy-live',
        EventConfig: {
          AuthProviders: [
            {
              AuthType: 'AMAZON_COGNITO_USER_POOLS',
              CognitoConfig: { AwsRegion: 'eu-west-2', UserPoolId: 'eu-west-2_pool', AppIdClientRegex: '^client-id$' },
            },
            { AuthType: 'AWS_IAM' },
          ],
          ConnectionAuthModes: [{ AuthType: 'AMAZON_COGNITO_USER_POOLS' }],
          DefaultPublishAuthModes: [{ AuthType: 'AWS_IAM' }],
          DefaultSubscribeAuthModes: [{ AuthType: 'AMAZON_COGNITO_USER_POOLS' }],
        },
      });
    });

    it("has one namespace, live, whose subscribe handler is the one tested (live-channel-handler.test.ts), and no publish handler", () => {
      const namespace = only('AWS::AppSync::ChannelNamespace').Properties;
      expect(namespace).toEqual({
        ApiId: { 'Fn::GetAtt': [apiId(), 'ApiId'] },
        Name: 'live',
        // No handler beyond the code's own: no data source, no Lambda.
        HandlerConfigs: {},
        CodeHandlers: readFileSync(new URL('../lib/live-channel/handler.js', import.meta.url), 'utf8'),
      });
      expect(namespace.CodeHandlers).toContain('export function onSubscribe(ctx)');
      expect(namespace.CodeHandlers).not.toContain('onPublish');
    });

    it('tells the function where to publish, and gives the endpoints for the watch screen', () => {
      expect(api('AWS::Lambda::Function').Properties.Environment.Variables.LIVE_EVENTS_HTTP_DNS).toEqual({
        'Fn::GetAtt': [apiId(), 'Dns.Http'],
      });
      expect(template.findOutputs('*')).toEqual({
        LiveEventsHttpDns: { Value: { 'Fn::GetAtt': [apiId(), 'Dns.Http'] } },
        LiveEventsRealtimeDns: { Value: { 'Fn::GetAtt': [apiId(), 'Dns.Realtime'] } },
      });
    });

    it('lets the function publish to the live namespace and nothing else of it', () => {
      const [policy] = api('AWS::IAM::Role').Properties.Policies;
      expect(policy.PolicyDocument.Statement).toContainEqual({
        Sid: 'PublishLiveEvents',
        Effect: 'Allow',
        Action: 'appsync:EventPublish',
        Resource: { 'Fn::GetAtt': [namespaceId(), 'ChannelNamespaceArn'] },
      });
    });
  });

  it('gives each route a readable construct ID', () => {
    expect(routeConstructId('PUT /match/local/{matchId}/updateState')).toBe('RoutePutMatchLocalMatchIdUpdateState');
    expect(routeConstructId('GET /user/me')).toBe('RouteGetUserMe');
  });

  it('accepts only tokens from the user pool, for the UI app client', () => {
    expect(only('AWS::ApiGatewayV2::Authorizer').Properties).toEqual({
      ApiId: 'api123',
      Name: 'cognito-tournament-service',
      AuthorizerType: 'JWT',
      IdentitySource: ['$request.header.Authorization'],
      JwtConfiguration: {
        Audience: ['client-id'],
        Issuer: 'https://cognito-idp.eu-west-2.amazonaws.com/eu-west-2_pool',
      },
    });
  });

  it('lets only this API invoke the function', () => {
    expect(only('AWS::Lambda::Permission').Properties).toMatchObject({
      Action: 'lambda:InvokeFunction',
      Principal: 'apigateway.amazonaws.com',
      SourceArn: 'arn:aws:execute-api:eu-west-2:111111111111:api123/*/*/*',
    });
  });

  it('can be trusted only by Lambda, with every permission inline on the role', () => {
    const role = api('AWS::IAM::Role');
    expect(role.Properties.AssumeRolePolicyDocument.Statement).toEqual([
      { Action: 'sts:AssumeRole', Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' } },
    ]);
    expect(Object.keys(template.findResources('AWS::IAM::Policy'))).toEqual([]);
    expect(role.Properties.ManagedPolicyArns).toBeUndefined();
  });

  it("grants only users' names, tournaments, venues, scores, live events, queueing emails and its own logs: nothing on matches, history, addresses or SES", () => {
    const [policy] = api('AWS::IAM::Role').Properties.Policies;
    expect(policy.PolicyDocument.Statement).toEqual([
      {
        Sid: 'ReadOnlyUsersNames',
        Effect: 'Allow',
        Action: 'dynamodb:GetItem',
        Resource: 'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-users',
        Condition: {
          'ForAllValues:StringEquals': { 'dynamodb:Attributes': ['idpSubject', 'name'] },
          Null: { 'dynamodb:Attributes': 'false' },
        },
      },
      {
        Sid: 'ReadAndWriteTournaments',
        Effect: 'Allow',
        Action: ['dynamodb:DeleteItem', 'dynamodb:GetItem', 'dynamodb:PutItem'],
        Resource: 'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-tournaments',
      },
      {
        Sid: 'ListTournaments',
        Effect: 'Allow',
        Action: 'dynamodb:Query',
        Resource: [
          'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-tournaments/index/byCreator',
          'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-tournaments/index/byStatus',
          'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-tournaments/index/byVenueStartsAt',
        ],
      },
      {
        Sid: 'ReadAndCountVenues',
        Effect: 'Allow',
        Action: ['dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:UpdateItem'],
        Resource: 'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-venues',
      },
      {
        Sid: 'ReadAndWriteScores',
        Effect: 'Allow',
        Action: [
          'dynamodb:BatchWriteItem',
          'dynamodb:DeleteItem',
          'dynamodb:GetItem',
          'dynamodb:PutItem',
          'dynamodb:Query',
          'dynamodb:UpdateItem',
        ],
        Resource: 'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-tournament-scoring',
      },
      {
        Sid: 'NeverMakeCodes',
        Effect: 'Deny',
        Action: ['dynamodb:BatchWriteItem', 'dynamodb:DeleteItem', 'dynamodb:PutItem'],
        Resource: 'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-tournament-scoring',
        Condition: { 'ForAnyValue:StringEquals': { 'dynamodb:LeadingKeys': ['CODES'] } },
      },
      {
        Sid: 'PublishLiveEvents',
        Effect: 'Allow',
        Action: 'appsync:EventPublish',
        Resource: { 'Fn::GetAtt': [Object.keys(template.findResources('AWS::AppSync::ChannelNamespace'))[0], 'ChannelNamespaceArn'] },
      },
      {
        Sid: 'QueueEmails',
        Effect: 'Allow',
        Action: 'sqs:SendMessage',
        Resource: { 'Fn::GetAtt': [queueId('dartsy-tournament-emails.fifo'), 'Arn'] },
      },
      {
        Sid: 'WriteOwnLogs',
        Effect: 'Allow',
        Action: ['logs:CreateLogStream', 'logs:PutLogEvents'],
        Resource: 'arn:aws:logs:eu-west-2:111111111111:log-group:/aws/lambda/dartsy-tournament-service:*',
      },
    ]);
  });

  describe('emails to players (tournament-registration, D25-D30)', () => {
    const queueArn = { 'Fn::GetAtt': [queueId('dartsy-tournament-emails.fifo'), 'Arn'] };

    it('tries each three times, then keeps it for 14 days', () => {
      template.hasResourceProperties('AWS::SQS::Queue', {
        QueueName: 'dartsy-tournament-emails.fifo',
        FifoQueue: true,
        VisibilityTimeout: 60,
        SqsManagedSseEnabled: true,
        RedrivePolicy: { deadLetterTargetArn: { 'Fn::GetAtt': [queueId('dartsy-tournament-emails-dlq.fifo'), 'Arn'] }, maxReceiveCount: 3 },
      });
      template.hasResourceProperties('AWS::SQS::Queue', { QueueName: 'dartsy-tournament-emails-dlq.fifo', FifoQueue: true, MessageRetentionPeriod: 1_209_600 });
    });

    it('sends them one at a time, from a function of its own', () => {
      expect(email('AWS::Lambda::Function').Properties).toMatchObject({
        FunctionName: 'dartsy-tournament-emails',
        Runtime: 'nodejs26.x',
        Handler: 'email-handler.handler',
        Timeout: 10,
        Environment: {
          Variables: {
            DYNAMODB_USERS_TABLE: 'dartsy-users',
            EMAIL_FROM: 'Dartsy <notifications@dartsy.co.uk>',
            EMAIL_REPLY_TO: 'info@dartsy.co.uk',
            APP_URL: 'https://www.dartsy.test',
          },
        },
      });
      expect(only('AWS::Lambda::EventSourceMapping').Properties).toMatchObject({ EventSourceArn: queueArn, BatchSize: 1, ScalingConfig: { MaximumConcurrency: 2 } });
      expect(email('AWS::Logs::LogGroup').Properties).toMatchObject({ LogGroupName: '/aws/lambda/dartsy-tournament-emails', RetentionInDays: 30 });
    });

    it('lets that function read addresses and the switch, and send from one address, and nothing more', () => {
      const [policy, ...others] = email('AWS::IAM::Role').Properties.Policies;
      expect(others).toEqual([]);
      expect(policy.PolicyDocument.Statement).toEqual([
        {
          Sid: 'ConsumeEmailQueue',
          Effect: 'Allow',
          Action: ['sqs:DeleteMessage', 'sqs:GetQueueAttributes', 'sqs:ReceiveMessage'],
          Resource: queueArn,
        },
        {
          Sid: 'ReadOnlyAddressesAndTheSwitch',
          Effect: 'Allow',
          Action: 'dynamodb:GetItem',
          Resource: 'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-users',
          Condition: {
            'ForAllValues:StringEquals': { 'dynamodb:Attributes': ['idpSubject', 'email', 'tournamentEmails'] },
            Null: { 'dynamodb:Attributes': 'false' },
          },
        },
        {
          Sid: 'SendFromOneAddress',
          Effect: 'Allow',
          Action: 'ses:SendEmail',
          Resource: 'arn:aws:ses:eu-west-2:111111111111:identity/dartsy.co.uk',
          Condition: { StringEquals: { 'ses:FromAddress': 'notifications@dartsy.co.uk' } },
        },
        {
          Sid: 'WriteOwnLogs',
          Effect: 'Allow',
          Action: ['logs:CreateLogStream', 'logs:PutLogEvents'],
          Resource: 'arn:aws:logs:eu-west-2:111111111111:log-group:/aws/lambda/dartsy-tournament-emails:*',
        },
      ]);
    });
  });

  it('retains every resource', () => {
    for (const resource of Object.values(template.toJSON().Resources) as Resource[]) {
      if (resource.Type !== 'AWS::CDK::Metadata') expect(resource.DeletionPolicy, resource.Type).toBe('Retain');
    }
  });
});
