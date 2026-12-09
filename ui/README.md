# Firebase Studio

This is a NextJS starter in Firebase Studio.

## Getting Started

To get started, take a look at `src/app/page.tsx`.

## Configuration

The UI reads its settings from `NEXT_PUBLIC_*` variables, inlined at build time: the Cognito user pool, client and
domain, the app's URL, and match-engine's URL (`NEXT_PUBLIC_MATCH_ENGINE_URL`). Copy `.env.local.example` to
`.env.local` for `npm run dev`; under docker compose they come from the repository root `.env` instead.

Run `npm run typecheck` after changing code: `next build` doesn't fail on type errors.
