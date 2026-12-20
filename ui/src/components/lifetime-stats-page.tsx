"use client";

import { Card, CardContent } from "@/components/ui/card";
import type { LifetimeStats } from "@/hooks/use-game";
import { ArrowLeft, BarChart3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import ScreenHeading from "@/components/screen-heading";
import { formatCheckoutPercentage } from "@/lib/doubles";

interface LifetimeStatsPageProps {
  stats: LifetimeStats;
  /** Back to the Stats tab's first screen: at the top, and below the stats, as on the histories. */
  onBack: () => void;
}

/** A count, with thousands separated: "4,212". */
const count = (n: number) => n.toLocaleString("en-GB");

/** One of the three figures at the top, as the Play tab shows them: the figure above what it is. */
const Tile = ({ label, value }: { label: string; value: string }) => (
  <div className="flex flex-col-reverse rounded-lg border bg-card p-3 text-center shadow-sm">
    <dt className="text-sm text-muted-foreground">{label}</dt>
    <dd className="text-2xl font-bold text-primary">{value}</dd>
  </div>
);

const StatRow = ({ label, value, note }: { label: string; value: string; note?: string }) => (
  <div className="flex items-center justify-between gap-4 px-1 py-2.5">
    <dt className="text-base text-muted-foreground">{label}</dt>
    <dd className="text-lg font-semibold tabular-nums">
      {value}
      {note !== undefined && <span className="text-sm font-normal text-muted-foreground"> {note}</span>}
    </dd>
  </div>
);

const Group = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section>
    <h2 className="mx-1 mt-5 text-sm font-semibold">{title}</h2>
    <dl className="divide-y">{children}</dl>
  </section>
);

/** The player's lifetime stats, a screen of its own under the Stats tab, as the histories are. */
export default function LifetimeStatsPage({ stats, onBack }: LifetimeStatsPageProps) {
  const winPercentage = Number.isInteger(stats.winPercentage) ? stats.winPercentage : stats.winPercentage.toFixed(1);
  return (
    <div className="flex w-full flex-1 flex-col items-center bg-secondary p-2 sm:p-4">
      <Card className="w-full max-w-2xl shadow-2xl">
        <ScreenHeading icon={BarChart3} title="Lifetime Stats">
          <Button onClick={onBack} variant="outline" size="icon" className="h-12 w-12 shrink-0">
            <ArrowLeft className="h-6 w-6" />
            <span className="sr-only">Back</span>
          </Button>
        </ScreenHeading>
        <CardContent className="px-3 sm:px-6">
          <dl className="grid grid-cols-3 gap-2">
            <Tile label="Average" value={stats.lifetimeAverage === 0 ? "-" : stats.lifetimeAverage.toFixed(2)} />
            {/* Just the percentage: the doubles are under Finishing. */}
            <Tile label="Checkout %" value={formatCheckoutPercentage(stats.doublesHit, stats.dartsAtDouble).split(" ")[0]!} />
            <Tile label="180s" value={count(stats.oneHundredEightyScores)} />
          </dl>
          <div className="grid grid-cols-1 gap-x-8 md:grid-cols-2">
            <div>
              <Group title="Matches">
                <StatRow label="Played" value={count(stats.gamesPlayed)} />
                <StatRow label="Won" value={count(stats.gamesWon)} note={`(${winPercentage}%)`} />
              </Group>
              <Group title="Scoring">
                <StatRow label="First 9 average" value={stats.firstNineDartsThrown === 0 ? "-" : stats.firstNineAverage.toFixed(2)} />
                <StatRow label="140+" value={count(stats.oneHundredFortyPlusScores)} />
                <StatRow label="100+" value={count(stats.oneHundredPlusScores)} />
              </Group>
            </div>
            <div>
              <Group title="Finishing">
                <StatRow label="Highest checkout" value={stats.highestCheckout === 0 ? "-" : String(stats.highestCheckout)} />
                <StatRow label="Best leg (501 only)" value={stats.bestLeg === 0 ? "-" : `${stats.bestLeg} darts`} />
                <StatRow
                  label="Doubles hit"
                  value={stats.dartsAtDouble === 0 ? "-" : `${count(stats.doublesHit)} of ${count(stats.dartsAtDouble)}`}
                />
              </Group>
              <Group title="All time">
                <StatRow label="Darts thrown" value={count(stats.numberOfDartsThrown)} />
                <StatRow label="Points scored" value={count(stats.totalScore)} />
              </Group>
            </div>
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
