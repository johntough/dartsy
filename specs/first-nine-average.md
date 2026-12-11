# Spec: First 9 average

**Status:** Implemented 2026-12-11. Unit, integration and Playwright tests pass in all three services; mutation tests at 100% (ui, match-engine, match-completion-service); typecheck and lint clean. The full-stack Playwright test (`npm run test:stack`) was not run locally; it runs on main in CI.

## Goal

Show a **First 9 Average** next to the existing three-dart average:

- **Match stats** (`MatchStats`): a "First 9 Average" row under "Match Average", for both players, bots included, with the higher one highlighted as the other rows do.
- **Lifetime stats** (`LifetimeStatsPage`): a "First 9 Average" row under "Lifetime Average", for the signed-in player. It shows "-" until there is data.

The overall average is unchanged and still counts every dart.

## Decisions

| # | Decision | Notes |
|---|---|---|
| D1 | **First 9 = the first three visits of every leg**, averaged across all legs: `firstNineScore / firstNineDartsThrown × 3`. | The standard darts definition (as on PDC stat sheets). The alternative, only the first 9 darts of the match, would be one figure per match and a near-meaningless lifetime figure. Confirmed. |
| D2 | **Darts counted as the overall average counts them:** a scored or bust visit is 3 darts (a bust scores 0); a checkout within the first three visits counts the darts it actually used. | From 501 a leg can't end before dart 9, but lower starting scores can, so a leg may give fewer than 9. |
| D3 | **Two running totals per player in the match**: `firstNineScore` and `firstNineDartsThrown` on `UserMatchState`, kept up to date in `applyVisit` while the visit is one of the leg's first three (`before.scores.length < 3`). | They can't be worked out at the end: a leg's visits (`scores`) are cleared when the next leg starts. The same pattern as `totalMatchScore` / `totalMatchDartsThrown`. |
| D4 | **Score corrections adjust it:** `editVisit` on one of the leg's first three visits changes `firstNineScore` by the difference. Darts don't change (a correction is never a checkout). *Later:* a correction to the score that was left does become the checkout; the leg is rewound to before that visit (its visits and darts taken back off, first 9 included) and the checkout applied with the darts chosen, like any other. | |
| D5 | **Lifetime: two new fields in the `lifetimeStats` map**, `firstNineScore` and `firstNineDartsThrown`, added up by match-completion-service. The UI works out `firstNineAverage` as it does `lifetimeAverage`. | Same attribute (`lifetimeStats`), so no IAM or table change. |
| D6 | **No backfill.** A missing field reads as 0 (as for every stat), so the lifetime first 9 average covers only matches finished after release, and is "-" until one is. | Past matches' visits aren't kept, so it can't be rebuilt. The lifetime row shows "-" while `firstNineDartsThrown` is 0. |
| D7 | **Bots: match stats only.** Nothing extra needed: bot visits go through `applyVisit` like any other. Lifetime stats remain the initiator's only, as today. | |
| D8 | **New plausibility rules in match-engine** (`match-rules.ts`), since lifetime stats come from these totals: both fields non-negative; `firstNineDartsThrown ≤ totalMatchDartsThrown`; `firstNineScore ≤ totalMatchScore`; `firstNineScore ≤ 60 × firstNineDartsThrown`; `firstNineDartsThrown ≤ 9 × (legs played + 1)`. Only upper bounds: a match stored before the totals existed carries 0s and must still pass. | `match-requests.contract.test.ts` plays simulated matches through these rules, so a rule that rejects a real game fails there. |
| D9 | **Rollout: backend first** (match-engine and match-completion-service), then the UI. | match-engine's and match-completion's schemas drop unknown keys, so a UI released first would have its new fields dropped, and the UI's strict response schema would then reject `GET /match/restore`. With the backend first, older UIs simply send no fields, read as 0. |
| D10 | **In-progress matches stored in the browser at release get 0s** (`match-storage.ts` schema: default 0 for the two fields) rather than failing to load. | Their first 9 average covers only legs played after the update. `MatchSchema` is shared with the restore response; match-engine always sends the fields, which `match-responses.contract.test.ts` covers. |
| D11 | **The lifetime "3-Dart Average" is renamed "Lifetime Average".** | Pairs with "First 9 Average" as "Match Average" does on match stats: both name what they cover, and both are three-dart averages. |

## Changes

| Area | File | Change |
|---|---|---|
| UI | `ui/src/lib/types.ts` | `firstNineScore`, `firstNineDartsThrown` on `UserMatchState`; `firstNineScore`, `firstNineDartsThrown`, `firstNineAverage` on `LifetimeStats`. |
| UI | `ui/src/lib/visit.ts` | `FIRST_NINE_VISITS`; `applyVisit` adds to the totals for a leg's first three visits. |
| UI | `ui/src/lib/score-edit.ts` | `editVisit` adjusts `firstNineScore` (D4). |
| UI | `ui/src/lib/match-storage.ts` | Schema fields, defaulting to 0 (D10); new matches start at 0. |
| UI | `ui/src/lib/match-responses.ts` | Lifetime schema fields; `firstNineAverage` via `threeDartAverage`. |
| UI | `ui/src/hooks/use-game.ts` | `PlayerStats` gains the two fields; `firstNineAverages` alongside `matchAverages`. |
| UI | `ui/src/app/page.tsx` | Passes `firstNineAverages` to `MatchStats`. |
| UI | `ui/src/lib/match-requests.ts` | New matches start both totals at 0. |
| UI | `ui/src/components/match-stats.tsx` | "First 9 Average" row with highlight. |
| UI | `ui/src/components/lifetime-stats-page.tsx` | "First 9 Average" row. |
| UI | `ui/src/test/fake-match-engine.ts` | New lifetime fields. |
| match-engine | `src/match-state.ts` | `firstNineScore`, `firstNineDartsThrown` (`javaInt`) on `UserMatchStateSchema`. |
| match-engine | `src/match-service.ts` | New matches start both totals at 0. |
| match-engine | `src/match-rules.ts` | D8 rules. |
| match-engine | `src/user-repository.ts` | Fields in `LifetimeStats` / `EMPTY_LIFETIME_STATS`, so `GET /user/me/lifetimeStats` returns them. |
| match-completion | `src/match-state.ts` | Fields in `playerFields`. |
| match-completion | `src/match-completion.ts` | Fields in `LifetimeStats` / `EMPTY_LIFETIME_STATS`; `applyMatchStats` adds them. `user-requests.ts` picks them up from `EMPTY_LIFETIME_STATS` with no change. |
| Fixtures | `match-engine/events/*.json`, `test/fixtures/*.json`, `match-completion-service/events/*.json`, `test/fixtures/*.json` | Add the fields. |

## Tests

- **Unit:** `visit.test.ts` (visits 1–3 count, 4+ don't; bust; checkout in visit ≤ 3 with 1–3 darts; resets per leg via `scores` clearing), `score-edit.test.ts`, `match-responses.test.ts`, `use-game.test.tsx`, `lifetime-stats-page.test.tsx`, a match-stats test, `match-rules.test.ts`, `match-completion.test.ts`, `user-requests.test.ts`, match-engine `user-service` / repository contract tests.
- **Contract:** `match-requests.contract.test.ts` (simulated games pass D8) and `match-responses.contract.test.ts` (lifetime fields round-trip).
- **Mutation:** `visit.ts`, `score-edit.ts`, `match-rules.ts`, `match-completion.ts` must stay at 100%.
- **E2E:** Playwright match spec checks the new match stats row; stack e2e checks the lifetime row after a completed match.

## Complexity: 35 / 100

Small in each place and entirely additive, following existing patterns (`totalMatchScore` / `totalMatchDartsThrown` → `totalScore` / `numberOfDartsThrown`). What lifts it above trivial:

- It spans all three services plus three stored shapes (browser storage, the match item, the SQS message and the user item), so there's a deploy order (D9) and compatibility defaults (D10).
- New anti-cheat rules (D8), which have to accept every real game.
- 100% mutation score on the core files means thorough tests for the edge cases (busts, early checkouts, corrections).

Roughly 25 files touched, most of them one or two lines.
