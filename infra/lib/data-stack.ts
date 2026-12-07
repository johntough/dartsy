import { RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import { AttributeType, Billing, TableV2 } from 'aws-cdk-lib/aws-dynamodb';
import type { Construct } from 'constructs';

/**
 * A hard ceiling on each table's on-demand throughput, in request units per second: a guard against a runaway loop or
 * abuse running up the bill, not a capacity setting. Real use is a handful of requests per match (the UI saves only at
 * the end of each leg), so this is far above it. Requests past it are throttled, not billed: raise it if real traffic
 * ever gets close. A write of a full leg's match (about 2-3 KB) costs about 3 write units.
 */
const MAX_REQUEST_UNITS_PER_SECOND = 10;

const billing = Billing.onDemand({
  maxReadRequestUnits: MAX_REQUEST_UNITS_PER_SECOND,
  maxWriteRequestUnits: MAX_REQUEST_UNITS_PER_SECOND,
});

/**
 * The stateful resources: the DynamoDB tables (and, next, the match-completion queue).
 *
 * Kept apart from the stacks holding the Lambdas and API so those can be changed, or even torn down and redeployed,
 * without any risk to the data. The table definitions mirror dynamodb/init.sh, which creates the same tables in
 * DynamoDB Local: keep the two in step.
 */
export class DataStack extends Stack {
  /** User profiles and lifetime stats. Read and written by both Lambdas. */
  readonly usersTable: TableV2;
  /** In-progress match state. match-engine only; items expire through TTL. */
  readonly matchesTable: TableV2;

  constructor(scope: Construct, id: string, props: StackProps) {
    super(scope, id, { ...props, terminationProtection: true });

    this.usersTable = new TableV2(this, 'UsersTable', {
      tableName: 'dartsy-users',
      partitionKey: { name: 'idpSubject', type: AttributeType.STRING },
      billing,
      // Lifetime stats can't be rebuilt from anywhere else, so keep 35 days of point-in-time recovery.
      // Billed per GB of table data: a fraction of a cent at this size.
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      deletionProtection: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    this.matchesTable = new TableV2(this, 'MatchesTable', {
      tableName: 'dartsy-matches',
      partitionKey: { name: 'matchId', type: AttributeType.STRING },
      billing,
      // Epoch seconds, set by match-engine on every save (24 h while in progress, 1 h once finished).
      timeToLiveAttribute: 'expiresAt',
      // Short-lived state: no point-in-time recovery. Still protected, as deleting it ends every match in progress.
      deletionProtection: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });
  }
}
