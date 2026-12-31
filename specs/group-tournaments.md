# Spec: Group tournaments (round-robin groups, then a knockout)

**Status:** Agreed with the user 2026-12-30. Rollout steps 1 to 5 are built, with the director's controls. No open questions; the answers are at the end. Builds on `specs/tournaments.md` (T-D*n*), `specs/tournament-board-scoring.md` (BS-D*n*), `specs/tournament-live-viewing.md` (LV-D*n*) and `specs/leagues.md` (L-D*n*).

## Goal

A tournament director runs a night where everyone gets several games: players are drawn at random into groups, everyone in a group plays everyone else once, and the top players go into a knockout. Each group has its own board. Every match is scored in Dartsy, the group tables and the knockout fill themselves in, and anyone with the link can follow. Watching a match visit by visit needs sign-in.

The default is **24 players, 4 groups of 6, top 2 through to quarter-finals**, best of 3 in the groups and best of 5 in the knockout.

## Requirements

| # | Requirement |
|---|---|
| R1 | A tournament is **Knockout** (as today) or **Groups, then knockout**, chosen when it's created and fixed from then on. |
| R2 | 8 to 48 players. The director sets a maximum, 24 by default. |
| R3 | 2, 4 or 8 groups, as even in size as possible: sizes differ by at most one. |
| R4 | The director chooses how many go through from each group, 2 by default. The total must be 4, 8 or 16. |
| R5 | One board per group, and every board must be paired before the draw. A group's matches are on its board, but the director can move some to a board whose group has finished. |
| R6 | Best of 3 in groups and best of 5 in the knockout by default. Both can be changed. |
| R7 | Dartsy makes the draw: groups, fixtures and order of play. |
| R8 | 2 points for a win. Order: points, then leg difference, then head to head, then 3-dart average, then nearest the bull. |
| R9 | Table columns: position, name, 3-dart average, won, lost, leg difference, points. |
| R10 | Board results go straight into the table or the knockout, and every scored match has its stats. |
| R11 | Live viewing, visit by visit, is always on, **for signed-in players only**. |
| R12 | Once drawn, anyone with the link can view the tables, matches, knockout and stats without signing in, unless the director limits it to signed-in players. |
| R13 | The knockout starts, and is first shown, only once every group match has been played, and any nearest the bull decided. |
| R14 | The director can remove a player after the draw. |
| R15 | Every match has a marker, decided ahead of time: in the groups, someone from that group who isn't playing; in the knockout, players who have gone out. |
| R16 | Selecting a group's table opens a page with that table, then its fixtures, then its results. |
| R17 | The director can invite others to help run the tournament by sharing a link, as in leagues. |

## What fits: players, groups and boards

A group's size is 3 to 8, and at least one player in every group must go out. That leaves these choices:

| Players | Groups offered | Group sizes | Most matches on one board |
|---|---|---|---|
| 8–11 | **2** | 4–6 | 6–15 |
| 12 | **2** or 4 | 6, or 3 | 15, or 3 |
| 13–15 | 2 or **4** | 6–8, or 3–4 | 21–28, or 6 |
| 16 | 2 or **4** | 8, or 4 | 28, or 6 |
| 17–23 | **4** | 4–6 | 10–15 |
| 24 | **4** or 8 | 6, or 3 | 15, or 3 |
| 25–31 | 4 or **8** | 6–8, or 3–4 | 21–28, or 6 |
| 32 | 4 or **8** | 8, or 4 | 28, or 6 |
| 33–48 | **8** | 4–6 | 10–15 |

Bold is the default. **13–15 and 25–31 players can't be split into groups of 4 to 6**, so the director chooses between smaller groups on more boards (the default) and larger groups on fewer. 19 players gives 5, 5, 5 and 4.

| Go through from each group | 2 groups | 4 groups | 8 groups |
|---|---|---|---|
| 1 | – | 4 (semi-finals) | 8 (quarter-finals) |
| **2** | 4 (semi-finals) | 8 (quarter-finals) | 16 (last 16) |
| 4 | 8, from 10 players | 16, from 20 players | – |

3 is never possible, as 3 times 2, 4 or 8 isn't 4, 8 or 16.

**How long it takes.** A group is played on one board, so its number of matches sets the length of the night. Assuming 10 minutes for a best of 3 at 501 (an assumption to check against a real night), a group of 6 takes about 2½ hours and a group of 8 about 4¾. The setup screen shows matches per board, not a time.

## Decisions

### Creating

| # | Decision | Why |
|---|---|---|
| D1 | The wizard's details step starts with **Knockout** or **Groups, then knockout**. The second hides the Scoring choice, as boards and live viewing are always on, and asks for starting score, **Maximum players**, best of for groups, the knockout format, and who can view. | One wizard, and the same `T-` code: one code, one tournament. |
| D2 | **The knockout format reuses today's control:** one best of throughout, or one per round. Only odd numbers, so a match can't be drawn. | Nothing new to learn, and a longer final comes free. |
| D3 | **Maximum players only limits how many names can be entered.** The groups follow from the names entered, not from the maximum. | 24 invited and 19 turning up must work. |
| D4 | A fourth step, **Groups**, shows the split in words, such as "19 players: 3 groups of 5 and 1 of 4. 4 boards, up to 10 matches on each. Top 2 go through to the quarter-finals." The director can change the number of groups and how many go through. Only valid choices are offered. | The maths is done for them. |
| D5 | Until the draw, everything but the type can be edited. If a change of players makes the setup impossible, it moves to the default for the new number and says so. | People drop out on the night. |

### The draw

| # | Decision | Why |
|---|---|---|
| D6 | **The draw needs 8 players and every board paired.** The server checks both. | R5. A board can already be paired before the draw. |
| D7 | Players are shuffled as in T-D5 and dealt into groups in turn. The groups that are one bigger are the first ones. | Random and even. |
| D8 | **Order of play is a fixed list for each group size**, with as few players as possible playing twice in a row. For 5 to 8 players nobody has to. For 3 and 4 it can't be avoided. | One board, so the order decides who gets a rest. |
| D9 | **The draw is made once, and can't be undone.** The confirmation says to make it when everyone has arrived, as players can't be added afterwards. | The director draws once players have registered at the venue. D15 covers someone who then drops out. |

### Groups and tables

| # | Decision | Why |
|---|---|---|
| D10 | **Tables are worked out from results on every read, never stored.** Only finished matches count. | A corrected result can't leave a wrong total, as in T-D6 and L-D24. |
| D11 | **Head to head, exactly.** Take the players level on points and leg difference. Rank them by points, then leg difference, in only their matches against each other. Repeat for any still level. This is L-D26, so its code moves to `shared/` for both services. | With two level, whoever won their match is higher. With three, A can beat B, B beat C and C beat A. |
| D12 | **If head to head can't separate them, the higher 3-dart average is higher**, compared to 2 decimal places. If any of the players still level has no average, this step is skipped for them. Once every match in the group is played, the table names those it separated: "Level after head to head, so separated by 3-dart average: …". | Agreed 2026-12-30. The note was added after the trial on 2026-12-31, where three players beat each other in a circle and nothing said why one went through. |
| D35 | **If they're still level, it's nearest the bull**, thrown at the venue. Once the group's matches are all played, the director gets **"Nearest the bull needed"** with the players' names, and selects who won; with three or more level, the order they finished in. The table then says "Decided by nearest the bull". | Agreed 2026-12-30. Dartsy never picks for them. |
| D36 | **It's only asked for when it matters:** when the players level are in, or across, the places that go through. That includes 1st and 2nd both going through, as they get different opponents. Players level below those places share a position ("5="). | Nobody has to throw for 5th. |
| D37 | **A bull result counts only while the same players are level.** If a correction or a removal changes that, it's dropped, and asked for again if still needed. The director can change it until the first knockout match starts. | An old bull result can't decide a different tie. |
| D13 | **3-dart average** is total scored ÷ darts thrown × 3 over the player's board-scored group matches, to 2 decimal places. "–" if there are none. Each match's score and darts are copied onto the tournament as it finishes. | Reading up to 120 stored matches for every viewer would hit the scoring table's cap. |
| D14 | **A walkover** counts as a win by the full legs to nil (2–0 in a best of 3), and doesn't affect averages. | Leg difference needs a number. |
| D15 | **Remove a player** (new), after the draw and until the first knockout match starts. **None of their matches count, played or not**, for either player, and they leave the table, with a note under it. Unplayed ones aren't played. A live match must be stopped first. It's refused if the group would have fewer players than go through. Once the knockout has started, a walkover is entered instead. | Everyone left in the group is then judged on the same matches. It's what leagues do by default (L-D50). |
| D16 | Places that go through are marked in the table, and in words for screen readers. | |

### Boards

| # | Decision | Why |
|---|---|---|
| D17 | **Group *n* plays on board *n***, in order. A held match is skipped until it's released. | R5. |
| D18 | **The director can move an unplayed group match to a board whose group has finished**, to speed up a slow group. One match at a time to each such board; when it ends, the board is free for another. | Agreed 2026-12-30. |
| D34 | **Nobody is ever on two boards at once.** A match can't be moved if either player is live or next on another board, and the group's own board skips to its next match without them. If there's none, it waits. | Moving matches makes this possible for the first time. Marking counts as being busy too (D41). A group of 4 or 5 can use 2 boards at once, and one of 6 or 7 can use 3. |
| D19 | A match can't be moved to a board whose own group is still playing. If a tablet fails, pair another to the same board number. | Pairing isn't tied to a device or a place on the wall. |
| D20 | The number of boards can't be changed until every group has finished. Then it can, as today. | |
| D21 | A paired device says "Group 2 · Match 4 of 15" where it says the round today. Scoring is otherwise unchanged. | |

### Markers

| # | Decision | Why |
|---|---|---|
| D38 | **Each group match's marker is set at the draw**, as part of the fixed order of play (D8): someone in the group who isn't playing. **In groups of 5 to 8, the marker never plays the next match.** In groups of 3 and 4 that can't always be avoided. | Checked by a search of every group size; see the table below. |
| D39 | **The first knockout matches are marked by the players who finished bottom of their groups.** If there are more than are needed, those whose last group match finished earliest get the break. | With 2 going through there's exactly one for each match. With 1 going through, half get the break. |
| D40 | **Every later knockout match is marked by the loser of whichever of its two feeder matches finishes last.** The first loser gets the break. Until it's known, it shows "Loser of the later quarter-final". | Always exactly one marker for each match, and the next match never waits for the rest of the round. |
| D41 | **If the marker is playing, marking elsewhere or removed, Dartsy picks another** when the match goes to a board: someone from the group who's free, not in its next match if possible, with the fewest matches marked. If nobody in the group is free, it's "Marker needed", as in D42. A moved match follows D42 instead. | Holds, moves and removals change the order. |
| D42 | **A match moved to another board (D18) keeps its marker if they're free.** If they're playing or marking elsewhere, it shows **"Marker needed"** and the director finds a volunteer: they select any free player in the tournament, or just "Volunteer". The match can start without one. | Agreed 2026-12-30. In a group of 4, two matches at once use everyone. |
| D43 | **With 4 going through**, there are more first-round matches than groups. The bottom players mark the first on each board, then each board's loser marks the next one there. | A group of 5 has only one player who goes out. |
| D44 | **A player who lost by walkover isn't asked to mark.** The other feeder match's loser does, or else whoever went out most recently and is free. | They may not be there. |
| D45 | **The director can change any marker** until the match ends, to any player not playing or marking at the time, or to "Volunteer". | People go home, or to the bar. |
| D46 | **Markers are shown** in On now, on group pages, under each knockout match in the draw until it starts, on the match's sheet, and on the board's device, which also names the next match's players and marker. | So nobody has to be looked for. Dartsy doesn't check who is really marking. |

| Group size | Matches | Times someone plays twice in a row | Times the marker plays next | Matches each player marks |
|---|---|---|---|---|
| 3 | 3 | 2 | 2 | 1 |
| 4 | 6 | 2 | 3 | 1–2 |
| 5 | 10 | 0 | 0 | 1–3 |
| 6 | 15 | 0 | 0 | 2–3 |
| 7 | 21 | 0 | 0 | 3 |
| 8 | 28 | 0 | 0 | 3–4 |

### The knockout

| # | Decision | Why |
|---|---|---|
| D22 | **Which places meet is fixed**, by the table below: with 4 groups and 2 going through, groups 1 and 3 cross over, and so do groups 2 and 4. Nobody meets someone from their own group in the first round. With 2 going through, two from one group can only meet in the final. | Agreed 2026-12-30. No second draw. |
| D23 | **The knockout appears, complete, when the last group match has a result and any nearest the bull (D35) is decided.** Until then its tab says "The knockout draw will be shown once every group match has been played", or "Waiting for nearest the bull in Group 2", with no partial bracket. Its matches then go to the free boards, as today. | Agreed 2026-12-30. |
| D24 | **Group results can be corrected until the first knockout match starts.** Until then a correction can change who goes through, and the knockout follows. Clearing a group result hides the knockout again. | One simple rule. The director can hold the first matches while checking the tables. |
| D25 | The champion's run and stats include their group matches. | |

Fixed first rounds, where A1 is the winner of Group 1, C2 the runner-up of Group 3, and so on. `|` separates the halves:

| Setup | First round, top to bottom |
|---|---|
| 2 groups, top 2 | A1–B2 \| B1–A2 |
| 2 groups, top 4 | A1–B4, B2–A3 \| B1–A4, A2–B3 |
| 4 groups, top 1 | A1–C1 \| B1–D1 |
| **4 groups, top 2** | A1–C2, B1–D2 \| C1–A2, D1–B2 |
| 4 groups, top 4 | A1–C4, B2–D3, D1–B4, C2–A3 \| C1–A4, D2–B3, B1–D4, A2–C3 |
| 8 groups, top 1 | A1–E1, B1–F1 \| C1–G1, D1–H1 |
| 8 groups, top 2 | A1–E2, B1–F2, C1–G2, D1–H2 \| E1–A2, F1–B2, G1–C2, H1–D2 |

### Viewing and sharing

| # | Decision | Why |
|---|---|---|
| D26 | **Three tabs once drawn: Groups, On now, Knockout.** It opens on Groups until every group has finished, then Knockout. The tab is in the URL. | Follows the example image, without its Contact tab. |
| D27 | **Groups:** a heading and table for each, the heading a button to the group's page (D47), one under another, two across on a wide screen. Styled as the league table. All columns must fit a 320 px screen without scrolling; long names wrap. | |
| D47 | **Selecting a group opens its own page**, with everything about it in one place: **its table, then Fixtures, then Results.** Fixtures has the live match first with its legs so far, then the rest in order of play, each with its marker. Results has the latest first. Selecting a match works as everywhere else (D50). | Asked for 2026-12-30. One page for a player to keep open all night. |
| D48 | A match moved to another board **stays on its own group's page**, labelled with the board it's on. Fixtures goes once there are none left, and Results isn't shown until there's one. | The page is about the group, wherever it's played. |
| D49 | The group is in the URL, so a refresh keeps it and it can be shared, and Back returns to Groups. Signed-out viewers can open it too. It needs no new request: the tournament already has it all. | |
| D28 | **On now:** a card for each open board with its live match, legs so far and marker, then its next match and marker. In the groups, next is the group's next match in order. In the knockout, a match that's ready but has no board yet is listed below the cards as "Waiting for a board". Every match on hold, the groups' too, is listed under "On hold" (added after the trial on 2026-12-31). A board with nothing to play says why: its group has finished, or it's waiting for a result. No results or full lists: those are on the group pages and in the bracket. The tab goes once the tournament is complete. | Agreed 2026-12-30, in place of a full list of matches, which the group pages have. For the director, and anyone waiting to play or mark. |
| D50 | **Selecting a match, wherever it's shown,** does what a bracket card does: **for those who run the tournament, it opens the match's sheet**, to manage it. **Anyone else goes straight to what there is to see:** a live match to watch, or a finished one's stats. A match with neither (not played yet, a walkover, or entered by hand) can't be selected. Signed out, a live match shows its legs so far and **Log in to watch live**, which returns to that match. | Changed after the trial on 2026-12-31: everyone got the sheet, which had nothing for those who can't manage the match but a button to its stats. It applies to knockouts alone too. |
| D29 | **Knockout:** today's bracket component, once D23 allows, with who's due to mark each match below it (D46). | |
| D30 | **"Anyone with the link can view" is a switch, on by default**, and can be changed at any time. It applies once the draw is made. Off, or before the draw, a signed-out visitor is asked to log in. | L-D34. |
| D31 | **Signed-out viewers use separate read-only routes under `/public`**, with their own schemas that list each field sent. They get the tables, matches, knockout and finished matches' stats. They don't get the director's name, boards' devices or controls. The page is `noindex`. | L-D38. A field added later can't leak. |
| D32 | **The wizard says players' names will be public**, and suggests a first name and initial. | Up to 48 real names, typed by someone else, some perhaps under 18. |
| D33 | **Tables and the knockout refresh every 30 seconds**, as today. For signed-in viewers, a live match is pushed after every visit, also as today. | A pushed "something changed" would bring every viewer back at once and hit the route's 5-a-second limit. |

### Administrators

"The director" in this spec means the creator or any administrator, except where it says the creator only.

| # | Decision | Why |
|---|---|---|
| D51 | **An invited administrator can do everything the creator can, except** invite or remove administrators, and delete the tournament. That includes pairing boards, making the draw, results, markers, nearest the bull, removing a player, and the viewing switch. | L-D41. |
| D52 | **Invite an administrator** (creator only, on a new **Administrators** screen opened from Manage Tournament) makes a link, `/tournaments/join#<code>`. **It works once, for one person**, within 7 days. The creator can see and cancel unused ones. At most 5 unused, and 10 administrators in all. | L-D42, with the same limits. |
| D53 | **Accepting** works as for a league: the page names the tournament, a signed-out visitor logs in or signs up first, and only **Become an administrator** uses the invitation up. An administrator doesn't need a creation code. | L-D43. |
| D54 | **The creator can remove an administrator, and an administrator can leave.** It takes effect on their next request. | L-D44. |
| D55 | **It's for every tournament, plain knockouts included.** | The same check guards both, so limiting it would be extra work. |
| D56 | **Two people changing things at once:** the second is told it was updated elsewhere, and it reloads. | Today's version check, which now matters more. |
| D57 | Administrators' names are shown only to each other. "Run by" stays the creator's name. No account's subject is ever returned, and nothing about administrators is in the public view. | L-D35, L-D38. |
| D58 | **Deleting an account** also takes its name off the tournaments it helps to run, and ends that access. | As leagues do. Easy to miss, as today only creators are looked for. |

## Data model

No new table or index, so **no `DartsyData` deploy**. Everything the tournament item gains is optional; without `groupStage` it's a knockout, as now.

```ts
groupStage?: {
  maxPlayers: number;
  groupCount: 2 | 4 | 8;
  advancing: 1 | 2 | 4;
  bestOf: number;
  /** Names by group and seat. Empty until the draw. */
  groups: string[][];
  /** Seats whose player was removed after the draw, numbered across all groups. */
  removed: number[];
  /** Nearest the bull: seats level with each other, best first. Used only while exactly those are level. */
  bulls: number[][];
  /** Seat marking each match: the director's choices, and every match's once it has started. */
  markers: Record<string, number | 'volunteer'>;
  /** Group and knockout match numbers in the order they finished, for D39 and D40. */
  finished: number[];
  /** By match number: [score, darts] for each side. Board-scored group matches only. */
  totals: Record<string, { top: [number, number]; bottom: [number, number] }>;
};
isPublic?: boolean;
/** On any tournament. The creator isn't in it: creatorSubject stays as it is. */
administrators?: { adminId: string; subject: string; name: string }[];
/** Unused ones. Only the code's hash is kept. */
invitations?: { invitationId: string; codeHash: string; createdAt: string; expiresAt: string }[];
```

- **Match numbers:** with Q players going through, the knockout keeps 0 to Q − 2, exactly as now, and group matches follow from Q − 1. The bracket arithmetic, stored scores and live channels then work unchanged. The most is 135 matches (120 + 15).
- **`results`** covers both. **`lines`** stays empty: the first round is worked out from the tables, once every group match has a result and no bull is needed.
- **No bracket no longer means no draw.** `outcome` calls a tournament without a bracket `upcoming`, and the UI's schema and the boards' "not drawn" screen assume the same. During the groups there's a draw but no bracket, so each must be told the difference.
- **An invitation's code holds the tournament's ID and a 256-bit secret**, as a board's pairing code does, so nothing is needed to look it up.
- **Who helps to run what** (D58) is an item for each in `dartsy-tournament-scoring`, under `ADMIN#<subject>`, written and deleted with the tournament's own change. Leagues use an index for this, which would need a `DartsyData` deploy.
- **Size:** estimated at 15 KB or less at 48 players, so about 15 write units per match start or finish, under the table's cap of 100 a second.

## Routes

| Route | Change |
|---|---|
| `POST /tournaments`, `PUT /tournaments/{id}` | Accept the group settings, and `POST` takes `isPublic` |
| `POST /tournaments/{id}/draw` | Makes groups and fixtures; checks boards are paired |
| `PUT /tournaments/{id}/visibility` | **New.** The switch (D30) |
| `PUT /tournaments/{id}/groups/{group}/bull` | **New.** Who won nearest the bull (D35). Refused unless exactly those players are level and it's needed |
| `PUT /tournaments/{id}/matches/{i}/marker` | **New.** The director changes a marker (D45) |
| `DELETE /tournaments/{id}/players/{line}` | **New.** Removes a player after the draw (D15) |
| `PUT …/players/{line}`, `PUT …/matches/{i}`, `PUT …/matches/{i}/schedule`, `PUT …/boards` | Group rules: seats, locks, moving only to finished groups' boards, no board changes |
| `GET /tournaments/{id}` | Adds `groupStage`: the settings, and `groups` (tables and matches). `rounds` is empty until the groups finish |
| `POST /tournaments/{id}/invitations`, `DELETE …/invitations/{invitationId}` | **New.** Creator only (D52) |
| `DELETE /tournaments/{id}/administrators/{adminId}` | **New.** The creator, or that administrator leaving (D54) |
| `POST /tournament-invitations/check`, `POST /tournament-invitations/accept` | **New.** Any signed-in caller, with the code in the body (D53) |
| `GET /public/tournaments/{id}` | **New.** 404 if private, not drawn or unknown, all identical. 5/s, burst 20 |
| `GET /public/tournaments/{id}/matches/{i}/stats`, `GET /public/tournaments/{id}/champion` | **New.** Same rule |

Board devices' routes don't change, but `GET /board` adds the marker and what's next.

## Changes

| Area | Change |
|---|---|
| `shared/` | Table ordering and `ranking.ts`, moved from league-service |
| tournament-service, new pure modules | `group-setup.ts` (what fits), `group-draw.ts` (groups, order of play), `group-table.ts`, `knockout-places.ts`, `markers.ts` |
| tournament-service, changed | One `matchesOf(tournament)` replaces the eight direct uses of `bracketMatches` outside its own file; then the scheduler, result locks, champion's run, match info, live snapshot, views, routes and handler |
| tournament-service, access | `requireCreator` becomes "creator or administrator" everywhere but deleting and inviting. The view says which the caller is |
| `infra/` | New routes, public ones and their throttles; monitoring. The Event API doesn't change |
| UI | Wizard type, options and Groups step; edit dialog; tabs, group table, group page, On now; the Administrators and invitation screens, shared with leagues; `return-to.ts` for a group's page; removing a player; nearest the bull; markers, on the board screen too; public page; `return-to.ts` for watch links; `noindex` |
| Docs | README, the "Run a tournament" guide and its pictures |

## Tests

- **Setup:** every number of players from 8 to 48: sizes differ by at most one, and only valid choices are offered.
- **Draw:** every player in exactly one group; every pair meets once; no one plays twice in a row in groups of 5 to 8.
- **Tables:** each tie-break; two and three level; a three-way circle; averages equal to 2 decimal places, or missing; a bull needed, not needed, for three players, and dropped after a correction; walkovers; removed players; clearing a result gives the same table as never entering it. League tables unchanged after the move.
- **Knockout places:** all seven setups; no first-round match within a group; no bracket is sent, on either route, while a group match is unplayed or a bull is undecided.
- **Markers:** nobody marks their own match, or two at once, or while playing; the table above, for each group size; who gets the break; a moved match keeping its marker, or needing one; held matches; removals; walkovers; all seven setups through to the final.
- **Scheduler:** a board takes another group's match only when moved there; nobody is ever on two boards at once; no knockout match is scheduled early; two boards finishing at the same moment both count.
- **Corrections:** one that changes who goes through; refused once a knockout match has started.
- **Public access:** only the listed routes lack an authorizer; the exact fields returned; the switch takes effect on the next request.
- **Group page:** the table, fixtures and results in that order; a finished match moves from Fixtures to Results; a moved match stays, with its board; an empty section isn't shown; opened from a link, signed in and out.
- **On now:** live and next on each board in both stages; a knockout match waiting for a board; a board with nothing to play; gone once complete.
- **Administrators:** for every changing route, whether the creator, an administrator, another player and a removed administrator are allowed; an invitation used once, by two people at the same moment too; resent, expired, cancelled; the limits; the code never stored or logged; deleting an account that only helps.
- **Existing knockouts:** every current test passes unchanged.
- **Playwright and stack e2e:** 8 players in 2 groups from creation to champion, with one group match moved, a player removed, and a signed-out viewer who logs in to watch. Accessibility and 320 px checks on the new screens.
- 100% mutation score on the pure modules.

## Rollout

Each PR can be merged alone. The new type stays hidden in the wizard until PR 7.

1. **`shared/`:** move the table ordering. No change in behaviour. (As built: `standings.ts` and `ranking.ts` moved whole, play-offs included. CI's browser tests now install league-service too, as their fake server runs its stats code, which imports `shared/`.)
2. **tournament-service: groups.** Setup, draw, tables, knockout places and results by hand. As built:
   - The orders of play, with their markers, are fixed lists in `group-draw.ts`, as they number the matches.
   - Creating one needs 8 players who fit the groups, not only the draw. The edit (D5) takes the players, date, groups, starting score and both formats, but not the name or venue, as for a knockout today.
   - Players level for a place that goes through hold the knockout back, and are listed as `level` in the group.
   - The champion's run includes their group matches (D25), marked `isLost` for any they lost.
3. **tournament-service: boards.** Scheduling, moving matches between boards, averages, nearest the bull, markers and removing a player. As built:
   - Matches put on boards automatically never take anyone who's playing or marking elsewhere. **The director's move can take someone who's marking** (D34): otherwise a group of 4 could never use a second board. The match they were marking then gets a substitute, or "Marker needed".
   - Averages (D12) separate players only if all of those level have one. Head to head isn't tried again after them.
   - A bull is kept only while exactly the same players are level, and recording it again replaces it (D35, D37).
   - A removed player's matches show as void, and their stored results are kept (D15). Someone who's marking can be removed; someone in a live match can't.
   - In the knockout, a substitute marker is whoever went out last, but not by a walkover.
   - `PUT …/bull` takes the players' seats, best first, and `PUT …/marker` a seat or `volunteer`. All three new routes take `expectedVersion`.
4. **Administrators**, server and UI. It needs nothing from the other steps, so it can come sooner, and helps today's knockouts at once. (Built second, sharing leagues' screens for administrators and invitations.)
5. **UI: following.** The three tabs and the group page. As built:
   - `?tab=groups|now|knockout` and `?group=2`, on the tournament's page. Without a tab it opens as D26 says, then stays there while it's being read.
   - Each group in `GET /tournaments/{id}` gains `finished` (its matches in the order they finished) and `next` (what its board plays after the match it has), so that the UI doesn't work them out again.
   - The winner has a page of their own, public if the tournament is (tournament-board-scoring, D34).
   - On now lists matches on hold under "On hold", from the groups and the knockout. At first it had only the knockout's, under "Waiting for a board", so a group match put on hold seemed to vanish.
   - Each group in the response also gains `byAverage`, the seats that averages separated, for the note in D12. It's public too.
   - The director can enter results, hold and move matches, and rename players from any of these screens. Recording nearest the bull, choosing a marker and removing a player came next, in a PR of their own, as no step had named them:
     - **Nearest the bull:** asked for on the tournament's page and the group's, naming the players. The director selects them in order, nearest first. It can be changed on the group's page until the knockout starts, for which each group in the response gains `bulls`, best first.
     - **Markers:** on a match's sheet, until it ends. It offers a volunteer, then everyone who isn't playing or marking on a board, the match's own group first.
     - **Removing a player:** on the group's page, then confirmed, as it can't be undone. Someone in a live match is shown but can't be selected.
   - A board shows its match's marker, and the next match and its marker, before the match starts, not during it.
6. **Public viewing.** Routes, page and switch. As built:
   - `tournament-public.ts` lists every public field. As well as those in D31, they include the tournament's `version` and who marks each match. They leave out `bulls`, as the table already says who is through.
   - `PUT …/visibility` takes `isPublic` and `expectedVersion`. `PUT /tournaments/{id}` doesn't take `isPublic`, as this covers it. A plain knockout can't be public, and one stored without `isPublic` is private.
   - The signed-in view of a tournament with groups gains `isPublic`, so that sharing its link can say who can open it.
   - The signed-out page asks for the public tournament first. On a 404 it asks the visitor to log in, as before.
   - `dartsy-bracket-requests-high` counts the public route too.
7. **UI: creating.** The wizard, edit dialog and guide. This turns it on. As built:
   - The type is a pair of radio buttons at the top of the details step. The other steps are as D1 to D4 say.
   - `ui/src/lib/group-setup.ts` repeats what fits, so that only valid choices are offered. Its test compares it with tournament-service's rules for every number of players.
   - If a choice stops fitting, only the part that doesn't fit moves to its default (D5), in the wizard and the edit dialog alike.
   - Edit covers the date, time, players, groups and formats. The name and venue can't be changed, as for a knockout.
   - **Make the Draw** is disabled until every board is paired, and says which aren't.
8. **A trial with 8 players and 2 real boards** before anyone else is given it.

## Out of scope

- Seeding, or keeping chosen players apart in the draw.
- Watching live without signing in.
- Adding a player after the draw, or undoing it.
- More or fewer boards than groups during the group stage.
- Groups of different formats, playing each other twice, or a plate for those who go out.
- Best third-placed players, or byes in the knockout.
- Pairs or teams.
- Public viewing for plain knockouts. The switch would work for them later.
- Administrators limited to some boards or groups, or handing a tournament over to a new creator.
- A big-screen view for the venue.

## Answers

Agreed with the user on 2026-12-30:

- **Live viewing is for signed-in players only.** Tables, matches, knockout and stats are still public by default (R11, R12).
- **13–15 and 25–31 players:** offer both splits, defaulting to the smaller groups.
- **Still level after head to head:** 3-dart average, to 2 decimal places (D12), then nearest the bull, which the director records (D35).
- **After the draw:** a player can be removed; the draw isn't undone (D9, D15).
- **Knockout places are fixed**, groups 1 and 3 crossing over, and 2 and 4 (D22). The user's last pairing read "winner of group 4 plays winner of group 2", taken to mean the runner-up of group 2.
- **Administrators** can be invited by a link, as in leagues (D51–D58).
- **Markers** are decided ahead of time (D38–D46). A moved match keeps its marker if they're free, or the director finds a volunteer (D42). The break goes to the first of the two losers feeding each match (D40).
- **No knockout match, or bracket, before every group match is played.** A slow group's matches can be moved to boards whose group has finished (D18, D23).

## Complexity: 82 / 100

For comparison: tournaments 79, leagues 86, board scoring 93. This was 80 with live viewing for signed-out viewers, a bracket that filled in group by group, and a draw that could be undone. Moving matches between boards and nearest the bull add a little back, markers add 4, and administrators 3.

**What drives it up**

- **It changes working code.** Much of tournament-service assumes a tournament is a single bracket.
- **Two stages that feed each other.** Corrections, removed players and scheduling all have to hold across the join.
- **One group on several boards**, without ever calling a player to two at once, to play or to mark.
- **Ties**, which can be wrong and still look right, and now decide who goes through.
- **A lot of screens:** a wizard step, three tabs, and a public version of the page.

**What keeps it down**

- **Scoring, pairing, visit-by-visit viewing, match stats and the bracket already exist**, and board devices barely change.
- **The league table's ordering is the rule asked for**, and leagues have already solved public pages and invitations.
- **No new table, service or stack.**

**Where to cut, if needed:** viewing without signing in (about −5), moving group matches between boards (about −4), or letting the director choose markers by hand (about −3).
