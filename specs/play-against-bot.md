# Spec: Play against a bot

**Status:** Implemented 2026-12-08, not yet tried in the browser. Unit tests (55), typecheck and `next build` pass. Manual end-to-end steps not yet run. All open questions answered (see [Open questions](#open-questions)).

## Goal

Let the signed-in user play a match against a computer opponent of a chosen level (1 easiest, 10 hardest). The bot throws three simulated darts a visit, each landing on a point drawn from a **2D Gaussian (normal) distribution** centred on where it aimed. Everything runs in the browser: no new endpoint, no server change.

A bot match behaves exactly like a local 2-player match: same scoring, bust and checkout rules, same match state in `localStorage` and on the server, same leg-end saves, same match stats screen, same lifetime stats (which, as today for local matches, are only recorded for the signed-in user).

## Decisions

| # | Decision | Notes |
|---|---|---|
| D1 | **The wizard gains a first step: "Play against bot" or "Local 2 player game".** | Bot: *Mode → Bot level → Starting score → Legs*. Local: *Mode → Player names → Starting score → Legs*. Both are 4 steps, so "Step n of 4" stays simple. Starting score and legs steps are unchanged. |
| D2 | **Bot level is chosen from a vertical list of 10 rows**, each showing the level, its name and its target average, e.g. `6  County  ~78 avg`. | The selected row is filled. Default: level 3. (A 5×2 grid of numbers was tried first; the list shows every level's name and average at once.) |
| D3 | **A bot match is an ordinary `LOCAL` match. The bot is identified by the challenged player's subject: `bot:<level>`** (e.g. `bot:7`), name `Bot (Level 7)`. | match-engine stores and returns the subject as given (any string), and match-completion ignores the challenged subject for `LOCAL` matches, so **no backend or schema change**. Because the level lives in the stored match, a match restored from the server after a refresh, or on another device, is still a bot match at the same level. A new `GameMode` (`BOT`) was rejected: it would need match-engine, match-completion and both zod schemas changed, for no behaviour difference. |
| D4 | **The math engine is pure TypeScript in `ui/src/lib/bot/`, with no React and an injectable random source.** | Tested with a seeded RNG, so the tests are deterministic. Production uses `Math.random`. |
| D5 | **The bot throws dart by dart and the rules decide the visit**, not a sampled visit total. | Each dart: choose an aim (strategy), sample a landing point (Gaussian), read the segment off the board (geometry), apply it to the remaining score. A bust (below 0, left on 1, or 0 not on a double) ends the visit at 0; a double that reaches 0 wins the leg and the number of darts used is known exactly. Checkout difficulty therefore falls out of the same accuracy model; no separate "checkout %" knob. |
| D6 | **Two accuracy settings per level, both Gaussian spreads in mm (σ<sub>y</sub> = 1.2 × σ<sub>x</sub>): one for scoring and set-up darts, one for a dart at a double (or the bull) that would finish the leg.** Each level has a **target match average (25 → 120)** and a **target checkout rate (10% → 45%)**. | Revised 2026-12-08 after play-testing: with one spread tuned on whole legs played alone, level 1 showed ~40 in a match and level 8 up to ~113, because a match leg stops as soon as either player checks out, hiding most of the bot's wasted darts at doubles. The target average is now the bot's average **against an opponent of the same level**, and the separate finishing spread keeps checkout rates realistic (one spread gave level 1 a 1–6% checkout rate and level 10 62–66%). Weaker levels only throw worse; every level uses the same strategy. |
| D7 | **The bot's visit is applied through the same code path as a human visit**, refactored out of `submitScore` into a pure function. | `applyVisit(match, player, outcome)` where outcome is `{ kind: "score", score }`, `{ kind: "bust" }` or `{ kind: "checkout", score, darts }`. The human path keeps its numpad and checkout-darts dialog and ends in the same function; the bot path skips the dialog because it knows its darts. This is what guarantees "stats and game state identical". |
| D8 | **The bot's whole turn takes 1000 ms** (500 ms felt too quick in play): "Throwing…" for 1000 ms while the bot's highlighted scoreboard panel flashes gently (opacity 100% → 70%, once a second; off for reduced motion), then the visit is applied in one go. What the bot hit isn't shown: its visit total appears in the score history like any other. | The numpad and score editing are disabled during the bot's turn. The timer is cancelled on unmount, new match, sign-out and restore. |
| D9 | **A refresh during the bot's turn re-throws the whole visit.** | Partial visits aren't stored (as with the human's half-typed score). The fresh throw is a new random draw; acceptable. |
| D10 | **The human can correct their own past visits; the bot's visits can't be edited.** | Tapping a bot row in the history does nothing. Editing the human's visit still goes through `editVisit` as today. |
| D11 | **The human throws first in leg 1; legs alternate as today.** | No coin toss / bull-up for v1. |
| D12 | **Bot matches count towards the user's lifetime stats like any local match.** | Matches the "identical to normal play" requirement. If later we want them excluded or tracked separately, the `bot:` subject prefix lets match-completion tell them apart. |
| D13 | **Bust visits never count towards 100+/140+/180, for humans or the bot.** | Fixes today's behaviour, where typing 140 on 120 left counts a 140 that scored 0. Done in `applyVisit` (D7). |

## The math engine (`ui/src/lib/bot/`)

### `board.ts`: geometry

Standard (WDF/BDO/PDC) board, millimetres, origin at the centre, +y up.

| Region | Outer radius (mm) |
|---|---|
| Inner bull (50, counts as a double) | 6.35 |
| Outer bull (25) | 15.9 |
| Inner singles | 99 |
| Treble ring | 107 (inner 99) |
| Outer singles | 162 |
| Double ring | 170 (inner 162) |
| Off the board (0) | > 170 |

Segment order clockwise from the top: `20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5`, each 18°, with 20 centred on 90°.

- `scoreAt(x, y) → { value, multiplier, label }` e.g. `{ 60, 3, "T20" }`, `{ 50, 2, "Bull" }`, `{ 0, 0, "Miss" }`. `multiplier === 2` marks a valid finishing dart.
- `centreOf(target) → { x, y }`: the aim point for a target (`T20`, `D16`, `S19`, `Bull`, `25`). Trebles and doubles aim at the middle of their ring; singles at the middle of the outer single area (the fattest part).

Wires are ignored (zero width).

### `gaussian.ts`: the 2D normal sample

```
sample(aim, σx, σy, rng) → { x: aim.x + σx·z1, y: aim.y + σy·z2 }
```

`z1, z2` are independent standard normals from the Box–Muller transform on two uniform draws from `rng`. With σx = σy this is a circular (isotropic) 2D Gaussian; with a correlation term it generalises to an ellipse if we want it later. `rng` is `() => number` in [0, 1): `Math.random` in the app, `mulberry32(seed)` in tests.

### `strategy.ts`: where the bot aims

Given the remaining score and darts left in the visit:

1. **Remaining > 170, or a bogey number (169, 168, 166, 165, 163, 162, 159)** → `T20`.
2. **Remaining ≤ 170 with a checkout** → the next dart of a standard checkout route for (remaining, darts left), from a table (e.g. 170 → T20 T20 Bull; 100 → T20 D20; 32 → D16). When the score can't be finished with the darts left, the bot aims to leave a good finish for its next visit, preferring 32, 40, 16 or 36 (e.g. 1 dart left on 61 → `S13` leaves 48; 2 darts left on 130 → `T20` leaves 70).
3. **Odd remaining ≤ 40** → a single that leaves a favourite double (e.g. 37 → S5 leaves D16).

As built, routes are found by a small search rather than a typed-in table: a 2-dart finish is the set-up dart that leaves the most preferred double (32, 40, 16, 24, 36, …), and a 3-dart finish is the first of T20, T19, … T10, Bull, 25 that leaves a 2-dart finish. This gives the standard chart for the well-known finishes (170 T20 T20 Bull, 167 T20 T19 Bull, 100 T20 D20, 81 T19 D12, 41 S9 D16) and is tested to add up and end on a double for every score. With 50 left and two darts, the bot plays a set-up and a double rather than the bull. Every level uses the same strategy: weaker bots only throw worse.

### `bot.ts`: one visit

```ts
type Dart = { label: string; score: number; isDouble: boolean };
type BotVisit =
  | { kind: "score"; darts: Dart[]; score: number }      // 3 darts, leg continues
  | { kind: "bust"; darts: Dart[] }                       // 1–3 darts, visit scores 0
  | { kind: "checkout"; darts: Dart[]; score: number };   // 1–3 darts, leg won

throwVisit(remaining: number, level: BotLevel, rng = Math.random): BotVisit
```

For each of up to 3 darts: aim (strategy) → sample (gaussian, σ for the level) → score (board) → apply the rules (D5). The `BotVisit` maps directly onto D7's `applyVisit` outcome.

### Difficulty levels

Targets: match average 25 to 120 and checkout rate 10% to 45%, evenly spaced. `ui/scripts/calibrate-bot.ts` (`npm run calibrate:bot`, about 1 minute) solves each level in two steps, by bisection on seeded random numbers:

1. **Finishing σ<sub>x</sub>**: darts aimed at D16 hit `targetCheckout` of the time (every double is the same shape; bull finishes are rare).
2. **Scoring σ<sub>x</sub>**: with that finishing spread, the bot's match average against an opponent of the same level (who throw first in alternate legs, each leg ending when either checks out) is `targetAverage`.

The values are in `ui/src/lib/bot/levels.ts`. A unit test re-runs a smaller seeded simulation and checks every level is within ±3 of its target average and ±3 points of its target checkout rate, and that averages increase with level.

Calibration result (2026-12-08; 20 000 legs of 501 per level):

| Level | Label | Target avg / checkout | Scoring σ<sub>x</sub> (mm) | Finishing σ<sub>x</sub> (mm) | Match avg (same-level opponent) | Avg alone | Darts/leg alone | Checkout % | 180s/leg | Busts/leg |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Novice | 25 / 10% | 59.4 | 21.4 | 25.1 | 21.4 | 70.1 | 9.8 | 0.00 | 4.26 |
| 2 | Beginner | 36 / 14% | 28.7 | 17.4 | 36.1 | 32.5 | 46.3 | 13.7 | 0.00 | 1.53 |
| 3 | Casual | 46 / 18% | 19.4 | 14.6 | 46.1 | 42.1 | 35.7 | 17.6 | 0.00 | 0.75 |
| 4 | Pub player | 57 / 22% | 14.6 | 12.5 | 57.2 | 52.6 | 28.6 | 21.6 | 0.01 | 0.37 |
| 5 | Club player | 67 / 26% | 11.8 | 10.9 | 67.2 | 62.2 | 24.1 | 25.6 | 0.03 | 0.20 |
| 6 | County | 78 / 29% | 9.3 | 9.8 | 78.3 | 72.4 | 20.7 | 28.4 | 0.07 | 0.13 |
| 7 | Elite amateur | 88 / 33% | 7.6 | 8.7 | 88.1 | 81.7 | 18.4 | 32.5 | 0.12 | 0.08 |
| 8 | Tour card | 99 / 37% | 6.0 | 7.7 | 99.0 | 91.8 | 16.4 | 36.6 | 0.22 | 0.05 |
| 9 | World class | 109 / 41% | 4.8 | 6.9 | 109.5 | 101.6 | 14.8 | 40.2 | 0.36 | 0.03 |
| 10 | Legend | 120 / 45% | 3.9 | 6.2 | 119.8 | 111.3 | 13.5 | 44.1 | 0.55 | 0.02 |

What a player sees depends a little on their own standard (6 000 legs each; the bot's match average):

| Bot | vs level 1 | vs level 3 | vs level 5 | vs level 8 | vs level 10 |
|---|---|---|---|---|---|
| Level 1 | 25 | 29 | 29 | 29 | 29 |
| Level 3 | 43 | 46 | 49 | 51 | 51 |
| Level 5 | 62 | 64 | 67 | 72 | 73 |
| Level 8 | 92 | 92 | 93 | 99 | 103 |
| Level 10 | 111 | 111 | 112 | 115 | 119 |

A single short match is still noisy: one leg is only 5–20 of the bot's visits.
## UI changes

### `ui/src/components/game-setup-wizard.tsx`

- New state `mode: "bot" | "local" | null` and `botLevel: number` (default 3). `MAX_STEPS = 4`.
- Step 1 **Choose opponent**: two large buttons, "Play against bot" (Bot icon) and "Local 2 player game" (Users icon). Choosing one sets the mode and moves on; Next is disabled until one is chosen.
- Step 2: **Bot level** (D2) for bot, **Player names** (today's step 1) for local. The on-screen keyboard is only ever shown on the names step.
- Steps 3–4: starting score, legs: unchanged.
- `onSetupComplete` gets `player2Name` / `player2Subject` from the mode: `Bot (Level n)` / `bot:n`, or the typed name / `user2_subject` as today.
- Step descriptions follow the mode ("Step 2 of 4: Choose Bot Level").

### `ui/src/lib/bot/` (new)

**Done:** `board.ts`, `gaussian.ts`, `rng.ts` (mulberry32), `strategy.ts` (checkout routes are found by search rather than a hand-typed chart, see below), `levels.ts` (level → σ, label, target), `bot.ts` (`throwVisit`, `Skill`), `simulate.ts` (used by calibration and the level test), `bot.test.ts`; plus `ui/scripts/calibrate-bot.ts` and `ui/vitest.calibrate.config.ts` (`npm run calibrate:bot`; not bundled, not part of `npm test`). **To do:** `index.ts` exporting `isBotSubject`, `botLevelOf(subject)`, `throwVisit`.

### `ui/src/lib/visit.ts` (new)

`applyVisit(match, player, outcome)` extracted from `submitScore` / `handleCheckoutDartsSelected` (D7): darts thrown, 100+/140+/180 counts, score entries, turn change, legs won, next leg starter. Leg/match completion (`finalizeWinner`: best leg, highest checkout, `COMPLETED`, save) stays in the hook but takes its inputs from the outcome. Unit-tested on its own, which also covers today's human path.

The refactor also fixes today's bust counting (D13): only visits that score count towards 100+/140+/180. Whether a checkout visit counts is [open question 6](#open-questions).

### `ui/src/hooks/use-game.ts`

- `isBotMatch` / `botLevel` derived from `matchData.challengedUserMatchState.subject`.
- `isBotTurn = isBotMatch && currentPlayer === "player2" && !winner && !matchWinner`.
- An effect on `isBotTurn` (and the match) runs the bot: after a 500 ms timer, `throwVisit(...)`, then `applyVisit` with the outcome (and `finalizeWinner` on a checkout), and keeps the darts in `botDarts` for the display. Cleanup cancels the timer (D8, D9). Guarded so React Strict Mode's double effect run can't throw two visits.
- `submitScore`, `handleNumberPress`, `toggleEdit` ignore input while `isBotTurn`; `toggleEdit` ignores the bot's rows (D10).
- Restore: no change needed beyond the effect above picking up a restored bot turn.

### `ui/src/components/game-board.tsx`, `numpad.tsx`, `scoreboard.tsx`, `score-history.tsx`

- Numpad disabled during the bot's turn; "Throwing…" shows above it, and the bot's scoreboard panel flashes gently.
- Scoreboard shows the bot's name and a small bot icon / level badge in place of a flag.
- Score history: bot rows not tappable.

### `match-winner-dialog.tsx`, `match-stats.tsx`

No logic change: they already render player 2 by name. Copy check only ("Bot (Level 7) wins the match!").

## Testing

### Unit (Vitest, `ui/`)

- **board**: known points → segments (centre → Bull; (0, 103) → T20; (0, 166) → D20; boundaries of each ring; every segment's angle; off-board → 0).
- **gaussian**: with a seeded RNG, the sample mean and standard deviation over 100 000 draws are within tolerance of aim and σ; σ = 0 always hits the aim.
- **strategy**: every remaining 2–170 with 1, 2, 3 darts left returns a valid target; every route in the table actually adds up and ends on a double; bogey numbers aim to set up.
- **bot.throwVisit**: rules: bust below 0, on 1, and on 0 by a non-double; a checkout reports the darts used; never more than 3 darts; σ = 0 bot checks out 170 in 3 and scores 180 on 501.
- **levels**: seeded simulation per level within ±3 of target; strictly increasing.
- **visit.applyVisit**: the human cases from today's `submitScore` (score, bust, invalid checkout, checkout with darts) give the same match as before the refactor; the same outcomes from the bot give identical state.

### Manual (`docker compose up --build`, phone-sized viewport and desktop)

1. Wizard: both paths, Back from every step, Cancel from step 1; names keyboard only on the local path.
2. Level 1 match: bot is visibly poor, busts and misses doubles; finish a 1-leg match and check the match stats screen and lifetime stats (games played +1).
3. Level 10 match: bot averages ~120 over a best-of-5; bot wins a leg (leg-end save happens; one `updateState`), bot wins the match (winner dialog).
4. Refresh during the bot's turn: the bot throws again; refresh during the human's turn: state as before.
5. Restore on another browser (server copy): still a bot match at the same level.
6. Try to edit a bot visit (nothing happens); edit an own visit (works); numpad does nothing during the bot's turn.
7. Local 2-player match: unchanged behaviour (regression).

## Risks and known limitations

- **Calibration ≠ feel.** A bot that matches a target average can still feel wrong (e.g. too many 180s at level 6, or doubles too easy). Mitigation: the calibration script prints 180s per leg, 140+/100+ rates and checkout %, and we tune σ (or σx/σy) per level by eye before shipping.
- **Timers and React state.** The bot's turn is the one place the app acts without user input; double-firing under Strict Mode or after a restore is the most likely bug. Mitigated by one guarded effect and by applying the whole visit atomically at the end.
- **Refactoring `submitScore`** touches the human path. Mitigated by testing `applyVisit` against today's behaviour before wiring the bot in.

## Out of scope

- Per-dart display on a drawn dartboard (where each dart landed). Easy follow-up: the engine already has the coordinates.
- Adaptive / "rubber-band" difficulty, bot personalities, bull-up for who throws first.
- Separate lifetime stats for bot matches (D12 leaves the door open).
- Bot vs bot, or two humans plus a bot.

## Open questions

Answered 2026-12-08: (1) levels average 25 → 120; (2) σ<sub>y</sub> slightly taller than σ<sub>x</sub> (1.2×); (3) weaker levels only throw worse; (4) busts never count towards 100+/140+/180 (D13); (5) the bot's whole turn takes 500 ms, later changed to 1000 ms (D8).

Answered 2026-12-08: (6) checkout visits count towards 100+/140+/180 like any other scoring visit (`applyVisit`). Previously a human's winning visit never counted.

## Implementation notes

- `ui/src/lib/visit.ts`: `applyVisit` and `hasWonMatch`, used by both the keypad and the bot. Best leg and highest checkout moved here from `finalizeWinner`. `score-edit.ts` now shares its 100+/140+/180 `bucket`.
- `ui/src/lib/bot/index.ts`: `botSubject`, `botName`, `botLevelOf`.
- `use-game.ts`: `playVisit` applies any visit; the bot's turn is one `setTimeout` (1000 ms) per visit, keyed on match, legs played and the bot's visit count, calling the latest `playBotVisit` through a ref. Returns `isBotMatch`, `isBotTurn`. `currentPlayer`/`legStarter` are now typed `Player`, and `gameConfig` includes `player2Subject`: this fixed the three type errors that were already in `page.tsx` and `use-game.ts`.
- The scoreboard panels no longer fade their colour when the turn changes (found in play-testing, 2026-12-08). The fade's `duration-300` first ran the bot's 1 s flash at 300 ms (`tailwindcss-animate` makes it set `animation-duration` too); then, for ~280 ms at the start of each bot turn, the user's panel was still half-blue while the bot's was flashing, which looked like the highlight flashing back to the user.
- UI: `bot-throw.tsx` (new) shows "Throwing…" left of the match menu during the bot's turn (showing each dart it hit was tried and removed as unnecessary); the bot's next row in the history pulses `…`; the bot's rows aren't tappable; Bot icon on the scoreboard. The wizard has the opponent step (tapping a choice moves on) and a vertical list of the 10 levels, each row showing level, name and target average.

## Effort and complexity assessment

### Complexity score: **38 / 100**

Browser-only, no infrastructure, no schema or backend change, and the state machinery (storage, leg-end saves, restore) already exists and is reused unchanged. The work is a self-contained, very testable math module plus a moderate UI change. What keeps it off the bottom of the scale: the `submitScore` refactor touches the existing human path; the bot's timed turn is the first non-user-driven state change in the hook; and making the difficulty *feel* right is iterative tuning, not just code.

| Phase | Complexity | Notes |
|---|---|---|
| Math engine: board, Gaussian, RNG | Low | Well-defined geometry and Box–Muller; easy to test exhaustively. |
| Strategy + checkout route table | Low–medium | Mostly data; the test that every route sums and ends on a double catches mistakes. |
| Calibration script + level table | Medium | Simple code; the time goes into agreeing targets and tuning feel. |
| `applyVisit` refactor | Medium | Must not change the human path; tests first. |
| Hook: bot turn, timers, guards | Medium | Strict Mode, restore and cancellation edge cases. |
| Wizard + board/numpad/history UI | Low–medium | New first step and level step; disabled states; display of the bot's darts. |
