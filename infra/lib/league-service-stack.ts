import { ArnFormat, Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import { CfnAuthorizer, CfnIntegration, CfnRoute, type CfnRouteProps } from 'aws-cdk-lib/aws-apigatewayv2';
import { Effect, PolicyDocument, PolicyStatement, Role, ServicePrincipal } from 'aws-cdk-lib/aws-iam';
import { Architecture, CfnPermission, Function, Runtime } from 'aws-cdk-lib/aws-lambda';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import type { Construct } from 'constructs';
import { CODES_PARTITION } from '../../shared/src/creation-codes.ts';
import { PUBLIC_ROUTE_KEYS, ROUTE_KEYS } from '../../league-service/src/routes.ts';
import {
  LEAGUES_BY_ADMINISTRATOR_INDEX_NAME,
  LEAGUES_BY_LISTING_INDEX_NAME,
  LEAGUES_TABLE_NAME,
  LEAGUE_SERVICE_FUNCTION_NAME,
  USERS_TABLE_NAME,
} from './names.ts';
import { routeConstructId } from './route-construct-id.ts';
import { serviceCode } from './service-code.ts';

export interface LeagueServiceStackProps extends StackProps {
  /** The HTTP API to add routes to: match-engine's (MatchEngineStack), whose stage, CORS and throttle apply to them. */
  apiId: string;
  /** The Cognito user pool whose access tokens the API accepts. */
  userPoolId: string;
  /** The UI's app client: the authorizer's audience. Tokens for any other client are rejected. */
  appClientId: string;
}

/**
 * league-service: leagues, their seasons, fixtures and results (spec: leagues), on match-engine's HTTP API.
 *
 * The API is found by its ID, as TournamentServiceStack does, so no CloudFormation export ties the two stacks together.
 */
export class LeagueServiceStack extends Stack {
  readonly function: Function;

  constructor(scope: Construct, id: string, props: LeagueServiceStackProps) {
    super(scope, id, props);

    const tableArn = (name: string) => this.formatArn({ service: 'dynamodb', resource: 'table', resourceName: name });

    const logGroupName = `/aws/lambda/${LEAGUE_SERVICE_FUNCTION_NAME}`;
    const logGroup = new LogGroup(this, 'LogGroup', {
      logGroupName,
      retention: RetentionDays.ONE_MONTH,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    const role = new Role(this, 'Role', {
      roleName: `${LEAGUE_SERVICE_FUNCTION_NAME}-role`,
      // No aws:SourceArn / aws:SourceAccount conditions: see MatchCompletionStack.
      assumedBy: new ServicePrincipal('lambda.amazonaws.com'),
      inlinePolicies: {
        'league-service': new PolicyDocument({
          statements: [
            // An administrator's name, shown as who runs the league, and nothing else of theirs. The Null check stops a
            // GetItem without a projection, which returns the whole item, from passing ForAllValues vacuously.
            new PolicyStatement({
              sid: 'ReadOnlyUsersNames',
              actions: ['dynamodb:GetItem'],
              resources: [tableArn(USERS_TABLE_NAME)],
              conditions: {
                'ForAllValues:StringEquals': { 'dynamodb:Attributes': ['idpSubject', 'name'] },
                Null: { 'dynamodb:Attributes': 'false' },
              },
            }),
            // This function is the leagues' only reader and writer. Who may change a league, and what someone who isn't
            // signed in may see, is checked by the code: IAM can't see either. A TransactWriteItems is authorised by
            // the Put, Update and Delete inside it.
            new PolicyStatement({
              sid: 'ReadAndWriteLeagues',
              actions: [
                'dynamodb:BatchGetItem',
                'dynamodb:BatchWriteItem',
                'dynamodb:DeleteItem',
                'dynamodb:GetItem',
                'dynamodb:PutItem',
                'dynamodb:Query',
                'dynamodb:UpdateItem',
              ],
              resources: [tableArn(LEAGUES_TABLE_NAME)],
            }),
            // The codes that let someone create a league or season are in the same table (spec: creation-codes). This
            // function marks one used (UpdateItem), but only the user's script makes them, so a fault here can't (D9).
            new PolicyStatement({
              sid: 'NeverMakeCodes',
              effect: Effect.DENY,
              actions: ['dynamodb:BatchWriteItem', 'dynamodb:DeleteItem', 'dynamodb:PutItem'],
              resources: [tableArn(LEAGUES_TABLE_NAME)],
              conditions: { 'ForAnyValue:StringEquals': { 'dynamodb:LeadingKeys': [CODES_PARTITION] } },
            }),
            new PolicyStatement({
              sid: 'ListLeagues',
              actions: ['dynamodb:Query'],
              resources: [
                tableArn(`${LEAGUES_TABLE_NAME}/index/${LEAGUES_BY_LISTING_INDEX_NAME}`),
                tableArn(`${LEAGUES_TABLE_NAME}/index/${LEAGUES_BY_ADMINISTRATOR_INDEX_NAME}`),
              ],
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
      functionName: LEAGUE_SERVICE_FUNCTION_NAME,
      runtime: Runtime.NODEJS_26_X,
      architecture: Architecture.ARM_64,
      handler: 'handler.handler',
      code: serviceCode('league-service'),
      memorySize: 256,
      timeout: Duration.seconds(10),
      environment: {
        DYNAMODB_USERS_TABLE: USERS_TABLE_NAME,
        DYNAMODB_LEAGUES_TABLE: LEAGUES_TABLE_NAME,
        NODE_OPTIONS: '--enable-source-maps',
      },
      role,
      logGroup,
    });
    this.function.applyRemovalPolicy(RemovalPolicy.RETAIN);

    // The same checks as match-engine's authorizer (MatchEngineStack). Its own, so neither stack depends on the other.
    const authorizer = new CfnAuthorizer(this, 'Authorizer', {
      apiId: props.apiId,
      name: 'cognito-league-service',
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
    // For people who aren't signed in: read-only, and only what a league's administrators have made public (D38).
    for (const routeKey of PUBLIC_ROUTE_KEYS) addRoute(routeKey, { authorizationType: 'NONE' });
  }
}
