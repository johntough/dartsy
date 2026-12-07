import { execFileSync } from 'node:child_process';
import { copyFileSync } from 'node:fs';
import path from 'node:path';
import { AssetHashType, DockerImage } from 'aws-cdk-lib';
import { Code } from 'aws-cdk-lib/aws-lambda';

/** The repo's root: each service is a directory in it. */
const REPO_ROOT = path.join(import.meta.dirname, '..', '..');

/**
 * A Node service's Lambda code: the service's own esbuild build (`node build.mjs`, writing dist/handler.mjs), run at
 * synth time, so a deploy always ships what's in the repo. Only the bundle and its source map go in the zip. The Docker
 * image is a fallback CDK requires but never uses here, as the local build always succeeds or fails outright.
 */
export function serviceCode(serviceDirName: string): Code {
  const serviceDir = path.join(REPO_ROOT, serviceDirName);
  return Code.fromAsset(serviceDir, {
    assetHashType: AssetHashType.OUTPUT,
    bundling: {
      image: DockerImage.fromRegistry('public.ecr.aws/lambda/nodejs:26'),
      local: {
        tryBundle(outputDir: string): boolean {
          execFileSync(process.execPath, ['build.mjs'], { cwd: serviceDir, stdio: ['ignore', 'ignore', 'inherit'] });
          for (const file of ['handler.mjs', 'handler.mjs.map']) {
            copyFileSync(path.join(serviceDir, 'dist', file), path.join(outputDir, file));
          }
          return true;
        },
      },
    },
  });
}
