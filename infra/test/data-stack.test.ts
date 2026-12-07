import { App } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { DataStack } from '../lib/data-stack.ts';

const template = Template.fromStack(
  new DataStack(new App(), 'DartsyData', { env: { account: '111111111111', region: 'eu-west-2' } }),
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
});
