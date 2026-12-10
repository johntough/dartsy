import { type Target, targetScore } from "./board";

/*
 * Where the bot aims, given the score left and the darts left in the visit. Every level uses the same strategy: weaker
 * bots throw less accurately, they don't choose worse.
 *
 * Finishing routes are found rather than read from a chart: finish on a double if possible, otherwise set up a
 * favourite double, otherwise score big. This reproduces the standard checkout chart for most scores.
 */

/** Doubles (as the score left) in order of preference: ones that split well into lower doubles come first. */
const PREFERRED_LEAVES = [32, 40, 16, 24, 36, 20, 8, 12, 28, 18, 30, 10, 4, 34, 26, 38, 22, 14, 6, 2, 50];

/** First darts tried for a 3-dart finish, best first. */
const THREE_DART_OPENERS: Target[] = [
  ...[20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10].map((number) => ({ ring: "treble", number }) as Target),
  { ring: "bull" },
  { ring: "outerBull" },
];

const T20: Target = { ring: "treble", number: 20 };

/** Every target on the board, for set-up shots. */
const ALL_TARGETS: Target[] = [
  ...(["single", "double", "treble"] as const).flatMap((ring) =>
    Array.from({ length: 20 }, (_, i) => ({ ring, number: i + 1 }) as Target),
  ),
  { ring: "outerBull" },
  { ring: "bull" },
];

/** The one dart that finishes `left`, if there is one. */
export function oneDartFinish(left: number): Target | undefined {
  if (left === 50) return { ring: "bull" };
  if (left >= 2 && left <= 40 && left % 2 === 0) return { ring: "double", number: left / 2 };
  return undefined;
}

/** A single dart scoring exactly `score`: a single if possible, then 25, a treble, a double, the bull. */
function oneDartScoring(score: number): Target | undefined {
  if (score < 1) return undefined;
  if (score <= 20) return { ring: "single", number: score };
  if (score === 25) return { ring: "outerBull" };
  if (score % 3 === 0 && score / 3 <= 20) return { ring: "treble", number: score / 3 };
  if (score % 2 === 0 && score / 2 <= 20) return { ring: "double", number: score / 2 };
  if (score === 50) return { ring: "bull" };
  return undefined;
}

/** A two-dart finish for `left`: a set-up dart leaving the most preferred double. */
export function twoDartFinish(left: number): [Target, Target] | undefined {
  for (const leave of PREFERRED_LEAVES) {
    const setUp = oneDartScoring(left - leave);
    if (setUp) return [setUp, oneDartFinish(leave)!];
  }
  return undefined;
}

/** A three-dart finish for `left`: the best opener that leaves a two-dart finish. */
export function threeDartFinish(left: number): [Target, Target, Target] | undefined {
  for (const opener of THREE_DART_OPENERS) {
    const rest = twoDartFinish(left - targetScore(opener));
    if (rest) return [opener, ...rest];
  }
  return undefined;
}

/** The fewest darts that can finish `left` (2–170), or undefined if it can't be finished in one visit. */
export function dartsToFinish(left: number): 1 | 2 | 3 | undefined {
  if (oneDartFinish(left)) return 1;
  if (twoDartFinish(left)) return 2;
  if (threeDartFinish(left)) return 3;
  return undefined;
}

// Stryker disable all: where the bot aims, below, is only the bot's play, which calibration.test.ts checks statistically
// (out of the mutation tests: too slow per mutant, and a small change barely moves an average). The finishes above
// are mutated: the scoring rules use them (judgeEntry, checkoutDartCounts).
/**
 * The target that finishes `left` with `dartsLeft` darts, if it can be done. A bull finish is played as a set-up and a
 * double when there's a dart to spare: the bull is a much smaller target.
 */
function finishingDart(left: number, dartsLeft: number): Target | undefined {
  const one = oneDartFinish(left);
  if (one && !(one.ring === "bull" && dartsLeft >= 2)) return one;
  if (dartsLeft >= 2) {
    const two = twoDartFinish(left);
    if (two) return two[0];
  }
  if (dartsLeft >= 3) {
    const three = threeDartFinish(left);
    if (three) return three[0];
  }
  return one;
}

/** How good a score is to be left on for the next visit: lower is better. */
function leaveRank(leave: number, scored: number): [number, number] {
  const preferred = PREFERRED_LEAVES.indexOf(leave);
  if (preferred >= 0) return [0, preferred];
  const darts = leave <= 170 ? dartsToFinish(leave) : undefined;
  // Otherwise score as much as possible.
  return [darts ?? 4, -scored];
}

/** A set-up dart when `left` can't be finished with the darts left: leave the best possible next shot. */
function setUpDart(left: number, dartsLeft: number): Target {
  // More darts to come this visit: just score, as long as that can't bust.
  if (dartsLeft >= 2 && left - 60 >= 2) return T20;
  // A long way from a finish, the leave hardly matters.
  if (left - 60 > 170) return T20;

  let best: Target = T20;
  let bestRank: [number, number] = [Infinity, Infinity];
  for (const target of ALL_TARGETS) {
    const scored = targetScore(target);
    const leave = left - scored;
    if (leave < 2) continue;
    const rank = leaveRank(leave, scored);
    if (rank[0] < bestRank[0] || (rank[0] === bestRank[0] && rank[1] < bestRank[1])) {
      best = target;
      bestRank = rank;
    }
  }
  return best;
}

/** Where the bot aims its next dart. */
export function chooseTarget(left: number, dartsLeft: number): Target {
  if (left <= 170) {
    const finish = finishingDart(left, dartsLeft);
    if (finish) return finish;
  }
  return setUpDart(left, dartsLeft);
}
// Stryker restore all
