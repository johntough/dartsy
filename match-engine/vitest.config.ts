import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    env: {
      // Keep test output readable; set to INFO or DEBUG to see the function's logs.
      POWERTOOLS_LOG_LEVEL: 'SILENT',
    },
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['test/**/*.test.ts'],
          exclude: ['test/**/*.integration.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          include: ['test/**/*.integration.test.ts'],
          // Starting DynamoDB Local (and pulling its image the first time) can be slow.
          hookTimeout: 180_000,
          testTimeout: 30_000,
        },
      },
    ],
  },
});
