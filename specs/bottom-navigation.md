# Spec: Bottom navigation

**Status:** Implemented 2026-12-16 on branch `feat/bottom-nav`, from `feat/tournaments`. UI only: no backend change and nothing to deploy by hand. Unit tests, coverage, typecheck and lint pass. `lib/tabs.ts` mutation score is 100%. Playwright passes on all three devices except one existing failure: axe's colour-contrast check on the match screen in WebKit (iPhone, iPad) catches the score mid fade-in. It was found, and failed the same way, before this branch. The full-stack Playwright test wasn't run locally, because the dev stack was using its ports.

Decided with the user: four tabs, **Play, Practice, Tournaments, Stats**, each a route of its own so Back and links behave as in a native app. Play, the home screen, has the logo, title and tagline, a resume card, New Match and three stat tiles.

## Goal

The app is moved around the way a native phone or tablet app is: a bar along the bottom with a tab for each section, always in reach of a thumb. The browser's Back and the phone's back gesture work throughout. Any screen can be linked to or refreshed.

## Before

`src/app/page.tsx` was one route showing one screen at a time from state: home, setup, the match, Round the Board, the history menu, both histories, lifetime stats, the profile, the tournament menu, the list, a venue and the wizard. The header held the profile, Lifetime Stats, History and Logout. Back was an `onBack` per screen. The browser's Back left the app. A tournament's page was its own route, so moving between it and the list was a full page load (`lib/navigate.ts`).

## Decisions

| # | Decision | Notes |
|---|---|---|
| D1 | **Four tabs: Play (`/`), Practice (`/practice`), Tournaments (`/tournaments`), Stats (`/stats`).** | Labelled with an icon and a word. Links (`<a href>`), not ARIA tabs: each opens a page. The tab showing has `aria-current="page"`. |
| D2 | **Every screen is a route** under `src/app/(app)/`, whose layout holds the app's state (`components/app-provider.tsx`). | The layout stays as routes change, so the match, the Round the Board game and the signed-in player carry over. |
| D3 | **Screens within a tab are routes under it:** `/stats/matches`, `/stats/round-the-board`, `/stats/lifetime`, `/tournaments/venue?key=&name=`, and a tournament's own page `/tournament?id=` (its shared link, unchanged) under Tournaments. | They show the bar, with their tab current. |
| D4 | **Full-screen tasks have no header or bar:** `/new-match`, `/match`, `/practice/round-the-board`, `/tournaments/new`, `/profile`. | A task is finished or left, never somewhere a tab returns to. |
| D5 | **A tab returns to where it was; tapping the tab showing goes to its start.** | As native tab bars do. Kept per session, in the layout (`lib/tabs.ts`). **Except Stats, whose button always opens its menu** (2026-12-17): its screens are opened from other tabs too (Play's tiles, Round the Board's View History), so Stats returned to one of those, and its Back left Stats. |
| D6 | **Back is the browser's.** The in-app Back buttons go back too, but on the first screen the app opened (a link or a refresh) there's nothing in the app to go back to, so they go to their tab's start in this screen's place. | `useApp().back(fallback)`. |
| D7 | **A screen that replaces itself does so in the history:** the setup by its match, the wizard by its draw. | Back from the match goes to Play, not to a finished setup. |
| D8 | **Play:** the logo, "Welcome to Dartsy" and the tagline "The ultimate darts scoring app.", as the old home screen had them, then a card to resume the match (or see a won match's stats), a card to resume Round the Board (or save a finished game that wasn't saved), **New Match**, and three tiles: 3-dart average, checkout % and 180s, each opening Lifetime Stats. | Lifetime stats are loaded each time Play or Lifetime Stats is shown. A restored match is offered on Play rather than opened straight away. |
| D9 | **The header keeps the player's name (to the profile) and Logout** (Login when signed out). Lifetime Stats and both histories move to the Stats tab, whose first screen is a menu of three, each a screen of its own with Back: **Match History** (formerly Game History), **Round The Board History** and **Lifetime Stats**. | Round the Board's history was first under Practice; it moved to Stats so every look back at past games is in one tab, and Practice is for playing. |
| D10 | **Signed out, every route shows the welcome, without the bar.** A tournament's link keeps its own "log in to see the draw" and return-to (tournaments D17). | |
| D11 | **The bar is used on tablets too.** | A side rail for wide screens is left for later. |
| D12 | **`viewport-fit=cover`, and the bar pads itself by `env(safe-area-inset-bottom)`.** | Clear of the iPhone's home indicator. Screens leave room for the bar. |
| D13 | **Labels:** "Tournaments", not "Tournament Play". Round the Board's result has **Done** (back to where it was opened from), not Home, and **View History**, which leaves the game as Done does and opens its history under Stats in the game's place. | One tap from a finished game to compare it with past ones, now the history isn't on Practice. |

## Changes

- `src/app/(app)/`: `layout.tsx` and a `page.tsx` per route, each exporting its screen from `components/`.
- New in `components/`:
  - `app-provider.tsx`: shared state, tab memory, and `open`, `swap` and `back`
  - `bottom-nav.tsx`
  - `tab-screen.tsx`: header, content and bar; `TaskScreen`; `Welcome`
  - Screens: `play-screen.tsx`, `match-screen.tsx`, `new-match-screen.tsx`, `practice-screen.tsx`, `tournaments-screen.tsx`, `tournament-page.tsx`, `stats-screen.tsx`, `profile-screen.tsx`
- `lib/tabs.ts`: the tabs and their rules (mutation-tested).
- `hooks/use-game.ts`: the profile and lifetime-stats toggles are removed. `lifetimeStats` is null until `loadLifetimeStats()`. `isRestoring` is true while a stored match is checked after sign-in, so `/match` waits on a refresh.
- `components/`, changed:
  - `header.tsx`: simplified
  - `lifetime-stats-page.tsx`: a screen of its own under Stats, with Back at the top and bottom, as the histories have
  - `tournament-list.tsx`: Create beside the title, no Back
  - `tournament-screen.tsx`: Back is optional
  - The history and tournament screens fill the space between the header and the bar.
- Removed: `app/page.tsx`, `app/tournament/page.tsx`, `lib/navigate.ts`, `components/history-menu.tsx` and `components/tournament-menu.tsx`.

## Tests

- **`lib/tabs.test.ts`:** the tab rules.
- **`app/app.test.tsx`:** the whole app at its routes, with a fake Next router (`test/fake-router.ts`) whose route changes render in a transition, as Next's do. Covers:
  - the bar, tab memory and Back
  - Play's cards and tiles
  - a refresh on `/match` and `/practice/round-the-board`
  - every earlier whole-app flow
- **`test/routes.test.ts`:** the test's routes match `src/app/(app)`.
- **Playwright:** each spec uses the bar (`openTab`). The accessibility check now covers Play with a match to resume, and Practice.

## Out of scope

- A side navigation rail for tablets in landscape (D11).
- Swipe gestures between tabs.
- Page transitions or animations between routes.
