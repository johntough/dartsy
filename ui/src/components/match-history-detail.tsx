"use client";

import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import MatchStats from "@/components/match-stats";
import type { PlayerStats } from "@/hooks/use-scorer";
import {
  checkoutCounts,
  legRounds,
  loserLeft,
  matchAverage,
  playerName,
  resultText,
} from "@/lib/match-history";
import type { HistoryPlayer, Leg, LegSide, MatchHistoryDetail as Detail } from "@/lib/types";
import { cn } from "@/lib/utils";
import { threeDartAverage } from "@/lib/visit";

interface MatchHistoryDetailProps {
  match: Detail;
  /** The signed-in player's location now: their flag for a match started before they set one. */
  playerLocation: string | null;
  onBack: () => void;
  /** What both Backs say. */
  backLabel?: string;
}

const toStats = (player: HistoryPlayer): PlayerStats => ({
  highestCheckout: player.highestCheckout,
  // The server keeps "no leg won" as 0; the stats show it as "-".
  bestLeg: player.bestLeg || null,
  oneHundredAndEightyCount: player.oneHundredAndEightyCount,
  oneHundredAndFortyCount: player.oneHundredAndFortyCount,
  oneHundredCount: player.oneHundredCount,
  totalMatchScore: player.totalMatchScore,
  totalMatchDartsThrown: player.totalMatchDartsThrown,
  firstNineScore: player.firstNineScore,
  firstNineDartsThrown: player.firstNineDartsThrown,
  // Only in the legs: the "Checkout %" row adds them up (checkoutCounts).
  dartsAtDouble: 0,
  doublesHit: 0,
});

/**
 * A completed match from the history: the result, the match stats both players got, and every leg visit by visit,
 * the player on the left and the opponent on the right, as on the scoreboard.
 */
export default function MatchHistoryDetail({
  match,
  playerLocation,
  onBack,
  backLabel = "Back to History",
}: MatchHistoryDetailProps) {
  const me = playerName(match.player, "You");
  const opponent = playerName(match.opponent, "Opponent");
  const names: Record<LegSide, string> = { initiator: me, challenged: opponent };
  const legsPlayed = match.player.legsWon + match.opponent.legsWon;
  // Legs are recorded from the release of the match history: a match in progress then has only its later legs.
  const firstLeg = legsPlayed - match.legs.length + 1;
  const checkout = checkoutCounts(match.legs);

  return (
    <div className="flex w-full flex-1 flex-col items-center gap-4 bg-secondary p-2 sm:gap-6 sm:p-4">
      {/* The result is in the match stats below; a screen reader still gets it as the page's heading. */}
      <h1 className="sr-only">
        {resultText(match)} vs {opponent}
      </h1>

      <MatchStats
        title="Match Stats"
        stats={{ player1: toStats(match.player), player2: toStats(match.opponent) }}
        player1Name={me}
        player2Name={opponent}
        player1Location={match.player.location ?? playerLocation ?? "none"}
        player2IsBot={match.opponentIsBot}
        matchAverages={{ player1: matchAverage(match.player), player2: matchAverage(match.opponent) }}
        firstNineAverages={{
          player1: threeDartAverage(match.player.firstNineScore, match.player.firstNineDartsThrown),
          player2: threeDartAverage(match.opponent.firstNineScore, match.opponent.firstNineDartsThrown),
        }}
        checkoutPercentages={checkout && { player1: checkout.initiator, player2: checkout.challenged }}
        legsWon={{ player1: match.player.legsWon, player2: match.opponent.legsWon }}
        matchWinner={match.won ? "player1" : "player2"}
        // The small Back beside the title, as on the other history screens.
        headerAction={
          <Button onClick={onBack} variant="outline" size="icon" className="h-12 w-12 shrink-0">
            <ArrowLeft className="h-6 w-6" />
            <span className="sr-only">{backLabel}</span>
          </Button>
        }
      />

      {match.legs.length < legsPlayed && (
        <p className="w-[calc(100%-1rem)] max-w-4xl rounded-md bg-card p-4 text-center text-muted-foreground shadow-sm">
          {match.legs.length === 0
            ? "Leg-by-leg scores weren't recorded for this match."
            : `Leg-by-leg scores weren't recorded for the first ${firstLeg === 2 ? "leg" : `${firstLeg - 1} legs`} of this match.`}
        </p>
      )}

      {match.legs.map((leg, i) => (
        <LegCard
          key={i}
          leg={leg}
          number={firstLeg + i}
          startingScore={match.initialStartingScore}
          names={names}
        />
      ))}

      {/* A Back at the bottom too: the legs can be long, and the other Back is above them. */}
      <div className="flex justify-center pb-2">
        <Button onClick={onBack} className="h-14 px-8 text-lg">
          <ArrowLeft className="mr-2 h-5 w-5" />
          {backLabel}
        </Button>
      </div>
    </div>
  );
}

interface LegCardProps {
  leg: Leg;
  number: number;
  startingScore: number;
  names: Record<LegSide, string>;
}

const text = "text-2xl font-bold sm:text-3xl";

/** One leg, a round per row: the player's visit, darts thrown so far, the opponent's visit. A bust shows as "-". */
function LegCard({ leg, number, startingScore, names }: LegCardProps) {
  const rounds = legRounds(leg);
  const lastRow = (side: LegSide) => leg[side].length - 1;
  const loser: LegSide = leg.winner === "initiator" ? "challenged" : "initiator";
  const left = loserLeft(leg, startingScore);

  const cell = (side: LegSide, row: number, score: number | undefined) => {
    if (score === undefined) return <td className="py-1" />;
    const checkout = side === leg.winner && row === lastRow(side);
    const lastOfLoser = side === loser && row === lastRow(side);
    // Badges sit on the outside of each column: the darts beside the checkout, what the loser had left beside theirs.
    const outside = side === "initiator" ? "right-full mr-1 sm:mr-2" : "left-full ml-1 sm:ml-2";
    return (
      <td className="py-1">
        <span
          className={cn(
            "relative mx-auto flex w-fit min-w-[3.5ch] items-center justify-center rounded-md px-2",
            text,
            checkout && "bg-green-600 text-white",
          )}
        >
          {score > 0 ? score : "-"}
          {checkout && (
            <span
              className={cn(
                "absolute top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-muted text-base font-bold text-foreground",
                outside,
              )}
              aria-label={`checked out with ${leg.checkoutDarts} ${leg.checkoutDarts === 1 ? "dart" : "darts"}`}
            >
              {leg.checkoutDarts}
            </span>
          )}
          {lastOfLoser && (
            <span
              className={cn(
                "absolute top-1/2 -translate-y-1/2 rounded-sm bg-red-700 px-2 text-base font-bold text-white",
                outside,
              )}
              aria-label={`${left} left`}
            >
              {left}
            </span>
          )}
        </span>
      </td>
    );
  };

  return (
    <Card className="w-[calc(100%-1rem)] max-w-4xl shadow-lg">
      <CardHeader className="p-4 pb-2 text-center">
        <h2 className="text-xl font-semibold leading-none tracking-tight sm:text-2xl">Leg {number}</h2>
      </CardHeader>
      <CardContent className="px-12 pb-4 sm:px-20">
        <table className="w-full table-fixed text-center tabular-nums">
          <caption className="sr-only">
            Leg {number}: {names.initiator}&apos;s and {names.challenged}&apos;s scores, visit by visit
          </caption>
          <thead className="sr-only">
            <tr>
              <th scope="col">{names.initiator}</th>
              <th scope="col">Darts</th>
              <th scope="col">{names.challenged}</th>
            </tr>
          </thead>
          <tbody>
            {rounds.map((round, i) => (
              <tr key={i} className="border-b last:border-b-0">
                {cell("initiator", i, round.initiator)}
                <td className="w-16 bg-muted/50 py-1 text-lg text-muted-foreground">{(i + 1) * 3}</td>
                {cell("challenged", i, round.challenged)}
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}
