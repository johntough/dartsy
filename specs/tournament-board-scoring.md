# Spec: Tournament board scoring (paired devices score matches on boards, live on the bracket)

**Status:** Proposed 2026-12-17, requirements agreed with the user in conversation. The four follow-up proposals were confirmed the same day: holding a waiting match (P1), lowest-numbered free board first (P2), a raised throttle on the bracket route only, with a cost budget (P3, revised after costing: D14, D24), and abandon-before-manual-result (P4). **Extended 2026-12-18** with two more requirements from the user: the winner's stats for the whole tournament (R15), and tournaments scheduled for a date and time, with the draw made later by the organiser (R16–R19). The same day the user confirmed editing before the draw (P5), and chose Live, Upcoming and Results tabs for the lists (P6, R20). The tournaments in production are only test data, so they're **wiped, and nothing needs to be backwards compatible** (D31). Also agreed that day: tournaments move out of match-engine into **their own Lambda, `tournament-service`**, before anything else is built (D35). PRs 1 (that split), 2 (scheduled tournaments), 3 (the scoring table), 4 (the schedule), 5 (pairing, the board routes, stats, throttles and the budget), 6 (the `MatchSync` refactor) and 7 (the organiser's side of the UI) are live, and PR 8 (board mode), the last, is built.

## Goal

A tournament can be **scored through the app**. Several boards play at once. Each board has its own device, which scores that board's matches and sends each result to the bracket. The organiser (the tournament's creator) **pairs** each device to a board by showing a QR code. The devices **don't sign in**, and they can do nothing but score their board. The server **schedules matches onto the boards**, and anyone viewing the bracket sees which matches are **Waiting** or **Live**, on which board, and their live leg scores. Afterwards **anyone can open a played match from the bracket** to see its stats and its scores leg by leg, and open the winner's name to see their stats for the whole tournament.

A tournament is also **scheduled**: it's created with a date and time, and **without a draw**. Until the organiser makes the draw, its page is a summary with a list of the players. This applies to **every** tournament, draw-only ones included.

### Agreed requirements

| # | Requirement |
|---|---|
| R1 | When creating a tournament the organiser chooses **Draw only** (as today) or **Draw and scoring**. Scoring can't be turned on or off after creation. |
| R2 | A scored tournament has **1–8 boards**, set at creation and **editable at any time** until it's complete, before the draw included. |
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
| R15 | When a tournament is **finished**, anyone who can see it can select the **winner's name** to see **their stats for the entire tournament**. |
| R16 | Creating a tournament needs a **date** and a **time**, as two separate inputs, both **mandatory**, so it can be scheduled for the future. |
| R17 | Creating a tournament **doesn't make the draw**. |
| R18 | Until the draw is made, viewers see a **summary screen**: the tournament's name, venue, format, date and time, and a **simple list of its players**. |
| R19 | The organiser makes the draw with a **Make the Draw** button in their management panel, which **only they can see**. The **bracket then replaces the list of players**, for everyone. |
| R20 | The tournament list has three tabs: **Live**, **Upcoming** and **Results**. |

## Current state

- **Tournaments** (`specs/tournaments.md`) are one DynamoDB item each (`dartsy-tournaments`). The item holds the draw (`lines`) and each match's `results`. Everything else is derived by `tournament-bracket.ts`. Changes are **creator-only**, and each one must name the version it was made from (`expectedVersion`), or it's refused with a 409. Results are entered by hand in a dialog. Viewers poll `GET /tournaments/{id}` **every 60 s**.
- **Scoring** (`use-game.ts`, `match-service.ts`) belongs to a signed-in user. `POST /match/local/configure` creates a match owned by the caller's Cognito subject. The browser saves at **the end of each leg** (`specs/browser-match-state-and-leg-end-saves.md`). On completion the match is published to SQS, and match-completion writes it to the **user's** history and lifetime stats.
- **The API** is one HTTP API. Every route has the **Cognito JWT authorizer** (`infra/lib/match-engine-stack.ts`, `routes.ts`). The handler needs a Cognito caller before it routes anything (`caller.ts`). The stage's default throttle is **2 requests/s, burst 10**. AWS applies a stage's default route settings to **each route separately** rather than as one pool (to confirm when building: the infra comment's "about 5 million requests a month" assumes one pool).
- `use-game.ts` mixes the scorer's state with Cognito, the user's profile and lifetime stats, and the `/match/*` endpoints. It can't be used without a signed-in user as it stands.

## Architecture advice

### Pairing: a single-use QR code swapped for a revocable board token

A permanent "special URL" works as a password that never changes. Anyone who photographs the QR, or is sent the link, can score for that board indefinitely. Instead, pairing has two steps:

1. **Pairing code.** The organiser taps **Pair** on a board. tournament-service makes a random 128-bit code, stores **only its SHA-256 hash** on the board's item with an expiry **2 minutes** away, and returns the code. The organiser's screen shows a QR of `https://www.dartsy.co.uk/board#pair=<tournamentId>.<board>.<code>` and replaces it with a fresh code shortly before each one expires. Because the code is in the **URL fragment**, browsers never send it to a server, so it isn't in Amplify's or API Gateway's logs. Only the API call that redeems it carries it.
2. **Board token.** The device's `/board` page reads the fragment, removes it from the address bar (`history.replaceState`), and calls `POST /boards/pair`. The server checks the code against the hash and its expiry, and **in the same conditional write** clears the code and stores the hash of a new random 256-bit **board token**, which it returns. The device keeps the token in `localStorage` (`dartsy.board`) and sends it as `Authorization: Board <tournamentId>.<board>.<secret>`.

What this gives:

- **A photo of the QR is useless** once it has been used or after 2 minutes.
- **The long-lived secret is never displayed**, and the server stores only its hash, so a database read can't produce a working token.
- **Each token covers one board of one tournament**, and only the board routes. It can't read or change anything else.
- **The organiser can revoke a token immediately.** Unpair clears it. Re-pairing replaces it, and the old device then sees "This device is no longer paired".
- **A token dies with its tournament.** Once the tournament is complete it can only read its "All games complete" screen. When the tournament is deleted, the token goes with it.

**Why opaque tokens rather than signed JWTs:** we need a per-board item anyway for the schedule and live scores, so checking the hash costs one `GetItem` that's already being made. A JWT can't be revoked without that same lookup. **Why not Cognito machine users:** the client-credentials flow needs a client secret on the device, and there would be a user to create and clean up for every board.

**Why the secrets are hashed with plain SHA-256 rather than bcrypt:** both secrets are 128–256 random bits, so there's nothing to brute-force. Comparisons use `timingSafeEqual`.

### Board routes without the JWT authorizer

Board devices have no Cognito token, so the **board routes are deployed without the JWT authorizer**. They're authenticated in the handler instead. `routes.ts` has them in a list of their own, `DEVICE_ROUTE_KEYS`, and their handlers are given no caller. Each needs the board token, except `POST /boards/pair`, where the pairing code in the body is the credential. A board route still **fails closed**: no valid token means a 401, before any other work.

A Lambda REQUEST authorizer was considered. It would add a second function and a cache whose TTL delays revocation, for no benefit over a check in the handler that reads the board item the route needs anyway.

### Tournaments in their own Lambda: tournament-service

Tournaments and venues move out of match-engine into a new Lambda, **`tournament-service`**, and everything in this spec is built there. The tournaments spec said to split when tournaments "get behaviour of their own, such as playing tournament matches in Dartsy's scorer". This feature is that point.

- **Security is the main reason.** The board routes accept requests from devices that aren't signed in. In match-engine that code would run with access to users' profiles, matches and history. tournament-service can reach the tournament tables, and one thing more: the creator's **name** from their user item, when a tournament is created.
- **Responsibility.** Tournaments are already about a third of match-engine's code, and this feature adds pairing, scheduling and live scoring. match-engine goes back to being users, matches and practice.
- **Deployments.** A tournament release can't break Play mode, or the other way round.
- **Not for load.** Lambda runs a separate copy of a function for each request in progress, so a busy tournament never slowed Play mode down. The work and the cost stay about the same.

**One API, two Lambdas.** The UI still calls one address. The tournament, venue and board routes on the existing HTTP API get a second integration, pointing at tournament-service. Its stack finds the API by its fixed ID, as DartsyMonitoring does, and makes its own JWT authorizer with the same settings, so the stacks share no exports.

**Shared code goes in a small package, `shared/`:** `match-state.ts` and `match-rules.ts` (board matches are checked by exactly Play mode's rules), and the HTTP, caller, logging and route-matching helpers. Copies of the scoring rules would drift apart. It's a package with its own `package.json`, which both services depend on by path and esbuild bundles into each. There's no npm workspace today and this doesn't add one. match-completion isn't changed.

**What it costs:** another stack, log group and CI jobs, and slightly more cold starts, as each Lambda gets less traffic.

### Data: tournament item for the schedule, new table for boards and match scoring

| Where | What | Why there |
|---|---|---|
| **`dartsy-tournaments`** (same item, new optional fields) | `scoring: { startingScore, boardCount }`; `schedule`: a map from match index to `{ board, state: "waiting" \| "live", attempt }` for matches on a board; `held: number[]`; `scored: number[]`; `corrected: number[]` | The schedule must change **together with results**, because a result frees a board and makes the next match ready. One item with one version condition keeps them consistent. The map holds at most 8 entries, so it adds well under 1 KB. A draw-only tournament has none of these fields and behaves exactly as today. |
| **`dartsy-tournament-scoring`** (new table) PK `tournamentId`, SK `itemKey` = `BOARD#<n>` | `pairingCodeHash`, `pairingExpiresAt`, `tokenHash`, `pairedAt`, `lastSeenAt`, `live: { matchIndex, attempt, legs: { top, bottom } } \| null` | Small and written often (pairing, leg ends). Kept off the tournament item so a leg-end save doesn't rewrite the bracket or bump the version that the organiser's changes depend on. |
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
  - **not drawn:** the tournament is `upcoming`. Checked after closed and before the others.

### Before the draw: the same tournament item, without lines

A tournament that hasn't been drawn is the **same item in the same table**, with a new status, `upcoming`. It has `players` (the names, in the order entered) and empty `lines` and `results`. **Making the draw** runs today's `makeDraw` on `players`, fills `lines` and `results`, removes `players`, and sets the status to `inProgress`, in one write on the version condition. After that it's exactly the item the rest of this spec describes.

- **The draw is made once.** A second tap, or a resend after a lost response, names the old version and gets a 409. The UI reloads and shows the draw that was made. There's still no redraw (agreed for the tournaments spec): delete the tournament and create it again.
- **The draw is made by hand, at any time**, before or after the date and time. Nothing happens by itself when the start time comes, and matches can be played before it.
- **The scheduler needs no special case for the first matches:** it runs in `save()`, so the save that makes the draw also puts the first matches on the boards. It does need one guard. With no matches at all, "every unplayed match is on another board" is trivially true, so without a check for `upcoming` the boards would say **"All games complete"** before the tournament starts. They show `notDrawn` instead.
- **Boards can be paired before the draw**, so the organiser can set the room up first.

**The table is recreated with new indexes.** A list row needs the date and time, but both indexes sort by `createdAt` and project a fixed set of fields, and DynamoDB can't change an existing index's projection or key. Swapping them on the existing table would take four deployments, as CloudFormation adds or removes only one index at a time. The data is only test data (confirmed by the user), so the table is deleted and made again with the right indexes (D31). `byCreatedAt` and `byVenue` are replaced by:

- **`byStatus`** (PK `status`, SK `startOrder`) serves the three tabs (D32). `status` is already stored on every tournament, so each tab is a direct query of its own part of the index, and nothing is read and then filtered out.
- **`byVenueStartsAt`** (PK `venueKey`, SK `startOrder`) serves a venue's page.

**`startOrder` is `<startsAt>#<tournamentId>`**, written with every item. Many tournaments start at the same time (7 pm), and DynamoDB gives no order to index items whose sort keys are equal. With `startsAt` alone as the key, a page that ended among them couldn't say exactly where the next one starts, and the Upcoming tab, merged from two queries, could miss or repeat some. With the ID in the key every list has one exact order.

**The tabs add almost nothing to the cost.** There are still two indexes, not one per tab. A page of a tab is one query of about 1 read unit, as the single list is today, or two for Upcoming. The only new work is that a tournament **moves within `byStatus`** when it's drawn and when it finishes, as the status is the index's key: about 2 extra write units in a tournament's whole life, or roughly $1 for every 800,000 tournaments.

### The winner's stats: added up when they're opened

The winner's stats are **worked out on request** from the tournament and the stored `MATCH#` items, not kept as a running total. A corrected or replayed match can then never leave a stale total behind. It's cheap: the winner plays at most **9 matches** (512 players), each read by its key.

- **The winner is followed through the bracket by side** (top or bottom), never by name, so renaming a player can't lose a match.
- **Averages are total score over total darts**, not an average of each match's average, which would give a short match as much weight as a long one.
- **Not every match has stats.** Walkovers, results entered by hand and corrected results have none, and a draw-only tournament has none at all. The sheet always shows the winner's **run** (each round, opponent and score) and legs won and lost, which come from the results. It shows scoring stats for the matches that have them, and **says how many that is** when it isn't all of them: "From 4 of 6 matches".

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

- The tournament page polls **every 30 s** while the tournament is in progress **and** has scoring. Draw-only tournaments, and any tournament before its draw, stay at 60 s.
- **Board devices** poll `GET /board` every 10 s while showing "next match", "waiting" or "all games complete", so they notice a move, a hold, a board count change or an unpair. Before the draw they poll every 60 s, as a board may be paired long before the start. While scoring they don't poll. They find out about an abandon or unpair at their next leg-end save (409 / 401).
- **The throttle matters.** Each route allows **2 requests/s**, shared by **every user of every tournament** at that moment. `GET /tournaments/{tournamentId}` at one poll every 30 s per viewer then caps all scored tournaments at about **60 viewers in total**. The board routes are fine at 2/s: 8 waiting boards polling every 10 s use 0.8/s. So **only the bracket route is raised**, to **5/s, burst 20** (about 150 viewers at once), and the pairing route is **lowered** to 1/s, burst 5 (D14). See [Cost and capacity](#cost-and-capacity) for what that can cost. The new routes come under the existing API 5xx and Lambda error alarms in DartsyMonitoring, and the bracket route gets its own request-rate alarm (D25).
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
| D2 | **Stored fields** on the tournament item: `scoring`, `schedule` (map of match index → `{ board, state, attempt }`), `held: number[]`, `scored: number[]` (matches whose result came from a board, so they have stats), `corrected: number[]`. `StoredTournamentSchema` makes them optional: a draw-only tournament has none of them. | **As built:** all five are in the one optional `scoring` object, so a tournament has all of them or none. Only a `live` entry has an `attempt`, which is the tournament's version at its start: it only ever goes up, so it needs no counter of its own. |
| D3 | **New table `dartsy-tournament-scoring`**, PK `tournamentId`, SK `itemKey` = `BOARD#<n>` / `MATCH#<index>` (zero-padded to 4 digits, so they sort in order). Capped on-demand billing like the other tables (10 RU/s each way). PITR on (stats can't be rebuilt), deletion protection, `RETAIN`, no TTL. | Mirrored in `dynamodb/init.sh`, and in `tournament-service/test/dynamodb-local.ts` once tournament-service uses it (PR 4). |
| D4 | **Pairing** as in [Pairing](#pairing-a-single-use-qr-code-swapped-for-a-revocable-board-token). The code is 128 bits, lasts 2 min and is single use. The token is 256 bits. Both are base64url and stored as SHA-256 hashes. Making a new code doesn't revoke the current token; **redeeming it does** (re-pair). **Unpair** revokes immediately. | QR made in the browser (a small QR library; no server image). **As built:** a code is used by one conditional write on its hash, with no read first. Unpairing also cancels an unused code. A closed board can still be paired while it finishes its last match; no board can once the tournament is complete. |
| D5 | **Routes, organiser (JWT, creator only):** `POST /tournaments/{id}/boards/{board}/pairing` → `{ pairing, expiresAt }` (`pairing` is the whole `<tournamentId>.<board>.<code>` for the QR's link). `DELETE /tournaments/{id}/boards/{board}/pairing` → 204 (unpair). `PUT /tournaments/{id}/boards { boardCount, expectedVersion }`. `PUT /tournaments/{id}/matches/{index}/schedule { to: "queue" \| "hold" \| { board }, expectedVersion }`. | `schedule` covers **hold** a waiting match (or one still in the queue), **release** a held one (`queue`), **move** to a board, and **abandon** a live one (`hold` from `live`, confirmed in the UI). Moving to a board with a waiting match **swaps** the two; moving to a board with a live match is refused. |
| D6 | **Routes, anyone signed in:** `GET /tournaments/{id}/matches/{index}/stats` → the stored match as a match-history detail (the same shape `GET /user/me/matches/{matchId}` returns, so the UI reuses `match-history-detail.tsx`). 404 if the match has no stats. `player` is the top player, and `won` is whether they won. The names are the bracket's now, not as they were when it was played. In the UI they're `&stats=<index>` on the page they were opened from, so Back, and a phone's back gesture, returns there. That page stays until they've loaded, for up to 0.8 seconds. | The MatchState → detail conversion is in match-completion today (`match-history.ts`). Copy the pure function into tournament-service. It isn't in `shared/`, because match-completion reads matches with its own, more lenient schemas. |
| D7 | **Routes, board (board token):** `GET /board` → `{ tournamentName, board, state }`, where `state` is `next` (the match: names, round name, best of, starting score), `live` (the stored MatchState), `waiting`, `allComplete`, `closed`, or `notDrawn`. `POST /board/matches/{index}/start { firstThrower: "top" \| "bottom" }`. `PUT /board/matches/{index}` (MatchState). **Pairing:** `POST /boards/pair { pairing }` → `{ token }`. | `GET /board` also updates `lastSeenAt` (at most once a minute, to save writes), which the organiser's boards panel shows. **As built:** `next` and `live` come with `match` (`matchIndex`, `top`, `bottom`, `round`, `bestOf`, `startingScore`), and `live` with `matchState` too. Starting a match answers as `GET /board` then would; saving is a 204. **401:** the device isn't paired (any more). **409:** this match isn't the device's to score. Anything else: send it again. A save must record every leg played, as the result is taken from them, and the server keeps its own copy of the players' names. |
| D8 | **`GET /tournaments/{id}` additions:** `scoring`; on each match, `schedule: { state: "waiting" \| "live" \| "held", board, legs? } \| null`, `corrected: boolean` and `hasStats: boolean`. **Creator only:** `boards: [{ board, paired, pairedAt, lastSeenAt }]`. | `hasStats` is membership of `scored`, so the bracket needs no read of the match items. **As built:** a draw-only tournament has `scoring: null` and its matches have none of these fields, so its responses don't grow. The boards are read only for the creator, or when a match is live. `boards` also has a closed board while a match is still live on it. |
| D9 | **Board count changes** (R14): going up opens boards that get matches immediately. Going down closes from the highest number: waiting matches on closed boards go back to the queue, and live ones finish there and are then not replaced. Tokens on closed boards stay valid: reopening the board brings the device back. | |
| D10 | **Manual results on a scored tournament:** allowed on any match that **isn't live**, under the existing rules (D13 of the tournaments spec), **plus** a result can't be changed if the next match it feeds is **live**. Entering one removes the match from the schedule or held list. A live match must be **abandoned first** (proposal P4). | Walkovers are a manual result, so they follow the same rule. |
| D11 | **Correcting a board-scored result** (R13): the `MATCH#` item is deleted, and the index moves from `scored` to `corrected`. The bracket and the stats sheet show "Result corrected by the organiser". If the match is later cleared and replayed on a board, its new stats replace the notice. Entering the very same legs again corrects nothing, and keeps the stats. The stats are deleted in the same transaction as the change. | |
| D12 | **Board writes are merged on the server** (read, change, write on version). **As built:** up to 8 tries, not 4, with short random waits between them, as 8 boards can finish at once and only one is sure to get through each time. The token is checked again on each. If all fail it's a 500, not a 409, which would tell the device to stop scoring. The organiser's changes keep `expectedVersion`. | See [Concurrency](#concurrency-the-server-merges-board-writes). |
| D13 | **Polling:** the bracket polls every 30 s if the tournament is scored and in progress (60 s otherwise). Board screens poll `GET /board` every 10 s except while scoring. | 20 s until PR 7, when the user chose 30 s: a third fewer requests, and still within R8. |
| D14 | **Per-route throttle** (`routeSettings`): `GET /tournaments/{tournamentId}` **5/s, burst 20**; `POST /boards/pair` **1/s, burst 5**. Every other route, the board routes included, keeps the stage default of 2/s, burst 10. The stage belongs to `DartsyMatchEngine`, and its settings can only name routes that exist, so `DartsyTournamentService` deploys first. | P3, revised after costing: raising every new route to 10/s would have added up to about $150 a month of worst-case abuse; this adds about $13. |
| D15 | **Bracket cards** gain a status line: **"Waiting · Board 3"**, **"Live · Board 3"** with the legs in the score badges, **"On hold"**, and **"Corrected by organiser"**. In the code the scheduling states are named `waiting`/`live`/`held` **on the schedule**, which keeps them apart from the bracket's existing `waiting` state (player not yet known). That one is shown as an empty slot, as today. | |
| D16 | **Tapping a card** opens a **match sheet** for anyone: names, round, result, board/status, and **View stats** when there are stats. **For the organiser it also has** Enter/Correct result, Walkover, Hold / Put back in queue, Move to board…, and Abandon match (confirmed: "Scores for this match will be lost"). It replaces today's result dialog, which becomes one panel of the sheet. | **Since 2026-12-31 only those who run it get the sheet.** For anyone else a card opens the match's stats or live view, if it has one (`group-tournaments.md`, D50). |
| D17 | **Organiser's management panel** on the tournament page, sent to and shown to the creator only, for every tournament: **Make the Draw** (before the draw, D28), **Edit** (before the draw, D30) and Delete. For scored tournaments it also has the **boards panel**: a row per board with its paired status, last seen, current match, and **Pair** (opens the QR sheet), **Re-pair**, **Unpair**, plus the **board count** stepper (1–8). | |
| D18 | **Board screens** (`/board`): *Pairing…* → *Not paired* ("Ask the tournament director to pair this device"; shown for no token, a revoked token, or a deleted tournament) → *Next match* (the tournament name, "Board 3", "Alex Glynn v John Tough", "Last 64 · Best of 7 · 501", **Start Match**) → who throws first → scorer → *Match stats* (the existing stats component) + **Next Match** → back to *Next match* / *Waiting for the next match…* / *All games complete on this board* / *The draw hasn't been made yet* / *This board has been closed* / *The organiser stopped this match*. | No Back, no menu. |
| D19 | **The scorer refactor** (`MatchSync`), with no behaviour change in Play mode, lands **before** any board UI. | Its own PR, covered by the existing unit and e2e tests. **As built:** there's one `MatchSync` (`match-sync.ts`: what's stored, what's still owed, restoring), and what differs is the `MatchServer` it's given (save and fetch). Play mode's is `play-match-server.ts`; the board's comes with board mode (PR 8), with its own storage key. The scoring moved from `use-game.ts` to `use-scorer.ts`, which knows nothing of sign-in. |
| D20 | **Deleting a scored tournament** deletes its `dartsy-tournament-scoring` items **first** (Query, then `BatchWriteItem` in 25s), then the tournament as today. A retried DELETE redoes the cleanup. **As built:** what DynamoDB has no throughput for is tried again for about 1.5 seconds, then the DELETE fails and can be sent again. | At most 8 + 511 items. |
| D21 | **Logic is mutation-tested to 100%**: in tournament-service `tournament-schedule.ts` (scheduler and board-screen state), `board-access.ts` (code and token parsing, hash and expiry checks), `board-match.ts` (start, save and complete rules, result from legs), `tournament-champion.ts` (the winner's run and totals), and the additions to `tournament.ts` and `tournament-bracket.ts`; in the UI `tournament-time.ts` (date and time, and the status label), `match-sync.ts`, `board-screen.ts` (which screen for which response), and the bracket status labels. | Same Stryker setup as now. |
| D22 | **Logs** follow the existing summary-line pattern, with new events `board_paired`, `board_unpaired`, `board_match_started`, `board_match_completed`, `board_match_abandoned`, `tournament_boards_changed`, `tournament_drawn`, `tournament_edited`. **Never log a code or a token**, nor the `Authorization` header. | Covered by the log-events checks. |
| D23 | **Rollout:** `DartsyData` by hand (the new table) → `DartsyTournamentService` (routes, IAM, env `DYNAMODB_TOURNAMENT_SCORING_TABLE`) → `DartsyMatchEngine` (per-route throttle) → UI. CI deploys all but the first, in this order, on merge. | As in the tournaments spec. Scheduling ships first, with its own steps (D31). |
| D24 | **An AWS Budget** on the account: **$10 a month**, alerting at 50% and 100% of actual spend and 100% of forecast, notifying the existing `dartsy-alarms` SNS topic (so the email stays out of the public repo). In `DartsyMonitoring`; the topic's policy allows `budgets.amazonaws.com` to publish. Giving the topic a policy replaces SNS's default one, which is what let the alarms publish, so it allows `cloudwatch.amazonaws.com` too. | Catches a cost surprise from any cause within a day or so, not just this feature. Budgets are free. An older "Dartsy Budget" of $5, made by hand, is also on the account. |
| D25 | **A request-rate alarm on the bracket route**, `dartsy-bracket-requests-high`. A CloudWatch **metric filter** on tournament-service's log group counts the per-request summary line for that route (`{ $.event = "request" && $.route = "GET /tournaments/{tournamentId}" }`) as the custom metric `Dartsy/BracketRequests`. The alarm fires when its **Sum over 1 hour exceeds 10,800** (3/s sustained for an hour) and notifies `dartsy-alarms`, with an OK notification when it drops back. | **Stays within the 10 free alarms**: 9 are used today, D37 removes one, and this makes 9 again, with one free slot left. It uses **1 of the 10 free custom metrics** (none used so far). A metric filter is used rather than API Gateway's detailed per-route metrics, which would add about 6 billed metrics. A pub night (15 viewers ≈ 0.5/s) stays well below. A big open with more than about 90 viewers can trip it legitimately: the runbook's first step tells the two apart. In the worst case an hour of abuse at the 5/s ceiling is about 18,000 requests, about 3 cents. Alarms past the 10th cost about $0.10 a month each. |
| D26 | **A runbook for abuse of the bracket route**, kept in this spec and linked from the alarm's description. | See [Abuse of the bracket route](#abuse-of-the-bracket-route-runbook). |
| D27 | **Date and time.** Step 1 of the wizard gains two required inputs, **Date** and **Time** (native `date` and `time` inputs, both empty to start with, so they're always a choice). `POST /tournaments` gains a required **`startsAt`**, an ISO-8601 UTC instant, which the browser works out from its own time zone. The server accepts from **24 hours ago to 1 year ahead** (367 days, so that any time on this date next year fits, in any time zone and over a leap year), and the UI offers today to this date next year. | 24 hours' grace allows for a tournament entered as it starts, or just after. Dates are shown in the viewer's time zone, like every other date in the app. `startsAt` replaces `createdAt` wherever a tournament's date is shown. |
| D28 | **The draw is its own step.** `POST /tournaments` stores an `upcoming` tournament with `players`; step 2's button becomes **Create Tournament**. **`POST /tournaments/{tournamentId}/draw { expectedVersion }`** (JWT, creator only: 403 for anyone else) makes the draw and returns the tournament. 400 if it's already drawn at the version named. The UI confirms first: "Make the draw? Players can't be added or removed afterwards." | Creating still needs 4–512 players. Resending a create still returns the tournament it made. Entering results and renaming by line are a 400 before the draw. |
| D29 | **The summary screen** is `/tournament?id=…` before the draw, so a shared link keeps working and turns into the bracket. It shows the name, venue, date and time, "Run by …", the format (best of, per round if it varies, and for a scored tournament the starting score and number of boards), and the players, **in alphabetical order** with a count, under "The draw hasn't been made yet". `GET /tournaments/{id}` gains `startsAt` and `players` (empty once drawn), and `rounds` is empty before the draw. | Alphabetical makes a name easy to find, and doesn't look like a draw order. The page picks up the draw at its next poll (60 s), or at once when it's focused. |
| D30 | **Editing before the draw** (P5): **`PUT /tournaments/{tournamentId} { startsAt, players, expectedVersion }`**, creator only, 400 once drawn. The UI's **Edit** reuses the wizard's date, time and player inputs. | Players drop out and dates move between creating a tournament and playing it. Without this the only fix is to delete it and type everyone in again. Name, venue and format aren't editable. A start that has passed can be kept when only the players change. The edit names the version it was **opened** from, not the latest one polled, as it replaces every player: one made on another device in the meantime is a 409, never overwritten. |
| D31 | **Scheduling's rollout: wipe and recreate.** No migration, and no support for old items, the old UI or old API responses. In one sitting, with `--region eu-west-2`: **1)** by hand, turn off deletion protection on `dartsy-tournaments` and delete the table; delete every item in `dartsy-venues` (the table itself doesn't change). **2)** By hand, deploy `DartsyData` **twice**: first without any tournaments table, so that the stack stops tracking the deleted one, then as it is, where the table has a **new construct ID** and the same name. **3)** Merge: CI deploys `DartsyTournamentService`, then the UI. | The new construct ID makes CloudFormation create a table, rather than try to update the one that was deleted. The old one has `RETAIN`, so CloudFormation just stops tracking it. **Corrected after the rollout on 2026-12-18:** this planned one deployment, which failed ("already exists in stack"). CloudFormation creates new resources before it drops old ones, and won't have two with one name in a stack, even when the first is already deleted. It rolled back with nothing lost, and two deployments worked. Venues are wiped as well because each one counts its tournaments. Tournaments don't work in production between steps 1 and 3, and an alarm may fire; nothing else in the app is affected. **Only these two tables are touched**: users, matches and game history are real data. |
| D32 | **The list's tabs** (P6): **Live**, **Upcoming**, **Results**. `GET /tournaments?tab=live\|upcoming\|results&cursor=…`, each 30 at a time from `byStatus`, still grouped by venue, with the date and time on each row. **Live:** drawn, start time reached, not finished; latest start first. **Upcoming:** not yet drawn, **or drawn but the start is still in the future**; soonest first. **Results:** finished; latest start first, with the winner. The screen opens on Live, or on Upcoming if nothing is live. Only the open tab is loaded, and the tabs show no counts. **A venue's page** stays one list, latest start first, with each row labelled Live, Upcoming or its winner by the same rule. | Upcoming merges two queries (`upcoming`, and `inProgress` starting after now), so a tournament drawn days early isn't called Live. Both are sorted by the same key (`startOrder`), so one cursor (`startsAt`, `tournamentId`) pages the merged list. The open tab is in the address (`/tournaments?tab=results`), so Back from a tournament returns to it. **An undrawn tournament leaves the Upcoming tab 24 hours after its start time**, or abandoned ones would sit at the top for good. It's still on its venue's page and at its link. Counts would need a further read for every tab. |
| D33 | **The winner's stats.** **`GET /tournaments/{tournamentId}/champion`** (JWT, anyone signed in; 404 until the tournament is complete) → `{ name, legsWon, legsLost, run: [{ matchIndex, round, opponent, legs: { won, lost } \| null, hasStats, totals? }], stats }`. `stats` is null if no match has any; otherwise `{ matchesCounted, … }` with the totals (named as in a match, for the UI to divide) for the three-dart average, first nine average, checkout %, highest checkout, best leg, and 180s, 140s and 100s. Byes aren't in the run. A walkover is, with `legs` null ("W/O"), and adds no legs. A match with stats has `totals: { score, darts }`, the winner's own, for its average. | Available on every finished tournament; a draw-only one has the run and legs, and "Scoring stats are only recorded for matches scored in Dartsy". |
| D34 | **The winner has a page of their own**, `/tournament?id=…&view=winner`, for whoever can view the tournament. The winner's name in the champion banner is a button, marked as one ("View stats"), which opens it. It has who won what, then their scoring, high scores and checkout %, then each match, the final first, with its average if a board scored it. A match that has stats opens them (D6). **Share** sends its link. | A sheet over the tournament at first; changed after a trial, as a winner deserves a page, with the stats before the results. If the final's result is cleared, or there's no winner yet, the link shows the tournament. |
| D35 | **`tournament-service`**: a new directory, Lambda (the same runtime, memory and timeout as match-engine), log group (30 days) and stack, `DartsyTournamentService`. It takes over every `/tournaments` and `/venues` route, and later the `/board` routes, with **no change in behaviour** when it's split out. match-engine loses that code, those routes, its tournament permissions and its tournament environment variables. `shared/` holds the common code. The dashboards cover the new function, and `dartsy-api-5xx` is its alarm (D37), and CI gets the same check, integration, mutation, coverage and deploy jobs as match-engine, with a change in `shared/` running both services' jobs. | Locally, docker-compose runs a second function container, and the local gateway sends each route to the right one. |
| D36 | **The split's rollout.** **1)** By hand, delete the 8 tournament and venue routes from the HTTP API. **2)** Merge: CI deploys `DartsyTournamentService`, which creates them again pointing at the new Lambda, then `DartsyMatchEngine` without them. | An API can't have the same route twice, and the routes have a `RETAIN` policy. So taking them out of match-engine's stack leaves them on the API, and creating them in the new stack would then **fail**. Tournaments don't work between the two steps; Play mode isn't affected. |
| D37 | **Remove the `dartsy-match-engine-errors` alarm, and don't add one for tournament-service.** Both Lambdas are only called through the API, so a crash or timeout in either is a 5xx, and `dartsy-api-5xx` fires. Its description changes to name both. The Health dashboard still shows each Lambda's errors, and "Recent errors" covers both log groups. | Keeps the alarms free (the user's requirement). `dartsy-api-5xx` also catches errors a handler turns into a 500, which the Lambda alarm misses. The email no longer says which Lambda failed; the dashboard does. The two completion Lambdas keep their errors alarms: they run from queues, so the API alarm can't see them. |

## IAM (tournament-service)

Its role has match-engine's current statements for `dartsy-tournaments` and `dartsy-venues`, its own log group, and `GetItem` on `dartsy-users` limited to the `idpSubject` and `name` attributes (the same attribute condition match-engine's profile edits use). It has **no access** to matches, match history, Round the Board or the queues. Board scoring then adds `GetItem`, `PutItem`, `UpdateItem`, `DeleteItem`, `Query`, `BatchWriteItem` on `dartsy-tournament-scoring`, and `Query` on the two new tournament indexes. The existing transaction permissions cover the new items, which are authorised through the Put, Update and Delete actions inside each transaction.

## Cost and capacity

An 8-board evening of 64 players (63 matches, best of 5, about 3 hours):

- **Tournament item** about 4 KB: starts and finishes are 2 transactional writes each ≈ 16 WRU per match → about 1,000 WRU in total.
- **Leg-end saves**: about 4 legs a match × (5 KB match + board item, transactional) ≈ 12 WRU → about 750 WRU in total.
- **Polling**: 30 viewers every 30 s + 8 boards every 10 s ≈ 1.8 req/s, each ≈ 1.5 RRU → about 30,000 RRU and 20,000 API requests over the evening.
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
| **Pub night:** 32 players, 4 boards, 2½ hours, 15 people watching the bracket | ~6,500 (4,500 viewer polls, 1,800 board polls, ~200 starts and saves) | **about 1p** |
| **Big open:** 128 players, 8 boards, 6 hours, 100 watching | ~89,000 | **about 14p** |
| **A busy month:** 4 pub nights a week and one big open | ~200,000 | **about 32p** (less while the Lambda free tier covers that part) |
| **Abuse at the new ceiling:** someone scripts `GET /tournaments/{id}` at 5/s, every second of a month | ~13 million | **about $20–25** (API Gateway ~$13, Lambda ~$5, DynamoDB reads ~$2–6) |
| **The extra exposure this feature adds:** the bracket route going from 2/s to 5/s | +7.8 million at most | **about $13 a month more** in the worst case |

For comparison, **the existing API already allows about 2/s on each of its 19 routes**, so abuse that saturated all of them for a month would cost far more than this change adds. The real defences are the same as today: the throttles, the table caps (requests past them are refused, not billed for DynamoDB), the 5xx alarms, and now the bracket route's request-rate alarm (D25, within the hour) and the budget alert (D24, within a day or so), with a runbook for shutting an abuser out (D26). See [Abuse of the bracket route](#abuse-of-the-bracket-route-runbook).
- **Writes per second:** with 8 boards, two finishes in the same second is ~32 WRU, within the tournaments table's 100 cap. The scoring table's 10 WRU/s cap was **too low** for this, so PR 5 raised it to 100.

## Abuse of the bracket route (runbook)

For when `dartsy-bracket-requests-high` fires (D25), or the budget alert (D24) points at API Gateway. Every request to the route needs a Cognito token from a Google sign-in. So an abuser is a signed-in user, and each request's summary line records their `subject`.

The alarm also counts `GET /public/tournaments/{tournamentId}` (`specs/group-tournaments.md`, D31), which **needs no sign-in, so its requests have no `subject`**. First see which route it is: run the query below with `stats count(*) as requests by route` and without the filter on `route`. If it's the public one, there is no user to disable. Its throttle already caps it at 5 requests a second. To stop it, lower that route's throttle in `ROUTE_THROTTLES` (`infra/lib/match-engine-stack.ts`) and deploy. Making a tournament private only turns its answers into 404s, which still count as requests.

1. **Is it one user or many?** In CloudWatch Logs Insights, on tournament-service's log group, for the alarm's hour:

   ```
   fields subject
   | filter event = "request" and route = "GET /tournaments/{tournamentId}"
   | stats count(*) as requests by subject
   | sort requests desc
   | limit 10
   ```

   Normal viewing is about 120 requests an hour per viewer (one every 30 s), plus a few on focus. **Many subjects at around that rate** is a busy event: nothing to do. If it keeps happening, consider raising the alarm threshold or the route throttle. **One subject in the thousands** is abuse: carry on.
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
| Infra | the same files, and `tournament-service/test/dynamodb-local.ts` | The tournaments table recreated with the two new indexes (D31). |
| Infra | `infra/lib/tournament-service-stack.ts` (new), `names.ts`, `infra/bin/dartsy.ts` | The new Lambda, its role, integration, authorizer and routes (D35), then board and pairing routes **without** the authorizer, IAM and env. |
| Infra | `infra/lib/match-engine-stack.ts` | Tournament routes, permissions and env removed (D35); per-route throttle (D14). |
| Shared | `shared/` (new) | Match state and rules, and the HTTP, caller, logging and route helpers, moved from match-engine with their tests (D35). |
| tournament-service | `tournament*.ts`, `venue.ts`, a handler, config and routes, and their tests | Moved from match-engine (D35). |
| Local, CI | `docker-compose.yaml`, `docker-compose.e2e.yaml`, `match-engine/local/`, the Dockerfiles, `.github/workflows/ci.yml` | The second function, the gateway's routing, `shared/` in each build, the new jobs (D35). |
| Infra | `infra/lib/monitoring-stack.ts` | New events on the Usage dashboard; the budget (D24); the metric filter, custom metric and alarm for the bracket route (D25). |
| Infra | `infra/lib/monitoring-stack.ts` | tournament-service on the dashboards; the match-engine errors alarm removed (D37). Ships with the split. |
| tournament-service, shared | `src/routes.ts`, `src/handler.ts`, `shared/src/api-handler.ts` | The devices' routes, in a list of their own without the authorizer; new routes. |
| tournament-service | `src/board-access.ts` (new) | Pairing code and token: make, hash, parse, check (D4). Pure. |
| tournament-service | `src/tournament-schedule.ts` (new) | Scheduler and board-screen state (D7, D9). Pure. |
| tournament-service | `src/board-match.ts` (new) | Start / save / complete rules, result from legs (D7, D10–D12). Pure. |
| tournament-service | `src/board-service.ts`, `src/board-repository.ts` (new) | The board routes, pairing, transactions and retries. |
| tournament-service | `src/tournament.ts`, `src/tournament-bracket.ts`, `src/tournament-repository.ts` | Scoring at create, the schedule in `save()`, manual-result rules, schedule route, board count, view fields, delete cleanup. |
| tournament-service | `src/tournament-match-detail.ts` (new) | MatchState → history detail (D6), copied from match-completion. |
| tournament-service | `src/tournament.ts`, `tournament-bracket.ts`, `tournament-repository.ts`, `routes.ts`, `handler.ts` | `startsAt`, the `upcoming` status, the draw and edit routes, the list tabs (D27–D32). |
| tournament-service | `src/tournament-champion.ts` (new) | The winner's run and totals (D33). Pure. |
| UI | `src/hooks/use-game.ts`, `src/hooks/use-scorer.ts`, `src/lib/match-sync.ts`, `src/lib/play-match-server.ts` (new) | The `MatchSync` split (D19). |
| UI | `src/app/board/page.tsx`, `src/components/board-*.tsx`, `src/lib/board-*.ts` (new) | Board mode (D18), token storage, wake lock. |
| UI | `src/components/tournament-wizard.tsx` | Draw only / Draw and scoring, boards and starting score (D1). |
| UI | `src/components/tournament-wizard.tsx`, `tournament-list.tsx`, `src/lib/tournament-time.ts` (new) | Date and time, Create Tournament instead of Make Draw, the tabs, dates and labels in the lists (D27, D28, D32). |
| UI | `src/components/tournament-view.tsx`, `tournament-summary.tsx`, `tournament-manage-panel.tsx`, `tournament-winner.tsx` (new) | The summary before the draw, the management panel, the winner's stats (D17, D28–D30, D33, D34). |
| UI | `src/components/tournament-bracket.tsx`, `tournament-view.tsx`, `tournament-match-sheet.tsx`, `tournament-boards-panel.tsx`, `pairing-qr-sheet.tsx` (new) | D15–D17, the stats view (reusing `match-history-detail.tsx`). |
| UI | `src/hooks/use-tournament.ts`, `src/lib/tournament.ts`, `tournament-requests.ts` | 30 s polling, new fields and requests. |

## Tests

- **Scheduler:** first fill (4 boards, 16 players; 8 boards, 5 players with byes); finish → next; nothing ready → waiting; all complete; holds; release; move and swap; board count up and down with waiting and live matches; never two matches on one board; the final goes to the lowest free board.
- **Pairing and tokens:** expired, reused and wrong codes; a code for another board; re-pair revokes; unpair revokes; a token for another tournament; malformed headers; a deleted tournament; a token never accepted on a user route, nor a JWT on a board route.
- **Board matches:** start is idempotent; a save for an old attempt gets 409; no going backwards; the final save is idempotent; the result matches the legs; concurrent finishes on two boards both land (retry); an abandon during a save.
- **Manual changes:** a manual result removes the match from the schedule; correcting deletes the stats and marks it; no change while the next match is live; no manual result on a live match.
- **The split:** every existing tournament and venue test passes unchanged against tournament-service; the two services' routes don't overlap and together are the API's; its role has no statement for matches, history or queues; the e2e tests pass unchanged.
- **Scheduling and the draw:** `startsAt` missing, malformed, too old and too far ahead; nothing drawn at creation; the draw by someone else (403), twice (409, the first draw kept), and by two devices at once; every player in the draw once; results refused before the draw; boards show `notDrawn`, not `allComplete`, and get the first matches from the save that makes the draw; labels before, at and after the start; a local time either side of a clock change.
- **List tabs:** each status in its tab; drawn early is in Upcoming, then Live from its start; undrawn 24 hours after its start is in no tab but is on the venue's page; order in each tab; paging across Upcoming's two queries with none missed or repeated, including equal start times; a tournament changes tab when drawn and when finished, and back if the final is cleared; nothing live opens Upcoming; an unknown tab is a 400.
- **Summary and panel:** everything in R18 is shown; a viewer's response and page have no Make the Draw; the page changes to the bracket when a poll finds the draw.
- **The winner's stats:** every match scored; some by hand, corrected or walked over (the count is right); none (draw only); a first-round bye; the winner on different sides in different rounds; renamed after playing; averages from totals; 404 before the tournament is complete.
- **e2e (stack):** create a scored tournament for later → a second user sees the summary and no Make the Draw → the organiser makes the draw → pair two "devices" (two browser contexts, the QR link opened directly) → play both first-round matches → the bracket shows live legs, then the results → the next matches arrive → a stats sheet opens for a played match → finish the tournament and open the winner's stats → Play mode is unaffected.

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
- Splitting anything else out of match-engine. Users, matches, history and Round the Board are small and closely tied.
- Making the draw automatically at the start time, and reminders or notifications that a tournament is about to start.
- Changing the date and time once the draw is made, and players entering themselves.
- Whole-tournament stats for anyone but the winner.

## Open questions

None. Confirmed on 2026-12-18:

- **P5, editing before the draw: yes.** Until the draw is made, the organiser can change the date and time and add, remove or correct players (D30).
- **P6, the order of the lists: tabs** for Live, Upcoming and Results, instead of one list (D32).

The earlier proposals were confirmed on 2026-12-17:

- **P1, holding a waiting match: yes.** The organiser can put a waiting match on hold, so the board moves on to the next ready match (D5).
- **P2, which free board gets a match: the lowest-numbered free board** (see [Scheduling](#scheduling-a-pure-function-run-on-every-save)).
- **P3, the API throttle: raised**, but after costing only the bracket route, to 5/s (D14), with a $10 monthly budget alert (D24).
- **P4, manual results on a live match:** the tournament director must **abandon** it first. Abandon is theirs alone (D5, D10).

## Complexity: 93 / 100

Larger than the tournaments feature (79). The new parts with real risk are:
- a second way to authenticate in the API, with its own security tests;
- merged concurrent writes and transactions across two tables;
- a scheduler that must stay consistent through every kind of organiser change;
- the `use-game.ts` refactor, which touches the core of Play mode;
- a new step in how every tournament is made (the draw), which everything else builds on.

There are about **95–115 files** to touch, roughly half new, and some of those only moved.

### Suggested PRs, in rollout order

The split comes first, so that everything after it is built in its final place. Scheduling is next: it's useful without scoring, and it changes how a tournament is created.

1. **infra + services + CI: `tournament-service` and `shared/`** (D35–D37). Code moves only, with no change in behaviour.
2. **infra + tournament-service + ui: scheduled tournaments.** The recreated table; `startsAt`, `upcoming`, the draw and edit routes, the list tabs; date and time in the wizard, the summary screen, and the management panel with Make the Draw and Edit. One PR, because the UI's contract tests and main's full-stack check run the UI against the service, and fail if only one of them has changed. Rollout as in D31.
3. **infra: the `dartsy-tournament-scoring` table** (deploy `DartsyData` by hand). Small.
4. **tournament-service: scored tournaments and the schedule.** Scoring at create, the scheduler in `save()`, the schedule and board-count routes, view fields, manual-result rules, delete cleanup. No devices yet. The organiser can test the schedule with the API alone.
5. **tournament-service + infra: pairing and board routes.** Board auth, pairing, start/save/complete, the match stats and winner's stats routes, per-route throttle (D14), the budget alert (D24) and the bracket-route alarm (D25) in DartsyMonitoring. The scoring table's two throttle metrics join the Health dashboard here: it already has the free tier's 50 metrics (checked by a test), so something else comes off it, or the table throttles are added up in fewer lines. (As built: the queue functions' errors came off "At a glance", as they're graphed below it and have alarms.) **First, raise the scoring table's cap** from 10 to 100 units a second, like the tournaments table's (`DartsyData`, by hand). One leg-end save is already about 12 write units, and a long match's is several times that. Deleting a 64-player tournament's scores is about 300 write units: 30 seconds at 10 a second, but 3 at 100, and a request has 10. Like the other caps it costs nothing unless it's used. Agreed on 2026-12-18 on condition that the budget alert (D24) ships with it.
6. **ui: `MatchSync` refactor.** No behaviour change; Play mode's tests and e2e must pass unchanged.
7. **ui: organiser side.** Wizard option, bracket statuses, match sheet with stats, the winner's stats sheet, boards in the management panel with QR pairing, 30 s polling. (As built: a match's stats take the bracket's place on the page, with the match history's own screen, and Back returns to the bracket where it was. The sheet keeps up with the boards while it's open, so a match that starts while its result is being typed goes back to what can be done with it. The QR code is an SVG drawn by `uqr`, replaced after 100 of its 120 seconds, and the sheet says when a device has paired. A scanned code opens `/board`, which is PR 8.)
8. **ui: board mode.** `/board` and its screens, plus the stack e2e for the whole flow. (As built: the last result must be saved before the board asks for its next match, so a board with no connection says so and waits. A leg that couldn't be saved is sent again every 10 seconds. A save the server finds impossible (400) isn't sent again, as it never would be accepted. A code that's been used, or has expired, leaves a device on the board it had. A device paired again to the same board carries on with its match, mid-leg. Polling stops while the page is hidden. Sign-in is now set up in the app's own layout, so `/board` never loads it. The winner's dialog says the result goes into the bracket, not that they're champion.)

PR 6 doesn't depend on any of the others and can be worked on in parallel.
