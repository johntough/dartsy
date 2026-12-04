# darts-app

## Running the tests

The Java services (match-engine) need JDK 21; their Maven wrapper downloads everything else.

match-completion-service is a TypeScript AWS Lambda and needs Node.js 26 and npm:

```sh
cd match-completion-service
npm ci
npm run typecheck
npm test                  # unit tests, no containers
npm run test:integration  # DynamoDB Local via Testcontainers; needs Docker (e.g. OrbStack)
```

Locally, `docker compose up` runs the function under the Lambda Runtime Interface Emulator, with
`match-completion-trigger` standing in for the SQS event source mapping. See
`specs/match-completion-service-to-typescript-lambda.md`.
