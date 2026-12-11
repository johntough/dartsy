import { defineConfig } from 'vitest/config';
import base from './vitest.config';

/*
 * The unit tests, for Stryker (stryker.config.json): its Vitest runner can't pick a project, and the integration tests
 * need Docker and are too slow to run per mutant. Leaves out the two publisher tests: they import
 * match-completion-service, which Stryker's sandbox (a copy of match-engine alone) doesn't have, and the publishers
 * aren't mutated.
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
    ],
  },
});
