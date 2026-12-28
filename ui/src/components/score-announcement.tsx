import type { LegHistory, Player } from "@/hooks/use-scorer";

interface ScoreAnnouncementProps {
  names: Record<Player, string>;
  scores: Record<Player, number>;
  history: LegHistory;
  legsWon: Record<Player, number>;
  currentPlayer: Player;
  /** The match is over: the winner's dialog says so. */
  isOver: boolean;
}

/** The last visit, what each player has left and who's to throw, or the legs so far when a new leg starts. */
export function announcement({ names, scores, history, legsWon, currentPlayer, isOver }: ScoreAnnouncementProps): string {
  if (isOver) return "";
  const thrower: Player = currentPlayer === "player1" ? "player2" : "player1";
  const visit = history[thrower].at(-1);
  if (visit !== undefined) {
    const scored = visit.roundScore > 0 ? `scored ${visit.roundScore}` : "didn't score";
    return `${names[thrower]} ${scored}, ${scores[thrower]} left. ${names[currentPlayer]} to throw, ${scores[currentPlayer]} left.`;
  }
  if (legsWon.player1 + legsWon.player2 === 0) return "";
  return `New leg. Legs won: ${names.player1} ${legsWon.player1}, ${names.player2} ${legsWon.player2}. ${names[currentPlayer]} to throw.`;
}

/** Says each visit to a screen reader (WCAG 4.1.3), which would otherwise hear only the digits typed. */
export default function ScoreAnnouncement(props: ScoreAnnouncementProps) {
  return (
    <p className="sr-only" aria-live="polite" aria-atomic="true">
      {announcement(props)}
    </p>
  );
}
