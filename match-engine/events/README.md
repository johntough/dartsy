# Sample events

Payload format 2.0 events, one per route, as the HTTP API sends them after its JWT authorizer passes. For invoking the
function under the Runtime Interface Emulator by hand, bypassing the local gateway:

```sh
curl -s -XPOST localhost:8083/2015-03-31/functions/function/invocations -d @match-engine/events/get-me.json
```

The caller is `alice` (the `sub` claim). Only `register-me.json` uses the bearer token, to call Cognito's userInfo
endpoint; put a real access token there to try it. `update-match-state.json` and `restore-match.json` need a match `m1`
that `alice` started: configure one first and replace `m1` with the ID it returns. `get-match-history-detail.json`
names `match-123`, the match in match-completion-service's sample event: invoke that first. For the next page of
`get-match-history.json`, add `"queryStringParameters": { "cursor": "..." }` with the `nextCursor` it returned.
`complete-round-the-board.json` sends a finished Round the Board game (81 darts): it needs ROUND_THE_BOARD_QUEUE_URL
pointing at a queue that exists, as in docker compose.
`get-round-the-board-history.json` lists alice's finished Round the Board games: invoke match-completion-service's
`round-the-board-complete.json` first (as `player-sub`, so change the `sub` claim to match).

Tournaments: `create-tournament.json` makes a 5-player draw at The Crown (alice's), which `get-tournament.json` reads
and `record-tournament-result.json` enters a result in (match 1, the only first-round match with two players, at
version 1). `list-tournaments.json`, `search-tournaments.json` (`?q=friday`) and `list-venues.json` list what's there.
Creating the same tournament again returns it unchanged.
