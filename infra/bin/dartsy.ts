import { App, Tags } from 'aws-cdk-lib';
import { DataStack } from '../lib/data-stack.ts';
import { LeagueServiceStack } from '../lib/league-service-stack.ts';
import { MatchCompletionStack } from '../lib/match-completion-stack.ts';
import { MatchEngineStack } from '../lib/match-engine-stack.ts';
import { MonitoringStack } from '../lib/monitoring-stack.ts';
import { TournamentServiceStack } from '../lib/tournament-service-stack.ts';

// Everything lives in London, next to the Cognito user pool (dartsy-dev, eu-west-2_WxOPJ2KgQ) and the UK userbase.
// Pinned rather than taken from the CLI profile, so a deploy can never land in another account or region.
const env = { account: '982081071683', region: 'eu-west-2' };
const userPoolId = 'eu-west-2_WxOPJ2KgQ';
const appClientId = '16c24g79tss1u1gaabckq36rts';
// DartsyMatchEngine's HTTP API: made by hand and imported, so its ID is fixed.
const apiId = '7976nd67z3';

const app = new App();

const data = new DataStack(app, 'DartsyData', {
  env,
  description: 'Dartsy stateful resources: DynamoDB tables',
});

const matchCompletion = new MatchCompletionStack(app, 'DartsyMatchCompletion', {
  env,
  description: 'Dartsy match-completion Lambdas: completed matches to lifetime stats, practice games to their histories',
});
// Deploy order only: the stack builds the table and queue ARNs from their names, so there are no exports between them.
matchCompletion.addStackDependency(data);

const matchEngine = new MatchEngineStack(app, 'DartsyMatchEngine', {
  env,
  description: 'Dartsy match-engine Lambda behind an HTTP API with a Cognito JWT authorizer',
  userPoolId,
  appClientId,
  cognitoDomain: 'dartsy-dev.auth.eu-west-2.amazoncognito.com',
  // Local dev, Amplify Hosting's preview environment, and production. Each must also be a callback/sign-out URL of
  // the Cognito app client (with a trailing slash there).
  corsAllowedOrigins: [
    'http://localhost:3000',
    'https://preview-njjf--dartsy.amplify.app',
    'https://www.dartsy.co.uk',
  ],
});
matchEngine.addStackDependency(data);

const tournamentService = new TournamentServiceStack(app, 'DartsyTournamentService', {
  env,
  description: "Dartsy tournament-service Lambda: tournaments and venues, on match-engine's HTTP API",
  appUrl: 'https://www.dartsy.co.uk',
  apiId,
  userPoolId,
  appClientId,
});
tournamentService.addStackDependency(data);
// Its stage sets throttles for some of tournament-service's routes, which must exist first. CI deploys in this order.
matchEngine.addStackDependency(tournamentService);

const leagueService = new LeagueServiceStack(app, 'DartsyLeagueService', {
  env,
  description: "Dartsy league-service Lambda: leagues, on match-engine's HTTP API",
  apiId,
  userPoolId,
  appClientId,
});
leagueService.addStackDependency(data);
// As tournament-service's: its busiest routes will have throttles on the stage, so they must exist first.
matchEngine.addStackDependency(leagueService);

// Dashboards and alarms. Metrics are found by name, so it references no other stack and can deploy at any time.
const monitoring = new MonitoringStack(app, 'DartsyMonitoring', {
  env,
  description: 'Dartsy dashboards (Health, Usage) and alarms, notifying the dartsy-alarms SNS topic',
  apiId,
  amplifyAppName: 'dartsy',
  amplifyEnvironmentName: 'production',
  userPoolId,
  appClientId,
});

for (const stack of [data, matchCompletion, matchEngine, tournamentService, leagueService, monitoring]) {
  Tags.of(stack).add('project', 'dartsy');
}
