import { onlyDatesDiffer, sameFixtures } from "@/lib/fixtures";
import { type Division, type Fixture, FixturesSchema } from "@/lib/league";
import { z } from "@/lib/zod";

/*
 * Changes to a season's fixtures that haven't been saved (spec: leagues, D18), kept in localStorage as they're made: a
 * season can take an hour to enter, and a phone may drop the page at any moment. Each division's are its whole list, with
 * the version it was made from. If the division has been changed since, or the season has gone live and more than dates
 * would change, they can't be saved, so they're dropped.
 */

const EditsSchema = z.object({
  /** The signed-in user's idpSubject: edits are only ever restored for them. */
  ownerSubject: z.string().min(1),
  divisions: z.array(z.object({ division: z.number(), version: z.number(), fixtures: FixturesSchema })),
});

/** Each edited division's fixtures, by its number. */
export type FixtureEdits = Readonly<Record<number, readonly Fixture[]>>;

const keyFor = (seasonId: string) => `dartsy.fixtures.${seasonId}`;

/** A division with a change to its fixtures: none if they're now as they were saved. */
export function withEdit(edits: FixtureEdits, division: Division, fixtures: readonly Fixture[]): FixtureEdits {
  const rest = withoutEdit(edits, division.division);
  return sameFixtures(division.fixtures, fixtures) ? rest : { ...rest, [division.division]: fixtures };
}

export function withoutEdit(edits: FixtureEdits, division: number): FixtureEdits {
  return Object.fromEntries(Object.entries(edits).filter(([number]) => Number(number) !== division));
}

/** Keeps the edits, or forgets them if there are none. Storage can throw (private browsing, a full quota): then only a refresh loses them. */
export function storeEdits(
  seasonId: string,
  ownerSubject: string,
  divisions: readonly Division[],
  edits: FixtureEdits,
  storage: () => Storage = () => localStorage,
): void {
  const edited = divisions.flatMap(({ division, version }) => {
    const fixtures = edits[division];
    return fixtures === undefined ? [] : [{ division, version, fixtures }];
  });
  try {
    if (edited.length === 0) storage().removeItem(keyFor(seasonId));
    else storage().setItem(keyFor(seasonId), JSON.stringify({ ownerSubject, divisions: edited }));
  } catch (error) {
    console.error("Couldn't keep the fixtures", error);
  }
}

/**
 * The edits kept for a season whose divisions have just been loaded. `lost` has the numbers of those that can't be
 * saved any more: but not one whose edits are what's now saved, as when a save worked and only its response was lost.
 */
export function restoreEdits(
  seasonId: string,
  ownerSubject: string,
  divisions: readonly Division[],
  storage: () => Storage = () => localStorage,
): { edits: FixtureEdits; lost: number[] } {
  let edits: FixtureEdits = {};
  const lost: number[] = [];
  for (const { division: number, version, fixtures } of read(seasonId, ownerSubject, storage)) {
    const division = divisions.find((loaded) => loaded.division === number);
    if (division === undefined || sameFixtures(division.fixtures, fixtures)) continue;
    if (division.version === version && isAllowed(division, fixtures)) edits = { ...edits, [number]: fixtures };
    else lost.push(number);
  }
  return { edits, lost };
}

/** Going live or finishing changes the season, not its divisions' versions. */
function isAllowed({ season, fixtures: saved }: Division, fixtures: readonly Fixture[]): boolean {
  return season.status === "draft" || (season.status === "live" && onlyDatesDiffer(saved, fixtures));
}

function read(seasonId: string, ownerSubject: string, storage: () => Storage): z.infer<typeof EditsSchema>["divisions"] {
  try {
    const stored = EditsSchema.parse(JSON.parse(storage().getItem(keyFor(seasonId)) ?? "null") ?? { ownerSubject, divisions: [] });
    // Stryker disable next-line ArrayDeclaration: anything else in the list is no division of the season, so it's ignored.
    return stored.ownerSubject === ownerSubject ? stored.divisions : [];
  } catch (error) {
    console.error("Couldn't read the kept fixtures", error);
    // Stryker disable next-line ArrayDeclaration: as above.
    return [];
  }
}
