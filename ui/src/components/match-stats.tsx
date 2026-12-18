
"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { ReactNode } from "react";
import type { PlayerStats, GameAverages } from "@/hooks/use-scorer";
import { ArrowLeft, ArrowRight, Bot, Home, User } from "lucide-react";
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
  /** A control on the right of the title, such as the history's Back. The title stays centred. */
  headerAction?: ReactNode;
}


const percentage = ({ hit, darts }: CheckoutCount) => (darts > 0 ? hit / darts : -1);

const getFlag = (locationCode: string) => {
    if (!locationCode || locationCode === 'none') return null;
    const country = ALL_COUNTRIES.find(c => c.code === locationCode);
    return country?.flag;
};

const StatRow = ({
  label,
  valueP1,
  valueP2,
  highlightP1,
  highlightP2,
}: {
  label: string;
  valueP1: string | number;
  valueP2: string | number;
  highlightP1: boolean;
  highlightP2: boolean;
}) => (
  // The label first, as a description list needs (and a screen reader reads it first); the grid shows it in the middle.
  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 py-2 sm:gap-4 sm:py-3">
    <dt className="col-start-2 row-start-1 max-w-[7rem] text-xs font-medium text-muted-foreground text-center sm:max-w-none sm:text-sm">
      {label}
    </dt>
    <dd
      className={cn(
        "col-start-1 row-start-1 text-xl sm:text-2xl font-bold text-primary text-right rounded-md px-2 py-1 transition-colors",
        highlightP1 && "bg-green-100 dark:bg-green-900/40"
      )}
    >
      {valueP1}
    </dd>
    <dd
      className={cn(
        "col-start-3 row-start-1 text-xl sm:text-2xl font-bold text-primary text-left rounded-md px-2 py-1 transition-colors",
        highlightP2 && "bg-green-100 dark:bg-green-900/40"
      )}
    >
      {valueP2}
    </dd>
  </div>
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

  return (
    <Card className="w-[calc(100%-1rem)] max-w-4xl shadow-lg">
      <CardHeader className="p-4 text-center sm:p-6">
        {headerAction ? (
          // Equal columns either side keep the title in the middle of the card.
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
            <span />
            <CardTitle className="text-2xl sm:text-3xl">{title}</CardTitle>
            <div className="flex justify-end">{headerAction}</div>
          </div>
        ) : (
          <CardTitle className="text-2xl sm:text-3xl">{title}</CardTitle>
        )}
      </CardHeader>
      <CardContent className="px-3 pb-6 sm:px-6">
        <div className="grid grid-cols-2 items-center gap-4 mb-4 sm:mb-6">
          <div className="flex min-w-0 items-center justify-end gap-2 sm:gap-3">
            <h3 className="truncate text-lg font-semibold sm:text-2xl">{player1Name}</h3>
             {player1Flag ? <span className="text-2xl sm:text-4xl">{player1Flag}</span> : <User className="h-6 w-6 shrink-0 text-primary sm:h-8 sm:w-8" />}
          </div>
          <div className="flex min-w-0 items-center justify-start gap-2 sm:gap-3">
            {player2IsBot ? (
              <Bot className="h-6 w-6 shrink-0 text-primary sm:h-8 sm:w-8" aria-label="Bot" />
            ) : (
              <User className="h-6 w-6 shrink-0 text-primary sm:h-8 sm:w-8" />
            )}
            <h3 className="truncate text-lg font-semibold sm:text-2xl">{player2Name}</h3>
          </div>
        </div>

        <dl className="divide-y divide-border">
          <StatRow
            label="Legs Won"
            valueP1={legsWon.player1}
            valueP2={legsWon.player2}
            highlightP1={legsWonHighlights.p1}
            highlightP2={legsWonHighlights.p2}
          />
          <StatRow
            label="Match Average"
            valueP1={matchAverages.player1.toFixed(2)}
            valueP2={matchAverages.player2.toFixed(2)}
            highlightP1={avgHighlights.p1}
            highlightP2={avgHighlights.p2}
          />
          <StatRow
            label="First 9 Average"
            valueP1={firstNineAverages.player1.toFixed(2)}
            valueP2={firstNineAverages.player2.toFixed(2)}
            highlightP1={firstNineHighlights.p1}
            highlightP2={firstNineHighlights.p2}
          />
          <StatRow
            label="180s Hit"
            valueP1={p1.oneHundredAndEightyCount}
            valueP2={p2.oneHundredAndEightyCount}
            highlightP1={s180sHighlights.p1}
            highlightP2={s180sHighlights.p2}
          />
          <StatRow
            label="140+ Hit"
            valueP1={p1.oneHundredAndFortyCount}
            valueP2={p2.oneHundredAndFortyCount}
            highlightP1={s140sHighlights.p1}
            highlightP2={s140sHighlights.p2}
          />
          <StatRow
            label="100+ Hit"
            valueP1={p1.oneHundredCount}
            valueP2={p2.oneHundredCount}
            highlightP1={s100sHighlights.p1}
            highlightP2={s100sHighlights.p2}
          />
          {checkoutPercentages && (
            <StatRow
              label="Checkout %"
              valueP1={formatCheckoutPercentage(checkoutPercentages.player1.hit, checkoutPercentages.player1.darts)}
              valueP2={formatCheckoutPercentage(checkoutPercentages.player2.hit, checkoutPercentages.player2.darts)}
              highlightP1={checkoutPercentageHighlights.p1}
              highlightP2={checkoutPercentageHighlights.p2}
            />
          )}
          <StatRow
            label="Highest Checkout"
            valueP1={p1.highestCheckout > 0 ? p1.highestCheckout : "-"}
            valueP2={p2.highestCheckout > 0 ? p2.highestCheckout : "-"}
            highlightP1={checkoutHighlights.p1}
            highlightP2={checkoutHighlights.p2}
          />
          <StatRow
            label="Best Leg (Darts)"
            valueP1={p1.bestLeg ?? "-"}
            valueP2={p2.bestLeg ?? "-"}
            highlightP1={bestLegHighlights.p1}
            highlightP2={bestLegHighlights.p2}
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
