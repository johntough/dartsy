import { Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { appWithCdkJsonContext } from './app.ts';
import { DataStack } from '../lib/data-stack.ts';

const template = Template.fromStack(
  new DataStack(appWithCdkJsonContext(), 'DartsyData', { env: { account: '111111111111', region: 'eu-west-2' } }),
);

const tables = template.findResources('AWS::DynamoDB::GlobalTable');
const table = (name: string) => {
  const found = Object.values(tables).find((t) => t.Properties.TableName === name);
  if (!found) throw new Error(`no table ${name}`);
  return found;
};

describe('DataStack', () => {
  it('has exactly the eleven tables', () => {
    expect(Object.keys(tables)).toHaveLength(11);
  });

  // Same keys as dynamodb/init.sh and the Lambdas' repositories.
  it.each([
    ['dartsy-users', 'idpSubject'],
    ['dartsy-matches', 'matchId'],
  ])('%s is keyed on %s, on demand, and can never be deleted by a deploy', (name, key) => {
    const t = table(name);
    expect(t.Properties.KeySchema).toEqual([{ AttributeName: key, KeyType: 'HASH' }]);
    expect(t.Properties.BillingMode).toBe('PAY_PER_REQUEST');
    expect(t.DeletionPolicy).toBe('Retain');
    expect(t.UpdateReplacePolicy).toBe('Retain');
    expect(t.Properties.Replicas[0].DeletionProtectionEnabled).toBe(true);
  });

  it.each(['dartsy-users', 'dartsy-matches', 'dartsy-match-history', 'dartsy-round-the-board-history', 'dartsy-bobs-27-history', 'dartsy-finish-121-history', 'dartsy-cricket-history', 'dartsy-venues'])('%s has a throughput ceiling of 10 request units a second', (name) => {
    const t = table(name);
    expect(t.Properties.WriteOnDemandThroughputSettings).toEqual({ MaxWriteRequestUnits: 10 });
    expect(t.Properties.Replicas[0].ReadOnDemandThroughputSettings).toEqual({ MaxReadRequestUnits: 10 });
  });

  it('expires matches on expiresAt', () => {
    expect(table('dartsy-matches').Properties.TimeToLiveSpecification).toEqual({
      AttributeName: 'expiresAt',
      Enabled: true,
    });
  });

  it('keeps point-in-time recovery on everything kept, not on short-lived matches', () => {
    const pitr = (name: string) =>
      table(name).Properties.Replicas[0].PointInTimeRecoverySpecification?.PointInTimeRecoveryEnabled ?? false;
    expect(pitr('dartsy-users')).toBe(true);
    expect(pitr('dartsy-match-history')).toBe(true);
    expect(pitr('dartsy-round-the-board-history')).toBe(true);
    expect(pitr('dartsy-bobs-27-history')).toBe(true);
    expect(pitr('dartsy-finish-121-history')).toBe(true);
    expect(pitr('dartsy-cricket-history')).toBe(true);
    expect(pitr('dartsy-tournaments')).toBe(true);
    expect(pitr('dartsy-venues')).toBe(true);
    expect(pitr('dartsy-tournament-scoring')).toBe(true);
    expect(pitr('dartsy-leagues')).toBe(true);
    expect(pitr('dartsy-matches')).toBe(false);
  });

  describe('match history', () => {
    const history = () => table('dartsy-match-history');

    // Same keys as dynamodb/init.sh and both Lambdas' history repositories.
    it('is keyed on idpSubject and matchId, on demand, and can never be deleted by a deploy', () => {
      const t = history();
      expect(t.Properties.KeySchema).toEqual([
        { AttributeName: 'idpSubject', KeyType: 'HASH' },
        { AttributeName: 'matchId', KeyType: 'RANGE' },
      ]);
      expect(t.Properties.BillingMode).toBe('PAY_PER_REQUEST');
      expect(t.DeletionPolicy).toBe('Retain');
      expect(t.UpdateReplacePolicy).toBe('Retain');
      expect(t.Properties.Replicas[0].DeletionProtectionEnabled).toBe(true);
      expect(t.Properties.TimeToLiveSpecification).toBeUndefined();
    });

    // match-engine queries the index by this name (src/match-history-repository.ts).
    it('lists a user\'s matches by completedAt, projecting the summary but not the legs', () => {
      expect(history().Properties.LocalSecondaryIndexes).toEqual([
        {
          IndexName: 'byCompletedAt',
          KeySchema: [
            { AttributeName: 'idpSubject', KeyType: 'HASH' },
            { AttributeName: 'completedAt', KeyType: 'RANGE' },
          ],
          Projection: { ProjectionType: 'INCLUDE', NonKeyAttributes: ['summary'] },
        },
      ]);
    });
  });

  describe.each([
    ['Round the Board', 'dartsy-round-the-board-history'],
    ["Bob's 27", 'dartsy-bobs-27-history'],
    ['121 Finish', 'dartsy-finish-121-history'],
    ['Cricket', 'dartsy-cricket-history'],
  ])('%s history', (_, name) => {
    const history = () => table(name);

    // Same keys as dynamodb/init.sh and match-completion-service/src/round-the-board.ts, bobs-27.ts, finish-121.ts and
    // cricket.ts.
    it('is keyed on idpSubject and gameId, on demand, and can never be deleted by a deploy', () => {
      const t = history();
      expect(t.Properties.KeySchema).toEqual([
        { AttributeName: 'idpSubject', KeyType: 'HASH' },
        { AttributeName: 'gameId', KeyType: 'RANGE' },
      ]);
      expect(t.Properties.BillingMode).toBe('PAY_PER_REQUEST');
      expect(t.DeletionPolicy).toBe('Retain');
      expect(t.UpdateReplacePolicy).toBe('Retain');
      expect(t.Properties.Replicas[0].DeletionProtectionEnabled).toBe(true);
      expect(t.Properties.TimeToLiveSpecification).toBeUndefined();
    });

    it("lists a user's games by completedAt, projecting everything", () => {
      expect(history().Properties.LocalSecondaryIndexes).toEqual([
        {
          IndexName: 'byCompletedAt',
          KeySchema: [
            { AttributeName: 'idpSubject', KeyType: 'HASH' },
            { AttributeName: 'completedAt', KeyType: 'RANGE' },
          ],
          Projection: { ProjectionType: 'ALL' },
        },
      ]);
    });
  });

  describe('tournaments', () => {
    const tournaments = () => table('dartsy-tournaments');
    // Same as tournament-service/test/dynamodb-local.ts and dynamodb/init.sh.
    const summary = ['name', 'venueName', 'startsAt', 'playerCount', 'champion', 'creatorName'];

    // Same keys as dynamodb/init.sh and tournament-service/src/tournament-repository.ts.
    it('is keyed on tournamentId, on demand, and can never be deleted by a deploy', () => {
      const t = tournaments();
      expect(t.Properties.KeySchema).toEqual([{ AttributeName: 'tournamentId', KeyType: 'HASH' }]);
      expect(t.Properties.BillingMode).toBe('PAY_PER_REQUEST');
      expect(t.DeletionPolicy).toBe('Retain');
      expect(t.UpdateReplacePolicy).toBe('Retain');
      expect(t.Properties.Replicas[0].DeletionProtectionEnabled).toBe(true);
      expect(t.Properties.TimeToLiveSpecification).toBeUndefined();
    });

    it('has a throughput ceiling of 100 request units a second, for its bigger items', () => {
      expect(tournaments().Properties.WriteOnDemandThroughputSettings).toEqual({ MaxWriteRequestUnits: 100 });
      expect(tournaments().Properties.Replicas[0].ReadOnDemandThroughputSettings).toEqual({ MaxReadRequestUnits: 100 });
    });

    // tournament-service queries the indexes by these names (src/tournament-repository.ts).
    it('lists the tournaments with each status, and at each venue, by start, projecting only what a list shows', () => {
      const indexes = tournaments().Properties.GlobalSecondaryIndexes;
      expect(indexes).toEqual([
        {
          IndexName: 'byStatus',
          KeySchema: [
            { AttributeName: 'status', KeyType: 'HASH' },
            { AttributeName: 'startOrder', KeyType: 'RANGE' },
          ],
          Projection: { ProjectionType: 'INCLUDE', NonKeyAttributes: [...summary, 'venueKey'] },
          WriteOnDemandThroughputSettings: { MaxWriteRequestUnits: 10 },
        },
        {
          IndexName: 'byVenueStartsAt',
          KeySchema: [
            { AttributeName: 'venueKey', KeyType: 'HASH' },
            { AttributeName: 'startOrder', KeyType: 'RANGE' },
          ],
          // Each index's own key is projected without being listed.
          Projection: { ProjectionType: 'INCLUDE', NonKeyAttributes: [...summary, 'status'] },
          WriteOnDemandThroughputSettings: { MaxWriteRequestUnits: 10 },
        },
        {
          IndexName: 'byCreator',
          KeySchema: [
            { AttributeName: 'creatorSubject', KeyType: 'HASH' },
            { AttributeName: 'tournamentId', KeyType: 'RANGE' },
          ],
          Projection: { ProjectionType: 'KEYS_ONLY' },
          WriteOnDemandThroughputSettings: { MaxWriteRequestUnits: 10 },
        },
      ]);
    });

    it('caps reads of each index at 10 request units a second (a list page is about 1)', () => {
      expect(tournaments().Properties.Replicas[0].GlobalSecondaryIndexes).toEqual([
        { IndexName: 'byStatus', ReadOnDemandThroughputSettings: { MaxReadRequestUnits: 10 } },
        { IndexName: 'byVenueStartsAt', ReadOnDemandThroughputSettings: { MaxReadRequestUnits: 10 } },
        { IndexName: 'byCreator', ReadOnDemandThroughputSettings: { MaxReadRequestUnits: 10 } },
      ]);
    });

    // Same keys as dynamodb/init.sh and tournament-service/src/venue.ts.
    it('keeps every venue under one partition key, by its normalised name, and never deletes them in a deploy', () => {
      const t = table('dartsy-venues');
      expect(t.Properties.KeySchema).toEqual([
        { AttributeName: 'scope', KeyType: 'HASH' },
        { AttributeName: 'venueKey', KeyType: 'RANGE' },
      ]);
      expect(t.DeletionPolicy).toBe('Retain');
      expect(t.Properties.Replicas[0].DeletionProtectionEnabled).toBe(true);
    });
  });

  // Same keys as dynamodb/init.sh.
  it('keeps tournament scoring by tournament and item, on demand, for good, and never deletes it in a deploy', () => {
    const t = table('dartsy-tournament-scoring');
    // One leg saved is about 12 write units, and 8 boards can finish one in the same second.
    expect(t.Properties.WriteOnDemandThroughputSettings).toEqual({ MaxWriteRequestUnits: 100 });
    expect(t.Properties.Replicas[0].ReadOnDemandThroughputSettings).toEqual({ MaxReadRequestUnits: 100 });
    expect(t.Properties.KeySchema).toEqual([
      { AttributeName: 'tournamentId', KeyType: 'HASH' },
      { AttributeName: 'itemKey', KeyType: 'RANGE' },
    ]);
    expect(t.Properties.BillingMode).toBe('PAY_PER_REQUEST');
    expect(t.Properties.GlobalSecondaryIndexes).toBeUndefined();
    expect(t.Properties.TimeToLiveSpecification).toBeUndefined();
    expect(t.DeletionPolicy).toBe('Retain');
    expect(t.UpdateReplacePolicy).toBe('Retain');
    expect(t.Properties.Replicas[0].DeletionProtectionEnabled).toBe(true);
  });

  describe('leagues', () => {
    const leagues = () => table('dartsy-leagues');

    // Same keys as dynamodb/init.sh.
    it('is keyed on league and item, on demand, and can never be deleted by a deploy', () => {
      const t = leagues();
      expect(t.Properties.KeySchema).toEqual([
        { AttributeName: 'leagueId', KeyType: 'HASH' },
        { AttributeName: 'itemKey', KeyType: 'RANGE' },
      ]);
      expect(t.Properties.BillingMode).toBe('PAY_PER_REQUEST');
      expect(t.DeletionPolicy).toBe('Retain');
      expect(t.UpdateReplacePolicy).toBe('Retain');
      expect(t.Properties.Replicas[0].DeletionProtectionEnabled).toBe(true);
    });

    it('expires invitations on expiresAt', () => {
      expect(leagues().Properties.TimeToLiveSpecification).toEqual({ AttributeName: 'expiresAt', Enabled: true });
    });

    it('lists leagues by name, projecting only what a row shows, and finds the ones someone runs', () => {
      expect(leagues().Properties.GlobalSecondaryIndexes).toEqual([
        {
          IndexName: 'byListing',
          KeySchema: [
            { AttributeName: 'listing', KeyType: 'HASH' },
            { AttributeName: 'nameOrder', KeyType: 'RANGE' },
          ],
          Projection: { ProjectionType: 'INCLUDE', NonKeyAttributes: ['summary'] },
          WriteOnDemandThroughputSettings: { MaxWriteRequestUnits: 100 },
        },
        {
          IndexName: 'byAdministrator',
          KeySchema: [
            { AttributeName: 'adminSubject', KeyType: 'HASH' },
            { AttributeName: 'leagueId', KeyType: 'RANGE' },
          ],
          Projection: { ProjectionType: 'KEYS_ONLY' },
          WriteOnDemandThroughputSettings: { MaxWriteRequestUnits: 100 },
        },
      ]);
    });

    it('has a throughput ceiling of 100 request units a second, on the table and both indexes', () => {
      expect(leagues().Properties.WriteOnDemandThroughputSettings).toEqual({ MaxWriteRequestUnits: 100 });
      const [replica] = leagues().Properties.Replicas;
      expect(replica.ReadOnDemandThroughputSettings).toEqual({ MaxReadRequestUnits: 100 });
      expect(replica.GlobalSecondaryIndexes).toEqual([
        { IndexName: 'byListing', ReadOnDemandThroughputSettings: { MaxReadRequestUnits: 100 } },
        { IndexName: 'byAdministrator', ReadOnDemandThroughputSettings: { MaxReadRequestUnits: 100 } },
      ]);
    });
  });

  describe('queues', () => {
    const queues = template.findResources('AWS::SQS::Queue');
    const queue = (name: string) => {
      const found = Object.entries(queues).find(([, q]) => q.Properties.QueueName === name);
      if (!found) throw new Error(`no queue ${name}`);
      return { logicalId: found[0], Properties: found[1].Properties as Record<string, unknown> };
    };

    it('has exactly the four queues, all FIFO, deduplicated by ID, SQS-encrypted and retained', () => {
      expect(Object.keys(queues)).toHaveLength(4);
      for (const q of Object.values(queues)) {
        expect(q.Properties).toMatchObject({ FifoQueue: true, ContentBasedDeduplication: false, SqsManagedSseEnabled: true });
        expect(q.DeletionPolicy).toBe('Retain');
      }
    });

    // Same settings as elasticmq/elasticmq.conf.
    it.each([
      ['dartsy-match-completion.fifo', 'dartsy-match-completion-dlq.fifo'],
      ['dartsy-round-the-board-complete.fifo', 'dartsy-round-the-board-complete-dlq.fifo'],
    ])('%s dead-letters after 3 failed receives, with a 60 s visibility timeout', (mainName, dlqName) => {
      const main = queue(mainName);
      const dlq = queue(dlqName);
      expect(main.Properties.VisibilityTimeout).toBe(60);
      expect(main.Properties.RedrivePolicy).toEqual({
        deadLetterTargetArn: { 'Fn::GetAtt': [dlq.logicalId, 'Arn'] },
        maxReceiveCount: 3,
      });
    });

    it.each(['dartsy-match-completion-dlq.fifo', 'dartsy-round-the-board-complete-dlq.fifo'])(
      '%s keeps dead letters for the maximum 14 days',
      (name) => {
        expect(queue(name).Properties.MessageRetentionPeriod).toBe(14 * 24 * 60 * 60);
      },
    );
  });
});
