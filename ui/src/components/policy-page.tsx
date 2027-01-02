import Link from "next/link";
import type { ReactNode } from "react";

interface PolicyPageProps {
  title: string;
  /** When it last changed, as it's shown: "28 December 2026". */
  updated: string;
  children: ReactNode;
}

/** The frame of what Dartsy says about itself, for anyone, signed in or not: the privacy policy, the terms and the accessibility statement. */
export default function PolicyPage({ title, updated, children }: PolicyPageProps) {
  return (
    <main className="min-h-[100dvh] bg-secondary p-2 sm:p-4">
      <article className="mx-auto max-w-2xl space-y-8 rounded-lg border bg-card p-4 text-card-foreground shadow-sm wrap-break-word sm:p-8">
        <header className="space-y-2">
          <Link href="/" className="inline-flex min-h-11 items-center underline underline-offset-4">
            Go to Dartsy
          </Link>
          <h1 className="text-3xl font-bold">{title}</h1>
          <p className="text-sm text-muted-foreground">Last updated {updated}</p>
        </header>
        {children}
      </article>
    </main>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export const List = ({ children }: { children: ReactNode }) => <ul className="list-disc space-y-2 pl-5">{children}</ul>;
