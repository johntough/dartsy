import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// One time zone wherever the tests run (CI is in UTC), and one whose clocks change: tournaments' starts are typed and
// shown in local time. Here, before any worker starts, as a test can't change it in a worker thread (Stryker's are).
process.env.TZ = "Europe/London";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    // npm run test:coverage (CI). Over both projects.
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        "src/**/*.test.{ts,tsx}",
        "src/test/**",
        // shadcn/ui primitives: copied in from the generator, wrapping Radix, which tests them. Exercised through the
        // components that use them. If one is changed in a way that matters, take it out of here and test it.
        "src/components/ui/**",
        // Its toast store comes with shadcn/ui too.
        "src/hooks/use-toast.ts",
      ],
      reportsDirectory: "coverage",
      // text for the log, lcov for an IDE or a later Sonar import, json-summary and json for the PR comment (json
      // gives the uncovered lines of each file the PR changes).
      reporter: ["text", "lcov", "json-summary", "json"],
      // Per file, so a well-tested file can't hide an untested one. Set just below the least-covered file today
      // (game-setup-wizard.tsx and match-stats.tsx): raise them as tests improve, never lower them to get a change
      // through.
      thresholds: {
        perFile: true,
        lines: 94,
        statements: 90,
        functions: 89,
        branches: 80,
      },
    },
    projects: [
      {
        extends: true,
        test: {
          // Pure logic, the contract tests and the proxy: no DOM.
          name: "unit",
          include: ["src/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        extends: true,
        test: {
          // Hooks and components, in a simulated browser.
          name: "dom",
          include: ["src/**/*.test.tsx"],
          environment: "happy-dom",
          setupFiles: ["src/test/setup-dom.ts"],
        },
      },
    ],
  },
});
