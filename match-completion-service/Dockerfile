# syntax=docker/dockerfile:1

# Lambda's Node.js 26 base image: its node and npm match the versions package-lock.json was made with, and it
# includes the Runtime Interface Emulator (RIE), so the same image runs locally and in AWS.
ARG BASE_IMAGE=public.ecr.aws/lambda/nodejs:26

FROM ${BASE_IMAGE} AS build
WORKDIR /build
COPY package.json package-lock.json ./
# npm's download cache is a BuildKit cache shared with the UI build; it isn't part of the image.
RUN --mount=type=cache,id=npm-cache,target=/root/.npm npm ci --no-audit --no-fund
COPY tsconfig.json build.mjs ./
COPY src ./src
COPY local ./local
RUN node build.mjs --poller

# Local stand-in for the SQS event source mapping (docker-compose.yaml's match-completion-trigger). Never deployed.
FROM ${BASE_IMAGE} AS local-poller
COPY --from=build /build/dist/sqs-poller.mjs /build/dist/sqs-poller.mjs.map /app/
ENV NODE_OPTIONS=--enable-source-maps
ENTRYPOINT ["node", "/app/sqs-poller.mjs"]

# The functions. Last, so it's the default target. Holds both handlers: docker-compose.yaml runs the Round the Board
# one by overriding the command with round-the-board-handler.handler.
FROM ${BASE_IMAGE} AS lambda
COPY --from=build /build/dist/handler.mjs /build/dist/handler.mjs.map ${LAMBDA_TASK_ROOT}/
COPY --from=build /build/dist/round-the-board-handler.mjs /build/dist/round-the-board-handler.mjs.map ${LAMBDA_TASK_ROOT}/
ENV NODE_OPTIONS=--enable-source-maps
CMD ["handler.handler"]
