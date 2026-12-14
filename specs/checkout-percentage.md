# Spec: Checkout percentage

**Status:** Built 2026-12-11 (match-engine, match-completion-service, ui). Decided with the user: a deliberate split isn't a dart at a double (D1), 0 is offered when possible (D3), checkouts are asked unless certain (D4), busts are asked (D5), and corrections don't chain dialogs (D9).

## Goal

Show each player's **checkout %** in N01 matches: doubles hit ÷ darts thrown at a double.

- **Match stats** (`MatchStats`): a "Checkout %" row for both players, bots included, with the higher one highlighted as the other rows do. Shown as **"33.3% (2/6)"**: hits over darts at a double.
- **Lifetime stats** (`LifetimeStatsPage`): the same row for the signed-in player. It shows "-" until they have thrown a dart at a double.
- **Asking the marker:** after a visit that doesn't win the leg, if the darts thrown at a double can't be worked out from the score, ask **"How many darts missed at a double?"**. Offer only the counts the maths allows. When only one count is possible (e.g. 40 left, scored 0: 3 darts), record it without asking.
- **Checkouts:** after the darts used, the same question is asked, unless the answer is certain (e.g. 170, or 80 in 2 darts) (D4).

## Current state

- A visit is entered as one number (`submitScore` → `judgeEntry` → `applyVisit`); a checkout first opens `CheckoutDartsDialog` for the darts used (1–3, from `checkoutDartCounts`).
- Match totals live on `UserMatchState` (`totalMatchScore`, `firstNineScore`…), kept up to date by `applyVisit` and adjusted by `editVisit` (`ui/src/lib/score-edit.ts`). A leg's visits (`scores`) are cleared when the next leg starts, so anything per match must be a running total.
- Every finished leg is recorded in `legs` (`Leg`: starter, winner, checkout darts, each side's visit scores). match-engine's plausibility rules (`match-rules.ts`) add the legs up against the totals at each leg end.
- Lifetime stats are a map on the user item, summed by match-completion-service (`applyMatchStats`) and read by match-engine for `GET /user/me/lifetimeStats`. Missing fields read as 0.
- Bot visits come from `throwVisit` as individual darts, so a bot's darts at a double are known exactly.

## Decisions

| # | Decision | Notes |
|---|---|---|
| D1 | **A dart is "at a double" when the player went for a double with it.** Checkout % = doubles hit ÷ darts at a double. Only a dart thrown with a one-dart finish left (an even number from 2 to 40, or 50) can be one. Such a dart **may instead have been aimed at a deliberate split** (18 → S10 → D4), whatever it hit: aimed at S10 it can land on T10 (a bust), S15 (leaves 3) or off the board (0). So it **is certainly one only with 2 left**, where no split is possible; the dart that checks out certainly was one. Otherwise only the marker knows. | Changed after the user's example: from 18, a player may split with S10 to leave D4. The usual app definition (every dart thrown with a finish left) would count that split as a dart at a double. Changed again on 2026-12-14 after the user's second example: from 18, aiming at S10 and hitting T10 busts without a dart at a double. The first version took a dart that scored 0, left an odd number, busted or left more than 40 as a certain miss at the double, which that example disproves. |
| D2 | **The possible counts come from the maths:** every sequence of darts that could make the visit is worked out (0, singles 1–20, doubles, trebles, 25, bull; the visit ends early on a bust or checkout). Each sequence gives a range: its certain darts at a double up to those plus its possible splits. The marker is offered the **overall min to max**. If min = max it's recorded without asking, and if max = 0 (e.g. 170 left) nothing is asked. | A pure function in a new `ui/src/lib/doubles.ts`, `dartsAtDoubleRange(left, outcome)`, precomputed or memoised (62³ sequences at most). The checked examples are below. |
| D3 | **0 is offered when the maths allows it** (decided with the user). From 80, a score of 60 offers **0, 1, 2**. | 0 happens in practice when a player sets up rather than going for the double. |
| D4 | **Checkouts are asked too, unless certain** (decided with the user). After the darts used, the checkout dialog asks "How many darts missed at a double?" (darts at a double − 1), offering only what the maths allows. 18 in 2 darts offers 0 or 1 missed, and 40 in 3 offers 0, 1 or 2. 170, 121 in 3 darts and 80 in 2 can only be 1 dart at a double, so nothing more is asked. From 2, 3 darts can only be 2 missed. | The user first chose to assume the most darts, then changed their mind: a split (18 → S10 → D4) would count as a miss. As built, the question is the same "Darts at a double" dialog, shown after the checkout dialog and only when needed. Cancelling either takes back the checkout, as today. |
| D5 | **Busts are asked the same way** (decided with the user), over the sequences that bust (the darts up to and including the bust dart). From 32 a bust offers 0–3; from 100, 0–2. A bust entered as "no checkout" (a bogey number) is a bust like any other. **A 0 may be either a bust or a score of 0** (markers often type a bust as 0), so a typed 0 is offered the range of both, as a corrected 0 is (`storedVisitRange`). | The marker types a bust as a score; what they typed doesn't change which sequences are possible. |
| D6 | **The question blocks the next entry, like the checkout dialog.** The visit is applied only when it's answered. Cancel takes back the visit, as cancelling the checkout dialog does. It isn't stored: a refresh with the question open loses the visit, as it does for a pending checkout today. | Keeps one rule: a visit is applied once, with everything it needs. The bot can't start its turn while the question is open, because it is still the human's turn. |
| D7 | **Bots are never asked:** their darts at a double are counted from their actual darts (`throwVisit`'s `darts`). The bot's match row is exact. Lifetime stats stay the initiator's only. | |
| D8 | **Stored per visit and as match totals.** `RoundScore` gains `dartsAtDouble` (0–3). `UserMatchState` gains `dartsAtDouble` and `doublesHit` running totals. `Leg` gains `dartsAtDouble: { initiator, challenged }`, optional so legs saved before the release still parse. | Per visit so corrections can adjust the totals (D9). Totals because a leg's visits are cleared. Per leg so match-engine can add them up against the totals (D11), and a later game-history change could show it per match. `doublesHit` is its own counter rather than `legsWon`, so that legs won before the release don't count as hits without attempts (D13). |
| D9 | **Corrections never chain dialogs** (decided with the user): `editVisit` recomputes the range for the corrected visit and asks again only if it is ambiguous. Later visits of that player whose range no longer contains their recorded count are moved to the nearest count in range, without asking. A correction to a checkout (`fix/correct-visit-to-checkout`) goes through the checkout dialog like any checkout (D4), and the leg it rewinds to drops the discarded visits' darts at a double. | Asking about every later visit after one correction would be a chain of dialogs for a marker's slip. Clamping keeps the totals possible, which the plausibility rules need. |
| D10 | **Lifetime: two new fields in the `lifetimeStats` map**, `dartsAtDouble` and `doublesHit`, summed by match-completion-service. The UI works out the percentage. | Same attribute, so no table or IAM change (as first 9, D5 there). |
| D11 | **New plausibility rules in match-engine:** per player, `0 ≤ doublesHit ≤ legsWon`, `doublesHit ≤ dartsAtDouble ≤ totalMatchDartsThrown`; per leg recorded with the fields, the winner has 1 to 3 × visits darts at a double and the loser 0 to 3 × visits; the legs' sums equal the totals at each leg end. Only upper bounds where old data is 0. The UI checks each visit against D2's maths. The server doesn't: it would need the same enumeration, and these bounds already cap what a tampered save can claim. | `match-requests.contract.test.ts` plays simulated matches (bots, and markers' answers and corrections picked at random from the allowed ranges) through the rules. |
| D12 | **Rollout: backend first** (match-engine, then match-completion-service), then the UI. | As first 9 (D9 there): the backend drops unknown keys, and the UI's strict restore schema would reject a response without the fields. |
| D13 | **No backfill. In-progress matches stored at release get 0s** (`match-storage.ts` defaults), and their legs recorded before release have no per-leg fields, so D11's leg rules skip them. | Their checkout % covers only legs played after the update. The lifetime row is "-" until a dart at a double is recorded. |
| D14 | **The game history's match stats show checkout % too** (added at the user's request), added up in the UI from the legs the history keeps (D8): darts at a double from each leg, a double hit for each leg won. Legs from before the release have no counts and are left out; a match with none shows no row. **Not in scope:** checkout % in the history list; per-double stats; a setting to stop being asked. | No backend change: the legs already carry the counts. If the question proves tiresome, a setting would be the next step. |

### Worked examples (checked by brute force)

| Score left | Visit | Darts at a double | Asked? |
|---|---|---|---|
| 80 | scored 60 | 0–2 | Yes: 0, 1 or 2 missed |
| 100 | scored 60 | 0–2 | Yes |
| 40 | scored 20 | 0–3 | Yes (S4, S8, S8 is three splits) |
| 18 | scored 10 | 0–3 | Yes |
| 40 | scored 0 | 0–3 | Yes: a 0 may be a bust typed as 0 (D5), so it allows both, on entry as on a correction; any dart may have been aimed at a split |
| 6 | scored 0 | 0–3 | Yes: D19 with the first dart busts, aimed at D3 or at a split |
| 18 | bust | 0–3 | Yes: aiming at S10 (to leave D4) and hitting T10 busts with no dart at a double |
| 2 | scored 0 | 1–3 | Yes: from 2 there's no split, but a 0 may be a bust marked as 0 (S1, or any score, with the first dart), so 1, 2 or 3 |
| 301 | scored 0 | 0 | No |
| 170 | scored 60 | 0 | No |
| 32 | bust | 0–3 | Yes |
| 100 | bust | 0–2 | Yes |
| 40 | checkout, 1 dart | 1 | No |
| 18 | checkout, 2 darts | 1–2 | Yes: 0 or 1 missed (S10, D4 is 0) |
| 40 | checkout, 3 darts | 1–3 | Yes: 0, 1 or 2 missed |
| 80 | checkout, 2 darts | 1 | No |
| 80 | checkout, 3 darts | 1–2 | Yes: 0 or 1 missed |
| 121 or 170 | checkout, 3 darts | 1 | No |
| 50 | checkout, 2 darts | 1–2 | Yes |
| 2 | checkout, 3 darts | 3 | No: 2 missed recorded (from 2 nothing can split) |

## Changes

| Area | File | Change |
|---|---|---|
| UI | `ui/src/lib/doubles.ts` (new) | `isOneDartFinish`, `dartsAtDoubleRange(left, outcome)` (D1, D2, D4, D5), `botDartsAtDouble(left, darts)` (D7). |
| UI | `ui/src/lib/types.ts` | `dartsAtDouble` on `RoundScore`; `dartsAtDouble`, `doublesHit` on `UserMatchState` and `LifetimeStats` (plus `checkoutPercentage`); per-leg fields on `Leg`. |
| UI | `ui/src/lib/visit.ts` | `VisitOutcome` carries `dartsAtDouble`; `applyVisit` adds to the totals, the visit and the leg record. |
| UI | `ui/src/lib/score-edit.ts` | Adjust totals on a correction; clamp later visits; checkout corrections drop the discarded visits' counts (D9). |
| UI | `ui/src/hooks/use-game.ts` | A pending "darts at a double" question between entry and `playVisit` (D6), also after the checkout dialog (D4); bot visits counted (D7); `checkoutPercentages` alongside the averages. |
| UI | `ui/src/components/doubles-missed-dialog.tsx` (new) | The question, after a visit or after the checkout dialog. |
| UI | `ui/src/components/match-stats.tsx`, `lifetime-stats-page.tsx`, `ui/src/app/page.tsx` | "Checkout %" rows. |
| UI | `ui/src/lib/match-storage.ts`, `match-requests.ts`, `match-responses.ts`, `ui/src/test/fake-match-engine.ts` | Schema fields with 0 defaults (D13); new matches start at 0; lifetime fields read. |
| match-engine | `src/match-state.ts`, `src/match-service.ts`, `src/match-rules.ts`, `src/user-repository.ts` | Schema fields (per visit, per player, per leg), new matches at 0, D11 rules, lifetime fields returned. |
| match-completion | `src/match-state.ts`, `src/match-completion.ts` | Fields read; `applyMatchStats` adds them (D10). |
| Fixtures | `match-engine/events/*.json`, `test/fixtures/*.json`, `match-completion-service/events/*.json`, `test/fixtures/*.json` | Add the fields. |

## Tests

- **Unit:** `doubles.test.ts` (the worked examples above; every visit kind; splits; the boundaries 2, 40, 41, 50, 51, 170; bots; and every score, bust and checkout from a spread of starting scores checked against an independent three-nested-loops reference), `visit.test.ts`, `score-edit.test.ts` (corrections and clamping, checkout corrections), `use-game.test.tsx` (asked when ambiguous, recorded silently otherwise, cancel takes the visit back, bot never asked, the question after a checkout only when uncertain), dialog component tests, `match-stats` / `lifetime-stats-page` tests, `match-rules.test.ts`, `match-completion.test.ts`, `user-requests.test.ts`, repository contract tests.
- **Contract:** `match-requests.contract.test.ts` (simulated matches with random answers and corrections pass D11) and `match-responses.contract.test.ts` (lifetime fields round-trip).
- **Mutation:** `doubles.ts` joins the UI's Stryker `mutate` list; `visit.ts`, `score-edit.ts`, `match-rules.ts`, `match-completion.ts` stay at 100%.
- **E2E:** Playwright match spec answers the question and checks the "Checkout %" row; stack e2e checks the lifetime row after a completed match.

## Complexity: 60 / 100

The storage and totals follow first 9 average (35/100) closely: the same three services, stored shapes, rollout order and defaults. What makes it harder:

- **A new step in score entry.** Every visit near a finish may now stop for a question, so `submitScore`, the checkout dialog, the bot's turn and cancel all change. `use-game.ts` is the most delicate file in the UI.
- **The maths (D1, D2).** Enumerating the possible darts, including early busts, checkouts and possible splits, is small but easy to get subtly wrong. It needs exhaustive tests and 100% mutation coverage.
- **Corrections (D9).** A correction can change the possible range of the corrected visit and every later one, and it interacts with the new correction-to-checkout flow.
- **Anti-cheat (D11)** over per-visit, per-leg and per-match fields, which must accept every real game, including matches that were in progress at release.

Roughly 35 files, with the real work in `doubles.ts`, `use-game.ts`, `score-edit.ts` and `match-rules.ts`.
