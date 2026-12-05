# darts-app

## Running the tests

Both backend services are TypeScript AWS Lambdas and need Node.js 26 and npm:

- `match-engine`: the HTTP API for users, local matches and score saves, behind an API Gateway HTTP API with a
  Cognito JWT authorizer. See `specs/match-engine-to-typescript-lambda-mvp.md`.
- `match-completion-service`: applies completed matches from the SQS FIFO queue to users' lifetime stats. See
  `specs/match-completion-service-to-typescript-lambda.md`.

In either directory:

```sh
npm ci
npm run typecheck
npm test                  # unit tests, no containers
npm run test:integration  # DynamoDB Local via Testcontainers; needs Docker (e.g. OrbStack)
```

match-engine's tests read match-completion-service's message schema and fixture (the shared message contract), so run
`npm ci` in `match-completion-service` too.

The UI (`ui/`) is checked with `npm run typecheck`. `next build` doesn't fail on type errors (`ignoreBuildErrors`), so
run it after changing UI code.

## Running locally

`docker compose up --build` (copy `.env.example` to `.env` first). Both functions run under the Lambda Runtime
Interface Emulator in Lambda's own base image. Two local stand-ins replace AWS pieces that only exist in AWS:

- `match-engine-gateway` on port 8080 stands in for the API Gateway HTTP API: CORS, the JWT authorizer, and the Lambda
  proxy integration.
- `match-completion-trigger` stands in for the SQS event source mapping.
