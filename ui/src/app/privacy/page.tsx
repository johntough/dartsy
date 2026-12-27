import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { OPERATOR, PRIVACY_EMAIL, PRIVACY_UPDATED } from "@/lib/privacy";

// Anyone can read it here, but it needn't come up in a search for a name.
export const metadata: Metadata = { title: "Dartsy privacy policy", robots: { index: false } };

/*
 * The privacy policy (/privacy), for anyone, signed in or not. It says what the code does, so a change to what's stored,
 * for how long, or who it's sent to has to change this too: the tables in infra/lib/data-stack.ts, the logs' retention,
 * and what the UI keeps on the device (src/lib/*-storage.ts, theme.ts, board-device.ts, return-to.ts).
 */
export default function PrivacyPage() {
  return (
    <main className="min-h-[100dvh] bg-secondary p-2 sm:p-4">
      <article className="mx-auto max-w-2xl space-y-8 rounded-lg border bg-card p-4 text-card-foreground shadow-sm wrap-break-word sm:p-8">
        <header className="space-y-2">
          <Link href="/" className="inline-flex min-h-11 items-center underline underline-offset-4">
            Go to Dartsy
          </Link>
          <h1 className="text-3xl font-bold">Privacy policy</h1>
          <p className="text-sm text-muted-foreground">Last updated {PRIVACY_UPDATED}</p>
        </header>

        <Section title="Who we are">
          <p>
            Dartsy is a darts scoring app at www.dartsy.co.uk, run by {OPERATOR}, who is responsible for your personal data (the
            &ldquo;data controller&rdquo;). For anything about your data, email <Email />.
          </p>
          <p>If you&apos;re under 13, please ask a parent or guardian to set up your account and look after it for you.</p>
        </Section>

        <Section title="What we hold, and why">
          <List>
            <Item name="Your account">
              your name and email address, which Google gives us when you sign in, an account ID, and your country if you choose one.
              We use them to sign you in and show who you are. We never see your Google password.
            </Item>
            <Item name="Your darts">
              the matches and practice games you finish, with their scores and dates, your opponents&apos; names as you typed them, and
              the statistics worked out from them, to show you your history.
            </Item>
            <Item name="Tournaments and leagues">
              what their organisers enter: names, venues, players, fixtures, results and statistics, and which accounts run them.
            </Item>
            <Item name="Codes">
              if we give you a code to create a tournament or league, a note of who it was for and what it was used to create.
            </Item>
            <Item name="Technical logs">
              each request to our service, with its time, whether it worked and the account ID, to keep Dartsy working and secure. Our
              hosting provider&apos;s logs may also have your IP address and browser type.
            </Item>
          </List>
          <p>There&apos;s no advertising or tracking, we don&apos;t sell your data, and no decisions about you are made by computer alone.</p>
        </Section>

        <Section title="Our legal reasons">
          <List>
            <Item name="Our contract with you">to provide the service you asked for: your account and your darts.</Item>
            <Item name="Our legitimate interests">
              in letting clubs run their tournaments and leagues, in keeping Dartsy working and secure, and in knowing who is testing it:
              the names of players without an account, logs, and notes about codes.
            </Item>
          </List>
        </Section>

        <Section title="Who can see it">
          <List>
            <Item name="Tournaments">
              any signed-in player can see a tournament, including its players&apos; names and results, and the name of whoever created
              it. They can also watch its live matches, if it has live viewing.
            </Item>
            <Item name="Leagues">
              once a league&apos;s season has started, any signed-in player can see it. Unless its administrators turn that off, so can
              anyone with its link, without signing in. That includes the names and statistics of players in it. We ask search engines
              not to list these pages.
            </Item>
            <Item name="Your account, matches and practice games">only you see these in the app.</Item>
          </List>
        </Section>

        <Section title="If your name is in a tournament or league">
          <p>
            Organisers type in players&apos; names, so yours may be there without you having an account. If something&apos;s wrong or
            you&apos;d rather not be listed, ask the organiser first. If that doesn&apos;t help, email <Email /> with a link to the page.
          </p>
          <p>
            Organisers: please use a first name and initial, check that players are happy to be listed, and ask a parent or guardian
            first for anyone under 18.
          </p>
        </Section>

        <Section title="Who we share it with">
          <List>
            <Item name="Amazon Web Services">
              hosts Dartsy and stores its data for us. Our database is in London. Web pages are delivered through its worldwide network.
            </Item>
            <Item name="Google">
              signs you in, and so knows that you use Dartsy. What it does with that is covered by{" "}
              <a href="https://policies.google.com/privacy" className="underline underline-offset-4">
                Google&apos;s privacy policy
              </a>
              . It may handle data outside the UK.
            </Item>
            <Item name="ImprovMX">
              forwards emails sent to <Email /> to our inbox, so it handles your address and what you write. It may do that outside the
              UK.
            </Item>
          </List>
          <p>Nobody else, unless the law requires it.</p>
        </Section>

        <Section title="How long we keep it">
          <List>
            <Item name="Your account and history">until you delete your account.</Item>
            <Item name="A match in progress">deleted automatically, usually within a few days of when it was last saved.</Item>
            <Item name="Tournaments and leagues">
              until their creator deletes them, or we do. If you delete your account, those you created or help run stay, without your
              name.
            </Item>
            <Item name="Logs">up to 30 days.</Item>
            <Item name="Notes about codes">for as long as we need to know who is testing Dartsy.</Item>
            <Item name="Backups">deleted data can stay in our backups for up to 35 days more.</Item>
          </List>
        </Section>

        <Section title="What's stored on your device">
          <p>
            Dartsy uses your browser&apos;s storage only for things you&apos;ve asked it to do. There are no analytics or advertising
            cookies, which is why you aren&apos;t asked to accept any. It keeps:
          </p>
          <List>
            <Item name="Your sign-in">so that you stay signed in. Signing in also uses essential cookies on the sign-in pages.</Item>
            <Item name="Games in progress and unsaved fixtures">so that a refresh or a lost connection doesn&apos;t lose them.</Item>
            <Item name="A scoring device's link to its board">for a device paired with a tournament&apos;s board.</Item>
            <Item name="The page to return to">while you sign in.</Item>
            <Item name="Light or dark mode">if you&apos;ve changed it. You can change it back at any time in your profile.</Item>
          </List>
          <p>You can clear all of it in your browser&apos;s settings. You&apos;ll be signed out, and lose any game that isn&apos;t finished.</p>
        </Section>

        <Section title="Your rights">
          <p>
            You can ask for a copy of your data, or for it to be corrected, deleted, moved elsewhere or used less, and you can object to
            how we use it. Email <Email />.
          </p>
          <p>You can change your name and country yourself, in your profile.</p>
          <p>
            You can also delete your account there. That deletes your sign-in, name, email address, statistics, match history and practice
            games straight away, and replaces your name with &ldquo;Deleted player&rdquo; on the tournaments and leagues you run. We
            can&apos;t tell which names typed in as players are yours, or find results you entered for a league you no longer help run, so
            email us if you&apos;d like your name taken off those.
          </p>
          <p>
            If you&apos;re unhappy with how we&apos;ve used your data, please email us. You can also complain to the{" "}
            <a href="https://ico.org.uk/make-a-complaint/" className="underline underline-offset-4">
              Information Commissioner&apos;s Office
            </a>
            , the UK&apos;s data protection regulator.
          </p>
        </Section>

        <Section title="Changes to this policy">
          <p>If we change it, we&apos;ll update the date at the top, and let you know if it&apos;s an important change.</p>
        </Section>
      </article>
    </main>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

const List = ({ children }: { children: ReactNode }) => <ul className="list-disc space-y-2 pl-5">{children}</ul>;

function Item({ name, children }: { name: string; children: ReactNode }) {
  return (
    <li>
      <strong className="font-semibold">{name}:</strong> {children}
    </li>
  );
}

const Email = () => (
  <a href={`mailto:${PRIVACY_EMAIL}`} className="underline underline-offset-4">
    {PRIVACY_EMAIL}
  </a>
);
