# Spec: Leagues (seasons, fixtures, results, tables and stats)

**Status:** Proposed 2026-12-26; all six PRs [built](#rollout) 2026-12-27. Complexity: **86 / 100** ([why](#complexity-86--100)). Revised the same day with the user: **a league can be viewed without signing in**, on by default (D34, D38, D39), and **its link is a short address the creator chooses**, such as `/leagues/ewdl` (D31). **The creator can invite other administrators** with one-time links (D41–D44). **Automatic fixture generation is left out of the first version**: fixtures are entered by hand, and the generator's design is kept under [Later](#later-generating-fixtures). There are no open questions. Decisions marked **(added)** weren't in the request: they fill a gap, and are easy to drop or change.

## Goal

A signed-in player can create a team darts league, run it season after season, and share one short link where anyone can follow it, with or without an account.

- **Leagues tab:** a fifth button on the bottom bar. It lists the active leagues, with a search box and a **Create** button, as Tournaments has.
- **Create a league:** its name, an optional description, the divisions (up to 5), the teams in each (up to 15), the match format (such as best of 12) and the points system.
- **Create a season** ("2027", "Summer 2027"): a start date, then the fixtures, entered by hand. They're a **draft** that can be edited until the season goes live.
- **Go live:** once the fixtures are finalised, the season is live.
- **Results:** an administrator enters each match's score, and any 180s, high checkouts and best legs. The table and stats update from them.
- **League home page:** one short, permanent link, such as `www.dartsy.co.uk/leagues/ewdl`, that by default needs no sign-in. It opens on the table of the current season's top division, and switches between divisions, past seasons, fixtures and stats.
- **Administrators:** the creator can share the work by sending someone a link that makes them an administrator. Each link works once, for one signed-in player.

### Words used here

| Word | Meaning |
|---|---|
| **League** | The lasting thing, with the shared link: "Leeds Monday League". |
| **Season** | One running of it: "2027". What the request calls an instance. |
| **Fixture** | One team against another on a date. |
| **Match** | A fixture once played. The table's **P, W, D, L** count matches. |
| **Game** | One of the games within a match: a best of 12 match has up to 12. **GF, GA, GD** count games. |
| **Administrator** | Someone who can run the league: its creator, and anyone who accepted an invitation (D41). |

## Architecture advice

### A new Lambda: yes

I agree with a separate **`league-service`**:

- **Leagues share no behaviour with matches or tournaments.** There's no scoring, draw or bracket, and no table in common.
- **Least privilege.** Its role can reach the leagues table and administrators' names, and nothing else.
- **It fails and deploys alone.** A bad release can't take down a tournament night.
- **The pattern exists.** `tournament-service` was split out for these reasons, and `shared` already holds the handler, routing, caller and error code.

It costs a second set of CI jobs, a compose service, a stack and its own cold starts. That's boilerplate, with almost no running cost.

### Everything else: reuse what's there

| Choice | Advice | Why |
|---|---|---|
| API | **The same HTTP API**, with routes added by a `DartsyLeagueService` stack | Keeps one URL, CORS setup and sign-in check. `TournamentServiceStack` does the same. |
| Queue or async work | **None** | Every action is quick, and whoever asked is waiting for it. |
| Table and stats | **Worked out on every read, never stored** | A corrected result can't leave a wrong total behind. The fixtures are read for the page anyway. |
| Database | **One new DynamoDB table**, `dartsy-leagues` | Every read is by league, season and division, which are its keys. A relational database would suit the data, but adds a fixed cost and a second kind of store. |
| Viewing without signing in | **Two separate, read-only public routes**, not the signed-in ones with the check removed | What's public is then an explicit list, and nothing else in the API changes. Tournament board devices already use routes with no authorizer. |
| Live updates | **None:** load on opening, and again when the page regains focus | League results arrive weekly. Polling would only add cost. |
| Sharing code | Move `normaliseKey`, `PRINTABLE` and `DynamoDbCreatorNames` from tournament-service into `shared` | Both services need them. So does `hashSecret` in `board-access.ts`, for invitations. |

### Data model

One table, `dartsy-leagues`: partition key `leagueId`, sort key `itemKey`. Invitations expire through the table's TTL (`expiresAt`, set on nothing else). The league's address has an item of its own, whose partition key is the address: that's what makes it unique.

| `itemKey` | Holds | Size |
|---|---|---|
| `ADDRESS` (under partition key `ADDRESS#ewdl`) | The `leagueId` it leads to | < 0.1 KB |
| `LEAGUE` | Name, description, `addresses`, `isPublic`, `administrators: [{ adminId, subject, name, isCreator }]`, unused `invitations`, default teams and rules, `seasons: [{ seasonId, name, startDate, status }]`, `seasonsAllowed` (`specs/creation-codes.md`, D22), `listing`, `version` | ≤ 10 KB |
| `ADMIN#<adminId>` | `adminSubject`: only for finding someone's leagues | < 0.1 KB |
| `INVITE` (under partition key `INVITE#<hash>`) | The `leagueId`, and when it expires. Only for finding the league: whether it can be used is on the league | < 0.1 KB |
| `CODE#<hash>` (under partition key `CODES`) | A code that lets someone create a league or season (`specs/creation-codes.md`) | < 0.3 KB |
| `SEASON#<seasonId>#INFO` | Name, status, start date, division count, `resultCount`, `version` | < 1 KB |
| `SEASON#<seasonId>#D<n>#DIVISION` | One division's teams, its rules (D53), **all** its fixtures and its free weeks (D47), `version` | ≈ 5 KB; ≈ 50 KB at most |
| `SEASON#<seasonId>#D<n>#RESULT#<fixtureId>` | One match's score, 180s, checkouts and best legs, who last changed it, `changeId` | ≈ 0.4 KB |
| `SEASON#<seasonId>#PLAYOFF#<playOffId>` | One play-off (D48): its title, date, format and two teams, each with its division, and its result once played; who last changed it, `changeId` | ≈ 0.5 KB |

These decisions matter most:

- **Fixtures are together, results are apart.** Fixtures are edited as a whole draft, so they're one item. Results arrive one at a time, so each is a small item. With an item per fixture, finalising the largest season would write 2,100 items, more than a 10-second Lambda could do within the table's write cap. Here, going live only changes a status.
- **`#INFO` counts each division's fixtures** (`fixtureCounts`), changed with them. Going live then checks one small item, and fails if any fixtures were changed at that moment.
- **The league's `version` covers its seasons too**, as its item lists them. A division has its own, for its fixtures and team names.
- **A result has a `changeId`, new each time it's saved, instead of a version number.** A number would start again once a result was cleared, so an edit of the old one could replace what was entered since.
- **Two results saved at the same moment both count.** Each adds to the season's `resultCount`, and DynamoDB refuses one of two transactions touching the same item at once, so league-service tries it again.
- **A season keeps its own copy of the teams and rules.** Teams are promoted, join and leave. Without a copy, changing next year's teams would rewrite last year's table.

Two global indexes serve the lists. `byListing` holds summaries only: one map, `summary`, with what a row shows (D4) and the address it links to. An index's projection can't be changed later, so a new field for the list goes inside the map.

| Index | Partition key | Sort key | For |
|---|---|---|---|
| `byListing` | `listing` (`active` or `finished`; absent until a season has gone live) | `nameOrder` (`<normalised name>#<leagueId>`) | The Active and Finished lists |
| `byAdministrator` | `adminSubject` | `leagueId` | The leagues someone runs. It holds keys only: the leagues themselves are then read with one `BatchGetItem`. |

### What each action costs

Typical means 10 teams playing each other twice (90 fixtures). Largest means 15 teams, 4 times (420).

| Action | DynamoDB call | Cost |
|---|---|---|
| Open a league's home page | `GetItem` its address and the league, then one `Query` (`begins_with SEASON#…#D1#`) for fixtures and results | ≈ 6 RRU typical, ≈ 25 largest |
| List or search leagues | `Query` an index once; search runs in the browser | ≈ 25 RRU per 1,000 leagues |
| List the leagues I run | `Query` the index, then `BatchGetItem` | ≈ 1 RRU a league |
| Accept an invitation | Transaction: the league and the new `ADMIN#` item | ≈ 20 WRU |
| Enter a result | Transaction: put the result, and add to the season's `resultCount` if it's live | ≈ 4 WRU, then a division read |
| Save one division's draft fixtures | Transaction: replace the division item, and check the season's status | ≈ 12 WRU typical, ≈ 55 largest |
| Go live or finish | Transaction: the season's status, and the league's `seasons` and `listing` | ≈ 10–25 WRU |

There's no `Scan`. The table and both indexes get the 100 units/s ceiling the tournament tables have, as a guard against runaway cost.

## Decisions

### Navigation and lists

| # | Decision | Notes |
|---|---|---|
| D1 | **A fifth tab, "Leagues"** (`/leagues`), between Tournaments and Stats, with lucide's `ListOrdered` icon. | It reads as a league table, and is distinct from Stats' bar chart. **"Tournaments" doesn't fit on small phones.** Measured in a mock-up, it's 76 px wide at today's size, and five tabs leave 78 px each on a 390 px phone, 72 at 360 and 64 at 320. Use smaller labels below 390 px, still readable and not cut off at 320. |
| D2 | **Three lists: Active, Finished and Mine.** Active is the default: leagues with a live season. Finished: none live, but at least one completed. Mine: every league the caller created or helps run. | The request asks for active leagues. Finished keeps old ones findable **(added)**. Mine is where administrators find a league that isn't live yet **(added)**. |
| D3 | **Search matches league names in the open list, in the browser**, using the same "contains" match as venues. | Typing reads nothing from the server. Each list is loaded whole; add paging if there are ever about 1,000 leagues. |
| D4 | **A row shows** the league's name, current or latest season, and number of divisions and teams. | Not who runs it: dropped by the user on 2026-12-27, to keep the list simple. League names needn't be unique, so two alike are told apart by their season and size, or by opening them. |

### Creating a league

| # | Decision | Notes |
|---|---|---|
| D5 | **A full-screen wizard** at `/leagues/new`. After a code (`specs/creation-codes.md`, D20), it has three steps: **1)** name, web address (D31), description, number of divisions, and **Anyone with the link can view** (D34); **2)** teams, division by division; **3)** match format and points. Then the league's home page opens, with **Create a season**. | Going back keeps what was entered. The browser makes `leagueId`, so a resent create can't make two leagues. |
| D6 | **Limits.** Name 1–40 characters. Description up to 300. Divisions 1–5. Teams 2–15 per division, names 1–30 characters, unique across the league ignoring case. | Pasting a list adds one team per line, as with tournament players. Divisions are "Division 1" (the top) to "Division 5", unless they're given names (D52). |
| D7 | **Format: best of 1 to 31, odd or even.** | An even number allows a draw (6–6 in a best of 12). An odd number doesn't. |
| D8 | **Points.** For a win: 1–10, default 3. For a draw: 0 up to the points for a win, default 1, **shown only when best of is even**. A loss is always 0. | Changing best of from even to odd removes the draw points. |

### Seasons

| # | Decision | Notes |
|---|---|---|
| D9 | **Creating a season** (`/leagues/season/new?id=`), after a code for any but the first (`specs/creation-codes.md`, D21): **1)** its name, 1–30 characters, unique in the league; **2)** divisions, teams and rules, **filled in from the last season**, or from the league for the first; **3)** the start date. The fixture editor (D18) then opens. | Step 2 is where promotion and relegation happen, by moving teams. For a first season it only needs a glance. |
| D10 | **A season has a start date**, up to a year ago or a year ahead. Match days, frequency and how many times teams meet aren't asked for: only the generator would use them. | A league already under way can be entered. |
| D11 | **A season is `draft`, `live` or `complete`.** Only administrators see a draft. A league has at most one draft and one live season, and 50 seasons in all **(added)**. | Next season can be prepared while this one finishes. |
| D12 | **Going live** needs at least one fixture in every division. The rules, divisions and list of fixtures are then fixed. **Dates and venues can still be changed** (D51) and matches postponed (D49), and teams renamed. | Every result always has a fixture. |
| D13 | **Back to draft** is allowed while a live season has no results **(added)**. | Undoes finalising too soon. |
| D14 | **An administrator ends a season with Finish season.** Dartsy suggests it once every fixture has a result. Finishing early asks for confirmation, and unplayed fixtures stay unplayed. A finished season can be reopened if no other is live. | Agreed with the user. Ending it automatically would lock in any mistake in the last result. |

### Fixtures

| # | Decision | Notes |
|---|---|---|
| D18 | **The fixture editor** (`/leagues/season/fixtures`) lists fixtures by date, one division at a time. An administrator can add and delete fixtures, change a date or team, and swap home and away. Edits are kept in the browser until **Save draft**, on the device itself, so a refresh or a phone dropping the page loses nothing. The last change can be undone. | **Adding is built for speed**, as a season may have 90: pick a date, then add each fixture by choosing home and away. The date stays set, and teams already playing that day are listed last. |
| D19 | **Move a whole match day:** every fixture on that date, or on that date and every later one, by the same number of days **(added)**. | A Christmas break is then one change. |
| D20 | **Problems are errors or warnings.** Errors can't be saved: a team against itself, a team not in the division, or more than 420 fixtures in a division. Warnings are shown but allowed: a team twice on one date, or a date before the start. The editor also refuses a date more than two years from the start, as a slip in typing the year **(added)**. **Each team's number of fixtures is shown**, so a missing one stands out. | To change a draft's teams or rules, delete it and start again. |
| D47 | **Free weeks** can be added among the fixtures: for **everyone**, with a title (1–40 characters) and an optional description (up to 200), such as "Christmas break"; or for **one team**, as when there's an odd number. Each is shown in Fixtures, and **moves to Results the day after its date**. One for everyone (**League break**, a tab of its own) is added to every division at once, unless that's turned off. A team's is added where matches are: **Free week** is chosen in place of its opponent, or, once a date has only one team without a match, added from a button beneath it. | Added 2026-12-29. A list of its own beside the division's fixtures (at most 80), so the table, stats and matches still to play never count one. They're information only, so they can be added, changed and deleted until the season finishes, even once it's live. A copy is made in each division, then changed separately. Moving a match day takes its free weeks too. A team that's free but plays that day is a warning. |

D15–D17 and D21 were the generator's: see [Later](#later-generating-fixtures).

### Results and the table

| # | Decision | Notes |
|---|---|---|
| D22 | **A valid score** `{ home, away }` for best of `N` has `home + away ≤ N`, and either one side has more than `N / 2` or both have exactly `N / 2`. | Accepts leagues that stop once the match is won (7–3 in a best of 12) and those that play every game (8–4), with no extra setting. |
| D23 | **Any administrator can enter, edit or clear a result** while the season is live. Every view then uses the new value. | A no-show is entered as whatever score the league's rules award. Administrators see who last changed a result **(added)**, as several people may now enter them. If two enter the same one at once, the second is told and shown the first. |
| D24 | **Columns.** By default: position, team, **P, W, D, L, Pts**. **View detail**, below the table, adds **GF, GA and GD** and a key to the letters; **Hide detail** takes them away again. D is left out when best of is odd. Teams that haven't played are listed with zeros. | The default stays easy to read on a phone. The choice is kept while switching division or season, and starts hidden on each visit. With detail shown on narrow phones, the numbers scroll sideways if they don't fit, and the team name stays put. |
| D25 | **Order: points, then games difference, then head to head.** | |
| D26 | **Head to head, exactly.** Take the teams level on points and games difference. Rank them by points from **only their matches against each other**, then by games difference in those matches. If that separates some but not all, repeat among those still level. Teams that still can't be separated **share the position** (`2=`) and are listed A to Z. | Sharing the position was agreed with the user. Repeating matters with three or more teams level. |
| D53 | **Divisions can have different formats:** best of and points, together. **"Same format for all divisions"** is on by default, in both wizards when there are two divisions or more; off, each division has its own, chosen by its button. | Added 2026-12-29. Fixed when the season is created, as before. Each division's rules are kept with it, not with the season, and a request has one for each division even when they're the same. The next season starts from them, with the first's for any division added; the switch is on if they're all the same. A team that moves division plays by its new one's. A play-off's suggested format is from the division showing. |
| D52 | **Divisions can have names**, such as Gold and Silver: optional, 1–20 characters, each different ignoring case, and not another's number ("Division 2" for the first). One without a name goes by its number. They're entered with the teams in both wizards, and changed at any time, even once a season has finished, in **Manage → Division names**. The next season starts from the latest season's. | Added 2026-12-29. A name belongs to the season, so past seasons keep theirs. The order of divisions is still by number, which the URL has too, so links keep working. Names are kept with the league's list of seasons, and saved with the season's name and start date. Not offered for a division on its own, which is never named on the page. Once any has a name, the division buttons take as many rows as they need. |
| D51 | **A match is at the home team's venue unless it's given a neutral one**, by name (1–40 characters), as when a pub is being refurbished. It's then marked **"Neutral venue: …"** for everyone, in Fixtures, Results and the editor; a match at the home team's says nothing. It's changed like the date: in the draft, or beside the match once the season is live. **A play-off asks**, and can't be added until home or neutral is chosen, as it's often neutral. | Added 2026-12-29. Teams have no venue of their own here, so home isn't named. **It's chosen from a list, or added:** the venues tournaments have been at, and the neutral ones in this season's matches, A to Z, each once however it's spelt. "Add new venue…" asks for its name; it's then in the list for the rest of the season's matches. It's kept with the fixture or play-off as text, and isn't added to the tournaments' venues, as only someone with a creation code can add to those. A play-off's can change even once it has a result. One from before there was a choice is at the home team's. |
| D50 | **A team can be removed** from a live season, as when it folds, from Manage. **By default its results go too:** they're void, so its matches' points, games, 180s, checkouts and best legs count for neither team, and it leaves the table. They can be kept instead: they still count, and it stays in the table. Either way its other matches are void. **A void match is shown as "Void"**, without its score, in Fixtures until its date has gone and then in Results. | Added 2026-12-29. **Nothing is deleted:** the team is marked (`removal`: `void` or `keep`) and the table and stats are worked out without its results, so it can be **put back** while the season is live. A void match takes no result, isn't overdue or next, and isn't counted as unplayed when the season finishes. A note under the table says who left. A removed team can't be chosen for a play-off or free week. A season can't go back to draft until it's put back. It's still among the teams the next season starts from (D9), to be taken out there. |
| D49 | **A match that can't be played on its date** is rearranged or postponed by an administrator, from a button beside it in a live season's Fixtures. With a new date it moves there at once. **Without one it's postponed:** it stays on its original date marked "Postponed", for everyone, until it's given a date, and then loses the mark. | Added 2026-12-29. A postponed match isn't overdue or next, no result can be entered until it has a date, and moving a match day leaves it behind. One that has been played can't be postponed. The new date is checked for either team already playing or having a free week, as a warning (D20). The fixture editor shows the mark, and a new date there clears it too, but postponing is only on the league's page, which knows what's been played. |
| D48 | **Play-offs** can be added once a season has finished: a title (1–40 characters), a date, a format and **any two of its teams, from one division or two**, for a promotion or relegation match. Each is shown apart from the season's matches, in Fixtures until it has a result and then in Results, **in both teams' divisions**. **If the teams are in one division and level on points, the winner goes just above the loser in its table**, ahead of games difference and head to head. Nothing else changes: not points, games or matches played, and its 180s, checkouts and best legs are shown with it but **aren't in the season's stats**. | Added 2026-12-29; the table and stats agreed with the user. Best of an odd number, so that somebody wins: the season's own, or one more if that's even. At most 20 in a season. With several, each is applied in date order, so the last has the final word. Its teams and format are fixed while it has a result. Reopening the season keeps them, shown but unchangeable until it finishes again. Teams still move division by hand, when making the next season (D9). |

### Stats

| # | Decision | Notes |
|---|---|---|
| D27 | **Entered with a result, all optional.** 180s: player, team, how many. High checkouts: player, team, score. Best legs: player, team, darts. Up to 40 entries per match. | The team is one of the two playing. |
| D28 | **Checks.** 180s: 1–50 per entry. A checkout must be possible: 2–170, except 159, 162, 163, 165, 166, 168 and 169. A leg: 6–99 darts. | What counts as "notable" is left to whoever enters it. The form hints at 100+ checkouts and legs of 18 darts or fewer. |
| D29 | **Player names are free text**, 1–24 characters. In a public league the form suggests a first name and initial. While typing, names already used for that team this season are suggested. The same name in the same team, ignoring case, is the same player. | Suggestions stop "Dave S" and "Dave Smith" splitting one player's 180s. They come from the division already loaded, so there's no extra request. |
| D30 | **The Stats tab has three lists per division, per season:** **Most 180s** (each player's total), **Highest finishes** and **Best legs** (each player's best only, so nobody appears twice). Ties share a position. Each shows the top 10, with Show all. | |

### Home page, sharing and access

| # | Decision | Notes |
|---|---|---|
| D31 | **The permanent link is `/leagues/<address>`**, such as `/leagues/ewdl`. The wizard suggests an address from the name, and the creator can change it. 3–30 characters: `a`–`z`, `0`–`9` and single hyphens inside. **Unique, first come first served**, and capitals don't matter: `/leagues/EWDL` works. The wizard checks it's free before leaving step 1, showing a green tick (a lighter green in dark mode, as the light theme's is too dark on navy), and creating the league checks again. | It opens on the **Table** tab, for the live season, or else the most recently started completed one, and Division 1. It stays the same from season to season. Being under `/leagues/`, it can only clash with the tab's own screens, so `new`, `season` and `join` can't be chosen. |
| D32 | **Layout:** the league's name, description and Share; a season picker; division buttons (hidden if there's only one); then tabs **Table, Fixtures, Results, Stats**. | The season, division and tab are kept in the URL, so a refresh or a link keeps them. Changing the division keeps the tab. |
| D45 | **Fixtures and Results are separate tabs.** Fixtures lists matches without a score, soonest first. **Entering a score moves a match to Results**, which lists the latest first. Clearing the score moves it back. | Nothing is moved in the database: a fixture with a result is shown in Results. An overdue match stays at the top of Fixtures until it's scored. Administrators enter a score from Fixtures, and correct one from Results. Once everything is played, Fixtures says so. |
| D46 | **Manage**, beside the season picker, is shown to administrators only. It opens a menu: create a season, edit the draft's fixtures, change dates and free weeks, rename or remove teams (D50), name the divisions (D52), finish or reopen the season, league details (name, address, description, who can view) and **Administrators**. Deleting the league is there for the creator only. | Keeps the page simple for everyone who's only viewing. Scores are entered from Fixtures, not here (D45). |
| D33 | **Share** sends the permanent link, with its current address, using the device's share sheet or else copying it, as tournaments do. | |
| D34 | **"Anyone with the link can view" is a switch, on by default.** An administrator can change it at any time. **On:** no sign-in is needed. **Off:** any signed-in player can still view the league, and a signed-out visitor is asked to log in, then returned to it. | The wizard says plainly: "Anyone can see this league, including players' names. Turn this off to show it only to signed-in Dartsy players." Every league that has gone live is in the signed-in lists either way. |
| D35 | **Only administrators can change anything**, checked in league-service on every request (403 for others). A draft season, or a league with nothing live yet, is a 404 to anyone else. No account's `subject` is ever returned. | |
| D36 | **Edits are guarded by `version`**, or a result's `changeId`. A stale one is a 409, and the screen reloads. | As tournaments. |
| D37 | **An administrator can delete a draft season. Only the creator can delete the league**, which asks for its name. Deleting removes results in batches and the league item last, so if it's interrupted, deleting again carries on. | A large league may take more than one request; the UI repeats it. |
| D38 | **The public view is the home page, read-only:** table, fixtures, results, stats, past seasons and divisions. It has no bottom bar and no edit controls. Its responses have their own schema, **without the creator's name or anything about accounts**. A draft season, a private league and an address nobody has all give the same 404, shown as "This league isn't available. If you have an account, log in to check." | The same 404 means nobody signed out can tell that a private league exists. Pages ask search engines not to index them (`robots: { index: false }`), as board mode does. |
| D39 | **An invitation to join**, below the table, for signed-out visitors: **"Practise for your next match: free games and stats on Dartsy"**, with **Sign in to play**, which leads to Practice. A smaller **Log in** at the top returns to the league. | A banner, never a pop-up: the table is what they came for. |
| D40 | **An address can be changed later, and the old ones keep working**, up to 5 per league. They're freed only when the league is deleted. | A link already sent to a team, or printed, never breaks. |
| D41 | **An invited administrator can do everything the creator can, except** invite or remove administrators, and delete the league. | One level of trust keeps this simple. Keeping invitations with the creator means one person always knows who has access. |
| D42 | **Invite an administrator** (creator only, on the league's **Administrators** screen) makes a link, `/leagues/join#<code>`, and opens the share sheet. **It works once, for one person**, and stops working after 7 days if unused **(added)**. The creator can see and cancel unused invitations. | Up to 5 unused at a time, and 10 administrators in all, counting unused invitations, so accepting one is never refused for being too many. The code is shown only when made, so a lost link is cancelled and replaced. |
| D43 | **Accepting.** The link opens a page naming the league. A signed-out visitor is asked to log in or sign up, then returned to it. **Only pressing "Become an administrator" uses the invitation**; opening the link doesn't. | So a chat app's link preview, or a look before signing up, can't use it up. A used, cancelled, expired or invented code all show "This invitation can't be used. Ask for a new one." Someone who already runs the league goes straight to it, and the invitation stays unused. |
| D44 | **The creator can remove an administrator, and an administrator can leave.** It takes effect on their next request. | Results they entered stay. |

### How an invitation stays safe

- **It can't be guessed:** the code is 256 random bits.
- **It can't be read from our side:** only its hash is stored, as with board pairing. It's after the `#`, which browsers never send in a page request, and goes to the API in a request body, so it isn't in access logs. It's never logged.
- **It can't be used twice:** unused invitations are listed on the league itself, and accepting takes one off that list and adds the administrator in a single write, which succeeds only if the league hasn't changed since it was read. If two people press at the same moment, exactly one succeeds. If the same person's request is resent, they get the same success.
- **Whoever holds the link can use it.** If it's forwarded, the wrong person could accept first. The creator sees each administrator's name and can remove them.

### Is viewing without signing in safe?

Yes, for these two routes. API Gateway checks sign-in route by route, so every other route still needs it.

| Risk | What limits it |
|---|---|
| **Players' names are visible to anyone.** They're typed by an administrator, not by the players, and some may be under 18. This is the main risk. | The switch and its wording (D34), the first name and initial hint (D29), and no indexing by search engines. An administrator can correct a name, or make the league private, at once. |
| **Addresses can be guessed**, unlike a long random ID. | Accepted: a public league is meant to be found. Someone could stumble on one, so **the switch protects a league, not its address**. |
| **Someone floods the public routes.** | Each has its own throttle, which caps the cost, and the monthly budget alert warns. A flood could make public pages unavailable for a while, but not the signed-in routes. |
| **Someone changes data.** | Neither public route writes anything. |
| **Someone takes an address that belongs to a known league.** | First come, first served. A dispute would be settled by hand. |

## Routes (league-service)

All need a signed-in caller, except the two under `/public`. Those marked * are for administrators, and ** for the creator only.

| Route | Does |
|---|---|
| `POST /leagues` | Creates a league, using up a code (`specs/creation-codes.md`) |
| `POST /league-codes/check` | Whether a code can be used, without using it |
| `GET /leagues?list=active\|finished\|mine` | A list (D2) |
| `GET /league-addresses/{address}` | Whether an address is free, for the wizards. A 409 on creating or editing could be this or an out-of-date copy, so the UI asks here which |
| `GET /leagues/{leagueId}` | By ID or address (an address is too short to be mistaken for an ID): the league, its seasons, the caller's `role`, and which season to show. For administrators, also who else is one; for the creator, unused invitations |
| `PUT /leagues/{leagueId}` * | Name, description, address and who can view |
| `DELETE /leagues/{leagueId}` ** | Deletes it (D37): a 204 once it's gone, or a 202 if there's more to do, and the UI asks again |
| `POST /leagues/{leagueId}/seasons` * | Creates a draft season: with a code, unless the league has a season left |
| `PUT /leagues/{leagueId}/seasons/{seasonId}` * | Name; division names (D52), left alone if there are none in the body; and the start date, while a draft |
| `DELETE /leagues/{leagueId}/seasons/{seasonId}` * | Deletes a draft |
| `PUT /leagues/{leagueId}/seasons/{seasonId}/status` * | Go live, back to draft, finish, reopen |
| `GET /leagues/{leagueId}/seasons/{seasonId}/divisions/{division}` | **The table, fixtures, results and stats** of one division |
| `PUT …/divisions/{division}/fixtures` * | Saves the fixtures and free weeks; only fixtures' dates may differ once live |
| `PUT …/divisions/{division}/fixtures/{fixtureId}/result` * | Enters, edits or clears (`null`) a result, given the `changeId` the caller saw; returns the updated division |
| `PUT …/divisions/{division}/teams/{teamId}` * | Renames a team, until the season finishes. The next season starts from the new name too |
| `PUT …/divisions/{division}/teams/{teamId}/removal` * | Removes a team from a live season, with its results void or kept, or puts it back (D50) |
| `PUT …/divisions/{division}/play-offs/{playOffId}` * | Makes or changes a play-off, with its result once there is one (D48), given the `changeId` the caller saw. Its teams can be any two of the season's; returns the division in the path |
| `DELETE …/divisions/{division}/play-offs/{playOffId}` * | Deletes one, and returns the same |
| `POST /leagues/{leagueId}/invitations` ** | Makes an invitation, returning its code this once |
| `DELETE /leagues/{leagueId}/invitations/{invitationId}` ** | Cancels one |
| `DELETE /leagues/{leagueId}/administrators/{adminId}` ** | Removes an administrator, or lets one leave (their own `adminId`) |
| `POST /league-invitations/check` | The league's name and address, for a usable code in the body, and whether the caller runs it already |
| `POST /league-invitations/accept` | Makes the caller an administrator (D43) |
| `GET /public/leagues/{leagueId}` | **No sign-in.** The public view of the league, by ID or address (D38) |
| `GET /public/leagues/{leagueId}/seasons/{seasonId}/divisions/{division}` | **No sign-in.** The public view of a division |

Fixtures are saved a division at a time, to stay within the write cap. The two `GET` routes behind the home page, and the two public ones, each get the higher throttle the bracket has (5/s, burst 20), as a shared link can bring many people at once. The rest keep the default of 2/s, burst 10.

## Changes

| Area | Change |
|---|---|
| `league-service/` (new) | Scaffolded from tournament-service. Pure modules: `fixture-rules.ts`, `removal-rules.ts`, `result-rules.ts`, `standings.ts`, `stats.ts`, and `ranking.ts` for shared positions. Then `league.ts` (schemas and views), `league-service.ts` (the rules), `league-repository.ts`, `routes.ts`, `handler.ts`, `config.ts`, and `events/` samples. |
| `shared/` | The helpers moved from tournament-service (above), which then imports them: `names.ts` and `creator-names.ts` with the league routes, and `secrets.ts` (`hashSecret`) with invitations. |
| `infra/lib/` | `names.ts`; the table and its indexes in `data-stack.ts`; a new `league-service-stack.ts`; the four throttles in `match-engine-stack.ts`; `bin/dartsy.ts`. |
| `infra/lib/monitoring-stack.ts` | Adds the function and table. **No new alarm is needed**: `dartsy-api-5xx` covers the whole API. The dashboards are close to the free 50 metrics, so something may have to be combined; `monitoring-stack.test.ts` checks this. |
| CI and automation | `ci.yml`: league-service's check, integration, mutation and coverage jobs, added to `CI result`; its deploy job, before match-engine's; path filters for `ui`, `infra` and `match-engine`. Also `dependabot.yml`, `dependabot-fix.yml` and `claude-rca.yml`. |
| Local | `docker-compose.yaml`, `docker-compose.e2e.yaml`, `dynamodb/init.sh`, `.env.example`, and a third function in `match-engine/local/gateway.ts`. |
| UI: navigation | `lib/tabs.ts`, `bottom-nav.tsx`. `lib/return-to.ts` accepts only tournament links today: its strict pattern is extended to `/leagues/<address>`, `/leagues/join#<code>` and `/practice`. |
| UI: routes | `/leagues`, `/leagues/new`, `/leagues/[address]`, `/leagues/season/new`, `/leagues/season/fixtures`, `/leagues/join`. All but `/leagues` and `/leagues/[address]` are full-screen tasks. `[address]` is the app's first dynamic route, so `test/fake-router.ts` and `test/app.tsx` need `useParams` and pattern matching. **Check one on an Amplify preview early.** |
| UI: components | League list, league wizard, season wizard, fixture editor, home page with its Manage menu, its public version and banner, standings table, fixtures list, result dialog, stats, the Administrators screen, and the page for accepting an invitation. |
| UI: other | `lib/league.ts`, `lib/league-requests.ts`, `hooks/use-league.ts`, `test/fake-leagues.ts`. |
| Docs | `README.md`, the architecture diagram. |

**IAM:** on `dartsy-leagues`, `GetItem`, `PutItem`, `UpdateItem`, `DeleteItem`, `BatchGetItem`, `BatchWriteItem` and `Query`, plus `Query` on its two indexes; on `dartsy-users`, the same name-only `GetItem` tournament-service has; and its own logs.

## Tests

- **Fixtures:** each error and warning; moving a match day alone and with every later one, across a year end and a clock change; each team's count.
- **Standings:**
  - points for wins and draws; every team listed before any match
  - each tie-break in turn; two and three teams level; a three-way tie that splits, then repeats; a tie nothing separates
  - editing or clearing a result gives the same table as never having entered it
- **Scores:** every possible score for best of 1, 2, 11 and 12, against D22.
- **Stats:** totals by player and team, the same name in two teams, ties, impossible checkouts.
- **Service and handler:** for every changing route, whether a creator, an administrator, another player and a removed administrator are allowed; drafts hidden from others; 409s; only dates changing once live; one live season at a time; no account's `subject` ever returned.
- **Addresses:** suggestions from names with accents, symbols or too few letters; capitals; two leagues claiming one address at once; a resent create; old addresses still working after a change, and freed on deletion.
- **Invitations:** used once, including two people at the same moment (against DynamoDB Local); resent; expired but not yet removed by TTL; cancelled; already an administrator; the limits; the code never stored or logged.
- **Public access:** only the two public routes lack an authorizer (an infra test); a private league, a draft and an unknown address give identical 404s; the response holds exactly the listed fields, so a new stored field can't leak; turning the switch off takes effect on the next request.
- **Repository contracts** on the fake and DynamoDB Local, and **UI contract tests** against league-service's schemas.
- **Mutation testing at 100%** on the pure modules and the league rules, as for the other services' core logic.
- **Playwright:** create a two-division league and a season, add fixtures on two dates, move one, go live, enter a result with a 180, and see the table, with and without detail, and stats; view it as another player, with no edit controls; open the link signed out, and see the league with no bar or edit controls; follow the banner through sign-in to Practice; open a private league signed out, log in and land on it; view a finished season; invite an administrator, accept while signed out by logging in, enter a result as them, and see the link refused for a third player; the five-tab bar at 320 px; accessibility checks on every new screen.

## Rollout

Each PR can be merged on its own, and nothing shows in the app until the last.

1. **Infra and scaffold.** The table, the empty service, its stack, CI and local setup. **Deploy `DartsyData` by hand before merging:** CI never does.
2. **Leagues, seasons and fixtures.** The league, address, list, season and fixture routes, and going live.
3. **Results.** Results, standings and stats, and the public routes.
4. **Administrators.** Invitations, accepting and removing.
5. **UI: create and schedule.** Both wizards and the fixture editor, reachable by URL only.
   The fixture editor also has **Go live**.
6. **UI: follow.** The list, home page, public view, result entry, sharing, administrators, and the tab itself. Settled while building it:
   - **Going live opens the league's page**, ready to share. Share is hidden until a season has gone live, as nobody else could open the link.
   - **A new invitation's link is shown with a Share button**, rather than opening the share sheet by itself (D42): a browser only allows that straight after a tap, and the link is never shown again.
   - **Moving between tabs, divisions and seasons isn't a step in the history**: the URL has them, so a refresh or a shared link keeps them, and Back leaves the league.
   - **Finishing is suggested** once every match in every division has a result (D14). It's never automatic.
   - **Rename a team** is for the division showing.

Deploy order in CI: `DartsyLeagueService`, then `DartsyMatchEngine` (whose throttles need the routes to exist), then the UI.

## Out of scope

- **Generating fixtures automatically**: see [Later](#later-generating-fixtures).
- Playing league matches in Dartsy's scorer, or filling in results from it.
- Player accounts, registered squads and individual averages.
- Automatic promotion and relegation: an administrator moves teams when making the next season (D9).
- Each team's own venue and start times for fixtures (only a neutral venue is entered, D51), reminders, and calendar export.
- Bonus points, points deductions and points per game.
- Play-offs over two legs, or that make themselves from the table: an administrator adds each one (D48).
- A team withdrawing mid-season. For now an administrator enters whatever scores the league awards.
- All-time stats across seasons.
- Custom division names.
- Administrators limited to one division or team, such as captains entering only their own results.
- Handing a league over to a new creator.
- Addresses without `/leagues/` in front, such as `www.dartsy.co.uk/ewdl`, which could clash with the app's other pages, now or later.
- Link previews showing the league's own name: they show Dartsy's, as every page does.

## Later: generating fixtures

Left out of the first version by the user on 2026-12-26. Nothing built now has to change to add it: it would fill in the same draft, which the same editor then changes. It needs one new route (`POST …/divisions/{division}/fixtures/generate`), one pure module, and a schedule step in the season wizard.

- **The schedule:** one or more weekdays, every week or every 2 weeks, and how many times each pair plays (1–4).
- **The fixtures:** a round robin by the circle method. In each round every team plays once, or has one bye if the number of teams is odd. `n` teams playing `t` times need `t × (n − 1)` rounds if `n` is even, and `t × n` if it's odd. Teams are shuffled first.
- **Home and away:** within one cycle, each team's home and away fixtures differ by at most 1. Every second cycle swaps them.
- **Dates:** one round per match day, from the first chosen weekday on or after the start date, the same for every division. For example, 8 teams playing twice every Monday from 4 January 2027 is 14 rounds, ending on 5 April.
- **Generating again** replaces a division's draft, after confirmation.

## Open questions

None. The user agreed on 2026-12-26: public viewing, on by default (D34); administrators by one-time invitation (D41–D44); a shared position when head to head can't separate teams (D26); seasons ending by hand (D14); and no fixture generation in the first version.

## Complexity: 86 / 100

For comparison, tournaments were 79 and tournament board scoring 93. This was 85 before public viewing (+3), chosen addresses (+1) and invited administrators (+3), and falls by 6 without fixture generation.

**What drives it up**

- **Size.** 24 routes, seven screens, a new service and stack, and a change to nearly every layer.
- **Three levels of data** (league, season, division), each with its own rules about who can see and change what, and when.
- **The fixture editor**, the hardest screen: up to 420 fixtures entered by hand, match-day moves, warnings, and usable on a phone.
- **The app's first pages for people without an account**, where a mistake would show data that shouldn't be public.
- **Access granted by a link.** Single use has to hold when two people accept at once, and there are now three levels of access to check on every route.
- **Head to head among three or more teams**, which can be wrong and still look right.

**What keeps it down**

- **No live updates, queues, devices or new kinds of AWS service.** That's why it's below board scoring.
- **Nothing derived is stored**, so corrections need no special handling.
- **The patterns exist:** the service split, wizard, list and search, sharing, and versioned edits all follow tournaments.
- **It stands alone.** The main risk to existing features is moving the shared helpers, which tournament-service's tests cover.

**Where to cut, if needed:** entering stats (about −8), or match-day moves (about −2).
