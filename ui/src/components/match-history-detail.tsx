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
  winnerDarts,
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

/**
 * One leg, a round per row: the player's visit, darts thrown so far, the opponent's visit. A bust shows as "-". The
 * winner's checkout is in green, and what the loser had left is beside their last visit.
 */
function LegCard({ leg, number, startingScore, names }: LegCardProps) {
  const rounds = legRounds(leg);
  const lastRow = (side: LegSide) => leg[side].length - 1;
  const loser: LegSide = leg.winner === "initiator" ? "challenged" : "initiator";

  const cell = (side: LegSide, row: number, score: number | undefined) => {
    if (score === undefined) return <td className="py-1.5" />;
    const checkout = side === leg.winner && row === lastRow(side);
    const lastOfLoser = side === loser && row === lastRow(side);
    return (
      <td className="py-1.5">
        {/* Each score sits against the darts column, so every leg's line up; what was left goes on the outside. */}
        <div className={cn("flex items-center gap-3", side === "initiator" && "flex-row-reverse")}>
          <span className={cn("text-lg font-semibold", checkout && "-mx-2 rounded-md bg-green-700 px-2 py-0.5 text-white")}>
            {score > 0 ? score : "-"}
          </span>
          {lastOfLoser && (
            <span className="whitespace-nowrap rounded bg-red-700 px-1.5 py-0.5 text-xs font-semibold text-white">
              {loserLeft(leg, startingScore)} left
            </span>
          )}
        </div>
      </td>
    );
  };

  return (
    <Card className="w-[calc(100%-1rem)] max-w-4xl shadow-lg">
      <CardHeader className="flex-row items-baseline justify-between gap-3 space-y-0 px-4 pb-2 pt-4">
        <h2 className="text-lg font-semibold leading-none">Leg {number}</h2>
        <p className="text-sm text-muted-foreground">
          {names[leg.winner]} in {winnerDarts(leg)} darts
        </p>
      </CardHeader>
      <CardContent className="px-3 pb-3">
        <table className="w-full table-fixed tabular-nums">
          <caption className="sr-only">
            Leg {number}: {names.initiator}&apos;s and {names.challenged}&apos;s scores, visit by visit
          </caption>
          <colgroup>
            <col />
            <col className="w-[4.5rem]" />
            <col />
          </colgroup>
          <thead className="text-sm text-muted-foreground">
            <tr>
              <th scope="col" className="truncate pb-1 text-right font-medium">{names.initiator}</th>
              <th scope="col" className="pb-1 text-center font-medium">Darts</th>
              <th scope="col" className="truncate pb-1 text-left font-medium">{names.challenged}</th>
            </tr>
          </thead>
          <tbody>
            {rounds.map((round, i) => (
              <tr key={i} className="border-t">
                {cell("initiator", i, round.initiator)}
                <td className="py-1.5 text-center text-sm text-muted-foreground">{(i + 1) * 3}</td>
                {cell("challenged", i, round.challenged)}
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}
