# syntax=docker/dockerfile:1

# Lambda's Node.js 26 base image: its node and npm match the versions package-lock.json was made with, and it
# includes the Runtime Interface Emulator (RIE), so the same image runs locally and in AWS.
ARG BASE_IMAGE=public.ecr.aws/lambda/nodejs:26

FROM ${BASE_IMAGE} AS build
WORKDIR /build
COPY package.json package-lock.json ./
# npm's download cache is a BuildKit cache shared with the other Node builds; it isn't part of the image.
RUN --mount=type=cache,id=npm-cache,target=/root/.npm npm ci --no-audit --no-fund
COPY tsconfig.json build.mjs ./
COPY src ./src
COPY local ./local
RUN node build.mjs --gateway

# Local stand-in for the API Gateway HTTP API: CORS, the JWT authorizer and the Lambda proxy integration
# (docker-compose.yaml's match-engine-gateway). Never deployed.
FROM ${BASE_IMAGE} AS local-gateway
COPY --from=build /build/dist/gateway.mjs /build/dist/gateway.mjs.map /app/
ENV NODE_OPTIONS=--enable-source-maps
EXPOSE 8080
ENTRYPOINT ["node", "/app/gateway.mjs"]

# The function. Last, so it's the default target: this is the image pushed to ECR.
FROM ${BASE_IMAGE} AS lambda
COPY --from=build /build/dist/handler.mjs /build/dist/handler.mjs.map ${LAMBDA_TASK_ROOT}/
ENV NODE_OPTIONS=--enable-source-maps
CMD ["handler.handler"]
