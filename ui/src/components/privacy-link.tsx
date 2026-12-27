import Link from "next/link";
import { PRIVACY_PATH } from "@/lib/privacy";

/** To the privacy policy: on what anyone signed out sees, and the profile. */
export default function PrivacyLink() {
  return (
    <Link href={PRIVACY_PATH} className="inline-flex min-h-11 items-center px-2 text-sm text-muted-foreground underline underline-offset-4">
      Privacy policy
    </Link>
  );
}
