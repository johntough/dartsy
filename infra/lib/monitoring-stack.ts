import { ArnFormat, Duration, Stack, type StackProps } from 'aws-cdk-lib';
import {
  Alarm,
  AlarmStatusWidget,
  ComparisonOperator,
  Dashboard,
  GraphWidget,
  LogQueryVisualizationType,
  LogQueryWidget,
  MathExpression,
  Metric,
  SingleValueWidget,
  TextWidget,
  TreatMissingData,
} from 'aws-cdk-lib/aws-cloudwatch';
import { CfnBudget } from 'aws-cdk-lib/aws-budgets';
import { SnsAction } from 'aws-cdk-lib/aws-cloudwatch-actions';
import { PolicyStatement, ServicePrincipal } from 'aws-cdk-lib/aws-iam';
import { FilterPattern, LogGroup } from 'aws-cdk-lib/aws-logs';
import { Topic } from 'aws-cdk-lib/aws-sns';
import type { Construct } from 'constructs';
import type { PublicRouteKey, RouteKey } from '../../tournament-service/src/routes.ts';
import {
  ALARM_TOPIC_NAME,
  BOBS_27_HISTORY_TABLE_NAME,
  CRICKET_HISTORY_TABLE_NAME,
  FINISH_121_HISTORY_TABLE_NAME,
  HEALTH_DASHBOARD_NAME,
  LEAGUES_TABLE_NAME,
  LEAGUE_SERVICE_FUNCTION_NAME,
  MATCHES_TABLE_NAME,
  MATCH_COMPLETION_DLQ_NAME,
  MATCH_COMPLETION_FUNCTION_NAME,
  MATCH_COMPLETION_QUEUE_NAME,
  MATCH_ENGINE_FUNCTION_NAME,
  MATCH_HISTORY_TABLE_NAME,
  ROUND_THE_BOARD_DLQ_NAME,
  ROUND_THE_BOARD_FUNCTION_NAME,
  ROUND_THE_BOARD_HISTORY_TABLE_NAME,
  ROUND_THE_BOARD_QUEUE_NAME,
  TOURNAMENTS_TABLE_NAME,
  TOURNAMENT_EMAILS_DLQ_NAME,
  TOURNAMENT_EMAILS_FUNCTION_NAME,
  TOURNAMENT_SCORING_TABLE_NAME,
  TOURNAMENT_SERVICE_FUNCTION_NAME,
  USAGE_DASHBOARD_NAME,
  USERS_TABLE_NAME,
  VENUES_TABLE_NAME,
} from './names.ts';

export interface MonitoringStackProps extends StackProps {
  /** The HTTP API in front of match-engine, tournament-service and league-service. Its $default stage is the one served. */
  apiId: string;
  /** The Amplify Hosting app and environment serving the UI. */
  amplifyAppName: string;
  amplifyEnvironmentName: string;
  /** The Cognito user pool and the UI's app client, for sign-in counts. */
  userPoolId: string;
  appClientId: string;
}

/** The functions behind the HTTP API, and the ones that run from the queues. */
const API_FUNCTIONS = [MATCH_ENGINE_FUNCTION_NAME, TOURNAMENT_SERVICE_FUNCTION_NAME, LEAGUE_SERVICE_FUNCTION_NAME];
const QUEUE_FUNCTIONS = [MATCH_COMPLETION_FUNCTION_NAME, ROUND_THE_BOARD_FUNCTION_NAME];
const FUNCTIONS = [...API_FUNCTIONS, ...QUEUE_FUNCTIONS];
const QUEUES = [MATCH_COMPLETION_QUEUE_NAME, ROUND_THE_BOARD_QUEUE_NAME];
const DEAD_LETTER_QUEUES = [MATCH_COMPLETION_DLQ_NAME, ROUND_THE_BOARD_DLQ_NAME];
const TABLES = [
  USERS_TABLE_NAME,
  MATCHES_TABLE_NAME,
  MATCH_HISTORY_TABLE_NAME,
  ROUND_THE_BOARD_HISTORY_TABLE_NAME,
  BOBS_27_HISTORY_TABLE_NAME,
  FINISH_121_HISTORY_TABLE_NAME,
  CRICKET_HISTORY_TABLE_NAME,
  TOURNAMENTS_TABLE_NAME,
  VENUES_TABLE_NAME,
  TOURNAMENT_SCORING_TABLE_NAME,
  LEAGUES_TABLE_NAME,
];
const logGroupOf = (functionName: string) => `/aws/lambda/${functionName}`;
/** The email function's too. It has no graphs, which would take the dashboard over its free metrics, but its alarms. */
const LOG_GROUPS = [...FUNCTIONS, TOURNAMENT_EMAILS_FUNCTION_NAME].map(logGroupOf);
/** Each API function logs one summary line per request. */
const API_LOG_GROUPS = API_FUNCTIONS.map(logGroupOf);

/** The functions' timeout (10 s in each service stack), drawn on the duration graph. */
const FUNCTION_TIMEOUT_MS = 10_000;
/** How old a message on a main queue may get before it's worth a look: the function normally takes it in seconds. */
const MAX_QUEUE_AGE_SECONDS = 300;

const PERIOD = Duration.minutes(5);

/** The routes everyone watching a tournament polls, signed in or not, so those with the highest throttle (MatchEngineStack). */
const BRACKET_ROUTES: (RouteKey | PublicRouteKey)[] = ['GET /tournaments/{tournamentId}', 'GET /public/tournaments/{tournamentId}'];
/** 3 a second for a whole hour: about 60 people watching. The throttle stops it at 18,000. */
const MAX_BRACKET_REQUESTS_PER_HOUR = 10_800;

/**
 * The rates AWS asks senders to stay below, and may stop an account for going well over: 2% of emails bouncing, and 1 in 1,000
 * marked as spam (spec: tournament-registration, D30).
 */
const MAX_BOUNCE_RATE = 0.02;
const MAX_COMPLAINT_RATE = 0.001;

/** A month's spending, in US dollars, that would be a surprise. */
const MONTHLY_BUDGET_USD = 10;

/**
 * Two dashboards and the alarms behind them. Health: is anything broken or slow. Usage: how the app
 * is used, from the services' `event` log keys. Nothing here references the other stacks' resources: metrics are found
 * by name, so the stack has no exports and deploys on its own.
 *
 * Kept within CloudWatch's free tier: 3 dashboards of up to 50 metrics each, and 10 standard alarm metrics (all used: an
 * 11th would cost 10 cents a month) and 10 custom metrics (1 used). Log query widgets are charged per GB scanned each time they load, which at this app's log volume is nothing. Budgets are free.
 *
 * Alarms notify the dartsy-alarms topic. Its email subscription isn't here (the repo is public): add it once with
 * `aws sns subscribe ... --protocol email` and confirm the email AWS sends.
 */
export class MonitoringStack extends Stack {
  readonly alarmTopic: Topic;

  constructor(scope: Construct, id: string, props: MonitoringStackProps) {
    super(scope, id, props);

    this.alarmTopic = new Topic(this, 'AlarmTopic', { topicName: ALARM_TOPIC_NAME, displayName: 'Dartsy alarms' });
    const notify = new SnsAction(this.alarmTopic);
    // Letting Budgets publish gives the topic a policy of its own, in place of SNS's default one, which is what let the
    // alarms publish: so it has to name CloudWatch too, or every alarm would go quiet.
    for (const [service, source] of [
      ['cloudwatch', this.formatArn({ service: 'cloudwatch', resource: 'alarm', resourceName: '*', arnFormat: ArnFormat.COLON_RESOURCE_NAME })],
      ['budgets', `arn:${this.partition}:budgets::${this.account}:*`],
    ] as const) {
      this.alarmTopic.addToResourcePolicy(
        new PolicyStatement({
          principals: [new ServicePrincipal(`${service}.amazonaws.com`)],
          actions: ['sns:Publish'],
          resources: [this.alarmTopic.topicArn],
          conditions: { StringEquals: { 'aws:SourceAccount': this.account }, ArnLike: { 'aws:SourceArn': source } },
        }),
      );
    }
    this.addBudget();

    // --- Metrics ---

    const api = (metricName: string, statistic: string, label?: string) =>
      new Metric({
        namespace: 'AWS/ApiGateway',
        metricName,
        dimensionsMap: { ApiId: props.apiId, Stage: '$default' },
        statistic,
        period: PERIOD,
        label,
      });
    const apiRequests = api('Count', 'Sum', 'Requests');
    const api4xx = api('4xx', 'Sum', '4xx');
    const api5xx = api('5xx', 'Sum', '5xx');
    const apiLatencyP95 = api('Latency', 'p95', 'Latency p95');
    const apiIntegrationLatencyP95 = api('IntegrationLatency', 'p95', 'In the Lambda p95');

    const lambda = (functionName: string, metricName: string, statistic: string) =>
      new Metric({
        namespace: 'AWS/Lambda',
        metricName,
        dimensionsMap: { FunctionName: functionName },
        statistic,
        period: PERIOD,
        label: functionName,
      });
    const lambdaErrors = FUNCTIONS.map((name) => lambda(name, 'Errors', 'Sum'));

    const sqs = (queueName: string, metricName: string) =>
      new Metric({
        namespace: 'AWS/SQS',
        metricName,
        dimensionsMap: { QueueName: queueName },
        statistic: 'Maximum',
        period: PERIOD,
        label: queueName,
      });
    const queueAge = QUEUES.map((name) => sqs(name, 'ApproximateAgeOfOldestMessage'));
    const deadLetters = DEAD_LETTER_QUEUES.map((name) => sqs(name, 'ApproximateNumberOfMessagesVisible'));

    // For the whole account, which sends nothing else.
    const reputation = (rate: string) =>
      new Metric({ namespace: 'AWS/SES', metricName: `Reputation.${rate}`, statistic: 'Maximum', period: PERIOD });

    const amplify = (metricName: string, statistic: string, label: string) =>
      new Metric({
        namespace: 'AWS/AmplifyGen3',
        metricName,
        dimensionsMap: { AppName: props.amplifyAppName, EnvironmentName: props.amplifyEnvironmentName },
        statistic,
        period: PERIOD,
        label,
      });
    const web5xx = amplify('Web5xxErrors', 'Sum', '5xx');

    // Counted from the request log line rather than API Gateway's detailed metrics, which would be about 6 paid ones.
    const bracketRequests = LogGroup.fromLogGroupName(
      this,
      'TournamentServiceLogGroup',
      logGroupOf(TOURNAMENT_SERVICE_FUNCTION_NAME),
    )
      .addMetricFilter('BracketRequests', {
        filterPattern: FilterPattern.all(
          FilterPattern.stringValue('$.event', '=', 'request'),
          FilterPattern.any(...BRACKET_ROUTES.map((route) => FilterPattern.stringValue('$.route', '=', route))),
        ),
        metricNamespace: 'Dartsy',
        metricName: 'BracketRequests',
        metricValue: '1',
      })
      .metric({ statistic: 'Sum', period: Duration.hours(1) });

    // --- Alarms: one metric each, so each counts once against the free 10 ---

    const alarm = (id: string, alarmName: string, description: string, metric: Metric, threshold: number, treatMissingData = TreatMissingData.NOT_BREACHING) => {
      const created = new Alarm(this, id, {
        alarmName,
        alarmDescription: description,
        // Without the dashboards' label: a labelled metric is rendered as a metric-math alarm, which may not count
        // as the standard, single-metric kind the free tier covers.
        metric: new Metric({
          namespace: metric.namespace,
          metricName: metric.metricName,
          dimensionsMap: metric.dimensions as Record<string, string>,
          statistic: metric.statistic,
          period: metric.period,
        }),
        threshold,
        comparisonOperator: ComparisonOperator.GREATER_THAN_THRESHOLD,
        evaluationPeriods: 1,
        // No data means no traffic (or an idle queue), not a problem.
        treatMissingData,
      });
      created.addAlarmAction(notify);
      created.addOkAction(notify);
      return created;
    };

    const alarms = [
      ...DEAD_LETTER_QUEUES.map((name, i) =>
        alarm(
          `DeadLetters${i}`,
          `${name}-has-messages`,
          `A message failed 3 times and was dead-lettered: a completed game wasn't saved. Inspect ${name}, fix, then redrive.`,
          deadLetters[i]!,
          0,
        ),
      ),
      ...QUEUES.map((name, i) =>
        alarm(
          `QueueAge${i}`,
          `${name}-message-stuck`,
          `A message has waited over ${MAX_QUEUE_AGE_SECONDS / 60} minutes on ${name}: its function is failing or not polling.`,
          queueAge[i]!,
          MAX_QUEUE_AGE_SECONDS,
        ),
      ),
      // None on a function's own errors. The API's are behind dartsy-api-5xx, which a crash or timeout in any sets off (D37 of
      // tournament-board-scoring). One that runs from a queue has its message tried again, and the two alarms above go off if
      // that fails too.
      alarm(
        'Api5xx',
        'dartsy-api-5xx',
        'match-engine, tournament-service or league-service answered with a 5xx, crashed or timed out. The Health dashboard\'s "Recent errors" widget has the detail.',
        api5xx,
        0,
      ),
      alarm(
        'BracketRequestsHigh',
        'dartsy-bracket-requests-high',
        'Over 3 requests a second for an hour to the tournament bracket: a very busy event, or abuse. To tell which, and what to do: "Abuse of the bracket route" in specs/tournament-board-scoring.md.',
        bracketRequests,
        MAX_BRACKET_REQUESTS_PER_HOUR,
      ),
      alarm(
        'EmailDeadLetters',
        `${TOURNAMENT_EMAILS_DLQ_NAME}-has-messages`,
        `An email to a player failed 3 times and was dead-lettered. See ${logGroupOf(TOURNAMENT_EMAILS_FUNCTION_NAME)}, fix, then redrive if it's still worth sending.`,
        sqs(TOURNAMENT_EMAILS_DLQ_NAME, 'ApproximateNumberOfMessagesVisible'),
        0,
      ),
      alarm(
        'EmailBounces',
        'dartsy-email-bounces-high',
        'Over 2% of emails are bouncing. AWS may stop the account sending: see the SES console, Reputation metrics.',
        reputation('BounceRate'),
        MAX_BOUNCE_RATE,
        // SES reports its rates now and then: between times, the last one stands.
        TreatMissingData.IGNORE,
      ),
      alarm(
        'EmailComplaints',
        'dartsy-email-complaints-high',
        'Over 0.1% of emails are marked as spam. AWS may stop the account sending: see the SES console, Reputation metrics.',
        reputation('ComplaintRate'),
        MAX_COMPLAINT_RATE,
        TreatMissingData.IGNORE,
      ),
      alarm('Web5xx', 'dartsy-web-5xx', 'The UI (Amplify Hosting) answered with a 5xx.', web5xx, 0),
    ];

    // --- Health dashboard ---

    const health = new Dashboard(this, 'HealthDashboard', {
      dashboardName: HEALTH_DASHBOARD_NAME,
      defaultInterval: Duration.days(7),
    });

    health.addWidgets(
      new SingleValueWidget({
        title: 'At a glance (for the selected time range)',
        width: 18,
        height: 4,
        setPeriodToTimeRange: true,
        metrics: [
          api5xx.with({ label: 'API 5xx' }),
          // No Lambda errors, which are graphed below and have the alarms beside this, nor API latency, also graphed
          // below. Leaving them out keeps the dashboard within the free 50 metrics.
          // Each queue's own number: a combined one would count as a metric more.
          ...deadLetters.map((metric, i) => metric.with({ label: `${DEAD_LETTER_QUEUES[i]} (should be 0)` })),
        ],
      }),
      new AlarmStatusWidget({ title: 'Alarms', width: 6, height: 4, alarms }),
    );

    health.addWidgets(
      new GraphWidget({ title: 'API requests and errors', width: 12, left: [apiRequests], right: [api4xx, api5xx] }),
      new GraphWidget({
        title: 'API latency (ms)',
        width: 12,
        // No p50: the table of routes below has each route's. Leaving it out keeps the dashboard within the free 50
        // metrics.
        left: [apiLatencyP95, apiIntegrationLatencyP95],
      }),
    );

    health.addWidgets(
      new LogQueryWidget({
        title: 'Requests, latency and errors by route',
        width: 12,
        height: 7,
        logGroupNames: API_LOG_GROUPS,
        view: LogQueryVisualizationType.TABLE,
        queryLines: [
          'filter event = "request"',
          'stats count(*) as requests, pct(durationMs, 50) as p50Ms, pct(durationMs, 95) as p95Ms, max(durationMs) as maxMs by route',
          'sort requests desc',
        ],
      }),
      new LogQueryWidget({
        title: 'Error responses by route and status',
        width: 12,
        height: 7,
        logGroupNames: API_LOG_GROUPS,
        view: LogQueryVisualizationType.TABLE,
        queryLines: [
          'filter event = "request" and statusCode >= 400',
          'stats count(*) as responses by route, statusCode',
          'sort responses desc',
        ],
      }),
    );

    // No graph of invocations: the table of memory and cold starts below counts them, and the API's are its requests.
    // Leaving it out keeps the dashboard within the free 50 metrics.
    health.addWidgets(
      new GraphWidget({ title: 'Lambda errors', width: 8, left: lambdaErrors }),
      new GraphWidget({
        title: 'Lambda throttles',
        width: 8,
        left: FUNCTIONS.map((name) => lambda(name, 'Throttles', 'Sum')),
      }),
      new GraphWidget({
        title: 'Lambda duration p95 (ms)',
        width: 8,
        left: FUNCTIONS.map((name) => lambda(name, 'Duration', 'p95')),
        leftAnnotations: [{ value: FUNCTION_TIMEOUT_MS, label: 'Timeout' }],
      }),
    );

    health.addWidgets(
      new LogQueryWidget({
        title: 'Lambda memory and cold starts (from REPORT lines)',
        width: 12,
        height: 5,
        logGroupNames: LOG_GROUPS,
        view: LogQueryVisualizationType.TABLE,
        queryLines: [
          'filter @type = "REPORT"',
          'stats count(*) as invocations, max(@maxMemoryUsed / 1000 / 1000) as maxMemoryMB, max(@memorySize / 1000 / 1000) as memorySizeMB, count(@initDuration) as coldStarts, avg(@initDuration) as avgInitMs by @log',
        ],
      }),
      // No graph of dead-lettered messages: "At a glance" has them, and each queue its alarm. Leaving it out keeps the
      // dashboard within the free 50 metrics.
      new GraphWidget({ title: 'Oldest message on the queues (s)', width: 12, height: 5, left: queueAge }),
    );

    health.addWidgets(
      new GraphWidget({
        title: 'DynamoDB throttles (should be 0)',
        width: 12,
        left: TABLES.flatMap((table) =>
          ['ReadThrottleEvents', 'WriteThrottleEvents'].map(
            (metricName) =>
              new Metric({
                namespace: 'AWS/DynamoDB',
                metricName,
                dimensionsMap: { TableName: table },
                statistic: 'Sum',
                period: PERIOD,
                label: `${table} ${metricName.startsWith('Read') ? 'read' : 'write'}`,
              }),
          ),
        ),
      }),
      new GraphWidget({
        title: 'UI (Amplify Hosting) requests, errors and latency',
        width: 12,
        left: [amplify('WebRequests', 'Sum', 'Requests')],
        // No 4xx: on a static site they're mostly bots asking for pages that aren't there. Leaving them out keeps the
        // dashboard within the free 50 metrics.
        right: [web5xx, amplify('WebLatency', 'p95', 'Latency p95 (ms)')],
      }),
    );

    health.addWidgets(
      new LogQueryWidget({
        title: 'Recent errors and warnings',
        width: 24,
        height: 8,
        logGroupNames: LOG_GROUPS,
        view: LogQueryVisualizationType.TABLE,
        queryLines: [
          'fields @timestamp, @log, level, route, statusCode, message, error.message',
          'filter level = "ERROR" or level = "WARN"',
          'sort @timestamp desc',
          'limit 50',
        ],
      }),
    );

    // --- Usage dashboard: from the `event` keys the services log ---

    const usage = new Dashboard(this, 'UsageDashboard', {
      dashboardName: USAGE_DASHBOARD_NAME,
      defaultInterval: Duration.days(30),
    });

    const daily = (title: string, event: string, logGroup: string, width = 8) =>
      new LogQueryWidget({
        title,
        width,
        height: 6,
        logGroupNames: [logGroup],
        view: LogQueryVisualizationType.BAR,
        queryLines: [`filter event = "${event}"`, 'stats count(*) as count by bin(1d)'],
      });
    const matchEngineLogGroup = logGroupOf(MATCH_ENGINE_FUNCTION_NAME);
    const tournamentServiceLogGroup = logGroupOf(TOURNAMENT_SERVICE_FUNCTION_NAME);
    const matchCompletionLogGroup = logGroupOf(MATCH_COMPLETION_FUNCTION_NAME);
    const roundTheBoardLogGroup = logGroupOf(ROUND_THE_BOARD_FUNCTION_NAME);

    usage.addWidgets(
      new TextWidget({
        width: 24,
        height: 2,
        markdown:
          'Counted from the services\' logs, which are kept **30 days**: nothing older shows here. ' +
          'Sign-ins come from Cognito\'s metrics and go back further.',
      }),
    );

    usage.addWidgets(
      new LogQueryWidget({
        title: 'Daily active users',
        width: 8,
        height: 6,
        logGroupNames: API_LOG_GROUPS,
        view: LogQueryVisualizationType.BAR,
        queryLines: ['filter event = "request"', 'stats count_distinct(subject) as users by bin(1d)'],
      }),
      daily('New users', 'user_created', matchEngineLogGroup),
      new GraphWidget({
        title: 'Sign-ins with Google',
        width: 8,
        height: 6,
        left: [
          new Metric({
            namespace: 'AWS/Cognito',
            metricName: 'FederationSuccesses',
            dimensionsMap: {
              UserPool: props.userPoolId,
              UserPoolClient: props.appClientId,
              IdentityProvider: 'Google',
            },
            statistic: 'Sum',
            period: Duration.days(1),
            label: 'Sign-ins',
          }),
        ],
      }),
    );

    usage.addWidgets(
      daily('Matches started', 'match_started', matchEngineLogGroup, 12),
      // Once per player per match, so a two-player match counts twice.
      daily('Matches completed (per player)', 'match_completed', matchCompletionLogGroup, 12),
    );

    usage.addWidgets(
      daily('Round the Board games', 'round_the_board_completed', roundTheBoardLogGroup, 6),
      // The same function: it keeps every practice game.
      daily("Bob's 27 games", 'bobs_27_completed', roundTheBoardLogGroup, 6),
      daily('121 Finish games', 'finish_121_completed', roundTheBoardLogGroup, 6),
      daily('Cricket games', 'cricket_completed', roundTheBoardLogGroup, 6),
    );

    usage.addWidgets(
      daily('Tournaments created', 'tournament_created', tournamentServiceLogGroup, 6),
      daily('Tournament matches scored on boards', 'board_match_completed', tournamentServiceLogGroup, 6),
      new LogQueryWidget({
        title: 'Totals for the selected time range',
        width: 6,
        height: 6,
        logGroupNames: LOG_GROUPS,
        view: LogQueryVisualizationType.TABLE,
        queryLines: ['filter ispresent(event) and event != "request"', 'stats count(*) as count by event', 'sort count desc'],
      }),
      new LogQueryWidget({
        title: 'Darts thrown, from completed matches',
        width: 6,
        height: 6,
        logGroupNames: [matchCompletionLogGroup],
        view: LogQueryVisualizationType.TABLE,
        queryLines: [
          'filter event = "match_completed"',
          'stats sum(oneHundredEighty) as oneEighties, sum(oneHundredFortyPlus) as tons140, sum(oneHundredPlus) as tons, sum(totalDartsThrown) as darts, max(highestCheckout) as bestCheckout',
        ],
      }),
    );

    // Live viewing (spec: tournament-live-viewing, D9). The Event API is DartsyTournamentService's, found by a search
    // on its dimensions rather than by ID, so no export ties the stacks together. It's the only Event API in the account.
    const liveEvents = (label: string, metricName: string) =>
      new MathExpression({
        expression: `SEARCH('{AWS/AppSync,EventAPIId,ChannelNamespaceName} MetricName="${metricName}"', 'Sum', 3600)`,
        usingMetrics: {},
        label,
        period: Duration.hours(1),
      });
    usage.addWidgets(
      new GraphWidget({
        title: 'Live viewing: connections and subscriptions',
        width: 8,
        height: 6,
        left: [
          liveEvents('Connected (per minute, summed)', 'ActiveConnections'),
          liveEvents('Subscribed', 'SubscribeSuccess'),
          // Wildcards and malformed channels, refused by the subscribe handler (D11).
          liveEvents('Subscriptions refused', 'SubscribeClientError'),
        ],
      }),
      new GraphWidget({
        title: 'Live viewing: messages billed (5 KB each)',
        width: 8,
        height: 6,
        left: [liveEvents('Published', 'InboundMessages'), liveEvents('Delivered to viewers', 'OutboundMessages')],
      }),
      // Viewers catch up by themselves, so no alarm: a run of these means the Event API or its grant is broken.
      daily("Live viewing events that couldn't be published", 'live_publish_failed', tournamentServiceLogGroup),
    );

    usage.addWidgets(
      new LogQueryWidget({
        title: 'Most-used features (requests by route)',
        width: 24,
        height: 7,
        logGroupNames: API_LOG_GROUPS,
        view: LogQueryVisualizationType.BAR,
        queryLines: ['filter event = "request"', 'stats count(*) as requests by route', 'sort requests desc'],
      }),
    );
  }

  /**
   * An email if the month's bill reaches half of the budget or all of it, or is heading past it (D24 of
   * tournament-board-scoring). It covers the whole account. AWS updates the figures a few times a day, and it only
   * warns: the throttles and the tables' ceilings are what limit spending.
   */
  private addBudget(): void {
    const notification = (notificationType: 'ACTUAL' | 'FORECASTED', threshold: number) => ({
      notification: { notificationType, threshold, comparisonOperator: 'GREATER_THAN', thresholdType: 'PERCENTAGE' },
      subscribers: [{ subscriptionType: 'SNS', address: this.alarmTopic.topicArn }],
    });
    const budget = new CfnBudget(this, 'MonthlyBudget', {
      budget: {
        budgetName: 'dartsy-monthly',
        budgetType: 'COST',
        timeUnit: 'MONTHLY',
        budgetLimit: { amount: MONTHLY_BUDGET_USD, unit: 'USD' },
      },
      notificationsWithSubscribers: [notification('ACTUAL', 50), notification('ACTUAL', 100), notification('FORECASTED', 100)],
    });
    // Budgets must be allowed to publish by the time it's made.
    budget.node.addDependency(this.alarmTopic);
  }
}
