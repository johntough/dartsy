/*
 * Getting back to a shared tournament or league after signing in (spec: tournaments, D17; leagues, D34, D39, D43;
 * group-tournaments, D53), and to the profile from an email (tournament-registration, D29).
 * Cognito always sends the browser back to the app's root, so the page keeps its own path here first, and the home page
 * goes back to it once the user is signed in. Only these paths on this site are ever followed: anything else in storage
 * (say, a path to another site) is ignored, so this can't be used to send someone elsewhere.
 */

export const RETURN_TO_KEY = "dartsy.returnTo";

const PATHS = [
  // A tournament's page, with the tab or group it was showing, or its winner, and a match's stats over it.
  /^\/tournament\?id=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(&tab=(groups|now|knockout)|&group=[1-8]|&view=winner)?(&stats=\d{1,4})?$/i,
  // One of its matches, to watch live.
  /^\/tournament\/watch\?id=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}&match=\d{1,4}$/i,
  // A league's, by address or ID, with the season, division and tab it was showing.
  /^\/leagues\/[a-z0-9-]{3,36}(\?[\w=&-]+)?$/i,
  // An invitation to run one.
  /^\/leagues\/join#[\w-]{43}$/,
  /^\/tournaments\/join#[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[\w-]{43}$/i,
  // "Sign in to play", on a league's page.
  /^\/practice$/,
  // The link in every email to the switch that stops them.
  /^\/profile$/,
];

const isAllowed = (path: string) => PATHS.some((allowed) => allowed.test(path));

/** Remembers a page to come back to after signing in. Any path but these is ignored. */
export function saveReturnTo(path: string, storage: Storage = sessionStorage): void {
  if (isAllowed(path)) storage.setItem(RETURN_TO_KEY, path);
}

/** The page to go back to, if there is one, and forgets it so it's only followed once. */
export function takeReturnTo(storage: Storage = sessionStorage): string | null {
  const path = storage.getItem(RETURN_TO_KEY);
  storage.removeItem(RETURN_TO_KEY);
  // Stryker disable next-line ConditionalExpression: a null path is tested as "null", which isn't allowed either.
  return path !== null && isAllowed(path) ? path : null;
}
