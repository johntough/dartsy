import type { Metadata } from "next";
import { GuideList, GuidePage, GuideSection, Ui } from "@/components/guide";
import { guideMetadata } from "@/lib/guide-metadata";
import { GUIDES, PRACTICE_RULES } from "@/lib/guides";
import { PICTURES } from "@/lib/pictures";

const { path, title, description } = GUIDES.practice;

export const metadata: Metadata = guideMetadata("practice");

/** The rules as src/lib has them (round-the-board.ts, bobs-27.ts, finish-121.ts, cricket.ts). Each game's menu links to its own. */
export default function PracticeGamesPage() {
  return (
    <GuidePage path={path} title={title} intro={description}>
      <nav aria-label="On this page" className="mt-6 rounded-md border bg-secondary p-4 sm:p-5">
        <ul className="flex flex-wrap gap-x-6">
          {Object.entries(PRACTICE_RULES).map(([game, id]) => (
            <li key={id}>
              <a href={`#${id}`} className="inline-flex min-h-11 items-center underline underline-offset-4">
                {game}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <div className="mt-8 space-y-12">
        <GuideSection id={PRACTICE_RULES["Round the Board"]} title="Round the Board" picture={PICTURES.roundTheBoard}>
          <p>
            <Ui>Good for:</Ui> learning every double.
          </p>
          <p>
            Hit double 1, then double 2, and so on up to double 20, in as few darts as you can. Stay on each double until you hit it.
          </p>
          <p>
            After every dart, select <Ui>Hit</Ui> or <Ui>Miss</Ui>.
          </p>
          <p>
            <Ui>Your result:</Ui> how many darts it took, and how often you hit. Taking 100 darts is a success rate of 20%.
          </p>
        </GuideSection>
        <GuideSection id={PRACTICE_RULES["Bob's 27"]} title="Bob's 27" picture={PICTURES.bobs27}>
          <p>
            <Ui>Good for:</Ui> doubles under pressure.
          </p>
          <p>You start with 27 points. Throw three darts at double 1, then three at double 2, up to double 20 and then the bullseye.</p>
          <GuideList>
            <li>
              <Ui>Each hit</Ui> adds what the double is worth. At double 10, one hit is 20 points and two are 40.
            </li>
            <li>
              <Ui>No hits</Ui> takes it off once. Miss double 10 with all three and you lose 20.
            </li>
            <li>
              <Ui>The bullseye</Ui> is worth 50, and the outer bull doesn&apos;t count.
            </li>
            <li>
              <Ui>Drop to 0 or below</Ui> and the game is over.
            </li>
          </GuideList>
          <p>After each three darts, select how many hit.</p>
          <p>
            <Ui>Your result:</Ui> your score and a grade. Under 100 is Improving, 100 is Consistent, 200 is Strong and 600 is Elite.
          </p>
        </GuideSection>
        <GuideSection id={PRACTICE_RULES["121 Finish"]} title="121 Finish" picture={PICTURES.finish121}>
          <p>
            <Ui>Good for:</Ui> finishing from a big score.
          </p>
          <p>You have nine darts, which is three visits, to check out 121. As in a match, you finish on a double or the bullseye.</p>
          <GuideList>
            <li>
              <Ui>Check it out</Ui> and the target goes up by 1.
            </li>
            <li>
              <Ui>Miss</Ui> and it goes down by 1, but never below your base.
            </li>
            <li>
              <Ui>Your base</Ui> starts at 121. It moves up to a target when you check that target out in three darts, or when the target
              is a multiple of 5, such as 125.
            </li>
          </GuideList>
          <p>
            After each attempt, select <Ui>3 darts</Ui>, <Ui>Within 6</Ui>, <Ui>Within 9</Ui> or <Ui>Missed</Ui>.
          </p>
          <p>
            Select <Ui>Finish</Ui> whenever you&apos;ve had enough. Checking out 170 completes the game.
          </p>
          <p>
            <Ui>Your result:</Ui> your highest checkout, and how many attempts it took to get there.
          </p>
        </GuideSection>
        <GuideSection id={PRACTICE_RULES.Cricket} title="Cricket" picture={PICTURES.cricket}>
          <p>
            <Ui>Good for:</Ui> trebles, and deciding what to throw at.
          </p>
          <p>
            You play the bot, at one of six levels. Only 20, 19, 18, 17, 16, 15 and the bull count, and you can go for them in any order.
          </p>
          <GuideList>
            <li>
              <Ui>Close a number</Ui> with three marks. A single is one mark, a double two and a treble three. The outer bull is one and
              the bullseye two.
            </li>
            <li>
              <Ui>Score points</Ui> by hitting a number you&apos;ve closed, until the bot closes it too. Each extra mark on 20 is worth
              20, and on the bull 25.
            </li>
            <li>
              <Ui>To win,</Ui> close all seven and be level or ahead on points.
            </li>
          </GuideList>
          <p>
            Select the number you hit on the board, then which part of it. Select <Ui>Miss</Ui> for anything else. The bot throws its own
            darts.
          </p>
          <p>
            <Ui>Your result:</Ui> the points, and your MPR, which is how many marks you score every three darts.
          </p>
        </GuideSection>
        <GuideSection title="In every game">
          <GuideList>
            <li>
              <Ui>Undo</Ui> takes back your last entry. You can&apos;t undo once the game is finished.
            </li>
            <li>You can leave part way through. Your game is kept on your device, and you can carry on from Play or Practice.</li>
            <li>
              Finished games are saved in <Ui>Stats</Ui>, with your best. If you select <Ui>End Game</Ui> in the menu, that game
              isn&apos;t saved.
            </li>
          </GuideList>
        </GuideSection>
      </div>
    </GuidePage>
  );
}
