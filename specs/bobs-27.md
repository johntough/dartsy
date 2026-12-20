# Spec: Bob's 27 (doubles practice)

**Status:** Implemented 2026-12-20 on branch `feat/bobs-27`, after the general hook and storage (PR #75). **`DartsyData` must be deployed by hand before merging** (see [Rollout](#rollout)).

Decided with the user: the grade bands, with Elite from 600; the game ends with the bull; one tap a round (D3).

## Goal

A signed-in player can play Bob's 27, a scored doubles routine, from the Practice tab.

- **Practice:** Bob's 27 has its own tile beside Round The Board's, to start or resume a game.
- **Playing:** start on 27 points and throw three darts at each double, 1 to 20, then the bull. Each dart that hits adds the double's value. If all three miss, its value comes off once. On 0 or below, the game is over.
- **Finishing:** the player sees their score and its grade, from Off day to Elite.
- **Stats:** each finished game is saved, and listed under Stats in its own **Bob's 27 History**.

## Can it share Round the Board's Lambda?

**Yes: share the Lambda and its queue, and give Bob's 27 its own table.** A Lambda of its own would be overkill.

- **It's the same job.** Both take one finished practice game and write it once to the player's history. They fail in the same ways and need nearly the same permissions.
- **This doesn't go against D9 of `round-the-board.md`**, which kept Round the Board out of the *match* Lambda. That one changes lifetime stats, so sharing would have given each side access to data it didn't need. Here, all the shared function gains is write access to a second practice history.
- **A second Lambda has a cost.** With its own queue it needs a dead-letter queue, role, log group, trigger, local container and poller. It also needs three more alarms: 12 in all, over CloudWatch's free 10 (9 are used).

**The drawbacks, which are acceptable:**

- The function and queue keep their `round-the-board` names, though they now handle both games. Renaming them would replace live resources for no gain.
- A bad message of one game can delay the other. FIFO processing retries the failed message and those after it in the batch, up to three times at 60-second intervals, before dead-lettering it.

**Why not the same table too?** Round the Board's history lists everything in the player's partition, and its reader rejects an item without `dartsPerDouble`. One Bob's 27 game would break that page. Separate key prefixes would avoid it, but leave two kinds of data in a table named after one. A new table costs almost nothing.

## Rules

| Round | Target | Each hit | All three miss |
|---|---|---|---|
| 1 to 20 | Double 1 to double 20 | + 2 × the number | − 2 × the number |
| 21 | Bullseye (the inner bull only) | + 50 | − 50 |

- The best possible score is **1,437**. The earliest bust is at double 5, after missing everything (27 → 25 → 21 → 15 → 7 → −3).
- **A score is always odd:** it starts at 27 and only changes by even amounts. So it's never exactly 0, 100, 200 or 600: the scores either side of a grade's edge are, for example, 99 and 101.

### Grades

| Score | Grade |
|---|---|
| 0 or below (bust) | **Off day** |
| 1–99 | **Improving** |
| 100–199 | **Consistent** |
| 200–599 | **Strong** |
| 600 and over | **Elite** |

## Decisions

| # | Decision | Notes |
|---|---|---|
| D1 | **The game runs in the browser and is sent once, when it's finished**, as Round the Board does. | Nothing is kept on the server during play. |
| D2 | **The game is `{ gameId, hits: number[] }`**: the hits (0 to 3) in each round so far. Target, score, bust and finish are all worked out from it. | Undo removes the last entry. There's no second copy of the score to get out of step. |
| D3 | **One tap a round: 0, 1, 2 or 3 hits.** Undo takes back the last round. | Confirmed. Only the number of hits affects the score. It's at most 21 taps, against 63 for Hit or Miss on every dart. |
| D4 | **A tap that would end the game asks first**, e.g. "No hits at double 5? That's a bust: you finish on −3." | The game is saved as soon as it ends, with no undo. Without this, one mistap could end a good game. |
| D5 | **A bust ends the game, and is saved and graded.** A game ended from the menu isn't saved. | "Off day" is one of the grades, so a bust is a completed game. |
| D6 | **The unfinished game is kept in local storage** (`dartsy.bobs27`), for its player only, until it's finished and saved. | As Round the Board: a refresh loses nothing, and a failed save is retried. Both games can be in progress at once. Play shows a resume card for each. |
| D7 | **`POST /practice/bobs27`** with `{ gameId, hitsPerDouble }`, answered 202. | The player comes from the sign-in token. The browser doesn't send a score: the server works it out. |
| D8 | **Only a complete game is accepted:** each entry 0 to 3, and the game ends exactly at its first bust or after round 21. Checked in match-engine and again in the Lambda. | Refuses a game that stops early or carries on after a bust. |
| D9 | **It goes on the existing `dartsy-round-the-board-complete.fifo` queue, marked `game: "bobs27"`.** A message with no `game` is Round the Board. | Round the Board's message stays as it is, so games already queued still work. Grouping by player and deduplication by `gameId` are unchanged. |
| D10 | **New table `dartsy-bobs-27-history`**, with the same keys, `byCompletedAt` index, recovery, protection and throughput cap as Round the Board's. | |
| D11 | **The item:** `{ idpSubject, gameId, completedAt, score, hitsPerDouble, version: 1 }`, written only if it isn't already there. | `hitsPerDouble` has 1 to 21 entries, the bull last. It's enough for later stats on each double. |
| D12 | **The grade isn't stored.** The UI works it out from the score. | If the bands change, old games follow them. |
| D13 | **The personal best is the highest score**, kept in a `#best` item that only ever goes up. A bust never counts. | As Round the Board's, which keeps the fewest darts. |
| D14 | **`GET /practice/bobs27/history?cursor=…`**: newest first, 20 a page, with the personal best. | Same paging as Round the Board's. |
| D15 | **No effect on lifetime stats or match history.** | It's practice, not a match. |

## Screens

- **Practice:** a second tile, "Bob's 27", with "Start Bob's 27" or "Resume Bob's 27".
- **Game** (`/practice/bobs-27`, full screen): the target, the score, the round (e.g. 7 of 21), what a hit or a miss is worth, the dartboard, Undo and the buttons 0 to 3. The menu has the game so far, End Game and Logout.
- **Dartboard:** Round the Board's, extended to show the bull as the target and a round with no hits as missed, not done.
- **Result:** the score, the grade and the doubles hit, with the save state, Done, Play Again and View History. A bust also says which target ended the game.
- **Stats:** a "Bob's 27 History" link to `/stats/bobs-27`. Each row has the date, score and grade, with the personal best in green. Selecting a game shows each round's hits, points and running score.

## Changes

| Area | Change |
|---|---|
| `infra` | The table in `DartsyData`. On the existing Lambda: write access to it and its name. On match-engine: read access and the table's name (it can already send to the queue). Routes come from `routes.ts`. |
| `infra` monitoring | A "Bob's 27 games" usage graph, and the table's two throttle metrics. The Health dashboard has 49 of its 50 free metrics, so "API latency p95" comes off "At a glance"; it's graphed just below. |
| Local | The table in `dynamodb/init.sh`, and its name in `docker-compose.yaml` for both services. No new queue, container or poller. |
| `match-engine` | The two routes, the request's rules, the publisher, and the history's service and repository. |
| `match-completion-service` | `bobs-27.ts` (message, score, item, personal best) and its repository. `round-the-board-handler.ts` picks the game from the message, and its `createPracticeHandler` takes both repositories. |
| `ui` | Game rules and grades, requests, the game, result and history screens, two routes, the Practice, Play and Stats links, and `/practice/bobs-27` in the full-screen routes (`tabs.ts`). |
| `ui` shared code | Round the Board's hook and local storage become general, with each game supplying its rules. Copying them would duplicate about 225 lines, including the save and retry logic. Likewise the menu, result card and history list (`practice-menu.tsx`, `practice-result.tsx`, `practice-history-page.tsx`). |
| Docs | `README.md`, and sample events for both services. |

## Tests

- **Rules:** scoring for a hit, several hits and a miss; a bust; the bull; the perfect 1,437; undo; and both sides of every grade boundary. Mutation-tested at 100%, like the other core logic.
- **Services:** incomplete and overlong games refused; a repeated message stored once; the personal best only going up, and never set by a bust.
- **Shared Lambda:** a batch with both games stores each in its own table, and a message with no `game` is still Round the Board.
- **Contracts:** UI to match-engine, match-engine to the Lambda, and the stored item back to the UI. All three must agree on the score.
- **Browser:** a full game, a bust, resuming after a refresh, the history, and accessibility checks. One game through the full stack.
- **Round the Board's own tests pass unchanged** after its hook and storage are made general.

## Rollout

1. Deploy `DartsyData` **by hand before merging**: CI never deploys it, and saving and the history both need the table.
2. Merge. CI deploys the services, then the UI once they're all live, so no Bob's 27 game is sent before the Lambda can read it.

Suggested PRs: first the general hook and storage, with no change in behaviour; then Bob's 27.

## Out of scope

- Totals across games, such as a success rate at each double over time. The stored data allows it later.
- Variations: no bull, or carrying on below zero.
- Leaderboards, or sharing a result outside the app.

## Complexity: 45 / 100

For comparison, Round the Board was 50, plus 30 for its history, and first 9 average was 35.

- **What keeps it down:** there's no new Lambda, queue or alarm, and the save, history and resume patterns already exist.
- **What drives it:** it touches every layer but tournament-service, the scoring rules must agree in three places, the dartboard needs new states, and Round the Board's working hook has to be made general without breaking it.
- **The main risk** is breaking Round the Board, through the shared Lambda or the shared hook. Its existing tests cover both.

A separate Lambda and queue would make it about 55.
