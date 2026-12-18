// Bundles the Lambda handler and the local HTTP API gateway into single ESM files under dist/.
// The AWS SDK is bundled too (not taken from the Lambda runtime), so its version is the one in package-lock.json.
import path from 'node:path';
import { build } from 'esbuild';

const options = {
  bundle: true,
  platform: 'node',
  target: 'node26',
  format: 'esm',
  // Prefer the ESM builds of dependencies; fall back to CommonJS where that's all a package ships.
  mainFields: ['module', 'main'],
  // @dartsy/shared is linked from ../shared, so its own import of zod would resolve from shared/node_modules. This uses the
  // service's copy for both: one copy in the bundle, and a build needs no `npm ci` in shared/.
  alias: { zod: path.resolve('node_modules/zod') },
  // Bundled CommonJS code may still call require() for Node built-ins, which ESM doesn't define.
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
  sourcemap: true,
  legalComments: 'none',
  logLevel: 'info',
};

await build({ ...options, entryPoints: ['src/handler.ts'], outfile: 'dist/handler.mjs' });

if (process.argv.includes('--gateway')) {
  await build({ ...options, entryPoints: ['local/gateway.ts'], outfile: 'dist/gateway.mjs' });
}
