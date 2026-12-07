import { App, Tags } from 'aws-cdk-lib';
import { DataStack } from '../lib/data-stack.ts';
import { MatchCompletionStack } from '../lib/match-completion-stack.ts';

// Everything lives in London, next to the Cognito user pool (dartsy-dev, eu-west-2_WxOPJ2KgQ) and the UK userbase.
// Pinned rather than taken from the CLI profile, so a deploy can never land in another account or region.
const env = { account: '982081071683', region: 'eu-west-2' };

const app = new App();

const data = new DataStack(app, 'DartsyData', {
  env,
  description: 'Dartsy stateful resources: DynamoDB tables',
});

const matchCompletion = new MatchCompletionStack(app, 'DartsyMatchCompletion', {
  env,
  description: 'Dartsy match-completion Lambda: completed matches from the queue to lifetime stats',
});
// Deploy order only: the stack builds the table and queue ARNs from their names, so there are no exports between them.
matchCompletion.addStackDependency(data);

for (const stack of [data, matchCompletion]) {
  Tags.of(stack).add('project', 'dartsy');
}
