import { TARGETS, type CricketTarget, type Side, isClosed } from "@/lib/cricket";
import type { Target } from "./board";

/*
 * Where the cricket bot aims (spec: cricket, D5). Behind on points, with a number it can score on (closed by it, open for
 * the player), it scores there. Otherwise it closes: first the numbers the player can score on, then its own open ones,
 * highest first and the bull last. It always aims for the treble, and for the bullseye at the bull. Every level plays
 * this way: weaker bots throw worse, they don't choose worse.
 */

const aimAt = (target: CricketTarget): Target =>
  target === 25 ? { ring: "bull" } : { ring: "treble", number: target };

export function chooseCricketTarget(mine: Side, theirs: Side): Target {
  const open = (side: Side) => TARGETS.filter((target) => !isClosed(side, target));
  const scoring = open(theirs).filter((target) => isClosed(mine, target));
  if (mine.points < theirs.points && scoring.length > 0) return aimAt(scoring[0]!);
  const threatened = open(mine).filter((target) => isClosed(theirs, target));
  // With everything closed and not behind, it would have won already: 20 is only there to have an answer.
  return aimAt(threatened[0] ?? open(mine)[0] ?? 20);
}
