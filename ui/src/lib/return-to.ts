/*
 * Getting back to a shared tournament after signing in (spec: tournaments, D17). Cognito always sends the browser back
 * to the app's root, so the tournament page keeps its own path here first, and the home page goes back to it once
 * the user is signed in. Only a tournament page's path is ever followed: anything else in storage (say, a path to
 * another site) is ignored, so this can't be used to send someone elsewhere.
 */

export const RETURN_TO_KEY = "dartsy.returnTo";

const TOURNAMENT_PATH = /^\/tournament\?id=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Remembers a tournament page to come back to after signing in. Any other path is ignored. */
export function saveReturnTo(path: string, storage: Storage = sessionStorage): void {
  if (TOURNAMENT_PATH.test(path)) storage.setItem(RETURN_TO_KEY, path);
}

/** The page to go back to, if there is one, and forgets it so it's only followed once. */
export function takeReturnTo(storage: Storage = sessionStorage): string | null {
  const path = storage.getItem(RETURN_TO_KEY);
  storage.removeItem(RETURN_TO_KEY);
  // Stryker disable next-line ConditionalExpression: test(null) tests "null", which isn't a tournament path either.
  return path !== null && TOURNAMENT_PATH.test(path) ? path : null;
}
