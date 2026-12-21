"use client";

import { BOARD_ORDER, RADII, polar, segmentCentre, segmentPath } from "@/lib/dartboard";
import {
  MARKS_TO_CLOSE,
  MISS,
  TARGETS,
  hitOf,
  isDead,
  targetName,
  type CricketTarget,
  type Standing,
  type Thrower,
} from "@/lib/cricket";
import { cn } from "@/lib/utils";

/**
 * The bull at one and a half times a real board's size, so it's easier to tap: about 40 px across on a phone (D10).
 * Only this board: the other games' board, and the bot's aim, use a real board's sizes.
 */
export const BULL = { outer: RADII.outerBull * 1.5, inner: 9.5 } as const;

interface CricketBoardProps {
  /** The player's marks show on the board; a target both have closed is dimmed (D13). */
  standing: Standing;
  /** The darts to show as numbered dots: the player's (white) or the bot's (grey) (D8). */
  darts: { thrower: Thrower; darts: readonly string[] } | null;
  /** False during the bot's turn, and when no dart can be thrown. */
  canTap: boolean;
  /** A target was tapped, or chosen with the keyboard: what was hit there is asked next (D10). */
  onSelect: (target: CricketTarget) => void;
  /** The target whose choice is open, outlined. */
  selected?: CricketTarget | null;
  className?: string;
}

/** Light amber for 1 mark, amber for 2, green once closed: single, treble and double from light to dark (D13). */
const LIT: Record<number, { single: string; treble: string; double: string }> = {
  1: { single: "fill-amber-100", treble: "fill-amber-200", double: "fill-amber-300" },
  2: { single: "fill-amber-300", treble: "fill-amber-400", double: "fill-amber-500" },
  3: { single: "fill-emerald-200", treble: "fill-emerald-400", double: "fill-emerald-600" },
};

/** An open target, in the board's own black and white: the black a lighter slate, so it stands out from the dimmed. */
const open = (index: number) =>
  index % 2 === 0
    ? { single: "fill-slate-700", treble: "fill-slate-500", double: "fill-slate-500" }
    : { single: "fill-stone-200", treble: "fill-stone-400", double: "fill-slate-500" };

/** One of the 13 other numbers, or a dead target: dimmed into the board's surround, rings and all. */
const DIMMED = { single: "fill-slate-900", treble: "fill-slate-800", double: "fill-slate-800" };

/** How far apart the dots of darts in the same bed sit: a dot's width, so none hides another's number. */
const DOT_SPACING = 21;

/**
 * Where a dart's dot goes: in the middle of its bed, side by side with any other dart in the same bed. A miss has no
 * dot: off the board it would look like a hit on the number beside it, and its visit slot already says Miss.
 */
function dotAt(darts: readonly string[], index: number): { x: number; y: number } | null {
  const dart = darts[index]!;
  const hit = hitOf(dart);
  if (dart === MISS || hit === null) return null;
  const same = darts.flatMap((other, at) => (other === dart ? [at] : []));
  const offset = same.indexOf(index) - (same.length - 1) / 2;
  if (hit.target === 25) {
    return hit.marks === 2 ? { x: offset * DOT_SPACING, y: 0 } : polar((BULL.outer + BULL.inner) / 2, 90 + offset * 60);
  }
  const radius = hit.marks === 3 ? 103 : hit.marks === 2 ? 166 : 135;
  return polar(radius, segmentCentre(hit.target) + (offset * DOT_SPACING * 180) / (Math.PI * radius));
}

const markText = (marks: number) => (marks >= MARKS_TO_CLOSE ? "closed" : `${marks} of 3 marks`);

/**
 * The cricket board (spec: cricket, D10 to D13): the seven targets are buttons, a whole wedge each, and the bull. Tab
 * goes through them in board order, and Enter or Space chooses one. The other numbers are dimmed and can't be chosen.
 */
export default function CricketBoard({ standing, darts, canTap, onSelect, selected = null, className }: CricketBoardProps) {
  const marks = standing.player.marks;
  const targetProps = (target: CricketTarget) => {
    const live = canTap && !isDead(standing, target);
    return live
      ? {
          role: "button",
          tabIndex: 0,
          "aria-label": `${targetName(target)}, ${markText(marks[target])}`,
          onClick: () => onSelect(target),
          onKeyDown: (event: React.KeyboardEvent) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              onSelect(target);
            }
          },
          className: "cursor-pointer outline-none focus-visible:[&>path]:stroke-primary focus-visible:[&>circle]:stroke-primary",
        }
      : { "aria-hidden": true };
  };
  const fillOf = (target: CricketTarget | null, index: number) => {
    if (target === null || isDead(standing, target)) return DIMMED;
    const m = Math.min(marks[target], MARKS_TO_CLOSE);
    return m === 0 ? open(index) : LIT[m]!;
  };
  const bullFill = fillOf(25, 1);
  const bullDead = isDead(standing, 25);
  return (
    <svg
      viewBox="-205 -205 410 410"
      role="group"
      aria-label={canTap ? "Dartboard: choose a number to enter a dart" : "Dartboard"}
      className={cn("touch-manipulation select-none", className)}
    >
      <circle r={205} className="fill-slate-900" />
      {BOARD_ORDER.map((number, index) => {
        const target = (TARGETS as readonly number[]).includes(number) ? (number as CricketTarget) : null;
        const fill = fillOf(target, index);
        const at = polar(RADII.numbers, segmentCentre(number));
        const live = target !== null && !isDead(standing, target);
        return (
          <g key={number} data-number={number} {...(target === null ? { "aria-hidden": true } : targetProps(target))}>
            <path d={segmentPath(number, BULL.outer, RADII.trebleInner)} className={cn("stroke-slate-800 stroke-[0.8]", fill.single)} />
            <path d={segmentPath(number, RADII.trebleInner, RADII.trebleOuter)} className={cn("stroke-slate-800 stroke-[0.8]", fill.treble)} />
            <path d={segmentPath(number, RADII.trebleOuter, RADII.doubleInner)} className={cn("stroke-slate-800 stroke-[0.8]", fill.single)} />
            <path d={segmentPath(number, RADII.doubleInner, RADII.doubleOuter)} className={cn("stroke-slate-800 stroke-[0.8]", fill.double)} />
            {/* The number too: a tap on it counts. */}
            <path d={segmentPath(number, RADII.doubleOuter, 205)} className="fill-transparent" />
            <text
              x={at.x}
              y={at.y}
              textAnchor="middle"
              dominantBaseline="central"
              className={cn("pointer-events-none text-[21px]", live ? "fill-white font-bold" : "fill-slate-400 font-medium")}
              textDecoration={target !== null && !live ? "line-through" : undefined}
            >
              {number}
            </text>
          </g>
        );
      })}
      <g data-number={25} {...targetProps(25)}>
        <circle r={BULL.outer} className={cn("stroke-slate-900 stroke-[0.8]", bullDead ? bullFill.single : marks[25] === 0 ? "fill-stone-200" : bullFill.treble)} />
        <circle r={BULL.inner} className={cn("stroke-slate-900 stroke-[0.8]", bullDead ? bullFill.double : marks[25] === 0 ? "fill-slate-800" : bullFill.double)} />
      </g>
      {selected !== null &&
        (selected === 25 ? (
          <circle r={BULL.outer} className="pointer-events-none fill-none stroke-primary stroke-[4]" />
        ) : (
          <path
            d={segmentPath(selected, BULL.outer, RADII.doubleOuter)}
            className="pointer-events-none fill-none stroke-primary stroke-[4] [stroke-linejoin:round]"
          />
        ))}
      {darts?.darts.map((_, index) => {
        const at = dotAt(darts.darts, index);
        if (at === null) return null;
        const { x, y } = at;
        return (
          <g key={index} aria-hidden className="pointer-events-none" data-dot={darts.thrower}>
            <circle cx={x} cy={y} r={10} className={cn("stroke-slate-900 stroke-[2.5]", darts.thrower === "bot" ? "fill-slate-400" : "fill-white")} />
            <text x={x} y={y} textAnchor="middle" dominantBaseline="central" className="fill-slate-900 text-[12px] font-bold">
              {index + 1}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
