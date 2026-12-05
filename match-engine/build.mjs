// Bundles the Lambda handler and the local HTTP API gateway into single ESM files under dist/.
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

if (process.argv.includes('--gateway')) {
  await build({ ...shared, entryPoints: ['local/gateway.ts'], outfile: 'dist/gateway.mjs' });
}
