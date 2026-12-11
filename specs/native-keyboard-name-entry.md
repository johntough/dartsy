# Spec: Native keyboard for name entry

**Status:** Implemented 2026-12-11. Unit tests (237, coverage thresholds met), typecheck, lint and Playwright (24, on Pixel 7, iPhone 15 and iPad emulation) pass. Manual device check not yet done. Q1 and Q2 answered as recommended. Complexity **15 / 100**.

## Goal

Typing a name should use the device's own keyboard:

- **Desktop / laptop:** no keyboard appears on screen; the user types on the physical keyboard.
- **Mobile / tablet:** the operating system's native keyboard opens when the field is tapped.

Applies to the two places a name is typed:

1. **Profile page:** "Player Name" (`ui/src/components/profile-page.tsx`).
2. **Game setup, local 2-player game:** "Player 2" (`ui/src/components/game-setup-wizard.tsx`, step 2). Player 1 stays read-only (it is the profile name).

## Today

Both fields are deliberately locked to the in-app `OnScreenKeyboard` (`ui/src/components/on-screen-keyboard.tsx`):

- `inputMode="none"` stops the native keyboard opening on touch devices.
- `onChange={() => {}}` throws away physical keystrokes, so on a laptop you **can't type at all**: you must click the on-screen keys.
- Focusing the field opens the on-screen QWERTY panel at the bottom of the screen; a `useEffect` scrolls the field above it.
- Only `a–z`, `A–Z` and space can be entered.

## Decisions

| # | Decision | Notes |
|---|---|---|
| D1 | **Use a plain, controlled `<input>` and let the browser decide which keyboard to show. No device detection.** | Browsers already behave exactly as required: a focused text input opens the native keyboard on phones and tablets and opens nothing on a desktop. Sniffing the user agent, `pointer: coarse` or `maxTouchPoints` would be redundant and wrong on edge cases (iPad reporting as a Mac, touch-screen laptops, a tablet with a Bluetooth keyboard, where the OS itself correctly hides its keyboard). |
| D2 | **Delete `OnScreenKeyboard` and its wiring.** | No remaining caller. Removes `isKeyboardVisible`, `activeInput`, the scroll-into-view effects and the key handlers from both components. |
| D3 | **Input attributes on both name fields:** `type="text"`, `autoComplete="off"`, `autoCapitalize="words"`, `autoCorrect="off"`, `spellCheck={false}`, `enterKeyHint` (`"done"` on profile, `"next"` in the wizard), `maxLength={24}`. | `autoCapitalize="words"` gives "Bob Smith" on mobile without Shift. `autoCorrect`/`spellCheck` off stop names being "corrected". Font size is already `text-2xl` (> 16 px), so iOS won't zoom on focus. |
| D4 | **Enter / Return key:** on the profile it submits the form (native `<form>` behaviour, already there). In the wizard it does what "Next" does when Next is enabled. | Wizard step 2 isn't a `<form>`: handle `onKeyDown` Enter → `handleNext()` if `!isNextDisabled`. Replaces the old on-screen Enter, which moved focus / closed the panel. |
| D5 | **Names are trimmed when saved / when the match starts; an all-whitespace name counts as empty.** | Physical and native keyboards can type leading/trailing spaces. `isNextDisabled` / `isStartGameDisabled` use `name.trim()`; on the profile, Save Profile is disabled while the trimmed name is empty (it used to allow saving an empty name), and `onSave` now receives the trimmed profile. |
| D6 | **Any characters are allowed (digits, accents, apostrophes, emoji), capped at 24.** | The on-screen keyboard only offered letters and space, but nothing downstream restricts names (no zod or backend length/charset rule was found), React escapes output, and the CSP is enforced. 24 keeps the scoreboard layout intact; check the longest name on the scoreboard on a phone (see Testing). **Open question Q1.** |
| D7 | **Clear (×) buttons stay.** | After clearing, focus returns to the input so the user can type straight away. |
| D8 | **Layout with the native keyboard open is left to the browser.** | The pages are `h-[100dvh]`; the browser scrolls the focused field into view itself. Optional follow-up, not in scope: `viewport.interactiveWidget = "resizes-content"` in `layout.tsx` so Android keeps the wizard's Next button above the keyboard (iOS ignores it). **Open question Q2.** |

## Changes

| File | Change |
|---|---|
| `ui/src/components/on-screen-keyboard.tsx` | Deleted. |
| `ui/src/lib/name-input.ts` | New: the shared D3 attributes and `NAME_MAX_LENGTH`. |
| `ui/src/app/page.tsx` | `handleProfileSave` saves the profile `ProfilePage` passes it (trimmed). |
| `ui/e2e/browser.ts`, `ui/e2e/match.spec.ts` | `startMatch` can type player 2's name and press Enter; the first match test does. |
| `ui/src/components/profile-page.tsx` | Real `onChange` updating `profile.name`; drop `inputMode="none"`, keyboard state, effect and handlers; D3 attributes; trim on save (D5). |
| `ui/src/components/game-setup-wizard.tsx` | Same for Player 2; Enter → Next (D4); trimmed checks and trimmed `player2Name` in the config passed to `onSetupComplete` (D5). Player 1 loses `inputMode="none"` (it is `disabled`, so irrelevant). |
| `ui/src/components/game-setup-wizard.test.tsx` | Replace on-screen-key clicks with `userEvent.type(...)`; Enter advances a step; whitespace-only name keeps Next disabled; name is trimmed in `onSetupComplete`; delete "closes the keyboard when asked". |
| `ui/src/app/page.test.tsx` | Profile test types with `userEvent.type` / `{Backspace}`; drop the Close Keyboard assertions; assert trimming. |

No backend, schema, infra or CI change. Not in the Stryker `mutate` list, so no mutation-test change. Per-file coverage thresholds (`vitest.config.ts`) must still pass; removing code should raise coverage, not lower it.

## Testing

- **Unit (vitest, happy-dom):** as above. Happy-dom can't show which keyboard a device opens; the tests assert the field has no `inputmode="none"` and accepts typed input, which is what lets the native keyboard open.
- **Playwright (`ui/e2e`):** add one step to `match.spec.ts` (or the setup flow it already drives) that fills Player 2 with `page.fill` and starts a match; add a mobile-emulated project run (`devices["iPhone 15"]`) only if cheap. Accessibility spec should still pass (labels unchanged).
- **Manual, before merge:** laptop (Chrome, Safari): click field → nothing pops up, typing works, Enter advances/saves. iPhone and Android phone, iPad: tap field → native keyboard, auto-capitalised, Next/Save reachable, longest (24-char) name fits on the scoreboard.

## Open questions

- **Q1:** Is 24 characters the right cap, and should names be restricted to letters, spaces, `'` and `-`? **Answered: 24, no charset restriction.**
- **Q2:** Include the Android `interactiveWidget` viewport tweak now, or only if the Next button is hidden in manual testing? **Answered: only if needed.**

## Complexity: 15 / 100

Two components get simpler and one component is deleted; the only new behaviour is Enter-to-Next, trimming and a length cap. Most of the effort is rewriting the three unit tests that click on-screen keys and doing the manual device check. Risk is low: no device detection, no backend change, and the browser's default behaviour is exactly what's wanted.
