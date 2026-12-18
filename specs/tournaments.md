# Spec: Tournaments (knockout draw, results, venues and sharing)

**Status:** Built 2026-12-16 on `feat/tournaments` (infra, match-engine and UI); see "Found while building" below for where it differs from the decisions. Proposed the same day and revised with the user: **every tournament is listed for all signed-in players**, there's a **venue** for each tournament (chosen from saved venues or added), and the open questions are answered: renaming a player after the draw — **yes** (D28); walkovers — **yes** (D29); the home-screen entry is **Tournament Play → View / Create** (D21); redrawing — **no**, delete and recreate; a "Shared with me" list — **no**; an "unlisted" option — **no**. There are no open questions.

**To be changed by** [tournament-board-scoring.md](tournament-board-scoring.md) (proposed, not built): a tournament will be created with a date and time and no draw, and the creator will make the draw later (its D27–D32 change D4, D5, D8, D9, D21 and D26 here). Tournaments and venues will also move from match-engine to their own Lambda, `tournament-service` (its D35).

## Goal

A signed-in player can run a knockout tournament at a venue: enter the format and the players, have Dartsy make a fair random draw, and enter results as matches finish. **Every signed-in player can find any tournament**, live or finished, newest first and grouped by venue, and watch the winners move through the draw.

- **Home screen:** a third button, **"Tournament Play"**, next to "Play N01" and "Round The Board". It offers **"View Tournaments"** or **"Create Tournament"**.
- **View Tournaments:** all tournaments by every player, **newest first, grouped by venue**, with live ones marked **Live**. A **search** box finds venues by name, in the browser (revised: tournament names aren't searched, D27). Tapping a venue's heading shows all of that venue's tournaments.
- **Create, step 1, details and format:** the tournament's name, its **venue**, and a **"Keep format throughout tournament"** switch (on by default).
  - **Venue:** as the creator types, saved venues that match are offered. If none matches, they can **Add "…"** as a new venue.
  - **Switch on:** one **Best of** value for every match.
  - **Switch off:** four Best of values: **Earlier rounds**, **Quarter-finals**, **Semi-finals** and **Final**.
- **Create, step 2, players:** free-text names, at least **4** and at most **512**. On a phone or tablet the device's own keyboard opens (native-keyboard-name-entry spec).
- **The draw:** the server makes it. Byes are spread evenly across the halves, quarters and so on of the bracket, and the players are placed in the remaining slots at random. The full bracket is shown straight away, with a **Share** button.
- **Results:** the creator taps a match and enters the legs each player won, or a **walkover**. The winner moves into the next round, and everyone viewing sees the update. The creator can also **correct a misspelt name**.
- **Sharing:** the link (`/tournament?id=<uuid>`) opens the tournament for any signed-in player. Only the creator can change it. A signed-out visitor is sent to sign in, then back to the tournament.

## Current state

- `ui/src/app/page.tsx` is the whole app: one route (`/`), with screens switched by state. There are no shareable URLs yet. Cognito's `redirectSignIn` is the app root, so a deep link is lost when someone signs in.
- The UI is deployed by Amplify Hosting Gen 3 with the Next.js adapter, so a second route (`src/app/tournament/page.tsx`) needs no hosting change.
- `match-engine` is the only API: one Lambda behind an HTTP API with a JWT authorizer on every route (`routes.ts` → handler table → infra). It already writes one table directly (`dartsy-matches`). Writes go through SQS only where a read-modify-write of lifetime stats has to be serialised (match completion), or to keep a separate writer (Round the Board).
- **No data is shared between users yet:** every read is keyed by the caller's `sub`. Tournaments are the first data every signed-in player can read.
- `DartsyData` is deployed by hand. `DartsyMatchEngine`, `DartsyMatchCompletion` and the UI deploy from CI on merge to `main`.
- `NAME_INPUT_PROPS` / `NAME_MAX_LENGTH = 24` (`ui/src/lib/name-input.ts`) set how names are typed in. The setup wizard's Best of slider goes over odd values from 1 to 31.

## Architecture advice

### Tables: two, and three indexes

| Table | Keys | Holds |
|---|---|---|
| **`dartsy-tournaments`** | PK `tournamentId` | One item per tournament: the draw, results, format and venue (D7). About 25 KB at 512 players. |
| **`dartsy-venues`** | PK `scope` (always `"VENUE"`), SK `venueKey` (the normalised name, D24) | One small item per venue: `displayName`, `tournamentCount`, `lastTournamentAt`. |

On `dartsy-tournaments`, each index has projection `INCLUDE [name, venueKey, venueName, playerCount, status, champion, creatorName]`, about 200 bytes a tournament:

| GSI | PK | SK | For |
|---|---|---|---|
| **`byCreatedAt`** | `feed` (always `"ALL"`) | `createdAt` | The public list, newest first (D26). |
| **`byVenue`** | `venueKey` | `createdAt` | One venue's tournaments, newest first (D26). |

The creator-only list from the first version of this spec (`byCreator`) is dropped, since the public list replaces it.

**Why one item per tournament, not one per match:**

- One `GetItem` loads the whole bracket, with no `Query` and no paging.
- Each change is one conditional update guarded by `version`.
- An edit that changes which winner goes through needs no transaction.

### How each access pattern is served

| Need | DynamoDB call | Read/write cost |
|---|---|---|
| Open one tournament | `GetItem` (eventually consistent) | ≤ 3.5 RRU |
| View Tournaments, a page of 30 | `Query byCreatedAt`, `feed = "ALL"`, newest first, `Limit 30` | 30 × 200 B = 6 KB → 1 RRU |
| One venue's tournaments, a page of 30 | `Query byVenue`, `venueKey = :v`, newest first | 1 RRU |
| Every venue (autocomplete and venue search) | `Query dartsy-venues`, `scope = "VENUE"` | 1,000 venues ≈ 80 KB → ≈ 10 RRU, once a session |
| Create a tournament, at a new or existing venue | `TransactWriteItems`: a conditional `Put` of the tournament, and an upsert `Update` of the venue (D25) | 2 × (25 + 1) WRU ≈ 52 WRU |
| Record a result, a walkover or a rename | `UpdateItem` with a `version` condition | ≤ 25 WRU. **The indexes aren't written**: results, lines and version aren't projected. Only a change to `status` (the final) writes them. |
| Delete | `TransactWriteItems`: delete the tournament, and decrement the venue's count | ≈ 52 WRU |

Why this is efficient:

- **There's no `Scan` anywhere.** Every list is a `Query` on a key, already in the order it's shown in.
- **The indexes hold summaries, not brackets.** Lists read about 200 bytes a tournament, never the 25 KB item.
- **Updating results doesn't write the indexes** (DynamoDB only writes a GSI when one of its key or projected attributes changes), so a busy tournament night costs the same as before.
- **Venues are few and small**, so the UI loads them all once and filters as the player types. This gives "contains" matching ("crown" finds "The Rose & Crown"), which DynamoDB's `begins_with` can't. If venues ever pass about 5,000, switch to a `begins_with` query on `venueKey`.

**Single-partition keys (`feed = "ALL"`, `scope = "VENUE"`).** A partition handles 1,000 writes/s and 3,000 reads/s. These keys see a write only when a tournament is created, deleted or finished, and the reads here are tens a minute. That's headroom of several orders of magnitude, and `MAX_REQUEST_UNITS_PER_SECOND` already caps the table. If it were ever needed, the feed can be sharded by month (`feed = "2026-12"`) without changing the item.

**Search.** Revised in review: only venues are searched, in the browser, from the venue list the screen loads once (D27). Searching tournament names would mean a filtered scan of the feed index for every search, which DynamoDB charges for in full whatever the filter keeps; that read cost isn't worth it while players find tournaments by venue and date.

### A separate "tournament generator" Lambda: no, put it in match-engine

The draw is a **pure function of about 60 lines** that runs in well under a millisecond, even for 512 players. A Lambda of its own would add a function, a role, a log group, a build bundle, infra tests and a second cold start, plus its own route or an invocation from match-engine. That's cost with no benefit:

- **No async work.** The creator waits for the draw. There's no shared counter to serialise (the venue count is one atomic `ADD` in the create transaction), and only the creator writes to a tournament, so SQS adds nothing.
- **Same auth, same API.** Routes, the JWT authorizer, `callerOf`, `HttpError`, zod parsing and the local gateway all come for free.
- **Testability is the same.** `tournament-draw.ts` is a pure module, unit- and mutation-tested like `match-rules.ts`.

The draw is made **on the server**, with `crypto.randomInt`, so a creator can't submit a hand-picked "random" draw.

**When to split it out:** when tournaments get behaviour of their own, such as playing tournament matches in Dartsy's scorer or push updates. A `tournament-service` Lambda behind the same HTTP API would then make sense. The new modules import nothing from the match code, so that move stays easy.

### Updates for viewers: polling, not push

The tournament page polls `GET` every minute (30 s in the first version) while it's visible, and when it regains focus (D16). WebSockets would mean a second API, a connections table and fan-out on every write, all for a few seconds' less delay. That's out of scope.

## Decisions

| # | Decision | Notes |
|---|---|---|
| D1 | **Format.** `format` is either `{ kind: "fixed", bestOf }` or `{ kind: "byRound", earlierRounds, quarterFinal, semiFinal, final }`. Each value is an **odd integer from 1 to 31**, as the match wizard allows. | Odd so every match has a winner. Rounds are counted from the end: the Final, then the Semi-finals, then the Quarter-finals; every round before those uses `earlierRounds`. Players are entered after the format, so step 1 says "Earlier rounds apply with 9 or more players". All four values are stored anyway. |
| D2 | **Tournament name:** required, trimmed, 1–40 characters. The default is "Tournament <date>". **Venue:** required (D24). | |
| D3 | **Player names:** trimmed, 1–24 characters (`NAME_MAX_LENGTH`), printable characters only, **unique ignoring case**, and not "Bye" (any case). **4 to 512** players. These rules are checked in the UI and again in match-engine's zod schema. | Duplicates would make the draw ambiguous. "Bye" is reserved for the empty slot. |
| D4 | **Name entry:** one text input with `NAME_INPUT_PROPS`. **Enter (or an Add button) adds the name and keeps the focus**, so the phone keyboard stays up. The names are listed below, newest first, each with a remove (×) button, and the count is shown ("12 players, 4–512"). **Pasting several lines** into the input adds each line as a name. Invalid names are refused inline, with the reason. "Make Draw" is disabled until there are at least 4 names. | The keyboard must stay up between names: 64 names typed one at a time is the realistic case. |
| D5 | **The draw (`tournament-draw.ts`, match-engine, pure).** Given `N` names: `P` = the smallest power of two ≥ N, and there are `B = P − N` byes. **1)** Build the standard seeding template for `P` lines: start with `[1, 2]`, and at each doubling replace each `s` with `s, (2k + 1 − s)`, where `k` is the new length. For P = 8 this gives `1 8 4 5 2 7 3 6`. **2)** Every line whose template number is **greater than N is a BYE**. **3)** Fill the other N lines, top to bottom, with the names shuffled by Fisher–Yates using `crypto.randomInt`. | This is the pasted approach, made exact. In the template line `s` always meets line `P + 1 − s` in round 1, so the byes meet numbers 1…B. **There's never a bye against a bye** (N > P/2 → B < P/2). **Each half, quarter and eighth gets either ⌊b⌋ or ⌈b⌉ of the byes in its parent.** The positions of the byes depend only on N; only who lands where is random. The RNG is injected so tests are deterministic. |
| D6 | **Matches are numbered round by round, top to bottom.** Round 0 has matches `0 … P/2 − 1` (match `m` takes lines `2m` and `2m + 1`), and the final is match `P − 2`. The winner of match `m` in round `r` goes to match `⌊m/2⌋` of round `r + 1`: the top slot if `m` is even. | A fixed numbering means a result is addressed by `matchIndex` alone. Who plays in every later match is **derived** from the lines and the results, never stored. |
| D7 | **Table `dartsy-tournaments`.** Partition key `tournamentId` (string, UUID). The item is `{ tournamentId, feed: "ALL", creatorSubject, creatorName, name, venueKey, venueName, createdAt, format, lines: (string \| null)[P], results: (Result \| null)[P − 1], playerCount, status: "inProgress" \| "complete", version }`. Same capped on-demand billing as the other tables, PITR on, deletion protection, `RETAIN`. No TTL. | `creatorName` and `venueName` are copied in when the tournament is made. A list row then needs nothing else, and match-engine never reads another player's user item. Venue names never change (D24), so the copy can't go stale. |
| D8 | **GSIs `byCreatedAt` (PK `feed`, SK `createdAt`) and `byVenue` (PK `venueKey`, SK `createdAt`)**, both projecting `INCLUDE [name, venueKey, venueName, playerCount, status, champion, creatorName]` (byVenue without its own key, `venueKey`). | See Architecture advice. GSIs, unlike LSIs, can be added or changed later. |
| D9 | **Routes (match-engine).** **`POST /tournaments`** `{ tournamentId, name, venueName, format, players }` → `201` and the tournament (D11). **`GET /tournaments?cursor=…`** → the list (D26). **`GET /tournaments/{tournamentId}`** → the tournament. **`PUT /tournaments/{tournamentId}/matches/{matchIndex}`** `{ result, expectedVersion }` → `200` and the updated tournament (D12, D29). **`PUT /tournaments/{tournamentId}/players/{line}`** `{ name, expectedVersion }` → `200` (D28). **`DELETE /tournaments/{tournamentId}`** → `204`. **`GET /venues`** → every venue (D24). **`GET /venues/{venueKey}/tournaments?cursor=…`** → that venue's list. | Every route needs a signed-in caller, as today. The PUTs and the DELETE are **creator only** (403 for anyone else, 404 for an unknown ID). The client generates `tournamentId` (`crypto.randomUUID()`), so a retried create can't make two draws: it gets the stored tournament back. There's no route to create a venue on its own: a venue is created with its first tournament (D25). |
| D10 | **Visibility: every tournament is visible to every signed-in player.** Responses never contain `creatorSubject`. The tournament response has `isCreator: boolean`, worked out from the caller. The create screen says "Tournaments are visible to all Dartsy players". | As asked. Player names are free text, not accounts, so no account data is exposed. Anyone who signs up can see them, though, which the notice makes clear to the creator. |
| D11 | **The tournament response is the derived bracket**, built by `tournament-bracket.ts` in match-engine (pure): `{ tournamentId, name, venueName, venueKey, creatorName, isCreator, createdAt, format, playerCount, status, version, champion, rounds: [{ name, bestOf, matches: [{ index, top, bottom, result, winner, state }] }] }`. `state` is `bye`, `waiting`, `ready` or `played`. Round names are **Final, Semi-finals, Quarter-finals**, then **Last 16, Last 32, Last 64, …**. | The bracket logic is in one place. The UI only draws what it's given, and doesn't import match-engine code at build time (only its contract tests do that today). About 40 KB of JSON at 512 players. |
| D12 | **A scored result** `{ top, bottom }` is valid when the match is `ready` or `played` and one side has exactly `(bestOf + 1) / 2` legs while the other has fewer. It's written with `UpdateItem SET results[i] = :r, version = version + 1, status = :s`, with the condition `version = :expected`. A **stale version is a 409**: the UI reloads, and says "This draw was updated elsewhere". | `ReturnValues: ALL_NEW` gives the updated item, so there's no second read. |
| D13 | **Correcting a result.** A played match (scored or walkover) can be edited or **cleared** while **the match its winner went into has no result yet**. If the winner changes, the next match shows the other player, because it's derived. Otherwise the edit is a 400, and the UI says to correct the later match first. | No cascading deletes. Changing or clearing the final returns the tournament to `inProgress`. |
| D14 | **Byes.** A bye match has no result, never accepts one, and shows the player as through to the next round straight away. It's drawn with a dashed border and an italic "Bye", as in the screenshot. | |
| D15 | **Shareable route: `/tournament?id=<uuid>`** (`src/app/tournament/page.tsx`), a static route that reads the ID from the query string. | Static, like `/`, in Amplify and in the local Docker image. |
| D16 | **The tournament page refreshes by polling**: every 60 s (revised in review from 30 s, halving viewers' reads) while `document.visibilityState === "visible"`, and when the page is focused again. The creator's view updates from each `PUT` response. The lists don't poll: they load when opened, and have a refresh button. | |
| D17 | **Returning after sign-in.** Before `signInWithRedirect`, the tournament page saves its path in `sessionStorage` (`dartsy.returnTo`). After sign-in, `/` sends the user there if the value matches `^/tournament\?id=<uuid>$`, and clears it. | Cognito's callback stays the app root, so no Cognito or Amplify config changes. The strict pattern prevents an open redirect. |
| D18 | **Share** uses `navigator.share({ title, url })` where it exists, and otherwise copies the link to the clipboard with a toast ("Link copied"). | |
| D19 | **The bracket view.** There's one column per round, with the round's name and "Best of N" as a sticky heading, scrolling in both directions. Each match is a card with two rows (name, legs). The **winner's row is `bg-primary text-primary-foreground`**, with the score in a badge, and the loser's row is muted. This takes the screenshot's layout in the app's own colours. A card in a later round is **centred between its two feeders**: its top is `(i + ½)·2ʳ·slot − card/2`, from a pure `bracketLayout()`. On a phone each column is about 70 vw wide, so the next round shows at the edge. A **champion banner** appears once the final has a result. Above the bracket: the name, **venue**, date, "Run by …", and Live/Complete. | |
| D20 | **The result dialog** (creator only, from a `ready` or `played` card): both names, each with a legs stepper from 0 to `(bestOf + 1) / 2`, a **Walkover** choice for either player (D29), Save (disabled until valid), Clear result (when one is stored), and Cancel. Each name has an edit (pencil) button for renaming (D28). For anyone else, cards aren't buttons. | |
| D21 | **Screens and navigation.** Home → **Tournament Play** (a menu like `history-menu.tsx`: **View Tournaments**, **Create Tournament**, Back) → View Tournaments (D26) → a venue's list → `/tournament?id=…`. Create → step 1 (D2, D24, D1) → step 2 (D3, D4) → `/tournament?id=…`. Each screen has Back at the top and bottom, as the history screens do. The tournament page has Delete Tournament (creator only, confirmed). The header is shown on every tournament screen. | The wizard keeps its state when stepping back, so the names aren't lost. Delete also removes the tournament from the lists; the venue stays. |
| D22 | **Logic is mutation-tested to 100%**: `tournament-draw.ts`, `tournament-bracket.ts`, `tournament.ts` (schemas and service rules) and `venue.ts` (normalisation) in match-engine; `tournament-names.ts`, `venue-search.ts`, `group-by-venue.ts` and `bracket-layout.ts` in the UI. | |
| D23 | **Rollout: `DartsyData` by hand (both tables and GSIs) → `DartsyMatchEngine` (routes, IAM, env `DYNAMODB_TOURNAMENTS_TABLE`, `DYNAMODB_VENUES_TABLE`) → UI.** | It can be three PRs, in that order. |
| D24 | **Venues.** A venue name is trimmed, 1–40 characters, printable. Its **`venueKey`** is the name normalised: NFKC, lower case, `&` → `and`, punctuation removed, whitespace collapsed to `-` ("The Rose & Crown" → `the-rose-and-crown`). Two names with the same key are **the same venue**. The item stores the first spelling used as `displayName`. `GET /venues` returns every venue, `{ venueKey, displayName, tournamentCount, lastTournamentAt }`, sorted by name. Venues can't be renamed or deleted in the app. | The key in the sort key gives de-duplication for free: a conditional upsert can't create "the crown" alongside "The Crown". It's also a safe URL segment. Keeping venue names fixed means the copies in tournaments never go stale. |
| D25 | **Creating a tournament is one `TransactWriteItems`.** It makes a `Put` of the tournament (`attribute_not_exists(tournamentId)`), and an `Update` of the venue: `SET displayName = if_not_exists(displayName, :name), lastTournamentAt = :now ADD tournamentCount :one`. **The venue is created by that update if it's new.** If the tournament exists already, the transaction is cancelled and the stored tournament is returned (an idempotent retry, D9). Delete is a transaction too, with `ADD tournamentCount :minusOne`. | Both items change together or not at all, so the count can't drift, and no venue exists without a tournament (typing a venue and then abandoning the wizard leaves nothing behind). |
| D26 | **View Tournaments.** A page is 30 tournaments from `byCreatedAt`, newest first, with Load more. The UI **groups the loaded tournaments by venue**. A group's heading is the venue name and its total ("The Crown, 14 tournaments"). Groups are in order of their newest tournament, and rows within a group are newest first. Each row shows the name, date, player count, and **Live** (in progress) or the champion. Tapping a heading opens that venue's full list (`byVenue`, paged the same way). The cursor scheme is the same as game history's (base64url of the last key, 400 for one it didn't hand out). | This answers both "newest at the top" and "grouped by venue" with one query per page. A venue with a recent tournament rises to the top. Loading more can add rows to a group already shown, since grouping covers everything loaded. |
| D27 | **Venue search.** One box at the top of View Tournaments, "Search venues". As the player types, venues are matched in the browser from the venue list loaded once when the screen opens (a `contains` match on the normalised key, those starting with it first), and every match is shown as a row that opens the venue. While there's text in the box the tournament list is hidden, not reloaded. **Tournament names aren't searched**, and match-engine has no search route. | Revised in review: typing costs no reads at all. The first version also searched tournament names on the server (`GET /tournaments?q=`, a filtered query of the feed index), which read up to 10 pages of the index per search. |
| D28 | **Renaming a player** (creator only): `PUT /tournaments/{id}/players/{line}` with `{ name, expectedVersion }`. The name follows the D3 rules (unique among the others, not "Bye"), and `line` must be a player, not a bye. It's allowed at any point, even once the tournament is complete. It sets `lines[line]` with the `version` condition. | It fixes typos without touching the draw. Lines aren't projected, so the indexes aren't written. |
| D29 | **Walkovers.** A `Result` is `{ top, bottom }` (legs) or `{ walkover: "top" \| "bottom" }`, naming the player who goes through. It's allowed on a `ready` match, and edited or cleared under the same rule as a score (D13). The card shows "W/O" in the winner's score badge and "–" for the other player. A walkover in the final completes the tournament. | It covers no-shows and retirements. A retirement mid-match is recorded as a walkover; the score isn't kept. |

## IAM (match-engine)

- **`dartsy-tournaments`:** `dynamodb:GetItem`, `PutItem`, `UpdateItem` and `DeleteItem` on the table, and `dynamodb:Query` on its two indexes only.
- **`dartsy-venues`:** `dynamodb:Query` and `UpdateItem`.

`TransactWriteItems` needs no permission of its own; it's authorised by each action it contains (`PutItem`, `UpdateItem`, `DeleteItem`). The creator checks are in the code (D9), because IAM can't see `creatorSubject` on another user's item.

## Cost and capacity

Negligible, as worked out under "How each access pattern is served".

- **A 512-player tournament from draw to final:** about 13k WRU ≈ **$0.02**.
- **An evening's viewing:** 50 viewers polling every minute for 4 hours ≈ 42k RRU (eventually consistent reads of a 512-player tournament) ≈ **$0.015**, plus about $0.005 of Lambda time.
- **Lists:** about 1 RRU a page; the venue list about 10 RRU a session; searching venues costs nothing more.
- **Storage:** 10,000 tournaments ≈ 250 MB ≈ $0.07 a month, plus a few MB of indexes.
- The single-partition keys have orders of magnitude of headroom (see Architecture advice).

## Changes

| Area | File | Change |
|---|---|---|
| Infra | `infra/lib/names.ts` | `TOURNAMENTS_TABLE_NAME`, `TOURNAMENTS_BY_CREATED_AT_INDEX_NAME`, `TOURNAMENTS_BY_VENUE_INDEX_NAME`, `VENUES_TABLE_NAME`. |
| Infra | `infra/lib/data-stack.ts` | Both tables and both GSIs (D7, D8, D24). |
| Infra | `infra/lib/match-engine-stack.ts` | The IAM above, and the two table env vars. The routes come from `ROUTE_KEYS`. |
| Infra | `infra/test/*.test.ts` | Keys, GSI projections, PITR and deletion protection; match-engine's least-privilege statements and env. |
| Local | `dynamodb/init.sh`, `docker-compose*.yaml`, `.env.example` | Create both tables with their GSIs; the env vars. |
| match-engine | `src/routes.ts` | The eight routes (D9). |
| match-engine | `src/tournament-draw.ts` (new) | `seedTemplate(P)`, `makeDraw(names, rng)` (D5). Pure. |
| match-engine | `src/tournament-bracket.ts` (new) | Round names, Best of by round, `toBracket(item, callerSubject)`, `nextMatch`, result, walkover and rename rules (D6, D11–D14, D28, D29). Pure. |
| match-engine | `src/venue.ts` (new) | `venueKey(name)` and the venue schema (D24). Pure. |
| match-engine | `src/tournament.ts` (new) | zod schemas, and `TournamentService` (create, find, list, result, rename, delete, creator checks). |
| match-engine | `src/tournament-repository.ts`, `src/venue-repository.ts` (new) | The create and delete transactions, the versioned updates, the two index queries with cursors, and the venue list. |
| match-engine | `src/handler.ts`, `src/config.ts` | Route wiring and the table names. `creatorName` from `userService.findUser`. |
| match-engine | `test/*`, `events/*`, `stryker.config.json` | Unit, repository contracts (fake + DynamoDB Local), handler, and mutation config. |
| UI | `src/app/tournament/page.tsx` (new) | The shareable page (D15–D17). |
| UI | `src/app/page.tsx`, `src/lib/auth.ts` | The Tournament Play button and screens; `returnTo` around sign-in (D17). |
| UI | `src/lib/tournament-requests.ts` (new) | Every route through `authFetch`, with zod response readers. |
| UI | `src/lib/tournament-names.ts`, `venue-search.ts`, `group-by-venue.ts`, `bracket-layout.ts` (new) | Name rules and paste splitting; venue matching and the "Add" choice; grouping (D26); card positions. Pure. |
| UI | `src/components/tournament-menu.tsx`, `tournament-list.tsx`, `venue-tournaments.tsx`, `tournament-wizard.tsx`, `venue-combobox.tsx`, `tournament-bracket.tsx`, `tournament-result-dialog.tsx`, `rename-player-dialog.tsx` (new) | D19–D21, D24, D26–D29. The venue box is an accessible combobox (`role="combobox"`, arrow keys, Enter, and "Add …" as the last option). |
| UI | `src/hooks/use-tournament.ts`, `use-tournament-list.ts` (new) | Load, poll while visible, updates, the 409 reload; list paging. |
| UI | `src/test/fake-match-engine.ts` | The new routes. |
| UI | contract tests | The UI's requests parse with match-engine's schemas; its responses parse with the UI's readers. |
| Docs | `README.md`, `match-engine/events/README.md` | The tables, routes and screens. |

## Tests

- **Draw (property tests, every N from 4 to 512):** `P` and `B` are right; every name appears exactly once; no bye meets a bye; **the bye counts of the two halves of every subtree differ by at most 1**; bye positions are the same for a given N whatever the RNG; with a seeded RNG, the names land in the expected order.
- **Bracket:** byes advance; derived names after results and walkovers; round names and Best of for P = 4, 8, 16 and 512; score validity (best of 1, 7 and 31); walkovers (only on `ready`, either side); edit and clear rules (D13); rename rules (D28); champion and status; `isCreator`.
- **Venues:** `venueKey` normalisation ("The Rose & Crown", "the rose and crown ", "THE ROSE AND CROWN!" are one key); the create transaction makes a new venue, and increments an existing one; a retried create changes neither count nor tournament; delete decrements.
- **Lists:** newest first across pages; byVenue only holds its venue; cursors (including a 400 for a forged one).
- **Service and handler:** 201 and an idempotent retry; 403 for a non-creator's PUT or DELETE; 404 for an unknown ID; 409 for a stale version; 400s for invalid scores, bye matches, out-of-range indexes and bad names; any signed-in caller can read; no `creatorSubject` in any response.
- **Repository contracts** against the fakes and DynamoDB Local, with the tables and GSIs as created in `init.sh`, including the transactions.
- **UI unit:** name rules and paste splitting; the format switch shows one value or four; the venue combobox (filters, keyboard, "Add" only when there's no exact match); grouping order; layout positions; result and rename dialogs; polling only while visible.
- **E2E (Playwright, fake engine):** create a 5-player tournament at a new venue (3 byes, shown dashed), enter results including a walkover, rename a player, and see the champion; create a second at the same venue, picked from the suggestions, and see both grouped under it in View Tournaments; search by venue and by tournament name; a second signed-in user can view it but not edit; a signed-out visitor opens the link, signs in, and lands back on it; the bracket scrolls sideways on a phone; axe accessibility on each new screen.
- **Stack e2e:** create a 4-player tournament through the real gateway, record a result, and find it in the list.

## Out of scope

- Seeding (D5's template supports it: seeds would take lines 1…S before the shuffle).
- Other formats: round robin, groups then knockout, double elimination.
- Playing tournament matches in Dartsy's scorer, linking names to accounts, and stats from tournaments.
- Push updates, connector lines between rounds, a round-by-round phone view, and printing.
- Changing the format or the number of players after the draw. Redrawing: the creator deletes and recreates.
- Editing, merging or moderating venues in the app. A misspelt duplicate ("Rose and Crwon") would be fixed by hand in the console for now. The autocomplete makes this unlikely.
- Searching by tournament name (dropped in review: it costs a filtered index scan per search, D27). Searching by player name, which would need the players in the index or a second index; and ranked full-text search (OpenSearch).
- A "Shared with me" list.
- Unlisted or private tournaments.

## Found while building

Where the build differs from the decisions above, and why:

- **Capacity.** The tournaments table's cap is **100 RU/s**, not 10: a 512-player tournament is about 25 KB, so one strongly consistent read is 7 RRU and a write 25 WRU, and 10 would throttle a busy evening's viewers. The indexes keep their caps of 10.
- **`champion`** is stored on the item and projected into both indexes, so a list row can show the winner without reading the bracket.
- **`byVenue` doesn't project `venueKey`**: it's that index's partition key, so it's in every item anyway, and CloudFormation rejects a key attribute in `NonKeyAttributes`.
- **One repository.** The venues are read and written by `DynamoDbTournamentRepository`, not a `venue-repository` of their own: creating and deleting a tournament change its venue's count in the same transaction.
- **Changes replace the item** (`PutItem` with `version = :expected`), rather than `UpdateItem` on one result (D12): a rename and a result both change the bracket, and replacing the whole item keeps one write path. The cost is the same: a write is charged by the item's size either way.
- **Screens.** The tournament screens follow the history screens (a title with Back beside it, and another Back at the bottom), not the app's header.
- **Reads.** Viewing reads a tournament eventually consistently (3.5 RRU at 512 players), and refreshes every minute, not every 30 s (D16). The read before a change (a result, a rename, a resent create) is strongly consistent: an eventually consistent one could miss a save made a moment before, and refuse the next with a false 409. That's about 3.5 RRU more per save, around 1,800 RRU for every result of a 512-player tournament.
- **No name search** (revised in review, D27). The first build searched tournament names on the server with a filtered query of the feed index (`GET /tournaments?q=`), as planned. In review it was dropped: the list's search box matches venues only, in the browser, so typing reads nothing. `nameKey` went with it, from the item and both indexes' projections, and the feed index's read cap went back to 10.
- **After a conflict** (409), the result or rename dialog closes as the draw reloads, rather than staying open over names that may have changed.
- **Accessibility.** Small red text uses `text-red-700`, as the theme's destructive red is 3.76:1 on white; the bracket, which scrolls sideways, can be focused and scrolled with the keyboard.

## Open questions

None. Q6 (an "unlisted" option, viewable by link but kept out of the lists and search) was answered **no** by the user: every tournament is listed for every signed-in player (D10).

## Complexity: 79 / 100 (was 70; 80 before tournament-name search was dropped)

| Change | Effect |
|---|---|
| Venues: a second table, normalised keys, upsert in a **transaction** with the tournament, and an accessible **autocomplete combobox** with "Add" | +5 |
| A **public, chronological list grouped by venue**, a venue page, and **venue search** in the browser (two GSIs, cursors) | +4 |
| Rename a player (Q1) | +2 |
| Walkovers (Q2) | +2 |
| No creator-only list, no "Shared with me" (Q5), no redraw (Q4) | −2 |
| Visibility to everyone is simpler than per-link access: no special access rules to reason about | −2 |

What still drives most of the score:

- the first data shared between users;
- the first shareable URL, with a deep link through sign-in;
- the draw and bracket logic, with property tests and 100% mutation coverage;
- a responsive bracket of up to 511 cards.

It stays below 90 because there's still **no new Lambda, queue or async path**. Every list is a `Query` on an index that already holds rows in display order, and the patterns (cursors, routes, repository contracts) are ones this codebase already has.

About 55–60 files touched, roughly two-thirds new. Three PRs in rollout order (D23). The UI PR is the big one and could be split into "create and bracket" and "lists and venues".
