import Link from "next/link";
import { AUDIENCES, GUIDES } from "@/lib/guides";

/** Every guide, and what it covers, by who it's for. `heading`: the level below the heading they're under. */
export default function GuideLinks({ heading: Heading }: { heading: "h2" | "h3" }) {
  return (
    <div className="grid gap-8 md:grid-cols-2">
      {Object.entries(AUDIENCES).map(([audience, name]) => (
        <section key={audience}>
          <Heading className="mb-1 text-xl font-semibold">{name}</Heading>
          <ul className="space-y-3">
            {Object.values(GUIDES)
              .filter((guide) => guide.audience === audience)
              .map(({ path, title, description }) => (
                <li key={path}>
                  <Link href={path} className="inline-flex min-h-11 items-center text-lg font-medium text-primary underline underline-offset-4">
                    {title}
                  </Link>
                  <p className="text-muted-foreground">{description}</p>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
