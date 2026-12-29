import type { Metadata } from "next";
import Guide, { GuideList, Step, Ui } from "@/components/guide";
import { GUIDES } from "@/lib/guides";
import { PICTURES } from "@/lib/pictures";

const { path, title, description } = GUIDES.league;

export const metadata: Metadata = { title: `${title} | Dartsy`, description, alternates: { canonical: path } };

/** Says what the screens say, so it changes with them: the league and season wizards, the fixtures and the league's page. */
export default function RunALeaguePage() {
  return (
    <Guide
      name="league"
      needs={
        <>
          <li>A Dartsy account. You sign in with Google.</li>
          <li>A league code. It covers the league and its first season. Each later season needs another.</li>
          <li>Your teams, and which division each is in.</li>
          <li>Your fixture list. Dartsy doesn&apos;t work out fixtures for you.</li>
        </>
      }
    >
      <Step number={1} title="Create the league" picture={PICTURES.leagueDetails}>
        <p>
          Go to <Ui>Leagues</Ui>, select <Ui>Create</Ui> and enter your code. Then give the league its name.
        </p>
        <p>
          Dartsy suggests a <Ui>web address</Ui>, which is the link you&apos;ll share. Make it something short that people will remember.
        </p>
        <p>
          <Ui>Anyone with the link can view</Ui> is on to start with, so nobody needs an account to see the table. Turn it off to show the
          league only to people signed in to Dartsy.
        </p>
      </Step>
      <Step number={2} title="Add the teams and rules" picture={PICTURES.leagueTeams}>
        <p>Type each team&apos;s name or paste a list, one division at a time. Each division needs between 2 and 15 teams.</p>
        <p>
          With two or more divisions, you can name them, such as Gold and Silver. To change the names later, open <Ui>Manage</Ui> and select{" "}
          <Ui>Division names</Ui>.
        </p>
        <p>
          Then choose how many games each match is the best of, and the points for a win and a draw. It starts at best of 12, with 3 points
          for a win and 1 for a draw. If your divisions play different formats, turn off <Ui>Same format for all divisions</Ui> and set
          each one.
        </p>
      </Step>
      <Step number={3} title="Create a season">
        <p>
          On the league&apos;s page, select <Ui>Create a season</Ui>. Name it, check the teams and rules, and choose its start date. The date
          can be in the past if your season is already under way.
        </p>
        <p>Teams and rules can&apos;t be changed after this, apart from the names of teams and divisions.</p>
      </Step>
      <Step number={4} title="Add the fixtures" picture={PICTURES.leagueFixtures}>
        <p>
          Choose a date and the two teams, and select <Ui>Add fixture</Ui>. The date stays as it was, so you can add a whole night quickly.
        </p>
        <p>
          <Ui>Fixtures per team</Ui> helps you spot one you&apos;ve missed. <Ui>Move day</Ui> moves every match on a date, and later ones too if
          you like, for a break at Christmas.
        </p>
        <p>
          For a week with no matches, such as a Christmas break or a singles tournament, choose <Ui>League break</Ui> and give it a
          title.
        </p>
        <p>
          If you have an odd number of teams, one is free each week. Choose the team, then <Ui>Free week</Ui> in place of its opponent. Or add
          the week&apos;s matches first, and Dartsy offers to add the team that&apos;s left.
        </p>
        <p>
          <Ui>Save draft</Ui> keeps your work. Only people who run the league can see a draft.
        </p>
      </Step>
      <Step number={5} title="Go live and share it" picture={PICTURES.league}>
        <p>
          When every division has its fixtures, select <Ui>Go live</Ui>. After that you can still rearrange matches and add
          free weeks, but you can&apos;t add or remove fixtures.
        </p>
        <p>
          Then select <Ui>Share</Ui> on the league&apos;s page to send its link to your teams. It stays the same every season.
        </p>
      </Step>
      <Step number={6} title="Enter the results" picture={PICTURES.leagueResult}>
        <p>
          In <Ui>Fixtures</Ui>, select a match and enter each team&apos;s games. You can add 180s, high checkouts and best legs too. The
          match moves to <Ui>Results</Ui>, and the table and stats update.
        </p>
        <p>
          To correct one, select it in <Ui>Results</Ui>. If a team doesn&apos;t turn up, enter the score your league&apos;s rules award.
        </p>
        <p>
          If a match can&apos;t be played on its date, select the calendar beside it in <Ui>Fixtures</Ui>. Give it a new date, or{" "}
          <Ui>Postpone</Ui> it until you have one. If it isn&apos;t at the home team&apos;s, set a neutral <Ui>Venue</Ui> there too.
        </p>
        <p>
          If a team folds, open <Ui>Manage</Ui> and select <Ui>Remove a team</Ui>. Its results are void unless you choose to keep them, and you
          can put it back.
        </p>
        <p>Teams level on points are separated by games difference, then by the matches between them.</p>
      </Step>
      <Step number={7} title="Get some help">
        <p>
          In <Ui>Manage</Ui>, select <Ui>Administrators</Ui>, then <Ui>Invite an administrator</Ui>. Send the link to one person: it works
          once, within 7 days.
        </p>
        <p>They can do everything you can, except invite or remove people and delete the league.</p>
      </Step>
      <Step number={8} title="Finish, and start the next season">
        <GuideList>
          <li>
            In <Ui>Manage</Ui>, select <Ui>Finish season</Ui> to fix the final table. You can reopen it if you find a mistake, as long as no
            other season is live.
          </li>
          <li>
            If teams are level, or two divisions have a promotion match, select <Ui>Add a play-off</Ui> in the finished season&apos;s{" "}
            <Ui>Fixtures</Ui>. Between two teams level on points in one division, it decides which is higher in the table. You&apos;re asked whether it&apos;s at the home team&apos;s or a neutral venue.
          </li>
          <li>
            Then <Ui>Create a season</Ui> with a new code. Last season&apos;s teams, division names and rules are filled in, and you can move teams up or down
            a division.
          </li>
        </GuideList>
        <p>Finished seasons stay on the league&apos;s page.</p>
      </Step>
    </Guide>
  );
}
