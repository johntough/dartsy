# Spec: 121 Finish (checkout practice)

**Status:** Implemented 2026-12-20 on branch `feat/121-finish`. **`DartsyData` must be deployed by hand before merging** (see [Rollout](#rollout)). Complexity: **35 / 100** ([why](#complexity-35--100)).

Decided with the user: the game ends when 170 is checked out; a multiple of 5 becomes the base once it's checked out (D2); one tap an attempt, as 3 darts, Within 6, Within 9 or Missed (D3).

The player can also finish and save before 170, and most will: a personal best might be 130 (D1).

## Goal

A signed-in player can play 121 Finish from the Practice tab: nine darts to check out a target that starts at 121, goes up by 1 with each checkout and down by 1 with each miss. Checking out 170 completes the game.

- **Practice:** a third tile, beside Round The Board and Bob's 27, to start or resume a game.
- **Playing:** the target, the base it can't fall below, and one tap for how each attempt went.
- **Finishing:** the game ends when 170 is checked out, or when the player chooses to finish. They see their highest checkout and how many attempts it took.
- **Stats:** each finished game is saved, through the Lambda the other two games use, and listed under Stats in its own **121 Finish History**.

## Rules

An attempt is up to nine darts (three visits) at the target, finishing on a double or the bullseye. A game starts with both target and base on 121.

| Attempt at target T | Next target | Base |
|---|---|---|
| Checked out with 3 darts | T + 1 | Becomes T |
| Checked out within 6 or within 9 | T + 1 | Becomes T if T is a multiple of 5 (125, 130, 135…), otherwise unchanged |
| Missed | T − 1, but never below the base | Unchanged |

The base never goes down. **Checking out 170, however many darts it takes, ends the game.** That needs at least 50 attempts.

**Example:**

| Attempt | Target | Result | Next target | Base |
|---|---|---|---|---|
| 1 | 121 | Missed | 121 | 121 |
| 2 | 121 | Within 9 | 122 | 121 |
| 3 | 122 | 3 darts | 123 | **122** |
| 4 | 123 | Missed | 122 | 122 |
| 5 | 122 | Within 6 | 123 | 122 |
| 6 | 123 | Within 6 | 124 | 122 |
| 7 | 124 | Within 9 | 125 | 122 |
| 8 | 125 | Missed | 124 | 122 |
| 9 | 124 | Within 6 | 125 | 122 |
| 10 | 125 | Within 9 | 126 | **125** |
| 11 | 126 | Missed | 125 | 125 |
| 12 | 125 | Missed | 125 | 125 |

Finishing there gives a highest checkout of **125**, in **10** attempts.

**Some targets can't be checked out with three darts:** 159, 162, 163, 165, 166, 168 and 169. They can all be done within six, so the game carries on through them, but "3 darts" isn't offered.

### What's recorded

- **Highest checkout:** the highest target checked out. A target reached but missed doesn't count. With no checkout, there isn't one.
- **Attempts to get there:** every attempt, hit or missed, up to and including the first checkout of that score.

## Decisions

| # | Decision | Notes |
|---|---|---|
| D1 | **Checking out 170 ends the game and saves it.** It asks first, as a finished game can't be undone. **The player can also finish earlier, with a Finish button**, which asks and saves too. It needs at least one attempt. | Confirmed. Few games will reach 170, and without it none of the others would be saved, so the history would be nearly empty. End Game in the menu still discards the game, as in the other two. |
| D2 | **A multiple of 5 becomes the base when it's checked out**, however many darts it took. | Confirmed. Only reaching it isn't enough: the first miss at 125 drops to 124. |
| D3 | **One tap an attempt: 3 darts, Within 6, Within 9 or Missed.** Undo takes back the last attempt. | Confirmed. The player keeps track of what's left, as the app doesn't count down. |
| D4 | **The game is `{ gameId, attempts: number[], finished: boolean }`**, each attempt 0 (missed), 3, 6 or 9. Target, base, highest checkout and its attempts are all worked out from `attempts`. | A game is over if its last attempt checked out 170, or if `finished` is set, which the Finish button does through the shared hook's `apply`. The hook then saves it as it does any finished game, and doesn't change. |
| D5 | **At most 500 attempts.** After that, only Undo and Finish are offered. | Limits the size of a message and an item, while leaving plenty of room to reach 170. |
| D6 | **The unfinished game is kept in local storage** (`dartsy.finish121`), for its player only, until it's finished and saved. | As the other two: a refresh loses nothing, a failed save is retried, and one of each game can be in progress. |
| D7 | **`POST /practice/finish121`** with `{ gameId, attempts }`, answered 202. | The player comes from the sign-in token. The server works out the result itself. |
| D8 | **Only a possible game is accepted:** 1 to 500 attempts, each 0, 3, 6 or 9, with no 3-dart checkout of a target that can't be done in three, and nothing after 170 is checked out. Checked in match-engine and again in the Lambda. | A game that stops before 170 is accepted, as the player may finish early. The UI applies the same rules to a stored game, so it never keeps resending one that would be refused. |
| D9 | **It goes through the existing Lambda and queue** (`dartsy-round-the-board-completion`, `dartsy-round-the-board-complete.fifo`), marked `game: "finish121"`. | As Bob's 27 does, for the reasons in `bobs-27.md`. A message with no `game` is still Round the Board's. |
| D10 | **New table `dartsy-finish-121-history`**, with the same keys, `byCompletedAt` index, recovery, protection and throughput cap as the other two. | Each history lists everything in the player's partition, so sharing a table would break the other game's page. |
| D11 | **The item:** `{ idpSubject, gameId, completedAt, highestCheckout, attemptsToHighest, attempts, version: 1 }`, written only if it isn't already there. | With no checkout, `highestCheckout` and `attemptsToHighest` are null. |
| D12 | **The personal best is the highest checkout, and for equal checkouts, the fewest attempts.** Kept in the `#best` item as `bestCheckout` and `bestAttempts`. A game with no checkout never counts. | Both are set in one conditional update: only if there's no best, the checkout is higher, or it's equal with fewer attempts. So it's safe to repeat, in any order. |
| D13 | **`GET /practice/finish121/history?cursor=…`**: newest first, 20 a page, with `best: { checkout, attempts }` or null. | Same paging as the others. |
| D14 | **No effect on lifetime stats or match history**, including Highest Checkout there. | It's practice, not a match. |
| D15 | **Named "121 Finish" on screen and `finish121` / `finish-121` in code.** | A code identifier can't start with a digit. |

## Screens

- **Practice:** a third card, "121 Finish", with "Start 121 Finish" or "Resume 121 Finish".
- **Play:** a resume card while a game is in progress, e.g. "On 124, base 122".
- **Game** (`/practice/121-finish`, full screen): the target, large; the base; the attempts made; the highest checkout so far; where a checkout and a miss lead; Undo; Finish; and the four result buttons. "3 darts" is disabled at a target that can't be done in three darts. The menu has Game History, End Game and Logout. There's no dartboard, as there's no single target to light.
- **Finish question:** "Finish the game? Your highest checkout is 124, in 8 attempts." or "You haven't checked out yet." At 170, a checkout asks "Checked out 170? That completes the game."
- **Result:** the highest checkout, the attempts it took and the total attempts, with the save state, Done, Play Again and View History. A game that checked out 170 is headed as completed. With no checkout, it says so.
- **Stats:** a "121 Finish History" link to `/stats/121-finish`. Each row has the date, highest checkout and attempts to get there, with the personal best in green. Selecting a game lists each attempt's target and result.

## Changes

| Area | Change |
|---|---|
| `infra` | The table in `DartsyData`. On the existing Lambda: write access to it and its name. On match-engine: read access and the table's name. Routes come from `routes.ts`. No new queue, function or alarm. |
| `infra` monitoring | A "121 Finish games" usage graph, and the table's two throttle metrics. **The Health dashboard is already at its 50 free metrics**, so two must go: the "Dead-lettered messages" graph, as "At a glance" has the same figure and each queue has its own alarm. |
| Local | The table in `dynamodb/init.sh`, and its name in `docker-compose.yaml` for both services. |
| `match-engine` | The two routes, the request's rules, the publisher, and the history's service and repository. |
| `match-completion-service` | `finish-121.ts` (message, result, item, personal best) and its repository. `round-the-board-handler.ts` gains a third game, and `PracticeRepositories` a third repository. |
| `ui` | Game rules, storage, requests, hook, the game, result and history screens, two routes, the Practice, Play and Stats links, and `/practice/121-finish` in the full-screen routes (`tabs.ts`). |
| `ui` reused as it is | `use-practice-game.ts`, `practice-storage.ts`, `practice-menu.tsx`, `practice-result.tsx` and `practice-history-page.tsx`. `dartsToFinish` (`bot/strategy.ts`) already says which targets can be done in three darts; the services need their own short list. |
| Docs | `README.md`, and sample events for both services. |

## Tests

- **Rules:** each result's effect on target and base; the floor at 121; a three-dart base; a multiple of 5 becoming the base when checked out but not when only reached; the game ending at 170, and nothing accepted after it; the worked example above; undo across a change of base; each target that can't be done in three darts; the 500 limit; and the highest checkout counting its first time only. Mutation-tested at 100%, like the other core logic.
- **Services:** impossible games refused; a repeated message stored once; the personal best changing for a higher checkout or an equal one in fewer attempts, and for nothing else.
- **Shared Lambda:** a batch with all three games stores each in its own table, and a message with no `game` is still Round the Board.
- **Contracts:** UI to match-engine, match-engine to the Lambda, and the stored item back to the UI. All three must agree on the result.
- **Browser:** a game finished early, one completed at 170, resuming after a refresh, a game with no checkout, the history, and accessibility checks. One game through the full stack.
- **The other two games' tests pass unchanged.**

## Rollout

1. Deploy `DartsyData` **by hand before merging**: CI never deploys it, and saving and the history both need the table.
2. Merge. CI deploys the services, then the UI once they're all live, so no 121 Finish game is sent before the Lambda can read it.

One PR is enough, as the shared code is already in place.

## Out of scope

- Counting down what's left during an attempt, or suggesting a checkout route.
- Other starting targets, or more or fewer darts per attempt.
- Totals across games, such as the success rate at each target. The stored attempts allow it later.

## Complexity: 35 / 100

For comparison, Bob's 27 was 45 and Round the Board 50, plus 30 for its history.

- **What keeps it down:** the pattern now exists from end to end. There's no new Lambda, queue or alarm, the shared hook and screens need no changes, and there's no dartboard work.
- **What drives it:** it still touches every layer but tournament-service, and needs a new table. The target and base rules must agree in three places. It's also the first game that can end in two ways, and the first whose personal best depends on two figures.
- **The main risk** is the base rules: a small mistake gives a believable but wrong target. The worked example, the contract tests and mutation testing cover it.

Counting down each visit's score, rather than one tap an attempt, would make it about 50.
