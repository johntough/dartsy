# Spec: Replace the authentication service with Amazon Cognito

**Status:** Implemented on branch `aws-migration` (phases 1 to 5). Sign-in works end to end against the dev pool; the rest of the end-to-end check (step 14) is still to do. See [Implementation notes](#implementation-notes) for where the implementation differs from or adds to this spec.

## Goal

Retire the Spring Boot `authentication` service. Amazon Cognito becomes the identity provider: it runs the Google sign-in, holds the sessions and issues tokens. A user signing in for the first time must still get an item in the DynamoDB `users` table, created exactly once with the same attributes as today.

This also fixes a gap the earlier work left open. Since `5f5eec4` (JWT filter removed) and `173801a` (ownership checks commented out), match-engine doesn't know who is calling it. Every endpoint is open, `/remote/users` returns the caller in their own opponent list, and two `UserControllerIntegrationTest` tests fail. Cognito access tokens, validated in match-engine, become the replacement identity mechanism.

Locally, the stack must still run under `docker compose` on OrbStack. The only new requirement is internet access to a dev Cognito user pool.

## Decisions

| # | Decision | Notes |
|---|---|---|
| D1 | **A Cognito user pool with Google as its only identity provider**, signed in through Cognito managed login. | Google federation is set up on the user pool, and the app client lists only `Google` as a supported IdP, so managed login sends users straight to Google. No Cognito passwords and no native sign-up. |
| D2 | **The UI uses the authorization code grant with PKCE**, through a public app client (no client secret). | This is the current recommendation for single-page apps; the implicit grant is legacy. Tokens are held in the browser. |
| D3 | **The UI uses Amplify JS v6 (`aws-amplify`), auth category only, with its default `localStorage` token store.** | It provides `signInWithRedirect({ provider: 'Google' })`, `fetchAuthSession()` (which refreshes tokens automatically) and `signOut()`. The plain OIDC library `oidc-client-ts` would also work, with more wiring. Amplify's `CookieStorage` is **not** used: those cookies are written by JavaScript, so they can't be `HttpOnly`, and an XSS (cross-site scripting) attack can read them just like `localStorage`. They would also add the tokens to every request to the UI's origin for no benefit. Tokens held in the browser are a deliberate trade-off; D10 limits the damage. |
| D4 | **match-engine becomes an OAuth2 resource server.** It validates Cognito **access tokens** sent as `Authorization: Bearer`. | Uses `spring-boot-starter-oauth2-resource-server`, with the issuer `https://cognito-idp.<region>.amazonaws.com/<poolId>` and its JWKS (the pool's public signing keys). Extra validators check `token_use == "access"` and `client_id == <appClientId>`; Cognito access tokens have no `aud` claim. Validation needs no AWS credentials because the JWKS is public. |
| D5 | **New users are registered by match-engine in `PUT /user/me`**, a find-or-create ported from `CustomOidcUserService`. `GET /user/me` only reads, and returns 404 for a user who isn't registered yet. On load, the UI calls `GET`, and on a 404 calls `PUT` and uses its result. | Registration is a `PUT` because it changes data and is idempotent: repeating it returns the same user. A `GET` must stay safe, because clients and proxies may retry or prefetch it. This keeps registration "as it is today": application code, a conditional `PutItem` (`attribute_not_exists(idpSubject)`), and the existing concurrent-login handling. It works the same locally against DynamoDB Local. On first create, `name` and `email` come from Cognito's `/oauth2/userInfo` endpoint, called with the caller's access token, because access tokens don't carry them. See [Alternative: Cognito Lambda trigger](#alternative-cognito-lambda-trigger) for the option not chosen and why. |
| D6 | **`idpSubject` becomes the Cognito `sub`** (a UUID), not the Google `sub`. The attribute name and table key are unchanged. | The Cognito `sub` is the stable subject in every token. The Google subject is only reachable by parsing `username` (`google_<id>`). DynamoDB Local runs `-inMemory`, so there's no local data to migrate. Any table already deployed with users needs the one-off remap described under [Risks](#risks). |
| D7 | **Local development uses a real dev user pool in AWS.** The callback and sign-out URL is `http://localhost:3000/`. | No local Cognito emulator reliably supports managed login with Google federation. Everything else (match-engine, DynamoDB Local, ElasticMQ) stays local. |
| D8 | **Infrastructure stays out of the app**, as in the earlier specs. | The user pool, domain, Google IdP and app client are provisioned elsewhere. This spec lists what they need ([AWS configuration](#aws-configuration)) but doesn't create them. |
| D9 | **Authenticate the STOMP WebSocket in a separate phase** (Phase 5). | It's unauthenticated today, and SockJS can't send headers on the handshake. The token goes in the STOMP `CONNECT` frame instead. Phase 5 can ship after phases 1 to 4. Until it does, the remote score update (`/app/match/remote/{matchId}/updateState`) has no caller identity, so it can't get the participant check in D12. |
| D10 | **Limit what a stolen browser token is worth:** access and ID tokens last 15 minutes; a strict Content-Security-Policy is in scope. | A short lifetime bounds both an XSS-stolen token and the gap after sign-out (match-engine checks tokens itself, so a revoked session's access token works until it expires). Amplify refreshes silently, so users don't notice. The CSP uses a per-request nonce set in Next.js middleware (`src/middleware.ts`). That's Next's documented approach: a plain `script-src 'self'` breaks the inline scripts Next adds to pages. See [Content-Security-Policy](#content-security-policy). |
| D11 | **The caller's identity comes only from the token, never from the URL or the request body.** User endpoints move under `/user/me`. | When there's no user ID in the request, there's nothing to compare with the token and nothing to get wrong. This removes the whole class of IDOR (insecure direct object reference) bugs where one user acts as another. |
| D12 | **Match endpoints check that the caller takes part in the match.** | Being signed in isn't enough: without these checks any signed-in user could read or change anyone's match, or answer someone else's match request. The rules are in [Match authorization](#match-authorization). |

## Current state (for reference)

| Piece | What it does |
|---|---|
| `authentication` service (port 8081) | Spring Security `oauth2Login` with Google. Its session is the `JSESSIONID` cookie, which is valid only on `localhost:8081`. |
| `CustomOidcUserService.findOrCreateUser` | On each login: reads `users` by Google `sub` (consistent read). If absent, does a conditional create with `email`, `name` and `roles = [ROLE_USER]`. If a concurrent login won the race, re-reads the stored user. |
| `GET /auth/status` | Returns the stored `User` for the session, or 401. Called by `ui/src/components/header.tsx` on load. |
| `POST /auth/logout` | Invalidates the session. |
| UI login | `window.location.href = "http://localhost:8081/oauth2/authorization/google"` (`use-game.ts`). |
| match-engine | No security. `UserController` reads a `userSub` request attribute that nothing sets, so it's always null. The ownership checks on `PUT /user/{id}` and `GET /user/{id}/lifetimeStats` are commented out. `/sse/subscribe/{userSubject}` trusts the path. `/ws` (STOMP over SockJS) is open. |
| UI calls to match-engine | `fetch(..., { credentials: 'include' })` everywhere, and `EventSourcePolyfill(..., { withCredentials: true })`. No cookie is set for port 8080, so these send nothing useful. |

## Target design

```
Browser (Next.js, :3000)
  │  signInWithRedirect(Google) ──► Cognito managed login ──► Google ──► Cognito ──► :3000/?code=…
  │  Amplify exchanges the code (PKCE) and stores tokens in localStorage
  │
  │  Authorization: Bearer <access token>
  ▼
match-engine (:8080)  ── validates JWT against the pool's JWKS
  │  GET /user/me: read the user (404 if not registered)
  │  PUT /user/me: find-or-create in DynamoDB `users` (key = token sub)
  │                 first create only: GET <cognito-domain>/oauth2/userInfo for name/email
  ▼
DynamoDB `users`
```

### match-engine

New dependency: `spring-boot-starter-oauth2-resource-server` (and `spring-security-test` for tests).

`application.yaml`:

```yaml
spring:
  security:
    oauth2:
      resourceserver:
        jwt:
          issuer-uri: https://cognito-idp.${AWS_REGION:eu-west-2}.amazonaws.com/${COGNITO_USER_POOL_ID}

cognito:
  app-client-id: ${COGNITO_APP_CLIENT_ID}
  user-info-uri: https://${COGNITO_DOMAIN}/oauth2/userInfo
```

`config/SecurityConfig.java` (new):

- `OPTIONS /**` permitted. `/ws/**` permitted at the HTTP layer; it's secured at the STOMP layer in Phase 5. Everything else requires authentication.
- `oauth2ResourceServer(jwt)` with a `JwtDecoder` built from the issuer. The default validators (issuer, `exp`) are combined with `token_use == access` and `client_id == cognito.app-client-id`.
- Stateless sessions. CSRF disabled (bearer tokens aren't sent automatically by the browser, so CSRF doesn't apply). `.cors(withDefaults())` so the existing `WebConfig` CORS mapping runs before the auth filter.
- `WebConfig`: **remove `allowCredentials(true)`**. Tokens travel in the `Authorization` header, so no request needs credentialed CORS (cookies). Keeping it would allow credentialed cross-origin requests for no benefit. Also narrow `allowedHeaders("*")` to `Authorization` and `Content-Type`. The STOMP endpoint's `setAllowedOriginPatterns("*")` becomes `http://localhost:3000`, from config, like the HTTP CORS origin.

#### User endpoints: identity from the token (D11)

Controllers get the caller from `@AuthenticationPrincipal Jwt jwt` and `jwt.getSubject()`, replacing `request.getAttribute("userSub")`. No user endpoint takes a user ID any more.

| Before | After | Notes |
|---|---|---|
| `GET /auth/status` (auth service) | `GET /user/me` | Returns the stored `User`, with the same JSON shape `/auth/status` returns today, so the UI's profile mapping is unchanged. 404 if not registered. Read only. |
| (in `CustomOidcUserService`) | `PUT /user/me` | `userService.findOrRegister(jwt)`. Empty body. Returns 200 with the `User`, whether it was just created or already existed. |
| `PUT /user/{userId}` | `PUT /user/me/profile` | Body `{ name, location }` (a new `ProfileUpdate` record, not `User`, so the client can't send other fields). `updateUserProfile(sub, update)` keeps its existing retry loop. |
| `GET /user/{userId}/lifetimeStats` | `GET /user/me/lifetimeStats` | |
| `GET /sse/subscribe/{userSubject}` | `GET /sse/subscribe` | The emitter is registered under `jwt.getSubject()`. |
| `GET /remote/users` | unchanged path | Excludes `jwt.getSubject()`. The `null` branch in `findAllExcept` can then go. |

Because no ID is passed, there's no "someone else's ID" case and no ownership check to forget. The two failing `UserControllerIntegrationTest` tests (they call another user's ID and expect 401) are replaced by tests that the `/me` routes return 401 without a token.

#### Match authorization

A new `MatchAccess` component loads the match with `MatchStateRepository.findById` and applies the rules below. Every rejection returns **403** (authenticated but not allowed). An unknown `matchId` returns 404. Participants are `initiatorUserMatchState.subject` and, for `REMOTE` matches, `challengedUserMatchState.subject`. In `LOCAL` and `AI` matches the second player is a placeholder, so only the initiator counts.

| Endpoint | Rule |
|---|---|
| `POST /match/remote/configure`, `POST /match/local/configure` | `initiatorUserSubject` is **set from the token**, overwriting whatever the body says. For remote matches, `challengedUserSubject` must be an existing user other than the caller (400 otherwise). |
| `GET /match/restore/{matchId}` | Caller must be a participant. |
| `PUT /match/local/{matchId}/updateState` | Caller must be the initiator, and the stored match must be `LOCAL` or `AI`. The body can't change the match: its `matchId`, `gameMode` and player subjects must equal the stored ones (400 otherwise). |
| `POST /matchRequest/{matchId}/accept`, `.../reject` | Caller must be the stored match's **challenged** user, and the match must be `REQUESTED`. The initiator's subject is read from the stored match, so the request body (currently `initiatorUserSubject`) goes away. |
| STOMP `/app/match/remote/{matchId}/updateState` | Caller must be a participant. It's enforced with the STOMP `Principal`, so it waits for Phase 5 (D9). |
| STOMP `SUBSCRIBE /topic/match/{matchId}` | Caller must be a participant. Phase 5. |

`UserService.findOrRegister(Jwt jwt)`, ported from `CustomOidcUserService.findOrCreateUser`:

1. `userRepository.findById(sub)` (consistent read). If present, return it.
2. Otherwise call `CognitoUserInfoClient.fetch(jwt.getTokenValue())`. This is a `RestClient` GET on `cognito.user-info-uri` with the same bearer token, returning `email` and `name`.
3. Build `User{idpSubject=sub, email, name, roles=[ROLE_USER]}` and call `userRepository.create(user)`, a conditional put on `attribute_not_exists(idpSubject)`. Add `create` to match-engine's `UserRepository`, copied from the auth service.
4. If the create lost the race, re-read and return the stored user, as today.

Keep match-engine's `User` in step with the other services' `User` classes, as the DynamoDB spec requires. No new attributes are added.

#### STOMP WebSocket (Phase 5)

- The UI's `Client` sets `connectHeaders: { Authorization: 'Bearer ' + accessToken }`. `beforeConnect` refreshes the token on each (re)connect.
- match-engine adds a `ChannelInterceptor` on the inbound channel. On `CONNECT` it decodes the header with the same `JwtDecoder` and sets the `Principal`. Without a valid token it rejects the `CONNECT`.
- The same interceptor applies the two STOMP rules in [Match authorization](#match-authorization). On `SUBSCRIBE /topic/match/{id}` and `SEND /app/match/remote/{id}/updateState` it rejects callers who aren't participants.

### UI (`ui/`)

New dependency: `aws-amplify` (v6).

New file `src/lib/auth.ts`:

```ts
import { Amplify } from 'aws-amplify';
import { fetchAuthSession } from 'aws-amplify/auth';
import 'aws-amplify/auth/enable-oauth-listener';

Amplify.configure({
  Auth: {
    Cognito: {
      userPoolId: process.env.NEXT_PUBLIC_COGNITO_USER_POOL_ID!,
      userPoolClientId: process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID!,
      loginWith: {
        oauth: {
          domain: process.env.NEXT_PUBLIC_COGNITO_DOMAIN!,
          scopes: ['openid', 'email', 'profile'],
          redirectSignIn: [process.env.NEXT_PUBLIC_APP_URL!],
          redirectSignOut: [process.env.NEXT_PUBLIC_APP_URL!],
          responseType: 'code',
        },
      },
    },
  },
}, { ssr: false });
// Tokens stay in Amplify's default localStorage store (D3).

export async function authFetch(input: RequestInfo, init: RequestInit = {}) {
  const { tokens } = await fetchAuthSession();          // refreshes if expired
  const headers = new Headers(init.headers);
  if (tokens?.accessToken) headers.set('Authorization', `Bearer ${tokens.accessToken}`);
  return fetch(input, { ...init, headers });
}
```

Configure it once on the client, for example from a `'use client'` provider imported in `app/layout.tsx`. `enable-oauth-listener` must be imported so the redirect back to `/` completes the sign-in.

| File | Change |
|---|---|
| `components/header.tsx` | Replace the `/auth/status` call. Call `fetchAuthSession()`: if there are no tokens, the user is logged out. Otherwise call `authFetch('http://localhost:8080/user/me')`. On a 404, call `authFetch(..., { method: 'PUT' })` on the same URL to register, and use its response. Map the result to `PlayerProfile` as today. Also listen to Amplify `Hub` `auth` events (`signInWithRedirect`, `signedOut`) so the header updates after the redirect. |
| `hooks/use-game.ts` `handleLogin` | `localStorage.removeItem('matchId'); signInWithRedirect({ provider: 'Google' });` |
| `hooks/use-game.ts` `handleLogout` | `await signOut()` (redirects through Cognito `/logout`), then reset local state. |
| `hooks/use-game.ts`, `components/game-setup-wizard.tsx` | Every match-engine `fetch(..., { credentials: 'include' })` becomes `authFetch(...)` without `credentials`. There are 10 call sites today. |
| `hooks/use-game.ts`: new URLs (D11) | Profile save: `PUT /user/me/profile` with `{ name, location }` instead of the whole profile. Lifetime stats: `GET /user/me/lifetimeStats`. SSE: `/sse/subscribe`. Accept and reject: no request body. The UI stops putting `profile.idpSubject` in URLs. |
| `hooks/use-game.ts` SSE | `new EventSourcePolyfill(url, { headers: { Authorization: 'Bearer ' + token } })`. The polyfill sets headers once, so on `error`, close it and recreate it with a fresh token from `fetchAuthSession()`. The token is checked only at connect, so an open stream isn't cut off when it expires. With 15-minute tokens (D10), though, any reconnect after a network drop or server timeout will need a fresh one, so make the reconnect quiet (no error toast). |
| `src/middleware.ts` (new) | Content-Security-Policy, below. |
| `hooks/use-websocket.ts` | Phase 5: `connectHeaders` and `beforeConnect`, as above. |
| `.env.local` / `Dockerfile` | `NEXT_PUBLIC_COGNITO_USER_POOL_ID`, `NEXT_PUBLIC_COGNITO_CLIENT_ID`, `NEXT_PUBLIC_COGNITO_DOMAIN`, `NEXT_PUBLIC_APP_URL`. `NEXT_PUBLIC_*` values are inlined at **build** time, so the Dockerfile must take them as build args. |

#### Content-Security-Policy

`src/middleware.ts` generates a random nonce per request, and sets it on the `x-nonce` request header and in the response's CSP. This is the pattern in the Next.js CSP guide. Next applies the nonce to its own inline scripts. Starting policy:

```
default-src 'self';
script-src 'self' 'nonce-<nonce>' 'strict-dynamic';
style-src 'self' 'unsafe-inline';
img-src 'self' data: https://placehold.co;
connect-src 'self' http://localhost:8080 ws://localhost:8080 https://<cognito-domain> https://cognito-idp.eu-west-2.amazonaws.com;
frame-ancestors 'none';
base-uri 'self';
form-action 'self';
object-src 'none'
```

- Build the hosts in `connect-src` from the same env vars as `auth.ts`. Add `ws://` (or `wss://` in production) only if SockJS uses the native WebSocket transport.
- `style-src 'unsafe-inline'` is needed for inline styles set by component libraries. Inline styles are a much smaller risk than inline scripts.
- In development, `next dev` also needs `'unsafe-eval'` in `script-src`. Add it only when `NODE_ENV === 'development'`.
- Pages using a nonce must render dynamically (no static caching). That's fine for this single-page app.
- Also send `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin`. Add `Strict-Transport-Security` once the app is served over HTTPS.
- Roll out as `Content-Security-Policy-Report-Only` first. Watch the browser console for violations, then switch to enforcing.

### Removed

- `authentication/` (the whole module) and its `docker-compose.yaml` service (port 8081).
- `authentication/environment-variables/.env` (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`). The Google secret now lives only in the Cognito IdP configuration.
- `PUBLIC_KEY` in `match-engine/environment-variables/.env`. It has been unused since `5f5eec4`.
- README references to the auth service.

### docker-compose

- Delete the `authentication` service.
- `match-engine` gets `COGNITO_USER_POOL_ID`, `COGNITO_APP_CLIENT_ID` and `COGNITO_DOMAIN` through its `env_file`. It needs outbound internet for the JWKS and userInfo. OrbStack provides that by default.
- `ui` gets the `NEXT_PUBLIC_*` build args.

## AWS configuration

Region `eu-west-2`. Create one dev pool now; add a prod pool (or prod callback URLs) at deployment.

1. **Google Cloud console.** On the existing OAuth client (or a new one):
   - Authorized redirect URI: `https://<domain-prefix>.auth.eu-west-2.amazoncognito.com/oauth2/idpresponse`
   - Authorized JavaScript origin: `https://<domain-prefix>.auth.eu-west-2.amazoncognito.com`
   - Remove the `localhost:8081` redirect URI after cutover.
2. **User pool.** Lite (entry-level) feature plan is enough: nothing here customizes access-token claims. Email as a standard attribute. MFA off: Google handles that.
3. **Domain.** A Cognito prefix domain, with the classic hosted UI (`--managed-login-version 1`). The Lite plan doesn't include managed login, the newer branding version; that needs Essentials. Users never see this page anyway: the app client allows only Google, and the UI asks for Google directly, so Cognito sends them straight there. A custom domain can come later; its ACM certificate must be in `us-east-1`.
4. **Identity provider `Google`.**
   - Client ID and secret from step 1. Pass the secret by `file://`, from Secrets Manager; don't put it on the command line.
   - `authorize_scopes = "openid email profile"`
   - Attribute mapping: `email ← email`, `name ← name`, `email_verified ← email_verified`.
5. **App client** `darty-ui`:
   - Public client: **no secret**.
   - Supported IdPs: `Google` only.
   - OAuth: authorization code grant; scopes `openid email profile`.
   - Callback URLs and sign-out URLs: `http://localhost:3000/` (the exact string, trailing slash included).
   - Tokens: access and ID tokens **15 min** (D10); refresh token 30 days. Token revocation on. Refresh token rotation is **off**: the Lite plan doesn't offer it (`FeatureUnavailableInTierException`); it needs Essentials.
   - Caution: `update-user-pool-client` replaces the whole config. Always describe, modify, then send every field back.
6. Record the pool ID, client ID and domain in `match-engine/environment-variables/.env` and the UI env.

## Implementation steps

**Phase 1: Cognito (AWS, about 0.5 day)**
1. Do [AWS configuration](#aws-configuration) steps 1 to 6.
2. Smoke test: open `https://<domain>/oauth2/authorize?client_id=…&response_type=code&scope=openid+email+profile&redirect_uri=http://localhost:3000/&identity_provider=Google`. Sign in, and check that you land on `localhost:3000/?code=…`. Check the user in the console has the `email` and `name` attributes.

**Phase 2: match-engine (about 1 to 1.5 days)**
3. Add the dependencies and config, and `SecurityConfig` with the extra validators. In `WebConfig`, remove `allowCredentials(true)` and narrow the allowed headers. Narrow the STOMP endpoint's allowed origins.
4. Add `CognitoUserInfoClient`, `UserRepository.create` and `UserService.findOrRegister`. Add `GET /user/me` and `PUT /user/me`.
5. Move the user endpoints to `/user/me/...` and SSE to `/sse/subscribe`, with identity from `@AuthenticationPrincipal Jwt` (D11). Add the `ProfileUpdate` record.
6. Add `MatchAccess` and apply the HTTP rules in [Match authorization](#match-authorization) to `MatchController`, `ScoreController` (local updates) and `MatchRequestController`. Drop the accept and reject request body.
7. Tests (see [Testing](#testing)). The two currently failing `UserControllerIntegrationTest` tests are replaced.

**Phase 3: UI (about 1 to 1.5 days)**
8. Add `aws-amplify` and `src/lib/auth.ts`. Configure it from the root layout.
9. Change login, logout and the header status check to use Amplify, `GET /user/me` and, on a 404, `PUT /user/me`.
10. Replace every `credentials: 'include'` fetch with `authFetch`, and switch to the new `/user/me/...`, `/sse/subscribe` and accept/reject URLs. Add the SSE header and reconnect handling.
11. Add `src/middleware.ts` with the CSP, report-only first, then enforcing once no violations show.
12. Update the env and Dockerfile build args.

**Phase 4: Remove the auth service (about 0.25 day)**
13. Delete `authentication/` and its compose service and env file. Remove `PUBLIC_KEY`. Update the README.
14. Run the [end-to-end check](#end-to-end-check) under `docker compose`.

**Phase 5: WebSocket authentication (about 0.5 day, can ship separately)**
15. Add the STOMP `CONNECT` header in the UI, and the `ChannelInterceptor` in match-engine with the two STOMP participant rules. Test both.

## Testing

**match-engine**
- `UserServiceTest`, ported from `CustomOidcUserServiceTest`:
  - an existing user is returned and userInfo isn't called;
  - a new user is created with `ROLE_USER` and userInfo's name and email;
  - a lost create race returns the stored user;
  - if the stored user is unreadable after a lost race, it throws.
- `UserRepositoryIntegrationTest` (Testcontainers DynamoDB Local): `create` returns false and doesn't overwrite when the item exists. Port this from the auth service.
- `UserControllerIntegrationTest`, using `spring-security-test`'s `jwt()` request post-processor:
  - no token on any `/user/me...` route gives 401;
  - `GET /user/me` returns 404 before registration and never creates a user;
  - `PUT /user/me` creates on the first call and returns the same user on the second, calling userInfo only once. Stub userInfo with `MockRestServiceServer`;
  - `PUT /user/me/profile` changes only `name` and `location` of the token's user;
  - `/remote/users` excludes the caller.
- `MatchControllerIntegrationTest`, `ScoreController` and `MatchRequestController` tests, one per rule in [Match authorization](#match-authorization):
  - a non-participant gets 403 on restore and on local update;
  - a body `initiatorUserSubject` on configure is overwritten by the token's;
  - a local update can't change the stored players (400);
  - only the challenged user can accept or reject, and only while `REQUESTED`;
  - an unknown `matchId` gives 404.
- CORS: a preflight from `http://localhost:3000` gets no `Access-Control-Allow-Credentials` header.
- `SecurityConfig` validators: a token with `token_use=id` or the wrong `client_id` is rejected.

**UI**
- Keep `authFetch` small and test it, if a test setup exists. Otherwise rely on the end-to-end check.

### End-to-end check

1. `docker compose up`, then open `localhost:3000` and click Log in. You go to Google, then back to `/`, logged in, and the header shows your name.
2. In DynamoDB Local, `users` has one item with `idpSubject` = the Cognito `sub`, `roles=[ROLE_USER]`, `version=1`.
3. Log out and log in again: still one item, with the version unchanged.
4. Edit your profile: saved (204). Call any endpoint without a token: 401.
5. Using user B's token, call `GET /match/restore/<A's match id>` and `POST /matchRequest/<id>/accept` on a request B didn't receive: both 403.
6. With two browsers (two Google accounts), play a remote match: the request arrives over SSE, the match plays over WebSocket, and lifetime stats update for both players.
7. Leave a tab open for more than 15 minutes: calls still succeed, because Amplify refreshed the token, and SSE reconnects if dropped.
8. With the CSP enforcing, the browser console shows no CSP violations during sign-in, a local match and a remote match.

## Implementation notes

Differences from, and additions to, the spec above, found while implementing it.

### Still to do

- **Phase 1 is done:** dev pool `eu-west-2_WxOPJ2KgQ` (Lite), domain `dartsy-dev`, Google IdP, app client `darty-ui`, and the Google console redirect URI and origin. The smoke test passed. The Lite plan has no refresh token rotation, so the client has none. The Google client ID and secret are still in the git-ignored `authentication/environment-variables/.env`, the only file left under `authentication/`. Delete it now that the secret is in the Cognito IdP configuration.
- **Step 14**, the rest of the [end-to-end check](#end-to-end-check). Items 1 and 2 pass, see [Verification](#verification). Still to check: items 3 to 8 (log out and in again, profile save and 401s, the 403s, a remote match with two accounts, token refresh after 15 minutes, CSP violations).
- **The header loads the user twice after the redirect:** once on load and once on Amplify's `signInWithRedirect` event. This sends two concurrent `PUT /user/me` requests on first sign-in. The create-race handling makes it harmless, but the header could load the user only once.
- **Switching the CSP to enforcing** (step 11) after the end-to-end check shows no violations: set `CSP_MODE=enforce` on the `ui` service. It's read at runtime, so no rebuild is needed.

### Configuration

- **One root `.env` instead of `match-engine/environment-variables/.env` plus a UI env.** `docker compose` reads `COGNITO_USER_POOL_ID`, `COGNITO_APP_CLIENT_ID` and `COGNITO_DOMAIN` from the git-ignored `.env` at the repository root (template: `.env.example`). It passes them to match-engine as environment variables and to the UI as `NEXT_PUBLIC_*` build args. Compose refuses to start if any is missing. `match-engine/environment-variables/.env` only held `PUBLIC_KEY`, so it was deleted along with its `env_file` entry. `COGNITO_DOMAIN` is the bare host, without `https://`.
- **Running the UI outside Docker** (`npm run dev`) reads `ui/.env.local`; `ui/.env.local.example` is the template. The `dev` script listens on port 9002, but the Cognito callback URL and match-engine's CORS origin are both `http://localhost:3000`, so sign-in only works on port 3000 (`next dev -p 3000`).
- **`cors.allowed-origin`** (`CORS_ALLOWED_ORIGIN`, default `http://localhost:3000`) sets both the HTTP CORS origin and the STOMP endpoint's allowed origins.

### match-engine

- **The `JwtDecoder` is built from the pool's JWKS URI** (`<issuer>/.well-known/jwks.json`), not by OIDC discovery from `issuer-uri`. Startup doesn't need the network; the keys are fetched on the first request and cached. Startup fails with a clear message if `COGNITO_USER_POOL_ID` or `COGNITO_APP_CLIENT_ID` is unset.
- **`/error` is permitted**, so a 400 or 404 from a controller isn't rendered as a 401.
- **Status codes** come from exceptions: `MatchNotFoundException` (404), `MatchAccessDeniedException` (403) and `InvalidMatchRequestException` (400).
- **Accept and reject change the stored match.** Accept sets it to `IN_PROGRESS`, reject to `ABANDONED`. Before, neither changed the status, so a request could be answered twice; now a second answer gets 403, because the match is no longer `REQUESTED`.
- **AI matches are stored as `AI`**, not `LOCAL`. The UI's score updates carry `gameMode: AI`, and a local update may not change the stored mode, so storing `LOCAL` would have rejected every AI-match update with 400.
- **Remote score updates also check the body** (`MatchAccess.checkRemoteUpdate`), the same way local updates do: the match ID, mode and players must equal the stored ones. A rejected STOMP update is dropped and logged.
- **STOMP `SEND` is limited to `/app/match/remote/{id}/updateState`, and `SUBSCRIBE` to `/topic/match/{id}`.** Any other destination is rejected. The SUBSCRIBE participant check is in `StompAuthChannelInterceptor`. The SEND participant check is in `ScoreController`, which reads the match once for both checks.

### UI

- **`src/lib/config.ts`** holds the match-engine URL and the Cognito settings. It's shared by `auth.ts` and `middleware.ts`, so the middleware doesn't import Amplify.
- **The root layout calls `headers()`**, which makes every page render per request. Next adds the CSP nonce to its inline scripts only when it renders the page.
- **CSP additions:** `style-src` allows `https://fonts.googleapis.com` and `font-src` allows `https://fonts.gstatic.com`, for the Inter font the layout loads (since 2026-12-27 it's served from this site, and neither is allowed). The Cognito API host in `connect-src` uses the pool's region, taken from the pool ID.
- **The profile save now reports failures.** `saveProfileToBackend` didn't await its request, so the "Save Failed" toast could never show.
- **SockJS gets a new socket on every reconnect.** The `webSocketFactory` returned the same socket each time, so automatic reconnects couldn't work.
- **Fixed `localStorage.remoteItem`** (a typo for `removeItem`) in the `match-request-rejected` SSE handler. It threw every time the event arrived.
- **`frontend/`**, the old React app that's commented out in `docker-compose.yaml`, still calls the auth service on port 8081. It was left as is.

### Verification

- **match-engine: 76 tests pass** (unit and Testcontainers), in the `maven:3.9-eclipse-temurin-21` image with the Docker socket mounted.
- **UI:** `tsc --noEmit` reports no errors in the changed files. The 13 errors it reports are all in existing game code (`page.tsx`, `use-game.ts` game types, `numpad.tsx`, `on-screen-keyboard.tsx`). The production build is checked by building the UI's Docker image with placeholder Cognito values.
- **Sign-in against the dev pool works** under `docker compose`. Logging in through the app registered exactly one `users` item, keyed by the Cognito `sub`, with `roles=[ROLE_USER]`. Two concurrent `PUT /user/me` calls exercised the create race: one created the user, the other returned it. A local match then completed and its stats arrived through SQS.
- **A long-running DynamoDB Local keeps the old users.** Its data is in memory only, but a container started before the switch still holds users keyed by the Google `sub` (D6). Recreate it with `docker compose up -d --force-recreate dynamodb-local dynamodb-init`.
- **Docker builds cache dependencies.** The Java and UI Dockerfiles use BuildKit cache mounts for the Maven repository (shared by both Java services) and npm's cache, so only the first build downloads everything.
- **Not verified yet:** SSE and STOMP with a real token, and the remaining end-to-end items.

## Alternative: Cognito Lambda trigger

Instead of D5, registration could run in a Cognito trigger: a small TypeScript Lambda on **Post confirmation**, which AWS documents as firing for a federated user's first sign-in (`PostConfirmation_ConfirmSignUp`). It would do the same conditional put. Ideally the same function would also run on **Post authentication** (`PostAuthentication_Authentication`, subsequent sign-ins), because a federated user whose first trigger failed never gets another Post confirmation.

Why it wasn't chosen now:
- The trigger runs in AWS, so it can't write to the DynamoDB Local in docker-compose. Local development would need a real DynamoDB `users` table, or a second, local-only registration path.
- It adds a Lambda, its IAM role and its deployment to an otherwise app-only change.

It's the better fit once everything runs in AWS: registration then happens inside Cognito before any token is issued, and `PUT /user/me` goes away. Switching later is cheap: the conditional put and the `User` shape stay the same.

## Risks

| Risk | Mitigation |
|---|---|
| **Users already in a deployed table are keyed by the Google `sub`** (D6). | Locally there's nothing to migrate (`-inMemory`). For a deployed table, run a one-off script: for each Cognito user, read the `identities` attribute (Google `userId`) and copy the item to the Cognito `sub` key, then delete the old one. Or skip the script and accept fresh profiles, if the data is test data only. |
| Tokens in the browser are exposed to XSS. | Accepted trade-off (D3). A nonce-based CSP makes injected script hard to run; 15-minute access tokens bound what a stolen one is worth; revocation is on. Refresh token rotation isn't available on the Lite plan, so a stolen refresh token works for up to 30 days unless revoked; moving the pool to Essentials enables it. A backend-for-frontend (Next.js holding tokens in `HttpOnly` cookies) would remove the exposure. Consider it if the app starts holding anything more sensitive. |
| An access token still works after sign-out until it expires. | match-engine checks tokens itself and can't see revocation. 15-minute lifetime (D10). |
| Until Phase 5 ships, the remote score update and match topics stay open over STOMP. | No worse than today. Ship Phase 5 soon after phases 1 to 4. |
| `redirect_mismatch` and Google `redirect_uri_mismatch` errors during setup. | Exact strings, trailing slash included. Both lists are in [AWS configuration](#aws-configuration). |
| An SSE connection outlives its token. | The token is checked only at connect. On error, reconnect with a fresh token. Acceptable for notifications. |
| `NEXT_PUBLIC_*` values are build-time. | Docker build args. Use a separate image per environment, or move the config to a runtime `/config.json` later. |
| Logging out of the app doesn't log the user out of Google. | Expected for social login. The next login is one click. |
| Cost. | Cognito charges per monthly active user, and federated users are priced differently from native ones. Check current Lite-plan pricing and free tier before production. At the current scale it's expected to be negligible. |

## Effort

| Phase | Estimate |
|---|---|
| 1. Cognito and Google setup | 0.5 day |
| 2. match-engine resource server, `/user/me` routes, match authorization, CORS, tests | 1.5 to 2.5 days |
| 3. UI: Amplify, login and logout, `authFetch` at 10 call sites, new URLs, SSE, CSP | 1.5 to 2 days |
| 4. Remove the auth service, compose, end-to-end check | 0.25 to 0.5 day |
| 5. WebSocket STOMP authentication (optional) | 0.5 day |
| **Total** | **About 4 to 6 days** (3.75 to 5.5 without Phase 5) |

**Complexity: medium.** No single piece is hard; Spring's resource-server support and Amplify do the heavy lifting. The work is cross-cutting. It touches Google, Cognito, match-engine and every authenticated UI call. The usual time sinks are redirect-URI mismatches during setup, and moving the UI from cookies to bearer tokens on the long-lived SSE and WebSocket connections. The net code change is a reduction: about 680 lines of Java across the auth service and its tests are deleted, against roughly 450 lines added in match-engine and the UI, mostly the match authorization and its tests.
