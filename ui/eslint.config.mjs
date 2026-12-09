// ESLint, run by `npm run lint` and in CI (not by `next build`: next.config.ts sets eslint.ignoreDuringBuilds).
// eslint-config-next 15 ships its rules in ESLint's legacy format; FlatCompat loads them into this flat config.
// When Next is upgraded to 16, its config is flat already: drop FlatCompat and @eslint/eslintrc then.
import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({ baseDirectory: import.meta.dirname });

const config = [
  {
    // Build output and generated files, as in .gitignore.
    ignores: [".next/", ".amplify/", "build/", "coverage/", "next-env.d.ts"],
  },
  // core-web-vitals: Next's rules, React's, React hooks' (rules-of-hooks, exhaustive-deps) and a11y basics.
  // typescript: typescript-eslint's recommended rules.
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    rules: {
      // Off until the dart images move to next/image, which changes how they load: a change to test on its own.
      "@next/next/no-img-element": "off",
      // Off until Inter moves from the Google Fonts <link> in src/app/layout.tsx to next/font, which serves it from
      // this site (faster, and no request to Google): a visual change for its own PR.
      "@next/next/no-page-custom-font": "off",
    },
  },
];

export default config;
