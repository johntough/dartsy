import { BOARD_ORDER, RADII, polar, segmentCentre, segmentPath } from "@/lib/dartboard";
import { cn } from "@/lib/utils";

interface DartboardProps {
  /** The double being aimed at, 1 to 20; null when there's none (the game is finished). */
  target: number | null;
  /** How many doubles have been hit, from double 1: those are shown as done. */
  doublesHit: number;
  className?: string;
}

/** How a double is shown: the one being aimed at, one already hit, or one still to come. */
export type DoubleState = "target" | "done" | "todo";

export function doubleState(number: number, target: number | null, doublesHit: number): DoubleState {
  if (number === target) return "target";
  return number <= doublesHit ? "done" : "todo";
}

/** A segment's fill, by ring: the singles, the treble and the double. */
interface SegmentFill {
  single: string;
  treble: string;
  double: string;
}

/** The target's segment (amber) and the doubles hit (green): darker from the singles out to the double. */
const LIT: Record<Exclude<DoubleState, "todo">, SegmentFill> = {
  target: {
    single: "fill-amber-200",
    treble: "fill-amber-300",
    double: "fill-amber-400 stroke-amber-200 animate-pulse motion-reduce:animate-none",
  },
  done: { single: "fill-emerald-200", treble: "fill-emerald-400", double: "fill-emerald-600" },
};

/** A double still to come: the board's own black and white, with a grey double ring. */
function unlit(index: number): SegmentFill {
  return index % 2 === 0
    ? { single: "fill-slate-800", treble: "fill-slate-600", double: "fill-slate-500" }
    : { single: "fill-stone-200", treble: "fill-stone-400", double: "fill-slate-500" };
}

/**
 * A dartboard for Round the Board (spec: round-the-board, D15): every segment is shown by its double's state: the
 * target (amber, the double pulsing), done (green) or still to come (the board's own colours, the double grey), with
 * the single, treble and double in different shades. Only a picture: darts are entered with the Miss and Hit buttons.
 */
export default function Dartboard({ target, doublesHit, className }: DartboardProps) {
  const label = target === null ? "Dartboard: every double hit" : `Dartboard: aiming at double ${target}`;
  const r = RADII;
  return (
    <svg viewBox="-205 -205 410 410" role="img" aria-label={label} className={cn("select-none", className)}>
      <circle r={205} className="fill-slate-900" />
      {BOARD_ORDER.map((number, index) => {
        const state = doubleState(number, target, doublesHit);
        const fill = state === "todo" ? unlit(index) : LIT[state];
        const numberAt = polar(r.numbers, segmentCentre(number));
        return (
          <g key={number} data-number={number} data-segment={state}>
            <path d={segmentPath(number, r.outerBull, r.trebleInner)} data-ring="single" className={fill.single} />
            <path d={segmentPath(number, r.trebleInner, r.trebleOuter)} data-ring="treble" className={fill.treble} />
            <path d={segmentPath(number, r.trebleOuter, r.doubleInner)} data-ring="single" className={fill.single} />
            <path
              d={segmentPath(number, r.doubleInner, r.doubleOuter)}
              data-double={state}
              data-ring="double"
              className={cn("stroke-[1.5]", fill.double)}
            />
            <text
              x={numberAt.x}
              y={numberAt.y}
              textAnchor="middle"
              dominantBaseline="central"
              className={cn("text-[22px] font-bold", state === "target" ? "fill-amber-300" : "fill-white")}
            >
              {number}
            </text>
          </g>
        );
      })}
      <circle r={r.outerBull} className="fill-slate-600" />
      <circle r={r.innerBull} className="fill-slate-400" />
    </svg>
  );
}
