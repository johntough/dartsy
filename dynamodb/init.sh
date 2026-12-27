#!/bin/sh
# Creates the DynamoDB tables used by the services. Run once by the dynamodb-init
# service in docker-compose.yaml; safe to re-run against tables that already exist.
set -eu

ENDPOINT="${DYNAMODB_ENDPOINT:-http://dynamodb-local:8000}"

ddb() {
  aws dynamodb --endpoint-url "$ENDPOINT" "$@"
}

echo "Waiting for DynamoDB at $ENDPOINT"
attempts=0
until ddb list-tables >/dev/null 2>&1; do
  attempts=$((attempts + 1))
  if [ "$attempts" -ge 60 ]; then
    echo "DynamoDB not reachable at $ENDPOINT after 60s; last error:" >&2
    ddb list-tables >&2 || true
    exit 1
  fi
  sleep 1
done

create_table() {
  table="$1"
  key="$2"
  if ddb describe-table --table-name "$table" >/dev/null 2>&1; then
    echo "Table $table already exists"
  else
    ddb create-table \
      --table-name "$table" \
      --attribute-definitions "AttributeName=$key,AttributeType=S" \
      --key-schema "AttributeName=$key,KeyType=HASH" \
      --billing-mode PAY_PER_REQUEST >/dev/null
    echo "Created table $table (partition key $key)"
  fi
}

create_table users idpSubject
create_table matches matchId

# Match history: one item per completed match, per player, and a local index listing them by completedAt. Mirrors
# infra/lib/data-stack.ts.
if ddb describe-table --table-name match-history >/dev/null 2>&1; then
  echo "Table match-history already exists"
else
  ddb create-table \
    --table-name match-history \
    --attribute-definitions \
      AttributeName=idpSubject,AttributeType=S \
      AttributeName=matchId,AttributeType=S \
      AttributeName=completedAt,AttributeType=S \
    --key-schema AttributeName=idpSubject,KeyType=HASH AttributeName=matchId,KeyType=RANGE \
    --local-secondary-indexes \
      'IndexName=byCompletedAt,KeySchema=[{AttributeName=idpSubject,KeyType=HASH},{AttributeName=completedAt,KeyType=RANGE}],Projection={ProjectionType=INCLUDE,NonKeyAttributes=[summary]}' \
    --billing-mode PAY_PER_REQUEST >/dev/null
  echo "Created table match-history (idpSubject, matchId; index byCompletedAt)"
fi

# Round the Board history: one item per finished game, per player, and a local index by completedAt. Mirrors
# infra/lib/data-stack.ts.
if ddb describe-table --table-name round-the-board-history >/dev/null 2>&1; then
  echo "Table round-the-board-history already exists"
else
  ddb create-table \
    --table-name round-the-board-history \
    --attribute-definitions \
      AttributeName=idpSubject,AttributeType=S \
      AttributeName=gameId,AttributeType=S \
      AttributeName=completedAt,AttributeType=S \
    --key-schema AttributeName=idpSubject,KeyType=HASH AttributeName=gameId,KeyType=RANGE \
    --local-secondary-indexes \
      'IndexName=byCompletedAt,KeySchema=[{AttributeName=idpSubject,KeyType=HASH},{AttributeName=completedAt,KeyType=RANGE}],Projection={ProjectionType=ALL}' \
    --billing-mode PAY_PER_REQUEST >/dev/null
  echo "Created table round-the-board-history (idpSubject, gameId; index byCompletedAt)"
fi

# Bob's 27: the same, in its own table (spec: bobs-27).
if ddb describe-table --table-name bobs-27-history >/dev/null 2>&1; then
  echo "Table bobs-27-history already exists"
else
  ddb create-table \
    --table-name bobs-27-history \
    --attribute-definitions \
      AttributeName=idpSubject,AttributeType=S \
      AttributeName=gameId,AttributeType=S \
      AttributeName=completedAt,AttributeType=S \
    --key-schema AttributeName=idpSubject,KeyType=HASH AttributeName=gameId,KeyType=RANGE \
    --local-secondary-indexes \
      'IndexName=byCompletedAt,KeySchema=[{AttributeName=idpSubject,KeyType=HASH},{AttributeName=completedAt,KeyType=RANGE}],Projection={ProjectionType=ALL}' \
    --billing-mode PAY_PER_REQUEST >/dev/null
  echo "Created table bobs-27-history (idpSubject, gameId; index byCompletedAt)"
fi

# 121 Finish: the same again (spec: 121-finish).
if ddb describe-table --table-name finish-121-history >/dev/null 2>&1; then
  echo "Table finish-121-history already exists"
else
  ddb create-table \
    --table-name finish-121-history \
    --attribute-definitions \
      AttributeName=idpSubject,AttributeType=S \
      AttributeName=gameId,AttributeType=S \
      AttributeName=completedAt,AttributeType=S \
    --key-schema AttributeName=idpSubject,KeyType=HASH AttributeName=gameId,KeyType=RANGE \
    --local-secondary-indexes \
      'IndexName=byCompletedAt,KeySchema=[{AttributeName=idpSubject,KeyType=HASH},{AttributeName=completedAt,KeyType=RANGE}],Projection={ProjectionType=ALL}' \
    --billing-mode PAY_PER_REQUEST >/dev/null
  echo "Created table finish-121-history (idpSubject, gameId; index byCompletedAt)"
fi

# Cricket: the same again (spec: cricket).
if ddb describe-table --table-name cricket-history >/dev/null 2>&1; then
  echo "Table cricket-history already exists"
else
  ddb create-table \
    --table-name cricket-history \
    --attribute-definitions \
      AttributeName=idpSubject,AttributeType=S \
      AttributeName=gameId,AttributeType=S \
      AttributeName=completedAt,AttributeType=S \
    --key-schema AttributeName=idpSubject,KeyType=HASH AttributeName=gameId,KeyType=RANGE \
    --local-secondary-indexes \
      'IndexName=byCompletedAt,KeySchema=[{AttributeName=idpSubject,KeyType=HASH},{AttributeName=completedAt,KeyType=RANGE}],Projection={ProjectionType=ALL}' \
    --billing-mode PAY_PER_REQUEST >/dev/null
  echo "Created table cricket-history (idpSubject, gameId; index byCompletedAt)"
fi

# Tournaments: one item per tournament, and two global indexes listing them by start (startOrder is
# "<startsAt>#<tournamentId>"), by status and by venue. Venues: one item per venue under one partition key. Mirrors
# infra/lib/data-stack.ts.
if ddb describe-table --table-name tournaments >/dev/null 2>&1; then
  echo "Table tournaments already exists"
else
  # An index projects its own keys, and a key can't be listed, so each index adds the other's.
  summary='name,venueName,startsAt,playerCount,champion,creatorName'
  ddb create-table \
    --table-name tournaments \
    --attribute-definitions \
      AttributeName=tournamentId,AttributeType=S \
      AttributeName=status,AttributeType=S \
      AttributeName=venueKey,AttributeType=S \
      AttributeName=startOrder,AttributeType=S \
      AttributeName=creatorSubject,AttributeType=S \
    --key-schema AttributeName=tournamentId,KeyType=HASH \
    --global-secondary-indexes \
      "IndexName=byStatus,KeySchema=[{AttributeName=status,KeyType=HASH},{AttributeName=startOrder,KeyType=RANGE}],Projection={ProjectionType=INCLUDE,NonKeyAttributes=[$summary,venueKey]}" \
      "IndexName=byVenueStartsAt,KeySchema=[{AttributeName=venueKey,KeyType=HASH},{AttributeName=startOrder,KeyType=RANGE}],Projection={ProjectionType=INCLUDE,NonKeyAttributes=[$summary,status]}" \
      "IndexName=byCreator,KeySchema=[{AttributeName=creatorSubject,KeyType=HASH},{AttributeName=tournamentId,KeyType=RANGE}],Projection={ProjectionType=KEYS_ONLY}" \
    --billing-mode PAY_PER_REQUEST >/dev/null
  echo "Created table tournaments (tournamentId; indexes byStatus, byVenueStartsAt, byCreator)"
fi

if ddb describe-table --table-name venues >/dev/null 2>&1; then
  echo "Table venues already exists"
else
  ddb create-table \
    --table-name venues \
    --attribute-definitions AttributeName=scope,AttributeType=S AttributeName=venueKey,AttributeType=S \
    --key-schema AttributeName=scope,KeyType=HASH AttributeName=venueKey,KeyType=RANGE \
    --billing-mode PAY_PER_REQUEST >/dev/null
  echo "Created table venues (scope, venueKey)"
fi

# Tournament scoring: each tournament's boards (itemKey BOARD#<n>) and scored matches (MATCH#<index>). Mirrors
# infra/lib/data-stack.ts.
if ddb describe-table --table-name tournament-scoring >/dev/null 2>&1; then
  echo "Table tournament-scoring already exists"
else
  ddb create-table \
    --table-name tournament-scoring \
    --attribute-definitions AttributeName=tournamentId,AttributeType=S AttributeName=itemKey,AttributeType=S \
    --key-schema AttributeName=tournamentId,KeyType=HASH AttributeName=itemKey,KeyType=RANGE \
    --billing-mode PAY_PER_REQUEST >/dev/null
  echo "Created table tournament-scoring (tournamentId, itemKey)"
fi

# Leagues: each league's items together (itemKey LEAGUE, ADMIN#..., SEASON#...), and two global indexes: the leagues in
# each list by name, and the ones someone runs. Mirrors infra/lib/data-stack.ts.
if ddb describe-table --table-name leagues >/dev/null 2>&1; then
  echo "Table leagues already exists"
else
  ddb create-table \
    --table-name leagues \
    --attribute-definitions \
      AttributeName=leagueId,AttributeType=S \
      AttributeName=itemKey,AttributeType=S \
      AttributeName=listing,AttributeType=S \
      AttributeName=nameOrder,AttributeType=S \
      AttributeName=adminSubject,AttributeType=S \
    --key-schema AttributeName=leagueId,KeyType=HASH AttributeName=itemKey,KeyType=RANGE \
    --global-secondary-indexes \
      "IndexName=byListing,KeySchema=[{AttributeName=listing,KeyType=HASH},{AttributeName=nameOrder,KeyType=RANGE}],Projection={ProjectionType=INCLUDE,NonKeyAttributes=[summary]}" \
      "IndexName=byAdministrator,KeySchema=[{AttributeName=adminSubject,KeyType=HASH},{AttributeName=leagueId,KeyType=RANGE}],Projection={ProjectionType=KEYS_ONLY}" \
    --billing-mode PAY_PER_REQUEST >/dev/null
  echo "Created table leagues (leagueId, itemKey; indexes byListing, byAdministrator)"
fi

# matches, and leagues' invitations.
for table in matches leagues; do
  if ddb describe-time-to-live --table-name "$table" | grep -q '"TimeToLiveStatus": "ENABLED"'; then
    echo "TTL already enabled on $table"
  else
    ddb update-time-to-live \
      --table-name "$table" \
      --time-to-live-specification "Enabled=true,AttributeName=expiresAt" >/dev/null
    echo "Enabled TTL on $table (expiresAt)"
  fi
done
