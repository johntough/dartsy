export const GUIDES_PATH = "/guides";

/** The how-to guides, each a page anyone can read: listed on /guides, the welcome page and in the sitemap. */
export const GUIDES = {
  tournament: {
    path: `${GUIDES_PATH}/run-a-tournament`,
    title: "Run a tournament",
    description: "Set up a darts knockout, make the draw, score it on a tablet or mobile device, and share so people can watch along live.",
  },
  league: {
    path: `${GUIDES_PATH}/run-a-league`,
    title: "Run a league",
    description: "Set up a darts league, add its fixtures, enter results and share the table.",
  },
} as const;

export type GuideName = keyof typeof GUIDES;
