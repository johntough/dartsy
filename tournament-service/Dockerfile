# syntax=docker/dockerfile:1

# Lambda's Node.js 26 base image: its node and npm match the versions package-lock.json was made with, and it
# includes the Runtime Interface Emulator (RIE), so the same image runs locally and in AWS.
ARG BASE_IMAGE=public.ecr.aws/lambda/nodejs:26

# @dartsy/shared is a path dependency, ../shared from here: docker-compose.yaml passes that directory as the build context
# named "shared".
FROM ${BASE_IMAGE} AS build
COPY --from=shared package.json /shared/
COPY --from=shared src /shared/src
WORKDIR /build
COPY package.json package-lock.json ./
# npm's download cache is a BuildKit cache shared with the other Node builds; it isn't part of the image.
RUN --mount=type=cache,id=npm-cache,target=/root/.npm npm ci --no-audit --no-fund
COPY tsconfig.json build.mjs ./
COPY src ./src
RUN node build.mjs

# The functions: docker-compose.e2e.yaml runs the one that sends emails by overriding the command.
FROM ${BASE_IMAGE} AS lambda
COPY --from=build /build/dist/handler.mjs /build/dist/handler.mjs.map ${LAMBDA_TASK_ROOT}/
COPY --from=build /build/dist/email-handler.mjs /build/dist/email-handler.mjs.map ${LAMBDA_TASK_ROOT}/
ENV NODE_OPTIONS=--enable-source-maps
CMD ["handler.handler"]
