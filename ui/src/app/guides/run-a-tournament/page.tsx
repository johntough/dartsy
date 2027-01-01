import type { Metadata } from "next";
import Guide, { GuideList, Step, Ui } from "@/components/guide";
import { guideMetadata } from "@/lib/guide-metadata";
import { PICTURES } from "@/lib/pictures";

export const metadata: Metadata = guideMetadata("tournament");

/** Says what the screens say, so it changes with them: the wizard, the tournament's own page and /board. */
export default function RunATournamentPage() {
  return (
    <Guide
      name="tournament"
      needs={
        <>
          <li>A Dartsy account. You sign in with Google.</li>
          <li>A tournament code. Each one makes one tournament.</li>
          <li>Your players&apos; names by the time of the draw: at least 4, or 8 to 48 if you want groups first.</li>
          <li>To score on your boards, a phone or tablet for each, with an internet connection. Groups need this.</li>
        </>
      }
    >
      <Step number={1} title="Start a tournament">
        <p>
          Go to <Ui>Tournaments</Ui>, select <Ui>Create</Ui> and enter your code. The code is only used up once the tournament has been
          created, so you can stop and come back.
        </p>
        <p>
          Choose <Ui>Knockout</Ui>, or <Ui>Groups, then knockout</Ui>, where everyone plays the others in their group before the best go
          through. You can&apos;t change this once the tournament is created.
        </p>
        <p>
          Then give it a name, a venue, a date and a time, and choose the most players it can have and how many legs each match is the
          best of. For longer matches in
          the later rounds, turn off <Ui>Keep format throughout</Ui>.
        </p>
      </Step>
      <Step number={2} title="Choose how it's scored" picture={PICTURES.tournamentScoring}>
        <p>Skip this if you chose groups: they&apos;re always scored on boards, with live viewing.</p>
        <GuideList>
          <li>
            <Ui>Draw only:</Ui> you enter each match&apos;s result yourself.
          </li>
          <li>
            <Ui>Draw and scoring:</Ui> each match is scored on a device at its board, and the result goes into the draw by itself.
          </li>
          <li>
            <Ui>Draw, scoring &amp; live viewing:</Ui> the same, and anyone signed in can watch a match as it&apos;s played.
          </li>
        </GuideList>
        <p>You can&apos;t change this once the tournament is created. You can change the number of boards at any time.</p>
      </Step>
      <Step number={3} title="Add the players" picture={PICTURES.tournamentPlayers}>
        <p>
          With <Ui>Players can register</Ui> on, anyone signed in to Dartsy can open the tournament and put their own name down. When
          it&apos;s full, they can join a reserve list, and the first reserve gets the next place that comes free. We email players when
          they register, get a place, or are taken off. Turn it off to add everyone yourself.
        </p>
        <p>
          Type each name and select <Ui>Add</Ui>, or paste a whole list at once. You don&apos;t need to know them all yet. Then select{" "}
          <Ui>Create Tournament</Ui>.
        </p>
        <p>
          With groups, select <Ui>Next</Ui> first to see how your players are split, or how a full tournament would be if you have fewer than
          8 so far. You can change the number of groups, and how many go
          through from each. Each group needs its own board.
        </p>
        <p>
          Until you make the draw, <Ui>Players</Ui>, on the tournament&apos;s page, lets you add or remove players. <Ui>Edit</Ui> changes the
          date, time and maximum, and the groups and format if it has groups.
        </p>
        <p>
          <Ui>Share</Ui> sends the tournament&apos;s link. Anyone signed in to Dartsy can open it. If it has groups, so can anyone else once
          the draw is made, unless you turn off <Ui>Anyone with the link can view</Ui>.
        </p>
      </Step>
      <Step number={4} title="Get some help">
        <p>
          On the tournament&apos;s page, select <Ui>Administrators</Ui>, then <Ui>Invite an administrator</Ui>. Send the link to one person:
          it works once, within 7 days. You can do this at any time.
        </p>
        <p>They can do everything you can, except invite or remove people and delete the tournament.</p>
      </Step>
      <Step number={5} title="Make the draw" picture={PICTURES.tournament}>
        <p>
          If players registered, select <Ui>Players</Ui> as they arrive, tick those who are here and confirm them. <Ui>Select all</Ui>{" "}
          ticks everyone. If someone hasn&apos;t turned up, you can confirm a reserve instead. Only confirmed players are drawn.
        </p>
        <p>
          When everyone&apos;s confirmed, select <Ui>Make the Draw</Ui>. Players are drawn at random, and some get a bye if the numbers need it.
        </p>
        <p>With groups, pair every board first (step 6), then make the draw.</p>
        <p>Players can&apos;t be added after this, or removed from a knockout, but you can still correct a name: open their match and select the pencil.</p>
      </Step>
      <Step number={6} title="Pair your boards" picture={PICTURES.tournamentBoards}>
        <p>
          Skip this if you chose <Ui>Draw only</Ui>.
        </p>
        <p>
          On the tournament&apos;s page, select <Ui>Pair</Ui> beside a board, and scan the code with the camera of the phone or tablet that
          will score it. That device doesn&apos;t need to sign in. Do the same for each board.
        </p>
        <p>
          If you&apos;re leaving the device at the board, <Ui>Lock this device to its board</Ui>, at the bottom of its screen, explains how to
          keep players on that page.
        </p>
      </Step>
      <Step number={7} title="Play the matches" picture={PICTURES.boardNext}>
        <p>
          <Ui>On boards:</Ui> each device shows its next match. The players select <Ui>Start Match</Ui>, choose who throws first, and score
          it. When they finish, the winner goes through, and Dartsy gives the board another match when one is ready.
        </p>
        <p>
          <Ui>Draw only:</Ui> select a match in the draw, enter each player&apos;s legs and select <Ui>Save Result</Ui>.
        </p>
      </Step>
      <Step number={8} title="Run the groups" picture={PICTURES.tournamentGroups}>
        <p>Skip this if you chose a knockout.</p>
        <GuideList>
          <li>
            <Ui>Tables:</Ui> a win is 2 points. Players level on points are separated by leg difference, then their matches against each
            other, then their average.
          </li>
          <li>
            <Ui>Nearest the bull:</Ui> if they&apos;re still level and it decides who goes through, you&apos;re asked to have them throw for it.
            Select <Ui>Record Nearest the Bull</Ui>, then the players, nearest first.
          </li>
          <li>
            <Ui>Markers:</Ui> Dartsy chooses who marks each match, and the board&apos;s device names them. If it says a marker is needed, find
            a volunteer. To choose someone else, open the match and select <Ui>Change Marker</Ui>.
          </li>
          <li>
            <Ui>A player leaves:</Ui> open their group and select <Ui>Remove a Player</Ui>. None of their matches count, and it can&apos;t be
            undone. Once the knockout has started, enter a walkover instead.
          </li>
          <li>
            <Ui>One group is slow:</Ui> once another group has finished, open a waiting match and move it to that group&apos;s board.
          </li>
        </GuideList>
        <p>The knockout appears once every group match has been played.</p>
      </Step>
      <Step number={9} title="If something goes wrong" picture={PICTURES.tournamentMatch}>
        <p>Select the match in the draw to see what you can do. Some of these are only for matches scored on boards.</p>
        <GuideList>
          <li>
            <Ui>A player isn&apos;t ready:</Ui> <Ui>Put on Hold</Ui> gives the board to another match. <Ui>Put Back in the Queue</Ui> when
            they are. With groups, matches on hold are listed under <Ui>On now</Ui>.
          </li>
          <li>
            <Ui>A player doesn&apos;t turn up:</Ui> enter the result as a walkover.
          </li>
          <li>
            <Ui>A result is wrong:</Ui> change it. If the winner&apos;s next match is being played, abandon that one first.
          </li>
          <li>
            <Ui>A match has to start again:</Ui> <Ui>Abandon Match</Ui>. Its scores are lost, and it goes on hold until you put it back.
          </li>
          <li>
            <Ui>A device breaks or runs out of battery:</Ui> <Ui>Re-pair</Ui> its board with another. Finished legs are kept.
          </li>
        </GuideList>
      </Step>
      <Step number={10} title="See who won">
        <p>
          The winner appears at the top once the final has a result. Select their name to open their own page, with every
          match they played, and their stats if you scored on boards. <Ui>Share</Ui> sends its link to anyone who can see the tournament.
        </p>
      </Step>
    </Guide>
  );
}
