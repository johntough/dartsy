# Spec: Cut the app to an MVP and rewrite match-engine as a TypeScript AWS Lambda

**Status:** Implemented and verified 2026-12-05: the seven planned commits plus two follow-up fixes. Manual end-to-end steps 1 to 6 passed in the browser; step 7 passed at function level and with `curl`. See [Implementation notes](#implementation-notes).

## Goal

Two changes, done together so the AWS release carries only what an MVP needs.

1. **Remove features.** Remote play (challenging another user, match requests, live score sync) and the AI opponent go, in the UI and the backend. That removes every long-lived connection: the SSE stream for match requests and the STOMP-over-SockJS WebSocket for remote score updates.
2. **Rewrite match-engine** (Spring Boot, Java 21) as a TypeScript function on Node.js, run as an AWS Lambda behind an API Gateway HTTP API. Only the endpoints that survive step 1 are ported.

What the MVP keeps: Google sign-in through Cognito and first-time registration, editing your profile, **local two-player matches** (create, score, restore after a refresh), and lifetime stats (match-completion Lambda, unchanged).

Behaviour of everything kept must not change, apart from the deliberate changes listed under [Decisions](#decisions). Locally, the stack must still run under `docker compose` on OrbStack, with the function running in the Lambda base image as match-completion-service does.

> **Terminology:** the request said "SSE functionality". There are two real-time mechanisms in the code, and both go. **SSE** (`GET /sse/subscribe`, `EventSourcePolyfill` in the UI) carries match requests and their accept/reject. **STOMP over SockJS** (`/ws`, `@stomp/stompjs` in the UI) carries remote score updates. Neither works well on Lambda, which has no long-lived connections, so removing them removes the hardest part of the port.

## Decisions

| # | Decision | Notes |
|---|---|---|
| D1 | **Remove the features from the UI first, then port only what's left. Don't trim the Java.** | The Java service is deleted at the end, so removing remote/AI code from it would be throwaway work. The UI commits (1 and 2) run against the current Java backend, which still has the extra endpoints, but nothing calls them any more. The port then covers only the endpoints in [the kept surface](#endpoints-kept-and-removed). |
| D2 | **Keep the `gameMode` field, with the single value `LOCAL`. Keep the URL paths as they are.** | match-completion's schema and the stored match JSON both have `gameMode`; keeping it means no change to the consumer or the message contract. `/match/local/configure` and `/match/local/{id}/updateState` keep their names, even though "local" no longer contrasts with anything. Renaming them would be churn in both packages for no MVP benefit. |
| D3 | **One Lambda function behind an API Gateway HTTP API (payload format 2.0), one explicit route per endpoint, all to the same function; the handler maps each route to its code.** *Revised 2026-12-07, when the API was deployed: originally one route, `ANY /{proxy+}`. In AWS that route also caught CORS preflights, which then hit the JWT authorizer and got 401, so browsers blocked every call. With explicit routes no route matches `OPTIONS`, so API Gateway answers preflights itself, and unknown paths are a 404 from API Gateway without invoking the function. The route keys live in one list, `src/routes.ts`, used by the handler, the local gateway and the CDK stack.* | Seven routes share models, repositories and clients, so splitting them into separate functions would mean seven deployments and seven cold-start pools for no gain. A **Lambda function URL** was considered and rejected: its only auth option is IAM, and the browser holds a Cognito token, not AWS credentials. A REST API (v1) costs more and adds nothing needed here. |
| D4 | **Token validation moves to the HTTP API's JWT authorizer.** Issuer `https://cognito-idp.<region>.amazonaws.com/<poolId>`, audience `[<appClientId>]`. **The handler also requires `token_use == "access"`.** | This replaces `SecurityConfig` and Spring's resource server. Cognito access tokens have no `aud`; for those, API Gateway checks `client_id` against the audience list instead. Cognito **ID tokens** carry `aud = <appClientId>`, so the authorizer would accept them too. The handler's `token_use` check restores what `SecurityConfig.cognitoAccessTokenValidator` does today. The caller's subject comes only from `requestContext.authorizer.jwt.claims.sub` (D11 of the Cognito spec still holds). If the authorizer context is missing, the handler returns 401: it fails closed if the route is ever deployed without the authorizer. |
| D5 | **Same toolchain as match-completion-service.** Container image from `public.ecr.aws/lambda/nodejs:26`; esbuild to one ESM bundle; Vitest; `tsc --noEmit`; zod; AWS SDK v3 (`@aws-sdk/lib-dynamodb`, `@aws-sdk/client-sqs`); Powertools `Logger`; Testcontainers with `amazon/dynamodb-local:2.6.1`. Pin exact versions, matching match-completion's where they overlap. | Copy match-completion's `package.json`, `tsconfig.json`, `build.mjs`, `vitest.config.ts` and Dockerfile as the starting point. The lessons from its implementation notes carry over: npm 11 install-script blocking, esbuild's `createRequire` banner, building with the Lambda image's own npm. |
| D6 | **Locally, emulate the HTTP API with a small gateway container in front of the RIE.** | It listens on **port 8080**, so the UI's `MATCH_ENGINE_URL` doesn't change. It answers CORS preflights, validates the bearer token the way the JWT authorizer does (`jose` against the dev pool's JWKS), builds a payload 2.0 event with `requestContext.authorizer.jwt.claims`, POSTs it to the RIE, and maps the result back to an HTTP response. It's the counterpart of match-completion's SQS poller (that spec's D3) and is built into its own Dockerfile target. See [Local development](#local-development). |
| D7 | **A profile edit becomes a single `UpdateItem` on `name` and `location`.** Condition `attribute_exists(idpSubject)`. No read first, no `version` check, and `version` is left alone. | Today match-engine reads the whole user, changes two fields and puts the whole item back, with optimistic locking against match-completion. That's why `LifetimeStats.java` must map every stats field (the main lasting risk in the match-completion spec). Writing only `name` and `location` can't overwrite stats, and match-completion writes only `lifetimeStats` and `version`, so the two writers touch disjoint attributes and need no locking between them. `version` then guards only `lifetimeStats`, which is exactly what match-completion needs. This removes the retry loop, `ConcurrentUserUpdateException` (409) and the stats-shape coupling. A missing user fails the condition and returns 404, as today. |
| D8 | **Validate request bodies with zod, as leniently as Jackson does today.** | Unknown keys are stripped (the UI sends `aiLevel` today; Jackson ignores it). A missing **or `null`** integer becomes 0, as Java `int` does under Jackson. This matters because the UI starts every player with `bestLeg: Infinity`, and `JSON.stringify` turns `Infinity` into `null`. An unknown enum value is a 400. Same approach as match-completion's D6 (`z.preprocess(v => v ?? 0, z.number().int())`). |
| D9 | **Publishing a completed match: same message as today; failures logged, not thrown.** | `SendMessage` to `MATCH_COMPLETION_QUEUE_URL` (a URL from env, not a name: the JS SDK needs the URL and a `GetQueueUrl` call at cold start isn't worth it). Body = the `MatchState` JSON; `MessageGroupId` `match-completion`; `MessageDeduplicationId` = `matchId`. As today, the match is already saved, so a queue failure doesn't fail the score update (see [Risks](#risks-and-known-limitations)). **Superseded (2026-12-09):** a failure is logged and rethrown (500), and the UI resends the save; an update identical to the stored completed match publishes it again, and duplicates are dropped downstream (FIFO deduplication, `lastAppliedMatchId`). See `MatchService.updateState`. |
| D10 | **Errors keep their status codes; the body becomes `{ "message": "..." }`.** | 400 invalid content, 401 no or bad token, 403 not your match, 404 unknown match or user. The UI only reads status codes. 409 goes away with D7. Unexpected errors are logged and return 500 without the details. |
| D11 | **Infrastructure stays out of the app**, as in the earlier specs. | The HTTP API, authorizer, function, ECR repo and IAM role are provisioned elsewhere. [AWS configuration](#aws-configuration-for-later-deployment) lists what they need. |
| D12 | **The UI reads the API's URL from `NEXT_PUBLIC_MATCH_ENGINE_URL`** (build arg), defaulting to `http://localhost:8080`. | It's hard-coded in `ui/src/lib/config.ts` today. In AWS it becomes the HTTP API's invoke URL. The CSP in `middleware.ts` already derives `connect-src` from it. |

## Current state (for reference)

match-engine is about 2,150 lines of Java in `src/main` and 1,600 lines of tests. The UI's game logic is one 1,350-line hook, `ui/src/hooks/use-game.ts`.

### Endpoints kept and removed

| Endpoint | Used for | MVP |
|---|---|---|
| `POST /match/local/configure` | Create a LOCAL or AI match; returns the new `matchId` as text (201) | **Keep** (LOCAL only) |
| `PUT /match/local/{matchId}/updateState` | Save the match after every throw; publish when `COMPLETED` (204) | **Keep** |
| `GET /match/restore/{matchId}` | Restore after a refresh (`matchId` in `localStorage`) | **Keep** |
| `GET /user/me`, `PUT /user/me` | Read; register on first sign-in (find-or-create, Cognito `userInfo` for name and email) | **Keep** |
| `PUT /user/me/profile` | Change name and location | **Keep**, rewritten (D7) |
| `GET /user/me/lifetimeStats` | Lifetime stats page | **Keep** |
| `POST /match/remote/configure` | Create a REMOTE match (status `REQUESTED`) and notify the opponent over SSE | Remove |
| `POST /matchRequest/{matchId}/accept`, `/reject` | Answer a match request; notify the initiator over SSE | Remove |
| `GET /sse/subscribe` | SSE stream: `match-request`, `match-request-accepted`, `match-request-rejected` | Remove |
| `/ws` (STOMP over SockJS) | `SUBSCRIBE /topic/match/{id}`, `SEND /app/match/remote/{id}/updateState` | Remove |
| `GET /remote/users` | Opponent list (full table scan of `users`) | Remove |

### Java that has no counterpart in the port

`MatchRequestController`, `MatchRequestService`, `MatchRequestPayload`, `WebSocketConfig`, `StompAuthChannelInterceptor`, `AILevel`, `UserInfo`, `UserRepository.findAllExcept`, the remote halves of `MatchController`, `MatchService`, `ScoreController`, `ScoreService` and `MatchAccess`, `SecurityConfig` and `WebConfig` (replaced by the authorizer and the HTTP API's CORS settings, D4), and the `ConcurrentUserUpdateException` retry loop (D7). `MatchStatus` loses `REQUESTED` and `ABANDONED`, which only the remote flow sets.

### AI opponent today

The AI is **UI-only**: `runAiTurn` in `use-game.ts` throws random scores by level (`AI_LEVEL_SETTINGS`). On every AI turn it also calls `adjustDifficulty`, a Next.js server action (`ui/src/ai/flows/ai-opponent-difficulty-tuning.ts`). That action asks Gemini through Genkit, and its result is only logged. On the backend, AI is just `gameMode: AI`, treated like LOCAL. Removing it needs no backend work beyond dropping the enum value.

## UI changes, and what would break if they're skipped

`ui/next.config.ts` sets `typescript.ignoreBuildErrors: true`, so **`next build` won't catch a dangling reference** to something removed. Run `npm run typecheck` after each UI commit. Get a baseline before the first change, because the current error count is unknown (this spec was written without running it).

### Things that break *local* play if left in

These are easy to miss because they look remote-only:

| Where | What it does | What happens once the backend has no SSE or `/ws` |
|---|---|---|
| `use-game.ts` `fetchMatchStateFromBackend` (line ~307) | Calls `establishWebSocketConnection()` after **every** successful restore, including a LOCAL match | The STOMP client's `reconnectDelay: 5000` retries the missing `/ws` every 5 seconds for as long as the tab is open: console errors and a steady stream of requests (Lambda invocations in AWS). |
| `use-game.ts` SSE `useEffect` (lines ~377–453) | Opens `/sse/subscribe` whenever the user is signed in | 404 → `onerror` → reconnect every 3 s, forever, for every signed-in user. In AWS each attempt is an API Gateway request and a Lambda invocation. |
| `use-game.ts` `handleLogout` | Calls `disconnectWebSocket()` | Harmless alone, but it keeps `use-websocket.ts` and its dependencies alive. |
| `use-game.ts` `runAiTurn` → `runDifficultyAdjustment` | A server action call to Gemini on every AI turn | Without `GEMINI_API_KEY` in the deployed UI it throws (caught and logged). Not a break for LOCAL, but it ships Genkit and a server-side secret dependency for nothing. |

### Full removal list

**`ui/src/hooks/use-game.ts`**
- SSE: the whole `useEffect` on `isLoggedIn`, `SSE_RECONNECT_DELAY_MS`, the `EventSourcePolyfill` and `getAccessToken` imports (check `getAccessToken` isn't used elsewhere in the file).
- Match requests: `DEFAULT_MATCH_REQUEST_PAYLOAD`, `matchRequestConfig`, `isWaitingOnMatchRequestResponse`, `isMatchRequestNotificationOpen`, `handleMatchRequestNotificationAccept`, `handleMatchRequestNotificationCancel`, and their entries in the returned object.
- Remote play: the `useWebSocket` call, `establishWebSocketConnection` and its call in `fetchMatchStateFromBackend`, `disconnectWebSocket()` in `handleLogout`, the `REMOTE` branch of `saveMatchStateToBackend` and of `restoreGameFromData`, the `initiatorUserLegsWon` / `challengedUserLegsWon` state (used only by that branch), and the `REMOTE` case of `handleSetupComplete`. Keep the LOCAL `matchWinner` derivation on restore (line ~332).
- AI: `stringToAiLevel`, `AiLevelLabel`, `AI_LEVEL_SETTINGS`, `aiLevel` in `GameConfig` and `INITIAL_GAME_CONFIG`, `mapAiLevel` in `gameConfig`, the `AI` case of `handleSetupComplete`, `runDifficultyAdjustment`, `runAiTurn`, the `useEffect` that triggers it, `isAiThinking`, and the `rounds` state (only the difficulty adjustment reads it). In the checkout-suggestions effect, `isHumanTurn` becomes always true. **Keep** `BOGEY_NUMBERS` and `CHECKOUT_DATA`: checkout validation and suggestions use them.
- `GameMode` (`"2p" | "ai" | "remote"`): remove it and `mapGameMode` / `mapGameModeToBackend`; the request always sends `gameMode: 'LOCAL'`.
- **Fix in passing: wait for `configure` before starting the match.** `handleSetupComplete` puts a match with a placeholder ID (`match-${Date.now()}`) into state straight away, and only patches in the real `matchId` when `POST /match/local/configure` returns. A throw scored before then is saved to the placeholder and gets a 404. Today that window is a few milliseconds. On Lambda, a cold start plus API Gateway makes it several hundred, which is long enough to hit. Set the match state, and `isGameStarted`, only after the ID comes back, and show a toast if `configure` fails (today the failure is only logged).

**`ui/src/app/page.tsx`**: the "You have challenged…" waiting screen, `MatchRequestNotificationDialog`, the `gameMode` / `isAiThinking` props, the match-request and AI fields destructured from `useGame()`, and the landing copy ("challenge a friend or test your skills against our AI opponent").

**`ui/src/components/game-setup-wizard.tsx`**: the mode step (step 1), the AI difficulty step, the remote steps, `loadRemotePlayers` (`GET /remote/users`), `RemotePlayer`, `AI_LEVELS`, `getFlag`, and the now-unused imports (`Bot`, `Users`, `Star`, `ScrollArea`, `Avatar`, `ALL_COUNTRIES`, `authFetch`). It becomes three steps: names, starting score, legs. The button always says "Start Game".

**`ui/src/components/game-board.tsx`, `score-history.tsx`, `match-stats.tsx`, `player-card.tsx`**: the `gameMode` and `isAiThinking` / `isThinking` props, the `Bot` icon branches, and the `gameMode === "ai"` term in `game-board`'s `isDisabled`.

**`ui/src/lib/types.ts`**: `MatchRequestPayload`, `AiLevel`, `aiLevel` on `MatchData`, `AILevel` on `MatchConfigRequest`. `GameMode` becomes `'LOCAL'`. `MatchStatus` becomes `'IN_PROGRESS' | 'COMPLETED'` (it also lists `CANCELLED`, which the backend never had).

**`ui/src/middleware.ts`**: drop the `ws:`/`wss:` entry from `connect-src` and the SSE/SockJS comment. Change the `CSP_MODE` comment to say a sign-in and a local match (no remote match any more).

**`ui/src/lib/config.ts`**: `MATCH_ENGINE_URL` from `NEXT_PUBLIC_MATCH_ENGINE_URL` (D12); add it to `ui/Dockerfile`'s build args, `docker-compose.yaml` and `.env.local.example`.

**Delete**: `ui/src/hooks/use-websocket.ts`, `ui/src/components/match-request-notification-dialog.tsx`, `ui/src/ai/` (all of it). `ui/src/.env`, which was tracked in git and held only `GEMINI_API_KEY`, was already removed on 2026-12-05 ahead of this work. Its value was 19 characters, shorter than a real Gemini key, so probably a placeholder. If it was ever a real key, revoke it: it stays in git history.

**`ui/package.json`**: remove `@stomp/stompjs`, `sockjs-client`, `@types/sockjs-client`, `event-source-polyfill`, `@types/event-source-polyfill`, `genkit`, `@genkit-ai/googleai`, `@genkit-ai/next`, `genkit-cli`, `dotenv` (only `src/ai/dev.ts` uses it), and the `genkit:dev` / `genkit:watch` scripts. `firebase` is not imported anywhere either; remove it in the same commit. Regenerate `package-lock.json`.

Checked and unaffected: `header.tsx` (only `/user/me`), `how-to-play.tsx`, `profile-page.tsx`, `lifetime-stats-page.tsx`, `lib/auth.ts`, the dartboard, numpad and checkout components.

## Target design

### Request flow

```
Browser ── Authorization: Bearer <access token> ──► API Gateway HTTP API
                                                     │  CORS (preflights answered here), 7 routes
                                                     │  JWT authorizer: issuer, exp, client_id
                                                     ▼
                                                   match-engine Lambda (one route each)
                                                     │  token_use == access, sub = caller
                                                     ├─► DynamoDB users, matches
                                                     ├─► Cognito /oauth2/userInfo (first sign-in only)
                                                     └─► SQS match-completion-queue.fifo (on COMPLETED)
```

### Layout

```
match-engine/
  package.json, package-lock.json, tsconfig.json, vitest.config.ts, build.mjs
  Dockerfile                multi-stage: build, lambda (default), local-gateway
  .dockerignore
  src/
    handler.ts              APIGatewayProxyEventV2WithJWTAuthorizer -> result; route table; error mapping (D10)
    http.ts                 json/text/empty responses, HttpError (400/401/403/404)
    caller.ts               subject from claims, token_use check, raw access token from the header (D4)
    match-state.ts          zod: MatchState, UserMatchState, ScoreEntry, MatchConfigRequest (D8)
    match-service.ts        configure, updateState (leg-score clearing, publish on COMPLETED), restore
    match-access.ts         requireInitiator, checkSameMatch
    match-repository.ts     matches table: findById (consistent, expiry check), save (TTL)
    user-repository.ts      findById, create (conditional put), updateProfile (D7)
    user-service.ts         findOrRegister, getLifetimeStats
    cognito-user-info.ts    GET https://<COGNITO_DOMAIN>/oauth2/userInfo with the caller's token
    match-completion-publisher.ts   SendMessage (D9)
    config.ts               env, logger, clock
  local/
    gateway.ts              HTTP server on :8080 -> RIE (D6)
    jwt-authorizer.ts       the authorizer's checks, without I/O beyond the JWKS fetch
    to-event.ts             HTTP request -> payload 2.0 event; result -> HTTP response
  events/                   sample events for invoking by hand (one per route)
  test/
    fixtures/               a stored match, a configure request, the UI's update body (with bestLeg null and aiLevel)
    *.test.ts, *.integration.test.ts
```

All Java sources, `pom.xml`, `mvnw*`, `.mvn`, `settings.gradle` and `.gitattributes` (if it only concerns `mvnw`) are deleted at the end.

### Routing

The seven route keys live in `src/routes.ts`, as API Gateway writes them (`PUT /match/local/{matchId}/updateState`). `matchRoute(method, rawPath)` matches a request against them, each `{name}` matching one path segment as in API Gateway. The handler matches `requestContext.http.method` and `rawPath` itself rather than trusting the event's `routeKey`, so it behaves the same behind any routes. Anything that matches nothing is a 404. The table is small enough that a router library isn't needed.

```ts
// Record<RouteKey, Handle>: TypeScript requires exactly one function per route key.
const routes: Record<RouteKey, Handle> = {
  'POST /match/local/configure': configureMatch,
  'PUT /match/local/{matchId}/updateState': updateMatchState,
  'GET /match/restore/{matchId}': restoreMatch,
  'GET /user/me': getMe,
  'PUT /user/me': registerMe,
  'PUT /user/me/profile': updateProfile,
  'GET /user/me/lifetimeStats': getLifetimeStats,
};
```

Clients (`DynamoDBDocumentClient`, `SQSClient`) are created at module scope. Logging uses Powertools `Logger`, with the same messages as today's controllers, plus the route and the caller's subject.

### Behaviour to keep, route by route

**`POST /match/local/configure`**: the initiator's subject is the caller's, whatever the body says. New `matchId` = `crypto.randomUUID()`. Status `IN_PROGRESS`, `gameMode` `LOCAL`. `totalLegs`, `initialStartingScore`, `currentLegStarterPlayerSubject` and `currentTurnPlayerSubject` come from the body. Both players get `subject`, `name` and `location` from the body, all counters at 0 and empty `scores`. Saved with the active TTL. Response: **201, `text/plain`, the bare `matchId`** (the UI calls `response.text()`).

**`PUT /match/local/{matchId}/updateState`**
1. Load the stored match, or 404 if it's missing or expired.
2. 403 unless the caller is the stored initiator.
3. 400 unless the body has the same `matchId` as the path, the same `gameMode`, and the same initiator and challenged subjects as the stored match.
4. If either player's last `scores` entry has `winningScore: true`, clear both players' `scores`. This is the guard against restoring a finished leg.
5. Save: active TTL, or the finished TTL if `COMPLETED`.
6. If `COMPLETED`, publish (D9).
7. Return 204.

Today `ScoreService` reads the match a second time after `MatchAccess` has; the port reads it once.

**`GET /match/restore/{matchId}`**: 404 if missing or expired, 403 unless the caller is the initiator, otherwise 200 with the `MatchState` JSON.

**`GET /user/me`**: 200 with `{ idpSubject, email, name, location, roles, lifetimeStats }`, or 404. Fields that are missing in DynamoDB are returned as `null`, as Jackson does today (`location` and `lifetimeStats` are absent until set). `version` is never returned.

**`PUT /user/me`**: a strongly consistent read; if the user exists, return it. Otherwise fetch `userInfo` with the caller's own access token, then create with `PutItem` and condition `attribute_not_exists(idpSubject)`. The item is `{ idpSubject, email, name, roles: ['ROLE_USER'], version: 1 }`; `version: 1` is what the Java version extension writes on create. If the condition fails, a concurrent sign-in won the race: re-read and return that user. If `userInfo` fails, return 500 without creating anything.

**`PUT /user/me/profile`**: `UpdateItem` with `SET #name = :name, #location = :location` and condition `attribute_exists(idpSubject)`. `name` is a DynamoDB reserved word, hence the placeholder. A failed condition returns 404. Returns 204. Body fields other than `name` and `location` are ignored (D8).

**`GET /user/me/lifetimeStats`**: the nine fields (`gamesPlayed`, `gamesWon`, `highestCheckout`, `bestLeg`, `oneHundredPlusScores`, `oneHundredFortyPlusScores`, `oneHundredEightyScores`, `numberOfDartsThrown`, `totalScore`), with 0 for each one missing. Every field is 0 if the user or their `lifetimeStats` doesn't exist.

### Stored match item (unchanged)

Table `matches` (`DYNAMODB_MATCHES_TABLE`), key `matchId`. Attributes `matchStatus` (copied from the state for debugging), `state` (the `MatchState` as a JSON string) and `expiresAt` (epoch seconds, the TTL attribute). The TTL is 24 h after the last save for `IN_PROGRESS` and 1 h for `COMPLETED`. Reads are strongly consistent and treat an item past `expiresAt` as absent, because DynamoDB deletes expired items lazily. The clock is injected so expiry can be tested. Nothing is deployed and DynamoDB Local is in-memory, so old Java-written items don't need to be readable.

## Local development

### Compose services

```yaml
match-engine:                     # the Lambda image under the RIE
  build: { context: ./match-engine, target: lambda }
  ports: ["8083:8080"]            # RIE invoke endpoint, for invoking by hand
  environment:
    AWS_ENDPOINT_URL_DYNAMODB: http://dynamodb-local:8000
    AWS_ENDPOINT_URL_SQS: http://elasticmq:9324
    DYNAMODB_USERS_TABLE: users
    DYNAMODB_MATCHES_TABLE: matches
    MATCH_COMPLETION_QUEUE_URL: http://elasticmq:9324/000000000000/match-completion-queue.fifo
    COGNITO_DOMAIN: ${COGNITO_DOMAIN:?set COGNITO_DOMAIN in .env}
    AWS_LAMBDA_FUNCTION_TIMEOUT: "10"
    AWS_REGION: eu-west-2
    AWS_ACCESS_KEY_ID: x
    AWS_SECRET_ACCESS_KEY: x
  depends_on:
    dynamodb-init: { condition: service_completed_successfully }
    elasticmq: { condition: service_started }

match-engine-gateway:             # stands in for the HTTP API and its JWT authorizer
  build: { context: ./match-engine, target: local-gateway }
  ports: ["8080:8080"]            # same port the UI uses today
  environment:
    FUNCTION_URL: http://match-engine:8080/2015-03-31/functions/function/invocations
    COGNITO_USER_POOL_ID: ${COGNITO_USER_POOL_ID:?set COGNITO_USER_POOL_ID in .env}
    COGNITO_APP_CLIENT_ID: ${COGNITO_APP_CLIENT_ID:?set COGNITO_APP_CLIENT_ID in .env}
    CORS_ALLOWED_ORIGIN: http://localhost:3000
    AWS_REGION: eu-west-2
  depends_on: [match-engine]
```

Both join `app-network`. The gateway needs outbound internet for the JWKS; so does the function, for `userInfo`. That's the same requirement as today.

### The gateway (`local/gateway.ts`)

About 120 lines on `node:http`, no framework. For each request:

1. **`OPTIONS`**: answer the preflight itself with the same headers the HTTP API's CORS settings produce (allowed origin, methods `GET, POST, PUT`, headers `Authorization, Content-Type`). Never forward it.
2. **Route**: if no route in `src/routes.ts` matches, answer 404 without checking the token, as API Gateway does.
3. **Authorize**, as the HTTP API JWT authorizer does: take a `Bearer` token from `Authorization`, verify its signature against `https://cognito-idp.<region>.amazonaws.com/<poolId>/.well-known/jwks.json` (cached by `jose`'s `createRemoteJWKSet`), and check `iss`, `exp` and `nbf`, then `aud` if present or else `client_id`, against the app client ID. Any failure: 401 `{"message":"Unauthorized"}`, without calling the function. Like the real authorizer, it does **not** check `token_use`; the handler does (D4).
4. **Build the event**: `version: "2.0"`, the matched `routeKey`, `pathParameters` by name (only for routes that have them), `rawPath`, `rawQueryString`, lower-cased `headers`, `body` (base64 only if not UTF-8 text), `requestContext.http.{method,path}`, `requestContext.authorizer.jwt.{claims,scopes}`, and a `requestId`.
5. **Invoke**: POST to `FUNCTION_URL`. Map `{ statusCode, headers, body, isBase64Encoded }` back to the HTTP response, adding the CORS headers. If the RIE returns an `errorType` (a crash or timeout), return 500 as API Gateway would, and log it.

Unit-test `jwt-authorizer.ts` (with a local key pair, not Cognito) and `to-event.ts` without the network.

**Fidelity:** the image, handler, SDK calls, DynamoDB, SQS and Cognito `userInfo` are real. The HTTP API's routing, CORS and authorizer are emulated. They're the part most likely to differ from AWS, so the deployed checks in [Testing](#testing) cover them again.

### Dev loop without Docker

`npm test` runs the unit tests with no containers. `npm run test:integration` starts DynamoDB Local with Testcontainers.

## Testing

Port the Java tests that cover the kept surface, case for case. Drop the ones about removed features.

| Java test | Becomes |
|---|---|
| `ScoreServiceTest` (local cases) | `match-service.test.ts`: leg-score clearing, publish only on `COMPLETED`, finished TTL on `COMPLETED` |
| `MatchAccessTest` (local cases) | `match-access.test.ts`: initiator only, same match and players, unknown match 404 |
| `UserServiceTest` | `user-service.test.ts`: find-or-register, concurrent-create race, `userInfo` only on first create, stats default to zeros. The profile retry cases are dropped (D7). |
| `MatchCompletionPublisherTest` | `match-completion-publisher.test.ts`: group ID, dedup ID, a queue failure doesn't throw. **Plus:** assert the published body against `match-completion-service/test/fixtures/producer-message.json` parsed by that service's schema. This is the shared-contract follow-up the match-completion spec suggested; with both sides in TypeScript it's one import. |
| `SecurityConfigTest` | `caller.test.ts`: an ID token's claims (`token_use: id`) get 401; missing authorizer context gets 401 |
| `MatchAuthorizationIntegrationTest` (local and restore cases) | `handler.test.ts`, driving the handler with payload 2.0 events and fakes: someone else's match gets 403 on restore and update; changing the players or `matchId` gets 400; unknown route 404; a body with `bestLeg: null` and `aiLevel` is accepted (D8) |
| `UserControllerIntegrationTest` | `handler.test.ts`: `GET /user/me` 404 then `PUT` 200; response shape including `null` `location` and no `version`; profile edit 204, and 404 for an unknown user |
| `MatchStateRepositoryIntegrationTest` | `match-repository.integration.test.ts`: round trip; expired item reads as absent; TTL from the injected clock |
| `UserRepositoryIntegrationTest` | `user-repository.integration.test.ts`: create is conditional; **a profile update leaves `lifetimeStats`, `roles`, `email` and `version` untouched**; profile update on a missing user creates nothing |
| `SecurityConfigTest` path rules, `StompAuthChannelInterceptorTest`, the SSE and remote cases | Dropped |

### Manual end-to-end check (compose)

`docker compose up --build --remove-orphans`, then in the browser:

1. Sign in as a **new** user: `PUT /user/me` registers them with name and email from Google.
2. Edit the profile (name and country).
3. Play a short local match (best of 1, 101) to the end. The match-completion function logs "Match stats persisted"; the stats page shows the result.
4. **Edit the profile again, then reopen the stats page: the stats are unchanged.** This is the check the match-completion spec left undone, and D7 changes exactly this path.
5. Refresh mid-match: the match restores.
6. In the network tab: no request to `/sse/subscribe` or `/ws`, at any point, and no CSP violations in the console.
7. With `curl`: no token → 401; an ID token → 401; another user's `matchId` on restore → 403; `OPTIONS` from `http://localhost:3000` → CORS headers.

### Checks once deployed (later, with the infrastructure)

Repeat steps 1–7 against the HTTP API. Steps 6 and 7 matter most there, because they exercise the real authorizer and CORS, which are emulated locally.

## AWS configuration (for later deployment)

Not built by this work (D11). Recorded so the function is written to fit it.

| Setting | Value | Why |
|---|---|---|
| API | HTTP API, payload format 2.0, one route per endpoint (`src/routes.ts`) → the function | D3 |
| Authorizer | JWT; identity source `$request.header.Authorization`; issuer `https://cognito-idp.<region>.amazonaws.com/<poolId>`; audience `[<appClientId>]`; attached to every route | D4 |
| CORS | Allow origin = the UI's origin; methods `GET, POST, PUT`; headers `Authorization, Content-Type`; no credentials | Replaces `WebConfig`. With CORS configured and no route matching `OPTIONS`, the HTTP API answers preflights itself, without the authorizer. |
| Throttling | A stage-level rate and burst limit: deployed with 2 rps / 10 burst | Caps the cost of abuse of a public endpoint (worst case about 5 million requests a month) |
| Function timeout | 10 s | One or two DynamoDB calls, an SQS send, and `userInfo` once per user |
| Memory | 512 MB | User-facing now, and CPU scales with memory; tune once real latency is seen |
| Env | `DYNAMODB_USERS_TABLE`, `DYNAMODB_MATCHES_TABLE`, `MATCH_COMPLETION_QUEUE_URL`, `COGNITO_DOMAIN`, `NODE_OPTIONS=--enable-source-maps` | |
| IAM | `dynamodb:GetItem`, `PutItem`, `UpdateItem` on `users`; `dynamodb:GetItem`, `PutItem` on `matches`; `sqs:SendMessage` on the queue; basic execution role for logs | Least privilege. No `Scan` any more (`/remote/users` is gone). |
| Networking | Not in a VPC | It needs Cognito's public `userInfo` endpoint; DynamoDB and SQS are reached over their public endpoints |
| Logging | API access logs on the stage; the function logs as JSON (Powertools) | |
| UI build | `NEXT_PUBLIC_MATCH_ENGINE_URL` = the API's invoke URL | D12 |

## Changes outside match-engine and the UI

- `docker-compose.yaml`: replace `match-engine` with the two services above; add `NEXT_PUBLIC_MATCH_ENGINE_URL` to the UI's build args.
- `match-completion-service`: **no code change.** Its `REMOTE` and `AI` branches become unreachable; leave them (see [Out of scope](#out-of-scope)). Update the comments that refer to the Java classes: `src/user-repository.ts` (lines 16–18 and 93) and `src/match-completion.ts` (line 7 and 94) talk about match-engine's whole-item saves and `LifetimeStats.java`. After D7, match-engine writes only `name` and `location`, so the "keep the fields in step" warning no longer applies. Its `user-repository.integration.test.ts` has a test simulating "match-engine saves a profile edit: version 1 → 2"; change it to a `SET name, location` without a version change.
- `README.md`: match-engine joins match-completion under Node.js 26; the JDK requirement goes. With that, the repo has no Java left.
- `specs/match-completion-service-to-typescript-lambda.md`: add a line under Risks saying the stats-shape coupling was removed by this spec's D7.

## Risks and known limitations

- **Authorization now lives partly in infrastructure.** If the authorizer isn't attached to the route, the API is open. Mitigations: the handler returns 401 when there are no JWT claims (D4); the deployed check (step 7) confirms a missing token gets 401 from API Gateway itself; and the authorizer belongs in the IaC, not in console clicks.
- **The local authorizer is an emulation.** It could accept or reject differently from API Gateway: clock skew, `aud` versus `client_id`, header case. The `jose` checks follow the documented rules, and the deployed check catches differences.
- **Cold starts are now on the user's path.** A bundled Node function of this size usually cold-starts in a few hundred ms, plus API Gateway's overhead. The first request after idle (usually `GET /user/me`) is noticeably slower; later throws are fast. Acceptable for an MVP; provisioned concurrency is the fix if it isn't. The `configure` race in the UI gets worse with latency, which is why this spec fixes it.
- **Lost stats if SQS is down (fixed 2026-12-09).** Originally the failure was only logged and the stats for that match were never counted. Now the score update fails and the UI's resend publishes the stored match again (see D9). Remaining gap: a republish more than 5 minutes after one that succeeded, once the same user has had another match applied, would count the match twice (`lastAppliedMatchId` holds only the latest). It needs a lost response, a resend after 5 minutes and another match in between.
- **Double-counting on retry (unchanged)**, as described in the match-completion spec. With only LOCAL matches there's one user update per message, so the partial-update case (first player updated, second failed) can no longer happen. A redelivered message still double-counts.
- **Type errors don't fail the UI build** (`ignoreBuildErrors`). A missed reference to removed code would ship and fail at runtime. Mitigation: `npm run typecheck` in each UI commit's "done when".
- **The schemas are duplicated across two TypeScript packages.** `MatchState` and the nine `LifetimeStats` fields are defined in both. The fixture test (see [Testing](#testing)) guards the message; an npm workspace with a shared package would remove the duplication and is a follow-up.
- **Features are gone, not hidden.** Bringing remote play back later is a rebuild, not a revert: on AWS it would use an API Gateway WebSocket API or AppSync Events rather than STOMP and SSE. That's deliberate for the MVP.

## Out of scope

- Provisioning anything in AWS (API, authorizer, function, ECR, IAM, alarms), or choosing the IaC tool.
- Hosting the UI in AWS.
- Renaming `/match/local/*` routes or removing `gameMode` (D2).
- Trimming match-completion's `REMOTE`/`AI` branches. They're tested, harmless and unreachable; remove them when convenient.
- An npm workspace shared between the two TypeScript packages.
- Turning off `ignoreBuildErrors` in `next.config.ts`. Recommended once the type-check is clean, but it may surface unrelated errors.
- Idempotent stats (see Risks).

## Effort and complexity assessment

### Complexity score: **55 / 100**

The scale: **0** is a config change. **100** is a rewrite of the whole system with data migration and live traffic. For calibration, the match-completion Lambda rewrite would score about **30** (150 lines of logic, no HTTP, no auth, nobody waiting on it). The Cognito migration would score about **60** (a new identity provider, security-sensitive, touching every service).

| Area | Weight | Score | Why |
|---|---|---|---|
| UI feature removal | 20% | 30 | Mostly deletion, but in one tangled 1,350-line hook. Two of the removals affect local play in non-obvious ways. Type errors don't fail the build. |
| Porting the kept surface | 30% | 50 | About 1,000 lines of Java to port, with its tests: 7 endpoints, 2 tables, SQS, `userInfo`. Mechanical, but there's a lot of it, and the JSON leniency (D8) and response shapes must match exactly. |
| Auth moves to the API Gateway authorizer | 20% | 70 | Security-sensitive, and the correct behaviour is split between infrastructure and code (`token_use`). Hard to test locally except through an emulation. |
| Local HTTP API emulation | 15% | 55 | New code (JWT verification, event shape, CORS), and the main place local behaviour can diverge from AWS. |
| Data and contract parity | 15% | 55 | The user item, match TTLs and the SQS message must stay compatible with match-completion. D7 removes the hardest coupling. |
| **Weighted** | | **≈ 52, rounded up to 55** | Rounded up because, unlike match-completion, this is on the user's critical path: a mistake here stops people playing, rather than delaying their stats. |

The removal makes the port cheaper. Without it, the port would score about **80**: SSE and STOMP need long-lived connections, which Lambda doesn't have, so that would mean a redesign onto API Gateway WebSocket APIs with connection tables in DynamoDB.

### Effort

About **4–6 developer days**, or two or three focused sessions with Claude doing the implementation and you reviewing.

| Phase | Estimate | Complexity | Notes |
|---|---|---|---|
| Type-check baseline, then UI: remove remote play, match requests and SSE | 3–4 h | Low–moderate | The two non-obvious local breakages (WebSocket on restore, SSE on sign-in) are the point of this step |
| UI: remove AI, Genkit and dependencies; fix the `configure` race; `NEXT_PUBLIC_MATCH_ENGINE_URL` | 2–3 h | Low | |
| Scaffold, schemas, match logic and access rules + unit tests | 4–6 h | Low–moderate | The Java tests are the checklist; leniency (D8) is the subtle part |
| Repositories (matches with TTL, users with D7) + Testcontainers tests; publisher + fixture test | 4–6 h | Moderate | Review D7 on its own |
| Handler, routing, caller/`token_use`, `userInfo`, error mapping + handler tests | 4–6 h | Moderate | |
| Local gateway (authorizer emulation, event mapping, CORS) + compose + Dockerfile targets | 4–6 h | **Moderate–high** | The only genuinely new piece; a subtle difference here hides bugs until AWS |
| End-to-end check, delete Java, comments, README, implementation notes | 2–3 h | Low | |
| **Total** | **~23–34 h** | | |

**Where the risk is**, in order:
1. **Auth split between authorizer and handler** (D4). Accepting ID tokens, or deploying without the authorizer, are both silent. Mitigated by the fail-closed handler, `caller.test.ts` and deployed check 7.
2. **The UI breaking local play while removing remote play.** The restore-time WebSocket connect and the SSE effect both run for local users. Mitigated by the removal checklist above and end-to-end step 6.
3. **Request-body parity** (D8). `bestLeg: Infinity` becoming `null`, and the extra `aiLevel` key, both pass Jackson today and would fail a strict zod schema on **every** throw. Mitigated by a fixture taken from a real UI request.
4. **The local gateway diverging from API Gateway** (D6). Mitigated by unit tests on the pure parts and by repeating the checks once deployed.

## Instructions for implementation

First, confirm the current state described above still holds: the endpoint table, the UI line references, the compose file. Run `npm run typecheck` in `ui/` and record the baseline error count. Check that Lambda still offers `nodejs26.x` in `eu-west-2`. Explain any differences or new assumptions before changing code.

Then work through the commits below in order. The UI commits run against the existing Java service. The TypeScript service is built alongside the Java one (`match-engine/src/*.ts` next to `match-engine/src/main/java`, as match-completion did), and compose switches over only in commit 6. Add an Implementation notes section to this spec recording anything that differed, and set **Status** when done.

### Commit order

| # | Commit | Contents | Done when |
|---|---|---|---|
| 1 | UI: remove remote play, match requests and SSE | `use-game.ts` (SSE effect, WebSocket, remote branches, match-request state), `page.tsx` (waiting screen, request dialog), wizard remote steps and `/remote/users`, `types.ts`, `middleware.ts` CSP; delete `use-websocket.ts` and `match-request-notification-dialog.tsx`; drop `@stomp/stompjs`, `sockjs-client`, `event-source-polyfill` and their types | Type-check no worse than baseline; a local match plays, finishes and restores against the Java backend; no `/sse` or `/ws` requests in the network tab |
| 2 | UI: remove the AI opponent; wait for `configure`; API URL from env | AI code in `use-game.ts`, the wizard (now 3 steps), the `Bot`/thinking props in the four components; delete `src/ai/`; drop Genkit, `dotenv` and `firebase`; `NEXT_PUBLIC_MATCH_ENGINE_URL` in `config.ts`, `Dockerfile`, compose and `.env.local.example` | As commit 1, plus: scoring immediately after "Start Game" never hits a 404 |
| 3 | match-engine TS: scaffold, schemas, match logic | `package.json` etc. (from match-completion); `match-state.ts`, `match-service.ts`, `match-access.ts` against repository interfaces; unit tests with fakes; UI request fixtures | `npm test` and `tsc --noEmit` pass |
| 4 | Repositories and publisher | `match-repository.ts`, `user-repository.ts` (D7), `match-completion-publisher.ts`, `config.ts`; Testcontainers tests; the fixture contract test against match-completion's schema | `npm run test:integration` passes. Review D7 on its own |
| 5 | Handler | `handler.ts`, `http.ts`, `caller.ts`, `user-service.ts`, `cognito-user-info.ts`; `handler.test.ts`, `caller.test.ts`; `events/` | All unit tests pass, including the ID-token and missing-authorizer cases |
| 6 | Run it as a Lambda locally | Dockerfile (`lambda` and `local-gateway` targets, replacing the Java one), `.dockerignore`, `local/` and its tests, `docker-compose.yaml` | The manual end-to-end check passes, all seven steps |
| 7 | Remove Java and update docs | Delete the Java sources and Maven files; the match-completion comments and test (see [Changes outside](#changes-outside-match-engine-and-the-ui)); `README.md`; the match-completion spec's Risks note; Implementation notes and **Status** here | `git grep -i 'stomp\|sockjs\|SseEmitter\|genkit\|AILevel'` finds nothing outside `specs/` |

If commit 6's end-to-end check fails and can't be fixed quickly, reverting it puts the Java service back in compose. The UI commits work with either backend, and commits 3 to 5 change nothing that runs.

## Implementation notes

Implemented on `aws-migration` in the seven commits planned above. What differed from the plan, or was decided along the way:

**Starting state and tooling**
- The current state matched the spec: the endpoint table, the `use-game.ts` line references and the compose file.
- `nodejs26.x` in `eu-west-2` wasn't re-checked: the AWS MCP server's tools didn't load in this session. The match-completion spec's notes record it as available since November 2026, and the `public.ecr.aws/lambda/nodejs:26` image is what both functions build on.
- There was no `npm` on the machine's PATH (Node comes from pnpm), so npm 11.21.3, the version in the Lambda image, was run through `pnpm dlx npm@11.21.3`.
- UI type-check baseline: **13 errors**. Still 13 after commit 1; **7** after commit 2 (the 6 removed were in AI code). All 7 are older and unrelated (`Player` typed as `string` in `page.tsx`, a `"primary"` button variant that doesn't exist, two loose casts). `*.tsbuildinfo` is now git-ignored in `ui/`.
- `jose` is pinned to 6.2.19, not 6.3.0, which was published the same day. It's a dev dependency, bundled into the gateway only.

**UI**
- The `configure` fix: `handleSetupComplete` is async and starts the match only once the real `matchId` comes back. The wizard stays open with its button disabled ("Starting…") until then, and on failure shows a toast and stays open so the user can retry.
- The legs slider now starts at the chosen value rather than 5. Before, going Back and then Next showed the old number above a thumb reset to 5.
- `INITIAL_GAME_CONFIG` was unused, so it was deleted rather than trimmed. `ui/README.md` lost its Gemini setup section, and the page description no longer mentions an AI opponent. `ui/docs/blueprint.md`, the original product brief, is unchanged.
- **Observed during the switch-over:** a browser tab that was open on the old UI bundle kept calling `GET /sse/subscribe` about every 4 seconds against the new stack: a real token, through the gateway's authorizer, a function invocation and a 404 each time. This is the break the spec predicted. Reloading the tab fixes it. Expect the same in AWS after the first deploy from any tab left open on the old UI.

**match-engine code**
- `http.ts` landed in commit 3, not 5: the services throw its errors.
- Error bodies are `{ "message": "<reason phrase>" }` ("Forbidden", "Not Found", and so on). The detail is logged, not returned, as Spring Boot did by default.
- Parsing (D8), beyond the spec: `gameMode`, `matchStatus` and both players are required on an update. A request missing them used to get a 400 from the access check (or a 500 after saving, for `matchStatus`), so it now gets the 400 up front. A missing or `null` `scores` list reads as `[]`. A non-integer number is a 400, where Jackson would truncate it, as in match-completion. `configure` with `gameMode: "AI"` is a 400; a missing `gameMode` is still accepted.
- A profile field sent as `null` is removed from the item with `REMOVE`, so it reads back as `null`, as the Java whole-item save left it.
- Routing: an unknown method on a known path is a 404 (Spring gave 405), and so is a trailing slash. Path parameters are URL-decoded.
- `MATCH_COMPLETION_QUEUE_URL` and `COGNITO_DOMAIN` are required at cold start. `userInfo` has a 5-second timeout.
- The "finished TTL on `COMPLETED`" test is in `match-repository.integration.test.ts`, not `match-service.test.ts`: as in the Java service, the repository chooses the TTL.
- The contract test imports `match-completion-service/src/match-state.ts` and its fixture, so match-engine's tests need `npm ci` in `match-completion-service` too (noted in the README).
- match-completion's "profile edit bumps version 1 → 2" test was split rather than just changed: a stale version now comes from a concurrent stats save (the only remaining writer of `version`), and a new case checks that a profile edit between the read and the write doesn't conflict and that both changes survive.
- Commit 7's `git grep` "done when" still matches `aiLevel` in match-engine's tests and fixtures. That's deliberate: they check that the UI's old `aiLevel` key is accepted and dropped (D8).

**Local gateway**
- Beyond the spec, it follows these API Gateway rules: a token without the `Bearer ` prefix is accepted; only RSA algorithms; `exp` required and `iat` not in the future; claims passed as strings (an array claim becomes `"[a b]"`); an unknown path (including `/`) is a 404 without auth, because no route matches it; a 401 carries `www-authenticate: Bearer`.
- CORS: `access-control-allow-origin` goes on every response for the allowed origin, including 401s. A preflight from another origin gets a 204 with no CORS headers. The CORS helpers live in `local/to-event.ts` rather than a fourth file.
- The function's RIE port is 8083. `match-engine` depends on `elasticmq`.
- **Found in the first browser test:** the RIE runs one invocation at a time. A concurrent one (the UI sends `GET /user/me` and a restore together on page load) fails with `ReserveFailed: AlreadyReserved`, and the emulator panics and exits. The browser saw a 500, the header showed the user as signed out while Amplify still held their tokens, and "Log in" then failed with `UserAlreadyAuthenticatedException` ("Could not start sign-in"). The gateway now queues invocations and sends them one at a time (`local/one-at-a-time.ts`), as to a function with one instance, and `match-engine` restarts if it dies anyway. In AWS, Lambda runs concurrent requests in separate instances.
- The function's logs under the RIE include a Node warning, `Invalid or unresolvable time zone: ":/etc/localtime"`. It comes from the base image's `TZ` setting, and Node falls back to UTC.

**Verification**
- match-engine: 137 tests (unit and Testcontainers), `tsc --noEmit` clean. match-completion-service: 40 tests. The `token_use` tests were checked by removing the check: 3 tests failed.
- Function level, under compose (the Lambda image under the RIE, with real DynamoDB Local, ElasticMQ and match-completion; a user seeded as `PUT /user/me` creates it): read user, edit profile, configure, update with `bestLeg: null` and `aiLevel`, restore, another user's restore → 403, ID-token claims → 401, complete the match → match-completion logs "Match stats persisted" → stats shown; **edit the profile again: stats unchanged, `version` stays at 2**.
- Gateway, with `curl`: no token → 401, invalid token → 401, preflight from `http://localhost:3000` → CORS headers, another origin → none, `/` → 404. A real Cognito access token from an open browser tab passed the authorizer.
- The rebuilt UI bundle contains no SSE, STOMP or Genkit code, and the CSP's `connect-src` has no `ws:` entry.
- **In the browser (2026-12-05, by the user):** signed in as an existing user and as a new one, registered through `userInfo` (step 1), played a full match to the end with the stats updating (step 3), edited the profile and found the stats unchanged (steps 2 and 4), refreshed mid-match and saw it restore (step 5), and saw no `/sse/subscribe` or `/ws` requests and no CSP violations (step 6).
- **Not run with real tokens:** step 7's ID-token and other-user's-`matchId` cases. Both are covered at function level (401 and 403), and the gateway cases (no token, CORS) were run with `curl`.

