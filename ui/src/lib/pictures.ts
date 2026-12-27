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
  practice: { name: "practice", height: 1232, alt: "The four practice games: Round the Board, Bob's 27, 121 Finish and Cricket" },
  tournament: { name: "tournament", height: 1232, alt: "A knockout's draw, with one match being played" },
  tournamentScoring: { name: "tournament-scoring", height: 1280, alt: "Choosing how a new tournament is scored, its starting score and its number of boards" },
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
