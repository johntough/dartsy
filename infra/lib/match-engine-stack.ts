import { ArnFormat, Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import { CfnApi, CfnAuthorizer, CfnIntegration, CfnRoute, CfnStage } from 'aws-cdk-lib/aws-apigatewayv2';
import { PolicyDocument, PolicyStatement, Role, ServicePrincipal } from 'aws-cdk-lib/aws-iam';
import { Architecture, CfnPermission, Function, Runtime } from 'aws-cdk-lib/aws-lambda';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import type { Construct } from 'constructs';
import { ROUTE_KEYS } from '../../match-engine/src/routes.ts';
import {
  MATCHES_TABLE_NAME,
  MATCH_COMPLETION_QUEUE_NAME,
  MATCH_ENGINE_FUNCTION_NAME,
  MATCH_HISTORY_INDEX_NAME,
  MATCH_HISTORY_TABLE_NAME,
  ROUND_THE_BOARD_HISTORY_INDEX_NAME,
  ROUND_THE_BOARD_HISTORY_TABLE_NAME,
  ROUND_THE_BOARD_QUEUE_NAME,
  TOURNAMENTS_BY_CREATED_AT_INDEX_NAME,
  TOURNAMENTS_BY_VENUE_INDEX_NAME,
  TOURNAMENTS_TABLE_NAME,
  USERS_TABLE_NAME,
  VENUES_TABLE_NAME,
} from './names.ts';
import { serviceCode } from './service-code.ts';

export interface MatchEngineStackProps extends StackProps {
  /** The Cognito user pool whose access tokens the API accepts. */
  userPoolId: string;
  /** The UI's app client: the authorizer's audience. Tokens for any other client are rejected. */
  appClientId: string;
  /** The pool's domain without https://, for the userInfo endpoint the function calls on first sign-in. */
  cognitoDomain: string;
  /** Origins the browser may call the API from. */
  corsAllowedOrigins: string[];
}

/**
 * match-engine behind an API Gateway HTTP API: users, local matches and score saves.
 *
 * First built by hand with the AWS CLI and adopted with `cdk import`, so every property here matches what was
 * created. As in MatchCompletionStack, permissions are one inline policy on the role and everything is retained. The
 * API is built from CloudFormation-level constructs rather than HttpApi/HttpLambdaIntegration, which would add one
 * invoke permission per route and a stage of their own.
 */
export class MatchEngineStack extends Stack {
  readonly function: Function;
  readonly api: CfnApi;

  constructor(scope: Construct, id: string, props: MatchEngineStackProps) {
    super(scope, id, props);

    const tableArn = (name: string) => this.formatArn({ service: 'dynamodb', resource: 'table', resourceName: name });
    const queueArn = this.formatArn({
      service: 'sqs',
      resource: MATCH_COMPLETION_QUEUE_NAME,
      arnFormat: ArnFormat.NO_RESOURCE_NAME,
    });
    const roundTheBoardQueueArn = this.formatArn({
      service: 'sqs',
      resource: ROUND_THE_BOARD_QUEUE_NAME,
      arnFormat: ArnFormat.NO_RESOURCE_NAME,
    });

    const logGroupName = `/aws/lambda/${MATCH_ENGINE_FUNCTION_NAME}`;
    const logGroup = new LogGroup(this, 'LogGroup', {
      logGroupName,
      retention: RetentionDays.ONE_MONTH,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    const role = new Role(this, 'Role', {
      roleName: `${MATCH_ENGINE_FUNCTION_NAME}-role`,
      // No aws:SourceArn / aws:SourceAccount conditions: see MatchCompletionStack.
      assumedBy: new ServicePrincipal('lambda.amazonaws.com'),
      inlinePolicies: {
        'match-engine': new PolicyDocument({
          statements: [
            // GET /user/me returns the whole profile, so reads aren't limited by attribute.
            new PolicyStatement({
              sid: 'ReadUsers',
              actions: ['dynamodb:GetItem'],
              resources: [tableArn(USERS_TABLE_NAME)],
            }),
            // A put replaces the whole item, so dynamodb:Attributes can't limit it (Access Analyzer warns). The code's
            // attribute_not_exists condition is what stops registration overwriting an existing user.
            new PolicyStatement({
              sid: 'RegisterUsers',
              actions: ['dynamodb:PutItem'],
              resources: [tableArn(USERS_TABLE_NAME)],
            }),
            // Profile edits only: the function can't change roles, email or lifetimeStats (only match-completion
            // writes stats). The Null check stops a request naming no attributes passing ForAllValues vacuously.
            new PolicyStatement({
              sid: 'EditOnlyNameAndLocation',
              actions: ['dynamodb:UpdateItem'],
              resources: [tableArn(USERS_TABLE_NAME)],
              conditions: {
                'ForAllValues:StringEquals': { 'dynamodb:Attributes': ['idpSubject', 'name', 'location'] },
                Null: { 'dynamodb:Attributes': 'false' },
                StringEqualsIfExists: { 'dynamodb:ReturnValues': 'NONE' },
              },
            }),
            new PolicyStatement({
              sid: 'ReadAndSaveMatches',
              actions: ['dynamodb:GetItem', 'dynamodb:PutItem'],
              resources: [tableArn(MATCHES_TABLE_NAME)],
            }),
            // GET /user/me/matches (the index) and /user/me/matches/{matchId} (the table). Read only: match-completion
            // writes the history. The code keys every request on the caller's own idpSubject.
            new PolicyStatement({
              sid: 'ReadMatchHistory',
              actions: ['dynamodb:GetItem', 'dynamodb:Query'],
              resources: [
                tableArn(MATCH_HISTORY_TABLE_NAME),
                tableArn(`${MATCH_HISTORY_TABLE_NAME}/index/${MATCH_HISTORY_INDEX_NAME}`),
              ],
            }),
            new PolicyStatement({
              sid: 'PublishCompletedMatches',
              actions: ['sqs:SendMessage'],
              resources: [queueArn],
            }),
            // GET /practice/roundTheBoard/history: the index only, which projects every attribute. Read only:
            // match-completion writes the history. The code keys every request on the caller's own idpSubject.
            new PolicyStatement({
              sid: 'ReadRoundTheBoardHistory',
              actions: ['dynamodb:Query'],
              resources: [tableArn(`${ROUND_THE_BOARD_HISTORY_TABLE_NAME}/index/${ROUND_THE_BOARD_HISTORY_INDEX_NAME}`)],
            }),
            // The same list's personal best: one GetItem of the caller's '#best' item in the table.
            new PolicyStatement({
              sid: 'ReadRoundTheBoardBest',
              actions: ['dynamodb:GetItem'],
              resources: [tableArn(ROUND_THE_BOARD_HISTORY_TABLE_NAME)],
            }),
            // POST /practice/roundTheBoard (spec: round-the-board).
            new PolicyStatement({
              sid: 'PublishRoundTheBoardGames',
              actions: ['sqs:SendMessage'],
              resources: [roundTheBoardQueueArn],
            }),
            // Tournaments (spec: tournaments). match-engine is their only reader and writer. Any signed-in caller may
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
                tableArn(`${TOURNAMENTS_TABLE_NAME}/index/${TOURNAMENTS_BY_CREATED_AT_INDEX_NAME}`),
                tableArn(`${TOURNAMENTS_TABLE_NAME}/index/${TOURNAMENTS_BY_VENUE_INDEX_NAME}`),
              ],
            }),
            // GET /venues (Query), the venue's first spelling (GetItem), and its count on create and delete (UpdateItem).
            new PolicyStatement({
              sid: 'ReadAndCountVenues',
              actions: ['dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:UpdateItem'],
              resources: [tableArn(VENUES_TABLE_NAME)],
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
      functionName: MATCH_ENGINE_FUNCTION_NAME,
      runtime: Runtime.NODEJS_26_X,
      architecture: Architecture.ARM_64,
      handler: 'handler.handler',
      code: serviceCode('match-engine'),
      memorySize: 256,
      // API Gateway waits up to 30 s; the function's work is one or two DynamoDB calls, an SQS send, and userInfo.
      timeout: Duration.seconds(10),
      environment: {
        DYNAMODB_USERS_TABLE: USERS_TABLE_NAME,
        DYNAMODB_MATCHES_TABLE: MATCHES_TABLE_NAME,
        DYNAMODB_MATCH_HISTORY_TABLE: MATCH_HISTORY_TABLE_NAME,
        DYNAMODB_ROUND_THE_BOARD_HISTORY_TABLE: ROUND_THE_BOARD_HISTORY_TABLE_NAME,
        DYNAMODB_TOURNAMENTS_TABLE: TOURNAMENTS_TABLE_NAME,
        DYNAMODB_VENUES_TABLE: VENUES_TABLE_NAME,
        // The JS SDK needs the queue's URL, not its name.
        MATCH_COMPLETION_QUEUE_URL: `https://sqs.${this.region}.amazonaws.com/${this.account}/${MATCH_COMPLETION_QUEUE_NAME}`,
        ROUND_THE_BOARD_QUEUE_URL: `https://sqs.${this.region}.amazonaws.com/${this.account}/${ROUND_THE_BOARD_QUEUE_NAME}`,
        COGNITO_DOMAIN: props.cognitoDomain,
        NODE_OPTIONS: '--enable-source-maps',
      },
      role,
      logGroup,
    });
    this.function.applyRemovalPolicy(RemovalPolicy.RETAIN);

    // With CORS configured and no route matching OPTIONS, API Gateway answers preflights itself (see routes.ts).
    this.api = new CfnApi(this, 'Api', {
      name: MATCH_ENGINE_FUNCTION_NAME,
      protocolType: 'HTTP',
      corsConfiguration: {
        allowOrigins: props.corsAllowedOrigins,
        allowMethods: ['GET', 'POST', 'PUT', 'DELETE'],
        allowHeaders: ['authorization', 'content-type'],
        maxAge: 3600,
      },
    });
    this.api.applyRemovalPolicy(RemovalPolicy.RETAIN);

    // Checks each token's signature (the pool's JWKS), iss, exp, and aud or, for access tokens, client_id. The
    // function then checks token_use is "access", as this also accepts ID tokens (caller.ts).
    const authorizer = new CfnAuthorizer(this, 'Authorizer', {
      apiId: this.api.ref,
      name: 'cognito',
      authorizerType: 'JWT',
      identitySource: ['$request.header.Authorization'],
      jwtConfiguration: {
        audience: [props.appClientId],
        issuer: `https://cognito-idp.${this.region}.amazonaws.com/${props.userPoolId}`,
      },
    });
    authorizer.applyRemovalPolicy(RemovalPolicy.RETAIN);

    const integration = new CfnIntegration(this, 'Integration', {
      apiId: this.api.ref,
      integrationType: 'AWS_PROXY',
      integrationUri: this.function.functionArn,
      payloadFormatVersion: '2.0',
    });
    integration.applyRemovalPolicy(RemovalPolicy.RETAIN);

    for (const routeKey of ROUTE_KEYS) {
      const route = new CfnRoute(this, routeConstructId(routeKey), {
        apiId: this.api.ref,
        routeKey,
        target: `integrations/${integration.ref}`,
        authorizationType: 'JWT',
        authorizerId: authorizer.ref,
      });
      route.applyRemovalPolicy(RemovalPolicy.RETAIN);
    }

    // $default: served at the API's root URL, with no stage prefix. Auto-deploy publishes route changes by itself.
    // The throttle caps the cost of abuse: at most about 5 million requests a month.
    const stage = new CfnStage(this, 'DefaultStage', {
      apiId: this.api.ref,
      stageName: '$default',
      autoDeploy: true,
      defaultRouteSettings: { throttlingRateLimit: 2, throttlingBurstLimit: 10 },
    });
    stage.applyRemovalPolicy(RemovalPolicy.RETAIN);

    // Lets this API, and only this API, invoke the function: any stage, method and path. The function name is a
    // literal rather than a reference, as it's part of the permission's import identifier.
    const permission = new CfnPermission(this, 'ApiInvokePermission', {
      functionName: MATCH_ENGINE_FUNCTION_NAME,
      action: 'lambda:InvokeFunction',
      principal: 'apigateway.amazonaws.com',
      sourceArn: this.formatArn({
        service: 'execute-api',
        resource: this.api.ref,
        resourceName: '*/*/*',
      }),
    });
    permission.node.addDependency(this.function);
    permission.applyRemovalPolicy(RemovalPolicy.RETAIN);
  }
}

/** A construct ID for a route key, e.g. "PUT /match/local/{matchId}/updateState" -> "RoutePutMatchLocalMatchIdUpdateState". */
export function routeConstructId(routeKey: string): string {
  const [method, path] = routeKey.split(' ') as [string, string];
  const capitalise = (word: string) => word[0]!.toUpperCase() + word.slice(1);
  return `Route${capitalise(method.toLowerCase())}${path.split(/[^A-Za-z0-9]+/).filter(Boolean).map(capitalise).join('')}`;
}
