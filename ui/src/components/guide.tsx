import type { ReactNode } from "react";
import Link from "next/link";
import AppPicture from "@/components/app-picture";
import StructuredData from "@/components/structured-data";
import { GUIDES, GUIDES_PATH, type GuideName } from "@/lib/guides";
import type { Picture } from "@/lib/pictures";
import { CONTACT_EMAIL, SITE_NAME, SITE_URL } from "@/lib/site";

const LINK = "underline underline-offset-4";

/** A page of the guides, for anyone, signed in or not: they're sent to organisers with their code. */
export function GuidePage({ path = GUIDES_PATH, title, intro, children }: { path?: string; title: string; intro: string; children: ReactNode }) {
  const trail = [
    [SITE_NAME, "/"],
    ["Guides", GUIDES_PATH],
    ...(path === GUIDES_PATH ? [] : [[title, path]]),
  ];
  return (
    <div className="min-h-[100dvh] bg-secondary p-2 sm:p-4">
      {/* Shown in search results in place of the address. */}
      <StructuredData
        data={{
          "@type": "BreadcrumbList",
          itemListElement: trail.map(([name, at], index) => ({ "@type": "ListItem", position: index + 1, name, item: `${SITE_URL}${at}` })),
        }}
      />
      <main className="mx-auto max-w-4xl rounded-lg border bg-card p-4 text-card-foreground shadow-sm wrap-break-word sm:p-8">
        <nav aria-label="Site" className="flex gap-5">
          <Link href="/" className={`inline-flex min-h-11 items-center ${LINK}`}>
            Go to Dartsy
          </Link>
          {path !== GUIDES_PATH && (
            <Link href={GUIDES_PATH} className={`inline-flex min-h-11 items-center ${LINK}`}>
              All guides
            </Link>
          )}
        </nav>
        <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
        <p className="mt-3 max-w-2xl text-lg text-muted-foreground">{intro}</p>
        {children}
        <p className="mt-10 border-t pt-5 text-muted-foreground">
          Stuck, or something not right? Email{" "}
          <a href={`mailto:${CONTACT_EMAIL}`} className={LINK}>
            {CONTACT_EMAIL}
          </a>
          .
        </p>
      </main>
    </div>
  );
}

/** One guide: what's needed first, then its steps, in order. */
export default function Guide({ name, needs, children }: { name: GuideName; needs: ReactNode; children: ReactNode }) {
  const { path, title, description } = GUIDES[name];
  return (
    <GuidePage path={path} title={title} intro={description}>
      <section className="mt-6 rounded-md border bg-secondary p-4 sm:p-5">
        <h2 className="mb-2 text-lg font-semibold">What you&apos;ll need</h2>
        <GuideList>{needs}</GuideList>
      </section>
      <ol className="mt-8 space-y-10">{children}</ol>
    </GuidePage>
  );
}

interface GuideSectionProps {
  /** For a link straight to it. */
  id?: string;
  title: string;
  picture?: Picture;
  children: ReactNode;
}

/** A heading, what it's about, and perhaps a picture: beneath on a phone, beside on anything wider. */
export function GuideSection({ id, title, picture, children }: GuideSectionProps) {
  return (
    <section id={id} className="flex scroll-mt-4 flex-col gap-5 md:flex-row md:gap-10">
      <div className="min-w-0 flex-1 space-y-3">
        <h2 className="text-xl font-semibold sm:text-2xl">{title}</h2>
        {children}
      </div>
      {picture !== undefined && <AppPicture picture={picture} className="max-w-64 self-center border-b-8 rounded-b-[1.75rem] md:mx-0 md:self-start" />}
    </section>
  );
}

/** A guide's step, in its list. */
export function Step({ number, title, ...section }: Omit<GuideSectionProps, "id"> & { number: number }) {
  return (
    <li>
      <GuideSection title={`${number}. ${title}`} {...section} />
    </li>
  );
}

export const GuideList = ({ children }: { children: ReactNode }) => <ul className="list-disc space-y-2 pl-5">{children}</ul>;

/** Something on the screen, as it's written there. */
export const Ui = ({ children }: { children: ReactNode }) => <strong className="font-semibold">{children}</strong>;
