# syntax=docker/dockerfile:1
# 1. Build Stage
FROM node:26 AS build
WORKDIR /app
COPY package*.json ./
# npm's download cache is a BuildKit cache that persists between builds; it isn't part of the image.
RUN --mount=type=cache,id=npm-cache,target=/root/.npm npm install
COPY . .
# NEXT_PUBLIC_* values are inlined into the client bundle at build time, so they're build args, not runtime env.
ARG NEXT_PUBLIC_COGNITO_USER_POOL_ID
ARG NEXT_PUBLIC_COGNITO_CLIENT_ID
ARG NEXT_PUBLIC_COGNITO_DOMAIN
ARG NEXT_PUBLIC_APP_URL=http://localhost:3000/
ARG NEXT_PUBLIC_MATCH_ENGINE_URL=http://localhost:8080
ENV NEXT_PUBLIC_COGNITO_USER_POOL_ID=$NEXT_PUBLIC_COGNITO_USER_POOL_ID \
    NEXT_PUBLIC_COGNITO_CLIENT_ID=$NEXT_PUBLIC_COGNITO_CLIENT_ID \
    NEXT_PUBLIC_COGNITO_DOMAIN=$NEXT_PUBLIC_COGNITO_DOMAIN \
    NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL \
    NEXT_PUBLIC_MATCH_ENGINE_URL=$NEXT_PUBLIC_MATCH_ENGINE_URL
RUN npm run build

# 2. Production Stage
FROM node:26-alpine AS production
WORKDIR /app

# Copy built assets from the build stage
COPY --from=build /app/.next ./.next
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json

# Copy public folder
COPY --from=build /app/public ./public

EXPOSE 3000
CMD ["npm", "start"]