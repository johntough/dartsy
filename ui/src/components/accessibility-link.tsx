import Link from "next/link";

/** To the accessibility statement: beside the privacy policy, on the welcome page and the profile. */
export default function AccessibilityLink() {
  return (
    <Link href="/accessibility" className="inline-flex min-h-11 items-center px-2 text-sm text-muted-foreground underline underline-offset-4">
      Accessibility
    </Link>
  );
}
