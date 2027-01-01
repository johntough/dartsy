# Spec: Game history

**Status:** Implemented 2026-12-11. Unit, integration and Playwright tests pass in all three services and infra; mutation tests at 100% (ui, match-engine, match-completion-service); coverage thresholds, typecheck and lint clean. `dynamodb/init.sh` was checked against DynamoDB Local. The full-stack Playwright test (`npm run test:stack`) was not run locally; it runs on main in CI.

## Goal

A signed-in player can look back at every match they finish from the release onwards:

- **List:** a "Game History" button in the header, next to "Lifetime Stats", opens a list of the player's matches, newest first. Each row, laid out like a fixture list (reference screenshot 17993.png), has the day and format on top ("Fri, 11 Dec, 2026 - Best of 5", no time), then the player's name, the legs won by each (the winner's green, the loser's red) and the opponent's name on one line, with each player's match average below their name. A screen reader hears the result as "Won 3–1 vs Bob", then each average. The list loads 20 at a time, with a "Load more" button.
- **Detail:** tapping a row shows that match: the match stats both players got (the existing `MatchStats` component), then every leg, visit by visit, as in the reference screenshot: the player's scores on the left and the opponent's on the right. The winning checkout is highlighted green with the number of darts it took next to it. The loser's score left is shown in red next to their last visit.

## Current state (why there's nothing to show today)

- The matches table (`dartsy-matches`) holds **in-progress state only**, and items expire through TTL (1 h after completion).
- A leg's visits (`scores`) are **cleared when the leg is won** (`MatchService.updateState`), and in the browser when the next leg starts. Only running totals survive a leg.
- The UI saves to the server **only at leg ends**, and a failed save is retried later with the *current* match (browser-match-state spec D6). That match may already be part-way through the next leg. **So the server can't build the history from leg-end saves: a leg whose save failed would be missing.** The browser has to keep the finished legs in the match itself until the match is complete.
- When a match completes, match-engine publishes the whole match to SQS, and match-completion-service adds it to the initiator's `lifetimeStats`. That message is where the history gets written.

## Decisions

| # | Decision | Notes |
|---|---|---|
| D1 | **A new table, `dartsy-match-history`**, with partition key `idpSubject` and sort key `matchId`. | Neither existing table fits. `dartsy-users` has a partition key only. Adding a sort key means replacing the table, and that table holds the lifetime stats, with point-in-time recovery. `dartsy-matches` is keyed by `matchId`, its items expire, and it has no PITR. "userId" is `idpSubject` throughout the codebase (the Cognito `sub`), so the key uses that name. |
| D2 | **A local secondary index, `byCompletedAt`**, with the same partition key and `completedAt` (ISO-8601 string) as its sort key. Projection: `INCLUDE` of the one attribute `summary` (D5). | The list is a `Query` on the index with `ScanIndexForward: false, Limit: 20`. The detail is a `GetItem` on the base table by `(idpSubject, matchId)`. With `matchId` as the base sort key, writes are idempotent (D6). An LSI can only be created along with the table, which is fine here because the table is new. Leaving `legs` out of the projection keeps list reads to about 0.5 KB per match. An LSI's projection can never change, so everything the list shows lives in the single `summary` map: a field added to it later is projected automatically. |
| D3 | **The browser records each finished leg in the match**: a new `legs` array on `MatchData`, added to in `applyVisit` on a checkout, before the leg is cleared. It's sent with every save, stored in the match item and restored with it. | This is the only way to survive a failed leg-end save (see Current state). Each leg is stored compactly: `{ starter: "initiator" \| "challenged", winner: "initiator" \| "challenged", checkoutDarts: 1-3, initiator: number[], challenged: number[] }`. The arrays hold each player's visit scores in order, with a bust stored as 0, as `scores` does today. That's about 150 bytes for a typical 501 leg. |
| D4 | **match-completion-service writes the history item** when it processes the completed match, in the same message as the lifetime stats. | One `PutItem` for each completed match. History is kept for the initiator only, like lifetime stats: in a LOCAL match the opponent is a guest or a bot with no account. |
| D5 | **The history item** holds `idpSubject`, `matchId`, `completedAt`, `summary` (`initialStartingScore`, `totalLegs`, `won`, `opponentIsBot`, and `player` and `opponent`, each a `UserMatchState` without `subject` or `scores`: name, location, legs won, totals, first 9 totals, 100+/140+/180 counts, best leg, highest checkout), `legs`, and `version: 1`. match-engine flattens `summary` into its responses. | Storing both players' totals means the detail screen can reuse `MatchStats` as it is, and the list can show averages without reading the legs. `opponentIsBot` comes from the challenged subject (`botSubject`), so a bot opponent can be labelled. |
| D6 | **Idempotent write**: `PutItem` with `ConditionExpression: attribute_not_exists(matchId)`. A `ConditionalCheckFailedException` means the item was already written, which counts as success. The history write and the stats update are independent steps. The history write runs even when the stats update is skipped because of `lastAppliedMatchId`. | The same match can arrive more than once: an SQS retry, or match-engine publishing it again after 5 minutes (when FIFO deduplication has expired). The first write wins, so `completedAt` and the list order don't move. |
| D7 | **`completedAt` is the SQS `SentTimestamp` of the message**, as an ISO string. | It's set by AWS, not by the client, and it's close to when the match ended. A repeat message has a later timestamp, but D6 ignores it. Stamping the time on the match item in match-engine was rejected: `publishIfSameSave` compares the stored match with the UI's resend, and a field only the server adds would make them differ. |
| D8 | **Two new match-engine routes**: `GET /user/me/matches?cursor=…` (the list) and `GET /user/me/matches/{matchId}` (the detail, or 404). | Same JWT authorizer, and the caller is taken from the token as for `/user/me/*`. The list returns `{ matches: Summary[], nextCursor: string \| null }`. **The cursor is base64url JSON of `{ completedAt, matchId }` only.** The server rebuilds `ExclusiveStartKey` from the caller's own `idpSubject`, so a cursor can never reach another user's partition. A cursor that fails zod validation gets a 400. The page size is fixed at 20. |
| D9 | **New plausibility rules for `legs`** in `match-rules.ts`, since this data is shown back and sits next to the lifetime stats. For each leg: every visit is 0–180; the winner's visits add up to `initialStartingScore`, and their last visit is a valid checkout (≤ 170, and ≤ 40 / ≤ 110 for 1 / 2 `checkoutDarts`); the loser's visits add up to at most `start − 2`; the visit counts fit the starter (winner started: one more visit than the loser; otherwise the same number). Across legs: `legs.length ≤ legsPlayed`. When `legs.length === legsPlayed`: each player's leg wins equal their `legsWon`, and the leg visits plus the current leg's `scores` add up to `totalMatchScore`. | Only rules that no real game can break, as before. `match-requests.contract.test.ts` plays simulated matches through them. Allowing `≤` covers matches that were already in progress at release (D11). |
| D10 | **Rollout: infra → backend → UI.** First the table and IAM. Then match-engine (accepts and stores `legs`, defaulting to `[]`, and serves the new routes) and match-completion-service (writes the history item, with `legs` defaulting to `[]`). Then the UI. | The backend schemas drop unknown keys, so a UI released first would lose `legs`. With the backend first, older UIs send no legs, and those matches are written to history with no leg detail. |
| D11 | **No backfill.** History starts with matches completed after the backend release. A match where `legs.length < legsPlayed` (in progress at release, or played on an old UI) shows its summary and stats, and the detail says "Leg-by-leg scores weren't recorded for this match" (or for its first N legs). | Past visits were never kept, so there's nothing to backfill from. |
| D12 | **Browser storage:** `legs` defaults to `[]` in the `match-storage.ts` schema, and in the UI's restore response schema. | A match that was in the browser at release still loads (same pattern as first-nine D10). |
| D13 | **The detail screen's middle column shows darts thrown (3, 6, 9…)**, as the in-match `ScoreHistory` does, rather than visit numbers (1, 2, 3…) as the screenshot does. | Keeps the app consistent. Confirmed. The leg tables are a small read-only table in `match-history-detail.tsx`, styled like `ScoreHistory`, rather than `ScoreHistory` itself: that component scrolls itself into view, takes `RoundScore`s and is built around entry and correction. The checkout is highlighted green with its darts in a circle beside it, and the loser's remaining score is shown in red beside their last visit. |
| D14 | **Kept forever, with PITR on**, like the users table. | It can't be rebuilt. At about 2 KB a match, storage costs almost nothing (see Cost). If retention is ever wanted, add a TTL attribute later. A future "delete my account" must delete the partition too. |
| D15 | **Game History is in the header only. The in-match menu loses its "Lifetime Stats" entry**, leaving Match Stats, the "Show averages" toggle, End Game and Logout. | Confirmed, Match Stats included. Stats from past matches don't belong mid-match, and opening them was a way to leave the scoreboard by accident. Both screens are still one tap away from the header once the match is over. |

## Cost and capacity

DynamoDB use goes up by less than it might seem. Prices are approximate on-demand rates for London.

| What | Size | Units | Notes |
|---|---|---|---|
| History write, once per completed match | ~1.5–3 KB | ~3 WRU (base table + LSI) | The only new write. 10,000 matches a month ≈ 30k WRU ≈ **$0.02**. |
| Leg-end saves to `dartsy-matches` | +~150 bytes per finished leg | +0–1 WRU for each save | A best of 5 grows by under 1 KB by the end. Only very long matches (best of 21) cross more 1 KB boundaries. |
| List page (20 matches) | ~10 KB projected | ~2 RRU (eventually consistent) | |
| Detail | ~2 KB | 1 RRU | |
| Storage | ~2 KB per match | | 1 million matches ≈ 2 GB ≈ well under **$1/month**, plus PITR. |
| SQS message | +~1 KB | | Well under the message limit. |

`MAX_REQUEST_UNITS_PER_SECOND = 10` applies to the new table too. That's plenty for now, but it's a **table-wide** cap (all users), so it, and the same cap on the other two tables, should be raised as usage grows. Out of scope here.

## Changes

| Area | File | Change |
|---|---|---|
| Infra | `infra/lib/names.ts` | `MATCH_HISTORY_TABLE_NAME = 'dartsy-match-history'`. |
| Infra | `infra/lib/data-stack.ts` | New `TableV2` (D1, D2, D14): `idpSubject`/`matchId`, LSI `byCompletedAt`, same `billing`, PITR, deletion protection, `RETAIN`. |
| Infra | `infra/lib/match-engine-stack.ts` | `GetItem` on the table and `Query` on the index. Env `MATCH_HISTORY_TABLE_NAME`. The new routes come from `ROUTE_KEYS` automatically. |
| Infra | `infra/lib/match-completion-stack.ts` | `PutItem` on the table. Env var. |
| Infra | `infra/test/*.test.ts` | Table, index, IAM and env assertions. |
| Local | `dynamodb/init.sh` | Create `match-history` with its sort key and LSI (the `create_table` helper needs a variant for a composite key and an index). |
| Local | `docker-compose*.yaml`, `.env.example` | Table name env for both services. |
| match-engine | `src/match-state.ts` | `LegSchema`; `legs` on `MatchStateSchema` (default `[]`). |
| match-engine | `src/match-rules.ts` | D9 rules. |
| match-engine | `src/routes.ts` | The two routes. |
| match-engine | `src/match-history.ts` (new) | Stored-item schema (lenient), cursor encode/decode, `MatchHistoryService` (pages of 20, asking for 21 so the last page has no cursor; 404). Mutation-tested. |
| match-engine | `src/match-history-repository.ts` (new) | DynamoDB `Query` on the index and `GetItem`, always in the caller's partition. |
| match-engine | `src/handler.ts`, `src/config.ts` | Wiring, table name. |
| match-engine | `local/gateway.ts` | No change: it routes with `matchRoute`. |
| match-engine | `events/*.json`, `test/fixtures/*.json` | `legs`; new `get-match-history.json`, `get-match-history-detail.json`. |
| match-completion | `src/match-state.ts` | `legs` (default `[]`). |
| match-completion | `src/match-history.ts` (new) | `toHistoryItem(match, completedAt)`, pure and mutation-tested. |
| match-completion | `src/match-history-repository.ts` (new) | Conditional `PutItem` (D6). |
| match-completion | `src/handler.ts` | Reads `SentTimestamp`, writes the history item, then the stats (D6). |
| match-completion | `events/`, `test/fixtures/` | `legs`, `attributes.SentTimestamp`. |
| UI | `src/lib/types.ts` | `Leg`; `legs` on `MatchData`; `MatchHistorySummary`, `MatchHistoryDetail`. |
| UI | `src/lib/visit.ts` | On a checkout, append the finished leg to `legs` (D3). |
| UI | `src/lib/match-requests.ts`, `match-storage.ts`, `match-responses.ts` | `legs: []` for a new match; schema default (D12); restore schema. |
| UI | `src/lib/match-history.ts` (new) | Fetch functions through `authFetch`, and what the screens show (date, result, average, rounds, what the loser had left). The strict response schemas are in `match-responses.ts`. Mutation-tested. |
| UI | `src/components/header.tsx` | "Game History" button (`History` icon, icon-only on phones), next to "Lifetime Stats". |
| UI | `src/components/game-history-page.tsx` (new) | The list: loading, empty ("No matches yet"), error and retry, "Load more". Selecting a row opens the detail, and a "Back" button returns to the list without reloading it. The match is in the address (`/stats/matches?match=<id>`), so a phone's back gesture returns to the list too. |
| UI | `src/components/match-history-detail.tsx` (new) | A blue "Back to History" button, then `MatchStats` (no summary line above it: the stats already show the result; it is the page's heading for screen readers only), with the player's flag (the one recorded with the match, else their profile's now) and a bot shown as one, one read-only table per leg, titled "Leg N" (who threw first and who won aren't shown: the table makes them plain). Message for missing legs (D11). |
| UI | `src/components/match-stats.tsx` | Optional `onBack` and `title`, so the detail screen can reuse it. |
| UI | `src/hooks/use-game.ts`, `src/app/page.tsx` | `isGameHistoryVisible` / `toggleGameHistory`, as for lifetime stats. `page.tsx` stops passing `onShowLifetimeStats` to `MatchMenu` (D15). |
| UI | `src/components/match-menu.tsx`, `match-menu.test.tsx` | Remove the "Lifetime Stats" item, the `onShowLifetimeStats` prop and the `BarChart3` import (D15). |
| UI | `src/test/fake-match-engine.ts` | The two routes, and `historyMatch()` for tests. |

## Tests

- **Unit:** `visit.test.ts` (a checkout appends the right leg: starter, winner, darts, both players' visits, busts as 0; other visits don't). `match-rules.test.ts` (each D9 rule both ways, including partial legs). `match-history.test.ts` in match-completion (mapping, bot detection, missing legs). Repository contract tests for both services against DynamoDB Local (paging across pages, newest first, another user's items never returned, 404, cursor tampering → 400, conditional put idempotent). Handler tests (the history write still happens when the stats are skipped, and a failed history write fails the message so it's retried). UI component tests for the list (empty, paging, error) and the detail (checkout highlight, remaining, missing legs).
- **Contract:** `match-requests.contract.test.ts`: simulated matches, bot matches included, pass D9 with `legs`. `match-responses.contract.test.ts`: the list and detail responses parse in the UI.
- **Mutation:** `visit.ts`, `match-rules.ts`, the new `match-history.ts` and the cursor code stay at, or reach, 100%.
- **E2E:** Playwright (fake engine): open history, page, open a match, back; the in-match menu offers no Lifetime Stats or Game History (D15). Stack e2e: play a short match, then it appears at the top of Game History with the right leg scores.

## Out of scope

- Filtering or searching (by opponent, date, starting score), and deleting a match.
- History for matches that are abandoned and never completed.
- Raising the table throughput caps.

## Complexity: 65 / 100

It roughly doubles the size of the first 9 average change (35) and adds a new kind of work: a new table and a new read API. What drives it:

- **New infrastructure:** a stateful table with an LSI that can't be changed later, IAM for both Lambdas, local DynamoDB setup, and infra tests. The key design (D1, D2) has to be right first time.
- **Data has to travel through every layer:** browser storage, match item, SQS message, history item. The same rollout-order and compatibility defaults as before (D10, D12), and a partial-legs case (D11).
- **Idempotency and ordering** (D6, D7) for the write, given at-least-once delivery and match-engine's republish path.
- **Two new authenticated endpoints with cursor paging**, which must never leak another user's data.
- **New anti-cheat rules** (D9), which are the subtlest part: they must accept every real game (busts, bots, first thrower, score corrections) at 100% mutation coverage.
- **Two new UI screens**, with loading, empty, error and paging states, and changes to `ScoreHistory`.

Roughly 40–45 files touched, about a third of them new. It could ship as three PRs in rollout order: infra, backend, UI.
