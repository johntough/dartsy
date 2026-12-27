# Sample events

Payload format 2.0 events, as the HTTP API sends them after its JWT authorizer passes. For invoking the function under the
Runtime Interface Emulator by hand, bypassing the local gateway:

```sh
curl -s -XPOST localhost:8085/2015-03-31/functions/function/invocations -d @tournament-service/events/list-tournaments.json
```

The caller is `alice` (the `sub` claim). `create-tournament.json` makes a 5-player tournament at The Crown (alice's), which
`get-tournament.json` reads, `draw-tournament.json` makes the draw for (at version 1) and
`record-tournament-result.json` enters a result in (match 1, the only first-round match with two players, at version 2).
`list-tournaments.json` lists the Upcoming tab, where it stays until its start, and `list-venues.json` the venues.
The devices' `/board` routes have no sample: each needs a token, from a pairing code that lasts two minutes.
`create-tournament.json` needs a code, made in `infra/` with `npm run codes -- create tournament --note me --local`.
Creating the same tournament again returns it unchanged. Its `startsAt` has to be from a day ago to a year ahead: change
it if it's a 400.
