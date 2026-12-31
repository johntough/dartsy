import { readFileSync } from 'node:fs';
import { ArnFormat, CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import { CfnAuthorizer, CfnIntegration, CfnRoute, type CfnRouteProps } from 'aws-cdk-lib/aws-apigatewayv2';
import { AppSyncAuthorizationType, Code, EventApi } from 'aws-cdk-lib/aws-appsync';
import { UserPool } from 'aws-cdk-lib/aws-cognito';
import { Effect, PolicyDocument, PolicyStatement, Role, ServicePrincipal } from 'aws-cdk-lib/aws-iam';
import { Architecture, CfnPermission, Function, Runtime } from 'aws-cdk-lib/aws-lambda';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import type { Construct } from 'constructs';
import { CODES_PARTITION } from '../../shared/src/creation-codes.ts';
import { DEVICE_ROUTE_KEYS, PUBLIC_ROUTE_KEYS, ROUTE_KEYS } from '../../tournament-service/src/routes.ts';
import {
  LIVE_CHANNEL_NAMESPACE,
  LIVE_EVENTS_API_NAME,
  TOURNAMENTS_BY_CREATOR_INDEX_NAME,
  TOURNAMENTS_BY_STATUS_INDEX_NAME,
  TOURNAMENTS_BY_VENUE_STARTS_AT_INDEX_NAME,
  TOURNAMENTS_TABLE_NAME,
  TOURNAMENT_SCORING_TABLE_NAME,
  TOURNAMENT_SERVICE_FUNCTION_NAME,
  USERS_TABLE_NAME,
  VENUES_TABLE_NAME,
} from './names.ts';
import { routeConstructId } from './route-construct-id.ts';
import { serviceCode } from './service-code.ts';

export interface TournamentServiceStackProps extends StackProps {
  /** The HTTP API to add routes to: match-engine's (MatchEngineStack), whose stage, CORS and throttle apply to them. */
  apiId: string;
  /** The Cognito user pool whose access tokens the API accepts. */
  userPoolId: string;
  /** The UI's app client: the authorizer's audience. Tokens for any other client are rejected. */
  appClientId: string;
}

/**
 * tournament-service: tournaments and venues (spec: tournament-board-scoring, D35), on match-engine's HTTP API.
 *
 * The API is found by its ID, as DartsyMonitoring does, so no CloudFormation export ties the two stacks together. An API
 * can't hold the same route twice, and routes are retained when a stack drops them: one that moves here from another
 * stack has to be deleted from the API by hand before this is deployed (D36).
 *
 * And live viewing's Event API (spec: tournament-live-viewing, D1, D2, D11), here beside the function that publishes
 * to it.
 */
export class TournamentServiceStack extends Stack {
  readonly function: Function;

  constructor(scope: Construct, id: string, props: TournamentServiceStackProps) {
    super(scope, id, props);

    const tableArn = (name: string) => this.formatArn({ service: 'dynamodb', resource: 'table', resourceName: name });

    // Viewers connect (a WebSocket) and subscribe signed in, with the UI's ID token: an Event API doesn't take access
    // tokens. Only IAM publishes, over HTTP, which isn't a connection, and this function's role is the only one allowed.
    const userPool = UserPool.fromUserPoolId(this, 'UserPool', props.userPoolId);
    const liveEvents = new EventApi(this, 'LiveEvents', {
      apiName: LIVE_EVENTS_API_NAME,
      authorizationConfig: {
        authProviders: [
          {
            authorizationType: AppSyncAuthorizationType.USER_POOL,
            cognitoConfig: { userPool, appIdClientRegex: `^${props.appClientId}$` },
          },
          { authorizationType: AppSyncAuthorizationType.IAM },
        ],
        connectionAuthModeTypes: [AppSyncAuthorizationType.USER_POOL],
        defaultPublishAuthModeTypes: [AppSyncAuthorizationType.IAM],
        defaultSubscribeAuthModeTypes: [AppSyncAuthorizationType.USER_POOL],
      },
    });
    liveEvents.applyRemovalPolicy(RemovalPolicy.RETAIN);
    // Its subscribe handler refuses any channel but one match's, wildcards above all (D11).
    const liveChannels = liveEvents.addChannelNamespace('LiveChannels', {
      channelNamespaceName: LIVE_CHANNEL_NAMESPACE,
      code: Code.fromInline(readFileSync(new URL('./live-channel/handler.js', import.meta.url), 'utf8')),
    });
    liveChannels.applyRemovalPolicy(RemovalPolicy.RETAIN);

    const logGroupName = `/aws/lambda/${TOURNAMENT_SERVICE_FUNCTION_NAME}`;
    const logGroup = new LogGroup(this, 'LogGroup', {
      logGroupName,
      retention: RetentionDays.ONE_MONTH,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    const role = new Role(this, 'Role', {
      roleName: `${TOURNAMENT_SERVICE_FUNCTION_NAME}-role`,
      // No aws:SourceArn / aws:SourceAccount conditions: see MatchCompletionStack.
      assumedBy: new ServicePrincipal('lambda.amazonaws.com'),
      inlinePolicies: {
        'tournament-service': new PolicyDocument({
          statements: [
            // A new tournament's "Run by ...": the name and nothing else (shared/src/creator-names.ts
            // projects just these two), so this function can't read emails or stats. The Null check stops a GetItem
            // without a projection, which returns the whole item, from passing ForAllValues vacuously.
            new PolicyStatement({
              sid: 'ReadOnlyUsersNames',
              actions: ['dynamodb:GetItem'],
              resources: [tableArn(USERS_TABLE_NAME)],
              conditions: {
                'ForAllValues:StringEquals': { 'dynamodb:Attributes': ['idpSubject', 'name'] },
                Null: { 'dynamodb:Attributes': 'false' },
              },
            }),
            // Tournaments (spec: tournaments). This function is their only reader and writer. Any signed-in caller may
            // read any tournament; the code allows changes and deletes by its creator only, which IAM can't see. A
            // create or delete is a TransactWriteItems, authorised by the Put, Update and Delete inside it.
            new PolicyStatement({
              sid: 'ReadAndWriteTournaments',
              actions: ['dynamodb:DeleteItem', 'dynamodb:GetItem', 'dynamodb:PutItem'],
              resources: [tableArn(TOURNAMENTS_TABLE_NAME)],
            }),
            new PolicyStatement({
              sid: 'ListTournaments',
              actions: ['dynamodb:Query'],
              resources: [
                tableArn(`${TOURNAMENTS_TABLE_NAME}/index/${TOURNAMENTS_BY_STATUS_INDEX_NAME}`),
                tableArn(`${TOURNAMENTS_TABLE_NAME}/index/${TOURNAMENTS_BY_VENUE_STARTS_AT_INDEX_NAME}`),
                tableArn(`${TOURNAMENTS_TABLE_NAME}/index/${TOURNAMENTS_BY_CREATOR_INDEX_NAME}`),
              ],
            }),
            // GET /venues (Query), the venue's first spelling (GetItem), and its count on create and delete (UpdateItem).
            new PolicyStatement({
              sid: 'ReadAndCountVenues',
              actions: ['dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:UpdateItem'],
              resources: [tableArn(VENUES_TABLE_NAME)],
            }),
            // Scored tournaments (spec: tournament-board-scoring). This function is the only reader and writer of their
            // boards and matches: paired and scored by devices (GetItem, PutItem, UpdateItem), shown on the bracket
            // (Query), thrown away when a match is abandoned or corrected (DeleteItem), and all deleted with the
            // tournament (BatchWriteItem).
            new PolicyStatement({
              sid: 'ReadAndWriteScores',
              actions: [
                'dynamodb:BatchWriteItem',
                'dynamodb:DeleteItem',
                'dynamodb:GetItem',
                'dynamodb:PutItem',
                'dynamodb:Query',
                'dynamodb:UpdateItem',
              ],
              resources: [tableArn(TOURNAMENT_SCORING_TABLE_NAME)],
            }),
            // The codes that let someone create a tournament are in the same table (spec: creation-codes). This function
            // marks one used (UpdateItem), but only the user's script makes them, so a fault here can't (D9).
            new PolicyStatement({
              sid: 'NeverMakeCodes',
              effect: Effect.DENY,
              actions: ['dynamodb:BatchWriteItem', 'dynamodb:DeleteItem', 'dynamodb:PutItem'],
              resources: [tableArn(TOURNAMENT_SCORING_TABLE_NAME)],
              conditions: { 'ForAnyValue:StringEquals': { 'dynamodb:LeadingKeys': [CODES_PARTITION] } },
            }),
            // A live-viewing tournament's events, to its viewers (spec: tournament-live-viewing, D9).
            new PolicyStatement({
              sid: 'PublishLiveEvents',
              actions: ['appsync:EventPublish'],
              resources: [liveChannels.channelNamespaceArn],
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
      functionName: TOURNAMENT_SERVICE_FUNCTION_NAME,
      runtime: Runtime.NODEJS_26_X,
      architecture: Architecture.ARM_64,
      handler: 'handler.handler',
      code: serviceCode('tournament-service'),
      memorySize: 256,
      timeout: Duration.seconds(10),
      environment: {
        DYNAMODB_USERS_TABLE: USERS_TABLE_NAME,
        DYNAMODB_TOURNAMENTS_TABLE: TOURNAMENTS_TABLE_NAME,
        DYNAMODB_VENUES_TABLE: VENUES_TABLE_NAME,
        DYNAMODB_TOURNAMENT_SCORING_TABLE: TOURNAMENT_SCORING_TABLE_NAME,
        LIVE_EVENTS_HTTP_DNS: liveEvents.httpDns,
        NODE_OPTIONS: '--enable-source-maps',
      },
      role,
      logGroup,
    });
    this.function.applyRemovalPolicy(RemovalPolicy.RETAIN);

    // The same checks as match-engine's authorizer (MatchEngineStack). Its own, so neither stack depends on the other.
    const authorizer = new CfnAuthorizer(this, 'Authorizer', {
      apiId: props.apiId,
      name: 'cognito-tournament-service',
      authorizerType: 'JWT',
      identitySource: ['$request.header.Authorization'],
      jwtConfiguration: {
        audience: [props.appClientId],
        issuer: `https://cognito-idp.${this.region}.amazonaws.com/${props.userPoolId}`,
      },
    });
    authorizer.applyRemovalPolicy(RemovalPolicy.RETAIN);

    const integration = new CfnIntegration(this, 'Integration', {
      apiId: props.apiId,
      integrationType: 'AWS_PROXY',
      integrationUri: this.function.functionArn,
      payloadFormatVersion: '2.0',
    });
    integration.applyRemovalPolicy(RemovalPolicy.RETAIN);

    // Lets this API, and only this API, invoke the function: any stage, method and path.
    const permission = new CfnPermission(this, 'ApiInvokePermission', {
      functionName: this.function.functionName,
      action: 'lambda:InvokeFunction',
      principal: 'apigateway.amazonaws.com',
      sourceArn: this.formatArn({ service: 'execute-api', resource: props.apiId, resourceName: '*/*/*' }),
    });
    permission.applyRemovalPolicy(RemovalPolicy.RETAIN);

    const addRoute = (routeKey: string, authorization: Pick<CfnRouteProps, 'authorizationType' | 'authorizerId'>) => {
      const route = new CfnRoute(this, routeConstructId(routeKey), {
        apiId: props.apiId,
        routeKey,
        target: `integrations/${integration.ref}`,
        ...authorization,
      });
      // The stage deploys a route as soon as it's made, so the function has to be callable by then.
      route.addDependency(permission);
      route.applyRemovalPolicy(RemovalPolicy.RETAIN);
    };
    for (const routeKey of ROUTE_KEYS) addRoute(routeKey, { authorizationType: 'JWT', authorizerId: authorizer.ref });
    // The devices that score boards aren't signed in. The function checks their own tokens (board-service.ts), as a token
    // can be revoked at any moment, which an authorizer's cache would delay.
    for (const routeKey of DEVICE_ROUTE_KEYS) addRoute(routeKey, { authorizationType: 'NONE' });
    // For people who aren't signed in: read-only, and only tournaments whose administrators let anyone view them.
    for (const routeKey of PUBLIC_ROUTE_KEYS) addRoute(routeKey, { authorizationType: 'NONE' });

    // For the watch screen (NEXT_PUBLIC_LIVE_EVENTS_URL on the Amplify app, set by hand: spec D14, D16).
    new CfnOutput(this, 'LiveEventsHttpDns', { value: liveEvents.httpDns });
    new CfnOutput(this, 'LiveEventsRealtimeDns', { value: liveEvents.realtimeDns });
  }
}
