import { execFileSync } from 'node:child_process';
import { copyFileSync } from 'node:fs';
import path from 'node:path';
import { AssetHashType, DockerImage } from 'aws-cdk-lib';
import { Code } from 'aws-cdk-lib/aws-lambda';

/** The repo's root: each service is a directory in it. */
const REPO_ROOT = path.join(import.meta.dirname, '..', '..');

/**
 * A Node service's Lambda code: the service's own esbuild build (`node build.mjs`, writing dist/<bundle>.mjs), run at
 * synth time, so a deploy always ships what's in the repo. Only the one bundle and its source map go in the zip: a
 * service with two functions (match-completion-service) gives each its own. The Docker
 * image is a fallback CDK requires but never uses here, as the local build always succeeds or fails outright.
 */
export function serviceCode(serviceDirName: string, bundle = 'handler'): Code {
  const serviceDir = path.join(REPO_ROOT, serviceDirName);
  return Code.fromAsset(serviceDir, {
    assetHashType: AssetHashType.OUTPUT,
    bundling: {
      image: DockerImage.fromRegistry('public.ecr.aws/lambda/nodejs:26'),
      // Unused by the build: here so the bundle is part of the asset's cache key. CDK caches a bundled asset by its
      // directory and options, and the local function below isn't one of them, so without this both of a service's
      // functions would get whichever bundle was built first.
      environment: { DARTSY_BUNDLE: bundle },
      local: {
        tryBundle(outputDir: string): boolean {
          execFileSync(process.execPath, ['build.mjs'], { cwd: serviceDir, stdio: ['ignore', 'ignore', 'inherit'] });
          for (const file of [`${bundle}.mjs`, `${bundle}.mjs.map`]) {
            copyFileSync(path.join(serviceDir, 'dist', file), path.join(outputDir, file));
          }
          return true;
        },
      },
    },
  });
}
