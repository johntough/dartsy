# Spec: Registering for a tournament

**Status:** Agreed with the user 2027-01-01. All four steps are built. No open questions; the answers are at the end. Builds on `specs/tournaments.md` (T-D*n*), `specs/tournament-board-scoring.md` (BS-D*n*) and `specs/group-tournaments.md` (G-D*n*).

## Goal

Signed-in players put their own names down for an upcoming tournament. On the night, the director confirms who has turned up, adds anyone else by hand, and makes the draw from those confirmed. When a tournament is full, more players can join a reserve list, and move up as places come free.

## Requirements

| # | Requirement |
|---|---|
| R1 | A signed-in player can register for an upcoming tournament, and take themselves off again. |
| R2 | Every signed-in player can see the registered list. |
| R3 | The director and administrators can remove someone from the registered list before the draw. |
| R4 | They confirm registered players one by one, or select several or all with checkboxes and confirm them together. |
| R5 | Confirming moves a name from the registered list to the confirmed list. Players can be added to the confirmed list by hand, as today. The draw is made from the confirmed list. |
| R6 | When the maximum is reached, players can join the reserve list instead. First come, first served. |
| R7 | Only the director and administrators can see the reserve list. Someone on it sees their own position: "On the reserve list, 2 of 5". |
| R8 | When a registered player leaves or is removed, the first reserve takes the place. |
| R9 | Players are emailed when they register or join the reserve list, when they get a place from it, and when the director takes them off. |

"Director" below means the creator or any administrator (G-D51).

## How it changes what's there today

- **A tournament can be created with no players.** Today it needs 4, or 8 with groups, before it can be made, which would leave nothing to register for. The minimum moves to the draw.
- **A plain knockout gains a maximum**, 32 by default, from 4 to 512. Only tournaments with groups have one today.
- **Players are no longer changed in Edit.** Edit replaces the whole list and is refused if anything has changed since it was opened, so it would fail each time someone registered. Players get their own screen, where each change is saved by itself.
- **The number of groups may not be known until the night**, as it follows from how many are confirmed (D15).

## Decisions

### Registering

| # | Decision | Why |
|---|---|---|
| D1 | **Register** is on the tournament's page until the draw is made. It opens a quick confirmation, "Register as Ann Brown?", with **Register** and **Edit Name**. The name is from their profile. | One more tap for most people. The name goes into the draw, the scoreboard and, for a public tournament, in front of anyone, and profile names often come from Google, in full. |
| D2 | Names follow today's rules: up to 24 characters, and nobody else in the tournament can have the same one. If their profile's name is too long, or taken, the confirmation opens with the name ready to edit, and says why. Editing it changes only this tournament, not their profile. | The draw and the results tell players apart by name. |
| D3 | One registration per account. Registering again changes nothing. | A double tap, or a resend. |
| D4 | **Withdraw** takes a player off the registered or reserve list, after a confirmation. If there's a reserve list, it says they'd go to the end of it if they came back. | |
| D5 | Once confirmed, a player can't withdraw in the app, and is told to speak to whoever runs the tournament. Only the director can take them off. | They're at the venue, and the director may be about to make the draw. |
| D6 | The page shows **Confirmed (n)** and **Registered (n)**, each from A to Z, and "18 of 24 places taken". A player sees their own status at the top: Registered, Confirmed, or "On the reserve list, 2 of 5". | R2, R7. |
| D7 | Only signed-in players see any of this. A visitor is asked to log in, as for any tournament before its draw, and comes back to it. | G-D30 is unchanged. |
| D8 | The tournaments list marks the player's own: Registered, Confirmed or Reserve. Before the draw, its number of players is the places taken. | A player can see at a glance which they're in, and that a place has come up. |

### Places and the reserve list

| # | Decision | Why |
|---|---|---|
| D9 | **Registered and confirmed players each take a place.** While there's one free, Register adds to the registered list. Otherwise it's **Join the Reserve List**. | R6. |
| D10 | Whenever a place comes free, the first reserve moves to the registered list in the same save. That's after a withdrawal, a removal from either list, a higher maximum, or a deleted account. | R8. In one save, two people can't get the same place, and nobody is skipped. |
| D11 | **A place a reserve could take is never given to someone who registers later.** | First come, first served. |
| D12 | **The maximum limits the confirmed list for the director, and not the places.** They can add a walk-in, or confirm a reserve out of order, while fewer than the maximum are confirmed, even if every place is taken. Nobody moves up while more places are taken than there are. | On the night, five registered players may not have come, and someone at the bar wants to play. Without this, the director must first remove people, and each removal gives the place to a reserve who may not be there either (Q1). |
| D13 | The maximum can be raised at any time before the draw. It can't go below the places taken. | Nobody loses a place they were told they had. |
| D14 | The reserve list holds 100. After that, it says it's full. | It's kept with the tournament, which has a size limit. |

### For the director

| # | Decision | Why |
|---|---|---|
| D15 | Until there are enough confirmed for groups, the plan is worked out from the maximum: 24 gives 4 groups, and so 4 boards to pair. After that it follows the number confirmed: the director's choice if it fits them, or the default. The choice is kept throughout, so confirming players one by one doesn't lose it, and boards already paired stay open. The draw's confirmation gives the final split. | Boards need pairing before the draw. For 17 to 24 players the default is 4 groups either way. |
| D16 | **Players** is a new screen, from Manage Tournament, with three parts: Registered, Confirmed and Reserves. | The lists are too long for the panel. |
| D17 | Each registered player has a checkbox, with **Select all** above. The button counts them: "Confirm 12 Registrations". It's off until someone is selected. Selecting more than the maximum allows says by how many. | R4. One selected is the one-by-one case, so there's one way to do both. |
| D18 | Confirming several saves all of them or none. Anyone who has withdrawn in the meantime is left out, and it says who. | |
| D19 | A confirmed player can be **moved back to registered**, if they registered, or removed. | A slip when ticking a long list. |
| D20 | Removing someone asks first, names them, and says they'll be emailed, if they have an account. They can register again, at the end of the list. | Blocking someone is a bigger feature, and not asked for. |
| D21 | Adding by hand goes straight to the confirmed list, one at a time or as a pasted list, as today. | R5. |
| D22 | **The draw uses the confirmed list only.** Its confirmation says what will be left behind: "19 players will be drawn. 3 registered players haven't been confirmed, and won't be in it." | The last chance to notice. |
| D23 | Registration closes when the draw is made. Everyone's registration is deleted then, and the names in the draw stay. Someone who wasn't confirmed sees the draw without them. | There's no more use for them. |
| D24 | **Players can register** is a switch, on by default for new tournaments once players have a Register button (step 3), changed at any time before the draw. Off, those already registered stay. | An invitation event, or to stop new names on the night (Q3). |

### Emails

| # | Decision | Why |
|---|---|---|
| D25 | **Amazon SES sends them**, from the app's own domain, in eu-west-2. ImprovMX carries on forwarding the emails people send to us. | It has no monthly fee and is in the same AWS account. ImprovMX charges monthly to send. |
| D26 | Four emails: registered; on the reserve list, with their position; you have a place; you've been taken off. Each names the tournament, venue and start, and links to its page. They're in the app's blue with its logo, and have a plain text version for email apps that prefer it. Names are escaped, and nothing tracks who opens or clicks. None for withdrawing or being confirmed, as the player did the first and is at the venue for the second. Names added by hand have no account, so get none. | R9. |
| D27 | **The tournament service puts a message on a queue once the change is saved, and a small function of its own sends the email.** If the message can't be queued, that's logged, and the change stands. | A registration is never lost or slowed down by email. Their status is always right in the app (D6, D8), even if an email goes astray. |
| D28 | Only that function can read a player's email address, when it sends. The address is never in the queue, the tournament or a log. | The tournament service can read only names today, and needs no more. |
| D29 | **Tournament emails** is a switch on the player's profile, on by default, and every email links to it. It's saved as soon as it's changed, apart from the rest of the profile. | Nobody should have to ask us to stop them. |
| D30 | A failed email is tried three times, then goes to a dead-letter queue with an alarm. Two more alarms go off at the rates AWS asks senders to stay below: 2% of emails bouncing, and 1 in 1,000 marked as spam. SES reports each one to `info@dartsy.co.uk`. SES's own suppression list stops any more to an address that bounces or complains. | AWS pauses accounts that keep sending to bad addresses. |
| D31 | The privacy policy says that we send these, and that AWS sends them for us. | It says only that we receive email today. |

**To do once, by hand:** the domain's DNS records for SES, and asking AWS to let the account email anyone. Until AWS agrees, it can only email addresses that have been verified, up to 200 a day. It's worth asking before step 4 is built.

### Data and the server

| # | Decision | Why |
|---|---|---|
| D32 | Registrations and reserves are kept in the tournament's own item, with each player's account. Each has an ID, which is what the API uses. An account's subject is never returned. | Moving a reserve up must be all or nothing. At 512 players and 100 reserves, the item is well within the limit. |
| D33 | Registering, withdrawing, confirming and removing don't name a version. If one meets another change, it's made again on the latest copy, as for administrators (G-D51 to G-D58), up to 10 times. | Many people may register at once, and none of them is changing what another did. |
| D34 | Edit and the draw keep their check for a stale copy, but someone registering or withdrawing since doesn't count. A change by another administrator still does. | Someone registering mustn't make the director type it again, or stop the draw on a busy night. |
| D35 | A note of each registration goes in `dartsy-tournament-scoring` under the player, as for administrators. It only says which tournament. One for a tournament that's been drawn or deleted is ignored, and cleared when it's next read. | It finds a player's own for the list (D8), and everything to take off when they delete their account. Clearing hundreds at the draw would slow it down. |
| D36 | `POST /tournaments/{id}/registration` is allowed 5 requests a second, with bursts of 20, as a tournament's page is (BS-D14). | The default is 2 a second, and many may register as soon as a tournament is announced. |
| D37 | Deleting an account takes the player off the registered and reserve lists, and anyone moves up. A confirmed player's name stays, with no link to the account. | Names in a draw stay today. |
| D38 | **Steps 1 to 3 need nothing deployed by hand.** New routes and no new table or index, so CI deploys it all. Step 4 has the two jobs under Emails. Tournaments made before this have registration off, until the director turns it on. A knockout among them has a maximum of 32, or as many players as it has if that's more, and it can be changed. | |

## API

All need sign-in. Each returns the tournament as the caller sees it.

| Route | Who | Change |
|---|---|---|
| `POST /tournaments/{id}/registration` `{ name }` | Anyone | **New.** Registers, or joins the reserves |
| `DELETE /tournaments/{id}/registration` | That player | **New.** Withdraws |
| `POST /tournaments/{id}/registrations/confirm` `{ registrationIds }` | Director | **New.** Registered players, or reserves (D12) |
| `DELETE /tournaments/{id}/registrations/{registrationId}` | Director | **New.** Someone who registered, from any list |
| `POST /tournaments/{id}/registrations/{registrationId}/unconfirm` | Director | **New** (D19) |
| `POST /tournaments/{id}/players` `{ names }` | Director | **New.** By hand (D21) |
| `POST /tournaments/{id}/players/remove` `{ name }` | Director | **New.** Someone added by hand, who has only a name |
| `PUT /tournaments/{id}/registration-settings` `{ isOpen, maxPlayers }` | Director | **New** (D13, D24) |
| `GET /tournament-registrations` | Anyone | **New.** The caller's own, for the Tournaments tab only (D8) |
| `GET /tournaments/{id}` | Anyone | Gains the registered names, places taken, and the caller's own status. Reserves are only for the director |
| `POST /tournaments`, `PUT /tournaments/{id}` | | Players are optional, and can't be replaced here once anyone has registered. Gains the maximum for a knockout |
| `PUT /user/me/tournamentEmails` `{ isOn }` | That player | **New**, on match-engine (D29). `GET /user/me` gains `tournamentEmails` |

## Cost

Registering, withdrawing or confirming is one API call, and one write of the tournament: about 6 write units for 32 players. The Tournaments tab also makes one call for the player's own registrations, which reads each tournament they're down for. Nothing asks on a timer, beyond the tournament page's refresh today.

**Emails**, at SES's $0.10 to $0.16 for 1,000:

| Tournaments a month | Emails each | Emails a month | Cost a month |
|---|---|---|---|
| 10, of 24 players and 4 reserves | 32 | 320 | 3 to 5 cents |
| 100, of 32 players and 5 reserves | 42 | 4,200 | 42 to 67 cents |
| 1,000, of 32 players and 5 reserves | 42 | 42,000 | $4.20 to $6.70 |

The three alarms (D30) cost nothing. CloudWatch gives 10 free, so two were removed to make room: those on errors in the two match-completion functions. A message that fails is tried again, and if that fails too, its queue's own alarms go off.

## Testing

- Places and promotion are a pure module in tournament-service, mutation-tested to 100%, with a simulation of random registering, leaving, confirming and changes of maximum. It checks after every step that nobody is on two lists, no reserve waits while a place is free, and reserves only ever move up in order.
- A DynamoDB Local test of many people registering at once for the last place.
- Browser tests: registering, a full tournament, moving up, being removed, confirming all, and the draw. Accessibility and 320 px checks on the new screens.
- Full stack: two players and a director, from registering to the draw, with the emails each player gets, and none once they've turned them off. A stand-in for SES keeps them for the test to read.

## Rollout

Each step is a PR, and can be merged by itself.

1. **Server.** Places, reserves, routes, and creating without players. Nothing changes on screen.
2. **UI: the director.** The Players screen, adding by hand, the maximum and the switch, and creating without players. The switch stays hidden until step 3.
3. **UI: players.** Register, withdraw, the lists, their own status, and the tournaments list. The guide is updated.
4. **Emails.** The queue and function, SES, the switch on the profile, and the privacy policy.

## Out of scope

Notifications in the app or on a phone, emails about anything else, entry fees, blocking a player, pairs or teams, and linking a tournament's matches to a player's own stats.

## Answers

| # | Question | Answer |
|---|---|---|
| Q1 | When every place is taken but some haven't turned up, can the director add a walk-in, or confirm a reserve who's there ahead of one who isn't? | Yes, up to the maximum confirmed (D12). |
| Q2 | Do players check their name when they register? | A quick confirmation, with the option to edit the name (D1, D2). |
| Q3 | Can the director turn registration off? | Yes. It's on by default (D24). |
| Q4 | How does a player know they have a place, or have been removed? | By email (D25 to D31), as step 4. Messages in the app were considered and left out. |
| Q5 | Can a confirmed player withdraw by themselves? | No, only the director can remove them (D5). |
| Q6 | What's the maximum for a plain knockout? | 32 by default, from 4 to 512. With groups it stays 24, from 8 to 48. |
