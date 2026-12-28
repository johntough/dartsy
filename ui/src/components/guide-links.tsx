import Link from "next/link";
import { GUIDES } from "@/lib/guides";

/** Every guide, and what it covers. */
export default function GuideLinks() {
  return (
    <ul className="space-y-3">
      {Object.values(GUIDES).map(({ path, title, description }) => (
        <li key={path}>
          <Link href={path} className="inline-flex min-h-11 items-center text-lg font-medium text-primary underline underline-offset-4">
            {title}
          </Link>
          <p className="text-muted-foreground">{description}</p>
        </li>
      ))}
    </ul>
  );
}
