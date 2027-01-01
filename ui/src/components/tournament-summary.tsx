import { formatLines, scoringText, type Tournament } from "@/lib/tournament";
import { alphabetical } from "@/lib/tournament-names";
import { expectedPlayers } from "@/lib/tournament-players";

/**
 * A tournament before its draw (spec: tournament-board-scoring, D29), under its name, venue and start: its format, and
 * who's playing, from A to Z so that it doesn't look like a draw. The bracket takes its place once the draw is made.
 */
export default function TournamentSummary({ tournament }: { tournament: Tournament }) {
  const { groupStage } = tournament;
  const knockoutPlayers = groupStage === undefined ? expectedPlayers(tournament) : groupStage.groupCount * groupStage.advancing;
  return (
    <div className="space-y-6 px-2">
      <p className="rounded-md bg-muted p-4 text-center text-lg">The draw hasn&apos;t been made yet.</p>
      <section aria-labelledby="summaryFormat">
        <h2 id="summaryFormat" className="mb-2 text-xl font-semibold">
          Format
        </h2>
        <ul className="space-y-1 text-lg">
          {groupStage !== undefined && (
            <li>
              {groupStage.groupCount} groups: best of {groupStage.bestOf}, top {groupStage.advancing} through to the knockout
            </li>
          )}
          {formatLines(tournament.format, knockoutPlayers).map((line) => (
            <li key={line}>{groupStage !== undefined && tournament.format.kind === "fixed" ? `Knockout: best of ${tournament.format.bestOf}` : line}</li>
          ))}
          {tournament.scoring !== null && <li>{scoringText(tournament.scoring)}</li>}
        </ul>
      </section>
      <section aria-labelledby="summaryPlayers">
        <h2 id="summaryPlayers" className="mb-2 text-xl font-semibold">
          Players ({tournament.players.length})
        </h2>
        {tournament.players.length === 0 ? (
          <p className="text-lg text-muted-foreground">Nobody has been added yet.</p>
        ) : (
          <ul aria-labelledby="summaryPlayers" className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
            {alphabetical(tournament.players).map((player) => (
              <li key={player} className="truncate border-b py-2 text-lg">
                {player}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
