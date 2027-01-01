import { Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { ROUTE_KEYS } from '../../match-engine/src/routes.ts';
import { MatchEngineStack } from '../lib/match-engine-stack.ts';
import { appWithCdkJsonContext } from './app.ts';

// Synthesising runs match-engine's build (build.mjs), so its dependencies must be installed.
const template = Template.fromStack(
  new MatchEngineStack(appWithCdkJsonContext(), 'DartsyMatchEngine', {
    env: { account: '111111111111', region: 'eu-west-2' },
    userPoolId: 'eu-west-2_pool',
    appClientId: 'client-id',
    cognitoDomain: 'example.auth.eu-west-2.amazoncognito.com',
    corsAllowedOrigins: ['http://localhost:3000'],
  }),
);

type Resource = { Type: string; Properties: Record<string, any>; DeletionPolicy?: string };
const all = (type: string) => Object.values(template.findResources(type)) as Resource[];
const only = (type: string) => {
  const resources = all(type);
  expect(resources).toHaveLength(1);
  return resources[0]!;
};

describe('MatchEngineStack', () => {
  it('runs the function as configured by hand: Node 26 on arm64, 256 MB, 10 s, tables, queue URL and Cognito domain', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      FunctionName: 'dartsy-match-engine',
      Runtime: 'nodejs26.x',
      Architectures: ['arm64'],
      Handler: 'handler.handler',
      MemorySize: 256,
      Timeout: 10,
      Environment: {
        Variables: {
          DYNAMODB_USERS_TABLE: 'dartsy-users',
          DYNAMODB_MATCHES_TABLE: 'dartsy-matches',
          DYNAMODB_MATCH_HISTORY_TABLE: 'dartsy-match-history',
          DYNAMODB_ROUND_THE_BOARD_HISTORY_TABLE: 'dartsy-round-the-board-history',
          DYNAMODB_BOBS_27_HISTORY_TABLE: 'dartsy-bobs-27-history',
          DYNAMODB_FINISH_121_HISTORY_TABLE: 'dartsy-finish-121-history',
          DYNAMODB_CRICKET_HISTORY_TABLE: 'dartsy-cricket-history',
          MATCH_COMPLETION_QUEUE_URL: 'https://sqs.eu-west-2.amazonaws.com/111111111111/dartsy-match-completion.fifo',
          ROUND_THE_BOARD_QUEUE_URL: 'https://sqs.eu-west-2.amazonaws.com/111111111111/dartsy-round-the-board-complete.fifo',
          COGNITO_DOMAIN: 'example.auth.eu-west-2.amazoncognito.com',
          COGNITO_USER_POOL_ID: 'eu-west-2_pool',
          NODE_OPTIONS: '--enable-source-maps',
        },
      },
    });
    expect(only('AWS::Logs::LogGroup').Properties).toMatchObject({
      LogGroupName: '/aws/lambda/dartsy-match-engine',
      RetentionInDays: 30,
    });
  });

  // The handler, the local gateway and the API all take their routes from match-engine/src/routes.ts.
  it('has exactly the routes in match-engine/src/routes.ts, each behind the JWT authorizer, all to the one integration', () => {
    const routes = all('AWS::ApiGatewayV2::Route');
    expect(routes.map((route) => route.Properties.RouteKey).sort()).toEqual([...ROUTE_KEYS].sort());
    const authorizerId = Object.keys(template.findResources('AWS::ApiGatewayV2::Authorizer'))[0];
    const integrationId = Object.keys(template.findResources('AWS::ApiGatewayV2::Integration'))[0];
    for (const route of routes) {
      expect(route.Properties, route.Properties.RouteKey).toMatchObject({
        AuthorizationType: 'JWT',
        AuthorizerId: { Ref: authorizerId },
        Target: { 'Fn::Join': ['', ['integrations/', { Ref: integrationId }]] },
      });
    }
  });

  // A route matching OPTIONS sends preflights to the authorizer (401) instead of API Gateway's CORS response.
  it('has no catch-all, $default or OPTIONS route', () => {
    for (const route of all('AWS::ApiGatewayV2::Route')) {
      expect(route.Properties.RouteKey).not.toMatch(/^(ANY|OPTIONS) |\+\}|^\$default$/);
    }
  });

  it('accepts only tokens from the user pool, for the UI app client', () => {
    expect(only('AWS::ApiGatewayV2::Authorizer').Properties).toMatchObject({
      AuthorizerType: 'JWT',
      IdentitySource: ['$request.header.Authorization'],
      JwtConfiguration: {
        Audience: ['client-id'],
        Issuer: 'https://cognito-idp.eu-west-2.amazonaws.com/eu-west-2_pool',
      },
    });
  });

  it('allows the UI origin to call the API from a browser', () => {
    expect(only('AWS::ApiGatewayV2::Api').Properties).toMatchObject({
      ProtocolType: 'HTTP',
      CorsConfiguration: {
        AllowOrigins: ['http://localhost:3000'],
        AllowMethods: ['GET', 'POST', 'PUT', 'DELETE'],
        AllowHeaders: ['authorization', 'content-type'],
        MaxAge: 3600,
      },
    });
  });

  it('proxies to the function with payload format 2.0', () => {
    expect(only('AWS::ApiGatewayV2::Integration').Properties).toMatchObject({
      IntegrationType: 'AWS_PROXY',
      PayloadFormatVersion: '2.0',
    });
  });

  it('serves the $default stage, auto-deployed and throttled to 2 requests a second, bursts of 10', () => {
    expect(only('AWS::ApiGatewayV2::Stage').Properties).toMatchObject({
      StageName: '$default',
      AutoDeploy: true,
      DefaultRouteSettings: { ThrottlingRateLimit: 2, ThrottlingBurstLimit: 10 },
    });
  });

  it("raises the throttle for the bracket's polling, registering for a tournament, a league's page and a public tournament's only, and lowers it for pairing, which is open to anyone", () => {
    expect(only('AWS::ApiGatewayV2::Stage').Properties.RouteSettings).toEqual({
      'GET /tournaments/{tournamentId}': { ThrottlingRateLimit: 5, ThrottlingBurstLimit: 20 },
      'POST /tournaments/{tournamentId}/registration': { ThrottlingRateLimit: 5, ThrottlingBurstLimit: 20 },
      'GET /leagues/{leagueId}': { ThrottlingRateLimit: 5, ThrottlingBurstLimit: 20 },
      'GET /leagues/{leagueId}/seasons/{seasonId}/divisions/{division}': { ThrottlingRateLimit: 5, ThrottlingBurstLimit: 20 },
      'GET /public/leagues/{leagueId}': { ThrottlingRateLimit: 5, ThrottlingBurstLimit: 20 },
      'GET /public/leagues/{leagueId}/seasons/{seasonId}/divisions/{division}': { ThrottlingRateLimit: 5, ThrottlingBurstLimit: 20 },
      'GET /public/tournaments/{tournamentId}': { ThrottlingRateLimit: 5, ThrottlingBurstLimit: 20 },
      'GET /public/tournaments/{tournamentId}/matches/{matchIndex}/stats': { ThrottlingRateLimit: 5, ThrottlingBurstLimit: 20 },
      'GET /public/tournaments/{tournamentId}/champion': { ThrottlingRateLimit: 5, ThrottlingBurstLimit: 20 },
      'POST /boards/pair': { ThrottlingRateLimit: 1, ThrottlingBurstLimit: 5 },
      'POST /tournament-codes/check': { ThrottlingRateLimit: 1, ThrottlingBurstLimit: 5 },
      'POST /league-codes/check': { ThrottlingRateLimit: 1, ThrottlingBurstLimit: 5 },
    });
  });

  it('lets only this API invoke the function', () => {
    const apiId = Object.keys(template.findResources('AWS::ApiGatewayV2::Api'))[0];
    expect(only('AWS::Lambda::Permission').Properties).toEqual({
      FunctionName: 'dartsy-match-engine',
      Action: 'lambda:InvokeFunction',
      Principal: 'apigateway.amazonaws.com',
      SourceArn: { 'Fn::Join': ['', ['arn:aws:execute-api:eu-west-2:111111111111:', { Ref: apiId }, '/*/*/*']] },
    });
  });

  it('can be trusted only by Lambda, with every permission inline on the role', () => {
    const role = only('AWS::IAM::Role');
    expect(role.Properties.AssumeRolePolicyDocument.Statement).toEqual([
      { Action: 'sts:AssumeRole', Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' } },
    ]);
    expect(Object.keys(template.findResources('AWS::IAM::Policy'))).toEqual([]);
    expect(role.Properties.ManagedPolicyArns).toBeUndefined();
  });

  it('grants reads and registration on users, edits of the profile only, matches, reads of match history, deleting an account, the queues, and its own logs, with nothing on tournaments or venues', () => {
    const [policy] = only('AWS::IAM::Role').Properties.Policies;
    const users = 'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-users';
    expect(policy.PolicyName).toBe('match-engine');
    expect(policy.PolicyDocument.Statement).toEqual([
      { Sid: 'ReadUsers', Effect: 'Allow', Action: 'dynamodb:GetItem', Resource: users },
      { Sid: 'RegisterUsers', Effect: 'Allow', Action: 'dynamodb:PutItem', Resource: users },
      {
        Sid: 'EditOnlyProfile',
        Effect: 'Allow',
        Action: 'dynamodb:UpdateItem',
        Resource: users,
        Condition: {
          'ForAllValues:StringEquals': { 'dynamodb:Attributes': ['idpSubject', 'name', 'location', 'tournamentEmails'] },
          Null: { 'dynamodb:Attributes': 'false' },
          StringEqualsIfExists: { 'dynamodb:ReturnValues': 'NONE' },
        },
      },
      {
        Sid: 'ReadAndSaveMatches',
        Effect: 'Allow',
        Action: ['dynamodb:GetItem', 'dynamodb:PutItem'],
        Resource: 'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-matches',
      },
      {
        Sid: 'ReadMatchHistory',
        Effect: 'Allow',
        Action: ['dynamodb:GetItem', 'dynamodb:Query'],
        Resource: [
          'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-match-history',
          'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-match-history/index/byCompletedAt',
        ],
      },
      {
        Sid: 'PublishCompletedMatches',
        Effect: 'Allow',
        Action: 'sqs:SendMessage',
        Resource: 'arn:aws:sqs:eu-west-2:111111111111:dartsy-match-completion.fifo',
      },
      {
        Sid: 'ReadRoundTheBoardHistory',
        Effect: 'Allow',
        Action: 'dynamodb:Query',
        Resource: 'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-round-the-board-history/index/byCompletedAt',
      },
      {
        Sid: 'ReadRoundTheBoardBest',
        Effect: 'Allow',
        Action: 'dynamodb:GetItem',
        Resource: 'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-round-the-board-history',
      },
      {
        Sid: 'ReadBobs27History',
        Effect: 'Allow',
        Action: 'dynamodb:Query',
        Resource: 'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-bobs-27-history/index/byCompletedAt',
      },
      {
        Sid: 'ReadBobs27Best',
        Effect: 'Allow',
        Action: 'dynamodb:GetItem',
        Resource: 'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-bobs-27-history',
      },
      {
        Sid: 'ReadFinish121History',
        Effect: 'Allow',
        Action: 'dynamodb:Query',
        Resource: 'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-finish-121-history/index/byCompletedAt',
      },
      {
        Sid: 'ReadFinish121Best',
        Effect: 'Allow',
        Action: 'dynamodb:GetItem',
        Resource: 'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-finish-121-history',
      },
      {
        Sid: 'ReadCricketHistory',
        Effect: 'Allow',
        Action: 'dynamodb:Query',
        Resource: 'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-cricket-history/index/byCompletedAt',
      },
      {
        Sid: 'ReadCricketBest',
        Effect: 'Allow',
        Action: 'dynamodb:GetItem',
        Resource: 'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-cricket-history',
      },
      {
        Sid: 'PublishRoundTheBoardGames',
        Effect: 'Allow',
        Action: 'sqs:SendMessage',
        Resource: 'arn:aws:sqs:eu-west-2:111111111111:dartsy-round-the-board-complete.fifo',
      },
      // DELETE /user/me: history can be deleted but still not written, and nothing on tournaments or leagues.
      {
        Sid: 'DeleteHistory',
        Effect: 'Allow',
        Action: ['dynamodb:DeleteItem', 'dynamodb:Query'],
        Resource: [
          'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-bobs-27-history',
          'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-cricket-history',
          'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-finish-121-history',
          'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-match-history',
          'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-round-the-board-history',
        ],
      },
      { Sid: 'DeleteUsers', Effect: 'Allow', Action: 'dynamodb:DeleteItem', Resource: users },
      {
        Sid: 'DeleteCognitoUsers',
        Effect: 'Allow',
        Action: 'cognito-idp:AdminDeleteUser',
        Resource: 'arn:aws:cognito-idp:eu-west-2:111111111111:userpool/eu-west-2_pool',
      },
      {
        Sid: 'WriteOwnLogs',
        Effect: 'Allow',
        Action: ['logs:CreateLogStream', 'logs:PutLogEvents'],
        Resource: 'arn:aws:logs:eu-west-2:111111111111:log-group:/aws/lambda/dartsy-match-engine:*',
      },
    ]);
  });

  it('retains every resource', () => {
    for (const resource of Object.values(template.toJSON().Resources) as Resource[]) {
      if (resource.Type !== 'AWS::CDK::Metadata') expect(resource.DeletionPolicy, resource.Type).toBe('Retain');
    }
  });
});
