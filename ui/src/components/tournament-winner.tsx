"use client";

import { type ReactNode, useCallback } from "react";
import { ChevronRight, Share2, Trophy } from "lucide-react";
import { Loading, LoadFailed } from "@/components/load-state";
import { Bar, Legs } from "@/components/match-stats";
import TournamentScreen from "@/components/tournament-screen";
import { Button } from "@/components/ui/button";
import { useLoaded } from "@/hooks/use-loaded";
import { useShare } from "@/hooks/use-share";
import { formatCheckoutPercentage } from "@/lib/doubles";
import { type Tournament, winnerPath } from "@/lib/tournament";
import { type Champion, statsCoverage } from "@/lib/tournament-boards";
import { fetchChampion } from "@/lib/tournament-requests";
import { formatStart } from "@/lib/tournament-time";
import { cn } from "@/lib/utils";
import { threeDartAverage } from "@/lib/visit";

interface TournamentWinnerProps {
  tournament: Tournament;
  /** The winner's, shown while the rest loads. */
  name: string;
  /** For someone who isn't signed in. */
  isPublic: boolean;
  onViewMatch: (matchIndex: number) => void;
  onBack: () => void;
}

/**
 * The winner's page (spec: tournament-board-scoring, D33, D34): who won what, then their scoring over the matches a board
 * scored, which may be some or none of them, then each match on their way, the final first.
 */
export default function TournamentWinner({ tournament, name, isPublic, onViewMatch, onBack }: TournamentWinnerProps) {
  const { tournamentId } = tournament;
  const share = useShare();
  const load = useCallback(() => fetchChampion(tournamentId, isPublic), [tournamentId, isPublic]);
  const { state, retry } = useLoaded(load);
  const champion = state.kind === "ready" ? state.value : null;

  const shareLink = () =>
    share({
      title: `${name}, winner of ${tournament.name}`,
      path: winnerPath(tournamentId),
      copied: tournament.isPublic === true ? "Anyone can open it." : "Anyone signed in to Dartsy can open it.",
    });

  return (
    <TournamentScreen
      title="Tournament Winner"
      wrapTitle
      wide
      backLabel="Back to Tournament"
      onBack={onBack}
      action={
        <Button variant="outline" className="ml-auto h-12 shrink-0 px-4 text-base" onClick={shareLink}>
          <Share2 aria-hidden />
          <span className="max-[389px]:sr-only">Share</span>
        </Button>
      }
    >
      <div className="space-y-6 px-2">
        <section
          aria-labelledby="winner"
          className="flex flex-col items-center justify-between gap-5 rounded-lg bg-primary px-3 py-5 text-primary-foreground md:flex-row md:px-8"
        >
          <div className="flex min-w-0 max-w-full flex-col items-center gap-2 text-center md:flex-row md:gap-5 md:text-left">
            <Trophy className="h-10 w-10 shrink-0 md:h-14 md:w-14" aria-hidden />
            <div className="min-w-0 max-w-full">
              <h2 id="winner" className="text-3xl font-bold wrap-anywhere">
                {name}
              </h2>
              <p className="mt-1 text-sm wrap-anywhere">Winner of {tournament.name}</p>
              <p className="text-sm wrap-anywhere">
                {tournament.venueName}, {formatStart(tournament.startsAt)}
              </p>
            </div>
          </div>
          {champion !== null && (
            <dl className="grid w-full shrink-0 grid-cols-3 gap-2 text-center md:w-auto md:gap-8">
              <Count label="Matches won" value={`${champion.run.filter(({ isLost }) => !isLost).length} of ${champion.run.length}`} />
              <Count label="Legs won" value={champion.legsWon} />
              <Count label="Legs lost" value={champion.legsLost} />
            </dl>
          )}
        </section>
        {state.kind === "loading" && <Loading what="the winner's stats" />}
        {state.kind === "error" && <LoadFailed text="The winner's stats couldn't be loaded." onRetry={retry} />}
        {champion !== null && (
          <div className={cn("grid grid-cols-1 gap-x-10 gap-y-6", champion.stats !== null && "lg:grid-cols-2")}>
            {champion.stats !== null && <Stats stats={champion.stats} coverage={statsCoverage(champion)} />}
            <Matches run={champion.run} onViewMatch={onViewMatch} />
            {champion.stats === null && <p className="text-sm text-muted-foreground">{statsCoverage(champion)}</p>}
          </div>
        )}
      </div>
    </TournamentScreen>
  );
}

/** The label first, for a screen reader, with the figure shown above it. */
const Count = ({ label, value }: { label: string; value: string | number }) => (
  <div className="flex flex-col-reverse justify-end">
    <dt className="text-sm">{label}</dt>
    <dd className="text-2xl font-bold">{value}</dd>
  </div>
);

function Stats({ stats, coverage }: { stats: NonNullable<Champion["stats"]>; coverage: string | null }) {
  const scores = [
    { label: "180s", count: stats.oneHundredAndEightyCount },
    { label: "140+", count: stats.oneHundredAndFortyCount },
    { label: "100+", count: stats.oneHundredCount },
  ];
  // At least 1, so that with none of any of them the bars are empty.
  const most = Math.max(1, ...scores.map(({ count }) => count));
  const { doublesHit, dartsAtDouble } = stats;
  return (
    <div className="space-y-5">
      <Section id="winner-scoring" heading="Scoring">
        {coverage !== null && <p className="text-sm text-muted-foreground">{coverage}</p>}
        <dl className="mt-2 grid grid-cols-2 gap-2">
          <Tile label="Three-dart average" value={threeDartAverage(stats.totalMatchScore, stats.totalMatchDartsThrown).toFixed(2)} />
          <Tile label="First 9 average" value={threeDartAverage(stats.firstNineScore, stats.firstNineDartsThrown).toFixed(2)} />
          <Tile label="Highest checkout" value={stats.highestCheckout > 0 ? stats.highestCheckout : "-"} />
          <Tile label="Best leg" value={stats.bestLeg > 0 ? stats.bestLeg : "-"} unit={stats.bestLeg > 0 ? " darts" : ""} />
        </dl>
      </Section>
      <Section id="winner-high-scores" heading="High scores">
        <dl className="divide-y divide-border">
          {scores.map(({ label, count }) => (
            <BarRow key={label} label={label} value={String(count)} share={count / most} />
          ))}
        </dl>
      </Section>
      <Section id="winner-finishing" heading="Finishing">
        <dl>
          <BarRow
            label="Checkout %"
            value={formatCheckoutPercentage(doublesHit, dartsAtDouble)}
            share={dartsAtDouble > 0 ? doublesHit / dartsAtDouble : 0}
          />
        </dl>
      </Section>
    </div>
  );
}

const Section = ({ id, heading, children }: { id: string; heading: string; children: ReactNode }) => (
  <section aria-labelledby={id}>
    <h3 id={id} className="font-semibold">
      {heading}
    </h3>
    {children}
  </section>
);

const Tile = ({ label, value, unit = "" }: { label: string; value: string | number; unit?: string }) => (
  <div className="rounded-lg bg-muted p-3">
    <dt className="text-sm text-muted-foreground">{label}</dt>
    <dd className="text-2xl font-bold sm:text-3xl">
      {value}
      {unit !== "" && <span className="text-sm font-normal text-muted-foreground">{unit}</span>}
    </dd>
  </div>
);

/** A figure with a bar beneath, as a match's stats have, but for one player. */
function BarRow({ label, value, share }: { label: string; value: string; share: number }) {
  // "50.0% (2/4)": the count smaller, as in a match's stats.
  const [figure, count] = value.split(/(?= \()/);
  return (
    <div className="grid grid-cols-[1fr_auto] items-baseline gap-x-2 py-2.5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-lg font-bold">
        {figure}
        {count && <span className="text-sm font-normal text-muted-foreground">{count}</span>}
      </dd>
      <div aria-hidden className="col-span-2 mt-1.5">
        <Bar share={share} better side="right" />
      </div>
    </div>
  );
}

const Matches = ({ run, onViewMatch }: { run: Champion["run"]; onViewMatch: (matchIndex: number) => void }) => (
  <Section id="winner-matches" heading="Matches">
    <ol className="divide-y divide-border">
      {run.toReversed().map((match) => (
        <li key={match.matchIndex}>
          {match.hasStats ? (
            <button
              type="button"
              onClick={() => onViewMatch(match.matchIndex)}
              className="flex w-full items-center gap-2 rounded-md py-3 text-left hover:bg-muted focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Match match={match} />
              <span className="sr-only">View stats</span>
              <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
            </button>
          ) : (
            // Room where the arrow would be, so the scores line up.
            <div className="flex items-center gap-2 py-3 pr-7">
              <Match match={match} />
            </div>
          )}
        </li>
      ))}
    </ol>
  </Section>
);

const Match = ({ match: { round, opponent, legs, isLost, totals } }: { match: Champion["run"][number] }) => (
  <>
    <span className="min-w-0 flex-1">
      <span className="block text-sm text-muted-foreground">{round} </span>
      <span className="block font-semibold wrap-anywhere">v {opponent} </span>
    </span>
    {totals !== undefined && (
      <span className="shrink-0 text-sm text-muted-foreground">{threeDartAverage(totals.score, totals.darts).toFixed(2)} avg </span>
    )}
    {legs === null ? (
      <span className="shrink-0 font-bold">{isLost ? "Lost W/O" : "W/O"} </span>
    ) : (
      <>
        <span className="sr-only">
          {isLost ? "Lost" : "Won"} {legs.won}–{legs.lost}{" "}
        </span>
        <span aria-hidden className="flex shrink-0 gap-1">
          <Legs won={legs.won} highlight={!isLost} behind={isLost === true} />
          <Legs won={legs.lost} highlight={isLost === true} behind={!isLost} />
        </span>
      </>
    )}
  </>
);
