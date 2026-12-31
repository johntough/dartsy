/*
 * The pictures of the app on the welcome page and in the guides: public/images/app/<name>-<theme>.webp, taken by
 * e2e/pictures.spec.ts (npm run pictures).
 */

/** Every picture's width, in its own pixels: a phone's 390, at twice the detail. */
export const PICTURE_WIDTH = 780;

export interface Picture {
  name: string;
  /** In its own pixels, as it's kept free on the page until the picture has loaded. */
  height: number;
  alt: string;
}

export const PICTURES = {
  match: { name: "match", height: 1232, alt: "Scoring a match: 120 left against 211" },
  matchSetup: { name: "match-setup", height: 1000, alt: "Setting up a match: play the bot, or someone here" },
  matchCorrect: { name: "match-correct", height: 1232, alt: "Correcting a score of 60 in the list of scores" },
  matchStats: { name: "match-stats", height: 1232, alt: "A finished match's stats for both players" },
  roundTheBoard: { name: "round-the-board", height: 1560, alt: "Round the Board: aiming at double 5, with buttons for a hit or a miss" },
  bobs27: { name: "bobs-27", height: 1560, alt: "Bob's 27: aiming at double 5, with buttons for 0 to 3 hits" },
  finish121: { name: "121-finish", height: 1560, alt: "121 Finish: a target of 124, with buttons for how the attempt went" },
  cricket: { name: "cricket", height: 1560, alt: "Cricket against the bot: the scoreboard, and the board to select what you hit" },
  practice: { name: "practice", height: 1232, alt: "The four practice games: Round the Board, Bob's 27, 121 Finish and Cricket" },
  tournament: { name: "tournament", height: 1232, alt: "A knockout's draw, with one match being played" },
  tournamentScoring: { name: "tournament-scoring", height: 1280, alt: "Choosing how a new tournament is scored, its starting score and its number of boards" },
  tournamentGroups: { name: "tournament-groups", height: 1560, alt: "A tournament's groups: a table for each, with who's going through marked" },
  tournamentPlayers: { name: "tournament-players", height: 1200, alt: "Adding a new tournament's players" },
  tournamentBoards: { name: "tournament-boards", height: 1200, alt: "Managing a tournament: how many boards it has, and the match on Board 1" },
  tournamentMatch: { name: "tournament-match", height: 1280, alt: "A match opened from the draw, with buttons to enter its result or put it on hold" },
  boardNext: { name: "board-next", height: 1200, alt: "A board's device showing its next match, with a button to start it" },
  league: { name: "league", height: 1010, alt: "A league's table of four teams" },
  leagueDetails: { name: "league-details", height: 1232, alt: "Naming a new league, with its web address and number of divisions" },
  leagueTeams: { name: "league-teams", height: 1000, alt: "Adding a new league's teams" },
  leagueFixtures: { name: "league-fixtures", height: 1280, alt: "Adding a season's fixtures, listed by date" },
  leagueResult: { name: "league-result", height: 1080, alt: "Entering a league match's result" },
} satisfies Record<string, Picture>;
