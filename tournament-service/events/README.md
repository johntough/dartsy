# Sample events

Payload format 2.0 events, as the HTTP API sends them after its JWT authorizer passes. For invoking the function under the
Runtime Interface Emulator by hand, bypassing the local gateway:

```sh
curl -s -XPOST localhost:8085/2015-03-31/functions/function/invocations -d @tournament-service/events/list-tournaments.json
```

The caller is `alice` (the `sub` claim). `create-tournament.json` makes a 5-player draw at The Crown (alice's), which
`get-tournament.json` reads and `record-tournament-result.json` enters a result in (match 1, the only first-round match
with two players, at version 1). `list-tournaments.json` and `list-venues.json` list what's there. Creating the same
tournament again returns it unchanged.
