# Spec: Creation codes (a code to create a tournament or a league season)

**Status:** Agreed 2026-12-27. Built: tournaments (PR 1) and leagues (PR 2). Still to do by hand: rollout step 3. Complexity: **40 / 100**. Agreed with the user in conversation: one code makes **one tournament** or **one season of a league**; the two kinds are separate; a code must be used **within a month**; what it made never ends; and the live viewing Cognito group goes.

## Goal

Tournaments and leagues will be paid for one day. Until then they're free to people the user gives a code to, for proper user testing, and locked to everyone else. Only the user can make codes.

Everything else stays as it is: viewing, following, sharing, scoring, entering results and running what already exists never need a code.

## Decisions

### Codes

| # | Decision | Why |
|---|---|---|
| D1 | **A code is a voucher, not an unlocked account.** It's used up as the tournament or season is created, by whoever enters it. | There's nothing to track or end afterwards. |
| D2 | **Two kinds**, told apart by their first letter: `T-XXXX-XXXX-XXXX` for a tournament, `L-XXXX-XXXX-XXXX` for a league. | A code entered in the wrong place gets a useful message. |
| D3 | **12 random characters** from 32 that can't be mistaken for each other (no `I`, `L`, `O` or `U`). Capitals, spaces and dashes don't matter when it's typed. | 60 random bits, so it can't be guessed, and it can still be read out over the phone. |
| D4 | **It lasts a month from when it's made**, if unused: 31 days. | The user's choice. |
| D5 | **Only a hash is stored**, as for league invitations. The code is shown once, by the script that makes it. A lost code is cancelled and replaced. | Nobody can read codes from the table or the logs. |
| D6 | **Codes live in the tables the services already have:** league codes in `dartsy-leagues`, tournament codes in `dartsy-tournament-scoring`. Partition key `CODES`, sort key `CODE#<hash>`. | Using a code must be in the same transaction as what it creates. No new table or index, so **no `DartsyData` deploy**. |
| D7 | **A used or cancelled code's item is kept**, with when it was used and the ID of what it made. | Shows which testers are active. The items are tiny. |

A code's item: `kind`, `note`, `createdAt`, `validUntil`, then `usedAt` and `usedFor` (a tournament's ID, or a league's and season's), or `cancelledAt`.

### Making codes

| # | Decision | Why |
|---|---|---|
| D8 | **A script (`npm run codes` in `infra`), run by the user with their own AWS credentials:** create (a kind, how many, and a note of who they're for), list, and cancel. It always passes `eu-west-2`. | AWS sign-in is the lock. There's no admin page or route to protect. |
| D9 | **No route creates a code, and each service's role is denied `PutItem`, `BatchWriteItem` and `DeleteItem` on the `CODES` partition.** | A fault in a service can't mint codes. The services need only read a code and mark it used. |
| D10 | `list` shows each code's note, state and what it made, never the code. | It can't: only the hash is stored. |

### Using a code

| # | Decision | Why |
|---|---|---|
| D11 | **Create is still shown to everyone, and starts with the code:** "Creating a tournament needs a code while Dartsy is being tested. It's free." The code is the wizard's first step, and is checked there without being used up. How to ask for a code is under Create on both tabs, as on the welcome page. | Nobody fills in a wizard and is then refused. |
| D12 | **The services enforce it.** Hiding a button isn't enough, as anyone can call the API. | |
| D13 | **Creating and using the code are one transaction:** both happen or neither does. The code must be the right kind, unused, not cancelled and still valid. | A failed attempt never costs a code, and two people can't use one. |
| D14 | **A resent create needs nothing new.** The browser makes the ID, so the services already return what the first attempt made. | A dropped connection doesn't cost a second code. |
| D15 | **A code that fails at the last step** (used or expired since it was checked) returns to the code step, keeping everything entered. | |
| D16 | **Every reason but the wrong kind gives the same message:** "This code can't be used. Check it, or ask for a new one." | It says nothing about which codes exist. |
| D17 | **Checking a code has a tight throttle**: 1 a second, burst 5, as pairing a board has. | On top of D3, guessing is hopeless and costs nothing. |

### Tournaments

| # | Decision | Why |
|---|---|---|
| D18 | **One code, one tournament**, of any size and scoring, **live viewing included**. | |
| D19 | **Deleting a tournament doesn't give the code back.** Its details can still be edited until the draw. | Otherwise one code could run any number, one after another. |

### Leagues

| # | Decision | Why |
|---|---|---|
| D20 | **An iteration is a season.** Creating a league needs a code, which **covers its first season**. | Without one, anyone could make empty leagues and take the good addresses. |
| D21 | **Each later season needs its own code**, entered by any of its administrators. | |
| D22 | A league stores `seasonsAllowed`: 1 when it's created. Creating a season takes 1; with none left it needs a code. **Deleting a draft gives it back.** | A season made by mistake doesn't cost a code. |
| D23 | A season that went live can return to draft only while it has no results (leagues, D13). It can then be deleted, which gives its season back too. | Nothing was played, so nothing was used. |

### Live viewing

| # | Decision | Why |
|---|---|---|
| D24 | **The `dartsy-live-viewing` group is no longer checked.** Draw, scoring & live viewing is open to anyone creating a tournament, with no padlock. | It was temporary, to stop live viewing being abused. The code now limits every tournament. |
| D25 | **What only it used goes too:** `groups` in `shared/src/caller.ts`, the locked option in `choice.tsx`, and groups in the stand-in for Cognito. This replaces R2, D3 and D4 of `tournament-live-viewing`. | |
| D26 | **It's removed in the same PR that makes tournaments need a code, never before it.** The user then deletes the group from the user pool by hand, as it isn't in CDK. | Otherwise live viewing would be open to everyone for a while. |

## API

| Route | Change |
|---|---|
| `POST /tournament-codes/check`, `POST /league-codes/check` | New, signed in. `{ code }` → 204, or 404 if it can't be used. The code is in the body, so it isn't in any URL or access log. |
| `POST /tournaments`, `POST /leagues` | `code` is required. 403 if it can't be used. |
| `POST /leagues/{leagueId}/seasons` | `code` is needed only if the league has no season left. |
| `GET /leagues/{leagueId}` | `manage.seasonsAllowed`, for administrators only. |

## Paying, later

Not designed here, but nothing gets in its way. A purchase can make a code and use it at once, or add to `seasonsAllowed`. Both suit charging per tournament and per season. The code step is where the price would go.

## Existing data

Tournaments and leagues so far are the user's own tests, so they're deleted rather than migrated: everything in `dartsy-tournaments`, `dartsy-tournament-scoring`, `dartsy-venues` and `dartsy-leagues`. **Before any codes are made**, as they're in two of those tables, and only after the user has seen the counts and agreed. Accounts, match history and practice games aren't touched. All four tables should first be checked for point-in-time recovery.

## Tests

- **Unit:** reading a code as typed (case, spaces, dashes, letters it can't have, the wrong kind); used, expired and cancelled; D22's count through creating and deleting seasons.
- **Repository, against DynamoDB Local:** two creates racing for one code, where exactly one wins; a create that fails for another reason leaves its code unused; a resend.
- **Infra:** the services' roles can't put a code (D9); the check routes' throttle.
- **Contract:** the UI's requests against both real handlers.
- **Browser:** creating each with a code; a refused code; one that expires during the wizard, with nothing lost; a second season asking for a code; live viewing with no padlock; accessibility of the code step.
- **Full stack:** codes made by the real script against DynamoDB Local; one code creates one tournament and is then refused.

## Rollout

Codes are enforced as each part ships, so the user makes a few straight afterwards.

1. **Tournaments.** The shared code rules, the script, tournament-service, the wizard's code step, and live viewing opened (D24–D26).
2. **Leagues.** league-service and both league wizards.
3. **By hand:** wipe the test data, delete the Cognito group, make the first codes. Tournament codes made after PR 1 for trying it out go with the wipe.

CI deploys the services before the UI, so for a few minutes the old app can't create anything. That only affects the user's own testing.

## Out of scope

- Payments, prices and plans.
- Codes that make several tournaments or seasons, or that never expire.
- An admin page, or anyone else making codes.
- Emailing codes to people.
