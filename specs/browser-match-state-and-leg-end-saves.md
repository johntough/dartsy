# Spec: Keep the match in the browser and save it to the server at the end of each leg

**Status:** Implemented 2026-12-07. Unit and integration tests pass. Manual end-to-end steps 1, 2 and 6 passed in the browser (one `updateState` for a whole 1-leg match; stats counted once), and step 8's best leg was recorded; steps 3, 4, 5, 7 and 9 not yet run. See [Implementation notes](#implementation-notes).

## Goal

A local match is played on one device by the signed-in user, who enters both players' scores. Today the UI sends the whole match to match-engine after **every throw**, and restores a refreshed page from the server. Change that so:

1. **The browser keeps the whole match** in `localStorage` after every change, and a refresh restores from it without waiting for the network.
2. **The server is saved at the end of each leg** (and therefore at the end of the match), not after every throw.

Why: each throw stops costing an API Gateway request, a Lambda invocation (sometimes a cold start) and a DynamoDB read and write, so scoring feels instant and survives patchy Wi-Fi mid-leg. A typical leg has about 20 turns, so requests drop by about 95%. The money saved is pennies; the gains are speed and resilience.

What doesn't change: the endpoints and their URLs, the stored match shape, the `matches` table and its TTL, the SQS message and match-completion.

## Decisions

| # | Decision | Notes |
|---|---|---|
| D1 | **The browser copy is the working copy; the server copy is a leg-boundary checkpoint.** | Losing the browser copy (cleared storage, another device) loses at most the leg in progress. Accepted. |
| D2 | **Save to the server when a leg is won, and nowhere else.** The match-winning leg is one of these, and its save publishes to SQS as today. | `POST /match/local/configure` still creates the record at the start, so the match has an ID and a server copy from the first throw. |
| D3 | **One `localStorage` entry, `dartsy.match`, holding `{ version: 1, ownerSubject, match, savedLegs }`.** | `ownerSubject` is the signed-in user's `idpSubject`: an entry is only restored for that user. `savedLegs` is the number of legs played (sum of both players' `legsWon`) at the last *successful* server save, which tells the UI whether a save is still owed (D6). `version` lets a later shape change ignore old entries. Replaces today's `matchId` key. |
| D4 | **On load, the UI asks the server as well, and keeps whichever copy is further on.** | "Further on" means more legs played, then (same leg) more throws in the current leg. One `GET /match/restore` per page load is cheap, and it covers the user having moved to another device. See [Restore on page load](#restore-on-page-load) for the cases, including offline and expired. |
| D5 | **A restored match that ended on a winning throw starts the next leg.** | The server already clears both players' scores when a leg is won (`MatchService.updateState`), so a refresh never shows a finished leg with 0 remaining. The browser copy can be saved in that state (the "leg won" dialog is showing), so the UI applies the same rule when it restores. |
| D6 | **A failed leg-end save is retried**, at the next leg end, on the next page load, and when the browser fires `online`. | The retry sends the *current* match, which may be part-way through the next leg. The server accepts that: it's newer, and the server copy then simply holds more than a leg boundary. |
| D7 | **The server rejects a save that goes backwards, and ignores a save to a completed match.** | Fewer legs played than the stored match → 409. Stored match already `COMPLETED` → 204 without saving or publishing again. The first guards against a stale tab or device overwriting newer progress (now more likely, as saves are less frequent and are retried). The second makes the completion save safe to retry: a retry after a lost response would otherwise publish twice, and SQS FIFO deduplication only covers 5 minutes. |
| D8 | **A completed match stays in `localStorage` until its final save succeeds**, without being restored on screen. | Today the UI removes `matchId` the moment the match is won, before the save. If that save failed the stats were lost for good. Now the entry is kept, marked unsaved, and retried silently (D6); it's removed once the server accepts it. |
| D9 | **`bestLeg` "not set yet" is `null` in stored and restored state, never `Infinity` or `0`.** | Today the UI starts each player at `Infinity`, which `JSON.stringify` turns into `null`; match-engine reads `null` as `0`; and after a restore `darts < 0` is never true, so **a restored player's best leg is never recorded** (existing bug). The UI treats `null` and `0` as "not set" when comparing, so both server copies (`0`) and browser copies (`null`) work. No server change: match-engine and match-completion already read a missing `bestLeg` as `0`. |
| D10 | **The pure logic goes into `ui/src/lib/match-storage.ts` and gets unit tests, so the UI gets Vitest.** | The UI has no test runner today. The new rules (which copy wins, whether a save is owed, the D5 and D9 normalisation, reading an old or foreign entry) are easy to get subtly wrong and easy to test as pure functions. Same Vitest version as the Lambdas; no component tests. |

## Current state (for reference)

All in `ui/src/hooks/use-game.ts`:

| Where | What it does |
|---|---|
| `handleSetupComplete` | `POST /match/local/configure`, stores `matchId` in `localStorage`, builds the initial `MatchData` with `bestLeg: Infinity` |
| `submitScore` | Applies a non-winning throw (score, bust or invalid checkout), then `saveMatchStateToBackend` (**every throw**) |
| `handleCheckoutDartsSelected` → `finalizeWinner` | Applies the winning throw; `finalizeWinner` updates `bestLeg` / `highestCheckout`, sets `COMPLETED` if the match is won, removes `matchId` from `localStorage` if so, then saves via `queueMicrotask` **inside the `setMatchData` updater** |
| `startNewLeg` | Clears both players' `scores` in the UI only (no save) |
| `fetchMatchStateFromBackend` / `restoreGameFromData` | On mount: reads `matchId`, `GET /match/restore/{id}`, restores |
| `handleLogin` / `handleLogout` | Remove `matchId` |

Side effects inside a state updater are a bug in themselves: React may call an updater twice (it always does in development Strict Mode), which sends the leg-end save twice. D7 makes a duplicate completion save harmless, but the save should still move out of the updater.

In match-engine, `MatchService.updateState` loads the stored match, checks the caller is the initiator and that the match and players are the same, clears scores if the update ends on a winning throw, saves, and publishes if `COMPLETED`.

## Design

### When things are written

| Event | `localStorage` | Server |
|---|---|---|
| Match created (configure succeeded) | Write entry, `savedLegs: 0` | Created by `configure`, as today |
| Throw that doesn't win the leg | Write entry | — |
| Leg won (including the match) | Write entry | `PUT updateState`; on success set `savedLegs` to legs played |
| Next leg started (`startNewLeg`) | Write entry | — |
| Final save succeeds | Remove entry | — |
| Sign-out, or sign-in as another user | Remove entry | — |
| Match reset from the menu (abandoned), 2026-12-08 | Remove entry, unless the match is completed (kept until its final save is accepted) | — (the server copy expires) |

Writing on every change is simplest as one effect on `matchData` (plus the owner), rather than a call in each handler. Pending checkout (the "how many darts?" dialog) stays transient as today: a refresh during it shows the score before the checkout, and the user enters it again.

### Restore on page load

Once the profile has loaded (the owner check needs `idpSubject`):

1. Read `dartsy.match`. Ignore it, and remove it, if it's unreadable, has another `version`, or belongs to another user.
2. If there's an entry, `GET /match/restore/{matchId}` and pick:

| Server answer | Result |
|---|---|
| 200 | The further-on copy (D4), normalised (D5, D9). If the server's copy won, set `savedLegs` from it. |
| 404 (expired: no leg-end save for 24 h) | Remove the entry; show setup. The match was abandoned. |
| 403 | Remove the entry (it isn't this user's match after all). |
| Network error or 5xx | Use the browser copy. The save retry (D6) catches up later. |

3. A browser copy whose match is `COMPLETED` is never shown: retry its save (D8), and remove it once that succeeds.
4. With no entry, show setup, as today when `matchId` is absent. There's nothing to ask the server for, as the match ID only lives in the browser.

Rendering waits for step 2, as it does today. If that wait proves noticeable, show the browser copy at once and swap to the server's if it's further on; not needed for the MVP.

### Server changes (match-engine)

In `MatchService.updateState`, after the existing initiator and same-match checks:

- Stored `matchStatus` is `COMPLETED` → return 204 without saving or publishing (D7). Log it.
- `legsPlayed(update) < legsPlayed(stored)` → 409 (D7). Add 409 to `REASONS` in `handler.ts` and a `conflict()` helper in `http.ts`.

Nothing else changes: same routes, bodies, statuses otherwise, table and TTL. The TTL still runs 24 h from each save; a save now happens at each leg end, so a match is only deleted once no leg has been finished for 24 h.

## Changes by file

### `ui/src/lib/match-storage.ts` (new)

Pure functions over `MatchData`, no React:

- `readStoredMatch(raw, ownerSubject)`: parse and validate an entry; `undefined` for unreadable, other version or other owner.
- `storedMatchEntry(match, ownerSubject, savedLegs)`: build the entry to write.
- `legsPlayed(match)`, `throwsInCurrentLeg(match)`, `furtherOn(a, b)`: D4.
- `isSaveOwed(entry)`: `legsPlayed(match) > savedLegs`, or the match is `COMPLETED` and unsaved.
- `normaliseRestored(match)`: D5 (clear scores after a winning throw) and D9 (`0` or `null` `bestLeg` → `null`).

`localStorage` access itself stays in the hook, wrapped in `try`/`catch` (it throws in some private-browsing modes and when full). If storage fails the game carries on, and only refresh-restore is lost.

### `ui/src/hooks/use-game.ts`

- Replace the `matchId` key with the `dartsy.match` entry everywhere: configure, completion, login, logout.
- Add the effect that writes the entry when `matchData` changes.
- Rewrite the mount restore as [above](#restore-on-page-load), run once the profile is loaded rather than on mount.
- `submitScore`: remove the `saveMatchStateToBackend` call.
- `finalizeWinner`: compute the new state outside the `setMatchData` updater, then save; on success set `savedLegs`, and if `COMPLETED`, remove the entry. Don't remove it before the save (D8).
- Add the retry (D6): on leg end (before the new save), on restore, and on `window` `online`, if `isSaveOwed`, save the current match.
- `bestLeg`: start at `null`, and treat `null` as "not set" when comparing (D9). Change `bestLeg` to `number | null` in `UserMatchState` (`ui/src/lib/types.ts`) and `PlayerStats` (`use-game.ts`).

### `ui/src/components/match-stats.tsx`

Its "not set" test is `!== Infinity` (shows `-`), and `compare(p1.bestLeg, p2.bestLeg, false)` highlights the lower value. Both change to treat `null` as "not set": show `-`, and never highlight a missing best leg as the better one.

### `ui/package.json`

Add `vitest` (5.1.2, as in the Lambdas) and a `test` script. Tests in `ui/src/lib/match-storage.test.ts`.

### match-engine

- `match-service.ts`: the two checks in [Server changes](#server-changes-match-engine).
- `http.ts`, `handler.ts`: 409.
- Tests: an update with fewer legs than stored → 409 and nothing saved; an update to a `COMPLETED` match → nothing saved, nothing published; an update with the same or more legs → saved, as today.

## Testing

### Unit

- **match-storage:** each `readStoredMatch` rejection (bad JSON, old version, other owner); `furtherOn` on legs and on throws, both ways round and equal; `isSaveOwed` mid-leg, after a leg, and for an unsaved completed match; `normaliseRestored` on a winning last throw and on `bestLeg` `0`, `null` and a real value.
- **match-engine:** as listed above.

### Manual end-to-end (`docker compose up --build`)

1. Start a match. Throw a few times; in the browser's network tab, no `updateState` requests are sent.
2. Refresh mid-leg: the match restores at the same throw.
3. Win a leg: one `updateState` request. Refresh while the "leg won" dialog shows: the next leg starts at the full score.
4. Stop `match-engine-gateway` mid-leg, throw on, refresh: the match restores from the browser. Win the leg (the save fails), start `match-engine-gateway` again, refresh: the owed save is sent.
5. Win a leg, then clear site data and refresh: no match restored (the match ID only lives in the browser; see Risks).
6. Finish the match: one final `updateState`, lifetime stats update once, and a refresh shows setup.
7. Repeat 6 with `match-engine-gateway` stopped for the final save, then started again and the page refreshed: the save is retried, stats update **once**, and the entry is removed.
8. Win a leg and record a best leg; refresh; win another leg in fewer darts: the best leg updates (D9).
9. Sign out and back in as another user: the first user's match is not restored.

## Risks and known limitations

- **Losing browser storage loses the leg in progress** (D1). It also loses the *match ID*, so the server copy can't be found from that browser either, and the match is abandoned. Storing the ID server-side per user (e.g. "my current match") would fix that. Out of scope.
- **Safari's storage eviction.** Safari can delete script-written storage for a site not visited in 7 days. Irrelevant to a match in progress, but an unsaved *completed* match left that long (D8) would be lost.
- **Two tabs on one match.** Each writes its own copy to the same `localStorage` key; the last write wins, and D7 stops either from moving the server copy backwards. Not otherwise handled, as today.
- **The server still trusts the UI's match.** Unchanged: any score could already be sent. Fewer saves doesn't make that worse.
- **Timing:** a match idle for more than 24 h without a leg being finished expires on the server and is discarded on the next load, even though the browser still has it.

## Out of scope

- Removing the `matches` table and the restore endpoint, keeping the match only in the browser and sending it once at the end. Considered: less infrastructure, but a lost browser copy would then lose the whole match.
- Restoring a match on another device without the browser entry (see Risks).
- Validating throws on the server.

## Implementation notes

Differences from, and additions to, the spec above.

- **Starting a new match first sends any save still owed**, and refuses to start (with a toast) if that fails. There is one `localStorage` entry, so a new match would otherwise overwrite a previous match's unsaved leg or unsaved final result. Creating a match needs the server anyway.
- **Signing in no longer removes the stored match**; only sign-out does, after one last attempt at any owed save. The entry is tied to its owner, and another user's entry is removed the first time it's read, so clearing it at sign-in only lost the unsaved leg of a user whose session had expired.
- **A save the server rejects for good** (any 4xx except 401: 404 expired, 403 not ours, 409 older than the server's copy, 400) is not retried: its legs are marked as saved. 401, 5xx and network errors are retried.
- **"A save is owed" is one rule**, `legsPlayed(match) > savedLegs`. Winning the match finishes a leg, so it covers the final save too; the entry is removed once a completed match's legs are all saved.
- **The stored-entry check only checks shape.** Text that comes from a profile or the server (`subject`, `name`, `location`, `userSubject`, the turn and leg-starter subjects) is nullable, as in match-engine. The first version required strings, so a user who hadn't set a location (`null` until they edit their profile) had every match discarded on refresh. A discarded entry is now logged.
- **The server's copy is also normalised** on restore (D9's `0` → `null`), not only the browser's.
- **A completed server copy that's further on** (the match was finished on another device) removes the entry instead of being shown.
- **`submitScore` and the checkout now copy the `scores` array** before adding a throw. Both pushed onto the array of the match already on screen; harmless before, but the stored copy is now written from that state.
- **The UI moves to Node 26** (`node:26` and `node:26-alpine` in its Dockerfile, `engines` `>=26`, `@types/node` `^26`), the same as the Lambdas and `infra`, so every service is on Node 24 or later. This was needed anyway: Vitest 5.1.2's peer dependency on `@types/node` (`^22.0.0 || >=24.0.0`) can't be met with the old `^20`, and the `node:22` image's npm refused to install. The lockfile was regenerated with the `node:26` image's npm 11; it also moves `postcss` and `nanoid` within their existing ranges. npm 11 skips `sharp`'s install script (not approved), which is harmless: its prebuilt binary comes from an optional dependency, and the image loads it.
- **UI typecheck baseline:** 7 errors before and after, all pre-existing (`page.tsx`, `numpad.tsx`, `on-screen-keyboard.tsx`, and two in `use-game.ts` unrelated to this change).
