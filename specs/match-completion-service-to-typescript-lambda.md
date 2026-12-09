# Spec: Rewrite match-completion-service as a TypeScript AWS Lambda

**Status:** Implemented 2026-12-04. See [Implementation notes](#implementation-notes) for what differed from the plan. (Revised the same day after review: brought up to date with the Cognito migration, and fixed the batch processor, `null` handling and full-batch-failure behaviour.)

## Goal

Replace the Spring Boot match-completion-service with a TypeScript function on Node.js, shaped as an AWS Lambda triggered by the `match-completion-queue.fifo` SQS queue. Behaviour must not change: the same messages produce the same updates to `users.lifetimeStats`.

Locally, the function must run under `docker compose` on OrbStack with the rest of the stack (ElasticMQ, DynamoDB Local, match-engine). A completed match in the UI should still update lifetime stats end to end.

## Decisions

| # | Decision | Notes |
|---|---|---|
| D1 | **Package as a container image** built from `public.ecr.aws/lambda/nodejs`. | The same image runs locally (the base image includes the Lambda Runtime Interface Emulator, RIE) and in AWS (pushed to ECR). One artifact, tested locally as it will run. A zip of the same esbuild bundle remains an option at deploy time; nothing in the code depends on the choice. |
| D2 | **The newest Node.js LTS that Lambda supports in the target region**: Node.js 26 (`nodejs:26` / `nodejs26.x`) if Lambda offers it, otherwise 24 (`nodejs:24` / `nodejs24.x`). | Node 26 became the active LTS in October 2026; Lambda usually adds a new LTS runtime some weeks later. Check the runtime list when implementing, and use the same major version for local development and CI. |
| D3 | **Locally, emulate the SQS event source mapping with a small poller container.** | Lambda's SQS trigger is AWS-side and doesn't exist locally. The poller long-polls ElasticMQ, sends each batch to the RIE invoke endpoint as an `SQSEvent`, and deletes the messages that succeeded. Details under [Local development](#local-development). |
| D4 | **Partial batch responses with FIFO semantics**, using Powertools for AWS Lambda's `SqsFifoPartialProcessorAsync` with `processPartialResponse` and `throwOnFullBatchFailure: false`. | The event source mapping enables `ReportBatchItemFailures`. On the first failed record, that record **and every later record in the batch** are reported as failed, so order is kept within the message group. This replaces Spring's "throw to leave the message on the queue". The record handler is `async` (it awaits DynamoDB), so it **must** use the async processor: the sync `SqsFifoPartialProcessor` / `processPartialResponseSync` can't await the promise. (In Powertools 2.37 the sync processor throws `AsyncHandlerNotSupportedError` for every record, so every message would be retried and dead-lettered; older versions counted the record as a success and deleted it.) `throwOnFullBatchFailure: false` makes the handler return every failure as a `batchItemFailures` list, even when all records fail (by default Powertools throws `FullBatchFailureError` then). The effect on the queue is the same either way; this keeps the response shape, the tests and the poller's delete rule simple. The cost is that a fully failed batch doesn't count in Lambda's `Errors` metric, so alarms go on DLQ depth instead (which is the signal that matters anyway). |
| D5 | **Write stats with `UpdateItem` on `lifetimeStats` and `version` only**, instead of putting the whole user item. | This service no longer needs a full `User` model (the authentication service, the third writer in the DynamoDB spec, was removed by the Cognito migration). The write is still conditional on `version`, so it stays compatible with match-engine's optimistic locking. It does **not** remove the need to keep models in step: match-engine still saves the whole item, including `lifetimeStats`, so its `LifetimeStats.java` must map every field this function writes (see [Risks](#risks-and-known-limitations)). |
| D6 | **Validate the message with zod**, matching Jackson's current leniency. | Unknown fields are ignored. Missing **or `null`** numeric fields become 0, like Java `int` under Jackson. The challenged player's `subject` may be `null`. An unknown `gameMode` or `matchStatus` fails the record, as Jackson does today, so it's retried and then dead-lettered. |
| D7 | **AWS SDK v3 with `@aws-sdk/lib-dynamodb`**, endpoints from the standard `AWS_ENDPOINT_URL_DYNAMODB` / `AWS_ENDPOINT_URL_SQS` env vars. | No endpoint-override code in the app. Locally compose sets them; in AWS they're unset. |
| D8 | **Build with esbuild to a single ESM bundle; test with Vitest; type-check with `tsc --noEmit`.** | The bundle includes the AWS SDK, so versions are pinned by `package-lock.json` instead of whatever the Lambda runtime ships. |
| D9 | **Infrastructure stays out of the app.** The queue, DLQ, table, event source mapping and IAM role are provisioned elsewhere. | Same principle as the earlier specs. This spec lists what the infrastructure needs (see [AWS configuration](#aws-configuration-for-later-deployment)) but doesn't create it. |

## Current state (for reference)

About 1,060 lines of Java including tests; the logic itself is about 150 lines.

| Piece | What it does |
|---|---|
| `MatchCompletionListener` | `@SqsListener` on `match-completion-queue.fifo`. Deserialises the body to `MatchState` with Spring's `ObjectMapper` (unknown properties ignored) and calls the service. Throwing leaves the message on the queue for retry; after `maxReceiveCount` 3 it goes to `match-completion-queue-dlq.fifo`. |
| `MatchCompletionService.persistMatchStats` | `LOCAL` / `AI`: updates the initiator only. `REMOTE`: updates both players. The winner is whoever has more `legsWon` (a draw counts as a challenger win). |
| `applyMatchStats` | Initialises `lifetimeStats` if absent. Increments `gamesPlayed` and, for the winner, `gamesWon`. Keeps the max `highestCheckout`. For 501 games only, keeps the lowest non-zero `bestLeg`. Adds the 100+, 140+, 180, darts-thrown and total-score counts. |
| `updateUserStats` | Strongly consistent read, apply, versioned put. On `ConditionalCheckFailedException` re-reads and retries, up to 3 attempts, then throws. A missing user is logged and skipped (not an error). |
| `UserRepository` | `DynamoDbEnhancedClient` over table `users` (`DYNAMODB_USERS_TABLE`), full-item put with `@DynamoDbVersionAttribute`. |

Producer (match-engine `MatchCompletionPublisher`): one fixed `MessageGroupId` for all messages, `MessageDeduplicationId` = `matchId`. So messages are processed one at a time, in order.

The existing tests (`MatchCompletionServiceTest`, `MatchCompletionListenerTest`, `UserRepositoryIntegrationTest`) describe the behaviour to keep, and are ported one for one.

## Target design

### Layout

```
match-completion-service/
  package.json, package-lock.json, tsconfig.json, vitest.config.ts
  Dockerfile               multi-stage: build, lambda (default), local-poller
  .dockerignore
  src/
    handler.ts             Lambda entry: SQSEvent -> SQSBatchResponse
    match-state.ts         zod schema + MatchState / UserMatchState types
    match-completion.ts    persistMatchStats, applyMatchStats (pure), retry loop
    user-repository.ts     findById (consistent read), saveLifetimeStats (conditional UpdateItem)
    config.ts              table name, logger
  build.mjs                esbuild: dist/handler.mjs (and dist/sqs-poller.mjs with --poller)
  local/
    sqs-poller.ts          local stand-in for the SQS event source mapping (D3)
    batch-outcome.ts       the poller's "which messages to delete" rule, without I/O
  events/
    match-complete.json    sample SQSEvent, for invoking the function by hand
  test/
    fixtures/producer-message.json   the producer-shaped JSON from MatchCompletionListenerTest
    match-completion.test.ts
    handler.test.ts
    batch-outcome.test.ts
    user-repository.integration.test.ts
```

All Java sources, `pom.xml`, `mvnw*` and `.mvn` are deleted.

### Handler

```ts
// Async processor: recordHandler returns a promise, which the sync processor would not await (D4).
const processor = new SqsFifoPartialProcessorAsync();

export const handler = async (event: SQSEvent, context: Context) =>
  processPartialResponse(event, recordHandler, processor, {
    context,
    throwOnFullBatchFailure: false,
  });

async function recordHandler(record: SQSRecord) {
  const matchState = MatchStateSchema.parse(JSON.parse(record.body));
  logger.info('Received match complete message', { matchId: matchState.matchId });
  await persistMatchStats(matchState, userRepository);
}
```

- Clients (`DynamoDBDocumentClient`) are created once at module scope, so warm invocations reuse them.
- Logging uses Powertools `Logger` (JSON, with the request ID). The log messages and fields match today's: received, persisted (with the per-stat values), user not found (error), retrying after conflict (warn).
- The handler doesn't need the queue name; the event source mapping supplies the messages.

### Writing stats (D5)

`findById` does a `GetItem` with `ConsistentRead: true` and reads only `idpSubject`, `lifetimeStats` and `version`. Any missing `lifetimeStats` field is read as 0.

`saveLifetimeStats(subject, stats, readVersion)` does an `UpdateItem`:

| Read version | UpdateExpression | ConditionExpression |
|---|---|---|
| present (`n`) | `SET lifetimeStats = :stats, version = :next` | `attribute_exists(idpSubject) AND version = :expected` |
| absent | `SET lifetimeStats = :stats, version = :next` | `attribute_exists(idpSubject) AND attribute_not_exists(version)` |

`:expected` is `n` and `:next` is `n + 1`, worked out in code (`:next` is 1 when the read version is absent). DynamoDB doesn't accept arithmetic on two placeholders written as `:n+1`.

This is the same rule the Java enhanced client's version extension applies, so match-engine's versioned saves keep detecting conflicts with this one. `attribute_exists(idpSubject)` stops an update from creating a user that was deleted between the read and the write.

`:stats` always holds all nine `LifetimeStats` fields (`gamesPlayed`, `gamesWon`, `highestCheckout`, `bestLeg`, `oneHundredPlusScores`, `oneHundredFortyPlusScores`, `oneHundredEightyScores`, `numberOfDartsThrown`, `totalScore`), with the same names as match-engine's `LifetimeStats.java`, and no others.

`ConditionalCheckFailedException` triggers the same re-read and retry loop as today (3 attempts, then throw). A deleted user needs no special case: the condition fails, the retry re-reads, finds no user, and logs and skips it, as today.

### Message validation (D6)

`MatchStateSchema` covers only the fields the logic uses: `matchId`, `matchStatus`, `gameMode`, `initialStartingScore`, and for each player `subject`, `legsWon`, `highestCheckout`, `bestLeg`, `oneHundredCount`, `oneHundredAndFortyCount`, `oneHundredAndEightyCount`, `totalMatchScore`, `totalMatchDartsThrown`.

- Objects use zod's default (strip unknown keys), so `location`, `scores` and future producer fields are ignored.
- Numeric fields accept a missing value or `null` as 0, as Jackson does for Java `int` (it doesn't fail on `null` for primitives). `.default(0)` alone only covers a missing field, so use a preprocess step, e.g. `z.preprocess(v => v ?? 0, z.number().int())`.
- The challenged player's `subject` is `z.string().nullable()`. For `LOCAL` and `AI` matches it's a placeholder from the UI (`"user2_subject"`, `"AI Opponent"`) that nothing reads, so a change there mustn't send every local match to the DLQ. `REMOTE` matches use it; if it's `null` there, `persistMatchStats` throws before writing anything, so the record fails and is dead-lettered (today the `null` key makes the DynamoDB call throw). The initiator's `subject` stays a required string.
- `gameMode` and `matchStatus` are `z.enum([...])` with the Java enum values.
- A body that isn't JSON or fails the schema throws, so that record (and the rest of the batch, per D4) is retried and then dead-lettered. Same as today.

## Local development

### Compose services

```yaml
match-completion-service:          # the Lambda image, running under the RIE
  build: { context: ./match-completion-service, target: lambda }
  ports: ["8082:8080"]              # RIE invoke endpoint, for manual invokes
  environment:
    AWS_ENDPOINT_URL_DYNAMODB: http://dynamodb-local:8000
    DYNAMODB_USERS_TABLE: users
    AWS_REGION: eu-west-2
    AWS_ACCESS_KEY_ID: x
    AWS_SECRET_ACCESS_KEY: x
  depends_on: { dynamodb-init: { condition: service_completed_successfully } }

match-completion-trigger:          # stands in for the SQS event source mapping
  build: { context: ./match-completion-service, target: local-poller }
  environment:
    AWS_ENDPOINT_URL_SQS: http://elasticmq:9324
    QUEUE_NAME: match-completion-queue.fifo
    FUNCTION_URL: http://match-completion-service:8080/2015-03-31/functions/function/invocations
    BATCH_SIZE: "10"
    AWS_REGION: eu-west-2
    AWS_ACCESS_KEY_ID: x
    AWS_SECRET_ACCESS_KEY: x
  depends_on: [elasticmq, match-completion-service]
```

Both join `app-network`. The host port 8082 stays the same as today.

### The poller (`local/sqs-poller.ts`)

Roughly 80 lines, built into its own Dockerfile target so it never ships in the Lambda image. In a loop:

1. `ReceiveMessage` with `MaxNumberOfMessages: BATCH_SIZE`, `WaitTimeSeconds: 20`, `MessageSystemAttributeNames: ['All']`.
2. Build an `SQSEvent`: one record per message with `messageId`, `receiptHandle`, `body`, `attributes` (including `MessageGroupId`, `ApproximateReceiveCount`), `eventSource: 'aws:sqs'`, and a local `eventSourceARN`.
3. `POST` it to `FUNCTION_URL`.
4. Delete messages as the real event source mapping does:
   - success with `batchItemFailures`: delete every record not listed
   - success with no failures: delete all
   - function error (non-2xx, or an `errorType` in the body): delete none

   With `throwOnFullBatchFailure: false` (D4), record failures always come back as `batchItemFailures`, so the "function error" case only covers crashes, timeouts and the RIE being unreachable. The poller still handles it, because the real event source mapping does.
5. Messages that aren't deleted become visible again after the queue's visibility timeout, and ElasticMQ moves them to the DLQ after `maxReceiveCount`. Retry and dead-lettering therefore behave as in AWS.

It retries with backoff if the RIE isn't up yet, and logs each batch (message IDs, outcome).

**Fidelity:** the image, handler, SDK calls, partial-batch response and DLQ redrive are all real. What's emulated is the event source mapping's polling and deletion, and the RIE gives no cold-start, memory-limit or timeout enforcement beyond a basic timeout.

### Manual invoke

`curl -XPOST localhost:8082/2015-03-31/functions/function/invocations -d @match-completion-service/events/match-complete.json` runs the function on a sample event without going through SQS. Useful when working on the handler on its own.

### Queue config (`elasticmq/elasticmq.conf`)

Raise `defaultVisibilityTimeout` on `match-completion-queue.fifo` from 30 to **60 seconds**, the same as the AWS setting below. AWS recommends a visibility timeout of at least 6 × the function timeout (10 s).

### Dev loop without Docker

`npm test` runs the unit tests with no containers. `npm run test:integration` starts DynamoDB Local with Testcontainers. Neither needs the compose stack.

## Testing

### Unit tests (Vitest)

Port `MatchCompletionServiceTest` case for case, with an in-memory fake `UserRepository`:
- local match updates only the initiator and initialises missing stats
- remote match updates both users with the correct winner
- existing stats are accumulated and only improved records replaced
- best leg only recorded for 501
- missing user is skipped without failing
- conflict is retried against the latest copy
- gives up after 3 attempts and throws

Port `MatchCompletionListenerTest` as `handler.test.ts`, using the producer-shaped fixture:
- the fixture is parsed and `persistMatchStats` gets the expected values; `location` and `scores` are ignored
- missing numeric fields and `null` numeric fields both become 0
- a `LOCAL` match with a `null` challenged `subject` is accepted; a `REMOTE` one fails
- malformed JSON and an unknown `gameMode` are reported as batch item failures (the handler returns them, it doesn't throw, even when the batch has only one record)
- a DynamoDB error from `persistMatchStats` is reported as a batch item failure (ports "persistence failure propagates")
- **the handler awaits the record handler:** a `persistMatchStats` that rejects asynchronously is reported as a failure, not a success (guards against the sync processor, D4)
- **FIFO partial batch:** in a batch of 3 where record 2 fails, record 1 is not reported, records 2 and 3 are
- **whole batch fails:** when record 1 fails, all records are returned in `batchItemFailures` and the handler doesn't throw

Poller: unit-test the "which messages to delete" rule for the three outcomes in step 4.

### Integration tests (Testcontainers for Node, `amazon/dynamodb-local:2.6.1`)

Port `UserRepositoryIntegrationTest`, against a uniquely named table per test:
- round trip of all `LifetimeStats` fields
- **saving stats keeps every other attribute** (`email`, `name`, `location`, `roles`) and bumps `version` 1 → 2
- a save from an out-of-date version is rejected
- a save to a user with no `version` attribute sets it to 1
- **a save for a user that doesn't exist fails and creates nothing**
- `findById` returns nothing for a missing user

### Manual end-to-end check

`docker compose up --build --remove-orphans`, then:
1. Log in and finish a local match.
2. Check `match-completion-trigger` logs a batch with no failures, and the function logs "Match stats persisted".
3. Check the user's `lifetimeStats` in DynamoDB Local, and that `roles`, `email` and `name` are unchanged and `version` went up by one.
4. Send a malformed message to the queue with the AWS CLI. Check it's retried 3 times, then appears on `match-completion-queue-dlq.fifo`. Expect this to take about 3 minutes: each retry waits for the 60-second visibility timeout.

## AWS configuration (for later deployment)

Not built by this work (D9). Recorded so the function is written to fit it.

| Setting | Value | Why |
|---|---|---|
| Event source mapping | `match-completion-queue.fifo`, batch size 10, `FunctionResponseTypes: [ReportBatchItemFailures]` | Required for D4 |
| Function timeout | 10 s | Each record is 1–2 reads and writes; 3 retries in the worst case |
| Memory | 256 MB | Plenty for this; raise if cold starts matter (CPU scales with memory) |
| Queue visibility timeout | 60 s | AWS recommends at least 6 × function timeout |
| DLQ redrive | `maxReceiveCount` 3 (unchanged) | |
| Env | `DYNAMODB_USERS_TABLE` | |
| IAM | `dynamodb:GetItem`, `dynamodb:UpdateItem` on the `users` table; `sqs:ReceiveMessage`, `DeleteMessage`, `GetQueueAttributes`, `ChangeMessageVisibility` on the queue (the managed `AWSLambdaSQSQueueExecutionRole` covers SQS and logs) | No `PutItem` needed any more (D5) |
| Concurrency | Effectively 1 | One message group means FIFO delivers one batch at a time. That's fine at current volume. |

## Changes outside this service

- `docker-compose.yaml`: replace the `match-completion-service` definition and add `match-completion-trigger`, as above.
- `elasticmq/elasticmq.conf`: visibility timeout 60 s.
- `match-engine/.../model/User.java` and `model/LifetimeStats.java`: update the "keep in step" comments. They currently point at the `User` class in match-completion-service, which is deleted. The new rule: match-engine saves the whole item, so `LifetimeStats.java` must map every field the Lambda writes (listed under [Writing stats](#writing-stats-d5)), with the same names, or a profile save erases them. Name `match-completion-service/src/user-repository.ts` as the other side.
- `README.md`: add Node (the version chosen in D2) and npm to the prerequisites for running the tests.

## Risks and known limitations

- **Two languages in the repo.** Build tooling, dependency updates and CI now cover both Maven and npm. This is the main lasting cost of the migration.
- **No shared message contract.** The producer is Java and the consumer TypeScript, so a renamed field in match-engine's `MatchState` would silently become 0 here (D6 defaults). The fixture JSON is the guard. A follow-up could have match-engine's `MatchCompletionPublisherTest` assert its output against the same fixture file.
- **The stats shape is now a contract between two languages.** match-engine still saves the whole user item, so on a profile edit it reads `lifetimeStats` into `LifetimeStats.java` and writes it back. A field the Lambda adds that the Java class doesn't map is erased by the next profile save, with no error. A field renamed on one side reads as 0 on the other. Before, the Java compiler and two near-identical classes made this visible; now only the comments (see [Changes outside this service](#changes-outside-this-service)) and the integration tests guard it. A follow-up could share a fixture of a stored user item that both test suites read, or move match-engine's profile save to an `UpdateItem` on `name` and `location` only, which ends the coupling.
  - **Update 2026-12-05: removed.** `specs/match-engine-to-typescript-lambda-mvp.md` D7 did exactly that: match-engine now writes only `name` and `location` on a profile edit, and leaves `version` alone, so it can no longer erase stats fields, and `version` guards only `lifetimeStats`. A renamed field still reads as 0 on the other side; match-engine's publisher test now checks the message against this service's schema and fixture.
- **Double-counting on retry (fixed after the port).** For a REMOTE match, if the first player's update succeeded and the second's failed, the retry counted the first player's stats again. Each stats update now also writes `lastAppliedMatchId` on the user item, and a user who already has the message's `matchId` is skipped. One marker per user is enough because every message shares one FIFO message group, so nothing else is processed while a message is retried. Still not covered: a message with no `matchId`, and a message redriven from the DLQ after later matches were applied.
- **Local fidelity.** The poller emulates the event source mapping; it doesn't emulate scaling, cold starts or throttling. Those can only be checked in AWS.
- **Cold starts.** A bundled Node function of this size typically cold-starts in a few hundred ms. Nobody waits on it (stats are asynchronous), so it doesn't matter here.

## Out of scope

- Provisioning anything in AWS (ECR repo, function, event source mapping, IAM, alarms), or picking the IaC tool.
- Idempotency in the original port (added later; see Risks).
- One message group per match instead of a single fixed group. Note that the `lastAppliedMatchId` marker relies on the single group: with several groups, another match could overwrite a user's marker while a message waits to be retried.
- Replacing the read-then-write with atomic `ADD` / conditional `SET` updates that need no read. Possible, but the max/min rules for `highestCheckout` and `bestLeg` make it fiddly, and the retry loop works.
- Migrating any other service off Java.

## Effort and complexity assessment

**Overall: low to moderate.** About **1.5–2.5 days** for a developer comfortable with TypeScript and AWS, or a single focused session with Claude doing the implementation and you reviewing.

The service is the easiest one in the project to move. It's small (about 150 lines of real logic), stateless, has no HTTP API, no auth and one input and one output. Its behaviour is already pinned down by tests that port across directly. Most of the work isn't the rewrite; it's the Lambda-specific parts and the local emulation around it.

| Phase | Estimate | Complexity | Notes |
|---|---|---|---|
| Project scaffold (package.json, tsconfig, esbuild, Vitest, Dockerfile targets) | 2–3 h | Low | Boilerplate |
| Port model, logic and retry loop + unit tests | 2–3 h | Low | Mechanical; the Java tests are the checklist |
| `UserRepository` with conditional `UpdateItem` + Testcontainers tests | 3–4 h | **Moderate** | Version semantics must match the Java enhanced client exactly, or conflicts go undetected between services |
| Handler with FIFO partial batch + tests | 1–2 h | Low–moderate | Powertools does the hard part; the test for "stop at first failure" matters |
| Local poller + compose + ElasticMQ change | 3–4 h | Moderate | The only genuinely new piece. Delete semantics must match the event source mapping, or local retries/DLQ behave differently from AWS |
| End-to-end check, remove Java, docs | 1–2 h | Low | |
| **Total** | **~12–18 h** | | |

**Where the risk actually is**, in order:
1. **Optimistic-locking and stats-shape compatibility** with match-engine (D5). Get the version rule wrong and stats or profile edits are silently overwritten; write a stats field match-engine doesn't map and a profile save erases it. Mitigated by the integration tests in the list above and the field list under [Writing stats](#writing-stats-d5).
2. **Behaviour parity of deserialisation** (D6). Jackson's defaults are lenient in specific ways (missing and `null` ints become 0); zod is strict by default. Mitigated by the producer fixture and the missing/`null`-to-0 tests.
3. **Awaiting the record handler** (D4). Using the sync batch processor with an async handler compiles. Depending on the Powertools version it either deletes failed messages or fails every message. Mitigated by the handler tests: all of them fail with the sync processor (checked).
4. **Local event source emulation** (D3). Low technical difficulty, but easy to get subtly different from AWS (e.g. deleting a whole batch on partial failure).

**Is it worth it?** On its own merits the gain is modest: smaller image, much faster cold starts than Spring Boot on Lambda, cheaper idle cost, and a simpler stats write (D5). The honest alternative is to keep Java and run it on Lambda with Spring Cloud Function plus SnapStart, which avoids a second language but keeps a heavier artifact and the full-item save. If you expect to write more Lambdas, or move other services to TypeScript later, the TypeScript route sets up the pattern (image, poller, Testcontainers) that the next one can reuse, and that tips it in favour.

## Instructions for implementation

First, inspect `match-completion-service`, `match-engine`'s `MatchCompletionPublisher`, `docker-compose.yaml` and `elasticmq/elasticmq.conf`. Confirm the current state described above still holds, check which Lambda Node.js runtime is current (D2), and explain any differences or new assumptions before modifying code. Once the plan is confirmed, build the TypeScript service alongside the Java one, get the unit and integration tests passing, switch `docker-compose.yaml` over and run the manual end-to-end check, and only then delete the Java sources. Add an Implementation notes section to this spec recording anything that differed.

### Commit order

Do the TypeScript rewrite and the move to Lambda as one piece of work on one branch, not as two stages. Nothing is deployed yet, so there's no live switchover to protect, and a separate TypeScript-only stage would need its own SQS consumer that the Lambda stage then throws away. The commits below still split the work so each part can be reviewed and reverted on its own. Commits 1 to 3 add TypeScript files next to the Java ones (`src/*.ts` beside `src/main/java`) and change nothing that runs, so the compose stack keeps using the Java service until commit 4.

| # | Commit | Contents | Done when |
|---|---|---|---|
| 1 | Scaffold, stats logic and retry loop | `package.json`, `package-lock.json`, `tsconfig.json`, `vitest.config.ts`, esbuild script; `match-completion.ts` (`persistMatchStats`, `applyMatchStats`, retry loop) against a `UserRepository` interface; the ported `MatchCompletionServiceTest` cases with an in-memory fake | `npm test` and `tsc --noEmit` pass |
| 2 | DynamoDB repository | `user-repository.ts` (`findById`, conditional `UpdateItem`), `config.ts`; the Testcontainers integration tests | `npm run test:integration` passes. The riskiest commit (version rule and stats fields, D5): review it on its own |
| 3 | Message validation and batch handler | `match-state.ts` (zod schema), `handler.ts` (async FIFO processor, D4); `test/fixtures/producer-message.json`, `handler.test.ts`, `events/match-complete.json` | All unit tests pass, including the async-failure and whole-batch-failure cases |
| 4 | Run it as a Lambda locally | Multi-stage `Dockerfile` (replacing the Java one) and `.dockerignore`; `local/sqs-poller.ts` and its tests; `docker-compose.yaml` (`match-completion-service` and `match-completion-trigger`); `elasticmq.conf` visibility timeout | The manual end-to-end check passes, including the DLQ step |
| 5 | Remove Java and update docs | Delete the Java sources, `pom.xml`, `mvnw*`, `.mvn`; update the comments in match-engine's `User.java` and `LifetimeStats.java`; `README.md` prerequisites; Implementation notes in this spec; set **Status** to implemented | `git grep` finds no remaining references to the Java service's classes |

If commit 4's end-to-end check fails and can't be fixed quickly, reverting commit 4 puts the Java service back in compose; commits 1 to 3 can stay.

## Implementation notes

Implemented on `aws-migration` in the five commits planned above. What differed from the plan, or was decided along the way:

**Versions**
- **Node.js 26** (D2): Lambda added `nodejs26.x` in November 2026, and the `public.ecr.aws/lambda/nodejs:26` image has Node 26.14.0 and npm 11.21.3.
- Dependencies, pinned exactly: Powertools 2.37 (batch, logger), AWS SDK 3.1184, zod 4.6, TypeScript 7.0 (the native compiler), esbuild 0.28, Vitest 5.1, Testcontainers 12.2. None of the major-version changes since the spec was written needed design changes.
- npm 11.21 blocks dependency install scripts by default. Five packages have one (`esbuild`, plus `ssh2`, `cpu-features`, `protobufjs` and `fsevents` via Testcontainers); none is needed, so none is approved.

**Code**
- `match-state.ts` landed in commit 1, not 3: the logic's types come from the schema.
- `matchId` and `matchStatus` are optional (`nullish`), as Jackson left a missing one `null` and the Java code never failed on it. An unknown `matchStatus` value still fails, as planned.
- A `REMOTE` match with a `null` challenged subject throws before writing anything, so the initiator isn't updated and then the message retried (which would double-count).
- The Powertools sync processor doesn't silently succeed with an async handler, as the review assumed: in 2.37 it throws `AsyncHandlerNotSupportedError`. D4 is corrected. Swapping the handler to the sync processor makes all 14 handler tests fail, so the mistake can't pass the tests.
- The poller's delete rule is in `local/batch-outcome.ts` so it's unit-tested without SQS. As in AWS, a response it can't use (not JSON, or a `batchItemFailures` entry with an empty or unknown ID) counts as a whole-batch failure. The poller waits for the queue and the RIE before its first receive, so start-up doesn't use up receive counts.
- esbuild uses `mainFields: ['module', 'main']` and a `createRequire` banner, so CommonJS code bundled into the ESM output can still `require` Node built-ins. The handler bundle is about 1.7 MB, unminified, with a source map (`NODE_OPTIONS=--enable-source-maps`).

**Docker and compose**
- The build stage uses the Lambda base image itself, so `npm ci` runs with the same npm that wrote `package-lock.json`. The `local-poller` target reuses that image with `node` as the entrypoint, instead of pulling a separate Node image.
- Compose sets `AWS_LAMBDA_FUNCTION_TIMEOUT=10` so the RIE enforces the same timeout as AWS. `match-completion-service` no longer depends on `elasticmq`; `match-completion-trigger` does.
- Under the RIE, the logs show a placeholder function ARN, name and memory size (`test_function`, 3008 MB). That's the emulator, not configuration.

**Docs**
- `README.md` was only a title, so it gained a short "Running the tests" section instead of an entry in a prerequisites list.
- The match-engine comments in `User.java` and `LifetimeStats.java` now name `match-completion.ts` as the other side of the stats contract.

**End-to-end check (2026-12-04)**
- Done against the running compose stack, standing in for the UI: a user seeded in DynamoDB Local shaped like match-engine's registration, then a producer-shaped `LOCAL` message sent to the queue. Result: the poller logged a successful batch and deleted the message; the function logged "Received" and "Match stats persisted"; the item had all nine stats, unchanged `email`, `name`, `location` and `roles`, and `version` 1 → 2.
- The malformed-message step passed: tried three times, 60 s apart, then on `match-completion-queue-dlq.fifo` (about 3 minutes).
- The manual invoke with `events/match-complete.json` returned `{"batchItemFailures":[]}` and logged "User not found", as the Java service did.
- **Not yet done:** finishing a real match in the UI after signing in, then editing the profile. The second step is the one live check that match-engine's whole-item save keeps the stats this function wrote.
