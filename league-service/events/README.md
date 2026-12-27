# Sample events

Payload format 2.0 events, as the HTTP API sends them after its JWT authorizer passes. For invoking the function under the
Runtime Interface Emulator by hand, bypassing the local gateway:

```sh
curl -s -XPOST localhost:8086/2015-03-31/functions/function/invocations -d @league-service/events/list-my-leagues.json
```

The caller is `alice` (the `sub` claim), but for `get-public-league.json`, which has none: it's a 404 until the league has a live
season. `create-league.json` makes a league of two divisions at `ewdl`, which
`get-league.json` reads by its address and `list-my-leagues.json` lists. It needs a code, made in `infra/` with
`npm run codes -- create league --note me --local`. Creating the same league again returns it as it
is.
