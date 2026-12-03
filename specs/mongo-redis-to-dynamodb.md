# Spec: Migrate MongoDB and Redis to DynamoDB

**Status:** Implemented on branch `aws-migration`. See [Implementation notes](#implementation-notes) for where the implementation differs from or adds to this spec.

## Goal

Replace MongoDB (user profiles and lifetime stats) and Redis (in-progress match state) with DynamoDB, so that every service has a single, AWS-native datastore. Locally, use DynamoDB Local via Docker Compose, the same way ElasticMQ stands in for SQS.

## Decisions

| # | Decision | Notes |
|---|---|---|
| D1 | **No data migration.** Deploy against empty tables. | Users are recreated on their next login by `CustomOidcUserService.findOrCreateUser`. Lifetime stats start again from zero. In-progress matches at cutover are lost. |
| D2 | **Two tables:** `users` and `matches`. | Different owners, access patterns and expiry needs. Nothing reads both in one query. |
| D3 | **Keep the per-service `User` classes and full-item saves.** Fix the mapping by adding the missing getters and setters. | Smaller change than switching to per-attribute `UpdateItem` writes. The cost is that the three `User` copies must be kept in sync (see Risks). |
| D4 | **Optimistic locking** on `users` with a version attribute, and retry on conflict. | Fixes the existing race where match-engine's profile save overwrites stats saved by match-completion-service. |
| D5 | **`matches` stores `MatchState` as a JSON string**, with a few top-level attributes. | Mirrors today's Redis usage, where the whole state is always read and written. Keeps DynamoDB annotations off `MatchState`, which is also the WebSocket/REST payload. |
| D6 | **TTL on `matches`** using an `expiresAt` attribute (epoch seconds), refreshed on every save. | Redis currently has no expiry, so every match is kept forever. |
| D7 | **Tables are created outside the apps.** Locally, a one-shot init container creates them. | Same principle as the SQS queues in `elasticmq/elasticmq.conf`. The apps never create tables. |
| D8 | **Store `roles` as `List<String>`, not `Set<String>`.** | DynamoDB rejects empty sets. |
| D9 | **Use Spring Cloud AWS's DynamoDB module** (`spring-cloud-aws-starter-dynamodb`, version 3.4.0, already in the BOM from the SQS work). | Spring Data has no official DynamoDB support. Repositories are small classes over the auto-configured `DynamoDbEnhancedClient`, not `DynamoDbTemplate` (see Table names). |

## Current state (for reference)

### MongoDB: collection `user`, shared by three services

| Service | Operations | Lookup |
|---|---|---|
| authentication | `CustomOidcUserService.findOrCreateUser`: `findById`, then `save` only if the user is new. `AuthService.getAuthenticatedUserDetails`: `findById`. **Never updates an existing user.** | by `idpSubject` |
| match-engine | `UserService.updateUserProfile`: `findById` + `save` (name, location). `getLifetimeStatsForUser`: `findById`. `getRemoteUsers`: `findByIdpSubjectNot` | by `idpSubject`, plus **all users except me** |
| match-completion-service | `MatchCompletionService.updateUserStats`: `findById` + `save` | by `idpSubject` |

### Redis: match-engine only

Keys are `match:{matchId}`, and each value is the whole `MatchState` as JSON. There is no TTL.

| Where | Operation |
|---|---|
| `MatchService.configureRemoteMatch` / `configureLocalMatch` | `set` |
| `MatchService.getMatchState` (`GET match/restore/{id}`, used by the UI) | `get` |
| `ScoreService.updateRemoteMatchState` / `updateLocalMatchState` | `get` + `set` on every turn |
| `MatchService.getActiveMatchIds` (`GET matches/active`, **not used by the UI**) | `KEYS match:*`, then filter to `IN_PROGRESS` |

Redis is not used for pub/sub, sessions or the WebSocket broker. Those are in-memory (`enableSimpleBroker`, the SSE emitters in `MatchRequestService`), so removing Redis loses no ability to run multiple instances.

## Target design

### Table `users`

| Attribute | Type | Owner | Notes |
|---|---|---|---|
| `idpSubject` | S | authentication | **Partition key** |
| `email` | S | authentication | |
| `name` | S | authentication (create), match-engine (update) | |
| `location` | S | match-engine | |
| `roles` | L (of S) | authentication | Read on every login to build the user's permissions. Must never be lost. |
| `lifetimeStats` | M | match-completion-service | Absent until the user's first completed match |
| `version` | N | all | `@DynamoDbVersionAttribute` (D4) |

### Table `matches`

| Attribute | Type | Notes |
|---|---|---|
| `matchId` | S | **Partition key** |
| `matchStatus` | S | Copied from the state, for filtering and debugging |
| `state` | S | `MatchState` serialised with the Spring `ObjectMapper` |
| `expiresAt` | N | Epoch seconds. **TTL attribute.** |

TTL windows (configurable via properties):
- While `REQUESTED` / `IN_PROGRESS`: `now + 24h`, refreshed on every save.
- Once `COMPLETED` / `ABANDONED`: `now + 1h`, so the UI can still restore the result screen.

## Changes by service

### authentication

- **`User`:** add `@DynamoDbBean`, `@DynamoDbPartitionKey` on `getIdpSubject()`, a `version` field with `@DynamoDbVersionAttribute`, and **`getRoles()`** (missing today, so `roles` would never be written). Change `roles` to `List<String>`. Mark `getAuthorities()` `@DynamoDbIgnore`.
- **`UserRepository`:** replace with a class providing `findById` and `create`.
  - `create` must be a **conditional put**: only write if no user with that ID exists. A new item with a null `version` gets this automatically from the version extension; add an explicit condition if not using the version attribute.
  - `findOrCreateUser`: if the conditional create fails because the user already exists, read the user back and return it. That case is two logins arriving at the same time.
- Remove the Mongo dependency and settings, and the embedded-Mongo test dependency.

### match-engine: users

- **`User`:** add `@DynamoDbBean`, `@DynamoDbPartitionKey`, a `version` field, and **`getRoles()` / `setRoles()`** (missing today, so a profile save would erase `roles`). Change `roles` to `List<String>`.
- **`LifetimeStats`:** add `@DynamoDbBean`.
- **`UserRepository`:** replace with a class providing `findById`, `save` and `findAllExcept(idpSubject)`.
  - `findAllExcept` is a `Scan` that excludes the caller's ID, projected to `idpSubject`, `name`, `email` and `location`. It replaces the `UserInfo` interface projection with a small record.
- **`UserService.updateUserProfile`:** on `ConditionalCheckFailedException`, read the user again, reapply the name/location change and save. Try at most 3 times, then fail with a 409/500.

### match-engine: matches

- **New `MatchRecord`** (`@DynamoDbBean`) with the attributes listed above, and a **`MatchStateRepository`** providing:
  - `findById(matchId)`, which **returns empty if `expiresAt <= now`**. DynamoDB deletes expired items in the background, usually within a few days, so expired items can still be read until then.
  - `save(MatchState)`, which serialises the state, sets `matchStatus` and recalculates `expiresAt` according to the TTL windows.
- **`MatchService` and `ScoreService`:** replace the `RedisTemplate` usage, including both `storeInRedis` copies, with `MatchStateRepository`.
- **`GET matches/active` / `MatchService.getActiveMatchIds`: delete.** The UI doesn't use it, and in DynamoDB it would be a full table scan. If it's needed later, add a secondary index on an attribute such as `activeSince` that is only present while `IN_PROGRESS`.
- Delete `RedisConfig`. Remove `spring-boot-starter-data-redis`, the Redis settings in `application.yaml`, and the `SPRING_REDIS_*` environment variables in compose.
- Update the comment in `MatchCompletionPublisher` that mentions Redis.

### match-completion-service

- **`User`:** add `@DynamoDbBean`, `@DynamoDbPartitionKey`, a `version` field, **`setIdpSubject()`** and **`getRoles()` / `setRoles()`**. All three are missing today: the key wouldn't load and stats saves would erase `roles`. Change `roles` to `List<String>`.
- **`LifetimeStats`:** add `@DynamoDbBean` and **`setGamesPlayed()` / `setGamesWon()`**. Both are missing today, so these values would always load as 0 and every match would reset them to 1. Keep the increment methods.
- **`UserRepository`:** replace with a class providing `findById` and `save`.
- **`MatchCompletionService.updateUserStats`:** on `ConditionalCheckFailedException`, read the user again, reapply the stats and save, up to 3 times. If it still fails, throw, so the SQS message is retried and eventually goes to the DLQ.
  - With optimistic locking in place, the single SQS message group could later become one group per match. **Out of scope** for this migration.

### Local infrastructure (`docker-compose.yaml`)

- **Remove** `mongo`, `redis`, and the `mongo-data` and `redis-data` volumes.
- **Add** `dynamodb-local` (`amazon/dynamodb-local`, in-memory mode, port 8000).
- **Add** a `dynamodb-init` one-shot service (`amazon/aws-cli`) that waits for DynamoDB Local, then:
  - runs `create-table` for `users` and `matches` (`PAY_PER_REQUEST`)
  - runs `update-time-to-live` on `matches` for `expiresAt`
  - keeps the script in `dynamodb/init.sh`
- **Services:** replace `SPRING_DATA_MONGODB_URI` with `SPRING_CLOUD_AWS_DYNAMODB_ENDPOINT: http://dynamodb-local:8000`. Add the same `AWS_REGION` and dummy credentials already used for SQS to the `authentication` service. Make all three services wait for `dynamodb-init` to complete successfully.
- DynamoDB Local accepts the TTL setting but doesn't reliably delete expired items. Expiry is tested through the `expiresAt` check in `MatchStateRepository`, not through deletion.

### Table names

Spring Cloud AWS 3.4.0 only offers a table prefix and suffix (`spring.cloud.aws.dynamodb.table-prefix` / `table-suffix`). `DynamoDbTemplate` otherwise derives names from the entity class (`User` → `user`), with no property to set a name per table.

So the repositories don't use `DynamoDbTemplate`. Each one gets its table from the auto-configured `DynamoDbEnhancedClient` by a configured name:
- `dynamodb.tables.users` (default `users`, overridable with `DYNAMODB_USERS_TABLE`)
- `dynamodb.tables.matches` (default `matches`, overridable with `DYNAMODB_MATCHES_TABLE`)

This also gives direct access to conditional puts (auth's create) and scans with projections. The auto-configured client is built without explicit extensions, so the SDK's default extensions, including the version-attribute handling, apply.

## Testing

### Unit tests

- `MatchCompletionServiceTest` and `ScoreServiceTest`: switch from the Mongo/Redis mocks to the new repository classes.
- Retry on conflict, in both `UserService.updateUserProfile` and `MatchCompletionService`:
  - a first conflict, then success on retry
  - giving up after 3 attempts
- `MatchStateRepository`:
  - `expiresAt` is set according to status
  - expired items are treated as not found

### Integration tests

Use Testcontainers with `amazon/dynamodb-local`. These replace the embedded-Mongo `UserRepositoryIntegrationTest` classes in match-engine and authentication, and cover:
- round-trip of every `User` field in each service's model, **including `roles` and all `LifetimeStats` fields**. This test catches a missing getter or setter.
- a save from an out-of-date copy is rejected (optimistic locking)
- the conditional create in authentication doesn't overwrite an existing user
- `findAllExcept` excludes the caller

### Manual end-to-end check

`docker compose up --build`, then:
1. Log in.
2. Edit the profile.
3. Finish a local match.
4. Check that lifetime stats update and `roles` are still present.
5. Refresh mid-match and check that the match restores.

## Risks and known limitations

- **The three `User` classes must stay in sync.** Any field must exist, with a getter and setter, in every service's `User`, or that service erases it on every save, without any error. The round-trip integration tests are the guard. Long-term options: a shared model module, or per-attribute `UpdateItem` writes.
- **Double-counting on retry (unchanged from today).** For a REMOTE match, if the initiator's stats save succeeds and the challenged player's fails, the SQS retry counts the initiator's stats twice. Fixing this needs idempotency, for example recording processed match IDs on the user. Out of scope.
- **The remote-players list is a full table scan.** Fine at the current number of users, but its cost grows with the table. Revisit with an index or a search-style feature if users grow.
- **Local matches get slightly slower.** Each local match turn's HTTP `PUT` waits for a DynamoDB write (a few ms) instead of Redis (under 1 ms). Remote matches already send the WebSocket message before saving, so players won't notice there.
- **Lost in-progress matches at cutover** (accepted under D1).

## Out of scope

- Match history (a permanent per-player record of completed matches). The natural home later is match-completion-service, keyed on player ID plus completion time and match ID.
- Real AWS infrastructure (tables, IAM). Only local setup and app code are covered here.
- The `UserController` `userSub` checks that are currently commented out, and the identity mechanism that replaces the JWT filter.
- Moving the SQS message group from one fixed group to one group per match.

## Implementation notes

Differences from, and additions to, the spec above, found while implementing it.

### Infrastructure and build

- **Testcontainers pinned to 1.21.4** in all three POMs (`<testcontainers.version>`). Spring Boot 3.5.0's default, 1.21.0, uses Docker API 1.32, which Docker Engine 29+ rejects (minimum 1.40). It fails with "Could not find a valid Docker environment".
- **`dynamodb/init.sh` gives up after 60 seconds** if DynamoDB Local isn't reachable, printing the last error, instead of waiting forever.
- **`dynamodb-init` runs on every `docker compose up`.** DynamoDB Local runs in memory, so the tables are recreated each time; the script does nothing if they already exist. If `dynamodb-local` restarts on its own while the services keep running, run `docker compose up dynamodb-init` to recreate the tables.
- **Switching an existing local stack over:** use `docker compose up --build --remove-orphans`, or the old `mongo` and `redis` containers keep running.

### Code

- **Strongly consistent reads.** All `findById` methods use them, so a read-modify-write starts from the latest version.
- **`auth/status` response.** It returns the auth `User` as JSON, so it now includes a `roles` field. `version` is hidden from it with `@JsonIgnore`, and in match-engine `version` is also ignored on the profile-update request body.
- **Profile update conflicts return 409.** If the save still conflicts after 3 attempts, `UserService.updateUserProfile` throws `ConcurrentUserUpdateException` (`@ResponseStatus(CONFLICT)`).
- **`UserInfo` is now a record** (`idpSubject`, `name`, `email`, `location`) rather than a Spring Data projection interface. The `/remote/users` JSON is unchanged.
- **`findAllExcept(null)` returns every user.** match-engine currently has no caller identity (`userSub` is never set since the JWT filter was removed). DynamoDB rejects a null filter value, which made `/remote/users` return 500; this keeps the previous Mongo behaviour, where the caller is included. Revisit once caller identity is restored.
- **`ClockConfig`** provides a `Clock` bean, so `MatchStateRepository` expiry can be tested with a fixed clock.
- **Remote-match fix.** `ScoreService.updateRemoteMatchState` logged the null match state instead of the match ID when the match wasn't found; it now logs the ID.

### Verification

- **Unit and Testcontainers integration tests pass in all three services**, except match-engine's two `UserControllerIntegrationTest` 401 tests. Those fail because the `userSub` checks in `UserController` are commented out, which is unrelated to this migration.
- **Testcontainers inside a Docker container.** When running the tests inside a container (e.g. the `maven` image), mount `/var/run/docker.sock` and set `TESTCONTAINERS_HOST_OVERRIDE=host.docker.internal`.
- **End-to-end run.** All three apps were run against DynamoDB Local and ElasticMQ:
  - a local match was created, restored and completed
  - stats arrived through SQS
  - a profile update succeeded
  - `roles` and `email` survived both saves, and `version` went 1 → 2 → 3

  A real Google login (auth's conditional create) has not been run end to end; it's covered by unit and integration tests.

## Instructions for implementation

First, inspect `authentication`, `match-engine`, `match-completion-service` and `docker-compose.yaml`. Confirm the current state described above still holds, and explain any differences or new assumptions before modifying code. Once the plan is confirmed, implement the changes service by service, add the tests listed above, and run each service's test suite to verify.
