import type { Metadata } from "next";
import PolicyPage, { List, Section } from "@/components/policy-page";
import { CONTACT_EMAIL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Accessibility | Dartsy",
  description: "How accessible Dartsy is, what doesn't work well yet, and how to tell us about a problem.",
  alternates: { canonical: "/accessibility" },
};

/*
 * The accessibility statement (/accessibility). It says how things are, so fixing something it lists, finding something
 * it doesn't, or testing in another way has to change it, and its date.
 */
export default function AccessibilityPage() {
  return (
    <PolicyPage title="Accessibility" updated="28 December 2026">
      <Section title="What we're aiming for">
        <p>
          We want everyone to be able to score, follow and organise darts with Dartsy. We&apos;re working towards the{" "}
          <a href="https://www.w3.org/TR/WCAG22/" className="underline underline-offset-4">
            Web Content Accessibility Guidelines
          </a>{" "}
          (WCAG) 2.2, level AA. <strong className="font-semibold">Dartsy partly meets them today.</strong>
        </p>
      </Section>

      <Section title="What should work well">
        <List>
          <li>Zooming in, and using Dartsy on a small phone.</li>
          <li>Reading it in light or dark mode.</li>
          <li>Scoring a match with a keyboard, and choosing numbers on the Cricket dartboard.</li>
          <li>Hearing each score, and what&apos;s left, with a screen reader.</li>
          <li>Less movement during a match, if your device is set to reduce motion.</li>
        </List>
      </Section>

      <Section title="What we know needs work">
        <List>
          <li>
            When you set up a match against the bot, the arrow keys don&apos;t move between its levels. The Tab key does.
          </li>
          <li>Some messages, such as &ldquo;Bust!&rdquo;, disappear by themselves after a few seconds.</li>
        </List>
      </Section>

      <Section title="Tell us about a problem">
        <p>
          Email{" "}
          <a href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent("Accessibility")}`} className="underline underline-offset-4">
            {CONTACT_EMAIL}
          </a>{" "}
          and tell us which screen you were on, what went wrong, and what device and assistive technology you use, if any. If
          something is stopping you using Dartsy, we&apos;ll try to find another way to help.
        </p>
      </Section>

      <Section title="How we test">
        <p>
          We run automated accessibility checks on Dartsy&apos;s screens when we change the app, and in December 2026 we reviewed
          its main screens ourselves. We&apos;ve tried it briefly with TalkBack, Android&apos;s screen reader. It hasn&apos;t been
          tested by people who use a screen reader every day, or audited independently.
        </p>
      </Section>
    </PolicyPage>
  );
}
