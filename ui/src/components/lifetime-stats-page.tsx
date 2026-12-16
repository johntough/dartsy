"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { LifetimeStats } from "@/hooks/use-game";
import { ArrowLeft, BarChart3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCheckoutPercentage } from "@/lib/doubles";

interface LifetimeStatsPageProps {
  stats: LifetimeStats;
  /** Back to the Stats tab's first screen: at the top, and below the stats, as on the histories. */
  onBack: () => void;
}

const StatRow = ({ label, value }: { label: string; value: string | number }) => (
    <div className="flex justify-between items-center gap-4 py-3 border-b sm:py-4">
        <dt className="text-base text-muted-foreground sm:text-lg">{label}</dt>
        <dd className="text-xl font-bold text-primary sm:text-2xl">{value}</dd>
    </div>
);


/** The player's lifetime stats, a screen of its own under the Stats tab, as the histories are. */
export default function LifetimeStatsPage({ stats, onBack }: LifetimeStatsPageProps) {
  return (
    <div className="flex w-full flex-1 flex-col items-center bg-secondary p-2 sm:p-4">
      <Card className="w-full max-w-2xl shadow-2xl">
        <CardHeader className="p-4 sm:p-6">
            <div className="flex justify-between items-start gap-3">
                <div>
                    <CardTitle className="text-3xl flex items-center gap-3 sm:text-4xl">
                        <BarChart3 className="h-8 w-8 text-primary sm:h-10 sm:w-10" />
                        Lifetime Stats
                    </CardTitle>
                    <CardDescription className="mt-2 text-base sm:text-lg">
                        Your all-time performance overview.
                    </CardDescription>
                </div>
                <Button onClick={onBack} variant="outline" size="icon" className="h-12 w-12 shrink-0">
                    <ArrowLeft className="h-6 w-6" />
                    <span className="sr-only">Back</span>
                </Button>
            </div>
        </CardHeader>
        <CardContent className="px-4 sm:px-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8">
              <dl>
                <StatRow label="Games Played" value={stats.gamesPlayed} />
                <StatRow label="Games Won" value={`${stats.gamesWon} (${Number.isInteger(stats.winPercentage)
                    ? stats.winPercentage
                    : stats.winPercentage.toFixed(1)}%)`} />
                <StatRow label="Highest Checkout" value={stats.highestCheckout === 0 ? '-' : stats.highestCheckout} />
                <StatRow label="Best Leg (501 games only)" value={stats.bestLeg === 0 ? '-' : stats.bestLeg} />
                <StatRow label="Lifetime Average" value={stats.lifetimeAverage === 0 ? '-' : stats.lifetimeAverage.toFixed(2)} />
                <StatRow label="First 9 Average" value={stats.firstNineDartsThrown === 0 ? '-' : stats.firstNineAverage.toFixed(2)} />
                <StatRow label="Checkout %" value={formatCheckoutPercentage(stats.doublesHit, stats.dartsAtDouble)} />
              </dl>
              <dl>
                <StatRow label="100+ Scores" value={stats.oneHundredPlusScores} />
                <StatRow label="140+ Scores" value={stats.oneHundredFortyPlusScores} />
                <StatRow label="180 Scores" value={stats.oneHundredEightyScores} />
                <StatRow label="Total Darts Thrown" value={stats.numberOfDartsThrown} />
                <StatRow label="Total Points Scored" value={stats.totalScore} />
              </dl>
            </div>
            <div className="mt-8 flex justify-center pb-2">
              <Button onClick={onBack} className="h-14 px-8 text-lg">
                <ArrowLeft className="mr-2 h-5 w-5" />
                Back
              </Button>
            </div>
        </CardContent>
      </Card>
    </div>
  );
}
