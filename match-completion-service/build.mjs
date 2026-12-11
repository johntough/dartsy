// Bundles the two Lambda handlers (match completion, and Round the Board) and the local SQS poller into single ESM files under dist/.
// The AWS SDK is bundled too (not taken from the Lambda runtime), so its version is the one in package-lock.json.
import { build } from 'esbuild';

const shared = {
  bundle: true,
  platform: 'node',
  target: 'node26',
  format: 'esm',
  // Prefer the ESM builds of dependencies; fall back to CommonJS where that's all a package ships.
  mainFields: ['module', 'main'],
  // Bundled CommonJS code may still call require() for Node built-ins, which ESM doesn't define.
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
  sourcemap: true,
  legalComments: 'none',
  logLevel: 'info',
};

await build({ ...shared, entryPoints: ['src/handler.ts'], outfile: 'dist/handler.mjs' });
await build({ ...shared, entryPoints: ['src/round-the-board-handler.ts'], outfile: 'dist/round-the-board-handler.mjs' });

if (process.argv.includes('--poller')) {
  await build({ ...shared, entryPoints: ['local/sqs-poller.ts'], outfile: 'dist/sqs-poller.mjs' });
}
