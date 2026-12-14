import { isFinishingTarget, targetScore } from "@/lib/bot/board";
import type { Dart } from "@/lib/bot/bot";

/*
 * Darts at a double, for the checkout % (spec: checkout-percentage, D1, D2): a dart the player went for a double with.
 *
 * Only a dart thrown with a one-dart finish left can be one. Whether it was depends on what the player aimed at, not
 * on what it hit: from 18 a player may aim at S10 to leave D4 (a deliberate split), and that dart can land anywhere
 * (T10 busts, S15 leaves 3, a miss scores 0). So such a dart is certainly at a double only when no split is possible,
 * with 2 left; otherwise only the marker knows. The dart that checks out hit the double, so it was one.
 */

/** What a visit did, as far as darts at a double go: scored `score` and the leg goes on, busted, or won it. */
export type DoublesVisit =
  | { kind: "score"; score: number }
  | { kind: "bust" }
  | { kind: "checkout"; darts: number };

/** The darts at a double a visit could have had, from `min` to `max`. Asked for when they differ. */
export interface DoublesRange {
  min: number;
  max: number;
}

/** Whether `left` can be finished with one dart: an even number from 2 to 40 (a double), or 50 (the bull). */
export function isOneDartFinish(left: number): boolean {
  return left === 50 || (left >= 2 && left <= 40 && left % 2 === 0);
}

/**
 * Every different thing one dart can do: what it scores, and whether that's a double (which can finish). Built on each
 * call rather than once (62 entries), so mutation testing can change it.
 */
function dartResults(): { score: number; isDouble: boolean }[] {
  const results = new Map<string, { score: number; isDouble: boolean }>();
  const add = (score: number, isDouble: boolean) => results.set(`${score}:${isDouble}`, { score, isDouble });
  // Stryker disable all: equivalent. Whether a dart is a double only decides, before a visit's last dart,
  // whether reaching 0 is a checkout (not this visit) or a bust; from any score where that happens another dart busts
  // too, with the same darts at a double, so no range changes. The last dart of a checkout is the finish left
  // (atAFinish), not looked up here. doubles.test.ts checks every range against a reference that models doubles itself.
  add(0, false);
  for (let n = 1; n <= 20; n++) {
    add(n, false);
    add(2 * n, true);
    add(3 * n, false);
  }
  add(25, false);
  add(50, true);
  // Stryker restore all
  return [...results.values()];
}

const DARTS_PER_VISIT = 3;


/**
 * The darts at a double `visit` could have had, with `left` to go before it: over every sequence of darts that makes
 * the visit (it ends early on a bust or a checkout), from the fewest certain ones to the most including possible splits.
 * { min: 0, max: 0 } if no sequence makes it (a score no three darts make, such as 179).
 */
export function dartsAtDoubleRange(left: number, visit: DoublesVisit): DoublesRange {
  const none = { min: 0, max: 0 };
  // The dart the visit ends with: a checkout's last, or the third.
  const lastDart = visit.kind === "checkout" ? visit.darts : DARTS_PER_VISIT;
  if (lastDart < 1 || lastDart > DARTS_PER_VISIT) return none;
  const darts = dartResults();
  const scores = new Set(darts.map((dart) => dart.score));

  let min = Infinity;
  let max = -Infinity;
  const found = (certain: number, possible: number) => {
    min = Math.min(min, certain);
    max = Math.max(max, possible);
  };

  // `certain` and `possible` count the darts at a double so far: certainly, and at most (with every split counted).
  const throwFrom = (remaining: number, thrown: number, scored: number, certain: number, possible: number) => {
    const atAFinish = isOneDartFinish(remaining);
    /**
     * The counts with a dart thrown from `remaining`, whatever it scored: it may have been aimed at a split unless 2 is
     * left, where every other score busts.
     */
    const withDart = (): [number, number] => [
      certain + (atAFinish && remaining === 2 ? 1 : 0),
      possible + (atAFinish ? 1 : 0),
    ];

    if (thrown + 1 === lastDart) {
      // The visit's last dart, worked out rather than tried dart by dart.
      if (visit.kind === "checkout") {
        // The double (or bull) that's left: a dart at a double, certainly.
        if (atAFinish) found(certain + 1, possible + 1);
      } else if (visit.kind === "score") {
        // The dart that makes the score, leaving 2 or more.
        const last = visit.score - scored;
        if (scores.has(last) && remaining - last >= 2) found(...withDart());
      } else {
        // Any dart that busts: below 0, on 1, or on 0 without a double.
        // Stryker disable next-line all: equivalent. Without the check, a "bust" is also counted from 62 or more, where no
        // dart busts; but nothing thrown before it was from a finish (more than 50 was left), so it adds no darts at a
        // double, and from such a start another bust with none exists, so no range changes.
        if (darts.some((dart) => remaining - dart.score < 2 && !(remaining === dart.score && dart.isDouble))) found(...withDart());
      }
      return;
    }

    for (const dart of darts) {
      const after = remaining - dart.score;
      // A checkout before the visit's last dart isn't this visit.
      // Stryker disable next-line all: equivalent, as for the doubles in dartResults: skipping more darts here, or none,
      // leaves another way to every count.
      if (after === 0 && dart.isDouble) continue;
      const [nextCertain, nextPossible] = withDart();
      // Stryker disable next-line all: equivalent. Without stopping here, the visit's later darts are tried from below 2,
      // where none is at a double, and the bust is counted at its last dart with the same counts instead: only slower.
      if (after < 2) {
        // A bust: the visit ends here.
        if (visit.kind === "bust") found(nextCertain, nextPossible);
        continue;
      }
      throwFrom(after, thrown + 1, scored + dart.score, nextCertain, nextPossible);
    }
  };
  throwFrom(left, 0, 0, 0, 0);

  return min === Infinity ? none : { min, max };
}

/**
 * The darts at a double of a visit stored as `roundScore` (a bust is stored as 0), with `left` to go before it. A 0 may
 * have been either, so it allows both.
 */
export function storedVisitRange(left: number, roundScore: number): DoublesRange {
  const scored = dartsAtDoubleRange(left, { kind: "score", score: roundScore });
  if (roundScore > 0) return scored;
  const bust = dartsAtDoubleRange(left, { kind: "bust" });
  return { min: Math.min(scored.min, bust.min), max: Math.max(scored.max, bust.max) };
}

/** `count` moved into `range`: the nearest count it allows. */
export function clampToRange(count: number, range: DoublesRange): number {
  return Math.min(Math.max(count, range.min), range.max);
}

/**
 * A bot's darts at a double: the darts it aimed at the double (or bull) that would have finished, as it decides for
 * itself when to throw its finishing spread (bot.ts).
 */
export function botDartsAtDouble(left: number, darts: readonly Dart[]): number {
  let remaining = left;
  let count = 0;
  for (const dart of darts) {
    if (isFinishingTarget(dart.aim) && targetScore(dart.aim) === remaining) count++;
    remaining -= dart.hit.score;
  }
  return count;
}

/**
 * The checkout %, as the stats show it: "33.3% (2/6)", doubles hit over darts at a double. "-" before any dart at a
 * double.
 */
export function formatCheckoutPercentage(hit: number, darts: number): string {
  if (darts === 0) return "-";
  return `${((hit / darts) * 100).toFixed(1)}% (${hit}/${darts})`;
}
