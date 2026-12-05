import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    env: {
      // Keep test output readable; set to INFO or DEBUG to see the function's logs.
      POWERTOOLS_LOG_LEVEL: 'SILENT',
      // handler.ts builds its real clients at import; they're never called in tests, but its config must load.
      MATCH_COMPLETION_QUEUE_URL: 'http://localhost:9324/000000000000/match-completion-queue.fifo',
      COGNITO_DOMAIN: 'auth.example.test',
      AWS_REGION: 'eu-west-2',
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
