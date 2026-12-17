# Spec: Tournament board scoring (paired devices score matches on boards, live on the bracket)

**Status:** Proposed 2026-12-17, requirements agreed with the user in conversation. The four follow-up proposals were confirmed the same day: holding a waiting match (P1), lowest-numbered free board first (P2), a raised throttle on the bracket route only, with a cost budget (P3, revised after costing: D14, D24), and abandon-before-manual-result (P4). Nothing is built.

## Goal

A tournament can be **scored through the app**. Several boards play at once. Each board has its own device, which scores that board's matches and sends each result to the bracket. The organiser (the tournament's creator) **pairs** each device to a board by showing a QR code. The devices **don't sign in**, and they can do nothing but score their board. The server **schedules matches onto the boards**, and anyone viewing the bracket sees which matches are **Waiting** or **Live**, on which board, and their live leg scores. Afterwards **anyone can open a played match from the bracket** to see its stats and its scores leg by leg.

### Agreed requirements

| # | Requirement |
|---|---|
| R1 | When creating a tournament the organiser chooses **Draw only** (as today) or **Draw and scoring**. Scoring can't be turned on or off after creation. |
| R2 | A scored tournament has **1–8 boards**, set at creation and **editable at any time** while it's in progress. |
| R3 | A scored tournament has **one starting score** for every match, chosen at creation from Play mode's options (301, 501, 801, 1001) and fixed afterwards. Best of per round stays as it is today (`format`). |
| R4 | **Only the organiser can pair a device**, using a QR code shown on their own device. The organiser's device is never a board: it stays in the normal app for managing the tournament. |
| R5 | A paired device shows **board mode only**: no header, no navigation, no other part of the app. |
| R6 | The server **schedules any ready match** onto a free board. With 4 boards, the first 4 ready matches go to boards 1–4. When a board finishes, it gets the next ready match. |
| R7 | Board flow: **next match** ("Alex Glynn v John Tough (Last 64)") → **Start Match** → **who throws first** (every match) → scoring → **match stats** → **Next Match**. If no match is ready yet, it shows **"Waiting for the next match…"**. If nothing more can come to this board, it shows **"All games complete on this board"**. |
| R8 | The bracket shows each scheduled match as **Waiting** (scheduled, not started) or **Live** (started), with its **board number**. A live match shows its **current legs**. Viewers see changes within **15–30 seconds** (polling; no push this version). |
| R9 | A match's **stats are stored with the tournament**, under the players' names (not linked to any account). **Anyone who can see the bracket** can open a played match and see its stats and its scores leg by leg. |
| R10 | A device that refreshes or drops out **picks up where it left off**. A **new device paired to the same board continues the match**. Both resume from the last completed leg (saves happen at the end of each leg, as in Play mode). |
| R11 | The organiser can: **enter or correct a result by hand**; **move a waiting match to another board**; **abandon a live match**; **record a walkover** for a scheduled match. |
| R12 | Abandoning a live match **throws its scores away** and puts it **on hold**. It isn't scheduled again until the organiser puts it back in the queue (or on a board), or records a walkover. This covers "a player isn't here yet". |
| R13 | If the organiser corrects a board-scored result by hand, **that match's stats are deleted** and the match shows **"Result corrected by the organiser"**. |
| R14 | Reducing the number of boards removes boards from the **highest number down**. A waiting match on a removed board goes back to the queue. A live match there **finishes first**, and then the device shows **"This board has been closed"**. |

## Current state

- **Tournaments** (`specs/tournaments.md`) are one DynamoDB item each (`dartsy-tournaments`). The item holds the draw (`lines`) and each match's `results`. Everything else is derived by `tournament-bracket.ts`. Changes are **creator-only**, and each one must name the version it was made from (`expectedVersion`), or it's refused with a 409. Results are entered by hand in a dialog. Viewers poll `GET /tournaments/{id}` **every 60 s**.
- **Scoring** (`use-game.ts`, `match-service.ts`) belongs to a signed-in user. `POST /match/local/configure` creates a match owned by the caller's Cognito subject. The browser saves at **the end of each leg** (`specs/browser-match-state-and-leg-end-saves.md`). On completion the match is published to SQS, and match-completion writes it to the **user's** history and lifetime stats.
- **The API** is one HTTP API. Every route has the **Cognito JWT authorizer** (`infra/lib/match-engine-stack.ts`, `routes.ts`). The handler needs a Cognito caller before it routes anything (`caller.ts`). The stage's default throttle is **2 requests/s, burst 10**. AWS applies a stage's default route settings to **each route separately** rather than as one pool (to confirm when building: the infra comment's "about 5 million requests a month" assumes one pool).
- `use-game.ts` mixes the scorer's state with Cognito, the user's profile and lifetime stats, and the `/match/*` endpoints. It can't be used without a signed-in user as it stands.

## Architecture advice

### Pairing: a single-use QR code swapped for a revocable board token

A permanent "special URL" works as a password that never changes. Anyone who photographs the QR, or is sent the link, can score for that board indefinitely. Instead, pairing has two steps:

1. **Pairing code.** The organiser taps **Pair** on a board. match-engine makes a random 128-bit code, stores **only its SHA-256 hash** on the board's item with an expiry **2 minutes** away, and returns the code. The organiser's screen shows a QR of `https://www.dartsy.co.uk/board#pair=<tournamentId>.<board>.<code>` and replaces it with a fresh code shortly before each one expires. Because the code is in the **URL fragment**, browsers never send it to a server, so it isn't in Amplify's or API Gateway's logs. Only the API call that redeems it carries it.
2. **Board token.** The device's `/board` page reads the fragment, removes it from the address bar (`history.replaceState`), and calls `POST /boards/pair`. The server checks the code against the hash and its expiry, and **in the same conditional write** clears the code and stores the hash of a new random 256-bit **board token**, which it returns. The device keeps the token in `localStorage` (`dartsy.board`) and sends it as `Authorization: Board <tournamentId>.<board>.<secret>`.

What this gives:

- **A photo of the QR is useless** once it has been used or after 2 minutes.
- **The long-lived secret is never displayed**, and the server stores only its hash, so a database read can't produce a working token.
- **Each token covers one board of one tournament**, and only the board routes. It can't read or change anything else.
- **The organiser can revoke a token immediately.** Unpair clears it. Re-pairing replaces it, and the old device then sees "This device is no longer paired".
- **A token dies with its tournament.** Once the tournament is complete it can only read its "All games complete" screen. When the tournament is deleted, the token goes with it.

**Why opaque tokens rather than signed JWTs:** we need a per-board item anyway for the schedule and live scores, so checking the hash costs one `GetItem` that's already being made. A JWT can't be revoked without that same lookup. **Why not Cognito machine users:** the client-credentials flow needs a client secret on the device, and there would be a user to create and clean up for every board.

**Why the secrets are hashed with plain SHA-256 rather than bcrypt:** both secrets are 128–256 random bits, so there's nothing to brute-force. Comparisons use `timingSafeEqual`.

### Board routes without the JWT authorizer, in match-engine

Board devices have no Cognito token, so the **board routes are deployed without the JWT authorizer**. They're authenticated in the handler instead. `routes.ts` gains an `auth` kind for each route: `user` (JWT, as today), `board` (board token), or `pairing` (`POST /boards/pair`: the pairing code in the body is the credential). The handler's caller check becomes per route. A board route still **fails closed**: no valid token means a 401, before any other work.

A Lambda REQUEST authorizer was considered. It would add a second function and a cache whose TTL delays revocation, for no benefit over a check in the handler that reads the board item the route needs anyway.

**Keep it in match-engine rather than splitting out a tournament-service Lambda.** The tournaments spec said to split when tournaments "get behaviour of their own, such as playing tournament matches in Dartsy's scorer". This feature is that point. But board matches reuse match-engine's match rules (`match-rules.ts` plausibility checks, `MatchState` schemas), and a second Lambda would bring another stack, log group, alarms and CI job. Keep it in match-engine for this version, in new modules that don't import the Cognito match flow, so a later split stays a move of files rather than a rewrite.

### Data: tournament item for the schedule, new table for boards and match scoring

| Where | What | Why there |
|---|---|---|
| **`dartsy-tournaments`** (existing item, new optional fields) | `scoring: { startingScore, boardCount }`; `schedule`: a map from match index to `{ board, state: "waiting" \| "live", attempt }` for matches on a board; `held: number[]`; `scored: number[]`; `corrected: number[]` | The schedule must change **together with results**, because a result frees a board and makes the next match ready. One item with one version condition keeps them consistent. The map holds at most 8 entries, so it adds well under 1 KB. A draw-only tournament has none of these fields and behaves exactly as today. |
| **`dartsy-tournament-scoring`** (new table) PK `tournamentId`, SK `BOARD#<n>` | `pairingCodeHash`, `pairingExpiresAt`, `tokenHash`, `pairedAt`, `lastSeenAt`, `live: { matchIndex, attempt, legs: { top, bottom } } \| null` | Small and written often (pairing, leg ends). Kept off the tournament item so a leg-end save doesn't rewrite the bracket or bump the version that the organiser's changes depend on. |
| same table, SK `MATCH#<index>` | `{ matchIndex, attempt, board, status: "live" \| "complete", match: MatchState, startedAt, completedAt }` | The match being scored, saved at each leg end. Once complete, the same item **is** the stored stats (R9). No TTL. |

**How the bracket gets live scores:** `GET /tournaments/{id}` reads the tournament item and Queries `begins_with(SK, "BOARD#")`, at most 8 items of about 300 bytes each. The match items are read **only** when someone opens a match's stats, so polling never reads leg-by-leg data.

**`attempt`.** Each start of a match on a board gets a new attempt number (`attempt` in the schedule entry). Saves must name it, so a device still scoring an abandoned attempt (or a replaced device) can't overwrite the new one. Board matches' `MatchState.matchId` is `<tournamentId>:<index>:<attempt>`, and the two players' `subject` fields are the fixed placeholders `"top"` and `"bottom"`.

### Scheduling: a pure function run on every save

`schedule(matches, scoring, current) → next schedule` lives in a new pure module, `tournament-schedule.ts`. It runs inside `TournamentService.save()` on **every** change: a board result, a manual result or walkover, a board-count change, a hold or release, a move. That way the schedule can't drift from the results.

- **Free board:** an open board (number ≤ `boardCount`) with no schedule entry.
- **Schedulable match:** `ready` in the bracket (both players known, no result), not in the schedule, and not held.
- **Order:** schedulable matches in **round order, then top to bottom** (lowest match index first), are given to free boards in **lowest board number first**. As the tournament narrows, play concentrates on the low-numbered boards (proposal P2).
- A knockout bracket can never put a player in two unplayed matches, so a player can't be scheduled on two boards at once.
- **What each board shows** (`GET /board`), derived from the same data:
  - **next match:** it has a `waiting` entry.
  - **live:** it has a `live` entry, so the device resumes.
  - **waiting for the next match:** nothing is assigned to it, and some unplayed match is not yet on any board (including held matches, and matches still waiting for their players).
  - **all games complete on this board:** nothing is assigned to it and every unplayed match is already on another board, or the tournament is complete. This isn't final: if the organiser moves a match here or adds back a closed board, the device picks it up at its next poll.
  - **closed:** its number is above `boardCount`.

### Concurrency: the server merges board writes

Today every change names `expectedVersion`. That works with one organiser but **not with 8 boards finishing at around the same time**. So:

- **Board writes don't send a version.** The server reads the item strongly consistently, applies the change, runs the scheduler, and writes it **on condition of the version it read**. If another write got in first, it **retries the whole read-change-write up to 3 times**. The change itself is checked again on each retry: "this attempt of this match on this board is still live" is still true, or the save is refused.
- **The organiser's changes keep `expectedVersion`**, because they act on what the organiser saw. Board activity now bumps the version, so the organiser will get more 409s. The UI already handles a 409 by reloading. It should then say "The tournament changed. Check and try again" rather than a generic error.

### Starting, saving and finishing a match on a board

| Step | Writes | Rules |
|---|---|---|
| **Start** (`POST /board/matches/{index}/start { firstThrower }`) | Transaction: tournament (schedule entry → `live`, version condition) and `MATCH#` (Put, new attempt) and `BOARD#` (`live` with legs 0–0) | The board's schedule entry must be this match, `waiting`. **Idempotent:** if it's already live on this board in the current attempt, the stored match comes back, so a double tap or resent request is harmless. |
| **Leg-end save** (`PUT /board/matches/{index}`) | Transaction: `MATCH#` (condition: same attempt, still `live`, no fewer legs) and `BOARD#` live legs | Uses the same rules as `MatchService.updateState`: `match-rules.ts` plausibility, same match, no going backwards. A save for an abandoned or replaced attempt gets **409**, and the device shows "The organiser stopped this match". |
| **Final save** (`matchStatus: COMPLETED`) | Transaction: `MATCH#` → `complete`, `BOARD#` live cleared, tournament (`results[index]` from the legs, schedule entry removed, index added to `scored` and dropped from `corrected`, scheduler run, version condition) | **Idempotent:** a retry after a lost response finds the match complete and returns 204. The result comes from the match's own legs, so the device can't claim a result its scores don't show. **Not published to SQS:** board matches go to no one's history or lifetime stats (R9). |

The **current leg is in the browser only**, as in Play mode. A replaced device resumes from the last completed leg (R10, agreed).

### Updates for viewers: faster polling, and a raised API throttle

- The tournament page polls **every 20 s** while the tournament is in progress **and** has scoring. Draw-only tournaments stay at 60 s.
- **Board devices** poll `GET /board` every 10 s while showing "next match", "waiting" or "all games complete", so they notice a move, a hold, a board count change or an unpair. While scoring they don't poll. They find out about an abandon or unpair at their next leg-end save (409 / 401).
- **The throttle matters.** Each route allows **2 requests/s**, shared by **every user of every tournament** at that moment. `GET /tournaments/{tournamentId}` at one poll every 20 s per viewer then caps all scored tournaments at about **40 viewers in total**. The board routes are fine at 2/s: 8 waiting boards polling every 10 s use 0.8/s. So **only the bracket route is raised**, to **5/s, burst 20** (about 100 viewers at once), and the pairing route is **lowered** to 1/s, burst 5 (D14). See [Cost and capacity](#cost-and-capacity) for what that can cost. The new routes come under the existing API 5xx and Lambda error alarms in DartsyMonitoring, and the bracket route gets its own request-rate alarm (D25).
- **Board routes have no authorizer**, so a junk request reaches the Lambda (a JWT route's junk is turned away by API Gateway). The handler rejects a malformed `Authorization: Board` header **before any DynamoDB read**, so junk costs an invocation of a few milliseconds and nothing more.
- WebSockets stay out of scope (agreed: 15–30 s is acceptable).

### Board mode in the UI

- **`/board`** is a new static route **outside the `(app)` layout**: no header and no bottom nav (R5). It never touches Cognito. A device that's also signed in as a person keeps that sign-in, but board mode ignores it.
- **Not a real lock.** The app can't stop someone typing another URL. Doing so only reaches the signed-out home page, though, and the board token works nowhere else. For a properly locked device, the organiser can use **Guided Access** (iOS) or **App pinning** (Android). The board screen gets a short "Lock this device" help link explaining how.
- **The Screen Wake Lock API** keeps the screen on while board mode is open, where the browser supports it.
- **The scorer must be reused, not rewritten.** `use-game.ts` mixes the scoring state machine with persistence and auth. The first UI step is a **refactor with no change in behaviour**: split out a `MatchSync` interface (create, save at leg end, restore) with two implementations. One is the current `/match/*` + Cognito + `dartsy.match` storage; the other is the board API + board token + a `dartsy.board.match` storage entry. Play mode and board mode then share the scoreboard, numpad, dialogs and stats. This is the **largest risk** in the work and gets its own PR.

## Decisions

| # | Decision | Notes |
|---|---|---|
| D1 | **Create wizard:** a new choice on step 1, **Draw only / Draw and scoring**. Choosing scoring shows **Boards** (1–8, default 4) and **Starting score** (301 / 501 / 801 / 1001, default 501). `POST /tournaments` gains an optional `scoring: { startingScore, boardCount }`. | Absent = draw only. Fixed after creation, apart from `boardCount` (D9). |
| D2 | **Stored fields** on the tournament item: `scoring`, `schedule` (map of match index → `{ board, state, attempt }`), `held: number[]`, `scored: number[]` (matches whose result came from a board, so they have stats), `corrected: number[]`. `StoredTournamentSchema` makes them optional, so existing items still parse. | |
| D3 | **New table `dartsy-tournament-scoring`**, PK `tournamentId`, SK `BOARD#<n>` / `MATCH#<index>` (zero-padded to 4 digits, so they sort in order). Capped on-demand billing like the other tables (10 RU/s each way). PITR on (stats can't be rebuilt), deletion protection, `RETAIN`, no TTL. | Mirrored in `dynamodb/init.sh` and `match-engine/test/dynamodb-local.ts`. |
| D4 | **Pairing** as in [Pairing](#pairing-a-single-use-qr-code-swapped-for-a-revocable-board-token). The code is 128 bits, lasts 2 min and is single use. The token is 256 bits. Both are base64url and stored as SHA-256 hashes. Making a new code doesn't revoke the current token; **redeeming it does** (re-pair). **Unpair** revokes immediately. | QR made in the browser (a small QR library; no server image). |
| D5 | **Routes, organiser (JWT, creator only):** `POST /tournaments/{id}/boards/{board}/pairing` → `{ code, expiresAt }`. `DELETE /tournaments/{id}/boards/{board}/pairing` → 204 (unpair). `PUT /tournaments/{id}/boards { boardCount, expectedVersion }`. `PUT /tournaments/{id}/matches/{index}/schedule { to: "queue" \| "hold" \| { board }, expectedVersion }`. | `schedule` covers **hold** a waiting match, **release** a held one (`queue`), **move** to a board, and **abandon** a live one (`hold` from `live`, confirmed in the UI). Moving to a board with a waiting match **swaps** the two; moving to a board with a live match is refused. |
| D6 | **Routes, anyone signed in:** `GET /tournaments/{id}/matches/{index}/stats` → the stored match as a match-history detail (the same shape `GET /user/me/matches/{matchId}` returns, so the UI reuses `match-history-detail.tsx`). 404 if the match has no stats. | The MatchState → detail conversion is in match-completion today (`match-history.ts`). Copy the pure function into match-engine; sharing a package between the services is out of scope. |
| D7 | **Routes, board (board token):** `GET /board` → `{ tournamentName, board, state }`, where `state` is `next` (the match: names, round name, best of, starting score), `live` (the stored MatchState), `waiting`, `allComplete`, or `closed`. `POST /board/matches/{index}/start { firstThrower: "top" \| "bottom" }`. `PUT /board/matches/{index}` (MatchState). **Pairing:** `POST /boards/pair { pairing }` → `{ token }`. | `GET /board` also updates `lastSeenAt` (at most once a minute, to save writes), which the organiser's boards panel shows. |
| D8 | **`GET /tournaments/{id}` additions:** `scoring`; on each match, `schedule: { state: "waiting" \| "live" \| "held", board, legs? } \| null`, `corrected: boolean` and `hasStats: boolean`. **Creator only:** `boards: [{ board, paired, pairedAt, lastSeenAt }]`. | `hasStats` is membership of `scored`, so the bracket needs no read of the match items. |
| D9 | **Board count changes** (R14): going up opens boards that get matches immediately. Going down closes from the highest number: waiting matches on closed boards go back to the queue, and live ones finish there and are then not replaced. Tokens on closed boards stay valid: reopening the board brings the device back. | |
| D10 | **Manual results on a scored tournament:** allowed on any match that **isn't live**, under the existing rules (D13 of the tournaments spec), **plus** a result can't be changed if the next match it feeds is **live**. Entering one removes the match from the schedule or held list. A live match must be **abandoned first** (proposal P4). | Walkovers are a manual result, so they follow the same rule. |
| D11 | **Correcting a board-scored result** (R13): the `MATCH#` item is deleted, and the index moves from `scored` to `corrected`. The bracket and the stats sheet show "Result corrected by the organiser". If the match is later cleared and replayed on a board, its new stats replace the notice. | |
| D12 | **Board writes are merged on the server** (read, change, write on version, up to 3 retries). The organiser's changes keep `expectedVersion`. | See [Concurrency](#concurrency-the-server-merges-board-writes). |
| D13 | **Polling:** the bracket polls every 20 s if the tournament is scored and in progress (60 s otherwise). Board screens poll `GET /board` every 10 s except while scoring. | |
| D14 | **Per-route throttle** (`routeSettings`): `GET /tournaments/{tournamentId}` **5/s, burst 20**; `POST /boards/pair` **1/s, burst 5**. Every other route, the board routes included, keeps the stage default of 2/s, burst 10. | P3, revised after costing: raising every new route to 10/s would have added up to about $150 a month of worst-case abuse; this adds about $13. |
| D15 | **Bracket cards** gain a status line: **"Waiting · Board 3"**, **"Live · Board 3"** with the legs in the score badges, **"On hold"**, and **"Corrected by organiser"**. In the code the scheduling states are named `waiting`/`live`/`held` **on the schedule**, which keeps them apart from the bracket's existing `waiting` state (player not yet known). That one is shown as an empty slot, as today. | |
| D16 | **Tapping a card** opens a **match sheet** for anyone: names, round, result, board/status, and **View stats** when there are stats. **For the organiser it also has** Enter/Correct result, Walkover, Hold / Put back in queue, Move to board…, and Abandon match (confirmed: "Scores for this match will be lost"). It replaces today's result dialog, which becomes one panel of the sheet. | |
| D17 | **Organiser's boards panel** on the tournament page (creator, scored tournaments): a row per board with its paired status, last seen, current match, and **Pair** (opens the QR sheet), **Re-pair**, **Unpair**, plus the **board count** stepper (1–8). | |
| D18 | **Board screens** (`/board`): *Pairing…* → *Not paired* ("Ask the tournament director to pair this device"; shown for no token, a revoked token, or a deleted tournament) → *Next match* (the tournament name, "Board 3", "Alex Glynn v John Tough", "Last 64 · Best of 7 · 501", **Start Match**) → who throws first → scorer → *Match stats* (the existing stats component) + **Next Match** → back to *Next match* / *Waiting for the next match…* / *All games complete on this board* / *This board has been closed* / *The organiser stopped this match*. | No Back, no menu. |
| D19 | **The scorer refactor** (`MatchSync`), with no behaviour change in Play mode, lands **before** any board UI. | Its own PR, covered by the existing unit and e2e tests. |
| D20 | **Deleting a scored tournament** deletes its `dartsy-tournament-scoring` items **first** (Query, then `BatchWriteItem` in 25s), then the tournament as today. A retried DELETE redoes the cleanup. | At most 8 + 511 items. |
| D21 | **Logic is mutation-tested to 100%**: in match-engine `tournament-schedule.ts` (scheduler and board-screen state), `board-access.ts` (code and token parsing, hash and expiry checks), `board-match.ts` (start, save and complete rules, result from legs), and the additions to `tournament.ts` and `tournament-bracket.ts`; in the UI `match-sync.ts`, `board-screen.ts` (which screen for which response), and the bracket status labels. | Same Stryker setup as now. |
| D22 | **Logs** follow the existing summary-line pattern, with new events `board_paired`, `board_unpaired`, `board_match_started`, `board_match_completed`, `board_match_abandoned`, `tournament_boards_changed`. **Never log a code or a token**, nor the `Authorization` header. | Covered by the log-events checks. |
| D23 | **Rollout:** `DartsyData` by hand (the new table) → `DartsyMatchEngine` (routes, per-route throttle, IAM, env `DYNAMODB_TOURNAMENT_SCORING_TABLE`) → UI. | As in the tournaments spec. |
| D24 | **An AWS Budget** on the account: **$10 a month**, alerting at 50% and 100% of actual spend and 100% of forecast, notifying the existing `dartsy-alarms` SNS topic (so the email stays out of the public repo). In `DartsyMonitoring`; the topic's policy allows `budgets.amazonaws.com` to publish. | Catches a cost surprise from any cause within a day or so, not just this feature. Two budgets per account are free. |
| D25 | **A request-rate alarm on the bracket route**, `dartsy-bracket-requests-high`. A CloudWatch **metric filter** on match-engine's log group counts the per-request summary line for that route (`{ $.event = "request" && $.route = "GET /tournaments/{tournamentId}" }`) as the custom metric `Dartsy/BracketRequests`. The alarm fires when its **Sum over 1 hour exceeds 10,800** (3/s sustained for an hour) and notifies `dartsy-alarms`, with an OK notification when it drops back. | Uses the **10th and last free alarm** (9 are used) and **1 of the 10 free custom metrics** (none used so far). A metric filter is used rather than API Gateway's detailed per-route metrics, which would add about 6 billed metrics. A pub night (15 viewers ≈ 0.75/s) stays well below. A big open with more than about 60 viewers can trip it legitimately: the runbook's first step tells the two apart. In the worst case an hour of abuse at the 5/s ceiling is about 18,000 requests, about 3 cents. Any later alarm will need a paid slot ($0.10 a month) or a composite. |
| D26 | **A runbook for abuse of the bracket route**, kept in this spec and linked from the alarm's description. | See [Abuse of the bracket route](#abuse-of-the-bracket-route-runbook). |

## IAM (match-engine)

Add `GetItem`, `PutItem`, `UpdateItem`, `DeleteItem`, `Query`, `BatchWriteItem` on `dartsy-tournament-scoring`. The existing transaction permissions cover the new items, which are authorised through the Put, Update and Delete actions inside each transaction.

## Cost and capacity

An 8-board evening of 64 players (63 matches, best of 5, about 3 hours):

- **Tournament item** about 4 KB: starts and finishes are 2 transactional writes each ≈ 16 WRU per match → about 1,000 WRU in total.
- **Leg-end saves**: about 4 legs a match × (5 KB match + board item, transactional) ≈ 12 WRU → about 750 WRU in total.
- **Polling**: 30 viewers every 20 s + 8 boards every 10 s ≈ 2.3 req/s, each ≈ 1.5 RRU → about 25,000 RRU and 25,000 API requests over the evening.
- In total, **a few pence** in DynamoDB, API Gateway and Lambda. The throttle (D14) and table caps stop abuse from costing more.

**Unit costs** (US list prices; London is a little higher, so add about 20%):

| Item | Price | Per request here |
|---|---|---|
| API Gateway HTTP API | $1.00 per million requests | $1.00 per million |
| Lambda requests | $0.20 per million (first 1 million a month free, always) | $0.20 per million |
| Lambda time (256 MB, Arm) | $0.0000133 per GB-second (first 400,000 GB-s a month free, always) | ~50 ms ≈ $0.17 per million |
| DynamoDB on-demand reads | $0.125 per million read units | a bracket poll is ~1 unit (64 players) to ~4 (512): $0.13–0.50 per million |
| DynamoDB on-demand writes | $0.625 per million write units | a leg save ~12 units, a start or finish ~16 (64 players) |

So **one bracket poll costs about $0.0000015 to $0.000002**, and **one million polls about $1.50–2**. The Lambda free tier covers the Lambda part of anything below a million requests a month.

**Examples:**

| Scenario | Requests | Cost |
|---|---|---|
| **Pub night:** 32 players, 4 boards, 2½ hours, 15 people watching the bracket | ~9,000 (6,750 viewer polls, 1,800 board polls, ~200 starts and saves) | **about 1p** |
| **Big open:** 128 players, 8 boards, 6 hours, 100 watching | ~125,000 | **about 20p** |
| **A busy month:** 4 pub nights a week and one big open | ~270,000 | **about 45p** (less while the Lambda free tier covers that part) |
| **Abuse at the new ceiling:** someone scripts `GET /tournaments/{id}` at 5/s, every second of a month | ~13 million | **about $20–25** (API Gateway ~$13, Lambda ~$5, DynamoDB reads ~$2–6) |
| **The extra exposure this feature adds:** the bracket route going from 2/s to 5/s | +7.8 million at most | **about $13 a month more** in the worst case |

For comparison, **the existing API already allows about 2/s on each of its 19 routes**, so abuse that saturated all of them for a month would cost far more than this change adds. The real defences are the same as today: the throttles, the table caps (requests past them are refused, not billed for DynamoDB), the 5xx alarms, and now the bracket route's request-rate alarm (D25, within the hour) and the budget alert (D24, within a day or so), with a runbook for shutting an abuser out (D26). See [Abuse of the bracket route](#abuse-of-the-bracket-route-runbook).
- **Writes per second:** with 8 boards, two finishes in the same second is ~32 WRU, within the tournaments table's 100 cap. The scoring table's 10 WRU/s cap allows about 1 leg-end save a second; 8 boards produce one about every 20 s.

## Abuse of the bracket route (runbook)

For when `dartsy-bracket-requests-high` fires (D25), or the budget alert (D24) points at API Gateway. Every request to the route needs a Cognito token from a Google sign-in. So an abuser is a signed-in user, and each request's summary line records their `subject`.

1. **Is it one user or many?** In CloudWatch Logs Insights, on match-engine's log group, for the alarm's hour:

   ```
   fields subject
   | filter event = "request" and route = "GET /tournaments/{tournamentId}"
   | stats count(*) as requests by subject
   | sort requests desc
   | limit 10
   ```

   Normal viewing is about 180 requests an hour per viewer (one every 20 s), plus a few on focus. **Many subjects at around that rate** is a busy event: nothing to do. If it keeps happening, consider raising the alarm threshold or the route throttle. **One subject in the thousands** is abuse: carry on.
2. **Shut them out.** Run these with `--region eu-west-2` and the `personal-dev` profile. The user pool is `eu-west-2_WxOPJ2KgQ`. Cognito usernames for Google users are `google_<id>`, so first find the username for the `sub`:

   ```
   aws cognito-idp list-users --user-pool-id eu-west-2_WxOPJ2KgQ --filter 'sub = "<subject>"' --region eu-west-2
   aws cognito-idp admin-disable-user --user-pool-id eu-west-2_WxOPJ2KgQ --username <username> --region eu-west-2
   aws cognito-idp admin-user-global-sign-out --user-pool-id eu-west-2_WxOPJ2KgQ --username <username> --region eu-west-2
   ```

   Disabling blocks new sign-ins and token refreshes, and the global sign-out revokes their refresh tokens. **The access token they already hold keeps working until it expires** (the app client's access-token validity, 1 hour by default), so expect requests to stop within that time.
3. **Confirm it stopped.** Re-run the query from step 1 an hour later. The alarm sends an OK notification once the hourly sum drops back.
4. **If it's many accounts or doesn't stop**, the throttle still caps the cost (about $20–25 for a full month at the ceiling). The next step is to lower the route's throttle in D14 and redeploy `DartsyMatchEngine`. CloudFront + WAF with a per-IP rate rule is the step after that (about $6–7 a month), and is out of scope until it's needed.
5. **Don't delete the user's items.** A disabled user keeps their data. If the account is re-enabled later (`admin-enable-user`), nothing is lost.

## Changes

| Area | File(s) | Change |
|---|---|---|
| Infra | `infra/lib/data-stack.ts`, `names.ts`, `dynamodb/init.sh` | The new table (D3). |
| Infra | `infra/lib/match-engine-stack.ts` | Board and pairing routes **without** the authorizer; per-route throttle (D14); IAM; env. |
| Infra | `infra/lib/monitoring-stack.ts` | New events on the Usage dashboard; the budget (D24); the metric filter, custom metric and alarm for the bracket route (D25). |
| match-engine | `src/routes.ts`, `src/handler.ts`, `src/caller.ts` | An auth kind per route; board caller; new routes. |
| match-engine | `src/board-access.ts` (new) | Pairing code and token: make, hash, parse, check (D4). Pure. |
| match-engine | `src/tournament-schedule.ts` (new) | Scheduler and board-screen state (D7, D9). Pure. |
| match-engine | `src/board-match.ts` (new) | Start / save / complete rules, result from legs (D7, D10–D12). Pure. |
| match-engine | `src/board-service.ts`, `src/tournament-scoring-repository.ts` (new) | The board routes, pairing, transactions and retries. |
| match-engine | `src/tournament.ts`, `src/tournament-bracket.ts`, `src/tournament-repository.ts` | Scoring at create, the schedule in `save()`, manual-result rules, schedule route, board count, view fields, delete cleanup. |
| match-engine | `src/tournament-match-detail.ts` (new) | MatchState → history detail (D6), copied from match-completion. |
| UI | `src/hooks/use-game.ts`, `src/lib/match-sync.ts` (new) | The `MatchSync` split (D19). |
| UI | `src/app/board/page.tsx`, `src/components/board-*.tsx`, `src/lib/board-*.ts` (new) | Board mode (D18), token storage, wake lock. |
| UI | `src/components/tournament-wizard.tsx` | Draw only / Draw and scoring, boards and starting score (D1). |
| UI | `src/components/tournament-bracket.tsx`, `tournament-view.tsx`, `tournament-match-sheet.tsx`, `tournament-boards-panel.tsx`, `pairing-qr-sheet.tsx` (new) | D15–D17, the stats view (reusing `match-history-detail.tsx`). |
| UI | `src/hooks/use-tournament.ts`, `src/lib/tournament.ts`, `tournament-requests.ts` | 20 s polling, new fields and requests. |

## Tests

- **Scheduler:** first fill (4 boards, 16 players; 8 boards, 5 players with byes); finish → next; nothing ready → waiting; all complete; holds; release; move and swap; board count up and down with waiting and live matches; never two matches on one board; the final goes to the lowest free board.
- **Pairing and tokens:** expired, reused and wrong codes; a code for another board; re-pair revokes; unpair revokes; a token for another tournament; malformed headers; a deleted tournament; a token never accepted on a user route, nor a JWT on a board route.
- **Board matches:** start is idempotent; a save for an old attempt gets 409; no going backwards; the final save is idempotent; the result matches the legs; concurrent finishes on two boards both land (retry); an abandon during a save.
- **Manual changes:** a manual result removes the match from the schedule; correcting deletes the stats and marks it; no change while the next match is live; no manual result on a live match.
- **e2e (stack):** create a scored tournament → pair two "devices" (two browser contexts, the QR link opened directly) → play both first-round matches → the bracket shows live legs, then the results → the next matches arrive → a stats sheet opens for a played match → Play mode is unaffected.

## Out of scope

- Push updates (WebSockets); viewers poll (agreed).
- Saving during a leg; a replaced device resumes from the last completed leg (agreed).
- Linking tournament players to Dartsy accounts, or adding board matches to anyone's history or lifetime stats (agreed).
- Turning scoring on for an existing draw-only tournament, or off for a scored one.
- More than 8 boards (agreed for this version).
- A different starting score per round (agreed).
- Pairing a device without a camera by typing a code. The link from the QR could be shared instead, but it expires in 2 minutes.
- Ordering by player rest time or a "stage board" for the final. The organiser can move a match by hand.
- CloudFront + AWS WAF in front of the API (per-IP rate limits). About $6–7 a month, more than the worst-case abuse it would prevent; see the runbook's step 4.
- Splitting tournaments into their own Lambda (see [Board routes](#board-routes-without-the-jwt-authorizer-in-match-engine)).

## Open questions

None. The follow-up proposals were confirmed on 2026-12-17:

- **P1, holding a waiting match: yes.** The organiser can put a waiting match on hold, so the board moves on to the next ready match (D5).
- **P2, which free board gets a match: the lowest-numbered free board** (see [Scheduling](#scheduling-a-pure-function-run-on-every-save)).
- **P3, the API throttle: raised**, but after costing only the bracket route, to 5/s (D14), with a $10 monthly budget alert (D24).
- **P4, manual results on a live match:** the tournament director must **abandon** it first. Abandon is theirs alone (D5, D10).

## Complexity: 88 / 100

Larger than the tournaments feature (79). The new parts with real risk are:
- a second way to authenticate in the API, with its own security tests;
- merged concurrent writes and transactions across two tables;
- a scheduler that must stay consistent through every kind of organiser change;
- the `use-game.ts` refactor, which touches the core of Play mode.

There are about **70–80 files** to touch, roughly half new.

### Suggested PRs, in rollout order

1. **infra: the `dartsy-tournament-scoring` table** (deploy `DartsyData` by hand). Small.
2. **match-engine: scored tournaments and the schedule.** Scoring at create, the scheduler in `save()`, the schedule and board-count routes, view fields, manual-result rules, delete cleanup. No devices yet. The organiser can test the schedule with the API alone.
3. **match-engine + infra: pairing and board routes.** Board auth, pairing, start/save/complete, stats route, per-route throttle (D14), the budget alert (D24) and the bracket-route alarm (D25) in DartsyMonitoring.
4. **ui: `MatchSync` refactor.** No behaviour change; Play mode's tests and e2e must pass unchanged.
5. **ui: organiser side.** Wizard option, bracket statuses, match sheet with stats, boards panel with QR pairing, 20 s polling.
6. **ui: board mode.** `/board` and its screens, plus the stack e2e for the whole flow.

PRs 2 and 4 don't depend on each other and can be worked on in parallel.
