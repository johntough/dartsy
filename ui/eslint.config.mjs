// ESLint, run by `npm run lint` and in CI (`next build` no longer lints, as of Next 16).
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const config = [
  {
    // Build output and generated files, as in .gitignore.
    ignores: [".next/", ".amplify/", "build/", "coverage/", "reports/", "test-results/", "playwright-report/", "next-env.d.ts"],
  },
  // core-web-vitals: Next's rules, React's, React hooks' (rules-of-hooks, exhaustive-deps) and a11y basics.
  // typescript: typescript-eslint's recommended rules.
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    rules: {
      // Off until the dart images move to next/image, which changes how they load: a change to test on its own.
      "@next/next/no-img-element": "off",
      // Off until Inter moves from the Google Fonts <link> in src/app/layout.tsx to next/font, which serves it from
      // this site (faster, and no request to Google): a visual change for its own PR.
      "@next/next/no-page-custom-font": "off",
    },
  },
  {
    // Playwright's fixtures call use(), which the React hooks rule takes for a hook.
    files: ["e2e/**/*.ts"],
    rules: { "react-hooks/rules-of-hooks": "off" },
  },
  {
    // The app's code imports Zod from src/lib/zod.ts, which sets it up for the CSP. Tests run outside the browser.
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/zod.ts", "src/**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", { paths: [{ name: "zod", message: "Import z from @/lib/zod (see there)." }] }],
    },
  },
];

export default config;
