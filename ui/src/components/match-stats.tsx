
"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { ReactNode } from "react";
import type { PlayerStats, GameAverages } from "@/hooks/use-scorer";
import { ArrowLeft, ArrowRight, BarChart3, Bot, Home, User } from "lucide-react";
import { Separator } from "./ui/separator";
import { cn } from "@/lib/utils";
import { ALL_COUNTRIES } from "@/lib/countries";
import { formatCheckoutPercentage } from "@/lib/doubles";
import type { CheckoutCount } from "@/lib/match-history";

interface MatchStatsProps {
  stats: { player1: PlayerStats; player2: PlayerStats };
  player1Name: string;
  player2Name: string;
  player1Location: string;
  /** A bot is shown as one, as on the scoreboard. */
  player2IsBot?: boolean;
  matchAverages: GameAverages;
  firstNineAverages: GameAverages;
  /**
   * Each player's doubles hit and darts at a double, for a "Checkout %" row. Without it, no row: as for a match in the
   * history from before checkout %.
   */
  checkoutPercentages?: { player1: CheckoutCount; player2: CheckoutCount };
  legsWon: { player1: number; player2: number };
  /** Without it, no back button: the screen showing the stats has its own. */
  onBack?: () => void;
  matchWinner: "player1" | "player2" | null;
  /** The button that leaves a match that's been won. */
  leaveLabel?: string;
  /** The card's title. */
  title?: string;
  /** A control on the right of the title, such as the history's Back. */
  headerAction?: ReactNode;
}


const percentage = ({ hit, darts }: CheckoutCount) => (darts > 0 ? hit / darts : -1);

const getFlag = (locationCode: string) => {
    if (!locationCode || locationCode === 'none') return null;
    const country = ALL_COUNTRIES.find(c => c.code === locationCode);
    return country?.flag;
};

type Highlight = { p1: boolean; p2: boolean };

/** A figure's share of the bar: of the larger figure, or for one where lower is better, of how far the smaller one is. */
const shares = (val1: number | null, val2: number | null, higherIsBetter: boolean): [number, number] => {
  const known = [val1, val2].filter((v): v is number => v !== null && v > 0);
  if (known.length === 0) return [0, 0];
  const share = (v: number | null) => {
    if (v === null || v <= 0) return 0;
    return higherIsBetter ? v / Math.max(...known) : Math.min(...known) / v;
  };
  return [share(val1), share(val2)];
};

/** A dot beside the better figure. */
const Better = () => <span aria-hidden className="size-2 shrink-0 rounded-full bg-green-700" />;

const Value = ({ value, better, side }: { value: string | number; better: boolean; side: "left" | "right" }) => {
  // "50.0% (2/4)": the count smaller, so it fits beside the label on a phone.
  const [figure, count] = String(value).split(/(?= \()/);
  return (
    <dd
      className={cn(
        "flex items-center gap-1.5 whitespace-nowrap text-lg",
        side === "left" ? "col-start-1 justify-start" : "col-start-3 justify-end",
        better ? "font-bold text-foreground" : "font-medium text-muted-foreground",
      )}
    >
      {side === "right" && better && <Better />}
      {figure}
      {count && <span className="text-sm font-normal text-muted-foreground">{count}</span>}
      {side === "left" && better && <Better />}
    </dd>
  );
};

const Bar = ({ share, better, side }: { share: number; better: boolean; side: "left" | "right" }) => (
  <div className={cn("flex h-2 overflow-hidden rounded-full bg-muted", side === "left" ? "justify-end" : "justify-start")}>
    <div
      className={cn("rounded-full", better ? "bg-primary" : "bg-muted-foreground/45")}
      style={{ width: `${share * 100}%` }}
    />
  </div>
);

/** One stat: each player's figure, the better one marked, and a bar for each beneath, growing towards the middle. */
const StatRow = ({
  label,
  valueP1,
  valueP2,
  shareP1,
  shareP2,
  highlight,
}: {
  label: string;
  valueP1: string | number;
  valueP2: string | number;
  shareP1: number;
  shareP2: number;
  highlight: Highlight;
}) => (
  // The label first, as a description list needs (and a screen reader reads it first); the grid shows it in the middle.
  <div className="grid grid-cols-[1fr_auto_1fr] items-baseline gap-x-2 py-2.5">
    <dt className="col-start-2 row-start-1 text-center text-sm text-muted-foreground">{label}</dt>
    <Value value={valueP1} better={highlight.p1} side="left" />
    <Value value={valueP2} better={highlight.p2} side="right" />
    <div aria-hidden className="col-span-3 mt-1.5 grid grid-cols-2 gap-1.5">
      <Bar share={shareP1} better={highlight.p1} side="left" />
      <Bar share={shareP2} better={highlight.p2} side="right" />
    </div>
  </div>
);

/** The legs each player has won, as Match History shows them: green for the one ahead, red behind, grey when level. */
const Legs = ({ won, highlight, behind }: { won: number; highlight: boolean; behind: boolean }) => (
  <span
    className={cn(
      "flex h-8 w-8 items-center justify-center rounded-md text-base font-bold text-white",
      highlight ? "bg-green-700" : behind ? "bg-red-700" : "bg-slate-600",
    )}
  >
    {won}
  </span>
);

export default function MatchStats({
  stats,
  player1Name,
  player2Name,
  player1Location,
  player2IsBot = false,
  matchAverages,
  firstNineAverages,
  checkoutPercentages,
  legsWon,
  onBack,
  matchWinner,
  leaveLabel,
  title = "Match Statistics",
  headerAction,
}: MatchStatsProps) {
  const p1 = stats.player1;
  const p2 = stats.player2;
  const player1Flag = getFlag(player1Location);

  const compare = (val1: number, val2: number, higherIsBetter = true) => {
    if (val1 === val2) return { p1: false, p2: false };
    if (higherIsBetter) {
      return { p1: val1 > val2, p2: val2 > val1 };
    }
    // Handle cases where lower is better, like best leg darts
    const val1IsFinite = isFinite(val1);
    const val2IsFinite = isFinite(val2);
    if (!val1IsFinite && val2IsFinite) return { p1: false, p2: true };
    if (val1IsFinite && !val2IsFinite) return { p1: true, p2: false };
    return { p1: val1 < val2, p2: val2 < val1 };
  };

  const value = (v: number) => (v > 0 ? v : null);
  /** The bars' shares for a stat, and which figure is the better one. "None yet" (0, or -1 for no dart at a double) has no bar. */
  const barsFor = (val1: number, val2: number, highlight: Highlight, higherIsBetter = true) => {
    const [shareP1, shareP2] = shares(value(val1), value(val2), higherIsBetter);
    return { shareP1, shareP2, highlight };
  };

  const legsWonHighlights = compare(legsWon.player1, legsWon.player2);
  const avgHighlights = compare(matchAverages.player1, matchAverages.player2);
  const firstNineHighlights = compare(firstNineAverages.player1, firstNineAverages.player2);
  const s180sHighlights = compare(p1.oneHundredAndEightyCount, p2.oneHundredAndEightyCount);
  const s140sHighlights = compare(p1.oneHundredAndFortyCount, p2.oneHundredAndFortyCount);
  const s100sHighlights = compare(p1.oneHundredCount, p2.oneHundredCount);
  const checkoutHighlights = compare(p1.highestCheckout, p2.highestCheckout);
  // No dart at a double yet ("-") never counts as the better one.
  const checkoutPercentageHighlights = checkoutPercentages
    ? compare(percentage(checkoutPercentages.player1), percentage(checkoutPercentages.player2))
    : { p1: false, p2: false };
  // No best leg yet (null) never counts as the better one.
  const bestLegHighlights = compare(p1.bestLeg ?? Infinity, p2.bestLeg ?? Infinity, false);

  const playerIcon = (isBot: boolean, flag: string | null | undefined) =>
    flag ? (
      <span className="text-lg leading-none">{flag}</span>
    ) : isBot ? (
      <Bot className="h-5 w-5 shrink-0 text-primary" aria-label="Bot" />
    ) : (
      <User className="h-5 w-5 shrink-0 text-primary" />
    );
  const p1Checkout = checkoutPercentages && percentage(checkoutPercentages.player1);
  const p2Checkout = checkoutPercentages && percentage(checkoutPercentages.player2);

  return (
    <Card className="w-[calc(100%-1rem)] max-w-4xl shadow-lg">
      <CardHeader className="p-4 sm:p-6">
        <div className="flex min-h-12 items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-3 text-xl sm:text-2xl">
            <BarChart3 className="h-8 w-8 shrink-0 text-primary" />
            {title}
          </CardTitle>
          {headerAction}
        </div>
      </CardHeader>
      <CardContent className="px-3 pb-6 sm:px-6">
        <div className="rounded-lg bg-secondary px-2 py-3">
          <p className="sr-only">
            Legs won: {player1Name} {legsWon.player1}, {player2Name} {legsWon.player2}.
          </p>
          <div aria-hidden className="grid grid-cols-[1fr_auto_1fr] items-center gap-x-3 gap-y-1 text-center">
            <p className="flex min-w-0 items-center justify-center gap-1.5 text-lg font-semibold">
              {playerIcon(false, player1Flag)}
              <span className="truncate">{player1Name}</span>
            </p>
            <div className="flex gap-1.5">
              <Legs won={legsWon.player1} highlight={legsWonHighlights.p1} behind={legsWonHighlights.p2} />
              <Legs won={legsWon.player2} highlight={legsWonHighlights.p2} behind={legsWonHighlights.p1} />
            </div>
            <p className="flex min-w-0 items-center justify-center gap-1.5 text-lg font-semibold">
              <span className="truncate">{player2Name}</span>
              {playerIcon(player2IsBot, null)}
            </p>
            <p className="text-sm text-muted-foreground">{matchAverages.player1.toFixed(2)} Avg</p>
            <span />
            <p className="text-sm text-muted-foreground">{matchAverages.player2.toFixed(2)} Avg</p>
          </div>
        </div>

        <h3 className="mx-1 mt-5 text-sm font-semibold">Scoring</h3>
        <dl className="divide-y divide-border">
          <StatRow
            label="Three-dart average"
            valueP1={matchAverages.player1.toFixed(2)}
            valueP2={matchAverages.player2.toFixed(2)}
            {...barsFor(matchAverages.player1, matchAverages.player2, avgHighlights)}
          />
          <StatRow
            label="First 9 average"
            valueP1={firstNineAverages.player1.toFixed(2)}
            valueP2={firstNineAverages.player2.toFixed(2)}
            {...barsFor(firstNineAverages.player1, firstNineAverages.player2, firstNineHighlights)}
          />
          <StatRow
            label="180s"
            valueP1={p1.oneHundredAndEightyCount}
            valueP2={p2.oneHundredAndEightyCount}
            {...barsFor(p1.oneHundredAndEightyCount, p2.oneHundredAndEightyCount, s180sHighlights)}
          />
          <StatRow
            label="140+"
            valueP1={p1.oneHundredAndFortyCount}
            valueP2={p2.oneHundredAndFortyCount}
            {...barsFor(p1.oneHundredAndFortyCount, p2.oneHundredAndFortyCount, s140sHighlights)}
          />
          <StatRow
            label="100+"
            valueP1={p1.oneHundredCount}
            valueP2={p2.oneHundredCount}
            {...barsFor(p1.oneHundredCount, p2.oneHundredCount, s100sHighlights)}
          />
        </dl>

        <h3 className="mx-1 mt-5 text-sm font-semibold">Finishing</h3>
        <dl className="divide-y divide-border">
          {checkoutPercentages && (
            <StatRow
              label="Checkout %"
              valueP1={formatCheckoutPercentage(checkoutPercentages.player1.hit, checkoutPercentages.player1.darts)}
              valueP2={formatCheckoutPercentage(checkoutPercentages.player2.hit, checkoutPercentages.player2.darts)}
              {...barsFor(p1Checkout!, p2Checkout!, checkoutPercentageHighlights)}
            />
          )}
          <StatRow
            label="Highest checkout"
            valueP1={p1.highestCheckout > 0 ? p1.highestCheckout : "-"}
            valueP2={p2.highestCheckout > 0 ? p2.highestCheckout : "-"}
            {...barsFor(p1.highestCheckout, p2.highestCheckout, checkoutHighlights)}
          />
          <StatRow
            label="Best leg (darts)"
            valueP1={p1.bestLeg ?? "-"}
            valueP2={p2.bestLeg ?? "-"}
            {...barsFor(p1.bestLeg ?? 0, p2.bestLeg ?? 0, bestLegHighlights, false)}
          />
        </dl>

        {onBack && (
          <>
            <Separator className="my-6 sm:my-8" />

            <div className="flex justify-center">
               {matchWinner ? (
                 <Button onClick={onBack} className="h-14 px-8 text-lg">
                  {leaveLabel === undefined && <Home className="mr-2 h-5 w-5" />}
                  {leaveLabel ?? "Back to Home"}
                  {leaveLabel !== undefined && <ArrowRight className="ml-2 h-5 w-5" />}
                </Button>
               ) : (
                <Button onClick={onBack} className="h-14 px-8 text-lg">
                    <ArrowLeft className="mr-2 h-5 w-5" />
                    Back to Game
                </Button>
               )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
