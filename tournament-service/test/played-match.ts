import { legsToWin } from '@dartsy/shared/match-rules';
import type { MatchState, UserMatchState } from '@dartsy/shared/match-state';
import type { Side } from '../src/tournament-bracket';

/**
 * A device's copy of a match from 501 after these legs, as it would save it at the end of the last: each won in 9 darts
 * (180, 180, 141) by the player who threw first, against two visits of 60. It carries on from the legs already in it.
 */
export function afterLegs(match: MatchState, ...winners: Side[]): MatchState {
  const played = structuredClone(match);
  const players = { top: played.initiatorUserMatchState, bottom: played.challengedUserMatchState };
  for (const side of winners) {
    const [winner, loser] = side === 'top' ? [players.top, players.bottom] : [players.bottom, players.top];
    const won = side === 'top' ? 'initiator' : 'challenged';
    const [initiator, challenged] = side === 'top' ? [WON, LOST] : [LOST, WON];
    played.legs.push({
      starter: won,
      winner: won,
      checkoutDarts: 3,
      initiator: [...initiator],
      challenged: [...challenged],
      dartsAtDouble: { initiator: side === 'top' ? 1 : 0, challenged: side === 'top' ? 0 : 1 },
    });
    add(winner, 501, 9);
    winner.legsWon++;
    winner.highestCheckout = 141;
    winner.bestLeg = 9;
    winner.oneHundredAndEightyCount += 2;
    winner.oneHundredAndFortyCount++;
    winner.dartsAtDouble++;
    winner.doublesHit++;
    add(loser, 120, 6);
    winner.scores = WON.map((score, i) => visit(side, i, score, i === 2));
    loser.scores = LOST.map((score, i) => visit(side === 'top' ? 'bottom' : 'top', i, score, false));
  }
  const most = Math.max(players.top.legsWon, players.bottom.legsWon);
  return { ...played, matchStatus: most === legsToWin(played) ? 'COMPLETED' : 'IN_PROGRESS' };
}

const WON = [180, 180, 141];
const LOST = [60, 60];

function add(player: UserMatchState, score: number, darts: number): void {
  player.totalMatchScore += score;
  player.totalMatchDartsThrown += darts;
  player.firstNineScore += score;
  player.firstNineDartsThrown += darts;
}

const visit = (userSubject: Side, roundIndex: number, roundScore: number, winningScore: boolean) => ({
  userSubject,
  roundIndex,
  roundScore,
  winningScore,
  dartsAtDouble: winningScore ? 1 : 0,
});
