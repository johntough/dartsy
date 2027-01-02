# darts-app

Dartsy: score darts matches against a friend or a bot, keep your lifetime stats, practise with
Round the Board, Bob's 27, 121 Finish and Cricket against a bot, and run knockout tournaments that every player can follow. Live at
[www.dartsy.co.uk](https://www.dartsy.co.uk).

## Architecture

![Dartsy architecture on AWS](architecture.png)

Everything runs in AWS `eu-west-2` (London).

| Service | What it's responsible for |
|---|---|
| `ui` | The Next.js web app, hosted on Amplify Hosting. It handles sign-in with Cognito, runs the match in the browser (scoring, checkouts, the bot) and keeps the match in local storage, so a refresh doesn't lose it. It saves to match-engine at the end of each leg. Round the Board (doubles 1 to 20, a hit or a miss per dart), Bob's 27 (three darts at each double, for points) 121 Finish (nine darts to check out a target that moves up and down) and Cricket (20 to 15 and the bull against a bot of six levels, entered by tapping the board) also run in the browser and are each sent once, when finished. `/board` is board mode: a device paired by a QR code scores one board of a tournament, with no menu or other screens. `src/proxy.ts` sets a per-request Content-Security-Policy. |
| `match-engine` | The HTTP API, a TypeScript Lambda behind an API Gateway HTTP API. A Cognito JWT authorizer checks every request first. It registers users on first sign-in (reading their details from Cognito's userInfo endpoint), stores profiles and in-progress matches in DynamoDB, and returns lifetime stats. When a match finishes, it puts the match on the match-completion queue, and a finished practice game, Round the Board, Bob's 27, 121 Finish or Cricket, on the round-the-board-complete queue. It lists a player's match history and each practice game's history. A player can delete their account from their profile (see [Deleting an account](#deleting-an-account)). See `specs/match-engine-to-typescript-lambda-mvp.md`. |
| `tournament-service` | Tournaments and venues: a second TypeScript Lambda on match-engine's HTTP API, with its own `/tournaments` and `/venues` routes behind the same Cognito checks, and `/board` routes for the devices that score a tournament's boards: each has a token for one board, checked by the function. It keeps tournaments, scheduled for a date and time, makes their draws when their organisers ask, puts their matches onto boards, keeps their results, stats and venues, and lists them for every player: live, upcoming and finished. A tournament's creator can invite administrators to help run it, with links that work once. Players can register for one before its draw, with a reserve list once it's full, and its administrators confirm who has turned up (`specs/tournament-registration.md`). It can also hold groups that lead to a knockout, (`specs/group-tournaments.md`): three read-only routes show one without signing in, unless its administrators turn that off. From the users table it can read only a player's name. Players who register are emailed about their place: it puts a message on a queue, and a second function, `dartsy-tournament-emails` (`src/email-handler.ts`), looks up the address and sends it with Amazon SES, unless the player has turned these off. See `specs/tournaments.md` and `specs/tournament-board-scoring.md`. |
| `league-service` | Leagues (`specs/leagues.md`): a third TypeScript Lambda on match-engine's HTTP API, with its own table. It keeps leagues, their short addresses, seasons, divisions and fixtures, and decides who can see and change each. It also keeps each match's result, works out the tables and stats from them, and has two read-only routes that show a public league without signing in. Its creator can invite other administrators, with links that work once. The app's Leagues tab uses it, and a league's own page (`/leagues/<address>`), which anyone can open unless it's private. From the users table it can read only a player's name. |
| `shared` | Code match-engine, tournament-service and league-service use, bundled into each (a `file:` dependency, never deployed by itself): the match and its plausibility rules, and the HTTP API's requests, routes, callers and responses, how names are read and normalised, and how secrets are made and hashed. `shared/testing` has the event and match fixtures their tests share. |
| `match-completion-service` | Two TypeScript Lambdas, each triggered by its own SQS FIFO queue. `dartsy-match-completion` adds each completed match to the player's lifetime stats in the users table, and keeps it in their match history. A version check (optimistic locking) stops two updates at once from overwriting each other. `dartsy-round-the-board-completion` (`src/round-the-board-handler.ts`) keeps each finished practice game in the player's history: Round the Board's, Bob's 27's, 121 Finish's and Cricket's share the queue and the function, each with its own table. A message that fails three times moves to its queue's dead-letter queue. See `specs/match-completion-service-to-typescript-lambda.md`, `specs/round-the-board.md`, `specs/bobs-27.md`, `specs/121-finish.md` and `specs/cricket.md`. |
| `infra` | AWS CDK app with six stacks. `DartsyData` holds the DynamoDB tables (`dartsy-users`, `dartsy-matches`, `dartsy-match-history`, `dartsy-round-the-board-history`, `dartsy-bobs-27-history`, `dartsy-finish-121-history`, `dartsy-cricket-history`, `dartsy-tournaments`, `dartsy-venues`, `dartsy-tournament-scoring`, `dartsy-leagues`) and the two SQS queues and their dead-letter queues; it is only ever deployed by hand. `DartsyMatchEngine` holds the match-engine Lambda and the HTTP API. `DartsyTournamentService` holds the tournament-service Lambda and adds its routes to that API, found by its ID. It also holds the function that emails players, with its queue and dead-letter queue. `DartsyLeagueService` does the same for league-service. `DartsyMatchCompletion` holds both match-completion-service Lambdas and their queue triggers. `DartsyMonitoring` holds the `Dartsy-Health` and `Dartsy-Usage` CloudWatch dashboards, the alarms and a monthly budget, which notify the `dartsy-alarms` SNS topic (its email subscription is added by hand). |

## Tests

CI (`.github/workflows/ci.yml`) runs the checks for a service only when the PR changes it. The one required check,
`CI result`, passes once every job that ran has passed. On merge to `main`, CI also runs the full-stack browser tests
(below), then deploys the `DartsyMatchCompletion`, `DartsyTournamentService`, `DartsyLeagueService`,
`DartsyMatchEngine` (after the two before it) and `DartsyMonitoring` stacks, then the UI to Amplify. Nothing is deployed unless every check
passes: Amplify doesn't build `main` itself (its production push trigger is off), only the previews of PRs. On a PR
that changes `infra/` or a backend service, a `cdk diff` is posted as a comment.

Every service needs Node.js 26 and npm. Run `npm ci` in a service's directory before its checks, and in `shared` before
match-engine's, tournament-service's, league-service's and the UI's: what shared's code imports resolves from `shared/node_modules`.

### match-engine

```sh
npm run typecheck
npm test                  # unit tests, no containers
npm run test:integration  # DynamoDB Local via Testcontainers; needs Docker (e.g. OrbStack)
npm run test:coverage     # both, with coverage of src/; needs Docker
npm run test:mutation     # Stryker over the core logic; a few seconds, no containers
npm run build
```

Coverage works as in match-completion-service: unit and integration tests together, per-file thresholds in
`vitest.config.ts`, enforced in CI's integration job and reported on each PR.

Unit tests (`test/*.test.ts`):

- **`handler.test.ts`**: the handler end to end, driven by API Gateway payload 2.0 events, with real services over
  in-memory fakes. Covers routing, auth, configuring a match and updating its state.
- **`match-service.test.ts`, `match-access.test.ts`**: configuring, updating and restoring matches, and who may
  access a match. Includes a save from another tab or device landing between a read and a write.
- **`fakes.test.ts`**: the in-memory repositories the unit tests use, checked against the same contracts
  (`test/*-repository-contract.ts`) as the DynamoDB repositories, so they behave alike.
- **`user-service.test.ts`, `cognito-user-info.test.ts`**: registering a user on first sign-in (from Cognito's
  userInfo endpoint), profile updates and lifetime stats.
- **`account-deletion.test.ts`, `cognito-sign-ins.test.ts`**: deleting an account: what goes, in which order, over
  several requests when there's a lot, and carrying on after a failure.
- **`routes.test.ts`**: match-engine's, tournament-service's and league-service's route lists, which the handlers, the local gateway and
  `infra/` share: no route in two, as the API refuses the same one twice, and no catch-all.
- **`match-completion-publisher.test.ts`**: the SQS message, plus a **contract test** against
  match-completion-service's own schema and fixture.
- **`round-the-board.test.ts`, `round-the-board-publisher.test.ts`**: checking a finished Round the Board game (20
  doubles, 1 to 100 darts at each), and its message: grouped by player, deduplicated by game, plus a **contract test**
  against match-completion-service's schema and fixture.
- **`bobs-27.test.ts`, `bobs-27-history.test.ts`**: the same for Bob's 27: which games are finished, and its history.
- **`finish-121.test.ts`, `finish-121-history.test.ts`**: and for 121 Finish: which games are possible, and its history.
- **`cricket.test.ts`, `cricket-history.test.ts`**: and for Cricket: which games are finished (every dart a real bed, no
  dart after the win), and its history with the best marks per round. The publisher's contract test also plays random
  games through both services' checks, which must agree.
- **`round-the-board-history.test.ts`**: the Round the Board history: newest first, 20 a page, its cursors (a 400 for
  one it didn't hand out), and only ever the caller's games. The repository's contract
  (`round-the-board-history-repository-contract.ts`) runs against the fake and, as an integration test, DynamoDB Local.
- **`jwt-authorizer.test.ts`, `to-event.test.ts`, `one-at-a-time.test.ts`**: the local gateway that stands in for
  API Gateway in docker compose (JWT checks, event building, CORS, one invocation at a time).

Integration tests (`test/*.integration.test.ts`), against DynamoDB Local:

- **`match-repository`, `user-repository`**: the repository contracts, plus what's specific to DynamoDB (the stored
  item, expiry, the conditional save that stops an older copy of a match overwriting a newer one).
- **`handler`**: the handler wired to the real repositories, as a player signs up, edits their profile and plays a
  match through to completion.

The contract test imports match-completion-service's schema, so run `npm ci` in `match-completion-service` too. CI
reruns match-engine's checks whenever match-completion-service or `shared` changes, for the same reason.

Mutation tests (`npm run test:mutation`, config in `stryker.config.json`): Stryker changes the code that decides what
is saved, rejected and published (`match-service`, `match-access`, `match-history`, `round-the-board`,
`round-the-board-history`, `bobs-27`, `bobs-27-history`, `finish-121`, `finish-121-history`, `cricket`, `cricket-history` and `user-service`) one small change at a time, such as `>` to `>=` or a deleted check, and
runs the unit tests against each. Every change must make a test fail: the score must be 100%, in CI too. If a change
survives, add the test that catches it; if no test can (it doesn't change behaviour), disable it where it occurs with
a `// Stryker disable next-line` comment that says why. Logging is never mutated (`stryker-ignore-logging.mjs`). The
HTML report is written to `reports/mutation/index.html`. On a PR, CI posts the score per file, and anything not
caught, as a comment.

### tournament-service

The same commands as match-engine, and coverage and mutation tests with the same rules (`tournament`,
the other `tournament-*` files but the repository, the `board-*` ones but theirs, the `group-*` ones, `knockout-places`,
`markers` and `venue` are mutated).

- **`handler.test.ts`**: every tournament and venue route, driven by API Gateway events, over in-memory fakes.
- **`tournament-draw.test.ts`, `tournament-bracket.test.ts`, `venue.test.ts`, `tournament.test.ts`**: tournaments
  (`specs/tournaments.md`): the draw (byes spread by the seeding template, each player once, at random); the bracket
  worked out from the draw and results (byes, rounds' names and best of, who's through, the champion); which results
  are possible, and which can be changed or cleared; renames; venue names and their keys; creating (retried safely) for
  a date and time in range, editing until the draw, and making the draw once; deleting; which tab of the list a
  tournament is in, and a venue's list, with their cursors (across tournaments that start at the same time); and a 409
  for a change from an out-of-date copy.
  And tournaments scored on boards (`specs/tournament-board-scoring.md`): the number of boards, moving, holding and
  abandoning matches, when a result can be changed by hand, and the scores that go with it.
  And live viewing (`specs/tournament-live-viewing.md`): its viewers and boards are told.
  And the codes that let someone create a tournament (`specs/creation-codes.md`): checked without being used, used once
  in the same transaction as the create, and refused if used, expired, cancelled or for a league.
  `tournament-live.test.ts` and `board-live.test.ts`: what a viewer of a match reads (pending, waiting, live with the
  leg under way, or complete), and the visits a board sends, checked as a leg could be.
  `appsync-publisher.test.ts`: publishing to the Event API, signed, given up after a second, and only where there is one.
  The repository's contract (`tournament-repository-contract.ts`) runs against the fake and DynamoDB Local.
- **`group-*.test.ts`, `knockout-places.test.ts`, `tournament-matches.test.ts`**: groups, then a knockout
  (`specs/group-tournaments.md`): how many groups fit; the draw and the order of play for each size of group; tables,
  with averages and nearest the bull, and who is level for a place that goes through; who meets whom in the knockout, once
  every group is decided; which board each match goes on and who marks it; removing a player; what can still be changed;
  and a whole tournament from creation to champion. `group-schedule.simulation.test.ts` plays tournaments of 8 to 48 at
  random, checking that nobody is ever in two places; the mutation tests leave it out, as it's slow.
- **`tournament-registrations.test.ts`, `registration-service.test.ts`**: players registering before the draw
  (`specs/tournament-registration.md`): who gets a place and who waits, in order, whatever happens (at random, checked
  after every step); confirming, adding and taking off; the maximum; who sees which list; and that someone registering
  never makes a director's edit or draw out of date. The integration tests have 20 people register at once.
- **`tournament-schedule.test.ts`, `tournament-scoring-items.test.ts`**: which match goes on which board, after every
  kind of change and through a whole tournament; and how a board's stored item is read.
- **`board-access.test.ts`, `board-service.test.ts`, `board-match.test.ts`**: the devices that score boards. Pairing
  codes (once, for two minutes) and tokens (one board only, cut off at once, never stored or logged); what a board
  shows; starting, saving and finishing a match, resent or for an attempt that was abandoned; and boards and the
  organiser making changes at the same time. With live viewing, each visit kept and its viewers told, in order, and
  only after it's stored; and a device given the leg under way to carry on from, only from the point the match is at.
- **`tournament-stats.test.ts`, `tournament-match-detail.test.ts`, `tournament-champion.test.ts`**: a scored match's
  stats, and the winner's run and totals.
- **`tournament-public.test.ts`**: exactly which fields someone who isn't signed in is shown, the same 404 for a tournament
  that's private, not drawn or unknown, and the switch that decides, from the next request on.

Integration tests, against DynamoDB Local:

- **`tournament-repository`**: the contract, plus the transactions that keep a venue's count with its tournaments,
  and what happens when a table or venue is missing; and a scored tournament's boards and scores: read without the
  devices' secrets, thrown away with the change that does it, and all deleted, even when DynamoDB falls behind.
- **`board-repository`**: its contract (pairing, and each save all or nothing), and two matches finished at once.
- **`handler`**: a tournament run from its creation, under its creator's profile name, through an edit, its draw and a result, to its deletion.

### league-service

The same commands as match-engine, and coverage and mutation tests with the same rules (everything but the handler and the
repository is mutated).

- **`league.test.ts`**: which names, addresses, divisions, rules and dates are accepted; which list a league is in, and
  which season it opens on; and what an administrator and anyone else are each shown (never an account's subject).
- **`removal-rules.test.ts`**: which matches are void once a team is removed from a season.
- **`fixture-rules.test.ts`**: which fixtures can be saved, and which changes only move dates.
- **`result-rules.test.ts`**: every possible score for best of 1, 2, 11 and 12, impossible checkouts, and players in
  neither team.
- **`standings.test.ts`** and **`stats.test.ts`** (with `ranking.test.ts`): points, every tie-break in turn, including
  head to head repeated among teams still level, shared positions, and each player's 180s.
- **`league-service.test.ts`**: who can change what; entering, editing and clearing results; exactly which fields
  someone who isn't signed in is shown, and the same 404 for a private, draft or unknown league; invitations, which work
  once, for one person, and whose code is never stored or logged; creating (retried safely), the
  codes a league and each later season need, addresses that change and still work, and every move between draft, live and finished; renaming teams; deleting in parts; and a 409 for a change from an
  out-of-date copy, including one overtaken as it's saved.
- **`handler.test.ts`**: every route, from creating a league to deleting it, driven by API Gateway events.
- **Integration tests**: the repository's contract (`league-repository-contract.ts`), which the unit tests' fake also
  passes, including two leagues claiming one address or one code at once, and results saved at the same moment; what happens when DynamoDB is short of throughput; and a
  league from start to finish through the handler.

### shared

```sh
npm run typecheck
npm run test:coverage     # unit tests with coverage, no containers
npm run test:mutation     # Stryker over match-rules and match-state
```

- **`api-handler.test.ts`**: what both services do with a request: the caller checked before the route, errors as
  status codes with no detail, the body's validation, and the log line the dashboards are built on.
- **`routes.test.ts`**: matching a method and path to a route key, as API Gateway does.
- **`match-state.test.ts`**: request body validation, which is kept as lenient as the old Java API's.
- **`match-rules.test.ts`**: the plausibility rules a score update must pass, since a completed match's totals become
  lifetime stats: no negative counts, no more legs than win the match, no checkout over 170, no more scored than 60
  a dart, enough darts for the 100+/140+/180 counts, totals that fit the legs won, and one winner when completed.
  Only rules no real game breaks; the UI's tests check that by simulation (below).
- **`caller.test.ts`**: reading the caller's identity from the authorizer's claims.
- **`creation-codes.test.ts`**: the codes that let someone create a tournament or a league: made at random, read however
  they're typed, stored as a hash, and when one can be used.

CI reruns both services' checks, and the UI's, when `shared` changes.

### match-completion-service

```sh
npm run typecheck
npm test                  # unit tests, no containers
npm run test:integration  # DynamoDB Local via Testcontainers; needs Docker
npm run test:coverage     # both, with coverage of src/; needs Docker
npm run test:mutation     # Stryker over the stats logic and DynamoDB requests; a few seconds, no containers
npm run build
```

Coverage is measured over unit and integration tests together, since `user-repository.ts` is only exercised by the
integration tests. `vitest.config.ts` sets per-file thresholds that fail the run; CI enforces them in the integration
job and posts a coverage report on each PR. The `lcov` report in `coverage/` can be opened in an IDE.

Unit tests:

- **`handler.test.ts`**: the SQS handler with batches of messages. Covers partial batch failures, and that a FIFO
  batch stops at the first failure so later records aren't processed out of order.
- **`match-completion.test.ts`**: adding a match to lifetime stats (totals accumulate, records only improve, best leg
  for 501 only), skipping a missing user, and retrying from the latest copy when another write lands first. Also that
  a redelivered match isn't counted twice, including a REMOTE match whose second player's save failed.
- **`fake-user-repository.test.ts`**: the in-memory repository the unit tests use, checked against the same contract
  (`test/support/user-repository-contract.ts`) as the DynamoDB repository, so the two behave alike.
- **`user-requests.test.ts`**: the exact DynamoDB requests: what's read and written, and the version condition that
  stops two updates overwriting each other.
- **`batch-outcome.test.ts`**: the local SQS poller's rule for which messages to delete.
- **`bobs-27.test.ts`**: Bob's 27's message, the score worked out from it, the item kept and the personal best.
- **`finish-121.test.ts`**: 121 Finish's message, its highest checkout, the item kept and the personal best.
- **`cricket.test.ts`**: Cricket's message (only a finished game), the darts, marks and points read from it, the item
  kept and the best marks per round.
- **`round-the-board.test.ts`, `round-the-board-handler.test.ts`**: the Round the Board message, the item kept in the
  history, its conditional put, and the second Lambda's handler (a repeated game stored once, partial batch failures).

Integration tests: `user-repository.integration.test.ts` against DynamoDB Local. Also sends Round the Board games
through the real handler into the history table, read back by its index. Runs the repository contract
(including version conflicts), checks the item attributes match-engine owns are left alone, and sends SQS events
through the real handler into DynamoDB, including a redelivery after a partial failure.

Mutation tests (`npm run test:mutation`), as in match-engine and with the same rules (100% score, in CI too): the
stats logic (`match-completion.ts`), how the message is read (`match-state.ts`), the DynamoDB requests
(`user-requests.ts`, kept apart from the repository's I/O so they can be unit-tested) and the local poller's delete rule
(`local/batch-outcome.ts`), and the practice games' messages and items (`round-the-board.ts`, `bobs-27.ts`, `finish-121.ts`, `cricket.ts`). The run uses `vitest.mutation.config.ts`: the unit tests only.

### infra

```sh
npm run typecheck
npm test
```

`npm test` synthesizes every stack and asserts on the CloudFormation templates. Synthesizing builds each Lambda's
code with that service's own esbuild, so run `npm ci` in `match-engine`, `tournament-service`, `league-service` and
`match-completion-service` first.

- **`data-stack.test.ts`**: the tables' keys, indexes and TTL (tournaments' two indexes, by status and by venue, and what they project) (matching `dynamodb/init.sh`), point-in-time
  recovery on all but matches, and the four FIFO queues' settings and dead-letter rules (matching
  `elasticmq/elasticmq.conf`).
- **`match-engine-stack.test.ts`**: the function's settings, a route for each entry in `match-engine/src/routes.ts`
  behind the JWT authorizer (and no route that would catch CORS preflights), the authorizer's issuer and audience,
  CORS origins, throttling, and least-privilege inline permissions.
- **`tournament-service-stack.test.ts`**: the same for tournament-service: its routes on match-engine's API, its own
  authorizer (on all but the devices' five routes and the three public ones), and permissions on tournaments, venues, scores and users' names only,
  and publishing to live viewing's Event API, which viewers subscribe to signed in. Also the emails' queue and function, the only
  one that can read addresses or send an email.
- **`league-service-stack.test.ts`**: the same for league-service: its routes, its own authorizer on all but the public
  ones, and permissions on leagues and users' names only, with no way to make creation codes.
- **`creation-codes.test.ts`**: the script that makes, lists and cancels creation codes.
- **`live-channel-handler.test.ts`**: the Event API's subscribe handler, which allows one match's channel and nothing
  else (no wildcards), run in Node, and using only what AppSync's JavaScript runtime supports.
- **`monitoring-stack.test.ts`**: the alarms, the budget and the dashboards, all within the free tier, and who may publish
  to the alarms' topic.
- **`match-completion-stack.test.ts`**: for each of the two functions, its settings, its own bundle, its log group,
  its queue trigger (reporting failed records individually) and least-privilege inline permissions.

The service stack tests also check that every resource is retained, as `cdk import` requires.

### ui

```sh
npm run typecheck
npm run lint -- --max-warnings 0
npm test                  # every test, a few seconds
npm run test:coverage     # the same, with coverage of src/
npm run test:mutation     # Stryker over the core logic; about 25 seconds
npm run test:e2e          # browser tests (Playwright): builds the app, then a minute or so
npm run test:e2e:ui       # the same in Playwright's UI, to watch and step through them
npm run build
```

`next build` doesn't fail on type errors (`ignoreBuildErrors`), so `npm run typecheck` is the only type check. CI
fails on any lint warning. Tests run in two Vitest projects: `unit` (`*.test.ts`, in Node) and `dom` (`*.test.tsx`,
in happy-dom with Testing Library). Coverage works as in the services: per-file thresholds in `vitest.config.ts`,
enforced in CI and reported on each PR. The shadcn/ui primitives (`src/components/ui/`) are left out of it: they wrap
Radix, and are exercised through the components that use them.

Unit tests (`src/**/*.test.ts`):

- **`visit.test.ts`**: applying a visit (score, bust, checkout) to a match, leg and match wins, and per-leg stats.
  Also what a typed score means (a bust, a checkout, or no checkout from a bogey number), the dart counts a
  checkout could have taken, and averages.
- **`score-edit.test.ts`**: correcting an earlier visit, correcting one to the score that was left (it becomes the
  leg's checkout, and every later visit of both players is discarded), and refusing a correction that's out of range or
  would leave the leg impossible (on 0 or 1, or a later visit busting). Also the darts at a double a correction keeps:
  the answer given, and later visits moved into what's still possible.
- **`doubles.test.ts`**: darts at a double, for checkout % (`specs/checkout-percentage.md`): the range a visit could
  have had (splits included), checked against an independent reference over every three darts; the bots' count; and
  how the percentage reads.
- **`match-storage.test.ts`**: the match kept in local storage, which matches it restores, whether a save to the
  server is still owed, what's stored after a save, and which copy a refresh continues from.
- **`match-store.test.ts`**: local storage itself, and the copy in memory that stands in when storage throws, so the
  legs are still saved to the server.
- **`match-sync.test.ts`**: keeping a match in step with storage and the server as it's scored, whoever's it is: one save
  at a time, what's still owed after a failure or a refusal, restoring, and leaving a match.
- **`bobs-27.test.ts`, `bobs-27-storage.test.ts`**: Bob's 27's rules (scoring, busts, undo, the grades), and which stored
  games it restores.
- **`finish-121.test.ts`, `finish-121-storage.test.ts`**: 121 Finish's rules (the target, the base, the highest checkout,
  undo, finishing), and which stored games it restores.
- **`cricket.test.ts`, `cricket-storage.test.ts`, `bot/cricket.test.ts`**: Cricket's rules (marks, points, dead
  targets, the win, undo, what a dart would do), which stored games it restores, and the bot: its choice of target,
  and its six levels calibrated to their marks per round.
- **`round-the-board.test.ts`, `round-the-board-storage.test.ts`, `dartboard.test.ts`**: Round the Board's rules
  (misses, hits, undo, the 100-dart limit at a double, the success rate), the game kept in local storage
  (`practice-storage.ts`, which any practice game can use), and the board's geometry.
- **`tournament.test.ts`, `tournament-names.test.ts`, `tournament-time.test.ts`, `venues.test.ts`, `bracket-layout.test.ts`,
  `return-to.test.ts`**: tournaments: reading match-engine's responses, which scores are possible, players' names
  (checked as match-engine checks them, and pasted lists), venues suggested as they're typed (with the same keys as
  match-engine's), starts typed and shown in local time either side of a clock change, which dates can be chosen, which
  tab a tournament belongs in, grouping the list by venue, where each match sits in the bracket, and the tournament page a sign-in
  returns to (only ever a tournament's page on this site).
- **`group-setup.test.ts`**: how a tournament's players can be split into groups, for every number of players, checked
  against tournament-service's own rules; and what happens to a choice that no longer fits.
- **`league.test.ts`, `league-setup.test.ts`, `fixtures.test.ts`, `fixture-edits.test.ts`**: setting up a league: the address
  suggested from a name (accents, symbols, too few letters), which names, teams and dates can be used, promotion and
  relegation, and the format and points; editing fixtures: warnings, moving match days across a year end and a clock
  change, and each team's count; and the unsaved changes kept on the device, and when they have to be dropped.
- **`league-home.test.ts`, `league-results.test.ts`**: following a league: which season, division and tab a link opens, matches
  as fixtures or results, what's overdue or next, and what Manage offers when; and entering a result: scores and stats that
  can't be right, and the players suggested.
- **`tournament-boards.test.ts`, `pairing-code.test.ts`**: tournaments scored on boards: what each match's card says,
  which matches can be moved where and which results are locked, when a board was last seen, and reading the winner's
  stats; and the QR code that pairs a board, read back with a QR reader.
- **`tournament-groups.test.ts`**: tournaments with groups: which tab one opens on, what's on each board, next, or why
  there's nothing, each group's fixtures and results, what the knockout is waiting for, and which group matches can be
  moved where. Its groups come from tournament-service's own code (`src/test/fake-groups.ts`).
- **`board-device.test.ts`, `board-client.test.ts`**: a device that scores a board: the token it keeps, reading what its
  board has to show, turning a match into the scorer's and back, and what each answer to a request or a save means;
  with live viewing, the leg under way played back onto the match, for a device to carry on from mid-leg.
- **`board-visits.test.ts`**: with live viewing, the leg under way that a board sends after each visit, one at a time
  and only the newest.
- **`live-match.test.ts`, `live-events.test.ts`, `match-view.test.ts`**: watching a match: what a viewer reads and each
  event, in order, with when to read the match again; the scoreboard built from a leg's visits; and the connection to
  live viewing's Event API (AppSync Events' WebSocket protocol, with the ID token), kept open and reconnected.
- **`live-match.simulation.test.ts`**: a viewer's scoreboard against the board's own, after every visit, correction
  and leg of 150 simulated matches (the same simulation as the contract test's, `test/simulate-match.ts`), each sent as
  the board sends it and read as an event. Left out of the mutation run, as the contract tests are: it would rerun for
  every mutant in the scoring files.
- **`countries.test.ts`**: each country's code (saved as a player's location) and flag.
- **`auth.test.ts`**: the access token on every match-engine request, and the ID token live viewing's Event API takes.
- **`proxy.test.ts`**: the Content-Security-Policy and security headers on every page.
- **`bot/bot.test.ts`**: the bot's dartboard model, throw scatter, checkout strategy and whole visits.
- **`bot/calibration.test.ts`**: each bot level's average and checkout rate, by simulation.
- **`match-requests.contract.test.ts`**: a **contract test** for the API. The UI's request bodies, built by its own
  code (`match-requests.ts`, `visit.ts`), are read with the API's schemas, and every field must arrive:
  match-engine parses leniently, so a renamed field would otherwise quietly save as 0. It also plays 300 simulated
  matches (bots of every level, every starting score, marker corrections, corrections to a checkout) and checks every saved state passes
  match-engine's plausibility rules, so a rule can't reject a real game.
- **`match-responses.contract.test.ts`**: the other direction. match-engine's and tournament-service's real handlers,
  over their in-memory test fakes, answer the UI's requests, and the responses are read with the UI's readers
  (`match-responses.ts`): the profile, lifetime stats, and a restored match, which must come back exactly as saved;
  and tournaments, their edits, draw, results and renames, their administrators, the lists and venues; and a match scored on a board to its end.
- **`league.contract.test.ts`**: both directions for leagues: league-service's real handler takes the wizards' and the
  fixture editor's requests, from a code and a new league to a live season with results and invited administrators, and the UI's readers read its
  answers, signed in and not; and what the UI accepts as an address, name, description, score or stat is what league-service does.
- **`match-requests.test.ts`, `match-responses.test.ts`**: the same code without match-engine, for the mutation tests.

Hook and component tests (`src/**/*.test.tsx`) run against a fake match-engine, Amplify and toasts
(`src/test/fakes.ts`; the match-engine fake is in `fake-match-engine.ts`, shared with the browser tests), which a test can make fail or hold a response:

- **`hooks/use-game.test.tsx`**: the match as the user plays it. Creating it, scoring, busts and checkouts,
  corrections, winning legs and the match. Saving each leg (retried when back online, a leg finished mid-save, a
  rejected save, storage that can't be used). Restoring after a refresh from the browser's or the server's copy, or
  discarding it. The bot's turn, signing in and out, the profile and lifetime stats.
- **`hooks/use-scorer.test.tsx`**: the scorer inside `use-game`, with no one signed in and another server to save to, as
  a tournament's board uses it.
- **`hooks/use-round-the-board.test.tsx`**: a Round the Board game as the player plays it: stored after every dart,
  saved when double 20 is hit, kept and retried when the save fails, resumed, ended, and only ever the signed-in
  player's. All but the darts is `use-practice-game.ts`, which any practice game can use.
- **`hooks/use-signed-in-user.test.tsx`**: loading or registering the signed-in user, and following Amplify's events.
- **`components/*.test.tsx`**: the setup wizard, keypad, score history, checkout dialog, match menu, lifetime stats,
  the dartboard and both histories. For tournaments: creating one (venue, date and time, format, players, retried with
  the same ID), the venue combobox, the list (its tabs, grouped by venue, venue search in the browser, Load more,
  Create), and a tournament as its creator and anyone else sees it: the summary before the draw, editing it, making the
  draw, results, walkovers, renames, deleting, sharing, refreshing every minute, and a change from an out-of-date copy.
  Scored on boards (`tournament-boards.test.tsx`): refreshing every 30 seconds, a match's sheet and stats, holding,
  moving and abandoning matches, and the boards and pairing them. The winner's page and its link
  (`tournament-winner.test.tsx`). And who runs one
  (`tournament-administrators.test.tsx`): inviting, removing and becoming an administrator, and what one can do. With
  groups (`tournament-groups.test.tsx`): the tabs, a group's page, managing its matches, choosing markers, removing a
  player, and recording nearest the bull.
- **`components/league-wizard.test.tsx`, `components/league-screens.test.tsx`**: making a league and a season, with the codes
  they need, an address taken at any point, and a league changed elsewhere; and the fixture editor: adding, changing, swapping, moving, deleting
  and undoing, saving several divisions, going live, and changes kept when it's closed.
- **`components/league-home.test.tsx`, `components/league-pages.test.tsx`**: a league's page, signed in and not: its table,
  fixtures, results and stats, entering and correcting results, and everything under Manage; the lists; and inviting,
  removing and becoming an administrator.
- **`components/board-screen.test.tsx`**: board mode, as whoever is at the board uses it. Pairing the device, again or to
  another board, and being unpaired; what the board shows between matches, and how often it asks; scoring a match to the
  end, a lost connection, a refresh, taking over from another device, and a match its organiser stops or moves; and
  keeping the screen on. With live viewing, taking over mid-leg from the board's last visit, and after a refresh
  carrying on from whichever copy is further on, the device's or the board's.
- **`hooks/use-live-match.test.tsx`, `components/watch-screen.test.tsx`**: watching a match from the bracket, read-only,
  as its board scores it: by events with the Event API, reading the match every 2 seconds without it; each state, the
  winner and stats, and ‹ Bracket.
- **`components/tournament-page.test.tsx`**: a tournament's shared link, signed in or asked to log in first, and Back
  from it.
- **`lib/tabs.test.ts`**: the bottom bar's tabs: which tab a route is under, which routes are full-screen tasks, and
  where each tab goes back to.
- **`lib/trail.test.ts`**: where a screen's own Back goes: to the screen it was opened from, including after a switch of
  tab, the browser's buttons, or signing in from a shared link.
- **`app/app.test.tsx`**: the whole app with its real hooks, at its routes (`test/app.tsx`, with a fake Next router in
  `test/fake-router.ts`; `test/routes.test.ts` checks they match `src/app/(app)`): the bottom bar and where each tab
  returns to, Play's resume cards and stats, playing a match to the end, against a person or a bot, the match menu, a
  refresh mid-match, the profile, lifetime stats and both histories, logging in and out, Round the Board from start
  to result, and tournaments (and back to a shared tournament after signing in).

The contract tests import the services' code, so run `npm ci` in `match-engine`, `tournament-service`, `league-service`,
`shared` and `match-completion-service` too. CI reruns the UI's checks when their code changes.

Mutation tests (`npm run test:mutation`, config in `stryker.config.json`), as in match-engine: Stryker changes the
code that decides the score, what's stored and what's saved (`visit`, `score-edit`, `match-storage`, `match-store`,
`match-sync`, `match-requests`, `match-responses`, the checkout rules in `bot/strategy.ts`, `practice-storage`, Bob's 27's `bobs-27` and `bobs-27-storage`, 121 Finish's `finish-121` and `finish-121-storage`, Cricket's `cricket`, `cricket-storage` and the bot's `bot/cricket-strategy.ts`, Round the Board's `round-the-board`,
`round-the-board-storage` and `dartboard`, tournaments' `tournament`, `tournament-boards`, `pairing-code`, `board-device`, `board-client`, `tournament-names`, `tournament-time`, `venues`,
`bracket-layout` and `return-to`, leagues' `league`, `league-setup`, `league-home`, `league-results`, `fixtures`, `free-weeks`, `play-offs` and `fixture-edits`, and the bottom bar's `tabs` and screens' Back,
`trail`), and every change must fail a unit test: the score must be 100%, in CI too. Survivors get a test, or a `// Stryker disable next-line` comment saying why
the change can't alter behaviour. The rest of the bot is left out: its tests are statistical (the calibration in
`bot/calibration.test.ts`), so a small change barely moves them. So are the hooks and components, whose decisions are
in those files. The run uses `vitest.mutation.config.ts`: the unit tests of `src/lib`, without the contract tests
(Stryker's sandbox has no match-engine; `match-requests.test.ts` and `match-responses.test.ts` cover the same code)
or the calibration. The HTML report is written to `reports/mutation/index.html`. On a PR, CI posts the score per file,
and anything not caught, as a comment.

Browser tests (`e2e/*.spec.ts`, config in `playwright.config.ts`): the production build (`next build`, `next start`)
in real browsers, on an Android phone (Chromium), an iPhone and an iPad in landscape (WebKit, Safari's engine). They
cover what the tests above can't, and leave the rules to them:

- **`match.spec.ts`**: a match played to the end, with the keypad in view throughout; a refresh mid-leg; a leg
  finished offline, saved once the browser is back online.
- **`csp.spec.ts`**: the CSP is enforced (an injected script is blocked), the font comes from this site and not Google, and a sign-in and a token refresh, through
  Amplify's real code, get past it.
- **`bobs-27.spec.ts`**: Bob's 27 from double 1 to the bullseye, with a refresh part way, to its grade and history.
- **`121-finish.spec.ts`**: 121 Finish with a refresh part way, finished early, to its result and history.
- **`cricket.spec.ts`**: Cricket against the real Beginner bot, entered by tapping the board, with the board and
  buttons in view, a refresh part way, to its result and history; and by keyboard, with Undo taking back the bot's visit.
- **`round-the-board.spec.ts`**: Round the Board round all 20 doubles, with the board and buttons in view, a refresh
  part way, and the result; and the game so far, from its menu.
- **`tournament.spec.ts`**: a tournament made on the device's keyboard at a saved venue, edited and drawn, with byes,
  results, a walkover and a rename through to its champion, then found in the list and through venue search; one scored on boards, with a board paired, a match held and another's stats; someone
  else's, read-only, before its draw and after it, scrolled sideways to its final; and a shared link opened signed out, through sign-in and back to it; and someone else's match watched from the bracket as its board scores it.
- **`league.spec.ts`**: a league of two divisions made with a code, and its first season, fixtures added on two dates, a refresh, a match day
  moved, and going live; a result with a 180, through to the table and stats; another player's view, and a visitor's, whose
  sign-in leads to Practice or to a private league; finishing a season, and an invitation made and accepted; and each on a
  320 px phone with long names and five divisions.
- **`board.spec.ts`**: board mode on a device: paired by its link, whose code leaves the address
  bar, through every match of a tournament; a leg finished offline, and a refresh; a match that's stopped; and a device
  that someone is signed in on, whose session is neither used nor changed.
- **`accessibility.spec.ts`**: axe's WCAG 2.1 A and AA checks on each screen, with its title, headings and landmarks; a serious or critical problem fails, or any with the headings and landmarks. And, with a keyboard, that the focus follows the screens.
- **`fades.spec.ts`**: scores and dialogs fade in once, even if something changes meanwhile (Safari repeated the fade).

The CSP is enforced, as in production, and every test fails on a CSP violation or on a request nothing answered.
match-engine is the fake the hook tests use (`src/test/fake-match-engine.ts`); Cognito and a signed-in
session are stood in for by `e2e/fixtures.ts`, so nothing leaves the machine. The build goes to `.next` with test
settings: run `npm run build` again before `npm start`. The first time, install the browsers with
`npx playwright install chromium webkit`. On a failure, CI keeps Playwright's report and a trace of each failed test
as the `playwright-report` artifact (`npx playwright show-trace <trace.zip>` steps through it).

`npm run calibrate:bot` isn't a test. It finds each bot level's throw spreads by simulation and prints the table for
`src/lib/bot/levels.ts`. Run it after changing the bot.

### Full stack

Browser tests of the whole system (`ui/e2e-stack/`, config in `ui/playwright.stack.config.ts`): the UI's production
build against the stack in `docker-compose.yaml` (the gateway's JWT authorizer, match-engine, tournament-service, league-service,
DynamoDB Local, ElasticMQ and both match-completion-service Lambdas), with the CSP enforced. They check each service's
hand-off to the next, which no other test does: a first sign-in registers the player; a finished match is saved and
reaches the player's lifetime stats through the queue; a refresh after a saved leg is checked against the server's
copy; a profile change is kept; a deleted account is gone, with its history, sign-in and name on a tournament; a finished Round the Board, Bob's 27, 121 Finish or Cricket game is accepted and reaches its history; a tournament is listed as upcoming, edited, drawn, takes
a result, survives a reload, has it corrected by an invited administrator and is found under its venue; a league and its season are made, given a fixture and taken live, then an invited administrator enters its result and a visitor sees it; a device's token opens its board and nothing
else; players register for a tournament, one from its reserve list, and are emailed unless they turn that off; a tournament is scored on two paired devices, from its draw to its winner's stats, as someone else follows it;
a code made by the real script makes one tournament or one league, and no more; and a live-viewing match is watched
visit by visit as a second device takes over its board mid-leg. CI runs them on every push to `main`, before deploying anything.

`docker-compose.e2e.yaml` signs in through a stand-in for Cognito (`fake-cognito/server.mjs`) instead of the dev user
pool, so it needs no AWS account or `.env`. It signs tokens with a key made when it starts; the gateway checks them
against its keys (`JWKS_URL`) as against the real pool's, and match-engine reads the player's name and email from its
userInfo (`COGNITO_USER_INFO_URL`). Emails go to a stand-in for Amazon SES (`fake-ses/server.mjs`), which keeps them for the tests
to read; the dev stack sends none. Each test signs in as a new player and makes its codes with `infra/scripts/creation-codes.ts`,
so run `npm ci` in `infra` too. It runs as its own compose project, on the dev
stack's ports, so stop that first:

```sh
docker compose stop        # the dev stack
COMPOSE_FILE=docker-compose.yaml:docker-compose.e2e.yaml \
  COGNITO_USER_POOL_ID=x COGNITO_APP_CLIENT_ID=x COGNITO_DOMAIN=x \
  docker compose up --detach --build    # the x values only let docker-compose.yaml parse
(cd ui && npm run test:stack)
COMPOSE_FILE=docker-compose.yaml:docker-compose.e2e.yaml COGNITO_USER_POOL_ID=x COGNITO_APP_CLIENT_ID=x \
  COGNITO_DOMAIN=x docker compose down --volumes
```

On a failure, CI keeps Playwright's report and every container's log as the `full-stack-report` artifact.

## Privacy

The privacy policy is at `/privacy` (`ui/src/app/privacy/page.tsx`; who runs Dartsy and the contact address are in
`ui/src/lib/privacy.ts`). It says what the code does, so **change it, and its date, with anything that changes** what's
stored about people or on their device, for how long, or who it's sent to. There's no cookie banner because nothing is
stored but what the player asked for: adding analytics or advertising would need one.

The policy leaves out two deadlines that apply anyway, from when an email arrives: reply to a request about someone's data
within a month, and acknowledge a complaint within 30 days.

## Terms of service

The terms are at `/terms` (`ui/src/app/terms/page.tsx`; their date is in `ui/src/lib/terms.ts`), and Google's sign-in screen
can link to them. They're written for a free service that's being tested, run from Scotland: **get them reviewed before
charging for anything or offering prizes**.

## Accessibility

The accessibility statement is at `/accessibility` (`ui/src/app/accessibility/page.tsx`). It says how well Dartsy meets WCAG 2.2
AA, what doesn't work yet and how it's tested, so **change it, and its date, when any of that changes**: fixing something
listed there takes it off the list.

## The welcome page and guides

Anyone signed out sees what Dartsy offers at `/` (`ui/src/components/welcome-page.tsx`); every other screen asks them to log
in. The guides at `/guides` (`ui/src/app/guides`) are for anyone too, and are linked from the wizards' first step. They say
what the screens say, so **change them with the screens they describe**.

The pictures in both are the app's own screens with made-up names, in each theme. `npm run pictures`, in `ui`, takes them all
again (`ui/e2e/pictures.spec.ts`, `ui/src/lib/pictures.ts`): run it when those screens change noticeably. What search engines, link previews and home screens are told, and the contact address, are
in `ui/src/lib/site.ts`.

Search engines list only the home page, the guides and the accessibility statement. A page to be listed uses `publicPage`
(`ui/src/lib/page-metadata.ts`) and goes in `ui/src/app/sitemap.ts`; the app's own screens ask not to be, in their layout. The
server sends the welcome page to everyone, so that it can be read without running scripts. A browser with a stored session shows
the logo in its place until it's known who's signed in (`ui/src/lib/session-script.ts`).

## Creation codes

Creating a tournament or a league needs a one-time code while Dartsy is being tested (`specs/creation-codes.md`). A league's
code covers its first season, and each later season needs another. Only someone with AWS access can make one: there's no
route or page for it. In `infra`, after `npm ci` and signing in to AWS:

```sh
npm run codes -- create tournament --note "The Crown" --count 3   # shows each code once; valid for 31 days
npm run codes -- create league --note "EWDL"                      # for a league, or a later season of one
npm run codes -- list tournament                                  # who each was for, and whether it's been used
npm run codes -- cancel tournament <ID from the list>
```

Add `--local` for the local stack's own codes. Codes are stored as hashes, so a lost one is cancelled and replaced. Keep
real codes and people's details out of this repo, which is public.

## Deleting an account

"Delete Account" on the profile page, once the player has typed "delete", first sends `POST /tournaments/forgetMe` and
`POST /leagues/forgetMe`. In each tournament the player created, and each league they run, their name becomes "Deleted
player" and their account's ID is removed; so does their name as the last to change a league's results. If either fails,
nothing has been deleted.

Then it sends `DELETE /user/me`. match-engine deletes the player's items from the match history and the four practice
history tables, then their user (profile and lifetime stats), then their Cognito user, which holds their name and email.
Each request can be repeated: 202 means there's more to do, and the UI asks again. The UI then forgets the player's games
on that device and signs out. Signing in again makes a new, empty account.

What stays:

- Tournaments and leagues the player created or helps run, without their name. The dialog says so. Nobody can manage a
  tournament, or do what only a league's creator can, once its creator's account is gone.
- Names typed in as players, in a tournament, a league's results or someone else's match: they aren't linked to accounts.
- Their name on results they entered in a league they had already stopped running: nothing links those to them any more.
- A match being played, until it expires (within a day).
- Backups (point-in-time recovery), for up to 35 days, and logs, for up to 30.
- A game finished moments before, if it's still on its queue: match-completion-service then stores it under a user ID that no
  longer belongs to anyone.

The privacy policy says all this, so it changes with it.

Run locally, the Cognito user is kept: the local stack has no AWS credentials, and shares the live user pool.

## Running locally

`docker compose up --build` (copy `.env.example` to `.env` first). Every function runs under the Lambda Runtime
Interface Emulator in Lambda's own base image. DynamoDB Local and ElasticMQ stand in for DynamoDB and SQS. Two more
local stand-ins replace AWS pieces that only exist in AWS:

- `match-engine-gateway` on port 8080 stands in for the API Gateway HTTP API: CORS, the JWT authorizer, and the Lambda
  proxy integration, sending each request to the function with its route (match-engine, tournament-service or league-service). The
  devices' `/board` routes have no authorizer there either.
- `match-completion-trigger` stands in for the SQS event source mapping.
