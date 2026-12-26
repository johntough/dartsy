import { defineConfig } from 'vitest/config';
import base from './vitest.config';

/*
 * The unit tests, for Stryker (stryker.config.json): its Vitest runner can't pick a project, and the integration tests
 * need Docker and are too slow to run per mutant. Leaves out the tests that import another service, which
 * Stryker's sandbox (a copy of match-engine alone) doesn't have: the two publisher tests (match-completion-service) and
 * the routes test (tournament-service and league-service). The code they test isn't mutated.
 */
const { projects: _, coverage: __, ...test } = base.test!;

export default defineConfig({
  test: {
    ...test,
    include: ['test/**/*.test.ts'],
    exclude: [
      'test/**/*.integration.test.ts',
      'test/match-completion-publisher.test.ts',
      'test/round-the-board-publisher.test.ts',
      'test/routes.test.ts',
    ],
  },
});
