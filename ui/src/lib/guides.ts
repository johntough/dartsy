export const GUIDES_PATH = "/guides";

/** Who a guide is for: how they're grouped in the list. */
export const AUDIENCES = { players: "For players", organisers: "For organisers" } as const;

/**
 * The how-to guides, each a page anyone can read: listed on /guides, the welcome page and in the sitemap. `searchTitle` is
 * its title in a browser's tab and in search results, where it has to say it's about darts.
 */
export const GUIDES = {
  match: {
    path: `${GUIDES_PATH}/score-a-match`,
    title: "Score a match",
    searchTitle: "How to score a darts match",
    description: "Play someone beside you or the bot, enter your scores, correct a mistake and see your stats.",
    audience: "players",
  },
  practice: {
    path: `${GUIDES_PATH}/practice-games`,
    title: "Practice game rules",
    searchTitle: "Darts practice games: Bob's 27, 121 and Cricket rules",
    description: "How to play Round the Board, Bob's 27, 121 Finish and Cricket, and what each is good for.",
    audience: "players",
  },
  phone: {
    path: `${GUIDES_PATH}/add-to-your-phone`,
    title: "Add Dartsy to your phone",
    searchTitle: "Add Dartsy to your phone",
    description: "Put Dartsy on your home screen, so it opens like an app. There's nothing to download from an app store.",
    audience: "players",
  },
  tournament: {
    path: `${GUIDES_PATH}/run-a-tournament`,
    title: "Run a tournament",
    searchTitle: "How to run a darts tournament",
    description: "Set up a darts knockout, make the draw, score it on a tablet or mobile device, and share so people can watch along live.",
    audience: "organisers",
  },
  league: {
    path: `${GUIDES_PATH}/run-a-league`,
    title: "Run a league",
    searchTitle: "How to run a darts league",
    description: "Set up a darts league, add its fixtures, enter results and share the table.",
    audience: "organisers",
  },
} as const;

export type GuideName = keyof typeof GUIDES;

/** Where each practice game's rules are on their guide. */
export const PRACTICE_RULES = {
  "Round the Board": "round-the-board",
  "Bob's 27": "bobs-27",
  "121 Finish": "121-finish",
  Cricket: "cricket",
} as const;

export type PracticeGameName = keyof typeof PRACTICE_RULES;
