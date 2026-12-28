"use client";

import { LogIn } from "lucide-react";
import Link from "next/link";
import AccessibilityLink from "@/components/accessibility-link";
import AppPicture from "@/components/app-picture";
import ContactLink from "@/components/contact-link";
import { DarkModeButton } from "@/components/dark-mode-switch";
import GuideLinks from "@/components/guide-links";
import PrivacyLink from "@/components/privacy-link";
import { Button } from "@/components/ui/button";
import { GUIDES_PATH } from "@/lib/guides";
import { PICTURES } from "@/lib/pictures";
import { cn } from "@/lib/utils";
import { CONTACT_EMAIL } from "@/lib/site";

const FEATURES = [
  {
    picture: PICTURES.tournament,
    title: "Run a knockout",
    text: "Add the players and Dartsy makes the draw. Pair a phone or tablet with each board, and everyone can follow the scores live.",
    needsCode: true,
  },
  {
    picture: PICTURES.league,
    title: "Run a league",
    text: "Enter each result, and the table and player stats update themselves. Share one link that anyone can open.",
    needsCode: true,
  },
  {
    picture: PICTURES.practice,
    title: "Practise with a purpose",
    text: "Play a match against the bot, at a level that suits you, or work on your doubles and finishing with four practice games. Every game is saved, so you can see yourself improve.",
    needsCode: false,
  },
];

/** The home page for anyone signed out: what Dartsy offers. Other screens only ask them to log in (tab-screen.tsx). */
export default function WelcomePage({ onLogin }: { onLogin: () => void }) {
  return (
    <div className="min-h-[100dvh] bg-background">
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-5 py-3 sm:px-12">
        <div className="flex items-center gap-2.5 text-xl font-bold">
          <img src="/images/dart.png" alt="" className="h-9 w-9" />
          {/* The smallest phones have no room for it beside the rest. */}
          <span className="max-[22.4rem]:sr-only">Dartsy</span>
        </div>
        <div className="flex items-center gap-2 sm:gap-4">
          <DarkModeButton className="h-11 w-11" />
          <Link href={GUIDES_PATH} className="inline-flex min-h-11 items-center px-1 underline underline-offset-4">
            Guides
          </Link>
          <Button variant="outline" onClick={onLogin} className="h-11 px-4 text-base">
            Log in
          </Button>
        </div>
      </header>
      <main>
        <section className="bg-secondary">
          <div className="mx-auto flex max-w-6xl flex-col gap-9 px-5 pt-9 md:flex-row md:items-center md:gap-16 md:px-12 md:pt-14">
            <div className="min-w-0 flex-1 md:pb-14">
              <h1 className="text-[clamp(2rem,10vw,2.5rem)] font-extrabold leading-[1.08] tracking-tight lg:text-[3.5rem]">
                <span className="block">Play darts. </span>
                <span className="block">Run tournaments. </span>
                <span className="block">Manage leagues.</span>
              </h1>
              <p className="mt-5 max-w-lg text-lg text-muted-foreground lg:text-xl">
                Scoring and practice games for players. Tournament and league management for pubs and clubs.
              </p>
              <Button onClick={onLogin} className="mt-7 h-14 w-full px-7 text-lg sm:w-auto [&_svg]:size-5">
                <LogIn />
                Log in with Google
              </Button>
              <p className="mt-3.5 text-[0.9375rem] text-muted-foreground">
                Free to play. Tournaments and leagues are free while we&apos;re testing.
              </p>
            </div>
            <AppPicture picture={PICTURES.match} className="max-w-[18rem] md:max-w-xs" />
          </div>
        </section>
        {FEATURES.map(({ picture, title, text, needsCode }, index) => (
          <section key={title} className={index % 2 === 0 ? "bg-background" : "bg-secondary"}>
            <div
              className={cn(
                "mx-auto flex max-w-6xl flex-col items-center gap-7 px-5 pt-12 md:gap-16 md:px-12 md:pt-[4.5rem]",
                index % 2 === 0 ? "md:flex-row-reverse" : "md:flex-row",
              )}
            >
              <div className="w-full min-w-0 md:flex-1 md:pb-[4.5rem]">
                <h2 className="text-3xl font-bold tracking-tight md:text-4xl">{title}</h2>
                <p className="mt-3.5 max-w-lg text-lg text-muted-foreground">{text}</p>
                {needsCode && <p className="mt-3 text-[0.9375rem] text-muted-foreground">Needs a code while we&apos;re testing.</p>}
              </div>
              <AppPicture picture={picture} className="max-w-[17rem] md:max-w-[18.75rem]" />
            </div>
          </section>
        ))}
        <section className="bg-secondary px-5 py-12 sm:px-12 md:py-[4.5rem]">
          <div className="mx-auto max-w-4xl space-y-6">
            <div className="rounded-xl border bg-card p-7 text-card-foreground">
              <h2 className="text-2xl font-bold leading-tight">Want to run a tournament or league?</h2>
              <p className="mb-5 mt-3 text-muted-foreground">
                You&apos;ll need a code to create one while Dartsy is being tested. It&apos;s free: tell us about your club at{" "}
                {CONTACT_EMAIL} and we&apos;ll send you one.
              </p>
              <Button asChild className="h-14 w-full px-7 text-lg sm:w-auto">
                <a href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent("A code for Dartsy")}`}>Ask for a code</a>
              </Button>
            </div>
            <div className="rounded-xl border bg-card p-7 text-card-foreground">
              <h2 className="mb-5 text-2xl font-bold leading-tight">Guides</h2>
              <GuideLinks heading="h3" />
            </div>
          </div>
        </section>
      </main>
      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-wrap gap-x-4 px-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-4 sm:px-10">
          <ContactLink />
          <PrivacyLink />
          <AccessibilityLink />
        </div>
      </footer>
    </div>
  );
}
