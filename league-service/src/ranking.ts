/** Where something comes in a list: 1 is the top. */
export interface Place {
  position: number;
  /** Level with another, shown as "2=". */
  isShared: boolean;
}

/** Places for groups in order, best first: those in one group share a position, and the next group's allows for them. */
export function placeGroups<T>(groups: readonly (readonly T[])[]): (T & Place)[] {
  let position = 1;
  return groups.flatMap((group) => {
    const place = { position, isShared: group.length > 1 };
    position += group.length;
    return group.map((entry) => ({ ...entry, ...place }));
  });
}

/** Entries put in groups that `compare` can't tell apart, in its order. */
export function groupBy<T>(entries: readonly T[], compare: (a: T, b: T) => number): T[][] {
  const groups: T[][] = [];
  for (const entry of entries.toSorted(compare)) {
    const last = groups.at(-1);
    if (last !== undefined && compare(last[0]!, entry) === 0) last.push(entry);
    else groups.push([entry]);
  }
  return groups;
}
