"use client";

import { bracketHeight, CARD_HEIGHT, cardTop } from "@/lib/bracket-layout";
import { type BracketMatch, type BracketRound, scoreText, type Side } from "@/lib/tournament";
import { matchStatus } from "@/lib/tournament-boards";
import { cn } from "@/lib/utils";

interface TournamentBracketProps {
  rounds: BracketRound[];
  /** Set if a match with both players can be opened: by its creator, or by anyone if it's scored on boards. */
  onSelectMatch?: (match: BracketMatch) => void;
  /** What opening one does, for a screen reader: its result to enter or change, or the match itself. */
  opens?: "result" | "match";
  /** Matches that open to be watched as they're played (spec: tournament-live-viewing, D15). */
  isWatched?: (match: BracketMatch) => boolean;
}

/**
 * The draw (spec: tournaments, D14, D19): a column per round, each card centred between the two matches that feed it,
 * scrolling both ways. The winner's row is filled in the primary colour, with the score in a badge; a bye is a dashed
 * card with "Bye" in italics. On a phone each column is most of the screen's width, so the next round shows at the
 * edge as a cue to scroll. In a tournament scored on boards, a line under the players says which board a match is on
 * (tournament-board-scoring, D15).
 */
export default function TournamentBracket({ rounds, onSelectMatch, opens = "result", isWatched }: TournamentBracketProps) {
  const height = bracketHeight(rounds[0]!.matches.length);
  return (
    // Focusable, so the draw can be scrolled with the keyboard when it's wider than the screen.
    <div
      role="group"
      aria-label="The draw"
      tabIndex={0}
      className="overflow-x-auto rounded-md pb-2 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex gap-3">
        {rounds.map((round, roundIndex) => (
          <section key={round.name} aria-label={round.name} className="w-[72vw] max-w-72 shrink-0 sm:w-64">
            <div className="sticky top-0 z-10 mb-2 rounded-md bg-card/95 px-2 py-1 backdrop-blur">
              <h2 className="text-lg font-bold">{round.name}</h2>
              <p className="text-sm text-muted-foreground">Best of {round.bestOf}</p>
            </div>
            <ol className="relative" style={{ height }}>
              {round.matches.map((match, position) => (
                <li
                  key={match.index}
                  className="absolute inset-x-0"
                  style={{ top: cardTop(roundIndex, position), height: CARD_HEIGHT }}
                >
                  <MatchCard
                    round={round}
                    match={match}
                    opens={isWatched?.(match) === true ? "watch" : opens}
                    onSelect={
                      onSelectMatch && (match.state === "ready" || match.state === "played")
                        ? () => onSelectMatch(match)
                        : undefined
                    }
                  />
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
    </div>
  );
}

/** What a screen reader hears for a match: the round, who's in it and how it stands. */
export function matchLabel(round: BracketRound, match: BracketMatch): string {
  const name = (side: Side) => match[side] ?? (match.state === "bye" ? "Bye" : "to be decided");
  const top = name("top");
  const bottom = name("bottom");
  if (match.state === "bye") return `${round.name}: ${match[match.winner!]} has a bye`;
  const status = matchStatus(match);
  const after = status === null ? "" : `. ${status.replace(" · ", " on ")}`;
  const score = match.result ?? liveLegs(match);
  if (score === null) return `${round.name}: ${top} against ${bottom}${after}`;
  return `${round.name}: ${top} ${scoreText(score, "top")}, ${bottom} ${scoreText(score, "bottom")}${after}`;
}

/** The legs won so far in a match being played. */
const liveLegs = ({ schedule }: BracketMatch) => (schedule?.state === "live" ? (schedule.legs ?? null) : null);

const ACTION = { watch: "Watch live", match: "View match", change: "Change result", enter: "Enter result" };

const STATUS_STYLE = { live: "bg-red-600 text-white", waiting: "bg-muted text-foreground", held: "bg-amber-200 text-amber-950" };

/** What selecting a match does, wherever it's shown (spec: group-tournaments, D50). */
export interface MatchOpener {
  opens: (match: BracketMatch) => MatchCardProps["opens"];
  onSelect: (match: BracketMatch) => void;
}

interface MatchCardProps {
  round: BracketRound;
  match: BracketMatch;
  opens: "result" | "match" | "watch";
  onSelect?: () => void;
}

/** Also how a group's matches are shown (spec: group-tournaments, D47). */
export function MatchCard({ round, match, opens, onSelect }: MatchCardProps) {
  const status = matchStatus(match);
  const isBye = match.state === "bye";
  const rows = (
    <>
      <PlayerRow match={match} side="top" />
      <PlayerRow match={match} side="bottom" />
      {status !== null && (
        <p
          className={cn(
            "shrink-0 truncate px-3 text-xs font-semibold leading-5",
            match.schedule === null ? "bg-muted text-foreground" : STATUS_STYLE[match.schedule.state],
          )}
        >
          {status}
        </p>
      )}
    </>
  );
  const frame = cn(
    "flex h-full w-full flex-col overflow-hidden rounded-md border-2 text-left",
    isBye ? "border-dashed border-muted-foreground/40" : "border-border",
  );
  if (onSelect === undefined) {
    return (
      <div className={frame} aria-label={matchLabel(round, match)} role="group">
        {rows}
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-label={`${matchLabel(round, match)}. ${ACTION[opens === "result" ? (match.state === "played" ? "change" : "enter") : opens]}`}
      className={cn(frame, "hover:border-primary focus-visible:border-primary focus-visible:outline-hidden")}
    >
      {rows}
    </button>
  );
}

function PlayerRow({ match, side }: { match: BracketMatch; side: Side }) {
  const name = match[side];
  const isWinner = match.winner === side && match.state !== "bye";
  const isLoser = match.state === "played" && match.winner !== side;
  const isByeSlot = match.state === "bye" && name === null;
  const score = match.result ?? liveLegs(match);
  return (
    <div
      className={cn(
        "flex flex-1 items-center justify-between gap-2 px-3",
        side === "top" && "border-b",
        isWinner && "bg-primary text-primary-foreground",
        isLoser && "text-muted-foreground",
      )}
    >
      <span className={cn("truncate text-base", isWinner && "font-semibold", (isByeSlot || name === null) && "italic text-muted-foreground")}>
        {name ?? (isByeSlot ? "Bye" : "—")}
      </span>
      {score !== null && (
        <span
          className={cn(
            "min-w-8 rounded px-1.5 text-center font-mono text-base font-bold",
            isWinner ? "bg-primary-foreground text-primary" : "",
          )}
        >
          {scoreText(score, side)}
        </span>
      )}
    </div>
  );
}
