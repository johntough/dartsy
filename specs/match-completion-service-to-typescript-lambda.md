# Spec: Rewrite match-completion-service as a TypeScript AWS Lambda

**Status:** Proposed. Not yet implemented.

## Goal

Replace the Spring Boot match-completion-service with a TypeScript function on Node.js, shaped as an AWS Lambda triggered by the `match-completion-queue.fifo` SQS queue. Behaviour must not change: the same messages produce the same updates to `users.lifetimeStats`.

Locally, the function must run under `docker compose` on OrbStack with the rest of the stack (ElasticMQ, DynamoDB Local, match-engine). A completed match in the UI should still update lifetime stats end to end.

## Decisions

| # | Decision | Notes |
|---|---|---|
| D1 | **Package as a container image** built from `public.ecr.aws/lambda/nodejs`. | The same image runs locally (the base image includes the Lambda Runtime Interface Emulator, RIE) and in AWS (pushed to ECR). One artifact, tested locally as it will run. A zip of the same esbuild bundle remains an option at deploy time; nothing in the code depends on the choice. |
| D2 | **Node.js 24** (`nodejs:24` base image / `nodejs24.x`), falling back to 22 if 24 isn't available in the target region. | Current LTS. Check the runtime list when implementing. |
| D3 | **Locally, emulate the SQS event source mapping with a small poller container.** | Lambda's SQS trigger is AWS-side and doesn't exist locally. The poller long-polls ElasticMQ, sends each batch to the RIE invoke endpoint as an `SQSEvent`, and deletes the messages that succeeded. Details under [Local development](#local-development). |
| D4 | **Partial batch responses with FIFO semantics**, using Powertools for AWS Lambda's `SqsFifoPartialProcessor`. | The event source mapping enables `ReportBatchItemFailures`. On the first failed record, that record **and every later record in the batch** are reported as failed, so order is kept within the message group. This replaces Spring's "throw to leave the message on the queue". |
| D5 | **Write stats with `UpdateItem` on `lifetimeStats` and `version` only**, instead of putting the whole user item. | Removes this service from the "three `User` classes must stay in sync" risk (see the DynamoDB spec). The write is still conditional on `version`, so it stays compatible with the optimistic locking used by authentication and match-engine. |
| D6 | **Validate the message with zod**, matching Jackson's current leniency. | Unknown fields are ignored. Missing numeric fields default to 0, like Java `int`. An unknown `gameMode` or `matchStatus` fails the record, as Jackson does today, so it's retried and then dead-lettered. |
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
  local/
    sqs-poller.ts          local stand-in for the SQS event source mapping (D3)
  events/
    match-complete.json    sample SQSEvent, for invoking the function by hand
  test/
    fixtures/producer-message.json   the producer-shaped JSON from MatchCompletionListenerTest
    match-completion.test.ts
    handler.test.ts
    user-repository.integration.test.ts
```

All Java sources, `pom.xml`, `mvnw*` and `.mvn` are deleted.

### Handler

```ts
const processor = new SqsFifoPartialProcessor();

export const handler = async (event: SQSEvent, context: Context) =>
  processPartialResponseSync(event, recordHandler, processor, { context });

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
| present (`n`) | `SET lifetimeStats = :stats, version = :n+1` | `attribute_exists(idpSubject) AND version = :n` |
| absent | `SET lifetimeStats = :stats, version = :1` | `attribute_exists(idpSubject) AND attribute_not_exists(version)` |

This is the same rule the Java enhanced client's version extension applies, so the other services' versioned saves keep detecting conflicts with this one. `attribute_exists(idpSubject)` stops an update from creating a user that was deleted between the read and the write.

`ConditionalCheckFailedException` triggers the same re-read and retry loop as today (3 attempts, then throw).

### Message validation (D6)

`MatchStateSchema` covers only the fields the logic uses: `matchId`, `matchStatus`, `gameMode`, `initialStartingScore`, and for each player `subject`, `legsWon`, `highestCheckout`, `bestLeg`, `oneHundredCount`, `oneHundredAndFortyCount`, `oneHundredAndEightyCount`, `totalMatchScore`, `totalMatchDartsThrown`.

- Objects use zod's default (strip unknown keys), so `location`, `scores` and future producer fields are ignored.
- Numeric fields are `z.number().int().default(0)`.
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
- missing numeric fields default to 0
- malformed JSON and an unknown `gameMode` are reported as batch item failures
- **FIFO partial batch:** in a batch of 3 where record 2 fails, record 1 is not reported, records 2 and 3 are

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
4. Send a malformed message to the queue with the AWS CLI. Check it's retried 3 times, then appears on `match-completion-queue-dlq.fifo`.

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
- `authentication/.../User.java` and `match-engine/.../User.java`: update the "keep in step" comments. match-completion-service no longer writes the whole item, so only those two classes have to stay in sync.
- `README.md`: add Node 24 and npm to the prerequisites for running the tests.

## Risks and known limitations

- **Two languages in the repo.** Build tooling, dependency updates and CI now cover both Maven and npm. This is the main lasting cost of the migration.
- **No shared message contract.** The producer is Java and the consumer TypeScript, so a renamed field in match-engine's `MatchState` would silently become 0 here (D6 defaults). The fixture JSON is the guard. A follow-up could have match-engine's `MatchCompletionPublisherTest` assert its output against the same fixture file.
- **Double-counting on retry (unchanged).** For a REMOTE match, if the first player's update succeeds and the second's fails, the retry counts the first player's stats again. Batching doesn't make this worse, because FIFO partial failure only retries from the failed record onward. A fix would be idempotency on `matchId`, for example Powertools' idempotency utility or a processed-match marker written in the same update. Out of scope.
- **Local fidelity.** The poller emulates the event source mapping; it doesn't emulate scaling, cold starts or throttling. Those can only be checked in AWS.
- **Cold starts.** A bundled Node function of this size typically cold-starts in a few hundred ms. Nobody waits on it (stats are asynchronous), so it doesn't matter here.

## Out of scope

- Provisioning anything in AWS (ECR repo, function, event source mapping, IAM, alarms), or picking the IaC tool.
- Idempotency (see Risks).
- One message group per match instead of a single fixed group.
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
1. **Optimistic-locking compatibility** with the two Java services (D5). Get this wrong and stats or profile edits are silently overwritten. Mitigated by the integration tests in the list above.
2. **Behaviour parity of deserialisation** (D6). Jackson's defaults are lenient in specific ways; zod is strict by default. Mitigated by the producer fixture and the default-0 tests.
3. **Local event source emulation** (D3). Low technical difficulty, but easy to get subtly different from AWS (e.g. deleting a whole batch on partial failure).

**Is it worth it?** On its own merits the gain is modest: smaller image, much faster cold starts than Spring Boot on Lambda, cheaper idle cost, and a simpler stats write (D5). The honest alternative is to keep Java and run it on Lambda with Spring Cloud Function plus SnapStart, which avoids a second language but keeps a heavier artifact and the full-item save. If you expect to write more Lambdas, or move other services to TypeScript later, the TypeScript route sets up the pattern (image, poller, Testcontainers) that the next one can reuse, and that tips it in favour.

## Instructions for implementation

First, inspect `match-completion-service`, `match-engine`'s `MatchCompletionPublisher`, `docker-compose.yaml` and `elasticmq/elasticmq.conf`. Confirm the current state described above still holds, check which Lambda Node.js runtime is current (D2), and explain any differences or new assumptions before modifying code. Once the plan is confirmed, build the TypeScript service alongside the Java one, get the unit and integration tests passing, switch `docker-compose.yaml` over and run the manual end-to-end check, and only then delete the Java sources. Add an Implementation notes section to this spec recording anything that differed.
