import { Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { appWithCdkJsonContext } from './app.ts';
import { MonitoringStack } from '../lib/monitoring-stack.ts';

const template = Template.fromStack(
  new MonitoringStack(appWithCdkJsonContext(), 'DartsyMonitoring', {
    env: { account: '111111111111', region: 'eu-west-2' },
    apiId: 'api123',
    amplifyAppName: 'dartsy',
    amplifyEnvironmentName: 'production',
    userPoolId: 'eu-west-2_pool',
    appClientId: 'client123',
  }),
);

const alarms = () => Object.values(template.findResources('AWS::CloudWatch::Alarm')).map((alarm) => alarm.Properties);
const alarm = (name: string) => {
  const found = alarms().filter((properties) => properties.AlarmName === name);
  expect(found).toHaveLength(1);
  return found[0]!;
};
interface Widget {
  type: string;
  properties: { title?: string; query?: string; metrics?: unknown[] };
}
/** A dashboard's widgets: its body is JSON joined with the region's token, which stands in here as eu-west-2. */
const widgets = (name: string): Widget[] => {
  const dashboards = Object.values(template.findResources('AWS::CloudWatch::Dashboard')).filter(
    (dashboard) => dashboard.Properties.DashboardName === name,
  );
  expect(dashboards).toHaveLength(1);
  const [, parts] = dashboards[0]!.Properties.DashboardBody['Fn::Join'] as [string, unknown[]];
  return JSON.parse(parts.map((part) => (typeof part === 'string' ? part : 'eu-west-2')).join('')).widgets;
};
const queries = (name: string) => widgets(name).flatMap((widget) => widget.properties.query ?? []);
const metricsText = (name: string) => JSON.stringify(widgets(name).flatMap((widget) => widget.properties.metrics ?? []));

describe('MonitoringStack', () => {
  it('has a topic for the alarms, with no subscription (the email is added by hand: the repo is public)', () => {
    template.hasResourceProperties('AWS::SNS::Topic', { TopicName: 'dartsy-alarms' });
    template.resourceCountIs('AWS::SNS::Subscription', 0);
  });

  // SNS's default policy, which let the alarms publish, goes as soon as the topic has one of its own.
  it('lets the alarms and the budget of this account publish to the topic, and nothing else', () => {
    const policies = Object.values(template.findResources('AWS::SNS::TopicPolicy'));
    expect(policies).toHaveLength(1);
    const publisher = (service: string, source: string) => ({
      Action: 'sns:Publish',
      Effect: 'Allow',
      Principal: { Service: `${service}.amazonaws.com` },
      Resource: { Ref: expect.stringMatching(/^AlarmTopic/) },
      Condition: { StringEquals: { 'aws:SourceAccount': '111111111111' }, ArnLike: { 'aws:SourceArn': source } },
    });
    expect(
      policies[0]!.Properties.PolicyDocument.Statement.map(({ Sid: _, ...statement }: { Sid?: string }) => statement),
    ).toEqual([
      publisher('cloudwatch', 'arn:aws:cloudwatch:eu-west-2:111111111111:alarm:*'),
      publisher('budgets', 'arn:aws:budgets::111111111111:*'),
    ]);
  });

  it('warns through the topic when the month reaches $5 or $10, or is heading past $10', () => {
    const [budget, ...others] = Object.values(template.findResources('AWS::Budgets::Budget'));
    expect(others).toEqual([]);
    expect(budget!.Properties.Budget).toEqual({
      BudgetName: 'dartsy-monthly',
      BudgetType: 'COST',
      TimeUnit: 'MONTHLY',
      BudgetLimit: { Amount: 10, Unit: 'USD' },
    });
    const notifications = budget!.Properties.NotificationsWithSubscribers;
    expect(notifications.map(({ Notification: n }: any) => [n.NotificationType, n.Threshold, n.ThresholdType])).toEqual([
      ['ACTUAL', 50, 'PERCENTAGE'],
      ['ACTUAL', 100, 'PERCENTAGE'],
      ['FORECASTED', 100, 'PERCENTAGE'],
    ]);
    for (const { Subscribers } of notifications) {
      expect(Subscribers).toEqual([{ SubscriptionType: 'SNS', Address: { Ref: expect.stringMatching(/^AlarmTopic/) } }]);
    }
    expect(budget!.DependsOn).toContainEqual(expect.stringMatching(/^AlarmTopicPolicy/));
  });

  it('alarms on over 10,800 requests for the bracket in an hour, counted from the request log lines', () => {
    const [filter, ...others] = Object.values(template.findResources('AWS::Logs::MetricFilter'));
    expect(others).toEqual([]);
    expect(filter!.Properties).toMatchObject({
      LogGroupName: '/aws/lambda/dartsy-tournament-service',
      FilterPattern: '{ ($.event = "request") && (($.route = "GET /tournaments/{tournamentId}") || ($.route = "GET /public/tournaments/{tournamentId}")) }',
      MetricTransformations: [{ MetricNamespace: 'Dartsy', MetricName: 'BracketRequests', MetricValue: '1' }],
    });
    expect(alarm('dartsy-bracket-requests-high')).toMatchObject({
      Namespace: 'Dartsy',
      MetricName: 'BracketRequests',
      Statistic: 'Sum',
      Period: 3600,
      Threshold: 10_800,
    });
  });

  it('stays within the free tier: 9 standard alarms of one metric each, 2 dashboards', () => {
    expect(alarms()).toHaveLength(9);
    for (const properties of alarms()) {
      expect(properties.Metrics).toBeUndefined();
      expect(properties.Period).toBe(properties.AlarmName === 'dartsy-bracket-requests-high' ? 3600 : 300);
    }
    template.resourceCountIs('AWS::CloudWatch::Dashboard', 2);
  });

  it('notifies the topic when each alarm fires and when it clears, and treats no data as fine', () => {
    for (const properties of alarms()) {
      expect(properties.AlarmActions).toEqual([{ Ref: expect.stringMatching(/^AlarmTopic/) }]);
      expect(properties.OKActions).toEqual(properties.AlarmActions);
      expect(properties.TreatMissingData).toBe('notBreaching');
      expect(properties.EvaluationPeriods).toBe(1);
      expect(properties.ComparisonOperator).toBe('GreaterThanThreshold');
    }
  });

  it.each(['dartsy-match-completion-dlq.fifo', 'dartsy-round-the-board-complete-dlq.fifo'])(
    'alarms on any message in %s',
    (queue) => {
      expect(alarm(`${queue}-has-messages`)).toMatchObject({
        Namespace: 'AWS/SQS',
        MetricName: 'ApproximateNumberOfMessagesVisible',
        Dimensions: [{ Name: 'QueueName', Value: queue }],
        Statistic: 'Maximum',
        Threshold: 0,
      });
    },
  );

  it.each(['dartsy-match-completion.fifo', 'dartsy-round-the-board-complete.fifo'])(
    'alarms when a message has waited on %s over 5 minutes',
    (queue) => {
      expect(alarm(`${queue}-message-stuck`)).toMatchObject({
        MetricName: 'ApproximateAgeOfOldestMessage',
        Dimensions: [{ Name: 'QueueName', Value: queue }],
        Threshold: 300,
      });
    },
  );

  it.each(['dartsy-match-completion', 'dartsy-round-the-board-completion'])(
    'alarms on any error in %s',
    (name) => {
      expect(alarm(`${name}-errors`)).toMatchObject({
        Namespace: 'AWS/Lambda',
        MetricName: 'Errors',
        Dimensions: [{ Name: 'FunctionName', Value: name }],
        Statistic: 'Sum',
        Threshold: 0,
      });
    },
  );

  // Renumbered, CloudFormation would create each alarm under a name still in use, then delete it.
  it('keeps the two errors alarms on the construct IDs they were first deployed with', () => {
    const name = (id: string) =>
      Object.entries(template.findResources('AWS::CloudWatch::Alarm')).find(([logicalId]) => logicalId.startsWith(id))?.[1]
        .Properties.AlarmName;
    expect(name('LambdaErrors0')).toBeUndefined();
    expect(name('LambdaErrors1')).toBe('dartsy-match-completion-errors');
    expect(name('LambdaErrors2')).toBe('dartsy-round-the-board-completion-errors');
  });

  it("leaves the API's functions to the 5xx alarm, which names each", () => {
    expect(alarms().map((properties) => properties.AlarmName)).not.toContain('dartsy-match-engine-errors');
    expect(alarm('dartsy-api-5xx').AlarmDescription).toMatch(/match-engine, tournament-service or league-service/);
  });

  it("alarms on any 5xx from the API's $default stage", () => {
    expect(alarm('dartsy-api-5xx')).toMatchObject({
      Namespace: 'AWS/ApiGateway',
      MetricName: '5xx',
      Dimensions: [
        { Name: 'ApiId', Value: 'api123' },
        { Name: 'Stage', Value: '$default' },
      ],
      Threshold: 0,
    });
  });

  it("alarms on any 5xx from the UI's production environment", () => {
    expect(alarm('dartsy-web-5xx')).toMatchObject({
      Namespace: 'AWS/AmplifyGen3',
      MetricName: 'Web5xxErrors',
      Dimensions: [
        { Name: 'AppName', Value: 'dartsy' },
        { Name: 'EnvironmentName', Value: 'production' },
      ],
    });
  });

  it('builds the Health dashboard on every function, queue and table, and on the request summary lines', () => {
    const metrics = metricsText('Dartsy-Health');
    for (const name of [
      'dartsy-match-engine',
      'dartsy-tournament-service',
      'dartsy-league-service',
      'dartsy-match-completion',
      'dartsy-round-the-board-completion',
      'dartsy-match-completion.fifo',
      'dartsy-round-the-board-complete.fifo',
      'dartsy-match-completion-dlq.fifo',
      'dartsy-round-the-board-complete-dlq.fifo',
      'dartsy-users',
      'dartsy-matches',
      'dartsy-match-history',
      'dartsy-round-the-board-history',
      'dartsy-bobs-27-history',
      'dartsy-finish-121-history',
      'dartsy-cricket-history',
      'dartsy-tournaments',
      'dartsy-venues',
      'dartsy-tournament-scoring',
      'dartsy-leagues',
    ]) {
      expect(metrics).toContain(`"${name}"`);
    }
    const health = queries('Dartsy-Health');
    expect(health.filter((query) => query.includes('filter event = "request"'))).toHaveLength(2);
    expect(health.some((query) => query.includes('filter @type = "REPORT"'))).toBe(true);
    for (const query of [...health, ...queries('Dartsy-Usage')].filter((q) => /event = "request"|level = "ERROR"/.test(q))) {
      expect(query).toContain("'/aws/lambda/dartsy-match-engine'");
      expect(query).toContain("'/aws/lambda/dartsy-tournament-service'");
      expect(query).toContain("'/aws/lambda/dartsy-league-service'");
    }
  });

  it('keeps each dashboard within the free tier\'s 50 metrics', () => {
    for (const name of ['Dartsy-Health', 'Dartsy-Usage']) {
      const metrics = widgets(name).flatMap((widget) => widget.properties.metrics ?? []);
      expect(metrics.length).toBeLessThanOrEqual(50);
    }
  });

  it.each([
    ['user_created', '/aws/lambda/dartsy-match-engine'],
    ['match_started', '/aws/lambda/dartsy-match-engine'],
    ['tournament_created', '/aws/lambda/dartsy-tournament-service'],
    ['board_match_completed', '/aws/lambda/dartsy-tournament-service'],
    ['match_completed', '/aws/lambda/dartsy-match-completion'],
    ['round_the_board_completed', '/aws/lambda/dartsy-round-the-board-completion'],
    ['bobs_27_completed', '/aws/lambda/dartsy-round-the-board-completion'],
    ['finish_121_completed', '/aws/lambda/dartsy-round-the-board-completion'],
    ['cricket_completed', '/aws/lambda/dartsy-round-the-board-completion'],
    ['live_publish_failed', '/aws/lambda/dartsy-tournament-service'],
  ])('counts %s daily on the Usage dashboard, from %s', (event, logGroup) => {
    expect(queries('Dartsy-Usage')).toContainEqual(
      `SOURCE '${logGroup}' | filter event = "${event}"\n| stats count(*) as count by bin(1d)`,
    );
  });

  it("graphs live viewing's Event API on the Usage dashboard, found by its dimensions (tournament-live-viewing, D9)", () => {
    const expressions = widgets('Dartsy-Usage')
      .flatMap((widget) => widget.properties.metrics ?? [])
      .map((metric) => (metric as [{ expression?: string }])[0].expression)
      .filter((expression) => expression?.includes('AWS/AppSync'));
    expect(expressions).toEqual(
      ['ActiveConnections', 'SubscribeSuccess', 'SubscribeClientError', 'InboundMessages', 'OutboundMessages'].map(
        (name) => `SEARCH('{AWS/AppSync,EventAPIId,ChannelNamespaceName} MetricName="${name}"', 'Sum', 3600)`,
      ),
    );
  });

  it('counts sign-ins on the Usage dashboard from Cognito', () => {
    expect(metricsText('Dartsy-Usage')).toContain('"FederationSuccesses"');
  });
});
