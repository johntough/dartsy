import { Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { PUBLIC_ROUTE_KEYS, ROUTE_KEYS } from '../../league-service/src/routes.ts';
import { LeagueServiceStack } from '../lib/league-service-stack.ts';
import { appWithCdkJsonContext } from './app.ts';

// Synthesising runs league-service's build (build.mjs), so its dependencies must be installed.
const template = Template.fromStack(
  new LeagueServiceStack(appWithCdkJsonContext(), 'DartsyLeagueService', {
    env: { account: '111111111111', region: 'eu-west-2' },
    apiId: 'api123',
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

describe('LeagueServiceStack', () => {
  it('runs the function as match-engine is: Node 26 on arm64, 256 MB, 10 s, logs kept 30 days', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      FunctionName: 'dartsy-league-service',
      Runtime: 'nodejs26.x',
      Architectures: ['arm64'],
      Handler: 'handler.handler',
      MemorySize: 256,
      Timeout: 10,
      Environment: {
        Variables: {
          DYNAMODB_USERS_TABLE: 'dartsy-users',
          DYNAMODB_LEAGUES_TABLE: 'dartsy-leagues',
          NODE_OPTIONS: '--enable-source-maps',
        },
      },
    });
    expect(only('AWS::Logs::LogGroup').Properties).toMatchObject({
      LogGroupName: '/aws/lambda/dartsy-league-service',
      RetentionInDays: 30,
    });
  });

  it("adds exactly its routes to match-engine's API, each behind the JWT authorizer but the public ones, all to the one integration", () => {
    const routes = all('AWS::ApiGatewayV2::Route');
    expect(routes.map((route) => route.Properties.RouteKey).sort()).toEqual([...ROUTE_KEYS, ...PUBLIC_ROUTE_KEYS].sort());
    const authorizerId = Object.keys(template.findResources('AWS::ApiGatewayV2::Authorizer'))[0];
    const integrationId = Object.keys(template.findResources('AWS::ApiGatewayV2::Integration'))[0];
    for (const route of routes) {
      const isPublic = (PUBLIC_ROUTE_KEYS as readonly string[]).includes(route.Properties.RouteKey);
      expect(route.Properties, route.Properties.RouteKey).toEqual({
        ApiId: 'api123',
        RouteKey: route.Properties.RouteKey,
        ...(isPublic ? { AuthorizationType: 'NONE' } : { AuthorizationType: 'JWT', AuthorizerId: { Ref: authorizerId } }),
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

  it('accepts only tokens from the user pool, for the UI app client', () => {
    expect(only('AWS::ApiGatewayV2::Authorizer').Properties).toEqual({
      ApiId: 'api123',
      Name: 'cognito-league-service',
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
    const role = only('AWS::IAM::Role');
    expect(role.Properties.AssumeRolePolicyDocument.Statement).toEqual([
      { Action: 'sts:AssumeRole', Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' } },
    ]);
    expect(Object.keys(template.findResources('AWS::IAM::Policy'))).toEqual([]);
    expect(role.Properties.ManagedPolicyArns).toBeUndefined();
  });

  it("grants only users' names, leagues and its own logs: nothing on matches, tournaments, history or the queues", () => {
    const [policy] = only('AWS::IAM::Role').Properties.Policies;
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
        Sid: 'ReadAndWriteLeagues',
        Effect: 'Allow',
        Action: [
          'dynamodb:BatchGetItem',
          'dynamodb:BatchWriteItem',
          'dynamodb:DeleteItem',
          'dynamodb:GetItem',
          'dynamodb:PutItem',
          'dynamodb:Query',
          'dynamodb:UpdateItem',
        ],
        Resource: 'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-leagues',
      },
      {
        Sid: 'NeverMakeCodes',
        Effect: 'Deny',
        Action: ['dynamodb:BatchWriteItem', 'dynamodb:DeleteItem', 'dynamodb:PutItem'],
        Resource: 'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-leagues',
        Condition: { 'ForAnyValue:StringEquals': { 'dynamodb:LeadingKeys': ['CODES'] } },
      },
      {
        Sid: 'ListLeagues',
        Effect: 'Allow',
        Action: 'dynamodb:Query',
        Resource: [
          'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-leagues/index/byAdministrator',
          'arn:aws:dynamodb:eu-west-2:111111111111:table/dartsy-leagues/index/byListing',
        ],
      },
      {
        Sid: 'WriteOwnLogs',
        Effect: 'Allow',
        Action: ['logs:CreateLogStream', 'logs:PutLogEvents'],
        Resource: 'arn:aws:logs:eu-west-2:111111111111:log-group:/aws/lambda/dartsy-league-service:*',
      },
    ]);
  });

  it('retains every resource', () => {
    for (const resource of Object.values(template.toJSON().Resources) as Resource[]) {
      if (resource.Type !== 'AWS::CDK::Metadata') expect(resource.DeletionPolicy, resource.Type).toBe('Retain');
    }
  });
});
