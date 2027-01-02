import type { Metadata } from "next";
import Link from "next/link";
import PolicyPage, { List, Section } from "@/components/policy-page";
import { OPERATOR, PRIVACY_PATH } from "@/lib/privacy";
import { CONTACT_EMAIL } from "@/lib/site";
import { TERMS_UPDATED } from "@/lib/terms";

// As the privacy policy: anyone can read it here, but it needn't come up in a search for a name.
export const metadata: Metadata = { title: "Dartsy terms of service", robots: { index: false } };

/*
 * The terms of service (/terms), for anyone, signed in or not. Google's sign-in screen links to it. They're for a free
 * service that's being tested: charging for anything, or prizes, needs more than this.
 */
export default function TermsPage() {
  return (
    <PolicyPage title="Terms of service" updated={TERMS_UPDATED}>
      <Section title="About these terms">
        <p>
          Dartsy is a darts scoring app at www.dartsy.co.uk, run by {OPERATOR} in Scotland (&ldquo;we&rdquo; and &ldquo;us&rdquo;
          here). By using it, you agree to these terms. If you don&apos;t agree, please don&apos;t use it. For anything about them,
          email <Email />.
        </p>
        <p>
          Our{" "}
          <Link href={PRIVACY_PATH} className="underline underline-offset-4">
            privacy policy
          </Link>{" "}
          says what we do with your data.
        </p>
      </Section>

      <Section title="Your account">
        <p>
          You sign in with Google. Keep your Google account secure, and tell us if you think someone else has used your Dartsy
          account.
        </p>
        <p>If you&apos;re under 13, please ask a parent or guardian to set up your account and look after it for you.</p>
      </Section>

      <Section title="Using Dartsy fairly">
        <p>Please don&apos;t:</p>
        <List>
          <li>break the law, or use Dartsy to harass or mislead anyone</li>
          <li>enter anything offensive, or results you know are false</li>
          <li>use someone else&apos;s account, or try to get at data that isn&apos;t yours to see</li>
          <li>try to break, overload or get around the limits of Dartsy.</li>
        </List>
      </Section>

      <Section title="What you enter">
        <p>
          What you enter stays yours. You let us store it, and show it to the people our privacy policy describes, so that Dartsy
          can work.
        </p>
        <p>
          If you run a tournament or league, you&apos;re responsible for what you enter. Only add players who are happy to have
          their names, results and statistics shown, and take a name off if its owner asks.
        </p>
      </Section>

      <Section title="What to expect from Dartsy">
        <p>
          Dartsy is free, and still being tested. It may have faults, change or sometimes be unavailable, and we can&apos;t promise
          that scores and statistics will always be right or never be lost. Keep your own record of any result that matters.
        </p>
        <p>We may stop running it. If we do, we&apos;ll try to give you reasonable notice.</p>
      </Section>

      <Section title="Ending your use of Dartsy">
        <p>You can stop at any time, and delete your account in your profile.</p>
        <p>
          We may remove what someone has entered, or suspend or close their account, if they break these terms or put Dartsy or other
          people at risk. We&apos;ll say why if we can. If you think we&apos;ve got it wrong, email us.
        </p>
      </Section>

      <Section title="Our responsibility to you">
        <p>
          We&apos;re responsible for loss you suffer that&apos;s a foreseeable result of our breaking these terms or not taking
          reasonable care. We aren&apos;t responsible for loss that wasn&apos;t foreseeable, or for business losses.
        </p>
        <p>
          Nothing in these terms limits our responsibility where the law doesn&apos;t allow it, such as for death or injury caused by
          our negligence, or for fraud. Nor do they affect your legal rights as a consumer.
        </p>
      </Section>

      <Section title="Changes to these terms">
        <p>If we change them, we&apos;ll update the date at the top, and let you know if it&apos;s an important change.</p>
      </Section>

      <Section title="The law that applies">
        <p>
          These terms are governed by the law of Scotland, and its courts can deal with any dispute. If you&apos;re a consumer living
          somewhere else, you keep the protection of the law there, and can use your local courts.
        </p>
      </Section>
    </PolicyPage>
  );
}

const Email = () => (
  <a href={`mailto:${CONTACT_EMAIL}`} className="underline underline-offset-4">
    {CONTACT_EMAIL}
  </a>
);
