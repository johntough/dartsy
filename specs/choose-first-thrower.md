# Spec: Choose who throws first

**Status:** Implemented 2026-12-11. Unit tests (245, coverage thresholds met), mutation tests on `visit.ts` (100%), typecheck, lint and Playwright (24) pass. Manual device check not yet done.

## Goal

When a match has just started, either player can be made to throw first: tap that player's panel (name and score) on the scoreboard. A dialog titled "**Game on!**" reads "**[name] to throw first**", with **Cancel** and a green **Confirm**, styled like the match menu's End game confirmation. On Confirm, that player's panel is highlighted and shows the target icon. Against a bot, choosing the bot makes it throw first, a second later.

Once the first visit is thrown (or a leg won), it can't be changed: throwing first alternates each leg, as before.

## Decisions

| # | Decision | Notes |
|---|---|---|
| D1 | **Only the player not throwing first can be tapped.** | The other one already throws first; tapping it would do nothing. |
| D2 | **"Begun" = any visit in the current leg, or any leg won** (`hasMatchBegun`, `ui/src/lib/visit.ts`). | A won leg clears both players' visits, so legs won is checked too. |
| D3 | **Not while the bot is throwing.** | Once the bot throws first, its visit lands a second later, so it can't be changed back. The dialog is the safeguard. |
| D4 | **UI-only: the choice sets `currentLegStarterPlayerSubject` and `currentTurnPlayerSubject` in the match data.** | match-engine stores both as given and checks neither, so no backend change. The match is stored in the browser as usual, so the choice survives a refresh. `POST /match/local/configure` still sends player 1 (the server's copy is replaced at the first leg-end save). |
| D5 | **A transparent button over the whole panel**, labelled "Make [name] throw first". | Valid HTML (a `<button>` can't contain the panel's block elements), tappable anywhere on the panel, reachable with the keyboard. |
| D6 | **A score typed but not entered is cleared on a change.** | It was typed for the other player. |

## Changes

| File | Change |
|---|---|
| `ui/src/lib/visit.ts` | `hasMatchBegun`, `withFirstThrower`. |
| `ui/src/hooks/use-game.ts` | `canChooseFirstThrower`, `chooseFirstThrower`. |
| `ui/src/components/first-thrower-dialog.tsx` | New: the confirm dialog. |
| `ui/src/components/scoreboard.tsx` | `onChooseFirstThrower`: the overlay button and the dialog. The target icon's label is now "Throws first this leg". |
| `ui/src/components/game-board.tsx`, `ui/src/app/page.tsx` | Pass `onChooseFirstThrower` through, only while it can be changed. |
| Tests | `visit.test.ts`, `use-game.test.tsx`, `page.test.tsx`. |
