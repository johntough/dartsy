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
  it('has exactly the two tables', () => {
    expect(Object.keys(tables)).toHaveLength(2);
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

  it.each(['dartsy-users', 'dartsy-matches'])('%s has a throughput ceiling of 10 request units a second', (name) => {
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

  it('keeps point-in-time recovery on users only', () => {
    const pitr = (name: string) =>
      table(name).Properties.Replicas[0].PointInTimeRecoverySpecification?.PointInTimeRecoveryEnabled ?? false;
    expect(pitr('dartsy-users')).toBe(true);
    expect(pitr('dartsy-matches')).toBe(false);
  });

  describe('match-completion queues', () => {
    const queues = template.findResources('AWS::SQS::Queue');
    const queue = (name: string) => {
      const found = Object.entries(queues).find(([, q]) => q.Properties.QueueName === name);
      if (!found) throw new Error(`no queue ${name}`);
      return { logicalId: found[0], Properties: found[1].Properties as Record<string, unknown> };
    };

    it('has exactly the two queues, both FIFO, deduplicated by ID, SQS-encrypted and retained', () => {
      expect(Object.keys(queues)).toHaveLength(2);
      for (const q of Object.values(queues)) {
        expect(q.Properties).toMatchObject({ FifoQueue: true, ContentBasedDeduplication: false, SqsManagedSseEnabled: true });
        expect(q.DeletionPolicy).toBe('Retain');
      }
    });

    // Same settings as elasticmq/elasticmq.conf.
    it('sends a match to the dead-letter queue after 3 failed receives, with a 60 s visibility timeout', () => {
      const main = queue('dartsy-match-completion.fifo');
      const dlq = queue('dartsy-match-completion-dlq.fifo');
      expect(main.Properties.VisibilityTimeout).toBe(60);
      expect(main.Properties.RedrivePolicy).toEqual({
        deadLetterTargetArn: { 'Fn::GetAtt': [dlq.logicalId, 'Arn'] },
        maxReceiveCount: 3,
      });
    });

    it('keeps dead letters for the maximum 14 days', () => {
      expect(queue('dartsy-match-completion-dlq.fifo').Properties.MessageRetentionPeriod).toBe(14 * 24 * 60 * 60);
    });
  });
});
