import { readFileSync } from 'node:fs';
import path from 'node:path';
import { App } from 'aws-cdk-lib';

/**
 * An App with cdk.json's context (its feature flags), as `cdk synth` uses. A bare `new App()` runs with none of them,
 * so tests would check a different template from the one deployed (ARNs with an AWS::Partition token, for example).
 */
export function appWithCdkJsonContext(): App {
  const cdkJson = JSON.parse(readFileSync(path.join(import.meta.dirname, '..', 'cdk.json'), 'utf8'));
  return new App({ context: cdkJson.context });
}
