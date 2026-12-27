import type { Metadata } from "next";
import Guide, { GuideList, Step, Ui } from "@/components/guide";
import { GUIDES } from "@/lib/guides";
import { PICTURES } from "@/lib/pictures";

const { path, title, description } = GUIDES.match;

export const metadata: Metadata = { title: `${title} | Dartsy`, description, alternates: { canonical: path } };

/** Says what the screens say, so it changes with them: the new match wizard, the scoring screen and Stats. */
export default function ScoreAMatchPage() {
  return (
    <Guide
      name="match"
      needs={
        <>
          <li>A Dartsy account. You sign in with Google.</li>
          <li>A phone, tablet or computer near the board.</li>
          <li>Someone to play, or Dartsy&apos;s bot.</li>
        </>
      }
    >
      <Step number={1} title="Set up the match" picture={PICTURES.matchSetup}>
        <p>
          On <Ui>Play</Ui>, select <Ui>New Match</Ui> and choose who you&apos;re playing:
        </p>
        <GuideList>
          <li>
            <Ui>The bot:</Ui> choose its level, from 1, which averages about 25, to 10, about 120. It throws its own darts.
          </li>
          <li>
            <Ui>Someone here:</Ui> you share one device. Type their name.
          </li>
        </GuideList>
        <p>Then choose 301, 501, 801 or 1001, and how many legs the match is the best of.</p>
      </Step>
      <Step number={2} title="Choose who throws first">
        <p>
          You throw first unless you change it. Before the first score, select the other player&apos;s name at the top and then{" "}
          <Ui>Confirm</Ui>. After that, you take turns to start each leg.
        </p>
      </Step>
      <Step number={3} title="Enter each score" picture={PICTURES.match}>
        <p>
          Add up your three darts, type the total and select <Ui>Enter</Ui>. Dartsy takes it off and moves on to the other player.
        </p>
        <p>
          You finish on a double or the bullseye. If you go bust, enter what you scored, or 0: Dartsy leaves you on the score you had.
        </p>
        <p>When you&apos;re near a finish, it may ask how many darts missed at a double. That&apos;s for your checkout percentage.</p>
      </Step>
      <Step number={4} title="Put a mistake right" picture={PICTURES.matchCorrect}>
        <p>
          Select the wrong score in the list, type the right one and select <Ui>Enter</Ui>. You can correct any score in the leg
          you&apos;re playing, except the bot&apos;s.
        </p>
      </Step>
      <Step number={5} title="Win the leg">
        <p>
          Enter the score that takes you to 0, and say how many darts it took. The next leg starts by itself, until someone has won the
          match.
        </p>
      </Step>
      <Step number={6} title="Stop and come back">
        <p>
          The match is kept on your device, so you can close Dartsy part way through. To carry on, select the match on <Ui>Play</Ui>.
        </p>
        <p>
          To give up on it, select <Ui>Menu</Ui>, then <Ui>End Game</Ui>.
        </p>
      </Step>
      <Step number={7} title="See your stats" picture={PICTURES.matchStats}>
        <p>
          You&apos;ll see both players&apos; stats when the match ends. In <Ui>Stats</Ui>, <Ui>Match History</Ui> has every match
          you&apos;ve finished, and <Ui>Lifetime Stats</Ui> adds them all up.
        </p>
      </Step>
    </Guide>
  );
}
