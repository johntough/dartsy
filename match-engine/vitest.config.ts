import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    env: {
      // Keep test output readable; set to INFO or DEBUG to see the function's logs.
      POWERTOOLS_LOG_LEVEL: 'SILENT',
      // handler.ts builds its real clients at import; they're never called in tests, but its config must load.
      MATCH_COMPLETION_QUEUE_URL: 'http://localhost:9324/000000000000/match-completion-queue.fifo',
      ROUND_THE_BOARD_QUEUE_URL: 'http://localhost:9324/000000000000/round-the-board-complete.fifo',
      COGNITO_DOMAIN: 'auth.example.test',
      AWS_REGION: 'eu-west-2',
    },
    // Measured over both projects (npm run test:coverage): the repositories are only exercised by the integration
    // tests, so the unit tests alone would under-report them. CI runs this in the integration job, which has Docker.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reportsDirectory: 'coverage',
      // text for the log, lcov for an IDE or a later Sonar import, json-summary and json for the PR comment (json
      // gives the uncovered lines of each file the PR changes).
      reporter: ['text', 'lcov', 'json-summary', 'json'],
      // Per file, so a well-tested file can't hide an untested one. Set just below what the code has today (every
      // file at 100%): raise them as tests improve, never lower them to get a change through.
      thresholds: {
        perFile: true,
        lines: 95,
        statements: 95,
        functions: 95,
        branches: 90,
      },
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
