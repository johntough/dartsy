import Link from "next/link";
import { TERMS_PATH } from "@/lib/terms";

/** To the terms of service: beside the privacy policy, on the welcome page, the login screen and the profile. */
export default function TermsLink() {
  return (
    <Link href={TERMS_PATH} className="inline-flex min-h-11 items-center px-2 text-sm text-muted-foreground underline underline-offset-4">
      Terms of service
    </Link>
  );
}
