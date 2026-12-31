import { defineConfig } from 'vitest/config';
import base from './vitest.config';

/*
 * The unit tests, for Stryker (stryker.config.json): its Vitest runner can't pick a project, and the integration tests
 * need Docker and are too slow to run per mutant. Nor the simulations, which are also too slow.
 */
const { projects: _, coverage: __, ...test } = base.test!;

export default defineConfig({
  test: {
    ...test,
    include: ['test/**/*.test.ts'],
    exclude: ['test/**/*.integration.test.ts', 'test/**/*.simulation.test.ts'],
  },
});
