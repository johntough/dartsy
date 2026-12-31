# Spec: Tournament live viewing (watch a live board match, visit by visit)

> **Changed 2026-12-27:** the Cognito group is gone (`specs/creation-codes.md`, D24, D25). Creating any tournament needs a
> code, and anyone with one can choose live viewing. R2, D3, D4's gate and the group's tests below no longer apply.

**Status:** Proposed 2026-12-22. The user agreed the architecture in conversation: **push over WebSockets**, using
**AWS AppSync Events** rather than an API Gateway WebSocket API (D1); **each visit saved onto the small `BOARD#`
item**, not the whole match (D5); and the creator gate as a **Cognito group** (D3). The two open questions were
confirmed the same day: devices **resume mid-leg** (Q1, D18) and the watch screen has a **‹ Bracket** control
(Q2, D13). **PR A (the gate), PR B (visit saves and the snapshot) and PR C (the Event API and its publisher) are built.** Builds on
`specs/tournament-board-scoring.md`, whose decisions are cited here as BS-D*n*.

## Goal

A signed-in user opens a **Live** match from a tournament's bracket and watches it as it's scored: the same scoreboard
a board device shows, updated after **every visit**, but **read-only**. It has no keypad, no Delete or Enter, no
entered score and no match menu. Only tournaments created with the new third option, **Draw, scoring & live viewing**,
offer it. Only members of a Cognito group can choose that option, and at first that's only the user.

### Requirements

| # | Requirement |
|---|---|
| R1 | The create wizard has a third option, **Draw, scoring & live viewing**, next to **Draw only** and **Draw and scoring**. It's otherwise the same as Draw and scoring: boards, starting score, pairing and the schedule are unchanged. It's fixed at creation, as BS-R1. |
| R2 | **Only members of the `dartsy-live-viewing` Cognito group** can create such a tournament. The server enforces it. Everyone sees the option, but for non-members it's **locked**: disabled, with a padlock and "Live viewing is reserved for admin users." |
| R3 | **Any signed-in user** who can see the bracket can watch any live match of such a tournament. Signed-out users can't, as every tournament route already needs sign-in. |
| R4 | Watching is opened **from the bracket**, by selecting a match shown as **Live · Board *n***. |
| R5 | The watch screen is **the scoring screen, read-only**: scoreboard, legs, averages and the current leg's history, laid out as on a board device, with **no numpad, no Delete or Enter, no entered score and no match menu**. The history can't be tapped to edit. |
| R6 | The **dark mode button** appears as on a paired board device: in the bar to the right, with the board's name on the left (`board-screen.tsx`). A single **‹ Bracket** control goes before the name (Q2). It isn't a menu. |
| R7 | The screen updates **after every visit**, including a corrected visit, within about **a second or two** of the device's Enter. |
| R8 | When the match is won, viewers see the **winner dialog and then the match's stats**, as the device does. If the organiser **abandons** it, viewers see "The organiser stopped this match". |
| R9 | Tournaments created as **Draw only** or **Draw and scoring** behave **exactly as today**: no per-visit saves, no new costs. |
| R10 | On a live-viewing tournament, a board device that refreshes, or a new device paired to the same board, **resumes mid-leg** from the last visit saved, rather than from the last completed leg (Q1). Other scored tournaments keep BS-R10. |

## Current state

- **Board devices save at the end of each leg** (BS-R10, BS-D7). `PUT /board/matches/{index}` writes the `MATCH#` item
  (the whole `MatchState`) and the `BOARD#` item's `live: { matchIndex, attempt, legs }` in one transaction, about
  **12 write units** (`[[scoring-table-cap]]`). The current leg exists only in the device's browser.
- **The bracket polls** `GET /tournaments/{id}` every 30 s for a scored tournament (BS-D13). That route is throttled
  at 5/s, burst 20; every other route at the stage default of 2/s, burst 10 (BS-D14).
- **The scorer's state is a `MatchData`** (`ui/src/lib/types.ts`): every visit of every leg is a `RoundScore` in each
  player's `scores`, and finished legs are in `legs`. `use-scorer.ts` works out the scoreboard from it, and can
  `resume` from one. `MatchScorer` / `GameBoard` render it with `Numpad` always shown.
- **Auth:** every user route has the Cognito JWT authorizer, and `shared/src/caller.ts` reads `sub` from its claims.
  Nothing reads `cognito:groups` yet. The user pool isn't in CDK (it's referenced by ID), so groups are managed in the
  console or CLI.
- **CSP** (`ui/src/proxy.ts`) allows `connect-src` to `'self'`, the HTTP API and Cognito only.
- **Alarms:** 9 of the 10 free CloudWatch alarms are used (`[[monitoring-stack]]`); 1 of 10 free custom metrics.

## Architecture

### Why push, and why AppSync Events

Polling can't reach R7 within the throttles BS-D14 set deliberately. A viewer polling every 2 s is 0.5 requests/s,
so 10 viewers would exceed a 5/s route on their own. Raising the throttle raises the worst-case cost of abuse that
BS-D14 and BS-D24 were sized around. With push, viewers make no requests while they watch.

**AppSync Events** is AWS's managed pub/sub over WebSockets:

- **Cognito user pools are an authorization mode**, so viewers connect and subscribe with their existing access
  token. There's no Lambda authorizer and no token in a query string.
- **AWS tracks subscriptions and fans out.** There's no connections table, no `$connect` / `$disconnect` Lambdas, no
  `PostToConnection` loop and no 410 clean-up, all of which an API Gateway WebSocket API needs.
- **The UI's `aws-amplify` v6 has the client** (`events.connect(...)` / `subscribe`) with keep-alive and reconnects.
  An API Gateway WebSocket API also cuts connections after 10 minutes idle and after 2 hours, which a tournament
  would hit.
- **CDK has an L2** (`aws_appsync.EventApi`, `ChannelNamespace`) with `grantPublish`.
- **Pricing:** $1.00 per million operations (publishes, deliveries, connects, subscribes, pings; metered per 5 KB)
  and $0.08 per million connection-minutes. Free for 12 months up to 250,000 updates and 600,000 connection-minutes
  a month. A failed authorization isn't charged.

**Rejected: API Gateway WebSocket API.** It needs the same fan-out with all of the above built by hand, plus a fake
gateway for docker compose. **Rejected: DynamoDB Streams → Lambda → publish.** It adds a stream, a Lambda and
hundreds of milliseconds, and would fire on every write to the table, not just the ones viewers need.

### The flow

```
board device ──PUT /board/matches/{i}/visits──▶ tournament-service ──UpdateItem──▶ BOARD#<n>.live.currentLeg
     (each visit, fire-and-forget)                     │
                                                       └──publish (IAM, HTTPS)──▶ AppSync Events
                                                                                   channel /live/<tournamentId>/<i>
viewer ──GET /tournaments/{id}/matches/{i}/live──▶ snapshot (MATCH# + BOARD#)          │
viewer ◀──────────────── WebSocket (Cognito access token) ─────────────────────────────┘
```

1. A viewer opens the watch screen. It **subscribes first**, then fetches a **snapshot**, so nothing published in
   between is missed. Events older than the snapshot are dropped by their sequence (D7).
2. After each visit, the device sends **the whole current leg** (D5). tournament-service checks it, writes it onto
   the `BOARD#` item and **then** publishes it. A failed publish is logged, and the save still succeeds (D9).
3. Starting a match, the **leg-end save**, the **final save** and the organiser's **abandon** already go through
   tournament-service. Each also publishes, so viewers move to the next leg, the stats or "stopped" without a
   request (D6).
4. On a reconnect, the viewer **fetches the snapshot again**. A missed event only means a short wait for the next one
   or for the refetch, never a wrong screen.

### Why the whole current leg on each visit

- **Small:** about 20 visits of a score and darts at a double. It's well under 1 KB, so about **1–2 write units**
  as a plain `UpdateItem` with no transaction, against about 12 for a leg-end save. One publish fits in one 5 KB
  operation.
- **Corrections are free:** the scorer lets a visit in the history be corrected. Resending the whole leg covers that
  with no edit protocol.
- **Idempotent and self-healing:** a lost save or event is replaced by the next one, so per-visit saves are never
  "owed" and never retried, unlike leg-end saves (`match-sync.ts`).

## Decisions

| # | Decision | Notes |
|---|---|---|
| D1 | **AppSync Events** for push, as above. One Event API, **`dartsy-live`**, in the **`DartsyTournamentService`** stack, so CI deploys it and the Lambda's IAM grant sits beside it. One channel namespace, **`live`**. Channels are **`/live/<tournamentId>/<matchIndex>`**. | A stack of its own would add a cross-stack reference for no benefit. Its HTTP and realtime endpoints are stack outputs. |
| D2 | **Authorization:** the API's connect and subscribe modes are **Cognito user pool** (the existing pool, by ID). Publish is **IAM only**, so only tournament-service can publish, via `grantPublish` on its role. Board devices never talk to AppSync. | **Confirmed when building:** an Event API takes the Cognito **ID token**, not the access token (its WebSocket protocol names the ID token), so the watch screen sends the ID token to AppSync, and access tokens everywhere else as before. `appIdClientRegex` limits it to the UI's app client. Connections (the WebSocket) are by user pool only: an HTTP publish isn't a connection. |
| D3 | **The gate is a Cognito group, `dartsy-live-viewing`**, created **by hand** (the pool isn't in CDK), with the user added by hand. The repo then holds neither a subject nor an email. `POST /tournaments` with `scoring.liveViewing: true` from a caller not in the group is a **403**. | `callerOf` gains `groups: string[]` from the `cognito:groups` claim. **To confirm when building:** HTTP API payload 2.0 renders an array claim as a string like `"[a b]"`. Parse both forms, and treat anything else as no groups (fail closed). Group changes reach a user at their next token refresh (an hour at most), or at sign-in. |
| D4 | **Create:** `CreateScoringSchema` gains `liveViewing: z.literal(true).optional()`, and the stored `scoring` gains `liveViewing?: true`. The wizard's step 1 becomes three choices. The third is enabled only if the access token's `cognito:groups` includes the group (`fetchAuthSession`); otherwise it's shown locked, with a padlock, and announced as "reserved for admin users". `GET /tournaments/{id}` and `GET /board` add `liveViewing: boolean`. | Absent means as today (R9), with no migration. The UI check is convenience; D3 is the rule. |
| D5 | **Per-visit save:** **`PUT /board/matches/{matchIndex}/visits`**, a board-token route (`DEVICE_ROUTE_KEYS`), body `{ attempt, legs: { top, bottom }, seq, starter, visits: { top: Visit[], bottom: Visit[] } }`, `Visit = { score, dartsAtDouble }`, at most 50 visits a side. It's checked as a leg could be: the starter is level or one visit ahead, no impossible score (179, 178, …), and neither side below 2 remaining. One `UpdateItem` on `BOARD#<n>` sets `live.currentLeg` (`{ starter, visits, seq }`), on condition that the device's token, `live.matchIndex`, `live.attempt` and `live.legs` all match, and `currentLeg` is absent or its `seq` is lower. The leg-end save replaces `live` whole, so it clears `currentLeg`. 204, or 409 when the condition fails. **Only for a `liveViewing` tournament** (else 404). Not throttled specially: stage default 2/s, burst 10. | 8 boards at a visit about every 12 s is about 0.7/s. The token check already reads `BOARD#` (BS-D4), so the save costs no extra read. A 409 is normal (a late save from the previous leg, or after an abandon) and the device ignores it. The device learns of an abandon at its next leg-end save, as today. |
| D6 | **Board-side checks** (`board-live.ts`, new, pure, mutation-tested): the starter is a side; each score is an integer 0–180 and not an impossible three-dart total (179, 178, 176, 175, 173, 172, 169, 166, 163); `dartsAtDouble` is 0–3; the visit counts fit the starter (the starter has the same number as the other side, or one more); neither side's total reaches the starting score (a winning visit comes in the leg-end save), nor leaves 1; at most 50 visits a side. | Plausibility only, in the spirit of `match-rules.ts`. A visit is never trusted for a result: results still come from the leg-end and final saves (BS-D7). |
| D7 | **Events:** `{ type, attempt, legsPlayed, seq, ... }`. `started` (names, first thrower); `visit` (`starter`, `visits`); `leg` (the saved `MatchState`); `complete` (the final `MatchState`); `stopped`. The viewer orders events by **(attempt, legsPlayed, seq)** and drops anything not newer than what it shows. A newer attempt, or a `visit` whose `legsPlayed` is ahead of the legs it has, makes it **refetch the snapshot**. `leg` and `complete` reset `seq` to 0. | Sequence by the device's own per-leg `seq`, so the server needs no counter. A `MatchState` at a leg end is a few KB: 1–2 operations per viewer. |
| D8 | **Snapshot:** **`GET /tournaments/{tournamentId}/matches/{matchIndex}/live`**, a JWT route for any signed-in user. It returns one of: `{ state: "pending", board: null, match }` (not on a board; `match` is the players and format, or null while either player is unknown); `{ state: "waiting", board, match }`; `{ state: "live", board, match, attempt, legsPlayed, seq, matchState, currentLeg }` (`currentLeg` null before the first visit of a leg, and `seq` 0 with it); `{ state: "complete", board: null, match, matchState }` (`matchState` null if the result was entered by hand or corrected). An abandoned match reads as pending or waiting again, as the bracket shows it. It reads the tournament item, the `BOARD#` items and (when live) the `MATCH#` item, all eventually consistent, and reads again (up to 3 times, then a 500) if the `MATCH#` item isn't the attempt the tournament has live. `currentLeg` is given only when the board's `live` is the same match, attempt and legs as the `MATCH#` item. 404 if the tournament isn't `liveViewing`. Stage-default throttle. | The viewer's only request, made on open and on reconnect. Retries after a 429 back off with jitter (0.5–3 s), so a venue's wifi coming back doesn't bring 30 viewers in at once. A route of its own keeps the bracket's response unchanged. |
| D9 | **Publishing** is a `LivePublisher` interface in tournament-service. The AppSync one (`appsync-publisher.ts`) is a `POST https://<http host>/event` of `{ channel, events: [<the event as a JSON string>] }`, signed for `appsync` by `@smithy/signature-v4` with Node's own SHA-256 (no new SDK client), with a **1 s timeout**, failing on a non-2xx or any event in `failed`, made **after** the DynamoDB write succeeds. A failure logs `{ event: "live_publish_failed" }` and doesn't fail the request. Tests use a recording fake. Locally, publishing is a no-op (D14). | The device never waits on viewers. The Usage dashboard gets a widget for the log event, and graphs of the Event API's connections, subscriptions (and refusals) and billed messages, found by a `SEARCH` on its `EventAPIId` and `ChannelNamespaceName` dimensions, so no export ties the stacks. **No new alarm:** the slots are nearly gone, and viewers recover by themselves (step 4). |
| D10 | **Publish points:** `started` from the start route; `visit` from D5; `leg` and `complete` from the existing board save; `stopped` from the organiser's schedule route when it abandons (`hold` from `live`). **Only for `liveViewing` tournaments.** | |
| D11 | **Wildcard subscriptions are refused.** The namespace has an **`onSubscribe` handler** (APPSYNC_JS) that allows only a channel of exactly `/live/<uuid>/<integer>` (`infra/lib/live-channel/handler.js`). The runtime has no regular expressions, `throw` or `while`: it checks `ctx.info.channel.segments` with `split`, `every` and `indexOf`, and refuses with `util.unauthorized()`. Its tests run it in Node with `util` stubbed, and check its source for what the runtime lacks. Without it, a signed-in user could subscribe to `/live/*` and receive (and cost) every event. | Each handler run is an operation, about $1 per million subscribes. No `onPublish` handler: only tournament-service can publish. |
| D12 | **The device** (`use-board.ts`), only when `GET /board` says `liveViewing`: after each visit, and after a correction, it sends D5 with the current leg's visits taken from its `MatchData` (`board-visits.ts`). Nothing is sent before a leg's first visit, for a leg just won (the leg-end save carries it), or for a change that leaves the leg as it was. `seq` is `Date.now()`, raised by 1 if the clock hasn't moved on, so it keeps going up after a refresh. Only one save is in flight at a time; a newer change while one is in flight is sent when it returns, and anything in between is skipped. A 409 isn't a reason to stop: the board's next leg-end save finds out about an abandon. Not stored or owed: failures are ignored, and the "Not saved yet" status stays about leg-end saves only. | A refreshed or replaced device resumes mid-leg from what was saved (D18). |
| D13 | **The watch screen** is **`/tournament/watch?id=<tournamentId>&match=<index>`**, inside `(app)` for sign-in, full screen like Play mode's match screen (no header, no bottom nav). `useLiveMatch` subscribes, fetches the snapshot, and builds a `MatchData` from the snapshot's `MatchState` and the current leg's visits (`live-match.ts`, pure, tested like `match-state`). It drives **`MatchScorer` in a new `readOnly` mode**: `GameBoard` hides `Numpad`, the entered score and `BotThrow`, and the history isn't tappable. The bar shows **‹ Bracket**, then **"Board 3 · Quarter-final"**, then the **`DarkModeButton`**, as `board-screen.tsx` does (R6, Q2). ‹ Bracket and Back to Bracket go back with the app's own trail (`useApp().back`), to the tournament's page (`/tournament?id=…`) when it wasn't opened from there, so they work from a shared link or an installed app. The scoreboard is built by `matchView` (`match-view.ts`), which `use-scorer` uses too, so a viewer and the device show the same figures. Events are read over `live-events.ts`: AppSync Events' WebSocket protocol, signed with the **ID token** (Event APIs don't take access tokens), with a jittered reconnect and the server's keep-alive timeout. Events that arrive while the snapshot is being read are applied to it once it's read. | `readOnly` keeps one layout for the device, Play mode and viewers. In landscape the keypad's column is gone, so the scoreboard and history take the width. Screens: Loading; "This match hasn't started yet" (waiting, still subscribed, so it starts by itself); live; the winner dialog, then the stats with **Back to Bracket**; "The organiser stopped this match"; "Reconnecting…" in the bar while the socket is down. |
| D14 | **Local and e2e:** there's no AppSync emulator. When `NEXT_PUBLIC_LIVE_EVENTS_HTTP_HOST` or `NEXT_PUBLIC_LIVE_EVENTS_REALTIME_HOST` is unset, `useLiveMatch` **polls the snapshot every 2 s**, while the page is visible and until the match is over, instead of subscribing, and tournament-service's publisher is a no-op. The e2e tests then cover everything but the transport: the gate, per-visit saves, the snapshot, the watch screen and its states. The AppSync wiring is covered by the infra template tests, a unit test of the signed request and the `onSubscribe` handler, and a **manual smoke test** after the first deploy (Rollout). | A fake that speaks AppSync Events' WebSocket protocol could come later if the transport ever breaks without anyone noticing. fake-cognito gains a way to put a test user in the group (a `groups` claim on their access token). |
| D15 | **The bracket:** on a `liveViewing` tournament, a **Live · Board *n*** card opens D13 for anyone but its organiser, its label ending "Watch live". The organiser's card still opens the match's sheet, to keep its Move, Hold and Abandon controls, and the sheet has a **Watch Live** button. Other cards and other tournaments are unchanged. (Since then, a finished match opens its stats for anyone but those who run it: `group-tournaments.md`, D50.) | Changed while building PR D: the spec had every live card open D13, which would have hidden the organiser's controls for a live match. |
| D16 | **CSP:** `connect-src` adds `wss://<realtime host>`, from `NEXT_PUBLIC_LIVE_EVENTS_REALTIME_HOST`; the browser never calls the HTTP host (only tournament-service publishes), which it needs only to sign its connection. Both are set on the Amplify app with the other `NEXT_PUBLIC_*` values, from the stack's `LiveEventsHttpDns` and `LiveEventsRealtimeDns` outputs. | |
| D17 | **Clean-up:** `currentLeg` lives inside `live`, so the leg-end save (which rewrites `live`), the final save and abandon (which remove it) and deleting the tournament (BS-D20) all clear it with no new code paths. | The leg-end save's `SET #live = :live` must not carry `currentLeg` over: tested. |
| D18 | **Resume mid-leg** (Q1, R10). On a live-viewing tournament, `GET /board`'s `live` state also returns `currentLeg` (`starter`, `visits`, `seq`) when there is one, for the stored match's attempt and legs (`legUnderWay` in `board-live.ts`, which the viewer's snapshot uses too). Read from the board's item, which the token check reads already: no extra read. `readBoardView` plays the visits onto the match (`withCurrentLeg` in `board-device.ts`, which the watch screen uses too), so a device that starts with nothing stored carries on from the next visit. After a refresh, the device's stored match is compared with that one by the existing restore (`planRestore`): **whichever is further on wins**, more legs, then more throws in the leg, a tie going to the device. The client takes `seq` from each live view, and its next send goes above it, so a device whose clock is behind another's isn't refused. | As built, the comparison is by throws, not `seq`: it needed no change to the restore, nor `seq` in the device's entry. A correction on another device with the same number of throws loses to the device's own copy. Restoring runs once per page load, so a device paired again to the same board without a reload carries on with its own copy, as before. A visit in the last second before a refresh can be lost if its save hadn't landed: the scorer re-enters it, as anywhere else. |

## Cost and capacity

Estimated at US list prices, plus about 20% for London, as in the board-scoring spec.

**A pub night with live viewing:** 32 players, 4 boards, about 125 legs and **about 2,500 visit saves**, with 15
people each watching a match for an hour on average.

| | Usage | Cost |
|---|---|---|
| Visit saves: API Gateway + Lambda | 2,500 requests | < 1p |
| Visit saves: DynamoDB | 2,500 × ~2 write units | < 1p |
| AppSync: publishes + deliveries | ~2,500 + ~7,500 + ~400 leg/complete | ~1p (free tier for the first year) |
| AppSync: connections | 15 × 60 min = 900 connection-minutes, plus pings | < 0.1p |
| Snapshots | ~50 | nothing measurable |
| **Total** | | **about 2p**, on top of the board-scoring evening's 1p |

**Capacity:** 8 boards add about 0.7 requests/s to the stage-default limit of 2/s and about 1.5 write units/s to the
scoring table's 100/s cap (`[[scoring-table-cap]]`). Both are comfortable. Only group members create these
tournaments, so there's realistically one at a time.

**Abuse:** a signed-in user can open many subscriptions. Each delivery is billed, but only matches' real events are
delivered (D11), so 1,000 abusive subscriptions on a busy match is about 1 million operations a night, **about $1**.
The `$10` budget alert (BS-D24) covers it. The runbook's steps (disable the Cognito user) cut off their WebSocket at
their next token refresh. The new HTTP routes add the same per-route ceiling as any other stage-default route.

## Rollout

1. **By hand:** create the `dartsy-live-viewing` group in the user pool and add the user (CLI with `--region
   eu-west-2`).
2. **PR A, the gate:** `caller.ts` groups (D3), the stored flag and create check (D4), the wizard's third option,
   fake-cognito groups. A live-viewing tournament then behaves as Draw and scoring.
3. **PR B, visit saves and the snapshot:** D5–D8, D10's write side, D12, D17, with the publisher a no-op.
4. **PR C, AppSync:** the Event API, namespace, `onSubscribe` handler and grant (D1, D2, D11), the AppSync publisher
   (D9), the stack outputs.
5. **PR D, the watch screen:** D13–D16; then, after it's deployed, `NEXT_PUBLIC_LIVE_EVENTS_HTTP_HOST` and
   `NEXT_PUBLIC_LIVE_EVENTS_REALTIME_HOST` on the Amplify app by hand, from the stack outputs, and a redeploy.
6. **PR E, resuming mid-leg:** D18.
7. **Smoke test** in production: create a live-viewing tournament, pair a board, open the watch screen in a second
   browser signed in as another user, and check each event type arrives. Then check the Usage dashboard's
   `live_publish_failed` widget is empty.

CI deploys PRs A–E in its existing order. `DartsyData` doesn't change: there's no new table or index.

## Changes

| Area | File(s) | Change |
|---|---|---|
| Shared | `shared/src/caller.ts` | `groups` from `cognito:groups`, both claim forms, fail closed (D3). |
| tournament-service | `src/tournament.ts` | `liveViewing` in create and stored scoring; 403 without the group; in the view (D4). |
| tournament-service | `src/board-live.ts` (new) | D6's checks and D7's event shapes. Pure, mutation-tested. |
| tournament-service | `src/board-service.ts`, `src/board-repository.ts`, `src/tournament-scoring-items.ts` | The visits route and its conditional update (D5); `currentLeg` in the `BOARD#` schema; `liveViewing` in `GET /board`; publish points (D10); leg-end save drops `currentLeg` (D17). |
| tournament-service | `src/appsync-publisher.ts` (new), `src/config.ts` | `LivePublisher`, AppSync (signed POST, 1 s timeout) and no-op (D9); `LIVE_EVENTS_HTTP_DNS`. |
| tournament-service | `src/tournament-live.ts` (new), `src/routes.ts`, `src/handler.ts` | The snapshot (D8); both new routes. |
| Infra | `infra/lib/tournament-service-stack.ts` | `EventApi` `dartsy-live`, Cognito connect/subscribe, IAM publish, namespace `live` with the `onSubscribe` handler, `grantPublish`, env, outputs (D1, D2, D11). |
| Infra | `infra/lib/monitoring-stack.ts` | Usage widgets: AppSync connections and publishes, and the `live_publish_failed` log count (D9). No alarm. |
| Local | `fake-cognito/server.mjs`, `docker-compose*.yaml` | Groups claim for a test user (D14). |
| UI | `src/components/tournament-wizard.tsx`, `src/lib/auth.ts` | Third option, shown to group members (D4). |
| UI | `src/hooks/use-board.ts`, `src/lib/board-client.ts`, `src/lib/board-device.ts`, `src/lib/board-visits.ts` | Per-visit saves when `liveViewing` (D12); resuming mid-leg, and the next send above the board's `seq` (D18). |
| tournament-service | `src/board-service.ts`, `src/board-live.ts`, `src/tournament-scoring-items.ts` | `currentLeg` in `GET /board`'s live state for a live-viewing tournament, from the board's item (D18). |
| UI | `src/components/game-board.tsx`, `match-scorer.tsx` | `readOnly` mode (D13). |
| UI | `src/app/(app)/tournament/watch/page.tsx`, `src/components/watch-screen.tsx`, `src/hooks/use-live-match.ts`, `src/lib/live-match.ts`, `src/lib/live-events.ts`, `src/lib/match-view.ts` (new); `src/hooks/use-scorer.ts`, `src/lib/auth.ts`, `src/lib/tournament-requests.ts` | The watch screen, its feed (AppSync or polling), the `MatchData` it builds and the scoreboard figures shared with `use-scorer`; the ID token; reading the snapshot (D13, D14). |
| UI | `src/components/tournament-bracket.tsx`, `tournament-view.tsx`, `tournament-match-sheet.tsx`, `tournament-page.tsx`, `src/lib/tournament-boards.ts` | Watch on live cards, and Watch Live in the organiser's sheet (D15). |
| UI | `src/proxy.ts`, `src/lib/config.ts` | The `wss://` host, and `NEXT_PUBLIC_LIVE_EVENTS_HTTP_HOST` and `NEXT_PUBLIC_LIVE_EVENTS_REALTIME_HOST` (D16). |
| Docs | `README.md` | The Event API in the architecture table and the diagram; the new tests. |

## Tests

- **The gate:** `cognito:groups` as an array, as `"[a b]"`, absent, malformed (no groups); create with
  `liveViewing` in the group, not in it (403), and without it (as today); the flag in `GET /tournaments/{id}` and
  `GET /board`; the wizard's third option is locked for a non-member and can be chosen by a member.
- **Visit checks (`board-live.ts`):** each D6 rule at and either side of its boundary; impossible totals; counts
  against the starter; a total reaching the starting score or leaving 1. Mutation score 100%, as elsewhere.
- **Visit saves:** a save lands and is published; out of order (lower `seq`) is a 409 and not published; the previous
  leg's late save after a leg-end save is a 409; after an abandon, a 409; a draw-and-scoring tournament gives 404; a
  token for another board, 401; the leg-end save clears `currentLeg`; a failed publish still returns 204 and logs.
- **Publish points:** `started`, `leg`, `complete` and `stopped`, each with the right sequence; none for a
  draw-and-scoring tournament.
- **Snapshot:** each state; the current leg merged; a draw-only or draw-and-scoring tournament gives 404; any
  signed-in user can read it.
- **`live-match.ts`:** the `MatchData` from a snapshot and visits gives the same scoreboard as the device's own state
  at that visit, checked by simulating random matches through `use-scorer` (as the plausibility tests do); event
  ordering and when to refetch.
- **The watch screen:** no numpad, Delete, Enter, entered score or menu; history not tappable; the dark mode button
  in the bar; each D13 state; landscape layout.
- **Device:** visits are sent only when `liveViewing`; one in flight, newest wins; a failure changes nothing on
  screen; Play mode and draw-and-scoring boards send none.
- **Resuming mid-leg (D18):** a new device resumes at the saved visit, and its next save's `seq` follows on; the
  device's own stored match wins when it's further on, and the server's when it is; no `currentLeg` resumes from the
  last completed leg; a draw-and-scoring board's `GET /board` has no `currentLeg`.
- **The watch screen's ‹ Bracket** goes to the tournament's page, from a direct link too.
- **Infra:** the Event API's auth modes (Cognito connect/subscribe, IAM publish only), the namespace and handler, the
  Lambda's `appsync:EventPublish` limited to this API, the env, the new routes with the right authorizers.
- **e2e (stack):** a group member creates a live-viewing tournament; a non-member sees the option locked; pair a
  board and start a match; a second user opens Watch from the bracket and sees each visit and a leg end; a second
  device paired to the board mid-leg carries on from the last visit, and the viewer sees no jump. As built, the stack
  has no stand-in for the Event API, so the watch screen polls there (D14), and "stopped", which only an event says,
  is covered by `watch-screen.test.tsx` instead. Corrections, the winner and the stats are covered by the component
  tests and the simulation.

## Out of scope

- **Signed-out viewing**, or sharing a watch link outside the app (R3).
- **Watching Play mode matches**, or draw-and-scoring tournaments.
- **Pushing the bracket itself.** It keeps polling every 30 s (BS-D13). Its live leg scores could come from the same
  events later.
- **A spectator count**, chat or reactions.
- **An AppSync protocol fake for local dev** (D14).
- **A custom domain** for the Event API.
- **Managing the group in the app.** It's done by hand in Cognito.

## Open questions

None. Confirmed on 2026-12-22:

- **Q1, resume mid-leg: yes**, as its own PR (D18, R10).
- **Q2, a way back from the watch screen: yes**, a single **‹ Bracket** control at the left of the bar (D13, R6).
