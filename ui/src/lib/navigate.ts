/*
 * Moving between the home page and a tournament's own page (spec: tournaments, D15). A full page load: the two are
 * separate routes, and the home page keeps no state worth carrying across. A module of its own so tests can replace it.
 */

/** Goes to a path on this site. */
export function navigate(path: string): void {
  window.location.assign(path);
}

/** The home page's query that opens View Tournaments, for Back from a tournament. */
export const TOURNAMENTS_VIEW = "tournaments";

/** Home, showing View Tournaments. */
export const TOURNAMENTS_HOME = `/?view=${TOURNAMENTS_VIEW}`;
