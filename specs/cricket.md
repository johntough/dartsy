# Spec: Cricket against the bot (practice)

**Status:** In progress. PR 1, the rules and the bot (no UI), done 2026-12-21 on branch `feat/cricket-bot`: unit tests pass, with 100% coverage and mutation score on `lib/cricket.ts` and `lib/bot/cricket-strategy.ts`. PR 2, the game, done 2026-12-21 on branch `feat/cricket`: the screens, the history, the saving through the practice queue and its table; unit, contract, mutation (100%), browser and accessibility tests pass. Complexity: **70 / 100** ([why](#complexity-70--100)). The visual mock-up is a private design canvas (link in the PR description), in the app's own light and dark colours.

Decided with the user: **against a bot, with 6 levels**, named and targeted as the user chose (D1, D6); **the board is the input**: tapping a number asks single, double or treble (D10); the result screen keeps the "closed out" design (D17).

## Goal

A signed-in player can play standard Cricket against a bot from the Practice tab.

- **Practice:** a fourth tile, below 121 Finish, to set up, start or resume a game.
- **Playing:** a two-player scoreboard (marks and points), and a dartboard you tap to enter each dart. The bot throws its own visits.
- **Finishing:** the first to close 20 to 15 and the bull while level or ahead on points wins. The player sees the result, their marks per round (MPR), and the order they closed the targets.
- **Stats:** each finished game is saved through the Lambda the other practice games use, and is listed under Stats in its own **Cricket History**.

## Rules (standard cricket)

| Hit | Marks |
|---|---|
| Single 15–20 | 1 |
| Double 15–20 | 2 |
| Treble 15–20 | 3 |
| Outer bull (25) | 1 |
| Bullseye (50) | 2 |
| Anything else | 0: a miss |

- **A target is closed at 3 marks.** The marks can come in any order, from any number of visits.
- **Points:** once you've closed a target, each further mark on it scores its number (25 for the bull), **as long as the bot hasn't closed it**. Once both have closed it, it's dead: nothing more on it counts.
- **The game is won** by the first player to have closed all seven targets with points level or ahead. Closing everything while behind isn't enough: you keep throwing to score.
- **A visit is 3 darts.** Your last visit can be shorter, as the game ends on the winning dart.
- **MPR** = marks that counted (towards closing, or scoring points) ÷ darts × 3, to two decimal places. Marks on a dead target, or past 3 on a target the bot has closed, don't count.
- **At most 50 rounds each.** After that, only Undo and End Game are offered. This limits the size of a message and an item, and a points race can't run for ever.

## Decisions

| # | Decision | Notes |
|---|---|---|
| D1 | **You against a bot.** Two people on one device are out of scope. | Confirmed. The bot is what makes points and a scoreboard worthwhile in a solo practice tab. |
| D2 | **Set-up before the first dart:** the bot's level (D6) and who throws first (You or the Bot; default You). | A short sheet, not the match wizard. Its last choices are remembered for Play Again. |
| D3 | **The game is `{ gameId, botLevel, firstThrower, visits: Dart[][] }`**, a dart being `"S20"`, `"D20"`, `"T20"` … `"S25"`, `"D25"` or `"M"`. Visits alternate, starting with `firstThrower`. Marks, points, whose turn it is, the winner and MPR are all worked out from it. | As the other practice games: one list, nothing to get out of step. Kept in local storage (`dartsy.cricket`) through the shared hook and storage, unchanged. |
| D4 | **The bot throws in the browser**, with the x01 bot's engine (`lib/bot/`: `board.ts`, `gaussian.ts`, `rng.ts`). Only the strategy and the levels are new. | No server work. Its visit is stored with yours, so a refresh or resume doesn't change it. |
| D5 | **The bot's strategy:** with points behind and a number it can score on (closed by it, open for you), it scores there. Otherwise it closes: first the highest number you're scoring on, then its highest open number. It always aims for the treble, and for the bullseye at the bull. | It's the usual way to play, and it's simple enough to test. As with x01, every level plays the same way: weaker bots throw worse, they don't choose worse. `bot/cricket-strategy.ts`. |
| D6 | **6 levels, calibrated by MPR** against a bot of the same level: 1 Beginner ~0.8, 2 Pub player ~1.5, 3 Club player ~2.5, 4 County ~3.0, 5 Elite amateur ~3.5, 6 Tour card ~4.0. Each has one spread (σ<sub>x</sub>, σ<sub>y</sub> = 1.2 × σ<sub>x</sub>), found by bisection in a `calibrate:cricket-bot` script. A test re-runs a smaller seeded simulation, within ±0.15 of each target. | The names and targets are the user's (first proposed as 5 levels, 0.8 to 3.4). Cricket has no doubles to finish on, so one spread is enough. Default: level 3. |
| D7 | **The bot's visit is seeded**: `mulberry32` from the game ID and the visit's number. | So Undo, then the same darts again, gives the bot the same visit back. There's no rethrowing for a kinder one. |
| D8 | **The bot's turn takes about 2.5 s**: "Throwing…" (`bot-throw.tsx`) and the outline on its row, a second's wait, then its darts appear on the board one by one, half a second apart, as numbered dots, and its marks and points update. A winning visit stays on screen 1.5 s more before the result. The dots stay until your first dart; a miss has no dot (off the board it looked like a hit on the number beside it), its slot says Miss. | Unlike x01, what the bot hit is shown, because in cricket it changes what you aim at next. The board isn't tappable during its turn. Only the bot icon pulses: faded text fails contrast. Reduced motion: no pulse, and all its dots at once. |
| D9 | **After your third dart, the bot waits 1 s before throwing**, and Undo in that time cancels it. **Undo after the bot has thrown** takes back its visit and your last dart together. | You can correct a mistap before the bot reacts to it. Seeding (D7) makes it safe to take back a bot visit. |
| D10 | **You enter a dart by tapping its number on the board.** A popover then asks **Single, Double or Treble** (for the bull: **Outer bull** or **Bullseye**). Each option says what it does: "Treble: closes 20" or "Double: +40 points". Cancel, Escape or a tap outside closes it. | Confirmed, in place of the 22-button keypad. Tapping anywhere in a number's wedge counts, so each target is a large slice, not the 9 px treble ring. Only the seven cricket numbers can be tapped. The other 13 are dimmed. **The bull is drawn at one and a half times its real size** (radii 23.85 and 9.5 in place of 15.9 and 6.35, with the singles starting at 23.85), so it's about 40 px across on a phone instead of 26. Twice the size was tried in the mock-up and looked too big. Only `CricketBoard` does this: the shared geometry in `lib/dartboard.ts` and the other games' board are unchanged. The bot's darts are still scored on a real board's sizes (`bot/board.ts`). The bigger bull only changes how its dots are drawn. |
| D11 | **Under the board, just two buttons: Undo and Miss.** | All that's left of the keypad. A dart that missed the cricket numbers (an 8, a bounce-out) is a Miss. |
| D12 | **The board is accessible without a pointer.** Each of the seven targets is a focusable SVG button ("20, 2 of 3 marks"), in board order with Tab, and Enter opens the popover with focus on Single. The popover is a Radix popover. | The current `Dartboard` is a picture only, so this is new. Checked by axe and by keyboard in Playwright. |
| D13 | **The board shows your own progress**: a target you have 1 mark on is light amber, 2 marks amber, and closed green. An open bull is stone and slate, like an open number: the app's board draws the bull grey (slate-600/400), which here would look dimmed. A dead target is dimmed like the 13 non-cricket numbers. The bot's progress is on the scoreboard, not the board. | The app's existing board colours (slate and stone, amber, emerald). Showing two players' marks on one board was tried in the mock-up and was unreadable. |
| D14 | **A dart that ends the game asks first**, e.g. "Bullseye? That closes the bull and wins the game." | As Bob's 27 (D4) and 121 Finish (D1): a finished game is saved straight away and can't be undone. A loss ends on the bot's dart, after the dots are shown. |
| D15 | **`POST /practice/cricket`** with `{ gameId, botLevel, firstThrower, visits }`, answered 202. | The player comes from the sign-in token. The server replays the visits to work out the result, marks and points. |
| D16 | **Only a finished game is accepted:** level 1 to 6, at most 50 rounds each, valid darts, every visit 3 darts but the last, and the game ending exactly when someone wins. Checked in match-engine and again in the Lambda. | The server doesn't re-run the bot to check its darts: it's practice, with nothing to gain by cheating. The UI checks a stored game the same way, so it never keeps resending one that would be refused. |
| D17 | **The result screen keeps the mock-up's "closed out" layout**, in the app's colours: "You won" or "The bot won", with your darts, MPR, the score in points, the bot's level, and the order you closed the targets as bars. The "Cricket · closed out" line, the MPR and points figures, the target pills and the bars are in the theme's primary (`text-primary`, `bg-primary`: blue, or yellow in dark mode). The MPR box keeps its green background (`bg-green-100`, `dark:bg-green-900/40`). | Confirmed. Built inside the shared `PracticeResult` card, so saving, Retry, Done, Play Again and View History work as in the other games. |
| D18 | **It goes through the existing Lambda and queue** (`dartsy-round-the-board-completion`, `dartsy-round-the-board-complete.fifo`), marked `game: "cricket"`. | The same Lambda as the other practice games, as asked. A message with no `game` is still Round the Board's. |
| D19 | **New table `dartsy-cricket-history`**, with the same keys, `byCompletedAt` index, recovery, protection and throughput cap as the other three. | |
| D20 | **The item:** `{ idpSubject, gameId, completedAt, botLevel, firstThrower, won, darts, marks, points, botPoints, visits, version: 1 }`, written only if it isn't already there. | The figures the list shows are stored, and the visits are kept for a later breakdown. |
| D21 | **The personal best is the highest MPR, won or lost**, kept in the `#best` item as `bestMprHundredths`, an integer that only ever goes up. | MPR measures your own throwing, whatever the bot did. An integer avoids comparing floating-point numbers in a DynamoDB condition. |
| D22 | **`GET /practice/cricket/history?cursor=…`**: newest first, 20 a page, with the personal best or null. | Same paging as the others. |
| D23 | **No effect on lifetime stats or match history.** | It's practice, not a match. |

### Calibration (2026-12-21)

`npm run calibrate:cricket-bot`, about 15 seconds: 10,000 games a level, against a bot of the same level, who take turns to throw first.

| Level | Target MPR | σ<sub>x</sub> (mm) | MPR | Rounds a game | Beats the level below |
|---|---|---|---|---|---|
| 1 Beginner | 0.8 | 42.6 | 0.80 | 28.9 (1.8% reach the 50-round limit) | |
| 2 Pub player | 1.5 | 23.5 | 1.50 | 14.4 | 97% |
| 3 Club player | 2.5 | 14.6 | 2.51 | 8.6 | 96% |
| 4 County | 3.0 | 12.2 | 3.00 | 7.2 | 74% |
| 5 Elite amateur | 3.5 | 10.2 | 3.51 | 6.2 | 73% |
| 6 Tour card | 4.0 | 8.6 | 4.02 | 5.4 | 68% |

A Beginner game is long: about 29 rounds, as most of its darts miss 15 to 20. The top three levels are close together (0.5 MPR apart), so each beats the one below only about 70% of the time. To agree by playing it.

## Screens

- **Practice:** a fourth tile, "Cricket", with the detail "Close 20 to 15 and the bull before the bot does." It shows Start or Resume.
- **Set-up** (a sheet): the 6 levels as a list (number, name, ~MPR), as the x01 bot's level step, then You or Bot to throw first, and Start.
- **Play:** a resume card while a game is in progress, e.g. "Cricket against Club player bot: you 40, bot 15".
- **Game** (`/practice/cricket`, full screen), in the app's colours, light and dark:
  - *Phone:* two scoreboard rows (You, Bot) of marks under the seven targets, with points on the right. Below it: the board, as large as fits; the visit's three dart slots; Undo and Miss.
  - *Tablet, landscape:* as in the inspiration image. The two player cards are on the left, with the visit, Undo and Miss under them, and the board fills the right.
  - The player to throw has the primary outline (blue, or yellow in dark mode).
  - The menu has Game History (the visits so far), the dark mode switch, End Game and Logout.
- **Result:** as D17.
- **Stats:** a "Cricket History" link to `/stats/cricket`. Each row has the date, the bot's level, Won or Lost, the score and MPR, with the personal best in green (`bg-green-100`, `dark:bg-green-900/40`, as the other histories). Selecting a game lists its visits and when each target closed.

## Changes

| Area | Change |
|---|---|
| `infra` | The table in `DartsyData`. On the existing practice Lambda: write access to it and its name. On match-engine: read access and the table's name. The routes come from `routes.ts`. No new queue, function or alarm. |
| `infra` monitoring | A "Cricket games" usage graph, and the table's two throttle metrics. **The Health dashboard is at its 50 free metrics** (after 121 Finish), so two must come off. Which two is to be decided in the PR. |
| Local | The table in `dynamodb/init.sh`, and its name in `docker-compose.yaml` and `docker-compose.e2e.yaml` for both services. |
| `match-engine` | The two routes, the request's rules and replay, the publisher, and the history's service and repository. Sample events. |
| `match-completion-service` | `cricket.ts` (message, replay, item, personal best) and its repository. `round-the-board-handler.ts` gains a fourth game, and `PracticeRepositories` a fourth repository. |
| `ui` rules | `lib/cricket.ts`: marks, points, turns, winner, MPR and undo, from the visits. |
| `ui` bot | `lib/bot/cricket-strategy.ts`, `cricket-levels.ts`, a `throwCricketVisit` in `bot.ts`, a cricket simulation, and `scripts/calibrate-cricket-bot.ts`. |
| `ui` screens | Storage, requests, a `use-cricket` hook over `usePracticeGame` (with the bot's timer), the set-up sheet, `CricketBoard` (tappable, using `lib/dartboard.ts`), the target popover, the scoreboard, and the game, result and history screens. Two routes, the Practice, Play and Stats links, and `/practice/cricket` in the full-screen routes (`tabs.ts`). |
| `ui` reused as it is | `use-practice-game.ts`, `practice-storage.ts`, `practice-menu.tsx`, `practice-result.tsx`, `practice-history-page.tsx`, `bot-throw.tsx`, and the bot's `board.ts`, `gaussian.ts` and `rng.ts`. |
| Docs | `README.md`. |

## Tests

- **Rules:** marks for each hit; closing at 3; points only while the bot is open; dead targets; no treble bull; winning while level or ahead, and not while behind; the game ending on the winning dart and nothing after it; MPR counting only marks that count; the 50-round cap; and undo through a bot visit. Mutation-tested at 100%, like the other core logic.
- **Bot:** the strategy's choice in each case in D5; a seeded visit repeated exactly; each level within its target MPR; MPR rising with level.
- **Services:** unfinished, impossible and overlong games refused; a repeated message stored once; the personal best only going up.
- **Shared Lambda:** a batch with all four games stores each in its own table, and a message with no `game` is still Round the Board.
- **Contracts:** UI to match-engine, match-engine to the Lambda, and the stored item back to the UI. All three must agree on the winner, points and MPR.
- **Browser:** set-up; a game won and a game lost; the popover by touch and by keyboard; Undo before and after the bot throws; resuming after a refresh, including mid-way through a bot's turn; the history; and accessibility checks in both themes, on a phone and on an iPad. One game goes through the full stack.
- **The other three games' tests, and the x01 bot's, pass unchanged.**

## Rollout

1. Deploy `DartsyData` **by hand before merging**: CI never deploys it, and saving and the history both need the table.
2. Merge. CI deploys the services, then the UI once they're all live, so no Cricket game is sent before the Lambda can read it.

Suggested PRs: first the cricket bot (strategy, levels, calibration, simulation), which has no UI and can be tuned on its own; then the game.

## Out of scope

- Two people on one device, cut-throat, and other variants.
- The server re-running the bot to check its darts (D16).
- A win record per level (e.g. "won 4 of 6 against Club player"), and totals across games, such as the hit rate on each number. The stored visits allow these later.

## Complexity: 70 / 100

For comparison, 121 Finish was 35, Bob's 27 45, Round the Board 50 (plus 30 for its history), and the x01 bot about the same as this.

- **What keeps it down:**
  - There's no new Lambda, queue or alarm.
  - The shared hook, storage, menu, result card and history list need no changes.
  - The bot's throwing engine already exists and is calibrated.
- **What drives it up:**
  - **The bot:** a new strategy, 6 levels calibrated against each other, seeded visits, and a timed turn that Undo can interrupt or take back.
  - **Two-player rules** with points, dead targets and a win that depends on both. They must agree in three places: the app, match-engine and the Lambda.
  - **The board becomes the input:** wedge hit areas, the popover, keyboard access and new colour states. It's the first interactive board in the app.
  - Two layouts, phone and tablet, each in both themes.
  - The dashboard's metric budget is full.
- **The main risks:**
  - **The bot not feeling right at its level.** Calibrating by MPR, then playing it before release, covers it, as it did for x01.
  - **The rules disagreeing between the three places**, for example over a dead target or the win while behind. Contract tests and mutation testing cover it.
